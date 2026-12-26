import { NextResponse } from 'next/server';
import {
  createSuperAdminSessionToken,
  isSuperAdminConfigured,
  isSuperAdminRequestAuthenticated,
  SUPER_ADMIN_COOKIE_NAME,
  verifySuperAdminCredentials,
} from '@/lib/super-admin';

export const dynamic = 'force-dynamic';

export async function GET() {
  const authenticated = await isSuperAdminRequestAuthenticated();
  return NextResponse.json({
    ok: true,
    authenticated,
    configured: isSuperAdminConfigured(),
  });
}

export async function POST(request: Request) {
  try {
    if (!isSuperAdminConfigured()) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Super-Admin credentials are not configured on the server (set SUPER_ADMIN_PASSWORD_HASH and SUPER_ADMIN_SESSION_SECRET).',
        },
        { status: 503 }
      );
    }

    const body = (await request.json().catch(() => null)) as {
      email?: string;
      password?: string;
    } | null;

    const email = String(body?.email || '').trim();
    const password = String(body?.password || '');

    if (!verifySuperAdminCredentials(email, password)) {
      return NextResponse.json(
        { ok: false, error: 'Invalid Super-Admin credentials.' },
        { status: 401 }
      );
    }

    const token = createSuperAdminSessionToken();
    const response = NextResponse.json({ ok: true, authenticated: true });
    response.cookies.set(SUPER_ADMIN_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 12 * 60 * 60,
    });
    return response;
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Super-Admin sign-in failed.' },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true, authenticated: false });
  response.cookies.set(SUPER_ADMIN_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  return response;
}
