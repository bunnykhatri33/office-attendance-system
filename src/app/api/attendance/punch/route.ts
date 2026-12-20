import { NextResponse } from 'next/server';
import { forwardPunchToLegacyGas } from '@/lib/apps-script-bridge';
import {
  ATTENDANCE_TRACKED_ROLES,
  getIstNowTimeHHMM,
  getIstTodayYmd,
} from '@/lib/clinic-config';
import { type GpsPayload, validateClinicGeofencePunch } from '@/lib/geofence';
import { readPortalState, writePortalState } from '@/lib/json-store';
import type { AttendanceRecord, AuditLog } from '@/lib/types';

export const dynamic = 'force-dynamic';

const EXEMPT_EMPLOYEES = new Set(['EMP015', 'SAMPOORNA@DERMAREDEFINED']);
const EXEMPT_ROLES = new Set(['OWNER', 'SUPER_ADMIN', 'SUPER ADMIN']);

function assertPunchAllowed(payload: { empId?: string; role?: string }) {
  const empKey = String(payload.empId || '').trim().toUpperCase();
  const roleKey = String(payload.role || '').trim().toUpperCase();
  if (EXEMPT_EMPLOYEES.has(empKey) || EXEMPT_ROLES.has(roleKey)) {
    throw new Error('EXEMPT_NO_PUNCH_REQUIRED');
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      empId?: string;
      role?: string;
      action?: 'CHECK_IN' | 'CHECK_OUT';
      gps?: Partial<GpsPayload>;
      date?: string;
      time?: string;
    };

    const empId = String(body?.empId || '').trim();
    const action = body?.action === 'CHECK_OUT' ? 'CHECK_OUT' : 'CHECK_IN';

    if (!empId) {
      return NextResponse.json({ ok: false, error: 'Missing employee ID.' }, { status: 400 });
    }

    try {
      assertPunchAllowed({ empId, role: body?.role });
    } catch {
      return NextResponse.json(
        {
          ok: false,
          exempt: true,
          error: 'Exempt (No Punch Required): Owner and Super Admin accounts do not punch attendance.',
        },
        { status: 403 }
      );
    }

    const state = await readPortalState();
    const empLower = empId.toLowerCase();
    if (
      empLower === state.superAdminAuth.id.toLowerCase() ||
      empLower === state.superAdminAuth.displayId.toLowerCase()
    ) {
      return NextResponse.json(
        {
          ok: false,
          exempt: true,
          error: 'Exempt (No Punch Required): Super Admin accounts do not punch attendance.',
        },
        { status: 403 }
      );
    }

    const emp = state.employees.find(
      (e) => e.id.toLowerCase() === empLower || e.empCode.toLowerCase() === empLower
    );
    if (!emp) {
      return NextResponse.json({ ok: false, error: 'Employee not found.' }, { status: 404 });
    }
    try {
      assertPunchAllowed({ empId: emp.empCode || emp.id, role: emp.role });
    } catch {
      return NextResponse.json(
        {
          ok: false,
          exempt: true,
          error: `Exempt (No Punch Required): ${emp.role} accounts do not punch attendance.`,
        },
        { status: 403 }
      );
    }
    if (!ATTENDANCE_TRACKED_ROLES.includes(emp.role)) {
      return NextResponse.json(
        {
          ok: false,
          exempt: true,
          error: `Exempt (No Punch Required): ${emp.role} accounts do not punch attendance.`,
        },
        { status: 403 }
      );
    }

    const punchDate = body?.date || getIstTodayYmd();
    const punchTime = body?.time || getIstNowTimeHHMM();

    // Backend geofence validation MUST pass before zone_verified = true can ever be saved
    const check = validateClinicGeofencePunch(body?.gps, state.geofence);

    const auditEntry: AuditLog = {
      id: `AUD-${Date.now()}`,
      empId: emp.id,
      date: punchDate,
      actionType: action,
      lat: check.lat,
      lng: check.lng,
      accuracy_m: check.accuracy_m,
      distanceMeters: check.distanceMeters,
      accuracy: check.accuracy_m,
      insidePolygon: check.insidePolygon,
      zone_verified: check.zone_verified, // strictly false when blocked, true only when ok
      antiSpoofStatus: check.antiSpoofStatus,
      reasons: check.reasons,
      timestamp: Date.now(),
    };

    if (!check.ok || !check.zone_verified) {
      const blockedState = await writePortalState({
        ...state,
        auditLogs: [auditEntry, ...(state.auditLogs || [])],
      });
      return NextResponse.json(
        {
          ok: false,
          error: check.reasons.join(' '),
          check,
          state: blockedState,
        },
        { status: 403 }
      );
    }

    const nextAtt = [...state.attendance];
    const existingIdx = nextAtt.findIndex(
      (a) => a.empId.toLowerCase() === emp.id.toLowerCase() && a.date === punchDate
    );

    if (action === 'CHECK_IN') {
      if (existingIdx >= 0 && nextAtt[existingIdx].checkIn) {
        return NextResponse.json(
          { ok: false, error: `Already checked in at ${nextAtt[existingIdx].checkIn}.`, check },
          { status: 409 }
        );
      }
      const rec: AttendanceRecord = {
        id: `ATT-${emp.empCode}-${punchDate}`,
        empId: emp.id,
        date: punchDate,
        checkIn: punchTime,
        checkOut: '',
        status: 'PRESENT',
        offUnits: 0,
        durationUnits: 1,
        lat: check.lat,
        lng: check.lng,
        accuracy_m: check.accuracy_m,
        distanceMeters: check.distanceMeters,
        accuracy: check.accuracy_m,
        insidePolygon: true,
        zone_verified: true,
        antiSpoofStatus: 'VERIFIED',
        antiSpoofNotes: check.reasons[0] || 'Verified inside clinic geofence',
        timestamp: Date.now(),
      };
      if (existingIdx >= 0) nextAtt[existingIdx] = rec;
      else nextAtt.unshift(rec);

      const saved = await writePortalState({
        ...state,
        attendance: nextAtt,
        auditLogs: [auditEntry, ...(state.auditLogs || [])],
      });
      const gasSync = await forwardPunchToLegacyGas({
        empId: emp.id,
        actionType: 'CHECK_IN',
        lat: check.lat,
        lng: check.lng,
        accuracy_m: check.accuracy_m,
        distanceMeters: check.distanceMeters,
        insidePolygon: check.insidePolygon,
        zone_verified: true,
        antiSpoofStatus: 'VERIFIED',
        timestamp: auditEntry.timestamp,
      });
      return NextResponse.json({ ok: true, check, record: rec, state: saved, gasSync });
    }

    // CHECK_OUT
    if (existingIdx < 0 || !nextAtt[existingIdx].checkIn) {
      return NextResponse.json(
        { ok: false, error: 'Please Check In first before checking out.', check },
        { status: 400 }
      );
    }

    const updatedRec: AttendanceRecord = {
      ...nextAtt[existingIdx],
      checkOut: punchTime,
      status: 'PRESENT',
      manualOverrideStatus: 'PRESENT',
      lat: check.lat,
      lng: check.lng,
      accuracy_m: check.accuracy_m,
      distanceMeters: check.distanceMeters,
      accuracy: check.accuracy_m,
      insidePolygon: true,
      zone_verified: true,
      antiSpoofStatus: 'VERIFIED',
      antiSpoofNotes: check.reasons[0] || nextAtt[existingIdx].antiSpoofNotes,
      timestamp: Date.now(),
    };
    nextAtt[existingIdx] = updatedRec;

    const saved = await writePortalState({
      ...state,
      attendance: nextAtt,
      auditLogs: [auditEntry, ...(state.auditLogs || [])],
    });
    const gasSync = await forwardPunchToLegacyGas({
      empId: emp.id,
      actionType: 'CHECK_OUT',
      lat: check.lat,
      lng: check.lng,
      accuracy_m: check.accuracy_m,
      distanceMeters: check.distanceMeters,
      insidePolygon: check.insidePolygon,
      zone_verified: true,
      antiSpoofStatus: 'VERIFIED',
      timestamp: auditEntry.timestamp,
    });
    return NextResponse.json({ ok: true, check, record: updatedRec, state: saved, gasSync });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Punch failed' },
      { status: 500 }
    );
  }
}
