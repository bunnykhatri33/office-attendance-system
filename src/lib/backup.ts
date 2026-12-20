import {
  calculateMonthlySalaryReport,
  calculateSalarySlipBreakdown,
  formatAsciiInr,
  formatShplEmpId,
  formatSlipDesignation,
  resolveEffectiveCycleCutoff,
} from './attendance-engine';
import { ATTENDANCE_TRACKED_ROLES } from './clinic-config';
import type { PortalState } from './types';

export interface GpsLogEntry {
  id: string;
  source: 'attendance' | 'audit';
  empId: string;
  empCode: string;
  date: string;
  actionType: string;
  timestamp: number;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  distanceMeters: number | null;
  insidePolygon: boolean | null;
  zone_verified: boolean;
  antiSpoofStatus: string;
  reasons: string[];
}

export interface PayrollAuditNote {
  empCode: string;
  name: string;
  role: string;
  severity: 'warning' | 'info';
  message: string;
}

/**
 * Flags Dec 2026 payroll edge cases (without altering salary math silently):
 * - Ananya Mehta (EMP014): 0 present / 11 LOP days
 * - Dr. Sampoorna (EMP015, Owner): attendance-exempt, no Salary Slip
 */
export function buildPayrollSanityNotes(
  state: PortalState,
  cycleMonth: string,
  cutoffOverride?: string
): PayrollAuditNote[] {
  const [yStr, mStr] = cycleMonth.split('-');
  const year = Number(yStr) || 2026;
  const month = Number(mStr) || 12;
  const cutoffDate = cutoffOverride || resolveEffectiveCycleCutoff(cycleMonth);
  const notes: PayrollAuditNote[] = [];

  for (const emp of state.employees) {
    if (emp.role === 'Owner') {
      notes.push({
        empCode: emp.empCode,
        name: emp.name,
        role: emp.role,
        severity: 'info',
        message: `${emp.name} (${emp.empCode}, Owner): attendance-exempt executive profile; no Salary Slip generated.`,
      });
      continue;
    }

    if (!ATTENDANCE_TRACKED_ROLES.includes(emp.role)) continue;

    const report = calculateMonthlySalaryReport(
      emp,
      state.attendance,
      state.leaves,
      year,
      month,
      {
        cutoffDate,
        gracePeriodMinutes: state.geofence.gracePeriodMinutes,
        holidays: state.geofence.holidays,
      }
    );

    if (report.presentDays === 0 && report.salaryCutDays > 0) {
      notes.push({
        empCode: emp.empCode,
        name: emp.name,
        role: emp.role,
        severity: 'warning',
        message: `${emp.name} (${emp.empCode}, ${emp.role}): ${report.presentDays} Present / ${report.salaryCutDays} LOP days in ${cycleMonth} (no biometric punches imported; salary math preserved at ${formatAsciiInr(report.netPayable)} net).`,
      });
    }
  }

  return notes;
}

export function buildFullPortalBackup(state: PortalState, cycleMonth: string) {
  const [yStr, mStr] = cycleMonth.split('-');
  const year = Number(yStr) || 2026;
  const month = Number(mStr) || 12;
  const cutoffDate = resolveEffectiveCycleCutoff(cycleMonth);
  const empCodeMap = new Map(
    state.employees.map((e) => [e.id.toLowerCase(), e.empCode])
  );

  const staff = state.employees.map((e) => ({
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
    dob: e.dob || null,
    anniversaryDate: e.anniversaryDate || null,
  }));

  const attendance = state.attendance.map((rec) => ({
    ...rec,
    lat: rec.lat ?? null,
    lng: rec.lng ?? null,
    accuracy_m: rec.accuracy_m ?? rec.accuracy ?? null,
    zone_verified: Boolean(rec.zone_verified),
  }));

  const salarySlips = state.employees
    .filter((e) => ATTENDANCE_TRACKED_ROLES.includes(e.role))
    .map((emp) => {
      const report = calculateMonthlySalaryReport(
        emp,
        state.attendance,
        state.leaves,
        year,
        month,
        {
          cutoffDate,
          gracePeriodMinutes: state.geofence.gracePeriodMinutes,
          holidays: state.geofence.holidays,
        }
      );
      const breakdown = calculateSalarySlipBreakdown(report);
      return {
        shplEmpId: formatShplEmpId(emp.empCode),
        empId: emp.id,
        empCode: emp.empCode,
        name: emp.name,
        designation: formatSlipDesignation(emp.role, emp.department),
        cycleMonth,
        report,
        breakdown,
      };
    });

  const gpsFromAudit: GpsLogEntry[] = (state.auditLogs || []).map((a) => ({
    id: a.id,
    source: 'audit',
    empId: a.empId,
    empCode: empCodeMap.get(a.empId.toLowerCase()) || a.empId,
    date: a.date,
    actionType: a.actionType,
    timestamp: a.timestamp,
    lat: a.lat ?? null,
    lng: a.lng ?? null,
    accuracy_m: a.accuracy_m ?? a.accuracy ?? null,
    distanceMeters: a.distanceMeters ?? null,
    insidePolygon: a.insidePolygon ?? null,
    zone_verified: Boolean(a.zone_verified),
    antiSpoofStatus: a.antiSpoofStatus,
    reasons: a.reasons || [],
  }));

  const gpsFromAttendance: GpsLogEntry[] = attendance
    .filter((r) => r.lat !== null || r.lng !== null || r.accuracy_m !== null)
    .map((r) => ({
      id: `GPS-${r.id}`,
      source: 'attendance',
      empId: r.empId,
      empCode: empCodeMap.get(r.empId.toLowerCase()) || r.empId,
      date: r.date,
      actionType: r.checkOut ? 'CHECK_IN_OUT' : 'CHECK_IN',
      timestamp: r.timestamp,
      lat: r.lat,
      lng: r.lng,
      accuracy_m: r.accuracy_m,
      distanceMeters: r.distanceMeters ?? null,
      insidePolygon: r.insidePolygon ?? null,
      zone_verified: r.zone_verified,
      antiSpoofStatus: r.antiSpoofStatus,
      reasons: r.antiSpoofNotes ? [r.antiSpoofNotes] : [],
    }));

  const gpsLogs = [...gpsFromAudit, ...gpsFromAttendance].sort(
    (a, b) => (b.timestamp || 0) - (a.timestamp || 0)
  );

  const payrollAuditNotes = buildPayrollSanityNotes(state, cycleMonth);

  return {
    meta: {
      exportedAt: new Date().toISOString(),
      portal: 'Derma Redefined Attendance & Operations Portal',
      branch: 'fresh/derma-portal-v1',
      mode: state.mode,
      cycleMonth,
      cutoffDate: state.cutoffDate,
      geofence: state.geofence,
    },
    staff,
    attendance,
    leaves: state.leaves,
    regularizationRequests: state.attendanceRequests,
    roomChecklists: state.roomChecklists,
    salarySlips,
    gpsLogs,
    payrollAuditNotes,
  };
}
