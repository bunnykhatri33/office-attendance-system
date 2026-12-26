'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import { getFallbackHouseAds, type SponsorAdCreative } from '@/lib/ads';
import type { PlanTier } from '@/lib/types';

interface AdBannerProps {
  planTier?: PlanTier;
  tenantSlug?: string;
  maxSlots?: number;
}

/**
 * Renders configurable sponsor / house ad slots ONLY when planTier === 'free'.
 * Returns null for 'silver', 'gold', 'diamond', and 'pro'.
 */
export function AdBanner({
  planTier = 'free',
  tenantSlug = 'workspace',
  maxSlots = 1,
}: AdBannerProps) {
  const [creatives, setCreatives] = useState<SponsorAdCreative[]>(() =>
    getFallbackHouseAds(tenantSlug, maxSlots)
  );
  const impressionsSentFor = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (planTier !== 'free') return;
    let cancelled = false;
    fetch(`/api/ads/event?tenantSlug=${encodeURIComponent(tenantSlug)}`, {
      cache: 'no-store',
    })
      .then((r) => r.json())
      .then((res: { ok?: boolean; ad?: SponsorAdCreative | null; ads?: SponsorAdCreative[] }) => {
        if (cancelled) return;
        if (res?.ok && Array.isArray(res.ads) && res.ads.length > 0) {
          setCreatives(res.ads);
        } else if (res?.ok && res.ad) {
          setCreatives([res.ad]);
        } else {
          setCreatives(getFallbackHouseAds(tenantSlug, maxSlots));
        }
      })
      .catch(() => {
        if (!cancelled) setCreatives(getFallbackHouseAds(tenantSlug, maxSlots));
      });
    return () => {
      cancelled = true;
    };
  }, [planTier, tenantSlug, maxSlots]);

  useEffect(() => {
    if (planTier !== 'free') return;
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
          eventType: 'impression',
        }),
      }).catch(() => {});
    }
  }, [planTier, tenantSlug, creatives]);

  if (planTier !== 'free') {
    return null;
  }

  const handleAdClick = (creativeId: string) => {
    const payload = JSON.stringify({
      adId: creativeId,
      tenantSlug,
      planTier,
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

  return (
    <div className="no-print space-y-2">
      {creatives.map((creative, idx) => {
        const isExternalOutbound = /^https?:\/\//i.test(creative.outboundUrl);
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
                  <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
                    {creative.badgeLabel || 'Sponsored'}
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
              {isExternalOutbound ? (
                <a
                  href={creative.outboundUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => handleAdClick(creative.id)}
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-muted)] px-3 py-1.5 text-[11px] font-semibold text-[var(--ink)] hover:border-indigo-400"
                >
                  {creative.ctaLabel} <ArrowUpRight className="h-3 w-3" />
                </a>
              ) : (
                <Link
                  href={creative.outboundUrl}
                  onClick={() => handleAdClick(creative.id)}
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
