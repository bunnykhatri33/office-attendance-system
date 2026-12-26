import { NextResponse } from 'next/server';
import { getSupabaseAdminConfig, supabaseAdminRest } from '@/lib/supabase/admin';
import { isSuperAdminRequestAuthenticated } from '@/lib/super-admin';

export const dynamic = 'force-dynamic';

interface SponsorAdRow {
  id: string;
  title: string;
  description: string;
  image_url?: string | null;
  cta_label: string;
  outbound_url: string;
  badge_label: string;
  ad_type?: string | null;
  is_active: boolean;
  priority: number;
  target_tenant_slug?: string | null;
  created_at: string;
}

function normalizeAdType(raw?: string | null): 'sponsor' | 'affiliate' | 'house' {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'affiliate' || val === 'house') return val;
  return 'sponsor';
}

export async function GET() {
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

  const [adsRes, eventsRes] = await Promise.all([
    supabaseAdminRest<SponsorAdRow[]>(
      '/sponsor_ads?select=*&order=priority.desc,created_at.desc'
    ),
    supabaseAdminRest<Array<{ ad_id: string; event_type: 'impression' | 'click' }>>(
      '/ad_events?select=ad_id,event_type&limit=10000'
    ),
  ]);

  if (!adsRes.ok) {
    return NextResponse.json(
      {
        ok: false,
        error:
          adsRes.error ||
          'Failed to load sponsor_ads. Ensure migration 003_sponsor_ads.sql is applied.',
      },
      { status: 500 }
    );
  }

  const statsByAd = new Map<string, { impressions: number; clicks: number }>();
  if (eventsRes.ok && Array.isArray(eventsRes.data)) {
    for (const ev of eventsRes.data) {
      const id = String(ev.ad_id || '');
      const cur = statsByAd.get(id) || { impressions: 0, clicks: 0 };
      if (ev.event_type === 'click') cur.clicks += 1;
      else cur.impressions += 1;
      statsByAd.set(id, cur);
    }
  }

  const ads = (adsRes.data || []).map((row) => {
    const stats = statsByAd.get(row.id) || { impressions: 0, clicks: 0 };
    return {
      id: row.id,
      title: row.title,
      description: row.description || '',
      imageUrl: row.image_url || '',
      ctaLabel: row.cta_label || 'Learn More',
      outboundUrl: row.outbound_url,
      badgeLabel: row.badge_label || 'Sponsored',
      adType: normalizeAdType(row.ad_type),
      isActive: row.is_active !== false,
      priority: Number(row.priority) || 0,
      targetTenantSlug: row.target_tenant_slug || '',
      impressions: stats.impressions,
      clicks: stats.clicks,
      createdAt: row.created_at,
    };
  });

  return NextResponse.json({ ok: true, ads });
}

