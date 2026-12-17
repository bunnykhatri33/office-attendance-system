import {
  STORAGE_KEYS,
  ROLES,
  NORMAL_LOGIN_ROLES,
  ROLE_TO_VIS_KEY,
  LEAVE_POLICY,
  DEFAULT_SHIFT,
  DEFAULT_VISIBILITY_CONFIG,
  DEFAULT_VISIBILITY_LOCKS,
  DEFAULT_GEOFENCE_CONFIG,
  DEFAULT_APPS_SCRIPT_URL,
  buildEmptyLiveState,
  buildDemoSeedState,
  buildDefaultHolidayLabelsMap,
} from './config.js?v=41';
import { hashPassword, verifyPasswordHash } from './crypto.js?v=41';
import {
  buildMonthlyGraceMap,
  calculateLeaveBalances,
  canActorViewTargetSalary,
  canEditPayrollControls,
  ensureEmployeeCodes,
  evaluateGeofenceAndAntiSpoof,
  evaluateShiftAttendanceStatus,
  evaluateShiftLateInfo,
  generateNextEmpCode,
  getAllowedChecklistTracksForUser,
  getChecklistAccessMode,
  getEmployeeDisplayCode,
  isHolidayDate,
  isScheduledWeekOffDate,
  normalizeDateToYmd,
  parseHolidayDates,
  validateFixedOccasionLeave,
} from './leave-engine.js?v=41';

const memoryStorage = new Map();

const ROLE_RANK = {
  [ROLES.STAFF]: 1,
  [ROLES.COORDINATOR]: 2,
  [ROLES.MANAGER]: 3,
  [ROLES.SENIOR_MANAGER]: 4,
  [ROLES.OWNER]: 5,
  [ROLES.SUPER_ADMIN]: 6,
};

function getStorage() {
  if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
    return globalThis.localStorage;
  }
  return {
    getItem: (k) => (memoryStorage.has(k) ? memoryStorage.get(k) : null),
    setItem: (k, v) => memoryStorage.set(k, String(v)),
    removeItem: (k) => memoryStorage.delete(k),
  };
}

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function mergeMatrixDefaults(defaults, raw) {
  const merged = clone(defaults);
  if (!raw || typeof raw !== 'object') return merged;
  for (const roleKey of Object.keys(merged)) {
    if (raw[roleKey] && typeof raw[roleKey] === 'object') {
      for (const permKey of Object.keys(merged[roleKey])) {
        if (typeof raw[roleKey][permKey] === 'boolean') {
          merged[roleKey][permKey] = raw[roleKey][permKey];
        }
      }
    }
  }
  return merged;
}

export function loadState() {
  const store = getStorage();
  const raw = store.getItem(STORAGE_KEYS.STATE);
  if (!raw) {
    const empty = buildEmptyLiveState();
    saveState(empty);
    return empty;
  }
  try {
    const parsed = JSON.parse(raw);
    const fallbackEmpty = buildEmptyLiveState();
    const resolvedUrl = String(parsed.appsScriptUrl || DEFAULT_APPS_SCRIPT_URL || '').trim();
    const resolvedMode = parsed.mode === 'demo' ? 'demo' : resolvedUrl ? 'live' : 'demo';
    return {
      mode: resolvedMode,
      appsScriptUrl: resolvedUrl,
      superAdminAuth: parsed.superAdminAuth || fallbackEmpty.superAdminAuth,
      geofence: { ...DEFAULT_GEOFENCE_CONFIG, ...(parsed.geofence || {}) },
      visibility: mergeMatrixDefaults(DEFAULT_VISIBILITY_CONFIG, parsed.visibility),
      visibilityLocks: mergeMatrixDefaults(DEFAULT_VISIBILITY_LOCKS, parsed.visibilityLocks),
      employees: Array.isArray(parsed.employees) ? ensureEmployeeCodes(parsed.employees) : [],
      attendance: Array.isArray(parsed.attendance) ? parsed.attendance : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      leaves: Array.isArray(parsed.leaves) ? parsed.leaves : [],
      attendanceRequests: Array.isArray(parsed.attendanceRequests) ? parsed.attendanceRequests : [],
      roomChecklists: Array.isArray(parsed.roomChecklists) ? parsed.roomChecklists : [],
    };
  } catch {
    const empty = buildEmptyLiveState();
    saveState(empty);
    return empty;
  }
}

export function saveState(state) {
  const store = getStorage();
  store.setItem(STORAGE_KEYS.STATE, JSON.stringify(state));
}

export function resetDemoState(existingState = null) {
  const seed = buildDemoSeedState();
  seed.employees = ensureEmployeeCodes(seed.employees);
  if (existingState) {
    // Live Mode safety: reset ONLY local/demo state; preserve mode & Apps Script URL and never touch Google Sheet
    seed.appsScriptUrl = existingState.appsScriptUrl || DEFAULT_APPS_SCRIPT_URL;
    seed.mode = existingState.mode === 'demo' ? 'demo' : seed.appsScriptUrl ? 'live' : 'demo';
  }
  saveState(seed);
  return seed;
}

export function resetAllDataState(existingState, sessionUser) {
  if (!sessionUser || sessionUser.role !== ROLES.SUPER_ADMIN) {
    return { ok: false, error: 'Only Super Admin can reset all data.' };
  }
  const base = existingState || buildEmptyLiveState();
  const appsScriptUrl = String(base.appsScriptUrl || DEFAULT_APPS_SCRIPT_URL || '').trim();
  const fresh = {
    mode: base.mode === 'demo' ? 'demo' : appsScriptUrl ? 'live' : 'demo',
    appsScriptUrl,
    superAdminAuth: base.superAdminAuth || buildEmptyLiveState().superAdminAuth,
    geofence: clone(base.geofence || DEFAULT_GEOFENCE_CONFIG),
    visibility: clone(base.visibility || DEFAULT_VISIBILITY_CONFIG),
    visibilityLocks: clone(base.visibilityLocks || DEFAULT_VISIBILITY_LOCKS),
    employees: [],
    attendance: [],
    auditLogs: [],
    leaves: [],
    attendanceRequests: [],
    roomChecklists: [],
  };
  saveState(fresh);
  return { ok: true, state: fresh };
}

