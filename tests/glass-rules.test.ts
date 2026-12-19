import assert from 'node:assert/strict';
import {
  DESIGNATION_PRESETS,
  JATIN_SHIFT,
  REMOVED_USER_IDS,
  calculateWorkingHoursPOnly,
  getChecklistAccessMode,
  getDefaultLanguageForUser,
  isRemovedUser,
  normalizeAttendanceRecord,
} from '../src/lib/rules';
import { readDatabase } from '../src/db/store';

// 1. 4 removed staff exclusion
assert.equal(REMOVED_USER_IDS.length, 4);
for (const id of REMOVED_USER_IDS) {
  assert.equal(isRemovedUser(id), true);
}

// 2. 13-role designation presets
assert.equal(DESIGNATION_PRESETS.length, 13);

// 3. Language defaults: English default, Housekeeping -> Hinglish
assert.equal(getDefaultLanguageForUser({ role: 'Staff', department: 'Front Desk' }), 'en');
assert.equal(getDefaultLanguageForUser({ role: 'Staff', department: 'Housekeeping' }), 'hinglish');

// 4. P-only working hours
assert.equal(
  calculateWorkingHoursPOnly({ status: 'P', checkIn: '11:00', checkOut: '20:00' }),
  '9h 00m'
);
assert.equal(
  calculateWorkingHoursPOnly({ status: 'L', checkIn: '11:00', checkOut: '20:00' }),
  ''
);

// 5. Nil pre-joining & 2026-12-12+ future blank
const preJoin = normalizeAttendanceRecord(
  { id: '1', empId: 'sanchari@dermaredefined', date: '2026-12-02', checkIn: '10:30', checkOut: '19:30', status: 'P' },
  { joinDate: '2026-12-04' }
);
assert.equal(preJoin.status, 'Nil');
assert.equal(preJoin.workingHours, '');

const futureRec = normalizeAttendanceRecord(
  { id: '2', empId: 'jatin@dermaredefined', date: '2026-12-12', checkIn: '11:00', checkOut: '20:00', status: 'P' },
  { joinDate: '2026-12-01' }
);
assert.equal(futureRec.status, '');
assert.equal(futureRec.checkIn, '');

// 6. Checklist role visibility
assert.equal(getChecklistAccessMode({ role: 'Staff', department: 'Skin Therapist' }), 'submit');
assert.equal(getChecklistAccessMode({ role: 'Staff', department: 'Nurse' }), 'submit');
assert.equal(getChecklistAccessMode({ role: 'Staff', department: 'Housekeeping' }), 'submit');
assert.equal(getChecklistAccessMode({ role: 'Staff', department: 'Front Desk' }), 'none');
assert.equal(getChecklistAccessMode({ role: 'Manager', department: 'Clinic Operations' }), 'review');

// 7. Imported standalone DB checks
const db = readDatabase();
assert.ok(db.users.length >= 12, 'Expected imported users in standalone DB');
for (const removed of REMOVED_USER_IDS) {
  assert.equal(db.users.some((u) => u.id === removed), false);
}
const jatin = db.users.find((u) => u.id === JATIN_SHIFT.empId);
assert.ok(jatin, 'Jatin Khatri should exist in imported DB');
assert.equal(jatin?.shiftStart, '11:00');
assert.equal(jatin?.shiftEnd, '20:00');
assert.equal(jatin?.weekOffDay, 'Wednesday');

console.log('ALL GLASS UI CUTOVER RULE TESTS PASSED (100%).');
