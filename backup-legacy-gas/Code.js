/**
 * Derma Redefined — Office Attendance, Leave & Payroll Salary-Cut Backend (Google Apps Script)
 *
 * Security:
 *  - Super Admin credentials are NEVER stored in Google Sheets. They live in
 *    PropertiesService.getScriptProperties() as a salted SHA-256 hash.
 *  - All user passwords in the Users sheet are stored as salted SHA-256 hashes.
 *  - User IDs are matched case-insensitively (.trim().toLowerCase());
 *    Passwords are strictly case-sensitive.
 *
 * Sheets auto-created:
 *  1. Users              (id, displayId, salt, passwordHash, name, role, department, monthlySalary, joinDate)
 *  2. Attendance         (id, empId, date, checkIn, checkOut, status, offUnits, lat, lng, accuracy, distanceMeters, insidePolygon, antiSpoofStatus, antiSpoofNotes, timestamp)
 *  3. AuditLogs          (id, empId, date, actionType, lat, lng, accuracy, distanceMeters, insidePolygon, antiSpoofStatus, reasons, timestamp)
 *  4. Leaves             (id, empId, type, days, startDate, endDate, year, month, reason, status, reviewedBy, createdAt)
 *  5. VisibilityControls (roleKey, permKey, enabled, locked)
 *  6. Settings           (key, value)
 */

var LEAVE_POLICY = {
  EL_PER_MONTH: 1.5,
  SL_PER_YEAR: 4
};

var NORMAL_LOGIN_ROLES = ['Staff', 'Coordinator', 'Manager', 'Senior Manager', 'Owner'];
var ATTENDANCE_TRACKED_ROLES = ['Staff', 'Coordinator', 'Manager', 'Senior Manager'];

var ROLE_RANK = {
  'Staff': 1,
  'Coordinator': 2,
  'Manager': 3,
  'Senior Manager': 4,
  'Owner': 5,
  'Super Admin': 6
};

var ROLE_TO_VIS_KEY = {
  'Staff': 'staff',
  'Coordinator': 'coordinator',
  'Manager': 'manager',
  'Senior Manager': 'seniorManager',
  'Owner': 'owner'
};

function canViewTargetSalary_(actorUser, targetUser, showSalaryCols) {
  if (!actorUser || !targetUser) return false;
  var actorRole = String(actorUser.role || '').trim();
  var targetRole = String(targetUser.role || '').trim();
  var actorId = String(actorUser.id || '').trim().toLowerCase();
  var targetId = String(targetUser.id || targetUser.rawId || '').trim().toLowerCase();
  var isSelf = Boolean(actorId && targetId && actorId === targetId);
  if (actorRole === 'Super Admin') return targetRole !== 'Super Admin' || isSelf;
  if (actorRole === 'Staff') return isSelf;
  if (!showSalaryCols) return isSelf;
  if (actorRole === 'Owner') return targetRole !== 'Super Admin';
  return isSelf || ((ROLE_RANK[targetRole] || 0) < (ROLE_RANK[actorRole] || 0));
}

function canEditTargetPayroll_(actorRole, targetRole) {
  var r = String(actorRole || '').trim();
  if ((ROLE_RANK[r] || 0) < (ROLE_RANK['Manager'] || 3)) return false;
  if (!targetRole) return true;
  var trRole = String(targetRole || '').trim();
  if (r === 'Super Admin') return trRole !== 'Super Admin';
  return (ROLE_RANK[trRole] || 0) < (ROLE_RANK[r] || 0);
}

var DEFAULT_VISIBILITY = {
  staff: {
    showLeaveBalance: true,
    canApplyLeave: true,
    showMonthlySummary: true,
    showAttendanceStatusLog: true,
    showAntiSpoofAuditLog: false
  },
  coordinator: {
    showSalaryCutExport: true,
    showSalaryColumns: false,
    canManageEmployees: true,
    canApproveLeaves: true,
    showAttendanceStatusLog: true,
    showAntiSpoofAuditLog: false
  },
  manager: {
    showSalaryCutExport: true,
    showSalaryColumns: true,
    canManageEmployees: true,
    canApproveLeaves: true,
    showAttendanceStatusLog: true,
    showAntiSpoofAuditLog: false
  },
  seniorManager: {
    showSalaryCutExport: true,
    showSalaryColumns: true,
    canManageEmployees: true,
    canApproveLeaves: true,
    showAttendanceStatusLog: true,
    showAntiSpoofAuditLog: false
  },
  owner: {
    showSalaryCutExport: true,
    showSalaryColumns: true,
    canManageEmployees: true,
    canApproveLeaves: true,
    showAttendanceStatusLog: true,
    showAntiSpoofAuditLog: false,
    canEditGeofence: false,
    canManageUnlockedVisibility: true
  }
};

var DEFAULT_LOCKS = {
  owner: {
    canManageUnlockedVisibility: true
  }
};

var CLINIC_CONFIG = {
  officeLat: 28.6585,
  officeLng: 77.3235,
  radiusMeters: 150,
  maxAccuracyMeters: 100,
  maxTimestampAgeMs: 120000
};

var DEFAULT_POLYGON = [
  [28.65985, 77.32196],
  [28.65985, 77.32504],
  [28.65715, 77.32504],
  [28.65715, 77.32196]
];

function doGet(e) {
  ensureInitialized_();
  var action = (e && e.parameter && e.parameter.action) || 'ping';
  if (action === 'ping' || action === 'health') {
    var cfg = getSettingsMap_();
    return jsonResponse_({
      ok: true,
      service: 'Derma Redefined Attendance API',
      version: '3.1',
      officeLat: cfg.officeLat,
      officeLng: cfg.officeLng,
      radiusMeters: cfg.allowedRadiusMeters,
      allowedRadiusMeters: cfg.allowedRadiusMeters
    });
  }
  if (action === 'getVisibilityConfig') {
    var vis = getVisibilityAndLocks_();
    return jsonResponse_({ ok: true, visibility: vis.visibility, visibilityLocks: vis.locks });
  }
  return jsonResponse_({ ok: false, error: 'Unsupported GET action' });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  var hasLock = lock.tryLock(15000);
  if (!hasLock) {
    return jsonResponse_({ ok: false, error: 'Server busy, please retry.' });
  }
  try {
    ensureInitialized_();
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var action = body.action;

    if (action !== 'login' && action !== 'adminLogin') {
      var authErr = verifySessionToken_(body);
      if (authErr) {
        return jsonResponse_({ ok: false, error: authErr });
      }
    }

    switch (action) {
      case 'login':
        return jsonResponse_(handleStandardLogin_(body));
      case 'adminLogin':
        return jsonResponse_(handleAdminLogin_(body));
      case 'getDashboardData':
        return jsonResponse_(handleGetDashboardData_(body));
      case 'updateVisibilityConfig':
        return jsonResponse_(handleUpdateVisibilityConfig_(body));
      case 'updateVisibilityLock':
        return jsonResponse_(handleUpdateVisibilityLock_(body));
      case 'punchAttendance':
        return jsonResponse_(handlePunchAttendance_(body));
      case 'applyLeave':
        return jsonResponse_(handleApplyLeave_(body));
      case 'reviewLeave':
        return jsonResponse_(handleReviewLeave_(body));
      case 'submitAttendanceRequest':
        return jsonResponse_(handleSubmitAttendanceRequest_(body));
      case 'reviewAttendanceRequest':
        return jsonResponse_(handleReviewAttendanceRequest_(body));
      case 'overrideAttendanceStatus':
        return jsonResponse_(handleOverrideAttendanceStatus_(body));
      case 'markWeekOff':
        return jsonResponse_(handleMarkWeekOff_(body));
      case 'addUser':
        return jsonResponse_(handleAddUser_(body));
      case 'editUser':
        return jsonResponse_(handleEditUser_(body));
      case 'updateUserSalary':
        return jsonResponse_(handleUpdateUserSalary_(body));
      case 'deleteUser':
        return jsonResponse_(handleDeleteUser_(body));
      case 'updateSettings':
        return jsonResponse_(handleUpdateSettings_(body));
      case 'updateHolidays':
        return jsonResponse_(handleUpdateHolidays_(body));
      case 'updateSuperAdminCredentials':
        return jsonResponse_(handleUpdateSuperAdminCredentials_(body));
      case 'changePassword':
        return jsonResponse_(handleChangePassword_(body));
      case 'resetPasswordByOtp':
        return jsonResponse_(handleResetPasswordByOtp_(body));
      case 'resetAllData':
        return jsonResponse_(handleResetAllData_(body));
      case 'getSalaryCutReport':
        return jsonResponse_(handleGetSalaryCutReport_(body));
      case 'importAttendanceBatch':
        return jsonResponse_(handleImportAttendanceBatch_(body));
      case 'issueOfferLetter':
        return jsonResponse_(handleIssueOfferLetter_(body));
      case 'issueExperienceLetter':
        return jsonResponse_(handleIssueExperienceLetter_(body));
      case 'sendNotificationEmail':
        return jsonResponse_(handleSendNotificationEmail_(body));
      default:
        return jsonResponse_({ ok: false, error: 'Unknown action: ' + action });
    }
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  } finally {
    if (hasLock) {
      lock.releaseLock();
    }
  }
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getSs_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function sha256Hex_(input) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(input), Utilities.Charset.UTF_8);
  return bytes.map(function(b) {
    var v = (b < 0) ? b + 256 : b;
    return ('0' + v.toString(16)).slice(-2);
  }).join('');
}

function hashPassword_(password, salt) {
  return 'sha256$' + salt + '$' + sha256Hex_(salt + ':' + String(password));
}

function verifyPasswordHash_(password, storedHash) {
  if (!storedHash) return false;
  var parts = String(storedHash).split('$');
  if (parts.length !== 3 || parts[0] !== 'sha256') return false;
  return hashPassword_(password, parts[1]) === storedHash;
}

function ensureSuperAdminProps_() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SUPER_ADMIN_ID') || !props.getProperty('SUPER_ADMIN_HASH')) {
    var salt = 'SADM_ROOT_2026';
    props.setProperties({
      SUPER_ADMIN_ID: 'jatinkhatri119@gmail.com',
      SUPER_ADMIN_DISPLAY_ID: 'Jatinkhatri119@gmail.com',
      SUPER_ADMIN_NAME: 'Jatin Khatri (Super Admin)',
      SUPER_ADMIN_SALT: salt,
      SUPER_ADMIN_HASH: hashPassword_('Komal@1201', salt)
    });
  }
  if (!props.getProperty('AUTH_TOKEN_SECRET')) {
    props.setProperty('AUTH_TOKEN_SECRET', Utilities.getUuid() + '_' + Date.now());
  }
}

function getAuthTokenSecret_() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('AUTH_TOKEN_SECRET');
  if (!secret) {
    secret = Utilities.getUuid() + '_' + Date.now();
    props.setProperty('AUTH_TOKEN_SECRET', secret);
  }
  return secret;
}

function issueSessionToken_(userId, role) {
  var payload = {
    id: String(userId || '').trim().toLowerCase(),
    role: String(role || ''),
    iat: Date.now()
  };
  var b64 = Utilities.base64EncodeWebSafe(JSON.stringify(payload));
  var sig = sha256Hex_(getAuthTokenSecret_() + ':' + b64);
  return b64 + '.' + sig;
}

function verifySessionToken_(body) {
  var token = String((body && body.authToken) || '').trim();
  if (!token) return 'Unauthorized.';
  var parts = token.split('.');
  if (parts.length !== 2) return 'Unauthorized.';
  var b64 = parts[0];
  var sig = parts[1];
  var expectedSig = sha256Hex_(getAuthTokenSecret_() + ':' + b64);
  if (sig !== expectedSig) return 'Unauthorized.';
  try {
    var jsonStr = Utilities.newBlob(Utilities.base64DecodeWebSafe(b64)).getDataAsString();
    var payload = JSON.parse(jsonStr);
    var tokenId = String((payload && payload.id) || '').trim().toLowerCase();
    if (!tokenId) return 'Unauthorized.';
    var claimedId = String((body && (body.actorId || body.empId)) || '').trim().toLowerCase();
    if (!claimedId || claimedId !== tokenId) return 'Unauthorized.';
    var actor = resolveActor_(tokenId);
    if (!actor) return 'Unauthorized.';
    return null;
  } catch (e) {
    return 'Unauthorized.';
  }
}

function ensureInitialized_() {
  ensureSuperAdminProps_();
  var ss = getSs_();

  var uSheet = ss.getSheetByName('Users');
  if (!uSheet) {
    uSheet = ss.insertSheet('Users');
    uSheet.appendRow(['id', 'displayId', 'salt', 'passwordHash', 'name', 'role', 'department', 'monthlySalary', 'joinDate', 'shiftStart', 'shiftEnd', 'weekOffDay', 'empCode']);
  } else {
    ensureUsersShiftColumns_(uSheet);
    ensureUsersEmpCodes_(uSheet);
  }

  var attShInit = ss.getSheetByName('Attendance');
  if (!attShInit) {
    attShInit = ss.insertSheet('Attendance');
    attShInit.appendRow([
      'id', 'empId', 'date', 'checkIn', 'checkOut', 'status', 'offUnits',
      'lat', 'lng', 'accuracy', 'distanceMeters', 'insidePolygon', 'antiSpoofStatus', 'antiSpoofNotes', 'timestamp',
      'manualOverrideStatus', 'overrideReason', 'overriddenBy', 'overriddenAt', 'workedOnWeekOff', 'compOffEarned', 'shiftCode'
    ]);
  } else {
    ensureAttendanceOverrideColumns_(attShInit);
  }

  if (!ss.getSheetByName('AuditLogs')) {
    ss.insertSheet('AuditLogs').appendRow([
      'id', 'empId', 'date', 'actionType', 'lat', 'lng', 'accuracy',
      'distanceMeters', 'insidePolygon', 'antiSpoofStatus', 'reasons', 'timestamp'
    ]);
  }

  var lSheet = ss.getSheetByName('Leaves');
  if (!lSheet) {
    ss.insertSheet('Leaves').appendRow([
      'id', 'empId', 'type', 'days', 'startDate', 'endDate', 'year', 'month',
      'reason', 'status', 'reviewedBy', 'createdAt', 'requestKind'
    ]);
  } else {
    ensureLeavesRequestKindColumn_(lSheet);
  }

  if (!ss.getSheetByName('AttendanceRequests')) {
    ss.insertSheet('AttendanceRequests').appendRow([
      'id', 'empId', 'reqType', 'date', 'checkIn', 'checkOut', 'desiredStatus',
      'reason', 'status', 'reviewedBy', 'createdAt'
    ]);
  }

  if (!ss.getSheetByName('VisibilityControls')) {
    var vSheet = ss.insertSheet('VisibilityControls');
    vSheet.appendRow(['roleKey', 'permKey', 'enabled', 'locked']);
    Object.keys(DEFAULT_VISIBILITY).forEach(function(roleKey) {
      Object.keys(DEFAULT_VISIBILITY[roleKey]).forEach(function(permKey) {
        var locked = Boolean(DEFAULT_LOCKS[roleKey] && DEFAULT_LOCKS[roleKey][permKey]);
        vSheet.appendRow([roleKey, permKey, DEFAULT_VISIBILITY[roleKey][permKey], locked]);
      });
    });
  }

  if (!ss.getSheetByName('Settings')) {
    var sSheet = ss.insertSheet('Settings');
    sSheet.appendRow(['key', 'value']);
    sSheet.appendRow(['officeName', 'डर्मा रीडिफाइंड बाय डॉ संपूर्ण (Derma Redefined by Dr. Sampoorna)']);
    sSheet.appendRow(['officeAddress', 'A64/ G II, Ramprastha Colony, Block A, Surya Nagar, Ghaziabad, Uttar Pradesh 201011 (Ramprastha Rd / Maharana Pratap Marg)']);
    sSheet.appendRow(['officeLat', String(CLINIC_CONFIG.officeLat)]);
    sSheet.appendRow(['officeLng', String(CLINIC_CONFIG.officeLng)]);
    sSheet.appendRow(['allowedRadiusMeters', String(CLINIC_CONFIG.radiusMeters)]);
    sSheet.appendRow(['maxAccuracyMeters', String(CLINIC_CONFIG.maxAccuracyMeters)]);
    sSheet.appendRow(['maxTravelSpeedKmh', '120']);
    sSheet.appendRow(['maxTimestampAgeMs', String(CLINIC_CONFIG.maxTimestampAgeMs)]);
    sSheet.appendRow(['gracePeriodMinutes', '15']);
    sSheet.appendRow(['holidays', getDefaultNationalHolidays_(new Date().getFullYear()).join(',')]);
    sSheet.appendRow(['holidayLabels', JSON.stringify(getDefaultHolidayLabelsMap_(new Date().getFullYear()))]);
    sSheet.appendRow(['polygonPoints', JSON.stringify(DEFAULT_POLYGON)]);
  } else {
    var existingSettings = ss.getSheetByName('Settings');
    var sVals = existingSettings.getDataRange().getValues();
    for (var si = 1; si < sVals.length; si++) {
      if (sVals[si][0] === 'allowedRadiusMeters' && Number(sVals[si][1]) === 60) {
        existingSettings.getRange(si + 1, 2).setValue(String(CLINIC_CONFIG.radiusMeters));
      }
      if (sVals[si][0] === 'polygonPoints' && String(sVals[si][1]).indexOf('28.65878') !== -1) {
        existingSettings.getRange(si + 1, 2).setValue(JSON.stringify(DEFAULT_POLYGON));
      }
    }
  }
}

