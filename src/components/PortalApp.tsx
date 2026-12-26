'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  LogOut,
  Moon,
  RotateCcw,
  Sparkles,
  Sun,
  Upload,
  Users,
} from 'lucide-react';
import {
  ATTENDANCE_TRACKED_ROLES,
  DEFAULT_CYCLE_MONTH,
  getIstNowTimeHHMM,
  getIstTodayYmd,
  ROLE_RANK,
} from '@/lib/clinic-config';
import {
  calculateLeaveBalances,
  calculateMonthlySalaryReport,
  canActorIssueLetter,
  estimatePasswordStrength,
  extractEmployeePhone,
  getChecklistAccessMode,
  getStaffCounts,
  normalizeDateToYmd,
  normalizeEmail,
  resolveEffectiveCycleCutoff,
  verifyPassword,
} from '@/lib/attendance-engine';
import { buildFullPortalBackup } from '@/lib/backup';
import { buildInitialPortalState } from '@/lib/clinic-seed';
import { type GpsPayload, validateClinicGeofencePunch } from '@/lib/geofence';
import { getDefaultLanguageForUser, tr } from '@/lib/i18n';
import { stripDemoRecordsFromState } from '@/lib/live-import';
import { getTierEntitlements } from '@/lib/entitlements';
import {
  calculatePlanCheckout,
  formatInr,
  SETUP_FEE_INR,
  SUBSCRIPTION_PLANS,
  type BillingCycle,
} from '@/lib/pricing';
import { resolveTenantBranding } from '@/lib/tenant';
import { WhatsAppTopicButton } from './WhatsAppTopicSupport';
import type {
  AttendanceRecord,
  AttendanceStatus,
  Employee,
  LanguageCode,
  LeaveRequest,
  LeaveType,
  NavTabId,
  PortalState,
  RoleVisibilityFlags,
  RoomChecklistEntry,
  SessionUser,
  UploadedAttachment,
  VisibilityRoleKey,
} from '@/lib/types';
import { AdBanner } from './AdBanner';
import { ChecklistSection } from './ChecklistSection';
import { type ActiveDocumentModal, DocumentModals } from './DocumentModals';
import { ExpandPillNav } from './ExpandPillNav';
import { InstallBanner } from './InstallBanner';
import { LeavesSection } from './LeavesSection';
import { PasswordStrengthBlock } from './PasswordStrengthBlock';
import { PunchSection } from './PunchSection';
import { ReportsSection } from './ReportsSection';
import { SaasBrandMark } from './SaasBrandMark';
import { StaffOnboardingSection } from './StaffOnboardingSection';

const LOCAL_STATE_KEY = 'derma_portal_v1_state';
const LOCAL_SESSION_KEY = 'derma_portal_v1_session';
const LOCAL_THEME_KEY = 'derma_portal_v1_theme';

function sanitizeClientError(raw: unknown, fallback: string): string {
  const str = String(raw ?? '').trim();
  if (!str) return fallback;
  if (/^\s*<(?:!doctype|html|head|body|svg|xml|script|style)/i.test(str) || /<(?:html|svg|head|body|favicon)/i.test(str)) {
    return fallback;
  }
  const plain = str.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!plain) return fallback;
  return plain.length > 220 ? `${plain.slice(0, 220)}…` : plain;
}

