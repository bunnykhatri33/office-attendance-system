import {
  ROLES,
  LEAVE_POLICY,
  DEFAULT_SHIFT,
  DEFAULT_NATIONAL_HOLIDAY_SPECS,
} from './config.js?v=42';

const SALARY_ROLE_RANK = {
  [ROLES.STAFF]: 1,
  [ROLES.COORDINATOR]: 2,
  [ROLES.MANAGER]: 3,
  [ROLES.SENIOR_MANAGER]: 4,
  [ROLES.OWNER]: 5,
  [ROLES.SUPER_ADMIN]: 6,
};

export function canActorViewTargetSalary(actorUser, targetUser, hasShowSalaryPerm = false) {
  if (!actorUser || !targetUser) return false;
  const actorRole = String(actorUser.role || '').trim();
  const targetRole = String(targetUser.role || '').trim();
  const actorId = String(actorUser.id || '').trim().toLowerCase();
  const targetId = String(targetUser.id || targetUser.rawId || '').trim().toLowerCase();
  const isSelf = Boolean(actorId && targetId && actorId === targetId);

  if (actorRole === ROLES.SUPER_ADMIN) {
    return targetRole !== ROLES.SUPER_ADMIN || isSelf;
  }
  if (actorRole === ROLES.STAFF) {
    return isSelf;
  }
  if (!hasShowSalaryPerm) {
    return isSelf;
  }
  if (actorRole === ROLES.OWNER) {
    return targetRole !== ROLES.SUPER_ADMIN;
  }
  const actorRank = SALARY_ROLE_RANK[actorRole] || 0;
  const targetRank = SALARY_ROLE_RANK[targetRole] || 0;
  return isSelf || targetRank < actorRank;
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function formatEmpCode(num) {
  const n = Math.max(1, Math.floor(Number(num) || 1));
  return `EMP${String(n).padStart(3, '0')}`;
}

export function generateNextEmpCode(employees = []) {
  let maxNum = 0;
  const used = new Set();
  for (const emp of employees || []) {
    const code = String(emp?.empCode || '').trim().toUpperCase();
    if (!code) continue;
    used.add(code);
    const m = code.match(/^EMP(\d+)$/);
    if (m) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val > maxNum) maxNum = val;
    }
  }
  let candidate = maxNum + 1;
  while (used.has(formatEmpCode(candidate))) {
    candidate += 1;
  }
  return formatEmpCode(candidate);
}

export function ensureEmployeeCodes(employees = []) {
  const list = Array.isArray(employees) ? employees : [];
  const used = new Set();
  let maxNum = 0;
  for (const emp of list) {
    const code = String(emp?.empCode || '').trim().toUpperCase();
    if (code) {
      used.add(code);
      const m = code.match(/^EMP(\d+)$/);
      if (m) {
        const val = Number(m[1]);
        if (Number.isFinite(val) && val > maxNum) maxNum = val;
      }
    }
  }
  return list.map((emp) => {
    const existing = String(emp?.empCode || '').trim().toUpperCase();
    if (existing) {
      return { ...emp, empCode: existing };
    }
    maxNum += 1;
    while (used.has(formatEmpCode(maxNum))) {
      maxNum += 1;
    }
    const assigned = formatEmpCode(maxNum);
    used.add(assigned);
    return { ...emp, empCode: assigned };
  });
}

export function getEmployeeDisplayCode(emp, allEmployees = []) {
  if (!emp) return '';
  if (emp.role === 'Super Admin') return emp.displayId || emp.id || 'Admin';
  const direct = String(emp.empCode || '').trim().toUpperCase();
  if (direct) return direct;
  if (Array.isArray(allEmployees) && allEmployees.length > 0) {
    const normId = String(emp.id || emp.displayId || '').trim().toLowerCase();
    const assignedList = ensureEmployeeCodes(allEmployees);
    const match = assignedList.find(
      (e) => String(e.id || '').trim().toLowerCase() === normId
    );
    if (match?.empCode) return match.empCode;
  }
  return String(emp.displayId || emp.id || '').trim();
}