var DEFAULT_NATIONAL_HOLIDAY_SPECS_ = [
  { mmdd: '01-01', name: "New Year's Day" },
  { mmdd: '01-26', name: 'Republic Day' },
  { mmdd: '08-15', name: 'Independence Day' },
  { mmdd: '10-02', name: 'Gandhi Jayanti' },
  { mmdd: '12-25', name: 'Christmas Day' }
];

function getDefaultNationalHolidays_(year) {
  var y = Number(year || new Date().getFullYear());
  return DEFAULT_NATIONAL_HOLIDAY_SPECS_.map(function(h) { return y + '-' + h.mmdd; });
}

function getDefaultHolidayLabelsMap_(year) {
  var y = Number(year || new Date().getFullYear());
  var map = {};
  DEFAULT_NATIONAL_HOLIDAY_SPECS_.forEach(function(h) {
    map[y + '-' + h.mmdd] = h.name;
  });
  return map;
}

function ensureAttendanceOverrideColumns_(attSheet) {
  if (!attSheet || attSheet.getLastColumn() < 1) return;
  var headers = attSheet.getRange(1, 1, 1, attSheet.getLastColumn()).getValues()[0].map(function(h) {
    return String(h || '').trim();
  });
  ['manualOverrideStatus', 'overrideReason', 'overriddenBy', 'overriddenAt', 'workedOnWeekOff', 'compOffEarned', 'shiftCode'].forEach(function(colName) {
    if (headers.indexOf(colName) === -1) {
      attSheet.getRange(1, attSheet.getLastColumn() + 1).setValue(colName);
      headers.push(colName);
    }
  });
}

function buildMonthlyGraceMap_(emp, attRows, graceMinutes) {
  var byDate = {};
  var usedByMonth = {};
  if (!emp) return { byDate: byDate, usedByMonth: usedByMonth };
  var empLower = String(emp.id || '').trim().toLowerCase();
  var sMin = parseTimeMinutes_(emp.shiftStart || '09:30');
  var grace = Math.max(0, Number(graceMinutes !== undefined ? graceMinutes : 15));
  var items = (attRows || []).filter(function(a) {
    return String(a.empId || '').trim().toLowerCase() === empLower;
  }).map(function(a) {
    return { rec: a, ymd: normalizeYmd_(a.date) };
  }).filter(function(x) {
    return /^\d{4}-\d{2}-\d{2}$/.test(x.ymd);
  });
  items.sort(function(a, b) {
    return a.ymd < b.ymd ? -1 : (a.ymd > b.ymd ? 1 : 0);
  });
  items.forEach(function(item) {
    var rec = item.rec;
    var ymd = item.ymd;
    if (rec.manualOverrideStatus || rec.approvedTimingAdjustment || rec.status === 'LEAVE_OFF' || rec.status === 'WEEK_OFF') {
      return;
    }
    var inM = parseTimeMinutes_(rec.checkIn);
    if (inM === null || sMin === null) return;
    var rawLate = Math.max(0, inM - sMin);
    if (rawLate <= 0) return;
    var ym = ymd.slice(0, 7);
    var usedBefore = usedByMonth[ym] || 0;
    if (rawLate > grace) {
      byDate[ymd] = {
        graced: false,
        graceExhausted: false,
        exceedGrace: true,
        triggersHalfDay: true,
        rawLateMinutes: rawLate,
        graceNumber: 0
      };
    } else if (usedBefore < 3) {
      usedByMonth[ym] = usedBefore + 1;
      byDate[ymd] = {
        graced: true,
        graceExhausted: false,
        exceedGrace: false,
        triggersHalfDay: false,
        rawLateMinutes: rawLate,
        graceNumber: usedBefore + 1
      };
    } else {
      byDate[ymd] = {
        graced: false,
        graceExhausted: true,
        exceedGrace: false,
        triggersHalfDay: true,
        rawLateMinutes: rawLate,
        graceNumber: usedBefore + 1
      };
    }
  });
  return { byDate: byDate, usedByMonth: usedByMonth };
}

function ensureUsersShiftColumns_(uSheet) {
  if (!uSheet || uSheet.getLastColumn() < 1) return;
  var headers = uSheet.getRange(1, 1, 1, uSheet.getLastColumn()).getValues()[0].map(function(h) {
    return String(h || '').trim();
  });
  ['shiftStart', 'shiftEnd', 'weekOffDay', 'empCode', 'dob', 'anniversaryDate', 'phone', 'email'].forEach(function(colName) {
    if (headers.indexOf(colName) === -1) {
      uSheet.getRange(1, uSheet.getLastColumn() + 1).setValue(colName);
      headers.push(colName);
    }
  });
}

function formatEmpCode_(num) {
  var n = Math.max(1, Math.floor(Number(num) || 1));
  var s = String(n);
  while (s.length < 3) s = '0' + s;
  return 'EMP' + s;
}

function ensureUsersEmpCodes_(uSheet) {
  if (!uSheet || uSheet.getLastRow() < 2) return;
  var range = uSheet.getDataRange();
  var values = range.getValues();
  var headers = values[0].map(function(h) { return String(h || '').trim(); });
  var codeCol = headers.indexOf('empCode');
  if (codeCol === -1) return;

  var used = {};
  var maxNum = 0;
  for (var i = 1; i < values.length; i++) {
    var existing = String(values[i][codeCol] || '').trim().toUpperCase();
    if (existing) {
      used[existing] = true;
      var m = existing.match(/^EMP(\d+)$/);
      if (m && Number(m[1]) > maxNum) maxNum = Number(m[1]);
    }
  }

  for (var r = 1; r < values.length; r++) {
    var uid = String(values[r][0] || values[r][1] || '').trim();
    if (!uid) continue;
    var cur = String(values[r][codeCol] || '').trim().toUpperCase();
    if (!cur) {
      maxNum += 1;
      while (used[formatEmpCode_(maxNum)]) maxNum += 1;
      var nextCode = formatEmpCode_(maxNum);
      used[nextCode] = true;
      uSheet.getRange(r + 1, codeCol + 1).setValue(nextCode);
    }
  }
}

function generateNextEmpCode_(uSheet) {
  var existingRows = sheetToObjects_('Users');
  var used = {};
  var maxNum = 0;
  existingRows.forEach(function(u) {
    var code = String(u.empCode || '').trim().toUpperCase();
    if (!code) return;
    used[code] = true;
    var m = code.match(/^EMP(\d+)$/);
    if (m && Number(m[1]) > maxNum) maxNum = Number(m[1]);
  });
  var nextNum = maxNum + 1;
  while (used[formatEmpCode_(nextNum)]) nextNum += 1;
  return formatEmpCode_(nextNum);
}

function ensureLeavesRequestKindColumn_(lSheet) {
  if (!lSheet || lSheet.getLastColumn() < 1) return;
  var headers = lSheet.getRange(1, 1, 1, lSheet.getLastColumn()).getValues()[0];
  if (headers.indexOf('requestKind') === -1) {
    lSheet.getRange(1, lSheet.getLastColumn() + 1).setValue('requestKind');
  }
}

function formatCellByHeader_(header, val) {
  if (val instanceof Date) {
    var tz = Session.getScriptTimeZone();
    if (header === 'checkIn' || header === 'checkOut' || header === 'shiftStart' || header === 'shiftEnd') {
      return Utilities.formatDate(val, tz, 'HH:mm');
    }
    return Utilities.formatDate(val, tz, 'yyyy-MM-dd');
  }
  return val;
}

function sheetToObjects_(sheetName) {
  var sheet = getSs_().getSheetByName(sheetName);
  if (!sheet) return [];
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  var headers = values[0].map(function(h) { return String(h || '').trim(); });
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var obj = {};
    var hasAnyValue = false;
    for (var c = 0; c < headers.length; c++) {
      if (!headers[c]) continue;
      var cellVal = formatCellByHeader_(headers[c], values[i][c]);
      if (cellVal !== '' && cellVal !== null && cellVal !== undefined) hasAnyValue = true;
      obj[headers[c]] = cellVal;
    }
    if (hasAnyValue) rows.push(obj);
  }
  return rows;
}

function findUserById_(userId) {
  var norm = String(userId || '').trim().toLowerCase();
  if (!norm) return null;
  var all = sheetToObjects_('Users');
  for (var i = 0; i < all.length; i++) {
    if (String(all[i].id).trim().toLowerCase() === norm) return all[i];
  }
  return null;
}

function isSuperAdminActor_(actorId) {
  var norm = String(actorId || '').trim().toLowerCase();
  var props = PropertiesService.getScriptProperties();
  return norm && norm === String(props.getProperty('SUPER_ADMIN_ID') || '').trim().toLowerCase();
}

function resolveActor_(actorId) {
  if (isSuperAdminActor_(actorId)) {
    var props = PropertiesService.getScriptProperties();
    return {
      id: props.getProperty('SUPER_ADMIN_ID'),
      displayId: props.getProperty('SUPER_ADMIN_DISPLAY_ID'),
      name: props.getProperty('SUPER_ADMIN_NAME'),
      role: 'Super Admin'
    };
  }
  return findUserById_(actorId);
}

function normalizeEmail_(raw) {
  var s = String(raw || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : '';
}

function normalizeIndianPhone_(raw) {
  var digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 11 && digits.charAt(0) === '0') digits = digits.slice(1);
  if (digits.length === 10) return '91' + digits;
  if (digits.length === 12 && digits.indexOf('91') === 0) return digits;
  return digits;
}

function sanitizeUser_(u) {
  var rawId = String(u.id || u.displayId || '').trim();
  var normId = rawId.toLowerCase();
  var rawPhone = u.phone || u.whatsapp || u.whatsapp_number || u.contact_whatsapp || u.contact || u.mobile || '';
  return {
    id: normId,
    displayId: String(u.displayId || rawId).trim(),
    empCode: String(u.empCode || '').trim().toUpperCase(),
    name: String(u.name || '').trim(),
    email: normalizeEmail_(u.email || ''),
    phone: normalizeIndianPhone_(rawPhone),
    role: String(u.role || 'Staff').trim(),
    department: String(u.department || 'General').trim(),
    monthlySalary: Number(u.monthlySalary || 0),
    shiftStart: String(u.shiftStart || '09:30').trim() || '09:30',
    shiftEnd: String(u.shiftEnd || '18:30').trim() || '18:30',
    weekOffDay: String(u.weekOffDay || 'None').trim() || 'None',
    joinDate: String(u.joinDate || '').trim(),
    dob: normalizeYmd_(u.dob || ''),
    anniversaryDate: normalizeYmd_(u.anniversaryDate || '')
  };
}

function handleStandardLogin_(body) {
  var normId = String(body.id || '').trim().toLowerCase();
  var exactPw = String(body.password || '');
  var user = findUserById_(normId);
  if (!user || NORMAL_LOGIN_ROLES.indexOf(user.role) === -1 || !verifyPasswordHash_(exactPw, user.passwordHash)) {
    return { ok: false, error: 'Invalid ID or password.' };
  }
  var vis = getVisibilityAndLocks_();
  var safeUser = sanitizeUser_(user);
  return {
    ok: true,
    user: safeUser,
    authToken: issueSessionToken_(safeUser.id, safeUser.role),
    visibility: vis.visibility,
    visibilityLocks: vis.locks
  };
}

function handleAdminLogin_(body) {
  var normId = String(body.id || '').trim().toLowerCase();
  var exactPw = String(body.password || '');
  var props = PropertiesService.getScriptProperties();
  var storedId = String(props.getProperty('SUPER_ADMIN_ID') || '').trim().toLowerCase();
  var storedHash = props.getProperty('SUPER_ADMIN_HASH');
  var vis = getVisibilityAndLocks_();

  if (normId && normId === storedId && verifyPasswordHash_(exactPw, storedHash)) {
    return {
      ok: true,
      user: {
        id: storedId,
        displayId: props.getProperty('SUPER_ADMIN_DISPLAY_ID'),
        name: props.getProperty('SUPER_ADMIN_NAME'),
        role: 'Super Admin'
      },
      authToken: issueSessionToken_(storedId, 'Super Admin'),
      visibility: vis.visibility,
      visibilityLocks: vis.locks
    };
  }

  var user = findUserById_(normId);
  if (!user || !verifyPasswordHash_(exactPw, user.passwordHash)) {
    return { ok: false, error: 'Invalid Admin credentials.' };
  }
  if (user.role === 'Staff') {
    return { ok: false, error: 'Staff accounts cannot use Admin Login. Please use normal Login.' };
  }
  var safeUser = sanitizeUser_(user);
  return {
    ok: true,
    user: safeUser,
    authToken: issueSessionToken_(safeUser.id, safeUser.role),
    visibility: vis.visibility,
    visibilityLocks: vis.locks
  };
}

function getVisibilityAndLocks_() {
  var visibility = JSON.parse(JSON.stringify(DEFAULT_VISIBILITY));
  var locks = {};
  Object.keys(DEFAULT_VISIBILITY).forEach(function(rk) {
    locks[rk] = {};
    Object.keys(DEFAULT_VISIBILITY[rk]).forEach(function(pk) {
      locks[rk][pk] = Boolean(DEFAULT_LOCKS[rk] && DEFAULT_LOCKS[rk][pk]);
    });
  });

  var rows = sheetToObjects_('VisibilityControls');
  rows.forEach(function(r) {
    if (visibility[r.roleKey] && (r.permKey in visibility[r.roleKey])) {
      visibility[r.roleKey][r.permKey] = (r.enabled === true || String(r.enabled).toLowerCase() === 'true');
      locks[r.roleKey][r.permKey] = (r.locked === true || String(r.locked).toLowerCase() === 'true');
    }
  });
  return { visibility: visibility, locks: locks };
}

