'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  Check,
  Lock,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  Tag,
} from 'lucide-react';
import { SaasBrandMark } from '@/components/SaasBrandMark';
import { WhatsAppTopicButton } from '@/components/WhatsAppTopicSupport';
import { normalizeReferralCode } from '@/lib/commissions';
import {
  calculatePlanCheckout,
  formatInr,
  SETUP_FEE_INR,
  SUBSCRIPTION_PLANS,
  type BillingCycle,
} from '@/lib/pricing';

const REF_STORAGE_KEY = 'clinic_ops_ref_code';

const CYCLES: Array<{ id: BillingCycle; label: string; badge?: string }> = [
  { id: '1m', label: '1 Month' },
  { id: '3m', label: '3 Months' },
  { id: '6m', label: '6 Months', badge: `Save ₹${SETUP_FEE_INR}` },
  { id: '12m', label: '12 Months', badge: `Save ₹${SETUP_FEE_INR}` },
];

function PricingPageInner() {
  const searchParams = useSearchParams();
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [cycle, setCycle] = useState<BillingCycle>('6m');
  const [refCode, setRefCode] = useState('');

  useEffect(() => {
    const fromUrl = normalizeReferralCode(searchParams.get('ref'));
    if (fromUrl) {
      setRefCode(fromUrl);
      try {
        window.sessionStorage.setItem(REF_STORAGE_KEY, fromUrl);
        window.localStorage.setItem(REF_STORAGE_KEY, fromUrl);
      } catch {
        // ignore storage errors
      }
      return;
    }
    try {
      const savedRef = normalizeReferralCode(
        window.sessionStorage.getItem(REF_STORAGE_KEY) ||
          window.localStorage.getItem(REF_STORAGE_KEY)
      );
      if (savedRef) setRefCode(savedRef);
    } catch {
      // ignore storage errors
    }
  }, [searchParams]);

  const refQuery = refCode ? `&ref=${encodeURIComponent(refCode)}` : '';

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

  return (
    <div className="min-h-screen px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-6xl space-y-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-3">
            <SaasBrandMark className="h-10 w-10" />
            <div>
              <span className="block text-base font-extrabold tracking-tight text-[var(--ink)]">
                Clinic-Ops Attendance SaaS
              </span>
              <span className="block text-[11px] text-[var(--ink-3)]">
                Transparent Setup & Subscription Pricing
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2">
            <Link
              href="/setup"
              className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:border-indigo-400"
            >
              Create Workspace
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="glass-card cursor-pointer rounded-full p-2 text-[var(--ink)]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Launch Offer Banner */}
        <div className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-emerald-500/30 bg-emerald-500/10 px-5 py-3.5">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm">
            <Tag className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-300" />
            <span className="font-bold text-[var(--ink)]">
              Launch Offer: Save {formatInr(SETUP_FEE_INR)} — Setup fee waived /{' '}
              {formatInr(SETUP_FEE_INR)} off when you choose any 6-month or 12-month Silver, Gold, or Diamond plan.
            </span>
          </div>
          <span className="rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white">
            Auto-Applied at Checkout
          </span>
        </div>

        {/* Primary One-Time Setup Card */}
        <section className="glass-card flex flex-wrap items-center justify-between gap-6 rounded-3xl border border-indigo-500/25 p-6">
          <div className="max-w-2xl space-y-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
              <Sparkles className="h-3 w-3" /> Clinic Portal Setup
            </span>
            <h1 className="text-2xl font-extrabold text-[var(--ink)]">
              Verified Clinic Portal
            </h1>
            <p className="text-xs leading-relaxed text-[var(--ink-2)]">
              Get your own white-label attendance &amp; HR portal with custom logo upload, geofence setup, owner admin account, and Email + WhatsApp OTP login—activated after UPI UTR verification.
            </p>
          </div>

          <div className="flex flex-col items-start gap-2 sm:items-end">
            <div className="text-3xl font-extrabold text-[var(--ink)]">
              {formatInr(SETUP_FEE_INR)}
              <span className="ml-1.5 text-xs font-semibold text-[var(--ink-3)]">one-time</span>
            </div>
            <Link
              href={`/setup?plan=setup${refQuery}`}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-pink-500 px-5 py-3 text-xs font-bold text-white shadow-lg hover:brightness-110"
            >
              Start Clinic Portal Setup <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>

        {/* Billing Cycle Toggle */}
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold text-[var(--ink)]">
                Ongoing Subscription Plans
              </h2>
              <p className="text-xs text-[var(--ink-3)]">
                All paid plans are 100% ad-free and include automated expiry tracking.
              </p>
            </div>

            <div className="inline-flex rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-1">
              {CYCLES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCycle(c.id)}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                    cycle === c.id
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span>{c.label}</span>
                  {c.badge && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                        cycle === c.id
                          ? 'bg-white/20 text-white'
                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {c.badge}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-4">
            {/* Free Tier Card */}
            <div className="glass-card flex flex-col justify-between rounded-3xl p-6">
              <div>
                <h3 className="text-lg font-extrabold text-[var(--ink)]">Free</h3>
                <p className="mt-0.5 text-xs text-[var(--ink-3)]">
                  1 branch • Ad-supported starter
                </p>

                <div className="mt-4 space-y-1">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-3xl font-extrabold text-[var(--ink)]">₹0</span>
                    <span className="text-xs text-[var(--ink-3)]">/ subscription</span>
                  </div>
                  <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                    + {formatInr(SETUP_FEE_INR)} one-time setup fee applies (UPI UTR + approval required)
                  </div>
                </div>

                <ul className="mt-5 space-y-2.5 text-xs text-[var(--ink-2)]">
                  <li className="flex items-start gap-2">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    <span>Up to 1 branch</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    <span>Basic attendance &amp; leave tracking</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    <span>Ad-supported workspace (sponsor/house ads)</span>
                  </li>
                  <li className="flex items-start gap-2 text-[var(--ink-3)]">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>HR documents (Salary Slip, Offer &amp; Experience Letters) — Upgrade required</span>
                  </li>
                  <li className="flex items-start gap-2 text-[var(--ink-3)]">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>Export &amp; custom PDF branding — Upgrade required</span>
                  </li>
                </ul>
              </div>

              <Link
                href={`/setup?plan=free${refQuery}`}
                className="mt-6 inline-flex w-full items-center justify-center gap-1.5 rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] py-3 text-xs font-bold text-[var(--ink)] transition hover:border-indigo-400"
              >
                Select Free <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {SUBSCRIPTION_PLANS.map((plan) => {
              const calc = calculatePlanCheckout(plan.id, cycle);
              return (
                <div
                  key={plan.id}
                  className={`glass-card relative flex flex-col justify-between rounded-3xl p-6 ${
                    plan.popular ? 'border-2 border-indigo-500/60 shadow-xl' : ''
                  }`}
                >
                  {plan.popular && (
                    <span className="absolute -top-3 right-5 rounded-full bg-gradient-to-r from-indigo-600 to-pink-500 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-white shadow">
                      Most Popular
                    </span>
                  )}

                  <div>
                    <h3 className="text-lg font-extrabold text-[var(--ink)]">{plan.name}</h3>
                    <p className="mt-0.5 text-xs text-[var(--ink-3)]">{plan.subtitle}</p>

                    <div className="mt-4">
                      {calc.months > 1 ? (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-baseline gap-2">
                            <span className="text-xs text-[var(--ink-3)] line-through">
                              {formatInr(calc.listTotalInr)}
                            </span>
                            <span className="text-3xl font-extrabold text-[var(--ink)]">
                              {formatInr(calc.planPriceInr)}
                            </span>
                            <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                              {calc.percentOff}% OFF
                            </span>
                          </div>
                          <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            You save {formatInr(calc.savingsInr)} • ≈ {formatInr(calc.perMonthInr)}/mo
                          </div>
                          {calc.waiverApplied ? (
                            <div className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                              + {formatInr(calc.discountInr)} Setup Fee Waived
                            </div>
                          ) : (
                            <div className="text-[11px] text-[var(--ink-3)]">
                              + {formatInr(SETUP_FEE_INR)} one-time setup on new workspaces
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-3xl font-extrabold text-[var(--ink)]">
                              {formatInr(calc.planPriceInr)}
                            </span>
                            <span className="text-xs text-[var(--ink-3)]">/ 1 month</span>
                          </div>
                          <div className="text-[11px] text-[var(--ink-3)]">
                            + {formatInr(SETUP_FEE_INR)} one-time setup on new workspaces
                          </div>
                        </div>
                      )}
                    </div>

                    <ul className="mt-5 space-y-2.5 text-xs text-[var(--ink-2)]">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Link
                    href={`/setup?plan=${plan.id}&cycle=${cycle}${refQuery}`}
                    className={`mt-6 inline-flex w-full items-center justify-center gap-1.5 rounded-2xl py-3 text-xs font-bold transition ${
                      plan.popular
                        ? 'bg-gradient-to-r from-indigo-600 to-pink-500 text-white shadow-md hover:brightness-110'
                        : 'border border-[var(--glass-border)] bg-[var(--surface-muted)] text-[var(--ink)] hover:border-indigo-400'
                    }`}
                  >
                    Select {plan.name} <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              );
            })}
          </div>
        </section>

        <footer className="flex flex-wrap items-center justify-center gap-4 pt-4 text-xs text-[var(--ink-3)]">
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" /> UPI Manual Verification & Instant Activation
          </span>
          <Link href="/privacy" className="hover:underline">
            Privacy Policy
          </Link>
          <Link href="/terms" className="hover:underline">
            Terms of Service
          </Link>
          <WhatsAppTopicButton
            label="WhatsApp Support &amp; Sponsor Inquiry"
            defaultTopic="upgrade_renewal"
            className="inline-flex cursor-pointer items-center gap-1 hover:underline"
          />
        </footer>
      </div>
    </div>
  );
}

export default function PricingPage() {
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <PricingPageInner />
    </Suspense>
  );
}