export function loadSession() {
  const store = getStorage();
  const raw = store.getItem(STORAGE_KEYS.SESSION);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveSession(session) {
  const store = getStorage();
  if (!session) {
    store.removeItem(STORAGE_KEYS.SESSION);
  } else {
    store.setItem(STORAGE_KEYS.SESSION, JSON.stringify(session));
  }
}

export function sanitizeUser(emp) {
  if (!emp) return null;
  const { passwordHash: _ph, salt: _s, password: _pw, ...safe } = emp;
  return safe;
}

export function syncSessionWithState(sessionUser, state) {
  if (!sessionUser || !state) return null;
  if (sessionUser.role === ROLES.SUPER_ADMIN) {
    if (
      String(sessionUser.id || '').trim().toLowerCase() !==
      String(state.superAdminAuth?.id || '').trim().toLowerCase()
    ) {
      return null;
    }
    return {
      ...sessionUser,
      displayId: state.superAdminAuth?.displayId || sessionUser.displayId,
      authToken: sessionUser.authToken || '',
    };
  }
  const normId = String(sessionUser.id || '').trim().toLowerCase();
  const liveEmp = (state.employees || []).find(
    (e) => String(e.id || '').trim().toLowerCase() === normId
  );
  if (!liveEmp) return null;
  return {
    ...liveEmp,
    authToken: sessionUser.authToken || liveEmp.authToken || '',
    passwordHash: undefined,
    salt: undefined,
  };
}

/**
 * Standard Login ("Login" entry):
 * - ID is case-insensitive (.trim().toLowerCase())
 * - Password is strictly case-sensitive
 * - Resolves Staff / Coordinator / Manager / Senior Manager / Owner automatically
 * - NEVER authenticates or exposes Super Admin
 */
export function loginStandard(state, id, password) {
  const normalizedId = String(id || '').trim().toLowerCase();
  const exactPassword = String(password ?? '');

  if (!normalizedId || !exactPassword) {
    return { ok: false, error: 'Invalid ID or password.' };
  }

  const user = (state.employees || []).find(
    (e) =>
      String(e.id).trim().toLowerCase() === normalizedId &&
      NORMAL_LOGIN_ROLES.includes(e.role)
  );

  if (!user || !verifyPasswordHash(exactPassword, user.passwordHash)) {
    return { ok: false, error: 'Invalid ID or password.' };
  }

  return { ok: true, user: sanitizeUser(user) };
}

/**
 * Admin Login ("Admin Login" entry):
 * - ID is case-insensitive (.trim().toLowerCase())
 * - Password is strictly case-sensitive
 * - Allows Super Admin + Coordinator, Manager, Senior Manager, Owner
 * - Blocks Staff explicitly
 */
export function loginAdminEntry(state, id, password) {
  const normalizedId = String(id || '').trim().toLowerCase();
  const exactPassword = String(password ?? '');
  const admin = state.superAdminAuth;

  if (
    admin &&
    normalizedId === String(admin.id).trim().toLowerCase() &&
    verifyPasswordHash(exactPassword, admin.passwordHash)
  ) {
    return { ok: true, user: sanitizeUser(admin) };
  }

  const user = state.employees.find(
    (e) => String(e.id || '').trim().toLowerCase() === normalizedId
  );
  if (!user || !verifyPasswordHash(exactPassword, user.passwordHash)) {
    return { ok: false, error: 'Invalid Admin credentials.' };
  }

  if (user.role === ROLES.STAFF) {
    return {
      ok: false,
      error: 'Staff accounts cannot use Admin Login. Please use normal Login.',
    };
  }

  return { ok: true, user: sanitizeUser(user) };
}

export function loginSuperAdmin(state, id, password) {
  return loginAdminEntry(state, id, password);
}

export function hasPermission(state, role, permKey) {
  if (role === ROLES.SUPER_ADMIN) return true;
  const key = ROLE_TO_VIS_KEY[role];
  if (!key) return false;
  return Boolean(state.visibility?.[key]?.[permKey]);
}

export function isToggleLocked(state, roleKey, permKey) {
  return Boolean(state.visibilityLocks?.[roleKey]?.[permKey]);
}

export function updateVisibilityToggle(state, sessionUser, roleKey, permKey, value) {
  if (!sessionUser) return { ok: false, error: 'Not authenticated.' };

  if (!state.visibility?.[roleKey] || !(permKey in state.visibility[roleKey])) {
    return { ok: false, error: 'Unknown visibility control key.' };
  }

  const isSuper = sessionUser.role === ROLES.SUPER_ADMIN;
  const isOwnerAllowed =
    sessionUser.role === ROLES.OWNER &&
    hasPermission(state, ROLES.OWNER, 'canManageUnlockedVisibility') &&
    roleKey !== 'owner' &&
    !isToggleLocked(state, roleKey, permKey);

  if (!isSuper && !isOwnerAllowed) {
    return {
      ok: false,
      error: isToggleLocked(state, roleKey, permKey)
        ? 'This toggle is locked by Super Admin.'
        : 'Unauthorized: Super Admin required.',
    };
  }

  const next = clone(state);
  next.visibility[roleKey][permKey] = Boolean(value);
  if (isSuper && next.visibilityLocks?.[roleKey] && permKey in next.visibilityLocks[roleKey]) {
    next.visibilityLocks[roleKey][permKey] = !Boolean(value);
  }
  saveState(next);
  return { ok: true, state: next };
}

export function updateVisibilityLock(state, sessionUser, roleKey, permKey, locked) {
  if (!sessionUser || sessionUser.role !== ROLES.SUPER_ADMIN) {
    return { ok: false, error: 'Only Super Admin can lock/unlock visibility toggles.' };
  }
  if (!state.visibilityLocks?.[roleKey] || !(permKey in state.visibilityLocks[roleKey])) {
    return { ok: false, error: 'Unknown visibility lock key.' };
  }
  const next = clone(state);
  next.visibilityLocks[roleKey][permKey] = Boolean(locked);
  saveState(next);
  return { ok: true, state: next };
}

/**
 * Marked Location Geofence + Anti-Spoof Attendance Punch:
 * - Rejects any punch outside marked clinic polygon/radius or with spoof indicators.
 * - On rejection before valid attendance: auto-marks today as "Leave / Off" (offUnits: 1).
 * - When employee later comes inside marked clinic zone & punches validly: upgrades today to "Present" (offUnits: 0).
 */
export function punchAttendance(state, sessionUser, sample, actionType = 'CHECK_IN') {
  if (!sessionUser) return { ok: false, error: 'Not authenticated.' };
  if (sessionUser.role === ROLES.OWNER || sessionUser.role === ROLES.SUPER_ADMIN) {
    return { ok: false, error: 'Self-attendance is disabled for Owner and Super Admin.' };
  }

  const empIdLower = String(sessionUser.id).toLowerCase();
  const previousPunches = (state.auditLogs || []).filter(
    (a) => String(a.empId).toLowerCase() === empIdLower
  );
  const nowMs = Number(sample?.nowMs || Date.now());
  const check = evaluateGeofenceAndAntiSpoof(sample, state.geofence, previousPunches, nowMs);

  const dateObj = new Date(nowMs);
  const dateStr = `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(dateObj.getDate()).padStart(2, '0')}`;
  const timeStr = `${String(dateObj.getHours()).padStart(2, '0')}:${String(dateObj.getMinutes()).padStart(2, '0')}`;

  const next = clone(state);
  if (!Array.isArray(next.auditLogs)) next.auditLogs = [];

  const auditEntry = {
    id: `AUD-${empIdLower}-${nowMs}`,
    empId: empIdLower,
    date: dateStr,
    actionType,
    lat: sample?.lat ?? null,
    lng: sample?.lng ?? null,
    accuracy: Number.isFinite(sample?.accuracy) ? Math.round(sample.accuracy) : null,
    distanceMeters: check.distanceMeters,
    insidePolygon: check.insidePolygon,
    antiSpoofStatus: check.status,
    reasons: check.allowed ? ['Approved inside marked clinic boundary'] : check.reasons,
    timestamp: nowMs,
  };
  next.auditLogs.unshift(auditEntry);

  const existingIdx = next.attendance.findIndex(
    (a) => String(a.empId).toLowerCase() === empIdLower && a.date === dateStr
  );
  const existingRec = existingIdx >= 0 ? next.attendance[existingIdx] : null;

  if (!check.allowed) {
    // Auto-mark Leave / Off if no valid PRESENT/HALF_DAY exists yet for today
    if (!existingRec) {
      next.attendance.unshift({
        id: `ATT-${empIdLower}-${nowMs}`,
        empId: empIdLower,
        date: dateStr,
        checkIn: null,
        checkOut: null,
        status: 'LEAVE_OFF',
        offUnits: 1,
        lat: null,
        lng: null,
        accuracy: null,
        distanceMeters: check.distanceMeters,
        insidePolygon: check.insidePolygon,
        antiSpoofStatus: 'BLOCKED',
        antiSpoofNotes: `Auto-marked Leave / Off: ${check.reasons.join('; ')}`,
        timestamp: nowMs,
      });
    } else if (existingRec.status === 'LEAVE_OFF') {
      existingRec.antiSpoofStatus = 'BLOCKED';
      existingRec.antiSpoofNotes = `Auto-marked Leave / Off: ${check.reasons.join('; ')}`;
      existingRec.timestamp = nowMs;
    }

    saveState(next);
    return {
      ok: false,
      state: next,
      check,
      auditEntry,
      error: check.reasons.join(' | '),
    };
  }

  // Valid punch inside marked clinic boundary
  if (actionType === 'CHECK_OUT') {
    if (!existingRec || existingRec.status === 'LEAVE_OFF') {
      saveState(next);
      return {
        ok: false,
        state: next,
        check,
        error: 'Cannot check out before a valid check-in inside marked clinic zone.',
      };
    }
    existingRec.checkOut = timeStr;
    const empObj = (next.employees || []).find((e) => String(e.id).toLowerCase() === empIdLower);
    const graceMinutes = Number(next.geofence?.gracePeriodMinutes ?? DEFAULT_SHIFT.gracePeriodMinutes ?? 15);
    const monthPrefix = dateStr.slice(0, 7);
    const priorForGrace = (next.attendance || []).filter(
      (a) =>
        String(a.empId).toLowerCase() === empIdLower &&
        normalizeDateToYmd(a.date).startsWith(monthPrefix) &&
        normalizeDateToYmd(a.date) !== dateStr
    );
    const graceUsedBefore = buildMonthlyGraceMap(empObj, priorForGrace, graceMinutes).usedByMonth[monthPrefix] || 0;
    const evalStatus = evaluateShiftAttendanceStatus(
      empObj,
      { ...existingRec, status: 'PRESENT' },
      null,
      dateStr,
      { graceMinutes, graceUsedBefore }
    );
    const lateInfo = evaluateShiftLateInfo(
      empObj,
      { ...existingRec, status: evalStatus },
      graceMinutes,
      { graceUsedBefore }
    );
    const workedOnWeekOff =
      isScheduledWeekOffDate(empObj, dateStr) || isHolidayDate(dateStr, next.geofence?.holidays);
    const compOffEarned = workedOnWeekOff ? (evalStatus === 'HALF_DAY' ? 0.5 : 1) : 0;
    existingRec.status = evalStatus;
    existingRec.offUnits = evalStatus === 'HALF_DAY' ? 0.5 : evalStatus === 'LEAVE_OFF' ? 1 : 0;
    existingRec.durationUnits = evalStatus === 'HALF_DAY' ? 0.5 : evalStatus === 'PRESENT' ? 1 : 0;
    existingRec.isLate = lateInfo.isLate;
    existingRec.lateMinutes = lateInfo.lateMinutes;
    existingRec.workedOnWeekOff = workedOnWeekOff;
    existingRec.compOffEarned = compOffEarned;
    existingRec.antiSpoofStatus = 'VERIFIED';
    existingRec.antiSpoofNotes = `Check-in & Check-out verified inside marked zone (${check.distanceMeters}m)${workedOnWeekOff ? ` • WO/Holiday +${compOffEarned} Comp-Off` : ''}`;
    existingRec.timestamp = nowMs;
    saveState(next);
    return { ok: true, state: next, check, record: existingRec, lateInfo, workedOnWeekOff };
  }

  // CHECK_IN
  if (existingRec && (existingRec.status === 'PRESENT' || existingRec.status === 'HALF_DAY')) {
    return {
      ok: false,
      state,
      check,
      error: `Already checked in for ${dateStr} at ${existingRec.checkIn}.`,
    };
  }

  const empObj = (next.employees || []).find((e) => String(e.id).toLowerCase() === empIdLower);
  const graceMinutes = Number(next.geofence?.gracePeriodMinutes ?? DEFAULT_SHIFT.gracePeriodMinutes ?? 15);
  const monthPrefix = dateStr.slice(0, 7);
  const priorForGrace = (next.attendance || []).filter(
    (a) =>
      String(a.empId).toLowerCase() === empIdLower &&
      normalizeDateToYmd(a.date).startsWith(monthPrefix) &&
      normalizeDateToYmd(a.date) !== dateStr
  );
  const graceUsedBefore = buildMonthlyGraceMap(empObj, priorForGrace, graceMinutes).usedByMonth[monthPrefix] || 0;
  const draftEntry = {
    id: existingRec ? existingRec.id : `ATT-${empIdLower}-${nowMs}`,
    empId: empIdLower,
    date: dateStr,
    checkIn: timeStr,
    checkOut: null,
    status: 'PRESENT',
    offUnits: 0,
    durationUnits: 1,
    lat: sample.lat,
    lng: sample.lng,
    accuracy: Math.round(sample.accuracy),
    distanceMeters: check.distanceMeters,
    insidePolygon: check.insidePolygon,
    antiSpoofStatus: 'VERIFIED',
    antiSpoofNotes: `Approved inside marked clinic boundary (${check.distanceMeters}m, acc ${Math.round(sample.accuracy)}m)`,
    timestamp: nowMs,
  };
  const inEvalStatus = evaluateShiftAttendanceStatus(empObj, draftEntry, null, dateStr, {
    graceMinutes,
    graceUsedBefore,
  });
  const lateInfo = evaluateShiftLateInfo(empObj, { ...draftEntry, status: inEvalStatus }, graceMinutes, {
    graceUsedBefore,
  });
  const workedOnWeekOff =
    isScheduledWeekOffDate(empObj, dateStr) || isHolidayDate(dateStr, next.geofence?.holidays);
  const compOffEarned = workedOnWeekOff ? (inEvalStatus === 'HALF_DAY' ? 0.5 : 1) : 0;
  draftEntry.status = inEvalStatus;
  draftEntry.offUnits = inEvalStatus === 'HALF_DAY' ? 0.5 : 0;
  draftEntry.durationUnits = inEvalStatus === 'HALF_DAY' ? 0.5 : 1;
  draftEntry.isLate = lateInfo.isLate;
  draftEntry.lateMinutes = lateInfo.lateMinutes;
  draftEntry.workedOnWeekOff = workedOnWeekOff;
  draftEntry.compOffEarned = compOffEarned;
  if (workedOnWeekOff) {
    draftEntry.antiSpoofNotes += ` • WO/Holiday +${compOffEarned} Comp-Off`;
  }
  if (lateInfo.isLate) {
    draftEntry.antiSpoofNotes += ` • Late (${lateInfo.lateMinutes}m after ${lateInfo.shiftStart})`;
  }
  const presentEntry = draftEntry;

  if (existingIdx >= 0) {
    // Upgrade earlier auto-marked LEAVE_OFF to PRESENT now that user punched inside marked zone
    next.attendance[existingIdx] = presentEntry;
  } else {
    next.attendance.unshift(presentEntry);
  }

  saveState(next);
  return { ok: true, state: next, check, record: presentEntry, lateInfo, workedOnWeekOff };
}

function datesOverlap(aStart, aEnd, bStart, bEnd) {
  return Boolean(aStart && aEnd && bStart && bEnd && aStart <= bEnd && aEnd >= bStart);
}

export function findDuplicateOrConflictingLeave(state, empIdLower, startDate, endDate, durationMode = 'FULL') {
  const existingLeaves = (state.leaves || []).filter(
    (lv) =>
      String(lv.empId).toLowerCase() === empIdLower &&
      (lv.status === 'PENDING' || lv.status === 'APPROVED')
  );
  for (const lv of existingLeaves) {
    const lvStart = normalizeDateToYmd(lv.startDate);
    const lvEnd = normalizeDateToYmd(lv.endDate || lv.startDate);
    if (datesOverlap(startDate, endDate, lvStart, lvEnd)) {
      if (lv.status === 'PENDING') {
        return `Duplicate blocked: You already have a PENDING ${lv.type} leave request for overlapping date(s) (${lvStart} to ${lvEnd}).`;
      }
      return `Conflict blocked: You already have an APPROVED ${lv.type} leave for overlapping date(s) (${lvStart} to ${lvEnd}).`;
    }
  }

  const pendingReq = (state.attendanceRequests || []).find((r) => {
    if (String(r.empId).toLowerCase() !== empIdLower || r.status !== 'PENDING') return false;
    const rDate = normalizeDateToYmd(r.date);
    return rDate >= startDate && rDate <= endDate;
  });
  if (pendingReq) {
    return `Conflict blocked: You already have a PENDING ${pendingReq.reqType} request on ${normalizeDateToYmd(pendingReq.date)}.`;
  }

  const conflictingPunch = (state.attendance || []).find((a) => {
    if (String(a.empId).toLowerCase() !== empIdLower) return false;
    const aDate = normalizeDateToYmd(a.date);
    if (aDate < startDate || aDate > endDate) return false;
    if (a.status === 'PRESENT') return true;
    if (a.status === 'HALF_DAY' && durationMode === 'FULL') return true;
    return false;
  });
  if (conflictingPunch) {
    return `Conflict blocked: Attendance is already marked ${conflictingPunch.status} on ${normalizeDateToYmd(conflictingPunch.date)}.`;
  }

  return null;
}

export function findDuplicateOrConflictingAttendanceRequest(state, empIdLower, date, reqType) {
  const pendingReq = (state.attendanceRequests || []).find(
    (r) =>
      String(r.empId).toLowerCase() === empIdLower &&
      r.status === 'PENDING' &&
      normalizeDateToYmd(r.date) === date
  );
  if (pendingReq) {
    return `Duplicate blocked: A PENDING ${pendingReq.reqType} request already exists for ${date}. Please wait for review.`;
  }

  const conflictingLeave = (state.leaves || []).find((lv) => {
    if (String(lv.empId).toLowerCase() !== empIdLower) return false;
    if (lv.status !== 'PENDING' && lv.status !== 'APPROVED') return false;
    const lvStart = normalizeDateToYmd(lv.startDate);
    const lvEnd = normalizeDateToYmd(lv.endDate || lv.startDate);
    return datesOverlap(date, date, lvStart, lvEnd);
  });
  if (conflictingLeave) {
    return `Conflict blocked: You already have a ${conflictingLeave.status} ${conflictingLeave.type} leave covering ${date}.`;
  }

  const existingRec = (state.attendance || []).find(
    (a) => String(a.empId).toLowerCase() === empIdLower && normalizeDateToYmd(a.date) === date
  );
  if (existingRec) {
    if (
      reqType === 'MISSED_CHECK_IN' &&
      (existingRec.status === 'PRESENT' || existingRec.status === 'HALF_DAY') &&
      existingRec.checkIn
    ) {
      return `Conflict blocked: Check-In is already recorded for ${date} at ${existingRec.checkIn}.`;
    }
    if (reqType === 'MISSED_CHECK_OUT' && existingRec.checkOut) {
      return `Conflict blocked: Check-Out is already recorded for ${date} at ${existingRec.checkOut}.`;
    }
    if (reqType === 'WEEK_OFF' && existingRec.status === 'WEEK_OFF') {
      return `Duplicate blocked: Week Off (WO) is already marked for ${date}.`;
    }
  }

  return null;
}

export function applyLeave(state, sessionUser, leaveInput, currentDate = new Date()) {
  if (!sessionUser) return { ok: false, error: 'Not authenticated.' };
  if (sessionUser.role === ROLES.SUPER_ADMIN || sessionUser.role === ROLES.OWNER) {
    return {
      ok: false,
      error: 'Self-leave requests are disabled for Owner and Super Admin.',
    };
  }
  if (sessionUser.role === ROLES.STAFF && !hasPermission(state, ROLES.STAFF, 'canApplyLeave')) {
    return { ok: false, error: 'Leave Apply is currently hidden/disabled.' };
  }

  const requestKind = leaveInput.requestKind === 'SPECIAL_ADVANCE' ? 'SPECIAL_ADVANCE' : 'REGULAR';
  const rawType = String(leaveInput.type || 'EL').toUpperCase().trim();
  if (rawType === 'BL' || rawType === 'AL') {
    return {
      ok: false,
      error: 'Birthday (BL) and Anniversary (AL) offs are automatic on DOB / Anniversary Date — manual leave application is not required.',
    };
  }
  const parsedType = ['EL', 'SL', 'CO', 'LWP', 'LOP'].includes(rawType) ? rawType : 'EL';
  const type = parsedType === 'LOP' ? 'LWP' : parsedType;
  const durationMode = leaveInput.durationMode === 'HALF' ? 'HALF' : 'FULL';
  if (type === 'SL' && durationMode === 'HALF') {
    return {
      ok: false,
      error: 'Sick Leave (SL) is Full Day (1.0) only. Half Day is not allowed.',
    };
  }
  const startDate = String(leaveInput.startDate || '').trim();
  const endDate =
    durationMode === 'HALF'
      ? startDate
      : String(leaveInput.endDate || startDate).trim();
  const rawDays = durationMode === 'HALF' ? 0.5 : Number(leaveInput.days);
  const days = Math.round(rawDays * 2) / 2;
  if (type === 'SL' && days % 1 !== 0) {
    return {
      ok: false,
      error: 'Sick Leave (SL) is Full Day (1.0) only. Half Day is not allowed.',
    };
  }
  const reason = String(leaveInput.reason || '').trim();

  if (!startDate || !Number.isFinite(days) || days <= 0) {
    return { ok: false, error: 'Please provide valid leave dates and positive days.' };
  }
  if (!reason) {
    return { ok: false, error: 'Please enter a leave reason.' };
  }

  const startObj = new Date(`${startDate}T00:00:00`);
  const endObj = new Date(`${endDate}T00:00:00`);
  if (Number.isNaN(startObj.getTime()) || Number.isNaN(endObj.getTime()) || endObj < startObj) {
    return { ok: false, error: 'Invalid date range.' };
  }
  if (startObj.getFullYear() !== endObj.getFullYear()) {
    return { ok: false, error: 'Leaves cannot span across Dec 31 / Jan 1 boundary.' };
  }

  const empIdLower = String(sessionUser.id).toLowerCase();
  const employee = state.employees.find((e) => String(e.id).toLowerCase() === empIdLower);
  if (!employee) return { ok: false, error: 'User record not found.' };

  const duplicateErr = findDuplicateOrConflictingLeave(state, empIdLower, startDate, endDate, durationMode);
  if (duplicateErr) {
    return { ok: false, error: duplicateErr };
  }

  const holidays = state.geofence?.holidays || [];
  if (type === 'LWP') {
    // Leave Without Pay (Unpaid): manual selection allowed for both Full Day (1.0+) and Half Day (0.5) without auto EL-to-unpaid split
  } else if (type === 'CO') {
    const coBalances = calculateLeaveBalances(employee, state.leaves, startObj, state.attendance, holidays);
    if (coBalances.remainingCompOff <= 0) {
      return {
        ok: false,
        error: 'Comp-Off balance is 0. Work on a Week-Off or Holiday to accrue Comp-Off.',
      };
    }
    if (days > coBalances.remainingCompOff) {
      return {
        ok: false,
        error: `Insufficient Comp-Off balance. Available: ${coBalances.remainingCompOff} days.`,
      };
    }
  } else if (requestKind === 'REGULAR') {
    const isFutureMonth =
      startObj.getFullYear() > currentDate.getFullYear() ||
      (startObj.getFullYear() === currentDate.getFullYear() &&
        startObj.getMonth() > currentDate.getMonth());

    if (type === 'EL') {
      if (days > LEAVE_POLICY.MAX_REGULAR_EL_PER_REQUEST) {
        return {
          ok: false,
          error: `Regular EL cannot exceed ${LEAVE_POLICY.MAX_REGULAR_EL_PER_REQUEST} days at once. Use "Special / Advance Leave (>6 EL / Future Quota)".`,
        };
      }
      if (isFutureMonth) {
        return {
          ok: false,
          error: 'Future months EL cannot be used in Regular Leave. Use "Special / Advance Leave".',
        };
      }
      const accruedUpToRef = calculateLeaveBalances(employee, state.leaves, startObj, state.attendance, holidays);
      if (accruedUpToRef.remainingEL <= 0) {
        return {
          ok: false,
          error: 'Earned Leave (EL) balance is 0. Quota exhausted.',
        };
      }
      if (days > accruedUpToRef.remainingEL) {
        return {
          ok: false,
          error: `Insufficient EL balance accrued up to ${startDate.slice(0, 7)}. Available: ${accruedUpToRef.remainingEL} days.`,
        };
      }
    } else {
      const balances = calculateLeaveBalances(employee, state.leaves, startObj, state.attendance, holidays);
      if (balances.remainingSL <= 0) {
        return {
          ok: false,
          error: 'Sick Leave (SL) balance is 0. Annual quota exhausted.',
        };
      }
      if (days > balances.remainingSL) {
        return {
          ok: false,
          error: `Insufficient SL balance. Available: ${balances.remainingSL} days.`,
        };
      }
    }
  } else {
    // SPECIAL_ADVANCE: allows > 6 EL and future months' EL up to annual Jan-Dec ceiling
    const balances = calculateLeaveBalances(employee, state.leaves, startObj, state.attendance, holidays);
    if (type === 'EL' && balances.annualRemainingEL <= 0) {
      return {
        ok: false,
        error: `Annual Earned Leave (EL) quota for ${startObj.getFullYear()} is exhausted (0 remaining).`,
      };
    }
    if (type === 'EL' && days > balances.annualRemainingEL) {
      return {
        ok: false,
        error: `Exceeds Jan–Dec annual EL ceiling (${balances.annualRemainingEL} days remaining in ${startObj.getFullYear()}).`,
      };
    }
    if (type === 'SL' && days > balances.remainingSL) {
      return {
        ok: false,
        error: `Insufficient SL balance. Available: ${balances.remainingSL} days.`,
      };
    }
  }

  const attachments = Array.isArray(leaveInput.attachments)
    ? leaveInput.attachments
        .filter((a) => a && a.name)
        .map((a) => ({
          id: String(a.id || `ATTF-${Date.now()}`),
          name: String(a.name).trim(),
          sizeLabel: String(a.sizeLabel || ''),
          ext: String(a.ext || ''),
        }))
    : [];

  const next = clone(state);
  const leaveRecord = {
    id: `LV-${empIdLower}-${Date.now()}`,
    empId: empIdLower,
    requestKind,
    durationMode,
    type,
    days,
    startDate,
    endDate,
    year: startObj.getFullYear(),
    month: startObj.getMonth() + 1,
    reason,
    attachments,
    status: 'PENDING',
    reviewedBy: null,
    createdAt: new Date().toISOString().slice(0, 10),
  };
  next.leaves.unshift(leaveRecord);
  saveState(next);
  return { ok: true, state: next, leave: leaveRecord };
}

export function canActorReviewLeave(approverUser, requesterUser, leaveRecord = null) {
  if (!approverUser || !requesterUser) return { allowed: false, reason: 'Invalid user.' };

  const approverId = String(approverUser.id || '').trim().toLowerCase();
  const requesterId = String(requesterUser.id || leaveRecord?.empId || '').trim().toLowerCase();
  if (approverId && requesterId && approverId === requesterId) {
    return { allowed: false, reason: 'Self-leave approval is strictly blocked.' };
  }

  const approverEmail = String(approverUser.email || (approverId.includes('@') ? approverId : '')).trim().toLowerCase();
  const requesterEmail = String(
    requesterUser.email || leaveRecord?.requesterEmail || (requesterId.includes('@') ? requesterId : '')
  )
    .trim()
    .toLowerCase();
  if (approverEmail && requesterEmail && approverEmail === requesterEmail) {
    return { allowed: false, reason: 'Self-leave approval is strictly blocked (matching email).' };
  }

  const approverRank = ROLE_RANK[approverUser.role] || 0;
  if (approverRank < ROLE_RANK[ROLES.COORDINATOR]) {
    return {
      allowed: false,
      reason: 'Only Coordinator and above roles can approve or reject requests.',
    };
  }

  return { allowed: true };
}

export function reviewLeave(state, sessionUser, leaveId, decision) {
  if (!sessionUser) return { ok: false, error: 'Not authenticated.' };
  if (ROLE_RANK[sessionUser.role] < ROLE_RANK[ROLES.COORDINATOR]) {
    return { ok: false, error: 'Unauthorized role for leave approval.' };
  }
  if (!hasPermission(state, sessionUser.role, 'canApproveLeaves')) {
    return { ok: false, error: 'Leave Approval is currently disabled for your role.' };
  }

  const next = clone(state);
  const lv = next.leaves.find((item) => item.id === leaveId);
  if (!lv) return { ok: false, error: 'Leave request not found.' };
  if (lv.status !== 'PENDING') return { ok: false, error: 'Leave request already reviewed.' };

  const emp = next.employees.find(
    (e) => String(e.id).toLowerCase() === String(lv.empId).toLowerCase()
  );
  if (!emp) return { ok: false, error: 'Employee not found.' };

  const hierarchyCheck = canActorReviewLeave(sessionUser, emp, lv);
  if (!hierarchyCheck.allowed) {
    return { ok: false, error: hierarchyCheck.reason };
  }

  if (decision === 'APPROVED') {
    const balances = calculateLeaveBalances(
      emp,
      next.leaves,
      new Date(`${lv.startDate}T00:00:00`),
      next.attendance,
      next.geofence?.holidays || []
    );
    const isSpecial = lv.requestKind === 'SPECIAL_ADVANCE';
    if (lv.type === 'BL' || lv.type === 'AL') {
      const occCheck = validateFixedOccasionLeave(
        emp,
        lv.type,
        lv.startDate,
        lv.endDate,
        lv.days,
        lv.durationMode || 'FULL',
        next.leaves.filter((other) => other.id !== lv.id && other.status === 'APPROVED')
      );
      if (occCheck) {
        return { ok: false, error: occCheck };
      }
    } else if (lv.type === 'CO') {
      if (lv.days > balances.remainingCompOff) {
        return {
          ok: false,
          error: `Cannot approve: employee only has ${balances.remainingCompOff} Comp-Off remaining.`,
        };
      }
    } else if (lv.type === 'EL') {
      if (isSpecial) {
        if (lv.days > balances.annualRemainingEL) {
          return {
            ok: false,
            error: `Cannot approve: employee only has ${balances.annualRemainingEL} annual EL remaining.`,
          };
        }
      } else {
        if (lv.days > LEAVE_POLICY.MAX_REGULAR_EL_PER_REQUEST) {
          return {
            ok: false,
            error: `Regular EL exceeds max ${LEAVE_POLICY.MAX_REGULAR_EL_PER_REQUEST} days.`,
          };
        }
        if (lv.days > balances.remainingEL) {
          return {
            ok: false,
            error: `Cannot approve: employee only has ${balances.remainingEL} EL accrued/remaining.`,
          };
        }
      }
    }
    if (lv.type === 'SL' && lv.days > balances.remainingSL) {
      return { ok: false, error: `Cannot approve: employee only has ${balances.remainingSL} SL remaining.` };
    }
  }

  lv.status = decision === 'APPROVED' ? 'APPROVED' : 'REJECTED';
  lv.reviewedBy =
    sessionUser.role === ROLES.SUPER_ADMIN
      ? 'Manager'
      : sessionUser.displayId || sessionUser.id;
  saveState(next);
  return { ok: true, state: next, leave: lv };
}

function canActorManageTargetRole(actorRole, targetRole) {
  if (actorRole === ROLES.SUPER_ADMIN) {
    return NORMAL_LOGIN_ROLES.includes(targetRole);
  }
  if (actorRole === ROLES.OWNER) {
    return (
      NORMAL_LOGIN_ROLES.includes(targetRole) &&
      targetRole !== ROLES.OWNER
    );
  }
  return (
    NORMAL_LOGIN_ROLES.includes(targetRole) &&
    ROLE_RANK[targetRole] < ROLE_RANK[actorRole]
  );
}

export function addUser(state, sessionUser, userInput) {
  if (!sessionUser) return { ok: false, error: 'Not authenticated.' };
  if (ROLE_RANK[sessionUser.role] < ROLE_RANK[ROLES.COORDINATOR]) {
    return { ok: false, error: 'Unauthorized role.' };
  }
  if (!hasPermission(state, sessionUser.role, 'canManageEmployees')) {
    return { ok: false, error: 'User Management is currently disabled for your role.' };
  }

  const displayId = String(userInput.id || '').trim();
  const normalizedId = displayId.toLowerCase();
  const exactPassword = String(userInput.password ?? '');
  const name = String(userInput.name || '').trim();
  const role = userInput.role || ROLES.STAFF;
  const department = String(userInput.department || 'General').trim();
  const canAssignSalary = ROLE_RANK[sessionUser.role] >= ROLE_RANK[ROLES.MANAGER];
  const monthlySalary = canAssignSalary ? Math.max(0, Number(userInput.monthlySalary || 0)) : 0;
  const shiftStart = String(userInput.shiftStart || DEFAULT_SHIFT.shiftStart).trim() || DEFAULT_SHIFT.shiftStart;
  const shiftEnd = String(userInput.shiftEnd || DEFAULT_SHIFT.shiftEnd).trim() || DEFAULT_SHIFT.shiftEnd;
  const weekOffDay = String(userInput.weekOffDay || 'None').trim() || 'None';
  const joinDate =
    normalizeDateToYmd(userInput.joinDate || '') || new Date().toISOString().slice(0, 10);
  const dob = normalizeDateToYmd(userInput.dob || '');
  const anniversaryDate = normalizeDateToYmd(userInput.anniversaryDate || '');

  if (!normalizedId || !name || !exactPassword) {
    return { ok: false, error: 'User ID, Name, and exact Password are required.' };
  }
  if (role === ROLES.SUPER_ADMIN || !canActorManageTargetRole(sessionUser.role, role)) {
    return { ok: false, error: `Your role (${sessionUser.role}) cannot create a ${role} account.` };
  }
  if (
    normalizedId === String(state.superAdminAuth?.id || '').toLowerCase() ||
    state.employees.some((e) => String(e.id).toLowerCase() === normalizedId)
  ) {
    return { ok: false, error: `User ID "${displayId}" already exists.` };
  }

  const salt = `SALT_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const next = clone(state);
  next.employees = ensureEmployeeCodes(next.employees);
  const empCode =
    String(userInput.empCode || '').trim().toUpperCase() ||
    generateNextEmpCode(next.employees);
  const created = {
    id: normalizedId,
    displayId,
    empCode,
    salt,
    passwordHash: hashPassword(exactPassword, salt),
    name,
    role,
    department,
    monthlySalary,
    shiftStart,
    shiftEnd,
    weekOffDay,
    joinDate,
    dob,
    anniversaryDate,
  };
  next.employees.push(created);
  saveState(next);
  return { ok: true, state: next, employee: sanitizeUser(created) };
}

export function editUser(state, sessionUser, originalId, updates) {
  if (!sessionUser) return { ok: false, error: 'Not authenticated.' };
  if (ROLE_RANK[sessionUser.role] < ROLE_RANK[ROLES.COORDINATOR]) {
    return { ok: false, error: 'Unauthorized role.' };
  }
  if (!hasPermission(state, sessionUser.role, 'canManageEmployees')) {
    return { ok: false, error: 'User Management is currently disabled for your role.' };
  }

  const origLower = String(originalId || '').trim().toLowerCase();
  const next = clone(state);
  const idx = next.employees.findIndex((e) => String(e.id).toLowerCase() === origLower);
  if (idx < 0) return { ok: false, error: 'User not found.' };

  const existing = next.employees[idx];
  if (!canActorManageTargetRole(sessionUser.role, existing.role)) {
    return { ok: false, error: `Your role cannot edit a ${existing.role} account.` };
  }

  const newDisplayId = String(updates.id || existing.displayId || existing.id).trim();
  const newLowerId = newDisplayId.toLowerCase();
  const newRole = updates.role || existing.role;

  if (!canActorManageTargetRole(sessionUser.role, newRole)) {
    return { ok: false, error: `Your role cannot assign ${newRole}.` };
  }
  if (newLowerId !== origLower) {
    const conflict =
      newLowerId === String(next.superAdminAuth?.id || '').toLowerCase() ||
      next.employees.some((e, i) => i !== idx && String(e.id).toLowerCase() === newLowerId);
    if (conflict) {
      return { ok: false, error: `User ID "${newDisplayId}" is already in use.` };
    }
    // Propagate ID rename across records
    next.attendance.forEach((a) => {
      if (String(a.empId).toLowerCase() === origLower) a.empId = newLowerId;
    });
    next.auditLogs.forEach((a) => {
      if (String(a.empId).toLowerCase() === origLower) a.empId = newLowerId;
    });
    next.leaves.forEach((l) => {
      if (String(l.empId).toLowerCase() === origLower) l.empId = newLowerId;
    });
  }

  existing.id = newLowerId;
  existing.displayId = newDisplayId;
  if (updates.empCode !== undefined && String(updates.empCode).trim()) {
    existing.empCode = String(updates.empCode).trim().toUpperCase();
  } else if (!existing.empCode) {
    existing.empCode = generateNextEmpCode(next.employees);
  }
  existing.name = String(updates.name || existing.name).trim();
  existing.role = newRole;
  existing.department = String(updates.department || existing.department).trim();
  if (updates.weekOffDay !== undefined) {
    existing.weekOffDay = String(updates.weekOffDay || 'None').trim() || 'None';
  }
  if (updates.joinDate !== undefined && String(updates.joinDate).trim()) {
    existing.joinDate = normalizeDateToYmd(updates.joinDate);
  }
  if (updates.dob !== undefined) {
    existing.dob = normalizeDateToYmd(updates.dob || '');
  }
  if (updates.anniversaryDate !== undefined) {
    existing.anniversaryDate = normalizeDateToYmd(updates.anniversaryDate || '');
  }
  if (updates.monthlySalary !== undefined && canEditPayrollControls(sessionUser.role, newRole)) {
    existing.monthlySalary = Math.max(0, Number(updates.monthlySalary || 0));
  }
  if (updates.shiftStart) {
    existing.shiftStart = String(updates.shiftStart).trim();
  }
  if (updates.shiftEnd) {
    existing.shiftEnd = String(updates.shiftEnd).trim();
  }
  if (updates.password !== undefined && String(updates.password) !== '') {
    const salt = `SALT_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    existing.salt = salt;
    existing.passwordHash = hashPassword(String(updates.password), salt);
  }

  saveState(next);
  return { ok: true, state: next, employee: sanitizeUser(existing) };
}

