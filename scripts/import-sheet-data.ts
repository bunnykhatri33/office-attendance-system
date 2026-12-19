import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AttendanceRecord,
  ChecklistLogRecord,
  DatabaseState,
  LeaveRecord,
  RegularizationRecord,
  UserRecord,
  UserRole,
} from '../src/db/schema';
import { writeDatabase, getDbFilePath } from '../src/db/store';
import {
  FUTURE_CUTOFF_DATE,
  JATIN_SHIFT,
  getDefaultLanguageForUser,
  isRemovedUser,
  normalizeAttendanceRecord,
} from '../src/lib/rules';

function parseDirArg(argv: string[]): string {
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--dir' && argv[i + 1]) {
      return argv[i + 1];
    }
  }
  return path.join(os.homedir(), 'backups', 'sheet-export-20261219');
}

function readJsonTab<T>(dir: string, filename: string): T[] {
  const full = path.join(dir, filename);
  if (!fs.existsSync(full)) return [];
  const raw = fs.readFileSync(full, 'utf8');
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? (parsed as T[]) : [];
}

function normalizeUser(raw: Partial<UserRecord> & { id: string }): UserRecord {
  const id = String(raw.id || '').trim().toLowerCase();
  const isJatin = id === JATIN_SHIFT.empId;
  const role = (raw.role || 'Staff') as UserRole;
  const department = String(raw.department || 'Front Desk').trim();

  const user: UserRecord = {
    id,
    displayId: String(raw.displayId || raw.id),
    name: String(raw.name || id),
    role,
    department,
    designations: Array.isArray(raw.designations) && raw.designations.length > 0 ? raw.designations : [department],
    monthlySalary: Number(raw.monthlySalary || 0),
    joinDate: String(raw.joinDate || '2026-12-01'),
    shiftStart: isJatin ? JATIN_SHIFT.shiftStart : String(raw.shiftStart || '10:30'),
    shiftEnd: isJatin ? JATIN_SHIFT.shiftEnd : String(raw.shiftEnd || '19:30'),
    weekOffDay: isJatin ? JATIN_SHIFT.weekOffDay : String(raw.weekOffDay || 'Sunday'),
    empCode: raw.empCode ? String(raw.empCode) : undefined,
    defaultLanguage: getDefaultLanguageForUser({ role, department }),
  };
  return user;
}

export function importSheetBackup(exportDir: string): DatabaseState {
  const rawUsers = readJsonTab<Partial<UserRecord> & { id: string }>(exportDir, 'staff_master.json');
  const rawAttendance = readJsonTab<AttendanceRecord>(exportDir, 'attendance.json');
  const rawLeaves = readJsonTab<LeaveRecord>(exportDir, 'leaves.json');
  const rawRegs = readJsonTab<RegularizationRecord>(exportDir, 'regularization.json');
  const rawChecklists = readJsonTab<ChecklistLogRecord>(exportDir, 'checklist_logs.json');

  const users = rawUsers
    .filter((u) => u && u.id && !isRemovedUser(u.id))
    .map(normalizeUser);

  // Ensure Super Admin Jatin Khatri exists for Manager+ / Super Admin review views
  if (!users.some((u) => u.id === 'jatinkhatri119@gmail.com')) {
    users.unshift({
      id: 'jatinkhatri119@gmail.com',
      displayId: 'Jatinkhatri119@gmail.com',
      name: 'Jatin Khatri (Super Admin)',
      role: 'Super Admin',
      department: 'Owner',
      designations: ['Owner'],
      monthlySalary: 0,
      joinDate: '2026-12-01',
      shiftStart: JATIN_SHIFT.shiftStart,
      shiftEnd: JATIN_SHIFT.shiftEnd,
      weekOffDay: JATIN_SHIFT.weekOffDay,
      empCode: 'EMP-000',
      defaultLanguage: 'en',
    });
  }

  const userMap = new Map(users.map((u) => [u.id, u]));

  const attendance = rawAttendance
    .filter((rec) => rec && rec.empId && !isRemovedUser(rec.empId))
    .map((rec) => {
      const empId = String(rec.empId).trim().toLowerCase();
      return normalizeAttendanceRecord({ ...rec, empId }, userMap.get(empId) || null, FUTURE_CUTOFF_DATE);
    });

  const leaves = rawLeaves.filter((l) => l && l.empId && !isRemovedUser(l.empId));
  const regularization = rawRegs.filter((r) => r && r.empId && !isRemovedUser(r.empId));
  const checklistLogs = rawChecklists.filter((c) => c && c.empId && !isRemovedUser(c.empId));

  const state: DatabaseState = {
    version: '2.0.0-glass-ui',
    sourceMode: `imported:${exportDir}`,
    importedAt: new Date().toISOString(),
    users,
    attendance,
    leaves,
    regularization,
    checklistLogs,
  };

  writeDatabase(state);
  return state;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = parseDirArg(process.argv);
  const state = importSheetBackup(dir);
  console.log(`✅ Imported sheet backup from ${dir} -> ${getDbFilePath()}`);
  console.log(
    JSON.stringify({
      users: state.users.length,
      attendance: state.attendance.length,
      leaves: state.leaves.length,
      regularization: state.regularization.length,
      checklistLogs: state.checklistLogs.length,
    })
  );
}
