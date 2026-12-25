'use client';

import type { PlanTier } from '@/lib/types';

interface AdBannerProps {
  planTier?: PlanTier;
}

/**
 * Renders a clean, non-intrusive sponsor/ad slot ONLY when planTier === 'free'.
 * Returns null for 'silver', 'gold', and 'diamond'.
 */
export function AdBanner({ planTier = 'free' }: AdBannerProps) {
  if (planTier !== 'free') {
    return null;
  }

  return (
    <aside
      aria-label="Sponsored workspace notice"
      className="no-print glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-500/20 px-4 py-2.5 text-xs"
    >
      <div className="flex items-center gap-2.5">
        <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
          Free Plan
        </span>
        <span className="text-[var(--ink-2)]">
          Upgrade to <strong>Silver</strong>, <strong>Gold</strong>, or <strong>Diamond</strong> to
          remove sponsor slots &amp; unlock multi-branch automation.
        </span>
      </div>
      <span className="font-mono text-[10.5px] font-semibold text-[var(--ink-3)]">
        Powered by Attendance SaaS
      </span>
    </aside>
  );
}