export function updateUserSalary(state, sessionUser, targetId, newSalary) {
  if (!sessionUser) return { ok: false, error: 'Not authenticated.' };
  if (ROLE_RANK[sessionUser.role] < ROLE_RANK[ROLES.MANAGER]) {
    return { ok: false, error: 'Payroll and salary editing is restricted to Manager and above roles.' };
  }
  if (
    !hasPermission(state, sessionUser.role, 'canManageEmployees') ||
    !hasPermission(state, sessionUser.role, 'showSalaryColumns')
  ) {
    return { ok: false, error: 'Salary update is disabled by visibility controls.' };
  }

  const parsedSalary = Number(newSalary);
  if (!Number.isFinite(parsedSalary) || parsedSalary < 0) {
    return { ok: false, error: 'Please enter a valid non-negative Monthly Salary.' };
  }

  const targetLower = String(targetId || '').trim().toLowerCase();
  const next = clone(state);
  const existing = next.employees.find((e) => String(e.id).toLowerCase() === targetLower);
  if (!existing) return { ok: false, error: 'User not found.' };
  if (!canActorManageTargetRole(sessionUser.role, existing.role) || !canEditPayrollControls(sessionUser.role, existing.role)) {
    return { ok: false, error: `Your role cannot update salary for ${existing.role}.` };
  }

  existing.monthlySalary = Math.round(parsedSalary);
  saveState(next);
  return { ok: true, state: next, employee: sanitizeUser(existing) };
}