function hasRolePermission_(role, permKey) {
  if (role === 'Super Admin') return true;
  var roleKey = ROLE_TO_VIS_KEY[role];
  if (!roleKey) return false;
  var vis = getVisibilityAndLocks_();
  return Boolean(vis.visibility[roleKey] && vis.visibility[roleKey][permKey]);
}

function handleUpdateVisibilityConfig_(body) {
  var actor = resolveActor_(body.actorId);
  if (!actor) return { ok: false, error: 'Not authenticated.' };

  var vis = getVisibilityAndLocks_();
  var isSuper = actor.role === 'Super Admin';
  var isOwnerAllowed = actor.role === 'Owner' &&
    hasRolePermission_('Owner', 'canManageUnlockedVisibility') &&
    body.roleKey !== 'owner' &&
    !(vis.locks[body.roleKey] && vis.locks[body.roleKey][body.permKey]);

  if (!isSuper && !isOwnerAllowed) {
    return { ok: false, error: 'Toggle locked or unauthorized.' };
  }

  var sheet = getSs_().getSheetByName('VisibilityControls');
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] === body.roleKey && values[i][1] === body.permKey) {
      sheet.getRange(i + 1, 3).setValue(Boolean(body.enabled));
      if (isSuper) {
        sheet.getRange(i + 1, 4).setValue(!Boolean(body.enabled));
      }
      break;
    }
  }
  var updated = getVisibilityAndLocks_();
  return { ok: true, visibility: updated.visibility, visibilityLocks: updated.locks };
}

function handleUpdateVisibilityLock_(body) {
  if (!isSuperAdminActor_(body.actorId)) {
    return { ok: false, error: 'Only Super Admin can lock/unlock toggles.' };
  }
  var sheet = getSs_().getSheetByName('VisibilityControls');
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] === body.roleKey && values[i][1] === body.permKey) {
      sheet.getRange(i + 1, 4).setValue(Boolean(body.locked));
      break;
    }
  }
  var updated = getVisibilityAndLocks_();
  return { ok: true, visibility: updated.visibility, visibilityLocks: updated.locks };
}

function normalizeYmd_(val) {
  if (!val) return '';
  var formatted = formatCellByHeader_('date', val);
  var s = String(formatted || '').trim();
  var m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) {
    return m[1] + '-' + ('0' + Number(m[2])).slice(-2) + '-' + ('0' + Number(m[3])).slice(-2);
  }
  return s.slice(0, 10);
}

function parseHolidays_(val) {
  var list = Array.isArray(val) ? val : String(val || '').split(/[\s,;]+/);
  var out = [];
  list.forEach(function(item) {
    var ymd = normalizeYmd_(item);
    if (/^\d{4}-\d{2}-\d{2}$/.test(ymd) && out.indexOf(ymd) === -1) {
      out.push(ymd);
    }
  });
  return out.sort();
}

function isHolidayDate_(dateStr, holidays) {
  var ymd = normalizeYmd_(dateStr);
  return parseHolidays_(holidays).indexOf(ymd) !== -1;
}

function isScheduledWeekOffDate_(emp, dateStr) {
  var woDay = String((emp && emp.weekOffDay) || 'None').trim();
  if (!woDay || woDay === 'None') return false;
  var ymd = normalizeYmd_(dateStr);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  var joinYmd = normalizeYmd_(emp && emp.joinDate);
  if (/^\d{4}-\d{2}-\d{2}$/.test(joinYmd) && ymd < joinYmd) return false;
  var parts = ymd.split('-');
  var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  var names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return names[d.getDay()] === woDay;
}

function getSettingsMap_() {
  var rows = sheetToObjects_('Settings');
  var map = {};
  rows.forEach(function(r) { map[r.key] = r.value; });
  var poly = DEFAULT_POLYGON;
  try {
    if (map.polygonPoints) poly = JSON.parse(map.polygonPoints);
  } catch (e) {}
  var graceVal = Number(map.gracePeriodMinutes);
  var defaultY = new Date().getFullYear();
  var holidayLabels = getDefaultHolidayLabelsMap_(defaultY);
  try {
    if (map.holidayLabels) {
      var parsedLabels = JSON.parse(map.holidayLabels);
      if (parsedLabels && typeof parsedLabels === 'object') {
        Object.keys(parsedLabels).forEach(function(k) { holidayLabels[k] = parsedLabels[k]; });
      }
    }
  } catch (e) {}
  var hasHolidaysKey = Object.prototype.hasOwnProperty.call(map, 'holidays');
  var holidaysList = hasHolidaysKey ? parseHolidays_(map.holidays) : getDefaultNationalHolidays_(defaultY);
  return {
    officeName: String(map.officeName || 'Derma Redefined by Dr. Sampoorna'),
    officeAddress: String(map.officeAddress || ''),
    officeLat: Number(map.officeLat || 28.6585),
    officeLng: Number(map.officeLng || 77.3235),
    allowedRadiusMeters: Number(map.allowedRadiusMeters || CLINIC_CONFIG.radiusMeters),
    maxAccuracyMeters: Number(map.maxAccuracyMeters || 100),
    maxTravelSpeedKmh: Number(map.maxTravelSpeedKmh || 120),
    maxTimestampAgeMs: Number(map.maxTimestampAgeMs || 120000),
    gracePeriodMinutes: isFinite(graceVal) && map.gracePeriodMinutes !== '' && map.gracePeriodMinutes !== undefined ? graceVal : 15,
    holidays: holidaysList,
    holidayLabels: holidayLabels,
    polygonPoints: poly
  };
}

