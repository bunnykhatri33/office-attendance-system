export type AdMonetizationType = 'sponsor' | 'affiliate' | 'house';

export interface SponsorAdCreative {
  id: string;
  title: string;
  description: string;
  imageUrl?: string;
  ctaLabel: string;
  outboundUrl: string;
  badgeLabel?: string;
  adType?: AdMonetizationType;
}

export function getFallbackHouseAd(tenantSlug = 'workspace'): SponsorAdCreative {
  return {
    id: 'house-upgrade-ad',
    title: 'Automate Multi-Branch Attendance & Payroll',
    description:
      'Unlock ad-free workspaces, unlimited branches, and priority OTP delivery on Silver, Gold, or Pro.',
    imageUrl: '/icons/saas-logo.svg',
    ctaLabel: 'Explore Plans',
    outboundUrl: `/setup?slug=${encodeURIComponent(tenantSlug)}&upgrade=1`,
    badgeLabel: 'House Ad',
    adType: 'house',
  };
}

export function getFallbackHouseAds(
  tenantSlug = 'workspace',
  maxSlots = 1
): SponsorAdCreative[] {
  const count = Math.max(1, Math.min(3, Math.floor(maxSlots || 1)));
  const pool: SponsorAdCreative[] = [
    getFallbackHouseAd(tenantSlug),
    {
      id: 'house-payroll-pro-ad',
      title: '1-Click A4 Offer Letters & Salary Slips',
      description:
        'Generate compliant HR letters, automated LWP deductions, and geofenced check-ins with Pro.',
      imageUrl: '/icons/saas-logo.svg',
      ctaLabel: 'Upgrade to Pro',
      outboundUrl: `/setup?slug=${encodeURIComponent(tenantSlug)}&upgrade=1`,
      badgeLabel: 'Partner Offer',
      adType: 'house',
    },
    {
      id: 'house-whatsapp-otp-ad',
      title: 'Zero-Friction WhatsApp OTP & Staff Onboarding',
      description:
        'Speed up daily check-ins and passwordless staff login across all clinic locations.',
      imageUrl: '/icons/saas-logo.svg',
      ctaLabel: 'View Tiers',
      outboundUrl: `/setup?slug=${encodeURIComponent(tenantSlug)}&upgrade=1`,
      badgeLabel: 'Sponsored',
      adType: 'house',
    },
  ];
  return pool.slice(0, count);
}

export function calculateEstimatedAdRevenue(params: {
  impressions: number;
  clicks: number;
  cpmInr?: number;
  cpcInr?: number;
}): number {
  const impressions = Math.max(0, Number(params.impressions) || 0);
  const clicks = Math.max(0, Number(params.clicks) || 0);
  const cpm = Number.isFinite(Number(params.cpmInr)) ? Number(params.cpmInr) : 120;
  const cpc = Number.isFinite(Number(params.cpcInr)) ? Number(params.cpcInr) : 8;
  const rev = (impressions / 1000) * cpm + clicks * cpc;
  return Math.round(rev * 100) / 100;
}
