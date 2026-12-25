import type { AttendanceRecord, Employee, LeaveRequest } from './types';

export const LEGACY_GAS_SCRIPT_ID =
  process.env.GOOGLE_APPS_SCRIPT_ID ||
  '1G06a4OGvlMtHlfXH6Ruo1r2PysrGs1gl-ODSh5tv_Tb391DleZmW3mxZ';

export function getAppsScriptWebAppUrl(): string {
  return String(
    process.env.APPS_SCRIPT_WEBAPP_URL ||
      process.env.NEXT_PUBLIC_APPS_SCRIPT_URL ||
      ''
  ).trim();
}

export function isLiveAppsScriptConfigured(): boolean {
  return Boolean(getAppsScriptWebAppUrl());
}

/**
 * Preserves all legacy Google Sheets / Apps Script columns for Attendance & GPS logs:
 * empId, date, checkIn, checkOut, status, lat, lng, accuracy_m, distanceMeters,
 * insidePolygon, zone_verified, antiSpoofStatus
 */
export function serializeAttendanceRowForGas(rec: AttendanceRecord) {
  return {
    id: rec.id,
    empId: rec.empId,
    date: rec.date,
    checkIn: rec.checkIn,
    checkOut: rec.checkOut,
    status: rec.status,
    offUnits: rec.offUnits,
    lat: rec.lat ?? '',
    lng: rec.lng ?? '',
    accuracy: rec.accuracy_m ?? rec.accuracy ?? '',
    accuracy_m: rec.accuracy_m ?? rec.accuracy ?? '',
    distanceMeters: rec.distanceMeters ?? 0,
    insidePolygon: rec.insidePolygon ?? false,
    zone_verified: Boolean(rec.zone_verified),
    antiSpoofStatus: rec.antiSpoofStatus,
    antiSpoofNotes: rec.antiSpoofNotes,
    manualOverrideStatus: rec.manualOverrideStatus || '',
    workedOnWeekOff: Boolean(rec.workedOnWeekOff),
    compOffEarned: Number(rec.compOffEarned || 0),
    shiftCode: rec.shiftCode || '',
    timestamp: rec.timestamp,
  };
}

async function getGasAdminSessionToken(url: string): Promise<string | null> {
  const adminId = process.env.GAS_ADMIN_ID || process.env.SUPER_ADMIN_ID || '';
  const adminPassword = process.env.GAS_ADMIN_PASSWORD || process.env.SUPER_ADMIN_PASSWORD || '';
  if (!adminId || !adminPassword) return null;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'adminLogin',
        id: adminId,
        password: adminPassword,
      }),
    });
    const data = (await res.json()) as { ok?: boolean; token?: string; sessionToken?: string };
    if (data?.ok) return data.token || data.sessionToken || null;
  } catch {
    return null;
  }
  return null;
}

export async function forwardPunchToLegacyGas(payload: {
  empId: string;
  actionType: 'CHECK_IN' | 'CHECK_OUT';
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  distanceMeters: number | null;
  insidePolygon: boolean;
  zone_verified: boolean;
  antiSpoofStatus: 'VERIFIED' | 'BLOCKED';
  timestamp: number;
}): Promise<{ synced: boolean; error?: string }> {
  const url = getAppsScriptWebAppUrl();
  if (!url) return { synced: false, error: 'APPS_SCRIPT_WEBAPP_URL not configured' };

  const token = await getGasAdminSessionToken(url);
  if (!token) {
    return {
      synced: false,
      error: 'GAS_ADMIN_ID / GAS_ADMIN_PASSWORD not configured for authenticated GAS sync',
    };
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'punchAttendance',
        token,
        empId: payload.empId,
        actionType: payload.actionType,
        lat: payload.lat,
        lng: payload.lng,
        accuracy: payload.accuracy_m,
        accuracy_m: payload.accuracy_m,
        distanceMeters: payload.distanceMeters,
        insidePolygon: payload.insidePolygon,
        zone_verified: payload.zone_verified,
        antiSpoofStatus: payload.antiSpoofStatus,
        timestamp: payload.timestamp,
      }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    return { synced: Boolean(data?.ok), error: data?.error };
  } catch (err) {
    return {
      synced: false,
      error: err instanceof Error ? err.message : 'GAS request failed',
    };
  }
}

export async function syncBatchToLegacyGas(params: {
  employees: Employee[];
  attendance: AttendanceRecord[];
  leaves: LeaveRequest[];
  startDate: string;
  endDate: string;
}): Promise<{ synced: boolean; response?: unknown; error?: string }> {
  const url = getAppsScriptWebAppUrl();
  if (!url) return { synced: false, error: 'APPS_SCRIPT_WEBAPP_URL not configured' };

  const token = await getGasAdminSessionToken(url);
  if (!token) {
    return {
      synced: false,
      error: 'GAS_ADMIN_ID / GAS_ADMIN_PASSWORD not configured for authenticated GAS batch sync',
    };
  }

  const actorId = process.env.GAS_ADMIN_ID || process.env.SUPER_ADMIN_ID || '';

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'importAttendanceBatch',
        token,
        actorId,
        startDate: params.startDate,
        endDate: params.endDate,
        replaceEmpIds: [], // Never overwrite existing real punches
        users: params.employees.map((e) => ({
          id: e.id,
          displayId: e.displayId,
          empCode: e.empCode,
          name: e.name,
          role: e.role,
          department: e.department,
          monthlySalary: e.monthlySalary,
          shiftStart: e.shiftStart,
          shiftEnd: e.shiftEnd,
          weekOffDay: e.weekOffDay,
          joinDate: e.joinDate,
          dob: e.dob || '',
          anniversaryDate: e.anniversaryDate || '',
        })),
        records: params.attendance.map(serializeAttendanceRowForGas),
        leaves: params.leaves,
      }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    return { synced: Boolean(data?.ok), response: data, error: data?.error };
  } catch (err) {
    return {
      synced: false,
      error: err instanceof Error ? err.message : 'GAS batch sync failed',
    };
  }
}
