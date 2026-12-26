import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';
import {
  extractEmployeePhone,
  normalizeEmail,
  normalizeIndianPhone,
  phoneDigitsMatch,
} from './attendance-engine';
import type { Employee, PortalState, SessionUser } from './types';

export type OtpChannel = 'email' | 'whatsapp';

const OTP_TTL_MS = 5 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 10 * 60 * 1000;
export const OTP_RESEND_COOLDOWN_SECONDS = 30;

interface OtpChallengePayload {
  empId: string;
  loginStage: 'staff' | 'admin';
  channel: OtpChannel;
  destination: string;
  tenantSlug?: string;
  companyName?: string;
  otpHash: string;
  issuedAt: number;
  expiresAt: number;
}

interface PasswordResetPayload {
  jti: string;
  empId: string;
  loginStage: 'staff' | 'admin';
  destination: string;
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

function pickFirstNonEmptyEnv(
  entries: Array<[string, string | undefined]>,
  defaultValue = ''
): { value: string; source: string } {
  for (const [name, raw] of entries) {
    const trimmed = String(raw || '').trim();
    if (trimmed) return { value: trimmed, source: name };
  }
  return { value: defaultValue, source: 'default' };
}

function resolveOpenWaConfig() {
  const baseUrlPick = pickFirstNonEmptyEnv(
    [
      ['WHATSAPP_OTP_BASE_URL', process.env.WHATSAPP_OTP_BASE_URL],
      ['OPENWA_OTP_URL', process.env.OPENWA_OTP_URL],
      ['OPENWA_BASE_URL', process.env.OPENWA_BASE_URL],
      ['OPENWA_GATEWAY_URL', process.env.OPENWA_GATEWAY_URL],
    ],
    'https://openwa-otp-ccdj.onrender.com'
  );
  const apiKeyPick = pickFirstNonEmptyEnv([
    ['WHATSAPP_OTP_API_KEY', process.env.WHATSAPP_OTP_API_KEY],
    ['OPENWA_OTP_API_KEY', process.env.OPENWA_OTP_API_KEY],
    ['OPENWA_API_KEY', process.env.OPENWA_API_KEY],
  ]);
  const appSlugPick = pickFirstNonEmptyEnv(
    [
      ['WHATSAPP_OTP_APP_SLUG', process.env.WHATSAPP_OTP_APP_SLUG],
      ['OPENWA_OTP_APP_SLUG', process.env.OPENWA_OTP_APP_SLUG],
      ['OPENWA_APP_SLUG', process.env.OPENWA_APP_SLUG],
    ],
    ''
  );

  return {
    baseUrl: baseUrlPick.value.replace(/\/+$/, ''),
    baseUrlSource: baseUrlPick.source,
    apiKey: apiKeyPick.value,
    apiKeySource: apiKeyPick.source,
    appSlug: appSlugPick.value,
    appSlugSource: appSlugPick.source,
  };
}

function getOtpSecret(): string {
  const openWa = resolveOpenWaConfig();
  return (
    process.env.OTP_SIGNING_SECRET ||
    openWa.apiKey ||
    process.env.SMTP_PASS ||
    'derma-otp-dev-signing-secret'
  );
}

function hashOtp(otp: string, destination: string, issuedAt: number): string {
  return crypto
    .createHmac('sha256', getOtpSecret())
    .update(`${otp}:${destination}:${issuedAt}`)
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
  destination: string
): string {
  const now = Date.now();
  const payload: PasswordResetPayload = {
    jti: crypto.randomUUID(),
    empId,
    loginStage,
    destination,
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

export async function verifyOtpAgainstChallenge(
  otp: string,
  token: string
): Promise<{ ok: true; payload: OtpChallengePayload } | { ok: false; error: string }> {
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

  if (payload.channel === 'whatsapp') {
    const {
      baseUrl,
      baseUrlSource,
      apiKey,
      apiKeySource,
      appSlug,
      appSlugSource,
    } = resolveOpenWaConfig();

    if (!baseUrl || !apiKey) {
      console.warn('[OpenWA-OTP]', {
        action: 'verify',
        baseUrlSource,
        apiKeySource,
        apiKeyPresent: Boolean(apiKey),
        apiKeyLength: apiKey.length,
      });
      return {
        ok: false,
        error: 'WhatsApp OTP is not configured on the server.',
      };
    }

    const defaultVerifyPath = appSlug
      ? `/api/v1/apps/${encodeURIComponent(appSlug)}/verify-otp`
      : '/api/v1/verify-otp';
    const verifyPath = String(process.env.OPENWA_VERIFY_PATH || defaultVerifyPath).trim();
    const endpoint = `${baseUrl}${verifyPath.startsWith('/') ? '' : '/'}${verifyPath}`;
    const digits = payload.destination.replace(/\D/g, '');
    const phone10 = digits.length >= 10 ? digits.slice(-10) : digits;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);

    console.info('[OpenWA-OTP]', {
      action: 'verify',
      endpoint,
      appSlug: appSlug || null,
      appSlugSource,
      baseUrlSource,
      apiKeySource,
      apiKeyPresent: true,
      apiKeyLength: apiKey.length,
    });

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
        },
        body: JSON.stringify({
          phone: phone10,
          otp: cleanOtp,
          tenantSlug: payload.tenantSlug || 'workspace',
          companyName: payload.companyName || 'Attendance Operations Portal',
        }),
      });
      const ct = res.headers.get('content-type') || '';
      const rawBody = await res.text().catch(() => '');
      if (!res.ok) {
        console.error('[OpenWA-OTP] request failed', {
          action: 'verify',
          endpoint,
          status: res.status,
          appSlug: appSlug || null,
          appSlugSource,
          baseUrlSource,
          apiKeySource,
          apiKeyLength: apiKey.length,
        });
        return {
          ok: false,
          error: extractSafeUpstreamError(
            res.status,
            ct,
            rawBody,
            'WhatsApp OTP verify',
            'Incorrect or expired OTP'
          ),
        };
      }
      if (ct.includes('application/json') || rawBody.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(rawBody) as { ok?: boolean; valid?: boolean; error?: string };
          if (parsed.ok === false || parsed.valid === false) {
            return {
              ok: false,
              error: sanitizePlainErrorText(parsed.error || 'Incorrect OTP. Please try again.'),
            };
          }
        } catch {
          // treat 200 OK as verified
        }
      }
      return { ok: true, payload };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return { ok: false, error: 'WhatsApp OTP verification timed out. Please try again.' };
      }
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'WhatsApp OTP verification failed.',
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  const candidateHash = hashOtp(cleanOtp, payload.destination, payload.issuedAt);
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
  return `+91 ••••••${digits.slice(-4)}`;
}

