'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  IndianRupee,
  Lock,
  LogOut,
  MessageSquare,
  Moon,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { SaasBrandMark } from '@/components/SaasBrandMark';

interface CompanyItem {
  id: string;
  slug: string;
  companyName: string;
  logoUrl: string;
  address: string;
  planTier: string;
  contactPhone: string;
  planExpiresAt: string | null;
  daysLeft: number | null;
  isExpiringSoon: boolean;
  isActive: boolean;
  paymentStatus: string;
  entitlementsEnabled: boolean;
  paymentUtr: string;
  paymentCycle: string;
  paymentAmountInr: number | null;
  adMaxSlots: number;
  adCpmInr: number;
  adCpcInr: number;
  staffCount: number;
  impressions: number;
  clicks: number;
  estimatedRevenueInr: number;
  portalUrl: string;
  createdAt: string | null;
}

interface OverviewTotals {
  totalCompanies: number;
  activeCompanies: number;
  pendingVerificationCount: number;
  freeCompanies: number;
  paidCompanies: number;
  expiringSoon: number;
  totalImpressions: number;
  totalClicks: number;
  totalEstimatedRevenueInr: number;
}

interface BroadcastRecipient {
  tenantId: string;
  slug: string;
  companyName: string;
  planTier: string;
  phone: string;
  message: string;
  waLink: string;
  gatewayStatus: 'ready' | 'sent' | 'unsupported';
}

interface SponsorAdItem {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  ctaLabel: string;
  outboundUrl: string;
  badgeLabel: string;
  adType: 'sponsor' | 'affiliate' | 'house';
  isActive: boolean;
  priority: number;
  targetTenantSlug: string;
  impressions: number;
  clicks: number;
}

interface PartnerItem {
  id: string;
  name: string;
  phone: string;
  upiId: string;
  refCode: string;
  isActive: boolean;
  totalDeals: number;
  pendingInr: number;
  paidInr: number;
}

const PLAN_TIERS = ['free', 'silver', 'gold', 'diamond'] as const;

function toDateInputValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function addDaysIso(days: number): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return d.toISOString();
}

