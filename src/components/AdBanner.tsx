'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import {
  getFallbackHouseAds,
  type AdMonetizationType,
  type SponsorAdCreative,
} from '@/lib/ads';
import { getTierEntitlements } from '@/lib/entitlements';
import type { PlanTier } from '@/lib/types';

interface AdBannerProps {
  planTier?: PlanTier;
  tenantSlug?: string;
  maxSlots?: number;
}

const ALT_AD_SCRIPT_URL = String(process.env.NEXT_PUBLIC_ALT_AD_SCRIPT_URL || '').trim();
const ALT_AD_CONTAINER_ID =
  String(process.env.NEXT_PUBLIC_ALT_AD_CONTAINER_ID || '').trim() ||
  'clinic-ops-alt-ad-slot';

/**
 * Renders Free-tier monetization slots ONLY when planTier === 'free'.
 * Priority:
 *   1. Active Sponsor / Affiliate ad from public.sponsor_ads
 *   2. External Alternative Ad Network script if configured (NEXT_PUBLIC_ALT_AD_SCRIPT_URL)
 *   3. Default House Ad (Upgrade to Pro)
 * Returns null and skips all external scripts on paid/Pro plans (silver, gold, diamond, pro).
 */
export function AdBanner({
  planTier = 'free',
  tenantSlug = 'workspace',
  maxSlots = 1,
}: AdBannerProps) {
  const [loaded, setLoaded] = useState(false);
  const [creatives, setCreatives] = useState<SponsorAdCreative[]>([]);
  const [useAltNetwork, setUseAltNetwork] = useState(false);
  const impressionsSentFor = useRef<Set<string>>(new Set());
  const isAdFree = getTierEntitlements(planTier).adFree;

  useEffect(() => {
    if (isAdFree) return;
    let cancelled = false;
    fetch(`/api/ads/event?tenantSlug=${encodeURIComponent(tenantSlug)}`, {
      cache: 'no-store',
    })
      .then((r) => r.json())
      .then(
        (res: {
          ok?: boolean;
          ad?: SponsorAdCreative | null;
          ads?: SponsorAdCreative[];
          fallbackAds?: SponsorAdCreative[];
          hasCustomAds?: boolean;
        }) => {
          if (cancelled) return;
          if (res?.ok && res.hasCustomAds && Array.isArray(res.ads) && res.ads.length > 0) {
            setCreatives(res.ads);
            setUseAltNetwork(false);
          } else if (ALT_AD_SCRIPT_URL) {
            setCreatives([]);
            setUseAltNetwork(true);
          } else if (res?.ok && Array.isArray(res.fallbackAds) && res.fallbackAds.length > 0) {
            setCreatives(res.fallbackAds);
            setUseAltNetwork(false);
          } else {
            setCreatives(getFallbackHouseAds(tenantSlug, maxSlots));
            setUseAltNetwork(false);
          }
          setLoaded(true);
        }
      )
      .catch(() => {
        if (cancelled) return;
        if (ALT_AD_SCRIPT_URL) {
          setCreatives([]);
          setUseAltNetwork(true);
        } else {
          setCreatives(getFallbackHouseAds(tenantSlug, maxSlots));
          setUseAltNetwork(false);
        }
        setLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, [isAdFree, tenantSlug, maxSlots]);

  // Inject external ad network script ONLY when !isAdFree and no custom Sponsor/Affiliate ad is active
  useEffect(() => {
    if (isAdFree || !useAltNetwork || !ALT_AD_SCRIPT_URL) return;
    const container = document.getElementById(ALT_AD_CONTAINER_ID);
    if (!container) return;

    const script = document.createElement('script');
    script.src = ALT_AD_SCRIPT_URL;
    script.async = true;
    script.setAttribute('data-cfasync', 'false');
    container.appendChild(script);

    const impKey = `${tenantSlug}:alt-ad-network`;
    if (!impressionsSentFor.current.has(impKey)) {
      impressionsSentFor.current.add(impKey);
      fetch('/api/ads/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adId: 'alt-ad-network',
          tenantSlug,
          planTier,
          adType: 'sponsor',
          eventType: 'impression',
        }),
      }).catch(() => {});
    }

    return () => {
      if (script.parentNode) {
        script.parentNode.removeChild(script);
      }
    };
  }, [isAdFree, useAltNetwork, tenantSlug, planTier]);

  useEffect(() => {
    if (isAdFree || !loaded || useAltNetwork) return;
    for (const creative of creatives) {
      const key = `${tenantSlug}:${creative.id}`;
      if (impressionsSentFor.current.has(key)) continue;
      impressionsSentFor.current.add(key);
      fetch('/api/ads/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adId: creative.id,
          tenantSlug,
          planTier,
          adType: creative.adType || 'sponsor',
          eventType: 'impression',
        }),
      }).catch(() => {});
    }
  }, [isAdFree, planTier, tenantSlug, creatives, loaded, useAltNetwork]);

  if (isAdFree) {
    return null;
  }

  const handleAdClick = (creativeId: string, adType?: AdMonetizationType) => {
    const payload = JSON.stringify({
      adId: creativeId,
      tenantSlug,
      planTier,
      adType: adType || 'sponsor',
    });
    if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
      navigator.sendBeacon('/api/ads/click', new Blob([payload], { type: 'application/json' }));
    } else {
      fetch('/api/ads/click', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    }
  };

  const upgradeHref = `/setup?slug=${encodeURIComponent(tenantSlug)}&upgrade=1`;

  if (useAltNetwork && ALT_AD_SCRIPT_URL) {
    return (
      <aside
        aria-label="Sponsored network banner"
        className="no-print glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-500/20 px-4 py-3 text-xs"
      >
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
            Sponsored
          </span>
          <div id={ALT_AD_CONTAINER_ID} className="min-h-[36px] min-w-0 flex-1" />
        </div>
        <Link
          href={upgradeHref}
          className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-gradient-to-r from-indigo-600 to-pink-500 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm hover:brightness-110"
        >
          <Sparkles className="h-3 w-3" /> Upgrade
        </Link>
      </aside>
    );
  }

  const displayCreatives =
    creatives.length > 0 ? creatives : getFallbackHouseAds(tenantSlug, maxSlots);

  return (
    <div className="no-print space-y-2">
      {displayCreatives.map((creative, idx) => {
        const isExternalOutbound = /^https?:\/\//i.test(creative.outboundUrl);
        const isAffiliate = creative.adType === 'affiliate';
        const openNewTab = isExternalOutbound || isAffiliate;
        const relAttr = isAffiliate
          ? 'noopener noreferrer sponsored'
          : 'noopener noreferrer';

        return (
          <aside
            key={creative.id}
            aria-label="Sponsored workspace notice"
            className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-500/20 px-4 py-3 text-xs"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              {creative.imageUrl && (
                <img
                  src={creative.imageUrl}
                  alt={creative.title}
                  className="h-9 w-9 shrink-0 rounded-xl border border-[var(--glass-border)] bg-white object-contain p-1"
                />
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                      isAffiliate
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                    }`}
                  >
                    {creative.badgeLabel || (isAffiliate ? 'Affiliate' : 'Sponsored')}
                  </span>
                  <span className="truncate font-bold text-[var(--ink)]">{creative.title}</span>
                </div>
                {creative.description && (
                  <p className="mt-0.5 truncate text-[11px] text-[var(--ink-2)]">
                    {creative.description}
                  </p>
                )}
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {openNewTab ? (
                <a
                  href={creative.outboundUrl}
                  target="_blank"
                  rel={relAttr}
                  onClick={() => handleAdClick(creative.id, creative.adType)}
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-3 py-1.5 text-[11px] font-semibold text-[var(--ink)] hover:border-indigo-400"
                >
                  {creative.ctaLabel} <ArrowUpRight className="h-3 w-3" />
                </a>
              ) : (
                <Link
                  href={creative.outboundUrl}
                  onClick={() => handleAdClick(creative.id, creative.adType)}
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-3 py-1.5 text-[11px] font-semibold text-[var(--ink)] hover:border-indigo-400"
                >
                  {creative.ctaLabel} <ArrowUpRight className="h-3 w-3" />
                </Link>
              )}

              {idx === 0 && (
                <Link
                  href={upgradeHref}
                  className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-indigo-600 to-pink-500 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm hover:brightness-110"
                >
                  <Sparkles className="h-3 w-3" /> Upgrade
                </Link>
              )}
            </div>
          </aside>
        );
      })}
    </div>
  );
}
