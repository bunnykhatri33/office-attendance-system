import {
  extractEmployeePhone,
  hashPasswordSync,
  normalizeDateToYmd,
  normalizeEmail,
} from './attendance-engine';
import {
  DEFAULT_GEOFENCE_CONFIG,
  DEFAULT_VISIBILITY_CONFIG,
  DEFAULT_VISIBILITY_LOCKS,
  getIstTodayYmd,
} from './clinic-config';
import type {
  AttendanceRecord,
  AuditLog,
  Employee,
  LeaveRequest,
  PortalState,
  RegularizationRequest,
  RoomChecklistEntry,
} from './types';

export interface BackupImportInput {
  meta?: {
    cycleMonth?: string;
    cutoffDate?: string;
    geofence?: Partial<PortalState['geofence']>;
  };
  staff?: Array<Partial<Employee>>;
  attendance?: Array<Partial<AttendanceRecord>>;
  leaves?: Array<Partial<LeaveRequest>>;
  regularizationRequests?: Array<Partial<RegularizationRequest>>;
  roomChecklists?: Array<Partial<RoomChecklistEntry>>;
  gpsLogs?: Array<{
    id?: string;
    source?: string;
    empId?: string;
    date?: string;
    actionType?: string;
    timestamp?: number;
    lat?: number | null;
    lng?: number | null;
    accuracy_m?: number | null;
    distanceMeters?: number | null;
    insidePolygon?: boolean | null;
    zone_verified?: boolean;
    antiSpoofStatus?: string;
    reasons?: string[];
  }>;
}

export function isDemoChecklistRecord(item: Partial<RoomChecklistEntry>): boolean {
  const id = String(item?.id || '').trim();
  const status = String(item?.status || '').trim();
  return /^CHK-DEMO-/i.test(id) || status === 'DEMO_RECORDED';
}

export function isDemoLeaveRecord(lv: Partial<LeaveRequest>): boolean {
  const id = String(lv?.id || '').trim();
  return /^LV-DEMO-/i.test(id);
}

/**
 * Strips all demo/test records (CHK-DEMO-*, DEMO_RECORDED checklists, LV-DEMO-* leaves)
 * from a portal state or backup payload.
 */
export function stripDemoRecordsFromState(state: PortalState): PortalState {
  const prevRadius = Number(state.geofence?.allowedRadiusMeters || 0);
  const upgradedGeofence =
    !prevRadius || prevRadius === 60
      ? {
          ...DEFAULT_GEOFENCE_CONFIG,
          ...(state.geofence || {}),
          allowedRadiusMeters: DEFAULT_GEOFENCE_CONFIG.allowedRadiusMeters,
          polygonPoints: DEFAULT_GEOFENCE_CONFIG.polygonPoints,
        }
      : { ...DEFAULT_GEOFENCE_CONFIG, ...(state.geofence || {}) };

  // Ensure EMP006 (Jatin Khatri) canonical shift 11:00–20:00 never drifts in cached state,
  // and normalize phone/email fields from any fallback keys
  const employees = (state.employees || []).map((emp) => {
    const rawRec = emp as unknown as Record<string, unknown>;
    const normalizedPhone = extractEmployeePhone(rawRec);
    const normalizedEmail = normalizeEmail(emp.email);
    const base = {
      ...emp,
      ...(normalizedPhone ? { phone: normalizedPhone } : {}),
      ...(normalizedEmail ? { email: normalizedEmail } : {}),
    };
    return emp.empCode === 'EMP006' || emp.id.toLowerCase() === 'jatin@dermaredefined'
      ? {
          ...base,
          empCode: 'EMP006',
          shiftStart: '11:00',
          shiftEnd: '20:00',
          phone: normalizedPhone || '919560275756',
        }
      : base;
  });

  return {
    ...state,
    mode: 'live',
    cutoffDate: getIstTodayYmd(),
    geofence: upgradedGeofence,
    employees,
    roomChecklists: (state.roomChecklists || []).filter((c) => !isDemoChecklistRecord(c)),
    leaves: (state.leaves || []).filter((l) => !isDemoLeaveRecord(l)),
  };
}

