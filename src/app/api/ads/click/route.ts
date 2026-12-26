import { NextResponse } from 'next/server';
import { getSupabaseAdminConfig, supabaseAdminRest } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as {
      adId?: string;
      tenantSlug?: string;
      planTier?: string;
      adType?: string;
    } | null;

    const adId = String(body?.adId || 'house-upgrade-ad').trim();
    const tenantSlug = String(body?.tenantSlug || 'workspace').trim().toLowerCase();
    const planTier = String(body?.planTier || 'free').trim().toLowerCase();
    const rawType = String(body?.adType || (adId.startsWith('house-') ? 'house' : 'sponsor'))
      .trim()
      .toLowerCase();
    const adType = rawType === 'affiliate' || rawType === 'house' ? rawType : 'sponsor';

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
        event_type: 'click',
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
        console.warn('[AdClick] insert failed:', insertRes.status, insertRes.error);
      }
    }

    return NextResponse.json({ ok: true, tracked });
  } catch {
    return NextResponse.json({ ok: true, tracked: false });
  }
}