function haversineMeters_(lat1, lng1, lat2, lng2) {
  var toRad = function(deg) { return (deg * Math.PI) / 180; };
  var R = 6371000;
  var dLat = toRad(lat2 - lat1);
  var dLng = toRad(lng2 - lng1);
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isPointInPolygon_(lat, lng, poly) {
  if (!poly || poly.length < 3) return null;
  var inside = false;
  for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    var xi = Number(poly[i][0]), yi = Number(poly[i][1]);
    var xj = Number(poly[j][0]), yj = Number(poly[j][1]);
    var intersect = ((yi > lng) !== (yj > lng)) &&
      (lat < (xj - xi) * (lng - yi) / ((yj - yi) + 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

const EXEMPT_EMPLOYEES = new Set(['EMP015', 'SAMPOORNA@DERMAREDEFINED']);
const EXEMPT_ROLES = new Set(['OWNER', 'SUPER_ADMIN', 'SUPER ADMIN']);

function assertPunchAllowed(payload) {
  var empId = String((payload && (payload.empId || payload.empCode)) || '').trim().toUpperCase();
  var role = String((payload && payload.role) || '').trim().toUpperCase();
  if (EXEMPT_EMPLOYEES.has(empId) || EXEMPT_ROLES.has(role) || isSuperAdminActor_(empId)) {
    throw new Error('EXEMPT_NO_PUNCH_REQUIRED');
  }
}

function handlePunchAttendance_(body) {
  try {
    assertPunchAllowed(body || {});
  } catch (err) {
    if (String(err && err.message) === 'EXEMPT_NO_PUNCH_REQUIRED') {
      return {
        ok: false,
        exempt: true,
        error: 'Exempt (No Punch Required): Owner and Super Admin accounts do not punch attendance.'
      };
    }
    throw err;
  }
  var actor = resolveActor_(body.empId);
  if (!actor) return { ok: false, error: 'User not found.' };
  try {
    assertPunchAllowed({ empId: actor.empCode || actor.id, role: actor.role });
  } catch (err) {
    if (String(err && err.message) === 'EXEMPT_NO_PUNCH_REQUIRED') {
      return {
        ok: false,
        exempt: true,
        error: 'Exempt (No Punch Required): Owner and Super Admin accounts do not punch attendance.'
      };
    }
    throw err;
  }

  var empIdLower = String(actor.id).toLowerCase();
  var cfg = getSettingsMap_();
  var lat = Number(body.lat);
  var lng = Number(body.lng);
  var accuracy = Number(body.accuracy);
  var nowMs = Date.now();
  var ts = Number(body.timestamp || nowMs);
  var actionType = body.actionType === 'CHECK_OUT' ? 'CHECK_OUT' : 'CHECK_IN';
  var reasons = [];

  if (!isFinite(lat) || !isFinite(lng)) reasons.push('Invalid GPS coordinates');
  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) reasons.push('Null-island coordinates detected');
  if (lat % 1 === 0 && lng % 1 === 0) reasons.push('Synthetic integer coordinates suspected');
  if (!isFinite(accuracy) || accuracy <= 0) reasons.push('Mock GPS suspected (accuracy <= 0m)');
  else if (accuracy > cfg.maxAccuracyMeters) reasons.push('GPS accuracy too coarse');
  if ((nowMs - ts) > cfg.maxTimestampAgeMs) reasons.push('Stale GPS fix');

  var dist = Math.round(haversineMeters_(lat, lng, cfg.officeLat, cfg.officeLng));
  var insidePoly = isPointInPolygon_(lat, lng, cfg.polygonPoints);
  if (insidePoly === false) reasons.push('Outside marked clinic polygon boundary');
  if (dist > cfg.allowedRadiusMeters) reasons.push('Outside tight radius (' + dist + 'm > ' + cfg.allowedRadiusMeters + 'm)');

  var prevLogs = sheetToObjects_('AuditLogs').filter(function(a) {
    return String(a.empId).toLowerCase() === empIdLower && a.antiSpoofStatus === 'VERIFIED' && a.timestamp;
  });
  if (prevLogs.length > 0) {
    prevLogs.sort(function(a, b) { return Number(b.timestamp) - Number(a.timestamp); });
    var last = prevLogs[0];
    var dtHours = Math.abs(ts - Number(last.timestamp)) / 3600000;
    var jump = haversineMeters_(lat, lng, Number(last.lat), Number(last.lng));
    if (dtHours > 0 && dtHours < 6 && (jump / 1000) / dtHours > cfg.maxTravelSpeedKmh && jump > 500) {
      reasons.push('Impossible travel velocity detected');
    }
  }

  var dateObj = new Date(nowMs);
  var dateStr = Utilities.formatDate(dateObj, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var timeStr = Utilities.formatDate(dateObj, Session.getScriptTimeZone(), 'HH:mm');

  var auditSheet = getSs_().getSheetByName('AuditLogs');
  var allowed = reasons.length === 0;
  auditSheet.appendRow([
    'AUD-' + empIdLower + '-' + nowMs, empIdLower, dateStr, actionType,
    lat, lng, accuracy, dist, Boolean(insidePoly),
    allowed ? 'VERIFIED' : 'BLOCKED',
    allowed ? 'Approved inside marked clinic boundary' : reasons.join('; '),
    nowMs
  ]);

  var attSheet = getSs_().getSheetByName('Attendance');
  var attValues = attSheet.getDataRange().getValues();
  var existingRowIdx = -1;
  var existingStatus = null;
  for (var i = 1; i < attValues.length; i++) {
    var rowDateStr = formatCellByHeader_('date', attValues[i][2]);
    if (String(attValues[i][1]).toLowerCase() === empIdLower && String(rowDateStr) === dateStr) {
      existingRowIdx = i + 1;
      existingStatus = attValues[i][5];
      break;
    }
  }

  if (!allowed) {
    if (existingRowIdx === -1) {
      attSheet.appendRow([
        'ATT-' + empIdLower + '-' + nowMs, empIdLower, dateStr, '', '', 'LEAVE_OFF', 1,
        '', '', '', dist, Boolean(insidePoly), 'BLOCKED', 'Auto-marked Leave / Off: ' + reasons.join('; '), nowMs
      ]);
    }
    return { ok: false, error: reasons.join(' | '), distanceMeters: dist };
  }

  if (actionType === 'CHECK_OUT') {
    if (existingRowIdx === -1 || existingStatus === 'LEAVE_OFF') {
      return { ok: false, error: 'Cannot check out before a valid check-in inside marked zone.' };
    }
    attSheet.getRange(existingRowIdx, 5).setValue(timeStr);
    return { ok: true, distanceMeters: dist, date: dateStr, checkOut: timeStr };
  }

  if (existingRowIdx !== -1 && (existingStatus === 'PRESENT' || existingStatus === 'HALF_DAY')) {
    return { ok: false, error: 'Already checked in today.' };
  }

  var shiftStartMin = parseTimeMinutes_(actor.shiftStart || '09:30');
  var inMin = parseTimeMinutes_(timeStr);
  var graceMinutes = Number(cfg.gracePeriodMinutes !== undefined ? cfg.gracePeriodMinutes : 15);
  var rawLate = (inMin !== null && shiftStartMin !== null) ? Math.max(0, inMin - shiftStartMin) : 0;
  var monthPrefix = dateStr.slice(0, 7);
  var priorMonthAtt = sheetToObjects_('Attendance').filter(function(a) {
    var aDate = normalizeYmd_(a.date);
    return String(a.empId).toLowerCase() === empIdLower && aDate.indexOf(monthPrefix) === 0 && aDate !== dateStr;
  });
  var graceUsedBefore = buildMonthlyGraceMap_(actor, priorMonthAtt, graceMinutes).usedByMonth[monthPrefix] || 0;
  var exceedGrace = rawLate > graceMinutes;
  var withinGraceLate = rawLate > 0 && rawLate <= graceMinutes;
  var graceExhausted = withinGraceLate && graceUsedBefore >= 3;
  var triggersHalfDay = exceedGrace || graceExhausted;
  var evalStatus = triggersHalfDay ? 'HALF_DAY' : 'PRESENT';
  var evalOffUnits = evalStatus === 'HALF_DAY' ? 0.5 : 0;
  var isLate = exceedGrace || graceExhausted;
  var lateMinutes = isLate ? rawLate : 0;
  var workedOnWeekOff = isScheduledWeekOffDate_(actor, dateStr) || isHolidayDate_(dateStr, cfg.holidays);
  var compOffEarned = workedOnWeekOff ? (evalStatus === 'HALF_DAY' ? 0.5 : 1) : 0;
  var noteParts = ['Approved inside marked clinic boundary'];
  if (workedOnWeekOff) noteParts.push('WO/Holiday +' + compOffEarned + ' Comp-Off');
  if (withinGraceLate && !graceExhausted) {
    noteParts.push('Grace ' + (graceUsedBefore + 1) + '/3 (' + rawLate + 'm)');
  } else if (exceedGrace) {
    noteParts.push('Late ' + rawLate + 'm (> ' + graceMinutes + 'm) -> Half Day (HD)');
  } else if (graceExhausted) {
    noteParts.push('Grace exhausted (3/3 used, ' + rawLate + 'm late) -> Half Day (HD)');
  }

  if (existingRowIdx !== -1 && existingStatus === 'LEAVE_OFF') {
    attSheet.getRange(existingRowIdx, 4, 1, 12).setValues([[
      timeStr, '', evalStatus, evalOffUnits, lat, lng, Math.round(accuracy), dist, Boolean(insidePoly), 'VERIFIED',
      'Upgraded from Leave/Off after valid inside-zone punch' + (workedOnWeekOff ? ' • WO/Holiday +' + compOffEarned + ' Comp-Off' : '') + (isLate ? ' • Late ' + lateMinutes + 'm' : ''), nowMs
    ]]);
  } else {
    attSheet.appendRow([
      'ATT-' + empIdLower + '-' + nowMs, empIdLower, dateStr, timeStr, '', evalStatus, evalOffUnits,
      lat, lng, Math.round(accuracy), dist, Boolean(insidePoly), 'VERIFIED', noteParts.join(' • '), nowMs
    ]);
  }
  return {
    ok: true,
    distanceMeters: dist,
    date: dateStr,
    checkIn: timeStr,
    status: evalStatus,
    isLate: isLate,
    lateMinutes: lateMinutes,
    workedOnWeekOff: workedOnWeekOff,
    compOffEarned: compOffEarned
  };
}

function calcCompOffBalance_(emp, attendance, leaves, year, holidays) {
  var empIdLower = String(emp.id).toLowerCase();
  var earned = 0;
  (attendance || []).forEach(function(a) {
    if (String(a.empId).toLowerCase() !== empIdLower) return;
    if (a.status !== 'PRESENT' && a.status !== 'HALF_DAY') return;
    var ymd = normalizeYmd_(a.date);
    if (ymd.indexOf(String(year) + '-') !== 0) return;
    var explicitNoCo = (
      String(a.manualOverrideStatus || '') === 'PRESENT' &&
      a.workedOnWeekOff !== true &&
      String(a.workedOnWeekOff || '').toUpperCase() !== 'TRUE' &&
      Number(a.compOffEarned || 0) <= 0
    );
    var isWoHol = !explicitNoCo && (
      a.workedOnWeekOff === true ||
      String(a.workedOnWeekOff || '').toUpperCase() === 'TRUE' ||
      Number(a.compOffEarned || 0) > 0 ||
      isScheduledWeekOffDate_(emp, ymd) ||
      isHolidayDate_(ymd, holidays)
    );
    if (isWoHol) {
      earned += (Number(a.compOffEarned || 0) > 0 ? Number(a.compOffEarned) : (a.status === 'HALF_DAY' ? 0.5 : 1));
    }
  });
  var used = (leaves || []).filter(function(l) {
    return String(l.empId).toLowerCase() === empIdLower && l.status === 'APPROVED' && Number(l.year) === year && l.type === 'CO';
  }).reduce(function(s, l) { return s + Number(l.days || 0); }, 0);
  return {
    earnedCompOff: Math.round(earned * 100) / 100,
    usedCompOff: Math.round(used * 100) / 100,
    remainingCompOff: Math.max(0, Math.round((earned - used) * 100) / 100)
  };
}

function calcLeaveBalance_(emp, leaves, year, upToMonth, attendance, holidays) {
  var empIdLower = String(emp.id).toLowerCase();
  var empLeaves = leaves.filter(function(l) {
    return String(l.empId).toLowerCase() === empIdLower && l.status === 'APPROVED' && Number(l.year) === year;
  });
  var accruedEL = upToMonth * LEAVE_POLICY.EL_PER_MONTH;
  var usedEL = empLeaves.filter(function(l) { return l.type === 'EL'; })
    .reduce(function(s, l) { return s + Number(l.days || 0); }, 0);
  var usedSL = empLeaves.filter(function(l) { return l.type === 'SL'; })
    .reduce(function(s, l) { return s + Number(l.days || 0); }, 0);
  var co = calcCompOffBalance_(emp, attendance || [], leaves, year, holidays || []);

  return {
    accruedEL: accruedEL,
    usedEL: usedEL,
    remainingEL: Math.max(0, accruedEL - usedEL),
    slQuota: LEAVE_POLICY.SL_PER_YEAR,
    usedSL: usedSL,
    remainingSL: Math.max(0, LEAVE_POLICY.SL_PER_YEAR - usedSL),
    earnedCompOff: co.earnedCompOff,
    usedCompOff: co.usedCompOff,
    remainingCompOff: co.remainingCompOff
  };
}

function findDuplicateOrConflictingLeave_(empIdLower, startDate, endDate, durationMode) {
  var leaves = sheetToObjects_('Leaves');
  for (var i = 0; i < leaves.length; i++) {
    var lv = leaves[i];
    if (String(lv.empId).toLowerCase() !== empIdLower) continue;
    if (lv.status !== 'PENDING' && lv.status !== 'APPROVED') continue;
    var lvStart = normalizeYmd_(lv.startDate);
    var lvEnd = normalizeYmd_(lv.endDate || lv.startDate);
    if (lvStart && lvEnd && startDate <= lvEnd && endDate >= lvStart) {
      if (lv.status === 'PENDING') {
        return 'Duplicate blocked: You already have a PENDING ' + lv.type + ' leave request for overlapping date(s) (' + lvStart + ' to ' + lvEnd + ').';
      }
      return 'Conflict blocked: You already have an APPROVED ' + lv.type + ' leave for overlapping date(s) (' + lvStart + ' to ' + lvEnd + ').';
    }
  }
  var reqs = sheetToObjects_('AttendanceRequests');
  for (var j = 0; j < reqs.length; j++) {
    var rq = reqs[j];
    if (String(rq.empId).toLowerCase() !== empIdLower || rq.status !== 'PENDING') continue;
    var rDate = normalizeYmd_(rq.date);
    if (rDate >= startDate && rDate <= endDate) {
      return 'Conflict blocked: You already have a PENDING ' + rq.reqType + ' request on ' + rDate + '.';
    }
  }
  var att = sheetToObjects_('Attendance');
  for (var k = 0; k < att.length; k++) {
    var a = att[k];
    if (String(a.empId).toLowerCase() !== empIdLower) continue;
    var aDate = normalizeYmd_(a.date);
    if (aDate < startDate || aDate > endDate) continue;
    if (a.status === 'PRESENT' || (a.status === 'HALF_DAY' && durationMode === 'FULL')) {
      return 'Conflict blocked: Attendance is already marked ' + a.status + ' on ' + aDate + '.';
    }
  }
  return null;
}

function findDuplicateOrConflictingAttendanceRequest_(empIdLower, dateStr, reqType) {
  var reqs = sheetToObjects_('AttendanceRequests');
  for (var i = 0; i < reqs.length; i++) {
    var r = reqs[i];
    if (String(r.empId).toLowerCase() === empIdLower && r.status === 'PENDING' && normalizeYmd_(r.date) === dateStr) {
      return 'Duplicate blocked: A PENDING ' + r.reqType + ' request already exists for ' + dateStr + '.';
    }
  }
  var leaves = sheetToObjects_('Leaves');
  for (var j = 0; j < leaves.length; j++) {
    var lv = leaves[j];
    if (String(lv.empId).toLowerCase() !== empIdLower) continue;
    if (lv.status !== 'PENDING' && lv.status !== 'APPROVED') continue;
    var lvStart = normalizeYmd_(lv.startDate);
    var lvEnd = normalizeYmd_(lv.endDate || lv.startDate);
    if (lvStart && lvEnd && dateStr >= lvStart && dateStr <= lvEnd) {
      return 'Conflict blocked: You already have a ' + lv.status + ' ' + lv.type + ' leave covering ' + dateStr + '.';
    }
  }
  var att = sheetToObjects_('Attendance');
  for (var k = 0; k < att.length; k++) {
    var a = att[k];
    if (String(a.empId).toLowerCase() === empIdLower && normalizeYmd_(a.date) === dateStr) {
      if (reqType === 'MISSED_CHECK_IN' && (a.status === 'PRESENT' || a.status === 'HALF_DAY') && a.checkIn) {
        return 'Conflict blocked: Check-In is already recorded for ' + dateStr + '.';
      }
      if (reqType === 'MISSED_CHECK_OUT' && a.checkOut) {
        return 'Conflict blocked: Check-Out is already recorded for ' + dateStr + '.';
      }
      if (reqType === 'WEEK_OFF' && a.status === 'WEEK_OFF') {
        return 'Duplicate blocked: Week Off (WO) is already marked for ' + dateStr + '.';
      }
    }
  }
  return null;
}

function handleApplyLeave_(body) {
  var actor = resolveActor_(body.empId);
  if (!actor) return { ok: false, error: 'User not found.' };
  if (actor.role === 'Super Admin' || actor.role === 'Owner') {
    return { ok: false, error: 'Self-leave requests are disabled for Owner and Super Admin.' };
  }
  if (actor.role === 'Staff' && !hasRolePermission_('Staff', 'canApplyLeave')) {
    return { ok: false, error: 'Leave Apply is currently disabled.' };
  }

  var requestKind = body.requestKind === 'SPECIAL_ADVANCE' ? 'SPECIAL_ADVANCE' : 'REGULAR';
  var rawType = String(body.type || 'EL').toUpperCase().trim();
  if (rawType === 'BL' || rawType === 'AL') {
    return {
      ok: false,
      error: 'Birthday (BL) and Anniversary (AL) offs are automatic on DOB / Anniversary Date — manual leave application is not required.'
    };
  }
  var parsedType = (rawType === 'SL' || rawType === 'CO' || rawType === 'LWP' || rawType === 'LOP') ? rawType : 'EL';
  var type = parsedType === 'LOP' ? 'LWP' : parsedType;
  var durationMode = body.durationMode === 'HALF' ? 'HALF' : 'FULL';
  var days = Math.round(Number(body.days) * 2) / 2;
  if (!isFinite(days) || days <= 0) {
    return { ok: false, error: 'Invalid leave days.' };
  }
  if (type === 'SL' && days % 1 !== 0) {
    return { ok: false, error: 'Sick Leave (SL) is Full Day (1.0) only. Half Day is not allowed.' };
  }

  var startDate = normalizeYmd_(body.startDate || '');
  var endDate = normalizeYmd_(body.endDate || startDate);
  if (!startDate || !endDate || endDate < startDate) {
    return { ok: false, error: 'Invalid leave date range.' };
  }
  var parts = startDate.split('-');
  var year = Number(parts[0]);
  var month = Number(parts[1]);

  var empIdLower = String(actor.id).toLowerCase();
  var dupErr = findDuplicateOrConflictingLeave_(empIdLower, startDate, endDate, durationMode);
  if (dupErr) {
    return { ok: false, error: dupErr };
  }

  var allLeaves = sheetToObjects_('Leaves');
  var allAtt = sheetToObjects_('Attendance');
  var cfg = getSettingsMap_();
  var bal = calcLeaveBalance_(actor, allLeaves, year, month, allAtt, cfg.holidays);
  if (type === 'LWP') {
    // Leave Without Pay (Unpaid): Full Day & Half Day allowed without paid leave balance
  } else if (type === 'CO') {
    if (bal.remainingCompOff <= 0) {
      return { ok: false, error: 'Comp-Off balance is 0. Work on a Week-Off or Holiday to accrue Comp-Off.' };
    }
    if (days > bal.remainingCompOff) {
      return { ok: false, error: 'Insufficient Comp-Off balance (' + bal.remainingCompOff + ' available).' };
    }
  } else if (requestKind === 'REGULAR') {
    var now = new Date();
    var isFutureMonth = year > now.getFullYear() || (year === now.getFullYear() && (month - 1) > now.getMonth());
    if (type === 'EL') {
      if (days > 6) {
        return { ok: false, error: 'Regular EL cannot exceed 6 days at once. Use Special / Advance Leave.' };
      }
      if (isFutureMonth) {
        return { ok: false, error: 'Future months EL cannot be used in Regular Leave.' };
      }
      if (bal.remainingEL <= 0) {
        return { ok: false, error: 'Earned Leave (EL) balance is 0. Quota exhausted.' };
      }
      if (days > bal.remainingEL) {
        return { ok: false, error: 'Insufficient EL balance (' + bal.remainingEL + ' available).' };
      }
    } else {
      if (bal.remainingSL <= 0) {
        return { ok: false, error: 'Sick Leave (SL) balance is 0. Annual quota exhausted.' };
      }
      if (days > bal.remainingSL) {
        return { ok: false, error: 'Insufficient SL balance (' + bal.remainingSL + ' available).' };
      }
    }
  } else {
    var yearEndBal = calcLeaveBalance_(actor, allLeaves, year, 12, allAtt, cfg.holidays);
    if (type === 'EL' && (yearEndBal.remainingEL <= 0 || days > yearEndBal.remainingEL)) {
      return { ok: false, error: 'Exceeds Jan-Dec annual EL ceiling (' + yearEndBal.remainingEL + ' available).' };
    }
  }

  var id = 'LV-' + String(actor.id).toLowerCase() + '-' + Date.now();
  var lSheet = getSs_().getSheetByName('Leaves');
  ensureLeavesRequestKindColumn_(lSheet);
  lSheet.appendRow([
    id, String(actor.id).toLowerCase(), type, days, startDate, endDate, year, month,
    String(body.reason || ''), 'PENDING', '', new Date().toISOString().slice(0, 10), requestKind
  ]);
  return { ok: true, id: id, requestKind: requestKind };
}

function handleReviewLeave_(body) {
  var actor = resolveActor_(body.actorId);
  if (!actor || (ROLE_RANK[actor.role] || 0) < (ROLE_RANK['Coordinator'] || 2) || !hasRolePermission_(actor.role, 'canApproveLeaves')) {
    return { ok: false, error: 'Leave approval is not permitted for your role.' };
  }
  var sheet = getSs_().getSheetByName('Leaves');
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] === body.leaveId) {
      var reqIdLower = String(values[i][1] || '').trim().toLowerCase();
      var actorIdLower = String(actor.id || '').trim().toLowerCase();
      if (reqIdLower === actorIdLower) {
        return { ok: false, error: 'Self-leave approval is strictly blocked.' };
      }
      var requester = findUserById_(reqIdLower);
      if (!requester) {
        return { ok: false, error: 'Requester not found.' };
      }
      var actorEmail = actorIdLower.indexOf('@') !== -1 ? actorIdLower : '';
      var reqEmail = reqIdLower.indexOf('@') !== -1 ? reqIdLower : '';
      if (actorEmail && reqEmail && actorEmail === reqEmail) {
        return { ok: false, error: 'Self-leave approval is strictly blocked (matching email).' };
      }
      var status = body.decision === 'APPROVED' ? 'APPROVED' : 'REJECTED';
      var lvTypeStr = String(values[i][2]);
      if (status === 'APPROVED' && (lvTypeStr === 'BL' || lvTypeStr === 'AL')) {
        var occApproveErr = validateFixedOccasionLeave_(
          requester,
          lvTypeStr,
          normalizeYmd_(values[i][4]),
          normalizeYmd_(values[i][5] || values[i][4]),
          Number(values[i][3] || 0),
          'FULL',
          sheetToObjects_('Leaves'),
          values[i][0]
        );
        if (occApproveErr) {
          return { ok: false, error: occApproveErr };
        }
      }
      if (status === 'APPROVED' && lvTypeStr === 'CO') {
        var lvYear = Number(values[i][6] || new Date().getFullYear());
        var lvDays = Number(values[i][3] || 0);
        var coBal = calcLeaveBalance_(requester, sheetToObjects_('Leaves'), lvYear, 12, sheetToObjects_('Attendance'), getSettingsMap_().holidays);
        if (lvDays > coBal.remainingCompOff) {
          return { ok: false, error: 'Cannot approve: employee only has ' + coBal.remainingCompOff + ' Comp-Off remaining.' };
        }
      }
      sheet.getRange(i + 1, 10).setValue(status);
      sheet.getRange(i + 1, 11).setValue(actor.role === 'Super Admin' ? 'Manager' : (actor.displayId || actor.id));
      return { ok: true, status: status };
    }
  }
  return { ok: false, error: 'Leave request not found.' };
}

function canActorManageTargetRole_(actorRole, targetRole) {
  if (actorRole === 'Super Admin') return NORMAL_LOGIN_ROLES.indexOf(targetRole) !== -1;
  if (actorRole === 'Owner') return NORMAL_LOGIN_ROLES.indexOf(targetRole) !== -1 && targetRole !== 'Owner';
  return NORMAL_LOGIN_ROLES.indexOf(targetRole) !== -1 && ROLE_RANK[targetRole] < ROLE_RANK[actorRole];
}

function canActorIssueOfferLetter_(actorRole) {
  return (ROLE_RANK[String(actorRole || '').trim()] || 0) >= (ROLE_RANK['Coordinator'] || 2);
}

function canActorIssueLetter_(actorRole) {
  return canActorIssueOfferLetter_(actorRole);
}

function handleAddUser_(body) {
  var actor = resolveActor_(body.actorId);
  if (!actor || !hasRolePermission_(actor.role, 'canManageEmployees')) {
    return { ok: false, error: 'User management is not permitted for your role.' };
  }
  if (!canActorManageTargetRole_(actor.role, body.role)) {
    return { ok: false, error: 'Cannot create role: ' + body.role };
  }
  var normId = String(body.id || '').trim().toLowerCase();
  if (!normId || !body.password || !body.name) {
    return { ok: false, error: 'ID, Name, and exact Password are required.' };
  }
  if (isSuperAdminActor_(normId) || findUserById_(normId)) {
    return { ok: false, error: 'User ID already exists.' };
  }
  var salt = 'SALT_' + Date.now();
  var uSheet = getSs_().getSheetByName('Users');
  ensureUsersShiftColumns_(uSheet);
  ensureUsersEmpCodes_(uSheet);
  var shiftStart = String(body.shiftStart || '09:30').trim();
  var shiftEnd = String(body.shiftEnd || '18:30').trim();
  var weekOffDay = String(body.weekOffDay || 'None').trim();
  var joinDate = normalizeYmd_(body.joinDate || '') || new Date().toISOString().slice(0, 10);
  var empCode = String(body.empCode || '').trim().toUpperCase() || generateNextEmpCode_(uSheet);
  var dob = normalizeYmd_(body.dob || '');
  var anniversaryDate = normalizeYmd_(body.anniversaryDate || '');
  var phone = normalizeIndianPhone_(body.phone || '');
  var email = normalizeEmail_(body.email || '');
  var canAssignSalary = (ROLE_RANK[actor.role] || 0) >= (ROLE_RANK['Manager'] || 3);
  var initialSalary = canAssignSalary ? Number(body.monthlySalary || 0) : 0;
  uSheet.appendRow([
    normId,
    String(body.id).trim(),
    salt,
    hashPassword_(String(body.password), salt),
    String(body.name).trim(),
    body.role,
    String(body.department || 'General'),
    initialSalary,
    joinDate,
    shiftStart,
    shiftEnd,
    weekOffDay,
    empCode,
    dob,
    anniversaryDate,
    phone,
    email
  ]);
  return {
    ok: true,
    employee: sanitizeUser_({
      id: normId,
      displayId: String(body.id).trim(),
      empCode: empCode,
      name: String(body.name).trim(),
      email: email,
      phone: phone,
      role: body.role,
      department: String(body.department || 'General'),
      monthlySalary: initialSalary,
      joinDate: joinDate,
      shiftStart: shiftStart,
      shiftEnd: shiftEnd,
      weekOffDay: weekOffDay,
      dob: dob,
      anniversaryDate: anniversaryDate
    })
  };
}

function handleEditUser_(body) {
  var actor = resolveActor_(body.actorId);
  if (!actor || !hasRolePermission_(actor.role, 'canManageEmployees')) {
    return { ok: false, error: 'User management is not permitted.' };
  }
  var origLower = String(body.originalId || '').trim().toLowerCase();
  var sheet = getSs_().getSheetByName('Users');
  ensureUsersShiftColumns_(sheet);
  ensureUsersEmpCodes_(sheet);
  var values = sheet.getDataRange().getValues();
  var headers = values[0].map(function(h) { return String(h || '').trim(); });
  var codeCol = headers.indexOf('empCode');
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]).trim().toLowerCase() === origLower) {
      var existingRole = values[i][5];
      var newRole = body.role || existingRole;
      if (!canActorManageTargetRole_(actor.role, existingRole) || !canActorManageTargetRole_(actor.role, newRole)) {
        return { ok: false, error: 'Insufficient role privilege to edit user.' };
      }
      var newDisplayId = String(body.id || values[i][1]).trim();
      var newLowerId = newDisplayId.toLowerCase();
      sheet.getRange(i + 1, 1).setValue(newLowerId);
      sheet.getRange(i + 1, 2).setValue(newDisplayId);
      if (body.password && String(body.password) !== '') {
        var salt = 'SALT_' + Date.now();
        sheet.getRange(i + 1, 3).setValue(salt);
        sheet.getRange(i + 1, 4).setValue(hashPassword_(String(body.password), salt));
      }
      var finalName = body.name ? String(body.name).trim() : String(values[i][4]);
      var finalDept = body.department ? String(body.department).trim() : String(values[i][6]);
      var canEditSalary = (ROLE_RANK[actor.role] || 0) >= (ROLE_RANK['Manager'] || 3);
      var finalSalary = (canEditSalary && body.monthlySalary !== undefined) ? Number(body.monthlySalary || 0) : Number(values[i][7] || 0);
      var finalShiftStart = body.shiftStart ? String(body.shiftStart).trim() : String(formatCellByHeader_('shiftStart', values[i][9]) || '09:30');
      var finalShiftEnd = body.shiftEnd ? String(body.shiftEnd).trim() : String(formatCellByHeader_('shiftEnd', values[i][10]) || '18:30');
      var finalWeekOffDay = body.weekOffDay !== undefined ? String(body.weekOffDay || 'None').trim() : String(values[i][11] || 'None');
      var existingCode = codeCol !== -1 ? String(values[i][codeCol] || '').trim().toUpperCase() : '';
      var finalEmpCode = (body.empCode && String(body.empCode).trim()) ? String(body.empCode).trim().toUpperCase() : (existingCode || generateNextEmpCode_(sheet));
      var joinCol = headers.indexOf('joinDate');
      var existingJoinDate = normalizeYmd_(formatCellByHeader_('joinDate', values[i][joinCol !== -1 ? joinCol : 8]) || '');
      var finalJoinDate = (body.joinDate !== undefined && String(body.joinDate).trim()) ? normalizeYmd_(body.joinDate) : existingJoinDate;
      var dobCol = headers.indexOf('dob');
      var annivCol = headers.indexOf('anniversaryDate');
      var phoneCol = headers.indexOf('phone');
      var emailCol = headers.indexOf('email');
      var finalDob = body.dob !== undefined ? normalizeYmd_(body.dob || '') : (dobCol !== -1 ? normalizeYmd_(values[i][dobCol] || '') : '');
      var finalAnniv = body.anniversaryDate !== undefined ? normalizeYmd_(body.anniversaryDate || '') : (annivCol !== -1 ? normalizeYmd_(values[i][annivCol] || '') : '');
      var finalPhone = body.phone !== undefined ? normalizeIndianPhone_(body.phone || '') : (phoneCol !== -1 ? normalizeIndianPhone_(values[i][phoneCol] || '') : '');
      var finalEmail = body.email !== undefined ? normalizeEmail_(body.email || '') : (emailCol !== -1 ? normalizeEmail_(values[i][emailCol] || '') : '');
      sheet.getRange(i + 1, 5).setValue(finalName);
      sheet.getRange(i + 1, 6).setValue(newRole);
      sheet.getRange(i + 1, 7).setValue(finalDept);
      sheet.getRange(i + 1, 8).setValue(finalSalary);
      if (finalJoinDate) {
        sheet.getRange(i + 1, joinCol !== -1 ? joinCol + 1 : 9).setValue(finalJoinDate);
      }
      sheet.getRange(i + 1, 10).setValue(finalShiftStart);
      sheet.getRange(i + 1, 11).setValue(finalShiftEnd);
      sheet.getRange(i + 1, 12).setValue(finalWeekOffDay);
      if (codeCol !== -1) {
        sheet.getRange(i + 1, codeCol + 1).setValue(finalEmpCode);
      }
      if (dobCol !== -1) {
        sheet.getRange(i + 1, dobCol + 1).setValue(finalDob);
      }
      if (annivCol !== -1) {
        sheet.getRange(i + 1, annivCol + 1).setValue(finalAnniv);
      }
      if (phoneCol !== -1) {
        sheet.getRange(i + 1, phoneCol + 1).setValue(finalPhone);
      }
      if (emailCol !== -1) {
        sheet.getRange(i + 1, emailCol + 1).setValue(finalEmail);
      }
      return {
        ok: true,
        employee: sanitizeUser_({
          id: newLowerId,
          displayId: newDisplayId,
          empCode: finalEmpCode,
          name: finalName,
          email: finalEmail,
          phone: finalPhone,
          role: newRole,
          department: finalDept,
          monthlySalary: finalSalary,
          joinDate: finalJoinDate,
          shiftStart: finalShiftStart,
          shiftEnd: finalShiftEnd,
          weekOffDay: finalWeekOffDay,
          dob: finalDob,
          anniversaryDate: finalAnniv
        })
      };
    }
  }
  return { ok: false, error: 'User not found.' };
}

