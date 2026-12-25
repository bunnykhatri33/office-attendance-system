'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, CheckCircle2, Moon, Sparkles, Sun } from 'lucide-react';
import { PasswordStrengthBlock } from '@/components/PasswordStrengthBlock';
import type { PlanTier } from '@/lib/types';

const PLAN_OPTIONS: Array<{ id: PlanTier; label: string; desc: string }> = [
  { id: 'free', label: 'Free', desc: 'Includes sponsor slot • Up to 15 staff' },
  { id: 'silver', label: 'Silver', desc: 'Ad-free • Multi-branch geofence' },
  { id: 'gold', label: 'Gold', desc: 'Ad-free • Payroll & A4 letters' },
  { id: 'diamond', label: 'Diamond', desc: 'Ad-free • Priority SLA & API access' },
];

function toSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export default function SetupWorkspacePage() {
  const router = useRouter();
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [companyName, setCompanyName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [logoUrl, setLogoUrl] = useState('/icons/logo.png');
  const [address, setAddress] = useState('');
  const [signatoryName, setSignatoryName] = useState('');
  const [planTier, setPlanTier] = useState<PlanTier>('free');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [createdUrl, setCreatedUrl] = useState('');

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_name: companyName,
          slug: slug || toSlug(companyName),
          logo_url: logoUrl,
          address,
          signatory_name: signatoryName,
          plan_tier: planTier,
          owner_name: ownerName,
          owner_email: ownerEmail,
          owner_password: ownerPassword,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        redirectUrl?: string;
      } | null;

      if (!res.ok || !data?.ok || !data.redirectUrl) {
        setError(data?.error || 'Could not provision workspace.');
        return;
      }
      setCreatedUrl(data.redirectUrl);
      router.push(data.redirectUrl);
    } catch {
      setError('Network error while creating workspace.');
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
                Create Your Attendance Workspace
              </h1>
              <p className="text-xs text-[var(--ink-3)]">
                White-Label B2B SaaS Onboarding • Instant Branded Portal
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
            <div className="space-y-4 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
              <h2 className="text-lg font-bold text-[var(--ink)]">Workspace Ready!</h2>
              <p className="text-xs text-[var(--ink-2)]">
                Redirecting you to <span className="font-mono font-bold">{createdUrl}</span>…
              </p>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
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
                <div>
                  <label className="text-xs font-semibold text-[var(--ink-2)]">
                    Logo URL (Optional)
                  </label>
                  <input
                    type="text"
                    className="portal-input mt-1"
                    placeholder="/icons/logo.png or https://..."
                    value={logoUrl}
                    onChange={(e) => setLogoUrl(e.target.value)}
                  />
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
                <label className="text-xs font-semibold text-[var(--ink-2)]">Plan Tier</label>
                <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {PLAN_OPTIONS.map((plan) => (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => setPlanTier(plan.id)}
                      className={`cursor-pointer rounded-2xl border p-2.5 text-left transition ${
                        planTier === plan.id
                          ? 'border-indigo-500 bg-indigo-500/12 text-[var(--ink)] shadow-sm'
                          : 'border-[var(--glass-border)] bg-[var(--surface-muted)] text-[var(--ink-2)]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span>{plan.label}</span>
                        {planTier === plan.id && <Sparkles className="h-3 w-3 text-indigo-500" />}
                      </div>
                      <div className="mt-1 text-[10px] leading-tight text-[var(--ink-3)]">
                        {plan.desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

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

              {error && (
                <div className="rounded-xl bg-rose-500/12 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full cursor-pointer rounded-2xl bg-gradient-to-r from-indigo-600 via-violet-600 to-pink-500 py-3 text-sm font-bold text-white shadow-lg shadow-indigo-500/25 transition hover:brightness-110 disabled:opacity-60"
              >
                {busy ? 'Provisioning Workspace...' : 'Create Branded Workspace'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