export default function SuperAdminPage() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [configured, setConfigured] = useState(true);

  const [email, setEmail] = useState('jatinkhatri119@gmail.com');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [loading, setLoading] = useState(false);
  const [totals, setTotals] = useState<OverviewTotals | null>(null);
  const [companies, setCompanies] = useState<CompanyItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Partial<CompanyItem>>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);

  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<'all' | 'pending' | 'free' | 'paid' | 'expiring'>('all');
  const [cpmRate, setCpmRate] = useState(120);
  const [cpcRate, setCpcRate] = useState(8);

  // Broadcast state
  const [broadcastAudience, setBroadcastAudience] = useState<'all' | 'free' | 'paid' | 'expiring'>('free');
  const [broadcastMessage, setBroadcastMessage] = useState(
    'Hi {companyName}, upgrade your {planTier} workspace at {portalUrl} to unlock ad-free operations, unlimited branches & automated payroll!'
  );
  const [broadcastBusy, setBroadcastBusy] = useState(false);
  const [broadcastRecipients, setBroadcastRecipients] = useState<BroadcastRecipient[]>([]);

  // Ads / Creatives Manager state
  const [ads, setAds] = useState<SponsorAdItem[]>([]);
  const [adBusy, setAdBusy] = useState(false);
  const [editingAdId, setEditingAdId] = useState<string | null>(null);
  const [adTitle, setAdTitle] = useState('');
  const [adDescription, setAdDescription] = useState('');
  const [adImageUrl, setAdImageUrl] = useState('');
  const [adCtaLabel, setAdCtaLabel] = useState('Learn More');
  const [adOutboundUrl, setAdOutboundUrl] = useState('');
  const [adBadgeLabel, setAdBadgeLabel] = useState('Sponsored');
  const [adType, setAdType] = useState<'sponsor' | 'affiliate' | 'house'>('sponsor');
  const [adTypeFilter, setAdTypeFilter] = useState<'all' | 'sponsor' | 'affiliate'>('all');
  const [adPriority, setAdPriority] = useState(10);
  const [adTargetSlug, setAdTargetSlug] = useState('');
  const [adIsActive, setAdIsActive] = useState(true);
  const [ratesBusy, setRatesBusy] = useState(false);

  // Partners / Referrals state
  const [partners, setPartners] = useState<PartnerItem[]>([]);
  const [partnerName, setPartnerName] = useState('');
  const [partnerPhone, setPartnerPhone] = useState('');
  const [partnerUpi, setPartnerUpi] = useState('');
  const [partnerRefCode, setPartnerRefCode] = useState('');
  const [partnerBusy, setPartnerBusy] = useState(false);
  const [copiedPartnerId, setCopiedPartnerId] = useState<string | null>(null);

  const showToast = (text: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ text, kind });
    window.setTimeout(() => setToast((c) => (c?.text === text ? null : c)), 3500);
  };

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

  const loadPartners = useCallback(async () => {
    const res = await fetch('/api/super-admin/partners', { cache: 'no-store' }).catch(() => null);
    if (!res || !res.ok) return;
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      partners?: PartnerItem[];
    } | null;
    if (data?.ok && Array.isArray(data.partners)) {
      setPartners(data.partners);
    }
  }, []);

  const loadAds = useCallback(async () => {
    const res = await fetch('/api/super-admin/ads', { cache: 'no-store' }).catch(() => null);
    if (!res || !res.ok) return;
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      ads?: SponsorAdItem[];
    } | null;
    if (data?.ok && Array.isArray(data.ads)) {
      setAds(data.ads);
    }
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/super-admin/overview?cpm=${encodeURIComponent(cpmRate)}&cpc=${encodeURIComponent(cpcRate)}`,
        { cache: 'no-store' }
      );
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        totals?: OverviewTotals;
        companies?: CompanyItem[];
        error?: string;
      } | null;
      if (res.ok && data?.ok) {
        setTotals(data.totals || null);
        setCompanies(data.companies || []);
        void loadAds();
        void loadPartners();
      } else {
        showToast(data?.error || 'Failed to load platform overview.', 'err');
      }
    } finally {
      setLoading(false);
    }
  }, [cpmRate, cpcRate, loadAds]);

  useEffect(() => {
    fetch('/api/super-admin/login', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data: { authenticated?: boolean; configured?: boolean }) => {
        setConfigured(data?.configured !== false);
        setAuthenticated(Boolean(data?.authenticated));
        if (data?.authenticated) {
          void loadOverview();
        }
      })
      .catch(() => {})
      .finally(() => setCheckingAuth(false));
  }, [loadOverview]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authBusy) return;
    setAuthError('');
    setAuthBusy(true);
    try {
      const res = await fetch('/api/super-admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        setAuthError(data?.error || 'Invalid credentials.');
        return;
      }
      setPassword('');
      setAuthenticated(true);
      await loadOverview();
    } catch {
      setAuthError('Network error during sign-in.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/super-admin/login', { method: 'DELETE' }).catch(() => {});
    setAuthenticated(false);
    setCompanies([]);
    setTotals(null);
  };

  const updateDraft = (id: string, patch: Partial<CompanyItem>) => {
    setDrafts((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), ...patch } }));
  };

  const saveCompanyRow = async (company: CompanyItem) => {
    const patch = drafts[company.id];
    if (!patch || Object.keys(patch).length === 0) return;
    setSavingId(company.id);
    try {
      const res = await fetch('/api/super-admin/tenants', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: company.id,
          planTier: patch.planTier ?? company.planTier,
          planExpiresAt:
            patch.planExpiresAt !== undefined ? patch.planExpiresAt : company.planExpiresAt,
          isActive: patch.isActive !== undefined ? patch.isActive : company.isActive,
          adMaxSlots: patch.adMaxSlots ?? company.adMaxSlots,
          contactPhone: patch.contactPhone ?? company.contactPhone,
        }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'Failed to save tenant changes.', 'err');
        return;
      }
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[company.id];
        return next;
      });
      showToast(`Saved ${company.companyName}`);
      await loadOverview();
    } finally {
      setSavingId(null);
    }
  };

  const handlePaymentDecision = async (companyId: string, action: 'approve' | 'reject') => {
    setSavingId(companyId);
    try {
      const res = await fetch('/api/super-admin/tenants', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId: companyId, action }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        creditedCommissionInr?: number;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'Could not update verification status.', 'err');
        return;
      }
      showToast(
        action === 'approve'
          ? data.creditedCommissionInr
            ? `Workspace approved! Partner credited ₹${data.creditedCommissionInr}.`
            : 'Workspace approved & activated!'
          : 'Workspace rejected.'
      );
      await loadOverview();
    } finally {
      setSavingId(null);
    }
  };

  const handleStealthOpen = async (slug: string) => {
    const res = await fetch('/api/super-admin/impersonate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenantSlug: slug }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      redirectUrl?: string;
      error?: string;
    } | null;
    if (!res.ok || !data?.ok || !data.redirectUrl) {
      showToast(data?.error || 'Could not open stealth session.', 'err');
      return;
    }
    window.open(data.redirectUrl, '_blank', 'noopener');
  };

  const handleBroadcast = async (mode: 'wa_links' | 'openwa') => {
    setBroadcastBusy(true);
    try {
      const res = await fetch('/api/super-admin/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audience: broadcastAudience,
          message: broadcastMessage,
          mode,
          originUrl: typeof window !== 'undefined' ? window.location.origin : '',
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        recipients?: BroadcastRecipient[];
        recipientCount?: number;
        sentCount?: number;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'Broadcast failed.', 'err');
        return;
      }
      setBroadcastRecipients(data.recipients || []);
      showToast(
        mode === 'openwa'
          ? `Processed ${data.recipientCount || 0} recipients (${data.sentCount || 0} sent via gateway)`
          : `Generated ${data.recipientCount || 0} WhatsApp links`
      );
    } finally {
      setBroadcastBusy(false);
    }
  };

  const filteredCompanies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter((c) => {
      if (tierFilter === 'pending' && c.paymentStatus !== 'pending_verification') return false;
      if (tierFilter === 'free' && c.planTier !== 'free') return false;
      if (tierFilter === 'paid' && c.planTier === 'free') return false;
      if (tierFilter === 'expiring' && !c.isExpiringSoon) return false;
      if (!q) return true;
      return (
        c.companyName.toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q) ||
        c.contactPhone.toLowerCase().includes(q) ||
        c.paymentUtr.toLowerCase().includes(q)
      );
    });
  }, [companies, search, tierFilter]);

  if (checkingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-xs text-[var(--ink-3)]">
        Verifying platform session...
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-8">
        <div className="w-full max-w-md">
          <div className="mb-5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <SaasBrandMark className="h-10 w-10" />
              <div>
                <h1 className="text-base font-extrabold text-[var(--ink)]">Platform Console</h1>
                <p className="text-[11px] text-[var(--ink-3)]">Restricted Operator Access</p>
              </div>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              className="glass-card cursor-pointer rounded-full p-2 text-[var(--ink)]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>

          <div className="glass-card rounded-3xl p-6 shadow-xl">
            <div className="mb-4 flex items-center gap-2 text-xs font-bold text-indigo-600 dark:text-indigo-300">
              <Lock className="h-4 w-4" /> Server-Gated Authentication
            </div>

            {!configured && (
              <div className="mb-4 rounded-xl bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
                Set <code>SUPER_ADMIN_PASSWORD_HASH</code> and <code>SUPER_ADMIN_SESSION_SECRET</code> in Vercel env vars.
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-[var(--ink-2)]">Operator Email</label>
                <input
                  type="email"
                  className="portal-input mt-1"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--ink-2)]">Password</label>
                <input
                  type="password"
                  className="portal-input mt-1"
                  placeholder="Enter operator password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              {authError && (
                <div className="rounded-xl bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300">
                  {authError}
                </div>
              )}
              <button
                type="submit"
                disabled={authBusy}
                className="w-full cursor-pointer rounded-2xl bg-gradient-to-r from-indigo-600 to-pink-500 py-3 text-sm font-bold text-white shadow-md hover:brightness-110 disabled:opacity-60"
              >
                {authBusy ? 'Signing In...' : 'Sign In to Super-Admin'}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen px-4 py-6 sm:px-6">
      {toast && (
        <div
          className={`fixed right-4 top-4 z-50 rounded-2xl px-4 py-2.5 text-xs font-bold text-white shadow-lg ${
            toast.kind === 'err' ? 'bg-rose-600' : 'bg-emerald-600'
          }`}
        >
          {toast.text}
        </div>
      )}

      <div className="mx-auto max-w-7xl space-y-6">
        <header className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-3xl px-5 py-4">
          <div className="flex items-center gap-3">
            <SaasBrandMark className="h-10 w-10" />
            <div>
              <h1 className="text-lg font-extrabold text-[var(--ink)]">
                Clinic-Ops Platform Super-Admin
              </h1>
              <p className="text-xs text-[var(--ink-3)]">
                Multi-Tenant Plans • Expiry Control • Free-Tier Ad Revenue • Stealth Access
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadOverview()}
              disabled={loading}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="cursor-pointer rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-2 text-[var(--ink)]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </button>
          </div>
        </header>

        {/* KPI Cards */}
        {totals && (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="glass-card rounded-3xl p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--ink-3)]">
                <span>Total Companies</span>
                <Building2 className="h-4 w-4 text-indigo-500" />
              </div>
              <div className="mt-1 text-2xl font-extrabold text-[var(--ink)]">
                {totals.totalCompanies}
              </div>
              <div className="text-[11px] text-[var(--ink-3)]">
                {totals.activeCompanies} active • {totals.freeCompanies} free / {totals.paidCompanies} paid
              </div>
            </div>

            <div className="glass-card rounded-3xl p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--ink-3)]">
                <span>Expiring Soon (≤7d)</span>
                <CalendarClock className="h-4 w-4 text-amber-500" />
              </div>
              <div className="mt-1 text-2xl font-extrabold text-[var(--ink)]">
                {totals.expiringSoon}
              </div>
              <div className="text-[11px] text-[var(--ink-3)]">Paid workspaces needing renewal</div>
            </div>

            <div className="glass-card rounded-3xl p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--ink-3)]">
                <span>Free-Tier Ad Traffic</span>
                <Sparkles className="h-4 w-4 text-pink-500" />
              </div>
              <div className="mt-1 text-2xl font-extrabold text-[var(--ink)]">
                {totals.totalImpressions.toLocaleString()}
              </div>
              <div className="text-[11px] text-[var(--ink-3)]">
                {totals.totalClicks.toLocaleString()} clicks recorded
              </div>
            </div>

            <div className="glass-card rounded-3xl p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--ink-3)]">
                <span>Est. Ad Revenue</span>
                <IndianRupee className="h-4 w-4 text-emerald-500" />
              </div>
              <div className="mt-1 text-2xl font-extrabold text-[var(--ink)]">
                ₹{totals.totalEstimatedRevenueInr.toLocaleString('en-IN')}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--ink-3)]">
                <span>CPM ₹</span>
                <input
                  type="number"
                  value={cpmRate}
                  onChange={(e) => setCpmRate(Number(e.target.value) || 0)}
                  className="w-12 rounded border border-[var(--glass-border)] bg-transparent px-1 py-0.5 text-[var(--ink)]"
                />
                <span>CPC ₹</span>
                <input
                  type="number"
                  value={cpcRate}
                  onChange={(e) => setCpcRate(Number(e.target.value) || 0)}
                  className="w-10 rounded border border-[var(--glass-border)] bg-transparent px-1 py-0.5 text-[var(--ink)]"
                />
                <button
                  type="button"
                  disabled={ratesBusy}
                  onClick={async () => {
                    setRatesBusy(true);
                    try {
                      const r = await fetch('/api/super-admin/ads', {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          action: 'apply_rates',
                          cpmInr: cpmRate,
                          cpcInr: cpcRate,
                        }),
                      });
                      const d = (await r.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
                      if (!r.ok || !d?.ok) {
                        showToast(d?.error || 'Could not apply rates.', 'err');
                      } else {
                        showToast('CPM/CPC rates saved');
                        await loadOverview();
                      }
                    } finally {
                      setRatesBusy(false);
                    }
                  }}
                  className="cursor-pointer rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white"
                >
                  {ratesBusy ? '...' : 'Apply'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Companies Management Table */}
        <section className="glass-card rounded-3xl p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-extrabold text-[var(--ink)]">
              Workspaces ({filteredCompanies.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search company, slug, phone..."
                className="portal-input w-56 py-1.5 text-xs"
              />
              {(['all', 'pending', 'free', 'paid', 'expiring'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setTierFilter(f)}
                  className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-bold capitalize ${
                    tierFilter === f
                      ? 'bg-indigo-600 text-white'
                      : 'border border-[var(--glass-border)] bg-[var(--surface-muted)] text-[var(--ink-2)]'
                  }`}
                >
                  {f === 'pending'
                    ? `Pending (${totals?.pendingVerificationCount || 0})`
                    : f}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--glass-border)] text-[11px] uppercase text-[var(--ink-3)]">
                  <th className="py-2 pr-3">Company & Portal</th>
                  <th className="py-2 pr-3">Contact</th>
                  <th className="py-2 pr-3">Staff</th>
                  <th className="py-2 pr-3">Plan</th>
                  <th className="py-2 pr-3">Expiry Date</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Free Ads (Cap / Rev)</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--glass-border)]">
                {filteredCompanies.map((c) => {
                  const d = drafts[c.id] || {};
                  const planTier = (d.planTier ?? c.planTier) as string;
                  const isActive = d.isActive !== undefined ? d.isActive : c.isActive;
                  const expiresAt =
                    d.planExpiresAt !== undefined ? d.planExpiresAt : c.planExpiresAt;
                  const adMaxSlots = d.adMaxSlots ?? c.adMaxSlots;
                  const hasChanges = Boolean(drafts[c.id] && Object.keys(drafts[c.id]).length > 0);

                  return (
                    <tr key={c.id} className="align-middle">
                      <td className="py-3 pr-3">
                        <div className="font-bold text-[var(--ink)]">{c.companyName}</div>
                        <Link
                          href={c.portalUrl}
                          target="_blank"
                          className="inline-flex items-center gap-1 font-mono text-[11px] text-indigo-600 hover:underline dark:text-indigo-300"
                        >
                          {c.portalUrl} <ExternalLink className="h-3 w-3" />
                        </Link>
                      </td>
                      <td className="py-3 pr-3">
                        {c.contactPhone ? (
                          <a
                            href={`https://wa.me/${encodeURIComponent(c.contactPhone)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-600 hover:underline dark:text-emerald-300"
                          >
                            +{c.contactPhone}
                          </a>
                        ) : (
                          <span className="text-[11px] text-[var(--ink-3)]">Not set</span>
                        )}
                      </td>
                      <td className="py-3 pr-3">
                        <span className="inline-flex items-center gap-1 font-semibold text-[var(--ink)]">
                          <Users className="h-3.5 w-3.5 text-indigo-500" /> {c.staffCount}
                        </span>
                      </td>
                      <td className="py-3 pr-3">
                        <select
                          value={planTier}
                          onChange={(e) => updateDraft(c.id, { planTier: e.target.value })}
                          className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-2 py-1 text-xs font-semibold capitalize text-[var(--ink)]"
                        >
                          {PLAN_TIERS.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-1">
                          <input
                            type="date"
                            value={toDateInputValue(expiresAt || null)}
                            onChange={(e) =>
                              updateDraft(c.id, {
                                planExpiresAt: e.target.value
                                  ? new Date(`${e.target.value}T23:59:59Z`).toISOString()
                                  : null,
                              })
                            }
                            className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-2 py-1 text-[11px] text-[var(--ink)]"
                          />
                          <button
                            type="button"
                            onClick={() => updateDraft(c.id, { planExpiresAt: addDaysIso(30) })}
                            className="cursor-pointer rounded-lg border border-[var(--glass-border)] px-1.5 py-1 text-[10px] font-semibold text-[var(--ink-2)]"
                            title="Set +30 days"
                          >
                            +30d
                          </button>
                          <button
                            type="button"
                            onClick={() => updateDraft(c.id, { planExpiresAt: addDaysIso(365) })}
                            className="cursor-pointer rounded-lg border border-[var(--glass-border)] px-1.5 py-1 text-[10px] font-semibold text-[var(--ink-2)]"
                            title="Set +1 year"
                          >
                            +1y
                          </button>
                        </div>
                        {c.daysLeft !== null && (
                          <div
                            className={`mt-0.5 text-[10px] font-semibold ${
                              c.daysLeft <= 7 ? 'text-rose-500' : 'text-[var(--ink-3)]'
                            }`}
                          >
                            {c.daysLeft <= 0 ? 'Expired' : `${c.daysLeft}d left`}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-3">
                        <div className="flex flex-col gap-1">
                          <button
                            type="button"
                            onClick={() => updateDraft(c.id, { isActive: !isActive })}
                            className={`w-fit cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-bold ${
                              isActive
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                                : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                            }`}
                          >
                            {isActive ? 'Active' : 'Inactive'}
                          </button>
                          {c.paymentStatus === 'pending_verification' && (
                            <span className="w-fit rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                              Pending UTR: {c.paymentUtr || 'N/A'}
                              {c.paymentAmountInr ? ` • ₹${c.paymentAmountInr}` : ''}
                              {c.paymentCycle ? ` (${c.paymentCycle})` : ''}
                            </span>
                          )}
                          {c.paymentStatus === 'rejected' && (
                            <span className="w-fit rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-600 dark:text-rose-300">
                              Rejected
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-2">
                          <select
                            value={adMaxSlots}
                            onChange={(e) =>
                              updateDraft(c.id, { adMaxSlots: Number(e.target.value) || 1 })
                            }
                            className="rounded-lg border border-[var(--glass-border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] text-[var(--ink)]"
                            title="Max ad slots for Free tier"
                          >
                            <option value={1}>1 slot</option>
                            <option value={2}>2 slots</option>
                            <option value={3}>3 slots</option>
                          </select>
                          <span className="text-[11px] text-[var(--ink-2)]">
                            {c.impressions} imp / {c.clicks} clk •{' '}
                            <strong className="text-emerald-600 dark:text-emerald-300">
                              ₹{c.estimatedRevenueInr}
                            </strong>
                          </span>
                        </div>
                      </td>
                      <td className="py-3 text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {c.paymentStatus === 'pending_verification' && (
                            <>
                              <button
                                type="button"
                                disabled={savingId === c.id}
                                onClick={() => void handlePaymentDecision(c.id, 'approve')}
                                className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                              >
                                <CheckCircle2 className="h-3 w-3" /> Approve &amp; Activate
                              </button>
                              <button
                                type="button"
                                disabled={savingId === c.id}
                                onClick={() => void handlePaymentDecision(c.id, 'reject')}
                                className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-rose-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-rose-700"
                              >
                                Reject
                              </button>
                            </>
                          )}
                          {hasChanges && (
                            <button
                              type="button"
                              disabled={savingId === c.id}
                              onClick={() => void saveCompanyRow(c)}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              {savingId === c.id ? 'Saving...' : 'Save'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleStealthOpen(c.slug)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700"
                            title="Open Tenant Admin without recording Super-Admin identity"
                          >
                            <UserCheck className="h-3 w-3" /> Open Tenant Admin
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Free-Tier Ads / Creatives Manager */}
        <section className="glass-card rounded-3xl p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-[var(--ink)]">
                Free-Tier Ads / Creatives ({ads.length})
              </h2>
              <p className="text-[11px] text-[var(--ink-3)]">
                Shown only on Free workspaces up to each tenant&apos;s slot cap. Priority: Sponsor/Affiliate → Alt Ad Network → House Ad.
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-[var(--ink-2)]">
                <span>
                  Sponsor:{' '}
                  <strong>
                    {ads.filter((a) => a.adType === 'sponsor').reduce((s, a) => s + a.impressions, 0)} imp /{' '}
                    {ads.filter((a) => a.adType === 'sponsor').reduce((s, a) => s + a.clicks, 0)} clk
                  </strong>
                </span>
                <span>
                  Affiliate:{' '}
                  <strong>
                    {ads.filter((a) => a.adType === 'affiliate').reduce((s, a) => s + a.impressions, 0)} imp /{' '}
                    {ads.filter((a) => a.adType === 'affiliate').reduce((s, a) => s + a.clicks, 0)} clk
                  </strong>
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', 'sponsor', 'affiliate'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setAdTypeFilter(t)}
                  className={`cursor-pointer rounded-xl px-2.5 py-1 text-xs font-bold capitalize ${
                    adTypeFilter === t
                      ? 'bg-indigo-600 text-white'
                      : 'border border-[var(--glass-border)] bg-[var(--surface-muted)] text-[var(--ink-2)]'
                  }`}
                >
                  {t}
                </button>
              ))}
              {editingAdId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingAdId(null);
                    setAdTitle('');
                    setAdDescription('');
                    setAdImageUrl('');
                    setAdCtaLabel('Learn More');
                    setAdOutboundUrl('');
                    setAdBadgeLabel('Sponsored');
                    setAdType('sponsor');
                    setAdPriority(10);
                    setAdTargetSlug('');
                    setAdIsActive(true);
                  }}
                  className="cursor-pointer rounded-xl border border-[var(--glass-border)] px-3 py-1 text-xs font-semibold text-[var(--ink-2)]"
                >
                  Cancel Edit
                </button>
              )}
            </div>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (adBusy) return;
              setAdBusy(true);
              try {
                const res = await fetch('/api/super-admin/ads', {
                  method: editingAdId ? 'PATCH' : 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    ...(editingAdId ? { id: editingAdId } : {}),
                    title: adTitle,
                    description: adDescription,
                    imageUrl: adImageUrl,
                    ctaLabel: adCtaLabel,
                    outboundUrl: adOutboundUrl,
                    badgeLabel: adBadgeLabel,
                    adType,
                    priority: adPriority,
                    targetTenantSlug: adTargetSlug,
                    isActive: adIsActive,
                  }),
                });
                const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
                if (!res.ok || !data?.ok) {
                  showToast(data?.error || 'Could not save ad creative.', 'err');
                  return;
                }
                showToast(editingAdId ? 'Ad updated' : 'Ad created');
                setEditingAdId(null);
                setAdTitle('');
                setAdDescription('');
                setAdImageUrl('');
                setAdCtaLabel('Learn More');
                setAdOutboundUrl('');
                setAdBadgeLabel('Sponsored');
                setAdType('sponsor');
                setAdPriority(10);
                setAdTargetSlug('');
                setAdIsActive(true);
                await loadAds();
              } finally {
                setAdBusy(false);
              }
            }}
            className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-4 sm:grid-cols-3"
          >
            <input
              type="text"
              placeholder="Ad Title *"
              value={adTitle}
              onChange={(e) => setAdTitle(e.target.value)}
              className="portal-input text-xs"
              required
            />
            <input
              type="text"
              placeholder="Target URL * (https://... or /setup?upgrade=1)"
              value={adOutboundUrl}
              onChange={(e) => setAdOutboundUrl(e.target.value)}
              className="portal-input text-xs"
              required
            />
            <input
              type="text"
              placeholder="Image / Banner URL (optional)"
              value={adImageUrl}
              onChange={(e) => setAdImageUrl(e.target.value)}
              className="portal-input text-xs"
            />
            <input
              type="text"
              placeholder="Body / Description"
              value={adDescription}
              onChange={(e) => setAdDescription(e.target.value)}
              className="portal-input text-xs sm:col-span-2"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="CTA Label"
                value={adCtaLabel}
                onChange={(e) => setAdCtaLabel(e.target.value)}
                className="portal-input text-xs"
              />
              <input
                type="text"
                placeholder="Badge"
                value={adBadgeLabel}
                onChange={(e) => setAdBadgeLabel(e.target.value)}
                className="portal-input text-xs"
              />
            </div>
            <select
              value={adType}
              onChange={(e) => {
                const nextType = e.target.value as 'sponsor' | 'affiliate' | 'house';
                setAdType(nextType);
                if (nextType === 'affiliate' && adBadgeLabel === 'Sponsored') {
                  setAdBadgeLabel('Affiliate');
                } else if (nextType === 'sponsor' && adBadgeLabel === 'Affiliate') {
                  setAdBadgeLabel('Sponsored');
                }
              }}
              className="portal-input text-xs"
              aria-label="Ad Monetization Type"
            >
              <option value="sponsor">Sponsor Ad</option>
              <option value="affiliate">Affiliate Link (Amazon / SaaS)</option>
              <option value="house">House Ad</option>
            </select>
            <select
              value={adTargetSlug}
              onChange={(e) => setAdTargetSlug(e.target.value)}
              className="portal-input text-xs"
            >
              <option value="">All Free Workspaces</option>
              {companies
                .filter((c) => c.planTier === 'free')
                .map((c) => (
                  <option key={c.id} value={c.slug}>
                    Only /c/{c.slug}
                  </option>
                ))}
            </select>
            <div className="flex items-center gap-3 text-xs">
              <label className="flex items-center gap-1.5 font-semibold text-[var(--ink-2)]">
                Priority
                <input
                  type="number"
                  value={adPriority}
                  onChange={(e) => setAdPriority(Number(e.target.value) || 0)}
                  className="portal-input w-16 py-1 text-xs"
                />
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 font-semibold text-[var(--ink-2)]">
                <input
                  type="checkbox"
                  checked={adIsActive}
                  onChange={(e) => setAdIsActive(e.target.checked)}
                />
                Active
              </label>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={adBusy}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                <Plus className="h-3.5 w-3.5" />
                {adBusy ? 'Saving...' : editingAdId ? 'Update Ad' : 'Create Ad'}
              </button>
            </div>
          </form>

          {ads.filter((a) => adTypeFilter === 'all' || a.adType === adTypeFilter).length > 0 && (
            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {ads
                .filter((a) => adTypeFilter === 'all' || a.adType === adTypeFilter)
                .map((ad) => (
                <div
                  key={ad.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          ad.adType === 'affiliate'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            : 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                        }`}
                      >
                        {ad.adType}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          ad.isActive
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                            : 'bg-slate-500/15 text-[var(--ink-3)]'
                        }`}
                      >
                        {ad.isActive ? 'Active' : 'Paused'}
                      </span>
                      <span className="truncate font-bold text-[var(--ink)]">{ad.title}</span>
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-[var(--ink-3)]">
                      {ad.targetTenantSlug ? `Target: /c/${ad.targetTenantSlug}` : 'All Free'} • Prio {ad.priority} • {ad.impressions} imp / {ad.clicks} clk
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAdId(ad.id);
                        setAdTitle(ad.title);
                        setAdDescription(ad.description);
                        setAdImageUrl(ad.imageUrl);
                        setAdCtaLabel(ad.ctaLabel);
                        setAdOutboundUrl(ad.outboundUrl);
                        setAdBadgeLabel(ad.badgeLabel);
                        setAdType(ad.adType || 'sponsor');
                        setAdPriority(ad.priority);
                        setAdTargetSlug(ad.targetTenantSlug);
                        setAdIsActive(ad.isActive);
                      }}
                      className="cursor-pointer rounded-lg border border-[var(--glass-border)] px-2 py-1 text-[11px] font-semibold text-[var(--ink-2)]"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch('/api/super-admin/ads', {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ id: ad.id, isActive: !ad.isActive }),
                        });
                        await loadAds();
                      }}
                      className="cursor-pointer rounded-lg border border-[var(--glass-border)] px-2 py-1 text-[11px] font-semibold text-[var(--ink-2)]"
                    >
                      {ad.isActive ? 'Pause' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch(`/api/super-admin/ads?id=${encodeURIComponent(ad.id)}`, {
                          method: 'DELETE',
                        });
                        await loadAds();
                        showToast('Ad deleted');
                      }}
                      className="cursor-pointer rounded-lg bg-rose-500/15 p-1.5 text-rose-600 dark:text-rose-300"
                      aria-label="Delete ad"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Partners / Referrals */}
        <section className="glass-card rounded-3xl p-5">
          <div className="mb-4">
            <h2 className="text-sm font-extrabold text-[var(--ink)]">
              Partners / Referrals ({partners.length})
            </h2>
            <p className="text-[11px] text-[var(--ink-3)]">
              Free setup: ₹60 flat on first approval • Paid tiers: 25% first cycle, 10% recurring renewals.
            </p>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (partnerBusy) return;
              setPartnerBusy(true);
              try {
                const res = await fetch('/api/super-admin/partners', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    name: partnerName,
                    phone: partnerPhone,
                    upiId: partnerUpi,
                    refCode: partnerRefCode,
                  }),
                });
                const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
                if (!res.ok || !data?.ok) {
                  showToast(data?.error || 'Could not add partner.', 'err');
                  return;
                }
                setPartnerName('');
                setPartnerPhone('');
                setPartnerUpi('');
                setPartnerRefCode('');
                showToast('Partner added');
                await loadPartners();
              } finally {
                setPartnerBusy(false);
              }
            }}
            className="grid grid-cols-1 gap-2 rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-4 sm:grid-cols-5"
          >
            <input
              type="text"
              placeholder="Partner Name *"
              value={partnerName}
              onChange={(e) => setPartnerName(e.target.value)}
              className="portal-input text-xs"
              required
            />
            <input
              type="tel"
              placeholder="Phone / WhatsApp *"
              value={partnerPhone}
              onChange={(e) => setPartnerPhone(e.target.value)}
              className="portal-input text-xs"
              required
            />
            <input
              type="text"
              placeholder="UPI ID * (name@upi)"
              value={partnerUpi}
              onChange={(e) => setPartnerUpi(e.target.value)}
              className="portal-input text-xs"
              required
            />
            <input
              type="text"
              placeholder="Ref Code (auto if blank)"
              value={partnerRefCode}
              onChange={(e) => setPartnerRefCode(e.target.value.toUpperCase())}
              className="portal-input font-mono text-xs uppercase"
            />
            <button
              type="submit"
              disabled={partnerBusy}
              className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" />
              {partnerBusy ? 'Adding...' : 'Add Partner'}
            </button>
          </form>

          {partners.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--glass-border)] text-[11px] uppercase text-[var(--ink-3)]">
                    <th className="py-2 pr-3">Partner</th>
                    <th className="py-2 pr-3">Phone &amp; UPI</th>
                    <th className="py-2 pr-3">Ref Code &amp; Link</th>
                    <th className="py-2 pr-3">Verified Deals</th>
                    <th className="py-2 pr-3">Pending (₹)</th>
                    <th className="py-2 pr-3">Total Paid (₹)</th>
                    <th className="py-2 text-right">Payout</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--glass-border)]">
                  {partners.map((p) => {
                    const origin = typeof window !== 'undefined' ? window.location.origin : '';
                    const refLink = `${origin}/pricing?ref=${encodeURIComponent(p.refCode)}`;
                    return (
                      <tr key={p.id}>
                        <td className="py-2.5 pr-3 font-bold text-[var(--ink)]">{p.name}</td>
                        <td className="py-2.5 pr-3">
                          <div className="font-mono text-[11px] text-[var(--ink-2)]">+{p.phone}</div>
                          <div className="font-mono text-[11px] text-[var(--ink-3)]">{p.upiId}</div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-2">
                            <span className="rounded-lg bg-indigo-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-600 dark:text-indigo-300">
                              {p.refCode}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(refLink);
                                setCopiedPartnerId(p.id);
                                window.setTimeout(() => setCopiedPartnerId(null), 2000);
                              }}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--glass-border)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ink-2)]"
                            >
                              {copiedPartnerId === p.id ? (
                                <Check className="h-3 w-3 text-emerald-500" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              {copiedPartnerId === p.id ? 'Copied' : 'Copy Link'}
                            </button>
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 font-bold text-[var(--ink)]">{p.totalDeals}</td>
                        <td className="py-2.5 pr-3 font-bold text-amber-600 dark:text-amber-300">
                          ₹{p.pendingInr.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 pr-3 font-bold text-emerald-600 dark:text-emerald-300">
                          ₹{p.paidInr.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            disabled={p.pendingInr <= 0}
                            onClick={async () => {
                              const r = await fetch('/api/super-admin/partners', {
                                method: 'PATCH',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ action: 'mark_paid', partnerId: p.id }),
                              });
                              const d = (await r.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
                              if (!r.ok || !d?.ok) {
                                showToast(d?.error || 'Could not mark paid.', 'err');
                                return;
                              }
                              showToast(`Marked ₹${p.pendingInr} paid for ${p.name}`);
                              await loadPartners();
                            }}
                            className="cursor-pointer rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            Mark Paid
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Broadcast / Offer Messaging */}
        <section className="glass-card rounded-3xl p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-emerald-500" />
              <h2 className="text-sm font-extrabold text-[var(--ink)]">
                WhatsApp Broadcast & Renewal Outreach
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', 'free', 'paid', 'expiring'] as const).map((aud) => (
                <button
                  key={aud}
                  type="button"
                  onClick={() => setBroadcastAudience(aud)}
                  className={`cursor-pointer rounded-xl px-3 py-1 text-xs font-bold capitalize ${
                    broadcastAudience === aud
                      ? 'bg-emerald-600 text-white'
                      : 'border border-[var(--glass-border)] bg-[var(--surface-muted)] text-[var(--ink-2)]'
                  }`}
                >
                  {aud === 'expiring' ? 'Expiring Soon' : aud}
                </button>
              ))}
            </div>
          </div>

          <textarea
            rows={3}
            value={broadcastMessage}
            onChange={(e) => setBroadcastMessage(e.target.value)}
            className="portal-input w-full text-xs"
          />
          <p className="mt-1 text-[11px] text-[var(--ink-3)]">
            Variables: <code>{'{companyName}'}</code>, <code>{'{planTier}'}</code>,{' '}
            <code>{'{expiryDate}'}</code>, <code>{'{portalUrl}'}</code>
          </p>

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={broadcastBusy}
              onClick={() => void handleBroadcast('wa_links')}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" /> Generate WhatsApp Links
            </button>
            <button
              type="button"
              disabled={broadcastBusy}
              onClick={() => void handleBroadcast('openwa')}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-4 py-2 text-xs font-bold text-[var(--ink)] disabled:opacity-60"
            >
              <ShieldCheck className="h-3.5 w-3.5" /> Send via OpenWA Gateway
            </button>
          </div>

          {broadcastRecipients.length > 0 && (
            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {broadcastRecipients.map((r) => (
                <div
                  key={r.tenantId}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-muted)] p-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-bold text-[var(--ink)]">{r.companyName}</div>
                    <div className="text-[11px] text-[var(--ink-3)]">
                      +{r.phone} • {r.planTier.toUpperCase()}
                      {r.gatewayStatus === 'sent' && ' • Sent'}
                    </div>
                  </div>
                  <a
                    href={r.waLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 rounded-xl bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white"
                  >
                    Open WA
                  </a>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
