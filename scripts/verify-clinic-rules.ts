import fs from 'node:fs';
import assert from 'node:assert/strict';
import {
  buildExperienceLetterData,
  buildOfferLetterData,
  buildStaffProfileCardSummary,
  calculateMonthlySalaryReport,
  canActorIssueLetter,
  estimatePasswordStrength,
  filterAttendanceRequestsForMonth,
  filterLeavesForMonth,
  getChecklistAccessMode,
  getRoleSpecificLetterDuties,
  getStaffCounts,
  resolveDayAttendanceCell,
  resolveEffectiveCycleCutoff,
  suggestStrongPassword,
  validateUploadAttachmentFile,
} from '../src/lib/attendance-engine';
import {
  ATTENDANCE_TRACKED_ROLES,
  getIstTodayYmd,
  LETTER_DESIGNATION_PRESETS,
} from '../src/lib/clinic-config';
import { serializeAttendanceRowForGas } from '../src/lib/apps-script-bridge';
import { buildFullPortalBackup, buildPayrollSanityNotes } from '../src/lib/backup';
import { buildInitialPortalState } from '../src/lib/clinic-seed';
import { validateClinicGeofencePunch } from '../src/lib/geofence';
import { getDefaultLanguageForUser } from '../src/lib/i18n';
import { mergeBackupIntoLiveState } from '../src/lib/live-import';

const state = buildInitialPortalState();

// 1. Jatin Khatri (EMP006) 11:00 AM - 8:00 PM
const jatin = state.employees.find((e) => e.empCode === 'EMP006');
assert.ok(jatin, 'Jatin Khatri EMP006 should exist');
assert.equal(jatin.name, 'Jatin Khatri');
assert.equal(jatin.shiftStart, '11:00');
assert.equal(jatin.shiftEnd, '20:00');

// 2. P-only working hours + early-in/late-out (Dec 1-12 cutoff)
const jatinRep = calculateMonthlySalaryReport(jatin, state.attendance, state.leaves, 2026, 12, {
  cutoffDate: '2026-12-12',
  holidays: state.geofence.holidays,
});
assert.equal(jatinRep.presentDays, 10);
assert.equal(jatinRep.presentExpectedHours, 90);
assert.equal(jatinRep.actualWorkedHours, 95.03);

// 3. Nil pre-joining blank (Sanchari 2026-12-04, Neetika 2026-12-10)
const sanchari = state.employees.find((e) => e.id === 'sanchari@dermaredefined');
assert.ok(sanchari);
assert.equal(resolveDayAttendanceCell(sanchari, '2026-12-01', null, null, { cutoffDate: '2026-12-12' }).empty, true);
assert.equal(resolveDayAttendanceCell(sanchari, '2026-12-03', null, null, { cutoffDate: '2026-12-12' }).empty, true);
assert.equal(resolveDayAttendanceCell(sanchari, '2026-12-03', null, null, { cutoffDate: '2026-12-12' }).beforeJoin, true);

// 4. Future dates after cutoff (e.g. 12-12-2026) blank
assert.equal(resolveDayAttendanceCell(jatin, '2026-12-13', null, null, { cutoffDate: '2026-12-12' }).empty, true);
assert.equal(resolveDayAttendanceCell(jatin, '2026-12-31', null, null, { cutoffDate: '2026-12-12' }).empty, true);
assert.equal(resolveDayAttendanceCell(jatin, '2026-12-13', null, null, { cutoffDate: '2026-12-12' }).isFuture, true);

// 5. Default language English, Hinglish default for Housekeeping
assert.equal(getDefaultLanguageForUser(jatin), 'en');
const aanchal = state.employees.find((e) => e.id === 'aanchal@dermaredefined');
assert.ok(aanchal);
assert.equal(getDefaultLanguageForUser(aanchal), 'hinglish');

// 6. 13-role multi-select & letter duties
assert.equal(LETTER_DESIGNATION_PRESETS.length, 13);
const multiDuties = getRoleSpecificLetterDuties('Senior Manager, Social Media Executive', 'Senior Manager', 'Vikram', 'offer');
assert.ok(multiDuties.toLowerCase().includes('senior leadership') && multiDuties.toLowerCase().includes('social media'));