export function maskEmail(email: string): string {
  const clean = normalizeEmail(email);
  if (!clean) return '';
  const [local, domain] = clean.split('@');
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}•••@${domain}`;
}

export function maskDestination(channel: OtpChannel, destination: string): string {
  return channel === 'email' ? maskEmail(destination) : maskIndianPhone(destination);
}

export function findActiveEmployeeForOtp(
  state: PortalState,
  identifier: string,
  loginStage: 'staff' | 'admin',
  channel: OtpChannel = 'email'
): { employee?: Employee; destination?: string; error?: string } {
  const clean = String(identifier || '').trim().toLowerCase();
  const normInputPhone = normalizeIndianPhone(identifier);
  const normInputEmail = normalizeEmail(identifier);

  if (!clean) {
    return {
      error:
        channel === 'email'
          ? 'Please enter your User ID, Emp Code, or registered Email.'
          : 'Please enter your User ID, Emp Code, or registered Mobile.',
    };
  }

  let matched: Employee | undefined;

  if (loginStage === 'admin') {
    const adm = state.superAdminAuth;
    const matchesAdminId =
      clean === adm.id.toLowerCase() || clean === adm.displayId.toLowerCase();
    const adminEmp = state.employees.find((e) => {
      const isPrivileged = e.role === 'Owner' || e.role === 'Super Admin';
      if (!isPrivileged) return false;
      const empPhone = extractEmployeePhone(e as unknown as Record<string, unknown>);
      return (
        e.id.toLowerCase() === clean ||
        e.displayId.toLowerCase() === clean ||
        e.empCode.toLowerCase() === clean ||
        (normInputEmail && normalizeEmail(e.email) === normInputEmail) ||
        (normInputPhone && phoneDigitsMatch(empPhone, normInputPhone)) ||
        (matchesAdminId && e.id.toLowerCase() === adm.id.toLowerCase())
      );
    });
    if (!matchesAdminId && !adminEmp) {
      return { error: 'Admin account not found.' };
    }
    matched = adminEmp || {
      id: adm.id,
      displayId: adm.displayId,
      empCode: 'ADMIN',
      name: 'Workspace Admin',
      email: normalizeEmail(adm.id) || undefined,
      role: 'Super Admin',
      department: 'Clinic Super Admin • Exempt (No Punch Required)',
      monthlySalary: 0,
      shiftStart: '',
      shiftEnd: '',
      weekOffDay: 'Sunday',
      joinDate: '2024-01-01',
      passwordHash: '',
      salt: '',
    };
  } else {
    matched = state.employees.find((x) => {
      if (
        x.id.toLowerCase() === clean ||
        x.displayId.toLowerCase() === clean ||
        x.empCode.toLowerCase() === clean
      ) {
        return true;
      }
      if (normInputEmail && normalizeEmail(x.email) === normInputEmail) {
        return true;
      }
      const empPhone = extractEmployeePhone(x as unknown as Record<string, unknown>);
      if (normInputPhone && empPhone && phoneDigitsMatch(empPhone, normInputPhone)) {
        return true;
      }
      return false;
    });

    if (!matched) {
      return {
        error:
          channel === 'email'
            ? 'Active employee not found for this User ID, Emp Code, or Email.'
            : 'Active employee not found for this User ID, Emp Code, or Mobile.',
      };
    }
  }

  if (channel === 'email') {
    const email = normalizeEmail(matched.email);
    if (!email) {
      return {
        error:
          'Email address is not registered for this account. Please try WhatsApp OTP, use Password login, or ask Admin to add your email.',
      };
    }
    return { employee: matched, destination: email };
  }

  const phone = extractEmployeePhone(matched as unknown as Record<string, unknown>);
  if (!phone || phone.length < 10) {
    return {
      error:
        'WhatsApp number is not registered for this account. Please try Email OTP, use Password login, or ask Admin to add your WhatsApp number.',
    };
  }

  const formattedRecipient =
    phone.length === 10 ? `91${phone}` : phone;

  return { employee: matched, destination: formattedRecipient };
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

export function checkAndSetCooldown(cooldownKey: string): number {
  const now = Date.now();
  const prev = cooldownMap.get(cooldownKey) || 0;
  const elapsedSec = Math.floor((now - prev) / 1000);
  if (prev && elapsedSec < OTP_RESEND_COOLDOWN_SECONDS) {
    return OTP_RESEND_COOLDOWN_SECONDS - elapsedSec;
  }
  cooldownMap.set(cooldownKey, now);
  return 0;
}

async function sendSmtpRaw(params: {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
  to: string;
  subject: string;
  text: string;
}): Promise<void> {
  const useImplicitTls = params.port === 465;

  return new Promise((resolve, reject) => {
    let socket: net.Socket | tls.TLSSocket = useImplicitTls
      ? tls.connect({ host: params.host, port: params.port, servername: params.host })
      : net.connect({ host: params.host, port: params.port });

    let buffer = '';
    let step = 0;
    let settled = false;

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      try {
        socket.end();
      } catch {
        // ignore
      }
      if (err) reject(err);
      else resolve();
    };

    const sendLine = (line: string) => {
      socket.write(`${line}\r\n`);
    };

    const attachHandlers = (s: net.Socket | tls.TLSSocket) => {
      s.setTimeout(12000, () => finish(new Error('SMTP connection timed out')));
      s.on('error', (err) => finish(err));
      s.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line) continue;
          const code = Number(line.slice(0, 3));
          const isMultiline = line[3] === '-';
          if (isMultiline) continue;

          if (code >= 400) {
            finish(new Error(`SMTP error ${code}: ${line}`));
            return;
          }

          if (step === 0 && code === 220) {
            step = 1;
            sendLine('EHLO derma-portal');
          } else if (step === 1 && code === 250) {
            if (!useImplicitTls) {
              step = 2;
              sendLine('STARTTLS');
            } else {
              step = 3;
              sendLine('AUTH LOGIN');
            }
          } else if (step === 2 && code === 220) {
            step = 3;
            const upgraded = tls.connect({
              socket: s,
              servername: params.host,
            });
            socket = upgraded;
            attachHandlers(upgraded);
            sendLine('EHLO derma-portal');
          } else if (step === 3 && code === 250) {
            step = 4;
            sendLine('AUTH LOGIN');
          } else if ((step === 3 || step === 4) && code === 334) {
            if (step === 3) step = 4;
            if (buffer === '' && line.toLowerCase().includes('vxnlcm5hbwu')) {
              sendLine(Buffer.from(params.user, 'utf8').toString('base64'));
            } else if (line.toLowerCase().includes('cgfzc3dvcmq')) {
              step = 5;
              sendLine(Buffer.from(params.pass, 'utf8').toString('base64'));
            } else {
              step = 5;
              sendLine(Buffer.from(params.user, 'utf8').toString('base64'));
            }
          } else if (step === 5 && code === 334) {
            step = 6;
            sendLine(Buffer.from(params.pass, 'utf8').toString('base64'));
          } else if ((step === 5 || step === 6) && code === 235) {
            step = 7;
            sendLine(`MAIL FROM:<${params.from}>`);
          } else if (step === 7 && code === 250) {
            step = 8;
            sendLine(`RCPT TO:<${params.to}>`);
          } else if (step === 8 && (code === 250 || code === 251)) {
            step = 9;
            sendLine('DATA');
          } else if (step === 9 && code === 354) {
            step = 10;
            const body = [
              `From: ${params.from}`,
              `To: ${params.to}`,
              `Subject: ${params.subject}`,
              'MIME-Version: 1.0',
              'Content-Type: text/plain; charset=UTF-8',
              '',
              params.text,
              '.',
            ].join('\r\n');
            socket.write(`${body}\r\n`);
          } else if (step === 10 && code === 250) {
            step = 11;
            sendLine('QUIT');
            finish();
          }
        }
      });
    };

    attachHandlers(socket);
  });
}

function sanitizePlainErrorText(raw: string, maxLen = 220): string {
  const stripped = String(raw || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!stripped) return '';
  return stripped.length > maxLen ? `${stripped.slice(0, maxLen)}…` : stripped;
}

function extractSafeUpstreamError(
  status: number,
  contentType: string,
  rawBody: string,
  serviceLabel: string,
  fallback: string
): string {
  const ct = String(contentType || '').toLowerCase();
  const body = String(rawBody || '').trim();
  const looksLikeMarkup =
    ct.includes('text/html') ||
    ct.includes('image/svg') ||
    /^\s*<(?:!doctype|html|head|body|svg|xml|script|style)/i.test(body) ||
    /<(?:html|svg|head|body|favicon)/i.test(body);

  if (looksLikeMarkup) {
    return `${serviceLabel} returned HTTP ${status} (gateway may be waking up or temporarily unavailable). Please try again in a few seconds or use Email OTP / Password login.`;
  }

  if (ct.includes('application/json') || body.startsWith('{')) {
    try {
      const parsed = JSON.parse(body) as { error?: unknown; message?: unknown };
      const msg = sanitizePlainErrorText(
        String(parsed?.error || parsed?.message || '')
      );
      if (msg) return `${serviceLabel} (${status}): ${msg}`;
    } catch {
      // fall through
    }
  }

  const clean = sanitizePlainErrorText(body);
  return clean ? `${serviceLabel} (${status}): ${clean}` : `${fallback} (${status})`;
}

async function sendEmailOtp(params: {
  to: string;
  otp: string;
  empName: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const subject = 'Your Attendance Portal Login OTP';
  const text = `Hello ${params.empName},\n\nYour 6-digit OTP for Attendance Operations Portal is: ${params.otp}\n\nThis OTP is valid for 5 minutes. Do not share it with anyone.`;

  const resendKey = String(process.env.RESEND_API_KEY || '').trim();
  const brevoKey = String(process.env.BREVO_API_KEY || '').trim();
  const smtpHost = String(process.env.SMTP_HOST || '').trim();
  const smtpPort = Number(process.env.SMTP_PORT || 587);
  const smtpUser = String(process.env.SMTP_USER || '').trim();
  const smtpPass = String(process.env.SMTP_PASS || '').trim();
  const smtpFrom = String(process.env.SMTP_FROM || smtpUser || 'noreply@workspace.local').trim();

  if (resendKey) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${resendKey}`,
        },
        body: JSON.stringify({ from: smtpFrom, to: [params.to], subject, text }),
      });
      if (!res.ok) {
        const ct = res.headers.get('content-type') || '';
        const msg = await res.text().catch(() => '');
        return {
          ok: false,
          status: res.status >= 500 ? 502 : res.status,
          error: extractSafeUpstreamError(res.status, ct, msg, 'Email OTP', 'Email delivery failed'),
        };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        status: 502,
        error: err instanceof Error ? err.message : 'Email delivery failed.',
      };
    }
  }

  if (brevoKey) {
    try {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-key': brevoKey,
        },
        body: JSON.stringify({
          sender: { email: smtpFrom, name: 'Attendance Operations Portal' },
          to: [{ email: params.to, name: params.empName }],
          subject,
          textContent: text,
        }),
      });
      if (!res.ok) {
        const ct = res.headers.get('content-type') || '';
        const msg = await res.text().catch(() => '');
        return {
          ok: false,
          status: res.status >= 500 ? 502 : res.status,
          error: extractSafeUpstreamError(res.status, ct, msg, 'Brevo Email', 'Brevo email delivery failed'),
        };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        status: 502,
        error: err instanceof Error ? err.message : 'Brevo email delivery failed.',
      };
    }
  }

  if (smtpHost && smtpUser && smtpPass) {
    try {
      await sendSmtpRaw({
        host: smtpHost,
        port: smtpPort,
        user: smtpUser,
        pass: smtpPass,
        from: smtpFrom,
        to: params.to,
        subject,
        text,
      });
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        status: 502,
        error: err instanceof Error ? `SMTP delivery failed: ${err.message}` : 'SMTP delivery failed.',
      };
    }
  }

  return {
    ok: false,
    status: 503,
    error: 'Email OTP is not configured on the server. Please try WhatsApp OTP or Password login.',
  };
}

