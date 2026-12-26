import { NextResponse } from 'next/server';
import { getSupabaseAdminConfig, supabaseAdminRest } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export async function GET() {
  const cfg = getSupabaseAdminConfig();
  if (!cfg.configured) {
    return NextResponse.json({ ok: true, ad: null });
  }
  const res = await supabaseAdminRest<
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
    '/sponsor_ads?is_active=eq.true&order=priority.desc,created_at.desc&limit=1'
  );
  const row = res.ok ? res.data?.[0] : null;
  if (!row) {
    return NextResponse.json({ ok: true, ad: null });
  }
  return NextResponse.json({
    ok: true,
    ad: {
      id: row.id,
      title: row.title,
      description: row.description || '',
      imageUrl: row.image_url || undefined,
      ctaLabel: row.cta_label || 'Learn More',
      outboundUrl: row.outbound_url,
      badgeLabel: row.badge_label || 'Sponsored',
    },
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as {
      adId?: string;
      tenantSlug?: string;
      planTier?: string;
      eventType?: 'impression' | 'click';
    } | null;

    const adId = String(body?.adId || 'house-upgrade-ad').trim();
    const tenantSlug = String(body?.tenantSlug || 'workspace').trim().toLowerCase();
    const planTier = String(body?.planTier || 'free').trim().toLowerCase();
    const eventType = body?.eventType === 'click' ? 'click' : 'impression';

    const cfg = getSupabaseAdminConfig();
    if (cfg.configured) {
      await supabaseAdminRest('/ad_events', {
        method: 'POST',
        body: JSON.stringify({
          ad_id: adId,
          tenant_slug: tenantSlug,
          plan_tier: planTier,
          event_type: eventType,
        }),
      }).catch(() => null);
    }

    return NextResponse.json({ ok: true, tracked: cfg.configured });
  } catch {
    return NextResponse.json({ ok: true, tracked: false });
  }
}
