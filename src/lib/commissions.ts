import { normalizePlanTier } from './entitlements';
import type { PlanTier } from './types';

export type CommissionType = 'first' | 'recurring';

export function normalizeReferralCode(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '')
    .slice(0, 32);
}

export function generatePartnerRefCode(name: string): string {
  const token = String(name || 'PARTNER')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 8) || 'PARTNER';
  const suffix = String(Math.floor(10 + Math.random() * 90));
  return `REF-${token}${suffix}`;
}

/**
 * Commission rules:
 * - Free tier (setup ₹299): ₹60 flat (20%) on first approval only.
 * - Silver / Gold / Diamond: 25% of paid amount on first verified cycle, 10% on recurring renewals.
 */
export function calculatePartnerCommission(params: {
  planTier?: string | PlanTier | null;
  saleAmountInr: number;
  commissionType: CommissionType;
}): number {
  const tier = normalizePlanTier(params.planTier);
  const sale = Math.max(0, Math.round(Number(params.saleAmountInr) || 0));

  if (tier === 'free') {
    return params.commissionType === 'first' ? 60 : 0;
  }

  if (sale <= 0) return 0;
  const rate = params.commissionType === 'first' ? 0.25 : 0.1;
  return Math.round(sale * rate);
}
