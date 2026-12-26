import { NextResponse } from 'next/server';
import { calculateEstimatedAdRevenue } from '@/lib/ads';
import { getSupabaseAdminConfig, supabaseAdminRest } from '@/lib/supabase/admin';
import { isSuperAdminRequestAuthenticated } from '@/lib/super-admin';

export const dynamic = 'force-dynamic';

interface TenantRow {
  id: string;
  slug: string;
  company_name: string;
  logo_url?: string | null;
  address?: string | null;
  signatory_name?: string | null;
  plan_tier?: string;
  contact_phone?: string | null;
  plan_expires_at?: string | null;
  is_active?: boolean | null;
  payment_status?: string | null;
  entitlements_enabled?: boolean | null;
  payment_utr?: string | null;
  payment_cycle?: string | null;
  payment_amount_inr?: number | null;
  ad_max_slots?: number | null;
  ad_cpm_inr?: number | null;
  ad_cpc_inr?: number | null;
  created_at?: string;
}

export async function GET(request: Request) {
  if (!(await isSuperAdminRequestAuthenticated())) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const cfg = getSupabaseAdminConfig();
  if (!cfg.configured) {
    return NextResponse.json(
      { ok: false, error: 'Supabase admin is not configured.' },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(request.url);
  const defaultCpm = Number(searchParams.get('cpm')) || 120;
  const defaultCpc = Number(searchParams.get('cpc')) || 8;

  const fullSelect =
    'id,slug,company_name,logo_url,address,signatory_name,plan_tier,contact_phone,plan_expires_at,is_active,payment_status,entitlements_enabled,payment_utr,payment_cycle,payment_amount_inr,ad_max_slots,ad_cpm_inr,ad_cpc_inr,created_at';
  let tenantsRes = await supabaseAdminRest<TenantRow[]>(
    `/tenants?select=${fullSelect}&order=created_at.desc`
  );
  if (!tenantsRes.ok) {
    tenantsRes = await supabaseAdminRest<TenantRow[]>(
      '/tenants?select=id,slug,company_name,logo_url,address,signatory_name,plan_tier,contact_phone,plan_expires_at,is_active,ad_max_slots,ad_cpm_inr,ad_cpc_inr,created_at&order=created_at.desc'
    );
  }
  if (!tenantsRes.ok) {
    tenantsRes = await supabaseAdminRest<TenantRow[]>(
      '/tenants?select=id,slug,company_name,logo_url,address,signatory_name,plan_tier,created_at&order=created_at.desc'
    );
  }

  if (!tenantsRes.ok) {
    return NextResponse.json(
      { ok: false, error: tenantsRes.error || 'Failed to load tenants.' },
      { status: 500 }
    );
  }

  const [staffRes, adEventsRes, broadcastsRes] = await Promise.all([
    supabaseAdminRest<Array<{ tenant_id: string; is_active?: boolean }>>(
      '/staff?select=tenant_id,is_active'
    ),
    supabaseAdminRest<
      Array<{ tenant_slug: string; event_type: 'impression' | 'click' }>
    >('/ad_events?select=tenant_slug,event_type&limit=10000'),
    supabaseAdminRest<
      Array<{
        id: string;
        audience_filter: string;
        message_template: string;
        delivery_mode: string;
        recipient_count: number;
        sent_count: number;
        created_at: string;
      }>
    >('/super_admin_broadcasts?select=*&order=created_at.desc&limit=20'),
  ]);

  const staffCountByTenant = new Map<string, number>();
  if (staffRes.ok && Array.isArray(staffRes.data)) {
    for (const s of staffRes.data) {
      if (s.is_active === false) continue;
      staffCountByTenant.set(s.tenant_id, (staffCountByTenant.get(s.tenant_id) || 0) + 1);
    }
  }

  const adStatsBySlug = new Map<string, { impressions: number; clicks: number }>();
  if (adEventsRes.ok && Array.isArray(adEventsRes.data)) {
    for (const ev of adEventsRes.data) {
      const slug = String(ev.tenant_slug || '').toLowerCase();
      const cur = adStatsBySlug.get(slug) || { impressions: 0, clicks: 0 };
      if (ev.event_type === 'click') cur.clicks += 1;
      else cur.impressions += 1;
      adStatsBySlug.set(slug, cur);
    }
  }

  const nowMs = Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  const companies = (tenantsRes.data || []).map((row) => {
    const slug = String(row.slug || '').toLowerCase();
    const adStats = adStatsBySlug.get(slug) || { impressions: 0, clicks: 0 };
    const cpm = Number.isFinite(Number(row.ad_cpm_inr)) ? Number(row.ad_cpm_inr) : defaultCpm;
    const cpc = Number.isFinite(Number(row.ad_cpc_inr)) ? Number(row.ad_cpc_inr) : defaultCpc;
    const estimatedRevenueInr = calculateEstimatedAdRevenue({
      impressions: adStats.impressions,
      clicks: adStats.clicks,
      cpmInr: cpm,
      cpcInr: cpc,
    });
    const planTier = String(row.plan_tier || 'free').toLowerCase();
    const expiresMs = row.plan_expires_at ? Date.parse(row.plan_expires_at) : NaN;
    const daysLeft = Number.isFinite(expiresMs)
      ? Math.ceil((expiresMs - nowMs) / (24 * 60 * 60 * 1000))
      : null;

    return {
      id: row.id,
      slug,
      companyName: row.company_name,
      logoUrl: row.logo_url || '',
      address: row.address || '',
      planTier,
      contactPhone: row.contact_phone || '',
      planExpiresAt: row.plan_expires_at || null,
      daysLeft,
      isExpiringSoon:
        planTier !== 'free' &&
        Number.isFinite(expiresMs) &&
        expiresMs - nowMs <= sevenDaysMs,
      isActive: row.is_active !== false,
      paymentStatus: String(row.payment_status || 'verified').toLowerCase(),
      entitlementsEnabled: row.entitlements_enabled !== false,
      paymentUtr: row.payment_utr || '',
      paymentCycle: row.payment_cycle || '',
      paymentAmountInr: row.payment_amount_inr ?? null,
      adMaxSlots: Number(row.ad_max_slots) || 1,
      adCpmInr: cpm,
      adCpcInr: cpc,
      staffCount: staffCountByTenant.get(row.id) || 0,
      impressions: adStats.impressions,
      clicks: adStats.clicks,
      estimatedRevenueInr,
      portalUrl: `/c/${slug}`,
      createdAt: row.created_at || null,
    };
  });

  const totals = companies.reduce(
    (acc, c) => {
      acc.totalCompanies += 1;
      if (c.isActive) acc.activeCompanies += 1;
      if (c.paymentStatus === 'pending_verification') acc.pendingVerificationCount += 1;
      if (c.planTier === 'free') acc.freeCompanies += 1;
      else acc.paidCompanies += 1;
      if (c.isExpiringSoon) acc.expiringSoon += 1;
      acc.totalImpressions += c.impressions;
      acc.totalClicks += c.clicks;
      acc.totalEstimatedRevenueInr += c.estimatedRevenueInr;
      return acc;
    },
    {
      totalCompanies: 0,
      activeCompanies: 0,
      pendingVerificationCount: 0,
      freeCompanies: 0,
      paidCompanies: 0,
      expiringSoon: 0,
      totalImpressions: 0,
      totalClicks: 0,
      totalEstimatedRevenueInr: 0,
    }
  );
  totals.totalEstimatedRevenueInr =
    Math.round(totals.totalEstimatedRevenueInr * 100) / 100;

  return NextResponse.json({
    ok: true,
    totals,
    companies,
    broadcasts: broadcastsRes.ok ? broadcastsRes.data || [] : [],
  });
}
