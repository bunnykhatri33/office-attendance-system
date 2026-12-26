export interface SponsorAdCreative {
  id: string;
  title: string;
  description: string;
  imageUrl?: string;
  ctaLabel: string;
  outboundUrl: string;
  badgeLabel?: string;
}

export function getFallbackHouseAd(tenantSlug = 'workspace'): SponsorAdCreative {
  return {
    id: 'house-upgrade-ad',
    title: 'Automate Multi-Branch Attendance & Payroll',
    description:
      'Unlock ad-free workspaces, unlimited branches, and priority OTP delivery on Silver, Gold, or Diamond.',
    imageUrl: '/icons/saas-logo.svg',
    ctaLabel: 'Explore Plans',
    outboundUrl: `/setup?slug=${encodeURIComponent(tenantSlug)}&upgrade=1`,
    badgeLabel: 'House Ad',
  };
}
