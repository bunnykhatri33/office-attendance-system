import { NextResponse } from 'next/server';
import {
  createStealthTenantToken,
  isSuperAdminRequestAuthenticated,
  STEALTH_TENANT_COOKIE_NAME,
} from '@/lib/super-admin';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!(await isSuperAdminRequestAuthenticated())) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    tenantSlug?: string;
  } | null;

  const tenantSlug = String(body?.tenantSlug || '').trim().toLowerCase();
  if (!tenantSlug) {
    return NextResponse.json(
      { ok: false, error: 'tenantSlug is required.' },
      { status: 400 }
    );
  }

  const token = createStealthTenantToken(tenantSlug);
  const response = NextResponse.json({
    ok: true,
    redirectUrl: `/c/${encodeURIComponent(tenantSlug)}`,
  });

  response.cookies.set(STEALTH_TENANT_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 2 * 60 * 60,
  });

  return response;
}
