export interface SupabasePublicConfig {
  url: string;
  anonKey: string;
  configured: boolean;
}

export function getSupabasePublicConfig(): SupabasePublicConfig {
  const url = String(process.env.NEXT_PUBLIC_SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const anonKey = String(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim();
  return {
    url,
    anonKey,
    configured: Boolean(url && anonKey),
  };
}

export async function supabaseBrowserRest<T = unknown>(
  path: string,
  options: RequestInit & { accessToken?: string } = {}
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  const cfg = getSupabasePublicConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      status: 503,
      data: null,
      error: 'Supabase public environment variables are not configured.',
    };
  }

  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const headers = new Headers(options.headers);
  headers.set('apikey', cfg.anonKey);
  headers.set(
    'Authorization',
    `Bearer ${options.accessToken || cfg.anonKey}`
  );
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  try {
    const res = await fetch(`${cfg.url}/rest/v1${cleanPath}`, {
      ...options,
      headers,
    });
    const text = await res.text().catch(() => '');
    const parsed = text ? (JSON.parse(text) as T & { message?: string; error?: string }) : null;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        data: null,
        error:
          (parsed as { message?: string; error?: string } | null)?.message ||
          (parsed as { error?: string } | null)?.error ||
          `Supabase REST error (${res.status})`,
      };
    }
    return { ok: true, status: res.status, data: parsed };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      data: null,
      error: err instanceof Error ? err.message : 'Supabase browser request failed.',
    };
  }
}