export async function POST(request: Request) {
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

  try {
    const body = (await request.json().catch(() => null)) as {
      title?: string;
      description?: string;
      imageUrl?: string;
      ctaLabel?: string;
      outboundUrl?: string;
      badgeLabel?: string;
      adType?: string;
      priority?: number;
      isActive?: boolean;
      targetTenantSlug?: string;
    } | null;

    const title = String(body?.title || '').trim();
    const outboundUrl = String(body?.outboundUrl || '').trim();
    if (!title || !outboundUrl) {
      return NextResponse.json(
        { ok: false, error: 'Ad title and target URL are required.' },
        { status: 400 }
      );
    }

    const adType = normalizeAdType(body?.adType);
    const payload: Record<string, unknown> = {
      title,
      description: String(body?.description || '').trim(),
      image_url: String(body?.imageUrl || '').trim() || null,
      cta_label: String(body?.ctaLabel || '').trim() || 'Learn More',
      outbound_url: outboundUrl,
      badge_label:
        String(body?.badgeLabel || '').trim() ||
        (adType === 'affiliate' ? 'Affiliate' : 'Sponsored'),
      ad_type: adType,
      priority: Number.isFinite(Number(body?.priority)) ? Math.floor(Number(body?.priority)) : 0,
      is_active: body?.isActive !== false,
      target_tenant_slug: String(body?.targetTenantSlug || '').trim().toLowerCase() || null,
    };

    let res = await supabaseAdminRest<SponsorAdRow[]>('/sponsor_ads', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(payload),
    });

    if (!res.ok && /(target_tenant_slug|ad_type)/i.test(res.error || '')) {
      delete payload.target_tenant_slug;
      delete payload.ad_type;
      res = await supabaseAdminRest<SponsorAdRow[]>('/sponsor_ads', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(payload),
      });
    }

    if (!res.ok || !res.data?.[0]) {
      return NextResponse.json(
        { ok: false, error: res.error || 'Failed to create ad creative.' },
        { status: res.status || 500 }
      );
    }

    return NextResponse.json({ ok: true, ad: res.data[0] });
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Failed to create ad creative.' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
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

  try {
    const body = (await request.json().catch(() => null)) as {
      action?: string;
      cpmInr?: number;
      cpcInr?: number;
      id?: string;
      title?: string;
      description?: string;
      imageUrl?: string;
      ctaLabel?: string;
      outboundUrl?: string;
      badgeLabel?: string;
      adType?: string;
      priority?: number;
      isActive?: boolean;
      targetTenantSlug?: string;
    } | null;

    if (body?.action === 'apply_rates') {
      const cpm = Math.max(0, Number(body.cpmInr) || 0);
      const cpc = Math.max(0, Number(body.cpcInr) || 0);
      const res = await supabaseAdminRest('/tenants?id=not.is.null', {
        method: 'PATCH',
        body: JSON.stringify({ ad_cpm_inr: cpm, ad_cpc_inr: cpc }),
      });
      if (!res.ok) {
        return NextResponse.json(
          { ok: false, error: res.error || 'Failed to persist CPM/CPC rates.' },
          { status: res.status || 500 }
        );
      }
      return NextResponse.json({ ok: true, cpmInr: cpm, cpcInr: cpc });
    }

    const id = String(body?.id || '').trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: 'Ad id is required.' }, { status: 400 });
    }

    const patch: Record<string, unknown> = {};
    if (body?.title !== undefined) patch.title = String(body.title).trim();
    if (body?.description !== undefined) patch.description = String(body.description).trim();
    if (body?.imageUrl !== undefined) patch.image_url = String(body.imageUrl).trim() || null;
    if (body?.ctaLabel !== undefined) patch.cta_label = String(body.ctaLabel).trim() || 'Learn More';
    if (body?.outboundUrl !== undefined) patch.outbound_url = String(body.outboundUrl).trim();
    if (body?.badgeLabel !== undefined) patch.badge_label = String(body.badgeLabel).trim() || 'Sponsored';
    if (body?.adType !== undefined) patch.ad_type = normalizeAdType(body.adType);
    if (body?.priority !== undefined) patch.priority = Math.floor(Number(body.priority) || 0);
    if (body?.isActive !== undefined) patch.is_active = Boolean(body.isActive);
    if (body?.targetTenantSlug !== undefined) {
      patch.target_tenant_slug = String(body.targetTenantSlug).trim().toLowerCase() || null;
    }

    let res = await supabaseAdminRest<SponsorAdRow[]>(
      `/sponsor_ads?id=eq.${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(patch),
      }
    );

    if (!res.ok && /(target_tenant_slug|ad_type)/i.test(res.error || '')) {
      delete patch.target_tenant_slug;
      delete patch.ad_type;
      res = await supabaseAdminRest<SponsorAdRow[]>(
        `/sponsor_ads?id=eq.${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(patch),
        }
      );
    }

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: res.error || 'Failed to update ad creative.' },
        { status: res.status || 500 }
      );
    }

    return NextResponse.json({ ok: true, ad: res.data?.[0] || null });
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Failed to update ad creative.' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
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
  let id = String(searchParams.get('id') || '').trim();
  if (!id) {
    const body = (await request.json().catch(() => null)) as { id?: string } | null;
    id = String(body?.id || '').trim();
  }
  if (!id) {
    return NextResponse.json({ ok: false, error: 'Ad id is required.' }, { status: 400 });
  }

  const res = await supabaseAdminRest(`/sponsor_ads?id=eq.${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    return NextResponse.json(
      { ok: false, error: res.error || 'Failed to delete ad creative.' },
      { status: res.status || 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
