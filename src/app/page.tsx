import { ErrorBoundary } from '@/components/ErrorBoundary';
import { PortalApp } from '@/components/PortalApp';
import { isLiveAppsScriptConfigured } from '@/lib/apps-script-bridge';
import { readPortalState } from '@/lib/json-store';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const initialState = await readPortalState();
  return (
    <ErrorBoundary>
      <PortalApp
        initialState={initialState}
        appsScriptConfigured={isLiveAppsScriptConfigured()}
      />
    </ErrorBoundary>
  );
}