// 7. Coordinator+ letter access & Documents
assert.equal(canActorIssueLetter('Staff'), false);
assert.equal(canActorIssueLetter('Coordinator'), true);
assert.equal(canActorIssueLetter('Manager'), true);
const offer = buildOfferLetterData(jatin);
assert.equal(offer.salaryFormatted, '30,000/-');
const exp = buildExperienceLetterData(jatin);
assert.equal(exp.shplEmpId, 'SHPL-EMP-006');

// 8. Checklist role visibility
const anita = state.employees.find((e) => e.id === 'anita@dermaredefined');
const kavita = state.employees.find((e) => e.id === 'kavita@dermaredefined');
const anjali = state.employees.find((e) => e.id === 'anjali@dermaredefined');
const sawan = state.employees.find((e) => e.id === 'sawan@dermaredefined');
assert.ok(anita && kavita && anjali && sawan);
assert.equal(getChecklistAccessMode(anita), 'submit');
assert.equal(getChecklistAccessMode(kavita), 'submit');
assert.equal(getChecklistAccessMode(aanchal), 'submit');
assert.equal(getChecklistAccessMode(jatin), 'none');
assert.equal(getChecklistAccessMode(sawan), 'none');
assert.equal(getChecklistAccessMode(anjali), 'review');

// 9. Cycle Month filtering
assert.equal(filterLeavesForMonth(state.leaves, '2026-12').length, state.leaves.length);
assert.equal(filterLeavesForMonth(state.leaves, '2027-01').length, 0);
assert.equal(filterAttendanceRequestsForMonth(state.attendanceRequests, '2026-12').length, 2);

// 10. Password Strength + File Upload + Staff Card
assert.equal(estimatePasswordStrength('123456').level, 0);
assert.equal(estimatePasswordStrength(suggestStrongPassword()).level, 4);
assert.equal(validateUploadAttachmentFile({ name: 'bad.exe', size: 100 }).ok, false);
assert.equal(validateUploadAttachmentFile({ name: 'ok.webp', size: 102400 }).ok, true);
const card = buildStaffProfileCardSummary({ name: 'Neha Verma', role: 'Coordinator', department: 'Clinic Staff Coordinator, Front Desk' }, state.employees);
assert.equal(card.initials, 'NV');
assert.deepEqual(card.departments, ['Clinic Staff Coordinator', 'Front Desk']);

// 11. GPS Geofence validation (150m radius + polygon: inside clinic vs 95m vs outside/mock)
assert.equal(state.geofence.allowedRadiusMeters, 150);
const insideCheck = validateClinicGeofencePunch(
  {
    lat: state.geofence.officeLat + 0.00004,
    lng: state.geofence.officeLng - 0.00005,
    accuracy_m: 12,
    gpsTimestamp: Date.now(),
    webdriver: false,
  },
  state.geofence
);
assert.equal(insideCheck.ok, true);
assert.equal(insideCheck.zone_verified, true);
assert.equal(insideCheck.insidePolygon, true);

const radius95mCheck = validateClinicGeofencePunch(
  {
    lat: 28.65935,
    lng: 77.3235,
    accuracy_m: 15,
    gpsTimestamp: Date.now(),
    webdriver: false,
  },
  state.geofence
);
assert.equal(radius95mCheck.ok, true);
assert.equal(radius95mCheck.zone_verified, true);
assert.equal(radius95mCheck.insidePolygon, true);
assert.ok((radius95mCheck.distanceMeters || 0) > 60 && (radius95mCheck.distanceMeters || 0) <= 150);

const outsideCheck = validateClinicGeofencePunch(
  {
    lat: 28.6608,
    lng: 77.326,
    accuracy_m: 15,
    gpsTimestamp: Date.now(),
  },
  state.geofence
);
assert.equal(outsideCheck.ok, false);
assert.equal(outsideCheck.zone_verified, false);

const mockCheck = validateClinicGeofencePunch(
  {
    lat: state.geofence.officeLat,
    lng: state.geofence.officeLng,
    accuracy_m: 0,
    gpsTimestamp: Date.now(),
  },
  state.geofence
);
assert.equal(mockCheck.ok, false);
assert.equal(mockCheck.zone_verified, false);

