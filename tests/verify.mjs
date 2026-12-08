import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ROLES, ATTENDANCE_TRACKED_ROLES, DEFAULT_VISIBILITY_CONFIG, buildDemoSeedState } from '../js/config.js';
import { sha256Hex } from '../js/crypto.js';
import {
  t,
  getDefaultLanguageForLoginTab,
  getDefaultLanguageForRole,
} from '../js/i18n.js';
import {
  getDaysInMonth,
  calculateLeaveBalances,
  calculateMonthlySalaryCut,
  calculatePeriodSalaryReport,
  resolveReportPeriodMonths,
  resolveAttendanceStatusCategory,
  formatCompactAmPm,
  evaluateShiftAttendanceStatus,
  normalizeDateToYmd,
  isPointInPolygon,
  evaluateGeofenceAndAntiSpoof,
  generateSalaryCutCsv,
} from '../js/leave-engine.js';
import {
  loginStandard,
  loginSuperAdmin,
  loginAdminEntry,
  hasPermission,
  isToggleLocked,
  loadState,
  resetDemoState,
  resetAllDataState,
  applyLiveDashboardSnapshot,
  updateVisibilityToggle,
  updateVisibilityLock,
  applyLeave,
  canActorReviewLeave,
  reviewLeave,
  submitAttendanceRequest,
  reviewAttendanceRequest,
  addUser,
  editUser,
  updateUserSalary,
  deleteUser,
  punchAttendance,
  updateGeofenceConfig,
  updateSuperAdminCredentials,
  changeOwnPassword,
  updateBackendSettings,
} from '../js/storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function runTests() {
  // 0. Verify pure-JS SHA-256 matches Node crypto
  const sampleMsg = 'SADM_ROOT_2026:Komal@1201';
  const expectedSha = crypto.createHash('sha256').update(sampleMsg).digest('hex');
  assert.equal(sha256Hex(sampleMsg), expectedSha);

  const refDate = new Date(2026, 11, 4); // 2026-12-04
  let state = buildDemoSeedState(refDate);

  // Ensure no plain-text passwords stored in state
  assert.equal('password' in state.superAdminAuth, false);
  for (const emp of state.employees) {
    assert.equal('password' in emp, false);
    assert.ok(emp.passwordHash.startsWith('sha256$'));
  }

  // 1. Multi-language defaults & switching
  assert.equal(getDefaultLanguageForLoginTab('admin'), 'en');
  assert.equal(getDefaultLanguageForLoginTab('normal'), 'hinglish');
  assert.equal(getDefaultLanguageForRole(ROLES.SUPER_ADMIN), 'en');
  assert.equal(getDefaultLanguageForRole(ROLES.STAFF), 'hinglish');
  assert.notEqual(t('hi', 'loginBtn'), t('en', 'loginBtn'));
  assert.notEqual(t('hinglish', 'loginBtn'), t('hi', 'loginBtn'));

  // 2. Login: Case-Insensitive ID, Strictly Case-Sensitive Password, Super Admin Isolation
  assert.equal(loginStandard(state, '  eMp101 ', 'Staff@123').ok, true);
  assert.equal(loginStandard(state, 'EMP101', 'staff@123').ok, false); // wrong password case!
  assert.equal(loginStandard(state, 'crd201', 'Coord@123').user.role, ROLES.COORDINATOR);
  assert.equal(loginStandard(state, 'MGR301', 'Mgr@123').user.role, ROLES.MANAGER);
  assert.equal(loginStandard(state, 'smg401', 'Smgr@123').user.role, ROLES.SENIOR_MANAGER);
  assert.equal(loginStandard(state, 'OWN501', 'Owner@123').user.role, ROLES.OWNER);

  // Super Admin MUST NOT authenticate on normal Login
  assert.equal(loginStandard(state, 'Jatinkhatri119@gmail.com', 'Komal@1201').ok, false);

  // Super Admin login: case-insensitive ID + exact case-sensitive password
  const sadmLower = loginSuperAdmin(state, 'jatinkhatri119@gmail.com', 'Komal@1201');
  assert.equal(sadmLower.ok, true);
  assert.equal(sadmLower.user.role, ROLES.SUPER_ADMIN);
  assert.equal(loginSuperAdmin(state, 'JATINKHATRI119@GMAIL.COM', 'Komal@1201').ok, true);
  assert.equal(loginSuperAdmin(state, 'Jatinkhatri119@gmail.com', 'komal@1201').ok, false); // wrong case password

  const superAdmin = sadmLower.user;
  const staffUser = loginStandard(state, 'emp101', 'Staff@123').user;
  const ownerUser = loginStandard(state, 'own501', 'Owner@123').user;

  // 3. Role Hierarchy, Super Admin User Create/Edit (ID & Password), Owner Restrictions & Locks
  const createdOwner = addUser(state, superAdmin, {
    id: 'OWN502',
    name: 'Co-Owner',
    role: ROLES.OWNER,
    password: 'CoOwner@99',
    monthlySalary: 120000,
  });
  assert.equal(createdOwner.ok, true);
  state = createdOwner.state;

  // Super Admin edits user ID and password
  const edited = editUser(state, superAdmin, 'OWN502', {
    id: 'OWN502_NEW',
    name: 'Co-Owner Edited',
    password: 'NewPass@88',
  });
  assert.equal(edited.ok, true);
  state = edited.state;
  assert.equal(loginStandard(state, 'own502_new', 'NewPass@88').ok, true);
  state = deleteUser(state, superAdmin, 'OWN502_NEW').state;

  // Owner CANNOT change Super Admin credentials or backend settings
  assert.equal(updateSuperAdminCredentials(state, ownerUser, 'hack@x.com', '123').ok, false);
  assert.equal(updateBackendSettings(state, ownerUser, 'live', 'https://evil').ok, false);

  // When Super Admin disables owner.canManageUnlockedVisibility, Owner cannot toggle any visibility switch
  state = updateVisibilityToggle(state, superAdmin, 'owner', 'canManageUnlockedVisibility', false).state;
  assert.equal(updateVisibilityToggle(state, ownerUser, 'staff', 'canApplyLeave', false).ok, false);

  // Super Admin enables owner.canManageUnlockedVisibility, and locks staff.showMonthlySummary
  state = updateVisibilityToggle(state, superAdmin, 'owner', 'canManageUnlockedVisibility', true).state;
  state = updateVisibilityLock(state, superAdmin, 'staff', 'showMonthlySummary', true).state;

  // Now Owner CAN toggle unlocked staff.canApplyLeave, CANNOT toggle locked staff.showMonthlySummary, CANNOT lock/unlock
  const ownerVisRes = updateVisibilityToggle(state, ownerUser, 'staff', 'canApplyLeave', false);
  assert.equal(ownerVisRes.ok, true);
  state = ownerVisRes.state;
  assert.equal(updateVisibilityToggle(state, ownerUser, 'staff', 'showMonthlySummary', false).ok, false);
  assert.equal(updateVisibilityLock(state, ownerUser, 'staff', 'canApplyLeave', true).ok, false);

  // Separate Log Toggles check
  state = updateVisibilityToggle(state, superAdmin, 'coordinator', 'showAttendanceStatusLog', true).state;
  state = updateVisibilityToggle(state, superAdmin, 'coordinator', 'showAntiSpoofAuditLog', false).state;
  assert.equal(hasPermission(state, ROLES.COORDINATOR, 'showAttendanceStatusLog'), true);
  assert.equal(hasPermission(state, ROLES.COORDINATOR, 'showAntiSpoofAuditLog'), false);

  // 4. Marked Clinic Boundary (Derma Redefined by Dr. Sampoorna) + Polygon + Auto-Reject -> Leave/Off -> Present Upgrade
  assert.ok(state.geofence.officeName.includes('डर्मा रीडिफाइंड'));
  assert.equal(
    isPointInPolygon(state.geofence.officeLat, state.geofence.officeLng, state.geofence.polygonPoints),
    true
  );

  // Punch from OUTSIDE marked clinic boundary -> REJECTED + auto-marked LEAVE_OFF for today
  const todayNow = new Date(2026, 11, 28, 10, 0).getTime();
  const todayDateStr = '2026-12-28';
  const outsidePunch = punchAttendance(
    state,
    staffUser,
    {
      lat: state.geofence.officeLat + 0.0025, // ~278m outside polygon & 60m radius
      lng: state.geofence.officeLng,
      accuracy: 15,
      timestamp: todayNow,
      nowMs: todayNow,
    },
    'CHECK_IN'
  );
  assert.equal(outsidePunch.ok, false);
  state = outsidePunch.state;

  const autoOffRec = state.attendance.find(
    (a) => a.empId === 'emp101' && a.date === todayDateStr
  );
  assert.ok(autoOffRec);
  assert.equal(autoOffRec.status, 'LEAVE_OFF');
  assert.equal(autoOffRec.offUnits, 1);

  // Now employee walks INSIDE marked clinic boundary and punches validly -> upgrades today to PRESENT!
  const insideNow = todayNow + 1800000;
  const insidePunch = punchAttendance(
    state,
    staffUser,
    {
      lat: state.geofence.officeLat + 0.00005,
      lng: state.geofence.officeLng + 0.00005,
      accuracy: 12,
      timestamp: insideNow,
      nowMs: insideNow,
    },
    'CHECK_IN'
  );
  assert.equal(insidePunch.ok, true);
  state = insidePunch.state;

  const upgradedRec = state.attendance.find(
    (a) => a.empId === 'emp101' && a.date === todayDateStr
  );
  assert.equal(upgradedRec.status, 'PRESENT');
  assert.equal(upgradedRec.offUnits, 0);
  // Both blocked & verified entries preserved in Anti-Spoof Audit Log
  assert.ok(state.auditLogs.some((l) => l.empId === 'emp101' && l.date === todayDateStr && l.antiSpoofStatus === 'BLOCKED'));
  assert.ok(state.auditLogs.some((l) => l.empId === 'emp101' && l.date === todayDateStr && l.antiSpoofStatus === 'VERIFIED'));

  // 5. Clean Attendance Status category resolution (Present / Leave-Off / EL / SL)
  const emp101Leaves = state.leaves.filter((l) => l.empId === 'emp101');
  assert.equal(resolveAttendanceStatusCategory({ status: 'PRESENT', date: '2026-12-01' }, emp101Leaves), 'PRESENT');
  assert.equal(resolveAttendanceStatusCategory({ status: 'LEAVE_OFF', date: '2026-12-13' }, emp101Leaves), 'EL');
  assert.equal(resolveAttendanceStatusCategory({ status: 'LEAVE_OFF', date: '2026-12-16' }, emp101Leaves), 'SL');
  assert.equal(resolveAttendanceStatusCategory({ status: 'LEAVE_OFF', date: '2026-12-22' }, emp101Leaves), 'LEAVE_OFF');

  // 6. Exact month calendar days (28/29/30/31) & Leave / Salary Cut Rules
  assert.equal(getDaysInMonth(2024, 2), 29); // leap Feb
  assert.equal(getDaysInMonth(2026, 2), 28); // non-leap Feb
  assert.equal(getDaysInMonth(2026, 11), 30);
  assert.equal(getDaysInMonth(2026, 12), 31);

  const emp101 = state.employees.find((e) => e.id === 'emp101');
  const decBal = calculateLeaveBalances(emp101, state.leaves, new Date(2026, 11, 15));
  assert.equal(decBal.accruedEL, 18);
  assert.equal(decBal.remainingEL, 16.5);
  assert.equal(decBal.remainingSL, 0);
  assert.equal(decBal.expiredPrevYearEL, 15);

  const janNextBal = calculateLeaveBalances(emp101, state.leaves, new Date(2027, 0, 5));
  assert.equal(janNextBal.accruedEL, 1.5);
  assert.equal(janNextBal.remainingEL, 1.5);
  assert.equal(janNextBal.expiredPrevYearEL, 16.5);
  assert.equal(janNextBal.remainingSL, 4);

  const cut101 = calculateMonthlySalaryCut(emp101, state.attendance, state.leaves, 2026, 12);
  assert.equal(cut101.daysInMonth, 31);
  assert.equal(cut101.totalOffs, 10);
  assert.equal(cut101.approvedEL, 1.5);
  assert.equal(cut101.approvedSL, 4);
  assert.equal(cut101.salaryCutDays, 4.5);
  assert.equal(cut101.perDaySalary, Math.round((30000 / 31) * 100) / 100);
  assert.equal(cut101.deductionAmount, Math.round(4.5 * (30000 / 31)));
  assert.equal(cut101.netPayable, 30000 - cut101.deductionAmount);

  // Coordinator Salary Visibility default OFF (false); Manager/Senior Manager/Owner default ON (true)
  assert.equal(DEFAULT_VISIBILITY_CONFIG.coordinator.showSalaryColumns, false);
  assert.equal(hasPermission(state, ROLES.COORDINATOR, 'showSalaryColumns'), false);
  assert.equal(hasPermission(state, ROLES.MANAGER, 'showSalaryColumns'), true);
  assert.equal(hasPermission(state, ROLES.SENIOR_MANAGER, 'showSalaryColumns'), true);
  assert.equal(hasPermission(state, ROLES.OWNER, 'showSalaryColumns'), true);
  assert.equal(updateUserSalary(state, loginStandard(state, 'CRD201', 'Coord@123').user, 'EMP101', 35000).ok, false);

  // Inline Salary Update + Auto-recalculation (31,000 / 31 days = ₹1,000/day; 4.5 cut => ₹4,500 deduction; ₹26,500 net)
  const mgrUser = loginStandard(state, 'MGR301', 'Mgr@123').user;
  const salUpd = updateUserSalary(state, mgrUser, 'EMP101', 31000);
  assert.equal(salUpd.ok, true);
  state = salUpd.state;
  const emp101Updated = state.employees.find((e) => e.id === 'emp101');
  const cut101Updated = calculateMonthlySalaryCut(emp101Updated, state.attendance, state.leaves, 2026, 12);
  assert.equal(cut101Updated.perDaySalary, 1000);
  assert.equal(cut101Updated.deductionAmount, 4500);
  assert.equal(cut101Updated.netPayable, 26500);

  // Turning showSalaryColumns OFF for Manager blocks salary edit & omits salary columns in CSV
  state = updateVisibilityToggle(state, superAdmin, 'manager', 'showSalaryColumns', false).state;
  assert.equal(hasPermission(state, ROLES.MANAGER, 'showSalaryColumns'), false);
  assert.equal(updateUserSalary(state, mgrUser, 'EMP101', 35000).ok, false);

  const csvWithSalary = generateSalaryCutCsv([cut101Updated], 2026, 12, true);
  assert.ok(csvWithSalary.includes('Present Expected Hours,Actual Worked Hours,Hours Difference'));
  assert.ok(csvWithSalary.includes('2026-12,31,EMP101,Rahul Verma,Staff,Clinic Operations,13,10,1.5,4,4.5,'));
  assert.ok(csvWithSalary.includes(',31000,1000,4500,26500'));
  const csvNoSalary = generateSalaryCutCsv([cut101Updated], 2026, 12, false);
  assert.equal(csvNoSalary.includes('Monthly Salary'), false);
  assert.equal(csvNoSalary.includes('31000'), false);

  // 6b. Lock/Unlock label clarity & auto-sync on toggle
  assert.equal(t('en', 'lockSwitchLabel'), 'Locked');
  assert.equal(t('en', 'unlockedLabel'), 'Unlocked');
  assert.equal(t('hinglish', 'lockSwitchLabel'), 'Locked');
  assert.equal(t('hinglish', 'unlockedLabel'), 'Unlocked');
  assert.equal(isToggleLocked(state, 'staff', 'showMonthlySummary'), true);
  state = updateVisibilityToggle(state, superAdmin, 'staff', 'showMonthlySummary', true).state;
  assert.equal(isToggleLocked(state, 'staff', 'showMonthlySummary'), false);
  assert.equal(updateVisibilityToggle(state, ownerUser, 'staff', 'showMonthlySummary', false).ok, true);

  // 6c. Live Mode Reset Demo Safety (never touches Google Sheet, preserves live mode/URL, restores code defaults)
  const liveState = updateBackendSettings(state, superAdmin, 'live', 'https://script.google.com/macros/s/demo/exec').state;
  const resetFromLive = resetDemoState(liveState);
  assert.equal(resetFromLive.mode, 'live');
  assert.equal(resetFromLive.appsScriptUrl, 'https://script.google.com/macros/s/demo/exec');
  assert.ok(resetFromLive.geofence.officeName.includes('डर्मा रीडिफाइंड'));
  assert.equal(resetFromLive.geofence.allowedRadiusMeters, 60);
  assert.equal(hasPermission(resetFromLive, ROLES.MANAGER, 'showSalaryColumns'), true);
  assert.equal(hasPermission(resetFromLive, ROLES.COORDINATOR, 'showSalaryColumns'), false);

  // 6d. Self-Leave Approval Restriction & Upward Role Hierarchy
  const coordUser = loginStandard(resetFromLive, 'CRD201', 'Coord@123').user;
  const smgrUser = loginStandard(resetFromLive, 'SMG401', 'Smgr@123').user;
  let hierarchyState = resetFromLive;

  // Coordinator cannot approve their own leave, nor Manager/Senior Manager leave
  assert.equal(reviewLeave(hierarchyState, coordUser, 'LV-201-PENDING', 'APPROVED').ok, false);
  assert.equal(reviewLeave(hierarchyState, coordUser, 'LV-301-PENDING', 'APPROVED').ok, false);
  // Manager cannot approve their own leave, nor Senior Manager leave
  assert.equal(reviewLeave(hierarchyState, mgrUser, 'LV-301-PENDING', 'APPROVED').ok, false);
  assert.equal(reviewLeave(hierarchyState, mgrUser, 'LV-401-PENDING', 'APPROVED').ok, false);
  // Senior Manager cannot approve their own leave
  assert.equal(reviewLeave(hierarchyState, smgrUser, 'LV-401-PENDING', 'APPROVED').ok, false);

  // Matching email check blocks even if IDs differ
  assert.equal(
    canActorReviewLeave(
      { id: 'mgr_alias', role: ROLES.MANAGER, email: 'same@clinic.com' },
      { id: 'crd_user', role: ROLES.COORDINATOR, email: 'SAME@clinic.com' }
    ).allowed,
    false
  );

  // Upward approvals succeed: Manager -> Coordinator; Senior Manager -> Manager; Owner -> Senior Manager
  const appCoord = reviewLeave(hierarchyState, mgrUser, 'LV-201-PENDING', 'APPROVED');
  assert.equal(appCoord.ok, true);
  hierarchyState = appCoord.state;

  const appMgr = reviewLeave(hierarchyState, smgrUser, 'LV-301-PENDING', 'APPROVED');
  assert.equal(appMgr.ok, true);
  hierarchyState = appMgr.state;

  const appSmgr = reviewLeave(hierarchyState, ownerUser, 'LV-401-PENDING', 'APPROVED');
  assert.equal(appSmgr.ok, true);
  hierarchyState = appSmgr.state;

  // 6e. Self Attendance & Self Leave Excluded for Owner & Super Admin; Enabled for Staff..Senior Manager
  assert.equal(ATTENDANCE_TRACKED_ROLES.includes(ROLES.OWNER), false);
  assert.equal(ATTENDANCE_TRACKED_ROLES.includes(ROLES.SUPER_ADMIN), false);
  const validGeoSample = {
    lat: hierarchyState.geofence.officeLat,
    lng: hierarchyState.geofence.officeLng,
    accuracy: 12,
    timestamp: Date.now(),
    nowMs: Date.now(),
  };

  assert.equal(punchAttendance(hierarchyState, ownerUser, validGeoSample, 'CHECK_IN').ok, false);
  assert.equal(punchAttendance(hierarchyState, superAdmin, validGeoSample, 'CHECK_IN').ok, false);
  assert.equal(
    applyLeave(hierarchyState, ownerUser, { type: 'EL', startDate: '2026-12-25', endDate: '2026-12-25', days: 1, reason: 'Test' }, new Date('2026-12-04')).ok,
    false
  );
  assert.equal(punchAttendance(hierarchyState, coordUser, validGeoSample, 'CHECK_IN').ok, true);
  assert.equal(punchAttendance(hierarchyState, mgrUser, validGeoSample, 'CHECK_IN').ok, true);
  assert.equal(punchAttendance(hierarchyState, smgrUser, validGeoSample, 'CHECK_IN').ok, true);

  // 6g. 10-Rule Consolidated Spec Checks
  // Rule 2: SL Full-Day Only + Zero Balance Lock
  const emp102 = state.employees.find((e) => e.id === 'emp102'); // 0 SL left (4/4 used), 12 EL left in Dec
  assert.equal(
    applyLeave(state, emp102, { type: 'SL', durationMode: 'HALF', startDate: '2026-12-20', endDate: '2026-12-20', days: 0.5, reason: 'Sick' }, new Date('2026-12-04')).ok,
    false
  );
  const emp103 = state.employees.find((e) => e.id === 'emp103');
  assert.equal(
    applyLeave(state, emp103, { type: 'SL', durationMode: 'HALF', startDate: '2026-12-20', endDate: '2026-12-20', days: 0.5, reason: 'Sick' }, new Date('2026-12-04')).ok,
    false
  );
  // Zero SL balance blocks SL application (emp101 already used 4/4 SL in Dec 2026)
  const emp101Zero = resetFromLive.employees.find((e) => e.id === 'emp101');
  const slZeroRes = applyLeave(resetFromLive, emp101Zero, { type: 'SL', durationMode: 'FULL', startDate: '2026-12-20', endDate: '2026-12-20', days: 1, reason: 'Sick' }, new Date('2026-12-04'));
  assert.equal(slZeroRes.ok, false);
  assert.ok(slZeroRes.error.includes('0'));

  // Rule 3: Special/Advance Leave 12 EL recovery @ 1.5/mo over 8 months + stacking
  let advState = buildDemoSeedState();
  const advEmp = { ...advState.employees.find((e) => e.id === 'emp103'), id: 'emp_adv', displayId: 'EMPADV' };
  advState.employees.push(advEmp);
  const advApply = applyLeave(
    advState,
    advEmp,
    { requestKind: 'SPECIAL_ADVANCE', type: 'EL', startDate: '2026-01-05', endDate: '2026-01-16', days: 12, reason: 'Family wedding' },
    new Date('2026-01-02')
  );
  assert.equal(advApply.ok, true);
  advState = reviewLeave(advApply.state, mgrUser, advApply.leave.id, 'APPROVED').state;
  // Jan..Aug (8 months @ 1.5 = 12) -> remainingEL = 0, advanceDebtEL > 0 until Aug, then 1.5 in Sep
  assert.equal(calculateLeaveBalances(advEmp, advState.leaves, new Date('2026-08-15')).remainingEL, 0);
  assert.equal(calculateLeaveBalances(advEmp, advState.leaves, new Date('2026-09-15')).remainingEL, 1.5);
  assert.equal(calculateLeaveBalances(advEmp, advState.leaves, new Date('2026-09-15')).annualRemainingEL, 6);
  // Regular EL blocked while in debt (in May, accrued 7.5 < 12)
  assert.equal(
    applyLeave(advState, advEmp, { requestKind: 'REGULAR', type: 'EL', startDate: '2026-05-10', endDate: '2026-05-10', days: 1, reason: 'Test' }, new Date('2026-05-01')).ok,
    false
  );
  // Additional Special/Advance stacks onto debt
  const advStack = applyLeave(
    advState,
    advEmp,
    { requestKind: 'SPECIAL_ADVANCE', type: 'EL', startDate: '2026-05-10', endDate: '2026-05-12', days: 3, reason: 'Emergency' },
    new Date('2026-05-01')
  );
  assert.equal(advStack.ok, true);
  advState = reviewLeave(advStack.state, mgrUser, advStack.leave.id, 'APPROVED').state;
  assert.equal(calculateLeaveBalances(advEmp, advState.leaves, new Date('2026-09-15')).remainingEL, 0); // 13.5 - 15 < 0
  assert.equal(calculateLeaveBalances(advEmp, advState.leaves, new Date('2026-10-15')).remainingEL, 0); // 15 - 15 = 0
  assert.equal(calculateLeaveBalances(advEmp, advState.leaves, new Date('2026-11-15')).remainingEL, 1.5); // 16.5 - 15 = 1.5
  assert.equal(calculateLeaveBalances(advEmp, advState.leaves, new Date('2026-11-15')).annualRemainingEL, 3);

  // Rule 4: showAntiSpoofAuditLog default OFF for all below Super Admin
  for (const rk of ['staff', 'coordinator', 'manager', 'seniorManager', 'owner']) {
    assert.equal(DEFAULT_VISIBILITY_CONFIG[rk].showAntiSpoofAuditLog, false);
  }

  // Rule 7: Marked Clinic Boundary restricted to Super Admin only
  assert.equal(updateGeofenceConfig(resetFromLive, ownerUser, { officeLat: 28.65, officeLng: 77.32 }).ok, false);
  assert.equal(updateGeofenceConfig(resetFromLive, superAdmin, { officeLat: 28.6585, officeLng: 77.3235, allowedRadiusMeters: 60 }).ok, true);

  // Rule 8: Admin Login allows Coordinator..Super Admin and blocks Staff
  assert.equal(loginAdminEntry(resetFromLive, 'CRD201', 'Coord@123').ok, true);
  assert.equal(loginAdminEntry(resetFromLive, 'MGR301', 'Mgr@123').ok, true);
  assert.equal(loginAdminEntry(resetFromLive, 'SMG401', 'Smgr@123').ok, true);
  assert.equal(loginAdminEntry(resetFromLive, 'OWN501', 'Owner@123').ok, true);
  assert.equal(loginAdminEntry(resetFromLive, 'Jatinkhatri119@gmail.com', 'Komal@1201').ok, true);
  const staffAdminTry = loginAdminEntry(resetFromLive, 'EMP101', 'Staff@123');
  assert.equal(staffAdminTry.ok, false);
  assert.ok(staffAdminTry.error.includes('Staff'));

  // 6f. Report Name ("Monthly Report") & Period Range Selector (1m, 2m, 3m, 4m, Full Year)
  assert.ok(t('en', 'salaryCutReportTitle', { ym: '2026-12', days: 31 }).startsWith('Monthly Report'));
  assert.equal(t('en', 'tabReports'), 'Monthly Report');
  assert.equal(resolveReportPeriodMonths(2026, 12, '1m').length, 1);
  assert.equal(resolveReportPeriodMonths(2026, 12, '2m').length, 2);
  assert.equal(resolveReportPeriodMonths(2026, 12, '3m').length, 3);
  assert.equal(resolveReportPeriodMonths(2026, 12, '4m').length, 4);
  assert.equal(resolveReportPeriodMonths(2026, 12, 'year').length, 12);

  const p2m = calculatePeriodSalaryReport(emp101Updated, state.attendance, state.leaves, 2026, 12, '2m');
  assert.equal(p2m.monthCount, 2);
  assert.equal(p2m.daysInMonth, 61); // Nov (30) + Dec (31)
  assert.equal(p2m.periodSalary, 62000);
  assert.equal(p2m.salaryCutDays, 4.5);
  assert.equal(p2m.deductionAmount, 4500);
  assert.equal(p2m.netPayable, 57500);

  const pYear = calculatePeriodSalaryReport(emp101Updated, state.attendance, state.leaves, 2026, 12, 'year');
  assert.equal(pYear.monthCount, 12);
  assert.equal(pYear.daysInMonth, 365);
  assert.equal(pYear.periodSalary, 372000);

  const appJs = fs.readFileSync(path.join(rootDir, 'js', 'app.js'), 'utf8');
  assert.ok(appJs.includes('id="report-period-select"'));
  assert.ok(appJs.includes("tr('period1m')") && appJs.includes("tr('periodYear')"));
  assert.ok(appJs.includes('beforeinstallprompt'));
  assert.ok(appJs.includes('serviceWorker.register'));
  assert.ok(appJs.includes('isIosDevice'));
  assert.equal(appJs.includes('Generated by ${escapeHtml(sessionUser.name)}'), false);
  assert.ok(appJs.includes('matrix-table') && appJs.includes('late-text'));

  // 6h. Live Apps Script URL, Default LIVE Mode, Fetch Config & Netlify Config
  const liveSeed = buildDemoSeedState();
  assert.equal(liveSeed.mode, 'live');
  assert.equal(
    liveSeed.appsScriptUrl,
    'https://script.google.com/macros/s/AKfycbxQX2jlCkNhwKZRGIqdYzfVfwdpAyxD_Hrw1gBxbepVfisYvE3H6oIgUXq_mbeedMkA/exec'
  );
  const storageJs = fs.readFileSync(path.join(rootDir, 'js', 'storage.js'), 'utf8');
  assert.ok(storageJs.includes("redirect: 'follow'"));
  assert.ok(storageJs.includes("text/plain;charset=utf-8"));
  assert.ok(storageJs.includes('fallbackToDemo: true'));
  const netlifyToml = fs.readFileSync(path.join(rootDir, 'netlify.toml'), 'utf8');
  assert.ok(netlifyToml.includes('publish = "."'));
  assert.ok(netlifyToml.includes('to = "/index.html"'));
  assert.equal(fs.existsSync(path.join(rootDir, 'deploy.sh')), true);
  assert.ok(appJs.includes('data-toggle-pw="new-emp-password"'));
  assert.ok(appJs.includes('data-toggle-pw="cfg-sadm-pw"'));
  assert.ok(appJs.includes('upsertLiveUserToLocalCache'));
  assert.ok(appJs.includes("liveAction = isEditing ? 'editUser' : 'addUser'"));

  // 6i. Super Admin-only Full Fresh Reset
  assert.equal(resetAllDataState(liveSeed, ownerUser).ok, false);
  const freshReset = resetAllDataState(liveSeed, superAdmin);
  assert.equal(freshReset.ok, true);
  assert.equal(freshReset.state.employees.length, 0);
  assert.equal(freshReset.state.attendance.length, 0);
  assert.equal(freshReset.state.auditLogs.length, 0);
  assert.equal(freshReset.state.leaves.length, 0);
  assert.equal(freshReset.state.mode, 'live');
  assert.ok(freshReset.state.geofence.officeName.includes('डर्मा रीडिफाइंड'));
  const codeGs = fs.readFileSync(path.join(rootDir, 'Code.gs'), 'utf8');
  assert.ok(codeGs.includes("case 'resetAllData':"));
  assert.ok(codeGs.includes('function handleResetAllData_(body)'));
  assert.equal(codeGs.includes("uSheet.appendRow(['emp101'"), false);
  const freshLoaded = loadState();
  assert.equal(freshLoaded.employees.length, 0);
  assert.equal(freshLoaded.attendance.length, 0);
  assert.equal(freshLoaded.auditLogs.length, 0);
  assert.equal(freshLoaded.leaves.length, 0);
  assert.equal(freshLoaded.mode, 'live');
  assert.equal(t('en', 'resetDemo'), 'Reset');
  assert.equal(t('hinglish', 'resetDemo'), 'Reset');

  // 6j. Cross-Device Live Dashboard Sync & Shift Start/End Columns
  assert.ok(codeGs.includes('ensureUsersShiftColumns_'));
  assert.ok(codeGs.includes('formatCellByHeader_'));
  assert.ok(codeGs.includes("shiftStart: String(u.shiftStart || '09:30')"));
  assert.ok(codeGs.includes("shiftEnd: String(u.shiftEnd || '18:30')"));
  assert.ok(appJs.includes('refreshFromLiveBackend'));
  assert.ok(appJs.includes("getDashboardData"));
  const syncedState = applyLiveDashboardSnapshot(freshLoaded, {
    ok: true,
    employees: [
      { id: 'emp901', displayId: 'EMP901', name: 'Remote Staff', role: 'Staff', department: 'Clinic', shiftStart: '10:00', shiftEnd: '19:00' },
    ],
    attendance: [{ id: 'ATT-1', empId: 'emp901', date: '2026-12-06', checkIn: '10:05', status: 'PRESENT', offUnits: 0 }],
    auditLogs: [],
    leaves: [],
    geofence: { ...freshLoaded.geofence, allowedRadiusMeters: 75 },
  });
  assert.equal(syncedState.employees.length, 1);
  assert.equal(syncedState.employees[0].shiftStart, '10:00');
  assert.equal(syncedState.employees[0].shiftEnd, '19:00');
  assert.equal(syncedState.geofence.allowedRadiusMeters, 75);
  assert.equal(syncedState.attendance.length, 1);

  // 6k. Simulator restricted to Owner/Super Admin, Mobile Attendance Cards, and SW v2
  assert.ok(appJs.includes('sessionUser.role === ROLES.OWNER || sessionUser.role === ROLES.SUPER_ADMIN'));
  assert.ok(appJs.includes('matrix-dow'));
  assert.equal(appJs.includes('matrix-sun'), false);
  assert.ok(appJs.includes('att-log-desktop-matrix'));
  assert.equal(appJs.includes('monthIndex'), false);
  assert.ok(appJs.includes('getDaysInMonth(year, month)'));
  assert.equal(appJs.includes('lateMins}m)'), false);
  assert.equal(formatCompactAmPm('11:00'), '11am');
  assert.equal(formatCompactAmPm('21:00'), '9pm');
  assert.equal(formatCompactAmPm('19:11'), '7:11pm');
  assert.equal(formatCompactAmPm('09:30'), '9:30am');

  // 6l. Auto Half-Day (HD), Missed Check-In/Out & Timing Adjustment Workflow
  const shiftEmp = { id: 'emp_hd', role: ROLES.STAFF, shiftStart: '09:30', shiftEnd: '18:30' };
  assert.equal(evaluateShiftAttendanceStatus(shiftEmp, { date: '2026-12-05', checkIn: '12:30', checkOut: '18:30', status: 'PRESENT' }, null, '2026-12-06'), 'HALF_DAY');
  assert.equal(evaluateShiftAttendanceStatus(shiftEmp, { date: '2026-12-05', checkIn: '09:30', checkOut: '', status: 'PRESENT' }, null, '2026-12-06'), 'LEAVE_OFF');
  assert.equal(evaluateShiftAttendanceStatus(shiftEmp, { date: '2026-12-05', checkIn: '09:30', checkOut: '13:00', status: 'PRESENT' }, null, '2026-12-06'), 'HALF_DAY');
  assert.equal(evaluateShiftAttendanceStatus(shiftEmp, { date: '2026-12-05', checkIn: '09:30', checkOut: '18:30', status: 'PRESENT' }, null, '2026-12-06'), 'PRESENT');

  let reqState = buildDemoSeedState();
  const staff101 = reqState.employees.find((e) => e.id === 'emp101');
  const mgr301 = reqState.employees.find((e) => e.id === 'mgr301');
  const mci = submitAttendanceRequest(reqState, staff101, { reqType: 'MISSED_CHECK_IN', date: '2026-12-27', checkIn: '09:35', checkOut: '18:30', reason: 'Forgot punch' });
  assert.equal(mci.ok, true);
  reqState = reviewAttendanceRequest(mci.state, mgr301, mci.request.id, 'APPROVED').state;
  const att27 = reqState.attendance.find((a) => a.empId === 'emp101' && a.date === '2026-12-27');
  assert.equal(att27.status, 'PRESENT');

  const tAdj = submitAttendanceRequest(reqState, staff101, { reqType: 'TIMING_ADJUSTMENT', date: '2026-12-28', checkIn: '12:15', checkOut: '18:30', desiredStatus: 'PRESENT', reason: 'Approved late arrival' });
  assert.equal(tAdj.ok, true);
  reqState = reviewAttendanceRequest(tAdj.state, mgr301, tAdj.request.id, 'APPROVED').state;
  const att28 = reqState.attendance.find((a) => a.empId === 'emp101' && a.date === '2026-12-28');
  assert.equal(att28.status, 'PRESENT');
  assert.equal(att28.approvedTimingAdjustment, true);
  assert.ok(codeGs.includes('handleSubmitAttendanceRequest_') && codeGs.includes('handleReviewAttendanceRequest_'));

  // 6m. Individual Week Off (WO) Direct Scheduled vs Approval Queue
  const woEmpRes = addUser(reqState, mgr301, { id: 'EMPWO1', name: 'WO Staff', role: 'Staff', department: 'Clinic', weekOffDay: 'Monday', password: 'Wo@123' });
  assert.equal(woEmpRes.ok, true);
  reqState = woEmpRes.state;
  const woEmp = reqState.employees.find((e) => e.id === 'empwo1');
  assert.equal(woEmp.weekOffDay, 'Monday');
  // 2026-12-07 is Monday -> direct WO
  const directWo = submitAttendanceRequest(reqState, woEmp, { reqType: 'WEEK_OFF', date: '2026-12-07', reason: 'Scheduled WO' });
  assert.equal(directWo.ok, true);
  assert.equal(directWo.directWeekOff, true);
  reqState = directWo.state;
  assert.equal(reqState.attendance.find((a) => a.empId === 'empwo1' && a.date === '2026-12-07').status, 'WEEK_OFF');
  // 2026-12-08 is Tuesday (non-scheduled) -> Approval Queue
  const queuedWo = submitAttendanceRequest(reqState, woEmp, { reqType: 'WEEK_OFF', date: '2026-12-08', reason: 'Swap WO' });
  assert.equal(queuedWo.ok, true);
  assert.equal(queuedWo.directWeekOff, undefined);
  assert.equal(queuedWo.request.status, 'PENDING');
  reqState = reviewAttendanceRequest(queuedWo.state, mgr301, queuedWo.request.id, 'APPROVED').state;
  assert.equal(reqState.attendance.find((a) => a.empId === 'empwo1' && a.date === '2026-12-08').status, 'WEEK_OFF');
  assert.ok(appJs.includes('code-wo') && appJs.includes('new-emp-weekoff'));
  assert.ok(codeGs.includes('handleMarkWeekOff_') && codeGs.includes('weekOffDay'));

  // 6n. Self Change Password for all logged-in members
  assert.equal(changeOwnPassword(reqState, woEmp, 'WrongPw', 'NewPass@1').ok, false);
  assert.equal(changeOwnPassword(reqState, woEmp, 'Wo@123', '123').ok, false);
  const cpOk = changeOwnPassword(reqState, woEmp, 'Wo@123', 'NewWo@999');
  assert.equal(cpOk.ok, true);
  assert.equal(loginStandard(cpOk.state, 'EMPWO1', 'Wo@123').ok, false);
  assert.equal(loginStandard(cpOk.state, 'EMPWO1', 'NewWo@999').ok, true);
  assert.ok(codeGs.includes("case 'changePassword':") && codeGs.includes('function handleChangePassword_'));
  assert.ok(appJs.includes("category === 'PRESENT'"));
  assert.ok(appJs.includes('id="report-month-select"'));
  assert.ok(appJs.includes('getReportMonthOptions'));
  assert.ok(appJs.includes('formatMatrixCodeBadge'));
  assert.equal(normalizeDateToYmd('06/12/2026'), '2026-12-06');
  assert.equal(normalizeDateToYmd('12/25/2026'), '2026-12-25');
  assert.equal(normalizeDateToYmd('2026-12-06T09:30:00Z'), '2026-12-06');

  // 7. Static checks on PWA manifest, Service Worker, HTML, CSS & JS
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
  for (const ic of manifest.icons) {
    assert.equal(fs.existsSync(path.join(rootDir, ic.src.replace('./', ''))), true, `Missing icon ${ic.src}`);
  }
  const swJs = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf8');
  assert.ok(swJs.includes('APP_SHELL_ASSETS'));
  assert.ok(swJs.includes('derma-attendance-pwa-v11'));

  const css = fs.readFileSync(path.join(rootDir, 'css', 'styles.css'), 'utf8');
  assert.ok(css.includes('size: A4 landscape'));
  assert.ok(css.includes('overflow: visible !important'));
  assert.ok(css.includes('width: 100% !important'));
  assert.ok(css.includes('@media (max-width: 767px)'));
  assert.ok(css.includes('@media (min-width: 768px) and (max-width: 1023px)'));
  assert.ok(css.includes('@media (min-width: 1024px)'));

  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.equal((html.match(/class="login-tab\b/g) || []).length, 2);
  assert.equal(html.includes('Komal@1201'), false);
  assert.equal(html.includes('Jatinkhatri119'), false);
  assert.ok(html.includes('rel="manifest" href="manifest.json"'));
  assert.ok(html.includes('apple-mobile-web-app-capable'));
  assert.ok(html.includes('id="login-install-btn"') && html.includes('id="app-install-btn"'));
  assert.ok(html.includes('id="install-modal"'));
  assert.ok(html.includes('data-toggle-pw="normal-password"'));
  assert.ok(html.includes('data-toggle-pw="admin-password"'));
  assert.ok(html.includes('>Reset</button>'));
  assert.ok(html.includes('id="app-change-pw-btn"') && html.includes('id="change-pw-modal"'));

  for (const jsFile of ['app.js', 'config.js', 'crypto.js', 'i18n.js', 'leave-engine.js', 'storage.js']) {
    const content = fs.readFileSync(path.join(rootDir, 'js', jsFile), 'utf8');
    assert.equal(/(?<!\.)\b(alert|confirm|prompt)\s*\(/.test(content), false, `Forbidden dialog call in ${jsFile}`);
  }

  console.log('ALL UPDATED VERIFICATION TESTS PASSED (100%).');
}

runTests();
