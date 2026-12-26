import {
  ATTENDANCE_TRACKED_ROLES,
  DEFAULT_EXPERIENCE_CONDUCT_NOTE,
  DEFAULT_EXPERIENCE_LETTER_DUTIES,
  DEFAULT_NATIONAL_HOLIDAY_SPECS,
  DEFAULT_OFFER_LETTER_DUTIES,
  DEFAULT_SHIFT,
  LEAVE_POLICY,
  ROLES,
  ROLE_LETTER_PARAGRAPHS,
  ROLE_RANK,
  ROLE_TO_VIS_KEY,
  SLIP_CORP_ADDRESS,
  SLIP_CORP_NAME,
  getIstTodayYmd,
} from './clinic-config';
import type {
  AttendanceRecord,
  ChecklistTrack,
  Employee,
  ExperienceLetterData,
  LeaveRequest,
  OfferLetterData,
  PasswordStrengthResult,
  PortalState,
  RegularizationRequest,
  Role,
  RoleVisibilityFlags,
  SessionUser,
  TenantBranding,
  UploadedAttachment,
} from './types';

function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function hashPasswordSync(password: string, salt = ''): string {
  // Deterministic lightweight SHA-like FNV/mix digest for pure browser + Node compatibility without external deps
  const input = `${salt}::${password}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i << 1);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  if (!storedHash) return false;
  return hashPasswordSync(password, salt) === storedHash;
}

export function normalizeDateToYmd(val?: string | null): string {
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
    const [dd, mm] = b > 12 && a <= 12 ? [b, a] : [a, b];
    return `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  }
  return s.slice(0, 10);
}

