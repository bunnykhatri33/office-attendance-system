import { ErrorBoundary } from '@/components/ErrorBoundary';
import { PortalApp } from '@/components/PortalApp';
import { readPortalState } from '@/lib/json-store';
import { loadTenantBrandingFromSupabase, resolveTenantBranding } from '@/lib/tenant';

export const dynamic = 'force-dynamic';

export default async function TenantWorkspacePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [baseState, loadedTenant] = await Promise.all([
    readPortalState(),
    loadTenantBrandingFromSupabase(slug),
  ]);

  const tenant = resolveTenantBranding({
    ...loadedTenant,
    slug: loadedTenant.slug === 'workspace' && slug ? slug : loadedTenant.slug,
  });

  return (
    <ErrorBoundary>
      <PortalApp
        initialState={{ ...baseState, tenant }}
        appsScriptConfigured={false}
      />
    </ErrorBoundary>
  );
}