function handleUpdateUserSalary_(body) {
  var actor = resolveActor_(body.actorId);
  if (!actor || (ROLE_RANK[actor.role] || 0) < (ROLE_RANK['Manager'] || 3) || !hasRolePermission_(actor.role, 'canManageEmployees') || !hasRolePermission_(actor.role, 'showSalaryColumns')) {
    return { ok: false, error: 'Salary update is restricted to Manager and above roles.' };
  }
  var parsedSalary = Number(body.monthlySalary);
  if (!isFinite(parsedSalary) || parsedSalary < 0) {
    return { ok: false, error: 'Invalid Monthly Salary.' };
  }
  var targetLower = String(body.targetId || '').trim().toLowerCase();
  var sheet = getSs_().getSheetByName('Users');
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]).trim().toLowerCase() === targetLower) {
      if (!canActorManageTargetRole_(actor.role, values[i][5]) || !canEditTargetPayroll_(actor.role, values[i][5])) {
        return { ok: false, error: 'Insufficient role privilege.' };
      }
      sheet.getRange(i + 1, 8).setValue(Math.round(parsedSalary));
      return { ok: true, monthlySalary: Math.round(parsedSalary) };
    }
  }
  return { ok: false, error: 'User not found.' };
}

function handleDeleteUser_(body) {
  var actor = resolveActor_(body.actorId);
  if (!actor || !hasRolePermission_(actor.role, 'canManageEmployees')) {
    return { ok: false, error: 'User management is not permitted.' };
  }
  var target = findUserById_(body.targetId);
  if (!target || !canActorManageTargetRole_(actor.role, target.role)) {
    return { ok: false, error: 'Cannot delete target user.' };
  }
  var sheet = getSs_().getSheetByName('Users');
  var values = sheet.getDataRange().getValues();
  var targetLower = String(target.id).toLowerCase();
  for (var i = values.length - 1; i >= 1; i--) {
    if (String(values[i][0]).toLowerCase() === targetLower) {
      sheet.deleteRow(i + 1);
    }
  }
  return { ok: true };
}

function handleUpdateSettings_(body) {
  var actor = resolveActor_(body.actorId);
  if (!actor || actor.role !== 'Super Admin') {
    return { ok: false, error: 'Marked Zone editing is restricted to Super Admin only.' };
  }

  var sheet = getSs_().getSheetByName('Settings');
  var values = sheet.getDataRange().getValues();
  var updates = body.settings || {};
  Object.keys(updates).forEach(function(k) {
    var val;
    if (k === 'polygonPoints' && typeof updates[k] !== 'string') {
      val = JSON.stringify(updates[k]);
    } else if (k === 'holidays') {
      val = parseHolidays_(updates[k]).join(',');
    } else if (k === 'holidayLabels' && typeof updates[k] !== 'string') {
      val = JSON.stringify(updates[k] || {});
    } else {
      val = String(updates[k]);
    }
    var updated = false;
    for (var i = 1; i < values.length; i++) {
      if (values[i][0] === k) {
        sheet.getRange(i + 1, 2).setValue(val);
        updated = true;
        break;
      }
    }
    if (!updated) sheet.appendRow([k, val]);
  });
  return { ok: true, settings: getSettingsMap_() };
}

function validateFixedOccasionLeave_(employee, type, startDate, endDate, days, durationMode, existingLeaves, ignoreLeaveId) {
  if (type !== 'BL' && type !== 'AL') return null;
  var sYmd = normalizeYmd_(startDate);
  var eYmd = normalizeYmd_(endDate || startDate);
  if (durationMode === 'HALF' || Number(days) !== 1 || !sYmd || sYmd !== eYmd) {
    return (type === 'BL' ? 'Birthday' : 'Anniversary') + ' Leave is strictly 1 fixed full day (cannot be half-day, split, or multi-day).';
  }
  var occRaw = type === 'BL' ? (employee && employee.dob) : (employee && employee.anniversaryDate);
  var occYmd = normalizeYmd_(occRaw || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(occYmd)) {
    return (type === 'BL' ? 'DOB' : 'Anniversary Date') + ' is not set on profile.';
  }
  var yr = Number(sYmd.split('-')[0]);
  var parts = occYmd.split('-');
  var mm = parts[1];
  var dd = parts[2];
  if (mm === '02' && dd === '29') {
    var isLeap = (yr % 4 === 0 && yr % 100 !== 0) || (yr % 400 === 0);
    if (!isLeap) dd = '28';
  }
  var fixedYmd = yr + '-' + mm + '-' + dd;
  if (sYmd !== fixedYmd) {
    return (type === 'BL' ? 'Birthday' : 'Anniversary') + ' Leave is fixed strictly to ' + fixedYmd + ' and cannot be shifted or carried forward.';
  }
  var empLower = String((employee && employee.id) || '').toLowerCase();
  var dup = (existingLeaves || []).some(function(lv) {
    if (ignoreLeaveId && lv.id === ignoreLeaveId) return false;
    return String(lv.empId || '').toLowerCase() === empLower &&
      lv.type === type &&
      Number(lv.year) === yr &&
      (lv.status === 'APPROVED' || lv.status === 'PENDING');
  });
  if (dup) {
    return (type === 'BL' ? 'Birthday' : 'Anniversary') + ' Leave already applied or used in ' + yr + '.';
  }
  return null;
}

function handleUpdateHolidays_(body) {
  var actor = resolveActor_(body.actorId);
  var canManage = actor && (
    actor.role === 'Super Admin' ||
    (actor.role === 'Owner' && (hasRolePermission_(actor.role, 'canEditGeofence') || hasRolePermission_(actor.role, 'canManageEmployees') || hasRolePermission_(actor.role, 'canManageUnlockedVisibility'))) ||
    ((ROLE_RANK[actor.role] || 0) >= (ROLE_RANK['Manager'] || 3) && hasRolePermission_(actor.role, 'canManageEmployees'))
  );
  if (!canManage) {
    return { ok: false, error: 'Holiday management is restricted to authorized Manager / Owner / Admin roles.' };
  }
  var sheet = getSs_().getSheetByName('Settings');
  var values = sheet.getDataRange().getValues();
  var holStr = parseHolidays_(body.holidays).join(',');
  var labelsStr = typeof body.holidayLabels === 'string' ? body.holidayLabels : JSON.stringify(body.holidayLabels || {});
  [['holidays', holStr], ['holidayLabels', labelsStr]].forEach(function(pair) {
    var updated = false;
    for (var i = 1; i < values.length; i++) {
      if (values[i][0] === pair[0]) {
        sheet.getRange(i + 1, 2).setValue(pair[1]);
        updated = true;
        break;
      }
    }
    if (!updated) sheet.appendRow(pair);
  });
  return { ok: true, settings: getSettingsMap_() };
}

