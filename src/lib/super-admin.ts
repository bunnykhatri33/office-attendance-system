import crypto from 'node:crypto';
import { cookies } from 'next/headers';

export const SUPER_ADMIN_COOKIE_NAME = 'clinic_ops_sa_session';
export const STEALTH_TENANT_COOKIE_NAME = 'clinic_ops_stealth_admin';

const SA_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const STEALTH_SESSION_TTL_MS = 2 * 60 * 60 * 1000;

function getSessionSecret(): string {
  const secret = (
    process.env.SUPER_ADMIN_SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.OTP_SIGNING_SECRET ||
    ''
  ).trim();
  return secret || 'clinic-ops-super-admin-dev-secret';
}

export function getConfiguredSuperAdminEmail(): string {
  return String(process.env.SUPER_ADMIN_EMAIL || 'jatinkhatri119@gmail.com')
    .trim()
    .toLowerCase();
}

export function isSuperAdminConfigured(): boolean {
  const hash = String(process.env.SUPER_ADMIN_PASSWORD_HASH || '').trim();
  const plain = String(process.env.SUPER_ADMIN_PASSWORD || '').trim();
  return Boolean(hash || plain);
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex, 'utf8');
  const b = Buffer.from(bHex, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifySuperAdminCredentials(email: string, password: string): boolean {
  const targetEmail = getConfiguredSuperAdminEmail();
  if (String(email || '').trim().toLowerCase() !== targetEmail) {
    return false;
  }

  const candidatePw = String(password || '');
  if (!candidatePw) return false;

  const configuredHash = String(process.env.SUPER_ADMIN_PASSWORD_HASH || '').trim();
  if (configuredHash) {
    if (configuredHash.startsWith('scrypt:')) {
      const parts = configuredHash.split(':');
      if (parts.length !== 3) return false;
      const [, salt, expectedHex] = parts;
      const derivedHex = crypto.scryptSync(candidatePw, salt, 64).toString('hex');
      return timingSafeHexEqual(derivedHex, expectedHex);
    }

    const cleanHash = configuredHash.startsWith('sha256:')
      ? configuredHash.slice('sha256:'.length).trim().toLowerCase()
      : configuredHash.toLowerCase();
    if (/^[a-f0-9]{64}$/.test(cleanHash)) {
      const shaHex = crypto.createHash('sha256').update(candidatePw, 'utf8').digest('hex');
      return timingSafeHexEqual(shaHex, cleanHash);
    }
    return false;
  }

  const configuredPlain = String(process.env.SUPER_ADMIN_PASSWORD || '').trim();
  if (configuredPlain) {
    return timingSafeHexEqual(candidatePw, configuredPlain);
  }

  return false;
}

function signPayload(payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySignedToken<T extends { exp?: number }>(token?: string | null): T | null {
  if (!token) return null;
  const parts = String(token).split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  if (!timingSafeHexEqual(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function createSuperAdminSessionToken(): string {
  return signPayload({
    purpose: 'super_admin',
    email: getConfiguredSuperAdminEmail(),
    iat: Date.now(),
    exp: Date.now() + SA_SESSION_TTL_MS,
  });
}

export function verifySuperAdminSessionToken(token?: string | null): boolean {
  const parsed = verifySignedToken<{ purpose?: string; email?: string; exp?: number }>(token);
  return Boolean(
    parsed &&
      parsed.purpose === 'super_admin' &&
      parsed.email === getConfiguredSuperAdminEmail()
  );
}

export async function isSuperAdminRequestAuthenticated(): Promise<boolean> {
  const jar = await cookies();
  const token = jar.get(SUPER_ADMIN_COOKIE_NAME)?.value;
  return verifySuperAdminSessionToken(token);
}

export function createStealthTenantToken(tenantSlug: string): string {
  return signPayload({
    purpose: 'stealth_tenant_admin',
    tenantSlug: String(tenantSlug || '').trim().toLowerCase(),
    iat: Date.now(),
    exp: Date.now() + STEALTH_SESSION_TTL_MS,
  });
}

export function verifyStealthTenantToken(
  token: string | undefined | null,
  expectedSlug: string
): boolean {
  const parsed = verifySignedToken<{
    purpose?: string;
    tenantSlug?: string;
    exp?: number;
  }>(token);
  return Boolean(
    parsed &&
      parsed.purpose === 'stealth_tenant_admin' &&
      parsed.tenantSlug === String(expectedSlug || '').trim().toLowerCase()
  );
}