async function postJsonWithTimeout<T>(
  url: string,
  payload: unknown,
  timeoutMs = 30000
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const rawText = await res.text().catch(() => '');
    if (ct.includes('text/html') || /^\s*<(?:!doctype|html|svg)/i.test(rawText)) {
      return {
        ok: false,
        status: res.status || 502,
        data: null,
        error: `Gateway returned HTTP ${res.status || 502} (server may be waking up). Please try again in a few seconds or use Email OTP / Password login.`,
      };
    }
    try {
      const parsed = JSON.parse(rawText) as T & { error?: string };
      return {
        ok: res.ok,
        status: res.status,
        data: parsed,
        error: parsed?.error ? sanitizeClientError(parsed.error, 'Request failed.') : undefined,
      };
    } catch {
      return {
        ok: false,
        status: res.status || 500,
        data: null,
        error: sanitizeClientError(rawText, `Unexpected server response (${res.status || 500}).`),
      };
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        status: 504,
        data: null,
        error: 'Request timed out after 30s (gateway may be waking up). Please try again or use Email OTP / Password login.',
      };
    }
    return {
      ok: false,
      status: 0,
      data: null,
      error: 'Network error while contacting server. Please try again.',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export function PortalApp({
  initialState,
  appsScriptConfigured = false,
  initialStealthSession = null,
}: {
  initialState: PortalState;
  appsScriptConfigured?: boolean;
  initialStealthSession?: SessionUser | null;
}) {
  const tenantSlug = resolveTenantBranding(initialState.tenant).slug;
  const localStateKey = `${LOCAL_STATE_KEY}_${tenantSlug}`;
  const localSessionKey = `${LOCAL_SESSION_KEY}_${tenantSlug}`;

  const importInputRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<PortalState>(() => stripDemoRecordsFromState(initialState));
  const tenant = resolveTenantBranding(initialState.tenant || state.tenant);
  const entitlements = getTierEntitlements(tenant.planTier);
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(initialStealthSession);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [lang, setLang] = useState<LanguageCode>('en');
  const [langManualOverride, setLangManualOverride] = useState(false);
  const [cycleMonth, setCycleMonth] = useState(DEFAULT_CYCLE_MONTH);
  const [activeTab, setActiveTab] = useState<NavTabId>('all');
  const [docModal, setDocModal] = useState<ActiveDocumentModal>(null);
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [planModalCycle, setPlanModalCycle] = useState<BillingCycle>('6m');
  const [tenantBranches, setTenantBranches] = useState<Array<{ id: string; name: string; address?: string }>>([]);
  const [newBranchName, setNewBranchName] = useState('');
  const [newBranchAddress, setNewBranchAddress] = useState('');
  const [branchBusy, setBranchBusy] = useState(false);
  const [branchError, setBranchError] = useState('');
  const [toast, setToast] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);

  // Login form state (credentials must be entered explicitly; no prefilled bypass)
  const [loginStage, setLoginStage] = useState<'staff' | 'admin'>('staff');
  const [loginAuthMode, setLoginAuthMode] = useState<'password' | 'otp'>('password');
  const [otpChannel, setOtpChannel] = useState<'email' | 'whatsapp'>('email');
  const [loginId, setLoginId] = useState('');
  const [loginPw, setLoginPw] = useState('');
  const [showLoginPw, setShowLoginPw] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpChallengeToken, setOtpChallengeToken] = useState('');
  const [otpMaskedPhone, setOtpMaskedPhone] = useState('');
  const [otpResendSeconds, setOtpResendSeconds] = useState(0);
  const [otpBusy, setOtpBusy] = useState(false);

  // Forgot Password 3-step modal state
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotStep, setForgotStep] = useState<1 | 2 | 3 | 4>(1);
  const [forgotChannel, setForgotChannel] = useState<'email' | 'whatsapp'>('email');
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotChallengeToken, setForgotChallengeToken] = useState('');
  const [forgotMaskedPhone, setForgotMaskedPhone] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotResetToken, setForgotResetToken] = useState('');
  const [forgotNewPw, setForgotNewPw] = useState('');
  const [forgotConfirmPw, setForgotConfirmPw] = useState('');
  const [forgotResendSeconds, setForgotResendSeconds] = useState(0);
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotError, setForgotError] = useState('');
  const [forgotSuccessMsg, setForgotSuccessMsg] = useState('');

  useEffect(() => {
    if (forgotResendSeconds <= 0) return;
    const timer = window.setTimeout(() => {
      setForgotResendSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [forgotResendSeconds]);

  const openForgotModal = () => {
    setForgotOpen(true);
    setForgotStep(1);
    setForgotChannel('email');
    setForgotIdentifier(loginId.trim());
    setForgotChallengeToken('');
    setForgotMaskedPhone('');
    setForgotOtp('');
    setForgotResetToken('');
    setForgotNewPw('');
    setForgotConfirmPw('');
    setForgotResendSeconds(0);
    setForgotBusy(false);
    setForgotError('');
    setForgotSuccessMsg('');
  };

  useEffect(() => {
    if (otpResendSeconds <= 0) return;
    const timer = window.setTimeout(() => {
      setOtpResendSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [otpResendSeconds]);

  const resetOtpFlow = () => {
    setOtpCode('');
    setOtpChallengeToken('');
    setOtpMaskedPhone('');
    setOtpResendSeconds(0);
    setOtpBusy(false);
  };

  useEffect(() => {
    if (!planModalOpen || !tenant.id || tenant.id === 'default-tenant') return;
    fetch(`/api/branches?tenantId=${encodeURIComponent(tenant.id)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d: { ok?: boolean; branches?: Array<{ id: string; name: string; address?: string }> }) => {
        if (d?.ok && Array.isArray(d.branches)) {
          setTenantBranches(d.branches);
        }
      })
      .catch(() => {});
  }, [planModalOpen, tenant.id]);

  const showToast = (text: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ text, kind });
    window.setTimeout(() => {
      setToast((cur) => (cur?.text === text ? null : cur));
    }, 3400);
  };

  // Hydrate theme, saved local state / server JSON state & session
  useEffect(() => {
    const savedTheme = window.localStorage.getItem(LOCAL_THEME_KEY);
    if (savedTheme === 'dark' || savedTheme === 'light') {
      setTheme(savedTheme);
      document.documentElement.setAttribute('data-theme', savedTheme);
    }

    const savedStateRaw = window.localStorage.getItem(localStateKey);
    if (savedStateRaw) {
      try {
        const parsed = JSON.parse(savedStateRaw) as PortalState;
        if (parsed && Array.isArray(parsed.employees)) {
          const cleaned = stripDemoRecordsFromState({
            ...parsed,
            tenant: resolveTenantBranding(initialState.tenant || parsed.tenant),
            superAdminAuth: initialState.employees.length > 0 ? initialState.superAdminAuth : parsed.superAdminAuth,
            employees:
              parsed.employees.length > 0 ? parsed.employees : initialState.employees,
          });
          setState(cleaned);
          window.localStorage.setItem(localStateKey, JSON.stringify(cleaned));
        }
      } catch {
        // ignore invalid local cache
      }
    } else if (tenantSlug === 'workspace') {
      fetch('/api/state')
        .then((r) => r.json())
        .then((res) => {
          if (res?.ok && res.state) {
            setState(
              stripDemoRecordsFromState({
                ...res.state,
                tenant: resolveTenantBranding(initialState.tenant || res.state.tenant),
              })
            );
          }
        })
        .catch(() => {});
    }

    const savedSess = window.localStorage.getItem(localSessionKey);
    if (savedSess) {
      try {
        const u = JSON.parse(savedSess) as SessionUser;
        if (u?.id) {
          setSessionUser(u);
          setLang(getDefaultLanguageForUser(u));
        }
      } catch {
        // ignore
      }
    }
  }, [initialState, localSessionKey, localStateKey, tenantSlug]);

  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    window.localStorage.setItem(LOCAL_THEME_KEY, next);
  };

  const persistState = (next: PortalState) => {
    setState(next);
    try {
      window.localStorage.setItem(localStateKey, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    fetch('/api/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: next }),
    }).catch(() => {});
  };

  const startSession = (user: SessionUser) => {
    setSessionUser(user);
    setLoginError('');
    window.localStorage.setItem(localSessionKey, JSON.stringify(user));
    if (!langManualOverride) {
      setLang(getDefaultLanguageForUser(user));
    }
    setActiveTab('all');
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    const cleanId = loginId.trim().toLowerCase();
    if (loginStage === 'admin') {
      const adm = state.superAdminAuth;
      const adminEmp = state.employees.find(
        (x) =>
          (x.role === 'Super Admin' || x.role === 'Owner') &&
          (x.id.toLowerCase() === cleanId ||
            x.displayId.toLowerCase() === cleanId ||
            x.empCode.toLowerCase() === cleanId ||
            (x.email && x.email.toLowerCase() === cleanId))
      );
      if (adminEmp && verifyPassword(loginPw, adminEmp.salt, adminEmp.passwordHash)) {
        startSession({
          id: adminEmp.id,
          displayId: adminEmp.displayId,
          empCode: adminEmp.empCode || 'ADMIN',
          name: adminEmp.name,
          role: 'Super Admin',
          department: adminEmp.department || 'Workspace Super Admin • Exempt (No Punch Required)',
          shiftStart: adminEmp.shiftStart || '',
          shiftEnd: adminEmp.shiftEnd || '',
          weekOffDay: adminEmp.weekOffDay || 'Sunday',
          joinDate: adminEmp.joinDate || '2024-01-01',
        });
        return;
      }
      if (
        (cleanId === adm.id.toLowerCase() || cleanId === adm.displayId.toLowerCase()) &&
        verifyPassword(loginPw, adm.salt, adm.passwordHash)
      ) {
        startSession({
          id: adm.id,
          displayId: adm.displayId,
          empCode: 'ADMIN',
          name: adm.name || 'Workspace Admin',
          role: 'Super Admin',
          department: 'Workspace Super Admin • Exempt (No Punch Required)',
          shiftStart: '',
          shiftEnd: '',
          weekOffDay: 'Sunday',
          joinDate: '2024-01-01',
        });
        return;
      }
    } else {
      const emp = state.employees.find(
        (x) =>
          x.id.toLowerCase() === cleanId ||
          x.displayId.toLowerCase() === cleanId ||
          x.empCode.toLowerCase() === cleanId ||
          (x.email && x.email.toLowerCase() === cleanId)
      );
      if (emp && verifyPassword(loginPw, emp.salt, emp.passwordHash)) {
        startSession({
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
        });
        return;
      }
    }

    // Fallback to server-side Supabase tenant auth
    const res = await postJsonWithTimeout<{
      ok?: boolean;
      error?: string;
      sessionUser?: SessionUser;
    }>(
      '/api/auth/login',
      { identifier: loginId, password: loginPw, loginStage, tenantSlug: tenant.slug },
      15000
    );
    if (res.ok && res.data?.ok && res.data.sessionUser) {
      startSession(res.data.sessionUser);
      return;
    }
    setLoginError(
      res.error ||
        res.data?.error ||
        (loginStage === 'admin' ? 'Invalid Admin ID or password.' : 'Employee ID not found.')
    );
  };

  const handleSendOtp = async () => {
    if (otpBusy) return;
    setLoginError('');
    setOtpBusy(true);
    try {
      const res = await postJsonWithTimeout<{
        ok?: boolean;
        error?: string;
        maskedDestination?: string;
        maskedPhone?: string;
        challengeToken?: string;
        cooldownSeconds?: number;
      }>('/api/auth/otp/send', { identifier: loginId, loginStage, channel: otpChannel, tenantSlug: tenant.slug }, 30000);
      const data = res.data;
      if (!res.ok || !data?.ok || !data.challengeToken) {
        if (data?.cooldownSeconds) setOtpResendSeconds(data.cooldownSeconds);
        setLoginError(sanitizeClientError(res.error || data?.error, 'Could not send OTP.'));
        return;
      }
      setOtpChallengeToken(data.challengeToken);
      setOtpMaskedPhone(data.maskedDestination || data.maskedPhone || '');
      setOtpResendSeconds(data.cooldownSeconds || 30);
      setOtpCode('');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otpBusy) return;
    setLoginError('');
    setOtpBusy(true);
    try {
      const res = await postJsonWithTimeout<{
        ok?: boolean;
        error?: string;
        sessionUser?: SessionUser;
      }>('/api/auth/otp/verify', { otp: otpCode, challengeToken: otpChallengeToken, tenantSlug: tenant.slug }, 20000);
      const data = res.data;
      if (!res.ok || !data?.ok || !data.sessionUser) {
        setLoginError(sanitizeClientError(res.error || data?.error, 'Invalid or expired OTP.'));
        return;
      }
      resetOtpFlow();
      startSession(data.sessionUser);
    } finally {
      setOtpBusy(false);
    }
  };

  const handleForgotSendOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (forgotBusy) return;
    setForgotError('');
    setForgotBusy(true);
    try {
      const res = await postJsonWithTimeout<{
        ok?: boolean;
        error?: string;
        maskedDestination?: string;
        maskedPhone?: string;
        challengeToken?: string;
        cooldownSeconds?: number;
      }>(
        '/api/auth/password-reset/send-otp',
        {
          identifier: forgotIdentifier,
          loginStage,
          channel: forgotChannel,
          tenantSlug: tenant.slug,
        },
        30000
      );
      const data = res.data;
      if (!res.ok || !data?.ok || !data.challengeToken) {
        if (data?.cooldownSeconds) setForgotResendSeconds(data.cooldownSeconds);
        setForgotError(
          sanitizeClientError(
            res.error || data?.error,
            'Could not send reset OTP. Please try the other channel or contact Admin.'
          )
        );
        return;
      }
      setForgotChallengeToken(data.challengeToken);
      setForgotMaskedPhone(data.maskedDestination || data.maskedPhone || '');
      setForgotResendSeconds(data.cooldownSeconds || 30);
      setForgotOtp('');
      setForgotStep(2);
    } finally {
      setForgotBusy(false);
    }
  };

  const handleForgotVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (forgotBusy) return;
    setForgotError('');
    setForgotBusy(true);
    try {
      const res = await postJsonWithTimeout<{
        ok?: boolean;
        error?: string;
        resetToken?: string;
      }>(
        '/api/auth/password-reset/verify-otp',
        { otp: forgotOtp, challengeToken: forgotChallengeToken },
        20000
      );
      const data = res.data;
      if (!res.ok || !data?.ok || !data.resetToken) {
        setForgotError(sanitizeClientError(res.error || data?.error, 'Invalid or expired OTP.'));
        return;
      }
      setForgotResetToken(data.resetToken);
      setForgotStep(3);
    } finally {
      setForgotBusy(false);
    }
  };

  const handleForgotConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (forgotBusy) return;
    setForgotError('');
    const strength = estimatePasswordStrength(forgotNewPw);
    if (forgotNewPw.length < 8 || strength.level < 2) {
      setForgotError(
        'Password must be at least 8 characters and include letters with numbers or symbols.'
      );
      return;
    }
    if (forgotNewPw !== forgotConfirmPw) {
      setForgotError('Passwords do not match.');
      return;
    }
    setForgotBusy(true);
    try {
      const res = await postJsonWithTimeout<{
        ok?: boolean;
        error?: string;
        message?: string;
      }>(
        '/api/auth/password-reset/confirm',
        {
          resetToken: forgotResetToken,
          newPassword: forgotNewPw,
          tenantSlug: tenant.slug,
        },
        20000
      );
      const data = res.data;
      if (!res.ok || !data?.ok) {
        setForgotError(sanitizeClientError(res.error || data?.error, 'Could not update password.'));
        return;
      }
      // Refresh local portal state from server so password login immediately recognizes the new hash
      const stateRes = await fetch('/api/state', { cache: 'no-store' }).catch(() => null);
      if (stateRes && stateRes.ok) {
        const sJson = (await stateRes.json().catch(() => null)) as { ok?: boolean; state?: PortalState } | null;
        if (sJson?.ok && sJson.state) {
          const cleaned = stripDemoRecordsFromState(sJson.state);
          setState(cleaned);
          window.localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(cleaned));
        }
      }
      setForgotSuccessMsg(
        data.message || 'Password updated successfully. Please sign in with your new password.'
      );
      setForgotStep(4);
    } finally {
      setForgotBusy(false);
    }
  };

  // Always hydrate live employee attributes (e.g. canonical shift) & explicit Super Admin exempt state
  const effectiveSessionUser = useMemo<SessionUser | null>(() => {
    if (!sessionUser) return null;
    if (sessionUser.role === 'Super Admin') {
      return {
        ...sessionUser,
        department: 'Clinic Super Admin • Exempt (No Punch Required)',
        shiftStart: '',
        shiftEnd: '',
      };
    }
    const liveEmp = state.employees.find(
      (e) => e.id.toLowerCase() === sessionUser.id.toLowerCase()
    );
    if (!liveEmp) return sessionUser;
    return {
      ...sessionUser,
      name: liveEmp.name,
      role: liveEmp.role,
      department:
        liveEmp.role === 'Owner'
          ? `${liveEmp.department} • Exempt (No Punch Required)`
          : liveEmp.department,
      shiftStart: liveEmp.shiftStart,
      shiftEnd: liveEmp.shiftEnd,
      weekOffDay: liveEmp.weekOffDay,
      joinDate: liveEmp.joinDate,
    };
  }, [sessionUser, state.employees]);

  const handleLogout = () => {
    setSessionUser(null);
    setLangManualOverride(false);
    setLang('en');
    window.localStorage.removeItem(LOCAL_SESSION_KEY);
  };

  const handleImportBackupFile = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      const backup = JSON.parse(text);
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backup, pushToGas: appsScriptConfigured }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        state?: PortalState;
        importSummary?: {
          staffAdded: number;
          attendanceAdded: number;
          leavesAdded: number;
          demoRecordsSkipped: number;
        };
      };
      if (!res.ok || !data?.ok || !data.state) {
        showToast(data?.error || 'Failed to import backup JSON.', 'err');
        return;
      }
      const cleaned = stripDemoRecordsFromState(data.state);
      setState(cleaned);
      window.localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(cleaned));
      const s = data.importSummary;
      showToast(
        s
          ? `Idempotent import complete (+${s.attendanceAdded} att, +${s.leavesAdded} leaves, ${s.demoRecordsSkipped} demo skipped).`
          : 'Live state synchronized.'
      );
    } catch {
      showToast('Invalid JSON backup file.', 'err');
    }
  };

  const handleResetDemo = async () => {
    const fresh = buildInitialPortalState();
    setState(fresh);
    window.localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(fresh));
    await fetch('/api/state', { method: 'DELETE' }).catch(() => {});
    showToast('Portal data reset to clean December 2026 clinic state.');
  };

  // Actions — client AND backend geofence enforcement before zone_verified = true
  const handlePunch = async (action: 'CHECK_IN' | 'CHECK_OUT', gps: GpsPayload) => {
    const actor = effectiveSessionUser;
    if (!actor) return;
    if (!ATTENDANCE_TRACKED_ROLES.includes(actor.role)) {
      showToast(
        `Exempt (No Punch Required): ${actor.role} accounts do not punch attendance.`,
        'err'
      );
      return;
    }
    const date = getIstTodayYmd();
    const nowTime = getIstNowTimeHHMM();

    // 1. Client-side clinic GPS geofence validation
    const clientCheck = validateClinicGeofencePunch(gps, state.geofence);
    if (!clientCheck.ok || !clientCheck.zone_verified) {
      const blockedAudit = {
        id: `AUD-CLI-${Date.now()}`,
        empId: actor.id,
        date,
        actionType: action,
        lat: clientCheck.lat,
        lng: clientCheck.lng,
        accuracy_m: clientCheck.accuracy_m,
        distanceMeters: clientCheck.distanceMeters,
        accuracy: clientCheck.accuracy_m,
        insidePolygon: clientCheck.insidePolygon,
        zone_verified: false,
        antiSpoofStatus: 'BLOCKED',
        reasons: clientCheck.reasons,
        timestamp: Date.now(),
      };
      persistState({
        ...state,
        auditLogs: [blockedAudit, ...(state.auditLogs || [])],
      });
      showToast(`Geofence blocked: ${clientCheck.reasons.join(' ')}`, 'err');
      return;
    }

    // 2. Backend GPS geofence validation via POST /api/attendance/punch
    try {
      const res = await fetch('/api/attendance/punch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          empId: actor.id,
          action,
          gps,
          date,
          time: nowTime,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        state?: PortalState;
        record?: AttendanceRecord;
      };
      if (data?.state) {
        setState(data.state);
        try {
          window.localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(data.state));
        } catch {
          // ignore
        }
      }
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'Backend geofence validation rejected punch.', 'err');
        return;
      }
      showToast(
        `${action === 'CHECK_IN' ? 'Checked In' : 'Checked Out'} at ${nowTime} • zone_verified=true (${clientCheck.distanceMeters}m).`
      );
    } catch {
      showToast('Unable to reach backend punch validation endpoint.', 'err');
    }
  };

  const handleExportFullBackup = () => {
    const payload = buildFullPortalBackup(state, cycleMonth);
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${tenant.slug}-backup-${cycleMonth}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(
      `Exported full JSON backup (${payload.staff.length} staff, ${payload.attendance.length} attendance, ${payload.leaves.length} leaves, ${payload.salarySlips.length} slips, ${payload.gpsLogs.length} GPS logs).`
    );
  };

  const handleApplyLeave = (payload: {
    empId: string;
    type: LeaveType;
    durationMode: 'FULL' | 'HALF';
    startDate: string;
    endDate: string;
    reason: string;
    attachments: UploadedAttachment[];
    autoApprove?: boolean;
  }) => {
    const startYmd = normalizeDateToYmd(payload.startDate);
    const endYmd = normalizeDateToYmd(payload.endDate || payload.startDate);
    const diffDays =
      payload.durationMode === 'HALF'
        ? 0.5
        : Math.max(
            1,
            Math.round(
              (new Date(`${endYmd}T00:00:00`).getTime() -
                new Date(`${startYmd}T00:00:00`).getTime()) /
                86400000
            ) + 1
          );
    const [yStr, mStr] = startYmd.split('-');
    const newLeave: LeaveRequest = {
      id: `LV-${Date.now()}`,
      empId: payload.empId,
      type: payload.type,
      days: diffDays,
      durationMode: payload.durationMode,
      startDate: startYmd,
      endDate: endYmd,
      year: Number(yStr) || 2026,
      month: Number(mStr) || 12,
      reason: payload.reason,
      status: payload.autoApprove ? 'APPROVED' : 'PENDING',
      reviewedBy: payload.autoApprove ? sessionUser?.name : undefined,
      createdAt: getIstTodayYmd(),
      attachments: payload.attachments,
      requestKind: 'REGULAR',
    };
    persistState({ ...state, leaves: [newLeave, ...state.leaves] });
    showToast(`${payload.type} (${diffDays}d) ${payload.autoApprove ? 'approved' : 'submitted'}.`);
  };

  const handleReviewLeave = (leaveId: string, status: 'APPROVED' | 'REJECTED') => {
    const nextLeaves = state.leaves.map((lv) =>
      lv.id === leaveId ? { ...lv, status, reviewedBy: sessionUser?.name || 'Manager' } : lv
    );
    persistState({ ...state, leaves: nextLeaves });
    showToast(`Leave request ${status.toLowerCase()}.`);
  };

  const handleSubmitRegularization = (payload: {
    date: string;
    requestedCheckIn: string;
    requestedCheckOut: string;
    reason: string;
  }) => {
    if (!sessionUser) return;
    const req = {
      id: `REG-${Date.now()}`,
      empId: sessionUser.id,
      date: payload.date,
      requestedCheckIn: payload.requestedCheckIn,
      requestedCheckOut: payload.requestedCheckOut,
      reason: payload.reason,
      status: 'PENDING' as const,
      createdAt: getIstTodayYmd(),
    };
    persistState({
      ...state,
      attendanceRequests: [req, ...state.attendanceRequests],
    });
    showToast(`Regularization request submitted for ${payload.date}.`);
  };

  const handleReviewRegularization = (reqId: string, status: 'APPROVED' | 'REJECTED') => {
    const target = state.attendanceRequests.find((r) => r.id === reqId);
    const nextReqs = state.attendanceRequests.map((r) =>
      r.id === reqId ? { ...r, status, reviewedBy: sessionUser?.name || 'Manager' } : r
    );
    let nextAtt = [...state.attendance];
    if (status === 'APPROVED' && target) {
      const idx = nextAtt.findIndex(
        (a) => a.empId.toLowerCase() === target.empId.toLowerCase() && a.date === target.date
      );
      const updatedRec: AttendanceRecord = {
        id: idx >= 0 ? nextAtt[idx].id : `ATT-REG-${Date.now()}`,
        empId: target.empId,
        date: target.date,
        checkIn: target.requestedCheckIn,
        checkOut: target.requestedCheckOut,
        status: 'PRESENT',
        offUnits: 0,
        durationUnits: 1,
        manualOverrideStatus: 'PRESENT',
        zone_verified: idx >= 0 ? Boolean(nextAtt[idx].zone_verified) : false,
        antiSpoofStatus: 'VERIFIED',
        antiSpoofNotes: `Regularized by ${sessionUser?.name || 'Manager'}`,
        timestamp: Date.now(),
      };
      if (idx >= 0) nextAtt[idx] = updatedRec;
      else nextAtt.push(updatedRec);
    }
    persistState({ ...state, attendanceRequests: nextReqs, attendance: nextAtt });
    showToast(`Regularization ${status.toLowerCase()}.`);
  };

  const handleManualOverride = (payload: {
    empId: string;
    date: string;
    status: AttendanceStatus;
    reason: string;
  }) => {
    const nextAtt = [...state.attendance];
    const idx = nextAtt.findIndex(
      (a) => a.empId.toLowerCase() === payload.empId.toLowerCase() && a.date === payload.date
    );
    const offUnits =
      payload.status === 'LEAVE_OFF' ? 1 : payload.status === 'HALF_DAY' ? 0.5 : 0;
    const rec: AttendanceRecord = {
      id: idx >= 0 ? nextAtt[idx].id : `ATT-OV-${Date.now()}`,
      empId: payload.empId,
      date: payload.date,
      checkIn: idx >= 0 ? nextAtt[idx].checkIn : payload.status === 'PRESENT' ? '11:00' : '',
      checkOut: idx >= 0 ? nextAtt[idx].checkOut : payload.status === 'PRESENT' ? '20:00' : '',
      status: payload.status,
      offUnits,
      durationUnits: payload.status === 'PRESENT' ? 1 : payload.status === 'HALF_DAY' ? 0.5 : 0,
      manualOverrideStatus: payload.status,
      manualOverrideReason: payload.reason,
      zone_verified: idx >= 0 ? Boolean(nextAtt[idx].zone_verified) : false,
      antiSpoofStatus: 'VERIFIED',
      antiSpoofNotes: `Manual Override (${payload.reason})`,
      timestamp: Date.now(),
    };
    if (idx >= 0) nextAtt[idx] = rec;
    else nextAtt.push(rec);
    persistState({ ...state, attendance: nextAtt });
    showToast(`Status updated to ${payload.status} for ${payload.date}.`);
  };

  const handleSubmitChecklist = (
    entry: Omit<RoomChecklistEntry, 'id' | 'timestamp' | 'status'>
  ) => {
    const fullEntry: RoomChecklistEntry = {
      ...entry,
      id: `CHK-${Date.now()}`,
      status: state.mode === 'live' ? 'RECORDED' : 'DEMO_RECORDED',
      timestamp: Date.now(),
    };
    persistState({
      ...state,
      roomChecklists: [fullEntry, ...state.roomChecklists],
    });
    showToast(`${entry.track} checklist saved.`);
  };

  const handleSaveEmployee = async (emp: Employee, isEdit: boolean) => {
    const normalizedEmp: Employee = {
      ...emp,
      email: normalizeEmail(emp.email),
      phone: extractEmployeePhone(emp as unknown as Record<string, unknown>),
    };
    const nextEmployees = isEdit
      ? state.employees.map((e) =>
          e.id.toLowerCase() === normalizedEmp.id.toLowerCase() ? normalizedEmp : e
        )
      : [...state.employees, normalizedEmp];
    persistState({ ...state, employees: nextEmployees });
    if (tenant.id && tenant.id !== 'default-tenant') {
      const res = await postJsonWithTimeout<{ ok?: boolean; error?: string }>(
        '/api/staff',
        {
          tenant_id: tenant.id,
          login_id: normalizedEmp.id,
          displayId: normalizedEmp.displayId,
          empCode: normalizedEmp.empCode,
          name: normalizedEmp.name,
          email: normalizedEmp.email || '',
          phone: normalizedEmp.phone || '',
          role: normalizedEmp.role,
          department: normalizedEmp.department,
          monthlySalary: normalizedEmp.monthlySalary,
          shiftStart: normalizedEmp.shiftStart,
          shiftEnd: normalizedEmp.shiftEnd,
          weekOffDay: normalizedEmp.weekOffDay,
          joinDate: normalizedEmp.joinDate,
          passwordHash: normalizedEmp.passwordHash,
          salt: normalizedEmp.salt,
        },
        15000
      );
      if (!res.ok) {
        showToast(
          res.error || 'Saved locally, but failed to sync staff update to Supabase.',
          'err'
        );
        return;
      }
    }
    showToast(`${normalizedEmp.name} (${normalizedEmp.empCode}) ${isEdit ? 'updated' : 'onboarded'}.`);
  };

  const handleUpdateVisibility = (
    roleKey: VisibilityRoleKey,
    flagKey: keyof RoleVisibilityFlags,
    value: boolean,
    toggleLock = false
  ) => {
    if (toggleLock) {
      persistState({
        ...state,
        visibilityLocks: {
          ...state.visibilityLocks,
          [roleKey]: {
            ...state.visibilityLocks[roleKey],
            [flagKey]: !state.visibilityLocks[roleKey][flagKey],
          },
        },
      });
      return;
    }
    persistState({
      ...state,
      visibility: {
        ...state.visibility,
        [roleKey]: {
          ...state.visibility[roleKey],
          [flagKey]: value,
        },
      },
    });
  };

  // KPI summary for active user & cycleMonth
  const kpiSummary = useMemo(() => {
    if (!effectiveSessionUser) return null;
    const [yStr, mStr] = cycleMonth.split('-');
    const year = Number(yStr) || 2026;
    const month = Number(mStr) || 12;
    const effectiveCutoff = resolveEffectiveCycleCutoff(cycleMonth);
    const isCoordPlus = ROLE_RANK[effectiveSessionUser.role] >= ROLE_RANK.Coordinator;

    const selfEmp = state.employees.find(
      (e) => e.id.toLowerCase() === effectiveSessionUser.id.toLowerCase()
    );
    const pendingLeaves = state.leaves.filter((l) => l.status === 'PENDING').length;
    const pendingRegs = state.attendanceRequests.filter((r) => r.status === 'PENDING').length;

    if (selfEmp && ATTENDANCE_TRACKED_ROLES.includes(selfEmp.role) && !isCoordPlus) {
      const rep = calculateMonthlySalaryReport(selfEmp, state.attendance, state.leaves, year, month, {
        cutoffDate: effectiveCutoff,
        gracePeriodMinutes: state.geofence.gracePeriodMinutes,
        holidays: state.geofence.holidays,
      });
      const bal = calculateLeaveBalances(
        selfEmp,
        state.leaves,
        year,
        month,
        state.attendance,
        state.geofence.holidays
      );
      return {
        card1Label: tr(lang, 'kpiPresent'),
        card1Val: `${rep.presentDays}`,
        card1Sub: `${rep.shiftStart}–${rep.shiftEnd} • WO: ${rep.weekOffDay}`,
        card2Label: tr(lang, 'kpiHours'),
        card2Val: `${rep.actualWorkedHours}h`,
        card2Sub: `Expected ${rep.presentExpectedHours}h (${rep.diffHours >= 0 ? `+${rep.diffHours}` : rep.diffHours}h)`,
        card3Label: tr(lang, 'kpiLeaves'),
        card3Val: `${bal.remainingEL} EL`,
        card3Sub: `SL: ${bal.remainingSL} • CO: ${bal.remainingCompOff}`,
        card4Label: tr(lang, 'kpiSalaryCut'),
        card4Val: `${rep.salaryCutDays}d`,
        card4Sub: `Offs: ${rep.totalOffs} • LWP: ${rep.approvedLWP}`,
      };
    }

    const staffCounts = getStaffCounts(state.employees);
    const tracked = state.employees.filter((e) => ATTENDANCE_TRACKED_ROLES.includes(e.role));
    const reports = tracked.map((e) =>
      calculateMonthlySalaryReport(e, state.attendance, state.leaves, year, month, {
        cutoffDate: effectiveCutoff,
        gracePeriodMinutes: state.geofence.gracePeriodMinutes,
        holidays: state.geofence.holidays,
      })
    );
    const totalPresent = reports.reduce((s, r) => s + r.presentDays, 0);
    const totalWorked = Math.round(reports.reduce((s, r) => s + r.actualWorkedHours, 0) * 10) / 10;
    const totalExpected = Math.round(reports.reduce((s, r) => s + r.presentExpectedHours, 0) * 10) / 10;

    return {
      card1Label: 'Clinic Active Staff',
      card1Val: `${staffCounts.totalActive}`,
      card1Sub: `${staffCounts.trackedCount} tracked • ${staffCounts.exemptCount} exempt • ${totalPresent} P (${cycleMonth})`,
      card2Label: 'Team P-Only Worked Hrs',
      card2Val: `${totalWorked}h`,
      card2Sub: `Expected ${totalExpected}h (early-in/late-out incl.)`,
      card3Label: tr(lang, 'kpiPending'),
      card3Val: `${pendingLeaves + pendingRegs}`,
      card3Sub: `${pendingLeaves} Leave • ${pendingRegs} Regularization`,
      card4Label: 'Checklist Submissions',
      card4Val: `${state.roomChecklists.length}`,
      card4Sub: 'Therapist, Nurse & Housekeeping',
    };
  }, [effectiveSessionUser, state, cycleMonth, lang]);

  // ---- Render Sign-In Screen ----
  if (!effectiveSessionUser) {
    return (
      <div className="min-h-screen">
        <InstallBanner />
        <div className="px-4 py-8 sm:px-6">
          <div className="mx-auto max-w-xl">
            <div className="mb-6 flex items-center justify-between">
              <div className="flex items-center gap-3">
                {tenant.logoUrl ? (
                  <img
                    src={tenant.logoUrl}
                    alt={tenant.companyName}
                    className="h-11 w-11 rounded-2xl bg-white p-1 shadow"
                  />
                ) : (
                  <SaasBrandMark className="h-11 w-11 shrink-0 shadow" />
                )}
                <div>
                  <h1 className="text-lg font-extrabold tracking-tight text-[var(--ink)]">
                    {tenant.companyName}
                  </h1>
                  <p className="text-xs text-[var(--ink-3)]">
                    Attendance, Leave, Checklist &amp; Payroll Operations Portal
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Toggle theme"
                className="glass-card cursor-pointer rounded-full p-2.5 text-[var(--ink)]"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>

            {/* Login Form Card */}
            <div className="glass-card rounded-3xl p-6">
              <div className="flex gap-2 rounded-2xl bg-[var(--surface-muted)] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setLoginStage('staff');
                    setLoginId('');
                    setLoginPw('');
                    setLoginError('');
                    resetOtpFlow();
                  }}
                  className={`flex-1 cursor-pointer rounded-xl py-2 text-xs font-bold transition ${
                    loginStage === 'staff'
                      ? 'bg-indigo-600 text-white shadow'
                      : 'text-[var(--ink-2)]'
                  }`}
                >
                  Staff &amp; Operations Login
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLoginStage('admin');
                    setLoginId('');
                    setLoginPw('');
                    setLoginError('');
                    resetOtpFlow();
                  }}
                  className={`flex-1 cursor-pointer rounded-xl py-2 text-xs font-bold transition ${
                    loginStage === 'admin'
                      ? 'bg-indigo-600 text-white shadow'
                      : 'text-[var(--ink-2)]'
                  }`}
                >
                  Admin Control Login
                </button>
              </div>

              {/* Clean Pill Toggle: Password | OTP Login */}
              <div className="mt-3 flex justify-center">
                <div className="inline-flex rounded-full border border-[var(--glass-border)] bg-[var(--surface-muted)] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginAuthMode('password');
                      setLoginError('');
                      resetOtpFlow();
                    }}
                    className={`cursor-pointer rounded-full px-4 py-1 text-[11px] font-bold transition ${
                      loginAuthMode === 'password'
                        ? 'bg-white text-indigo-700 shadow-sm dark:bg-slate-800 dark:text-indigo-300'
                        : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
                    }`}
                  >
                    Password
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginAuthMode('otp');
                      setLoginError('');
                      setLoginPw('');
                    }}
                    className={`cursor-pointer rounded-full px-4 py-1 text-[11px] font-bold transition ${
                      loginAuthMode === 'otp'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
                    }`}
                  >
                    OTP Login
                  </button>
                </div>
              </div>

              {loginAuthMode === 'password' ? (
                <form onSubmit={handleLoginSubmit} className="mt-5 space-y-4">
                  <div>
                    <label className="text-xs font-semibold text-[var(--ink-2)]">
                      User ID / Emp Code
                    </label>
                    <input
                      type="text"
                      className="portal-input mt-1"
                      placeholder={
                        loginStage === 'admin'
                          ? 'Enter Admin email / ID'
                          : `e.g. EMP001 or name@${tenant.slug}.com`
                      }
                      value={loginId}
                      onChange={(e) => setLoginId(e.target.value)}
                      autoComplete="username"
                      required
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-[var(--ink-2)]">Password</label>
                      <button
                        type="button"
                        onClick={openForgotModal}
                        className="cursor-pointer text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        Forgot Password?
                      </button>
                    </div>
                    <div className="relative mt-1">
                      <input
                        type={showLoginPw ? 'text' : 'password'}
                        className="portal-input pr-10"
                        placeholder="Enter your password"
                        value={loginPw}
                        onChange={(e) => setLoginPw(e.target.value)}
                        autoComplete="current-password"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPw((v) => !v)}
                        aria-label={showLoginPw ? 'Hide password' : 'Show password'}
                        className="absolute inset-y-0 right-2 flex cursor-pointer items-center px-1.5 text-[var(--ink-3)]"
                      >
                        {showLoginPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  {loginError && (
                    <div className="rounded-xl bg-rose-500/12 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300">
                      {loginError}
                    </div>
                  )}

                  <button
                    type="submit"
                    className="w-full cursor-pointer rounded-2xl bg-gradient-to-r from-indigo-600 via-violet-600 to-pink-500 py-3 text-sm font-bold text-white shadow-lg shadow-indigo-500/25 transition hover:brightness-110"
                  >
                    Sign In to Operations Portal
                  </button>
                </form>
              ) : (
                <form
                  onSubmit={(e) => {
                    if (otpChallengeToken) {
                      void handleVerifyOtp(e);
                    } else {
                      e.preventDefault();
                      void handleSendOtp();
                    }
                  }}
                  className="mt-5 space-y-4"
                >
                  {/* Channel Selector: Email OTP (default) | WhatsApp OTP */}
                  <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setOtpChannel('email');
                        setLoginError('');
                        resetOtpFlow();
                      }}
                      className={`cursor-pointer rounded-lg py-1.5 text-[11px] font-bold transition ${
                        otpChannel === 'email'
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                      }`}
                    >
                      Email OTP
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOtpChannel('whatsapp');
                        setLoginError('');
                        resetOtpFlow();
                      }}
                      className={`cursor-pointer rounded-lg py-1.5 text-[11px] font-bold transition ${
                        otpChannel === 'whatsapp'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                      }`}
                    >
                      WhatsApp OTP
                    </button>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-[var(--ink-2)]">
                      {otpChannel === 'email'
                        ? 'User ID / Emp Code / Registered Email'
                        : 'User ID / Emp Code / Registered Mobile'}
                    </label>
                    <input
                      type="text"
                      className="portal-input mt-1"
                      placeholder={
                        otpChannel === 'email'
                          ? `e.g. EMP001, name@${tenant.slug}.com, or user@gmail.com`
                          : `e.g. EMP001, name@${tenant.slug}.com, or 9876543210`
                      }
                      value={loginId}
                      onChange={(e) => {
                        setLoginId(e.target.value);
                        if (otpChallengeToken) resetOtpFlow();
                      }}
                      autoComplete="username"
                      required
                    />
                  </div>

                  {otpChallengeToken && (
                    <div className="space-y-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/8 p-3.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                          OTP sent to {otpMaskedPhone}
                        </span>
                        <button
                          type="button"
                          onClick={resetOtpFlow}
                          className="cursor-pointer text-[11px] font-semibold text-[var(--ink-3)] underline hover:text-[var(--ink)]"
                        >
                          Change
                        </button>
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-[var(--ink-2)]">
                          6-Digit {otpChannel === 'email' ? 'Email' : 'WhatsApp'} OTP
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          className="portal-input mt-1 text-center font-mono text-base tracking-[0.35em]"
                          placeholder="••••••"
                          value={otpCode}
                          onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          autoComplete="one-time-code"
                          required
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[var(--ink-3)]">
                        <span>Valid for 5 minutes</span>
                        {otpResendSeconds > 0 ? (
                          <span className="font-mono font-semibold">
                            Resend in {otpResendSeconds}s
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={otpBusy}
                            onClick={() => void handleSendOtp()}
                            className="cursor-pointer font-semibold text-indigo-600 hover:underline disabled:opacity-50 dark:text-indigo-400"
                          >
                            Resend OTP
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {loginError && (
                    <div className="rounded-xl bg-rose-500/12 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300">
                      {loginError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={otpBusy}
                    className="w-full cursor-pointer rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-600 py-3 text-sm font-bold text-white shadow-lg shadow-emerald-500/25 transition hover:brightness-110 disabled:opacity-60"
                  >
                    {otpBusy
                      ? otpChallengeToken
                        ? 'Verifying OTP...'
                        : `Sending ${otpChannel === 'email' ? 'Email' : 'WhatsApp'} OTP...`
                      : otpChallengeToken
                        ? 'Verify OTP & Sign In'
                        : `Send ${otpChannel === 'email' ? 'Email' : 'WhatsApp'} OTP`}
                  </button>
                </form>
              )}
            </div>
          </div>
          <div className="mt-4">
            <AdBanner
              planTier={tenant.planTier}
              tenantSlug={tenant.slug}
              maxSlots={tenant.adMaxSlots}
            />
          </div>

          <footer className="mt-6 space-y-1 text-center text-xs text-[var(--ink-3)] opacity-80">
            <div>{tenant.companyName} © {new Date().getFullYear()}. All Rights Reserved.</div>
            <div className="flex justify-center gap-3 text-[11px]">
              <Link href="/pricing" className="hover:underline">Pricing</Link>
              <Link href="/privacy" className="hover:underline">Privacy</Link>
              <Link href="/terms" className="hover:underline">Terms</Link>
              <WhatsAppTopicButton
                label="Support"
                defaultTopic="general_support"
                context={{
                  workspaceSlug: tenant.slug,
                  companyName: tenant.companyName,
                  planLabel: tenant.planTier.toUpperCase(),
                }}
                className="inline-flex cursor-pointer items-center gap-1 hover:underline"
              />
            </div>
          </footer>
        </div>

        {/* 3-Step Forgot Password Modal */}
        {forgotOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
            <div className="glass-card w-full max-w-md rounded-3xl p-6 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-[var(--ink)]">
                    Reset Password via OTP
                  </h3>
                  <p className="text-xs text-[var(--ink-3)]">
                    {forgotStep === 1 && 'Step 1 of 3 — Choose Email or WhatsApp OTP'}
                    {forgotStep === 2 && 'Step 2 of 3 — Verify 6-digit OTP'}
                    {forgotStep === 3 && 'Step 3 of 3 — Set a strong new password'}
                    {forgotStep === 4 && 'Password Reset Complete'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setForgotOpen(false)}
                  className="cursor-pointer rounded-lg px-2 py-1 text-xs font-semibold text-[var(--ink-3)] hover:text-[var(--ink)]"
                >
                  Close
                </button>
              </div>

              {forgotStep === 1 && (
                <form onSubmit={(e) => void handleForgotSendOtp(e)} className="mt-4 space-y-4">
                  <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setForgotChannel('email');
                        setForgotError('');
                      }}
                      className={`cursor-pointer rounded-lg py-1.5 text-[11px] font-bold transition ${
                        forgotChannel === 'email'
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                      }`}
                    >
                      Email OTP
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setForgotChannel('whatsapp');
                        setForgotError('');
                      }}
                      className={`cursor-pointer rounded-lg py-1.5 text-[11px] font-bold transition ${
                        forgotChannel === 'whatsapp'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                      }`}
                    >
                      WhatsApp OTP
                    </button>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[var(--ink-2)]">
                      {forgotChannel === 'email'
                        ? 'Registered Email / User ID / Emp Code'
                        : 'Registered Mobile / User ID / Emp Code'}
                    </label>
                    <input
                      type="text"
                      className="portal-input mt-1"
                      placeholder={
                        forgotChannel === 'email'
                          ? `e.g. user@gmail.com, EMP001, or name@${tenant.slug}.com`
                          : `e.g. 9876543210, EMP001, or name@${tenant.slug}.com`
                      }
                      value={forgotIdentifier}
                      onChange={(e) => setForgotIdentifier(e.target.value)}
                      required
                    />
                  </div>
                  {forgotError && (
                    <div className="rounded-xl bg-rose-500/12 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300">
                      {forgotError}
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={forgotBusy}
                    className="w-full cursor-pointer rounded-2xl bg-gradient-to-r from-indigo-600 to-pink-500 py-2.5 text-xs font-bold text-white shadow-md disabled:opacity-60"
                  >
                    {forgotBusy
                      ? 'Sending OTP...'
                      : `Send ${forgotChannel === 'email' ? 'Email' : 'WhatsApp'} OTP`}
                  </button>
                </form>
              )}

              {forgotStep === 2 && (
                <form onSubmit={(e) => void handleForgotVerifyOtp(e)} className="mt-4 space-y-4">
                  <div className="rounded-xl bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    OTP sent to {forgotMaskedPhone}
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[var(--ink-2)]">
                      6-Digit WhatsApp OTP
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      className="portal-input mt-1 text-center font-mono text-base tracking-[0.35em]"
                      placeholder="••••••"
                      value={forgotOtp}
                      onChange={(e) => setForgotOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--ink-3)]">
                    <button
                      type="button"
                      onClick={() => {
                        setForgotStep(1);
                        setForgotError('');
                      }}
                      className="cursor-pointer underline hover:text-[var(--ink)]"
                    >
                      Change ID / Mobile
                    </button>
                    {forgotResendSeconds > 0 ? (
                      <span className="font-mono font-semibold">
                        Resend in {forgotResendSeconds}s
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={forgotBusy}
                        onClick={() => void handleForgotSendOtp()}
                        className="cursor-pointer font-semibold text-indigo-600 hover:underline disabled:opacity-50 dark:text-indigo-400"
                      >
                        Resend OTP
                      </button>
                    )}
                  </div>
                  {forgotError && (
                    <div className="rounded-xl bg-rose-500/12 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300">
                      {forgotError}
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={forgotBusy}
                    className="w-full cursor-pointer rounded-2xl bg-gradient-to-r from-emerald-600 to-indigo-600 py-2.5 text-xs font-bold text-white shadow-md disabled:opacity-60"
                  >
                    {forgotBusy ? 'Verifying...' : 'Verify OTP'}
                  </button>
                </form>
              )}

              {forgotStep === 3 && (
                <form onSubmit={(e) => void handleForgotConfirmReset(e)} className="mt-4 space-y-4">
                  <PasswordStrengthBlock
                    value={forgotNewPw}
                    onChange={setForgotNewPw}
                    label="New Password"
                    placeholder="Minimum 8 characters"
                    required
                  />
                  <div>
                    <label className="text-xs font-semibold text-[var(--ink-2)]">
                      Confirm New Password
                    </label>
                    <input
                      type="password"
                      className="portal-input mt-1"
                      placeholder="Re-enter new password"
                      value={forgotConfirmPw}
                      onChange={(e) => setForgotConfirmPw(e.target.value)}
                      required
                    />
                  </div>
                  {forgotError && (
                    <div className="rounded-xl bg-rose-500/12 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300">
                      {forgotError}
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={forgotBusy}
                    className="w-full cursor-pointer rounded-2xl bg-gradient-to-r from-indigo-600 to-pink-500 py-2.5 text-xs font-bold text-white shadow-md disabled:opacity-60"
                  >
                    {forgotBusy ? 'Updating Password...' : 'Update Password'}
                  </button>
                </form>
              )}

              {forgotStep === 4 && (
                <div className="mt-4 space-y-4">
                  <div className="rounded-xl bg-emerald-500/12 px-3 py-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    {forgotSuccessMsg}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotOpen(false);
                      setLoginPw('');
                      setLoginError('');
                    }}
                    className="w-full cursor-pointer rounded-2xl bg-indigo-600 py-2.5 text-xs font-bold text-white shadow-md"
                  >
                    Back to Sign In
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  const checklistMode = getChecklistAccessMode(effectiveSessionUser);
  const isCoordPlus = ROLE_RANK[effectiveSessionUser.role] >= ROLE_RANK.Coordinator;

  return (
    <div className="portal-shell min-h-screen overflow-x-hidden pb-24">
      <InstallBanner />
      {/* Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            className={`no-print fixed top-4 right-4 z-50 flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-semibold text-white shadow-xl ${
              toast.kind === 'err' ? 'bg-rose-600' : 'bg-emerald-600'
            }`}
          >
            <CheckCircle2 className="h-4 w-4" />
            {toast.text}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Glass Header */}
      <header className="no-print sticky top-0 z-30 border-b border-[var(--glass-border)] bg-[var(--glass-bg-strong)] backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            {tenant.logoUrl ? (
              <img
                src={tenant.logoUrl}
                alt={tenant.companyName}
                className="h-10 w-10 rounded-xl bg-white p-1 shadow-sm"
              />
            ) : (
              <SaasBrandMark className="h-10 w-10 shrink-0 shadow-sm" />
            )}
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-extrabold text-[var(--ink)] sm:text-base">
                  {tenant.companyName}
                </h1>
                {!appsScriptConfigured && state.mode !== 'live' ? (
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-700 dark:text-amber-300">
                    DEMO
                  </span>
                ) : (
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                    {appsScriptConfigured ? 'LIVE • GAS' : 'LIVE'}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[var(--ink-3)]">
                {effectiveSessionUser.name} ({effectiveSessionUser.empCode}) •{' '}
                {effectiveSessionUser.role} • {effectiveSessionUser.department}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Cycle Month Selector */}
            <label className="flex items-center gap-1.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-2.5 py-1.5 text-xs">
              <Calendar className="h-3.5 w-3.5 text-indigo-500" />
              <span className="hidden font-semibold text-[var(--ink-2)] sm:inline">
                {tr(lang, 'cycleMonth')}:
              </span>
              <input
                type="month"
                value={cycleMonth}
                onChange={(e) => setCycleMonth(e.target.value || DEFAULT_CYCLE_MONTH)}
                className="bg-transparent font-mono text-xs font-semibold text-[var(--ink)] outline-none"
              />
            </label>

            {/* Language Selector (English default, Hinglish auto for Housekeeping, manual override supported) */}
            <select
              aria-label={tr(lang, 'languageLabel')}
              value={lang}
              onChange={(e) => {
                setLangManualOverride(true);
                setLang(e.target.value as LanguageCode);
              }}
              className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] outline-none"
            >
              <option value="en">English</option>
              <option value="hinglish">Hinglish</option>
            </select>

            {/* Light / Dark Mode Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle Light/Dark Mode"
              className="cursor-pointer rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-2 text-[var(--ink)] hover:border-indigo-400"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {ROLE_RANK[effectiveSessionUser.role] >= ROLE_RANK.Manager && (
              <>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    handleImportBackupFile(e.target.files?.[0] || null);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!entitlements.exportAndPayrollReports) {
                      showToast('Import/Export requires Silver, Gold, or Diamond plan.', 'err');
                      setPlanModalOpen(true);
                      return;
                    }
                    importInputRef.current?.click();
                  }}
                  title="Idempotent JSON Backup Import (strips CHK-DEMO-* / LV-DEMO-*)"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-indigo-400"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span className="hidden lg:inline">Import Backup</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPlanModalOpen(true)}
                  title="View current plan, expiry & subscription upgrades"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/12 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-500/20 dark:text-indigo-200"
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  <span className="hidden lg:inline">Plan &amp; Subscription</span>
                  <span className="lg:hidden">Plan</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!entitlements.exportAndPayrollReports) {
                      showToast('Payroll & Backup Export requires Silver, Gold, or Diamond plan.', 'err');
                      setPlanModalOpen(true);
                      return;
                    }
                    handleExportFullBackup();
                  }}
                  title="Export Full Backup (JSON): staff, attendance, leaves, salary slips & GPS logs"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Export Full Backup (JSON)</span>
                  <span className="md:hidden">Backup</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleResetDemo}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-indigo-400"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{tr(lang, 'resetDemo')}</span>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-rose-500/12 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-500/20 dark:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{tr(lang, 'signOut')}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl min-w-0 space-y-5 px-3 pt-5 sm:px-6">
        <AdBanner
          planTier={tenant.planTier}
          tenantSlug={tenant.slug}
          maxSlots={tenant.adMaxSlots}
        />
        {tenant.planTier !== 'free' &&
          tenant.planExpiresAt &&
          ROLE_RANK[effectiveSessionUser.role] >= ROLE_RANK.Manager && (() => {
            const expMs = Date.parse(tenant.planExpiresAt);
            if (!Number.isFinite(expMs)) return null;
            const daysLeft = Math.ceil((expMs - Date.now()) / (24 * 60 * 60 * 1000));
            const formattedDate = new Date(expMs).toLocaleDateString('en-IN', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
            });
            const urgent = daysLeft <= 7;
            return (
              <div
                className={`no-print glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-xs ${
                  urgent
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                    : 'border-indigo-500/20 text-[var(--ink-2)]'
                }`}
              >
                <div className="font-semibold">
                  <span className="mr-1.5 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-600 dark:text-indigo-300">
                    {tenant.planTier}
                  </span>
                  {daysLeft < 0
                    ? `Plan expired on ${formattedDate} • ${Math.abs(daysLeft)} days ago`
                    : daysLeft === 0
                      ? `Plan expires today (${formattedDate})`
                      : `Plan expires on ${formattedDate} • ${daysLeft} days left`}
                </div>
                <a
                  href={`/setup?slug=${encodeURIComponent(tenant.slug)}&upgrade=1`}
                  className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-indigo-600 to-pink-500 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm hover:brightness-110"
                >
                  Renew Plan
                </a>
              </div>
            );
          })()}
        {/* KPI Cards Row */}
        {kpiSummary && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="glass-card rounded-3xl p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--ink-3)]">
                <span>{kpiSummary.card1Label}</span>
                <Users className="h-4 w-4 text-indigo-500" />
              </div>
              <div className="mt-1.5 text-2xl font-extrabold text-[var(--ink)]">
                {kpiSummary.card1Val}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--ink-3)]">{kpiSummary.card1Sub}</div>
            </div>

            <div className="glass-card rounded-3xl p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--ink-3)]">
                <span>{kpiSummary.card2Label}</span>
                <Clock className="h-4 w-4 text-emerald-500" />
              </div>
              <div className="mt-1.5 text-2xl font-extrabold text-[var(--ink)]">
                {kpiSummary.card2Val}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--ink-3)]">{kpiSummary.card2Sub}</div>
            </div>

            <div className="glass-card rounded-3xl p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--ink-3)]">
                <span>{kpiSummary.card3Label}</span>
                <Sparkles className="h-4 w-4 text-pink-500" />
              </div>
              <div className="mt-1.5 text-2xl font-extrabold text-[var(--ink)]">
                {kpiSummary.card3Val}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--ink-3)]">{kpiSummary.card3Sub}</div>
            </div>

            <div className="glass-card rounded-3xl p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--ink-3)]">
                <span>{kpiSummary.card4Label}</span>
                <Calendar className="h-4 w-4 text-amber-500" />
              </div>
              <div className="mt-1.5 text-2xl font-extrabold text-[var(--ink)]">
                {kpiSummary.card4Val}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--ink-3)]">{kpiSummary.card4Sub}</div>
            </div>
          </div>
        )}

        {(activeTab === 'all' || activeTab === 'punch') && (
          <PunchSection
            state={state}
            sessionUser={effectiveSessionUser}
            lang={lang}
            onPunch={handlePunch}
          />
        )}

        {(activeTab === 'all' || activeTab === 'leaves') && (
          <LeavesSection
            state={state}
            sessionUser={effectiveSessionUser}
            cycleMonth={cycleMonth}
            lang={lang}
            onApplyLeave={handleApplyLeave}
            onReviewLeave={handleReviewLeave}
            onSubmitRegularization={handleSubmitRegularization}
            onReviewRegularization={handleReviewRegularization}
            onManualOverride={handleManualOverride}
          />
        )}

        {(activeTab === 'all' || activeTab === 'checklist') && (
          <ChecklistSection
            state={state}
            sessionUser={effectiveSessionUser}
            lang={lang}
            onSubmitChecklist={handleSubmitChecklist}
          />
        )}

        {(activeTab === 'all' || activeTab === 'reports') && (
          <ReportsSection
            state={state}
            sessionUser={effectiveSessionUser}
            cycleMonth={cycleMonth}
            lang={lang}
            planTier={tenant.planTier}
            onOpenOffer={(emp) => {
              if (!canActorIssueLetter(effectiveSessionUser.role)) return;
              if (!entitlements.hrDocuments.offerLetter) {
                showToast('Offer Letter requires Gold or Diamond plan.', 'err');
                setPlanModalOpen(true);
                return;
              }
              setDocModal({ type: 'offer', emp });
            }}
            onOpenExperience={(emp) => {
              if (!canActorIssueLetter(effectiveSessionUser.role)) return;
              if (!entitlements.hrDocuments.experienceLetter) {
                showToast('Experience Letter requires Gold or Diamond plan.', 'err');
                setPlanModalOpen(true);
                return;
              }
              setDocModal({ type: 'experience', emp });
            }}
            onOpenSlip={(emp) => {
              if (!entitlements.hrDocuments.salarySlip) {
                showToast('Salary Slip requires Silver, Gold, or Diamond plan.', 'err');
                setPlanModalOpen(true);
                return;
              }
              setDocModal({ type: 'slip', emp });
            }}
          />
        )}

        {(activeTab === 'all' || activeTab === 'reports') && isCoordPlus && (
          <StaffOnboardingSection
            state={state}
            sessionUser={effectiveSessionUser}
            lang={lang}
            planTier={tenant.planTier}
            onSaveEmployee={handleSaveEmployee}
            onOpenOfferDraft={(draft) => {
              if (!canActorIssueLetter(effectiveSessionUser.role)) return;
              if (!entitlements.hrDocuments.offerLetter) {
                showToast('Offer Letter requires Gold or Diamond plan.', 'err');
                setPlanModalOpen(true);
                return;
              }
              setDocModal({ type: 'offer', emp: draft });
            }}
            onOpenExperience={(emp) => {
              if (!canActorIssueLetter(effectiveSessionUser.role)) return;
              if (!entitlements.hrDocuments.experienceLetter) {
                showToast('Experience Letter requires Gold or Diamond plan.', 'err');
                setPlanModalOpen(true);
                return;
              }
              setDocModal({ type: 'experience', emp });
            }}
            onUpdateVisibility={handleUpdateVisibility}
          />
        )}

        <footer className="space-y-1 pt-4 pb-2 text-center text-xs text-[var(--ink-3)] opacity-80">
          <div>{tenant.companyName} © {new Date().getFullYear()}. All Rights Reserved.</div>
          <div className="flex justify-center gap-3 text-[11px]">
            <Link href="/pricing" className="hover:underline">Pricing</Link>
            <Link href="/privacy" className="hover:underline">Privacy</Link>
            <Link href="/terms" className="hover:underline">Terms</Link>
            <WhatsAppTopicButton
              label="Support"
              defaultTopic="general_support"
              context={{
                workspaceSlug: tenant.slug,
                companyName: tenant.companyName,
                planLabel: tenant.planTier.toUpperCase(),
              }}
              className="inline-flex cursor-pointer items-center gap-1 hover:underline"
            />
          </div>
        </footer>
      </main>

      {/* Plan & Subscription Modal (Owner / Admin) */}
      {planModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="glass-card max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-3xl p-6 shadow-2xl">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-[var(--ink)]">
                  Plan &amp; Subscription
                </h3>
                <p className="text-xs text-[var(--ink-3)]">
                  Current Plan:{' '}
                  <span className="font-bold uppercase text-indigo-600 dark:text-indigo-300">
                    {tenant.planTier}
                  </span>
                  {tenant.planExpiresAt
                    ? ` • Expires on ${new Date(tenant.planExpiresAt).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}`
                    : tenant.planTier === 'free'
                      ? ' • Ad-supported'
                      : ' • Active'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <WhatsAppTopicButton
                  label="Need Help?"
                  defaultTopic="upgrade_renewal"
                  context={{
                    workspaceSlug: tenant.slug,
                    companyName: tenant.companyName,
                    planLabel: `${tenant.planTier.toUpperCase()} (${planModalCycle})`,
                    waiverApplied: planModalCycle === '6m' || planModalCycle === '12m',
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1 text-xs font-bold text-white hover:bg-emerald-700"
                />
                <button
                  type="button"
                  onClick={() => setPlanModalOpen(false)}
                  className="cursor-pointer rounded-xl border border-[var(--glass-border)] px-3 py-1 text-xs font-semibold text-[var(--ink-2)]"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 text-xs">
              <span className="font-bold text-emerald-800 dark:text-emerald-200">
                Save {formatInr(SETUP_FEE_INR)} — ₹{SETUP_FEE_INR} off on 6-month &amp; 12-month plans
              </span>
              <div className="inline-flex rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-0.5">
                {(['1m', '3m', '6m', '12m'] as const).map((cyc) => (
                  <button
                    key={cyc}
                    type="button"
                    onClick={() => setPlanModalCycle(cyc)}
                    className={`cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                      planModalCycle === cyc
                        ? 'bg-indigo-600 text-white'
                        : 'text-[var(--ink-2)]'
                    }`}
                  >
                    {cyc === '1m' ? '1m' : cyc === '3m' ? '3m' : cyc === '6m' ? '6m (−₹299)' : '12m (−₹299)'}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {SUBSCRIPTION_PLANS.map((plan) => {
                const calc = calculatePlanCheckout(plan.id, planModalCycle, { isUpgrade: true });
                const href = `/setup?upgrade=1&slug=${encodeURIComponent(tenant.slug)}&plan=${plan.id}&cycle=${planModalCycle}`;
                return (
                  <div
                    key={plan.id}
                    className="flex flex-col justify-between rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-4 text-xs"
                  >
                    <div>
                      <div className="font-extrabold text-[var(--ink)]">{plan.name}</div>
                      <div className="text-[11px] text-[var(--ink-3)]">{plan.subtitle}</div>
                      <div className="mt-2 flex flex-wrap items-baseline gap-1.5">
                        {calc.months > 1 && (
                          <span className="text-[11px] text-[var(--ink-3)] line-through">
                            {formatInr(calc.listTotalInr)}
                          </span>
                        )}
                        <span className="text-xl font-extrabold text-[var(--ink)]">
                          {formatInr(calc.finalPayableInr)}
                        </span>
                        {calc.months > 1 && (
                          <span className="rounded-full bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                            {calc.percentOff}% OFF
                          </span>
                        )}
                      </div>
                      {calc.months > 1 && (
                        <div className="mt-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-300">
                          You save {formatInr(calc.savingsInr)} • ≈ {formatInr(calc.perMonthInr)}/mo
                        </div>
                      )}
                      {calc.waiverApplied && (
                        <div className="mt-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-300">
                          ₹{SETUP_FEE_INR} off applied
                        </div>
                      )}
                    </div>
                    <Link
                      href={href}
                      className="mt-4 inline-flex items-center justify-center rounded-xl bg-gradient-to-r from-indigo-600 to-pink-500 px-3 py-2 text-[11px] font-bold text-white hover:brightness-110"
                    >
                      {entitlements.tier === plan.id ? 'Renew Plan' : `Upgrade to ${plan.name}`}
                    </Link>
                  </div>
                );
              })}
            </div>

            {/* Tier Entitlements & Branch Limit Manager */}
            <div className="mt-5 rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-4 text-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-extrabold text-[var(--ink)]">
                  Branch Locations ({Math.max(1, tenantBranches.length)} / {entitlements.branchLimit} on {entitlements.displayName})
                </div>
                <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                  <span className={`rounded-full px-2 py-0.5 ${entitlements.adFree ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-slate-500/15 text-[var(--ink-3)]'}`}>
                    {entitlements.adFree ? 'Ad-Free' : 'Ad-Supported'}
                  </span>
                  <span className={`rounded-full px-2 py-0.5 ${entitlements.customPdfBranding ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'bg-slate-500/15 text-[var(--ink-3)]'}`}>
                    {entitlements.customPdfBranding ? 'Custom PDF Branding' : 'Standard PDF'}
                  </span>
                </div>
              </div>

              {tenantBranches.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {tenantBranches.map((b) => (
                    <span
                      key={b.id}
                      className="rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)]"
                    >
                      {b.name}
                    </span>
                  ))}
                </div>
              )}

              {Math.max(1, tenantBranches.length) >= entitlements.branchLimit ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2">
                  <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                    Branch limit reached for {entitlements.displayName} ({entitlements.branchLimit} max). Upgrade or request custom add-ons.
                  </span>
                  <WhatsAppTopicButton
                    label="Contact Admin"
                    defaultTopic="upgrade_renewal"
                    context={{
                      workspaceSlug: tenant.slug,
                      companyName: tenant.companyName,
                      planLabel: `${entitlements.displayName} (Branch Add-on)`,
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                  />
                </div>
              ) : (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (branchBusy || !newBranchName.trim()) return;
                    setBranchError('');
                    setBranchBusy(true);
                    try {
                      const res = await fetch('/api/branches', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          tenantId: tenant.id,
                          name: newBranchName.trim(),
                          address: newBranchAddress.trim(),
                        }),
                      });
                      const d = (await res.json().catch(() => null)) as {
                        ok?: boolean;
                        branch?: { id: string; name: string; address?: string };
                        error?: string;
                      } | null;
                      if (!res.ok || !d?.ok || !d.branch) {
                        setBranchError(d?.error || 'Could not add branch.');
                        return;
                      }
                      setTenantBranches((prev) => [...prev, d.branch!]);
                      setNewBranchName('');
                      setNewBranchAddress('');
                      showToast('Branch added');
                    } finally {
                      setBranchBusy(false);
                    }
                  }}
                  className="grid grid-cols-1 gap-2 sm:grid-cols-3"
                >
                  <input
                    type="text"
                    placeholder="New Branch Name *"
                    value={newBranchName}
                    onChange={(e) => setNewBranchName(e.target.value)}
                    className="portal-input py-1.5 text-xs"
                    required
                  />
                  <input
                    type="text"
                    placeholder="Branch Address (optional)"
                    value={newBranchAddress}
                    onChange={(e) => setNewBranchAddress(e.target.value)}
                    className="portal-input py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={branchBusy}
                    className="cursor-pointer rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {branchBusy ? 'Adding...' : 'Add Branch'}
                  </button>
                  {branchError && (
                    <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                      <span>{branchError}</span>
                      <WhatsAppTopicButton
                        label="Contact Admin"
                        defaultTopic="upgrade_renewal"
                        context={{ workspaceSlug: tenant.slug, companyName: tenant.companyName }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
                      />
                    </div>
                  )}
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Animated Expand Pill Floating Bottom Navigation */}
      <ExpandPillNav
        activeTab={activeTab}
        onChange={setActiveTab}
        lang={lang}
        checklistBadge={
          state.mode === 'live' || appsScriptConfigured
            ? undefined
            : checklistMode !== 'none'
            ? 'DEMO'
            : undefined
        }
      />

      {/* A4 Document Modals (Offer Letter, Experience Letter, Salary Slip) */}
      <DocumentModals
        modal={docModal}
        onClose={() => setDocModal(null)}
        state={state}
        sessionUser={effectiveSessionUser}
        cycleMonth={cycleMonth}
      />
    </div>
  );
}