function handleUpdateSuperAdminCredentials_(body) {
  if (!isSuperAdminActor_(body.actorId)) {
    return { ok: false, error: 'Restricted: Super Admin only.' };
  }
  var props = PropertiesService.getScriptProperties();
  var newDisplay = String(body.newId || props.getProperty('SUPER_ADMIN_DISPLAY_ID')).trim();
  props.setProperty('SUPER_ADMIN_DISPLAY_ID', newDisplay);
  props.setProperty('SUPER_ADMIN_ID', newDisplay.toLowerCase());
  if (body.newPassword && String(body.newPassword) !== '') {
    var salt = 'SADM_' + Date.now();
    props.setProperty('SUPER_ADMIN_SALT', salt);
    props.setProperty('SUPER_ADMIN_HASH', hashPassword_(String(body.newPassword), salt));
  }
  return { ok: true };
}

function handleResetPasswordByOtp_(body) {
  var targetId = String(body.id || '').trim().toLowerCase();
  var newPw = String(body.newPassword || '');
  if (!targetId || newPw.length < 8) {
    return { ok: false, error: 'Valid user ID and newPassword (8+ chars) required.' };
  }
  if (isSuperAdminActor_(targetId)) {
    var props = PropertiesService.getScriptProperties();
    var admSalt = 'RST_SADM_' + Date.now();
    props.setProperty('SUPER_ADMIN_SALT', admSalt);
    props.setProperty('SUPER_ADMIN_HASH', hashPassword_(newPw, admSalt));
    return { ok: true };
  }
  var sheet = getSs_().getSheetByName('Users');
  if (!sheet) return { ok: false, error: 'Users sheet not found.' };
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0] || '').trim().toLowerCase() === targetId) {
      var salt = 'RST_' + Date.now();
      sheet.getRange(i + 1, 3).setValue(salt);
      sheet.getRange(i + 1, 4).setValue(hashPassword_(newPw, salt));
      return { ok: true };
    }
  }
  return { ok: false, error: 'User not found in Users sheet.' };
}

function handleChangePassword_(body) {
  var actorId = String(body.actorId || '').trim().toLowerCase();
  var currentPw = String(body.currentPassword || '');
  var newPw = String(body.newPassword || '');
  if (!actorId || !currentPw || !newPw) {
    return { ok: false, error: 'Current password and new password are required.' };
  }
  if (newPw.length < 6) {
    return { ok: false, error: 'New password must be at least 6 characters.' };
  }

  if (isSuperAdminActor_(actorId)) {
    var props = PropertiesService.getScriptProperties();
    var sadmHash = props.getProperty('SUPER_ADMIN_HASH');
    if (!verifyPasswordHash_(currentPw, sadmHash)) {
      return { ok: false, error: 'Current password is incorrect.' };
    }
    var sadmSalt = 'SADM_' + Date.now();
    props.setProperty('SUPER_ADMIN_SALT', sadmSalt);
    props.setProperty('SUPER_ADMIN_HASH', hashPassword_(newPw, sadmSalt));
    return { ok: true };
  }

  var sheet = getSs_().getSheetByName('Users');
  if (!sheet) return { ok: false, error: 'Users sheet not found.' };
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]).trim().toLowerCase() === actorId) {
      var storedHash = String(values[i][3] || '');
      if (!verifyPasswordHash_(currentPw, storedHash)) {
        return { ok: false, error: 'Current password is incorrect.' };
      }
      var newSalt = 'SALT_' + Date.now();
      sheet.getRange(i + 1, 3).setValue(newSalt);
      sheet.getRange(i + 1, 4).setValue(hashPassword_(newPw, newSalt));
      return { ok: true };
    }
  }
  return { ok: false, error: 'User not found in Users sheet.' };
}

function handleResetAllData_(body) {
  if (!isSuperAdminActor_(body.actorId)) {
    return { ok: false, error: 'Only Super Admin can reset all data.' };
  }
  var ss = getSs_();
  ['Users', 'Attendance', 'AuditLogs', 'Leaves', 'AttendanceRequests'].forEach(function(sheetName) {
    var sh = ss.getSheetByName(sheetName);
    if (sh && sh.getLastRow() > 1) {
      sh.deleteRows(2, sh.getLastRow() - 1);
    }
  });
  return {
    ok: true,
    message: 'All Users, Attendance, Leaves, AuditLogs, and AttendanceRequests cleared for fresh start.'
  };
}

function handleMarkWeekOff_(body) {
  var actor = resolveActor_(body.empId);
  if (!actor) return { ok: false, error: 'User not found.' };
  if (actor.role === 'Owner' || actor.role === 'Super Admin') {
    return { ok: false, error: 'Disabled for Owner and Super Admin.' };
  }
  var dateStr = normalizeYmd_(body.date || '');
  if (!dateStr) return { ok: false, error: 'Date is required.' };
  var empLower = String(actor.id).toLowerCase();
  var dupErr = findDuplicateOrConflictingAttendanceRequest_(empLower, dateStr, 'WEEK_OFF');
  if (dupErr) return { ok: false, error: dupErr };
  var attSh = getSs_().getSheetByName('Attendance');
  var attVals = attSh.getDataRange().getValues();
  for (var i = 1; i < attVals.length; i++) {
    if (String(attVals[i][1]).trim().toLowerCase() === empLower && String(formatCellByHeader_('date', attVals[i][2])) === dateStr) {
      return { ok: false, error: 'Record already exists for this date; submit via Approval Queue.' };
    }
  }
  attSh.appendRow([
    'ATT-' + empLower + '-' + Date.now(), empLower, dateStr, '', '',
    'WEEK_OFF', 0, '', '', '', 0, true, 'VERIFIED', 'Scheduled Week Off: ' + String(body.reason || ''), Date.now()
  ]);
  return { ok: true };
}

function handleSubmitAttendanceRequest_(body) {
  var actor = resolveActor_(body.empId);
  if (!actor) return { ok: false, error: 'User not found.' };
  if (actor.role === 'Owner' || actor.role === 'Super Admin') {
    return { ok: false, error: 'Self-attendance regularization is disabled for Owner and Super Admin.' };
  }
  var reqType = String(body.reqType || 'MISSED_CHECK_IN');
  var dateStr = normalizeYmd_(body.date || '');
  var checkIn = String(body.checkIn || '').trim();
  var checkOut = String(body.checkOut || '').trim();
  var desiredStatus = body.desiredStatus === 'HALF_DAY' ? 'HALF_DAY' : 'PRESENT';
  var reason = String(body.reason || '').trim();
  if (!dateStr || !reason) {
    return { ok: false, error: 'Date and reason are required.' };
  }
  var empLower = String(actor.id).toLowerCase();
  var dupErr = findDuplicateOrConflictingAttendanceRequest_(empLower, dateStr, reqType);
  if (dupErr) {
    return { ok: false, error: dupErr };
  }
  var ss = getSs_();
  var sh = ss.getSheetByName('AttendanceRequests');
  if (!sh) {
    sh = ss.insertSheet('AttendanceRequests');
    sh.appendRow(['id', 'empId', 'reqType', 'date', 'checkIn', 'checkOut', 'desiredStatus', 'reason', 'status', 'reviewedBy', 'createdAt']);
  }
  var id = 'ARQ-' + empLower + '-' + Date.now();
  sh.appendRow([
    id, empLower, reqType, dateStr, checkIn, checkOut, desiredStatus,
    reason, 'PENDING', '', new Date().toISOString().slice(0, 10)
  ]);
  return { ok: true, id: id };
}

function handleReviewAttendanceRequest_(body) {
  var actor = resolveActor_(body.actorId);
  if (!actor || !hasRolePermission_(actor.role, 'canApproveLeaves')) {
    return { ok: false, error: 'Approval is not permitted for your role.' };
  }
  var sh = getSs_().getSheetByName('AttendanceRequests');
  if (!sh) return { ok: false, error: 'AttendanceRequests sheet not found.' };
  var values = sh.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] === body.reqId) {
      var reqEmpLower = String(values[i][1] || '').trim().toLowerCase();
      var actorLower = String(actor.id || '').trim().toLowerCase();
      if (reqEmpLower === actorLower) {
        return { ok: false, error: 'Self approval is strictly blocked.' };
      }
      var requester = findUserById_(reqEmpLower);
      if (!requester) return { ok: false, error: 'Requester not found.' };
      if ((ROLE_RANK[actor.role] || 0) < (ROLE_RANK['Coordinator'] || 2)) {
        return { ok: false, error: 'Only Coordinator and above roles can approve requests.' };
      }
      var status = body.decision === 'APPROVED' ? 'APPROVED' : 'REJECTED';
      sh.getRange(i + 1, 9).setValue(status);
      sh.getRange(i + 1, 10).setValue(actor.role === 'Super Admin' ? 'Manager' : (actor.displayId || actor.id));

      if (status === 'APPROVED') {
        var reqType = String(values[i][2] || '');
        var dateStr = String(formatCellByHeader_('date', values[i][3]));
        var reqIn = values[i][4] ? String(formatCellByHeader_('checkIn', values[i][4])) : '';
        var reqOut = values[i][5] ? String(formatCellByHeader_('checkOut', values[i][5])) : '';
        var desiredStatus = String(values[i][6] || 'PRESENT');

        var attSh = getSs_().getSheetByName('Attendance');
        var attVals = attSh.getDataRange().getValues();
        var rowIdx = -1;
        for (var a = 1; a < attVals.length; a++) {
          if (String(attVals[a][1]).trim().toLowerCase() === reqEmpLower && String(formatCellByHeader_('date', attVals[a][2])) === dateStr) {
            rowIdx = a + 1;
            break;
          }
        }
        var finalIn = reqIn || (rowIdx !== -1 ? String(formatCellByHeader_('checkIn', attVals[rowIdx - 1][3]) || '') : '');
        var finalOut = reqOut || (rowIdx !== -1 ? String(formatCellByHeader_('checkOut', attVals[rowIdx - 1][4]) || '') : '');
        var finalStatus = reqType === 'WEEK_OFF' ? 'WEEK_OFF' : (reqType === 'TIMING_ADJUSTMENT' ? desiredStatus : 'PRESENT');
        if (reqType === 'WEEK_OFF') {
          finalIn = '';
          finalOut = '';
        } else if (reqType !== 'TIMING_ADJUSTMENT') {
          var cfgAtt = getSettingsMap_();
          var gMinAtt = Number(cfgAtt.gracePeriodMinutes !== undefined ? cfgAtt.gracePeriodMinutes : 15);
          var sMin = parseTimeMinutes_(requester.shiftStart || '09:30');
          var eMin = parseTimeMinutes_(requester.shiftEnd || '18:30');
          var shiftH = (sMin !== null && eMin !== null && eMin > sMin) ? (eMin - sMin) / 60 : 9;
          var inM = parseTimeMinutes_(finalIn);
          var outM = parseTimeMinutes_(finalOut);
          var rawLateAtt = (inM !== null && sMin !== null) ? Math.max(0, inM - sMin) : 0;
          var mPre = dateStr.slice(0, 7);
          var priorAttRows = sheetToObjects_('Attendance').filter(function(x) {
            var xd = normalizeYmd_(x.date);
            return String(x.empId).toLowerCase() === reqEmpLower && xd.indexOf(mPre) === 0 && xd !== dateStr;
          });
          var usedBeforeAtt = buildMonthlyGraceMap_(requester, priorAttRows, gMinAtt).usedByMonth[mPre] || 0;
          if (rawLateAtt > gMinAtt || (rawLateAtt > 0 && usedBeforeAtt >= 3)) {
            finalStatus = 'HALF_DAY';
          } else if (inM !== null && outM !== null) {
            var workedH = (outM >= inM ? outM - inM : outM + 1440 - inM) / 60;
            if (workedH < shiftH * 0.65 || (eMin !== null && (eMin - outM) > 120)) {
              finalStatus = 'HALF_DAY';
            }
          }
        }
        var offUnits = finalStatus === 'HALF_DAY' ? 0.5 : 0;
        ensureAttendanceOverrideColumns_(attSh);
        if (rowIdx !== -1) {
          if (finalIn) attSh.getRange(rowIdx, 4).setValue(finalIn);
          if (finalOut) attSh.getRange(rowIdx, 5).setValue(finalOut);
          attSh.getRange(rowIdx, 6).setValue(finalStatus);
          attSh.getRange(rowIdx, 7).setValue(offUnits);
          attSh.getRange(rowIdx, 14).setValue('Approved ' + reqType);
        } else {
          attSh.appendRow([
            'ATT-' + reqEmpLower + '-' + Date.now(), reqEmpLower, dateStr, finalIn, finalOut,
            finalStatus, offUnits, '', '', '', 0, true, 'VERIFIED', 'Approved ' + reqType, Date.now(),
            reqType === 'TIMING_ADJUSTMENT' ? finalStatus : '', '', '', ''
          ]);
        }
      }
      return { ok: true, status: status };
    }
  }
  return { ok: false, error: 'Attendance request not found.' };
}