export function deleteUser(state, sessionUser, targetId) {
  if (!sessionUser) return { ok: false, error: 'Not authenticated.' };
  if (ROLE_RANK[sessionUser.role] < ROLE_RANK[ROLES.COORDINATOR]) {
    return { ok: false, error: 'Unauthorized role.' };
  }
  if (!hasPermission(state, sessionUser.role, 'canManageEmployees')) {
    return { ok: false, error: 'User Management is currently disabled for your role.' };
  }

  const targetLower = String(targetId || '').trim().toLowerCase();
  const target = state.employees.find((e) => String(e.id).toLowerCase() === targetLower);
  if (!target) return { ok: false, error: 'User not found.' };
  if (!canActorManageTargetRole(sessionUser.role, target.role)) {
    return { ok: false, error: `Your role cannot delete a ${target.role} account.` };
  }
  if (targetLower === String(sessionUser.id).toLowerCase()) {
    return { ok: false, error: 'You cannot delete your own active account.' };
  }

  const next = clone(state);
  next.employees = next.employees.filter((e) => String(e.id).toLowerCase() !== targetLower);
  next.attendance = next.attendance.filter((a) => String(a.empId).toLowerCase() !== targetLower);
  next.auditLogs = next.auditLogs.filter((a) => String(a.empId).toLowerCase() !== targetLower);
  next.leaves = next.leaves.filter((l) => String(l.empId).toLowerCase() !== targetLower);
  saveState(next);
  return { ok: true, state: next };
}

