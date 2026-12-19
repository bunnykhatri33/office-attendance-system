import { NextResponse } from 'next/server';
import {
  isLiveAppsScriptConfigured,
  LEGACY_GAS_SCRIPT_ID,
} from '@/lib/apps-script-bridge';
import { readPortalState } from '@/lib/json-store';

export const dynamic = 'force-dynamic';

export async function GET() {
  const state = await readPortalState();
  return NextResponse.json({
    ok: true,
    service: 'Derma Redefined Attendance & Operations Portal',
    mode: state.mode,
    officeLat: state.geofence.officeLat,
    officeLng: state.geofence.officeLng,
    radiusMeters: state.geofence.allowedRadiusMeters,
    allowedRadiusMeters: state.geofence.allowedRadiusMeters,
    maxAccuracyMeters: state.geofence.maxAccuracyMeters,
    maxTimestampAgeMs: state.geofence.maxTimestampAgeMs,
    scriptId: LEGACY_GAS_SCRIPT_ID,
    appsScriptConfigured: isLiveAppsScriptConfigured(),
  });
}