function handleOverrideAttendanceStatus_(body) {
  var actor = resolveActor_(body.actorId);
  var actorRank = actor ? (ROLE_RANK[actor.role] || 0) : 0;
  var canOverride = actor && actorRank >= (ROLE_RANK['Coordinator'] || 2) && (
    actor.role === 'Super Admin' ||
    actor.role === 'Owner' ||
    hasRolePermission_(actor.role, 'canApproveLeaves') ||
    hasRolePermission_(actor.role, 'canManageEmployees')
  );
  if (!canOverride) {
    return { ok: false, error: 'Manual status update is restricted to Coordinator and above roles.' };
  }

  var targetLower = String(body.empId || '').trim().toLowerCase();
  var targetEmp = findUserById_(targetLower);
  if (!targetEmp) return { ok: false, error: 'Employee not found.' };

  var dateStr = normalizeYmd_(body.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return { ok: false, error: 'Invalid date.' };
  }

  var statusMap = {
    P: 'PRESENT',
    PRESENT: 'PRESENT',
    HD: 'HALF_DAY',
    HALF_DAY: 'HALF_DAY',
    L: 'LEAVE_OFF',
    LEAVE_OFF: 'LEAVE_OFF',
    WO: 'WEEK_OFF',
    WEEK_OFF: 'WEEK_OFF'
  };
  var nextStatus = statusMap[String(body.status || '').trim().toUpperCase()];
  var reason = String(body.reason || '').trim();
  if (!nextStatus || !reason) {
    return { ok: false, error: 'Status and reason are required.' };
  }

  var attSh = getSs_().getSheetByName('Attendance');
  ensureAttendanceOverrideColumns_(attSh);
  var vals = attSh.getDataRange().getValues();
  var headers = vals[0].map(function(h) { return String(h || '').trim(); });
  var ovrCol = headers.indexOf('manualOverrideStatus');
  var rsnCol = headers.indexOf('overrideReason');
  var byCol = headers.indexOf('overriddenBy');
  var atCol = headers.indexOf('overriddenAt');

  var rowIdx = -1;
  var prevStatus = 'NONE';
  for (var i = 1; i < vals.length; i++) {
    if (String(vals[i][1]).trim().toLowerCase() === targetLower && normalizeYmd_(vals[i][2]) === dateStr) {
      rowIdx = i + 1;
      prevStatus = String((ovrCol !== -1 ? vals[i][ovrCol] : '') || vals[i][5] || 'NONE');
      break;
    }
  }

  var offUnits = nextStatus === 'HALF_DAY' ? 0.5 : (nextStatus === 'LEAVE_OFF' ? 1 : 0);
  var actorLabel = actor.role === 'Super Admin' ? 'Manager' : (actor.displayId || actor.name || actor.id);
  var nowMs = Date.now();
  var noteText = 'Manual override (' + nextStatus + ') by ' + actorLabel + ': ' + reason;

  if (rowIdx !== -1) {
    if (nextStatus === 'LEAVE_OFF' || nextStatus === 'WEEK_OFF') {
      attSh.getRange(rowIdx, 4).setValue('');
      attSh.getRange(rowIdx, 5).setValue('');
    }
    attSh.getRange(rowIdx, 6).setValue(nextStatus);
    attSh.getRange(rowIdx, 7).setValue(offUnits);
    attSh.getRange(rowIdx, 13).setValue('VERIFIED');
    attSh.getRange(rowIdx, 14).setValue(noteText);
    attSh.getRange(rowIdx, 15).setValue(nowMs);
    if (ovrCol !== -1) attSh.getRange(rowIdx, ovrCol + 1).setValue(nextStatus);
    if (rsnCol !== -1) attSh.getRange(rowIdx, rsnCol + 1).setValue(reason);
    if (byCol !== -1) attSh.getRange(rowIdx, byCol + 1).setValue(actorLabel);
    if (atCol !== -1) attSh.getRange(rowIdx, atCol + 1).setValue(nowMs);
  } else {
    attSh.appendRow([
      'ATT-' + targetLower + '-' + nowMs, targetLower, dateStr, '', '',
      nextStatus, offUnits, '', '', '', 0, true, 'VERIFIED', noteText, nowMs,
      nextStatus, reason, actorLabel, nowMs
    ]);
  }

  var auditSh = getSs_().getSheetByName('AuditLogs');
  auditSh.appendRow([
    'AUD-OVR-' + nowMs, targetLower, dateStr, 'MANUAL_OVERRIDE',
    '', '', '', '', '', 'MANUAL_OVERRIDE',
    'Status changed ' + prevStatus + ' -> ' + nextStatus + ' by ' + actorLabel + ': ' + reason,
    nowMs
  ]);

  return { ok: true, status: nextStatus, previousStatus: prevStatus };
}

function resolveReportPeriodMonths_(year, month, periodKey) {
  var y = Number(year);
  var m = Number(month);
  if (periodKey === 'year') {
    var all = [];
    for (var i = 1; i <= 12; i++) all.push({ year: y, month: i });
    return all;
  }
  var countMap = { '1m': 1, '2m': 2, '3m': 3, '4m': 4 };
  var count = countMap[periodKey] || 1;
  var list = [];
  for (var k = count - 1; k >= 0; k--) {
    var d = new Date(y, m - 1 - k, 1);
    list.push({ year: d.getFullYear(), month: d.getMonth() + 1 });
  }
  return list;
}