export function updateGeofenceConfig(state, sessionUser, geofenceInput) {
  if (!sessionUser) return { ok: false, error: 'Not authenticated.' };
  if (sessionUser.role !== ROLES.SUPER_ADMIN) {
    return { ok: false, error: 'Marked Zone editing is restricted to Super Admin only.' };
  }

  const next = clone(state);
  const polygonPoints = Array.isArray(geofenceInput.polygonPoints)
    ? geofenceInput.polygonPoints
    : next.geofence.polygonPoints;

  const graceRaw = geofenceInput.gracePeriodMinutes ?? next.geofence?.gracePeriodMinutes ?? DEFAULT_SHIFT.gracePeriodMinutes;
  const holidaysRaw = geofenceInput.holidays !== undefined ? geofenceInput.holidays : next.geofence?.holidays;
  const parsedHolidays = parseHolidayDates(holidaysRaw);
  const existingLabels = (next.geofence?.holidayLabels && typeof next.geofence.holidayLabels === 'object') ? next.geofence.holidayLabels : {};
  const inputLabels = (geofenceInput.holidayLabels && typeof geofenceInput.holidayLabels === 'object') ? geofenceInput.holidayLabels : {};
  const nextLabels = { ...buildDefaultHolidayLabelsMap(), ...existingLabels, ...inputLabels };
  const prunedLabels = {};
  for (const hDate of parsedHolidays) {
    if (nextLabels[hDate]) prunedLabels[hDate] = nextLabels[hDate];
  }

  next.geofence = {
    officeName: String(geofenceInput.officeName || next.geofence.officeName),
    officeAddress: String(geofenceInput.officeAddress || next.geofence.officeAddress),
    officeLat: Number(geofenceInput.officeLat),
    officeLng: Number(geofenceInput.officeLng),
    allowedRadiusMeters: Math.max(15, Number(geofenceInput.allowedRadiusMeters || 60)),
    maxAccuracyMeters: Math.max(10, Number(geofenceInput.maxAccuracyMeters || 100)),
    maxTravelSpeedKmh: Math.max(20, Number(geofenceInput.maxTravelSpeedKmh || 120)),
    maxTimestampAgeMs: Math.max(10000, Number(geofenceInput.maxTimestampAgeMs || 120000)),
    gracePeriodMinutes: Math.max(0, Math.min(180, Number.isFinite(Number(graceRaw)) ? Number(graceRaw) : 15)),
    holidays: parsedHolidays,
    holidayLabels: prunedLabels,
    polygonPoints,
  };
  saveState(next);
  return { ok: true, state: next };
}

