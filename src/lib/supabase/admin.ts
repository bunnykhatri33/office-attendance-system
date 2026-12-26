/**
 * Server-only Supabase admin helper using SUPABASE_SERVICE_ROLE_KEY.
 * Never import this file in client components.
 */
function assertServerOnly() {
  if (typeof window !== 'undefined') {
    throw new Error('supabase/admin must never be imported in client-side code.');
  }
}

export function getSupabaseAdminConfig() {
  assertServerOnly();
  const url = String(process.env.NEXT_PUBLIC_SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const looksPublishable = serviceRoleKey.startsWith('sb_publishable_');
  const validUrl = /^https?:\/\/[^/\s]+/i.test(url);
  return {
    url,
    serviceRoleKey,
    validUrl,
    looksPublishable,
    configured: Boolean(validUrl && serviceRoleKey && !looksPublishable),
  };
}

export function validateSupabaseAdminConfig():
  | { ok: true; url: string; serviceRoleKey: string }
  | { ok: false; status: number; error: string } {
  const cfg = getSupabaseAdminConfig();
  if (!cfg.url || !cfg.validUrl) {
    return {
      ok: false,
      status: 503,
      error: 'NEXT_PUBLIC_SUPABASE_URL is missing or invalid on the server.',
    };
  }
  if (!cfg.serviceRoleKey) {
    return {
      ok: false,
      status: 503,
      error: 'SUPABASE_SERVICE_ROLE_KEY is missing on the server.',
    };
  }
  if (cfg.looksPublishable) {
    return {
      ok: false,
      status: 503,
      error:
        'SUPABASE_SERVICE_ROLE_KEY is set to a publishable/anon key (sb_publishable_...). Replace it with the server-only service-role key.',
    };
  }
  return { ok: true, url: cfg.url, serviceRoleKey: cfg.serviceRoleKey };
}

export async function supabaseAdminRest<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  const check = validateSupabaseAdminConfig();
  if (!check.ok) {
    return {
      ok: false,
      status: check.status,
      data: null,
      error: check.error,
    };
  }

  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const headers = new Headers(options.headers);
  headers.set('apikey', check.serviceRoleKey);
  headers.set('Authorization', `Bearer ${check.serviceRoleKey}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  try {
    const res = await fetch(`${check.url}/rest/v1${cleanPath}`, {
      ...options,
      headers,
      cache: 'no-store',
    });
    const text = await res.text().catch(() => '');
    let parsed: (T & { message?: string; error?: string }) | null = null;
    if (text) {
      try {
        parsed = JSON.parse(text) as T & { message?: string; error?: string };
      } catch {
        parsed = null;
      }
    }
    if (!res.ok) {
      const detail = parsed?.message || parsed?.error || `HTTP ${res.status}`;
      const error =
        res.status === 401 || res.status === 403
          ? `Invalid or unauthorized SUPABASE_SERVICE_ROLE_KEY (${res.status}): ${detail}`
          : detail;
      return {
        ok: false,
        status: res.status,
        data: null,
        error,
      };
    }
    return { ok: true, status: res.status, data: parsed };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      data: null,
      error: err instanceof Error ? err.message : 'Supabase admin request failed.',
    };
  }
}

export async function supabaseAdminCreateAuthUser(params: {
  email: string;
  password: string;
  name: string;
}): Promise<{ ok: boolean; userId?: string; error?: string; status: number }> {
  const cfg = getSupabaseAdminConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      status: 503,
      error: 'Supabase admin credentials are not configured (missing SUPABASE_SERVICE_ROLE_KEY).',
    };
  }

  try {
    const res = await fetch(`${cfg.url}/auth/v1/admin/users`, {
      method: 'POST',
      headers: {
        apikey: cfg.serviceRoleKey,
        Authorization: `Bearer ${cfg.serviceRoleKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: params.email,
        password: params.password,
        email_confirm: true,
        user_metadata: { full_name: params.name },
      }),
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => null)) as {
      id?: string;
      user?: { id?: string };
      msg?: string;
      message?: string;
      error_description?: string;
    } | null;

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error:
          data?.msg ||
          data?.message ||
          data?.error_description ||
          `Failed to create auth user (${res.status})`,
      };
    }

    const userId = data?.id || data?.user?.id;
    if (!userId) {
      return { ok: false, status: 500, error: 'Supabase Auth did not return a user ID.' };
    }
    return { ok: true, status: 200, userId };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Supabase Auth request failed.',
    };
  }
}