function parseTimeMinutes_(str) {
  if (!str) return null;
  var m = String(str).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  var hh = Number(m[1]);
  var mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function handleGetSalaryCutReport_(body) {
  var actor = resolveActor_(body.actorId);
  if (!actor || !hasRolePermission_(actor.role, 'showSalaryCutExport')) {
    return { ok: false, error: 'Monthly Report access is disabled.' };
  }
  var showSalaryCols = hasRolePermission_(actor.role, 'showSalaryColumns');
  var year = Number(body.year);
  var month = Number(body.month);
  var periodKey = String(body.periodKey || '1m');
  var monthsList = resolveReportPeriodMonths_(year, month, periodKey);

  var users = sheetToObjects_('Users').filter(function(u) {
    return ATTENDANCE_TRACKED_ROLES.indexOf(u.role) !== -1;
  });
  var attendance = sheetToObjects_('Attendance');
  var leaves = sheetToObjects_('Leaves');
  var cfg = getSettingsMap_();
  var graceMinutes = Number(cfg.gracePeriodMinutes !== undefined ? cfg.gracePeriodMinutes : 15);
  var todayYmd = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');

  var rows = users.map(function(emp) {
    var empLower = String(emp.id).toLowerCase();
    var totalDays = 0;
    var presentDays = 0;
    var halfDays = 0;
    var weekOffDays = 0;
    var lateDays = 0;
    var totalLateMinutes = 0;
    var totalOffs = 0;
    var approvedEL = 0;
    var approvedSL = 0;
    var approvedCO = 0;
    var advanceELConsumed = 0;
    var salaryCutDays = 0;
    var deductionAmount = 0;
    var presentExpectedHours = 0;
    var actualWorkedHours = 0;
    var monthlySalary = Number(emp.monthlySalary || 0);
    var lastPerDay = 0;

    var sMin = parseTimeMinutes_(emp.shiftStart || '09:30');
    var eMin = parseTimeMinutes_(emp.shiftEnd || '18:30');
    var dailyShiftHrs = (sMin !== null && eMin !== null && eMin > sMin) ? Math.round(((eMin - sMin) / 60) * 100) / 100 : 9;

    monthsList.forEach(function(ymObj) {
      var daysInM = new Date(ymObj.year, ymObj.month, 0).getDate();
      var ymStr = ymObj.year + '-' + (ymObj.month < 10 ? '0' + ymObj.month : String(ymObj.month));
      totalDays += daysInM;

      var att = attendance.filter(function(a) {
        return String(a.empId).toLowerCase() === empLower && normalizeYmd_(a.date).indexOf(ymStr) === 0;
      });
      var mGraceMap = buildMonthlyGraceMap_(emp, att, graceMinutes);
      var mPresent = 0;
      var mExpectedHrs = 0;
      var mWorkedHrs = 0;
      var attByDate = {};
      var offByDate = {};
      att.forEach(function(a) {
        var aYmd = normalizeYmd_(a.date);
        attByDate[aYmd] = a;
        var gEntry = mGraceMap.byDate[aYmd];
        var effStatus = a.status;
        if (!a.manualOverrideStatus && (a.status === 'PRESENT' || a.status === 'HALF_DAY')) {
          if (!a.checkIn && !a.checkOut) {
            effStatus = 'LEAVE_OFF';
          } else if (a.checkIn && !a.checkOut && todayYmd && aYmd < todayYmd) {
            effStatus = 'LEAVE_OFF';
          } else if (!a.approvedTimingAdjustment && gEntry && gEntry.triggersHalfDay) {
            effStatus = 'HALF_DAY';
          }
        }
        var unit = effStatus === 'PRESENT' ? 1 : (effStatus === 'HALF_DAY' ? 0.5 : 0);
        if (effStatus === 'HALF_DAY') halfDays += 1;
        if (effStatus === 'WEEK_OFF') weekOffDays += 1;
        if (unit > 0) {
          mPresent += unit;
          var inM = parseTimeMinutes_(a.checkIn);
          var outM = parseTimeMinutes_(a.checkOut);
          if (!a.manualOverrideStatus && !a.approvedTimingAdjustment && inM !== null && sMin !== null && gEntry && (gEntry.exceedGrace || gEntry.graceExhausted)) {
            lateDays += 1;
            totalLateMinutes += (inM - sMin);
          }
          if (effStatus === 'PRESENT') {
            mExpectedHrs += dailyShiftHrs;
            if (inM !== null && outM !== null) {
              var diffM = outM - inM;
              if (diffM < 0) diffM += 24 * 60;
              mWorkedHrs += diffM / 60;
            } else {
              mWorkedHrs += dailyShiftHrs;
            }
          }
        }
        var u = effStatus === 'LEAVE_OFF' && a.status !== 'LEAVE_OFF'
          ? Math.max(Number(a.offUnits || 0), 1)
          : (effStatus === 'HALF_DAY' && a.status === 'PRESENT' ? Math.max(Number(a.offUnits || 0), 0.5) : Number(a.offUnits || 0));
        if (u > 0) {
          offByDate[aYmd] = (offByDate[aYmd] || 0) + u;
        }
      });

      var mOffs = 0;
      Object.keys(offByDate).forEach(function(k) { mOffs += offByDate[k]; });
      var approved = leaves.filter(function(l) {
        return String(l.empId).toLowerCase() === empLower && l.status === 'APPROVED' && Number(l.year) === ymObj.year && Number(l.month) === ymObj.month;
      });
      var uncovered = 0;
      approved.forEach(function(l) {
        var lvDays = Number(l.days || 0);
        var lStart = normalizeYmd_(l.startDate);
        var lEnd = normalizeYmd_(l.endDate || l.startDate);
        var recInSpan = 0;
        Object.keys(offByDate).forEach(function(dKey) {
          if (dKey >= lStart && dKey <= lEnd) recInSpan += offByDate[dKey];
        });
        if (recInSpan < lvDays) uncovered += (lvDays - recInSpan);
      });
      mOffs += uncovered;
      var mEL = approved.filter(function(l) { return l.type === 'EL'; })
        .reduce(function(s, l) { return s + Number(l.days || 0); }, 0);
      var mAdvEL = approved.filter(function(l) { return l.type === 'EL' && l.requestKind === 'SPECIAL_ADVANCE'; })
        .reduce(function(s, l) { return s + Number(l.days || 0); }, 0);
      var mSL = approved.filter(function(l) { return l.type === 'SL'; })
        .reduce(function(s, l) { return s + Number(l.days || 0); }, 0);
      var mCO = approved.filter(function(l) { return l.type === 'CO'; })
        .reduce(function(s, l) { return s + Number(l.days || 0); }, 0);
      var mBL = approved.filter(function(l) { return l.type === 'BL'; })
        .reduce(function(s, l) { return s + Number(l.days || 0); }, 0);
      var mAL = approved.filter(function(l) { return l.type === 'AL'; })
        .reduce(function(s, l) { return s + Number(l.days || 0); }, 0);
      var autoOccasionCovered = 0;
      var dobYmd = normalizeYmd_(emp.dob || '');
      var annivYmd = normalizeYmd_(emp.anniversaryDate || '');
      var joinYmd = normalizeYmd_(emp.joinDate || '');
      for (var dNum = 1; dNum <= daysInM; dNum++) {
        var dStr = ymStr + '-' + (dNum < 10 ? '0' + dNum : String(dNum));
        var isAfterJoin = !joinYmd || dStr >= joinYmd;
        var bDayMatch = isAfterJoin && dobYmd && dobYmd.slice(5, 10) === dStr.slice(5, 10);
        var annivMatch = isAfterJoin && annivYmd && annivYmd.slice(5, 10) === dStr.slice(5, 10);
        var occasionActiveToday = Boolean(bDayMatch || annivMatch);
        if (occasionActiveToday && (offByDate[dStr] || 0) > 0) {
          autoOccasionCovered += Math.min(1, offByDate[dStr]);
        }
        if (!attByDate[dStr]) {
          var hasApprovedLv = approved.some(function(l) {
            return normalizeYmd_(l.startDate) <= dStr && normalizeYmd_(l.endDate || l.startDate) >= dStr;
          });
          var isWoOrHol = isScheduledWeekOffDate_(emp, dStr) || isHolidayDate_(dStr, cfg.holidays);
          var isFutureDate = Boolean(todayYmd && dStr > todayYmd);
          if (!hasApprovedLv && !occasionActiveToday) {
            if (isWoOrHol) {
              weekOffDays += 1;
            } else if (isAfterJoin && !isFutureDate) {
              mOffs += 1;
              offByDate[dStr] = (offByDate[dStr] || 0) + 1;
            }
          }
        }
      }
      var mCut = Math.max(0, mOffs - (mEL + mSL + mCO + mBL + mAL + autoOccasionCovered));
      var perDay = daysInM > 0 ? monthlySalary / daysInM : 0;
      lastPerDay = Math.round(perDay * 100) / 100;

      presentDays += mPresent;
      totalOffs += mOffs;
      approvedEL += mEL;
      approvedSL += mSL;
      approvedCO += mCO;
      advanceELConsumed += mAdvEL;
      salaryCutDays += mCut;
      deductionAmount += Math.round(mCut * perDay);
      presentExpectedHours += mExpectedHrs;
      actualWorkedHours += mWorkedHrs;
    });

    presentExpectedHours = Math.round(presentExpectedHours * 100) / 100;
    actualWorkedHours = Math.round(actualWorkedHours * 100) / 100;
    var diffHours = Math.round((actualWorkedHours - presentExpectedHours) * 100) / 100;
    var periodSalary = Math.round(monthlySalary * monthsList.length);
    var row = {
      empId: emp.displayId || emp.id,
      empCode: emp.empCode || emp.displayId || emp.id,
      name: emp.name,
      role: emp.role,
      daysInMonth: totalDays,
      presentDays: presentDays,
      halfDays: halfDays,
      weekOffDays: weekOffDays,
      lateDays: lateDays,
      totalLateMinutes: totalLateMinutes,
      gracePeriodMinutes: graceMinutes,
      presentExpectedHours: presentExpectedHours,
      actualWorkedHours: actualWorkedHours,
      diffHours: diffHours,
      totalOffs: totalOffs,
      approvedEL: approvedEL,
      approvedSL: approvedSL,
      approvedCO: approvedCO,
      advanceELConsumed: advanceELConsumed,
      unpaidLeaveDays: salaryCutDays,
      salaryCutDays: salaryCutDays
    };
    if (canViewTargetSalary_(actor, emp, showSalaryCols)) {
      row.monthlySalary = monthlySalary;
      row.periodSalary = periodSalary;
      row.perDaySalary = lastPerDay;
      row.deductionAmount = deductionAmount;
      row.netPayable = Math.max(0, periodSalary - deductionAmount);
    } else {
      row.salaryRestricted = true;
    }
    return row;
  });

  return {
    ok: true,
    reportTitle: 'Monthly Report',
    periodKey: periodKey,
    showSalaryColumns: showSalaryCols,
    rows: rows
  };
}

function handleGetDashboardData_(body) {
  var actor = resolveActor_(body.actorId);
  if (!actor) return { ok: false, error: 'Unauthorized.' };
  var vis = getVisibilityAndLocks_();
  var actorRole = String(actor.role || '').trim();
  var showSalaryCols = hasRolePermission_(actorRole, 'showSalaryColumns');
  var actorIdLower = String(actor.id || '').trim().toLowerCase();
  var isStaff = actorRole === 'Staff';

  var employees = sheetToObjects_('Users')
    .filter(function(u) {
      var uid = String(u.id || u.displayId || '').trim().toLowerCase();
      if (!uid) return false;
      return !isStaff || uid === actorIdLower;
    })
    .map(function(u) {
      var safe = sanitizeUser_(u);
      if (!canViewTargetSalary_(actor, safe, showSalaryCols)) {
        delete safe.monthlySalary;
        safe.salaryRestricted = true;
      }
      return safe;
    });

  var filterByActor = function(rows) {
    if (!isStaff) return rows;
    return rows.filter(function(r) {
      return String(r.empId || '').trim().toLowerCase() === actorIdLower;
    });
  };

  var auditLogs = filterByActor(sheetToObjects_('AuditLogs')).map(function(a) {
    if (typeof a.reasons === 'string') {
      a.reasons = a.reasons ? a.reasons.split('; ') : [];
    }
    return a;
  });

  var leaves = filterByActor(sheetToObjects_('Leaves')).map(function(l) {
    if (!l.requestKind) l.requestKind = 'REGULAR';
    return l;
  });

  var attendanceRows = filterByActor(sheetToObjects_('Attendance')).map(function(a) {
    a.workedOnWeekOff = a.workedOnWeekOff === true || String(a.workedOnWeekOff || '').toUpperCase() === 'TRUE';
    a.compOffEarned = Number(a.compOffEarned || 0);
    return a;
  });

  return {
    ok: true,
    visibility: vis.visibility,
    visibilityLocks: vis.locks,
    geofence: getSettingsMap_(),
    employees: employees,
    attendance: attendanceRows,
    auditLogs: auditLogs,
    leaves: leaves,
    attendanceRequests: filterByActor(sheetToObjects_('AttendanceRequests'))
  };
}

function handleImportAttendanceBatch_(body) {
  if (!isSuperAdminActor_(body.actorId)) {
    return { ok: false, error: 'Restricted: Super Admin only.' };
  }
  var ss = getSs_();
  var uSheet = ss.getSheetByName('Users');
  ensureUsersShiftColumns_(uSheet);
  ensureUsersEmpCodes_(uSheet);
  var attSheet = ss.getSheetByName('Attendance');
  ensureAttendanceOverrideColumns_(attSheet);

  var uVals = uSheet.getDataRange().getValues();
  var uHeaders = uVals[0].map(function(h) { return String(h || '').trim(); });
  var uJoinCol = uHeaders.indexOf('joinDate');
  var uShiftStartCol = uHeaders.indexOf('shiftStart');
  var uShiftEndCol = uHeaders.indexOf('shiftEnd');
  var uWoCol = uHeaders.indexOf('weekOffDay');
  var removeMap = {};
  (body.removeEmpIds || []).forEach(function(rid) {
    var rl = String(rid || '').trim().toLowerCase();
    if (rl) removeMap[rl] = true;
  });
  var usersRemoved = 0;
  if (Object.keys(removeMap).length > 0) {
    for (var ri = uVals.length - 1; ri >= 1; ri--) {
      var rUid = String(uVals[ri][0] || '').trim().toLowerCase();
      if (removeMap[rUid]) {
        uSheet.deleteRow(ri + 1);
        usersRemoved += 1;
      }
    }
    ['Attendance', 'AuditLogs', 'Leaves', 'AttendanceRequests'].forEach(function(shName) {
      var sh = ss.getSheetByName(shName);
      if (!sh || sh.getLastRow() < 2) return;
      var sVals = sh.getDataRange().getValues();
      var sHdr = sVals[0].map(function(h) { return String(h || '').trim(); });
      var eCol = sHdr.indexOf('empId');
      if (eCol === -1) eCol = 1;
      for (var si = sVals.length - 1; si >= 1; si--) {
        var rEmpId = String(sVals[si][eCol] || '').trim().toLowerCase();
        if (removeMap[rEmpId]) {
          sh.deleteRow(si + 1);
        }
      }
    });
    uVals = uSheet.getDataRange().getValues();
  }
  var existingById = {};
  for (var ui = 1; ui < uVals.length; ui++) {
    var uidLower = String(uVals[ui][0] || '').trim().toLowerCase();
    if (uidLower) existingById[uidLower] = ui + 1;
  }

  var usersAdded = 0;
  var usersUpdated = 0;
  (body.users || []).forEach(function(u) {
    var lowerId = String(u.id || '').trim().toLowerCase();
    if (!lowerId || removeMap[lowerId]) return;
    var dispId = String(u.displayId || u.id || lowerId).trim();
    var targetJoin = normalizeYmd_(u.joinDate || '') || '2026-12-01';
    var targetShiftStart = String(u.shiftStart || '').trim();
    var targetShiftEnd = String(u.shiftEnd || '').trim();
    var targetWo = String(u.weekOffDay || '').trim();
    if (existingById[lowerId]) {
      var rIdx = existingById[lowerId];
      var changed = false;
      var curJoin = normalizeYmd_(formatCellByHeader_('joinDate', uVals[rIdx - 1][uJoinCol !== -1 ? uJoinCol : 8]) || '');
      if (!curJoin || (u.forceJoinDate && targetJoin && curJoin !== targetJoin) || (targetJoin && curJoin > targetJoin)) {
        uSheet.getRange(rIdx, (uJoinCol !== -1 ? uJoinCol + 1 : 9)).setValue(targetJoin);
        changed = true;
      }
      if (u.forceShift && targetShiftStart && targetShiftEnd) {
        var curStart = String(formatCellByHeader_('shiftStart', uVals[rIdx - 1][uShiftStartCol !== -1 ? uShiftStartCol : 9]) || '').trim();
        var curEnd = String(formatCellByHeader_('shiftEnd', uVals[rIdx - 1][uShiftEndCol !== -1 ? uShiftEndCol : 10]) || '').trim();
        if (curStart !== targetShiftStart) {
          uSheet.getRange(rIdx, (uShiftStartCol !== -1 ? uShiftStartCol + 1 : 10)).setValue(targetShiftStart);
          changed = true;
        }
        if (curEnd !== targetShiftEnd) {
          uSheet.getRange(rIdx, (uShiftEndCol !== -1 ? uShiftEndCol + 1 : 11)).setValue(targetShiftEnd);
          changed = true;
        }
      }
      if (targetWo) {
        var curWo = String(uVals[rIdx - 1][uWoCol !== -1 ? uWoCol : 11] || '').trim();
        if (curWo !== targetWo) {
          uSheet.getRange(rIdx, (uWoCol !== -1 ? uWoCol + 1 : 12)).setValue(targetWo);
          changed = true;
        }
      }
      if (changed) usersUpdated += 1;
      return;
    }
    var pw = String(u.password || 'Staff@2026');
    var salt = 'SALT_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
    var empCode = String(u.empCode || '').trim().toUpperCase() || generateNextEmpCode_(uSheet);
    uSheet.appendRow([
      lowerId,
      dispId,
      salt,
      hashPassword_(pw, salt),
      String(u.name || dispId).trim(),
      String(u.role || 'Staff').trim(),
      String(u.department || 'Clinic Operations').trim(),
      Number(u.monthlySalary || 0),
      targetJoin,
      String(u.shiftStart || '10:30').trim(),
      String(u.shiftEnd || '19:30').trim(),
      String(u.weekOffDay || 'None').trim(),
      empCode,
      normalizeYmd_(u.dob || ''),
      normalizeYmd_(u.anniversaryDate || '')
    ]);
    existingById[lowerId] = uSheet.getLastRow();
    usersAdded += 1;
  });

  var replaceStart = normalizeYmd_(body.startDate || '');
  var replaceEnd = normalizeYmd_(body.endDate || '');
  var empScopeMap = {};
  (body.replaceEmpIds || []).forEach(function(id) {
    empScopeMap[String(id || '').trim().toLowerCase()] = true;
  });

  if (replaceStart && replaceEnd && Object.keys(empScopeMap).length > 0) {
    var attVals = attSheet.getDataRange().getValues();
    for (var ai = attVals.length - 1; ai >= 1; ai--) {
      var rowEmp = String(attVals[ai][1] || '').trim().toLowerCase();
      var rowYmd = normalizeYmd_(attVals[ai][2]);
      if (empScopeMap[rowEmp] && rowYmd >= replaceStart && rowYmd <= replaceEnd) {
        attSheet.deleteRow(ai + 1);
      }
    }
  }

  var attHeaders = attSheet.getRange(1, 1, 1, attSheet.getLastColumn()).getValues()[0].map(function(h) {
    return String(h || '').trim();
  });
  var rowsToAppend = (body.records || []).map(function(rec) {
    var colMap = {
      id: rec.id || ('ATT-BIO-' + String(rec.empId || '').toLowerCase() + '-' + String(rec.date || '').replace(/-/g, '')),
      empId: String(rec.empId || '').trim().toLowerCase(),
      date: normalizeYmd_(rec.date || ''),
      checkIn: String(rec.checkIn || '').trim(),
      checkOut: String(rec.checkOut || '').trim(),
      status: String(rec.status || 'LEAVE_OFF').trim(),
      offUnits: Number(rec.offUnits || 0),
      lat: '',
      lng: '',
      accuracy: '',
      distanceMeters: 0,
      insidePolygon: true,
      antiSpoofStatus: String(rec.antiSpoofStatus || 'VERIFIED'),
      antiSpoofNotes: String(rec.antiSpoofNotes || 'Dec 2026 Biometric Import'),
      timestamp: Number(rec.timestamp || Date.now()),
      manualOverrideStatus: String(rec.manualOverrideStatus || ''),
      overrideReason: '',
      overriddenBy: '',
      overriddenAt: '',
      workedOnWeekOff: Boolean(rec.workedOnWeekOff),
      compOffEarned: Number(rec.compOffEarned || 0),
      shiftCode: String(rec.shiftCode || '')
    };
    return attHeaders.map(function(h) {
      return (h in colMap) ? colMap[h] : '';
    });
  });

  if (rowsToAppend.length > 0) {
    attSheet.getRange(attSheet.getLastRow() + 1, 1, rowsToAppend.length, attHeaders.length).setValues(rowsToAppend);
  }

  var leavesWritten = 0;
  if (Array.isArray(body.leaves) && body.leaves.length > 0) {
    var lSheet = ss.getSheetByName('Leaves');
    ensureLeavesRequestKindColumn_(lSheet);
    var lVals = lSheet.getDataRange().getValues();
    body.leaves.forEach(function(lv) {
      var lEmp = String(lv.empId || '').trim().toLowerCase();
      var lType = String(lv.type || 'EL').trim().toUpperCase();
      var lStart = normalizeYmd_(lv.startDate || '');
      var lEnd = normalizeYmd_(lv.endDate || lStart);
      if (!lEmp || !lStart) return;
      var lId = String(lv.id || ('LV-IMP-' + lEmp + '-' + lStart.replace(/-/g, '') + '-' + lType));
      var exists = false;
      for (var li = 1; li < lVals.length; li++) {
        var rId = String(lVals[li][0] || '').trim();
        var rEmp = String(lVals[li][1] || '').trim().toLowerCase();
        var rType = String(lVals[li][2] || '').trim().toUpperCase();
        var rStart = normalizeYmd_(lVals[li][4]);
        var rEnd = normalizeYmd_(lVals[li][5] || lVals[li][4]);
        var rStatus = String(lVals[li][9] || '').trim();
        if (rId === lId || (rEmp === lEmp && rType === lType && rStart === lStart && rEnd === lEnd && rStatus === 'APPROVED')) {
          exists = true;
          break;
        }
      }
      if (!exists) {
        var yParts = lStart.split('-');
        lSheet.appendRow([
          lId,
          lEmp,
          lType,
          Number(lv.days || 1),
          lStart,
          lEnd,
          Number(lv.year || yParts[0]),
          Number(lv.month || yParts[1]),
          String(lv.reason || 'Approved Leave (Synced)'),
          String(lv.status || 'APPROVED'),
          String(lv.reviewedBy || 'Manager'),
          String(lv.createdAt || lStart),
          String(lv.requestKind || 'REGULAR')
        ]);
        leavesWritten += 1;
      }
    });
  }

  return {
    ok: true,
    usersAdded: usersAdded,
    usersUpdated: usersUpdated,
    usersRemoved: usersRemoved,
    recordsWritten: rowsToAppend.length,
    leavesWritten: leavesWritten
  };
}

function handleIssueOfferLetter_(body) {
  var actor = resolveActor_(body.actorId);
  if (!actor || !canActorIssueOfferLetter_(actor.role)) {
    return { ok: false, error: 'Restricted: Offer Letter access is only permitted for Coordinator and above.' };
  }
  var candidateName = String(body.candidateName || body.name || '').trim();
  var designation = String(body.designation || '').trim();
  var joinDate = normalizeYmd_(body.joinDate || '');
  var targetEmpId = String(body.empId || '').trim().toLowerCase();
  if (!candidateName) {
    return { ok: false, error: 'Candidate name is required to issue Offer Letter.' };
  }
  var nowMs = Date.now();
  var todayStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var auditSheet = getSs_().getSheetByName('AuditLogs');
  if (auditSheet) {
    auditSheet.appendRow([
      'AUD-OFFER-' + nowMs + '-' + Math.floor(Math.random() * 1000),
      targetEmpId || String(actor.id || '').toLowerCase(),
      joinDate || todayStr,
      'OFFER_LETTER',
      '',
      '',
      '',
      0,
      true,
      'ISSUED',
      'Offer Letter generated for ' + candidateName + (designation ? ' (' + designation + ')' : '') + ' by ' + (actor.role === 'Super Admin' ? 'Manager' : (actor.displayId || actor.id)),
      nowMs
    ]);
  }
  return {
    ok: true,
    issuedBy: actor.role === 'Super Admin' ? 'Manager' : (actor.name || actor.displayId || actor.id),
    candidateName: candidateName,
    designation: designation,
    joinDate: joinDate
  };
}

function handleIssueExperienceLetter_(body) {
  var actor = resolveActor_(body.actorId);
  if (!actor || !canActorIssueLetter_(actor.role)) {
    return { ok: false, error: 'Restricted: Experience Letter access is only permitted for Coordinator and above.' };
  }
  var candidateName = String(body.candidateName || body.name || '').trim();
  var designation = String(body.designation || '').trim();
  var joinDate = normalizeYmd_(body.joinDate || '');
  var lastWorkingDate = normalizeYmd_(body.lastWorkingDate || '');
  var targetEmpId = String(body.empId || '').trim().toLowerCase();
  if (!candidateName) {
    return { ok: false, error: 'Employee name is required to issue Experience Letter.' };
  }
  var nowMs = Date.now();
  var todayStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var auditSheet = getSs_().getSheetByName('AuditLogs');
  if (auditSheet) {
    auditSheet.appendRow([
      'AUD-EXP-' + nowMs + '-' + Math.floor(Math.random() * 1000),
      targetEmpId || String(actor.id || '').toLowerCase(),
      lastWorkingDate || joinDate || todayStr,
      'EXPERIENCE_LETTER',
      '',
      '',
      '',
      0,
      true,
      'ISSUED',
      'Experience Letter generated for ' + candidateName + (designation ? ' (' + designation + ')' : '') + ' by ' + (actor.role === 'Super Admin' ? 'Manager' : (actor.displayId || actor.id)),
      nowMs
    ]);
  }
  return {
    ok: true,
    issuedBy: actor.role === 'Super Admin' ? 'Manager' : (actor.name || actor.displayId || actor.id),
    candidateName: candidateName,
    designation: designation,
    joinDate: joinDate,
    lastWorkingDate: lastWorkingDate
  };
}

function handleSendNotificationEmail_(body) {
  var actor = resolveActor_(body.actorId);
  if (!actor) return { ok: false, error: 'Unauthorized.' };
  var to = String(body.to || '').trim();
  var subject = String(body.subject || '').trim();
  var message = String(body.body || '').trim();
  if (!to || !subject || !message) {
    return { ok: false, error: 'Recipient email, subject, and message are required.' };
  }
  try {
    MailApp.sendEmail(to, subject, message);
    return { ok: true, sentTo: to };
  } catch (err) {
    return { ok: false, error: 'Email send failed: ' + (err && err.message ? err.message : String(err)) };
  }
}