// 12. Full JSON Backup structure (staff, attendance, leaves, salarySlips, gpsLogs)
const backup = buildFullPortalBackup(state, '2026-12');
assert.ok(backup.staff.length >= 12);
assert.ok(backup.attendance.length > 0);
assert.ok(backup.leaves.length > 0);
assert.ok(backup.salarySlips.length > 0);
assert.ok(backup.gpsLogs.length > 0);
assert.ok('lat' in backup.gpsLogs[0] && 'lng' in backup.gpsLogs[0] && 'accuracy_m' in backup.gpsLogs[0] && 'zone_verified' in backup.gpsLogs[0]);

// 13. Live Mode, Demo Cleanup & Idempotent Import of attached JSON backup
assert.equal(state.mode, 'live');
assert.equal(state.roomChecklists.some((c) => c.id.startsWith('CHK-DEMO-')), false);
assert.equal(state.leaves.some((l) => l.id.startsWith('LV-DEMO-')), false);

const attachedBackupPath =
  '/data/user/0/ai.antigem/files/home/.antigem/uploads/f4a4e50d5e5944b9/derma-redefined-full-backup-2026-12.json';
if (fs.existsSync(attachedBackupPath)) {
  const rawBackup = JSON.parse(fs.readFileSync(attachedBackupPath, 'utf8'));
  const pass1 = mergeBackupIntoLiveState(state, rawBackup);
  assert.equal(pass1.summary.demoRecordsSkipped, 4); // 3 CHK-DEMO-* + 1 LV-DEMO-*
  assert.equal(pass1.summary.attendanceAdded, 0); // Already in seed, no duplicates!
  assert.equal(pass1.summary.leavesAdded, 0);
  assert.equal(pass1.state.roomChecklists.length, 0);
  assert.equal(pass1.state.leaves.length, 6);
  const pass2 = mergeBackupIntoLiveState(pass1.state, rawBackup);
  assert.equal(pass2.state.attendance.length, state.attendance.length);
}

// 14. Payroll Sanity Check (Dec 2026) & Legacy GAS column preservation
const sanityNotes = buildPayrollSanityNotes(state, '2026-12', '2026-12-12');
assert.ok(sanityNotes.some((n) => n.empCode === 'EMP014' && n.message.includes('0 Present') && n.message.includes('11 LOP')));
assert.ok(sanityNotes.some((n) => n.empCode === 'EMP015' && n.message.includes('no Salary Slip')));
const liveSanityNotes = buildPayrollSanityNotes(state, '2026-12');
assert.ok(liveSanityNotes.some((n) => n.empCode === 'EMP014' && n.message.includes('0 Present')));
assert.ok(liveSanityNotes.some((n) => n.empCode === 'EMP015' && n.message.includes('no Salary Slip')));

const gasRow = serializeAttendanceRowForGas(state.attendance[0]);
for (const col of ['empId', 'date', 'checkIn', 'checkOut', 'status', 'lat', 'lng', 'accuracy_m', 'distanceMeters', 'insidePolygon', 'zone_verified', 'antiSpoofStatus']) {
  assert.ok(col in gasRow, `Missing GAS column ${col}`);
}

// 15. Single-source staff counts, Owner/Admin exempt & dynamic IST date
const staffCounts = getStaffCounts(state.employees);
assert.equal(staffCounts.totalActive, state.employees.length);
assert.equal(staffCounts.totalActive, 15);
assert.equal(staffCounts.trackedCount, 14);
assert.equal(staffCounts.exemptCount, 1);
assert.equal(ATTENDANCE_TRACKED_ROLES.includes('Owner'), false);
assert.equal(ATTENDANCE_TRACKED_ROLES.includes('Super Admin'), false);
assert.match(getIstTodayYmd(), /^\d{4}-\d{2}-\d{2}$/);
assert.equal(resolveEffectiveCycleCutoff('2026-11', '2026-12-20'), '2026-11-30');
assert.equal(resolveEffectiveCycleCutoff('2026-12', '2026-12-20'), '2026-12-20');

console.log('ALL CLINIC RULES VERIFIED (15/15 CHECKS PASSED).');
