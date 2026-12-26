import { NextResponse } from 'next/server';
import {
  getFallbackHouseAds,
  type AdMonetizationType,
  type SponsorAdCreative,
} from '@/lib/ads';
import { getSupabaseAdminConfig, supabaseAdminRest } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

function normalizeAdType(raw?: string | null): AdMonetizationType {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'affiliate' || val === 'house') return val;
  return 'sponsor';
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const tenantSlug = String(searchParams.get('tenantSlug') || 'workspace')
    .trim()
    .toLowerCase();

  const cfg = getSupabaseAdminConfig();
  let maxSlots = 1;
  let planTier = 'free';

  if (cfg.configured && tenantSlug && tenantSlug !== 'workspace') {
    const tRes = await supabaseAdminRest<
      Array<{ plan_tier?: string; ad_max_slots?: number | null }>
    >(
      `/tenants?slug=eq.${encodeURIComponent(tenantSlug)}&select=plan_tier,ad_max_slots&limit=1`
    );
    const tenantRow = tRes.ok ? tRes.data?.[0] : null;
    if (!tenantRow) {
      const fallbackTenantRes = await supabaseAdminRest<Array<{ plan_tier?: string }>>(
        `/tenants?slug=eq.${encodeURIComponent(tenantSlug)}&select=plan_tier&limit=1`
      );
      if (fallbackTenantRes.ok && fallbackTenantRes.data?.[0]) {
        planTier = String(fallbackTenantRes.data[0].plan_tier || 'free').toLowerCase();
      }
    } else {
      planTier = String(tenantRow.plan_tier || 'free').toLowerCase();
      const rawSlots = Number(tenantRow.ad_max_slots);
      if (Number.isFinite(rawSlots) && rawSlots >= 1) {
        maxSlots = Math.min(3, Math.floor(rawSlots));
      }
    }
  }

  if (planTier !== 'free') {
    return NextResponse.json({
      ok: true,
      ad: null,
      ads: [],
      fallbackAds: [],
      hasCustomAds: false,
    });
  }

  let dbAds: SponsorAdCreative[] = [];
  if (cfg.configured) {
    const targetedFilter =
      tenantSlug && tenantSlug !== 'workspace'
        ? `&or=(target_tenant_slug.is.null,target_tenant_slug.eq.${encodeURIComponent(tenantSlug)})`
        : '&target_tenant_slug=is.null';

    let res = await supabaseAdminRest<
      Array<{
        id: string;
        title: string;
        description?: string;
        image_url?: string;
        cta_label?: string;
        outbound_url: string;
        badge_label?: string;
        ad_type?: string;
      }>
    >(
      `/sponsor_ads?is_active=eq.true${targetedFilter}&order=priority.desc,created_at.desc&limit=${maxSlots}`
    );

    if (!res.ok) {
      res = await supabaseAdminRest<
        Array<{
          id: string;
          title: string;
          description?: string;
          image_url?: string;
          cta_label?: string;
          outbound_url: string;
          badge_label?: string;
        }>
      >(
        `/sponsor_ads?is_active=eq.true&order=priority.desc,created_at.desc&limit=${maxSlots}`
      );
    }

    if (res.ok && Array.isArray(res.data)) {
      dbAds = res.data.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description || '',
        imageUrl: row.image_url || undefined,
        ctaLabel: row.cta_label || 'Learn More',
        outboundUrl: row.outbound_url,
        badgeLabel: row.badge_label || (row.ad_type === 'affiliate' ? 'Affiliate' : 'Sponsored'),
        adType: normalizeAdType(row.ad_type),
      }));
    }
  }

  const fallbackAds = getFallbackHouseAds(tenantSlug, maxSlots);

  return NextResponse.json({
    ok: true,
    ad: dbAds[0] || fallbackAds[0] || null,
    ads: dbAds,
    fallbackAds,
    hasCustomAds: dbAds.length > 0,
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as {
      adId?: string;
      tenantSlug?: string;
      planTier?: string;
      adType?: string;
      eventType?: 'impression' | 'click';
    } | null;

    const adId = String(body?.adId || 'house-upgrade-ad').trim();
    const tenantSlug = String(body?.tenantSlug || 'workspace').trim().toLowerCase();
    const planTier = String(body?.planTier || 'free').trim().toLowerCase();
    const adType = normalizeAdType(body?.adType || (adId.startsWith('house-') ? 'house' : 'sponsor'));
    const eventType = body?.eventType === 'click' ? 'click' : 'impression';

    if (planTier !== 'free') {
      return NextResponse.json({ ok: true, tracked: false });
    }

    const cfg = getSupabaseAdminConfig();
    let tracked = false;
    if (cfg.configured) {
      const payload: Record<string, unknown> = {
        ad_id: adId,
        tenant_slug: tenantSlug,
        plan_tier: planTier,
        ad_type: adType,
        event_type: eventType,
      };
      let insertRes = await supabaseAdminRest('/ad_events', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!insertRes.ok && /ad_type/i.test(insertRes.error || '')) {
        delete payload.ad_type;
        insertRes = await supabaseAdminRest('/ad_events', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      tracked = insertRes.ok;
      if (!insertRes.ok) {
        console.warn('[AdEvents] insert failed:', insertRes.status, insertRes.error);
      }
    }

    return NextResponse.json({ ok: true, tracked });
  } catch {
    return NextResponse.json({ ok: true, tracked: false });
  }
}