async function sendWhatsAppOtp(params: {
  phone: string;
  otp: string;
  tenantSlug?: string;
  companyName?: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const {
    baseUrl,
    baseUrlSource,
    apiKey,
    apiKeySource,
    appSlug,
    appSlugSource,
  } = resolveOpenWaConfig();

  if (!baseUrl || !apiKey) {
    console.warn('[OpenWA-OTP]', {
      action: 'send',
      baseUrlSource,
      apiKeySource,
      apiKeyPresent: Boolean(apiKey),
      apiKeyLength: apiKey.length,
    });
    return {
      ok: false,
      status: 503,
      error: 'WhatsApp OTP is not configured on the server. Please try Email OTP or Password login.',
    };
  }

  const defaultPath = appSlug
    ? `/api/v1/apps/${encodeURIComponent(appSlug)}/send-otp`
    : '/api/v1/send-otp';
  const sendPath = String(process.env.OPENWA_SEND_PATH || defaultPath).trim();
  const endpoint = `${baseUrl}${sendPath.startsWith('/') ? '' : '/'}${sendPath}`;
  const digits = normalizeIndianPhone(params.phone).replace(/\D/g, '');
  const phone10 = digits.length >= 10 ? digits.slice(-10) : digits;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

  console.info('[OpenWA-OTP]', {
    action: 'send',
    endpoint,
    appSlug: appSlug || null,
    appSlugSource,
    baseUrlSource,
    apiKeySource,
    apiKeyPresent: true,
    apiKeyLength: apiKey.length,
  });

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
      },
      body: JSON.stringify({
        phone: phone10,
        tenantSlug: params.tenantSlug || 'workspace',
        companyName: params.companyName || 'Attendance Operations Portal',
      }),
    });

    if (!res.ok) {
      console.error('[OpenWA-OTP] request failed', {
        action: 'send',
        endpoint,
        status: res.status,
        appSlug: appSlug || null,
        appSlugSource,
        baseUrlSource,
        apiKeySource,
        apiKeyLength: apiKey.length,
      });
      const ct = res.headers.get('content-type') || '';
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        status: res.status === 504 ? 504 : res.status >= 500 ? 502 : 502,
        error: extractSafeUpstreamError(
          res.status,
          ct,
          errText,
          'WhatsApp OTP gateway',
          'Failed to deliver WhatsApp OTP'
        ),
      };
    }

    return { ok: true };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        status: 504,
        error:
          'WhatsApp OTP gateway timed out after 25s (gateway may be waking up). Please try again or use Email OTP / Password login.',
      };
    }
    return {
      ok: false,
      status: 502,
      error:
        err instanceof Error
          ? `WhatsApp OTP delivery failed: ${err.message}`
          : 'WhatsApp OTP delivery failed. Please try Email OTP or Password login.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function issueAndSendOtp(params: {
  empId: string;
  empName: string;
  loginStage: 'staff' | 'admin';
  channel: OtpChannel;
  destination: string;
  tenantSlug?: string;
  companyName?: string;
}): Promise<
  | { ok: true; challengeToken: string; maskedDestination: string; channel: OtpChannel }
  | { ok: false; error: string; status: number }
> {
  const otp = String(crypto.randomInt(100000, 1000000));
  const issuedAt = Date.now();
  const expiresAt = issuedAt + OTP_TTL_MS;
  const otpHash = hashOtp(otp, params.destination, issuedAt);
  const challengeToken = signPayload({
    empId: params.empId,
    loginStage: params.loginStage,
    channel: params.channel,
    destination: params.destination,
    tenantSlug: params.tenantSlug,
    companyName: params.companyName,
    otpHash,
    issuedAt,
    expiresAt,
  });

  const delivered =
    params.channel === 'email'
      ? await sendEmailOtp({ to: params.destination, otp, empName: params.empName })
      : await sendWhatsAppOtp({
          phone: params.destination,
          otp,
          tenantSlug: params.tenantSlug,
          companyName: params.companyName,
        });

  if (!delivered.ok) {
    return delivered;
  }

  return {
    ok: true,
    channel: params.channel,
    challengeToken,
    maskedDestination: maskDestination(params.channel, params.destination),
  };
}
