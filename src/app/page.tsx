import { PortalApp } from '@/components/PortalApp';
import { readPortalState } from '@/lib/json-store';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const initialState = await readPortalState();
  return <PortalApp initialState={initialState} />;
}