export function canActorManageHolidays(state, sessionUser) {
  if (!sessionUser) return false;
  if (sessionUser.role === ROLES.SUPER_ADMIN) return true;
  if (sessionUser.role === ROLES.OWNER) {
    return (
      hasPermission(state, ROLES.OWNER, 'canEditGeofence') ||
      hasPermission(state, ROLES.OWNER, 'canManageEmployees') ||
      hasPermission(state, ROLES.OWNER, 'canManageUnlockedVisibility')
    );
  }
  if ((ROLE_RANK[sessionUser.role] || 0) >= ROLE_RANK[ROLES.MANAGER]) {
    return hasPermission(state, sessionUser.role, 'canManageEmployees');
  }
  return false;
}

export function updateHolidaysConfig(state, sessionUser, holidaysInput, holidayLabelsInput = null) {
  if (!sessionUser) return { ok: false, error: 'Not authenticated.' };
  if (!canActorManageHolidays(state, sessionUser)) {
    return { ok: false, error: 'Holiday management is restricted to authorized Manager / Owner / Admin roles.' };
  }
  const next = clone(state);
  const parsedHolidays = parseHolidayDates(holidaysInput);
  const existingLabels =
    next.geofence?.holidayLabels && typeof next.geofence.holidayLabels === 'object'
      ? next.geofence.holidayLabels
      : {};
  const nextLabels = {
    ...buildDefaultHolidayLabelsMap(),
    ...existingLabels,
    ...(holidayLabelsInput && typeof holidayLabelsInput === 'object' ? holidayLabelsInput : {}),
  };
  const prunedLabels = {};
  for (const hDate of parsedHolidays) {
    if (nextLabels[hDate]) prunedLabels[hDate] = String(nextLabels[hDate]).trim();
  }
  next.geofence = {
    ...DEFAULT_GEOFENCE_CONFIG,
    ...(next.geofence || {}),
    holidays: parsedHolidays,
    holidayLabels: prunedLabels,
  };
  saveState(next);
  return { ok: true, state: next };
}

export function updateSuperAdminCredentials(state, sessionUser, newId, newPassword) {
  if (!sessionUser || sessionUser.role !== ROLES.SUPER_ADMIN) {
    return { ok: false, error: 'Restricted: Only Super Admin can update Super Admin credentials.' };
  }
  const cleanDisplay = String(newId || '').trim();
  const cleanLower = cleanDisplay.toLowerCase();
  if (!cleanLower) {
    return { ok: false, error: 'Super Admin ID cannot be empty.' };
  }
  const next = clone(state);
  next.superAdminAuth.id = cleanLower;
  next.superAdminAuth.displayId = cleanDisplay;
  if (newPassword !== undefined && String(newPassword) !== '') {
    const salt = `SADM_${Date.now()}`;
    next.superAdminAuth.salt = salt;
    next.superAdminAuth.passwordHash = hashPassword(String(newPassword), salt);
  }
  saveState(next);
  return { ok: true, state: next, user: sanitizeUser(next.superAdminAuth) };
}

