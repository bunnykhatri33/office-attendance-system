import crypto from 'node:crypto';
import { normalizeIndianPhone } from './attendance-engine';
import type { Employee, PortalState, SessionUser } from './types';

const OTP_TTL_MS = 5 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 10 * 60 * 1000;
export const OTP_RESEND_COOLDOWN_SECONDS = 30;

interface OtpChallengePayload {
  empId: string;
  loginStage: 'staff' | 'admin';
  phone: string;
  otpHash: string;
  issuedAt: number;
  expiresAt: number;
}

interface PasswordResetPayload {
  jti: string;
  empId: string;
  loginStage: 'staff' | 'admin';
  phone: string;
  purpose: 'password_reset';
  issuedAt: number;
  expiresAt: number;
}

const cooldownMap: Map<string, number> =
  (globalThis as unknown as { __dermaOtpCooldowns?: Map<string, number> }).__dermaOtpCooldowns ||
  new Map<string, number>();

(globalThis as unknown as { __dermaOtpCooldowns?: Map<string, number> }).__dermaOtpCooldowns =
  cooldownMap;

const consumedResetJtis: Set<string> =
  (globalThis as unknown as { __dermaResetUsed?: Set<string> }).__dermaResetUsed ||
  new Set<string>();

(globalThis as unknown as { __dermaResetUsed?: Set<string> }).__dermaResetUsed =
  consumedResetJtis;

function getOtpSecret(): string {
  return (
    process.env.OTP_SIGNING_SECRET ||
    process.env.OPENWA_API_KEY ||
    'derma-otp-dev-signing-secret'
  );
}

function hashOtp(otp: string, phone: string, issuedAt: number): string {
  return crypto
    .createHmac('sha256', getOtpSecret())
    .update(`${otp}:${phone}:${issuedAt}`)
    .digest('hex');
}

function signPayload(payload: OtpChallengePayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getOtpSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function issuePasswordResetToken(
  empId: string,
  loginStage: 'staff' | 'admin',
  phone: string
): string {
  const now = Date.now();
  const payload: PasswordResetPayload = {
    jti: crypto.randomUUID(),
    empId,
    loginStage,
    phone,
    purpose: 'password_reset',
    issuedAt: now,
    expiresAt: now + RESET_TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getOtpSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function consumePasswordResetToken(
  token: string
): { ok: true; payload: PasswordResetPayload } | { ok: false; error: string } {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) {
    return { ok: false, error: 'Invalid password reset token.' };
  }
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getOtpSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { ok: false, error: 'Invalid or tampered password reset token.' };
  }
  try {
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as PasswordResetPayload;
    if (payload.purpose !== 'password_reset' || !payload.jti || !payload.empId) {
      return { ok: false, error: 'Malformed password reset token.' };
    }
    if (Date.now() > payload.expiresAt) {
      return { ok: false, error: 'Password reset session expired. Please start again.' };
    }
    if (consumedResetJtis.has(payload.jti)) {
      return { ok: false, error: 'This reset token has already been used. Please request a new OTP.' };
    }
    consumedResetJtis.add(payload.jti);
    return { ok: true, payload };
  } catch {
    return { ok: false, error: 'Invalid password reset token.' };
  }
}

export function verifyChallengeToken(token: string): OtpChallengePayload | null {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getOtpSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as OtpChallengePayload;
  } catch {
    return null;
  }
}

export function verifyOtpAgainstChallenge(
  otp: string,
  token: string
): { ok: true; payload: OtpChallengePayload } | { ok: false; error: string } {
  const payload = verifyChallengeToken(token);
  if (!payload) {
    return { ok: false, error: 'Invalid or tampered OTP session. Please request a new OTP.' };
  }
  if (Date.now() > payload.expiresAt) {
    return { ok: false, error: 'OTP has expired. Please request a new OTP.' };
  }
  const cleanOtp = String(otp || '').trim();
  if (!/^\d{6}$/.test(cleanOtp)) {
    return { ok: false, error: 'Please enter a valid 6-digit OTP.' };
  }
  const candidateHash = hashOtp(cleanOtp, payload.phone, payload.issuedAt);
  const a = Buffer.from(candidateHash, 'hex');
  const b = Buffer.from(payload.otpHash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: 'Incorrect OTP. Please try again.' };
  }
  return { ok: true, payload };
}

export function maskIndianPhone(normalizedPhone: string): string {
  const digits = normalizeIndianPhone(normalizedPhone);
  if (!digits) return '';
  const last4 = digits.slice(-4);
  return `+91 ••••••${last4}`;
}