export function normalizeDateToYmd(val) {
  if (!val) return '';
  const s = String(val).trim();
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  const slashMatch = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (slashMatch) {
    const a = Number(slashMatch[1]);
    const b = Number(slashMatch[2]);
    const yyyy = slashMatch[3];
    // Prefer DD/MM/YYYY unless second part > 12 (MM/DD/YYYY)
    const [dd, mm] = b > 12 && a <= 12 ? [b, a] : [a, b];
    return `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  }
  return s.slice(0, 10);
}

export function parseTimeToMinutes(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const parts = hhmm.trim().split(':');
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function calculateShiftHours(shiftStart = DEFAULT_SHIFT.shiftStart, shiftEnd = DEFAULT_SHIFT.shiftEnd) {
  const startMin = parseTimeToMinutes(shiftStart || DEFAULT_SHIFT.shiftStart);
  const endMin = parseTimeToMinutes(shiftEnd || DEFAULT_SHIFT.shiftEnd);
  if (startMin === null || endMin === null) return 9;
  let diff = endMin - startMin;
  if (diff <= 0) diff += 24 * 60;
  return round2(diff / 60);
}

export function calculateWorkedHours(checkIn, checkOut) {
  const inMin = parseTimeToMinutes(checkIn);
  const outMin = parseTimeToMinutes(checkOut);
  if (inMin === null || outMin === null) return 0;
  let diff = outMin - inMin;
  if (diff < 0) diff += 24 * 60;
  return round2(diff / 60);
}

export function formatCompactAmPm(hhmm) {
  const mins = parseTimeToMinutes(hhmm);
  if (mins === null) return '-';
  const h24 = Math.floor(mins / 60);
  const mm = mins % 60;
  const suffix = h24 >= 12 ? 'pm' : 'am';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return mm === 0 ? `${h12}${suffix}` : `${h12}:${String(mm).padStart(2, '0')}${suffix}`;
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function parseHolidayDates(holidaysInput = []) {
  const rawList = Array.isArray(holidaysInput)
    ? holidaysInput
    : String(holidaysInput || '').split(/[\s,;]+/);
  const seen = new Set();
  for (const item of rawList) {
    const ymd = normalizeDateToYmd(item);
    if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
      seen.add(ymd);
    }
  }
  return [...seen].sort();
}

export function isHolidayDate(dateStr, holidaysInput = []) {
  const ymd = normalizeDateToYmd(dateStr);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  return parseHolidayDates(holidaysInput).includes(ymd);
}

export function getHolidayLabel(dateStr, customLabels = {}) {
  const ymd = normalizeDateToYmd(dateStr);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return 'National Holiday';
  if (customLabels && typeof customLabels === 'object' && customLabels[ymd]) {
    return String(customLabels[ymd]).trim() || 'National Holiday';
  }
  const mmdd = ymd.slice(5, 10);
  const std = (DEFAULT_NATIONAL_HOLIDAY_SPECS || []).find((h) => h.mmdd === mmdd);
  return std ? std.name : 'National Holiday';
}

export function getFixedOccasionTargetDateForYear(occasionDateStr, year) {
  const norm = normalizeDateToYmd(occasionDateStr);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(norm)) return '';
  const y = Number(year);
  if (!Number.isFinite(y) || y < 1900) return '';
  let [, mStr, dStr] = norm.split('-');
  if (mStr === '02' && dStr === '29') {
    const isLeap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    if (!isLeap) dStr = '28';
  }
  return `${y}-${mStr}-${dStr}`;
}

export function isOccasionOnDate(occasionDateStr, dateStr, joinDateStr = '') {
  const occYmd = normalizeDateToYmd(occasionDateStr);
  const targetYmd = normalizeDateToYmd(dateStr);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(occYmd) || !/^\d{4}-\d{2}-\d{2}$/.test(targetYmd)) {
    return false;
  }
  const joinYmd = normalizeDateToYmd(joinDateStr);
  if (/^\d{4}-\d{2}-\d{2}$/.test(joinYmd) && targetYmd < joinYmd) {
    return false;
  }
  const targetYear = Number(targetYmd.slice(0, 4));
  return getFixedOccasionTargetDateForYear(occYmd, targetYear) === targetYmd;
}

export function isBirthdayOnDate(emp, dateStr) {
  return isOccasionOnDate(emp?.dob, dateStr, emp?.joinDate);
}

export function isAnniversaryOnDate(emp, dateStr) {
  return isOccasionOnDate(emp?.anniversaryDate, dateStr, emp?.joinDate);
}

export function validateFixedOccasionLeave(
  employee,
  type,
  startDate,
  endDate,
  days,
  durationMode = 'FULL',
  existingLeaves = []
) {
  if (type !== 'BL' && type !== 'AL') return null;
  const startYmd = normalizeDateToYmd(startDate);
  const endYmd = normalizeDateToYmd(endDate || startDate);
  if (durationMode === 'HALF' || Number(days) !== 1 || !startYmd || startYmd !== endYmd) {
    return `${type === 'BL' ? 'Birthday' : 'Anniversary'} Leave is strictly 1 fixed full day (cannot be half-day, split, or multi-day).`;
  }
  const occRaw = type === 'BL' ? employee?.dob : employee?.anniversaryDate;
  const occLabel = type === 'BL' ? 'Date of Birth (DOB)' : 'Anniversary Date';
  const occNorm = normalizeDateToYmd(occRaw);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(occNorm)) {
    return `${occLabel} is not set on your profile. Please ask your Manager/Admin to update it first.`;
  }
  const targetYear = Number(startYmd.slice(0, 4));
  const fixedDateInYear = getFixedOccasionTargetDateForYear(occNorm, targetYear);
  if (startYmd !== fixedDateInYear) {
    return `${type === 'BL' ? 'Birthday' : 'Anniversary'} Leave is fixed strictly to ${fixedDateInYear} and cannot be shifted or carried forward (even if it falls on Week Off or National Holiday).`;
  }
  const empIdLower = String(employee?.id || '').toLowerCase();
  const alreadyExists = (existingLeaves || []).some(
    (lv) =>
      String(lv.empId || '').toLowerCase() === empIdLower &&
      lv.type === type &&
      Number(lv.year) === targetYear &&
      (lv.status === 'APPROVED' || lv.status === 'PENDING')
  );
  if (alreadyExists) {
    return `${type === 'BL' ? 'Birthday' : 'Anniversary'} Leave for ${targetYear} is already applied or used (1 fixed day per year, no carry-forward).`;
  }
  return null;
}

export function isScheduledWeekOffDate(emp, dateStr) {
  const weekOffDay = String(emp?.weekOffDay || 'None').trim();
  if (!weekOffDay || weekOffDay === 'None') return false;
  const ymd = normalizeDateToYmd(dateStr);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const joinYmd = normalizeDateToYmd(emp?.joinDate);
  if (/^\d{4}-\d{2}-\d{2}$/.test(joinYmd) && ymd < joinYmd) return false;
  const d = new Date(`${ymd}T00:00:00`);
  if (Number.isNaN(d.getTime())) return false;
  return WEEKDAY_NAMES[d.getDay()] === weekOffDay;
}

export function buildMonthlyGraceMap(
  emp,
  attendance = [],
  graceMinutes = DEFAULT_SHIFT.gracePeriodMinutes
) {
  const byDate = new Map();
  const usedByMonth = {};
  if (!emp) return { byDate, usedByMonth };

  const empLower = String(emp.id || '').trim().toLowerCase();
  const shiftStart = String(emp.shiftStart || DEFAULT_SHIFT.shiftStart).trim() || DEFAULT_SHIFT.shiftStart;
  const shiftStartMin = parseTimeToMinutes(shiftStart);
  const grace = Math.max(0, Number(graceMinutes ?? DEFAULT_SHIFT.gracePeriodMinutes ?? 15));
  const maxChances = Math.max(0, Number(DEFAULT_SHIFT.MAX_MONTHLY_GRACE_CHANCES ?? 3));

  const records = (attendance || [])
    .filter((r) => String(r?.empId || '').trim().toLowerCase() === empLower)
    .map((r) => ({ rec: r, ymd: normalizeDateToYmd(r.date) }))
    .filter((item) => /^\d{4}-\d{2}-\d{2}$/.test(item.ymd))
    .sort((a, b) => a.ymd.localeCompare(b.ymd));

  for (const { rec, ymd } of records) {
    if (
      rec.manualOverrideStatus ||
      rec.approvedTimingAdjustment ||
      rec.status === 'LEAVE_OFF' ||
      rec.status === 'WEEK_OFF'
    ) {
      continue;
    }
    const inMin = parseTimeToMinutes(rec.checkIn);
    if (inMin === null || shiftStartMin === null) continue;
    const rawLate = Math.max(0, inMin - shiftStartMin);
    if (rawLate <= 0) continue;

    const ym = ymd.slice(0, 7);
    const usedBefore = usedByMonth[ym] || 0;
    if (rawLate > grace) {
      // >15m late (16+ min): directly Half Day (HD), not counted in monthly 3 grace chances
      byDate.set(ymd, {
        withinGrace: false,
        graced: false,
        graceExhausted: false,
        exceedGrace: true,
        graceNumber: 0,
        usedBefore,
        triggersHalfDay: true,
        rawLateMinutes: rawLate,
      });
    } else if (usedBefore < maxChances) {
      const nextCount = usedBefore + 1;
      usedByMonth[ym] = nextCount;
      byDate.set(ymd, {
        withinGrace: true,
        graced: true,
        graceExhausted: false,
        exceedGrace: false,
        graceNumber: nextCount,
        usedBefore,
        triggersHalfDay: false,
        rawLateMinutes: rawLate,
      });
    } else {
      byDate.set(ymd, {
        withinGrace: true,
        graced: false,
        graceExhausted: true,
        exceedGrace: false,
        graceNumber: usedBefore + 1,
        usedBefore,
        triggersHalfDay: true,
        rawLateMinutes: rawLate,
      });
    }
  }

  return { byDate, usedByMonth };
}

export function evaluateShiftLateInfo(
  emp,
  rec,
  graceMinutes = DEFAULT_SHIFT.gracePeriodMinutes,
  options = {}
) {
  const shiftStart = String(emp?.shiftStart || DEFAULT_SHIFT.shiftStart).trim() || DEFAULT_SHIFT.shiftStart;
  const grace = Math.max(0, Number(graceMinutes ?? DEFAULT_SHIFT.gracePeriodMinutes ?? 15));
  const maxChances = Math.max(0, Number(DEFAULT_SHIFT.MAX_MONTHLY_GRACE_CHANCES ?? 3));
  const shiftStartMin = parseTimeToMinutes(shiftStart);
  const inMin = parseTimeToMinutes(rec?.checkIn);
  const rawLateMinutes =
    inMin !== null && shiftStartMin !== null ? Math.max(0, inMin - shiftStartMin) : 0;
  const isWorkStatus = rec?.status === 'PRESENT' || rec?.status === 'HALF_DAY';
  const exempt = Boolean(rec?.approvedTimingAdjustment || rec?.manualOverrideStatus);

  const dateYmd = normalizeDateToYmd(rec?.date);
  const graceEntry =
    options?.graceEntry ||
    (options?.graceMap?.byDate && dateYmd ? options.graceMap.byDate.get(dateYmd) : null);

  let graced = false;
  let graceExhausted = false;
  let exceedGrace = false;
  let graceNumber = 0;
  let triggersHalfDay = false;

  if (isWorkStatus && !exempt && rawLateMinutes > 0) {
    if (graceEntry) {
      graced = Boolean(graceEntry.graced);
      graceExhausted = Boolean(graceEntry.graceExhausted);
      exceedGrace = Boolean(graceEntry.exceedGrace);
      graceNumber = Number(graceEntry.graceNumber || 0);
      triggersHalfDay = Boolean(graceEntry.triggersHalfDay);
    } else if (rawLateMinutes > grace) {
      exceedGrace = true;
      triggersHalfDay = true;
    } else {
      const usedBefore = Math.max(0, Number(options?.graceUsedBefore || 0));
      if (usedBefore < maxChances) {
        graced = true;
        graceNumber = usedBefore + 1;
      } else {
        graceExhausted = true;
        graceNumber = usedBefore + 1;
        triggersHalfDay = true;
      }
    }
  }

  const isLate = Boolean(isWorkStatus && !exempt && (exceedGrace || graceExhausted));
  return {
    isLate,
    lateMinutes: isLate ? rawLateMinutes : 0,
    rawLateMinutes,
    graceMinutes: grace,
    shiftStart,
    graced,
    graceUsed: graced,
    graceNumber,
    graceExhausted,
    exceedGrace,
    triggersHalfDay,
  };
}

export function isExplicitNoCompOffRecord(rec) {
  return Boolean(
    rec?.manualOverrideStatus === 'PRESENT' &&
      rec?.workedOnWeekOff !== true &&
      Number(rec?.compOffEarned || 0) <= 0
  );
}

export function calculateCompOffSummary(
  employee,
  attendance = [],
  leaves = [],
  referenceDate = new Date(),
  holidays = []
) {
  if (!employee) return { earnedCompOff: 0, usedCompOff: 0, remainingCompOff: 0 };
  const year = referenceDate.getFullYear();
  const empIdLower = String(employee.id).toLowerCase();
  const holidayList = parseHolidayDates(holidays);

  let earnedCompOff = 0;
  for (const rec of attendance || []) {
    if (String(rec.empId).toLowerCase() !== empIdLower) continue;
    if (rec.status !== 'PRESENT' && rec.status !== 'HALF_DAY') continue;
    const ymd = normalizeDateToYmd(rec.date);
    if (!ymd.startsWith(`${year}-`)) continue;
    const isWoOrHol =
      !isExplicitNoCompOffRecord(rec) &&
      (rec.workedOnWeekOff === true ||
        Number(rec.compOffEarned || 0) > 0 ||
        isScheduledWeekOffDate(employee, ymd) ||
        holidayList.includes(ymd));
    if (!isWoOrHol) continue;
    const units =
      Number(rec.compOffEarned || 0) > 0
        ? Number(rec.compOffEarned)
        : rec.status === 'HALF_DAY'
        ? 0.5
        : 1;
    earnedCompOff += units;
  }

  const usedCompOff = (leaves || [])
    .filter(
      (lv) =>
        String(lv.empId).toLowerCase() === empIdLower &&
        lv.status === 'APPROVED' &&
        Number(lv.year) === year &&
        lv.type === 'CO'
    )
    .reduce((sum, lv) => sum + Number(lv.days || 0), 0);

  earnedCompOff = round2(earnedCompOff);
  const roundedUsed = round2(usedCompOff);
  return {
    earnedCompOff,
    usedCompOff: roundedUsed,
    remainingCompOff: Math.max(0, round2(earnedCompOff - roundedUsed)),
  };
}

export function resolveLeaveDisplayCategory(lv) {
  if (!lv) return 'LEAVE_OFF';
  if (lv.type === 'CO') return 'CO';
  if (lv.type === 'EL') return 'EL';
  if (lv.type === 'BL') return 'BL';
  if (lv.type === 'AL') return 'AL';
  if (lv.type === 'LWP' || lv.type === 'LOP') {
    return Number(lv.days) === 0.5 || lv.durationMode === 'HALF' ? 'HALF_DAY' : 'LEAVE_OFF';
  }
  return 'SL';
}

export function getLocalTodayYmd(ref = new Date()) {
  if (typeof ref === 'string') {
    const norm = normalizeDateToYmd(ref);
    if (/^\d{4}-\d{2}-\d{2}$/.test(norm)) return norm;
  }
  const d = ref instanceof Date && !Number.isNaN(ref.getTime()) ? ref : new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function resolveDayAttendanceCell(employee, dateStr, rec = null, approvedLeave = null, options = {}) {
  const todayStr =
    options.todayStr !== undefined ? normalizeDateToYmd(options.todayStr) : getLocalTodayYmd();
  const holidays = parseHolidayDates(options.holidays || []);
  const holidayLabels = options.holidayLabels || {};
  const graceMinutes = Math.max(0, Number(options.graceMinutes ?? DEFAULT_SHIFT.gracePeriodMinutes ?? 15));
  const graceEntry = options.graceEntry || null;

  const scheduledWo = isScheduledWeekOffDate(employee, dateStr);
  const isHoliday = holidays.includes(dateStr);
  const isBirthday = isBirthdayOnDate(employee, dateStr);
  const isAnniv = isAnniversaryOnDate(employee, dateStr);
  const joinYmd = normalizeDateToYmd(employee?.joinDate || '');
  const isBeforeJoin = Boolean(joinYmd && dateStr < joinYmd);
  const isFutureDate = Boolean(todayStr && dateStr > todayStr);
  const occasionNote = isBirthday
    ? 'Fixed Birthday (No Shift)'
    : isAnniv
    ? 'Fixed Anniversary (No Shift)'
    : '';

  if (!rec && !approvedLeave) {
    if (isBeforeJoin) {
      return { dateStr, empty: true, beforeJoin: true };
    }
    if (isHoliday) {
      return {
        dateStr,
        empty: false,
        category: 'NH',
        unitLabel: '',
        titleText: [getHolidayLabel(dateStr, holidayLabels), occasionNote].filter(Boolean).join(' • '),
        inTime: '',
        outTime: '',
        isLate: false,
        lateMinutes: 0,
        earnedCompOff: false,
        autoWeekOff: true,
      };
    }
    if (scheduledWo) {
      return {
        dateStr,
        empty: false,
        category: 'WEEK_OFF',
        unitLabel: '',
        titleText: occasionNote,
        inTime: '',
        outTime: '',
        isLate: false,
        lateMinutes: 0,
        earnedCompOff: false,
        autoWeekOff: true,
      };
    }
    if (isBirthday || isAnniv) {
      return {
        dateStr,
        empty: false,
        category: isBirthday ? 'BL' : 'AL',
        unitLabel: '',
        titleText: isBirthday
          ? 'Automatic Paid Birthday Off (DOB)'
          : 'Automatic Paid Anniversary Off',
        inTime: '',
        outTime: '',
        isLate: false,
        lateMinutes: 0,
        earnedCompOff: false,
        autoWeekOff: true,
      };
    }
    if (isFutureDate) {
      return { dateStr, empty: true, isFuture: true };
    }
    return {
      dateStr,
      empty: false,
      category: 'LEAVE_OFF',
      unitLabel: '',
      titleText: 'Auto Leave (Missing Check-In / Check-Out)',
      inTime: '',
      outTime: '',
      isLate: false,
      lateMinutes: 0,
      earnedCompOff: false,
      autoWeekOff: false,
      autoMissingLeave: true,
    };
  }

  const rawCategory = rec
    ? evaluateShiftAttendanceStatus(employee, rec, approvedLeave, todayStr, {
        graceMinutes,
        graceEntry,
      })
    : resolveLeaveDisplayCategory(approvedLeave);
  const category =
    rawCategory === 'LEAVE_OFF' && !isHoliday && !scheduledWo
      ? isBirthday
        ? 'BL'
        : isAnniv
        ? 'AL'
        : rawCategory
      : rawCategory;

  return {
    dateStr,
    empty: false,
    category,
    inTime: rec?.checkIn || '',
    outTime: rec?.checkOut || '',
    scheduledWo,
    isHoliday,
    isBirthday,
    isAnniv,
    autoWeekOff: false,
    autoMissingLeave: false,
  };
}

export function evaluateShiftAttendanceStatus(
  emp,
  rec,
  approvedLeave = null,
  todayStr = '',
  options = {}
) {
  const resolveLeaveCode = (lv) => resolveLeaveDisplayCategory(lv);
  if (!rec) {
    if (approvedLeave) return resolveLeaveCode(approvedLeave);
    return 'LEAVE_OFF';
  }
  if (rec.manualOverrideStatus) {
    return rec.manualOverrideStatus;
  }
  if (rec.status === 'WEEK_OFF') {
    return 'WEEK_OFF';
  }
  if (rec.status === 'LEAVE_OFF') {
    if (approvedLeave) return resolveLeaveCode(approvedLeave);
    return 'LEAVE_OFF';
  }
  if (!rec.checkIn && !rec.checkOut) {
    if (approvedLeave) return resolveLeaveCode(approvedLeave);
    return 'LEAVE_OFF';
  }
  const recYmd = normalizeDateToYmd(rec.date || '');
  if (rec.checkIn && !rec.checkOut && todayStr && recYmd && recYmd < todayStr) {
    // Missed Check-Out on a past day defaults to Leave (L) until regularized
    return 'LEAVE_OFF';
  }
  if (rec.status === 'HALF_DAY') {
    return 'HALF_DAY';
  }
  const shiftEndMin = parseTimeToMinutes(emp?.shiftEnd || DEFAULT_SHIFT.shiftEnd);
  const shiftHours = calculateShiftHours(emp?.shiftStart, emp?.shiftEnd);
  const inMin = parseTimeToMinutes(rec.checkIn);
  const outMin = parseTimeToMinutes(rec.checkOut);
  const graceMinutes = Math.max(
    0,
    Number(options?.graceMinutes ?? DEFAULT_SHIFT.gracePeriodMinutes ?? 15)
  );

  if (!rec.approvedTimingAdjustment && inMin !== null) {
    const lateInfo = evaluateShiftLateInfo(emp, rec, graceMinutes, options);
    if (lateInfo.triggersHalfDay) {
      return 'HALF_DAY';
    }
  }
  if (!rec.approvedTimingAdjustment && inMin !== null && outMin !== null) {
    const worked = calculateWorkedHours(rec.checkIn, rec.checkOut);
    if (worked < shiftHours * 0.35) {
      return 'LEAVE_OFF';
    }
    const earlyOut = shiftEndMin !== null ? shiftEndMin - outMin : 0;
    if (earlyOut > 120 || worked < shiftHours * 0.65) {
      return 'HALF_DAY';
    }
  }
  return 'PRESENT';
}

export function getDaysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

function getEligibleMonthsInYear(joinDateStr, year, upToMonth) {
  if (!joinDateStr) return upToMonth;
  const parsed = new Date(`${joinDateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return upToMonth;

  const joinYear = parsed.getFullYear();
  const joinMonth = parsed.getMonth() + 1;

  if (joinYear > year) return 0;
  if (joinYear < year) return upToMonth;
  if (joinMonth > upToMonth) return 0;
  return upToMonth - joinMonth + 1;
}

/**
 * Earned Leave: 1.5/month, Jan–Dec carry forward, expires after 31 Dec, resets 1 Jan.
 * Sick Leave: 4/year (Jan–Dec), resets 1 Jan.
 * Comp-Off: accrued when working on assigned Week-Off or Holiday (+1 full day, +0.5 half day).
 */
export function calculateLeaveBalances(
  employee,
  leaves,
  referenceDate = new Date(),
  attendance = [],
  holidays = []
) {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth() + 1;
  const prevYear = year - 1;
  const empIdLower = String(employee.id).toLowerCase();

  const empLeaves = (leaves || []).filter(
    (lv) => String(lv.empId).toLowerCase() === empIdLower && lv.status === 'APPROVED'
  );

  const eligibleMonths = getEligibleMonthsInYear(employee.joinDate, year, month);
  const accruedEL = round2(eligibleMonths * LEAVE_POLICY.EL_PER_MONTH);
  const annualMaxEL = round2(
    getEligibleMonthsInYear(employee.joinDate, year, 12) * LEAVE_POLICY.EL_PER_MONTH
  );

  const usedELThisYear = round2(
    empLeaves
      .filter((lv) => Number(lv.year) === year && lv.type === 'EL')
      .reduce((sum, lv) => sum + Number(lv.days || 0), 0)
  );

  const usedSLThisYear = round2(
    empLeaves
      .filter((lv) => Number(lv.year) === year && lv.type === 'SL')
      .reduce((sum, lv) => sum + Number(lv.days || 0), 0)
  );

  // Previous year's unused EL expires after 31 Dec and does NOT carry into 1 Jan
  const prevEligibleMonths = getEligibleMonthsInYear(employee.joinDate, prevYear, 12);
  const prevAccruedEL = round2(prevEligibleMonths * LEAVE_POLICY.EL_PER_MONTH);
  const prevUsedEL = round2(
    empLeaves
      .filter((lv) => Number(lv.year) === prevYear && lv.type === 'EL')
      .reduce((sum, lv) => sum + Number(lv.days || 0), 0)
  );
  const expiredPrevYearEL = prevEligibleMonths > 0 ? Math.max(0, round2(prevAccruedEL - prevUsedEL)) : 0;

  const remainingEL = Math.max(0, round2(accruedEL - usedELThisYear));
  const advanceDebtEL = Math.max(0, round2(usedELThisYear - accruedEL));
  const annualRemainingEL = Math.max(0, round2(annualMaxEL - usedELThisYear));
  const remainingSL = Math.max(0, round2(LEAVE_POLICY.SL_PER_YEAR - usedSLThisYear));
  const compOff = calculateCompOffSummary(employee, attendance, leaves, referenceDate, holidays);

  const usedBLThisYear = empLeaves.some((lv) => Number(lv.year) === year && lv.type === 'BL') ? 1 : 0;
  const usedALThisYear = empLeaves.some((lv) => Number(lv.year) === year && lv.type === 'AL') ? 1 : 0;
  const hasDob = /^\d{4}-\d{2}-\d{2}$/.test(normalizeDateToYmd(employee?.dob));
  const hasAnniv = /^\d{4}-\d{2}-\d{2}$/.test(normalizeDateToYmd(employee?.anniversaryDate));

  return {
    year,
    month,
    accruedEL,
    annualMaxEL,
    annualRemainingEL,
    usedEL: usedELThisYear,
    remainingEL,
    advanceDebtEL,
    expiredPrevYearEL,
    slQuota: LEAVE_POLICY.SL_PER_YEAR,
    usedSL: usedSLThisYear,
    remainingSL,
    earnedCompOff: compOff.earnedCompOff,
    usedCompOff: compOff.usedCompOff,
    remainingCompOff: compOff.remainingCompOff,
    dob: normalizeDateToYmd(employee?.dob || ''),
    anniversaryDate: normalizeDateToYmd(employee?.anniversaryDate || ''),
    usedBL: usedBLThisYear,
    remainingBL: hasDob && !usedBLThisYear ? 1 : 0,
    usedAL: usedALThisYear,
    remainingAL: hasAnniv && !usedALThisYear ? 1 : 0,
    cycleLabel: `${year}-01-01 to ${year}-12-31`,
  };
}

/**
 * Salary Cut Formula:
 *   Salary Cut = max(0, Total Offs - (Approved EL + Approved SL))
 * Working Hours:
 *   Present Expected Hours = sum of daily shift hours ONLY on PRESENT (P) days (WO/L/EL/SL/CO/HD/BL/AL/NH excluded)
 *   Actual Worked Hours = sum of (Check-Out - Check-In) hours ONLY on PRESENT (P) days (including early arrival & late departure)
 *   Hours Difference = Actual Worked Hours - Present Expected Hours
 */
export function calculateMonthlySalaryCut(employee, attendance, leaves, year, month, options = {}) {
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const empIdLower = String(employee.id).toLowerCase();
  const dailyShiftHours = calculateShiftHours(employee.shiftStart, employee.shiftEnd);
  const gracePeriodMinutes = Math.max(
    0,
    Number(options.gracePeriodMinutes ?? DEFAULT_SHIFT.gracePeriodMinutes ?? 15)
  );
  const holidays = parseHolidayDates(options.holidays || []);
  const todayYmd =
    options.todayStr !== undefined ? normalizeDateToYmd(options.todayStr) : getLocalTodayYmd();
  const joinYmd = normalizeDateToYmd(employee?.joinDate || '');

  const empAttendance = (attendance || []).filter(
    (rec) =>
      String(rec.empId).toLowerCase() === empIdLower &&
      typeof rec.date === 'string' &&
      normalizeDateToYmd(rec.date).startsWith(ym)
  );
  const graceMap = buildMonthlyGraceMap(employee, empAttendance, gracePeriodMinutes);
  const graceUsedInMonth = Math.min(
    Number(DEFAULT_SHIFT.MAX_MONTHLY_GRACE_CHANCES ?? 3),
    graceMap.usedByMonth[ym] || 0
  );

  const approvedLeavesInMonth = (leaves || []).filter(
    (lv) =>
      String(lv.empId).toLowerCase() === empIdLower &&
      lv.status === 'APPROVED' &&
      Number(lv.year) === Number(year) &&
      Number(lv.month) === Number(month)
  );

  let presentDays = 0;
  let fullPresentDays = 0;
  let halfDays = 0;
  let explicitWeekOffDays = 0;
  let lateDays = 0;
  let totalLateMinutes = 0;
  let compOffEarnedInMonth = 0;
  let recordedOffs = 0;
  let autoAbsentDays = 0;
  let presentExpectedHours = 0;
  let actualWorkedHours = 0;
  const offByDate = new Map();
  const attByDate = new Map();

  for (const rec of empAttendance) {
    const recYmd = normalizeDateToYmd(rec.date);
    attByDate.set(recYmd, rec);
    const graceEntry = graceMap.byDate.get(recYmd);
    const approvedOnDate = approvedLeavesInMonth.find(
      (lv) =>
        normalizeDateToYmd(lv.startDate) <= recYmd &&
        normalizeDateToYmd(lv.endDate || lv.startDate) >= recYmd
    );
    let effectiveStatus = rec.status;
    if (!rec.manualOverrideStatus && (rec.status === 'PRESENT' || rec.status === 'HALF_DAY')) {
      const evaluated = evaluateShiftAttendanceStatus(employee, rec, approvedOnDate, todayYmd, {
        graceMinutes: gracePeriodMinutes,
        graceEntry,
      });
      if (evaluated === 'LEAVE_OFF' || evaluated === 'HALF_DAY' || evaluated === 'PRESENT') {
        effectiveStatus = evaluated;
      }
    }

    if (effectiveStatus === 'PRESENT') {
      fullPresentDays += 1;
      presentDays += 1;
      presentExpectedHours += dailyShiftHours;
      const hasBothPunches =
        parseTimeToMinutes(rec.checkIn) !== null && parseTimeToMinutes(rec.checkOut) !== null;
      actualWorkedHours += hasBothPunches
        ? calculateWorkedHours(rec.checkIn, rec.checkOut)
        : dailyShiftHours;
    } else if (effectiveStatus === 'HALF_DAY') {
      halfDays += 1;
      presentDays += 0.5;
      // Non-P days (including HD) contribute 0 expected & 0 actual worked hours
    } else if (effectiveStatus === 'WEEK_OFF') {
      explicitWeekOffDays += 1;
    }

    if (effectiveStatus === 'PRESENT' || effectiveStatus === 'HALF_DAY') {
      const lateInfo = evaluateShiftLateInfo(
        employee,
        { ...rec, status: effectiveStatus },
        gracePeriodMinutes,
        { graceEntry }
      );
      if (lateInfo.isLate) {
        lateDays += 1;
        totalLateMinutes += lateInfo.lateMinutes;
      }
      const isWoHol =
        !isExplicitNoCompOffRecord(rec) &&
        (rec.workedOnWeekOff === true ||
          Number(rec.compOffEarned || 0) > 0 ||
          isScheduledWeekOffDate(employee, recYmd) ||
          holidays.includes(recYmd));
      if (isWoHol) {
        compOffEarnedInMonth +=
          Number(rec.compOffEarned || 0) > 0
            ? Number(rec.compOffEarned)
            : effectiveStatus === 'HALF_DAY'
            ? 0.5
            : 1;
      }
    }

    const baseUnits = Number(rec.offUnits || 0);
    const units =
      effectiveStatus === 'LEAVE_OFF' && rec.status !== 'LEAVE_OFF'
        ? Math.max(baseUnits, 1)
        : effectiveStatus === 'HALF_DAY' && rec.status === 'PRESENT'
        ? Math.max(baseUnits, 0.5)
        : baseUnits;
    if (units > 0) {
      recordedOffs += units;
      offByDate.set(recYmd, (offByDate.get(recYmd) || 0) + units);
    }
  }

  let approvedEL = 0;
  let approvedSL = 0;
  let approvedCO = 0;
  let approvedBL = 0;
  let approvedAL = 0;
  let approvedLWP = 0;
  let lwpHalfDayUnits = 0;
  let advanceELConsumed = 0;
  let uncoveredLeaveOffs = 0;

  for (const lv of approvedLeavesInMonth) {
    const days = Number(lv.days || 0);
    if (lv.type === 'EL') {
      approvedEL += days;
      if (lv.requestKind === 'SPECIAL_ADVANCE') advanceELConsumed += days;
    }
    if (lv.type === 'SL') approvedSL += days;
    if (lv.type === 'CO') approvedCO += days;
    if (lv.type === 'BL') approvedBL += days;
    if (lv.type === 'AL') approvedAL += days;
    if (lv.type === 'LWP' || lv.type === 'LOP') {
      approvedLWP += days;
      if (days === 0.5 || lv.durationMode === 'HALF') {
        lwpHalfDayUnits += 0.5;
      }
    }

    let recordedInSpan = 0;
    for (const [dateStr, units] of offByDate.entries()) {
      if (dateStr >= lv.startDate && dateStr <= lv.endDate) {
        recordedInSpan += units;
      }
    }
    if (recordedInSpan < days) {
      uncoveredLeaveOffs += days - recordedInSpan;
    }
  }

  const daysInMonth = getDaysInMonth(year, month); // Exact 28 / 29 / 30 / 31
  let autoWeekOffDays = 0;
  let nationalHolidayDays = 0;
  let autoOccasionCoveredOffs = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${ym}-${String(d).padStart(2, '0')}`;
    const isBDay = isBirthdayOnDate(employee, dateStr);
    const isAnniv = isAnniversaryOnDate(employee, dateStr);
    const hasApprovedBL = approvedLeavesInMonth.some(
      (lv) => lv.type === 'BL' && normalizeDateToYmd(lv.startDate) <= dateStr && normalizeDateToYmd(lv.endDate || lv.startDate) >= dateStr
    );
    const hasApprovedAL = approvedLeavesInMonth.some(
      (lv) => lv.type === 'AL' && normalizeDateToYmd(lv.startDate) <= dateStr && normalizeDateToYmd(lv.endDate || lv.startDate) >= dateStr
    );
    let occasionActiveToday = false;
    if (isBDay && !hasApprovedBL) {
      approvedBL += 1;
      occasionActiveToday = true;
    }
    if (isAnniv && !hasApprovedAL) {
      approvedAL += 1;
      occasionActiveToday = true;
    }
    if (occasionActiveToday && (offByDate.get(dateStr) || 0) > 0) {
      autoOccasionCoveredOffs += Math.min(1, offByDate.get(dateStr) || 0);
    }

    if (attByDate.has(dateStr)) continue;
    const hasApprovedLv = approvedLeavesInMonth.some(
      (lv) => normalizeDateToYmd(lv.startDate) <= dateStr && normalizeDateToYmd(lv.endDate || lv.startDate) >= dateStr
    );
    const isHol = holidays.includes(dateStr);
    const isWo = isScheduledWeekOffDate(employee, dateStr);
    const isBeforeJoin = Boolean(joinYmd && dateStr < joinYmd);
    const isFutureDate = Boolean(todayYmd && dateStr > todayYmd);
    if (!hasApprovedLv && !occasionActiveToday) {
      if (isWo || isHol) {
        autoWeekOffDays += 1;
        if (isHol) nationalHolidayDays += 1;
      } else if (!isBeforeJoin && !isFutureDate) {
        // Missing Check-In / Check-Out on past & today dates auto-marks as Leave (L), future & pre-DOJ left blank
        autoAbsentDays += 1;
        recordedOffs += 1;
        offByDate.set(dateStr, (offByDate.get(dateStr) || 0) + 1);
      }
    }
  }

  const totalOffs = round2(recordedOffs + uncoveredLeaveOffs);
  approvedEL = round2(approvedEL);
  approvedSL = round2(approvedSL);
  approvedCO = round2(approvedCO);
  approvedBL = round2(approvedBL);
  approvedAL = round2(approvedAL);
  approvedLWP = round2(approvedLWP);
  advanceELConsumed = round2(advanceELConsumed);
  compOffEarnedInMonth = round2(compOffEarnedInMonth);

  const manualBLTotal = approvedLeavesInMonth
    .filter((lv) => lv.type === 'BL')
    .reduce((s, lv) => s + Number(lv.days || 0), 0);
  const manualALTotal = approvedLeavesInMonth
    .filter((lv) => lv.type === 'AL')
    .reduce((s, lv) => s + Number(lv.days || 0), 0);
  const totalApprovedPaidLeaves = round2(approvedEL + approvedSL + approvedCO + approvedBL + approvedAL);
  const paidCoverageDays = round2(
    approvedEL + approvedSL + approvedCO + manualBLTotal + manualALTotal + autoOccasionCoveredOffs
  );
  const salaryCutDays = Math.max(0, round2(totalOffs - paidCoverageDays));
  const halfDayOffUnits = round2(halfDays * 0.5 + lwpHalfDayUnits);
  const monthlySalary = Number(employee.monthlySalary || 0);
  const dailyRate = daysInMonth > 0 ? monthlySalary / daysInMonth : 0;
  const deductionAmount = Math.round(salaryCutDays * dailyRate);
  const halfDayDeductionAmount = Math.round(Math.min(salaryCutDays, halfDayOffUnits) * dailyRate);
  const unpaidLeaveDeductionAmount = Math.max(0, deductionAmount - halfDayDeductionAmount);
  const netPayable = Math.max(0, Math.round(monthlySalary - deductionAmount));

  const balAtMonthEnd = calculateLeaveBalances(
    employee,
    leaves,
    new Date(year, month - 1, daysInMonth),
    attendance,
    holidays
  );

  presentExpectedHours = round2(presentExpectedHours);
  actualWorkedHours = round2(actualWorkedHours);
  const diffHours = round2(actualWorkedHours - presentExpectedHours);

  return {
    empId: employee.displayId || employee.id,
    empCode: getEmployeeDisplayCode(employee, options.employees || []),
    rawId: employee.id,
    name: employee.name,
    role: employee.role,
    department: employee.department || '-',
    shiftStart: employee.shiftStart || DEFAULT_SHIFT.shiftStart,
    shiftEnd: employee.shiftEnd || DEFAULT_SHIFT.shiftEnd,
    weekOffDay: employee.weekOffDay || 'None',
    joinDate: employee.joinDate || '-',
    gracePeriodMinutes,
    graceUsedInMonth,
    autoAbsentDays,
    dailyShiftHours,
    year,
    month,
    daysInMonth,
    presentDays: round2(presentDays),
    fullPresentDays,
    halfDays,
    halfDayOffUnits,
    weekOffDays: explicitWeekOffDays + autoWeekOffDays,
    nationalHolidayDays,
    lateDays,
    totalLateMinutes,
    compOffEarnedInMonth,
    totalOffs,
    approvedEL,
    approvedSL,
    approvedCO,
    approvedBL,
    approvedAL,
    approvedLWP,
    approvedLOP: approvedLWP,
    totalApprovedPaidLeaves,
    advanceELConsumed,
    advanceDebtEL: balAtMonthEnd.advanceDebtEL,
    unpaidLeaveDays: salaryCutDays,
    salaryCutDays,
    presentExpectedHours,
    actualWorkedHours,
    diffHours,
    monthlySalary,
    periodSalary: monthlySalary,
    perDaySalary: round2(dailyRate),
    halfDayDeductionAmount,
    unpaidLeaveDeductionAmount,
    deductionAmount,
    netPayable,
  };
}

export function resolveReportPeriodMonths(year, month, periodKey = '1m') {
  const y = Number(year);
  const m = Number(month);

  if (periodKey === 'year') {
    return Array.from({ length: 12 }, (_, idx) => ({ year: y, month: idx + 1 }));
  }

  const countMap = { '1m': 1, '2m': 2, '3m': 3, '4m': 4 };
  const count = countMap[periodKey] || 1;
  const list = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1);
    list.push({ year: d.getFullYear(), month: d.getMonth() + 1 });
  }
  return list;
}

export function formatPeriodLabel(monthsList, periodKey = '1m') {
  if (!monthsList || !monthsList.length) return '';
  const fmt = (it) => `${it.year}-${String(it.month).padStart(2, '0')}`;
  if (monthsList.length === 1) return fmt(monthsList[0]);
  if (periodKey === 'year') return `${monthsList[0].year} (Full Year)`;
  return `${fmt(monthsList[0])} to ${fmt(monthsList[monthsList.length - 1])}`;
}

export function calculatePeriodSalaryReport(
  employee,
  attendance,
  leaves,
  year,
  month,
  periodKey = '1m',
  options = {}
) {
  const monthsList = resolveReportPeriodMonths(year, month, periodKey);
  const monthlyStats = monthsList.map((ymObj) =>
    calculateMonthlySalaryCut(employee, attendance, leaves, ymObj.year, ymObj.month, options)
  );

  const daysInMonth = monthlyStats.reduce((s, r) => s + r.daysInMonth, 0);
  const presentDays = round2(monthlyStats.reduce((s, r) => s + r.presentDays, 0));
  const fullPresentDays = monthlyStats.reduce((s, r) => s + (r.fullPresentDays || 0), 0);
  const halfDays = monthlyStats.reduce((s, r) => s + (r.halfDays || 0), 0);
  const halfDayOffUnits = round2(monthlyStats.reduce((s, r) => s + (r.halfDayOffUnits || 0), 0));
  const weekOffDays = monthlyStats.reduce((s, r) => s + (r.weekOffDays || 0), 0);
  const lateDays = monthlyStats.reduce((s, r) => s + (r.lateDays || 0), 0);
  const totalLateMinutes = monthlyStats.reduce((s, r) => s + (r.totalLateMinutes || 0), 0);
  const compOffEarnedInMonth = round2(monthlyStats.reduce((s, r) => s + (r.compOffEarnedInMonth || 0), 0));
  const totalOffs = round2(monthlyStats.reduce((s, r) => s + r.totalOffs, 0));
  const approvedEL = round2(monthlyStats.reduce((s, r) => s + r.approvedEL, 0));
  const approvedSL = round2(monthlyStats.reduce((s, r) => s + r.approvedSL, 0));
  const approvedCO = round2(monthlyStats.reduce((s, r) => s + (r.approvedCO || 0), 0));
  const approvedBL = round2(monthlyStats.reduce((s, r) => s + (r.approvedBL || 0), 0));
  const approvedAL = round2(monthlyStats.reduce((s, r) => s + (r.approvedAL || 0), 0));
  const approvedLWP = round2(monthlyStats.reduce((s, r) => s + (r.approvedLWP ?? r.approvedLOP ?? 0), 0));
  const nationalHolidayDays = monthlyStats.reduce((s, r) => s + (r.nationalHolidayDays || 0), 0);
  const totalApprovedPaidLeaves = round2(approvedEL + approvedSL + approvedCO + approvedBL + approvedAL);
  const advanceELConsumed = round2(monthlyStats.reduce((s, r) => s + (r.advanceELConsumed || 0), 0));
  const salaryCutDays = round2(monthlyStats.reduce((s, r) => s + r.salaryCutDays, 0));
  const presentExpectedHours = round2(monthlyStats.reduce((s, r) => s + r.presentExpectedHours, 0));
  const actualWorkedHours = round2(monthlyStats.reduce((s, r) => s + r.actualWorkedHours, 0));
  const diffHours = round2(actualWorkedHours - presentExpectedHours);
  const deductionAmount = Math.round(monthlyStats.reduce((s, r) => s + r.deductionAmount, 0));
  const halfDayDeductionAmount = Math.round(monthlyStats.reduce((s, r) => s + (r.halfDayDeductionAmount || 0), 0));
  const unpaidLeaveDeductionAmount = Math.max(0, deductionAmount - halfDayDeductionAmount);
  const monthlySalary = Number(employee.monthlySalary || 0);
  const periodSalary = Math.round(monthlySalary * monthsList.length);
  const netPayable = Math.max(0, periodSalary - deductionAmount);
  const lastStat = monthlyStats[monthlyStats.length - 1] || {};
  const lastPerDay = lastStat.perDaySalary || 0;

  return {
    empId: employee.displayId || employee.id,
    empCode: getEmployeeDisplayCode(employee, options.employees || []),
    rawId: employee.id,
    name: employee.name,
    role: employee.role,
    department: employee.department || '-',
    shiftStart: employee.shiftStart || DEFAULT_SHIFT.shiftStart,
    shiftEnd: employee.shiftEnd || DEFAULT_SHIFT.shiftEnd,
    weekOffDay: employee.weekOffDay || 'None',
    joinDate: employee.joinDate || '-',
    gracePeriodMinutes: lastStat.gracePeriodMinutes ?? DEFAULT_SHIFT.gracePeriodMinutes ?? 15,
    year,
    month,
    periodKey,
    periodLabel: formatPeriodLabel(monthsList, periodKey),
    monthCount: monthsList.length,
    daysInMonth,
    presentDays,
    fullPresentDays,
    halfDays,
    halfDayOffUnits,
    weekOffDays,
    nationalHolidayDays,
    lateDays,
    totalLateMinutes,
    compOffEarnedInMonth,
    totalOffs,
    approvedEL,
    approvedSL,
    approvedCO,
    approvedBL,
    approvedAL,
    approvedLWP,
    approvedLOP: approvedLWP,
    totalApprovedPaidLeaves,
    advanceELConsumed,
    advanceDebtEL: lastStat.advanceDebtEL || 0,
    unpaidLeaveDays: salaryCutDays,
    salaryCutDays,
    presentExpectedHours,
    actualWorkedHours,
    diffHours,
    monthlySalary,
    periodSalary,
    perDaySalary: lastPerDay,
    halfDayDeductionAmount,
    unpaidLeaveDeductionAmount,
    deductionAmount,
    netPayable,
  };
}

/**
 * Resolves a daily attendance record into clean status:
 *   'PRESENT' | 'EL' | 'SL' | 'LEAVE_OFF'
 */
export function resolveAttendanceStatusCategory(rec, leavesForEmployee = []) {
  if (rec.status === 'PRESENT') {
    return 'PRESENT';
  }
  if (rec.status === 'HALF_DAY') {
    return 'HALF_DAY';
  }
  if (rec.status === 'WEEK_OFF') {
    return 'WEEK_OFF';
  }
  const matchingApproved = (leavesForEmployee || []).find(
    (lv) =>
      lv.status === 'APPROVED' &&
      rec.date >= lv.startDate &&
      rec.date <= lv.endDate
  );
  if (matchingApproved) {
    return resolveLeaveDisplayCategory(matchingApproved);
  }
  return 'LEAVE_OFF';
}

export function haversineDistanceMeters(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Ray-casting Point-in-Polygon check.
 * polygonPoints: Array of [lat, lng] pairs (at least 3 points).
 */
export function isPointInPolygon(lat, lng, polygonPoints) {
  if (!Array.isArray(polygonPoints) || polygonPoints.length < 3) return null;
  let inside = false;
  for (let i = 0, j = polygonPoints.length - 1; i < polygonPoints.length; j = i++) {
    const xi = Number(polygonPoints[i][0]);
    const yi = Number(polygonPoints[i][1]);
    const xj = Number(polygonPoints[j][0]);
    const yj = Number(polygonPoints[j][1]);

    if (!Number.isFinite(xi) || !Number.isFinite(yi) || !Number.isFinite(xj) || !Number.isFinite(yj)) {
      continue;
    }

    const intersect =
      yi > lng !== yj > lng &&
      lat < ((xj - xi) * (lng - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function parsePolygonPointsText(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const pts = [];
  for (const line of lines) {
    const parts = line.split(/[,\s]+/).filter(Boolean);
    if (parts.length >= 2) {
      const lat = Number(parts[0]);
      const lng = Number(parts[1]);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        pts.push([lat, lng]);
      }
    }
  }
  return pts;
}

/**
 * Marked Zone + Anti-Spoof Validation:
 * - Enforces Polygon boundary when >= 3 vertices exist AND tight fallback radius.
 * - Rejects mock/zero accuracy, coarse GPS, stale/future timestamp, synthetic coords, webdriver, impossible travel.
 */
export function evaluateGeofenceAndAntiSpoof(sample, geofenceConfig, previousPunches = [], nowMs = Date.now()) {
  const reasons = [];
  const {
    lat,
    lng,
    accuracy,
    timestamp = nowMs,
    isAutomated = false,
  } = sample || {};

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return {
      allowed: false,
      status: 'BLOCKED',
      distanceMeters: null,
      insidePolygon: false,
      reasons: ['Invalid or missing GPS coordinates'],
    };
  }

  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) {
    reasons.push('Null-island (0, 0) coordinates detected');
  }

  if (Number.isInteger(lat) && Number.isInteger(lng)) {
    reasons.push('Synthetic integer coordinates suspected');
  }

  if (isAutomated) {
    reasons.push('Automated browser/WebDriver environment flagged');
  }

  if (!Number.isFinite(accuracy) || accuracy <= 0) {
    reasons.push('Mock GPS suspected (accuracy <= 0m)');
  } else if (accuracy > Number(geofenceConfig.maxAccuracyMeters || 100)) {
    reasons.push(
      `GPS accuracy too coarse (${Math.round(accuracy)}m > max ${geofenceConfig.maxAccuracyMeters}m)`
    );
  }

  const ageMs = nowMs - Number(timestamp);
  const maxAgeMs = Number(geofenceConfig.maxTimestampAgeMs || 120000);
  if (ageMs > maxAgeMs) {
    reasons.push(`Stale GPS fix (${Math.round(ageMs / 1000)}s old > ${Math.round(maxAgeMs / 1000)}s)`);
  } else if (ageMs < -30000) {
    reasons.push('Future-skewed GPS timestamp detected');
  }

  const distanceMeters = Math.round(
    haversineDistanceMeters(
      lat,
      lng,
      Number(geofenceConfig.officeLat),
      Number(geofenceConfig.officeLng)
    )
  );

  const polygonPoints = geofenceConfig.polygonPoints || [];
  const insidePolygon = isPointInPolygon(lat, lng, polygonPoints);

  if (insidePolygon === false) {
    reasons.push('Outside marked clinic polygon boundary');
  }

  const tightRadius = Number(geofenceConfig.allowedRadiusMeters || 60);
  if (distanceMeters > tightRadius) {
    reasons.push(`Outside tight radius (${distanceMeters}m > allowed ${tightRadius}m)`);
  }

  const verifiedHistory = (previousPunches || [])
    .filter((p) => p.antiSpoofStatus === 'VERIFIED' && Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.timestamp)
    .sort((a, b) => b.timestamp - a.timestamp);

  if (verifiedHistory.length > 0) {
    const last = verifiedHistory[0];
    const dtHours = Math.abs(Number(timestamp) - Number(last.timestamp)) / 3600000;
    const jumpMeters = haversineDistanceMeters(lat, lng, last.lat, last.lng);
    if (dtHours > 0 && dtHours < 6) {
      const speedKmh = (jumpMeters / 1000) / dtHours;
      const maxSpeed = Number(geofenceConfig.maxTravelSpeedKmh || 120);
      if (speedKmh > maxSpeed && jumpMeters > 500) {
        reasons.push(
          `Impossible travel velocity (${Math.round(speedKmh)} km/h > ${maxSpeed} km/h)`
        );
      }
    }
  }

  const allowed = reasons.length === 0;
  return {
    allowed,
    status: allowed ? 'VERIFIED' : 'BLOCKED',
    distanceMeters,
    insidePolygon: insidePolygon === null ? distanceMeters <= tightRadius : insidePolygon,
    reasons,
  };
}

function csvEscape(val) {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateSalaryCutCsv(rows, year, month, includeSalaryColumns = true, periodLabelOverride = null) {
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const periodText = periodLabelOverride || ym;
  const headers = [
    'Period',
    'Calendar Days',
    'Employee ID',
    'Name',
    'Role',
    'Department',
    'Present Days',
    'Total Offs',
    'Approved EL',
    'Approved SL',
    'Salary Cut Days',
    'Present Expected Hours',
    'Actual Worked Hours',
    'Hours Difference',
    ...(includeSalaryColumns
      ? ['Period Salary', 'Per Day Salary', 'Deduction Amount', 'Net Payable']
      : []),
  ];

  const lines = [headers.map(csvEscape).join(',')];
  for (const r of rows) {
    const diffLabel =
      r.diffHours > 0
        ? `+${r.diffHours}h (Extra)`
        : r.diffHours < 0
        ? `${r.diffHours}h (Short)`
        : '0h (Exact)';
    lines.push(
      [
        r.periodLabel || periodText,
        r.daysInMonth,
        r.empCode || r.empId,
        r.name,
        r.role,
        r.department,
        r.presentDays,
        r.totalOffs,
        r.approvedEL,
        r.approvedSL,
        r.salaryCutDays,
        r.presentExpectedHours ?? 0,
        r.actualWorkedHours ?? 0,
        diffLabel,
        ...(includeSalaryColumns
          ? r.salaryRestricted
            ? ['Restricted', 'Restricted', 'Restricted', 'Restricted']
            : [r.periodSalary ?? r.monthlySalary, r.perDaySalary, r.deductionAmount, r.netPayable]
          : []),
      ]
        .map(csvEscape)
        .join(',')
    );
  }
  return lines.join('\r\n');
}

export function buildLeaveShareSummary(leave, employee = null, clinicName = 'Derma Redefined') {
  const empName = employee?.name || leave?.empId || 'Employee';
  const empCode = getEmployeeDisplayCode(employee) || leave?.empId || '';
  const typeLabel =
    leave?.type === 'CO'
      ? 'Comp-Off (CO)'
      : leave?.type === 'LWP' || leave?.type === 'LOP'
      ? 'Leave Without Pay (LWP)'
      : leave?.type === 'BL'
      ? 'Birthday Leave (BL)'
      : leave?.type === 'AL'
      ? 'Anniversary Leave (AL)'
      : leave?.type === 'SL'
      ? 'Sick Leave (SL)'
      : 'Earned Leave (EL)';
  const kindTag = leave?.requestKind === 'SPECIAL_ADVANCE' ? ' [Special / Advance]' : '';
  const lines = [
    `*${clinicName} — Leave Request (${leave?.status || 'PENDING'})*`,
    `Employee: ${empName} (${empCode})`,
    `Type: ${typeLabel}${kindTag}`,
    `Dates: ${normalizeDateToYmd(leave?.startDate)} to ${normalizeDateToYmd(leave?.endDate || leave?.startDate)} (${leave?.days || 1} day(s))`,
    `Reason: ${leave?.reason || '-'}`,
  ];
  if (leave?.reviewedBy) {
    lines.push(`Reviewed By: ${formatReviewedByDisplay(leave.reviewedBy)}`);
  }
  return {
    subject: `[${clinicName}] Leave Request (${leave?.status || 'PENDING'}) — ${empName} (${empCode})`,
    body: lines.join('\n'),
  };
}

export function buildAttendanceRequestShareSummary(req, employee = null, clinicName = 'Derma Redefined') {
  const empName = employee?.name || req?.empId || 'Employee';
  const empCode = getEmployeeDisplayCode(employee) || req?.empId || '';
  const inOut = `${req?.checkIn ? formatCompactAmPm(req.checkIn) : '-'} / ${req?.checkOut ? formatCompactAmPm(req.checkOut) : '-'}`;
  const lines = [
    `*${clinicName} — Attendance Request (${req?.status || 'PENDING'})*`,
    `Employee: ${empName} (${empCode})`,
    `Request: ${req?.reqType || 'MISSED_CHECK_IN'}${req?.reqType === 'TIMING_ADJUSTMENT' ? ` -> ${req?.desiredStatus || 'PRESENT'}` : ''}`,
    `Date: ${normalizeDateToYmd(req?.date)}`,
    `In / Out: ${inOut}`,
    `Reason: ${req?.reason || '-'}`,
  ];
  if (req?.reviewedBy) {
    lines.push(`Reviewed By: ${formatReviewedByDisplay(req.reviewedBy)}`);
  }
  return {
    subject: `[${clinicName}] Attendance Request (${req?.status || 'PENDING'}) — ${empName} (${empCode})`,
    body: lines.join('\n'),
  };
}

export function buildWhatsAppShareUrl(text, phone = '') {
  const cleanPhone = String(phone || '').replace(/[^\d]/g, '');
  const base = cleanPhone ? `https://wa.me/${cleanPhone}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(String(text || ''))}`;
}

export function buildMailtoShareUrl(subject, body, toEmail = '') {
  const cleanTo = String(toEmail || '').trim();
  return `mailto:${encodeURIComponent(cleanTo)}?subject=${encodeURIComponent(String(subject || ''))}&body=${encodeURIComponent(String(body || ''))}`;
}

export function buildGmailComposeUrl(subject, body, toEmail = '') {
  const cleanTo = String(toEmail || '').trim();
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(cleanTo)}&su=${encodeURIComponent(String(subject || ''))}&body=${encodeURIComponent(String(body || ''))}`;
}

const SLIP_MONTH_SHORT_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const DEVANAGARI_DIGITS_MAP = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};

export function toAsciiDigits(value) {
  return String(value ?? '').replace(/[०-९٠-٩]/g, (ch) => DEVANAGARI_DIGITS_MAP[ch] || ch);
}

export function formatAsciiInr(amount, decimals = 0) {
  const numeric = Number(amount);
  const safeVal = Number.isFinite(numeric) ? numeric : 0;
  const fixedDigits = Math.max(0, Number(decimals) || 0);
  const formatted = Math.abs(safeVal).toLocaleString('en-IN-u-nu-latn', {
    minimumFractionDigits: fixedDigits,
    maximumFractionDigits: fixedDigits,
  });
  const asciiNum = toAsciiDigits(formatted);
  return `${safeVal < 0 ? '-' : ''}₹ ${asciiNum}`;
}

export function formatSlipDesignation(role, department) {
  const cleanRole = String(role || '').trim();
  let cleanDept = String(department || '').trim();
  cleanDept = cleanDept.replace(/^staff\s*[\/\-•:]\s*/i, '').trim();
  if (cleanDept && cleanDept !== '-' && cleanDept.toLowerCase() !== 'general') {
    return cleanDept;
  }
  return cleanRole || '-';
}

export function formatSlipDateDDMMMYYYY(dateStr) {
  const ymd = normalizeDateToYmd(dateStr);
  if (!ymd) return '-';
  const [y, m, d] = ymd.split('-').map(Number);
  const monthName = SLIP_MONTH_SHORT_NAMES[(m || 1) - 1] || 'Jan';
  return `${String(d).padStart(2, '0')}-${monthName}-${y}`;
}

export function formatSlipPayPeriod(year, month, periodKey = '1m', periodLabel = '') {
  if (periodKey && periodKey !== '1m' && periodLabel) {
    return toAsciiDigits(periodLabel);
  }
  const m = Number(month);
  const y = Number(year);
  if (!Number.isFinite(m) || !Number.isFinite(y) || m < 1 || m > 12) {
    return toAsciiDigits(periodLabel || '-');
  }
  const monthName = SLIP_MONTH_SHORT_NAMES[m - 1];
  const yy = String(y).slice(-2);
  return `${monthName}-${yy}`;
}

export function formatShplEmpId(codeOrId) {
  const raw = String(codeOrId || '').trim().toUpperCase();
  const shplMatch = raw.match(/^SHPL-EMP-(\d+)$/);
  if (shplMatch) {
    return `SHPL-EMP-${String(Number(shplMatch[1])).padStart(3, '0')}`;
  }
  const empMatch = raw.match(/^EMP0*(\d+)$/);
  if (empMatch) {
    return `SHPL-EMP-${String(Number(empMatch[1])).padStart(3, '0')}`;
  }
  const trailingDigits = raw.match(/(\d+)$/);
  if (trailingDigits) {
    const num = Number(trailingDigits[1]);
    // Avoid turning arbitrary large phone/year strings like 2026 into employee seq if needed; pad cleanly
    const padded = num < 1000 ? String(num).padStart(3, '0') : String(num);
    return `SHPL-EMP-${padded}`;
  }
  return raw ? `SHPL-${raw.replace(/[^A-Z0-9-]/g, '')}` : 'SHPL-EMP-001';
}

export function canEditPayrollControls(role, targetRole = null) {
  const r = String(role || '').trim();
  const hasRoleRight =
    r === ROLES.MANAGER ||
    r === ROLES.SENIOR_MANAGER ||
    r === ROLES.OWNER ||
    r === ROLES.SUPER_ADMIN;
  if (!hasRoleRight) return false;
  if (!targetRole) return true;
  const trRole = String(targetRole || '').trim();
  if (r === ROLES.SUPER_ADMIN) return trRole !== ROLES.SUPER_ADMIN;
  return (SALARY_ROLE_RANK[trRole] || 0) < (SALARY_ROLE_RANK[r] || 0);
}

export function formatUiRoleLabel(role, superAdminFallback = '') {
  const clean = String(role || '').trim();
  if (!clean) return '';
  if (clean.toLowerCase() === 'super admin') {
    return String(superAdminFallback || '');
  }
  return clean;
}

export function formatUiDisplayName(name, role = '') {
  const raw = String(name || '').trim();
  if (String(role || '').trim().toLowerCase() === 'super admin' || /super\s*admin/i.test(raw)) {
    const cleaned = raw.replace(/\s*\(?\s*super\s*admin\s*\)?/gi, '').trim();
    return cleaned || 'Administrator';
  }
  return raw;
}

export function formatReviewedByDisplay(reviewedBy, superAdminAuth = null) {
  const raw = String(reviewedBy || '').trim();
  if (!raw) return '-';
  const lower = raw.toLowerCase();
  const sadmId = String(superAdminAuth?.id || '').trim().toLowerCase();
  const sadmDisplayId = String(superAdminAuth?.displayId || '').trim().toLowerCase();
  if (
    /super[\s_-]*admin/i.test(raw) ||
    lower === 'jatinkhatri119@gmail.com' ||
    (sadmId && lower === sadmId) ||
    (sadmDisplayId && lower === sadmDisplayId)
  ) {
    return 'Manager';
  }
  return raw;
}

export function calculateSalarySlipBreakdown(reportRow, overrides = {}) {
  const r = reportRow || {};
  const totalWorkingDays = Math.max(0, Number(r.daysInMonth ?? 0));
  const lopDays = Math.max(0, Math.round(Number(r.salaryCutDays ?? 0) * 10) / 10);
  const paidDays = Math.max(0, Math.round((totalWorkingDays - lopDays) * 10) / 10);

  const basicSalary = Math.max(0, Math.round(Number(r.periodSalary ?? r.monthlySalary ?? 0)));
  const perDaySalary = Number.isFinite(Number(r.perDaySalary))
    ? Math.round(Number(r.perDaySalary) * 100) / 100
    : totalWorkingDays > 0
    ? Math.round((basicSalary / totalWorkingDays) * 100) / 100
    : 0;

  const performanceIncentive = Math.max(0, Math.round(Number(overrides.performanceIncentive ?? 0) || 0));
  const grossEarningsA = Math.round(basicSalary + performanceIncentive);

  const leaveDeductionLop = Math.max(0, Math.round(Number(r.deductionAmount ?? 0)));
  const salaryAdvance = Math.max(0, Math.round(Number(overrides.salaryAdvance ?? 0) || 0));
  const otherDeductions = Math.max(0, Math.round(Number(overrides.otherDeductions ?? 0) || 0));
  const totalDeductionsB = Math.round(leaveDeductionLop + salaryAdvance + otherDeductions);

  const netPayableSalary = Math.round(grossEarningsA - totalDeductionsB);

  return {
    totalWorkingDays,
    lopDays,
    paidDays,
    basicSalary,
    perDaySalary,
    performanceIncentive,
    grossEarningsA,
    leaveDeductionLop,
    salaryAdvance,
    otherDeductions,
    totalDeductionsB,
    netPayableSalary,
  };
}

export const DEFAULT_OFFER_LETTER_DUTIES =
  'Your role will involve performing your assigned clinical and operational responsibilities diligently, maintaining accurate clinic records, upholding hygiene and patient-care protocols, handling equipment responsibly, and adhering to all standards of our clinic.';

export const DEFAULT_EXPERIENCE_LETTER_DUTIES =
  'During their tenure with us, {name} carried out their assigned clinical and operational responsibilities diligently, maintained accurate records, upheld clinic hygiene and patient-service protocols, and supported the clinic team effectively.';

export const DEFAULT_EXPERIENCE_CONDUCT_NOTE =
  'During their tenure with the clinic, their conduct, dedication, punctuality, and professional performance were found to be sincere and satisfactory. All exit clearance and clinic handover formalities have been completed cleanly as per clinic policy, and we wish them every success in their future professional endeavors.';

export const LETTER_DESIGNATION_PRESETS = [
  'Owner',
  'Senior Manager',
  'Manager',
  'Clinic Staff Coordinator',
  'Front Desk Manager',
  'Front Desk',
  'Senior Therapist',
  'Skin Therapist',
  'Laser Technician',
  'Nurse',
  'Pharmacist',
  'Social Media Executive',
  'Housekeeping',
];

export const ROLE_LETTER_PARAGRAPHS = {
  OWNER: {
    offer:
      'Your role will involve executive oversight of clinic vision, strategic governance, quality and medical compliance standards, senior leadership guidance, and sustainable clinic growth.',
    experience:
      'During their tenure with us, {name} provided executive oversight of clinic governance, strategic direction, quality compliance, and long-term clinic growth.',
  },
  SENIOR_MANAGER: {
    offer:
      'Your role will involve providing senior leadership by overseeing multi-team clinic operations, guiding managers, coordinators, clinical and therapy staff, front desk, and support teams, driving operational KPIs and service quality, monitoring budgets, inventory, and compliance, and ensuring high patient satisfaction and smooth clinic execution.',
    experience:
      'During their tenure with us, {name} led overall clinic operations and cross-functional teams, drove performance targets and operational efficiency, oversaw budgets, inventory, and clinic quality standards, and contributed to consistent clinic growth and patient satisfaction.',
  },
  SOCIAL_MEDIA: {
    offer:
      "Your role will involve managing the clinic's official social media handles, planning and creating engaging reels, posts, and educational skincare and aesthetic content, coordinating content shoots with doctors and the clinical team (with due patient consent), and tracking online engagement and brand presence.",
    experience:
      "During their tenure with us, {name} managed the clinic's official social media handles, planned and produced engaging reels, posts, and educational skincare and aesthetic content, coordinated shoots with doctors and the clinical team with due patient consent, and tracked online engagement and overall brand presence.",
  },
  FRONT_DESK_MANAGER: {
    offer:
      'Your role will involve managing client billing, cash, and payment collections accurately, maintaining daily collection and billing records, supervising the front-desk team, and ensuring smooth front-office workflows and guest coordination.',
    experience:
      'During their tenure with us, {name} managed client billing, cash, and payment collections accurately, maintained daily collection and billing records, supervised the front-desk team, and ensured smooth and efficient front-office workflows.',
  },
  FRONT_DESK: {
    offer:
      'Your role will involve managing clinic reception, handling walk-in and telephone inquiries politely, scheduling appointments and patient follow-ups, and maintaining front-desk patient guidance and visitor logs in accordance with clinic standards.',
    experience:
      'During their tenure with us, {name} managed clinic reception, attended walk-in and telephone inquiries politely, handled appointment bookings and patient follow-ups, and maintained organized front-desk patient guidance and reception logs.',
  },
  COORDINATOR: {
    offer:
      'Your role will involve overseeing clinic operations, tracking staff attendance, managing housekeeping staff, maintaining schedules and service records for clinic machines and equipment, monitoring treatment room stock levels, and coordinating clinic upkeep and timely issue resolution.',
    experience:
      'During their tenure with us, {name} oversaw day-to-day clinic operations, tracked staff attendance, managed housekeeping staff, maintained service schedules and records for clinic machines and equipment, monitored treatment room stock, and coordinated clinic-wide operational improvements.',
  },
  MANAGER: {
    offer:
      'Your role will involve leading clinic operations, managing and mentoring staff teams, driving departmental KPIs and targets, overseeing clinic inventory and operational governance, and ensuring exceptional patient service excellence.',
    experience:
      'During their tenure with us, {name} led clinic operations, managed staff performance, drove KPIs and clinic targets, oversaw inventory and operational governance, and ensured consistent patient service excellence.',
  },
  SENIOR_THERAPIST: {
    offer:
      'Your role will involve performing senior aesthetic and skin treatments with clinical precision, guiding and mentoring junior and skin therapists, upholding treatment quality and protocol compliance, and ensuring smooth session execution.',
    experience:
      'During their tenure with us, {name} performed senior aesthetic and skin treatments, guided and mentored junior and skin therapists, upheld treatment quality and clinical protocol compliance, and ensured smooth end-to-end session execution.',
  },
  SKIN_THERAPIST: {
    offer:
      'Your role will involve performing skin and aesthetic therapies under clinical guidance, assisting clients with pre- and post-treatment care instructions, maintaining strict room hygiene and sterilisation standards, and ensuring client comfort during every session.',
    experience:
      'During their tenure with us, {name} delivered skin and aesthetic therapies under clinical guidance, supported clients with pre- and post-treatment care, maintained strict hygiene and sterilisation standards, and ensured high client comfort.',
  },
  HOUSEKEEPING: {
    offer:
      'Your role will involve maintaining clinic cleanliness, sanitizing treatment rooms and common areas regularly, managing waste disposal and utility upkeep, and upholding clinic hygiene standards at all times.',
    experience:
      'During their tenure with us, {name} maintained thorough clinic cleanliness, regularly sanitized treatment rooms and common areas, supported waste disposal and utility upkeep, and upheld high clinic hygiene standards.',
  },
  LASER_TECHNICIAN: {
    offer:
      'Your role will involve performing laser procedures under medical supervision, verifying machine safety and operational readiness, adhering strictly to sterilisation and protective safety protocols, and delivering attentive client care.',
    experience:
      'During their tenure with us, {name} carried out laser procedures under medical supervision, ensured machine safety and readiness, strictly followed sterilisation and protection protocols, and provided attentive client care.',
  },
  NURSE: {
    offer:
      'Your role will involve assisting in clinical procedures, caring for patients and monitoring vitals, handling clinical equipment and medication support under doctor guidance, and maintaining accurate medical records and sterilisation protocols.',
    experience:
      'During their tenure with us, {name} assisted in clinical procedures, provided attentive patient care and vitals monitoring, handled clinical equipment and medication support under doctor guidance, and maintained accurate medical records.',
  },
  PHARMACIST: {
    offer:
      'Your role will involve managing pharmacy inventory and stock control, ensuring accurate dispensing of prescribed formulations, maintaining proper storage and expiry compliance, handling pharmacy billing and stock records, and offering clear medication guidance.',
    experience:
      'During their tenure with us, {name} managed pharmacy inventory and stock control, performed accurate dispensing of prescriptions, maintained strict storage and expiry compliance, handled pharmacy billing and records, and provided clear medication guidance.',
  },
};

function matchSingleDesignationToken(tokenLower = '') {
  const t = String(tokenLower || '').trim().toLowerCase();
  if (!t) return null;
  if (/(social\s*media|content\s*creator|\bsmm\b)/.test(t)) return 'SOCIAL_MEDIA';
  if (/(front\s*desk\s*manager|front\s*office\s*manager)/.test(t)) return 'FRONT_DESK_MANAGER';
  if (/(front\s*desk|receptionist|reception)/.test(t)) return 'FRONT_DESK';
  if (/(senior\s*manager|sr\.?\s*manager)/.test(t)) return 'SENIOR_MANAGER';
  if (/(clinic\s*staff\s*coordinator|staff\s*coordinator|clinic\s*coordinator|\bcoordinator\b)/.test(t)) {
    return 'COORDINATOR';
  }
  if (/(senior\s*therapist|sr\.?\s*therapist|senior\s*aesthetic)/.test(t)) return 'SENIOR_THERAPIST';
  if (/(skin\s*therapist|aesthetic\s*therapist|\btherapist\b)/.test(t)) return 'SKIN_THERAPIST';
  if (/(house\s*keep|housekeeping)/.test(t)) return 'HOUSEKEEPING';
  if (/(laser\s*tech|laser)/.test(t)) return 'LASER_TECHNICIAN';
  if (/\bnurse\b/.test(t)) return 'NURSE';
  if (/(pharmacist|pharmacy)/.test(t)) return 'PHARMACIST';
  if (/\bowner\b/.test(t)) return 'OWNER';
  if (/\bmanager\b/.test(t)) return 'MANAGER';
  return null;
}

export function resolveLetterDesignationProfileKeys(designation = '', role = '') {
  const desigRaw = String(designation || '').trim();
  const roleLower = String(role || '').trim().toLowerCase();
  const tokens = desigRaw
    .split(/[,;/|+&]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const keys = [];
  for (const tok of tokens) {
    const k = matchSingleDesignationToken(tok);
    if (k && !keys.includes(k)) keys.push(k);
  }
  if (keys.length === 0 && desigRaw) {
    const k = matchSingleDesignationToken(desigRaw);
    if (k && !keys.includes(k)) keys.push(k);
  }
  if (roleLower === 'senior manager' && !keys.includes('SENIOR_MANAGER')) {
    if (keys.length === 0) keys.push('SENIOR_MANAGER');
    else if (keys.includes('MANAGER')) {
      keys[keys.indexOf('MANAGER')] = 'SENIOR_MANAGER';
    }
  } else if (roleLower === 'coordinator' && keys.length === 0) {
    keys.push('COORDINATOR');
  } else if (roleLower === 'manager' && keys.length === 0) {
    keys.push('MANAGER');
  } else if (roleLower === 'owner' && keys.length === 0) {
    keys.push('OWNER');
  }
  return keys.length > 0 ? keys : ['DEFAULT'];
}

export function resolveLetterDesignationProfileKey(designation = '', role = '') {
  return resolveLetterDesignationProfileKeys(designation, role)[0] || 'DEFAULT';
}

export function getRoleSpecificLetterDuties(designation = '', role = '', candidateName = 'Employee', mode = 'offer') {
  const keys = resolveLetterDesignationProfileKeys(designation, role);
  const safeName = String(candidateName || 'Employee').trim() || 'Employee';
  const paragraphs = [];
  for (const key of keys) {
    const entry = ROLE_LETTER_PARAGRAPHS[key];
    if (mode === 'experience') {
      const raw = entry?.experience || DEFAULT_EXPERIENCE_LETTER_DUTIES;
      paragraphs.push(raw.replace(/\{name\}/g, safeName));
    } else {
      paragraphs.push(entry?.offer || DEFAULT_OFFER_LETTER_DUTIES);
    }
  }
  return paragraphs.join(' ');
}

export function canActorIssueOfferLetter(actorOrRole) {
  const role =
    typeof actorOrRole === 'string'
      ? actorOrRole.trim()
      : String(actorOrRole?.role || '').trim();
  return (SALARY_ROLE_RANK[role] || 0) >= (SALARY_ROLE_RANK[ROLES.COORDINATOR] || 2);
}

export const canActorIssueLetter = canActorIssueOfferLetter;

const ONES_WORDS = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS_WORDS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n) {
  if (n < 20) return ONES_WORDS[n];
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return ones ? `${TENS_WORDS[tens]} ${ONES_WORDS[ones]}` : TENS_WORDS[tens];
}

function threeDigitsToWords(n) {
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  const parts = [];
  if (hundreds > 0) parts.push(`${ONES_WORDS[hundreds]} Hundred`);
  if (rem > 0) parts.push(twoDigitsToWords(rem));
  return parts.join(' ');
}

export function formatIndianNumberWords(amount) {
  const num = Math.max(0, Math.round(Number(amount) || 0));
  if (num === 0) return 'Rupees Zero Only';
  const crores = Math.floor(num / 10000000);
  const lakhs = Math.floor((num % 10000000) / 100000);
  const thousands = Math.floor((num % 100000) / 1000);
  const rest = num % 1000;
  const parts = [];
  if (crores > 0) parts.push(`${threeDigitsToWords(crores)} Crore`);
  if (lakhs > 0) parts.push(`${twoDigitsToWords(lakhs)} Lakh`);
  if (thousands > 0) parts.push(`${twoDigitsToWords(thousands)} Thousand`);
  if (rest > 0) parts.push(threeDigitsToWords(rest));
  return `Rupees ${parts.join(' ')} Only`;
}

const LONG_MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function formatOrdinalLongDate(dateStr) {
  const ymd = normalizeDateToYmd(dateStr);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '-';
  const [y, m, d] = ymd.split('-').map(Number);
  const mod100 = d % 100;
  const suffix =
    mod100 >= 11 && mod100 <= 13
      ? 'th'
      : d % 10 === 1
      ? 'st'
      : d % 10 === 2
      ? 'nd'
      : d % 10 === 3
      ? 'rd'
      : 'th';
  const monthName = LONG_MONTH_NAMES[(m || 1) - 1] || 'January';
  return `${d}${suffix} ${monthName} ${y}`;
}

export function buildOfferLetterData(empOrInput = {}, overrides = {}) {
  const name = String(overrides.name ?? empOrInput?.name ?? '').trim() || 'Employee';
  const designationRaw =
    overrides.designation !== undefined
      ? String(overrides.designation || '').trim()
      : formatSlipDesignation(empOrInput?.role, empOrInput?.department);
  const designation = designationRaw && designationRaw !== '-' ? designationRaw : String(empOrInput?.role || 'Staff').trim();
  const reportingTo = String(overrides.reportingTo || 'Medical Director / Clinic Manager').trim() || 'Medical Director / Clinic Manager';
  const joinDateRaw = normalizeDateToYmd(overrides.joinDate ?? empOrInput?.joinDate) || getLocalTodayYmd();
  const joinDateFormatted = formatOrdinalLongDate(joinDateRaw);
  const salarySource = overrides.monthlySalary !== undefined ? overrides.monthlySalary : empOrInput?.monthlySalary;
  const monthlySalary = Math.max(0, Math.round(Number(salarySource) || 0));
  const salaryFormatted = `${toAsciiDigits(monthlySalary.toLocaleString('en-IN-u-nu-latn'))}/-`;
  const salaryWords = formatIndianNumberWords(monthlySalary);
  const autoDuties = getRoleSpecificLetterDuties(designation, empOrInput?.role, name, 'offer');
  const roleDuties =
    overrides.roleDuties !== undefined && String(overrides.roleDuties).trim()
      ? String(overrides.roleDuties).trim()
      : autoDuties;
  const signatoryName = String(overrides.signatoryName || 'Dr. Sampurna Verma').trim() || 'Dr. Sampurna Verma';
  const signatoryTitle = String(overrides.signatoryTitle || 'Medical Director').trim() || 'Medical Director';

  return {
    name,
    designation,
    reportingTo,
    joinDateRaw,
    joinDateFormatted,
    monthlySalary,
    salaryFormatted,
    salaryWords,
    roleDuties,
    signatoryName,
    signatoryTitle,
    clinicHeaderUpper: 'DERMA REDEFINED BY DR SAMPURNA',
    clinicName: 'Derma Redefined By Dr. Sampurna',
    clinicAddress: 'A64, G2, Ramprastha Colony, Ghaziabad, Uttar Pradesh – 201011, India',
  };
}

export function buildExperienceLetterData(empOrInput = {}, overrides = {}) {
  const name = String(overrides.name ?? empOrInput?.name ?? '').trim() || 'Employee';
  const designationRaw =
    overrides.designation !== undefined
      ? String(overrides.designation || '').trim()
      : formatSlipDesignation(empOrInput?.role, empOrInput?.department);
  const designation = designationRaw && designationRaw !== '-' ? designationRaw : String(empOrInput?.role || 'Staff').trim();
  const rawCode = String(overrides.empCode ?? empOrInput?.empCode ?? empOrInput?.displayId ?? empOrInput?.id ?? '').trim();
  const shplEmpId = formatShplEmpId(rawCode || 'EMP001');
  const todayYmd = getLocalTodayYmd();
  const joinDateRaw = normalizeDateToYmd(overrides.joinDate ?? empOrInput?.joinDate) || todayYmd;
  const lastWorkingDateRaw =
    normalizeDateToYmd(overrides.lastWorkingDate ?? empOrInput?.lastWorkingDate) || todayYmd;
  const issueDateRaw = normalizeDateToYmd(overrides.issueDate) || todayYmd;
  const joinDateFormatted = formatOrdinalLongDate(joinDateRaw);
  const lastWorkingDateFormatted = formatOrdinalLongDate(lastWorkingDateRaw);
  const issueDateFormatted = formatOrdinalLongDate(issueDateRaw);
  const autoExpDuties = getRoleSpecificLetterDuties(designation, empOrInput?.role, name, 'experience');
  const experienceDuties =
    overrides.experienceDuties !== undefined && String(overrides.experienceDuties).trim()
      ? String(overrides.experienceDuties).trim()
      : autoExpDuties;
  const conductNote =
    overrides.conductNote !== undefined && String(overrides.conductNote).trim()
      ? String(overrides.conductNote).trim()
      : DEFAULT_EXPERIENCE_CONDUCT_NOTE;
  const signatoryName = String(overrides.signatoryName || 'Dr. Sampurna Verma').trim() || 'Dr. Sampurna Verma';
  const signatoryTitle = String(overrides.signatoryTitle || 'Medical Director').trim() || 'Medical Director';

  return {
    name,
    shplEmpId,
    designation,
    joinDateRaw,
    joinDateFormatted,
    lastWorkingDateRaw,
    lastWorkingDateFormatted,
    issueDateRaw,
    issueDateFormatted,
    experienceDuties,
    conductNote,
    signatoryName,
    signatoryTitle,
    clinicHeaderUpper: 'DERMA REDEFINED BY DR SAMPURNA',
    clinicName: 'Derma Redefined By Dr. Sampurna',
    clinicAddress: 'A64, G2, Ramprastha Colony, Ghaziabad, Uttar Pradesh – 201011, India',
  };
}

export function filterLeavesForMonth(leaves = [], activeYm = '') {
  const ym = String(activeYm || '').trim();
  const list = Array.isArray(leaves) ? leaves : [];
  const m = ym.match(/^(\d{4})-(\d{2})$/);
  if (!m) return list;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const monthStart = `${ym}-01`;
  const monthEnd = `${ym}-${String(getDaysInMonth(year, month)).padStart(2, '0')}`;
  return list.filter((lv) => {
    const startYmd = normalizeDateToYmd(lv?.startDate || '');
    const endYmd = normalizeDateToYmd(lv?.endDate || lv?.startDate || '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(startYmd) && /^\d{4}-\d{2}-\d{2}$/.test(endYmd)) {
      return startYmd <= monthEnd && endYmd >= monthStart;
    }
    if (Number.isFinite(Number(lv?.year)) && Number.isFinite(Number(lv?.month))) {
      return Number(lv.year) === year && Number(lv.month) === month;
    }
    return false;
  });
}

export function filterAttendanceRequestsForMonth(requests = [], activeYm = '') {
  const ym = String(activeYm || '').trim();
  const list = Array.isArray(requests) ? requests : [];
  if (!/^\d{4}-\d{2}$/.test(ym)) return list;
  return list.filter((req) => normalizeDateToYmd(req?.date || '').startsWith(ym));
}

export const PASSWORD_STRENGTH_MIN_LEN = 8;
export const PASSWORD_STRENGTH_LEVELS = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong'];
export const PASSWORD_CRACK_TIMES = ['instantly', 'about 2 minutes', 'about 5 hours', 'about 9 months', 'centuries'];
export const PASSWORD_STRENGTH_RULES = [
  { id: 'length', label: `${PASSWORD_STRENGTH_MIN_LEN}+ characters`, short: `${PASSWORD_STRENGTH_MIN_LEN}+ chars` },
  { id: 'case', label: 'Upper & lowercase', short: 'Aa' },
  { id: 'number', label: 'A number', short: '0–9' },
  { id: 'symbol', label: 'A symbol', short: '#$@' },
];

const COMMON_WEAK_PASSWORDS = new Set([
  'password', 'passw0rd', 'qwerty', 'qwertyuiop', 'letmein', 'iloveyou', 'welcome', 'admin', 'monkey',
  'dragon', 'football', 'baseball', 'sunshine', 'princess', 'abc', 'abcdef', 'login', 'master', 'hello',
  'freedom', 'whatever', 'trustno1', 'superman', 'starwars', 'secret', '123456', '12345678',
]);

export function estimatePasswordStrength(pw = '') {
  const raw = String(pw ?? '');
  const rules = {
    length: raw.length >= PASSWORD_STRENGTH_MIN_LEN,
    case: /[a-z]/.test(raw) && /[A-Z]/.test(raw),
    number: /\d/.test(raw),
    symbol: /[^A-Za-z0-9]/.test(raw),
  };
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(raw)).length;
  const base = raw.toLowerCase().replace(/[^a-z]+$/g, '').replace(/^[^a-z]+/g, '');
  const common =
    raw.length > 0 &&
    (COMMON_WEAK_PASSWORDS.has(raw.toLowerCase()) ||
      COMMON_WEAK_PASSWORDS.has(base) ||
      /^(\d)\1+$/.test(raw) ||
      /^(0?123456789?0?|987654321)$/.test(raw));
  const allMet = Object.values(rules).every(Boolean);

  let fill = 0;
  if (raw.length) {
    fill =
      (Math.min(raw.length, 12) / 12) * 0.55 +
      Math.max(0, classes - 1) * 0.13 +
      (rules.length ? 0.09 : 0);
    if (allMet) fill = 1;
    fill = Math.max(0.08, Math.min(1, fill));
    if (common) fill = Math.min(fill, 0.12);
  }
  const level = !raw.length
    ? 0
    : common
    ? 0
    : allMet
    ? 4
    : fill < 0.25
    ? 0
    : fill < 0.45
    ? 1
    : fill < 0.68
    ? 2
    : 3;

  return {
    fill,
    level,
    label: PASSWORD_STRENGTH_LEVELS[level],
    crack: PASSWORD_CRACK_TIMES[level],
    rules,
    common,
    missing: PASSWORD_STRENGTH_RULES.filter((r) => !rules[r.id]).map((r) => r.id),
  };
}

export function suggestStrongPassword() {
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const pick = (s) => s[Math.floor(Math.random() * s.length)];
  const g1 = Array.from({ length: 4 }, () => pick(lower)).join('');
  const g2 = Array.from({ length: 4 }, () => pick(lower)).join('');
  const g3 = Array.from({ length: 4 }, () => pick(lower)).join('');
  return `${pick(upper)}${g1}-${g2}${pick(digits)}-${g3}#`;
}

export const MAX_UPLOAD_FILE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_UPLOAD_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'pdf'];