export function changeOwnPassword(state, sessionUser, currentPassword, newPassword, options = {}) {
  if (!sessionUser) return { ok: false, error: 'Not authenticated.' };
  const curPw = String(currentPassword ?? '');
  const nextPw = String(newPassword ?? '');
  if (!curPw || !nextPw) {
    return { ok: false, error: 'Current password and new password are required.' };
  }
  if (nextPw.length < 6) {
    return { ok: false, error: 'New password must be at least 6 characters.' };
  }

  const next = clone(state);
  const skipLocalVerify = Boolean(options?.skipLocalVerify);

  if (sessionUser.role === ROLES.SUPER_ADMIN) {
    if (!skipLocalVerify && !verifyPasswordHash(curPw, next.superAdminAuth?.passwordHash)) {
      return { ok: false, error: 'Current password is incorrect.' };
    }
    const salt = `SADM_${Date.now()}`;
    next.superAdminAuth.salt = salt;
    next.superAdminAuth.passwordHash = hashPassword(nextPw, salt);
    saveState(next);
    return { ok: true, state: next };
  }

  const empLower = String(sessionUser.id || '').trim().toLowerCase();
  const emp = next.employees.find((e) => String(e.id || '').trim().toLowerCase() === empLower);
  if (!emp) {
    if (!skipLocalVerify) return { ok: false, error: 'User record not found.' };
    saveState(next);
    return { ok: true, state: next };
  }
  if (!skipLocalVerify && emp.passwordHash && !verifyPasswordHash(curPw, emp.passwordHash)) {
    return { ok: false, error: 'Current password is incorrect.' };
  }
  const salt = `SALT_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  emp.salt = salt;
  emp.passwordHash = hashPassword(nextPw, salt);
  saveState(next);
  return { ok: true, state: next };
}

export function updateBackendSettings(state, sessionUser, mode, appsScriptUrl) {
  if (!sessionUser || sessionUser.role !== ROLES.SUPER_ADMIN) {
    return { ok: false, error: 'Restricted: Only Super Admin can change backend mode.' };
  }
  const next = clone(state);
  next.mode = mode === 'live' ? 'live' : 'demo';
  next.appsScriptUrl = String(appsScriptUrl || '').trim();
  saveState(next);
  return { ok: true, state: next };
}

export function resolveEffectiveMode(state) {
  return state?.mode === 'live' && String(state?.appsScriptUrl || '').trim() ? 'live' : 'demo';
}

export async function callAppsScript(appsScriptUrl, action, payload = {}) {
  const url = String(appsScriptUrl || '').trim();
  if (!url) {
    return { ok: false, fallbackToDemo: true, error: 'Google Apps Script URL is not configured.' };
  }
  try {
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, ...payload }),
    });
    if (!res.ok) {
      return { ok: false, fallbackToDemo: true, error: `Apps Script HTTP ${res.status}` };
    }
    const data = await res.json();
    if (!data || typeof data !== 'object') {
      return { ok: false, fallbackToDemo: true, error: 'Invalid JSON response from Apps Script.' };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      fallbackToDemo: true,
      error: err?.message || 'Network error reaching Apps Script.',
    };
  }
}

export function applyLiveDashboardSnapshot(state, snapshot) {
  if (!snapshot || !snapshot.ok) return state;
  const next = clone(state);
  if (snapshot.visibility) {
    next.visibility = mergeMatrixDefaults(DEFAULT_VISIBILITY_CONFIG, snapshot.visibility);
  }
  if (snapshot.visibilityLocks) {
    next.visibilityLocks = mergeMatrixDefaults(DEFAULT_VISIBILITY_LOCKS, snapshot.visibilityLocks);
  }
  if (snapshot.geofence) {
    next.geofence = {
      ...DEFAULT_GEOFENCE_CONFIG,
      ...snapshot.geofence,
      gracePeriodMinutes: Number(snapshot.geofence.gracePeriodMinutes ?? DEFAULT_SHIFT.gracePeriodMinutes ?? 15),
      holidays:
        snapshot.geofence.holidays !== undefined
          ? parseHolidayDates(snapshot.geofence.holidays)
          : DEFAULT_GEOFENCE_CONFIG.holidays,
      holidayLabels:
        snapshot.geofence.holidayLabels && typeof snapshot.geofence.holidayLabels === 'object'
          ? snapshot.geofence.holidayLabels
          : DEFAULT_GEOFENCE_CONFIG.holidayLabels,
    };
  }
  if (Array.isArray(snapshot.employees)) {
    const existingById = new Map(
      (state.employees || []).map((e) => [String(e.id || '').trim().toLowerCase(), e])
    );
    const mergedById = new Map();
    for (const rawEmp of snapshot.employees) {
      if (!rawEmp) continue;
      const rawId = String(rawEmp.id || rawEmp.displayId || '').trim();
      const normId = rawId.toLowerCase();
      if (!normId) continue;
      const prev = existingById.get(normId);
      const roleTrimmed = String(rawEmp.role || prev?.role || 'Staff').trim();
      mergedById.set(normId, {
        ...rawEmp,
        id: normId,
        displayId: String(rawEmp.displayId || rawId || normId).trim(),
        empCode: String(rawEmp.empCode || prev?.empCode || '').trim().toUpperCase(),
        name: String(rawEmp.name || prev?.name || normId).trim(),
        role: roleTrimmed,
        department: String(rawEmp.department || prev?.department || 'General').trim(),
        monthlySalary: Number(rawEmp.monthlySalary ?? prev?.monthlySalary ?? 0),
        shiftStart: String(rawEmp.shiftStart || prev?.shiftStart || DEFAULT_SHIFT.shiftStart).trim(),
        shiftEnd: String(rawEmp.shiftEnd || prev?.shiftEnd || DEFAULT_SHIFT.shiftEnd).trim(),
        weekOffDay: String(rawEmp.weekOffDay || prev?.weekOffDay || 'None').trim() || 'None',
        joinDate: normalizeDateToYmd(
          rawEmp.joinDate !== undefined ? rawEmp.joinDate : prev?.joinDate || ''
        ),
        dob: normalizeDateToYmd(rawEmp.dob !== undefined ? rawEmp.dob : prev?.dob || ''),
        anniversaryDate: normalizeDateToYmd(
          rawEmp.anniversaryDate !== undefined ? rawEmp.anniversaryDate : prev?.anniversaryDate || ''
        ),
        ...(prev?.passwordHash ? { passwordHash: prev.passwordHash, salt: prev.salt } : {}),
      });
    }
    next.employees = ensureEmployeeCodes([...mergedById.values()]);
  }
  if (Array.isArray(snapshot.attendance)) {
    next.attendance = snapshot.attendance;
  }
  if (Array.isArray(snapshot.auditLogs)) {
    next.auditLogs = snapshot.auditLogs;
  }
  if (Array.isArray(snapshot.leaves)) {
    next.leaves = snapshot.leaves;
  }
  if (Array.isArray(snapshot.attendanceRequests)) {
    next.attendanceRequests = snapshot.attendanceRequests;
  }
  saveState(next);
  return next;
}

export function submitAttendanceRequest(state, sessionUser, reqInput) {
  if (!sessionUser) return { ok: false, error: 'Not authenticated.' };
  if (sessionUser.role === ROLES.OWNER || sessionUser.role === ROLES.SUPER_ADMIN) {
    return { ok: false, error: 'Self-attendance regularization is disabled for Owner and Super Admin.' };
  }
  const reqType = ['MISSED_CHECK_IN', 'MISSED_CHECK_OUT', 'TIMING_ADJUSTMENT', 'WEEK_OFF'].includes(reqInput?.reqType)
    ? reqInput.reqType
    : 'MISSED_CHECK_IN';
  const date = normalizeDateToYmd(reqInput?.date);
  const checkIn = String(reqInput?.checkIn || '').trim();
  const checkOut = String(reqInput?.checkOut || '').trim();
  const desiredStatus = reqInput?.desiredStatus === 'HALF_DAY' ? 'HALF_DAY' : 'PRESENT';
  const reason = String(reqInput?.reason || '').trim();

  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { ok: false, error: 'Please select a valid date.' };
  }
  if (reqType === 'MISSED_CHECK_IN' && !checkIn) {
    return { ok: false, error: 'Please enter manual Check-In time.' };
  }
  if (reqType === 'MISSED_CHECK_OUT' && !checkOut) {
    return { ok: false, error: 'Please enter manual Check-Out time.' };
  }
  if (!reason) {
    return { ok: false, error: 'Please enter a reason for this request.' };
  }

  const next = clone(state);
  const empLower = String(sessionUser.id).toLowerCase();
  const emp = (next.employees || []).find((e) => String(e.id).toLowerCase() === empLower);

  const duplicateErr = findDuplicateOrConflictingAttendanceRequest(next, empLower, date, reqType);
  if (duplicateErr) {
    return { ok: false, error: duplicateErr };
  }

  if (reqType === 'WEEK_OFF') {
    const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const dayName = weekdayNames[new Date(`${date}T00:00:00`).getDay()];
    const existingRec = (next.attendance || []).find(
      (a) => String(a.empId).toLowerCase() === empLower && normalizeDateToYmd(a.date) === date
    );
    if (emp?.weekOffDay && emp.weekOffDay !== 'None' && emp.weekOffDay === dayName && !existingRec) {
      const woEntry = {
        id: `ATT-${empLower}-${Date.now()}`,
        empId: empLower,
        date,
        checkIn: '',
        checkOut: '',
        status: 'WEEK_OFF',
        offUnits: 0,
        durationUnits: 0,
        antiSpoofStatus: 'VERIFIED',
        antiSpoofNotes: `Scheduled Week Off (${dayName}): ${reason}`,
        timestamp: Date.now(),
      };
      next.attendance.unshift(woEntry);
      saveState(next);
      return { ok: true, state: next, directWeekOff: true, record: woEntry };
    }
  }

  if (!Array.isArray(next.attendanceRequests)) next.attendanceRequests = [];
  const req = {
    id: `ARQ-${empLower}-${Date.now()}`,
    empId: empLower,
    reqType,
    date,
    checkIn,
    checkOut,
    desiredStatus,
    reason,
    status: 'PENDING',
    reviewedBy: null,
    createdAt: new Date().toISOString().slice(0, 10),
  };
  next.attendanceRequests.unshift(req);
  saveState(next);
  return { ok: true, state: next, request: req };
}

export function reviewAttendanceRequest(state, actor, reqId, decision) {
  if (!actor || !hasPermission(state, actor.role, 'canApproveLeaves')) {
    return { ok: false, error: 'Approval is not permitted for your role.' };
  }
  const next = clone(state);
  if (!Array.isArray(next.attendanceRequests)) next.attendanceRequests = [];
  const req = next.attendanceRequests.find((r) => r.id === reqId);
  if (!req) return { ok: false, error: 'Attendance request not found.' };

  const requester = next.employees.find(
    (e) => String(e.id).toLowerCase() === String(req.empId).toLowerCase()
  );
  const gate = canActorReviewLeave(actor, requester || { id: req.empId, role: ROLES.STAFF });
  if (!gate.allowed) {
    return { ok: false, error: gate.reason };
  }

  const finalDecision = decision === 'APPROVED' ? 'APPROVED' : 'REJECTED';
  req.status = finalDecision;
  req.reviewedBy =
    actor.role === ROLES.SUPER_ADMIN
      ? 'Manager'
      : actor.displayId || actor.id;

  if (finalDecision === 'APPROVED') {
    const empLower = String(req.empId).toLowerCase();
    const attIdx = next.attendance.findIndex(
      (a) => String(a.empId).toLowerCase() === empLower && normalizeDateToYmd(a.date) === req.date
    );
    const existing = attIdx >= 0 ? next.attendance[attIdx] : null;
    const merged = existing
      ? { ...existing, date: req.date }
      : {
          id: `ATT-${empLower}-${Date.now()}`,
          empId: empLower,
          date: req.date,
          checkIn: '',
          checkOut: '',
          status: 'PRESENT',
          offUnits: 0,
          durationUnits: 1,
          antiSpoofStatus: 'VERIFIED',
          antiSpoofNotes: '',
          timestamp: Date.now(),
        };

    if (req.checkIn) merged.checkIn = req.checkIn;
    if (req.checkOut) merged.checkOut = req.checkOut;

    if (req.reqType === 'WEEK_OFF') {
      merged.checkIn = '';
      merged.checkOut = '';
      merged.status = 'WEEK_OFF';
      merged.manualOverrideStatus = 'WEEK_OFF';
      merged.offUnits = 0;
      merged.durationUnits = 0;
      merged.antiSpoofNotes = `Approved Week Off (${req.reason})`;
    } else if (req.reqType === 'TIMING_ADJUSTMENT') {
      merged.approvedTimingAdjustment = true;
      merged.manualOverrideStatus = req.desiredStatus === 'HALF_DAY' ? 'HALF_DAY' : 'PRESENT';
      merged.status = merged.manualOverrideStatus;
      merged.antiSpoofNotes = `Approved timing adjustment (${req.reason})`;
    } else {
      merged.status = 'PRESENT';
      const graceMinutes = Number(next.geofence?.gracePeriodMinutes ?? DEFAULT_SHIFT.gracePeriodMinutes ?? 15);
      const monthPrefix = req.date.slice(0, 7);
      const priorForGrace = (next.attendance || []).filter(
        (a) =>
          String(a.empId).toLowerCase() === empLower &&
          normalizeDateToYmd(a.date).startsWith(monthPrefix) &&
          normalizeDateToYmd(a.date) !== req.date
      );
      const graceUsedBefore = buildMonthlyGraceMap(requester, priorForGrace, graceMinutes).usedByMonth[monthPrefix] || 0;
      const evalStatus = evaluateShiftAttendanceStatus(requester, merged, null, '', {
        graceMinutes,
        graceUsedBefore,
      });
      merged.status = evalStatus;
      merged.antiSpoofNotes = `Approved ${req.reqType} (${req.reason})`;
    }
    if (req.reqType !== 'WEEK_OFF') {
      merged.offUnits = merged.status === 'HALF_DAY' ? 0.5 : merged.status === 'LEAVE_OFF' ? 1 : 0;
      merged.durationUnits = merged.status === 'HALF_DAY' ? 0.5 : merged.status === 'PRESENT' ? 1 : 0;
      const graceMinutes = Number(next.geofence?.gracePeriodMinutes ?? DEFAULT_SHIFT.gracePeriodMinutes ?? 15);
      const monthPrefix = req.date.slice(0, 7);
      const priorForGrace = (next.attendance || []).filter(
        (a) =>
          String(a.empId).toLowerCase() === empLower &&
          normalizeDateToYmd(a.date).startsWith(monthPrefix) &&
          normalizeDateToYmd(a.date) !== req.date
      );
      const graceUsedBefore = buildMonthlyGraceMap(requester, priorForGrace, graceMinutes).usedByMonth[monthPrefix] || 0;
      const lateInfo = evaluateShiftLateInfo(requester, merged, graceMinutes, { graceUsedBefore });
      merged.isLate = lateInfo.isLate;
      merged.lateMinutes = lateInfo.lateMinutes;
      const workedOnWeekOff =
        (merged.status === 'PRESENT' || merged.status === 'HALF_DAY') &&
        (isScheduledWeekOffDate(requester, req.date) || isHolidayDate(req.date, next.geofence?.holidays));
      merged.workedOnWeekOff = workedOnWeekOff;
      merged.compOffEarned = workedOnWeekOff ? (merged.status === 'HALF_DAY' ? 0.5 : 1) : 0;
    }

    if (attIdx >= 0) next.attendance[attIdx] = merged;
    else next.attendance.unshift(merged);
  }

  saveState(next);
  return { ok: true, state: next, request: req };
}

export function overrideAttendanceStatus(state, actor, overrideInput) {
  if (!actor) return { ok: false, error: 'Not authenticated.' };
  const actorRank = ROLE_RANK[actor.role] || 0;
  const canOverride =
    actorRank >= ROLE_RANK[ROLES.COORDINATOR] &&
    (actor.role === ROLES.SUPER_ADMIN ||
      actor.role === ROLES.OWNER ||
      hasPermission(state, actor.role, 'canApproveLeaves') ||
      hasPermission(state, actor.role, 'canManageEmployees'));
  if (!canOverride) {
    return { ok: false, error: 'Manual status update is restricted to Coordinator and above roles.' };
  }

  const empIdRaw = String(overrideInput?.empId || '').trim();
  const empLower = empIdRaw.toLowerCase();
  const dateYmd = normalizeDateToYmd(overrideInput?.date || '');
  const statusMap = {
    P: 'PRESENT',
    PRESENT: 'PRESENT',
    HD: 'HALF_DAY',
    HALF_DAY: 'HALF_DAY',
    L: 'LEAVE_OFF',
    LEAVE_OFF: 'LEAVE_OFF',
    WO: 'WEEK_OFF',
    WEEK_OFF: 'WEEK_OFF',
  };
  const nextStatus = statusMap[String(overrideInput?.status || '').trim().toUpperCase()];
  const reason = String(overrideInput?.reason || '').trim();

  if (!empLower) return { ok: false, error: 'Please select an employee.' };
  if (!dateYmd || !/^\d{4}-\d{2}-\d{2}$/.test(dateYmd)) {
    return { ok: false, error: 'Please select a valid date (YYYY-MM-DD).' };
  }
  if (!nextStatus) {
    return { ok: false, error: 'Invalid status selected. Choose P, HD, L, or WO.' };
  }
  if (!reason) {
    return { ok: false, error: 'Please enter a reason for manual status update.' };
  }

  const next = clone(state);
  const targetEmp = (next.employees || []).find((e) => String(e.id).toLowerCase() === empLower);
  if (!targetEmp) return { ok: false, error: 'Employee not found.' };

  if (!Array.isArray(next.attendance)) next.attendance = [];
  if (!Array.isArray(next.auditLogs)) next.auditLogs = [];

  const attIdx = next.attendance.findIndex(
    (a) => String(a.empId).toLowerCase() === empLower && normalizeDateToYmd(a.date) === dateYmd
  );
  const existing = attIdx >= 0 ? next.attendance[attIdx] : null;
  const prevStatus = existing ? existing.manualOverrideStatus || existing.status || 'NONE' : 'NONE';
  const nowMs = Date.now();
  const actorLabel =
    actor.role === ROLES.SUPER_ADMIN ? 'Manager' : actor.displayId || actor.name || actor.id;
  const shortCodeMap = {
    PRESENT: 'P',
    HALF_DAY: 'HD',
    LEAVE_OFF: 'L',
    WEEK_OFF: 'WO',
  };
  const offUnits = nextStatus === 'HALF_DAY' ? 0.5 : nextStatus === 'LEAVE_OFF' ? 1 : 0;
  const durationUnits = nextStatus === 'HALF_DAY' ? 0.5 : nextStatus === 'PRESENT' ? 1 : 0;
  const workedOnWeekOff =
    (nextStatus === 'PRESENT' || nextStatus === 'HALF_DAY') &&
    (isScheduledWeekOffDate(targetEmp, dateYmd) || isHolidayDate(dateYmd, next.geofence?.holidays));

  const updatedRec = {
    ...(existing || {
      id: `ATT-${empLower}-${nowMs}`,
      empId: empLower,
      date: dateYmd,
      checkIn: null,
      checkOut: null,
      lat: null,
      lng: null,
      accuracy: null,
      distanceMeters: 0,
      insidePolygon: true,
    }),
    empId: empLower,
    date: dateYmd,
    status: nextStatus,
    manualOverrideStatus: nextStatus,
    offUnits,
    durationUnits,
    isLate: false,
    lateMinutes: 0,
    workedOnWeekOff,
    compOffEarned: workedOnWeekOff ? (nextStatus === 'HALF_DAY' ? 0.5 : 1) : 0,
    overrideReason: reason,
    overriddenBy: actorLabel,
    overriddenAt: nowMs,
    antiSpoofStatus: 'VERIFIED',
    antiSpoofNotes: `Manual override (${shortCodeMap[nextStatus]}) by ${actorLabel}: ${reason}`,
    timestamp: nowMs,
  };

  if (nextStatus === 'LEAVE_OFF' || nextStatus === 'WEEK_OFF') {
    updatedRec.checkIn = null;
    updatedRec.checkOut = null;
  }

  if (attIdx >= 0) next.attendance[attIdx] = updatedRec;
  else next.attendance.unshift(updatedRec);

  const auditEntry = {
    id: `AUD-OVR-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
    empId: empLower,
    date: dateYmd,
    actionType: 'MANUAL_OVERRIDE',
    lat: null,
    lng: null,
    accuracy: null,
    distanceMeters: null,
    insidePolygon: null,
    antiSpoofStatus: 'MANUAL_OVERRIDE',
    reasons: [`Status changed ${prevStatus} -> ${nextStatus} (${shortCodeMap[nextStatus]}) by ${actorLabel}: ${reason}`],
    actorId: actorLabel,
    previousStatus: prevStatus,
    newStatus: nextStatus,
    reason,
    timestamp: nowMs,
  };
  next.auditLogs.unshift(auditEntry);

  saveState(next);
  return { ok: true, state: next, record: updatedRec, auditEntry };
}