export function findActiveEmployeeForOtp(
  state: PortalState,
  identifier: string,
  loginStage: 'staff' | 'admin'
): { employee?: Employee; phone?: string; error?: string } {
  const clean = String(identifier || '').trim().toLowerCase();
  const normInputPhone = normalizeIndianPhone(identifier);

  if (!clean) {
    return { error: 'Please enter your User ID, Emp Code, or registered mobile number.' };
  }

  if (loginStage === 'admin') {
    const adm = state.superAdminAuth;
    const matchesAdminId =
      clean === adm.id.toLowerCase() || clean === adm.displayId.toLowerCase();
    const adminEmp = state.employees.find(
      (e) =>
        e.id.toLowerCase() === adm.id.toLowerCase() ||
        (normInputPhone && normalizeIndianPhone(e.phone) === normInputPhone && (e.role === 'Owner' || e.role === 'Super Admin'))
    );
    if (!matchesAdminId && !adminEmp) {
      return { error: 'Admin account not found.' };
    }
    const phone = normalizeIndianPhone(adminEmp?.phone);
    if (!phone || phone.length < 12) {
      return {
        error:
          'No WhatsApp number is saved for this Admin account. Please use Password login or ask Admin to add your WhatsApp number.',
      };
    }
    return {
      employee: adminEmp || {
        id: adm.id,
        displayId: adm.displayId,
        empCode: 'ADMIN',
        name: 'Jatin Khatri',
        phone,
        role: 'Super Admin',
        department: 'Clinic Super Admin • Exempt (No Punch Required)',
        monthlySalary: 0,
        shiftStart: '',
        shiftEnd: '',
        weekOffDay: 'Sunday',
        joinDate: '2024-01-01',
        passwordHash: '',
        salt: '',
      },
      phone,
    };
  }

  const emp = state.employees.find((x) => {
    if (
      x.id.toLowerCase() === clean ||
      x.displayId.toLowerCase() === clean ||
      x.empCode.toLowerCase() === clean
    ) {
      return true;
    }
    if (normInputPhone && normInputPhone.length >= 12) {
      return normalizeIndianPhone(x.phone) === normInputPhone;
    }
    return false;
  });

  if (!emp) {
    return { error: 'Active employee not found for this User ID, Emp Code, or mobile number.' };
  }

  const phone = normalizeIndianPhone(emp.phone);
  if (!phone || phone.length < 12) {
    return {
      error:
        'WhatsApp number is not registered for this account. Please use Password login or ask Admin to add your WhatsApp number.',
    };
  }

  return { employee: emp, phone };
}

export function buildSessionUserFromEmployee(emp: Employee): SessionUser {
  return {
    id: emp.id,
    displayId: emp.displayId,
    empCode: emp.empCode,
    name: emp.name,
    role: emp.role,
    department: emp.department,
    shiftStart: emp.shiftStart,
    shiftEnd: emp.shiftEnd,
    weekOffDay: emp.weekOffDay,
    joinDate: emp.joinDate,
  };
}

export function checkAndSetCooldown(phone: string): number {
  const now = Date.now();
  const prev = cooldownMap.get(phone) || 0;
  const elapsedSec = Math.floor((now - prev) / 1000);
  if (prev && elapsedSec < OTP_RESEND_COOLDOWN_SECONDS) {
    return OTP_RESEND_COOLDOWN_SECONDS - elapsedSec;
  }
  cooldownMap.set(phone, now);
  return 0;
}

export async function issueAndSendWhatsAppOtp(params: {
  empId: string;
  loginStage: 'staff' | 'admin';
  phone: string;
}): Promise<{ ok: true; challengeToken: string; maskedPhone: string } | { ok: false; error: string; status: number }> {
  const baseUrl = String(process.env.OPENWA_BASE_URL || '').trim().replace(/\/+$/, '');
  const apiKey = String(process.env.OPENWA_API_KEY || '').trim();
  const appSlug = String(process.env.OPENWA_APP_SLUG || 'derma-portal').trim();

  if (!baseUrl || !apiKey) {
    return {
      ok: false,
      status: 503,
      error: 'WhatsApp OTP is not configured on the server. Please use Password login.',
    };
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const issuedAt = Date.now();
  const expiresAt = issuedAt + OTP_TTL_MS;
  const otpHash = hashOtp(otp, params.phone, issuedAt);
  const challengeToken = signPayload({
    empId: params.empId,
    loginStage: params.loginStage,
    phone: params.phone,
    otpHash,
    issuedAt,
    expiresAt,
  });

  const sendPath = String(process.env.OPENWA_SEND_PATH || '/api/v1/otp/send').trim();
  const endpoint = `${baseUrl}${sendPath.startsWith('/') ? '' : '/'}${sendPath}`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        phone: params.phone,
        to: params.phone,
        otp,
        code: otp,
        appSlug,
        app: appSlug,
        message: `Your Derma Redefined login OTP is ${otp}. Valid for 5 minutes.`,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        status: 502,
        error: `Failed to deliver WhatsApp OTP (${res.status}). ${errText || 'Please use Password login.'}`,
      };
    }

    return {
      ok: true,
      challengeToken,
      maskedPhone: maskIndianPhone(params.phone),
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error:
        err instanceof Error
          ? `WhatsApp OTP delivery failed: ${err.message}`
          : 'WhatsApp OTP delivery failed. Please use Password login.',
    };
  }
}
