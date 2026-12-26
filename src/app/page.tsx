import { ErrorBoundary } from '@/components/ErrorBoundary';
import { PortalApp } from '@/components/PortalApp';
import { isLiveAppsScriptConfigured } from '@/lib/apps-script-bridge';
import { readPortalState } from '@/lib/json-store';
import { loadTenantBrandingFromSupabase } from '@/lib/tenant-server';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const [initialState, tenant] = await Promise.all([
    readPortalState(),
    loadTenantBrandingFromSupabase(),
  ]);
  return (
    <ErrorBoundary>
      <PortalApp
        initialState={{ ...initialState, tenant }}
        appsScriptConfigured={isLiveAppsScriptConfigured()}
      />
    </ErrorBoundary>
  );
}
