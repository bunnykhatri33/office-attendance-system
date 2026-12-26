import { NextResponse } from 'next/server';
import { getSupabaseAdminConfig, supabaseAdminRest } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as {
      adId?: string;
      tenantSlug?: string;
      planTier?: string;
    } | null;

    const adId = String(body?.adId || 'house-upgrade-ad').trim();
    const tenantSlug = String(body?.tenantSlug || 'workspace').trim().toLowerCase();
    const planTier = String(body?.planTier || 'free').trim().toLowerCase();

    if (planTier !== 'free') {
      return NextResponse.json({ ok: true, tracked: false });
    }

    const cfg = getSupabaseAdminConfig();
    let tracked = false;
    if (cfg.configured) {
      const insertRes = await supabaseAdminRest('/ad_events', {
        method: 'POST',
        body: JSON.stringify({
          ad_id: adId,
          tenant_slug: tenantSlug,
          plan_tier: planTier,
          event_type: 'click',
        }),
      });
      tracked = insertRes.ok;
      if (!insertRes.ok) {
        console.warn('[AdClick] insert failed:', insertRes.status, insertRes.error);
      }
    }

    return NextResponse.json({ ok: true, tracked });
  } catch {
    return NextResponse.json({ ok: true, tracked: false });
  }
}