export function formatUploadSize(bytes = 0) {
  const b = Math.max(0, Number(bytes) || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round((b / 1024) * 10) / 10} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateUploadAttachmentFile(file) {
  const name = String(file?.name || '').trim();
  const size = Number(file?.size || 0);
  if (!name) {
    return { ok: false, error: 'Missing file name.' };
  }
  const extMatch = name.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? extMatch[1] : '';
  if (!ALLOWED_UPLOAD_EXTENSIONS.includes(ext)) {
    return {
      ok: false,
      error: `Unsupported file type ".${ext || '?'}". Allowed: PNG, JPG, WEBP, PDF.`,
    };
  }
  if (size <= 0) {
    return { ok: false, error: 'Selected file appears empty.' };
  }
  if (size > MAX_UPLOAD_FILE_BYTES) {
    return {
      ok: false,
      error: `File too large (${formatUploadSize(size)}). Max 5 MB allowed.`,
    };
  }
  return {
    ok: true,
    ext,
    sizeLabel: formatUploadSize(size),
  };
}

export function getProfileInitials(name = '') {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function buildStaffProfileCardSummary(empOrInput = {}, allEmployees = []) {
  const name = String(empOrInput?.name || '').trim();
  const displayId = String(empOrInput?.displayId || empOrInput?.id || '').trim();
  const role = String(empOrInput?.role || ROLES.STAFF).trim();
  const deptRaw = String(empOrInput?.department || 'Clinic Operations').trim() || 'Clinic Operations';
  const empCode =
    String(empOrInput?.empCode || '').trim().toUpperCase() ||
    (empOrInput?.id ? getEmployeeDisplayCode(empOrInput, allEmployees) : generateNextEmpCode(allEmployees));
  const shiftStart = String(empOrInput?.shiftStart || DEFAULT_SHIFT.shiftStart).trim() || DEFAULT_SHIFT.shiftStart;
  const shiftEnd = String(empOrInput?.shiftEnd || DEFAULT_SHIFT.shiftEnd).trim() || DEFAULT_SHIFT.shiftEnd;
  const weekOffDay = String(empOrInput?.weekOffDay || 'None').trim() || 'None';
  const joinDate = normalizeDateToYmd(empOrInput?.joinDate || '') || getLocalTodayYmd();
  return {
    name: name || 'New Staff Member',
    hasName: Boolean(name),
    initials: getProfileInitials(name),
    displayId: displayId || 'new.staff@dermaredefined',
    empCode,
    shplEmpId: formatShplEmpId(empCode),
    role,
    departments: deptRaw
      .split(/[,;/|+&]+/)
      .map((s) => s.trim())
      .filter(Boolean),
    shiftLabel: `${shiftStart} – ${shiftEnd}`,
    weekOffDay,
    joinDate,
    joinDateFormatted: formatOrdinalLongDate(joinDate),
  };
}

export const CHECKLIST_TRACK_LABELS = {
  THERAPIST: 'Therapist',
  NURSE: 'Nurse',
  HOUSEKEEPING: 'Housekeeping',
};

export function getAllowedChecklistTracksForUser(userOrRole, department = '') {
  const role =
    userOrRole && typeof userOrRole === 'object'
      ? String(userOrRole.role || '').trim()
      : String(userOrRole || '').trim();
  const dept =
    userOrRole && typeof userOrRole === 'object'
      ? String(userOrRole.department || '').trim()
      : String(department || '').trim();
  const combined = `${role} ${dept}`.toLowerCase();
  const tracks = [];
  if (/\btherapist\b|skin\s*therapist|senior\s*therapist/.test(combined)) {
    tracks.push('THERAPIST');
  }
  if (/\bnurse\b/.test(combined)) {
    tracks.push('NURSE');
  }
  if (/house\s*keep|housekeeping/.test(combined)) {
    tracks.push('HOUSEKEEPING');
  }
  return tracks;
}

export function getChecklistAccessMode(userOrRole, department = '') {
  if (!userOrRole) return 'none';
  const role =
    userOrRole && typeof userOrRole === 'object'
      ? String(userOrRole.role || '').trim()
      : String(userOrRole || '').trim();
  if ((SALARY_ROLE_RANK[role] || 0) >= (SALARY_ROLE_RANK[ROLES.MANAGER] || 3)) {
    return 'review';
  }
  const tracks = getAllowedChecklistTracksForUser(userOrRole, department);
  return tracks.length > 0 ? 'submit' : 'none';
}

export function canActorViewChecklistSection(userOrRole, department = '') {
  return getChecklistAccessMode(userOrRole, department) !== 'none';
}
