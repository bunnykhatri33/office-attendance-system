import { getSupabasePublicConfig } from './client';

export function isSupabaseConfigured(): boolean {
  return getSupabasePublicConfig().configured;
}

export function extractBearerToken(request: Request): string | undefined {
  const auth = request.headers.get('authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) {
    const token = auth.slice(7).trim();
    return token || undefined;
  }
  return undefined;
}

export async function supabaseServerRest<T = unknown>(
  path: string,
  options: RequestInit & { accessToken?: string } = {}
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  const cfg = getSupabasePublicConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      status: 503,
      data: null,
      error: 'Supabase is not configured (missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY).',
    };
  }

  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const headers = new Headers(options.headers);
  headers.set('apikey', cfg.anonKey);
  headers.set('Authorization', `Bearer ${options.accessToken || cfg.anonKey}`);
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
        error: parsed?.message || parsed?.error || `Supabase server error (${res.status})`,
      };
    }
    return { ok: true, status: res.status, data: parsed };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      data: null,
      error: err instanceof Error ? err.message : 'Supabase server request failed.',
    };
  }
}
