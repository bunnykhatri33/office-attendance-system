import type { PlanTier } from './types';

export type CanonicalPlanTier = 'free' | 'silver' | 'gold' | 'diamond';

export interface TierEntitlements {
  tier: CanonicalPlanTier;
  displayName: 'Free' | 'Silver' | 'Gold' | 'Diamond';
  branchLimit: number;
  adFree: boolean;
  exportAndPayrollReports: boolean;
  customPdfBranding: boolean;
  hrDocuments: {
    salarySlip: boolean;
    offerLetter: boolean;
    experienceLetter: boolean;
  };
}

export function normalizePlanTier(raw?: string | PlanTier | null): CanonicalPlanTier {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'silver') return 'silver';
  if (val === 'gold') return 'gold';
  if (val === 'diamond' || val === 'pro') return 'diamond';
  return 'free';
}

export function getTierDisplayName(
  raw?: string | PlanTier | null
): 'Free' | 'Silver' | 'Gold' | 'Diamond' {
  const tier = normalizePlanTier(raw);
  if (tier === 'silver') return 'Silver';
  if (tier === 'gold') return 'Gold';
  if (tier === 'diamond') return 'Diamond';
  return 'Free';
}

export function getTierEntitlements(raw?: string | PlanTier | null): TierEntitlements {
  const tier = normalizePlanTier(raw);
  switch (tier) {
    case 'silver':
      return {
        tier,
        displayName: 'Silver',
        branchLimit: 2,
        adFree: true,
        exportAndPayrollReports: true,
        customPdfBranding: false,
        hrDocuments: {
          salarySlip: true,
          offerLetter: false,
          experienceLetter: false,
        },
      };
    case 'gold':
      return {
        tier,
        displayName: 'Gold',
        branchLimit: 4,
        adFree: true,
        exportAndPayrollReports: true,
        customPdfBranding: true,
        hrDocuments: {
          salarySlip: true,
          offerLetter: true,
          experienceLetter: true,
        },
      };
    case 'diamond':
      return {
        tier,
        displayName: 'Diamond',
        branchLimit: 15,
        adFree: true,
        exportAndPayrollReports: true,
        customPdfBranding: true,
        hrDocuments: {
          salarySlip: true,
          offerLetter: true,
          experienceLetter: true,
        },
      };
    case 'free':
    default:
      return {
        tier: 'free',
        displayName: 'Free',
        branchLimit: 1,
        adFree: false,
        exportAndPayrollReports: false,
        customPdfBranding: false,
        hrDocuments: {
          salarySlip: false,
          offerLetter: false,
          experienceLetter: false,
        },
      };
  }
}