export function submitDemoRoomChecklist(state, sessionUser, entryInput = {}) {
  if (!sessionUser) return { ok: false, error: 'Not authenticated.' };
  const accessMode = getChecklistAccessMode(sessionUser);
  if (accessMode !== 'submit') {
    return {
      ok: false,
      error: 'Restricted: Only Therapist, Nurse, and Housekeeping staff can fill room checklists.',
    };
  }
  const allowedTracks = getAllowedChecklistTracksForUser(sessionUser);
  const rawTrack = String(entryInput.track || '').trim().toUpperCase();
  const track =
    rawTrack === 'NURSE' || rawTrack === 'HOUSEKEEPING' || rawTrack === 'THERAPIST'
      ? rawTrack
      : allowedTracks[0] || 'THERAPIST';
  if (!allowedTracks.includes(track)) {
    return {
      ok: false,
      error: `Restricted: Your role/department (${sessionUser.department || sessionUser.role}) cannot submit ${track} checklists.`,
    };
  }
  const roomName = String(entryInput.roomName || '').trim() || 'Treatment Room 1';
  const date = normalizeDateToYmd(entryInput.date || '') || new Date().toISOString().slice(0, 10);
  const checkedItems = Array.isArray(entryInput.checkedItems)
    ? entryInput.checkedItems.map((s) => String(s || '').trim()).filter(Boolean)
    : [];
  if (checkedItems.length === 0) {
    return { ok: false, error: 'Please check at least 1 Room Checklist item (DEMO).' };
  }
  const notes = String(entryInput.notes || '').trim();
  const attachments = Array.isArray(entryInput.attachments)
    ? entryInput.attachments
        .filter((a) => a && a.name)
        .map((a) => ({
          id: String(a.id || `CHK-${Date.now()}`),
          name: String(a.name).trim(),
          sizeLabel: String(a.sizeLabel || ''),
          ext: String(a.ext || ''),
        }))
    : [];
  const next = clone(state);
  if (!Array.isArray(next.roomChecklists)) next.roomChecklists = [];
  const nowMs = Date.now();
  const record = {
    id: `CHK-DEMO-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
    empId: String(sessionUser.id || '').toLowerCase(),
    empCode: getEmployeeDisplayCode(sessionUser, next.employees || []),
    empName: String(sessionUser.name || sessionUser.id || 'Staff'),
    role: String(sessionUser.role || 'Staff'),
    department: String(sessionUser.department || ''),
    track,
    roomName,
    date,
    submittedTime: new Date(nowMs).toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }),
    checkedItems,
    notes,
    attachments,
    status: 'DEMO_RECORDED',
    timestamp: nowMs,
  };
  next.roomChecklists.unshift(record);
  if (next.roomChecklists.length > 60) next.roomChecklists = next.roomChecklists.slice(0, 60);
  saveState(next);
  return { ok: true, state: next, checklist: record };
}

// Keep backward-compatible aliases for any callers
export const addEmployee = addUser;
export const deleteEmployee = deleteUser;
