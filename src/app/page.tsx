import { readDatabase } from '@/db/store';
import { GlassShell } from '@/components/GlassShell';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  const initialState = readDatabase();
  return <GlassShell initialState={initialState} />;
}
