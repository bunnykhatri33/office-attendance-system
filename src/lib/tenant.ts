import type { PlanTier, TenantBranding } from './types';

export const DEFAULT_TENANT_BRANDING: TenantBranding = {
  id: 'default-tenant',
  slug: 'workspace',
  companyName: 'Attendance Operations Portal',
  logoUrl: '',
  address: 'Workspace Headquarters',
  signatoryName: 'Authorized Signatory',
  planTier: 'free',
};

export function resolveTenantBranding(
  partial?: Partial<TenantBranding> | null
): TenantBranding {
  const tierRaw = String(partial?.planTier || DEFAULT_TENANT_BRANDING.planTier).toLowerCase();
  const planTier: PlanTier =
    tierRaw === 'silver' || tierRaw === 'gold' || tierRaw === 'diamond' || tierRaw === 'pro'
      ? tierRaw
      : 'free';

  const adMaxSlotsRaw = Number(partial?.adMaxSlots);
  const adMaxSlots = Number.isFinite(adMaxSlotsRaw) && adMaxSlotsRaw >= 1
    ? Math.min(3, Math.floor(adMaxSlotsRaw))
    : 1;

  return {
    id: String(partial?.id || DEFAULT_TENANT_BRANDING.id).trim(),
    slug: String(partial?.slug || DEFAULT_TENANT_BRANDING.slug)
      .trim()
      .toLowerCase(),
    companyName: String(
      partial?.companyName || DEFAULT_TENANT_BRANDING.companyName
    ).trim(),
    logoUrl:
      partial?.logoUrl && partial.logoUrl !== '/icons/logo.png'
        ? String(partial.logoUrl).trim()
        : '',
    address: String(partial?.address || DEFAULT_TENANT_BRANDING.address).trim(),
    signatoryName: String(
      partial?.signatoryName || DEFAULT_TENANT_BRANDING.signatoryName
    ).trim(),
    planTier,
    contactPhone: partial?.contactPhone ? String(partial.contactPhone).trim() : '',
    planExpiresAt: partial?.planExpiresAt ? String(partial.planExpiresAt).trim() : null,
    isActive: partial?.isActive !== false,
    paymentStatus:
      partial?.paymentStatus === 'pending_verification' ||
      partial?.paymentStatus === 'rejected'
        ? partial.paymentStatus
        : 'verified',
    entitlementsEnabled: partial?.entitlementsEnabled !== false,
    adMaxSlots,
    adCpmInr: Number.isFinite(Number(partial?.adCpmInr)) ? Number(partial?.adCpmInr) : 120,
    adCpcInr: Number.isFinite(Number(partial?.adCpcInr)) ? Number(partial?.adCpcInr) : 8,
  };
}
