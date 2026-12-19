import type {
  AttendanceRecord,
  ChecklistTrack,
  LanguageCode,
  UserRecord,
  UserRole,
} from '@/db/schema';

export const REMOVED_USER_IDS = [
  'komal@dermaredefined',
  'harmeet@dermaredefined',
  'radhika@dermaredefined',
  'zeba@dermaredefined',
] as const;

export const JATIN_SHIFT = {
  empId: 'jatin@dermaredefined',
  shiftStart: '11:00',
  shiftEnd: '20:00',
  shiftLabel: '11:00 AM – 8:00 PM',
  weekOffDay: 'Wednesday',
} as const;

export const FUTURE_CUTOFF_DATE = '2026-12-12';

export const DESIGNATION_PRESETS = [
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
] as const;

export const ROLE_RANK: Record<UserRole, number> = {
  Staff: 1,
  Coordinator: 2,
  Manager: 3,
  'Senior Manager': 4,
  Owner: 5,
  'Super Admin': 6,
};

export function isRemovedUser(empId: string): boolean {
  return REMOVED_USER_IDS.includes(
    String(empId || '').trim().toLowerCase() as (typeof REMOVED_USER_IDS)[number]
  );
}

export function getDefaultLanguageForUser(
  user?: Pick<UserRecord, 'role' | 'department'> | null
): LanguageCode {
  if (!user) return 'en';
  const combined = `${user.role || ''} ${user.department || ''}`.toLowerCase();
  if (/house\s*keep|housekeeping/.test(combined)) {
    return 'hinglish';
  }
  return 'en';
}

export function parseTimeToMinutes(hhmm: string): number | null {
  const m = String(hhmm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Working hours are strictly computed for Present ('P') days only when both
 * checkIn and checkOut are recorded.
 */
export function calculateWorkingHoursPOnly(
  rec: Pick<AttendanceRecord, 'status' | 'checkIn' | 'checkOut'>
): string {
  if (String(rec.status || '').trim().toUpperCase() !== 'P') {
    return '';
  }
  const inMin = parseTimeToMinutes(rec.checkIn);
  const outMin = parseTimeToMinutes(rec.checkOut);
  if (inMin === null || outMin === null || outMin <= inMin) {
    return '';
  }
  const diff = outMin - inMin;
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

/**
 * Enforces:
 * - Future dates (>= 2026-12-12) remain blank
 * - Pre-joining dates (< user.joinDate) render as 'Nil' with blank punches
 * - Working hours calculated on 'P'-only records
 */
export function normalizeAttendanceRecord(
  rec: AttendanceRecord,
  user?: Pick<UserRecord, 'joinDate'> | null,
  futureCutoff: string = FUTURE_CUTOFF_DATE
): AttendanceRecord {
  const dateStr = String(rec.date || '').trim();
  if (futureCutoff && dateStr >= futureCutoff) {
    return {
      ...rec,
      checkIn: '',
      checkOut: '',
      status: '',
      workingHours: '',
    };
  }
  if (user?.joinDate && dateStr && dateStr < user.joinDate) {
    return {
      ...rec,
      checkIn: '',
      checkOut: '',
      status: 'Nil',
      workingHours: '',
    };
  }
  const status = String(rec.manualOverrideStatus || rec.status || '').trim();
  return {
    ...rec,
    status,
    workingHours: calculateWorkingHoursPOnly({
      status,
      checkIn: rec.checkIn,
      checkOut: rec.checkOut,
    }),
  };
}

export function getAllowedChecklistTracks(
  user?: Pick<UserRecord, 'role' | 'department'> | null
): ChecklistTrack[] {
  if (!user) return [];
  const combined = `${user.role || ''} ${user.department || ''}`.toLowerCase();
  const tracks: ChecklistTrack[] = [];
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

export function getChecklistAccessMode(
  user?: Pick<UserRecord, 'role' | 'department'> | null
): 'submit' | 'review' | 'none' {
  if (!user) return 'none';
  if ((ROLE_RANK[user.role] || 0) >= ROLE_RANK.Manager) {
    return 'review';
  }
  return getAllowedChecklistTracks(user).length > 0 ? 'submit' : 'none';
}

export function canActorIssueLetters(role?: UserRole | string): boolean {
  if (!role) return false;
  return (ROLE_RANK[role as UserRole] || 0) >= ROLE_RANK.Coordinator;
}

export function filterByCycleMonth<T extends { date?: string; startDate?: string; year?: number; month?: number }>(
  items: T[],
  cycleMonth: string
): T[] {
  if (!cycleMonth || !/^\d{4}-\d{2}$/.test(cycleMonth)) return items;
  const [yStr, mStr] = cycleMonth.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  return items.filter((item) => {
    if (item.date) return item.date.startsWith(cycleMonth);
    if (item.startDate) return item.startDate.startsWith(cycleMonth);
    if (item.year && item.month) return item.year === y && item.month === m;
    return true;
  });
}
