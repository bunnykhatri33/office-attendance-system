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
    tierRaw === 'silver' || tierRaw === 'gold' || tierRaw === 'diamond'
      ? tierRaw
      : 'free';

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
  };
}

/**
 * Loads tenant branding from Supabase REST API when NEXT_PUBLIC_SUPABASE_URL
 * and NEXT_PUBLIC_SUPABASE_ANON_KEY are configured; otherwise returns defaults.
 */
export async function loadTenantBrandingFromSupabase(
  slug?: string
): Promise<TenantBranding> {
  const url = String(process.env.NEXT_PUBLIC_SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const anonKey = String(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim();
  const targetSlug = String(slug || process.env.NEXT_PUBLIC_DEFAULT_TENANT_SLUG || '')
    .trim()
    .toLowerCase();

  if (!url || !anonKey || !targetSlug) {
    return DEFAULT_TENANT_BRANDING;
  }

  try {
    const res = await fetch(
      `${url}/rest/v1/tenants?slug=eq.${encodeURIComponent(targetSlug)}&select=id,slug,company_name,logo_url,address,signatory_name,plan_tier&limit=1`,
      {
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
        },
        cache: 'no-store',
      }
    );
    if (!res.ok) return DEFAULT_TENANT_BRANDING;
    const rows = (await res.json()) as Array<{
      id?: string;
      slug?: string;
      company_name?: string;
      logo_url?: string;
      address?: string;
      signatory_name?: string;
      plan_tier?: PlanTier;
    }>;
    const row = rows?.[0];
    if (!row) return DEFAULT_TENANT_BRANDING;
    return resolveTenantBranding({
      id: row.id,
      slug: row.slug,
      companyName: row.company_name,
      logoUrl: row.logo_url,
      address: row.address,
      signatoryName: row.signatory_name,
      planTier: row.plan_tier,
    });
  } catch {
    return DEFAULT_TENANT_BRANDING;
  }
}
