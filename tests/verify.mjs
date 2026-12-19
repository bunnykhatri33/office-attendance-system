import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ROLES,
  ATTENDANCE_TRACKED_ROLES,
  DEFAULT_VISIBILITY_CONFIG,
  DEFAULT_GEOFENCE_CONFIG,
  DEFAULT_ROOM_CHECKLIST_TEMPLATES,
  buildDefaultNationalHolidaysForYear,
  buildDemoSeedState,
} from '../js/config.js';
import { sha256Hex } from '../js/crypto.js';
import {
  t,
  getDefaultLanguageForLoginTab,
  getDefaultLanguageForRole,
} from '../js/i18n.js';
import {
  getDaysInMonth,
  getLocalTodayYmd,
  resolveDayAttendanceCell,
  calculateLeaveBalances,
  calculateMonthlySalaryCut,
  calculatePeriodSalaryReport,
  resolveReportPeriodMonths,
  resolveAttendanceStatusCategory,
  formatCompactAmPm,
  evaluateShiftAttendanceStatus,
  evaluateShiftLateInfo,
  isScheduledWeekOffDate,
  isHolidayDate,
  getHolidayLabel,
  getFixedOccasionTargetDateForYear,
  isBirthdayOnDate,
  isAnniversaryOnDate,
  resolveLeaveDisplayCategory,
  validateFixedOccasionLeave,
  calculateCompOffSummary,
  normalizeDateToYmd,
  isPointInPolygon,
  evaluateGeofenceAndAntiSpoof,
  generateSalaryCutCsv,
  buildLeaveShareSummary,
  buildAttendanceRequestShareSummary,
  buildWhatsAppShareUrl,
  buildMailtoShareUrl,
  buildGmailComposeUrl,
  formatEmpCode,
  generateNextEmpCode,
  ensureEmployeeCodes,
  getEmployeeDisplayCode,
  formatAsciiInr,
  formatSlipDateDDMMMYYYY,
  formatSlipPayPeriod,
  formatShplEmpId,
  formatSlipDesignation,
  canActorViewTargetSalary,
  canEditPayrollControls,
  canActorIssueOfferLetter,
  canActorIssueLetter,
  LETTER_DESIGNATION_PRESETS,
  resolveLetterDesignationProfileKey,
  resolveLetterDesignationProfileKeys,
  getRoleSpecificLetterDuties,
  buildOfferLetterData,
  buildExperienceLetterData,
  filterLeavesForMonth,
  filterAttendanceRequestsForMonth,
  formatIndianNumberWords,
  formatOrdinalLongDate,
  formatUiRoleLabel,
  formatUiDisplayName,
  formatReviewedByDisplay,
  buildMonthlyGraceMap,
  calculateSalarySlipBreakdown,
  estimatePasswordStrength,
  suggestStrongPassword,
  validateUploadAttachmentFile,
  buildStaffProfileCardSummary,
  getAllowedChecklistTracksForUser,
  getChecklistAccessMode,
  canActorViewChecklistSection,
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
  syncSessionWithState,
  updateVisibilityToggle,
  updateVisibilityLock,
  applyLeave,
  findDuplicateOrConflictingLeave,
  findDuplicateOrConflictingAttendanceRequest,
  canActorReviewLeave,
  reviewLeave,
  submitAttendanceRequest,
  reviewAttendanceRequest,
  overrideAttendanceStatus,
  submitDemoRoomChecklist,
  addUser,
  editUser,
  updateUserSalary,
  deleteUser,
  punchAttendance,
  updateGeofenceConfig,
  canActorManageHolidays,
  updateHolidaysConfig,
  updateSuperAdminCredentials,
  changeOwnPassword,
  updateBackendSettings,
} from '../js/storage.js';
import {
  DEC2026_REMOVED_USER_IDS,
  DEC2026_BIOMETRIC_USERS,
  DEC2026_EXTRA_USERS,
  DEC2026_BIOMETRIC_ROWS,
  DEC2026_EXTRA_ROWS,
  DEC2026_APPROVED_LEAVES,
  mapDec2026BiometricRowToAttendance,
} from '../js/dec2026-import.js';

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

  // 1. Multi-language defaults & switching (English default; Hinglish ONLY for Housekeeping)
  assert.equal(getDefaultLanguageForLoginTab('admin'), 'en');
  assert.equal(getDefaultLanguageForLoginTab('normal'), 'en');
  assert.equal(getDefaultLanguageForRole(ROLES.SUPER_ADMIN), 'en');
  assert.equal(getDefaultLanguageForRole(ROLES.OWNER), 'en');
  assert.equal(getDefaultLanguageForRole(ROLES.SENIOR_MANAGER), 'en');
  assert.equal(getDefaultLanguageForRole(ROLES.MANAGER), 'en');
  assert.equal(getDefaultLanguageForRole(ROLES.COORDINATOR), 'en');
  assert.equal(getDefaultLanguageForRole(ROLES.STAFF), 'en');
  assert.equal(getDefaultLanguageForRole({ role: ROLES.STAFF, department: 'Front Desk' }), 'en');
  assert.equal(getDefaultLanguageForRole({ role: ROLES.STAFF, department: 'House Keeping' }), 'hinglish');
  assert.equal(getDefaultLanguageForRole({ role: ROLES.STAFF, department: 'Housekeeping' }), 'hinglish');
  assert.equal(getDefaultLanguageForRole(ROLES.STAFF, 'Housekeeping'), 'hinglish');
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
  const todayNow = new Date(2026, 11, 28, 9, 0).getTime();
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
  assert.ok(csvWithSalary.includes('2026-12,31,EMP001,Rahul Verma,Staff,Clinic Operations,13,10,1.5,4,4.5,'));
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

  // Coordinator can approve Manager / Senior Manager leaves, while self-approval remains blocked for all roles
  assert.equal(reviewLeave(hierarchyState, coordUser, 'LV-201-PENDING', 'APPROVED').ok, false);
  // Manager cannot approve their own leave; Senior Manager cannot approve their own leave
  assert.equal(reviewLeave(hierarchyState, mgrUser, 'LV-301-PENDING', 'APPROVED').ok, false);
  assert.equal(reviewLeave(hierarchyState, smgrUser, 'LV-401-PENDING', 'APPROVED').ok, false);

  // Matching email check blocks even if IDs differ
  assert.equal(
    canActorReviewLeave(
      { id: 'mgr_alias', role: ROLES.MANAGER, email: 'same@clinic.com' },
      { id: 'crd_user', role: ROLES.COORDINATOR, email: 'SAME@clinic.com' }
    ).allowed,
    false
  );
  // Staff cannot approve anyone; Coordinator CAN approve Manager & Senior Manager leaves
  assert.equal(
    canActorReviewLeave(
      { id: 'emp101', role: ROLES.STAFF },
      { id: 'emp102', role: ROLES.STAFF }
    ).allowed,
    false
  );
  assert.equal(canActorReviewLeave(coordUser, mgrUser).allowed, true);
  assert.equal(canActorReviewLeave(coordUser, smgrUser).allowed, true);

  // Coordinator -> Manager leave; Coordinator -> Senior Manager leave; Manager -> Coordinator leave
  const appCoordByMgr = reviewLeave(hierarchyState, mgrUser, 'LV-201-PENDING', 'APPROVED');
  assert.equal(appCoordByMgr.ok, true);
  hierarchyState = appCoordByMgr.state;

  const appMgrByCoord = reviewLeave(hierarchyState, coordUser, 'LV-301-PENDING', 'APPROVED');
  assert.equal(appMgrByCoord.ok, true);
  hierarchyState = appMgrByCoord.state;

  const appSmgrByCoord = reviewLeave(hierarchyState, coordUser, 'LV-401-PENDING', 'APPROVED');
  assert.equal(appSmgrByCoord.ok, true);
  hierarchyState = appSmgrByCoord.state;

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

  const p2m = calculatePeriodSalaryReport({ ...emp101Updated, joinDate: '2026-12-01' }, state.attendance, state.leaves, 2026, 12, '2m', { todayStr: '2026-12-11' });
  assert.equal(p2m.monthCount, 2);
  assert.equal(p2m.daysInMonth, 61); // Nov (30) + Dec (31)
  assert.equal(p2m.periodSalary, 62000);
  assert.equal(p2m.salaryCutDays, 4.5);
  assert.equal(p2m.deductionAmount, 4500);
  assert.equal(p2m.netPayable, 57500);

  const pYear = calculatePeriodSalaryReport({ ...emp101Updated, joinDate: '2026-12-01' }, state.attendance, state.leaves, 2026, 12, 'year', { todayStr: '2026-12-11' });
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
  assert.ok(swJs.includes('derma-attendance-pwa-v42'));
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable' && i.sizes === '192x192'));
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable' && i.sizes === '512x512'));
  assert.equal(fs.existsSync(path.join(rootDir, 'icons', 'logo.png')), true);
  assert.ok(swJs.includes('isBypassRequest'));
  assert.ok(swJs.includes("req.mode === 'navigate'"));

  // 8. Phase 1 Features Verification
  // 8a. Duplicate Pending Request Guard (Frontend + Code.gs)
  let p1State = buildDemoSeedState(new Date(2026, 11, 4));
  const p1Emp = p1State.employees.find((e) => e.id === 'emp102');
  // emp102 already has LV-102-PENDING on 2026-12-24
  const dupPendingLeave = applyLeave(
    p1State,
    p1Emp,
    { type: 'EL', startDate: '2026-12-23', endDate: '2026-12-25', days: 3, reason: 'Overlap test' },
    new Date('2026-12-04')
  );
  assert.equal(dupPendingLeave.ok, false);
  assert.ok(dupPendingLeave.error.includes('PENDING'));
  // Approved leave conflict (emp102 has LV-102-EL on 2026-12-19..20)
  const dupApprovedLeave = applyLeave(
    p1State,
    p1Emp,
    { type: 'EL', startDate: '2026-12-19', endDate: '2026-12-19', days: 1, reason: 'Conflict test' },
    new Date('2026-12-04')
  );
  assert.equal(dupApprovedLeave.ok, false);
  assert.ok(dupApprovedLeave.error.includes('APPROVED'));
  // Duplicate pending attendance request guard on same date
  const req1 = submitAttendanceRequest(p1State, p1Emp, {
    reqType: 'MISSED_CHECK_IN',
    date: '2026-12-27',
    checkIn: '09:35',
    reason: 'Forgot punch',
  });
  assert.equal(req1.ok, true);
  p1State = req1.state;
  const dupReqSameDate = submitAttendanceRequest(p1State, p1Emp, {
    reqType: 'TIMING_ADJUSTMENT',
    date: '2026-12-27',
    checkIn: '10:00',
    reason: 'Duplicate date request',
  });
  assert.equal(dupReqSameDate.ok, false);
  assert.ok(dupReqSameDate.error.includes('PENDING'));
  // Conflicting leave blocks attendance request on same date
  const reqOnPendingLeave = submitAttendanceRequest(p1State, p1Emp, {
    reqType: 'MISSED_CHECK_IN',
    date: '2026-12-24',
    checkIn: '09:35',
    reason: 'Conflict with pending leave',
  });
  assert.equal(reqOnPendingLeave.ok, false);
  assert.ok(reqOnPendingLeave.error.includes('leave'));
  // Conflicting existing punch blocks duplicate MISSED_CHECK_IN
  const reqOnPresentDay = submitAttendanceRequest(p1State, p1Emp, {
    reqType: 'MISSED_CHECK_IN',
    date: '2026-12-05',
    checkIn: '09:30',
    reason: 'Already checked in',
  });
  assert.equal(reqOnPresentDay.ok, false);
  assert.ok(typeof findDuplicateOrConflictingLeave === 'function');
  assert.ok(typeof findDuplicateOrConflictingAttendanceRequest === 'function');
  assert.ok(codeGs.includes('findDuplicateOrConflictingLeave_') && codeGs.includes('findDuplicateOrConflictingAttendanceRequest_'));

  // 8b. Auto Week-Off (WO), Shift-Wise Late Mark & Configurable Grace Period Rule
  const p1Sadm = loginSuperAdmin(p1State, 'Jatinkhatri119@gmail.com', 'Komal@1201').user;
  const p1Mgr = p1State.employees.find((e) => e.id === 'mgr301');
  const woStaffRes = addUser(p1State, p1Mgr, {
    id: 'EMP_CO1',
    name: 'CompOff Staff',
    role: 'Staff',
    department: 'Clinic',
    shiftStart: '10:00',
    shiftEnd: '19:00',
    weekOffDay: 'Sunday',
    joinDate: '2026-01-01',
    monthlySalary: 31000,
    password: 'Co@123',
  });
  assert.equal(woStaffRes.ok, true);
  p1State = woStaffRes.state;
  const coEmp = p1State.employees.find((e) => e.id === 'emp_co1');
  // 2026-12-06 is Sunday -> Auto Week-Off true
  assert.equal(isScheduledWeekOffDate(coEmp, '2026-12-06'), true);
  assert.equal(isScheduledWeekOffDate(coEmp, '2026-12-07'), false);
  // Grace period 15m default: 10:15 NOT late, 10:16 IS late (16m)
  assert.equal(evaluateShiftLateInfo(coEmp, { status: 'PRESENT', checkIn: '10:15' }, 15).isLate, false);
  const late16 = evaluateShiftLateInfo(coEmp, { status: 'PRESENT', checkIn: '10:16' }, 15);
  assert.equal(late16.isLate, true);
  assert.equal(late16.lateMinutes, 16);
  // Configurable grace period 20m: 10:16 NOT late, 10:21 IS late (21m)
  p1State = updateGeofenceConfig(p1State, p1Sadm, {
    ...p1State.geofence,
    gracePeriodMinutes: 20,
    holidays: '2026-12-25',
  }).state;
  assert.equal(p1State.geofence.gracePeriodMinutes, 20);
  assert.equal(isHolidayDate('2026-12-25', p1State.geofence.holidays), true);
  assert.equal(evaluateShiftLateInfo(coEmp, { status: 'PRESENT', checkIn: '10:16' }, p1State.geofence.gracePeriodMinutes).isLate, false);
  assert.equal(evaluateShiftLateInfo(coEmp, { status: 'PRESENT', checkIn: '10:21' }, p1State.geofence.gracePeriodMinutes).isLate, true);

  // 8c. Week-Off & Holiday Work -> Comp-Off Balance Accrual & Usage
  // Punch in on Sunday 2026-12-06 (Week-Off) at 10:15 (within 20m grace -> PRESENT + Comp-Off +1)
  const sunPunchMs = new Date(2026, 11, 6, 10, 15).getTime();
  const sunPunch = punchAttendance(
    p1State,
    coEmp,
    {
      lat: p1State.geofence.officeLat + 0.00005,
      lng: p1State.geofence.officeLng + 0.00005,
      accuracy: 12,
      timestamp: sunPunchMs,
      nowMs: sunPunchMs,
    },
    'CHECK_IN'
  );
  assert.equal(sunPunch.ok, true);
  assert.equal(sunPunch.workedOnWeekOff, true);
  assert.equal(sunPunch.record.status, 'PRESENT');
  assert.equal(sunPunch.lateInfo.graced, true);
  p1State = sunPunch.state;
  // Punch in on Holiday 2026-12-25 -> +1 Comp-Off (total 2 earned)
  const holPunchMs = new Date(2026, 11, 25, 10, 0).getTime();
  const holPunch = punchAttendance(
    p1State,
    coEmp,
    {
      lat: p1State.geofence.officeLat + 0.00005,
      lng: p1State.geofence.officeLng + 0.00005,
      accuracy: 12,
      timestamp: holPunchMs,
      nowMs: holPunchMs,
    },
    'CHECK_IN'
  );
  assert.equal(holPunch.ok, true);
  assert.equal(holPunch.workedOnWeekOff, true);
  p1State = holPunch.state;

  const coSummary = calculateCompOffSummary(coEmp, p1State.attendance, p1State.leaves, new Date(2026, 11, 15), p1State.geofence.holidays);
  assert.equal(coSummary.earnedCompOff, 2);
  assert.equal(coSummary.remainingCompOff, 2);
  const coBal = calculateLeaveBalances(coEmp, p1State.leaves, new Date(2026, 11, 15), p1State.attendance, p1State.geofence.holidays);
  assert.equal(coBal.remainingCompOff, 2);

  // Apply and approve 1 day Comp-Off (CO) leave -> remainingCompOff becomes 1 and offsets 1 LEAVE_OFF day
  p1State.attendance.push({
    id: 'ATT-CO-OFF',
    empId: 'emp_co1',
    date: '2026-12-29',
    status: 'LEAVE_OFF',
    offUnits: 1,
  });
  const applyCoRes = applyLeave(
    p1State,
    coEmp,
    { type: 'CO', durationMode: 'FULL', startDate: '2026-12-29', endDate: '2026-12-29', days: 1, reason: 'Using Sunday Comp-Off' },
    new Date(2026, 11, 29)
  );
  assert.equal(applyCoRes.ok, true);
  p1State = reviewLeave(applyCoRes.state, p1Mgr, applyCoRes.leave.id, 'APPROVED').state;
  const coBalAfter = calculateLeaveBalances(coEmp, p1State.leaves, new Date(2026, 11, 29), p1State.attendance, p1State.geofence.holidays);
  assert.equal(coBalAfter.usedCompOff, 1);
  assert.equal(coBalAfter.remainingCompOff, 1);
  const coCut = calculateMonthlySalaryCut(coEmp, p1State.attendance, p1State.leaves, 2026, 12, { todayStr: '2026-11-30' });
  assert.equal(coCut.approvedCO, 1);
  assert.equal(coCut.salaryCutDays, 0);
  assert.ok(codeGs.includes('calcCompOffBalance_') && codeGs.includes('gracePeriodMinutes'));

  // 8d. Mobile Navigation, Collapsible Sections & Comp-Off UI markers
  assert.ok(appJs.includes('mobile-nav-bar') && appJs.includes('data-mobile-tab'));
  assert.ok(appJs.includes('section-collapse-btn') && appJs.includes('data-collapse-toggle'));
  assert.ok(appJs.includes('att-log-mobile-cards') && appJs.includes('code-co'));
  assert.ok(appJs.includes('cfg-grace-period') && appJs.includes('cfg-holidays'));

  // 9. Phase 2 Features Verification
  // 9a. One-Click WhatsApp & Email Share
  const lvSummary = buildLeaveShareSummary(applyCoRes.leave, coEmp, 'Derma Redefined');
  assert.ok(lvSummary.subject.includes('CompOff Staff'));
  assert.ok(lvSummary.body.includes('Comp-Off (CO)') && lvSummary.body.includes('2026-12-29'));
  const waUrl = buildWhatsAppShareUrl(lvSummary.body);
  assert.ok(waUrl.startsWith('https://wa.me/?text=') && waUrl.includes(encodeURIComponent('CompOff Staff')));
  const mailUrl = buildMailtoShareUrl(lvSummary.subject, lvSummary.body, 'mgr@clinic.com');
  assert.ok(mailUrl.startsWith('mailto:mgr%40clinic.com?subject=') && mailUrl.includes('&body='));
  const gmailUrl = buildGmailComposeUrl(lvSummary.subject, lvSummary.body, 'mgr@clinic.com');
  assert.ok(gmailUrl.startsWith('https://mail.google.com/mail/?view=cm&fs=1&to='));

  const reqSummary = buildAttendanceRequestShareSummary(req1.request, p1Emp, 'Derma Redefined');
  assert.ok(reqSummary.body.includes('MISSED_CHECK_IN') && reqSummary.body.includes('2026-12-27'));
  assert.ok(appJs.includes('renderShareActionsHtml') && appJs.includes('buildLeaveShareSummary') && appJs.includes('buildAttendanceRequestShareSummary'));
  assert.ok(codeGs.includes('handleSendNotificationEmail_') && codeGs.includes("case 'sendNotificationEmail':"));

  // 9b. Payroll & Salary-Cut Improvements + Individual Salary Slip
  const payrollEmp = {
    id: 'emp_pay',
    displayId: 'EMPPAY',
    name: 'Pay Breakdown User',
    role: ROLES.STAFF,
    department: 'Clinic',
    shiftStart: '09:30',
    shiftEnd: '18:30',
    weekOffDay: 'Sunday',
    joinDate: '2026-01-01',
    monthlySalary: 31000,
  };
  const payrollAtt = [
    { empId: 'emp_pay', date: '2026-12-01', checkIn: '09:50', checkOut: '18:30', status: 'PRESENT', offUnits: 0 }, // 20m late (>15m)
    { empId: 'emp_pay', date: '2026-12-02', checkIn: '09:30', checkOut: '14:00', status: 'HALF_DAY', offUnits: 0.5 }, // half day
    { empId: 'emp_pay', date: '2026-12-03', status: 'LEAVE_OFF', offUnits: 1 }, // 1 unpaid off
    { empId: 'emp_pay', date: '2026-12-06', checkIn: '09:30', checkOut: '18:30', status: 'PRESENT', offUnits: 0 }, // Sunday WO worked (+1 CO)
  ];
  const payrollLeaves = [
    { id: 'LV-PAY-ADV', empId: 'emp_pay', type: 'EL', requestKind: 'SPECIAL_ADVANCE', days: 1, startDate: '2026-12-04', endDate: '2026-12-04', year: 2026, month: 12, status: 'APPROVED' },
  ];
  const payCut = calculateMonthlySalaryCut(payrollEmp, payrollAtt, payrollLeaves, 2026, 12, { gracePeriodMinutes: 15, holidays: ['2026-12-25'], todayStr: '2026-11-30' });
  // 2026-12-01 (09:50 = 20m late > 15m) is directly HALF_DAY (0.5 cut), 12-02 is explicit HALF_DAY (0.5 cut), 12-03 is LEAVE_OFF (1 cut)
  assert.equal(payCut.fullPresentDays, 1);
  assert.equal(payCut.halfDays, 2);
  assert.equal(payCut.halfDayOffUnits, 1);
  assert.equal(payCut.lateDays, 1);
  assert.equal(payCut.totalLateMinutes, 20);
  assert.equal(payCut.compOffEarnedInMonth, 1);
  assert.equal(payCut.advanceELConsumed, 1);
  assert.equal(payCut.weekOffDays, 4); // 3 remaining Sundays (13,20,27) + 1 holiday (25)
  assert.equal(payCut.totalOffs, 3); // 0.5 HD (12-01) + 0.5 HD (12-02) + 1 LEAVE_OFF + 1 uncovered EL
  assert.equal(payCut.salaryCutDays, 2); // 3 - 1 EL
  assert.equal(payCut.halfDayDeductionAmount, 1000);
  assert.equal(payCut.unpaidLeaveDeductionAmount, 1000);
  assert.equal(payCut.deductionAmount, 2000);
  assert.equal(payCut.netPayable, 29000);

  assert.equal(payCut.presentExpectedHours, 9); // Only 1 PRESENT day (12-06); HD/L/EL/WO/NH excluded
  assert.equal(payCut.actualWorkedHours, 9);
  assert.equal(payCut.diffHours, 0);

  const payPeriod = calculatePeriodSalaryReport(payrollEmp, payrollAtt, payrollLeaves, 2026, 12, '1m', { gracePeriodMinutes: 15, holidays: ['2026-12-25'], todayStr: '2026-11-30' });
  assert.equal(payPeriod.lateDays, 1);
  assert.equal(payPeriod.halfDays, 2);
  assert.equal(payPeriod.weekOffDays, 4);
  assert.equal(payPeriod.deductionAmount, 2000);
  assert.ok(appJs.includes('openSalarySlipModal') && appJs.includes('data-open-slip'));

  // 9c. One-Command Backend Deploy in push-all.sh
  const pushAllSh = fs.readFileSync(path.join(rootDir, 'push-all.sh'), 'utf8');
  assert.ok(pushAllSh.includes('--deploy') && pushAllSh.includes('--deployment-id'));
  assert.ok(pushAllSh.includes('clasp deploy -i "$DEPLOYMENT_ID"'));
  assert.ok(pushAllSh.includes('clasp show-authorized-user'));
  assert.ok(pushAllSh.includes('resolve_deployment_id'));

  // 10. User List Sync, Session AuthToken Preservation & Local/Backend Merge
  let syncTestState = buildDemoSeedState();
  // Simulate a phone session that only cached the logged-in Manager locally (with an authToken)
  syncTestState.employees = syncTestState.employees.filter((e) => e.id === 'mgr301');
  const loggedInMgrSession = {
    ...syncTestState.employees[0],
    authToken: 'TOKEN_MGR_12345',
  };
  const preservedMgr = syncSessionWithState(loggedInMgrSession, syncTestState);
  assert.equal(preservedMgr.authToken, 'TOKEN_MGR_12345');
  assert.equal(preservedMgr.passwordHash, undefined);

  // Now live backend snapshot arrives with all Google Sheet users (mixed case, trailing spaces, blank row)
  const fullSynced = applyLiveDashboardSnapshot(syncTestState, {
    ok: true,
    employees: [
      { id: '', displayId: '', name: '' },
      { id: 'EMP101', displayId: 'EMP101', name: 'Rahul Verma', role: 'Staff ', department: ' Clinic ' },
      { id: 'crd201', displayId: 'CRD201', name: 'Neha Kapoor', role: 'Coordinator' },
      { id: 'mgr301', displayId: 'MGR301', name: 'Vikram Singh', role: 'Manager' },
      { id: 'own501', displayId: 'OWN501', name: 'Dr. Sampoorna', role: 'Owner' },
    ],
  });
  assert.equal(fullSynced.employees.length, 4);
  assert.equal(fullSynced.employees[0].id, 'emp101');
  assert.equal(fullSynced.employees[0].role, 'Staff');
  assert.equal(fullSynced.employees[0].department, 'Clinic');
  assert.ok(fullSynced.employees.find((e) => e.id === 'mgr301').passwordHash);
  const preservedAfterSync = syncSessionWithState(preservedMgr, fullSynced);
  assert.equal(preservedAfterSync.authToken, 'TOKEN_MGR_12345');
  assert.ok(appJs.includes('syncSessionWithState') && appJs.includes('btn-sync-users'));
  assert.ok(codeGs.includes('hasAnyValue') && codeGs.includes("var actorRole = String(actor.role || '').trim();"));

  // 11. Current-User Status Card, Clean Timing Display (No +...m), & Auto Sequential EMP IDs
  // 11a. Status Log cards filtered strictly to currentUserCardRows
  assert.ok(appJs.includes('currentUserCardRows') && appJs.includes('currentUserCardRows.length'));
  // 11b. No +...m suffix on check-in/out timing displays in app.js
  assert.equal(/\+\$\{[^}]*\}m/.test(appJs), false);

  // 11c. Auto-generated sequential EMP IDs (EMP001, EMP002, ...) while preserving login ID/email auth
  assert.equal(formatEmpCode(1), 'EMP001');
  assert.equal(formatEmpCode(12), 'EMP012');
  const emailUsers = ensureEmployeeCodes([
    { id: 'sawan@clinic.com', displayId: 'sawan@clinic.com', name: 'Sawan', role: 'Manager' },
    { id: 'rahul@clinic.com', displayId: 'rahul@clinic.com', name: 'Rahul', role: 'Staff' },
  ]);
  assert.equal(emailUsers[0].empCode, 'EMP001');
  assert.equal(emailUsers[1].empCode, 'EMP002');
  assert.equal(generateNextEmpCode(emailUsers), 'EMP003');
  assert.equal(getEmployeeDisplayCode(emailUsers[0], emailUsers), 'EMP001');

  let empCodeState = buildDemoSeedState();
  empCodeState.employees = [];
  const addSawan = addUser(empCodeState, superAdmin, {
    id: 'sawan@clinic.com',
    name: 'Sawan',
    role: ROLES.MANAGER,
    password: 'Pass@123',
  });
  assert.equal(addSawan.ok, true);
  assert.equal(addSawan.employee.empCode, 'EMP001');
  empCodeState = addSawan.state;

  const addNidhi = addUser(empCodeState, superAdmin, {
    id: 'nidhi@clinic.com',
    name: 'Nidhi',
    role: ROLES.STAFF,
    password: 'Pass@123',
  });
  assert.equal(addNidhi.ok, true);
  assert.equal(addNidhi.employee.empCode, 'EMP002');
  empCodeState = addNidhi.state;

  // Login still authenticates by email/login ID, and editing login ID preserves EMP001
  assert.equal(loginStandard(empCodeState, 'SAWAN@CLINIC.COM', 'Pass@123').ok, true);
  const editedSawan = editUser(empCodeState, superAdmin, 'sawan@clinic.com', { id: 'sawan.new@clinic.com' });
  assert.equal(editedSawan.ok, true);
  assert.equal(editedSawan.employee.empCode, 'EMP001');
  assert.equal(loginStandard(editedSawan.state, 'sawan.new@clinic.com', 'Pass@123').ok, true);
  assert.ok(appJs.includes('getEmployeeDisplayCode(') && appJs.includes('generateNextEmpCode('));
  assert.ok(codeGs.includes('ensureUsersEmpCodes_') && codeGs.includes('generateNextEmpCode_'));

  const css = fs.readFileSync(path.join(rootDir, 'css', 'styles.css'), 'utf8');
  assert.ok(css.includes('size: A4 landscape'));
  assert.ok(css.includes('@page salary-slip') && css.includes('size: auto'));
  assert.ok(css.includes('--slip-auto-zoom') && css.includes('--slip-media-zoom'));
  assert.ok(css.includes('page-break-inside: avoid !important') && css.includes('break-inside: avoid !important'));
  assert.ok(css.includes('overflow: visible !important'));
  assert.ok(css.includes('width: 100% !important'));
  assert.ok(css.includes('@media (max-width: 767px)'));
  assert.ok(css.includes('@media (min-width: 768px) and (max-width: 1023px)'));
  assert.ok(css.includes('@media (min-width: 1024px)'));
  assert.ok(css.includes('.mobile-nav-bar') && css.includes('.section-collapse-btn'));
  assert.ok(css.includes('.card-body.is-collapsed') && css.includes('.code-co'));
  assert.ok(css.includes('printing-salary-slip') && css.includes('.salary-slip-sheet'));
  assert.ok(css.includes('.slip-screen-edit') && css.includes('.slip-print-val'));

  // 12. Corporate Salary Slip Template (SAMKULL HEALTHCARE PVT. LTD.)
  assert.equal(formatSlipDateDDMMMYYYY('2024-10-07'), '07-Oct-2024');
  assert.equal(formatSlipPayPeriod(2026, 12, '1m', 'Dec 2026'), 'Dec-26');
  assert.equal(formatShplEmpId('EMP001'), 'SHPL-EMP-001');
  assert.equal(formatShplEmpId('EMP012'), 'SHPL-EMP-012');
  assert.equal(formatShplEmpId('emp101'), 'SHPL-EMP-101');
  assert.equal(formatAsciiInr(42500, 0), '₹ 42,500');
  assert.equal(formatAsciiInr(1370.97, 2), '₹ 1,370.97');
  assert.match(formatAsciiInr(123456, 0), /^₹ [0-9,]+$/);

  const slipDemoCalc = calculateSalarySlipBreakdown(
    {
      daysInMonth: 31,
      salaryCutDays: 1.5,
      periodSalary: 42500,
      perDaySalary: 1370.97,
      deductionAmount: 2056,
    },
    { performanceIncentive: 2500, salaryAdvance: 1000, otherDeductions: 500 }
  );
  assert.equal(slipDemoCalc.totalWorkingDays, 31);
  assert.equal(slipDemoCalc.lopDays, 1.5);
  assert.equal(slipDemoCalc.paidDays, 29.5);
  assert.equal(slipDemoCalc.grossEarningsA, 45000);
  assert.equal(slipDemoCalc.totalDeductionsB, 3556);
  assert.equal(slipDemoCalc.netPayableSalary, 41444);

  for (const requiredSlipText of [
    'SAMKULL HEALTHCARE PVT. LTD.',
    'Unit: Derma Redefined By Dr. Sampurna (Aesthetic Dermatology & Laser Clinic)',
    'A64, G2, Ramprastha Colony, Ghaziabad, UP – 201011 | +91-9717714914',
    'SALARY SLIP',
    'Employee Name',
    'Employee ID',
    'Designation',
    'Pay Period',
    'Date of Joining',
    'Payment Mode',
    'Bank Transfer / UPI',
    'Total Working Days',
    'Paid Days',
    'Loss of Pay (LOP) Days',
    'Transaction / Ref ID',
    'EARNINGS',
    'AMOUNT (₹)',
    'DEDUCTIONS',
    'Basic Salary',
    'Per Day Salary',
    'Performance Incentive',
    'Gross Earnings (A)',
    'Leave Deduction (LOP)',
    'Salary Advance',
    'Other Deductions',
    'Total Deductions (B)',
    'NET PAYABLE SALARY (A – B)',
    'This is an official payroll statement issued by Samkull Healthcare Pvt. Ltd. (Unit: Derma Redefined By Dr. Sampurna).',
    'Employee Signature',
    'For Samkull Healthcare Pvt. Ltd.',
    'slip-payment-mode',
    'slip-txn-ref',
    'slip-incentive-input',
    'slip-advance-input',
    'slip-other-ded-input',
  ]) {
    assert.ok(appJs.includes(requiredSlipText), `Missing salary slip template text/id in app.js: ${requiredSlipText}`);
  }
  assert.equal(appJs.includes('PAYSLIP / ATTENDANCE SUMMARY'), false);
  assert.ok(appJs.includes('prepareSalarySlipPrintFit') && appJs.includes('beforeprint') && appJs.includes('afterprint'));
  assert.ok(appJs.includes("./leave-engine.js?v=42"));
  assert.ok(appJs.includes('icons/logo.png?v=17'));
  assert.ok(appJs.includes('Computer-generated statement; physical signature/stamp not required.'));
  assert.equal(formatSlipDesignation('Staff', 'Front Desk'), 'Front Desk');
  assert.equal(formatSlipDesignation('Staff', 'Staff / Front Desk'), 'Front Desk');
  assert.equal(formatSlipDesignation('Manager', ''), 'Manager');
  assert.equal(formatSlipDesignation('Manager', 'Clinic Management'), 'Clinic Management');
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8'));
  assert.ok(Array.isArray(vercelCfg.headers) && vercelCfg.headers.length >= 5);

  // 13. Section Visibility, Scroll/Tab Preservation & Layout Overlap Fixes
  assert.ok(appJs.includes("let activeMobileTab = 'all';"));
  assert.ok(appJs.includes("sessionUser.role === ROLES.SUPER_ADMIN || !navGroup"));
  assert.ok(appJs.includes("if (activeMobileTab === 'all') {"));
  assert.ok(appJs.includes("hasPermission(appState, ROLES.OWNER, 'canEditGeofence')"));
  assert.ok(appJs.includes('scrollToSectionPreservingHeader') && appJs.includes('preserveScroll'));
  assert.ok(appJs.includes('data-target="${escapeHtml(tb.target)}"'));
  assert.ok(appJs.includes('data-target="${escapeHtml(tb.target || \'dashboard-content\')}"'));
  assert.ok(appJs.includes('holidays-textarea') && appJs.includes('field-hint'));
  assert.ok(css.includes('.holidays-textarea') && css.includes('.field-hint'));
  assert.ok(css.includes('min-width: 0;'));

  // 14. Manager+ Payroll Editing Guard, Hide "Super Admin" UI Labels & Show "By Manager" Approver
  assert.equal(canEditPayrollControls(ROLES.STAFF), false);
  assert.equal(canEditPayrollControls(ROLES.COORDINATOR), false);
  assert.equal(canEditPayrollControls(ROLES.MANAGER), true);
  assert.equal(canEditPayrollControls(ROLES.SENIOR_MANAGER), true);
  assert.equal(canEditPayrollControls(ROLES.OWNER), true);
  assert.equal(canEditPayrollControls(ROLES.SUPER_ADMIN), true);

  let coordPayState = buildDemoSeedState(new Date(2026, 11, 10));
  const sadmForCoord = loginAdminEntry(coordPayState, 'jatinkhatri119@gmail.com', 'Komal@1201').user;
  // Even if Super Admin enables canManageEmployees & showSalaryColumns for Coordinator, salary edit stays blocked for Coordinator
  coordPayState = updateVisibilityToggle(coordPayState, sadmForCoord, 'coordinator', 'canManageEmployees', true).state;
  coordPayState = updateVisibilityToggle(coordPayState, sadmForCoord, 'coordinator', 'showSalaryColumns', true).state;
  const coordActor = loginStandard(coordPayState, 'CRD201', 'Coord@123').user;
  assert.equal(updateUserSalary(coordPayState, coordActor, 'EMP101', 99000).ok, false);
  const coordEditAttempt = editUser(coordPayState, coordActor, 'EMP101', { department: 'Desk', monthlySalary: 99000 });
  assert.equal(coordEditAttempt.ok, true);
  assert.notEqual(coordEditAttempt.employee.monthlySalary, 99000);

  // "Super Admin" hidden from role badge/display labels & approvals attributed to "Manager"
  assert.equal(formatUiRoleLabel(ROLES.SUPER_ADMIN, ''), '');
  assert.equal(formatUiRoleLabel(ROLES.SUPER_ADMIN, 'Owner'), 'Owner');
  assert.equal(formatUiRoleLabel(ROLES.MANAGER, ''), 'Manager');
  assert.equal(formatUiDisplayName('Jatin Khatri (Super Admin)', ROLES.SUPER_ADMIN), 'Jatin Khatri');
  assert.equal(formatReviewedByDisplay('Jatinkhatri119@gmail.com', coordPayState.superAdminAuth), 'Manager');
  assert.equal(formatReviewedByDisplay('Super Admin', coordPayState.superAdminAuth), 'Manager');
  assert.equal(formatReviewedByDisplay('MGR301', coordPayState.superAdminAuth), 'MGR301');

  const sadmApprovedLeave = reviewLeave(coordPayState, sadmForCoord, 'LV-102-PENDING', 'APPROVED');
  assert.equal(sadmApprovedLeave.ok, true);
  assert.equal(sadmApprovedLeave.leave.reviewedBy, 'Manager');
  const sadmAttReq = submitAttendanceRequest(coordPayState, coordActor, {
    reqType: 'MISSED_CHECK_IN',
    date: '2026-12-10',
    checkIn: '09:30',
    checkOut: '18:30',
    reason: 'Forgot biometric punch',
  });
  assert.equal(sadmAttReq.ok, true);
  const sadmApprovedAtt = reviewAttendanceRequest(sadmAttReq.state, sadmForCoord, sadmAttReq.request.id, 'APPROVED');
  assert.equal(sadmApprovedAtt.ok, true);
  assert.equal(sadmApprovedAtt.request.reviewedBy, 'Manager');

  assert.ok(appJs.includes('canEditPayrollControls('));
  assert.ok(appJs.includes('formatUiRoleLabel(') && appJs.includes('formatUiDisplayName('));
  assert.ok(appJs.includes('formatReviewedByDisplay('));
  assert.ok(codeGs.includes("actor.role === 'Super Admin' ? 'Manager'"));
  assert.ok(codeGs.includes("(ROLE_RANK[actor.role] || 0) < (ROLE_RANK['Manager'] || 3)"));

  // 15. Fixed Birthday/Anniversary Leave (BL/AL) & Main National Holidays (NH) + Manual Holiday Add/Remove
  const nat2026 = buildDefaultNationalHolidaysForYear(2026);
  assert.ok(nat2026.includes('2026-01-26') && nat2026.includes('2026-08-15') && nat2026.includes('2026-10-02'));
  assert.equal(getHolidayLabel('2026-01-26'), 'Republic Day');
  assert.equal(getHolidayLabel('2026-08-15'), 'Independence Day');
  assert.equal(getHolidayLabel('2026-10-02'), 'Gandhi Jayanti');
  assert.equal(isHolidayDate('2026-08-15', DEFAULT_GEOFENCE_CONFIG.holidays), true);
  assert.equal(getFixedOccasionTargetDateForYear('1996-02-29', 2026), '2026-02-28');

  let occState = buildDemoSeedState(new Date(2026, 11, 10));
  const occSadm = loginAdminEntry(occState, 'jatinkhatri119@gmail.com', 'Komal@1201').user;
  const occMgr = loginStandard(occState, 'MGR301', 'Mgr@123').user;
  const occCoord = loginStandard(occState, 'CRD201', 'Coord@123').user;
  const occStaff = loginStandard(occState, 'EMP101', 'Staff@123').user;

  // Holiday permission guard: Staff/Coord blocked, Manager/Owner/Admin allowed
  assert.equal(canActorManageHolidays(occState, occStaff), false);
  assert.equal(canActorManageHolidays(occState, occCoord), false);
  assert.equal(canActorManageHolidays(occState, occMgr), true);
  assert.equal(canActorManageHolidays(occState, occSadm), true);
  assert.equal(updateHolidaysConfig(occState, occStaff, ['2026-03-04']).ok, false);

  // Manager adds custom Holi holiday & verifies NH label, then removes it
  const addHolRes = updateHolidaysConfig(
    occState,
    occMgr,
    [...occState.geofence.holidays, '2026-03-04'],
    { ...(occState.geofence.holidayLabels || {}), '2026-03-04': 'Holi' }
  );
  assert.equal(addHolRes.ok, true);
  assert.equal(isHolidayDate('2026-03-04', addHolRes.state.geofence.holidays), true);
  assert.equal(getHolidayLabel('2026-03-04', addHolRes.state.geofence.holidayLabels), 'Holi');

  // Create test employee whose DOB falls on Christmas (2026-12-25 NH) & Anniversary falls on Sunday WO (2026-12-27)
  const occEmpAdd = addUser(addHolRes.state, occMgr, {
    id: 'emp_occ1',
    name: 'Occasion Staff',
    role: ROLES.STAFF,
    department: 'Front Desk',
    weekOffDay: 'Sunday',
    dob: '1994-12-25',
    anniversaryDate: '2021-12-27',
    monthlySalary: 31000,
    joinDate: '2026-01-01',
    password: 'Pass@123',
  });
  assert.equal(occEmpAdd.ok, true);
  occState = occEmpAdd.state;
  const occEmpUser = loginStandard(occState, 'emp_occ1', 'Pass@123').user;

  // Manual BL / AL leave application is disabled since DOB & Anniversary are automatic fixed offs
  assert.equal(
    applyLeave(occState, occEmpUser, {
      type: 'BL',
      durationMode: 'FULL',
      startDate: '2026-12-25',
      endDate: '2026-12-25',
      days: 1,
      reason: 'Manual birthday leave',
    }).ok,
    false
  );
  assert.equal(
    applyLeave(occState, occEmpUser, {
      type: 'AL',
      durationMode: 'FULL',
      startDate: '2026-12-27',
      endDate: '2026-12-27',
      days: 1,
      reason: 'Manual anniversary leave',
    }).ok,
    false
  );

  // Automatic BL & AL fixed-date detection (no shift on WO/NH, no double Comp-Off, 0 salary cut)
  const occEmpObj = occState.employees.find((e) => e.id === 'emp_occ1');
  assert.equal(isBirthdayOnDate(occEmpObj, '2026-12-25'), true);
  assert.equal(isBirthdayOnDate(occEmpObj, '2026-12-26'), false);
  assert.equal(isAnniversaryOnDate(occEmpObj, '2026-12-27'), true);
  assert.equal(isAnniversaryOnDate(occEmpObj, '2026-12-28'), false);

  const occCut = calculateMonthlySalaryCut(
    occEmpObj,
    occState.attendance,
    occState.leaves,
    2026,
    12,
    { holidays: occState.geofence.holidays, todayStr: '2026-11-30' }
  );
  assert.equal(occCut.approvedBL, 1);
  assert.equal(occCut.approvedAL, 1);
  assert.equal(occCut.salaryCutDays, 0);
  assert.equal(occCut.compOffEarnedInMonth, 0);

  // Employee with weekday DOB (12-22) & Anniversary (12-23): automatic paid BL/AL even with LEAVE_OFF logged, without waiving other absent days
  const weekdayEmpAdd = addUser(occState, occMgr, {
    id: 'emp_occ2',
    name: 'Weekday Occasion',
    role: ROLES.STAFF,
    department: 'Laser Technician',
    weekOffDay: 'Sunday',
    dob: '1995-12-22',
    anniversaryDate: '2020-12-23',
    monthlySalary: 31000,
    joinDate: '2026-11-15',
    password: 'Pass@123',
  });
  assert.equal(weekdayEmpAdd.ok, true);
  occState = weekdayEmpAdd.state;
  const weekdayEmpObj = occState.employees.find((e) => e.id === 'emp_occ2');
  const weekdayAtt = [
    ...occState.attendance,
    { id: 'att_occ_b', empId: 'emp_occ2', date: '2026-12-22', status: 'LEAVE_OFF' },
    { id: 'att_occ_a', empId: 'emp_occ2', date: '2026-12-23', status: 'LEAVE_OFF' },
  ];
  const weekdayCutZero = calculateMonthlySalaryCut(
    weekdayEmpObj,
    weekdayAtt,
    occState.leaves,
    2026,
    12,
    { holidays: occState.geofence.holidays, todayStr: '2026-11-30' }
  );
  assert.equal(weekdayCutZero.approvedBL, 1);
  assert.equal(weekdayCutZero.approvedAL, 1);
  assert.equal(weekdayCutZero.salaryCutDays, 0);

  // Leave Without Pay (LWP) works with 0 paid leave balance (Full Day 1.0 + Half Day 0.5 in Regular & Special/Advance, no auto-EL split)
  const weekdayUser = loginStandard(occState, 'emp_occ2', 'Pass@123').user;
  const applyLopFull = applyLeave(occState, weekdayUser, {
    type: 'LWP',
    requestKind: 'REGULAR',
    durationMode: 'FULL',
    startDate: '2026-12-24',
    endDate: '2026-12-24',
    days: 1,
    reason: 'Personal unpaid full day',
  });
  assert.equal(applyLopFull.ok, true);
  assert.equal(applyLopFull.leave.type, 'LWP');
  occState = reviewLeave(applyLopFull.state, occMgr, applyLopFull.leave.id, 'APPROVED').state;

  const applyLopHalf = applyLeave(occState, weekdayUser, {
    type: 'LWP',
    requestKind: 'SPECIAL_ADVANCE',
    durationMode: 'HALF',
    startDate: '2026-12-29',
    endDate: '2026-12-29',
    days: 0.5,
    reason: 'Personal unpaid half day',
  });
  assert.equal(applyLopHalf.ok, true);
  assert.equal(applyLopHalf.leave.type, 'LWP');
  occState = reviewLeave(applyLopHalf.state, occMgr, applyLopHalf.leave.id, 'APPROVED').state;

  assert.equal(resolveLeaveDisplayCategory(applyLopFull.leave), 'LEAVE_OFF');
  assert.equal(resolveLeaveDisplayCategory(applyLopHalf.leave), 'HALF_DAY');

  const weekdayCutWithLop = calculateMonthlySalaryCut(
    weekdayEmpObj,
    weekdayAtt,
    occState.leaves,
    2026,
    12,
    { holidays: occState.geofence.holidays, todayStr: '2026-11-30' }
  );
  assert.equal(weekdayCutWithLop.approvedLWP, 1.5);
  assert.equal(weekdayCutWithLop.salaryCutDays, 1.5);

  assert.ok(swJs.includes('derma-attendance-pwa-v42'));
  assert.ok(appJs.includes('btn-add-holiday') && appJs.includes('btn-load-default-holidays'));
  assert.ok(appJs.includes('new-emp-dob') && appJs.includes('new-emp-anniversary') && appJs.includes('new-emp-doj'));
  assert.ok(appJs.includes('buildLeaveTypeOptionsHtml') && appJs.includes('value="LWP"'));
  assert.equal(appJs.includes('<option value="BL"'), false);
  assert.equal(appJs.includes('<option value="AL"'), false);
  assert.ok(appJs.includes('resolveDayAttendanceCell('));
  assert.ok(appJs.includes('./sw.js?v=42') && appJs.includes('./leave-engine.js?v=42'));
  assert.ok(css.includes('.code-nh') && css.includes('.code-bl') && css.includes('.code-al'));
  assert.ok(codeGs.includes('handleUpdateHolidays_') && codeGs.includes('handleGetSalaryCutReport_'));

  // 16. Coordinator Approval of Higher Roles, Manual Override Audit, DOJ Sync & 15m/3-Grace Rule
  // 16a. 15-Minute Grace + 3 Monthly Chances -> 4th time HD + >15m direct HD (not consuming grace)
  const graceEmp = {
    id: 'emp_grace1',
    name: 'Grace Rule Staff',
    role: ROLES.STAFF,
    department: 'Clinic',
    shiftStart: '09:30',
    shiftEnd: '18:30',
    weekOffDay: 'None',
    joinDate: '2026-01-01',
    monthlySalary: 31000,
  };
  const graceAtt = [
    { id: 'G1', empId: 'emp_grace1', date: '2026-12-01', checkIn: '09:40', checkOut: '18:30', status: 'PRESENT', offUnits: 0 }, // Grace #1 (10m)
    { id: 'G2', empId: 'emp_grace1', date: '2026-12-02', checkIn: '09:45', checkOut: '18:30', status: 'PRESENT', offUnits: 0 }, // Grace #2 (15m)
    { id: 'G3', empId: 'emp_grace1', date: '2026-12-03', checkIn: '09:46', checkOut: '18:30', status: 'PRESENT', offUnits: 0 }, // 16m (>15m) -> Direct HD (does NOT consume grace #3!)
    { id: 'G4', empId: 'emp_grace1', date: '2026-12-04', checkIn: '09:35', checkOut: '18:30', status: 'PRESENT', offUnits: 0 }, // Grace #3 (5m) -> Still PRESENT!
    { id: 'G5', empId: 'emp_grace1', date: '2026-12-05', checkIn: '09:35', checkOut: '18:30', status: 'PRESENT', offUnits: 0 }, // 4th within-grace (5m) -> HD!
  ];
  const gMap = buildMonthlyGraceMap(graceEmp, graceAtt, 15);
  assert.equal(gMap.usedByMonth['2026-12'], 3);
  assert.equal(evaluateShiftAttendanceStatus(graceEmp, graceAtt[0], null, '2026-12-10', { graceMinutes: 15, graceEntry: gMap.byDate.get('2026-12-01') }), 'PRESENT');
  assert.equal(evaluateShiftAttendanceStatus(graceEmp, graceAtt[1], null, '2026-12-10', { graceMinutes: 15, graceEntry: gMap.byDate.get('2026-12-02') }), 'PRESENT');
  assert.equal(evaluateShiftAttendanceStatus(graceEmp, graceAtt[2], null, '2026-12-10', { graceMinutes: 15, graceEntry: gMap.byDate.get('2026-12-03') }), 'HALF_DAY');
  assert.equal(evaluateShiftAttendanceStatus(graceEmp, graceAtt[3], null, '2026-12-10', { graceMinutes: 15, graceEntry: gMap.byDate.get('2026-12-04') }), 'PRESENT');
  assert.equal(evaluateShiftAttendanceStatus(graceEmp, graceAtt[4], null, '2026-12-10', { graceMinutes: 15, graceEntry: gMap.byDate.get('2026-12-05') }), 'HALF_DAY');

  const gracePay = calculateMonthlySalaryCut(graceEmp, graceAtt, [], 2026, 12, { gracePeriodMinutes: 15, todayStr: '2026-12-05' });
  assert.equal(gracePay.graceUsedInMonth, 3);
  assert.equal(gracePay.fullPresentDays, 3);
  assert.equal(gracePay.halfDays, 2);
  assert.equal(gracePay.salaryCutDays, 1); // Two half-days (G3 + G5) = 1.0 day cut

  // 16b. Manual Status Override by Coordinator (blocked for Staff) + Audit Log + DOJ Edit/Sync
  let ovrState = buildDemoSeedState(new Date(2026, 11, 10));
  const ovrCoord = loginStandard(ovrState, 'CRD201', 'Coord@123').user;
  const ovrStaff = loginStandard(ovrState, 'EMP101', 'Staff@123').user;
  const ovrMgr = loginStandard(ovrState, 'MGR301', 'Mgr@123').user;

  assert.equal(
    overrideAttendanceStatus(ovrState, ovrStaff, { empId: 'emp101', date: '2026-12-08', status: 'HD', reason: 'Self try' }).ok,
    false
  );
  const ovrRes = overrideAttendanceStatus(ovrState, ovrCoord, {
    empId: 'emp101',
    date: '2026-12-08',
    status: 'HD',
    reason: 'Coordinator marked Half Day',
  });
  assert.equal(ovrRes.ok, true);
  assert.equal(ovrRes.record.manualOverrideStatus, 'HALF_DAY');
  assert.equal(ovrRes.auditEntry.actionType, 'MANUAL_OVERRIDE');
  ovrState = ovrRes.state;
  const ovrAudit = ovrState.auditLogs.find((a) => a.actionType === 'MANUAL_OVERRIDE' && a.date === '2026-12-08');
  assert.ok(ovrAudit && String(ovrAudit.reasons).includes('Coordinator marked Half Day'));

  // DOJ add & edit + live snapshot sync
  const editDojRes = editUser(ovrState, ovrMgr, 'emp101', { joinDate: '2025-06-15' });
  assert.equal(editDojRes.ok, true);
  assert.equal(editDojRes.employee.joinDate, '2025-06-15');
  assert.ok(appJs.includes('manual-att-form') && appJs.includes('overrideAttendanceStatus'));
  assert.ok(codeGs.includes('handleOverrideAttendanceStatus_') && codeGs.includes('buildMonthlyGraceMap_'));

  // 17. Manager Salary Visibility Rule (Higher roles masked/hidden; Lower roles visible & manageable)
  const visState = buildDemoSeedState(new Date(2026, 11, 10));
  const vStaff = visState.employees.find((e) => e.id === 'emp101');
  const vCoord = visState.employees.find((e) => e.id === 'crd201');
  const vMgr = visState.employees.find((e) => e.id === 'mgr301');
  const vMgr2 = { id: 'mgr302', role: ROLES.MANAGER };
  const vSmgr = visState.employees.find((e) => e.id === 'smg401');
  const vOwner = visState.employees.find((e) => e.id === 'own501');
  const vSadm = { id: visState.superAdminAuth.id, role: ROLES.SUPER_ADMIN };

  // Manager sees Staff, Coordinator, and self; CANNOT see Senior Manager, Owner, Super Admin, or other Managers
  assert.equal(canActorViewTargetSalary(vMgr, vStaff, true), true);
  assert.equal(canActorViewTargetSalary(vMgr, vCoord, true), true);
  assert.equal(canActorViewTargetSalary(vMgr, vMgr, true), true);
  assert.equal(canActorViewTargetSalary(vMgr, vMgr2, true), false);
  assert.equal(canActorViewTargetSalary(vMgr, vSmgr, true), false);
  assert.equal(canActorViewTargetSalary(vMgr, vOwner, true), false);
  assert.equal(canActorViewTargetSalary(vMgr, vSadm, true), false);

  // Manager payroll edit controls: allowed ONLY for Staff & Coordinator, blocked for Manager/Senior Manager/Owner
  assert.equal(canEditPayrollControls(ROLES.MANAGER, ROLES.STAFF), true);
  assert.equal(canEditPayrollControls(ROLES.MANAGER, ROLES.COORDINATOR), true);
  assert.equal(canEditPayrollControls(ROLES.MANAGER, ROLES.MANAGER), false);
  assert.equal(canEditPayrollControls(ROLES.MANAGER, ROLES.SENIOR_MANAGER), false);
  assert.equal(canEditPayrollControls(ROLES.MANAGER, ROLES.OWNER), false);

  // Senior Manager sees Staff..Manager + self, NOT Owner/Super Admin
  assert.equal(canActorViewTargetSalary(vSmgr, vMgr, true), true);
  assert.equal(canActorViewTargetSalary(vSmgr, vSmgr, true), true);
  assert.equal(canActorViewTargetSalary(vSmgr, vOwner, true), false);
  assert.equal(canEditPayrollControls(ROLES.SENIOR_MANAGER, ROLES.MANAGER), true);
  assert.equal(canEditPayrollControls(ROLES.SENIOR_MANAGER, ROLES.OWNER), false);

  // Owner sees Staff..Senior Manager; Super Admin sees all normal roles
  assert.equal(canActorViewTargetSalary(vOwner, vSmgr, true), true);
  assert.equal(canActorViewTargetSalary(vOwner, vSadm, true), false);
  assert.equal(canActorViewTargetSalary(vSadm, vOwner, true), true);
  assert.equal(canActorViewTargetSalary(vSadm, vSmgr, true), true);

  // Staff sees ONLY self
  assert.equal(canActorViewTargetSalary(vStaff, vStaff, false), true);
  assert.equal(canActorViewTargetSalary(vStaff, vCoord, true), false);

  // Storage salary update blocked for Manager -> Senior Manager, allowed for Manager -> Staff/Coordinator
  const mgrVisUser = loginStandard(visState, 'MGR301', 'Mgr@123').user;
  assert.equal(updateUserSalary(visState, mgrVisUser, 'SMG401', 99000).ok, false);
  assert.equal(updateUserSalary(visState, mgrVisUser, 'CRD201', 48000).ok, true);

  // CSV salary masking when salaryRestricted is true
  const maskedCsv = generateSalaryCutCsv(
    [
      { ...cut101Updated, role: ROLES.STAFF, salaryRestricted: false },
      { ...cut101Updated, empCode: 'EMP005', name: 'Senior Mgr', role: ROLES.SENIOR_MANAGER, salaryRestricted: true },
    ],
    2026,
    12,
    true
  );
  assert.ok(maskedCsv.includes('EMP001,Rahul Verma,Staff'));
  assert.ok(maskedCsv.includes('Senior Mgr,Senior Manager') && maskedCsv.includes('Restricted,Restricted,Restricted,Restricted'));

  assert.ok(appJs.includes('canActorViewTargetSalary(') && appJs.includes('salaryRestricted'));
  assert.ok(codeGs.includes('canViewTargetSalary_') && codeGs.includes('canEditTargetPayroll_'));

  // 18. Auto-Leave (L) on Missing Check-In/Check-Out (Past & Today) + Future Dates Blank Rule
  const autoEmp = {
    id: 'emp_auto1',
    name: 'Auto Leave Staff',
    role: ROLES.STAFF,
    department: 'Clinic',
    shiftStart: '09:30',
    shiftEnd: '18:30',
    weekOffDay: 'Sunday',
    joinDate: '2026-12-03',
    dob: '1995-12-08',
    monthlySalary: 31000,
  };
  const autoHolidays = ['2026-12-09', '2026-12-25'];
  const autoAtt = [
    { empId: 'emp_auto1', date: '2026-12-04', checkIn: '09:30', checkOut: '18:30', status: 'PRESENT', offUnits: 0 },
    // Missing Check-Out on past day 2026-12-05 -> counts as LEAVE_OFF (L)
    { empId: 'emp_auto1', date: '2026-12-05', checkIn: '09:30', checkOut: null, status: 'PRESENT', offUnits: 0 },
  ];
  const autoLeaves = [
    { id: 'LV-AUTO-10', empId: 'emp_auto1', type: 'EL', days: 1, startDate: '2026-12-10', endDate: '2026-12-10', year: 2026, month: 12, status: 'APPROVED' },
    { id: 'LV-AUTO-15', empId: 'emp_auto1', type: 'EL', days: 1, startDate: '2026-12-15', endDate: '2026-12-15', year: 2026, month: 12, status: 'APPROVED' },
  ];
  const cellOpts = { todayStr: '2026-12-11', holidays: autoHolidays, graceMinutes: 15 };

  // Pre-DOJ (12-01, 12-02) -> blank
  assert.equal(resolveDayAttendanceCell(autoEmp, '2026-12-01', null, null, cellOpts).empty, true);
  assert.equal(resolveDayAttendanceCell(autoEmp, '2026-12-02', null, null, cellOpts).empty, true);
  // Missing Check-In on past working day (12-03, 12-07) & Today (12-11) -> automatic LEAVE_OFF (L)
  assert.equal(resolveDayAttendanceCell(autoEmp, '2026-12-03', null, null, cellOpts).category, 'LEAVE_OFF');
  assert.equal(resolveDayAttendanceCell(autoEmp, '2026-12-07', null, null, cellOpts).category, 'LEAVE_OFF');
  assert.equal(resolveDayAttendanceCell(autoEmp, '2026-12-11', null, null, cellOpts).category, 'LEAVE_OFF');
  // Checked-in + checked-out (12-04) -> PRESENT; Past missed check-out (12-05) -> LEAVE_OFF
  assert.equal(resolveDayAttendanceCell(autoEmp, '2026-12-04', autoAtt[0], null, cellOpts).category, 'PRESENT');
  assert.equal(resolveDayAttendanceCell(autoEmp, '2026-12-05', autoAtt[1], null, cellOpts).category, 'LEAVE_OFF');
  // Sunday WO (12-06), Birthday BL (12-08), National Holiday NH (12-09), Approved EL (12-10) respected
  assert.equal(resolveDayAttendanceCell(autoEmp, '2026-12-06', null, null, cellOpts).category, 'WEEK_OFF');
  assert.equal(resolveDayAttendanceCell(autoEmp, '2026-12-08', null, null, cellOpts).category, 'BL');
  assert.equal(resolveDayAttendanceCell(autoEmp, '2026-12-09', null, null, cellOpts).category, 'NH');
  assert.equal(resolveDayAttendanceCell(autoEmp, '2026-12-10', null, autoLeaves[0], cellOpts).category, 'EL');
  // Future dates (> 2026-12-11) stay BLANK unless pre-approved leave exists (12-15)
  assert.equal(resolveDayAttendanceCell(autoEmp, '2026-12-12', null, null, cellOpts).empty, true);
  assert.equal(resolveDayAttendanceCell(autoEmp, '2026-12-14', null, null, cellOpts).empty, true);
  assert.equal(resolveDayAttendanceCell(autoEmp, '2026-12-15', null, autoLeaves[1], cellOpts).category, 'EL');

  // Monthly summary & salary calculation consistency for todayStr = '2026-12-11'
  const autoCut = calculateMonthlySalaryCut(autoEmp, autoAtt, autoLeaves, 2026, 12, {
    todayStr: '2026-12-11',
    holidays: autoHolidays,
  });
  assert.equal(autoCut.fullPresentDays, 1); // Only 12-04
  assert.equal(autoCut.autoAbsentDays, 3); // 12-03, 12-07, 12-11
  assert.equal(autoCut.approvedBL, 1);
  assert.equal(autoCut.approvedEL, 2); // 12-10 + 12-15
  assert.equal(autoCut.salaryCutDays, 4); // 3 missing check-ins + 1 missed check-out (12-05); future dates 0 cut!
  assert.ok(appJs.includes('resolveDayAttendanceCell(') && appJs.includes('getLocalTodayYmd('));
  assert.ok(codeGs.includes('isFutureDate') && codeGs.includes('todayYmd'));

  // 19. Dec 2026 Biometric Excel Import + Removed Employees + Corrections + Working Hours Rule (v30)
  assert.deepEqual(DEC2026_REMOVED_USER_IDS, [
    'komal@dermaredefined',
    'harmeet@dermaredefined',
    'radhika@dermaredefined',
    'zeba@dermaredefined',
  ]);
  assert.equal(DEC2026_BIOMETRIC_USERS.length, 11); // 15 minus 4 removed employees
  assert.equal(DEC2026_BIOMETRIC_ROWS.length, 118); // 162 minus 44 rows of 4 removed employees
  for (const remId of DEC2026_REMOVED_USER_IDS) {
    assert.equal(DEC2026_BIOMETRIC_USERS.some((u) => u.id === remId), false, `Removed user ${remId} still present`);
    assert.equal(DEC2026_BIOMETRIC_ROWS.some((r) => r.empId === remId), false, `Removed rows for ${remId} still present`);
  }
  assert.equal(DEC2026_EXTRA_USERS.length, 1); // Neetika Bisht
  assert.equal(DEC2026_EXTRA_ROWS.length, 4); // Neetika Dec 4 (EL), Dec 7 (P), Dec 10 (P), Dec 11 (P)
  assert.equal(DEC2026_APPROVED_LEAVES.length, 6);
  const anitaSpec = DEC2026_BIOMETRIC_USERS.find((u) => u.id === 'anita@dermaredefined');
  assert.ok(anitaSpec && anitaSpec.name === 'Anita');

  const mappedBio = [...DEC2026_BIOMETRIC_ROWS, ...DEC2026_EXTRA_ROWS].map((r) =>
    mapDec2026BiometricRowToAttendance(r, '2026-12-11')
  );
  // Anita Dec 1..11 check (Dec 7 corrected HD -> P)
  const anitaDec1 = mappedBio.find((r) => r.empId === 'anita@dermaredefined' && r.date === '2026-12-01');
  const anitaDec2 = mappedBio.find((r) => r.empId === 'anita@dermaredefined' && r.date === '2026-12-02');
  const anitaDec5 = mappedBio.find((r) => r.empId === 'anita@dermaredefined' && r.date === '2026-12-05');
  const anitaDec7 = mappedBio.find((r) => r.empId === 'anita@dermaredefined' && r.date === '2026-12-07');
  const anitaDec11 = mappedBio.find((r) => r.empId === 'anita@dermaredefined' && r.date === '2026-12-11');
  assert.equal(anitaDec1.status, 'PRESENT');
  assert.equal(anitaDec1.checkIn, '11:17');
  assert.equal(anitaDec1.checkOut, '20:08');
  assert.equal(anitaDec2.status, 'WEEK_OFF');
  assert.equal(anitaDec5.status, 'LEAVE_OFF');
  assert.equal(anitaDec7.status, 'PRESENT');
  assert.equal(anitaDec7.manualOverrideStatus, 'PRESENT');
  assert.equal(anitaDec11.status, 'PRESENT');
  assert.equal(anitaDec11.checkIn, '11:08');
  assert.equal(resolveDayAttendanceCell(anitaSpec, '2026-12-12', null, null, { todayStr: '2026-12-11' }).empty, true);

  // Rahul Dec 1 Check-Out 20:00 -> PRESENT; Dec 2 -> EL; Dec 7 -> WO; Dec 9 -> P (no +CO)
  const rahulSpec = DEC2026_BIOMETRIC_USERS.find((u) => u.id === 'rahul@dermaredefined');
  const rahulDec1 = mappedBio.find((r) => r.empId === 'rahul@dermaredefined' && r.date === '2026-12-01');
  const rahulDec2 = mappedBio.find((r) => r.empId === 'rahul@dermaredefined' && r.date === '2026-12-02');
  const rahulDec7 = mappedBio.find((r) => r.empId === 'rahul@dermaredefined' && r.date === '2026-12-07');
  const rahulDec9 = mappedBio.find((r) => r.empId === 'rahul@dermaredefined' && r.date === '2026-12-09');
  assert.equal(rahulDec1.status, 'PRESENT');
  assert.equal(rahulDec1.checkIn, '10:48');
  assert.equal(rahulDec1.checkOut, '20:00');
  assert.equal(rahulDec7.status, 'WEEK_OFF');
  assert.equal(rahulDec9.status, 'PRESENT');
  assert.equal(rahulDec9.workedOnWeekOff, false);
  assert.equal(rahulDec9.compOffEarned, 0);
  const rahulElLv = DEC2026_APPROVED_LEAVES.find((l) => l.empId === 'rahul@dermaredefined' && l.startDate === '2026-12-02');
  assert.equal(resolveDayAttendanceCell(rahulSpec, '2026-12-02', rahulDec2, rahulElLv, { todayStr: '2026-12-11' }).category, 'EL');

  // Sanchari Nil pre-joining Dec 1-3 blank + Dec 9 P (no +CO);
  // Neetika Dec 4 EL, Dec 7 P (11:20), Dec 1-3/5-6/8-9 blank, Dec 10 P, Dec 11 10:59-19:30 P
  const sanchariSpec = DEC2026_BIOMETRIC_USERS.find((u) => u.id === 'sanchari@dermaredefined');
  assert.equal(sanchariSpec.joinDate, '2026-12-04');
  assert.equal(resolveDayAttendanceCell(sanchariSpec, '2026-12-01', null, null, { todayStr: '2026-12-11' }).empty, true);
  assert.equal(resolveDayAttendanceCell(sanchariSpec, '2026-12-02', null, null, { todayStr: '2026-12-11' }).empty, true);
  assert.equal(resolveDayAttendanceCell(sanchariSpec, '2026-12-03', null, null, { todayStr: '2026-12-11' }).empty, true);

  const neetikaSpec = DEC2026_EXTRA_USERS.find((u) => u.id === 'neetika@dermaredefined');
  assert.equal(neetikaSpec.joinDate, '2026-12-10');
  for (const d of [1, 2, 3, 5, 6, 8, 9]) {
    assert.equal(resolveDayAttendanceCell(neetikaSpec, `2026-12-0${d}`, null, null, { todayStr: '2026-12-11' }).empty, true);
  }
  const neetikaDec4 = mappedBio.find((r) => r.empId === 'neetika@dermaredefined' && r.date === '2026-12-04');
  const neetikaElLv = DEC2026_APPROVED_LEAVES.find((l) => l.empId === 'neetika@dermaredefined' && l.startDate === '2026-12-04');
  assert.equal(resolveDayAttendanceCell(neetikaSpec, '2026-12-04', neetikaDec4, neetikaElLv, { todayStr: '2026-12-11' }).category, 'EL');
  const neetikaDec7 = mappedBio.find((r) => r.empId === 'neetika@dermaredefined' && r.date === '2026-12-07');
  assert.equal(neetikaDec7.status, 'PRESENT');
  assert.equal(neetikaDec7.checkIn, '11:20');
  const neetikaDec10 = mappedBio.find((r) => r.empId === 'neetika@dermaredefined' && r.date === '2026-12-10');
  const neetikaDec11 = mappedBio.find((r) => r.empId === 'neetika@dermaredefined' && r.date === '2026-12-11');
  assert.equal(neetikaDec10.status, 'PRESENT');
  assert.equal(neetikaDec11.status, 'PRESENT');
  assert.equal(neetikaDec11.checkIn, '10:59');
  assert.equal(neetikaDec11.checkOut, '19:30');

  // Vandana Dec 7 (Monday) P with explicit no +CO; Sawan Dec 1 WO, Dec 2 P, Dec 4 11:21 P, Dec 6-7 P, Dec 8 WO, Dec 9 EL;
  // Aarti Dec 2 CO, Dec 8 WO, Dec 9 P (no +CO); Satya Dec 2 P, Dec 3 P, Dec 4 CO, Dec 8 P (no +CO), Dec 9 WO
  const vandanaDec7 = mappedBio.find((r) => r.empId === 'vandana@dermaredefined' && r.date === '2026-12-07');
  assert.equal(vandanaDec7.workedOnWeekOff, false);
  assert.equal(vandanaDec7.compOffEarned, 0);
  const vandanaSpecCo = DEC2026_BIOMETRIC_USERS.find((u) => u.id === 'vandana@dermaredefined');
  assert.equal(calculateCompOffSummary(vandanaSpecCo, [vandanaDec7], [], new Date(2026, 11, 11)).earnedCompOff, 0);

  const sawanSpec = DEC2026_BIOMETRIC_USERS.find((u) => u.id === 'sawan@dermaredefined');
  assert.equal(sawanSpec.shiftStart, '10:30');
  assert.equal(sawanSpec.shiftEnd, '20:00');
  const sawanDec1 = mappedBio.find((r) => r.empId === 'sawan@dermaredefined' && r.date === '2026-12-01');
  const sawanDec2 = mappedBio.find((r) => r.empId === 'sawan@dermaredefined' && r.date === '2026-12-02');
  const sawanDec4 = mappedBio.find((r) => r.empId === 'sawan@dermaredefined' && r.date === '2026-12-04');
  const sawanDec6 = mappedBio.find((r) => r.empId === 'sawan@dermaredefined' && r.date === '2026-12-06');
  const sawanDec7 = mappedBio.find((r) => r.empId === 'sawan@dermaredefined' && r.date === '2026-12-07');
  const sawanDec8 = mappedBio.find((r) => r.empId === 'sawan@dermaredefined' && r.date === '2026-12-08');
  assert.equal(sawanDec1.status, 'WEEK_OFF');
  assert.equal(sawanDec2.status, 'PRESENT');
  assert.equal(sawanDec2.workedOnWeekOff, false);
  assert.equal(sawanDec4.status, 'PRESENT');
  assert.equal(sawanDec4.checkIn, '11:21');
  assert.equal(sawanDec4.checkOut, '19:58');
  assert.equal(sawanDec6.status, 'PRESENT');
  assert.equal(sawanDec7.status, 'PRESENT');
  assert.equal(sawanDec8.status, 'WEEK_OFF');

  const aartiDec8 = mappedBio.find((r) => r.empId === 'aarti@dermaredefined' && r.date === '2026-12-08');
  const aartiDec9 = mappedBio.find((r) => r.empId === 'aarti@dermaredefined' && r.date === '2026-12-09');
  assert.equal(aartiDec8.status, 'WEEK_OFF');
  assert.equal(aartiDec9.status, 'PRESENT');
  assert.equal(aartiDec9.workedOnWeekOff, false);

  const satyaSpec = DEC2026_BIOMETRIC_USERS.find((u) => u.id === 'satya@dermaredefined');
  assert.equal(satyaSpec.shiftStart, '09:30');
  assert.equal(satyaSpec.shiftEnd, '20:00');
  const satyaDec2 = mappedBio.find((r) => r.empId === 'satya@dermaredefined' && r.date === '2026-12-02');
  const satyaDec3 = mappedBio.find((r) => r.empId === 'satya@dermaredefined' && r.date === '2026-12-03');
  const satyaDec8 = mappedBio.find((r) => r.empId === 'satya@dermaredefined' && r.date === '2026-12-08');
  const satyaDec9 = mappedBio.find((r) => r.empId === 'satya@dermaredefined' && r.date === '2026-12-09');
  assert.equal(satyaDec2.status, 'PRESENT');
  assert.equal(satyaDec2.workedOnWeekOff, false);
  assert.equal(satyaDec3.status, 'PRESENT');
  assert.equal(satyaDec3.checkIn, '09:01');
  assert.equal(satyaDec3.checkOut, '20:05');
  assert.equal(satyaDec8.status, 'PRESENT');
  assert.equal(satyaDec8.checkIn, '09:07');
  assert.equal(satyaDec8.checkOut, '19:44');
  assert.equal(satyaDec8.workedOnWeekOff, false);
  assert.equal(satyaDec9.status, 'WEEK_OFF');

  // Jatin Khatri shift timing 11:00-20:00 + Working Hours (Only P days, Early-In & Late-Out counted, non-P excluded)
  const jatinSpec = DEC2026_BIOMETRIC_USERS.find((u) => u.id === 'jatin@dermaredefined');
  assert.equal(jatinSpec.shiftStart, '11:00');
  assert.equal(jatinSpec.shiftEnd, '20:00');

  const hrsEmp = {
    id: 'hrs_emp',
    name: 'Hours Test Emp',
    role: 'Staff',
    shiftStart: '09:30',
    shiftEnd: '18:30', // 9h/day
    weekOffDay: 'Sunday',
    joinDate: '2026-12-01',
    dob: '1995-12-08',
    monthlySalary: 31000,
  };
  const hrsAtt = [
    // Dec 1: Early-In (09:00 = +0.5h) AND Late-Out (19:00 = +0.5h) => 10h worked vs 9h expected (+1h diff)
    { empId: 'hrs_emp', date: '2026-12-01', checkIn: '09:00', checkOut: '19:00', status: 'PRESENT', manualOverrideStatus: 'PRESENT', offUnits: 0 },
    // Dec 2: Half Day (HD) => MUST contribute 0 expected hrs & 0 actual worked hrs
    { empId: 'hrs_emp', date: '2026-12-02', checkIn: '09:30', checkOut: '14:00', status: 'HALF_DAY', manualOverrideStatus: 'HALF_DAY', offUnits: 0.5 },
    // Dec 3: Leave / Off => 0 expected, 0 actual
    { empId: 'hrs_emp', date: '2026-12-03', checkIn: '', checkOut: '', status: 'LEAVE_OFF', offUnits: 1 },
    // Dec 6: Week Off (WO) => 0 expected, 0 actual
    { empId: 'hrs_emp', date: '2026-12-06', checkIn: '', checkOut: '', status: 'WEEK_OFF', offUnits: 0 },
  ];
  const hrsLeaves = [
    { id: 'LV-HRS-EL', empId: 'hrs_emp', type: 'EL', days: 1, startDate: '2026-12-03', endDate: '2026-12-03', year: 2026, month: 12, status: 'APPROVED' },
  ];
  const hrsRep = calculateMonthlySalaryCut(hrsEmp, hrsAtt, hrsLeaves, 2026, 12, {
    todayStr: '2026-12-08',
    holidays: ['2026-12-04'],
  });
  assert.equal(hrsRep.presentExpectedHours, 9); // Only Dec 1 (P)
  assert.equal(hrsRep.actualWorkedHours, 10); // Early-In + Late-Out on Dec 1; Dec 2 HD excluded!
  assert.equal(hrsRep.diffHours, 1);

  // Anjali Dec 1 shift GS & Dec 8 EL
  const anjaliDec1 = mappedBio.find((r) => r.empId === 'anjali@dermaredefined' && r.date === '2026-12-01');
  assert.equal(anjaliDec1.shiftCode, 'GS');
  assert.equal(anjaliDec1.checkIn, '10:37');
  assert.equal(anjaliDec1.checkOut, '20:27');

  assert.ok(codeGs.includes('handleImportAttendanceBatch_') && codeGs.includes("'importAttendanceBatch'") && codeGs.includes('removeEmpIds') && codeGs.includes('forceShift'));
  assert.ok(appJs.includes('isExplicitNoCompOffRecord(') && appJs.includes('leaveTypeLWP'));

  // Jatin Khatri (2026-12-11) updated: Check-In 10:55, blank Check-Out, full PRESENT (P)
  const jatinDec11 = mappedBio.find((r) => r.empId === 'jatin@dermaredefined' && r.date === '2026-12-11');
  assert.ok(jatinDec11);
  assert.equal(jatinDec11.status, 'PRESENT');
  assert.equal(jatinDec11.checkIn, '10:55');
  assert.equal(jatinDec11.checkOut, '');
  assert.equal(jatinDec11.offUnits, 0);
  assert.equal(jatinDec11.durationUnits, 1);

  // Weekly Off List Chart Mapping Verification (11 Remaining Active Biometric Staff)
  const expectedWeeklyOffs = {
    'nidhi@dermaredefined': 'Wednesday',
    'anita@dermaredefined': 'Wednesday',
    'jatin@dermaredefined': 'Wednesday',
    'aanchal@dermaredefined': 'Wednesday',
    'anjali@dermaredefined': 'Wednesday',
    'aarti@dermaredefined': 'Tuesday',
    'sawan@dermaredefined': 'Tuesday',
    'satya@dermaredefined': 'Thursday',
    'sanchari@dermaredefined': 'Sunday',
    'vandana@dermaredefined': 'Monday',
    'rahul@dermaredefined': 'Monday',
  };
  for (const [uid, expectedDay] of Object.entries(expectedWeeklyOffs)) {
    const empRow = DEC2026_BIOMETRIC_USERS.find((u) => u.id === uid);
    assert.ok(empRow, `Missing user ${uid}`);
    assert.equal(empRow.weekOffDay, expectedDay, `Wrong WO for ${uid}`);
  }
  // Future week-off check (Dec 13=Sun, 14=Mon, 15=Tue, 16=Wed, 17=Thu) follows each user's assigned WO; non-WO future date stays blank
  const vandanaEmp = DEC2026_BIOMETRIC_USERS.find((u) => u.id === 'vandana@dermaredefined');
  const satyaEmp = DEC2026_BIOMETRIC_USERS.find((u) => u.id === 'satya@dermaredefined');
  const aartiEmp = DEC2026_BIOMETRIC_USERS.find((u) => u.id === 'aarti@dermaredefined');
  const sanchariEmp = DEC2026_BIOMETRIC_USERS.find((u) => u.id === 'sanchari@dermaredefined');
  assert.equal(resolveDayAttendanceCell(vandanaEmp, '2026-12-14', null, null, { todayStr: '2026-12-11' }).category, 'WEEK_OFF');
  assert.equal(resolveDayAttendanceCell(vandanaEmp, '2026-12-16', null, null, { todayStr: '2026-12-11' }).empty, true);
  assert.equal(resolveDayAttendanceCell(satyaEmp, '2026-12-17', null, null, { todayStr: '2026-12-11' }).category, 'WEEK_OFF');
  assert.equal(resolveDayAttendanceCell(aartiEmp, '2026-12-15', null, null, { todayStr: '2026-12-11' }).category, 'WEEK_OFF');
  assert.equal(resolveDayAttendanceCell(sanchariEmp, '2026-12-13', null, null, { todayStr: '2026-12-11' }).category, 'WEEK_OFF');

  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.equal(/<[^>]*>[^<]*Super Admin/i.test(html), false);
  const i18nJs = fs.readFileSync(path.join(rootDir, 'js', 'i18n.js'), 'utf8');
  assert.equal(i18nJs.replace(/\/\/[^\n]*/g, '').replace("return role === 'Super Admin'", '').includes('Super Admin'), false);
  assert.equal(i18nJs.includes('सुपर एडमिन'), false);
  assert.equal((html.match(/class="login-tab\b/g) || []).length, 2);
  assert.equal(html.includes('Komal@1201'), false);
  assert.equal(html.includes('Jatinkhatri119'), false);
  assert.ok(html.includes('rel="manifest" href="manifest.json"'));
  assert.ok(html.includes('icons/logo.png?v=17'));
  assert.ok(html.includes('mobile-web-app-capable'));
  assert.ok(html.includes('apple-mobile-web-app-capable'));
  assert.ok(html.includes('id="login-install-btn"') && html.includes('id="app-install-btn"'));
  assert.ok(html.includes('id="install-modal"'));
  assert.ok(html.includes('id="salary-slip-modal"') && html.includes('id="btn-print-salary-slip"'));
  assert.ok(html.includes('id="offer-letter-modal"') && html.includes('letter-doc-modal') && html.includes('letter-doc-sheet') && html.includes('id="btn-print-offer-letter"'));
  assert.ok(html.includes('id="experience-letter-modal"') && html.includes('experience-letter-sheet') && html.includes('id="btn-print-experience-letter"'));
  assert.ok(html.includes('data-toggle-pw="normal-password"'));
  assert.ok(html.includes('data-toggle-pw="admin-password"'));
  assert.ok(html.includes('>Reset</button>'));
  assert.ok(html.includes('id="app-change-pw-btn"') && html.includes('id="change-pw-modal"'));

  // 20. Reusable Full-Page A4 Letter Layout, Offer + Experience Letters & Role Paragraphs (Coordinator+ Only, v34)
  assert.equal(canActorIssueLetter(ROLES.STAFF), false);
  assert.equal(canActorIssueOfferLetter(ROLES.STAFF), false);
  assert.equal(canActorIssueOfferLetter(ROLES.COORDINATOR), true);
  assert.equal(canActorIssueOfferLetter(ROLES.MANAGER), true);
  assert.equal(canActorIssueOfferLetter(ROLES.SENIOR_MANAGER), true);
  assert.equal(canActorIssueOfferLetter(ROLES.OWNER), true);
  assert.equal(canActorIssueOfferLetter(ROLES.SUPER_ADMIN), true);

  assert.equal(formatIndianNumberWords(20000), 'Rupees Twenty Thousand Only');
  assert.equal(formatIndianNumberWords(25500), 'Rupees Twenty Five Thousand Five Hundred Only');
  assert.equal(formatIndianNumberWords(125000), 'Rupees One Lakh Twenty Five Thousand Only');
  assert.equal(formatOrdinalLongDate('2025-08-01'), '1st August 2025');
  assert.equal(formatOrdinalLongDate('2026-12-11'), '11th December 2026');
  assert.equal(formatOrdinalLongDate('2026-12-22'), '22nd December 2026');

  assert.deepEqual(LETTER_DESIGNATION_PRESETS, [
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
  ]);
  assert.equal(resolveLetterDesignationProfileKey('Owner', ROLES.OWNER), 'OWNER');
  assert.equal(resolveLetterDesignationProfileKey('Senior Manager', ROLES.SENIOR_MANAGER), 'SENIOR_MANAGER');
  assert.equal(resolveLetterDesignationProfileKey('Clinic Operations', ROLES.SENIOR_MANAGER), 'SENIOR_MANAGER');
  assert.equal(resolveLetterDesignationProfileKey('Social Media Executive', ROLES.STAFF), 'SOCIAL_MEDIA');
  assert.equal(resolveLetterDesignationProfileKey('Content Creator', ROLES.STAFF), 'SOCIAL_MEDIA');
  assert.equal(resolveLetterDesignationProfileKey('Front Desk Manager', ROLES.MANAGER), 'FRONT_DESK_MANAGER');
  assert.equal(resolveLetterDesignationProfileKey('Front Desk', ROLES.STAFF), 'FRONT_DESK');
  assert.equal(resolveLetterDesignationProfileKey('Clinic Staff Coordinator', ROLES.COORDINATOR), 'COORDINATOR');
  assert.equal(resolveLetterDesignationProfileKey('Senior Therapist', ROLES.STAFF), 'SENIOR_THERAPIST');
  assert.equal(resolveLetterDesignationProfileKey('Skin Therapist', ROLES.STAFF), 'SKIN_THERAPIST');
  assert.equal(resolveLetterDesignationProfileKey('Housekeeping', ROLES.STAFF), 'HOUSEKEEPING');
  assert.equal(resolveLetterDesignationProfileKey('Laser Technician', ROLES.STAFF), 'LASER_TECHNICIAN');
  assert.equal(resolveLetterDesignationProfileKey('Nurse', ROLES.STAFF), 'NURSE');
  assert.equal(resolveLetterDesignationProfileKey('Pharmacist', ROLES.STAFF), 'PHARMACIST');
  assert.equal(resolveLetterDesignationProfileKey('Clinic Operations', ROLES.MANAGER), 'MANAGER');
  assert.equal(resolveLetterDesignationProfileKey('Custom Specialist', ROLES.STAFF), 'DEFAULT');

  // Senior Manager Offer + Experience Letter content + Multi-Select role combination
  const srMgrOffer = buildOfferLetterData({
    name: 'Vikram',
    role: ROLES.SENIOR_MANAGER,
    department: 'Senior Manager',
    joinDate: '2026-12-12',
    monthlySalary: 65000,
  });
  assert.ok(srMgrOffer.roleDuties.toLowerCase().includes('senior leadership') && srMgrOffer.roleDuties.toLowerCase().includes('multi-team') && srMgrOffer.roleDuties.toLowerCase().includes('budgets'));
  const srMgrExp = buildExperienceLetterData({
    name: 'Vikram',
    empCode: 'EMP022',
    role: ROLES.SENIOR_MANAGER,
    department: 'Senior Manager',
    joinDate: '2024-06-01',
    lastWorkingDate: '2026-12-11',
  });
  assert.ok(srMgrExp.experienceDuties.includes('Vikram') && srMgrExp.experienceDuties.toLowerCase().includes('cross-functional') && srMgrExp.experienceDuties.toLowerCase().includes('growth'));

  assert.deepEqual(resolveLetterDesignationProfileKeys('Senior Manager, Front Desk Manager', ROLES.SENIOR_MANAGER), ['SENIOR_MANAGER', 'FRONT_DESK_MANAGER']);
  const combinedSrDuties = getRoleSpecificLetterDuties('Senior Manager, Social Media Executive', ROLES.SENIOR_MANAGER, 'Vikram', 'offer');
  assert.ok(combinedSrDuties.toLowerCase().includes('senior leadership') && combinedSrDuties.toLowerCase().includes('social media handles'));
  assert.ok(appJs.includes('new-emp-dept-multiselect') && appJs.includes('data-dept-opt'));

  // Role-specific paragraph constraints
  const smOffer = buildOfferLetterData({ name: 'Riya', role: ROLES.STAFF, department: 'Social Media Executive', joinDate: '2026-12-11', monthlySalary: 25000 });
  assert.ok(smOffer.roleDuties.toLowerCase().includes('social media') && smOffer.roleDuties.toLowerCase().includes('reels') && smOffer.roleDuties.toLowerCase().includes('patient consent'));
  const fdOffer = buildOfferLetterData({ name: 'Jatin Khatri', role: ROLES.STAFF, department: 'Front Desk', joinDate: '2026-12-01', monthlySalary: 18000 });
  assert.ok(fdOffer.roleDuties.toLowerCase().includes('reception') && fdOffer.roleDuties.toLowerCase().includes('appointment'));
  assert.equal(/\b(billing|cash|payment)\b/i.test(fdOffer.roleDuties), false);
  const fdmOffer = buildOfferLetterData({ name: 'Meera', role: ROLES.MANAGER, department: 'Front Desk Manager', joinDate: '2026-12-01', monthlySalary: 32000 });
  assert.ok(fdmOffer.roleDuties.toLowerCase().includes('billing') && fdmOffer.roleDuties.toLowerCase().includes('cash') && fdmOffer.roleDuties.toLowerCase().includes('payment'));
  const coordOffer = buildOfferLetterData({ name: 'Sawan', role: ROLES.COORDINATOR, department: 'Clinic Staff Coordinator', joinDate: '2026-12-01', monthlySalary: 28000 });
  assert.ok(coordOffer.roleDuties.toLowerCase().includes('attendance') && coordOffer.roleDuties.toLowerCase().includes('housekeeping') && coordOffer.roleDuties.toLowerCase().includes('machines') && coordOffer.roleDuties.toLowerCase().includes('stock'));

  const offerSample = buildOfferLetterData({
    name: 'Anita',
    role: ROLES.STAFF,
    department: 'Staff / Nurse',
    joinDate: '2025-08-01',
    monthlySalary: 20000,
  });
  assert.equal(offerSample.name, 'Anita');
  assert.equal(offerSample.designation, 'Nurse');
  assert.equal(offerSample.reportingTo, 'Medical Director / Clinic Manager');
  assert.equal(offerSample.joinDateFormatted, '1st August 2025');
  assert.equal(offerSample.salaryFormatted, '20,000/-');
  assert.equal(offerSample.salaryWords, 'Rupees Twenty Thousand Only');
  assert.equal(offerSample.clinicHeaderUpper, 'DERMA REDEFINED BY DR SAMPURNA');
  assert.equal(offerSample.signatoryName, 'Dr. Sampurna Verma');
  assert.ok(offerSample.roleDuties.toLowerCase().includes('clinical procedures') && offerSample.roleDuties.toLowerCase().includes('vitals'));

  // Experience Letter role-specific tests
  const smExp = buildExperienceLetterData({
    name: 'Riya',
    empCode: 'EMP015',
    role: ROLES.STAFF,
    department: 'Social Media Manager',
    joinDate: '2025-01-15',
    lastWorkingDate: '2026-12-11',
  });
  assert.equal(smExp.shplEmpId, 'SHPL-EMP-015');
  assert.equal(smExp.joinDateFormatted, '15th January 2025');
  assert.equal(smExp.lastWorkingDateFormatted, '11th December 2026');
  assert.ok(smExp.experienceDuties.includes('Riya') && smExp.experienceDuties.toLowerCase().includes('social media') && smExp.experienceDuties.toLowerCase().includes('patient consent'));
  const fdExp = buildExperienceLetterData({ name: 'Jatin Khatri', empCode: 'EMP006', role: ROLES.STAFF, department: 'Front Desk' });
  assert.equal(/\b(billing|cash|payment)\b/i.test(fdExp.experienceDuties), false);
  assert.ok(getRoleSpecificLetterDuties('Laser Technician', ROLES.STAFF, 'Karan', 'experience').toLowerCase().includes('laser'));
  assert.ok(getRoleSpecificLetterDuties('Pharmacist', ROLES.STAFF, 'Rahul', 'experience').toLowerCase().includes('pharmacy'));
  assert.ok(getRoleSpecificLetterDuties('Senior Therapist', ROLES.STAFF, 'Neha', 'offer').toLowerCase().includes('junior'));
  assert.ok(getRoleSpecificLetterDuties('Skin Therapist', ROLES.STAFF, 'Nidhi', 'offer').toLowerCase().includes('sterilisation'));
  assert.ok(getRoleSpecificLetterDuties('Housekeeping', ROLES.STAFF, 'Satya', 'offer').toLowerCase().includes('cleanliness'));

  assert.ok(appJs.includes('openOfferLetterModal') && appJs.includes('openExperienceLetterModal') && appJs.includes('prepareLetterDocPrint') && appJs.includes('size: A4 portrait; margin: 10mm 12mm;'));
  assert.ok(appJs.includes('exp-details-table') && appJs.includes('exp-signoff-block') && appJs.includes('exp-footer-note'));
  assert.ok(appJs.includes('new-emp-open-offer-letter') && appJs.includes('btn-preview-offer-from-form') && appJs.includes('dept-designation-presets'));
  assert.ok(appJs.includes('new-emp-offer-banner') && appJs.includes('data-open-offer') && appJs.includes('data-open-exp'));
  assert.ok(css.includes('.letter-doc-sheet') && css.includes('.experience-letter-sheet') && css.includes('body.printing-letter-doc') && css.includes('@page letter-doc') && css.includes('margin: 10mm 12mm;'));
  assert.ok(css.includes('.exp-details-table') && css.includes('.exp-signoff-block') && css.includes('--offer-print-zoom'));
  assert.ok(codeGs.includes('handleIssueOfferLetter_') && codeGs.includes('handleIssueExperienceLetter_') && codeGs.includes("'issueExperienceLetter'") && codeGs.includes('canActorIssueLetter_'));

  // 21. Active Month Auto-Filter for Leave History & Missed Check-In / Regularization History (No Extra Dropdown, v37)
  const multiMonthLeaves = [
    { id: 'LV-NOV', startDate: '2026-11-28', endDate: '2026-11-29', year: 2026, month: 11 },
    { id: 'LV-CROSS', startDate: '2026-11-30', endDate: '2026-12-02', year: 2026, month: 11 },
    { id: 'LV-DEC', startDate: '2026-12-09', endDate: '2026-12-09', year: 2026, month: 12 },
    { id: 'LV-JAN', startDate: '2027-01-05', endDate: '2027-01-05', year: 2027, month: 1 },
  ];
  assert.deepEqual(filterLeavesForMonth(multiMonthLeaves, '2026-11').map((l) => l.id), ['LV-NOV', 'LV-CROSS']);
  assert.deepEqual(filterLeavesForMonth(multiMonthLeaves, '2026-12').map((l) => l.id), ['LV-CROSS', 'LV-DEC']);
  assert.deepEqual(filterLeavesForMonth(multiMonthLeaves, '2027-01').map((l) => l.id), ['LV-JAN']);

  const multiMonthReqs = [
    { id: 'REQ-NOV', date: '2026-11-25' },
    { id: 'REQ-DEC-1', date: '2026-12-04' },
    { id: 'REQ-DEC-2', date: '2026-12-11' },
    { id: 'REQ-JAN', date: '2027-01-02' },
  ];
  assert.deepEqual(filterAttendanceRequestsForMonth(multiMonthReqs, '2026-11').map((r) => r.id), ['REQ-NOV']);
  assert.deepEqual(filterAttendanceRequestsForMonth(multiMonthReqs, '2026-12').map((r) => r.id), ['REQ-DEC-1', 'REQ-DEC-2']);
  assert.deepEqual(filterAttendanceRequestsForMonth(multiMonthReqs, '2027-01').map((r) => r.id), ['REQ-JAN']);

  assert.ok(appJs.includes('filterLeavesForMonth(') && appJs.includes('filterAttendanceRequestsForMonth('));
  assert.equal(appJs.includes('leave-history-month-select'), false);
  assert.equal(appJs.includes('att-req-month-select'), false);
  assert.ok(appJs.includes('loginLangManuallyChosen'));

  // 22. Room Checklist (DEMO), Upload Validation/Attachments, Password Strength & Staff Onboarding Card (v39)
  assert.ok(DEFAULT_ROOM_CHECKLIST_TEMPLATES.THERAPIST.length >= 3);
  assert.ok(DEFAULT_ROOM_CHECKLIST_TEMPLATES.NURSE.length >= 3);
  assert.ok(DEFAULT_ROOM_CHECKLIST_TEMPLATES.THERAPIST.every((s) => s.includes('DEMO')));
  assert.ok(DEFAULT_ROOM_CHECKLIST_TEMPLATES.NURSE.every((s) => s.includes('DEMO')));

  const badUploadType = validateUploadAttachmentFile({ name: 'virus.exe', size: 1024 });
  assert.equal(badUploadType.ok, false);
  const tooBigUpload = validateUploadAttachmentFile({ name: 'scan.pdf', size: 6 * 1024 * 1024 });
  assert.equal(tooBigUpload.ok, false);
  const okUpload = validateUploadAttachmentFile({ name: 'room-proof.jpg', size: 256000 });
  assert.equal(okUpload.ok, true);
  assert.equal(okUpload.ext, 'jpg');

  const demoSeedV39 = buildDemoSeedState(refDate);
  const v39Staff = demoSeedV39.employees[0];
  const nurseActor = { id: 'nurse1', empCode: 'EMP013', name: 'Anita', role: ROLES.STAFF, department: 'Nurse' };
  const therapistActor = { id: 'ther1', empCode: 'EMP001', name: 'Sawan', role: ROLES.STAFF, department: 'Skin Therapist' };
  const houseActor = { id: 'hk1', empCode: 'EMP017', name: 'Satya', role: ROLES.STAFF, department: 'Housekeeping' };
  const frontDeskActor = { id: 'fd1', empCode: 'EMP006', name: 'Jatin', role: ROLES.STAFF, department: 'Front Desk' };
  const plainCoordActor = { id: 'crd1', empCode: 'EMP099', name: 'Coord', role: ROLES.COORDINATOR, department: 'Clinic Staff Coordinator' };
  const mgrActor = { id: 'mgr1', empCode: 'EMP098', name: 'Mgr', role: ROLES.MANAGER, department: 'Manager' };
  const srMgrActor = { id: 'sm1', empCode: 'EMP097', name: 'SrMgr', role: ROLES.SENIOR_MANAGER, department: 'Senior Manager' };
  const ownerActor = { id: 'own1', empCode: 'EMP096', name: 'Owner', role: ROLES.OWNER, department: 'Owner' };

  assert.equal(getChecklistAccessMode(therapistActor), 'submit');
  assert.deepEqual(getAllowedChecklistTracksForUser(therapistActor), ['THERAPIST']);
  assert.equal(getChecklistAccessMode(nurseActor), 'submit');
  assert.deepEqual(getAllowedChecklistTracksForUser(nurseActor), ['NURSE']);
  assert.equal(getChecklistAccessMode(houseActor), 'submit');
  assert.deepEqual(getAllowedChecklistTracksForUser(houseActor), ['HOUSEKEEPING']);
  assert.equal(getChecklistAccessMode(frontDeskActor), 'none');
  assert.equal(getChecklistAccessMode(plainCoordActor), 'none');
  assert.equal(canActorViewChecklistSection(frontDeskActor), false);
  assert.equal(canActorViewChecklistSection(plainCoordActor), false);
  assert.equal(getChecklistAccessMode(mgrActor), 'review');
  assert.equal(getChecklistAccessMode(srMgrActor), 'review');
  assert.equal(getChecklistAccessMode(ownerActor), 'review');
  assert.equal(getChecklistAccessMode({ role: ROLES.SUPER_ADMIN }), 'review');
  assert.ok(DEFAULT_ROOM_CHECKLIST_TEMPLATES.HOUSEKEEPING.length >= 3);

  const blockedFdChk = submitDemoRoomChecklist(demoSeedV39, frontDeskActor, {
    track: 'THERAPIST',
    roomName: 'Room 1',
    date: '2026-12-11',
    checkedItems: [DEFAULT_ROOM_CHECKLIST_TEMPLATES.THERAPIST[0]],
  });
  assert.equal(blockedFdChk.ok, false);
  const blockedMgrChk = submitDemoRoomChecklist(demoSeedV39, mgrActor, {
    track: 'THERAPIST',
    roomName: 'Room 1',
    date: '2026-12-11',
    checkedItems: [DEFAULT_ROOM_CHECKLIST_TEMPLATES.THERAPIST[0]],
  });
  assert.equal(blockedMgrChk.ok, false);

  const chkFail = submitDemoRoomChecklist(demoSeedV39, therapistActor, {
    track: 'THERAPIST',
    roomName: 'Room 1',
    date: '2026-12-11',
    checkedItems: [],
  });
  assert.equal(chkFail.ok, false);
  const chkOk = submitDemoRoomChecklist(demoSeedV39, nurseActor, {
    track: 'NURSE',
    roomName: 'Procedure Suite A (DEMO)',
    date: '2026-12-11',
    checkedItems: [DEFAULT_ROOM_CHECKLIST_TEMPLATES.NURSE[0]],
    attachments: [{ id: 'UP-1', name: 'trolley.png', sizeLabel: '250 KB', ext: 'png' }],
  });
  assert.equal(chkOk.ok, true);
  assert.equal(chkOk.checklist.status, 'DEMO_RECORDED');
  assert.equal(chkOk.checklist.attachments.length, 1);
  assert.equal(chkOk.state.roomChecklists[0].roomName, 'Procedure Suite A (DEMO)');
  const hkOk = submitDemoRoomChecklist(chkOk.state, houseActor, {
    track: 'HOUSEKEEPING',
    roomName: 'Lobby & Washrooms',
    date: '2026-12-11',
    checkedItems: [DEFAULT_ROOM_CHECKLIST_TEMPLATES.HOUSEKEEPING[0]],
  });
  assert.equal(hkOk.ok, true);
  assert.equal(hkOk.checklist.track, 'HOUSEKEEPING');

  const attLeaveRes = applyLeave(
    chkOk.state,
    v39Staff,
    {
      requestKind: 'REGULAR',
      durationMode: 'FULL',
      type: 'LWP',
      startDate: '2026-12-30',
      endDate: '2026-12-30',
      days: '1',
      reason: 'Personal errand with proof',
      attachments: [{ id: 'UP-2', name: 'note.pdf', sizeLabel: '120 KB', ext: 'pdf' }],
    },
    refDate
  );
  assert.equal(attLeaveRes.ok, true, attLeaveRes.error || 'attLeaveRes failed');
  assert.equal(attLeaveRes.leave.attachments.length, 1);
  assert.equal(attLeaveRes.leave.attachments[0].name, 'note.pdf');

  const weakPw = estimatePasswordStrength('123456');
  assert.equal(weakPw.level, 0);
  assert.equal(weakPw.common, true);
  const strongGen = suggestStrongPassword();
  const strongCheck = estimatePasswordStrength(strongGen);
  assert.equal(strongCheck.level, 4);
  assert.equal(strongCheck.missing.length, 0);

  const cardPreview = buildStaffProfileCardSummary(
    {
      displayId: 'neha@dermaredefined',
      name: 'Neha Verma',
      role: ROLES.COORDINATOR,
      department: 'Clinic Staff Coordinator, Front Desk',
      shiftStart: '10:00',
      shiftEnd: '19:00',
      weekOffDay: 'Sunday',
      joinDate: '2026-12-11',
    },
    state.employees
  );
  assert.equal(cardPreview.initials, 'NV');
  assert.equal(cardPreview.shiftLabel, '10:00 – 19:00');
  assert.equal(cardPreview.weekOffDay, 'Sunday');
  assert.deepEqual(cardPreview.departments, ['Clinic Staff Coordinator', 'Front Desk']);

  const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('cp-pw-strength-box') && indexHtml.includes('js/app.js?v=42'));
  assert.ok(indexHtml.includes('id="login-stage"') && indexHtml.includes('su-login-stage') && indexHtml.includes('su-login-panel') && indexHtml.includes('login-tabs-pill'));
  assert.ok(appJs.includes("loginStage.setAttribute('data-login-stage', loginMode)"));
  assert.ok(css.includes('.su-login-stage') && css.includes('.su-login-panel') && css.includes('.login-tabs-pill') && css.includes('.su-primary-login-btn'));
  assert.ok(appJs.includes('renderRoomChecklistDemoSection') && appJs.includes('renderChecklistReviewSection') && appJs.includes('room-checklist-demo') && appJs.includes('user-pw-strength-box') && appJs.includes('staff-onboarding-card-preview'));
  assert.equal((appJs.match(/id="staff-onboarding-card-preview"/g) || []).length, 1);
  assert.ok(appJs.includes('Unable to render section cleanly:'));
  assert.ok(css.includes('.demo-pill-badge') && css.includes('.upload-dropzone') && css.includes('.pw-strength-wrap') && css.includes('.staff-profile-card') && css.includes('.checklist-review-items'));
  assert.ok(appJs.includes("id: 'checklist'") && appJs.includes("tr('navChecklist')"));
  assert.ok(appJs.includes("activeMobileTab === 'checklist' ? renderRoomChecklistDemoSection() : ''"));
  assert.ok(appJs.includes("renderPasswordStrengthHtml('', 'new-emp-password')"));
  assert.equal(css.includes('@media (min-width: 1024px) {\n  .mobile-nav-bar {\n    display: none;'), false);

  for (const jsFile of ['app.js', 'config.js', 'crypto.js', 'i18n.js', 'leave-engine.js', 'storage.js']) {
    const content = fs.readFileSync(path.join(rootDir, 'js', jsFile), 'utf8');
    assert.equal(/(?<!\.)\b(alert|confirm|prompt)\s*\(/.test(content), false, `Forbidden dialog call in ${jsFile}`);
  }

  console.log('ALL UPDATED VERIFICATION TESTS PASSED (100%).');
}

runTests();