export function parseTimeToMinutes(hhmm?: string | null): number | null {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const parts = hhmm.trim().split(':');
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function calculateShiftHours(
  shiftStart = DEFAULT_SHIFT.shiftStart,
  shiftEnd = DEFAULT_SHIFT.shiftEnd
): number {
  const startMin = parseTimeToMinutes(shiftStart || DEFAULT_SHIFT.shiftStart);
  const endMin = parseTimeToMinutes(shiftEnd || DEFAULT_SHIFT.shiftEnd);
  if (startMin === null || endMin === null) return 9;
  let diff = endMin - startMin;
  if (diff <= 0) diff += 24 * 60;
  return round2(diff / 60);
}

/**
 * Calculates actual worked hours from checkIn to checkOut (including early-in and late-out).
 */
export function calculateWorkedHours(checkIn?: string, checkOut?: string): number {
  const inMin = parseTimeToMinutes(checkIn);
  const outMin = parseTimeToMinutes(checkOut);
  if (inMin === null || outMin === null) return 0;
  let diff = outMin - inMin;
  if (diff < 0) diff += 24 * 60;
  return round2(diff / 60);
}

export function formatCompactAmPm(hhmm?: string): string {
  const mins = parseTimeToMinutes(hhmm);
  if (mins === null) return '-';
  const h24 = Math.floor(mins / 60);
  const mm = mins % 60;
  const suffix = h24 >= 12 ? 'pm' : 'am';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return mm === 0 ? `${h12}${suffix}` : `${h12}:${String(mm).padStart(2, '0')}${suffix}`;
}

export function formatShiftRange12h(start?: string, end?: string): string {
  const s = formatCompactAmPm(start || DEFAULT_SHIFT.shiftStart).replace(/(am|pm)/i, (m) => ` ${m.toUpperCase()}`);
  const e = formatCompactAmPm(end || DEFAULT_SHIFT.shiftEnd).replace(/(am|pm)/i, (m) => ` ${m.toUpperCase()}`);
  return `${s} – ${e}`;
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function formatEmpCode(num: number): string {
  const n = Math.max(1, Math.floor(Number(num) || 1));
  return `EMP${String(n).padStart(3, '0')}`;
}

export function generateNextEmpCode(employees: Pick<Employee, 'empCode'>[] = []): string {
  let maxNum = 0;
  const used = new Set<string>();
  for (const emp of employees) {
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
  while (used.has(formatEmpCode(candidate))) candidate += 1;
  return formatEmpCode(candidate);
}

export function formatShplEmpId(rawCodeOrId = ''): string {
  const clean = String(rawCodeOrId || '').trim().toUpperCase();
  if (!clean) return 'SHPL-EMP-001';
  if (clean.startsWith('SHPL-')) return clean;
  const m = clean.match(/^EMP[-_]?(\d+)$/);
  if (m) return `SHPL-EMP-${m[1].padStart(3, '0')}`;
  return `SHPL-${clean}`;
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function parseHolidayDates(holidaysInput: string[] | string = []): string[] {
  const rawList = Array.isArray(holidaysInput)
    ? holidaysInput
    : String(holidaysInput || '').split(/[\s,;]+/);
  const seen = new Set<string>();
  for (const item of rawList) {
    const ymd = normalizeDateToYmd(item);
    if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) seen.add(ymd);
  }
  return [...seen].sort();
}

export function getHolidayLabel(dateStr: string, customLabels: Record<string, string> = {}): string {
  const ymd = normalizeDateToYmd(dateStr);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return 'National Holiday';
  if (customLabels[ymd]) return String(customLabels[ymd]).trim() || 'National Holiday';
  const mmdd = ymd.slice(5, 10);
  const std = DEFAULT_NATIONAL_HOLIDAY_SPECS.find((h) => h.mmdd === mmdd);
  return std ? std.name : 'National Holiday';
}

export function getFixedOccasionTargetDateForYear(occasionDateStr: string | undefined, year: number): string {
  const norm = normalizeDateToYmd(occasionDateStr);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(norm)) return '';
  let [, mStr, dStr] = norm.split('-');
  if (mStr === '02' && dStr === '29') {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    if (!isLeap) dStr = '28';
  }
  return `${year}-${mStr}-${dStr}`;
}

export function isOccasionOnDate(occasionDateStr: string | undefined, dateStr: string, joinDateStr = ''): boolean {
  const occYmd = normalizeDateToYmd(occasionDateStr);
  const targetYmd = normalizeDateToYmd(dateStr);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(occYmd) || !/^\d{4}-\d{2}-\d{2}$/.test(targetYmd)) return false;
  const joinYmd = normalizeDateToYmd(joinDateStr);
  if (/^\d{4}-\d{2}-\d{2}$/.test(joinYmd) && targetYmd < joinYmd) return false;
  const targetYear = Number(targetYmd.slice(0, 4));
  return getFixedOccasionTargetDateForYear(occYmd, targetYear) === targetYmd;
}

export function isScheduledWeekOffDate(emp: Pick<Employee, 'weekOffDay' | 'joinDate'>, dateStr: string): boolean {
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

export interface GraceEntry {
  withinGrace: boolean;
  graced: boolean;
  graceExhausted: boolean;
  exceedGrace: boolean;
  graceNumber: number;
  usedBefore: number;
  triggersHalfDay: boolean;
  rawLateMinutes: number;
}

export function buildMonthlyGraceMap(
  emp: Pick<Employee, 'id' | 'shiftStart'>,
  attendance: AttendanceRecord[] = [],
  graceMinutes = DEFAULT_SHIFT.gracePeriodMinutes
): { byDate: Map<string, GraceEntry>; usedByMonth: Record<string, number> } {
  const byDate = new Map<string, GraceEntry>();
  const usedByMonth: Record<string, number> = {};
  if (!emp) return { byDate, usedByMonth };

  const empLower = String(emp.id || '').trim().toLowerCase();
  const shiftStartMin = parseTimeToMinutes(emp.shiftStart || DEFAULT_SHIFT.shiftStart);
  const grace = Math.max(0, Number(graceMinutes ?? 15));
  const maxChances = DEFAULT_SHIFT.MAX_MONTHLY_GRACE_CHANCES;

  const records = attendance
    .filter((r) => String(r?.empId || '').trim().toLowerCase() === empLower)
    .map((r) => ({ rec: r, ymd: normalizeDateToYmd(r.date) }))
    .filter((item) => /^\d{4}-\d{2}-\d{2}$/.test(item.ymd))
    .sort((a, b) => a.ymd.localeCompare(b.ymd));

  for (const { rec, ymd } of records) {
    if (rec.manualOverrideStatus || rec.status === 'LEAVE_OFF' || rec.status === 'WEEK_OFF') continue;
    const inMin = parseTimeToMinutes(rec.checkIn);
    if (inMin === null || shiftStartMin === null) continue;
    const rawLate = Math.max(0, inMin - shiftStartMin);
    if (rawLate <= 0) continue;

    const ym = ymd.slice(0, 7);
    const usedBefore = usedByMonth[ym] || 0;
    if (rawLate > grace) {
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
  emp: Pick<Employee, 'shiftStart'>,
  rec: Partial<AttendanceRecord> | null | undefined,
  graceMinutes = DEFAULT_SHIFT.gracePeriodMinutes,
  graceEntry: GraceEntry | null = null
) {
  const shiftStart = emp?.shiftStart || DEFAULT_SHIFT.shiftStart;
  const shiftStartMin = parseTimeToMinutes(shiftStart);
  const inMin = parseTimeToMinutes(rec?.checkIn);
  const rawLateMinutes =
    inMin !== null && shiftStartMin !== null ? Math.max(0, inMin - shiftStartMin) : 0;
  const isWorkStatus = rec?.status === 'PRESENT' || rec?.status === 'HALF_DAY';
  const exempt = Boolean(rec?.manualOverrideStatus);

  let graced = false;
  let graceExhausted = false;
  let exceedGrace = false;
  let triggersHalfDay = false;

  if (isWorkStatus && !exempt && rawLateMinutes > 0) {
    if (graceEntry) {
      graced = graceEntry.graced;
      graceExhausted = graceEntry.graceExhausted;
      exceedGrace = graceEntry.exceedGrace;
      triggersHalfDay = graceEntry.triggersHalfDay;
    } else if (rawLateMinutes > graceMinutes) {
      exceedGrace = true;
      triggersHalfDay = true;
    }
  }

  const isLate = Boolean(isWorkStatus && !exempt && (exceedGrace || graceExhausted));
  return {
    isLate,
    lateMinutes: isLate ? rawLateMinutes : 0,
    rawLateMinutes,
    graced,
    triggersHalfDay,
  };
}

export function isExplicitNoCompOffRecord(rec?: Partial<AttendanceRecord> | null): boolean {
  return Boolean(
    rec?.manualOverrideStatus === 'PRESENT' &&
      rec?.workedOnWeekOff !== true &&
      Number(rec?.compOffEarned || 0) <= 0
  );
}

export function resolveLeaveDisplayCategory(lv?: LeaveRequest | null): string {
  if (!lv) return 'LEAVE_OFF';
  if (lv.type === 'CO') return 'CO';
  if (lv.type === 'EL') return 'EL';
  if (lv.type === 'BL') return 'BL';
  if (lv.type === 'AL') return 'AL';
  if (lv.type === 'LWP') {
    return Number(lv.days) === 0.5 || lv.durationMode === 'HALF' ? 'HALF_DAY' : 'LEAVE_OFF';
  }
  return 'SL';
}

export function resolveEffectiveCycleCutoff(
  cycleMonth: string,
  todayYmd = getIstTodayYmd()
): string {
  const m = String(cycleMonth || '').trim().match(/^(\d{4})-(\d{2})$/);
  if (!m) return todayYmd;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const currentYm = todayYmd.slice(0, 7);
  if (cycleMonth < currentYm) {
    return `${cycleMonth}-${String(getDaysInMonth(year, month)).padStart(2, '0')}`;
  }
  if (cycleMonth > currentYm) {
    return `${cycleMonth}-00`;
  }
  return todayYmd;
}

export function getStaffCounts(employees: Employee[] = []) {
  const totalActive = employees.length;
  const trackedCount = employees.filter((e) => ATTENDANCE_TRACKED_ROLES.includes(e.role)).length;
  const exemptCount = Math.max(0, totalActive - trackedCount);
  return { totalActive, trackedCount, exemptCount };
}

export function evaluateShiftAttendanceStatus(
  emp: Employee,
  rec: AttendanceRecord | null | undefined,
  approvedLeave: LeaveRequest | null = null,
  cutoffDate = getIstTodayYmd(),
  graceMinutes = DEFAULT_SHIFT.gracePeriodMinutes,
  graceEntry: GraceEntry | null = null
): string {
  if (!rec) return approvedLeave ? resolveLeaveDisplayCategory(approvedLeave) : 'LEAVE_OFF';
  if (rec.manualOverrideStatus) return rec.manualOverrideStatus;
  if (rec.status === 'WEEK_OFF') return 'WEEK_OFF';
  if (rec.status === 'LEAVE_OFF') return approvedLeave ? resolveLeaveDisplayCategory(approvedLeave) : 'LEAVE_OFF';
  if (!rec.checkIn && !rec.checkOut) return approvedLeave ? resolveLeaveDisplayCategory(approvedLeave) : 'LEAVE_OFF';

  const recYmd = normalizeDateToYmd(rec.date);
  if (rec.checkIn && !rec.checkOut && cutoffDate && recYmd && recYmd < cutoffDate) {
    return 'LEAVE_OFF';
  }
  if (rec.status === 'HALF_DAY') return 'HALF_DAY';

  const shiftEndMin = parseTimeToMinutes(emp.shiftEnd || DEFAULT_SHIFT.shiftEnd);
  const shiftHours = calculateShiftHours(emp.shiftStart, emp.shiftEnd);
  const inMin = parseTimeToMinutes(rec.checkIn);
  const outMin = parseTimeToMinutes(rec.checkOut);

  if (inMin !== null) {
    const lateInfo = evaluateShiftLateInfo(emp, rec, graceMinutes, graceEntry);
    if (lateInfo.triggersHalfDay) return 'HALF_DAY';
  }
  if (inMin !== null && outMin !== null) {
    const worked = calculateWorkedHours(rec.checkIn, rec.checkOut);
    if (worked < shiftHours * 0.35) return 'LEAVE_OFF';
    const earlyOut = shiftEndMin !== null ? shiftEndMin - outMin : 0;
    if (earlyOut > 120 || worked < shiftHours * 0.65) return 'HALF_DAY';
  }
  return 'PRESENT';
}

export interface DayCellResult {
  dateStr: string;
  empty: boolean;
  beforeJoin?: boolean;
  isFuture?: boolean;
  category?: string;
  unitLabel?: string;
  titleText?: string;
  inTime?: string;
  outTime?: string;
  isLate?: boolean;
  lateMinutes?: number;
  earnedCompOff?: boolean;
}

/**
 * Resolves a single calendar cell for an employee:
 * - Pre-joining dates (< joinDate): blank (Nil)
 * - Today (when unpunched) & future dates (> cutoffDate) without explicit punch/leave: blank
 */
export function resolveDayAttendanceCell(
  employee: Employee,
  dateStr: string,
  rec: AttendanceRecord | null | undefined,
  approvedLeave: LeaveRequest | null | undefined,
  options: {
    cutoffDate?: string;
    holidays?: string[];
    holidayLabels?: Record<string, string>;
    graceMinutes?: number;
    graceEntry?: GraceEntry | null;
  } = {}
): DayCellResult {
  const todayIst = getIstTodayYmd();
  const cutoffDate = options.cutoffDate ?? todayIst;
  const holidays = parseHolidayDates(options.holidays || []);
  const holidayLabels = options.holidayLabels || {};
  const graceMinutes = options.graceMinutes ?? DEFAULT_SHIFT.gracePeriodMinutes;
  const graceEntry = options.graceEntry || null;

  const joinYmd = normalizeDateToYmd(employee?.joinDate || '');
  const isBeforeJoin = Boolean(joinYmd && dateStr < joinYmd);
  const isFutureDate = Boolean(cutoffDate && dateStr > cutoffDate);
  const isUnpunchedToday = dateStr === todayIst && dateStr === cutoffDate;

  if (isBeforeJoin && !rec && !approvedLeave) {
    return { dateStr, empty: true, beforeJoin: true };
  }
  if ((isFutureDate || isUnpunchedToday) && !rec && !approvedLeave) {
    return { dateStr, empty: true, isFuture: true };
  }

  const scheduledWo = isScheduledWeekOffDate(employee, dateStr);
  const isHoliday = holidays.includes(dateStr);
  const isBirthday = isOccasionOnDate(employee?.dob, dateStr, employee?.joinDate);
  const isAnniv = isOccasionOnDate(employee?.anniversaryDate, dateStr, employee?.joinDate);

  if (!rec && !approvedLeave) {
    if (isHoliday) {
      return {
        dateStr,
        empty: false,
        category: 'NH',
        titleText: getHolidayLabel(dateStr, holidayLabels),
        inTime: '',
        outTime: '',
      };
    }
    if (scheduledWo) {
      return { dateStr, empty: false, category: 'WEEK_OFF', inTime: '', outTime: '' };
    }
    if (isBirthday || isAnniv) {
      return {
        dateStr,
        empty: false,
        category: isBirthday ? 'BL' : 'AL',
        titleText: isBirthday ? 'Birthday Leave (Paid)' : 'Anniversary Leave (Paid)',
        inTime: '',
        outTime: '',
      };
    }
    return {
      dateStr,
      empty: false,
      category: 'LEAVE_OFF',
      titleText: 'Absent / Missing Punch (L)',
      inTime: '',
      outTime: '',
    };
  }

  const rawCategory = rec
    ? evaluateShiftAttendanceStatus(employee, rec, approvedLeave ?? null, cutoffDate, graceMinutes, graceEntry)
    : resolveLeaveDisplayCategory(approvedLeave ?? null);

  const category =
    rawCategory === 'LEAVE_OFF' && !isHoliday && !scheduledWo
      ? isBirthday
        ? 'BL'
        : isAnniv
        ? 'AL'
        : rawCategory
      : rawCategory;

  const isHalf =
    category === 'HALF_DAY' ||
    rec?.durationUnits === 0.5 ||
    (approvedLeave && Number(approvedLeave.days) === 0.5);

  const lateInfo = evaluateShiftLateInfo(
    employee,
    { ...(rec || {}), status: category as AttendanceRecord['status'], checkIn: rec?.checkIn || '' },
    graceMinutes,
    graceEntry
  );

  const earnedCompOff =
    (category === 'PRESENT' || category === 'HALF_DAY') &&
    !isExplicitNoCompOffRecord(rec) &&
    (rec?.workedOnWeekOff === true || Number(rec?.compOffEarned || 0) > 0 || scheduledWo || isHoliday);

  return {
    dateStr,
    empty: false,
    category,
    unitLabel: isHalf && category !== 'HALF_DAY' ? '0.5d' : '',
    titleText: rec?.antiSpoofNotes || (rec?.shiftCode ? `Shift: ${rec.shiftCode}` : ''),
    inTime: rec?.checkIn || '',
    outTime: rec?.checkOut || '',
    isLate: lateInfo.isLate,
    lateMinutes: lateInfo.lateMinutes,
    earnedCompOff,
  };
}

function getEligibleMonthsInYear(joinDateStr: string | undefined, year: number, upToMonth: number): number {
  if (!joinDateStr) return upToMonth;
  const parsed = new Date(`${normalizeDateToYmd(joinDateStr)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return upToMonth;
  const joinYear = parsed.getFullYear();
  const joinMonth = parsed.getMonth() + 1;
  if (joinYear > year) return 0;
  if (joinYear < year) return upToMonth;
  if (joinMonth > upToMonth) return 0;
  return upToMonth - joinMonth + 1;
}

export function calculateCompOffSummary(
  employee: Employee,
  attendance: AttendanceRecord[] = [],
  leaves: LeaveRequest[] = [],
  year = 2026,
  holidays: string[] = []
) {
  const empIdLower = String(employee.id).toLowerCase();
  const holidayList = parseHolidayDates(holidays);
  let earnedCompOff = 0;

  for (const rec of attendance) {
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

  const usedCompOff = leaves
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

export function calculateLeaveBalances(
  employee: Employee,
  leaves: LeaveRequest[] = [],
  year = 2026,
  month = 12,
  attendance: AttendanceRecord[] = [],
  holidays: string[] = []
) {
  const empIdLower = String(employee.id).toLowerCase();
  const empLeaves = leaves.filter(
    (lv) => String(lv.empId).toLowerCase() === empIdLower && lv.status === 'APPROVED'
  );

  const eligibleMonths = getEligibleMonthsInYear(employee.joinDate, year, month);
  const accruedEL = round2(eligibleMonths * LEAVE_POLICY.EL_PER_MONTH);
  const usedEL = round2(
    empLeaves
      .filter((lv) => Number(lv.year) === year && lv.type === 'EL')
      .reduce((s, lv) => s + Number(lv.days || 0), 0)
  );
  const usedSL = round2(
    empLeaves
      .filter((lv) => Number(lv.year) === year && lv.type === 'SL')
      .reduce((s, lv) => s + Number(lv.days || 0), 0)
  );
  const compOff = calculateCompOffSummary(employee, attendance, leaves, year, holidays);

  return {
    accruedEL,
    usedEL,
    remainingEL: Math.max(0, round2(accruedEL - usedEL)),
    slQuota: LEAVE_POLICY.SL_PER_YEAR,
    usedSL,
    remainingSL: Math.max(0, round2(LEAVE_POLICY.SL_PER_YEAR - usedSL)),
    earnedCompOff: compOff.earnedCompOff,
    usedCompOff: compOff.usedCompOff,
    remainingCompOff: compOff.remainingCompOff,
  };
}

export interface MonthlySalaryReportRow {
  empId: string;
  empCode: string;
  rawId: string;
  name: string;
  role: Role;
  department: string;
  shiftStart: string;
  shiftEnd: string;
  weekOffDay: string;
  joinDate: string;
  year: number;
  month: number;
  daysInMonth: number;
  presentDays: number;
  fullPresentDays: number;
  halfDays: number;
  weekOffDays: number;
  nationalHolidayDays: number;
  lateDays: number;
  totalLateMinutes: number;
  compOffEarnedInMonth: number;
  totalOffs: number;
  approvedEL: number;
  approvedSL: number;
  approvedCO: number;
  approvedBL: number;
  approvedAL: number;
  approvedLWP: number;
  salaryCutDays: number;
  presentExpectedHours: number;
  actualWorkedHours: number;
  diffHours: number;
  monthlySalary: number;
  perDaySalary: number;
  deductionAmount: number;
  netPayable: number;
}

/**
 * Clinic Payroll & Working Hours Engine:
 * - P-only working hours (includes early-in & late-out; non-P days excluded)
 * - Pre-joining dates (Nil), today (when unpunched), & future dates (> cutoffDate) blank / not absent
 * - Formula: Salary Cut = max(0, Total Offs - Paid Coverage)
 */
export function calculateMonthlySalaryReport(
  employee: Employee,
  attendance: AttendanceRecord[],
  leaves: LeaveRequest[],
  year: number,
  month: number,
  options: {
    cutoffDate?: string;
    gracePeriodMinutes?: number;
    holidays?: string[];
  } = {}
): MonthlySalaryReportRow {
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const empIdLower = String(employee.id).toLowerCase();
  const dailyShiftHours = calculateShiftHours(employee.shiftStart, employee.shiftEnd);
  const graceMinutes = options.gracePeriodMinutes ?? DEFAULT_SHIFT.gracePeriodMinutes;
  const holidays = parseHolidayDates(options.holidays || []);
  const todayIst = getIstTodayYmd();
  const cutoffDate = options.cutoffDate ?? resolveEffectiveCycleCutoff(ym, todayIst);
  const joinYmd = normalizeDateToYmd(employee.joinDate);

  const empAttendance = attendance.filter(
    (rec) =>
      String(rec.empId).toLowerCase() === empIdLower &&
      normalizeDateToYmd(rec.date).startsWith(ym)
  );
  const graceMap = buildMonthlyGraceMap(employee, empAttendance, graceMinutes);
  const approvedLeavesInMonth = leaves.filter(
    (lv) =>
      String(lv.empId).toLowerCase() === empIdLower &&
      lv.status === 'APPROVED' &&
      Number(lv.year) === year &&
      Number(lv.month) === month
  );

  let presentDays = 0;
  let fullPresentDays = 0;
  let halfDays = 0;
  let explicitWeekOffDays = 0;
  let lateDays = 0;
  let totalLateMinutes = 0;
  let compOffEarnedInMonth = 0;
  let recordedOffs = 0;
  let presentExpectedHours = 0;
  let actualWorkedHours = 0;

  const offByDate = new Map<string, number>();
  const attByDate = new Map<string, AttendanceRecord>();

  for (const rec of empAttendance) {
    const recYmd = normalizeDateToYmd(rec.date);
    attByDate.set(recYmd, rec);
    const graceEntry = graceMap.byDate.get(recYmd) || null;
    const approvedOnDate = approvedLeavesInMonth.find(
      (lv) =>
        normalizeDateToYmd(lv.startDate) <= recYmd &&
        normalizeDateToYmd(lv.endDate || lv.startDate) >= recYmd
    );
    let effectiveStatus = rec.status;
    if (!rec.manualOverrideStatus && (rec.status === 'PRESENT' || rec.status === 'HALF_DAY')) {
      const evaluated = evaluateShiftAttendanceStatus(
        employee,
        rec,
        approvedOnDate ?? null,
        cutoffDate,
        graceMinutes,
        graceEntry
      );
      if (evaluated === 'LEAVE_OFF' || evaluated === 'HALF_DAY' || evaluated === 'PRESENT') {
        effectiveStatus = evaluated;
      }
    }

    if (effectiveStatus === 'PRESENT') {
      fullPresentDays += 1;
      presentDays += 1;
      // P-only expected hours & actual worked hours (including early-in & late-out)
      presentExpectedHours += dailyShiftHours;
      const hasBoth = parseTimeToMinutes(rec.checkIn) !== null && parseTimeToMinutes(rec.checkOut) !== null;
      actualWorkedHours += hasBoth
        ? calculateWorkedHours(rec.checkIn, rec.checkOut)
        : dailyShiftHours;
    } else if (effectiveStatus === 'HALF_DAY') {
      halfDays += 1;
      presentDays += 0.5;
    } else if (effectiveStatus === 'WEEK_OFF') {
      explicitWeekOffDays += 1;
    }

    if (effectiveStatus === 'PRESENT' || effectiveStatus === 'HALF_DAY') {
      const lateInfo = evaluateShiftLateInfo(
        employee,
        { ...rec, status: effectiveStatus },
        graceMinutes,
        graceEntry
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
  let uncoveredLeaveOffs = 0;

  for (const lv of approvedLeavesInMonth) {
    const days = Number(lv.days || 0);
    if (lv.type === 'EL') approvedEL += days;
    if (lv.type === 'SL') approvedSL += days;
    if (lv.type === 'CO') approvedCO += days;
    if (lv.type === 'BL') approvedBL += days;
    if (lv.type === 'AL') approvedAL += days;
    if (lv.type === 'LWP') approvedLWP += days;

    let recordedInSpan = 0;
    for (const [dateStr, units] of offByDate.entries()) {
      if (dateStr >= lv.startDate && dateStr <= lv.endDate) recordedInSpan += units;
    }
    if (recordedInSpan < days) uncoveredLeaveOffs += days - recordedInSpan;
  }

  const daysInMonth = getDaysInMonth(year, month);
  let autoWeekOffDays = 0;
  let nationalHolidayDays = 0;
  let autoOccasionCoveredOffs = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${ym}-${String(d).padStart(2, '0')}`;
    const isBeforeJoin = Boolean(joinYmd && dateStr < joinYmd);
    const isFutureDate = Boolean(cutoffDate && dateStr > cutoffDate);
    const isUnpunchedToday = dateStr === todayIst && dateStr === cutoffDate;
    if (isBeforeJoin || isFutureDate || isUnpunchedToday) continue;

    const isBDay = isOccasionOnDate(employee.dob, dateStr, employee.joinDate);
    const isAnniv = isOccasionOnDate(employee.anniversaryDate, dateStr, employee.joinDate);
    const hasApprovedBL = approvedLeavesInMonth.some(
      (lv) => lv.type === 'BL' && lv.startDate <= dateStr && (lv.endDate || lv.startDate) >= dateStr
    );
    const hasApprovedAL = approvedLeavesInMonth.some(
      (lv) => lv.type === 'AL' && lv.startDate <= dateStr && (lv.endDate || lv.startDate) >= dateStr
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
      (lv) => lv.startDate <= dateStr && (lv.endDate || lv.startDate) >= dateStr
    );
    const isHol = holidays.includes(dateStr);
    const isWo = isScheduledWeekOffDate(employee, dateStr);
    if (!hasApprovedLv && !occasionActiveToday) {
      if (isWo || isHol) {
        autoWeekOffDays += 1;
        if (isHol) nationalHolidayDays += 1;
      } else {
        recordedOffs += 1;
        offByDate.set(dateStr, (offByDate.get(dateStr) || 0) + 1);
      }
    }
  }

  const totalOffs = round2(recordedOffs + uncoveredLeaveOffs);
  const manualBL = approvedLeavesInMonth
    .filter((lv) => lv.type === 'BL')
    .reduce((s, lv) => s + Number(lv.days || 0), 0);
  const manualAL = approvedLeavesInMonth
    .filter((lv) => lv.type === 'AL')
    .reduce((s, lv) => s + Number(lv.days || 0), 0);
  const paidCoverage = round2(
    approvedEL + approvedSL + approvedCO + manualBL + manualAL + autoOccasionCoveredOffs
  );
  const salaryCutDays = Math.max(0, round2(totalOffs - paidCoverage));
  const monthlySalary = Number(employee.monthlySalary || 0);
  const dailyRate = daysInMonth > 0 ? monthlySalary / daysInMonth : 0;
  const deductionAmount = Math.round(salaryCutDays * dailyRate);
  const netPayable = Math.max(0, Math.round(monthlySalary - deductionAmount));

  presentExpectedHours = round2(presentExpectedHours);
  actualWorkedHours = round2(actualWorkedHours);

  return {
    empId: employee.displayId || employee.id,
    empCode: employee.empCode,
    rawId: employee.id,
    name: employee.name,
    role: employee.role,
    department: employee.department || '-',
    shiftStart: employee.shiftStart || DEFAULT_SHIFT.shiftStart,
    shiftEnd: employee.shiftEnd || DEFAULT_SHIFT.shiftEnd,
    weekOffDay: employee.weekOffDay || 'None',
    joinDate: employee.joinDate || '-',
    year,
    month,
    daysInMonth,
    presentDays: round2(presentDays),
    fullPresentDays,
    halfDays,
    weekOffDays: explicitWeekOffDays + autoWeekOffDays,
    nationalHolidayDays,
    lateDays,
    totalLateMinutes,
    compOffEarnedInMonth: round2(compOffEarnedInMonth),
    totalOffs,
    approvedEL: round2(approvedEL),
    approvedSL: round2(approvedSL),
    approvedCO: round2(approvedCO),
    approvedBL: round2(approvedBL),
    approvedAL: round2(approvedAL),
    approvedLWP: round2(approvedLWP),
    salaryCutDays,
    presentExpectedHours,
    actualWorkedHours,
    diffHours: round2(actualWorkedHours - presentExpectedHours),
    monthlySalary,
    perDaySalary: round2(dailyRate),
    deductionAmount,
    netPayable,
  };
}

export function filterLeavesForMonth(leaves: LeaveRequest[] = [], activeYm = ''): LeaveRequest[] {
  const ym = String(activeYm || '').trim();
  const m = ym.match(/^(\d{4})-(\d{2})$/);
  if (!m) return leaves;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const monthStart = `${ym}-01`;
  const monthEnd = `${ym}-${String(getDaysInMonth(year, month)).padStart(2, '0')}`;
  return leaves.filter((lv) => {
    const s = normalizeDateToYmd(lv.startDate);
    const e = normalizeDateToYmd(lv.endDate || lv.startDate);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s) && /^\d{4}-\d{2}-\d{2}$/.test(e)) {
      return s <= monthEnd && e >= monthStart;
    }
    return Number(lv.year) === year && Number(lv.month) === month;
  });
}

export function filterAttendanceRequestsForMonth(
  requests: RegularizationRequest[] = [],
  activeYm = ''
): RegularizationRequest[] {
  const ym = String(activeYm || '').trim();
  if (!/^\d{4}-\d{2}$/.test(ym)) return requests;
  return requests.filter((req) => normalizeDateToYmd(req.date).startsWith(ym));
}

export function calculateSalarySlipBreakdown(
  row: MonthlySalaryReportRow,
  overrides: { performanceIncentive?: number; salaryAdvance?: number; otherDeductions?: number } = {}
) {
  const totalWorkingDays = Math.max(0, row.daysInMonth);
  const lopDays = Math.max(0, Math.round(row.salaryCutDays * 10) / 10);
  const paidDays = Math.max(0, Math.round((totalWorkingDays - lopDays) * 10) / 10);
  const basicSalary = Math.max(0, Math.round(row.monthlySalary));
  const perDaySalary = row.perDaySalary;
  const performanceIncentive = Math.max(0, Math.round(Number(overrides.performanceIncentive || 0)));
  const grossEarningsA = Math.round(basicSalary + performanceIncentive);
  const leaveDeductionLop = Math.max(0, Math.round(row.deductionAmount));
  const salaryAdvance = Math.max(0, Math.round(Number(overrides.salaryAdvance || 0)));
  const otherDeductions = Math.max(0, Math.round(Number(overrides.otherDeductions || 0)));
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

export function formatAsciiInr(amount: number, decimals = 0): string {
  const num = Number(amount || 0);
  const formatted = num.toLocaleString('en-IN-u-nu-latn', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `₹${formatted}`;
}

export function formatSlipDesignation(role?: string, department?: string): string {
  const d = String(department || '').trim();
  const r = String(role || '').trim();
  if (d && d !== '-' && d.toLowerCase() !== r.toLowerCase()) return d;
  return r || 'Staff';
}

const ONES_WORDS = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS_WORDS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES_WORDS[n];
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return ones ? `${TENS_WORDS[tens]} ${ONES_WORDS[ones]}` : TENS_WORDS[tens];
}

function threeDigitsToWords(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  const parts: string[] = [];
  if (hundreds > 0) parts.push(`${ONES_WORDS[hundreds]} Hundred`);
  if (rem > 0) parts.push(twoDigitsToWords(rem));
  return parts.join(' ');
}

export function formatIndianNumberWords(amount: number): string {
  const num = Math.max(0, Math.round(Number(amount) || 0));
  if (num === 0) return 'Rupees Zero Only';
  const crores = Math.floor(num / 10000000);
  const lakhs = Math.floor((num % 10000000) / 100000);
  const thousands = Math.floor((num % 100000) / 1000);
  const rest = num % 1000;
  const parts: string[] = [];
  if (crores > 0) parts.push(`${threeDigitsToWords(crores)} Crore`);
  if (lakhs > 0) parts.push(`${twoDigitsToWords(lakhs)} Lakh`);
  if (thousands > 0) parts.push(`${twoDigitsToWords(thousands)} Thousand`);
  if (rest > 0) parts.push(threeDigitsToWords(rest));
  return `Rupees ${parts.join(' ')} Only`;
}

const LONG_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function formatOrdinalLongDate(dateStr?: string): string {
  const ymd = normalizeDateToYmd(dateStr);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '-';
  const [y, m, d] = ymd.split('-').map(Number);
  const mod100 = d % 100;
  const suffix =
    mod100 >= 11 && mod100 <= 13 ? 'th'
    : d % 10 === 1 ? 'st'
    : d % 10 === 2 ? 'nd'
    : d % 10 === 3 ? 'rd'
    : 'th';
  return `${d}${suffix} ${LONG_MONTH_NAMES[(m || 1) - 1] || 'January'} ${y}`;
}

function matchSingleDesignationToken(tokenLower = ''): string | null {
  const t = tokenLower.trim().toLowerCase();
  if (!t) return null;
  if (/(social\s*media|content\s*creator|\bsmm\b)/.test(t)) return 'SOCIAL_MEDIA';
  if (/(front\s*desk\s*manager|front\s*office\s*manager)/.test(t)) return 'FRONT_DESK_MANAGER';
  if (/(front\s*desk|receptionist|reception)/.test(t)) return 'FRONT_DESK';
  if (/(senior\s*manager|sr\.?\s*manager)/.test(t)) return 'SENIOR_MANAGER';
  if (/(clinic\s*staff\s*coordinator|staff\s*coordinator|clinic\s*coordinator|\bcoordinator\b)/.test(t)) return 'COORDINATOR';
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

export function resolveLetterDesignationProfileKeys(designation = '', role = ''): string[] {
  const desigRaw = String(designation || '').trim();
  const roleLower = String(role || '').trim().toLowerCase();
  const tokens = desigRaw.split(/[,;/|+&]+/).map((s) => s.trim()).filter(Boolean);
  const keys: string[] = [];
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
    else if (keys.includes('MANAGER')) keys[keys.indexOf('MANAGER')] = 'SENIOR_MANAGER';
  } else if (roleLower === 'coordinator' && keys.length === 0) keys.push('COORDINATOR');
  else if (roleLower === 'manager' && keys.length === 0) keys.push('MANAGER');
  else if (roleLower === 'owner' && keys.length === 0) keys.push('OWNER');
  return keys.length > 0 ? keys : ['DEFAULT'];
}

export function getRoleSpecificLetterDuties(
  designation = '',
  role = '',
  candidateName = 'Employee',
  mode: 'offer' | 'experience' = 'offer'
): string {
  const keys = resolveLetterDesignationProfileKeys(designation, role);
  const safeName = String(candidateName || 'Employee').trim() || 'Employee';
  return keys
    .map((key) => {
      const entry = ROLE_LETTER_PARAGRAPHS[key];
      if (mode === 'experience') {
        const raw = entry?.experience || DEFAULT_EXPERIENCE_LETTER_DUTIES;
        return raw.replace(/\{name\}/g, safeName);
      }
      return entry?.offer || DEFAULT_OFFER_LETTER_DUTIES;
    })
    .join(' ');
}

export function canActorIssueLetter(role?: Role | string): boolean {
  return (ROLE_RANK[(role as Role) || 'Staff'] || 0) >= ROLE_RANK.Coordinator;
}

export function canActorViewTargetSalary(
  actor: Pick<SessionUser, 'id' | 'role'> | null,
  target: { id?: string; rawId?: string; role?: Role },
  hasShowSalaryPerm = false
): boolean {
  if (!actor || !target) return false;
  const actorId = String(actor.id || '').toLowerCase();
  const targetId = String(target.id || target.rawId || '').toLowerCase();
  const isSelf = Boolean(actorId && targetId && actorId === targetId);
  if (actor.role === 'Super Admin') return target.role !== 'Super Admin' || isSelf;
  if (actor.role === 'Staff') return isSelf;
  if (!hasShowSalaryPerm) return isSelf;
  if (actor.role === 'Owner') return target.role !== 'Super Admin';
  return isSelf || (ROLE_RANK[target.role || 'Staff'] || 0) < (ROLE_RANK[actor.role] || 0);
}

export function hasVisibilityPermission(
  state: PortalState,
  role: Role | undefined,
  key: keyof RoleVisibilityFlags
): boolean {
  if (!role) return false;
  if (role === 'Super Admin') return true;
  const visKey = ROLE_TO_VIS_KEY[role];
  if (!visKey) return false;
  return Boolean(state.visibility[visKey]?.[key]);
}

export function getAllowedCreatableRolesForActor(actorRole?: Role): Role[] {
  if (actorRole === 'Super Admin' || actorRole === 'Owner') {
    return ['Staff', 'Coordinator', 'Manager', 'Senior Manager'];
  }
  if (actorRole === 'Senior Manager') return ['Staff', 'Coordinator', 'Manager'];
  if (actorRole === 'Manager') return ['Staff', 'Coordinator'];
  if (actorRole === 'Coordinator') return ['Staff'];
  return [];
}

export function buildOfferLetterData(
  empOrInput: Partial<Employee>,
  overrides: Partial<{
    name: string;
    designation: string;
    reportingTo: string;
    joinDate: string;
    monthlySalary: number;
    roleDuties: string;
    tenant: Partial<TenantBranding>;
  }> = {}
): OfferLetterData {
  const name = String(overrides.name ?? empOrInput.name ?? '').trim() || 'Employee';
  const desigRaw =
    overrides.designation !== undefined
      ? String(overrides.designation || '').trim()
      : formatSlipDesignation(empOrInput.role, empOrInput.department);
  const designation = desigRaw && desigRaw !== '-' ? desigRaw : String(empOrInput.role || 'Staff');
  const reportingTo = String(overrides.reportingTo || 'Operations Manager').trim();
  const joinDateRaw = normalizeDateToYmd(overrides.joinDate ?? empOrInput.joinDate) || getIstTodayYmd();
  const monthlySalary = Math.max(
    0,
    Math.round(Number(overrides.monthlySalary ?? empOrInput.monthlySalary ?? 20000) || 0)
  );
  const autoDuties = getRoleSpecificLetterDuties(designation, empOrInput.role, name, 'offer');
  const roleDuties =
    overrides.roleDuties !== undefined && overrides.roleDuties.trim()
      ? overrides.roleDuties.trim()
      : autoDuties;
  const companyName = String(overrides.tenant?.companyName || 'Attendance Operations Portal').trim();
  const companyAddress = String(overrides.tenant?.address || SLIP_CORP_ADDRESS).trim();
  const signatoryName = String(overrides.tenant?.signatoryName || 'Authorized Signatory').trim();

  return {
    name,
    designation,
    reportingTo,
    joinDateRaw,
    joinDateFormatted: formatOrdinalLongDate(joinDateRaw),
    monthlySalary,
    salaryFormatted: `${monthlySalary.toLocaleString('en-IN-u-nu-latn')}/-`,
    salaryWords: formatIndianNumberWords(monthlySalary),
    roleDuties,
    signatoryName,
    signatoryTitle: 'Authorized Signatory',
    clinicHeaderUpper: companyName.toUpperCase(),
    clinicName: companyName,
    clinicAddress: companyAddress,
  };
}

export function buildExperienceLetterData(
  empOrInput: Partial<Employee> & { lastWorkingDate?: string },
  overrides: Partial<{
    name: string;
    designation: string;
    empCode: string;
    joinDate: string;
    lastWorkingDate: string;
    issueDate: string;
    experienceDuties: string;
    conductNote: string;
    tenant: Partial<TenantBranding>;
  }> = {}
): ExperienceLetterData {
  const name = String(overrides.name ?? empOrInput.name ?? '').trim() || 'Employee';
  const desigRaw =
    overrides.designation !== undefined
      ? String(overrides.designation || '').trim()
      : formatSlipDesignation(empOrInput.role, empOrInput.department);
  const designation = desigRaw && desigRaw !== '-' ? desigRaw : String(empOrInput.role || 'Staff');
  const shplEmpId = formatShplEmpId(overrides.empCode ?? empOrInput.empCode ?? empOrInput.displayId ?? 'EMP001');
  const joinDateRaw = normalizeDateToYmd(overrides.joinDate ?? empOrInput.joinDate) || getIstTodayYmd();
  const lastWorkingDateRaw =
    normalizeDateToYmd(overrides.lastWorkingDate ?? empOrInput.lastWorkingDate) || getIstTodayYmd();
  const issueDateRaw = normalizeDateToYmd(overrides.issueDate) || getIstTodayYmd();
  const autoExpDuties = getRoleSpecificLetterDuties(designation, empOrInput.role, name, 'experience');
  const companyName = String(overrides.tenant?.companyName || 'Attendance Operations Portal').trim();
  const companyAddress = String(overrides.tenant?.address || SLIP_CORP_ADDRESS).trim();
  const signatoryName = String(overrides.tenant?.signatoryName || 'Authorized Signatory').trim();

  return {
    name,
    shplEmpId,
    designation,
    joinDateRaw,
    joinDateFormatted: formatOrdinalLongDate(joinDateRaw),
    lastWorkingDateRaw,
    lastWorkingDateFormatted: formatOrdinalLongDate(lastWorkingDateRaw),
    issueDateRaw,
    issueDateFormatted: formatOrdinalLongDate(issueDateRaw),
    experienceDuties:
      overrides.experienceDuties !== undefined && overrides.experienceDuties.trim()
        ? overrides.experienceDuties.trim()
        : autoExpDuties,
    conductNote:
      overrides.conductNote !== undefined && overrides.conductNote.trim()
        ? overrides.conductNote.trim()
        : DEFAULT_EXPERIENCE_CONDUCT_NOTE,
    signatoryName,
    signatoryTitle: 'Authorized Signatory',
    clinicHeaderUpper: companyName.toUpperCase(),
    clinicName: companyName,
    clinicAddress: companyAddress,
  };
}

// ---- Checklist Role Visibility ----
export function getAllowedChecklistTracksForUser(
  user?: { role?: string; department?: string } | null
): ChecklistTrack[] {
  if (!user) return [];
  const combined = `${user.role || ''} ${user.department || ''}`.toLowerCase();
  const tracks: ChecklistTrack[] = [];
  if (/\btherapist\b|skin\s*therapist|senior\s*therapist/.test(combined)) tracks.push('THERAPIST');
  if (/\bnurse\b/.test(combined)) tracks.push('NURSE');
  if (/house\s*keep|housekeeping/.test(combined)) tracks.push('HOUSEKEEPING');
  return tracks;
}

export function getChecklistAccessMode(
  user?: { role?: Role | string; department?: string } | null
): 'submit' | 'review' | 'none' {
  if (!user) return 'none';
  const role = String(user.role || '') as Role;
  if ((ROLE_RANK[role] || 0) >= ROLE_RANK.Manager) return 'review';
  return getAllowedChecklistTracksForUser(user).length > 0 ? 'submit' : 'none';
}

// ---- Password Strength (adapted from password-strength-web) ----
export const PASSWORD_STRENGTH_MIN_LEN = 8;
export const PASSWORD_STRENGTH_LEVELS = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong'] as const;
export const PASSWORD_CRACK_TIMES = ['instantly', 'about 2 minutes', 'about 5 hours', 'about 9 months', 'centuries'] as const;

const COMMON_WEAK_PASSWORDS = new Set([
  'password', 'passw0rd', 'qwerty', 'qwertyuiop', 'letmein', 'iloveyou', 'welcome', 'admin',
  'monkey', 'dragon', 'football', 'baseball', 'sunshine', 'princess', 'abc', 'abcdef',
  'login', 'master', 'hello', 'freedom', 'whatever', 'trustno1', 'superman', 'starwars',
  'secret', '123456', '12345678',
]);

export function estimatePasswordStrength(pw = ''): PasswordStrengthResult {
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
  const level: 0 | 1 | 2 | 3 | 4 = !raw.length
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
    missing: (Object.keys(rules) as Array<keyof typeof rules>).filter((k) => !rules[k]),
  };
}

export function suggestStrongPassword(): string {
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const pick = (s: string) => s[Math.floor(Math.random() * s.length)];
  const g1 = Array.from({ length: 4 }, () => pick(lower)).join('');
  const g2 = Array.from({ length: 4 }, () => pick(lower)).join('');
  const g3 = Array.from({ length: 4 }, () => pick(lower)).join('');
  return `${pick(upper)}${g1}-${g2}${pick(digits)}-${g3}#`;
}

// ---- File Upload Validation ----
export const MAX_UPLOAD_FILE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_UPLOAD_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'pdf'];

export function formatUploadSize(bytes = 0): string {
  const b = Math.max(0, Number(bytes) || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round((b / 1024) * 10) / 10} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateUploadAttachmentFile(file: { name?: string; size?: number }) {
  const name = String(file?.name || '').trim();
  const size = Number(file?.size || 0);
  if (!name) return { ok: false as const, error: 'Missing file name.' };
  const extMatch = name.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? extMatch[1] : '';
  if (!ALLOWED_UPLOAD_EXTENSIONS.includes(ext)) {
    return {
      ok: false as const,
      error: `Unsupported file type ".${ext || '?'}". Allowed: PNG, JPG, WEBP, PDF.`,
    };
  }
  if (size <= 0) return { ok: false as const, error: 'Selected file appears empty.' };
  if (size > MAX_UPLOAD_FILE_BYTES) {
    return {
      ok: false as const,
      error: `File too large (${formatUploadSize(size)}). Max 5 MB allowed.`,
    };
  }
  return { ok: true as const, ext, sizeLabel: formatUploadSize(size) };
}

// ---- Staff Profile Card Builder ----
export function getProfileInitials(name = ''): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function normalizeEmail(raw?: string | null): string {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : '';
}

export function normalizeIndianPhone(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  const stripped = digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits;
  if (stripped.length === 10) return `91${stripped}`;
  if (stripped.length === 12 && stripped.startsWith('91')) return stripped;
  return stripped;
}

export function extractEmployeePhone(emp?: Record<string, unknown> | null): string {
  if (!emp) return '';
  const raw =
    emp.phone ??
    emp.phoneNumber ??
    emp.phone_number ??
    emp.whatsapp ??
    emp.whatsappNumber ??
    emp.whatsapp_number ??
    emp.whatsapp_no ??
    emp.contact_whatsapp ??
    emp.contact ??
    emp.mobile ??
    '';
  return normalizeIndianPhone(String(raw || ''));
}

export function phoneDigitsMatch(a?: string | null, b?: string | null): boolean {
  const da = String(a || '').replace(/\D/g, '');
  const db = String(b || '').replace(/\D/g, '');
  if (!da || !db) return false;
  if (da === db) return true;
  if (da.length >= 10 && db.length >= 10) {
    return da.slice(-10) === db.slice(-10);
  }
  return false;
}

export function buildStaffProfileCardSummary(
  input: Partial<Employee>,
  allEmployees: Employee[] = [],
  tenantSlug = 'workspace'
) {
  const name = String(input.name || '').trim();
  const displayId = String(input.displayId || input.id || '').trim();
  const email = normalizeEmail(input.email);
  const phone = normalizeIndianPhone(input.phone);
  const role = (input.role || ROLES.STAFF) as Role;
  const deptRaw = String(input.department || 'Operations').trim() || 'Operations';
  const empCode =
    String(input.empCode || '').trim().toUpperCase() || generateNextEmpCode(allEmployees);
  const shiftStart = String(input.shiftStart || DEFAULT_SHIFT.shiftStart).trim();
  const shiftEnd = String(input.shiftEnd || DEFAULT_SHIFT.shiftEnd).trim();
  const weekOffDay = String(input.weekOffDay || 'None').trim() || 'None';
  const joinDate = normalizeDateToYmd(input.joinDate) || getIstTodayYmd();

  return {
    name: name || 'New Staff Member',
    hasName: Boolean(name),
    initials: getProfileInitials(name),
    displayId: displayId || `new.staff@${tenantSlug}.com`,
    email,
    phone,
    empCode,
    shplEmpId: formatShplEmpId(empCode),
    role,
    departments: deptRaw.split(/[,;/|+&]+/).map((s) => s.trim()).filter(Boolean),
    shiftLabel: `${shiftStart} – ${shiftEnd}`,
    weekOffDay,
    joinDate,
    joinDateFormatted: formatOrdinalLongDate(joinDate),
  };
}

export { SLIP_CORP_NAME };
