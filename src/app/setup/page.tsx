'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Moon,
  Send,
  ShoppingBag,
  Sparkles,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { PasswordStrengthBlock } from '@/components/PasswordStrengthBlock';
import { SaasBrandMark } from '@/components/SaasBrandMark';
import { WhatsAppTopicButton } from '@/components/WhatsAppTopicSupport';
import { normalizeReferralCode } from '@/lib/commissions';
import {
  calculatePlanCheckout,
  formatInr,
  isValidUtr,
  normalizeBillingCycle,
  normalizeCheckoutPlan,
  normalizeUtr,
  PAYMENT_QR_PATH,
  PAYMENT_UPI_ID,
  SETUP_FEE_INR,
  type BillingCycle,
} from '@/lib/pricing';
import type { PlanTier } from '@/lib/types';

const MAX_LOGO_BYTES = 5 * 1024 * 1024;
const ALLOWED_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

const PLAN_OPTIONS: Array<{ id: PlanTier; label: string; desc: string }> = [
  { id: 'free', label: 'Free', desc: '1 branch • Ad-supported' },
  { id: 'silver', label: 'Silver', desc: '2 branches • Ad-free • Salary Slips' },
  { id: 'gold', label: 'Gold', desc: '4 branches • All HR Letters & PDF' },
  { id: 'diamond', label: 'Diamond', desc: '15 branches • Priority SLA' },
];

function toSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function SetupWorkspaceInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isUpgradeMode = searchParams.get('upgrade') === '1';
  const presetSlug = toSlug(searchParams.get('slug') || '');
  const queryPlan = normalizeCheckoutPlan(searchParams.get('plan'));
  const queryCycle = normalizeBillingCycle(searchParams.get('cycle'));

  const logoInputRef = useRef<HTMLInputElement>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [companyName, setCompanyName] = useState('');
  const [slug, setSlug] = useState(presetSlug);
  const [slugEdited, setSlugEdited] = useState(Boolean(presetSlug));
  const [logoUrl, setLogoUrl] = useState('');
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoError, setLogoError] = useState('');
  const [uploadedLogoName, setUploadedLogoName] = useState('');
  const [address, setAddress] = useState('');
  const [signatoryName, setSignatoryName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [isSetupOnly, setIsSetupOnly] = useState(queryPlan === 'setup');
  const [planTier, setPlanTier] = useState<PlanTier>(
    queryPlan === 'setup'
      ? 'free'
      : queryPlan !== 'free'
        ? queryPlan
        : isUpgradeMode
          ? 'silver'
          : 'free'
  );
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(queryCycle);
  const [referralCode, setReferralCode] = useState(() =>
    normalizeReferralCode(searchParams.get('ref'))
  );
  const [utrNumber, setUtrNumber] = useState('');
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [upiCopied, setUpiCopied] = useState(false);
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [createdUrl, setCreatedUrl] = useState('');
  const [submittedUtr, setSubmittedUtr] = useState('');

  useEffect(() => {
    if (presetSlug) {
      setSlug(presetSlug);
      setSlugEdited(true);
    }
    if (queryPlan === 'setup') {
      setIsSetupOnly(true);
      setPlanTier('free');
    } else if (queryPlan !== 'free') {
      setIsSetupOnly(false);
      setPlanTier(queryPlan);
    } else if (isUpgradeMode) {
      setIsSetupOnly(false);
      setPlanTier((prev) => (prev === 'free' ? 'silver' : prev));
    }
    setBillingCycle(queryCycle);
    const urlRef = normalizeReferralCode(searchParams.get('ref'));
    if (urlRef) {
      setReferralCode(urlRef);
      try {
        window.sessionStorage.setItem('clinic_ops_ref_code', urlRef);
        window.localStorage.setItem('clinic_ops_ref_code', urlRef);
      } catch {
        // ignore
      }
    } else {
      try {
        const storedRef = normalizeReferralCode(
          window.sessionStorage.getItem('clinic_ops_ref_code') ||
            window.localStorage.getItem('clinic_ops_ref_code')
        );
        if (storedRef) setReferralCode(storedRef);
      } catch {
        // ignore
      }
    }
  }, [presetSlug, isUpgradeMode, queryPlan, queryCycle, searchParams]);

  useEffect(() => {
    const saved = window.localStorage.getItem('derma_portal_v1_theme');
    if (saved === 'dark' || saved === 'light') {
      setTheme(saved);
      document.documentElement.setAttribute('data-theme', saved);
    }
  }, []);

  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    window.localStorage.setItem('derma_portal_v1_theme', next);
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setLogoError('');
    if (!file) return;

    if (!ALLOWED_LOGO_TYPES.includes(file.type)) {
      setLogoError('Invalid file type. Please choose a PNG, JPG, or WebP image.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setLogoError('Logo file exceeds 5MB limit. Please choose a smaller image.');
      e.target.value = '';
      return;
    }

    setLogoUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('slug', slug || toSlug(companyName) || 'workspace');
      const res = await fetch('/api/setup/logo', { method: 'POST', body: fd });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        publicUrl?: string;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok || !data.publicUrl) {
        setLogoError(data?.error || 'Logo upload failed. You can still paste a Logo URL.');
        return;
      }
      setLogoUrl(data.publicUrl);
      setUploadedLogoName(file.name);
    } catch {
      setLogoError('Network error while uploading logo. You can still paste a Logo URL.');
    } finally {
      setLogoUploading(false);
    }
  };

  const handleClearLogo = () => {
    setLogoUrl('');
    setUploadedLogoName('');
    setLogoError('');
    if (logoInputRef.current) logoInputRef.current.value = '';
  };

  const utrValid = isValidUtr(utrNumber);
  const canSubmitPayment = utrValid && paymentConfirmed;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!utrValid) {
      setError('Please enter a valid 12-digit numeric UTR or 10–24 char UPI transaction reference.');
      return;
    }
    if (!paymentConfirmed) {
      setError(`Please confirm that UPI payment to ${PAYMENT_UPI_ID} has been completed.`);
      return;
    }
    setError('');
    setBusy(true);
    try {
      const cleanUtr = normalizeUtr(utrNumber);
      const res = await fetch('/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isUpgradeMode
            ? {
                upgrade: true,
                slug: slug || presetSlug,
                plan_tier: planTier,
                billing_cycle: billingCycle,
                referral_code: normalizeReferralCode(referralCode) || undefined,
                utr_number: cleanUtr,
                payment_confirmed: paymentConfirmed,
              }
            : {
                company_name: companyName,
                slug: slug || toSlug(companyName),
                logo_url: logoUrl,
                address,
                signatory_name: signatoryName,
                contact_phone: contactPhone,
                plan_tier: planTier,
                billing_cycle: billingCycle,
                referral_code: normalizeReferralCode(referralCode) || undefined,
                utr_number: cleanUtr,
                payment_confirmed: paymentConfirmed,
                owner_name: ownerName,
                owner_email: ownerEmail,
                owner_password: ownerPassword,
              }
        ),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        redirectUrl?: string;
        utr?: string;
      } | null;

      if (!res.ok || !data?.ok || !data.redirectUrl) {
        setError(data?.error || 'Could not submit portal request.');
        return;
      }
      setSubmittedUtr(data.utr || cleanUtr);
      setCreatedUrl(data.redirectUrl);
    } catch {
      setError('Network error while submitting portal request.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-pink-500 text-white shadow">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold tracking-tight text-[var(--ink)]">
                {isUpgradeMode ? 'Upgrade Clinic Portal Plan' : 'Clinic Portal Setup'}
              </h1>
              <p className="text-xs text-[var(--ink-3)]">
                {isUpgradeMode
                  ? `Submit UPI payment verification to upgrade /c/${slug || 'workspace'}`
                  : 'Verified Clinic Portal • UPI UTR Verification Required'}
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

        <div className="glass-card rounded-3xl p-6 sm:p-8">
          {createdUrl ? (
            <div className="space-y-4 py-4 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-amber-500" />
              <h2 className="text-lg font-bold text-[var(--ink)]">
                Submitted — Pending Payment Verification
              </h2>
              <p className="text-xs text-[var(--ink-2)]">
                Your portal request (<span className="font-mono font-bold">{createdUrl}</span>) has been
                logged with UTR <span className="font-mono font-bold">{submittedUtr}</span>. It will
                be activated after Super-Admin UPI verification.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                <WhatsAppTopicButton
                  label="Send Payment Confirmation on WhatsApp"
                  defaultTopic="payment_utr"
                  context={{
                    workspaceSlug: slug || toSlug(companyName) || 'workspace',
                    companyName,
                    utr: submittedUtr,
                  }}
                />
                <Link
                  href="/pricing"
                  className="rounded-xl border border-[var(--glass-border)] px-4 py-2 text-xs font-semibold text-[var(--ink)]"
                >
                  Back to Pricing
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
              {!isUpgradeMode && (
                <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold text-[var(--ink-2)]">
                    Company / Clinic Name
                  </label>
                  <input
                    type="text"
                    className="portal-input mt-1"
                    placeholder="e.g. Apex Skin & Wellness"
                    value={companyName}
                    onChange={(e) => {
                      setCompanyName(e.target.value);
                      if (!slugEdited) setSlug(toSlug(e.target.value));
                    }}
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[var(--ink-2)]">
                    Workspace URL Slug (/c/slug)
                  </label>
                  <input
                    type="text"
                    className="portal-input mt-1 font-mono"
                    placeholder="apex-skin"
                    value={slug}
                    onChange={(e) => {
                      setSlugEdited(true);
                      setSlug(toSlug(e.target.value));
                    }}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-[var(--ink-2)]">
                      Logo URL or Upload (Optional)
                    </label>
                    {(logoUrl || uploadedLogoName) && (
                      <button
                        type="button"
                        onClick={handleClearLogo}
                        className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" /> Remove / Use URL
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5">
                    {logoUrl ? (
                      <img
                        src={logoUrl}
                        alt="Logo preview"
                        className="h-10 w-10 shrink-0 rounded-xl border border-[var(--glass-border)] bg-white object-contain p-1"
                      />
                    ) : (
                      <SaasBrandMark className="h-10 w-10 shrink-0" />
                    )}
                    <input
                      type="text"
                      className="portal-input"
                      placeholder="https://your-company.com/logo.png"
                      value={logoUrl}
                      onChange={(e) => {
                        setLogoUrl(e.target.value);
                        setUploadedLogoName('');
                        setLogoError('');
                      }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handleLogoFileChange(e)}
                      className="hidden"
                      id="setup-logo-file"
                    />
                    <label
                      htmlFor="setup-logo-file"
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-3 py-1.5 text-[11px] font-semibold text-[var(--ink)] hover:border-indigo-400"
                    >
                      <Upload className="h-3.5 w-3.5 text-indigo-500" />
                      {logoUploading ? 'Uploading Logo...' : 'Upload Logo (PNG/JPG/WebP, max 5MB)'}
                    </label>
                    {uploadedLogoName && (
                      <span className="truncate text-[11px] text-emerald-600 dark:text-emerald-400">
                        Uploaded: {uploadedLogoName}
                      </span>
                    )}
                  </div>
                  {logoError && (
                    <div className="rounded-xl bg-rose-500/12 px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                      {logoError}
                    </div>
                  )}
                </div>
                <div>
                  <label className="text-xs font-semibold text-[var(--ink-2)]">
                    Authorized Signatory (for Letters)
                  </label>
                  <input
                    type="text"
                    className="portal-input mt-1"
                    placeholder="e.g. Dr. Mehta / HR Director"
                    value={signatoryName}
                    onChange={(e) => setSignatoryName(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--ink-2)]">
                  Office / Clinic Address
                </label>
                <input
                  type="text"
                  className="portal-input mt-1"
                  placeholder="Full registered address for A4 letters & slips"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--ink-2)]">
                  Company Contact / WhatsApp Number *
                </label>
                <input
                  type="tel"
                  className="portal-input mt-1"
                  placeholder="e.g. 9876543210 or +919876543210"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  required
                />
                <p className="mt-1 text-[11px] text-[var(--ink-3)]">
                  Required for account notifications, WhatsApp OTP, and plan renewal alerts.
                </p>
              </div>
                </>
              )}

              {isUpgradeMode && (
                <div>
                  <label className="text-xs font-semibold text-[var(--ink-2)]">
                    Workspace URL Slug (/c/slug)
                  </label>
                  <input
                    type="text"
                    className="portal-input mt-1 font-mono"
                    value={slug}
                    onChange={(e) => setSlug(toSlug(e.target.value))}
                    required
                  />
                </div>
              )}

              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[var(--ink-2)]">Plan Tier</label>
                  <Link
                    href="/pricing"
                    className="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-300"
                  >
                    Compare Plans &amp; Save ₹{SETUP_FEE_INR}
                  </Link>
                </div>
                <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {PLAN_OPTIONS.map((plan) => (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => {
                        setIsSetupOnly(false);
                        setPlanTier(plan.id);
                      }}
                      className={`cursor-pointer rounded-2xl border p-2.5 text-left transition ${
                        !isSetupOnly && planTier === plan.id
                          ? 'border-indigo-500 bg-indigo-500/12 text-[var(--ink)] shadow-sm'
                          : 'border-[var(--glass-border)] bg-[var(--surface-muted)] text-[var(--ink-2)]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span>{plan.label}</span>
                        {!isSetupOnly && planTier === plan.id && (
                          <Sparkles className="h-3 w-3 text-indigo-500" />
                        )}
                      </div>
                      <div className="mt-1 text-[10px] leading-tight text-[var(--ink-3)]">
                        {plan.desc}
                      </div>
                    </button>
                  ))}
                </div>

                {!isSetupOnly && planTier !== 'free' && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {(['1m', '3m', '6m', '12m'] as const).map((cyc) => (
                      <button
                        key={cyc}
                        type="button"
                        onClick={() => setBillingCycle(cyc)}
                        className={`cursor-pointer rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                          billingCycle === cyc
                            ? 'border-indigo-500 bg-indigo-600 text-white'
                            : 'border-[var(--glass-border)] bg-[var(--surface-muted)] text-[var(--ink-2)]'
                        }`}
                      >
                        {cyc === '1m'
                          ? '1 Month'
                          : cyc === '3m'
                            ? '3 Months'
                            : cyc === '6m'
                              ? '6 Months (−₹299)'
                              : '12 Months (−₹299)'}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--ink-2)]">
                  Referral Code (Optional)
                </label>
                <input
                  type="text"
                  className="portal-input mt-1 font-mono uppercase"
                  placeholder="e.g. REF-RAHUL"
                  value={referralCode}
                  onChange={(e) => {
                    const next = normalizeReferralCode(e.target.value);
                    setReferralCode(next);
                    try {
                      if (next) {
                        window.sessionStorage.setItem('clinic_ops_ref_code', next);
                        window.localStorage.setItem('clinic_ops_ref_code', next);
                      } else {
                        window.sessionStorage.removeItem('clinic_ops_ref_code');
                        window.localStorage.removeItem('clinic_ops_ref_code');
                      }
                    } catch {
                      // ignore
                    }
                  }}
                />
              </div>

              {/* Order / Cart Summary & UPI Payment */}
              {(() => {
                const activeCheckoutPlan = isSetupOnly ? 'setup' : planTier;
                const checkout = calculatePlanCheckout(activeCheckoutPlan, billingCycle, {
                  isUpgrade: isUpgradeMode,
                });
                const upiId = PAYMENT_UPI_ID || 'jatinkhatri119@pingpay';
                const targetSlug = slug || toSlug(companyName) || 'workspace';

                return (
                  <div className="rounded-2xl border border-indigo-500/25 bg-[var(--surface-muted)] p-4 text-xs space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 font-extrabold text-[var(--ink)]">
                        <ShoppingBag className="h-3.5 w-3.5 text-indigo-500" />
                        Order Summary
                      </span>
                      {checkout.waiverApplied && (
                        <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                          ₹{SETUP_FEE_INR} Setup Fee Waived
                        </span>
                      )}
                    </div>

                    <div className="space-y-1.5 border-t border-[var(--glass-border)] pt-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--ink-2)]">
                        <span>{checkout.label}</span>
                        <div className="flex items-center gap-1.5">
                          {checkout.months > 1 && (
                            <>
                              <span className="text-[11px] text-[var(--ink-3)] line-through">
                                {formatInr(checkout.listTotalInr)}
                              </span>
                              <span className="rounded-full bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                                {checkout.percentOff}% OFF
                              </span>
                            </>
                          )}
                          <span className="font-bold text-[var(--ink)]">
                            {formatInr(checkout.planPriceInr)}
                          </span>
                        </div>
                      </div>
                      {checkout.months > 1 && (
                        <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          You save {formatInr(checkout.savingsInr)} • ≈ {formatInr(checkout.perMonthInr)}/mo
                        </div>
                      )}
                      {checkout.setupFeeInr > 0 && (
                        <div className="flex justify-between text-[var(--ink-2)]">
                          <span>One-Time Portal Setup Fee</span>
                          <span className="font-semibold text-[var(--ink)]">
                            +{formatInr(checkout.setupFeeInr)}
                          </span>
                        </div>
                      )}
                      {checkout.waiverApplied && (
                        <div className="flex justify-between text-emerald-700 dark:text-emerald-300">
                          <span>Setup Fee Credit / Launch Discount</span>
                          <span className="font-bold">−{formatInr(checkout.discountInr)}</span>
                        </div>
                      )}
                      <div className="flex justify-between border-t border-[var(--glass-border)] pt-1.5 text-sm font-extrabold text-[var(--ink)]">
                        <span>Total Payable</span>
                        <span>{formatInr(checkout.finalPayableInr)}</span>
                      </div>
                    </div>

                    {checkout.finalPayableInr > 0 && (
                      <div className="space-y-3 border-t border-[var(--glass-border)] pt-3">
                        <div className="flex flex-col items-center gap-3 rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg)] p-3 sm:flex-row">
                          <img
                            src={PAYMENT_QR_PATH}
                            alt={`UPI QR Code (${upiId})`}
                            className="h-32 w-32 shrink-0 rounded-xl border border-[var(--glass-border)] bg-white object-contain p-1"
                          />
                          <div className="min-w-0 flex-1 space-y-2 text-center sm:text-left">
                            <div>
                              <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                                Scan &amp; Pay via any UPI App
                              </div>
                              <div className="font-mono text-xs font-bold text-[var(--ink)]">
                                {upiId}
                              </div>
                            </div>
                            <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(upiId);
                                  setUpiCopied(true);
                                  window.setTimeout(() => setUpiCopied(false), 2000);
                                }}
                                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--glass-border)] bg-[var(--surface-muted)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--ink)]"
                              >
                                {upiCopied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                                {upiCopied ? 'Copied' : 'Copy UPI ID'}
                              </button>
                              <a
                                href={`upi://pay?pa=${encodeURIComponent(upiId)}&pn=Jatin%20Khatri&am=${encodeURIComponent(String(checkout.finalPayableInr))}&cu=INR`}
                                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700"
                              >
                                Pay {formatInr(checkout.finalPayableInr)} in UPI App
                              </a>
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div>
                            <input
                              type="text"
                              placeholder="Enter 12-digit UPI UTR / Ref *"
                              value={utrNumber}
                              onChange={(e) => setUtrNumber(e.target.value)}
                              className="portal-input py-2 text-xs font-mono"
                              required
                            />
                            {utrNumber.trim().length > 0 && !utrValid && (
                              <p className="mt-1 text-[10px] font-semibold text-rose-600 dark:text-rose-300">
                                Enter a valid 12-digit numeric UTR or 10–24 char UPI reference.
                              </p>
                            )}
                          </div>
                          <WhatsAppTopicButton
                            label="Send Confirmation on WhatsApp"
                            defaultTopic="payment_utr"
                            context={{
                              workspaceSlug: targetSlug,
                              companyName,
                              planLabel: checkout.label,
                              amountInr: checkout.finalPayableInr,
                              utr: utrNumber,
                              waiverApplied: checkout.waiverApplied,
                            }}
                            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                          />
                        </div>

                        <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] p-2.5 text-[11px] font-semibold text-[var(--ink-2)]">
                          <input
                            type="checkbox"
                            checked={paymentConfirmed}
                            onChange={(e) => setPaymentConfirmed(e.target.checked)}
                            className="mt-0.5"
                            required
                          />
                          <span>
                            I confirm that UPI payment of <strong>{formatInr(checkout.finalPayableInr)}</strong> to{' '}
                            <span className="font-mono font-bold text-[var(--ink)]">{upiId}</span> has been completed.
                          </span>
                        </label>
                      </div>
                    )}
                  </div>
                );
              })()}

              {!isUpgradeMode && (
              <div className="border-t border-[var(--glass-border)] pt-4">
                <h2 className="text-xs font-bold uppercase tracking-wide text-[var(--ink-2)]">
                  Owner Account
                </h2>
                <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-semibold text-[var(--ink-2)]">Owner Name</label>
                    <input
                      type="text"
                      className="portal-input mt-1"
                      placeholder="Full Name"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[var(--ink-2)]">Owner Email</label>
                    <input
                      type="email"
                      className="portal-input mt-1"
                      placeholder="owner@company.com"
                      value={ownerEmail}
                      onChange={(e) => setOwnerEmail(e.target.value)}
                      required
                    />
                  </div>
                </div>
                <div className="mt-3">
                  <PasswordStrengthBlock
                    value={ownerPassword}
                    onChange={setOwnerPassword}
                    label="Owner Password"
                    placeholder="Minimum 8 characters"
                    required
                  />
                </div>
              </div>
              )}

              {error && (
                <div className="rounded-xl bg-rose-500/12 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={busy || !canSubmitPayment}
                className="w-full cursor-pointer rounded-2xl bg-gradient-to-r from-indigo-600 via-violet-600 to-pink-500 py-3 text-sm font-bold text-white shadow-lg shadow-indigo-500/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy
                  ? isUpgradeMode
                    ? 'Submitting Upgrade...'
                    : 'Submitting Portal Request...'
                  : isUpgradeMode
                    ? `Submit Upgrade for Verification (${planTier.charAt(0).toUpperCase() + planTier.slice(1)})`
                    : 'Submit Portal for Payment Verification'}
              </button>
            </form>
          )}
        </div>

        <footer className="mt-6 flex flex-wrap items-center justify-center gap-4 text-xs text-[var(--ink-3)]">
          <Link href="/pricing" className="hover:underline">
            Pricing
          </Link>
          <Link href="/privacy" className="hover:underline">
            Privacy Policy
          </Link>
          <Link href="/terms" className="hover:underline">
            Terms of Service
          </Link>
          <WhatsAppTopicButton
            label="WhatsApp Support"
            defaultTopic={isUpgradeMode ? 'upgrade_renewal' : 'new_setup'}
            context={{
              workspaceSlug: slug || presetSlug || 'workspace',
              companyName,
            }}
            className="inline-flex cursor-pointer items-center gap-1 hover:underline"
          />
        </footer>
      </div>
    </div>
  );
}

export default function SetupWorkspacePage() {
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <SetupWorkspaceInner />
    </Suspense>
  );
}