/**
 * Idempotent import/merge keyed by:
 * - attendance: empId + date + actionType (never duplicates or overwrites real punches)
 * - gpsLogs / auditLogs: empId + date + actionType
 * - leaves: id or empId + startDate + endDate + type
 * - regularizationRequests: id or empId + date
 * Excludes all CHK-DEMO-* and LV-DEMO-* records.
 */
export function mergeBackupIntoLiveState(
  currentState: PortalState,
  backup: BackupImportInput
): {
  state: PortalState;
  summary: {
    staffAdded: number;
    attendanceAdded: number;
    leavesAdded: number;
    regularizationsAdded: number;
    checklistsAdded: number;
    gpsLogsAdded: number;
    demoRecordsSkipped: number;
  };
} {
  let staffAdded = 0;
  let attendanceAdded = 0;
  let leavesAdded = 0;
  let regularizationsAdded = 0;
  let checklistsAdded = 0;
  let gpsLogsAdded = 0;
  let demoRecordsSkipped = 0;

  // 1. Staff (preserve existing credentials/hashes)
  const employees = [...currentState.employees];
  const empIndexById = new Map(employees.map((e, idx) => [e.id.toLowerCase(), idx]));

  for (const s of backup.staff || []) {
    const id = String(s.id || '').trim().toLowerCase();
    if (!id) continue;
    if (empIndexById.has(id)) continue;

    const empCode = String(s.empCode || `EMP${String(employees.length + 1).padStart(3, '0')}`).toUpperCase();
    const salt = `${empCode}_SALT`;
    const defaultPw =
      s.role === 'Owner'
        ? 'Owner@123'
        : s.role === 'Senior Manager'
        ? 'Smgr@123'
        : s.role === 'Manager'
        ? 'Mgr@123'
        : s.role === 'Coordinator'
        ? 'Coord@123'
        : 'Staff@123';

    employees.push({
      id,
      displayId: String(s.displayId || id),
      empCode,
      name: String(s.name || empCode),
      email: normalizeEmail(s.email) || undefined,
      phone: extractEmployeePhone(s as unknown as Record<string, unknown>) || undefined,
      role: (s.role || 'Staff') as Employee['role'],
      department: String(s.department || 'Clinic Operations'),
      monthlySalary: Number(s.monthlySalary || 0),
      shiftStart: String(s.shiftStart || '10:30'),
      shiftEnd: String(s.shiftEnd || '19:30'),
      weekOffDay: String(s.weekOffDay || 'None'),
      joinDate: normalizeDateToYmd(s.joinDate) || getIstTodayYmd(),
      dob: s.dob || undefined,
      anniversaryDate: s.anniversaryDate || undefined,
      salt,
      passwordHash: hashPasswordSync(defaultPw, salt),
    });
    empIndexById.set(id, employees.length - 1);
    staffAdded += 1;
  }

  // 2. Attendance (idempotent key: empId + date + actionType; never overwrite real punches)
  const attendance = [...currentState.attendance];
  const attActionType = (rec: Partial<AttendanceRecord>) =>
    rec.checkOut ? 'CHECK_IN_OUT' : rec.checkIn ? 'CHECK_IN' : String(rec.status || 'RECORD');
  const attKeySet = new Set(
    attendance.map(
      (r) => `${r.empId.toLowerCase()}::${normalizeDateToYmd(r.date)}::${attActionType(r)}`
    )
  );
  const realPunchByEmpDate = new Set(
    attendance
      .filter((r) => Boolean(r.checkIn || r.checkOut || r.zone_verified))
      .map((r) => `${r.empId.toLowerCase()}::${normalizeDateToYmd(r.date)}`)
  );

  for (const rec of backup.attendance || []) {
    const empId = String(rec.empId || '').trim().toLowerCase();
    const date = normalizeDateToYmd(rec.date);
    if (!empId || !date) continue;

    const actionType = attActionType(rec);
    const key = `${empId}::${date}::${actionType}`;
    const empDateKey = `${empId}::${date}`;

    if (attKeySet.has(key) || realPunchByEmpDate.has(empDateKey)) {
      continue;
    }

    attendance.push({
      id: String(rec.id || `ATT-IMP-${empId}-${date.replace(/-/g, '')}`),
      empId,
      date,
      checkIn: String(rec.checkIn || ''),
      checkOut: String(rec.checkOut || ''),
      status: (rec.status || 'LEAVE_OFF') as AttendanceRecord['status'],
      offUnits: Number(rec.offUnits || 0),
      durationUnits: rec.durationUnits !== undefined ? Number(rec.durationUnits) : undefined,
      manualOverrideStatus: rec.manualOverrideStatus || '',
      manualOverrideReason: rec.manualOverrideReason,
      workedOnWeekOff: Boolean(rec.workedOnWeekOff),
      compOffEarned: Number(rec.compOffEarned || 0),
      shiftCode: rec.shiftCode,
      lat: rec.lat ?? null,
      lng: rec.lng ?? null,
      accuracy_m: rec.accuracy_m ?? rec.accuracy ?? null,
      distanceMeters: rec.distanceMeters ?? null,
      accuracy: rec.accuracy ?? rec.accuracy_m ?? null,
      insidePolygon: rec.insidePolygon ?? null,
      zone_verified: Boolean(rec.zone_verified),
      antiSpoofStatus: String(rec.antiSpoofStatus || (rec.zone_verified ? 'VERIFIED' : 'N/A')),
      antiSpoofNotes: String(rec.antiSpoofNotes || 'Imported live record'),
      timestamp: Number(rec.timestamp || Date.now()),
    });
    attKeySet.add(key);
    attendanceAdded += 1;
  }

  // 3. Leaves (strip LV-DEMO-*, keep LV-IMP-* and real leaves)
  const leaves = [...currentState.leaves].filter((l) => !isDemoLeaveRecord(l));
  const leaveKeys = new Set(
    leaves.map(
      (l) => `${l.empId.toLowerCase()}::${normalizeDateToYmd(l.startDate)}::${l.type}`
    )
  );
  const leaveIds = new Set(leaves.map((l) => l.id));

  for (const lv of backup.leaves || []) {
    if (isDemoLeaveRecord(lv)) {
      demoRecordsSkipped += 1;
      continue;
    }
    const empId = String(lv.empId || '').trim().toLowerCase();
    const startDate = normalizeDateToYmd(lv.startDate);
    const type = (lv.type || 'EL') as LeaveRequest['type'];
    if (!empId || !startDate) continue;

    const id = String(lv.id || `LV-IMP-${empId}-${startDate.replace(/-/g, '')}-${type}`);
    const key = `${empId}::${startDate}::${type}`;
    if (leaveIds.has(id) || leaveKeys.has(key)) continue;

    const [yStr, mStr] = startDate.split('-');
    leaves.push({
      id,
      empId,
      type,
      days: Number(lv.days || 1),
      durationMode: lv.durationMode || 'FULL',
      requestKind: lv.requestKind || 'REGULAR',
      startDate,
      endDate: normalizeDateToYmd(lv.endDate) || startDate,
      year: Number(lv.year || yStr || 2026),
      month: Number(lv.month || mStr || 12),
      reason: String(lv.reason || ''),
      status: (lv.status || 'APPROVED') as LeaveRequest['status'],
      reviewedBy: lv.reviewedBy,
      createdAt: String(lv.createdAt || startDate),
      attachments: lv.attachments,
    });
    leaveIds.add(id);
    leaveKeys.add(key);
    leavesAdded += 1;
  }

  // 4. Regularization requests (keep REG-DEC-*)
  const attendanceRequests = [...currentState.attendanceRequests];
  const regIds = new Set(attendanceRequests.map((r) => r.id));
  const regEmpDates = new Set(
    attendanceRequests.map((r) => `${r.empId.toLowerCase()}::${normalizeDateToYmd(r.date)}`)
  );

  for (const rq of backup.regularizationRequests || []) {
    const empId = String(rq.empId || '').trim().toLowerCase();
    const date = normalizeDateToYmd(rq.date);
    if (!empId || !date) continue;
    const id = String(rq.id || `REG-${empId}-${date.replace(/-/g, '')}`);
    const key = `${empId}::${date}`;
    if (regIds.has(id) || regEmpDates.has(key)) continue;

    attendanceRequests.push({
      id,
      empId,
      date,
      requestedCheckIn: String(rq.requestedCheckIn || ''),
      requestedCheckOut: String(rq.requestedCheckOut || ''),
      reason: String(rq.reason || ''),
      status: (rq.status || 'PENDING') as RegularizationRequest['status'],
      reviewedBy: rq.reviewedBy,
      createdAt: String(rq.createdAt || date),
    });
    regIds.add(id);
    regEmpDates.add(key);
    regularizationsAdded += 1;
  }

  // 5. Room Checklists (strip CHK-DEMO-* / DEMO_RECORDED)
  const roomChecklists = [...currentState.roomChecklists].filter((c) => !isDemoChecklistRecord(c));
  const chkIds = new Set(roomChecklists.map((c) => c.id));
  for (const chk of backup.roomChecklists || []) {
    if (isDemoChecklistRecord(chk)) {
      demoRecordsSkipped += 1;
      continue;
    }
    const id = String(chk.id || '');
    if (!id || chkIds.has(id)) continue;
    roomChecklists.push(chk as RoomChecklistEntry);
    chkIds.add(id);
    checklistsAdded += 1;
  }

  // 6. GPS audit logs (idempotent key: empId + date + actionType)
  const auditLogs = [...(currentState.auditLogs || [])];
  const audKeySet = new Set(
    auditLogs.map(
      (a) => `${a.empId.toLowerCase()}::${normalizeDateToYmd(a.date)}::${a.actionType}`
    )
  );
  const audIds = new Set(auditLogs.map((a) => a.id));

  for (const g of backup.gpsLogs || []) {
    if (g.source === 'attendance') continue; // Already stored in attendance
    const empId = String(g.empId || '').trim().toLowerCase();
    const date = normalizeDateToYmd(g.date);
    const actionType = String(g.actionType || 'CHECK_IN');
    if (!empId || !date) continue;
    const key = `${empId}::${date}::${actionType}`;
    const id = String(g.id || `AUD-IMP-${empId}-${date.replace(/-/g, '')}-${actionType}`);
    if (audIds.has(id) || audKeySet.has(key)) continue;

    auditLogs.push({
      id,
      empId,
      date,
      actionType,
      lat: g.lat ?? null,
      lng: g.lng ?? null,
      accuracy_m: g.accuracy_m ?? null,
      distanceMeters: g.distanceMeters ?? null,
      accuracy: g.accuracy_m ?? null,
      insidePolygon: g.insidePolygon ?? null,
      zone_verified: Boolean(g.zone_verified),
      antiSpoofStatus: String(g.antiSpoofStatus || (g.zone_verified ? 'VERIFIED' : 'BLOCKED')),
      reasons: Array.isArray(g.reasons) ? g.reasons : [],
      timestamp: Number(g.timestamp || Date.now()),
    });
    audIds.add(id);
    audKeySet.add(key);
    gpsLogsAdded += 1;
  }

  const nextState: PortalState = {
    ...currentState,
    mode: 'live',
    cutoffDate: getIstTodayYmd(),
    geofence: {
      ...DEFAULT_GEOFENCE_CONFIG,
      ...(currentState.geofence || {}),
      ...(backup.meta?.geofence || {}),
    },
    visibility: currentState.visibility || DEFAULT_VISIBILITY_CONFIG,
    visibilityLocks: currentState.visibilityLocks || DEFAULT_VISIBILITY_LOCKS,
    employees,
    attendance,
    leaves,
    attendanceRequests,
    roomChecklists,
    auditLogs,
  };

  return {
    state: nextState,
    summary: {
      staffAdded,
      attendanceAdded,
      leavesAdded,
      regularizationsAdded,
      checklistsAdded,
      gpsLogsAdded,
      demoRecordsSkipped,
    },
  };
}
