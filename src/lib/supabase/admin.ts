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
  return {
    url,
    serviceRoleKey,
    configured: Boolean(url && serviceRoleKey),
  };
}

export async function supabaseAdminRest<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  const cfg = getSupabaseAdminConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      status: 503,
      data: null,
      error: 'Supabase admin credentials are not configured (missing SUPABASE_SERVICE_ROLE_KEY).',
    };
  }

  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const headers = new Headers(options.headers);
  headers.set('apikey', cfg.serviceRoleKey);
  headers.set('Authorization', `Bearer ${cfg.serviceRoleKey}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  try {
    const res = await fetch(`${cfg.url}/rest/v1${cleanPath}`, {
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
      return {
        ok: false,
        status: res.status,
        data: null,
        error: parsed?.message || parsed?.error || `Supabase admin error (${res.status})`,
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
