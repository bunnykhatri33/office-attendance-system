import {
  ROLES,
  NORMAL_LOGIN_ROLES,
  ATTENDANCE_TRACKED_ROLES,
  VISIBILITY_CONTROL_META,
  buildDefaultNationalHolidaysForYear,
  buildDefaultHolidayLabelsMap,
  DEFAULT_ROOM_CHECKLIST_TEMPLATES,
} from './config.js?v=42';
import {
  t,
  getDefaultLanguageForLoginTab,
  getDefaultLanguageForRole,
} from './i18n.js?v=42';
import {
  getDaysInMonth,
  getLocalTodayYmd,
  resolveDayAttendanceCell,
  calculateLeaveBalances,
  calculateMonthlySalaryCut,
  calculatePeriodSalaryReport,
  resolveReportPeriodMonths,
  formatPeriodLabel,
  resolveAttendanceStatusCategory,
  parseTimeToMinutes,
  formatCompactAmPm,
  evaluateShiftAttendanceStatus,
  evaluateShiftLateInfo,
  isHolidayDate,
  getHolidayLabel,
  isBirthdayOnDate,
  isAnniversaryOnDate,
  resolveLeaveDisplayCategory,
  isScheduledWeekOffDate,
  parseHolidayDates,
  normalizeDateToYmd,
  parsePolygonPointsText,
  evaluateGeofenceAndAntiSpoof,
  generateSalaryCutCsv,
  buildLeaveShareSummary,
  buildAttendanceRequestShareSummary,
  buildWhatsAppShareUrl,
  buildMailtoShareUrl,
  buildGmailComposeUrl,
  generateNextEmpCode,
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
  getRoleSpecificLetterDuties,
  buildOfferLetterData,
  buildExperienceLetterData,
  formatIndianNumberWords,
  formatOrdinalLongDate,
  formatUiRoleLabel,
  formatUiDisplayName,
  formatReviewedByDisplay,
  isExplicitNoCompOffRecord,
  buildMonthlyGraceMap,
  calculateSalarySlipBreakdown,
  filterLeavesForMonth,
  filterAttendanceRequestsForMonth,
  PASSWORD_STRENGTH_RULES,
  estimatePasswordStrength,
  suggestStrongPassword,
  validateUploadAttachmentFile,
  formatUploadSize,
  buildStaffProfileCardSummary,
  CHECKLIST_TRACK_LABELS,
  getAllowedChecklistTracksForUser,
  getChecklistAccessMode,
} from './leave-engine.js?v=42';
import {
  loadState,
  saveState,
  resetAllDataState,
  loadSession,
  saveSession,
  loginStandard,
  loginAdminEntry,
  hasPermission,
  isToggleLocked,
  updateVisibilityToggle,
  updateVisibilityLock,
  punchAttendance,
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
  updateGeofenceConfig,
  canActorManageHolidays,
  updateHolidaysConfig,
  updateSuperAdminCredentials,
  changeOwnPassword,
  updateBackendSettings,
  resolveEffectiveMode,
  callAppsScript,
  applyLiveDashboardSnapshot,
  syncSessionWithState,
} from './storage.js?v=42';

let isLiveSyncInFlight = false;
let hasShownAuthWarn = false;

async function refreshFromLiveBackend(silent = true) {
  if (!sessionUser || resolveEffectiveMode(appState) !== 'live') return;
  if (!sessionUser.authToken) {
    if (!hasShownAuthWarn) {
      hasShownAuthWarn = true;
      showToast('Session token missing. Please logout and login again to sync all sheet users.', 'error');
    }
    return;
  }
  if (isLiveSyncInFlight) return;
  isLiveSyncInFlight = true;
  try {
    const res = await callAppsScript(appState.appsScriptUrl, 'getDashboardData', {
      actorId: sessionUser.id,
      authToken: sessionUser.authToken || '',
    });
    if (res && res.ok) {
      hasShownAuthWarn = false;
      appState = applyLiveDashboardSnapshot(appState, res);
      const dashboardEl = document.getElementById('dashboard-content');
      const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
      const isEditingInput =
        activeEl &&
        dashboardEl?.contains(activeEl) &&
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl.tagName);
      if (!silent || (!editingUserId && !editingSalaryUserId && !isEditingInput)) {
        renderRoot({ preserveScroll: true });
      }
      if (!silent) {
        showToast(`Synced ${appState.employees.length} users from Google Sheet.`, 'success');
      }
    } else if (res && !res.fallbackToDemo) {
      if (res.error === 'Unauthorized.' && !hasShownAuthWarn) {
        hasShownAuthWarn = true;
        showToast('Session expired or unauthorized. Please logout and login again to sync sheet users.', 'error');
      } else if (!silent) {
        showToast(res.error || 'Failed to sync from Google Sheet.', 'error');
      }
    } else if (!silent) {
      showToast(res?.error || 'Network error reaching Google Apps Script.', 'error');
    }
  } finally {
    isLiveSyncInFlight = false;
  }
}

function syncLiveAction(action, payload = {}) {
  if (resolveEffectiveMode(appState) !== 'live') return;
  const authPayload = {
    ...payload,
    authToken: payload.authToken || sessionUser?.authToken || '',
  };
  callAppsScript(appState.appsScriptUrl, action, authPayload)
    .then((res) => {
      if (res && !res.fallbackToDemo) {
        refreshFromLiveBackend(true);
      }
    })
    .catch(() => {});
}

function upsertLiveUserToLocalCache(user) {
  if (!user || !user.id || user.role === ROLES.SUPER_ADMIN) return;
  const normId = String(user.id).trim().toLowerCase();
  const idx = appState.employees.findIndex(
    (e) => String(e.id || '').trim().toLowerCase() === normId
  );
  if (idx >= 0) {
    appState.employees[idx] = { ...appState.employees[idx], ...user, id: normId };
  } else {
    appState.employees.push({ ...user, id: normId });
  }
  saveState(appState);
}

let appState = loadState();
let sessionUser = loadSession();
let loginMode = 'normal'; // 'normal' | 'admin'
let currentLang = sessionUser ? getDefaultLanguageForRole(sessionUser) : getDefaultLanguageForLoginTab(loginMode);
let loginLangManuallyChosen = false;
let activeTab = 'visibility';
let activeMobileTab = 'all';
let activeMonthStr = getCurrentYearMonth();
let activeReportPeriod = '1m';
let activeLeaveTab = 'REGULAR';
let activeChecklistTrack = 'THERAPIST';
let activeChecklistReviewFilter = 'ALL';
const uploadQueues = { leave: [], checklist: [] };
let editingUserId = null;
let editingSalaryUserId = null;
let lastAddedOfferEmpId = null;
let activeOfferMeta = { empId: '', name: '', designation: '', joinDate: '' };
let activeExpMeta = { empId: '', name: '', designation: '', joinDate: '', lastWorkingDate: '' };
let deferredInstallPrompt = null;

const COLLAPSED_SECTIONS_KEY = 'oas_collapsed_sections_v1';

function loadCollapsedSections() {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = localStorage.getItem(COLLAPSED_SECTIONS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

let collapsedSections = loadCollapsedSections();

function saveCollapsedSections() {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(COLLAPSED_SECTIONS_KEY, JSON.stringify([...collapsedSections]));
    }
  } catch {
    // ignore
  }
}

function isSectionCollapsed(sectionId) {
  if (sessionUser?.role === ROLES.SUPER_ADMIN && activeTab !== 'all') {
    return false;
  }
  return collapsedSections.has(sectionId);
}

function renderCollapseToggleBtn(sectionId) {
  const collapsed = isSectionCollapsed(sectionId);
  return `<button type="button" class="section-collapse-btn no-print" data-collapse-toggle="${escapeHtml(sectionId)}" aria-expanded="${collapsed ? 'false' : 'true'}">${collapsed ? `▸ ${escapeHtml(tr('expandBtn'))}` : `▾ ${escapeHtml(tr('collapseBtn'))}`}</button>`;
}

function getSectionNavClass(navGroup) {
  if (!sessionUser || sessionUser.role === ROLES.SUPER_ADMIN || !navGroup) {
    return '';
  }
  if (activeMobileTab === 'all') {
    return navGroup === 'checklist' ? 'mobile-tab-hidden' : '';
  }
  return activeMobileTab === navGroup ? '' : 'mobile-tab-hidden';
}

function getMobileNavTabs(role, allowOwnerControls = false) {
  const showChecklist = getChecklistAccessMode(sessionUser) !== 'none';
  if (role === ROLES.STAFF) {
    return [
      { id: 'all', label: tr('navAll'), target: 'dashboard-content' },
      { id: 'punch', label: tr('navPunch'), target: 'punch-card' },
      { id: 'leaves', label: tr('navLeaves'), target: 'apply-leave-card' },
      ...(showChecklist ? [{ id: 'checklist', label: tr('navChecklist'), target: 'room-checklist-demo' }] : []),
      { id: 'reports', label: tr('navReports'), target: 'staff-monthly-summary' },
    ];
  }
  if (role === ROLES.OWNER) {
    return [
      { id: 'all', label: tr('navAll'), target: 'dashboard-content' },
      { id: 'queue', label: tr('navQueue'), target: 'leave-approval-queue' },
      ...(showChecklist ? [{ id: 'checklist', label: tr('navChecklist'), target: 'room-checklist-demo' }] : []),
      { id: 'reports', label: tr('navReports'), target: 'monthly-report' },
      ...(allowOwnerControls ? [{ id: 'controls', label: tr('navControls'), target: 'visibility-controls' }] : []),
    ];
  }
  return [
    { id: 'all', label: tr('navAll'), target: 'dashboard-content' },
    { id: 'punch', label: tr('navPunch'), target: 'punch-card' },
    { id: 'leaves', label: tr('navLeaves'), target: 'apply-leave-card' },
    ...(showChecklist ? [{ id: 'checklist', label: tr('navChecklist'), target: 'room-checklist-demo' }] : []),
    { id: 'queue', label: tr('navQueue'), target: 'leave-approval-queue' },
    { id: 'reports', label: tr('navReports'), target: 'monthly-report' },
  ];
}

function renderMobileNavBar(tabs) {
  if (!tabs || !tabs.length) return '';
  if (!tabs.some((tb) => tb.id === activeMobileTab)) {
    activeMobileTab = tabs.some((tb) => tb.id === 'all') ? 'all' : tabs[0].id;
  }
  return `
    <nav class="mobile-nav-bar no-print" aria-label="Mobile Navigation">
      ${tabs
        .map(
          (tb) => `
        <button
          type="button"
          class="mobile-nav-btn ${activeMobileTab === tb.id ? 'active' : ''}"
          data-mobile-tab="${escapeHtml(tb.id)}"
          data-target="${escapeHtml(tb.target || 'dashboard-content')}"
        >
          ${escapeHtml(tb.label)}
        </button>
      `
        )
        .join('')}
    </nav>
  `;
}

function renderShareActionsHtml(summaryObj, toEmail = '') {
  const waHref = buildWhatsAppShareUrl(summaryObj.body);
  const mailHref = buildMailtoShareUrl(summaryObj.subject, summaryObj.body, toEmail);
  const gmailHref = buildGmailComposeUrl(summaryObj.subject, summaryObj.body, toEmail);
  return `
    <div class="share-actions-row no-print">
      <a class="btn-xs btn-wa" href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(tr('shareWhatsAppBtn'))}</a>
      <a class="btn-xs btn-mail" href="${escapeHtml(mailHref)}">${escapeHtml(tr('sendEmailBtn'))}</a>
      <a class="btn-xs btn-gmail" href="${escapeHtml(gmailHref)}" target="_blank" rel="noopener noreferrer">Gmail</a>
    </div>
  `;
}

const SLIP_CORP_NAME = 'SAMKULL HEALTHCARE PVT. LTD.';
const SLIP_CORP_SUBHEADER = 'Unit: Derma Redefined By Dr. Sampurna (Aesthetic Dermatology & Laser Clinic)';
const SLIP_CORP_ADDRESS = 'A64, G2, Ramprastha Colony, Ghaziabad, UP – 201011 | +91-9717714914';

function renderSlipCorporateLogo() {
  return `<img src="icons/logo.png?v=17" alt="Derma Redefined Logo" class="slip-logo-img" />`;
}

function openSalarySlipModal(empRawId) {
  const emp = appState.employees.find(
    (e) => String(e.id).toLowerCase() === String(empRawId || '').toLowerCase()
  );
  const modal = document.getElementById('salary-slip-modal');
  const bodyEl = document.getElementById('salary-slip-body');
  const titleEl = document.getElementById('salary-slip-title');
  if (!emp || !modal || !bodyEl) return;

  const { year, month } = parseActiveYearMonth();
  const reportOpts = {
    gracePeriodMinutes: Number(appState.geofence?.gracePeriodMinutes ?? 15),
    holidays: appState.geofence?.holidays || [],
    employees: appState.employees,
  };
  const r = calculatePeriodSalaryReport(
    emp,
    appState.attendance,
    appState.leaves,
    year,
    month,
    activeReportPeriod,
    reportOpts
  );
  const showSalaryPerm = hasPermission(appState, sessionUser?.role, 'showSalaryColumns');
  const showSlipSalary = canActorViewTargetSalary(sessionUser, emp, showSalaryPerm);
  const canEditPayroll = showSlipSalary && canEditPayrollControls(sessionUser?.role, emp.role);

  const shplEmpId = formatShplEmpId(r.empCode || r.empId);
  const payPeriodText = formatSlipPayPeriod(r.year, r.month, r.periodKey, r.periodLabel);
  const dojFormatted = formatSlipDateDDMMMYYYY(r.joinDate);
  const designationText = formatSlipDesignation(r.role, r.department);
  const initialCalc = calculateSalarySlipBreakdown(r);
  const defaultPaymentMode = 'Bank Transfer / UPI';

  if (titleEl) {
    titleEl.textContent = `${tr('salarySlipTitle')} — ${r.name} (${shplEmpId} • ${payPeriodText})`;
  }

  const maskText = 'Restricted';
  const printValSpan = (id, text) => `<span id="${id}" class="slip-print-val">${escapeHtml(text)}</span>`;
  const renderReadOnlyOrEditableMoney = (inputId, printId, ariaLabel) => {
    if (!showSlipSalary) return maskText;
    if (!canEditPayroll) {
      return `<span class="mono">${escapeHtml(formatAsciiInr(0, 0))}</span>`;
    }
    return `<span class="slip-money-edit slip-screen-edit"><span class="slip-money-prefix">₹</span><input id="${inputId}" class="slip-money-input" type="number" min="0" step="1" value="0" aria-label="${escapeHtml(ariaLabel)}" /></span>${printValSpan(printId, formatAsciiInr(0, 0))}`;
  };

  bodyEl.innerHTML = `
    <div class="slip-corp-header">
      <div class="slip-corp-logo">${renderSlipCorporateLogo()}</div>
      <div class="slip-corp-brand">
        <h3 class="slip-company-name">${escapeHtml(SLIP_CORP_NAME)}</h3>
        <div class="slip-company-unit">${escapeHtml(SLIP_CORP_SUBHEADER)}</div>
        <div class="slip-company-address">${escapeHtml(SLIP_CORP_ADDRESS)}</div>
      </div>
    </div>

    <div class="slip-title-banner">SALARY SLIP</div>

    <table class="slip-details-table">
      <tbody>
        <tr>
          <td class="slip-detail-label">Employee Name</td>
          <td class="slip-detail-value">${escapeHtml(r.name)}</td>
          <td class="slip-detail-label">Employee ID</td>
          <td class="slip-detail-value mono">${escapeHtml(shplEmpId)}</td>
        </tr>
        <tr>
          <td class="slip-detail-label">Designation</td>
          <td class="slip-detail-value">${escapeHtml(designationText)}</td>
          <td class="slip-detail-label">Pay Period</td>
          <td class="slip-detail-value">${escapeHtml(payPeriodText)}</td>
        </tr>
        <tr>
          <td class="slip-detail-label">Date of Joining</td>
          <td class="slip-detail-value">${escapeHtml(dojFormatted)}</td>
          <td class="slip-detail-label">Payment Mode</td>
          <td class="slip-detail-value">
            ${
              canEditPayroll
                ? `<input id="slip-payment-mode" class="slip-inline-input slip-screen-edit" type="text" value="${escapeHtml(defaultPaymentMode)}" aria-label="Payment Mode" />${printValSpan('slip-payment-mode-print', defaultPaymentMode)}`
                : `<span>${escapeHtml(defaultPaymentMode)}</span>`
            }
          </td>
        </tr>
        <tr>
          <td class="slip-detail-label">Total Working Days</td>
          <td class="slip-detail-value">${escapeHtml(String(initialCalc.totalWorkingDays))}</td>
          <td class="slip-detail-label">Paid Days</td>
          <td class="slip-detail-value">${escapeHtml(initialCalc.paidDays.toFixed(1))}</td>
        </tr>
        <tr>
          <td class="slip-detail-label">Loss of Pay (LOP) Days</td>
          <td class="slip-detail-value">${escapeHtml(initialCalc.lopDays.toFixed(1))}</td>
          <td class="slip-detail-label">Transaction / Ref ID</td>
          <td class="slip-detail-value">
            ${
              canEditPayroll
                ? `<input id="slip-txn-ref" class="slip-inline-input slip-screen-edit" type="text" value="" placeholder="Optional Ref No." aria-label="Transaction or Ref ID" />${printValSpan('slip-txn-ref-print', '')}`
                : `<span style="color:var(--text-muted)">—</span>`
            }
          </td>
        </tr>
      </tbody>
    </table>

    <div class="slip-section-divider"></div>

    <table class="slip-table">
      <thead>
        <tr>
          <th class="slip-col-item">EARNINGS</th>
          <th class="slip-col-amt text-right">AMOUNT (₹)</th>
          <th class="slip-col-item">DEDUCTIONS</th>
          <th class="slip-col-amt text-right">AMOUNT (₹)</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Basic Salary</td>
          <td class="slip-col-amt">${showSlipSalary ? escapeHtml(formatAsciiInr(initialCalc.basicSalary, 0)) : maskText}</td>
          <td>Leave Deduction (LOP)</td>
          <td class="slip-col-amt">${showSlipSalary ? escapeHtml(formatAsciiInr(initialCalc.leaveDeductionLop, 0)) : maskText}</td>
        </tr>
        <tr>
          <td>Per Day Salary</td>
          <td class="slip-col-amt">${showSlipSalary ? escapeHtml(formatAsciiInr(initialCalc.perDaySalary, 2)) : maskText}</td>
          <td>Salary Advance</td>
          <td class="slip-col-amt">${renderReadOnlyOrEditableMoney('slip-advance-input', 'slip-advance-print', 'Salary Advance')}</td>
        </tr>
        <tr>
          <td>Performance Incentive</td>
          <td class="slip-col-amt">${renderReadOnlyOrEditableMoney('slip-incentive-input', 'slip-incentive-print', 'Performance Incentive')}</td>
          <td>Other Deductions</td>
          <td class="slip-col-amt">${renderReadOnlyOrEditableMoney('slip-other-ded-input', 'slip-other-ded-print', 'Other Deductions')}</td>
        </tr>
        <tr class="slip-total-row">
          <td>Gross Earnings (A)</td>
          <td id="slip-gross-earnings" class="slip-col-amt">${showSlipSalary ? escapeHtml(formatAsciiInr(initialCalc.grossEarningsA, 0)) : maskText}</td>
          <td>Total Deductions (B)</td>
          <td id="slip-total-deductions" class="slip-col-amt">${showSlipSalary ? escapeHtml(formatAsciiInr(initialCalc.totalDeductionsB, 0)) : maskText}</td>
        </tr>
        <tr class="slip-net-row">
          <td colspan="3" class="slip-net-label">NET PAYABLE SALARY (A – B)</td>
          <td id="slip-net-payable" class="slip-net-amount">${showSlipSalary ? escapeHtml(formatAsciiInr(initialCalc.netPayableSalary, 0)) : maskText}</td>
        </tr>
      </tbody>
    </table>

    <div class="slip-footer-note">
      <div>This is an official payroll statement issued by Samkull Healthcare Pvt. Ltd. (Unit: Derma Redefined By Dr. Sampurna).</div>
      <div class="slip-auto-note">Computer-generated statement; physical signature/stamp not required.</div>
    </div>

    <div class="slip-signatures">
      <div class="slip-sig-box">
        <span class="slip-sig-line"></span><br />
        <span>Employee Signature</span>
      </div>
      <div class="slip-sig-box">
        <span class="slip-sig-line"></span><br />
        <span>For Samkull Healthcare Pvt. Ltd.</span>
      </div>
    </div>
  `;

  const syncSlipShareAndTotals = () => {
    const modeInput = document.getElementById('slip-payment-mode');
    const refInput = document.getElementById('slip-txn-ref');
    const incInput = document.getElementById('slip-incentive-input');
    const advInput = document.getElementById('slip-advance-input');
    const othInput = document.getElementById('slip-other-ded-input');

    const paymentModeVal = String(modeInput?.value || defaultPaymentMode).trim() || defaultPaymentMode;
    const txnRefVal = String(refInput?.value || '').trim();
    const incentiveVal = Math.max(0, Number(incInput?.value || 0) || 0);
    const advanceVal = Math.max(0, Number(advInput?.value || 0) || 0);
    const otherDedVal = Math.max(0, Number(othInput?.value || 0) || 0);

    const calc = calculateSalarySlipBreakdown(r, {
      performanceIncentive: incentiveVal,
      salaryAdvance: advanceVal,
      otherDeductions: otherDedVal,
    });

    const modePrintEl = document.getElementById('slip-payment-mode-print');
    const refPrintEl = document.getElementById('slip-txn-ref-print');
    if (modePrintEl) modePrintEl.textContent = paymentModeVal;
    if (refPrintEl) refPrintEl.textContent = txnRefVal;

    if (showSlipSalary) {
      const incPrintEl = document.getElementById('slip-incentive-print');
      const advPrintEl = document.getElementById('slip-advance-print');
      const othPrintEl = document.getElementById('slip-other-ded-print');
      const grossEl = document.getElementById('slip-gross-earnings');
      const dedEl = document.getElementById('slip-total-deductions');
      const netEl = document.getElementById('slip-net-payable');

      if (incPrintEl) incPrintEl.textContent = formatAsciiInr(calc.performanceIncentive, 0);
      if (advPrintEl) advPrintEl.textContent = formatAsciiInr(calc.salaryAdvance, 0);
      if (othPrintEl) othPrintEl.textContent = formatAsciiInr(calc.otherDeductions, 0);
      if (grossEl) grossEl.textContent = formatAsciiInr(calc.grossEarningsA, 0);
      if (dedEl) dedEl.textContent = formatAsciiInr(calc.totalDeductionsB, 0);
      if (netEl) netEl.textContent = formatAsciiInr(calc.netPayableSalary, 0);
    }

    const slipSummaryLines = [
      `*${SLIP_CORP_NAME} — SALARY SLIP (${payPeriodText})*`,
      `${SLIP_CORP_SUBHEADER}`,
      `Employee: ${r.name} (${shplEmpId}) | ${designationText}`,
      `Working Days: ${calc.totalWorkingDays} | Paid Days: ${calc.paidDays.toFixed(1)} | LOP: ${calc.lopDays.toFixed(1)}`,
      `Payment Mode: ${paymentModeVal}${txnRefVal ? ` | Ref: ${txnRefVal}` : ''}`,
      ...(showSlipSalary
        ? [
            `Gross Earnings (A): ${formatAsciiInr(calc.grossEarningsA, 0)} | Total Deductions (B): ${formatAsciiInr(calc.totalDeductionsB, 0)} | Net Payable: ${formatAsciiInr(calc.netPayableSalary, 0)}`,
          ]
        : []),
    ];
    const slipSubject = `[${SLIP_CORP_NAME}] Salary Slip (${payPeriodText}) — ${r.name} (${shplEmpId})`;
    const slipText = slipSummaryLines.join('\n');
    const waBtn = document.getElementById('slip-share-wa-btn');
    const mailBtn = document.getElementById('slip-share-mail-btn');
    if (waBtn) waBtn.href = buildWhatsAppShareUrl(slipText);
    if (mailBtn) mailBtn.href = buildMailtoShareUrl(slipSubject, slipText, emp.email || '');
  };

  ['slip-payment-mode', 'slip-txn-ref', 'slip-incentive-input', 'slip-advance-input', 'slip-other-ded-input'].forEach(
    (inputId) => {
      document.getElementById(inputId)?.addEventListener('input', syncSlipShareAndTotals);
    }
  );
  syncSlipShareAndTotals();

  modal.classList.remove('hidden');
}

function renderOfferLetterSheetHtml(offer) {
  return `
    <div class="offer-watermark-wrap letter-doc-watermark-wrap" aria-hidden="true">
      <img src="icons/logo.png?v=17" alt="" class="offer-watermark-logo letter-doc-watermark-logo" />
    </div>
    <div class="offer-letter-content letter-doc-content">
      <h2 class="offer-clinic-title letter-doc-title">${escapeHtml(offer.clinicHeaderUpper)}</h2>
      <div class="offer-clinic-address letter-doc-address">${escapeHtml(offer.clinicAddress)}</div>
      <h3 class="offer-letter-heading letter-doc-heading">Offer Letter</h3>

      <p>Dear ${escapeHtml(offer.name)},</p>

      <p>We are pleased to extend to you an offer of employment with <strong>${escapeHtml(offer.clinicName)}</strong> for the position of <strong>${escapeHtml(offer.designation)}</strong>. After considering your qualifications, experience, and professional demeanor, we are confident that you will be a valuable addition to our clinical team.</p>

      <p class="offer-section-title letter-doc-section-title">Position Details:</p>
      <ul class="offer-bullets letter-doc-bullets">
        <li><strong>Designation:</strong> ${escapeHtml(offer.designation)}</li>
        <li><strong>Reporting To:</strong> ${escapeHtml(offer.reportingTo)}</li>
        <li><strong>Date of Joining:</strong> ${escapeHtml(offer.joinDateFormatted)}</li>
      </ul>

      <p class="offer-section-title letter-doc-section-title">Compensation:</p>
      <p>You will be offered a <strong>monthly salary of INR ${escapeHtml(offer.salaryFormatted)} (${escapeHtml(offer.salaryWords)})</strong>, along with performance-based incentives as per clinic policy.</p>

      <p>${escapeHtml(offer.roleDuties)}</p>

      <p>Please note that all policies related to attendance, leave, code of conduct, human resources, and other operational guidelines will be shared with you in detail. You will be required to adhere strictly to these policies as part of your employment.</p>

      <p class="offer-section-title letter-doc-section-title">This offer is subject to:</p>
      <ul class="offer-bullets letter-doc-bullets">
        <li>Verification of your credentials and previous employment details.</li>
        <li>Submission of required documentation.</li>
        <li>Your acceptance of the terms and conditions outlined by the clinic.</li>
      </ul>

      <p>Kindly confirm your acceptance of this offer by signing and returning a copy of this letter within 7 days of receipt.</p>

      <p>We look forward to having you as part of our team and wish you a successful and fulfilling career with <strong>${escapeHtml(offer.clinicName)}</strong>.</p>

      <div class="offer-signoff letter-doc-signoff">
        <p style="margin-bottom:8px">Warm regards,</p>
        <div><strong>${escapeHtml(offer.signatoryName)}</strong></div>
        <div>${escapeHtml(offer.signatoryTitle)}</div>
        <div>${escapeHtml(offer.clinicName)}</div>
      </div>

      <div class="offer-acceptance-block">
        <hr class="offer-divider letter-doc-divider" />
        <p class="offer-acceptance-title">Employee Acceptance</p>
        <p>I, ${escapeHtml(offer.name)}, hereby accept the above offer of employment and agree to the terms and conditions mentioned in this letter.</p>
        <div class="offer-accept-sign-row">
          <span>Employee Signature: _________________________</span>
          <span>Date: _________________________</span>
        </div>
      </div>
    </div>
  `;
}

function openOfferLetterModal(empOrDraft) {
  if (!sessionUser || !canActorIssueOfferLetter(sessionUser.role)) {
    showToast('Restricted: Offer Letter access is only for Coordinator and above.', 'error');
    return;
  }
  const modal = document.getElementById('offer-letter-modal');
  const editorEl = document.getElementById('offer-letter-editor');
  const bodyEl = document.getElementById('offer-letter-body');
  const titleEl = document.getElementById('offer-letter-title');
  if (!modal || !editorEl || !bodyEl) return;

  const targetEmp =
    typeof empOrDraft === 'string'
      ? appState.employees.find((e) => String(e.id).toLowerCase() === String(empOrDraft).toLowerCase())
      : empOrDraft;
  if (!targetEmp) return;

  const isExistingEmp = Boolean(
    targetEmp.id &&
      appState.employees.some((e) => String(e.id).toLowerCase() === String(targetEmp.id).toLowerCase())
  );
  if (isExistingEmp) {
    const allowedTargetRoles = getAllowedCreatableRolesForActor(sessionUser.role);
    const canSuperOrOwner =
      (sessionUser.role === ROLES.SUPER_ADMIN || sessionUser.role === ROLES.OWNER) &&
      targetEmp.role !== ROLES.SUPER_ADMIN &&
      targetEmp.role !== ROLES.OWNER;
    if (!allowedTargetRoles.includes(targetEmp.role) && !canSuperOrOwner) {
      showToast(`Restricted: Your role cannot issue Offer Letter for ${targetEmp.role}.`, 'error');
      return;
    }
  }

  const showSalaryPerm = hasPermission(appState, sessionUser.role, 'showSalaryColumns');
  const canViewTargetSal = !isExistingEmp || canActorViewTargetSalary(sessionUser, targetEmp, showSalaryPerm);
  const initialSalary = canViewTargetSal ? Number(targetEmp.monthlySalary || 0) || 20000 : 20000;
  const offerBase = buildOfferLetterData(targetEmp, { monthlySalary: initialSalary });
  activeOfferMeta = {
    empId: String(targetEmp.id || ''),
    name: offerBase.name,
    designation: offerBase.designation,
    joinDate: offerBase.joinDateRaw,
  };

  if (titleEl) {
    titleEl.textContent = `Offer Letter — ${offerBase.name} (${offerBase.designation})`;
  }

  editorEl.innerHTML = `
    <div class="offer-editor-grid">
      <div>
        <label for="offer-input-name">Candidate Name</label>
        <input id="offer-input-name" type="text" value="${escapeHtml(offerBase.name)}" />
      </div>
      <div>
        <label for="offer-input-designation">Designation</label>
        <input id="offer-input-designation" type="text" list="dept-designation-presets" value="${escapeHtml(offerBase.designation)}" />
      </div>
      <div>
        <label for="offer-input-reporting-to">Reporting To</label>
        <input id="offer-input-reporting-to" type="text" value="${escapeHtml(offerBase.reportingTo)}" />
      </div>
      <div>
        <label for="offer-input-doj">Date of Joining</label>
        <input id="offer-input-doj" type="date" value="${escapeHtml(offerBase.joinDateRaw)}" />
      </div>
      <div>
        <label for="offer-input-salary">Monthly Salary (INR)</label>
        <input id="offer-input-salary" type="number" min="0" step="100" value="${escapeHtml(String(offerBase.monthlySalary))}" />
      </div>
      <div style="grid-column:1 / -1">
        <label for="offer-input-duties">Role Responsibilities Paragraph</label>
        <textarea id="offer-input-duties" rows="2">${escapeHtml(offerBase.roleDuties)}</textarea>
      </div>
    </div>
  `;

  let offerDutiesManualEdit = false;
  const syncOfferPreview = () => {
    const curName = document.getElementById('offer-input-name')?.value;
    const curDesig = document.getElementById('offer-input-designation')?.value;
    const dutiesInputEl = document.getElementById('offer-input-duties');
    if (dutiesInputEl && !offerDutiesManualEdit) {
      dutiesInputEl.value = getRoleSpecificLetterDuties(
        curDesig ?? offerBase.designation,
        targetEmp?.role || '',
        curName ?? offerBase.name,
        'offer'
      );
    }
    const updated = buildOfferLetterData(targetEmp, {
      name: curName,
      designation: curDesig,
      reportingTo: document.getElementById('offer-input-reporting-to')?.value,
      joinDate: document.getElementById('offer-input-doj')?.value,
      monthlySalary: document.getElementById('offer-input-salary')?.value,
      roleDuties: dutiesInputEl?.value,
    });
    activeOfferMeta = {
      empId: String(targetEmp.id || ''),
      name: updated.name,
      designation: updated.designation,
      joinDate: updated.joinDateRaw,
    };
    if (titleEl) {
      titleEl.textContent = `Offer Letter — ${updated.name} (${updated.designation})`;
    }
    bodyEl.innerHTML = renderOfferLetterSheetHtml(updated);
  };

  document.getElementById('offer-input-duties')?.addEventListener('input', () => {
    offerDutiesManualEdit = true;
    syncOfferPreview();
  });

  [
    'offer-input-name',
    'offer-input-designation',
    'offer-input-reporting-to',
    'offer-input-doj',
    'offer-input-salary',
  ].forEach((inputId) => {
    document.getElementById(inputId)?.addEventListener('input', syncOfferPreview);
  });

  syncOfferPreview();
  modal.classList.remove('hidden');
}

function renderExperienceLetterSheetHtml(exp) {
  return `
    <div class="offer-watermark-wrap letter-doc-watermark-wrap" aria-hidden="true">
      <img src="icons/logo.png?v=17" alt="" class="offer-watermark-logo letter-doc-watermark-logo" />
    </div>
    <div class="offer-letter-content letter-doc-content">
      <h2 class="offer-clinic-title letter-doc-title">${escapeHtml(exp.clinicHeaderUpper)}</h2>
      <div class="offer-clinic-address letter-doc-address">${escapeHtml(exp.clinicAddress)}</div>

      <div class="exp-meta-row">
        <span>Ref / Employee ID: ${escapeHtml(exp.shplEmpId)}</span>
        <span>Date of Issue: ${escapeHtml(exp.issueDateFormatted)}</span>
      </div>

      <h3 class="offer-letter-heading letter-doc-heading">Experience &amp; Relieving Letter</h3>
      <p class="exp-concern-title">TO WHOMSOEVER IT MAY CONCERN</p>

      <table class="exp-details-table">
        <tbody>
          <tr>
            <td class="exp-detail-label">Employee Name</td>
            <td class="exp-detail-value">${escapeHtml(exp.name)}</td>
            <td class="exp-detail-label">Employee ID</td>
            <td class="exp-detail-value mono">${escapeHtml(exp.shplEmpId)}</td>
          </tr>
          <tr>
            <td class="exp-detail-label">Designation</td>
            <td class="exp-detail-value">${escapeHtml(exp.designation)}</td>
            <td class="exp-detail-label">Date of Joining</td>
            <td class="exp-detail-value">${escapeHtml(exp.joinDateFormatted)}</td>
          </tr>
          <tr>
            <td class="exp-detail-label">Last Working Day</td>
            <td class="exp-detail-value">${escapeHtml(exp.lastWorkingDateFormatted)}</td>
            <td class="exp-detail-label">Issue Date</td>
            <td class="exp-detail-value">${escapeHtml(exp.issueDateFormatted)}</td>
          </tr>
        </tbody>
      </table>

      <p>This is to certify that <strong>${escapeHtml(exp.name)}</strong> (Employee ID: <strong>${escapeHtml(exp.shplEmpId)}</strong>) was employed with <strong>${escapeHtml(exp.clinicName)}</strong> in the position of <strong>${escapeHtml(exp.designation)}</strong> from <strong>${escapeHtml(exp.joinDateFormatted)}</strong> to <strong>${escapeHtml(exp.lastWorkingDateFormatted)}</strong>.</p>

      <p class="offer-section-title letter-doc-section-title">Key Roles &amp; Responsibilities:</p>
      <p>${escapeHtml(exp.experienceDuties)}</p>

      <p class="offer-section-title letter-doc-section-title">Conduct, Performance &amp; Relieving Confirmation:</p>
      <p>${escapeHtml(exp.conductNote)}</p>

      <div class="exp-signoff-block letter-doc-signoff">
        <p style="margin-bottom:6px">Warm regards,</p>
        <p style="margin-bottom:26px">For <strong>${escapeHtml(exp.clinicName)}</strong></p>
        <div><strong>${escapeHtml(exp.signatoryName)}</strong></div>
        <div>${escapeHtml(exp.signatoryTitle)}</div>
        <div>${escapeHtml(exp.clinicName)}</div>
      </div>

      <div class="exp-footer-note">
        Official Experience &amp; Relieving Certificate issued by ${escapeHtml(exp.clinicName)} (${escapeHtml(exp.clinicAddress)}).
      </div>
    </div>
  `;
}

function openExperienceLetterModal(empOrDraft) {
  if (!sessionUser || !canActorIssueLetter(sessionUser.role)) {
    showToast('Restricted: Experience Letter access is only for Coordinator and above.', 'error');
    return;
  }
  const modal = document.getElementById('experience-letter-modal');
  const editorEl = document.getElementById('experience-letter-editor');
  const bodyEl = document.getElementById('experience-letter-body');
  const titleEl = document.getElementById('experience-letter-title');
  if (!modal || !editorEl || !bodyEl) return;

  const targetEmp =
    typeof empOrDraft === 'string'
      ? appState.employees.find((e) => String(e.id).toLowerCase() === String(empOrDraft).toLowerCase())
      : empOrDraft;
  if (!targetEmp) return;

  const isExistingEmp = Boolean(
    targetEmp.id &&
      appState.employees.some((e) => String(e.id).toLowerCase() === String(targetEmp.id).toLowerCase())
  );
  if (isExistingEmp) {
    const allowedTargetRoles = getAllowedCreatableRolesForActor(sessionUser.role);
    const canSuperOrOwner =
      (sessionUser.role === ROLES.SUPER_ADMIN || sessionUser.role === ROLES.OWNER) &&
      targetEmp.role !== ROLES.SUPER_ADMIN &&
      targetEmp.role !== ROLES.OWNER;
    if (!allowedTargetRoles.includes(targetEmp.role) && !canSuperOrOwner) {
      showToast(`Restricted: Your role cannot issue Experience Letter for ${targetEmp.role}.`, 'error');
      return;
    }
  }

  const resolvedEmpCode = getEmployeeDisplayCode(targetEmp, appState.employees);
  const expBase = buildExperienceLetterData({ ...targetEmp, empCode: resolvedEmpCode });
  activeExpMeta = {
    empId: String(targetEmp.id || ''),
    name: expBase.name,
    designation: expBase.designation,
    joinDate: expBase.joinDateRaw,
    lastWorkingDate: expBase.lastWorkingDateRaw,
  };

  if (titleEl) {
    titleEl.textContent = `Experience Letter — ${expBase.name} (${expBase.designation})`;
  }

  editorEl.innerHTML = `
    <div class="offer-editor-grid">
      <div>
        <label for="exp-input-name">Employee Name</label>
        <input id="exp-input-name" type="text" value="${escapeHtml(expBase.name)}" />
      </div>
      <div>
        <label for="exp-input-designation">Designation</label>
        <input id="exp-input-designation" type="text" list="dept-designation-presets" value="${escapeHtml(expBase.designation)}" />
      </div>
      <div>
        <label for="exp-input-empid">Employee ID</label>
        <input id="exp-input-empid" type="text" value="${escapeHtml(expBase.shplEmpId)}" />
      </div>
      <div>
        <label for="exp-input-doj">Date of Joining</label>
        <input id="exp-input-doj" type="date" value="${escapeHtml(expBase.joinDateRaw)}" />
      </div>
      <div>
        <label for="exp-input-dol">Last Working Date</label>
        <input id="exp-input-dol" type="date" value="${escapeHtml(expBase.lastWorkingDateRaw)}" />
      </div>
      <div>
        <label for="exp-input-issue-date">Issue Date</label>
        <input id="exp-input-issue-date" type="date" value="${escapeHtml(expBase.issueDateRaw)}" />
      </div>
      <div style="grid-column:1 / -1">
        <label for="exp-input-duties">Role Responsibilities &amp; Tenure Paragraph</label>
        <textarea id="exp-input-duties" rows="3">${escapeHtml(expBase.experienceDuties)}</textarea>
      </div>
      <div style="grid-column:1 / -1">
        <label for="exp-input-conduct">Conduct &amp; Relieving Statement</label>
        <textarea id="exp-input-conduct" rows="2">${escapeHtml(expBase.conductNote)}</textarea>
      </div>
    </div>
  `;

  let expDutiesManualEdit = false;
  const syncExpPreview = () => {
    const curName = document.getElementById('exp-input-name')?.value;
    const curDesig = document.getElementById('exp-input-designation')?.value;
    const dutiesEl = document.getElementById('exp-input-duties');
    if (dutiesEl && !expDutiesManualEdit) {
      dutiesEl.value = getRoleSpecificLetterDuties(
        curDesig ?? expBase.designation,
        targetEmp?.role || '',
        curName ?? expBase.name,
        'experience'
      );
    }
    const updated = buildExperienceLetterData(
      { ...targetEmp, empCode: resolvedEmpCode },
      {
        name: curName,
        designation: curDesig,
        empCode: document.getElementById('exp-input-empid')?.value,
        joinDate: document.getElementById('exp-input-doj')?.value,
        lastWorkingDate: document.getElementById('exp-input-dol')?.value,
        issueDate: document.getElementById('exp-input-issue-date')?.value,
        experienceDuties: dutiesEl?.value,
        conductNote: document.getElementById('exp-input-conduct')?.value,
      }
    );
    activeExpMeta = {
      empId: String(targetEmp.id || ''),
      name: updated.name,
      designation: updated.designation,
      joinDate: updated.joinDateRaw,
      lastWorkingDate: updated.lastWorkingDateRaw,
    };
    if (titleEl) {
      titleEl.textContent = `Experience Letter — ${updated.name} (${updated.designation})`;
    }
    bodyEl.innerHTML = renderExperienceLetterSheetHtml(updated);
  };

  document.getElementById('exp-input-duties')?.addEventListener('input', () => {
    expDutiesManualEdit = true;
    syncExpPreview();
  });

  [
    'exp-input-name',
    'exp-input-designation',
    'exp-input-empid',
    'exp-input-doj',
    'exp-input-dol',
    'exp-input-issue-date',
    'exp-input-conduct',
  ].forEach((inputId) => {
    document.getElementById(inputId)?.addEventListener('input', syncExpPreview);
  });

  syncExpPreview();
  modal.classList.remove('hidden');
}

function bindDashboardCommonEvents() {
  document.querySelectorAll('[data-mobile-tab]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      activeMobileTab = btn.getAttribute('data-mobile-tab') || 'all';
      const targetId = btn.getAttribute('data-target') || '';
      renderRoot({
        scrollTargetSectionId: activeMobileTab === 'all' ? '' : targetId,
        preserveScroll: activeMobileTab === 'all',
      });
    });
  });
  document.querySelectorAll('[data-collapse-toggle]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const secId = btn.getAttribute('data-collapse-toggle');
      if (!secId) return;
      if (collapsedSections.has(secId)) collapsedSections.delete(secId);
      else collapsedSections.add(secId);
      saveCollapsedSections();
      renderRoot({ preserveScroll: true });
    });
  });
  document.querySelectorAll('[data-open-slip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const empId = btn.getAttribute('data-open-slip');
      if (empId) openSalarySlipModal(empId);
    });
  });
  document.querySelectorAll('[data-open-offer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const empId = btn.getAttribute('data-open-offer');
      if (empId) openOfferLetterModal(empId);
    });
  });
  document.querySelectorAll('[data-open-exp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const empId = btn.getAttribute('data-open-exp');
      if (empId) openExperienceLetterModal(empId);
    });
  });
}

function formatHoursDiffHtml(diffHours) {
  const val = Math.round((Number(diffHours || 0) + Number.EPSILON) * 100) / 100;
  if (val < 0) {
    return `<span class="diff-short">${val}h (${escapeHtml(tr('hoursShortLabel'))})</span>`;
  }
  if (val > 0) {
    return `<span class="diff-extra">+${val}h (${escapeHtml(tr('hoursExtraLabel'))})</span>`;
  }
  return `<span class="diff-exact">0h (${escapeHtml(tr('hoursExactLabel'))})</span>`;
}

function isIosDevice() {
  const ua = navigator.userAgent || '';
  return /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isRunningStandalone() {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function syncInstallUI() {
  const installed = isRunningStandalone();
  const pairs = [
    ['login-install-btn', 'login-installed-badge'],
    ['app-install-btn', 'app-installed-badge'],
  ];
  for (const [btnId, badgeId] of pairs) {
    const btn = document.getElementById(btnId);
    const badge = document.getElementById(badgeId);
    if (btn) {
      btn.textContent = tr('installAppBtn');
      btn.classList.toggle('hidden', installed);
    }
    if (badge) {
      badge.textContent = `✓ ${tr('installedBadge')}`;
      badge.classList.toggle('hidden', !installed);
    }
  }
}

function openInstallInstructionsModal(isIos) {
  const modal = document.getElementById('install-modal');
  const titleEl = document.getElementById('install-modal-title');
  const bodyEl = document.getElementById('install-modal-body');
  const closeBtn = document.getElementById('install-modal-close-btn');
  if (!modal || !titleEl || !bodyEl) return;

  titleEl.textContent = tr('installModalTitle');
  const stepsText = isIos ? tr('iosInstallSteps') : tr('fallbackInstallSteps');
  bodyEl.innerHTML = stepsText
    .split('\n')
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join('');
  closeBtn.textContent = 'OK';
  modal.classList.remove('hidden');
}

async function handleInstallAppClick() {
  if (isRunningStandalone()) {
    showToast(tr('installedBadge'), 'info');
    return;
  }
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    try {
      const choice = await deferredInstallPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        showToast(tr('installSuccessToast'), 'success');
      }
    } finally {
      deferredInstallPrompt = null;
      syncInstallUI();
    }
    return;
  }
  openInstallInstructionsModal(isIosDevice());
}

function buildAllUsersMap() {
  return new Map(appState.employees.map((e) => [String(e.id).toLowerCase(), e]));
}

function getReportSubjectUsers() {
  return appState.employees.filter((e) => ATTENDANCE_TRACKED_ROLES.includes(e.role));
}

function getCurrentYearMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function parseActiveYearMonth() {
  const [yStr, mStr] = (activeMonthStr || getCurrentYearMonth()).split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const month = Number(mStr) || new Date().getMonth() + 1;
  return { year, month };
}

function getReferenceDateForActiveMonth() {
  const { year, month } = parseActiveYearMonth();
  return new Date(year, month - 1, 15);
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function tr(key, params = {}) {
  return t(currentLang, key, params);
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 4000);
}

function openConfirmModal(title, message) {
  return new Promise((resolve) => {
    const modal = document.getElementById('confirm-modal');
    const titleEl = document.getElementById('confirm-modal-title');
    const msgEl = document.getElementById('confirm-modal-message');
    const okBtn = document.getElementById('confirm-ok-btn');
    const cancelBtn = document.getElementById('confirm-cancel-btn');

    titleEl.textContent = title;
    msgEl.textContent = message;
    okBtn.textContent = tr('confirmBtn');
    cancelBtn.textContent = tr('cancelBtn');
    modal.classList.remove('hidden');

    const cleanup = (result) => {
      modal.classList.add('hidden');
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      resolve(result);
    };

    const onOk = () => cleanup(true);
    const onCancel = () => cleanup(false);

    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
  });
}

function applyStaticLoginTranslations() {
  document.getElementById('login-brand-title').textContent = tr('appTitle');
  document.getElementById('login-brand-subtitle').textContent = tr('appSubtitle');
  document.getElementById('login-lang-label').textContent = tr('languageLabel');
  document.getElementById('login-lang-select').value = currentLang;

  document.getElementById('tab-normal-login').textContent = tr('loginTab');
  document.getElementById('tab-admin-login').textContent = tr('adminLoginTab');
  document.getElementById('normal-login-hint').textContent = tr('normalLoginHint');
  document.getElementById('admin-login-hint').textContent = tr('adminLoginHint');

  document.getElementById('normal-id-label').textContent = tr('userIdLabel');
  document.getElementById('normal-id').placeholder = tr('userIdPlaceholder');
  document.getElementById('normal-pw-label').textContent = tr('passwordLabel');
  document.getElementById('normal-password').placeholder = tr('passwordPlaceholder');
  document.getElementById('normal-submit-btn').textContent = tr('loginBtn');
  document.getElementById('normal-demo-title').textContent = tr('demoQuickFill');

  document.getElementById('admin-id-label').textContent = tr('adminIdLabel');
  document.getElementById('admin-id').placeholder = tr('adminIdPlaceholder');
  document.getElementById('admin-pw-label').textContent = tr('passwordLabel');
  document.getElementById('admin-password').placeholder = tr('passwordPlaceholder');
  document.getElementById('admin-submit-btn').textContent = tr('adminLoginBtn');
  syncInstallUI();
}

function switchLoginTab(mode, applyDefaultLang = true) {
  loginMode = mode === 'admin' ? 'admin' : 'normal';
  if (applyDefaultLang) {
    loginLangManuallyChosen = false;
    currentLang = getDefaultLanguageForLoginTab(loginMode);
  }

  const normalTab = document.getElementById('tab-normal-login');
  const adminTab = document.getElementById('tab-admin-login');
  const normalForm = document.getElementById('normal-login-form');
  const adminForm = document.getElementById('admin-login-form');
  const normalErr = document.getElementById('normal-login-error');
  const adminErr = document.getElementById('admin-login-error');
  const loginStage = document.getElementById('login-stage');
  if (loginStage) {
    loginStage.setAttribute('data-login-stage', loginMode);
  }

  normalErr.classList.add('hidden');
  adminErr.classList.add('hidden');

  if (loginMode === 'admin') {
    normalTab.classList.remove('active');
    normalTab.setAttribute('aria-selected', 'false');
    adminTab.classList.add('active');
    adminTab.setAttribute('aria-selected', 'true');
    normalForm.classList.add('hidden');
    adminForm.classList.remove('hidden');
  } else {
    adminTab.classList.remove('active');
    adminTab.setAttribute('aria-selected', 'false');
    normalTab.classList.add('active');
    normalTab.setAttribute('aria-selected', 'true');
    adminForm.classList.add('hidden');
    normalForm.classList.remove('hidden');
  }

  applyStaticLoginTranslations();
}

function scrollToSectionPreservingHeader(sectionId) {
  if (!sectionId || typeof window === 'undefined') return;
  const target =
    document.querySelector(`[data-section-id="${sectionId}"]`) ||
    document.getElementById(sectionId);
  if (!target) return;
  const topbar = document.querySelector('.topbar');
  const offset = (topbar ? topbar.getBoundingClientRect().height : 0) + 12;
  const rect = target.getBoundingClientRect();
  const top = Math.max(0, Math.round((window.scrollY || window.pageYOffset || 0) + rect.top - offset));
  window.scrollTo({ top, behavior: 'smooth' });
}

function renderRoot(renderOpts = {}) {
  const preserveScroll = renderOpts.preserveScroll !== false;
  const prevScrollX = typeof window !== 'undefined' ? (window.scrollX || window.pageXOffset || 0) : 0;
  const prevScrollY = typeof window !== 'undefined' ? (window.scrollY || window.pageYOffset || 0) : 0;
  const loginView = document.getElementById('login-view');
  const appView = document.getElementById('app-view');

  const normalDemoBox = document.getElementById('normal-demo-box');
  if (normalDemoBox) normalDemoBox.classList.toggle('hidden', appState.mode !== 'demo');

  // Verify session user still exists while preserving authToken
  if (sessionUser) {
    const syncedSession = syncSessionWithState(sessionUser, appState);
    if (!syncedSession) {
      sessionUser = null;
      saveSession(null);
    } else {
      sessionUser = syncedSession;
      saveSession(sessionUser);
    }
  }

  if (!sessionUser) {
    loginView.classList.remove('hidden');
    appView.classList.add('hidden');
    applyStaticLoginTranslations();
    return;
  }

  loginView.classList.add('hidden');
  appView.classList.remove('hidden');

  const { year, month } = parseActiveYearMonth();
  const daysInMonth = getDaysInMonth(year, month);

  document.getElementById('topbar-app-title').textContent = tr('appTitle');
  document.getElementById('app-lang-label').textContent = `${tr('languageLabel')}:`;
  document.getElementById('app-lang-select').value = currentLang;
  document.getElementById('cycle-month-label').textContent = `${tr('cycleMonth')}:`;
  document.getElementById('calendar-days-pill').textContent = tr('calendarDaysInfo', { days: daysInMonth });
  document.getElementById('reset-demo-btn').textContent = tr('resetDemo');
  document.getElementById('logout-btn').textContent = tr('logout');
  syncInstallUI();

  document.getElementById('header-user-name').textContent = formatUiDisplayName(sessionUser.name, sessionUser.role);
  document.getElementById('header-user-id').textContent = getEmployeeDisplayCode(sessionUser, appState.employees);
  const roleBadgeEl = document.getElementById('header-role-badge');
  if (roleBadgeEl) {
    const visibleRole = formatUiRoleLabel(sessionUser.role, '');
    roleBadgeEl.textContent = visibleRole;
    roleBadgeEl.classList.toggle('hidden', !visibleRole);
  }

  const modeBadge = document.getElementById('header-mode-badge');
  modeBadge.textContent = appState.mode === 'live' ? tr('liveModeBadge') : tr('demoModeBadge');
  modeBadge.className = `badge ${appState.mode === 'live' ? 'badge-live' : 'badge-demo'}`;

  document.getElementById('active-month-input').value = activeMonthStr;
  document.getElementById('reset-demo-btn').classList.toggle(
    'hidden',
    sessionUser.role !== ROLES.SUPER_ADMIN
  );

  const container = document.getElementById('dashboard-content');
  if (container) {
    try {
      if (sessionUser.role === ROLES.STAFF) {
        container.innerHTML = renderStaffDashboard();
        bindStaffEvents();
      } else if (sessionUser.role === ROLES.SUPER_ADMIN) {
        container.innerHTML = renderSuperAdminDashboard();
        bindSuperAdminEvents();
      } else {
        container.innerHTML = renderManagementDashboard(sessionUser.role);
        bindManagementEvents(sessionUser.role);
      }
    } catch (err) {
      console.error('Dashboard render error:', err);
      container.innerHTML = `<div class="alert alert-error" style="margin:16px 0"><strong>Unable to render section cleanly:</strong> ${escapeHtml(err?.message || 'Unexpected error')}</div>`;
    }
  }

  if (renderOpts.scrollTargetSectionId) {
    scrollToSectionPreservingHeader(renderOpts.scrollTargetSectionId);
  } else if (preserveScroll && typeof window !== 'undefined') {
    window.scrollTo(prevScrollX, prevScrollY);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => window.scrollTo(prevScrollX, prevScrollY));
    }
  }
}

/* ==================== MARKED LOCATION PUNCH CARD ==================== */
function renderAttendancePunchSection() {
  const g = appState.geofence;
  const todayStr = getLocalTodayYmd();
  const empLower = String(sessionUser.id).toLowerCase();
  const empObj = appState.employees.find((e) => String(e.id).toLowerCase() === empLower);
  const todayRec = appState.attendance.find(
    (a) => String(a.empId).toLowerCase() === empLower && normalizeDateToYmd(a.date) === todayStr
  );
  const graceMinutes = Number(g.gracePeriodMinutes ?? 15);
  const isWoToday = empObj && isScheduledWeekOffDate(empObj, todayStr);
  const isHolidayToday = isHolidayDate(todayStr, g.holidays);
  const todayMonthPrefix = todayStr.slice(0, 7);
  const todayMonthAtt = appState.attendance.filter(
    (a) => String(a.empId).toLowerCase() === empLower && normalizeDateToYmd(a.date).startsWith(todayMonthPrefix)
  );
  const todayGraceMap = empObj ? buildMonthlyGraceMap(empObj, todayMonthAtt, graceMinutes) : null;
  const graceUsedThisMonth = Math.min(3, todayGraceMap?.usedByMonth?.[todayMonthPrefix] || 0);
  const lateInfo =
    todayRec && (todayRec.status === 'PRESENT' || todayRec.status === 'HALF_DAY')
      ? evaluateShiftLateInfo(empObj, todayRec, graceMinutes, { graceMap: todayGraceMap })
      : null;

  let statusBadgeHtml = `<span class="badge badge-warning">${escapeHtml(tr('notCheckedIn'))}</span>`;
  if (todayRec?.status === 'PRESENT' || todayRec?.status === 'HALF_DAY') {
    const outPart = todayRec.checkOut ? ` | Out: ${escapeHtml(formatCompactAmPm(todayRec.checkOut))}` : '';
    const lateBadge = lateInfo?.isLate
      ? ` <span class="badge badge-danger" style="margin-left:6px">${escapeHtml(tr('lateLabel'))}</span>`
      : '';
    statusBadgeHtml = `<span class="badge badge-success">${escapeHtml(tr('checkedInBadge', { in: formatCompactAmPm(todayRec.checkIn), out: outPart }))}</span>${lateBadge}`;
  } else if (todayRec?.status === 'LEAVE_OFF') {
    statusBadgeHtml = `<span class="badge badge-danger">${escapeHtml(tr('markedLeaveOffToday'))}</span>`;
  } else if (todayRec?.status === 'WEEK_OFF') {
    statusBadgeHtml = `<span class="badge badge-role">WO</span>`;
  }

  const showSimulator =
    sessionUser.role === ROLES.OWNER || sessionUser.role === ROLES.SUPER_ADMIN;
  const secId = 'punch-card';
  const navCls = getSectionNavClass('punch');

  return `
    <section class="card no-print ${navCls}" data-nav-group="punch" data-section-id="${secId}">
      <div class="card-header">
        <div>
          <h2 class="card-title">${escapeHtml(tr('punchTitle'))}</h2>
          <p class="card-subtitle">
            <strong>${escapeHtml(tr('markedZoneLabel'))}:</strong> ${escapeHtml(g.officeName)}<br />
            ${escapeHtml(g.officeAddress)}<br />
            <span class="mono">(${Number(g.officeLat).toFixed(4)}, ${Number(g.officeLng).toFixed(4)})</span>
            • <strong>${escapeHtml(tr('polygonLabel'))}:</strong> ${escapeHtml(tr('verticesCount', { n: (g.polygonPoints || []).length }))}
            • <strong>${escapeHtml(tr('radiusLabel'))}:</strong> ${g.allowedRadiusMeters}m
            • <strong>Grace:</strong> ${graceMinutes}m (Max 3/mo • Used: ${graceUsedThisMonth}/3)
          </p>
          ${
            isWoToday
              ? `<span class="badge badge-role" style="margin-top:6px;display:inline-flex">${escapeHtml(tr('weekOffTodayBadge'))}</span>`
              : isHolidayToday
              ? `<span class="code-pill code-nh" style="margin-top:6px;display:inline-flex">NH • ${escapeHtml(getHolidayLabel(todayStr, g.holidayLabels))}</span>`
              : ''
          }
        </div>
        <div class="card-header-actions">
          ${statusBadgeHtml}
          ${renderCollapseToggleBtn(secId)}
        </div>
      </div>

      <div class="card-body ${isSectionCollapsed(secId) ? 'is-collapsed' : ''}">
        <div class="punch-actions">
          <button id="btn-live-checkin" type="button" class="btn btn-primary">${escapeHtml(tr('checkInLiveBtn'))}</button>
          <button id="btn-live-checkout" type="button" class="btn btn-secondary">${escapeHtml(tr('checkOutLiveBtn'))}</button>
        </div>

        ${
          showSimulator
            ? `
        <div class="sim-box">
          <div class="sim-box-header">${escapeHtml(tr('gpsTesterHeader'))}</div>
          <div class="form-grid">
            <div class="form-group" style="margin-bottom:0">
              <label for="sim-gps-scenario">${escapeHtml(tr('simScenarioLabel'))}</label>
              <select id="sim-gps-scenario">
                <option value="VALID_INSIDE">${escapeHtml(tr('simValidInside'))}</option>
                <option value="OUTSIDE_ZONE">${escapeHtml(tr('simOutsideZone'))}</option>
                <option value="MOCK_ZERO_ACC">${escapeHtml(tr('simMockZero'))}</option>
                <option value="STALE_FIX">${escapeHtml(tr('simStaleFix'))}</option>
                <option value="TELEPORT_JUMP">${escapeHtml(tr('simTeleport'))}</option>
              </select>
            </div>
            <div class="punch-actions">
              <button id="btn-sim-checkin" type="button" class="btn btn-dark btn-sm">${escapeHtml(tr('testCheckInBtn'))}</button>
              <button id="btn-sim-checkout" type="button" class="btn btn-outline btn-sm">${escapeHtml(tr('testCheckOutBtn'))}</button>
            </div>
          </div>
        </div>
        `
            : ''
        }
      </div>
    </section>
  `;
}

function bindAttendancePunchEvents() {
  const processResult = (result, actionType) => {
    if (result.state) appState = result.state;
    if (result.ok) {
      let msg = tr('punchVerifiedMsg', {
        action: actionType === 'CHECK_OUT' ? 'Check-Out' : 'Check-In',
        dist: result.check.distanceMeters,
      });
      if (result.lateInfo?.isLate) {
        msg += ` (${tr('lateLabel')})`;
      }
      if (result.workedOnWeekOff) {
        msg += ` • +${result.record?.compOffEarned || 1} Comp-Off`;
      }
      showToast(msg, 'success');
    } else {
      showToast(
        actionType === 'CHECK_OUT'
          ? tr('punchRejectedCheckoutMsg', { reason: result.error })
          : tr('punchRejectedMsg', { reason: result.error }),
        'error'
      );
    }
    renderRoot();
  };

  const handleLivePunch = (actionType) => {
    if (!navigator.geolocation) {
      showToast('Geolocation unavailable in browser.', 'error');
      return;
    }
    showToast(tr('acquiringGps'), 'info');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const sample = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp || Date.now(),
          isAutomated: Boolean(navigator.webdriver),
        };
        const result = punchAttendance(appState, sessionUser, sample, actionType);
        syncLiveAction('punchAttendance', {
          empId: sessionUser.id,
          lat: sample.lat,
          lng: sample.lng,
          accuracy: sample.accuracy,
          timestamp: sample.timestamp,
          actionType,
        });
        processResult(result, actionType);
      },
      (err) => {
        showToast(`GPS Error: ${err.message}`, 'error');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleSimPunch = (actionType) => {
    const scenario = document.getElementById('sim-gps-scenario')?.value || 'VALID_INSIDE';
    const { officeLat, officeLng } = appState.geofence;
    const nowMs = Date.now();
    const sample = {
      lat: officeLat + 0.0001,
      lng: officeLng + 0.0001,
      accuracy: 12,
      timestamp: nowMs,
      nowMs,
      isAutomated: false,
    };

    if (scenario === 'OUTSIDE_ZONE') {
      sample.lat = officeLat + 0.002; // ~222m outside marked polygon & 60m radius
      sample.lng = officeLng + 0.0005;
      sample.accuracy = 15;
    } else if (scenario === 'MOCK_ZERO_ACC') {
      sample.accuracy = 0;
    } else if (scenario === 'STALE_FIX') {
      sample.timestamp = nowMs - 300000;
    } else if (scenario === 'TELEPORT_JUMP') {
      const empLower = String(sessionUser.id).toLowerCase();
      const prev = (appState.auditLogs || []).find(
        (a) => String(a.empId).toLowerCase() === empLower && a.antiSpoofStatus === 'VERIFIED'
      );
      if (prev) {
        sample.timestamp = prev.timestamp + 60000;
        sample.nowMs = sample.timestamp;
        sample.lat = prev.lat + 0.05;
        sample.lng = prev.lng + 0.05;
      } else {
        sample.lat = officeLat + 0.05;
      }
    }

    const result = punchAttendance(appState, sessionUser, sample, actionType);
    processResult(result, actionType);
  };

  document.getElementById('btn-live-checkin')?.addEventListener('click', () => handleLivePunch('CHECK_IN'));
  document.getElementById('btn-live-checkout')?.addEventListener('click', () => handleLivePunch('CHECK_OUT'));
  document.getElementById('btn-sim-checkin')?.addEventListener('click', () => handleSimPunch('CHECK_IN'));
  document.getElementById('btn-sim-checkout')?.addEventListener('click', () => handleSimPunch('CHECK_OUT'));
}

/* ==================== TWO SEPARATE LOG SECTIONS ==================== */
function formatCleanStatusBadge(cat) {
  if (cat === 'PRESENT') return `<span class="badge badge-success">${escapeHtml(tr('statusPresent'))}</span>`;
  if (cat === 'NH') return `<span class="code-pill code-nh">NH</span>`;
  if (cat === 'CO') return `<span class="badge badge-role">Comp-Off (CO)</span>`;
  if (cat === 'BL') return `<span class="code-pill code-bl">BL (Birthday)</span>`;
  if (cat === 'AL') return `<span class="code-pill code-al">AL (Anniv)</span>`;
  if (cat === 'EL') return `<span class="badge badge-role">${escapeHtml(tr('statusEL'))}</span>`;
  if (cat === 'SL') return `<span class="badge badge-warning">${escapeHtml(tr('statusSL'))}</span>`;
  return `<span class="badge badge-danger">${escapeHtml(tr('statusLeaveOff'))}</span>`;
}

function formatMatrixCodeBadge(cat) {
  if (cat === 'PRESENT') return `<span class="code-pill code-p">P</span>`;
  if (cat === 'HALF_DAY') return `<span class="code-pill code-hd">HD</span>`;
  if (cat === 'WEEK_OFF') return `<span class="code-pill code-wo">WO</span>`;
  if (cat === 'NH') return `<span class="code-pill code-nh">NH</span>`;
  if (cat === 'CO') return `<span class="code-pill code-co">CO</span>`;
  if (cat === 'BL') return `<span class="code-pill code-bl">BL</span>`;
  if (cat === 'AL') return `<span class="code-pill code-al">AL</span>`;
  if (cat === 'EL') return `<span class="code-pill code-el">EL</span>`;
  if (cat === 'SL') return `<span class="code-pill code-sl">SL</span>`;
  return `<span class="code-pill code-l">L</span>`;
}

function renderAttendanceStatusLogSection(allowShow, onlySelf = false) {
  if (!allowShow) return '';
  const empLower = String(sessionUser.id).toLowerCase();
  const { year, month } = parseActiveYearMonth();
  const daysInMonth = getDaysInMonth(year, month);
  const todayStr = getLocalTodayYmd();
  const graceMinutes = Number(appState.geofence?.gracePeriodMinutes ?? 15);
  const holidays = parseHolidayDates(appState.geofence?.holidays);
  const holidayLabels = appState.geofence?.holidayLabels || {};
  const allSubjects = getReportSubjectUsers();
  const subjects = onlySelf
    ? allSubjects.filter((e) => String(e.id).toLowerCase() === empLower)
    : allSubjects;

  const dayNumbers = Array.from({ length: daysInMonth }, (_, i) => i + 1);

  const subjectRows = subjects.map((emp) => {
    const empIdKey = String(emp.id).toLowerCase();
    const empLeaves = appState.leaves
      .filter((l) => String(l.empId).toLowerCase() === empIdKey)
      .map((l) => ({
        ...l,
        startDate: normalizeDateToYmd(l.startDate),
        endDate: normalizeDateToYmd(l.endDate || l.startDate),
      }));
    const empAttMap = new Map();
    appState.attendance.forEach((a) => {
      if (String(a.empId).toLowerCase() === empIdKey) {
        const ymd = normalizeDateToYmd(a.date);
        if (ymd.startsWith(activeMonthStr)) {
          empAttMap.set(ymd, { ...a, date: ymd });
        }
      }
    });
    const empMonthGraceMap = buildMonthlyGraceMap(emp, Array.from(empAttMap.values()), graceMinutes);
    const graceUsedInMonth = Math.min(3, empMonthGraceMap.usedByMonth[activeMonthStr] || 0);

    let countP = 0;
    let countHD = 0;
    let countWO = 0;
    let countNH = 0;
    let countL = 0;
    let countEL = 0;
    let countSL = 0;
    let countCO = 0;
    let countBL = 0;
    let countAL = 0;
    let countLate = 0;
    let totalLateMinutes = 0;

    const dayCells = dayNumbers.map((d) => {
      const dateStr = `${activeMonthStr}-${String(d).padStart(2, '0')}`;
      const rec = empAttMap.get(dateStr);
      const approvedLeave = empLeaves.find(
        (l) => l.status === 'APPROVED' && l.startDate <= dateStr && l.endDate >= dateStr
      );
      const scheduledWo = isScheduledWeekOffDate(emp, dateStr);
      const isHoliday = holidays.includes(dateStr);
      const graceEntry = empMonthGraceMap.byDate.get(dateStr) || null;
      const resolved = resolveDayAttendanceCell(emp, dateStr, rec, approvedLeave, {
        todayStr,
        holidays,
        holidayLabels,
        graceMinutes,
        graceEntry,
      });

      if (resolved.empty) {
        return { dateStr, empty: true };
      }
      if (!rec && !approvedLeave) {
        if (resolved.category === 'NH') countNH += 1;
        else if (resolved.category === 'WEEK_OFF') countWO += 1;
        else if (resolved.category === 'BL') countBL += 1;
        else if (resolved.category === 'AL') countAL += 1;
        else countL += 1;
        return resolved;
      }

      const category = resolved.category;
      const isHalf =
        category === 'HALF_DAY' ||
        rec?.durationUnits === 0.5 ||
        (approvedLeave && Number(approvedLeave.days) === 0.5);
      const unitWeight = isHalf ? 0.5 : 1;
      if (category === 'PRESENT') countP += unitWeight;
      else if (category === 'HALF_DAY') countHD += 1;
      else if (category === 'WEEK_OFF') countWO += 1;
      else if (category === 'NH') countNH += 1;
      else if (category === 'CO') countCO += unitWeight;
      else if (category === 'BL') countBL += unitWeight;
      else if (category === 'AL') countAL += unitWeight;
      else if (category === 'EL') countEL += unitWeight;
      else if (category === 'SL') countSL += unitWeight;
      else countL += unitWeight;

      const inTime = rec?.checkIn || '';
      const outTime = rec?.checkOut || '';
      const shiftHint = rec?.shiftCode ? `Shift: ${rec.shiftCode}` : '';
      const lateInfo = evaluateShiftLateInfo(
        emp,
        { ...(rec || {}), status: category, checkIn: inTime },
        graceMinutes,
        { graceEntry }
      );
      if (lateInfo.isLate) {
        countLate += 1;
        totalLateMinutes += lateInfo.lateMinutes;
      }
      const earnedCompOff =
        (category === 'PRESENT' || category === 'HALF_DAY') &&
        !isExplicitNoCompOffRecord(rec) &&
        (rec?.workedOnWeekOff === true || Number(rec?.compOffEarned || 0) > 0 || scheduledWo || isHoliday);

      return {
        dateStr,
        empty: false,
        category,
        unitLabel: isHalf && category !== 'HALF_DAY' ? '0.5d' : '',
        titleText: shiftHint,
        inTime,
        outTime,
        isLate: lateInfo.isLate,
        lateMinutes: lateInfo.lateMinutes,
        earnedCompOff,
        autoWeekOff: false,
      };
    });

    return {
      emp,
      countP,
      countHD,
      countWO,
      countNH,
      countL,
      countEL,
      countSL,
      countCO,
      countBL,
      countAL,
      countLate,
      totalLateMinutes,
      graceUsedInMonth,
      dayCells,
    };
  });

  const canManualOverride =
    [ROLES.COORDINATOR, ROLES.MANAGER, ROLES.SENIOR_MANAGER, ROLES.OWNER, ROLES.SUPER_ADMIN].includes(
      sessionUser?.role
    ) &&
    (sessionUser.role === ROLES.SUPER_ADMIN ||
      sessionUser.role === ROLES.OWNER ||
      hasPermission(appState, sessionUser.role, 'canApproveLeaves') ||
      hasPermission(appState, sessionUser.role, 'canManageEmployees'));
  const overrideTargets = appState.employees.filter((e) => ATTENDANCE_TRACKED_ROLES.includes(e.role));
  const todayDefaultYmd = getLocalTodayYmd();
  const overrideDefaultDate = todayDefaultYmd.startsWith(activeMonthStr)
    ? todayDefaultYmd
    : `${activeMonthStr}-01`;
  const recentOverrides = (appState.auditLogs || [])
    .filter((l) => l.actionType === 'MANUAL_OVERRIDE')
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
    .slice(0, 8);

  const weekdayShort = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const dayHeaders = dayNumbers.map((d) => {
    const dow = new Date(year, month - 1, d).getDay();
    return { d, dowLabel: weekdayShort[dow] };
  });

  const secId = 'att-status-log';
  const navCls = getSectionNavClass('reports');
  const currentUserCardRows = subjectRows.filter(
    (row) => String(row.emp.id).toLowerCase() === empLower
  );
  const currentUserCode = getEmployeeDisplayCode(sessionUser, appState.employees);

  return `
    <section class="card no-print ${navCls}" data-nav-group="reports" data-section-id="${secId}">
      <div class="card-header">
        <div>
          <h2 class="card-title">${escapeHtml(tr('attendanceStatusLogTitle'))} (${escapeHtml(activeMonthStr)})</h2>
          <p class="card-subtitle">${escapeHtml(tr('attendanceStatusLogSub'))} • P = Present, HD = Half Day, WO = Week Off (Auto), NH = National Holiday, CO = Comp-Off, BL/AL = Birthday/Anniv (Fixed Paid), L = Leave/Off, EL = Earn Leave, SL = Sick Leave • Grace: ${graceMinutes}m</p>
        </div>
        <div class="card-header-actions">
          ${renderCollapseToggleBtn(secId)}
        </div>
      </div>

      <div class="card-body ${isSectionCollapsed(secId) ? 'is-collapsed' : ''}">
        <div class="att-log-mobile-cards">
          ${
            currentUserCardRows.length
              ? currentUserCardRows
                  .map((row) => {
                    const recentMarked = row.dayCells.filter((c) => !c.empty).slice(-5).reverse();
                    const rowCode = getEmployeeDisplayCode(row.emp, appState.employees);
                    return `
                  <div class="att-mobile-card">
                    <div class="att-mobile-card-top">
                      <div>
                        <strong>${escapeHtml(row.emp.name)}</strong>
                        <span class="mono" style="font-size:0.75rem;color:var(--text-muted)">(${escapeHtml(rowCode)})</span>
                      </div>
                      <span class="mono" style="font-size:0.74rem;color:var(--text-muted)">${escapeHtml(row.emp.shiftStart || '09:30')}–${escapeHtml(row.emp.shiftEnd || '18:30')} • WO: ${escapeHtml(row.emp.weekOffDay || 'None')}</span>
                    </div>
                    <div class="att-mobile-card-bottom">
                      <span><span class="code-pill code-p">P ${row.countP}</span> <span class="code-pill code-hd">HD ${row.countHD}</span> <span class="code-pill code-wo">WO ${row.countWO}</span>${row.countNH ? ` <span class="code-pill code-nh">NH ${row.countNH}</span>` : ''} <span class="code-pill code-l">L ${row.countL}</span> <span class="code-pill code-el">EL ${row.countEL}</span> <span class="code-pill code-sl">SL ${row.countSL}</span>${row.countCO ? ` <span class="code-pill code-co">CO ${row.countCO}</span>` : ''}${row.countBL ? ` <span class="code-pill code-bl">BL ${row.countBL}</span>` : ''}${row.countAL ? ` <span class="code-pill code-al">AL ${row.countAL}</span>` : ''}${row.countLate ? ` <span class="late-pill">${tr('lateLabel')} ${row.countLate}</span>` : ''}</span>
                    </div>
                    ${
                      recentMarked.length
                        ? `<div class="att-mobile-times">${recentMarked
                            .map(
                              (c) =>
                                `${escapeHtml(c.dateStr.slice(8))}: ${formatMatrixCodeBadge(c.category)}${c.inTime ? ` ${escapeHtml(formatCompactAmPm(c.inTime))}` : ''}${c.isLate ? `<span class="late-pill">${escapeHtml(tr('lateLabel'))}</span>` : ''}${c.earnedCompOff ? '<span class="compoff-pill">+CO</span>' : ''}`
                            )
                            .join(' • ')}</div>`
                        : ''
                    }
                  </div>
                `;
                  })
                  .join('')
              : `
                <div class="att-mobile-card">
                  <div class="att-mobile-card-top">
                    <div>
                      <strong>${escapeHtml(formatUiDisplayName(sessionUser.name, sessionUser.role))}</strong>
                      <span class="mono" style="font-size:0.75rem;color:var(--text-muted)">(${escapeHtml(currentUserCode)})</span>
                    </div>
                    ${
                      formatUiRoleLabel(sessionUser.role, '')
                        ? `<span class="badge badge-role">${escapeHtml(formatUiRoleLabel(sessionUser.role, ''))}</span>`
                        : ''
                    }
                  </div>
                  <div style="font-size:0.8rem;color:var(--text-muted)">${escapeHtml(tr('ownerMonitoringNotice'))}</div>
                </div>
              `
          }
        </div>

        <div class="att-log-desktop-matrix table-wrap">
          <table class="matrix-table">
            <thead>
              <tr>
                <th class="matrix-sticky-col">${escapeHtml(tr('colEmployee'))}</th>
                ${dayHeaders
                  .map(
                    (h) =>
                      `<th class="matrix-day-head"><div>${h.d}</div><div class="matrix-dow">${h.dowLabel}</div></th>`
                  )
                  .join('')}
                <th>P</th>
                <th>HD</th>
                <th>WO</th>
                <th>CO</th>
                <th>L</th>
                <th>EL</th>
                <th>SL</th>
                <th>Late</th>
              </tr>
            </thead>
            <tbody>
              ${
                subjectRows.length
                  ? subjectRows
                      .map(
                        (row) => {
                          const rowCode = getEmployeeDisplayCode(row.emp, appState.employees);
                          return `
                        <tr>
                          <td class="matrix-sticky-col">
                            <strong>${escapeHtml(row.emp.name)}</strong>
                            <div class="mono" style="font-size:0.7rem;color:var(--text-muted)">${escapeHtml(rowCode)} • ${escapeHtml(row.emp.shiftStart || '09:30')}</div>
                          </td>
                          ${row.dayCells
                            .map((cell) => {
                              if (cell.empty) {
                                return `<td class="matrix-cell matrix-empty">-</td>`;
                              }
                              const inCompact = cell.inTime ? formatCompactAmPm(cell.inTime) : '-';
                              const outCompact = cell.outTime ? formatCompactAmPm(cell.outTime) : '-';
                              const lateTitle = cell.isLate ? ` title="Late"` : cell.titleText ? ` title="${escapeHtml(cell.titleText)}"` : '';
                              return `
                                <td class="matrix-cell"${lateTitle}>
                                  <div>${formatMatrixCodeBadge(cell.category)} ${cell.unitLabel ? `<span class="matrix-unit">${escapeHtml(cell.unitLabel)}</span>` : ''}${cell.earnedCompOff ? `<span class="compoff-pill">+CO</span>` : ''}</div>
                                  ${
                                    cell.inTime || cell.outTime
                                      ? `<div class="matrix-time ${cell.isLate ? 'late-text' : ''}">${escapeHtml(inCompact)}/${escapeHtml(outCompact)}</div>`
                                      : ''
                                  }
                                </td>
                              `;
                            })
                            .join('')}
                          <td><span class="code-pill code-p">${row.countP}</span></td>
                          <td><span class="code-pill code-hd">${row.countHD}</span></td>
                          <td><span class="code-pill code-wo">${row.countWO}</span></td>
                          <td><span class="code-pill code-co">${row.countCO}</span></td>
                          <td><span class="code-pill code-l">${row.countL}</span></td>
                          <td><span class="code-pill code-el">${row.countEL}</span></td>
                          <td><span class="code-pill code-sl">${row.countSL}</span></td>
                          <td>${row.countLate > 0 ? `<span class="late-pill">${row.countLate} (${row.totalLateMinutes}m)</span>` : '<span style="color:var(--text-muted)">0</span>'}</td>
                        </tr>
                      `;
                        }
                      )
                      .join('')
                  : `<tr><td colspan="${daysInMonth + 9}" style="color:var(--text-muted)">${escapeHtml(tr('noRecordsMonth', { ym: activeMonthStr }))}</td></tr>`
              }
            </tbody>
          </table>
        </div>
        ${
          canManualOverride && overrideTargets.length
            ? `
          <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border)">
            <h3 style="margin:0 0 8px;font-size:0.95rem">Manual Attendance / Leave Status Update (Coordinator &amp; Above)</h3>
            <p style="margin:0 0 10px;font-size:0.82rem;color:var(--text-muted)">Override kisi employee ki date ka status (<strong>P</strong> = Present, <strong>HD</strong> = Half Day, <strong>L</strong> = Leave/Absent, <strong>WO</strong> = Week Off) reason ke saath (audit log automatically save hoga).</p>
            <form id="manual-att-form" class="form-grid" style="margin-bottom:10px">
              <div class="form-group" style="margin-bottom:0">
                <label for="manual-att-emp">${escapeHtml(tr('colEmployee'))}</label>
                <select id="manual-att-emp" required>
                  ${overrideTargets
                    .map(
                      (e) =>
                        `<option value="${escapeHtml(e.id)}">${escapeHtml(e.name)} (${escapeHtml(getEmployeeDisplayCode(e, appState.employees))}) — ${escapeHtml(e.role)}</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div class="form-group" style="margin-bottom:0">
                <label for="manual-att-date">${escapeHtml(tr('colDate'))}</label>
                <input id="manual-att-date" type="date" value="${escapeHtml(overrideDefaultDate)}" required />
              </div>
              <div class="form-group" style="margin-bottom:0">
                <label for="manual-att-status">New Status</label>
                <select id="manual-att-status" required>
                  <option value="PRESENT">Present (P)</option>
                  <option value="HALF_DAY">Half Day (HD — 0.5d Cut)</option>
                  <option value="LEAVE_OFF">Leave / Absent (L — 1d Cut)</option>
                  <option value="WEEK_OFF">Week Off (WO — Paid)</option>
                </select>
              </div>
              <div class="form-group" style="margin-bottom:0">
                <label for="manual-att-reason">Reason (Audit Note)</label>
                <input id="manual-att-reason" type="text" placeholder="e.g. Approved half day / correction" required />
              </div>
              <div class="punch-actions">
                <button id="manual-att-submit" type="submit" class="btn btn-primary">Update Status</button>
              </div>
            </form>
            ${
              recentOverrides.length
                ? `<div style="font-size:0.78rem;color:var(--text-muted)">
                    <strong>Recent Manual Overrides:</strong>
                    ${recentOverrides
                      .map((ov) => {
                        const tEmp = appState.employees.find(
                          (e) => String(e.id).toLowerCase() === String(ov.empId || '').toLowerCase()
                        );
                        const lbl = tEmp ? `${tEmp.name} (${getEmployeeDisplayCode(tEmp, appState.employees)})` : ov.empId;
                        const detail = Array.isArray(ov.reasons) ? ov.reasons.join('; ') : String(ov.reasons || '');
                        return `<div style="margin-top:3px">• <span class="mono">${escapeHtml(ov.date)}</span> — <strong>${escapeHtml(lbl)}</strong>: ${escapeHtml(detail)}</div>`;
                      })
                      .join('')}
                  </div>`
                : ''
            }
          </div>
        `
            : ''
        }
      </div>
    </section>
  `;
}

function renderAntiSpoofAuditLogSection(allowShow, onlySelf = false) {
  if (!allowShow) return '';
  const empMap = buildAllUsersMap();
  const empLower = String(sessionUser.id).toLowerCase();
  const sadmId = String(appState.superAdminAuth?.id || '').toLowerCase();

  const logs = [...(appState.auditLogs || [])]
    .filter((log) => {
      const logEmpLower = String(log.empId || '').toLowerCase();
      if (sadmId && logEmpLower === sadmId) return false;
      if (!empMap.has(logEmpLower)) return false;
      if (!log.date?.startsWith(activeMonthStr)) return false;
      if (onlySelf && logEmpLower !== empLower) return false;
      return true;
    })
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
    .slice(0, 50);

  const secId = 'anti-spoof-log';
  const navCls = getSectionNavClass('reports');

  return `
    <section class="card no-print ${navCls}" data-nav-group="reports" data-section-id="${secId}">
      <div class="card-header">
        <div>
          <h2 class="card-title">${escapeHtml(tr('antiSpoofAuditLogTitle'))}</h2>
          <p class="card-subtitle">${escapeHtml(tr('antiSpoofAuditLogSub'))}</p>
        </div>
        <div class="card-header-actions">
          ${renderCollapseToggleBtn(secId)}
        </div>
      </div>
      <div class="card-body ${isSectionCollapsed(secId) ? 'is-collapsed' : ''}">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${escapeHtml(tr('colEmployee'))}</th>
              <th>${escapeHtml(tr('colDate'))}</th>
              <th>${escapeHtml(tr('colDistance'))}</th>
              <th>${escapeHtml(tr('colAccuracy'))}</th>
              <th>${escapeHtml(tr('colPolygon'))}</th>
              <th>${escapeHtml(tr('colSpoofStatus'))}</th>
              <th>${escapeHtml(tr('colAuditDetails'))}</th>
            </tr>
          </thead>
          <tbody>
            ${
              logs.length
                ? logs
                    .map((log) => {
                      const emp = empMap.get(String(log.empId).toLowerCase());
                      const empCode = emp ? getEmployeeDisplayCode(emp, appState.employees) : log.empId;
                      return `
                      <tr>
                        <td><strong>${escapeHtml(emp?.name || log.empId)}</strong> <span class="mono">(${escapeHtml(empCode)})</span></td>
                        <td class="mono">${escapeHtml(log.date)} (${escapeHtml(log.actionType || 'PUNCH')})</td>
                        <td>${log.distanceMeters != null ? `${log.distanceMeters}m` : '-'}</td>
                        <td>${log.accuracy != null ? `${log.accuracy}m` : '-'}</td>
                        <td>
                          <span class="badge ${log.insidePolygon ? 'badge-success' : 'badge-danger'}">
                            ${escapeHtml(log.insidePolygon ? tr('insideZone') : tr('outsideZone'))}
                          </span>
                        </td>
                        <td>
                          <span class="badge ${log.antiSpoofStatus === 'VERIFIED' ? 'badge-success' : 'badge-danger'}">
                            ${escapeHtml(log.antiSpoofStatus === 'VERIFIED' ? tr('statusVerified') : tr('statusBlocked'))}
                          </span>
                        </td>
                        <td>${escapeHtml((log.reasons || []).join('; ') || '-')}</td>
                      </tr>
                    `;
                    })
                    .join('')
                : `<tr><td colspan="7" style="color:var(--text-muted)">${escapeHtml(tr('noRecordsMonth', { ym: activeMonthStr }))}</td></tr>`
            }
          </tbody>
        </table>
      </div>
      </div>
    </section>
  `;
}

/* ==================== UPLOAD QUEUE, PASSWORD STRENGTH, ONBOARDING CARD & DEMO CHECKLIST ==================== */
function renderUploadQueueItemsHtml(queueKey) {
  const list = uploadQueues[queueKey] || [];
  if (!list.length) return '';
  return list
    .map((item) => {
      const pct = Math.max(0, Math.min(100, Math.round(item.progress || 0)));
      const barCls = item.status === 'done' ? 'is-done' : item.status === 'error' ? 'is-error' : '';
      const pillCls = item.status === 'done' ? 'is-done' : item.status === 'error' ? 'is-error' : '';
      const statusText =
        item.status === 'done'
          ? 'Ready / Attached'
          : item.status === 'error'
          ? item.error || 'Connection lost — click Retry'
          : `Uploading ${pct}%`;
      return `
        <div class="upload-file-row" data-upload-id="${escapeHtml(item.id)}">
          <div class="upload-file-head">
            <span class="upload-file-name">${escapeHtml(item.name)}</span>
            <span class="upload-file-meta">
              <span>${escapeHtml(item.sizeLabel || '')}</span>
              ${
                item.status === 'error'
                  ? `<button type="button" class="btn-xs btn-mail" data-upload-retry="${escapeHtml(item.id)}" data-upload-queue="${escapeHtml(queueKey)}">Retry</button>`
                  : ''
              }
              <button type="button" class="btn-xs" data-upload-remove="${escapeHtml(item.id)}" data-upload-queue="${escapeHtml(queueKey)}" aria-label="Remove file">✕</button>
            </span>
          </div>
          <div class="upload-progress-track">
            <div class="upload-progress-bar ${barCls}" style="width:${pct}%"></div>
          </div>
          <div class="upload-status-row">
            <span class="upload-status-pill ${pillCls}">${escapeHtml(statusText)}</span>
            ${
              item.status === 'uploading'
                ? `<span style="color:#64748b">${pct}%</span>`
                : ''
            }
          </div>
        </div>
      `;
    })
    .join('');
}

function renderUploadDropzoneHtml(queueKey, title, hint) {
  return `
    <div class="upload-widget" data-upload-widget="${escapeHtml(queueKey)}">
      <div class="upload-dropzone" data-upload-drop="${escapeHtml(queueKey)}" tabindex="0" role="button" aria-label="${escapeHtml(title)}">
        <div class="upload-dropzone-title">📎 ${escapeHtml(title)}</div>
        <div class="upload-dropzone-hint">${escapeHtml(hint)}</div>
        <input type="file" id="upload-input-${escapeHtml(queueKey)}" class="hidden" multiple accept=".png,.jpg,.jpeg,.webp,.pdf" />
      </div>
      <div id="upload-queue-${escapeHtml(queueKey)}" class="upload-queue-list">
        ${renderUploadQueueItemsHtml(queueKey)}
      </div>
    </div>
  `;
}

function startUploadItemProgress(queueKey, itemId, queueContainer) {
  const step = () => {
    const list = uploadQueues[queueKey] || [];
    const item = list.find((it) => it.id === itemId);
    if (!item || item.status !== 'uploading') return;
    const isOfflineSim = /offline/i.test(item.name) && !item.retried;
    const nextPct = Math.min(100, (item.progress || 0) + 34);
    if (isOfflineSim && nextPct >= 60) {
      item.progress = 55;
      item.status = 'error';
      item.error = 'Upload paused — click Retry';
      if (queueContainer) queueContainer.innerHTML = renderUploadQueueItemsHtml(queueKey);
      return;
    }
    item.progress = nextPct;
    if (nextPct >= 100) {
      item.status = 'done';
      item.error = '';
    }
    if (queueContainer) queueContainer.innerHTML = renderUploadQueueItemsHtml(queueKey);
    if (item.status === 'uploading') {
      setTimeout(step, 110);
    }
  };
  setTimeout(step, 90);
}

function enqueueFilesForUpload(queueKey, files, queueContainer) {
  const arr = Array.from(files || []);
  if (!arr.length) return;
  const list = uploadQueues[queueKey];
  arr.forEach((f) => {
    const check = validateUploadAttachmentFile(f);
    if (!check.ok) {
      showToast(check.error, 'error');
      return;
    }
    if (list.length >= 4) {
      showToast('Maximum 4 attachments allowed per entry.', 'error');
      return;
    }
    const item = {
      id: `UP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: f.name,
      size: f.size,
      sizeLabel: check.sizeLabel || formatUploadSize(f.size),
      ext: check.ext,
      progress: 12,
      status: 'uploading',
      retried: false,
      error: '',
    };
    list.push(item);
    startUploadItemProgress(queueKey, item.id, queueContainer);
  });
  if (queueContainer) queueContainer.innerHTML = renderUploadQueueItemsHtml(queueKey);
}

function bindUploadDropzoneEvents(queueKey) {
  const dropzone = document.querySelector(`[data-upload-drop="${queueKey}"]`);
  const input = document.getElementById(`upload-input-${queueKey}`);
  const queueContainer = document.getElementById(`upload-queue-${queueKey}`);
  if (!dropzone || !input || !queueContainer) return;

  dropzone.addEventListener('click', () => input.click());
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      input.click();
    }
  });
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('is-dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragover');
    enqueueFilesForUpload(queueKey, e.dataTransfer?.files, queueContainer);
  });
  input.addEventListener('change', (e) => {
    enqueueFilesForUpload(queueKey, e.target.files, queueContainer);
    input.value = '';
  });

  queueContainer.addEventListener('click', (e) => {
    const removeBtn = e.target.closest('[data-upload-remove]');
    if (removeBtn) {
      const id = removeBtn.getAttribute('data-upload-remove');
      uploadQueues[queueKey] = (uploadQueues[queueKey] || []).filter((it) => it.id !== id);
      queueContainer.innerHTML = renderUploadQueueItemsHtml(queueKey);
      return;
    }
    const retryBtn = e.target.closest('[data-upload-retry]');
    if (retryBtn) {
      const id = retryBtn.getAttribute('data-upload-retry');
      const item = (uploadQueues[queueKey] || []).find((it) => it.id === id);
      if (item) {
        item.status = 'uploading';
        item.progress = 20;
        item.retried = true;
        item.error = '';
        queueContainer.innerHTML = renderUploadQueueItemsHtml(queueKey);
        startUploadItemProgress(queueKey, item.id, queueContainer);
      }
    }
  });
}

function renderPasswordStrengthHtml(pwValue = '', inputId = '') {
  const res = estimatePasswordStrength(pwValue);
  const pct = pwValue ? Math.round(res.fill * 100) : 0;
  return `
    <div class="pw-strength-head">
      <span class="pw-strength-level level-${res.level}">Strength: ${pwValue ? escapeHtml(res.label) : 'Enter password'}</span>
      ${pwValue ? `<span style="color:#64748b">Est. crack: ${escapeHtml(res.crack)}</span>` : '<span style="color:#64748b">Min 6 chars required</span>'}
    </div>
    <div class="pw-strength-track">
      <div class="pw-strength-fill level-${res.level}" style="width:${pct}%"></div>
    </div>
    <div class="pw-strength-rules">
      ${PASSWORD_STRENGTH_RULES.map(
        (r) => `<span class="pw-rule-chip ${res.rules[r.id] ? 'is-pass' : ''}">${res.rules[r.id] ? '✓ ' : ''}${escapeHtml(r.short)}</span>`
      ).join('')}
      <button type="button" class="pw-suggest-btn" data-pw-suggest="${escapeHtml(inputId)}">Suggest</button>
    </div>
  `;
}

function bindPasswordStrengthWidget(inputId, boxId) {
  const inputEl = document.getElementById(inputId);
  const boxEl = document.getElementById(boxId);
  if (!inputEl || !boxEl) return;
  const refresh = () => {
    boxEl.innerHTML = renderPasswordStrengthHtml(inputEl.value, inputId);
  };
  if (inputEl.dataset.pwStrengthBound !== '1') {
    inputEl.dataset.pwStrengthBound = '1';
    inputEl.addEventListener('input', refresh);
  }
  if (boxEl.dataset.pwSuggestBound !== '1') {
    boxEl.dataset.pwSuggestBound = '1';
    boxEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pw-suggest]');
      if (!btn) return;
      const suggested = suggestStrongPassword();
      inputEl.value = suggested;
      inputEl.type = 'text';
      const toggleBtn = inputEl.parentElement?.querySelector('.pw-toggle-btn');
      if (toggleBtn) {
        toggleBtn.textContent = 'Hide';
        toggleBtn.setAttribute('aria-pressed', 'true');
      }
      refresh();
      showToast('Strong password generated — please note or share securely.', 'info');
    });
  }
  refresh();
}

function renderStaffOnboardingCardHtml(empInput = {}) {
  const card = buildStaffProfileCardSummary(empInput, appState.employees);
  const deptBadges = (card.departments || [])
    .slice(0, 4)
    .map((d) => `<span class="badge badge-role" style="margin:2px 4px 2px 0">${escapeHtml(d)}</span>`)
    .join('');
  return `
    <div class="staff-profile-card">
      <div class="spc-cover">
        <span>Staff Onboarding Card</span>
        <span>${escapeHtml(card.shplEmpId)}</span>
      </div>
      <div class="spc-avatar-wrap">
        <div class="spc-avatar">${escapeHtml(card.initials || 'NS')}</div>
        <span class="spc-verified">${escapeHtml(card.empCode)}</span>
      </div>
      <div class="spc-body">
        <div class="spc-name">${escapeHtml(card.name)}</div>
        <div class="spc-role-line">${escapeHtml(card.role)} • ${escapeHtml(card.displayId)}</div>
        <div style="margin-top:6px">${deptBadges}</div>
        <div class="spc-meta-grid">
          <div>
            <div class="spc-meta-label">Shift Timing</div>
            <div class="spc-meta-val">${escapeHtml(card.shiftLabel)}</div>
          </div>
          <div>
            <div class="spc-meta-label">Week Off (WO)</div>
            <div class="spc-meta-val">${escapeHtml(card.weekOffDay)}</div>
          </div>
          <div>
            <div class="spc-meta-label">Date of Joining</div>
            <div class="spc-meta-val">${escapeHtml(card.joinDateFormatted)}</div>
          </div>
          <div>
            <div class="spc-meta-label">Account Mode</div>
            <div class="spc-meta-val">${escapeHtml(resolveEffectiveMode(appState).toUpperCase())}</div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderChecklistReviewSection() {
  const secId = 'room-checklist-demo';
  const allLogs = Array.isArray(appState.roomChecklists) ? appState.roomChecklists : [];
  const therapistCount = allLogs.filter((e) => e.track === 'THERAPIST').length;
  const nurseCount = allLogs.filter((e) => e.track === 'NURSE').length;
  const housekeepingCount = allLogs.filter((e) => e.track === 'HOUSEKEEPING').length;
  const filterKey = ['ALL', 'THERAPIST', 'NURSE', 'HOUSEKEEPING'].includes(activeChecklistReviewFilter)
    ? activeChecklistReviewFilter
    : 'ALL';
  const visibleLogs =
    filterKey === 'ALL' ? allLogs : allLogs.filter((entry) => entry.track === filterKey);

  return `
    <section class="card no-print checklist-review-card" data-nav-group="checklist" data-section-id="${secId}" data-checklist-view="review" id="room-checklist-demo">
      <div class="card-header">
        <div>
          <h2 class="card-title">
            Checklist Submissions Review <span class="demo-pill-badge">DEMO</span>
          </h2>
          <p class="card-subtitle">Manager+ read-only oversight view — track Therapist, Nurse &amp; Housekeeping checklist submissions separately (DEMO).</p>
        </div>
      </div>
      <div class="card-body">
        <div class="grid-4 checklist-review-stats" style="margin-bottom:14px">
          <div class="stat-card">
            <div class="stat-label">Total Submitted</div>
            <div class="stat-value">${allLogs.length}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Therapist Checklists</div>
            <div class="stat-value" style="color:var(--primary)">${therapistCount}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Nurse Checklists</div>
            <div class="stat-value" style="color:var(--success)">${nurseCount}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Housekeeping Checklists</div>
            <div class="stat-value" style="color:#92400e">${housekeepingCount}</div>
          </div>
        </div>

        <div class="checklist-track-tabs" role="tablist">
          ${[
            { id: 'ALL', label: `All (${allLogs.length})` },
            { id: 'THERAPIST', label: `Therapist (${therapistCount})` },
            { id: 'NURSE', label: `Nurse (${nurseCount})` },
            { id: 'HOUSEKEEPING', label: `Housekeeping (${housekeepingCount})` },
          ]
            .map(
              (tb) => `
            <button type="button" class="nav-pill ${filterKey === tb.id ? 'active' : ''}" data-checklist-review-filter="${tb.id}">
              ${escapeHtml(tb.label)}
            </button>
          `
            )
            .join('')}
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Staff Name &amp; ID</th>
                <th>Track / Dept</th>
                <th>Date &amp; Time</th>
                <th>Room / Area</th>
                <th>Checked Items &amp; Notes</th>
                <th>Proof / Attachments</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${
                visibleLogs.length
                  ? visibleLogs
                      .map((entry) => {
                        const empObj = (appState.employees || []).find(
                          (e) => String(e.id || '').toLowerCase() === String(entry.empId || '').toLowerCase()
                        );
                        const empCode = entry.empCode || (empObj ? getEmployeeDisplayCode(empObj, appState.employees) : entry.empId);
                        const timeLabel =
                          entry.submittedTime ||
                          (entry.timestamp
                            ? new Date(entry.timestamp).toLocaleTimeString('en-IN', {
                                hour: '2-digit',
                                minute: '2-digit',
                                hour12: true,
                              })
                            : '');
                        const trackLabel = CHECKLIST_TRACK_LABELS[entry.track] || entry.track || 'Checklist';
                        const itemsList = Array.isArray(entry.checkedItems) ? entry.checkedItems : [];
                        const attachList = Array.isArray(entry.attachments) ? entry.attachments : [];
                        return `
                          <tr>
                            <td>
                              <strong>${escapeHtml(entry.empName || '-')}</strong>
                              <div style="font-size:0.74rem;color:var(--text-muted)">${escapeHtml(empCode || '')}</div>
                            </td>
                            <td>
                              <span class="badge badge-role">${escapeHtml(trackLabel)}</span>
                              ${
                                entry.department
                                  ? `<div style="font-size:0.72rem;color:var(--text-muted);margin-top:2px">${escapeHtml(entry.department)}</div>`
                                  : ''
                              }
                            </td>
                            <td>
                              <div>${escapeHtml(entry.date || '-')}</div>
                              ${
                                timeLabel
                                  ? `<div style="font-size:0.74rem;color:var(--text-muted)">${escapeHtml(timeLabel)}</div>`
                                  : ''
                              }
                            </td>
                            <td>${escapeHtml(entry.roomName || '-')}</td>
                            <td>
                              <ul class="checklist-review-items">
                                ${itemsList.map((it) => `<li>✓ ${escapeHtml(it)}</li>`).join('')}
                              </ul>
                              ${
                                entry.notes
                                  ? `<div style="font-size:0.75rem;color:#334155;margin-top:4px"><strong>Note:</strong> ${escapeHtml(entry.notes)}</div>`
                                  : ''
                              }
                            </td>
                            <td>
                              ${
                                attachList.length
                                  ? attachList
                                      .map(
                                        (a) =>
                                          `<div class="checklist-proof-pill">📎 ${escapeHtml(a.name)}${a.sizeLabel ? ` (${escapeHtml(a.sizeLabel)})` : ''}</div>`
                                      )
                                      .join('')
                                  : '<span style="color:var(--text-muted)">—</span>'
                              }
                            </td>
                            <td><span class="demo-pill-badge">DEMO</span></td>
                          </tr>
                        `;
                      })
                      .join('')
                  : `<tr><td colspan="7" style="color:var(--text-muted)">No Therapist, Nurse, or Housekeeping checklist submissions found for this filter yet.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;
}

function renderRoomChecklistDemoSection() {
  try {
  const accessMode = getChecklistAccessMode(sessionUser);
  if (accessMode === 'none') return '';
  if (accessMode === 'review') {
    return renderChecklistReviewSection();
  }

  const secId = 'room-checklist-demo';
  const allowedTracks = getAllowedChecklistTracksForUser(sessionUser);
  if (!allowedTracks.length) return '';
  const track = allowedTracks.includes(activeChecklistTrack)
    ? activeChecklistTrack
    : allowedTracks[0];
  activeChecklistTrack = track;
  const trackLabel = CHECKLIST_TRACK_LABELS[track] || track;
  const items = DEFAULT_ROOM_CHECKLIST_TEMPLATES?.[track] || [];
  const empLower = String(sessionUser?.id || '').toLowerCase();
  const logs = (Array.isArray(appState.roomChecklists) ? appState.roomChecklists : []).filter(
    (entry) => String(entry.empId || '').toLowerCase() === empLower
  );
  const today = getLocalTodayYmd();
  const defaultRoomVal =
    track === 'NURSE'
      ? 'Procedure Suite A (DEMO)'
      : track === 'HOUSEKEEPING'
      ? 'Reception, Washrooms & Common Area (DEMO)'
      : 'Treatment Room 1 (DEMO)';

  return `
    <section class="card no-print" data-nav-group="checklist" data-section-id="${secId}" data-checklist-view="submit" id="room-checklist-demo">
      <div class="card-header">
        <div>
          <h2 class="card-title">
            ${escapeHtml(trackLabel)} Room Checklist <span class="demo-pill-badge">DEMO</span>
          </h2>
          <p class="card-subtitle">${escapeHtml(trackLabel)} daily room &amp; hygiene checklist (DEMO preview — saved locally for Manager+ review).</p>
        </div>
      </div>
      <div class="card-body">
        <div class="demo-notice-box">
          <strong>DEMO Mode Notice:</strong> Yeh section abhi <strong>DEMO</strong> preview par hai — sirf Therapist, Nurse aur Housekeeping staff checklist fill kar sakte hain, aur Manager+ isko alag review section mein dekh sakte hain.
        </div>

        ${
          allowedTracks.length > 1
            ? `
          <div class="checklist-track-tabs" role="tablist">
            ${allowedTracks
              .map(
                (tk) => `
              <button type="button" class="nav-pill ${track === tk ? 'active' : ''}" data-checklist-track="${escapeHtml(tk)}">
                ${escapeHtml(CHECKLIST_TRACK_LABELS[tk] || tk)} Checklist (DEMO)
              </button>
            `
              )
              .join('')}
          </div>
        `
            : `<div style="margin-bottom:10px"><span class="badge badge-role">Assigned Track: ${escapeHtml(trackLabel)}</span></div>`
        }

        <form id="demo-room-checklist-form">
          <div class="form-grid" style="margin-bottom:10px">
            <div class="form-group" style="margin-bottom:0">
              <label for="demo-checklist-room">Room / Area</label>
              <input id="demo-checklist-room" type="text" value="${escapeHtml(defaultRoomVal)}" required />
            </div>
            <div class="form-group" style="margin-bottom:0">
              <label for="demo-checklist-date">Date</label>
              <input id="demo-checklist-date" type="date" value="${escapeHtml(today)}" required />
            </div>
            <div class="form-group" style="margin-bottom:0;grid-column:1 / -1">
              <label for="demo-checklist-notes">Notes / Observation (Optional)</label>
              <input id="demo-checklist-notes" type="text" placeholder="e.g. All machines sanitised & consumables refilled" />
            </div>
          </div>

          <div class="checklist-item-list">
            ${items
              .map(
                (label, idx) => `
              <label class="checklist-item-row">
                <input type="checkbox" name="demoChecklistItem" value="${escapeHtml(label)}" ${idx === 0 ? 'checked' : ''} />
                <span>${escapeHtml(label)}</span>
              </label>
            `
              )
              .join('')}
          </div>

          <div class="form-group">
            <label>Attach Room Photo / Equipment Proof (Optional DEMO)</label>
            ${renderUploadDropzoneHtml('checklist', 'Drop photo/PDF here or click to attach', 'PNG, JPG, WEBP or PDF • max 5 MB • Supports retry')}
          </div>

          <button type="submit" class="btn btn-primary">Save Checklist Entry (DEMO)</button>
        </form>

        <div class="table-wrap" style="margin-top:16px">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Track</th>
                <th>Room</th>
                <th>Staff</th>
                <th>Checked</th>
                <th>Proof</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${
                logs.length
                  ? logs
                      .slice(0, 6)
                      .map(
                        (entry) => `
                  <tr>
                    <td>${escapeHtml(entry.date)}</td>
                    <td><strong>${escapeHtml(CHECKLIST_TRACK_LABELS[entry.track] || entry.track)}</strong></td>
                    <td>${escapeHtml(entry.roomName)}</td>
                    <td>${escapeHtml(entry.empName)}</td>
                    <td>${Array.isArray(entry.checkedItems) ? entry.checkedItems.length : 0} item(s)</td>
                    <td>${Array.isArray(entry.attachments) && entry.attachments.length ? `${entry.attachments.length} file(s)` : '—'}</td>
                    <td><span class="demo-pill-badge">DEMO</span></td>
                  </tr>
                `
                      )
                      .join('')
                  : '<tr><td colspan="7" style="color:var(--text-muted)">No DEMO room checklist entries recorded yet.</td></tr>'
              }
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;
  } catch (err) {
    console.error('Room checklist render error:', err);
    return '';
  }
}

function bindRoomChecklistDemoEvents() {
  try {
  document.querySelectorAll('[data-checklist-review-filter]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      activeChecklistReviewFilter = btn.getAttribute('data-checklist-review-filter') || 'ALL';
      renderRoot({ preserveScroll: true });
    });
  });

  document.querySelectorAll('[data-checklist-track]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      activeChecklistTrack = btn.getAttribute('data-checklist-track') || 'THERAPIST';
      renderRoot({ preserveScroll: true });
    });
  });

  bindUploadDropzoneEvents('checklist');

  document.getElementById('demo-room-checklist-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const checkedItems = Array.from(
      document.querySelectorAll('#demo-room-checklist-form input[name="demoChecklistItem"]:checked')
    ).map((el) => el.value);
    const doneFiles = (uploadQueues.checklist || []).filter((it) => it.status === 'done');
    const res = submitDemoRoomChecklist(appState, sessionUser, {
      track: activeChecklistTrack,
      roomName: document.getElementById('demo-checklist-room')?.value || '',
      date: document.getElementById('demo-checklist-date')?.value || '',
      notes: document.getElementById('demo-checklist-notes')?.value || '',
      checkedItems,
      attachments: doneFiles,
    });
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    appState = res.state;
    uploadQueues.checklist = [];
    showToast('Room Checklist (DEMO) saved locally.', 'success');
    renderRoot({ preserveScroll: true });
  });
  } catch (err) {
    console.error('Room checklist bind error:', err);
  }
}

/* ==================== STAFF DASHBOARD ==================== */
function renderStaffDashboard() {
  const emp = appState.employees.find(
    (e) => String(e.id).toLowerCase() === String(sessionUser.id).toLowerCase()
  );
  const { year, month } = parseActiveYearMonth();
  const refDate = getReferenceDateForActiveMonth();

  const showBalance = hasPermission(appState, ROLES.STAFF, 'showLeaveBalance');
  const canApplyLeave = hasPermission(appState, ROLES.STAFF, 'canApplyLeave');
  const showSummary = hasPermission(appState, ROLES.STAFF, 'showMonthlySummary');
  const showStatusLog = hasPermission(appState, ROLES.STAFF, 'showAttendanceStatusLog');
  const showAntiSpoof = hasPermission(appState, ROLES.STAFF, 'showAntiSpoofAuditLog');

  const balances = calculateLeaveBalances(
    emp,
    appState.leaves,
    refDate,
    appState.attendance,
    appState.geofence?.holidays || []
  );
  const monthly = calculateMonthlySalaryCut(emp, appState.attendance, appState.leaves, year, month, {
    gracePeriodMinutes: Number(appState.geofence?.gracePeriodMinutes ?? 15),
    holidays: appState.geofence?.holidays || [],
  });
  const myLeaves = filterLeavesForMonth(
    appState.leaves.filter(
      (l) => String(l.empId).toLowerCase() === String(emp.id).toLowerCase()
    ),
    activeMonthStr
  );
  const navTabs = getMobileNavTabs(ROLES.STAFF);
  const summarySecId = 'staff-monthly-summary';
  const summaryNavCls = getSectionNavClass('reports');

  return `
    ${renderMobileNavBar(navTabs)}

    ${renderAttendancePunchSection()}

    ${renderAttendanceRequestSection()}

    ${showBalance ? renderLeaveBalanceSection(balances) : ''}

    ${
      showSummary
        ? `
      <section class="card ${summaryNavCls}" data-nav-group="reports" data-section-id="${summarySecId}">
        <div class="card-header">
          <div>
            <h2 class="card-title">${escapeHtml(tr('monthlySummaryTitle', { ym: activeMonthStr }))}</h2>
            <p class="card-subtitle">${escapeHtml(tr('formulaSubtitle'))}</p>
          </div>
          <div class="card-header-actions">
            <button type="button" class="btn btn-outline btn-sm no-print" data-open-slip="${escapeHtml(emp.id)}">${escapeHtml(tr('salarySlipBtn'))}</button>
            ${renderCollapseToggleBtn(summarySecId)}
          </div>
        </div>
        <div class="card-body ${isSectionCollapsed(summarySecId) ? 'is-collapsed' : ''}">
          <div class="formula-banner">
            ${escapeHtml(tr('formulaBanner', {
              days: monthly.daysInMonth,
              offs: monthly.totalOffs,
              el: monthly.approvedEL,
              sl: monthly.approvedSL,
              cut: monthly.salaryCutDays,
            }))}
          </div>
          <div class="grid-4">
            <div class="stat-card">
              <div class="stat-label">${escapeHtml(tr('presentDaysLabel'))}</div>
              <div class="stat-value">${monthly.presentDays}</div>
            </div>
            <div class="stat-card">
              <div class="stat-label">${escapeHtml(tr('totalOffsLabel'))}</div>
              <div class="stat-value">${monthly.totalOffs}</div>
            </div>
            <div class="stat-card">
              <div class="stat-label">${escapeHtml(tr('approvedElSlLabel'))}</div>
              <div class="stat-value">${monthly.approvedEL} + ${monthly.approvedSL}${monthly.approvedCO ? ` (+${monthly.approvedCO} CO)` : ''}</div>
            </div>
            <div class="stat-card">
              <div class="stat-label">${escapeHtml(tr('salaryCutDaysLabel'))}</div>
              <div class="stat-value" style="color:${monthly.salaryCutDays > 0 ? 'var(--danger)' : 'var(--success)'}">
                ${monthly.salaryCutDays}
              </div>
              <div class="stat-note">${escapeHtml(tr('estDeductionLabel', { amt: monthly.deductionAmount.toLocaleString('en-IN') }))}</div>
            </div>
          </div>
        </div>
      </section>
    `
        : ''
    }

    ${canApplyLeave ? renderApplyLeaveSection(myLeaves) : ''}
    ${activeMobileTab === 'checklist' ? renderRoomChecklistDemoSection() : ''}

    ${renderAttendanceStatusLogSection(showStatusLog, true)}
    ${renderAntiSpoofAuditLogSection(showAntiSpoof, true)}
  `;
}

function renderLeaveBalanceSection(balances) {
  const secId = 'leave-balance';
  const navCls = getSectionNavClass('leaves');
  return `
    <section class="card ${navCls}" data-nav-group="leaves" data-section-id="${secId}">
      <div class="card-header">
        <div>
          <h2 class="card-title">${escapeHtml(tr('leaveBalanceTitle', { year: balances.year }))}</h2>
          <p class="card-subtitle">${escapeHtml(tr('leaveExpiryNote', { year: balances.year, nextYear: balances.year + 1 }))}</p>
        </div>
        <div class="card-header-actions">
          <div class="punch-actions">
            ${
              balances.advanceDebtEL > 0
                ? `<span class="badge badge-danger">${escapeHtml(tr('advanceAdjustedBadge', { days: balances.advanceDebtEL }))}</span>`
                : ''
            }
            ${
              balances.expiredPrevYearEL > 0
                ? `<span class="badge badge-warning">${escapeHtml(tr('expiredPrevElBadge', { days: balances.expiredPrevYearEL }))}</span>`
                : ''
            }
          </div>
          ${renderCollapseToggleBtn(secId)}
        </div>
      </div>
      <div class="card-body ${isSectionCollapsed(secId) ? 'is-collapsed' : ''}">
        <div class="grid-4">
          <div class="stat-card">
            <div class="stat-label">${escapeHtml(tr('elAccruedLabel'))}</div>
            <div class="stat-value">${balances.accruedEL}</div>
            <div class="stat-note">${escapeHtml(tr('elAccruedNote', { max: balances.annualMaxEL }))}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">${escapeHtml(tr('elAvailableLabel'))}</div>
            <div class="stat-value" style="color:var(--primary)">${balances.remainingEL}</div>
            <div class="stat-note">${escapeHtml(tr('approvedUsedNote', { days: balances.usedEL }))}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">${escapeHtml(tr('slAvailableLabel'))}</div>
            <div class="stat-value" style="color:var(--success)">${balances.remainingSL} / ${balances.slQuota}</div>
            <div class="stat-note">${escapeHtml(tr('approvedUsedNote', { days: balances.usedSL }))}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">${escapeHtml(tr('compOffAvailableLabel'))}</div>
            <div class="stat-value" style="color:#5b21b6">${balances.remainingCompOff ?? 0}</div>
            <div class="stat-note">${escapeHtml(tr('compOffNote', { earned: balances.earnedCompOff ?? 0, used: balances.usedCompOff ?? 0 }))}</div>
          </div>
        </div>
        <div class="notice-banner" style="margin-top:12px">
          <strong>Auto Birthday (BL) &amp; Anniversary (AL) Offs (Paid, No Salary Cut, Fixed Date):</strong>
          DOB Off: <strong>${balances.dob ? escapeHtml(balances.dob.slice(5, 10)) : 'Not Set'}</strong>${balances.dob ? ' (Auto on DOB)' : ''} •
          Anniversary Off: <strong>${balances.anniversaryDate ? escapeHtml(balances.anniversaryDate.slice(5, 10)) : 'Not Set'}</strong>${balances.anniversaryDate ? ' (Auto on Date)' : ''}.
          Automatic in attendance &amp; payroll — no apply needed; never shifts on Week Off (WO) or National Holiday (NH).
        </div>
      </div>
    </section>
  `;
}

function buildLeaveTypeOptionsHtml(isSpecial, elAvail, slAvail, coAvail) {
  const selectFallbackLop = elAvail <= 0 && (isSpecial || (slAvail <= 0 && coAvail <= 0));
  return `
    <option value="EL" ${elAvail <= 0 ? 'disabled' : ''}>
      ${escapeHtml(tr('leaveTypeEL'))} (${elAvail})
    </option>
    ${
      !isSpecial
        ? `<option value="SL" ${slAvail <= 0 ? 'disabled' : ''} ${elAvail <= 0 && slAvail > 0 ? 'selected' : ''}>
            ${escapeHtml(tr('leaveTypeSL'))} (${slAvail})
          </option>
          <option value="CO" ${coAvail <= 0 ? 'disabled' : ''} ${elAvail <= 0 && slAvail <= 0 && coAvail > 0 ? 'selected' : ''}>
            ${escapeHtml(tr('leaveTypeCO'))} (${coAvail})
          </option>`
        : ''
    }
    <option value="LWP" ${selectFallbackLop ? 'selected' : ''}>
      ${escapeHtml(tr('leaveTypeLWP'))}
    </option>
  `;
}

function renderApplyLeaveSection(myLeaves) {
  const monthLeaves = filterLeavesForMonth(myLeaves, activeMonthStr);
  const isSpecial = activeLeaveTab === 'SPECIAL_ADVANCE';
  const emp = appState.employees.find(
    (e) => String(e.id).toLowerCase() === String(sessionUser.id).toLowerCase()
  );
  const bal = emp
    ? calculateLeaveBalances(
        emp,
        appState.leaves,
        getReferenceDateForActiveMonth(),
        appState.attendance,
        appState.geofence?.holidays || []
      )
    : { remainingEL: 0, annualRemainingEL: 0, remainingSL: 0, remainingCompOff: 0 };
  const elAvail = isSpecial ? bal.annualRemainingEL : bal.remainingEL;
  const slAvail = bal.remainingSL;
  const coAvail = bal.remainingCompOff ?? 0;
  const bothExhausted = false;
  const secId = 'apply-leave';
  const navCls = getSectionNavClass('leaves');

  return `
    <section class="card no-print ${navCls}" data-nav-group="leaves" data-section-id="${secId}">
      <div class="card-header">
        <div>
          <h2 class="card-title">${escapeHtml(tr('applyLeaveTitle'))} (${escapeHtml(activeMonthStr)})</h2>
          <p class="card-subtitle">${escapeHtml(isSpecial ? tr('specialLeaveSub') : tr('regularLeaveSub'))}</p>
        </div>
        <div class="card-header-actions">
          <div class="leave-mode-tabs" role="tablist">
            <button
              type="button"
              class="nav-pill ${!isSpecial ? 'active' : ''}"
              data-leave-mode-tab="REGULAR"
            >
              ${escapeHtml(tr('regularLeaveTab'))}
            </button>
            <button
              type="button"
              class="nav-pill ${isSpecial ? 'active' : ''}"
              data-leave-mode-tab="SPECIAL_ADVANCE"
            >
              ${escapeHtml(tr('specialLeaveTab'))}
            </button>
          </div>
          ${renderCollapseToggleBtn(secId)}
        </div>
      </div>
      <div class="card-body ${isSectionCollapsed(secId) ? 'is-collapsed' : ''}">
      <div
        id="leave-quota-alert"
        class="alert alert-error ${bothExhausted ? '' : 'hidden'}"
        style="margin-bottom:12px"
      >
        ${escapeHtml(elAvail <= 0 ? tr('elExhaustedMsg') : tr('slExhaustedMsg'))}
      </div>
      <div id="leave-conflict-alert" class="alert alert-error hidden" style="margin-bottom:12px"></div>
      <form id="staff-leave-form" class="form-grid" data-el-avail="${elAvail}" data-sl-avail="${slAvail}" data-co-avail="${coAvail}">
        <input id="leave-request-kind" type="hidden" value="${escapeHtml(activeLeaveTab)}" />
        <div class="form-group" style="margin-bottom:0">
          <label for="leave-type">${escapeHtml(tr('leaveTypeLabel'))}</label>
          <select id="leave-type">
            ${buildLeaveTypeOptionsHtml(isSpecial, elAvail, slAvail, coAvail)}
          </select>
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label for="leave-duration-mode">${escapeHtml(tr('durationModeLabel'))}</label>
          <select id="leave-duration-mode">
            <option value="FULL">${escapeHtml(tr('fullDayOption'))}</option>
            <option value="HALF" id="leave-half-option">${escapeHtml(tr('halfDayOption'))}</option>
          </select>
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label for="leave-start">${escapeHtml(tr('startDateLabel'))}</label>
          <input id="leave-start" type="date" value="${activeMonthStr}-25" required />
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label for="leave-end">${escapeHtml(tr('endDateLabel'))}</label>
          <input id="leave-end" type="date" value="${activeMonthStr}-25" required />
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label for="leave-days">${escapeHtml(tr('daysLabel'))}</label>
          <input
            id="leave-days"
            type="number"
            step="0.5"
            min="0.5"
            ${!isSpecial ? 'max="6"' : 'max="18"'}
            value="${isSpecial ? '7' : '1'}"
            required
          />
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label for="leave-reason">${escapeHtml(tr('reasonLabel'))}</label>
          <input id="leave-reason" type="text" placeholder="${escapeHtml(tr('reasonPlaceholder'))}" required />
        </div>
        <div class="form-group" style="margin-bottom:0;grid-column:1 / -1">
          <label>Supporting Document / Prescription (Optional)</label>
          ${renderUploadDropzoneHtml('leave', 'Attach Medical Note / Leave Proof (Optional)', 'PNG, JPG, WEBP or PDF • max 5 MB • Progress & Retry')}
        </div>
        <div>
          <button
            id="leave-submit-btn"
            type="submit"
            class="btn ${isSpecial ? 'btn-dark' : 'btn-primary'} btn-full"
            ${bothExhausted ? 'disabled' : ''}
          >
            ${escapeHtml(isSpecial ? tr('submitSpecialLeaveBtn') : tr('submitLeaveBtn'))}
          </button>
        </div>
      </form>

      <div class="table-wrap" style="margin-top:18px">
        <table>
          <thead>
            <tr>
              <th>${escapeHtml(tr('leaveTypeLabel'))}</th>
              <th>${escapeHtml(tr('colDate'))}</th>
              <th>${escapeHtml(tr('daysLabel'))}</th>
              <th>${escapeHtml(tr('reasonLabel'))}</th>
              <th>${escapeHtml(tr('colStatus'))}</th>
              <th class="no-print">Share</th>
            </tr>
          </thead>
          <tbody>
            ${
              monthLeaves.length
                ? monthLeaves
                    .map(
                      (lv) => {
                        const shareSummary = buildLeaveShareSummary(
                          lv,
                          emp,
                          appState.geofence?.officeName || 'Derma Redefined'
                        );
                        return `
                <tr>
                  <td>
                    <strong>${escapeHtml(lv.type)}</strong>
                    ${
                      lv.requestKind === 'SPECIAL_ADVANCE'
                        ? `<span class="badge badge-warning" style="margin-left:4px">${escapeHtml(tr('specialAdvanceBadge'))}</span>`
                        : ''
                    }
                  </td>
                  <td>${escapeHtml(lv.startDate)} → ${escapeHtml(lv.endDate)}</td>
                  <td>${lv.days}</td>
                  <td>
                    ${escapeHtml(lv.reason)}
                    ${
                      Array.isArray(lv.attachments) && lv.attachments.length
                        ? `<div style="font-size:0.72rem;color:#475569;margin-top:2px">📎 ${lv.attachments.map((a) => escapeHtml(a.name)).join(', ')}</div>`
                        : ''
                    }
                  </td>
                  <td>
                    <span class="badge ${
                      lv.status === 'APPROVED'
                        ? 'badge-success'
                        : lv.status === 'REJECTED'
                        ? 'badge-danger'
                        : 'badge-warning'
                    }">${escapeHtml(lv.status)}</span>
                  </td>
                  <td class="no-print">${renderShareActionsHtml(shareSummary)}</td>
                </tr>
              `;
                      }
                    )
                    .join('')
                : `<tr><td colspan="6" style="color:var(--text-muted)">${escapeHtml(tr('noLeavesYet'))} (${escapeHtml(activeMonthStr)})</td></tr>`
            }
          </tbody>
        </table>
      </div>
      </div>
    </section>
  `;
}

function bindSelfLeaveFormEvent() {
  document.querySelectorAll('[data-leave-mode-tab]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      activeLeaveTab = btn.getAttribute('data-leave-mode-tab') || 'REGULAR';
      renderRoot({ preserveScroll: true });
    });
  });

  const leaveForm = document.getElementById('staff-leave-form');
  if (leaveForm) {
    const durSel = document.getElementById('leave-duration-mode');
    const halfOpt = document.getElementById('leave-half-option');
    const startEl = document.getElementById('leave-start');
    const endEl = document.getElementById('leave-end');
    const daysEl = document.getElementById('leave-days');
    const typeEl = document.getElementById('leave-type');
    const submitBtn = document.getElementById('leave-submit-btn');
    const quotaAlertEl = document.getElementById('leave-quota-alert');
    const conflictAlertEl = document.getElementById('leave-conflict-alert');
    const elAvail = Number(leaveForm.getAttribute('data-el-avail') || 0);
    const slAvail = Number(leaveForm.getAttribute('data-sl-avail') || 0);
    const coAvail = Number(leaveForm.getAttribute('data-co-avail') || 0);

    const syncDurationInputs = () => {
      const selectedType = typeEl?.value || 'EL';
      const isUnpaidLop = selectedType === 'LWP' || selectedType === 'LOP';
      if (halfOpt) {
        const noHalf = selectedType === 'SL';
        halfOpt.disabled = noHalf;
        halfOpt.hidden = noHalf;
        if (noHalf && durSel?.value === 'HALF') {
          durSel.value = 'FULL';
        }
      }

      const mode = durSel?.value || 'FULL';
      if (mode === 'HALF') {
        if (startEl) startEl.readOnly = false;
        if (endEl && startEl) endEl.value = startEl.value;
        if (endEl) endEl.readOnly = true;
        if (daysEl) {
          daysEl.value = '0.5';
          daysEl.readOnly = true;
        }
      } else {
        if (startEl) startEl.readOnly = false;
        if (endEl) endEl.readOnly = false;
        if (daysEl) daysEl.readOnly = false;
        if (startEl?.value && endEl?.value) {
          const s = new Date(`${startEl.value}T00:00:00`);
          const e = new Date(`${endEl.value}T00:00:00`);
          if (!Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime())) {
            if (e < s) {
              endEl.value = startEl.value;
              if (daysEl) daysEl.value = '1';
            } else {
              const diffDays = Math.round((e - s) / 86400000) + 1;
              if (daysEl) daysEl.value = String(diffDays);
            }
          }
        }
      }
      if (daysEl && activeLeaveTab === 'REGULAR') {
        if (selectedType === 'EL') daysEl.max = '6';
        else if (selectedType === 'CO') daysEl.max = String(Math.max(1, coAvail));
        else if (isUnpaidLop) daysEl.max = '31';
        else daysEl.max = '4';
      } else if (daysEl) {
        daysEl.max = isUnpaidLop ? '31' : '18';
      }

      const activeAvail =
        selectedType === 'SL'
          ? slAvail
          : selectedType === 'CO'
          ? coAvail
          : elAvail;
      const exhausted = isUnpaidLop ? false : activeAvail <= 0;
      const dupErr =
        startEl?.value && sessionUser
          ? findDuplicateOrConflictingLeave(
              appState,
              String(sessionUser.id).toLowerCase(),
              startEl.value,
              endEl?.value || startEl.value,
              mode
            )
          : null;
      const conflictMsg = dupErr;
      if (conflictAlertEl) {
        if (conflictMsg) {
          conflictAlertEl.textContent = conflictMsg;
          conflictAlertEl.classList.remove('hidden');
        } else {
          conflictAlertEl.classList.add('hidden');
        }
      }
      if (submitBtn) submitBtn.disabled = exhausted || Boolean(conflictMsg);
      if (quotaAlertEl) {
        if (!isUnpaidLop && exhausted) {
          quotaAlertEl.textContent =
            selectedType === 'SL'
              ? tr('slExhaustedMsg')
              : selectedType === 'CO'
              ? tr('compOffExhaustedMsg')
              : tr('elExhaustedMsg');
          quotaAlertEl.classList.remove('hidden');
        } else {
          quotaAlertEl.classList.add('hidden');
        }
      }
    };

    durSel?.addEventListener('change', syncDurationInputs);
    typeEl?.addEventListener('change', syncDurationInputs);
    startEl?.addEventListener('change', syncDurationInputs);
    endEl?.addEventListener('change', syncDurationInputs);
    syncDurationInputs();
    bindUploadDropzoneEvents('leave');

    leaveForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const doneFiles = (uploadQueues.leave || []).filter((it) => it.status === 'done');
      const res = applyLeave(
        appState,
        sessionUser,
        {
          requestKind: document.getElementById('leave-request-kind').value,
          durationMode: document.getElementById('leave-duration-mode').value,
          type: document.getElementById('leave-type').value,
          startDate: document.getElementById('leave-start').value,
          endDate: document.getElementById('leave-end').value,
          days: document.getElementById('leave-days').value,
          reason: document.getElementById('leave-reason').value,
          attachments: doneFiles,
        },
        getReferenceDateForActiveMonth()
      );
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      appState = res.state;
      uploadQueues.leave = [];
      syncLiveAction('applyLeave', {
        empId: sessionUser.id,
        requestKind: res.leave.requestKind,
        durationMode: res.leave.durationMode,
        type: res.leave.type,
        startDate: res.leave.startDate,
        endDate: res.leave.endDate,
        days: res.leave.days,
        reason: res.leave.reason,
      });
      showToast(tr('leaveSubmitted'), 'success');
      renderRoot();
    });
  }
}

function renderAttendanceRequestSection() {
  const empLower = String(sessionUser.id).toLowerCase();
  const myReqs = filterAttendanceRequestsForMonth(
    (appState.attendanceRequests || []).filter(
      (r) => String(r.empId).toLowerCase() === empLower
    ),
    activeMonthStr
  );
  const todayStr = getLocalTodayYmd();
  const defaultReqDate = todayStr.startsWith(activeMonthStr) ? todayStr : `${activeMonthStr}-01`;
  const secId = 'att-requests';
  const navCls = getSectionNavClass('punch');

  return `
    <section class="card no-print ${navCls}" data-nav-group="punch" data-section-id="${secId}">
      <div class="card-header">
        <div>
          <h2 class="card-title">Missed Check-In / Check-Out &amp; Late/Early Adjustment (${escapeHtml(activeMonthStr)})</h2>
          <p class="card-subtitle">Submit manual punch regularization or approved late arrival / early departure adjustment to Approval Queue.</p>
        </div>
        <div class="card-header-actions">
          ${renderCollapseToggleBtn(secId)}
        </div>
      </div>

      <div class="card-body ${isSectionCollapsed(secId) ? 'is-collapsed' : ''}">
      <div id="att-req-conflict-alert" class="alert alert-error hidden" style="margin-bottom:12px"></div>
      <form id="att-request-form" class="form-grid" style="margin-bottom:14px">
        <div class="form-group" style="margin-bottom:0">
          <label for="att-req-type">Request Type</label>
          <select id="att-req-type">
            <option value="MISSED_CHECK_IN">Missed Check-In</option>
            <option value="MISSED_CHECK_OUT">Missed Check-Out</option>
            <option value="TIMING_ADJUSTMENT">Approved Late Arrival / Early Departure</option>
            <option value="WEEK_OFF">Mark Week Off (WO)</option>
          </select>
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label for="att-req-date">Date</label>
          <input id="att-req-date" type="date" value="${escapeHtml(defaultReqDate)}" required />
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label for="att-req-checkin">Check-In Time</label>
          <input id="att-req-checkin" type="time" />
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label for="att-req-checkout">Check-Out Time</label>
          <input id="att-req-checkout" type="time" />
        </div>
        <div class="form-group hidden" id="att-req-status-wrap" style="margin-bottom:0">
          <label for="att-req-desired-status">Approved Status</label>
          <select id="att-req-desired-status">
            <option value="PRESENT">Present (P)</option>
            <option value="HALF_DAY">Half Day (HD)</option>
          </select>
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label for="att-req-reason">Reason / Permission Note</label>
          <input id="att-req-reason" type="text" placeholder="e.g. Forgot punch / Approved 11am arrival" required />
        </div>
        <div>
          <button id="att-req-submit-btn" type="submit" class="btn btn-primary btn-full">Submit Request</button>
        </div>
      </form>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Type</th>
              <th>Date</th>
              <th>In / Out</th>
              <th>Reason</th>
              <th>Status</th>
              <th class="no-print">Share</th>
            </tr>
          </thead>
          <tbody>
            ${
              myReqs.length
                ? myReqs
                    .map(
                      (r) => {
                        const reqEmp = appState.employees.find(
                          (e) => String(e.id).toLowerCase() === String(r.empId).toLowerCase()
                        );
                        const reqSummary = buildAttendanceRequestShareSummary(
                          r,
                          reqEmp || sessionUser,
                          appState.geofence?.officeName || 'Derma Redefined'
                        );
                        return `
                <tr>
                  <td><strong>${escapeHtml(r.reqType)}</strong></td>
                  <td class="mono">${escapeHtml(r.date)}</td>
                  <td class="mono">${escapeHtml(r.checkIn ? formatCompactAmPm(r.checkIn) : '-')} / ${escapeHtml(r.checkOut ? formatCompactAmPm(r.checkOut) : '-')}</td>
                  <td>${escapeHtml(r.reason)}</td>
                  <td>
                    <span class="badge ${
                      r.status === 'APPROVED'
                        ? 'badge-success'
                        : r.status === 'REJECTED'
                        ? 'badge-danger'
                        : 'badge-warning'
                    }">${escapeHtml(r.status)}</span>
                  </td>
                  <td class="no-print">${renderShareActionsHtml(reqSummary)}</td>
                </tr>
              `;
                      }
                    )
                    .join('')
                : `<tr><td colspan="6" style="color:var(--text-muted)">No missed punch or regularization requests for ${escapeHtml(activeMonthStr)}.</td></tr>`
            }
          </tbody>
        </table>
      </div>
      </div>
    </section>
  `;
}

function bindAttendanceRequestEvents() {
  const form = document.getElementById('att-request-form');
  if (!form) return;
  const typeSel = document.getElementById('att-req-type');
  const dateInput = document.getElementById('att-req-date');
  const statusWrap = document.getElementById('att-req-status-wrap');
  const conflictEl = document.getElementById('att-req-conflict-alert');
  const submitBtn = document.getElementById('att-req-submit-btn');

  const syncReqType = () => {
    if (statusWrap) {
      statusWrap.classList.toggle('hidden', typeSel?.value !== 'TIMING_ADJUSTMENT');
    }
    const conflictMsg =
      dateInput?.value && sessionUser
        ? findDuplicateOrConflictingAttendanceRequest(
            appState,
            String(sessionUser.id).toLowerCase(),
            dateInput.value,
            typeSel?.value || 'MISSED_CHECK_IN'
          )
        : null;
    if (conflictEl) {
      if (conflictMsg) {
        conflictEl.textContent = conflictMsg;
        conflictEl.classList.remove('hidden');
      } else {
        conflictEl.classList.add('hidden');
      }
    }
    if (submitBtn) submitBtn.disabled = Boolean(conflictMsg);
  };
  typeSel?.addEventListener('change', syncReqType);
  dateInput?.addEventListener('change', syncReqType);
  syncReqType();

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const payload = {
      reqType: document.getElementById('att-req-type').value,
      date: document.getElementById('att-req-date').value,
      checkIn: document.getElementById('att-req-checkin').value,
      checkOut: document.getElementById('att-req-checkout').value,
      desiredStatus: document.getElementById('att-req-desired-status').value,
      reason: document.getElementById('att-req-reason').value,
    };
    const res = submitAttendanceRequest(appState, sessionUser, payload);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    appState = res.state;
    if (res.directWeekOff) {
      syncLiveAction('markWeekOff', {
        empId: sessionUser.id,
        date: payload.date,
        reason: payload.reason,
      });
      showToast('Scheduled Week Off (WO) marked.', 'success');
    } else {
      syncLiveAction('submitAttendanceRequest', {
        empId: sessionUser.id,
        ...payload,
      });
      showToast('Request submitted to Approval Queue.', 'success');
    }
    renderRoot();
  });
}

function bindStaffEvents() {
  bindDashboardCommonEvents();
  bindAttendancePunchEvents();
  bindAttendanceRequestEvents();
  bindSelfLeaveFormEvent();
  bindRoomChecklistDemoEvents();
}

/* ==================== SHARED MANAGEMENT SECTIONS ==================== */
function getReportMonthOptions() {
  const set = new Set([activeMonthStr, getCurrentYearMonth()]);
  const now = new Date();
  for (let i = 0; i < 12; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    set.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  (appState.attendance || []).forEach((a) => {
    const ym = normalizeDateToYmd(a.date).slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(ym)) set.add(ym);
  });
  (appState.leaves || []).forEach((l) => {
    const ym = normalizeDateToYmd(l.startDate).slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(ym)) set.add(ym);
  });
  return [...set].sort((a, b) => b.localeCompare(a));
}

function renderSalaryCutReportSection(allowExport) {
  if (!allowExport) return '';
  const { year, month } = parseActiveYearMonth();
  const monthsList = resolveReportPeriodMonths(year, month, activeReportPeriod);
  const periodLabel = formatPeriodLabel(monthsList, activeReportPeriod);
  const showSalaryCols = hasPermission(appState, sessionUser.role, 'showSalaryColumns');

  const reportOpts = {
    gracePeriodMinutes: Number(appState.geofence?.gracePeriodMinutes ?? 15),
    holidays: appState.geofence?.holidays || [],
    employees: appState.employees,
  };

  const rows = getReportSubjectUsers()
    .filter((emp) => ATTENDANCE_TRACKED_ROLES.includes(emp.role))
    .map((emp) => {
      const rep = calculatePeriodSalaryReport(
        emp,
        appState.attendance,
        appState.leaves,
        year,
        month,
        activeReportPeriod,
        reportOpts
      );
      const canViewSalary = canActorViewTargetSalary(sessionUser, emp, showSalaryCols);
      return { ...rep, canViewSalary, salaryRestricted: !canViewSalary };
    });

  const periodTotalDays = rows[0]?.daysInMonth ?? getDaysInMonth(year, month);

  const totals = rows.reduce(
    (acc, r) => {
      acc.present += r.presentDays;
      acc.wo += r.weekOffDays;
      acc.late += r.lateDays;
      acc.lateMinutesTotal += r.totalLateMinutes;
      acc.offs += r.totalOffs;
      acc.el += r.approvedEL;
      acc.sl += r.approvedSL;
      acc.co += r.approvedCO;
      acc.cut += r.salaryCutDays;
      acc.expHours += r.presentExpectedHours;
      acc.workedHours += r.actualWorkedHours;
      if (r.canViewSalary) {
        acc.gross += r.periodSalary;
        acc.deduction += r.deductionAmount;
        acc.net += r.netPayable;
      }
      return acc;
    },
    { present: 0, wo: 0, late: 0, lateMinutesTotal: 0, offs: 0, el: 0, sl: 0, co: 0, cut: 0, expHours: 0, workedHours: 0, gross: 0, deduction: 0, net: 0 }
  );
  const totalDiffHours = Math.round((totals.workedHours - totals.expHours + Number.EPSILON) * 100) / 100;

  const secId = 'monthly-report';
  const navCls = getSectionNavClass('reports');

  return `
    <section class="card printable-report-card ${navCls}" data-nav-group="reports" data-section-id="${secId}">
      <div class="print-only-header">
        <h2 style="margin:0">${escapeHtml(tr('salaryCutReportTitle', { ym: periodLabel, days: periodTotalDays }))}</h2>
        <p style="margin:4px 0 0;font-size:11px">
          ${escapeHtml(tr('salaryCutReportSub', { days: periodTotalDays }))}
        </p>
      </div>

      <div class="card-header">
        <div>
          <h2 class="card-title">${escapeHtml(tr('salaryCutReportTitle', { ym: periodLabel, days: periodTotalDays }))}</h2>
          <p class="card-subtitle">${escapeHtml(tr('salaryCutReportSub', { days: periodTotalDays }))}</p>
        </div>
        <div class="card-header-actions">
        <div class="punch-actions no-print">
          <label class="lang-select-wrap inline" for="report-month-select">
            <span>Month:</span>
            <select id="report-month-select" class="lang-select">
              ${getReportMonthOptions()
                .map(
                  (ym) =>
                    `<option value="${escapeHtml(ym)}" ${ym === activeMonthStr ? 'selected' : ''}>${escapeHtml(ym)}</option>`
                )
                .join('')}
            </select>
          </label>
          <label class="lang-select-wrap inline" for="report-period-select">
            <span>${escapeHtml(tr('periodLabel'))}:</span>
            <select id="report-period-select" class="lang-select">
              <option value="1m" ${activeReportPeriod === '1m' ? 'selected' : ''}>${escapeHtml(tr('period1m'))}</option>
              <option value="2m" ${activeReportPeriod === '2m' ? 'selected' : ''}>${escapeHtml(tr('period2m'))}</option>
              <option value="3m" ${activeReportPeriod === '3m' ? 'selected' : ''}>${escapeHtml(tr('period3m'))}</option>
              <option value="4m" ${activeReportPeriod === '4m' ? 'selected' : ''}>${escapeHtml(tr('period4m'))}</option>
              <option value="year" ${activeReportPeriod === 'year' ? 'selected' : ''}>${escapeHtml(tr('periodYear'))}</option>
            </select>
          </label>
          <button id="btn-export-csv" type="button" class="btn btn-primary btn-sm">${escapeHtml(tr('exportCsvBtn'))}</button>
          <button id="btn-print-report" type="button" class="btn btn-outline btn-sm">${escapeHtml(tr('printReportBtn'))}</button>
          ${renderCollapseToggleBtn(secId)}
        </div>
        </div>
      </div>

      <div class="card-body ${isSectionCollapsed(secId) ? 'is-collapsed' : ''}">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${escapeHtml(tr('colId'))}</th>
              <th>${escapeHtml(tr('colEmployee'))}</th>
              <th>${escapeHtml(tr('colRole'))}</th>
              <th>${escapeHtml(tr('colPresent'))}</th>
              <th>${escapeHtml(tr('colLateMarks'))}</th>
              <th>${escapeHtml(tr('colTotalOffs'))}</th>
              <th>${escapeHtml(tr('colApprovedEl'))}</th>
              <th>${escapeHtml(tr('colApprovedSl'))}</th>
              <th>${escapeHtml(tr('colSalaryCut'))}</th>
              <th>${escapeHtml(tr('colExpectedHours'))}</th>
              <th>${escapeHtml(tr('colWorkedHours'))}</th>
              <th>${escapeHtml(tr('colHoursDiff'))}</th>
              ${
                showSalaryCols
                  ? `
                <th class="text-right">${escapeHtml(tr('colMonthlySalary'))}</th>
                <th class="text-right">${escapeHtml(tr('colDeduction'))}</th>
                <th class="text-right">${escapeHtml(tr('colNetPayable'))}</th>
              `
                  : ''
              }
              <th class="no-print">${escapeHtml(tr('salarySlipBtn'))}</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map(
                (r) => `
              <tr>
                <td class="mono">${escapeHtml(r.empCode || r.empId)}</td>
                <td><strong>${escapeHtml(r.name)}</strong><br><small style="color:var(--text-muted)">${escapeHtml(r.department)}</small></td>
                <td>${escapeHtml(r.role)}</td>
                <td>
                  ${r.presentDays}
                  <br><small style="color:var(--text-muted)">WO: ${r.weekOffDays}${r.halfDays ? ` • HD: ${r.halfDays}` : ''}</small>
                </td>
                <td>
                  ${r.lateDays > 0 ? `<span class="late-pill">${r.lateDays} (${r.totalLateMinutes}m)</span>` : '<span style="color:var(--text-muted)">0</span>'}
                  <br><small style="color:var(--text-muted)">Grace ${r.gracePeriodMinutes}m</small>
                </td>
                <td>${r.totalOffs}</td>
                <td>
                  ${r.approvedEL}
                  ${r.advanceELConsumed > 0 ? `<br><small class="badge badge-warning">Adv ${r.advanceELConsumed}</small>` : ''}
                </td>
                <td>${r.approvedSL}${r.approvedCO ? `<br><small class="compoff-pill">+${r.approvedCO} CO</small>` : ''}</td>
                <td>
                  <strong style="color:${r.salaryCutDays > 0 ? 'var(--danger)' : 'var(--success)'}">${r.salaryCutDays}</strong>
                  ${r.halfDayOffUnits > 0 ? `<br><small style="color:var(--text-muted)">HD: ${r.halfDayOffUnits}d</small>` : ''}
                </td>
                <td>${r.presentExpectedHours}h</td>
                <td>${r.actualWorkedHours}h</td>
                <td>${formatHoursDiffHtml(r.diffHours)}</td>
                ${
                  showSalaryCols
                    ? r.canViewSalary
                      ? `
                  <td class="text-right">
                    ₹${r.periodSalary.toLocaleString('en-IN')}<br>
                    <small style="color:var(--text-muted)">${
                      r.monthCount > 1
                        ? `₹${r.monthlySalary.toLocaleString('en-IN')}/mo`
                        : `${escapeHtml(tr('colPerDayRate'))}: ₹${r.perDaySalary.toLocaleString('en-IN')}`
                    }</small>
                  </td>
                  <td class="text-right">
                    ₹${r.deductionAmount.toLocaleString('en-IN')}
                    ${r.halfDayDeductionAmount > 0 ? `<br><small style="color:var(--text-muted)">HD: ₹${r.halfDayDeductionAmount.toLocaleString('en-IN')}</small>` : ''}
                  </td>
                  <td class="text-right"><strong>₹${r.netPayable.toLocaleString('en-IN')}</strong></td>
                `
                      : `
                  <td class="text-right"><span class="badge badge-locked">Restricted</span></td>
                  <td class="text-right"><span class="badge badge-locked">Restricted</span></td>
                  <td class="text-right"><span class="badge badge-locked">Restricted</span></td>
                `
                    : ''
                }
                <td class="no-print">
                  ${
                    r.canViewSalary
                      ? `<button type="button" class="btn btn-outline btn-sm" data-open-slip="${escapeHtml(r.rawId)}">${escapeHtml(tr('salarySlipBtn'))}</button>`
                      : `<span class="badge badge-locked">Restricted</span>`
                  }
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
          <tfoot>
            <tr style="background:var(--surface-muted);font-weight:700">
              <td colspan="3">${escapeHtml(tr('totalsLabel', { n: rows.length }))}</td>
              <td>${Math.round(totals.present * 100) / 100}<br><small>WO: ${totals.wo}</small></td>
              <td>${totals.late} (${totals.lateMinutesTotal}m)</td>
              <td>${Math.round(totals.offs * 100) / 100}</td>
              <td>${Math.round(totals.el * 100) / 100}</td>
              <td>${Math.round(totals.sl * 100) / 100}${totals.co ? `<br><small>+${totals.co} CO</small>` : ''}</td>
              <td style="color:var(--danger)">${Math.round(totals.cut * 100) / 100}</td>
              <td>${Math.round(totals.expHours * 100) / 100}h</td>
              <td>${Math.round(totals.workedHours * 100) / 100}h</td>
              <td>${formatHoursDiffHtml(totalDiffHours)}</td>
              ${
                showSalaryCols
                  ? `
                <td class="text-right">₹${totals.gross.toLocaleString('en-IN')}</td>
                <td class="text-right">₹${totals.deduction.toLocaleString('en-IN')}</td>
                <td class="text-right">₹${totals.net.toLocaleString('en-IN')}</td>
              `
                  : ''
              }
              <td class="no-print"></td>
            </tr>
          </tfoot>
        </table>
      </div>
      </div>
    </section>
  `;
}

function renderLeaveApprovalSection(allowApprove) {
  if (!allowApprove) return '';
  const empMap = new Map(appState.employees.map((e) => [String(e.id).toLowerCase(), e]));
  const sortedLeaves = filterLeavesForMonth(appState.leaves, activeMonthStr).sort((a, b) => {
    if (a.status === 'PENDING' && b.status !== 'PENDING') return -1;
    if (a.status !== 'PENDING' && b.status === 'PENDING') return 1;
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });
  const monthAttRequests = filterAttendanceRequestsForMonth(
    appState.attendanceRequests || [],
    activeMonthStr
  ).sort((a, b) => (a.status === 'PENDING' && b.status !== 'PENDING' ? -1 : 1));
  const secId = 'leave-approval-queue';
  const navCls = getSectionNavClass('queue');

  return `
    <section class="card no-print ${navCls}" data-nav-group="queue" data-section-id="${secId}">
      <div class="card-header">
        <div>
          <h2 class="card-title">${escapeHtml(tr('leaveApprovalTitle'))} (${escapeHtml(activeMonthStr)})</h2>
          <p class="card-subtitle">${escapeHtml(tr('leaveApprovalSub'))}</p>
        </div>
        <div class="card-header-actions">
          ${renderCollapseToggleBtn(secId)}
        </div>
      </div>
      <div class="card-body ${isSectionCollapsed(secId) ? 'is-collapsed' : ''}">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${escapeHtml(tr('colEmployee'))}</th>
              <th>${escapeHtml(tr('leaveTypeLabel'))}</th>
              <th>${escapeHtml(tr('colDate'))}</th>
              <th>${escapeHtml(tr('daysLabel'))}</th>
              <th>${escapeHtml(tr('reasonLabel'))}</th>
              <th>${escapeHtml(tr('colStatus'))}</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${
              sortedLeaves.length
                ? sortedLeaves
                    .map((lv) => {
                const emp = empMap.get(String(lv.empId).toLowerCase());
                const isSelfLeave =
                  String(lv.empId).toLowerCase() === String(sessionUser.id).toLowerCase();
                const reviewCheck = emp
                  ? canActorReviewLeave(sessionUser, emp, lv)
                  : { allowed: false, reason: 'Employee not found.' };
                const leaveSummary = buildLeaveShareSummary(
                  lv,
                  emp,
                  appState.geofence?.officeName || 'Derma Redefined'
                );
                return `
                <tr>
                  <td><strong>${escapeHtml(emp?.name || lv.empId)}</strong> <span class="mono">(${escapeHtml(emp ? getEmployeeDisplayCode(emp, appState.employees) : lv.empId)})</span><br><small style="color:var(--text-muted)">${escapeHtml(emp?.role || '')}</small></td>
                  <td>
                    ${escapeHtml(lv.type)}
                    ${
                      lv.requestKind === 'SPECIAL_ADVANCE'
                        ? `<br><span class="badge badge-warning">${escapeHtml(tr('specialAdvanceBadge'))}</span>`
                        : ''
                    }
                  </td>
                  <td>${escapeHtml(lv.startDate)} → ${escapeHtml(lv.endDate)}</td>
                  <td>${lv.days}</td>
                  <td>
                    ${escapeHtml(lv.reason)}
                    ${
                      Array.isArray(lv.attachments) && lv.attachments.length
                        ? `<div style="font-size:0.72rem;color:#475569;margin-top:2px">📎 ${lv.attachments.map((a) => escapeHtml(a.name)).join(', ')}</div>`
                        : ''
                    }
                  </td>
                  <td>
                    <span class="badge ${
                      lv.status === 'APPROVED'
                        ? 'badge-success'
                        : lv.status === 'REJECTED'
                        ? 'badge-danger'
                        : 'badge-warning'
                    }">${escapeHtml(lv.status)}</span>
                  </td>
                  <td>
                    ${
                      lv.status === 'PENDING'
                        ? reviewCheck.allowed
                          ? `
                        <div class="punch-actions">
                          <button type="button" class="btn btn-success btn-sm" data-approve-leave="${escapeHtml(lv.id)}">${escapeHtml(tr('approveBtn'))}</button>
                          <button type="button" class="btn btn-danger btn-sm" data-reject-leave="${escapeHtml(lv.id)}">${escapeHtml(tr('rejectBtn'))}</button>
                        </div>
                      `
                          : `<span class="badge badge-locked">${escapeHtml(isSelfLeave ? tr('selfApprovalBlocked') : (reviewCheck.reason || tr('selfApprovalBlocked')))}</span>`
                        : `<span style="color:var(--text-muted)">By ${escapeHtml(formatReviewedByDisplay(lv.reviewedBy, appState.superAdminAuth))}</span>`
                    }
                    <div style="margin-top:6px">${renderShareActionsHtml(leaveSummary, emp?.email || '')}</div>
                  </td>
                </tr>
              `;
              })
              .join('')
                : `<tr><td colspan="7" style="color:var(--text-muted)">No leave requests for ${escapeHtml(activeMonthStr)}.</td></tr>`
            }
          </tbody>
        </table>
      </div>

      <h3 style="margin:18px 0 10px;font-size:0.95rem">Missed Check-In / Check-Out &amp; Timing Adjustment Queue (${escapeHtml(activeMonthStr)})</h3>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${escapeHtml(tr('colEmployee'))}</th>
              <th>Type</th>
              <th>${escapeHtml(tr('colDate'))}</th>
              <th>In / Out</th>
              <th>${escapeHtml(tr('reasonLabel'))}</th>
              <th>${escapeHtml(tr('colStatus'))}</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${
              monthAttRequests.length
                ? monthAttRequests
                    .map((rq) => {
                      const emp = empMap.get(String(rq.empId).toLowerCase());
                      const isSelfReq =
                        String(rq.empId).toLowerCase() === String(sessionUser.id).toLowerCase();
                      const reviewCheck = emp
                        ? canActorReviewLeave(sessionUser, emp)
                        : { allowed: false, reason: 'Employee not found.' };
                      const reqSummary = buildAttendanceRequestShareSummary(
                        rq,
                        emp,
                        appState.geofence?.officeName || 'Derma Redefined'
                      );
                      return `
                      <tr>
                        <td><strong>${escapeHtml(emp?.name || rq.empId)}</strong> <span class="mono">(${escapeHtml(emp ? getEmployeeDisplayCode(emp, appState.employees) : rq.empId)})</span></td>
                        <td>
                          <strong>${escapeHtml(rq.reqType)}</strong>
                          ${rq.reqType === 'TIMING_ADJUSTMENT' ? `<br><small>→ ${escapeHtml(rq.desiredStatus)}</small>` : ''}
                        </td>
                        <td class="mono">${escapeHtml(rq.date)}</td>
                        <td class="mono">${escapeHtml(rq.checkIn ? formatCompactAmPm(rq.checkIn) : '-')} / ${escapeHtml(rq.checkOut ? formatCompactAmPm(rq.checkOut) : '-')}</td>
                        <td>${escapeHtml(rq.reason)}</td>
                        <td>
                          <span class="badge ${
                            rq.status === 'APPROVED'
                              ? 'badge-success'
                              : rq.status === 'REJECTED'
                              ? 'badge-danger'
                              : 'badge-warning'
                          }">${escapeHtml(rq.status)}</span>
                        </td>
                        <td>
                          ${
                            rq.status === 'PENDING'
                              ? reviewCheck.allowed
                                ? `
                              <div class="punch-actions">
                                <button type="button" class="btn btn-success btn-sm" data-approve-att-req="${escapeHtml(rq.id)}">${escapeHtml(tr('approveBtn'))}</button>
                                <button type="button" class="btn btn-danger btn-sm" data-reject-att-req="${escapeHtml(rq.id)}">${escapeHtml(tr('rejectBtn'))}</button>
                              </div>
                            `
                                : `<span class="badge badge-locked">${escapeHtml(isSelfReq ? tr('selfApprovalBlocked') : (reviewCheck.reason || tr('selfApprovalBlocked')))}</span>`
                              : `<span style="color:var(--text-muted)">By ${escapeHtml(formatReviewedByDisplay(rq.reviewedBy, appState.superAdminAuth))}</span>`
                          }
                          <div style="margin-top:6px">${renderShareActionsHtml(reqSummary, emp?.email || '')}</div>
                        </td>
                      </tr>
                    `;
                    })
                    .join('')
                : `<tr><td colspan="7" style="color:var(--text-muted)">No missed punch or timing adjustment requests.</td></tr>`
            }
          </tbody>
        </table>
      </div>
      </div>
    </section>
  `;
}

function getAllowedCreatableRolesForActor(actorRole) {
  if (actorRole === ROLES.SUPER_ADMIN) {
    return [ROLES.STAFF, ROLES.COORDINATOR, ROLES.MANAGER, ROLES.SENIOR_MANAGER, ROLES.OWNER];
  }
  if (actorRole === ROLES.OWNER) {
    return [ROLES.STAFF, ROLES.COORDINATOR, ROLES.MANAGER, ROLES.SENIOR_MANAGER];
  }
  if (actorRole === ROLES.SENIOR_MANAGER) {
    return [ROLES.STAFF, ROLES.COORDINATOR, ROLES.MANAGER];
  }
  if (actorRole === ROLES.MANAGER) {
    return [ROLES.STAFF, ROLES.COORDINATOR];
  }
  if (actorRole === ROLES.COORDINATOR) {
    return [ROLES.STAFF];
  }
  return [];
}

function renderUserManagementSection(allowManage) {
  if (!allowManage) return '';
  const refDate = getReferenceDateForActiveMonth();
  const { year, month } = parseActiveYearMonth();
  const daysInMonth = getDaysInMonth(year, month);
  const showSalaryCols = hasPermission(appState, sessionUser.role, 'showSalaryColumns');
  const canEditSalary = showSalaryCols && canEditPayrollControls(sessionUser.role);
  const creatableRoles = getAllowedCreatableRolesForActor(sessionUser.role);
  const editingTarget = editingUserId
    ? appState.employees.find((e) => String(e.id).toLowerCase() === String(editingUserId).toLowerCase())
    : null;

  const secId = 'user-mgmt';
  const navCls = getSectionNavClass('queue');

  return `
    <section class="card no-print ${navCls}" data-nav-group="queue" data-section-id="${secId}">
      <div class="card-header">
        <div>
          <h2 class="card-title">${escapeHtml(tr('userMgmtTitle'))} <span class="badge badge-role">${appState.employees.length}</span></h2>
          <p class="card-subtitle">${escapeHtml(tr('userMgmtSub'))}</p>
        </div>
        <div class="card-header-actions">
          ${
            resolveEffectiveMode(appState) === 'live'
              ? `<button id="btn-sync-users" type="button" class="btn btn-outline btn-sm no-print">Sync Sheet</button>`
              : ''
          }
          ${renderCollapseToggleBtn(secId)}
        </div>
      </div>

      <div class="user-mgmt-top-grid">
      <form id="user-mgmt-form" class="form-grid" style="margin-bottom:0">
        <div class="form-group" style="margin-bottom:0">
          <label for="new-emp-id">${escapeHtml(tr('userIdLabel'))}</label>
          <input id="new-emp-id" type="text" value="${escapeHtml(editingTarget ? (editingTarget.displayId || editingTarget.id) : '')}" placeholder="e.g. EMP104" required />
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label for="new-emp-name">${escapeHtml(tr('fullNameLabel'))}</label>
          <input id="new-emp-name" type="text" value="${escapeHtml(editingTarget ? editingTarget.name : '')}" required />
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label for="new-emp-role">${escapeHtml(tr('colRole'))}</label>
          <select id="new-emp-role">
            ${creatableRoles
              .map(
                (r) => `<option value="${escapeHtml(r)}" ${editingTarget?.role === r ? 'selected' : ''}>${escapeHtml(r)}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="form-group" style="margin-bottom:0;grid-column:1 / -1">
          <label for="new-emp-dept">${escapeHtml(tr('departmentLabel'))} (Multi-Select / Custom)</label>
          <input id="new-emp-dept" type="text" list="dept-designation-presets" value="${escapeHtml(editingTarget ? editingTarget.department : 'Clinic Operations')}" required />
          <datalist id="dept-designation-presets">
            ${LETTER_DESIGNATION_PRESETS.map((d) => `<option value="${escapeHtml(d)}"></option>`).join('')}
          </datalist>
          <div id="new-emp-dept-multiselect" class="dept-multiselect-box" role="group" aria-label="Department Multi-Select (13 Options)">
            ${(() => {
              const curTokens = String(editingTarget ? editingTarget.department : '')
                .split(/[,;/|+&]+/)
                .map((s) => s.trim().toLowerCase())
                .filter(Boolean);
              return LETTER_DESIGNATION_PRESETS.map((d) => {
                const isChecked = curTokens.includes(d.toLowerCase());
                return `<label class="dept-chip-option"><input type="checkbox" data-dept-opt="${escapeHtml(d)}" ${isChecked ? 'checked' : ''} /><span>${escapeHtml(d)}</span></label>`;
              }).join('');
            })()}
          </div>
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label for="new-emp-shift-start">${escapeHtml(tr('shiftStartLabel'))}</label>
          <input id="new-emp-shift-start" type="time" value="${escapeHtml(editingTarget?.shiftStart || '09:30')}" required />
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label for="new-emp-shift-end">${escapeHtml(tr('shiftEndLabel'))}</label>
          <input id="new-emp-shift-end" type="time" value="${escapeHtml(editingTarget?.shiftEnd || '18:30')}" required />
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label for="new-emp-weekoff">Week Off Day (WO)</label>
          <select id="new-emp-weekoff">
            ${['None', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
              .map(
                (day) =>
                  `<option value="${day}" ${(editingTarget?.weekOffDay || 'None') === day ? 'selected' : ''}>${day}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label for="new-emp-doj">Date of Joining (DOJ)</label>
          <input id="new-emp-doj" type="date" value="${escapeHtml(editingTarget?.joinDate || getLocalTodayYmd())}" required />
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label for="new-emp-dob">DOB (Birthday Leave)</label>
          <input id="new-emp-dob" type="date" value="${escapeHtml(editingTarget?.dob || '')}" />
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label for="new-emp-anniversary">Anniversary Date</label>
          <input id="new-emp-anniversary" type="date" value="${escapeHtml(editingTarget?.anniversaryDate || '')}" />
        </div>
        ${
          canEditSalary
            ? `
          <div class="form-group" style="margin-bottom:0">
            <label for="new-emp-salary">${escapeHtml(tr('salaryLabel'))}</label>
            <input id="new-emp-salary" type="number" min="0" value="${editingTarget ? Number(editingTarget.monthlySalary || 0) : 30000}" required />
          </div>
        `
            : `<input id="new-emp-salary" type="hidden" value="${editingTarget ? Number(editingTarget.monthlySalary || 0) : 0}" />`
        }
        <div class="form-group" style="margin-bottom:0">
          <label for="new-emp-password">${escapeHtml(tr('newPasswordLabel'))}</label>
          <div class="pw-input-wrap">
            <input
              id="new-emp-password"
              type="password"
              placeholder="${escapeHtml(editingTarget ? tr('editPasswordHint') : 'Exact case password')}"
              ${editingTarget ? '' : 'required'}
            />
            <button type="button" class="pw-toggle-btn" data-toggle-pw="new-emp-password" aria-label="Show password" aria-pressed="false">Show</button>
          </div>
          <div id="user-pw-strength-box" class="pw-strength-wrap">
            ${renderPasswordStrengthHtml('', 'new-emp-password')}
          </div>
        </div>
        <div class="punch-actions">
          <span class="badge badge-role mono" title="Auto-assigned Employee ID">${escapeHtml(editingTarget ? getEmployeeDisplayCode(editingTarget, appState.employees) : generateNextEmpCode(appState.employees))}</span>
          <button type="submit" class="btn btn-primary">${escapeHtml(editingTarget ? tr('saveUserBtn') : tr('addUserBtn'))}</button>
          ${
            !editingTarget && canActorIssueOfferLetter(sessionUser.role)
              ? `<button id="btn-preview-offer-from-form" type="button" class="btn btn-outline">Preview Offer Letter</button>
                 <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.8rem;color:var(--text-muted);cursor:pointer"><input id="new-emp-open-offer-letter" type="checkbox" /> Open Offer Letter after Add</label>`
              : ''
          }
          ${
            editingTarget
              ? `<button id="cancel-edit-user-btn" type="button" class="btn btn-secondary">${escapeHtml(tr('cancelEditBtn'))}</button>`
              : ''
          }
        </div>
      </form>
      <div id="staff-onboarding-card-preview">
        ${renderStaffOnboardingCardHtml(
          editingTarget || {
            role: creatableRoles[0] || ROLES.STAFF,
            department: 'Clinic Operations',
            shiftStart: '09:30',
            shiftEnd: '18:30',
            weekOffDay: 'None',
            joinDate: getLocalTodayYmd(),
          }
        )}
      </div>
      </div>
      ${
        (() => {
          if (!lastAddedOfferEmpId || !canActorIssueOfferLetter(sessionUser.role)) return '';
          const addedEmp = appState.employees.find(
            (e) => String(e.id).toLowerCase() === String(lastAddedOfferEmpId).toLowerCase()
          );
          if (!addedEmp) return '';
          return `
            <div id="new-emp-offer-banner" class="offer-banner">
              <div>
                <strong>New Employee Added:</strong> ${escapeHtml(addedEmp.name)} (${escapeHtml(getEmployeeDisplayCode(addedEmp, appState.employees))}) — ${escapeHtml(addedEmp.department || addedEmp.role)}
              </div>
              <div class="punch-actions">
                <button type="button" class="btn btn-primary btn-sm" data-open-offer="${escapeHtml(addedEmp.id)}">Generate / Print Offer Letter</button>
                <button type="button" class="btn btn-outline btn-sm" data-open-exp="${escapeHtml(addedEmp.id)}">Experience Letter</button>
                <button id="btn-dismiss-offer-banner" type="button" class="btn btn-secondary btn-sm">Dismiss</button>
              </div>
            </div>
          `;
        })()
      }

      <div class="card-body ${isSectionCollapsed(secId) ? 'is-collapsed' : ''}">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${escapeHtml(tr('colId'))}</th>
              <th>${escapeHtml(tr('fullNameLabel'))}</th>
              <th>${escapeHtml(tr('colRole'))}</th>
              <th>${escapeHtml(tr('departmentLabel'))}</th>
              <th>${escapeHtml(tr('colShift'))}</th>
              <th>EL</th>
              <th>SL</th>
              <th>CO</th>
              ${showSalaryCols ? `<th>${escapeHtml(tr('colMonthlySalary'))}</th>` : ''}
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${appState.employees
              .map((emp) => {
                const isAttendanceTracked = ATTENDANCE_TRACKED_ROLES.includes(emp.role);
                const bal = isAttendanceTracked
                  ? calculateLeaveBalances(
                      emp,
                      appState.leaves,
                      refDate,
                      appState.attendance,
                      appState.geofence?.holidays || []
                    )
                  : null;
                const empLower = String(emp.id).toLowerCase();
                const isSelf = empLower === String(sessionUser.id).toLowerCase();
                const canTouch = creatableRoles.includes(emp.role);
                const canViewEmpSalary = canActorViewTargetSalary(sessionUser, emp, showSalaryCols);
                const canEditEmpSalary =
                  canEditSalary && canViewEmpSalary && canEditPayrollControls(sessionUser.role, emp.role) && canTouch;
                const isEditingSalary =
                  canEditEmpSalary &&
                  isAttendanceTracked &&
                  editingSalaryUserId &&
                  String(editingSalaryUserId).toLowerCase() === empLower;
                const monthlySal = Number(emp.monthlySalary || 0);
                const perDay = daysInMonth > 0 ? Math.round((monthlySal / daysInMonth) * 100) / 100 : 0;

                return `
                <tr>
                  <td class="mono"><strong>${escapeHtml(getEmployeeDisplayCode(emp, appState.employees))}</strong></td>
                  <td><strong>${escapeHtml(emp.name)}</strong></td>
                  <td><span class="badge badge-role">${escapeHtml(formatUiRoleLabel(emp.role, 'Owner') || emp.role)}</span></td>
                  <td>${escapeHtml(emp.department)}</td>
                  <td class="mono">${escapeHtml(emp.shiftStart || '09:30')}–${escapeHtml(emp.shiftEnd || '18:30')}${emp.joinDate || emp.dob || emp.anniversaryDate ? `<br><small style="color:var(--text-muted)">${emp.joinDate ? `DOJ: ${escapeHtml(emp.joinDate)}` : ''}${emp.joinDate && (emp.dob || emp.anniversaryDate) ? ' • ' : ''}${emp.dob ? `DOB: ${escapeHtml(emp.dob.slice(5, 10))}` : ''}${emp.dob && emp.anniversaryDate ? ' • ' : ''}${emp.anniversaryDate ? `Anniv: ${escapeHtml(emp.anniversaryDate.slice(5, 10))}` : ''}</small>` : ''}</td>
                  <td>${bal ? `${bal.remainingEL} / ${bal.accruedEL}` : '—'}</td>
                  <td>${bal ? `${bal.remainingSL} / ${bal.slQuota}` : '—'}</td>
                  <td>${bal ? `${bal.remainingCompOff ?? 0}` : '—'}</td>
                  ${
                    showSalaryCols
                      ? `
                    <td>
                      ${
                        !isAttendanceTracked
                          ? `<span style="color:var(--text-muted)">—</span>`
                          : !canViewEmpSalary
                          ? `<span class="badge badge-locked">Restricted</span>`
                          : isEditingSalary
                          ? `
                        <div class="punch-actions">
                          <input
                            id="inline-salary-input"
                            type="number"
                            min="0"
                            value="${monthlySal}"
                            style="width:110px;padding:5px 8px"
                          />
                          <button type="button" class="btn btn-success btn-sm" data-save-salary="${escapeHtml(emp.id)}">${escapeHtml(tr('saveSalaryBtn'))}</button>
                          <button type="button" class="btn btn-secondary btn-sm" id="cancel-inline-salary-btn">${escapeHtml(tr('cancelBtn'))}</button>
                        </div>
                      `
                          : `
                        ₹${monthlySal.toLocaleString('en-IN')}<br>
                        <small style="color:var(--text-muted)">${escapeHtml(tr('colPerDayRate'))}: ₹${perDay.toLocaleString('en-IN')}</small>
                      `
                      }
                    </td>
                  `
                      : ''
                  }
                  <td>
                    ${
                      isSelf
                        ? `<span style="color:var(--text-muted)">Current User</span>`
                        : canTouch
                        ? `
                        <div class="punch-actions">
                          ${
                            canActorIssueOfferLetter(sessionUser.role) &&
                            emp.role !== ROLES.OWNER &&
                            emp.role !== ROLES.SUPER_ADMIN
                              ? `<button type="button" class="btn btn-outline btn-sm" data-open-offer="${escapeHtml(emp.id)}">Offer Letter</button>
                                 <button type="button" class="btn btn-outline btn-sm" data-open-exp="${escapeHtml(emp.id)}">Experience Letter</button>`
                              : ''
                          }
                          ${
                            canEditEmpSalary && isAttendanceTracked && !isEditingSalary
                              ? `<button type="button" class="btn btn-secondary btn-sm" data-edit-salary="${escapeHtml(emp.id)}">${escapeHtml(tr('editSalaryBtn'))}</button>`
                              : ''
                          }
                          <button type="button" class="btn btn-outline btn-sm" data-edit-emp="${escapeHtml(emp.id)}">${escapeHtml(tr('editBtn'))}</button>
                          <button type="button" class="btn btn-danger btn-sm" data-delete-emp="${escapeHtml(emp.id)}">${escapeHtml(tr('deleteBtn'))}</button>
                        </div>
                      `
                        : canActorIssueOfferLetter(sessionUser.role) &&
                          (sessionUser.role === ROLES.SUPER_ADMIN || sessionUser.role === ROLES.OWNER) &&
                          emp.role !== ROLES.SUPER_ADMIN &&
                          emp.role !== ROLES.OWNER
                        ? `<div class="punch-actions"><button type="button" class="btn btn-outline btn-sm" data-open-offer="${escapeHtml(emp.id)}">Offer Letter</button><button type="button" class="btn btn-outline btn-sm" data-open-exp="${escapeHtml(emp.id)}">Experience Letter</button></div>`
                        : `<span style="color:var(--text-muted)">Restricted</span>`
                    }
                  </td>
                </tr>
              `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
      </div>
    </section>
  `;
}

function renderVisibilityControlsSection(isSuperAdmin) {
  const lowerRolesMap = {
    owner: 'Senior Manager, Manager, Coordinator, Staff',
    seniorManager: 'Manager, Coordinator, Staff',
    manager: 'Coordinator, Staff',
    coordinator: 'Staff',
    staff: '',
  };
  const groups = [
    { key: 'staff', title: 'Staff', badge: 'Staff' },
    { key: 'coordinator', title: 'Coordinator', badge: 'Coordinator' },
    { key: 'manager', title: 'Manager', badge: 'Manager' },
    { key: 'seniorManager', title: 'Senior Manager', badge: 'Senior Manager' },
    ...(isSuperAdmin ? [{ key: 'owner', title: 'Owner', badge: 'Owner' }] : []),
  ];

  const secId = 'visibility-controls';
  const navCls = isSuperAdmin ? '' : getSectionNavClass('controls');

  return `
    <section class="card no-print ${navCls}" ${isSuperAdmin ? '' : 'data-nav-group="controls"'} data-section-id="${secId}">
      <div class="card-header">
        <div>
          <h2 class="card-title">${escapeHtml(tr('visibilityTitle'))}</h2>
          <p class="card-subtitle">${escapeHtml(isSuperAdmin ? tr('visibilitySub') : tr('ownerVisibilitySub'))}</p>
        </div>
        <div class="card-header-actions">
          ${renderCollapseToggleBtn(secId)}
        </div>
      </div>

      <div class="card-body ${isSectionCollapsed(secId) ? 'is-collapsed' : ''}">
      <div class="grid-3">
        ${groups
          .map((grp) => {
            const controls = VISIBILITY_CONTROL_META[grp.key];
            const current = appState.visibility[grp.key];
            const locks = appState.visibilityLocks?.[grp.key] || {};
            return `
            <div class="visibility-role-card">
              <div class="visibility-role-title">
                <span>${escapeHtml(grp.title)}</span>
                <span class="badge badge-role">${escapeHtml(grp.badge)}</span>
              </div>
              ${controls
                .map((ctrl) => {
                  const locked = Boolean(locks[ctrl.key]);
                  const disabledForActor = !isSuperAdmin && locked;
                  const labelText = ctrl.labels[currentLang] || ctrl.labels.en;
                  return `
                  <div class="toggle-row">
                    <div class="toggle-info">
                      <strong>${escapeHtml(labelText)}</strong>
                      <span>${escapeHtml(ctrl.desc)}</span>
                      ${
                        isSuperAdmin
                          ? locked
                            ? `<span class="badge badge-locked" style="margin-top:4px;display:inline-flex">🔒 ${escapeHtml(tr('lockedBadge'))}</span>`
                            : `<span class="badge badge-unlocked" style="margin-top:4px;display:inline-flex">🔓 ${escapeHtml(tr('unlockedLabel'))} (${escapeHtml(
                                lowerRolesMap[grp.key]
                                  ? `${tr('lowerRolesPrefix')} ${lowerRolesMap[grp.key]}`
                                  : tr('noLowerRoles')
                              )})</span>`
                          : ''
                      }
                    </div>
                    <div class="toggle-controls-group">
                      ${
                        isSuperAdmin
                          ? `
                        <button
                          type="button"
                          class="lock-chip ${locked ? 'locked' : 'unlocked'}"
                          aria-pressed="${locked ? 'true' : 'false'}"
                          title="${escapeHtml(locked ? tr('lockedBadge') : tr('unlockedBadge'))}"
                          data-lock-role="${escapeHtml(grp.key)}"
                          data-lock-key="${escapeHtml(ctrl.key)}"
                          data-lock-next="${locked ? '0' : '1'}"
                        >
                          ${locked ? '🔒' : '🔓'} ${escapeHtml(locked ? tr('lockSwitchLabel') : tr('unlockedLabel'))}
                        </button>
                      `
                          : ''
                      }
                      <label class="switch" title="${escapeHtml(labelText)}">
                        <input
                          type="checkbox"
                          data-vis-role="${escapeHtml(grp.key)}"
                          data-vis-key="${escapeHtml(ctrl.key)}"
                          ${current[ctrl.key] ? 'checked' : ''}
                          ${disabledForActor ? 'disabled' : ''}
                        />
                        <span class="slider"></span>
                      </label>
                    </div>
                  </div>
                `;
                })
                .join('')}
            </div>
          `;
          })
          .join('')}
      </div>
      </div>
    </section>
  `;
}

function renderHolidayManagerSection(isSuperAdmin = false) {
  if (!canActorManageHolidays(appState, sessionUser)) return '';
  const g = appState.geofence || {};
  const holidayList = parseHolidayDates(g.holidays);
  const holidayLabels = g.holidayLabels || {};
  const activeYear = parseActiveYearMonth().year;
  const secId = 'holiday-manager';
  const navCls = isSuperAdmin ? '' : getSectionNavClass('controls');

  return `
    <section class="card no-print ${navCls}" ${isSuperAdmin ? '' : 'data-nav-group="controls"'} data-section-id="${secId}">
      <div class="card-header">
        <div>
          <h2 class="card-title">National &amp; Manual Holidays (NH)</h2>
          <p class="card-subtitle">Gazetted national holidays &amp; manually added holidays. Marked as <strong>NH</strong> in Attendance Log; never shift fixed Birthday/Anniversary leaves.</p>
        </div>
        ${!isSuperAdmin ? `<div class="card-header-actions">${renderCollapseToggleBtn(secId)}</div>` : ''}
      </div>
      <div class="card-body ${!isSuperAdmin && isSectionCollapsed(secId) ? 'is-collapsed' : ''}">
        <div class="holiday-chips-wrap">
          ${
            holidayList.length
              ? holidayList
                  .map(
                    (hDate) => `
                  <span class="holiday-chip">
                    <span class="code-pill code-nh">NH</span>
                    <span class="mono">${escapeHtml(hDate)}</span>
                    <span>${escapeHtml(getHolidayLabel(hDate, holidayLabels))}</span>
                    <button type="button" class="holiday-chip-remove" data-remove-holiday="${escapeHtml(hDate)}" title="Remove Holiday" aria-label="Remove ${escapeHtml(hDate)}">×</button>
                  </span>
                `
                  )
                  .join('')
              : `<span style="color:var(--text-muted);font-size:0.85rem">No holidays configured yet.</span>`
          }
        </div>
        <div class="form-grid">
          <div class="form-group" style="margin-bottom:0">
            <label for="manual-holiday-date">Holiday Date</label>
            <input id="manual-holiday-date" type="date" value="${activeMonthStr}-26" />
          </div>
          <div class="form-group" style="margin-bottom:0">
            <label for="manual-holiday-label">Holiday Name</label>
            <input id="manual-holiday-label" type="text" placeholder="e.g. Holi / Diwali / Republic Day" />
          </div>
          <div class="punch-actions">
            <button id="btn-add-holiday" type="button" class="btn btn-primary">Add Holiday</button>
            <button id="btn-load-default-holidays" type="button" class="btn btn-outline">Load National Holidays (${activeYear})</button>
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderGeofenceEditorSection(canEditZone, isSuperAdmin) {
  if (!canEditZone && !isSuperAdmin) return '';
  const g = appState.geofence;
  const polyText = (g.polygonPoints || []).map((pt) => `${pt[0]}, ${pt[1]}`).join('\n');
  const holidaysText = parseHolidayDates(g.holidays).join(', ');
  const secId = 'geofence-settings';
  const navCls = isSuperAdmin ? '' : getSectionNavClass('controls');

  return `
    <div class="grid-2 no-print ${navCls}" ${isSuperAdmin ? '' : 'data-nav-group="controls"'} data-section-id="${secId}">
      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">${escapeHtml(tr('geofenceCfgTitle'))}</h2>
            <p class="card-subtitle">${escapeHtml(tr('geofenceCfgSub'))}</p>
          </div>
          ${!isSuperAdmin ? `<div class="card-header-actions">${renderCollapseToggleBtn(secId)}</div>` : ''}
        </div>
        <div class="card-body ${!isSuperAdmin && isSectionCollapsed(secId) ? 'is-collapsed' : ''}">
        <form id="geofence-settings-form">
          <div class="form-group">
            <label for="cfg-office-name">${escapeHtml(tr('officeNameLabel'))}</label>
            <input id="cfg-office-name" type="text" value="${escapeHtml(g.officeName)}" required />
          </div>
          <div class="form-group">
            <label for="cfg-office-address">${escapeHtml(tr('officeAddressLabel'))}</label>
            <input id="cfg-office-address" type="text" value="${escapeHtml(g.officeAddress || '')}" required />
          </div>
          <div class="form-grid">
            <div class="form-group">
              <label for="cfg-office-lat">${escapeHtml(tr('centerLatLabel'))}</label>
              <input id="cfg-office-lat" type="number" step="0.000001" value="${g.officeLat}" required />
            </div>
            <div class="form-group">
              <label for="cfg-office-lng">${escapeHtml(tr('centerLngLabel'))}</label>
              <input id="cfg-office-lng" type="number" step="0.000001" value="${g.officeLng}" required />
            </div>
            <div class="form-group">
              <label for="cfg-radius">${escapeHtml(tr('radiusMetersLabel'))}</label>
              <input id="cfg-radius" type="number" min="15" value="${g.allowedRadiusMeters}" required />
            </div>
            <div class="form-group">
              <label for="cfg-max-acc">${escapeHtml(tr('maxAccLabel'))}</label>
              <input id="cfg-max-acc" type="number" min="10" value="${g.maxAccuracyMeters}" required />
            </div>
            <div class="form-group">
              <label for="cfg-max-speed">${escapeHtml(tr('maxSpeedLabel'))}</label>
              <input id="cfg-max-speed" type="number" min="20" value="${g.maxTravelSpeedKmh}" required />
            </div>
            <div class="form-group">
              <label for="cfg-grace-period">${escapeHtml(tr('gracePeriodLabel'))}</label>
              <input id="cfg-grace-period" type="number" min="0" max="180" value="${Number(g.gracePeriodMinutes ?? 15)}" required />
            </div>
          </div>
          <div class="form-group" style="margin-top:12px">
            <label for="cfg-holidays">${escapeHtml(tr('holidaysLabel'))}</label>
            <textarea id="cfg-holidays" rows="2" class="holidays-textarea" placeholder="2026-01-26, 2026-08-15, 2026-10-02">${escapeHtml(holidaysText)}</textarea>
            <small class="field-hint">Comma or newline separated (e.g. 2026-01-26, 2026-08-15, 2026-10-02)</small>
          </div>
          <div class="form-group">
            <label for="cfg-polygon-points">${escapeHtml(tr('polygonPointsLabel'))}</label>
            <textarea id="cfg-polygon-points" class="polygon-textarea">${escapeHtml(polyText)}</textarea>
          </div>
          <button type="submit" class="btn btn-primary">${escapeHtml(tr('saveGeofenceBtn'))}</button>
        </form>

        <div class="sim-box">
          <div class="sim-box-header">${escapeHtml(tr('zoneTestTitle'))}</div>
          <div class="form-grid">
            <div class="form-group" style="margin-bottom:0">
              <label for="zone-test-lat">${escapeHtml(tr('testLatLabel'))}</label>
              <input id="zone-test-lat" type="number" step="0.000001" value="${g.officeLat}" />
            </div>
            <div class="form-group" style="margin-bottom:0">
              <label for="zone-test-lng">${escapeHtml(tr('testLngLabel'))}</label>
              <input id="zone-test-lng" type="number" step="0.000001" value="${g.officeLng}" />
            </div>
            <div class="form-group" style="margin-bottom:0">
              <label for="zone-test-acc">${escapeHtml(tr('testAccLabel'))}</label>
              <input id="zone-test-acc" type="number" value="15" />
            </div>
            <div>
              <button id="btn-run-zone-test" type="button" class="btn btn-dark btn-full">${escapeHtml(tr('runZoneTestBtn'))}</button>
            </div>
          </div>
          <div id="zone-test-output" class="notice-banner hidden" style="margin-top:10px"></div>
        </div>
        </div>
      </section>

      ${
        isSuperAdmin
          ? `
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">${escapeHtml(tr('rootSecurityTitle'))}</h2>
              <p class="card-subtitle">${escapeHtml(tr('rootSecuritySub'))}</p>
            </div>
          </div>

          <form id="super-admin-creds-form" style="margin-bottom:22px">
            <div class="form-group">
              <label for="cfg-sadm-id">${escapeHtml(tr('newAdminIdLabel'))}</label>
              <input id="cfg-sadm-id" type="text" value="${escapeHtml(appState.superAdminAuth?.displayId || '')}" required />
            </div>
            <div class="form-group">
              <label for="cfg-sadm-pw">${escapeHtml(tr('newAdminPwLabel'))}</label>
              <div class="pw-input-wrap">
                <input id="cfg-sadm-pw" type="password" placeholder="••••••" />
                <button type="button" class="pw-toggle-btn" data-toggle-pw="cfg-sadm-pw" aria-label="Show password" aria-pressed="false">Show</button>
              </div>
            </div>
            <button type="submit" class="btn btn-dark">${escapeHtml(tr('saveAdminCredsBtn'))}</button>
          </form>

          <form id="backend-settings-form">
            <div class="form-group">
              <label for="cfg-backend-mode">${escapeHtml(tr('backendModeLabel'))}</label>
              <select id="cfg-backend-mode">
                <option value="demo" ${appState.mode === 'demo' ? 'selected' : ''}>Demo Mode (Local Hashed Storage)</option>
                <option value="live" ${appState.mode === 'live' ? 'selected' : ''}>Live Google Apps Script (Code.gs)</option>
              </select>
            </div>
            <div class="form-group">
              <label for="cfg-gas-url">${escapeHtml(tr('gasUrlLabel'))}</label>
              <input
                id="cfg-gas-url"
                type="url"
                placeholder="https://script.google.com/macros/s/.../exec"
                value="${escapeHtml(appState.appsScriptUrl)}"
              />
            </div>
            <button type="submit" class="btn btn-primary">${escapeHtml(tr('saveBackendBtn'))}</button>
          </form>
        </section>
      `
          : `
        <section class="card">
          <div class="notice-banner">${escapeHtml(tr('ownerRestrictedNotice'))}</div>
        </section>
      `
      }
    </div>
  `;
}

function bindSharedManagementEvents() {
  document.getElementById('report-month-select')?.addEventListener('change', (e) => {
    if (e.target.value) {
      activeMonthStr = e.target.value;
      const topMonth = document.getElementById('active-month-input');
      if (topMonth) topMonth.value = activeMonthStr;
      renderRoot();
    }
  });

  document.getElementById('report-period-select')?.addEventListener('change', (e) => {
    activeReportPeriod = e.target.value || '1m';
    renderRoot();
  });

  document.getElementById('btn-export-csv')?.addEventListener('click', () => {
    const { year, month } = parseActiveYearMonth();
    const showSalaryCols = hasPermission(appState, sessionUser.role, 'showSalaryColumns');
    const monthsList = resolveReportPeriodMonths(year, month, activeReportPeriod);
    const periodLabel = formatPeriodLabel(monthsList, activeReportPeriod);
    const rows = getReportSubjectUsers()
      .filter((emp) => ATTENDANCE_TRACKED_ROLES.includes(emp.role))
      .map((emp) => {
        const rep = calculatePeriodSalaryReport(emp, appState.attendance, appState.leaves, year, month, activeReportPeriod, {
          gracePeriodMinutes: Number(appState.geofence?.gracePeriodMinutes ?? 15),
          holidays: appState.geofence?.holidays || [],
          employees: appState.employees,
        });
        return { ...rep, salaryRestricted: !canActorViewTargetSalary(sessionUser, emp, showSalaryCols) };
      });
    const csv = generateSalaryCutCsv(rows, year, month, showSalaryCols, periodLabel);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const filename = `monthly-report-${activeMonthStr}-${activeReportPeriod}.csv`;
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast(tr('csvExportedToast', { file: filename }), 'success');
  });

  document.getElementById('btn-print-report')?.addEventListener('click', () => {
    document.body.classList.remove('printing-salary-slip', 'printing-letter-doc', 'printing-offer-letter', 'printing-experience-letter');
    document.querySelectorAll('.letter-doc-modal.is-printing-letter').forEach((m) => m.classList.remove('is-printing-letter'));
    document.getElementById('dynamic-letter-print-page')?.remove();
    window.print();
  });

  document.querySelectorAll('[data-approve-leave]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-approve-leave');
      const res = reviewLeave(appState, sessionUser, id, 'APPROVED');
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      appState = res.state;
      syncLiveAction('reviewLeave', { actorId: sessionUser.id, leaveId: id, decision: 'APPROVED' });
      showToast(tr('leaveApprovedToast'), 'success');
      renderRoot();
    });
  });

  document.querySelectorAll('[data-reject-leave]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-reject-leave');
      const res = reviewLeave(appState, sessionUser, id, 'REJECTED');
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      appState = res.state;
      syncLiveAction('reviewLeave', { actorId: sessionUser.id, leaveId: id, decision: 'REJECTED' });
      showToast(tr('leaveRejectedToast'), 'info');
      renderRoot();
    });
  });

  document.querySelectorAll('[data-approve-att-req]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-approve-att-req');
      const res = reviewAttendanceRequest(appState, sessionUser, id, 'APPROVED');
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      appState = res.state;
      syncLiveAction('reviewAttendanceRequest', { actorId: sessionUser.id, reqId: id, decision: 'APPROVED' });
      showToast('Attendance request approved.', 'success');
      renderRoot();
    });
  });

  document.querySelectorAll('[data-reject-att-req]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-reject-att-req');
      const res = reviewAttendanceRequest(appState, sessionUser, id, 'REJECTED');
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      appState = res.state;
      syncLiveAction('reviewAttendanceRequest', { actorId: sessionUser.id, reqId: id, decision: 'REJECTED' });
      showToast('Attendance request rejected.', 'info');
      renderRoot();
    });
  });

  document.getElementById('manual-att-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const empId = document.getElementById('manual-att-emp')?.value || '';
    const date = document.getElementById('manual-att-date')?.value || '';
    const status = document.getElementById('manual-att-status')?.value || '';
    const reason = document.getElementById('manual-att-reason')?.value.trim() || '';
    const res = overrideAttendanceStatus(appState, sessionUser, { empId, date, status, reason });
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    appState = res.state;
    syncLiveAction('overrideAttendanceStatus', {
      actorId: sessionUser.id,
      empId,
      date,
      status,
      reason,
    });
    showToast(`Status updated to ${res.record?.status || status} for ${date}.`, 'success');
    renderRoot();
  });

  document.getElementById('btn-sync-users')?.addEventListener('click', () => {
    refreshFromLiveBackend(false);
  });

  const deptInputEl = document.getElementById('new-emp-dept');
  const deptChecks = Array.from(document.querySelectorAll('#new-emp-dept-multiselect [data-dept-opt]'));
  if (deptInputEl && deptChecks.length) {
    const presetLowerSet = new Set(LETTER_DESIGNATION_PRESETS.map((d) => d.toLowerCase()));
    deptChecks.forEach((cb) => {
      cb.addEventListener('change', () => {
        const selectedPresets = deptChecks
          .filter((el) => el.checked)
          .map((el) => el.getAttribute('data-dept-opt'))
          .filter(Boolean);
        const existingCustomTokens = String(deptInputEl.value || '')
          .split(/[,;/|+&]+/)
          .map((s) => s.trim())
          .filter((tok) => tok && tok.toLowerCase() !== 'clinic operations' && !presetLowerSet.has(tok.toLowerCase()));
        const combined = [...selectedPresets, ...existingCustomTokens];
        deptInputEl.value = combined.length ? combined.join(', ') : 'Clinic Operations';
      });
    });
    deptInputEl.addEventListener('input', () => {
      const curTokens = String(deptInputEl.value || '')
        .split(/[,;/|+&]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      deptChecks.forEach((cb) => {
        const opt = String(cb.getAttribute('data-dept-opt') || '').toLowerCase();
        cb.checked = curTokens.includes(opt);
      });
    });
  }

  bindPasswordStrengthWidget('new-emp-password', 'user-pw-strength-box');

  const previewCardBox = document.getElementById('staff-onboarding-card-preview');
  const syncOnboardingCardPreview = () => {
    if (!previewCardBox) return;
    const editingObj = editingUserId
      ? appState.employees.find((e) => String(e.id).toLowerCase() === String(editingUserId).toLowerCase())
      : null;
    previewCardBox.innerHTML = renderStaffOnboardingCardHtml({
      id: editingObj?.id || '',
      empCode: editingObj?.empCode || '',
      displayId: document.getElementById('new-emp-id')?.value.trim() || '',
      name: document.getElementById('new-emp-name')?.value.trim() || '',
      role: document.getElementById('new-emp-role')?.value || ROLES.STAFF,
      department: document.getElementById('new-emp-dept')?.value.trim() || 'Clinic Operations',
      shiftStart: document.getElementById('new-emp-shift-start')?.value || '09:30',
      shiftEnd: document.getElementById('new-emp-shift-end')?.value || '18:30',
      weekOffDay: document.getElementById('new-emp-weekoff')?.value || 'None',
      joinDate: document.getElementById('new-emp-doj')?.value || getLocalTodayYmd(),
    });
  };
  [
    'new-emp-id',
    'new-emp-name',
    'new-emp-role',
    'new-emp-dept',
    'new-emp-shift-start',
    'new-emp-shift-end',
    'new-emp-weekoff',
    'new-emp-doj',
  ].forEach((fieldId) => {
    const el = document.getElementById(fieldId);
    if (el) {
      el.addEventListener('input', syncOnboardingCardPreview);
      el.addEventListener('change', syncOnboardingCardPreview);
    }
  });
  deptChecks.forEach((cb) => cb.addEventListener('change', syncOnboardingCardPreview));

  document.getElementById('user-mgmt-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const isEditing = Boolean(editingUserId);
    const payload = {
      id: document.getElementById('new-emp-id').value.trim(),
      name: document.getElementById('new-emp-name').value.trim(),
      role: document.getElementById('new-emp-role').value,
      department: document.getElementById('new-emp-dept').value.trim(),
      shiftStart: document.getElementById('new-emp-shift-start').value,
      shiftEnd: document.getElementById('new-emp-shift-end').value,
      weekOffDay: document.getElementById('new-emp-weekoff')?.value || 'None',
      joinDate: document.getElementById('new-emp-doj')?.value || '',
      dob: document.getElementById('new-emp-dob')?.value || '',
      anniversaryDate: document.getElementById('new-emp-anniversary')?.value || '',
      monthlySalary: document.getElementById('new-emp-salary').value,
      password: document.getElementById('new-emp-password').value,
    };

    let syncedOnLive = false;
    if (resolveEffectiveMode(appState) === 'live') {
      const liveAction = isEditing ? 'editUser' : 'addUser';
      const livePayload = isEditing
        ? { actorId: sessionUser.id, authToken: sessionUser.authToken || '', originalId: editingUserId, ...payload }
        : { actorId: sessionUser.id, authToken: sessionUser.authToken || '', ...payload };
      const liveRes = await callAppsScript(appState.appsScriptUrl, liveAction, livePayload);
      if (!liveRes.ok && !liveRes.fallbackToDemo) {
        showToast(liveRes.error || 'Failed to save user on live backend.', 'error');
        return;
      }
      if (liveRes.ok) {
        syncedOnLive = true;
        if (liveRes.employee) upsertLiveUserToLocalCache(liveRes.employee);
      }
    }

    const res = isEditing
      ? editUser(appState, sessionUser, editingUserId, payload)
      : addUser(appState, sessionUser, payload);

    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    const shouldOpenOffer = !isEditing && Boolean(document.getElementById('new-emp-open-offer-letter')?.checked);
    const createdEmp = !isEditing ? res.employee : null;
    appState = res.state;
    const msgKey = isEditing ? 'userUpdatedToast' : 'userAddedToast';
    editingUserId = null;
    lastAddedOfferEmpId = createdEmp && canActorIssueOfferLetter(sessionUser.role) ? createdEmp.id : null;
    showToast(tr(msgKey, { name: res.employee.name, id: getEmployeeDisplayCode(res.employee, appState.employees) }), 'success');
    renderRoot();
    if (shouldOpenOffer && createdEmp) {
      openOfferLetterModal(createdEmp);
    }
    if (syncedOnLive) {
      refreshFromLiveBackend(true);
    }
  });

  document.getElementById('btn-preview-offer-from-form')?.addEventListener('click', () => {
    if (!canActorIssueOfferLetter(sessionUser?.role)) {
      showToast('Restricted: Offer Letter access is only for Coordinator and above.', 'error');
      return;
    }
    const draftName = document.getElementById('new-emp-name')?.value?.trim();
    if (!draftName) {
      showToast('Please enter employee Full Name first to preview Offer Letter.', 'error');
      return;
    }
    openOfferLetterModal({
      name: draftName,
      role: document.getElementById('new-emp-role')?.value || ROLES.STAFF,
      department: document.getElementById('new-emp-dept')?.value?.trim() || '',
      joinDate: document.getElementById('new-emp-doj')?.value || getLocalTodayYmd(),
      monthlySalary: Number(document.getElementById('new-emp-salary')?.value || 0) || 20000,
    });
  });

  document.getElementById('btn-dismiss-offer-banner')?.addEventListener('click', () => {
    lastAddedOfferEmpId = null;
    renderRoot({ preserveScroll: true });
  });

  document.getElementById('cancel-edit-user-btn')?.addEventListener('click', () => {
    editingUserId = null;
    renderRoot();
  });

  document.querySelectorAll('[data-edit-emp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      editingUserId = btn.getAttribute('data-edit-emp');
      editingSalaryUserId = null;
      renderRoot();
    });
  });

  document.querySelectorAll('[data-edit-salary]').forEach((btn) => {
    btn.addEventListener('click', () => {
      editingSalaryUserId = btn.getAttribute('data-edit-salary');
      renderRoot();
    });
  });

  document.getElementById('cancel-inline-salary-btn')?.addEventListener('click', () => {
    editingSalaryUserId = null;
    renderRoot();
  });

  document.querySelectorAll('[data-save-salary]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const empId = btn.getAttribute('data-save-salary');
      const newSalary = document.getElementById('inline-salary-input')?.value;
      const res = updateUserSalary(appState, sessionUser, empId, newSalary);
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      appState = res.state;
      syncLiveAction('updateUserSalary', {
        actorId: sessionUser.id,
        targetId: empId,
        monthlySalary: Number(newSalary),
      });
      editingSalaryUserId = null;
      showToast(
        tr('salaryUpdatedToast', {
          name: res.employee.name,
          id: getEmployeeDisplayCode(res.employee, appState.employees),
          amt: Number(res.employee.monthlySalary || 0).toLocaleString('en-IN'),
        }),
        'success'
      );
      renderRoot();
    });
  });

  document.querySelectorAll('[data-delete-emp]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const empId = btn.getAttribute('data-delete-emp');
      const targetObj = appState.employees.find((e) => String(e.id).toLowerCase() === String(empId).toLowerCase());
      const targetCode = targetObj ? getEmployeeDisplayCode(targetObj, appState.employees) : empId;
      const confirmed = await openConfirmModal(
        tr('deleteUserTitle'),
        tr('deleteUserMsg', { id: targetCode })
      );
      if (!confirmed) return;
      const res = deleteUser(appState, sessionUser, empId);
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      if (editingUserId === empId) editingUserId = null;
      if (editingSalaryUserId === empId) editingSalaryUserId = null;
      if (lastAddedOfferEmpId === empId) lastAddedOfferEmpId = null;
      appState = res.state;
      syncLiveAction('deleteUser', { actorId: sessionUser.id, targetId: empId });
      showToast(tr('userDeletedToast', { id: targetCode }), 'info');
      renderRoot();
    });
  });

  document.querySelectorAll('[data-vis-role]').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      const roleKey = checkbox.getAttribute('data-vis-role');
      const permKey = checkbox.getAttribute('data-vis-key');
      const res = updateVisibilityToggle(appState, sessionUser, roleKey, permKey, checkbox.checked);
      if (!res.ok) {
        showToast(res.error, 'error');
        checkbox.checked = !checkbox.checked;
        return;
      }
      appState = res.state;
      syncLiveAction('updateVisibilityConfig', {
        actorId: sessionUser.id,
        roleKey,
        permKey,
        enabled: checkbox.checked,
      });
      showToast(
        tr('toggleUpdatedToast', { role: roleKey, perm: permKey, val: checkbox.checked ? 'ON' : 'OFF' }),
        'success'
      );
      renderRoot();
    });
  });

  document.querySelectorAll('[data-lock-role]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const roleKey = btn.getAttribute('data-lock-role');
      const permKey = btn.getAttribute('data-lock-key');
      const nextLock = btn.getAttribute('data-lock-next') === '1';
      const res = updateVisibilityLock(appState, sessionUser, roleKey, permKey, nextLock);
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      appState = res.state;
      syncLiveAction('updateVisibilityLock', {
        actorId: sessionUser.id,
        roleKey,
        permKey,
        locked: nextLock,
      });
      showToast(
        tr('lockUpdatedToast', { role: roleKey, perm: permKey, state: nextLock ? 'LOCKED' : 'UNLOCKED' }),
        'success'
      );
      renderRoot();
    });
  });

  document.getElementById('geofence-settings-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const polygonPoints = parsePolygonPointsText(document.getElementById('cfg-polygon-points').value);
    const settingsPayload = {
      officeName: document.getElementById('cfg-office-name').value,
      officeAddress: document.getElementById('cfg-office-address').value,
      officeLat: document.getElementById('cfg-office-lat').value,
      officeLng: document.getElementById('cfg-office-lng').value,
      allowedRadiusMeters: document.getElementById('cfg-radius').value,
      maxAccuracyMeters: document.getElementById('cfg-max-acc').value,
      maxTravelSpeedKmh: document.getElementById('cfg-max-speed').value,
      gracePeriodMinutes: document.getElementById('cfg-grace-period')?.value ?? 15,
      holidays: document.getElementById('cfg-holidays')?.value ?? '',
      polygonPoints,
    };
    const res = updateGeofenceConfig(appState, sessionUser, settingsPayload);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    appState = res.state;
    syncLiveAction('updateSettings', {
      actorId: sessionUser.id,
      settings: settingsPayload,
    });
    showToast(tr('geofenceSavedToast'), 'success');
    renderRoot();
  });

  document.getElementById('btn-add-holiday')?.addEventListener('click', () => {
    const hDate = normalizeDateToYmd(document.getElementById('manual-holiday-date')?.value || '');
    const hLabel = String(document.getElementById('manual-holiday-label')?.value || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(hDate)) {
      showToast('Please select a valid holiday date.', 'error');
      return;
    }
    const existing = parseHolidayDates(appState.geofence?.holidays);
    const nextList = [...new Set([...existing, hDate])].sort();
    const nextLabels = {
      ...(appState.geofence?.holidayLabels || {}),
      [hDate]: hLabel || getHolidayLabel(hDate, appState.geofence?.holidayLabels),
    };
    const res = updateHolidaysConfig(appState, sessionUser, nextList, nextLabels);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    appState = res.state;
    syncLiveAction('updateHolidays', {
      actorId: sessionUser.id,
      holidays: res.state.geofence.holidays,
      holidayLabels: res.state.geofence.holidayLabels,
    });
    showToast(`Holiday added: ${hDate} (${nextLabels[hDate]})`, 'success');
    renderRoot({ preserveScroll: true });
  });

  document.getElementById('btn-load-default-holidays')?.addEventListener('click', () => {
    const activeYr = parseActiveYearMonth().year;
    const stdDates = buildDefaultNationalHolidaysForYear(activeYr);
    const stdLabels = buildDefaultHolidayLabelsMap(activeYr);
    const existing = parseHolidayDates(appState.geofence?.holidays);
    const nextList = [...new Set([...existing, ...stdDates])].sort();
    const nextLabels = {
      ...stdLabels,
      ...(appState.geofence?.holidayLabels || {}),
    };
    const res = updateHolidaysConfig(appState, sessionUser, nextList, nextLabels);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    appState = res.state;
    syncLiveAction('updateHolidays', {
      actorId: sessionUser.id,
      holidays: res.state.geofence.holidays,
      holidayLabels: res.state.geofence.holidayLabels,
    });
    showToast(`Loaded main National Holidays for ${activeYr}.`, 'success');
    renderRoot({ preserveScroll: true });
  });

  document.querySelectorAll('[data-remove-holiday]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const remDate = btn.getAttribute('data-remove-holiday');
      if (!remDate) return;
      const existing = parseHolidayDates(appState.geofence?.holidays);
      const nextList = existing.filter((d) => d !== remDate);
      const nextLabels = { ...(appState.geofence?.holidayLabels || {}) };
      delete nextLabels[remDate];
      const res = updateHolidaysConfig(appState, sessionUser, nextList, nextLabels);
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      appState = res.state;
      syncLiveAction('updateHolidays', {
        actorId: sessionUser.id,
        holidays: res.state.geofence.holidays,
        holidayLabels: res.state.geofence.holidayLabels,
      });
      showToast(`Removed holiday ${remDate}.`, 'info');
      renderRoot({ preserveScroll: true });
    });
  });

  document.getElementById('btn-run-zone-test')?.addEventListener('click', () => {
    const lat = Number(document.getElementById('zone-test-lat').value);
    const lng = Number(document.getElementById('zone-test-lng').value);
    const accuracy = Number(document.getElementById('zone-test-acc').value);
    const result = evaluateGeofenceAndAntiSpoof(
      { lat, lng, accuracy, timestamp: Date.now() },
      appState.geofence,
      [],
      Date.now()
    );
    const outEl = document.getElementById('zone-test-output');
    outEl.classList.remove('hidden');
    outEl.innerHTML = result.allowed
      ? `<strong style="color:var(--success)">APPROVED (Inside Marked Zone)</strong> • Distance: ${result.distanceMeters}m • Polygon: ${result.insidePolygon}`
      : `<strong style="color:var(--danger)">REJECTED (Leave/Off)</strong> • Distance: ${result.distanceMeters}m • Polygon: ${result.insidePolygon} • ${escapeHtml(result.reasons.join('; '))}`;
  });
}

/* ==================== COORDINATOR / MANAGER / SENIOR MANAGER / OWNER ==================== */
function renderManagementDashboard(role) {
  const isOwner = role === ROLES.OWNER;
  const isTracked = ATTENDANCE_TRACKED_ROLES.includes(role);
  const emp = appState.employees.find(
    (e) => String(e.id).toLowerCase() === String(sessionUser.id).toLowerCase()
  );
  const refDate = getReferenceDateForActiveMonth();
  const myBalances =
    isTracked && emp
      ? calculateLeaveBalances(
          emp,
          appState.leaves,
          refDate,
          appState.attendance,
          appState.geofence?.holidays || []
        )
      : null;
  const myLeaves = isTracked && emp
    ? filterLeavesForMonth(
        appState.leaves.filter((l) => String(l.empId).toLowerCase() === String(emp.id).toLowerCase()),
        activeMonthStr
      )
    : [];

  const allowExport = hasPermission(appState, role, 'showSalaryCutExport');
  const allowManage = hasPermission(appState, role, 'canManageEmployees');
  const allowApprove = hasPermission(appState, role, 'canApproveLeaves');
  const allowStatusLog = hasPermission(appState, role, 'showAttendanceStatusLog');
  const allowAntiSpoof = hasPermission(appState, role, 'showAntiSpoofAuditLog');
  const allowOwnerVis =
    isOwner && hasPermission(appState, ROLES.OWNER, 'canManageUnlockedVisibility');
  const allowGeofence = isOwner && hasPermission(appState, ROLES.OWNER, 'canEditGeofence');
  const allowHolidays = canActorManageHolidays(appState, sessionUser);

  const noneEnabled =
    !allowExport &&
    !allowManage &&
    !allowApprove &&
    !allowStatusLog &&
    !allowAntiSpoof &&
    !allowOwnerVis &&
    !allowGeofence &&
    !allowHolidays;
  const navTabs = getMobileNavTabs(role, allowOwnerVis || allowGeofence || allowHolidays);

  return `
    ${renderMobileNavBar(navTabs)}

    ${isTracked ? renderAttendancePunchSection() : ''}
    ${isTracked ? renderAttendanceRequestSection() : ''}

    ${
      noneEnabled
        ? `<div class="notice-banner">${escapeHtml(tr('allHiddenNotice', { role }))}</div>`
        : ''
    }

    ${allowOwnerVis ? renderVisibilityControlsSection(false) : ''}
    ${allowHolidays ? renderHolidayManagerSection(false) : ''}
    ${allowGeofence ? renderGeofenceEditorSection(true, false) : ''}
    ${renderLeaveApprovalSection(allowApprove)}
    ${renderSalaryCutReportSection(allowExport)}
    ${renderUserManagementSection(allowManage)}
    ${renderAttendanceStatusLogSection(allowStatusLog, false)}
    ${renderAntiSpoofAuditLogSection(allowAntiSpoof, false)}
    ${isTracked && myBalances ? renderLeaveBalanceSection(myBalances) : ''}
    ${isTracked ? renderApplyLeaveSection(myLeaves) : ''}
    ${activeMobileTab === 'checklist' ? renderRoomChecklistDemoSection() : ''}
  `;
}

function bindManagementEvents() {
  bindDashboardCommonEvents();
  bindAttendancePunchEvents();
  bindAttendanceRequestEvents();
  bindSelfLeaveFormEvent();
  bindSharedManagementEvents();
  bindRoomChecklistDemoEvents();
}

/* ==================== SUPER ADMIN DASHBOARD ==================== */
function renderSuperAdminDashboard() {
  const tabs = [
    { id: 'visibility', label: tr('tabVisibility'), target: 'visibility-controls' },
    { id: 'reports', label: tr('tabReports'), target: 'monthly-report' },
    { id: 'leaves', label: tr('tabLeaves'), target: 'leave-approval-queue' },
    { id: 'users', label: tr('tabUsers'), target: 'user-mgmt' },
    { id: 'attStatus', label: tr('tabAttStatus'), target: 'att-status-log' },
    { id: 'antiSpoof', label: tr('tabAntiSpoof'), target: 'anti-spoof-log' },
    { id: 'checklist', label: tr('navChecklist'), target: 'room-checklist-demo' },
    { id: 'settings', label: tr('tabSettings'), target: 'geofence-settings' },
    { id: 'all', label: tr('navAll'), target: 'dashboard-content' },
  ];

  if (!tabs.some((tb) => tb.id === activeTab)) {
    activeTab = 'visibility';
  }

  let bodyHtml = '';
  if (activeTab === 'visibility') {
    bodyHtml = renderVisibilityControlsSection(true);
  } else if (activeTab === 'reports') {
    bodyHtml = renderSalaryCutReportSection(true);
  } else if (activeTab === 'leaves') {
    bodyHtml = renderLeaveApprovalSection(true);
  } else if (activeTab === 'users') {
    bodyHtml = renderUserManagementSection(true);
  } else if (activeTab === 'attStatus') {
    bodyHtml = renderAttendanceStatusLogSection(true, false);
  } else if (activeTab === 'antiSpoof') {
    bodyHtml = renderAntiSpoofAuditLogSection(true, false);
  } else if (activeTab === 'checklist') {
    bodyHtml = renderRoomChecklistDemoSection();
  } else if (activeTab === 'settings') {
    bodyHtml = `${renderHolidayManagerSection(true)}${renderGeofenceEditorSection(true, true)}`;
  } else if (activeTab === 'all') {
    bodyHtml = `
      ${renderVisibilityControlsSection(true)}
      ${renderLeaveApprovalSection(true)}
      ${renderSalaryCutReportSection(true)}
      ${renderUserManagementSection(true)}
      ${renderAttendanceStatusLogSection(true, false)}
      ${renderAntiSpoofAuditLogSection(true, false)}
      ${renderHolidayManagerSection(true)}
      ${renderGeofenceEditorSection(true, true)}
    `;
  }

  return `
    <nav class="nav-pills no-print" aria-label="Super Admin Sections">
      ${tabs
        .map(
          (tb) => `
        <button
          type="button"
          class="nav-pill ${activeTab === tb.id ? 'active' : ''}"
          data-admin-tab="${tb.id}"
          data-target="${escapeHtml(tb.target)}"
        >
          ${escapeHtml(tb.label)}
        </button>
      `
        )
        .join('')}
    </nav>
    ${bodyHtml}
  `;
}

function bindSuperAdminEvents() {
  document.querySelectorAll('[data-admin-tab]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      activeTab = btn.getAttribute('data-admin-tab') || 'visibility';
      const targetId = btn.getAttribute('data-target') || '';
      renderRoot({
        scrollTargetSectionId: activeTab === 'all' ? '' : targetId,
        preserveScroll: true,
      });
    });
  });

  bindDashboardCommonEvents();
  bindAttendancePunchEvents();
  bindSharedManagementEvents();
  bindRoomChecklistDemoEvents();

  document.getElementById('super-admin-creds-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const newId = document.getElementById('cfg-sadm-id').value;
    const newPw = document.getElementById('cfg-sadm-pw').value;
    const res = updateSuperAdminCredentials(appState, sessionUser, newId, newPw);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    appState = res.state;
    sessionUser = res.user;
    saveSession(sessionUser);
    showToast(tr('adminCredsUpdatedToast'), 'success');
    renderRoot();
  });

  document.getElementById('backend-settings-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const mode = document.getElementById('cfg-backend-mode').value;
    const url = document.getElementById('cfg-gas-url').value;
    const res = updateBackendSettings(appState, sessionUser, mode, url);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    appState = res.state;
    showToast(tr('backendSavedToast', { mode: appState.mode.toUpperCase() }), 'success');
    renderRoot();
  });
}

/* ==================== BOOTSTRAP ==================== */
function initApp() {
  document.getElementById('tab-normal-login').addEventListener('click', () => switchLoginTab('normal', true));
  document.getElementById('tab-admin-login').addEventListener('click', () => switchLoginTab('admin', true));

  document.getElementById('login-lang-select').addEventListener('change', (e) => {
    loginLangManuallyChosen = true;
    currentLang = e.target.value;
    applyStaticLoginTranslations();
  });

  document.getElementById('app-lang-select').addEventListener('change', (e) => {
    currentLang = e.target.value;
    renderRoot();
  });

  document.querySelectorAll('[data-fill-normal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('normal-id').value = btn.getAttribute('data-fill-normal');
      document.getElementById('normal-password').value = btn.getAttribute('data-fill-pw');
    });
  });

  document.addEventListener('click', (e) => {
    const toggleBtn = e.target.closest?.('[data-toggle-pw]');
    if (!toggleBtn) return;
    const targetId = toggleBtn.getAttribute('data-toggle-pw');
    const input = document.getElementById(targetId);
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    toggleBtn.textContent = show ? 'Hide' : 'Show';
    toggleBtn.setAttribute('aria-pressed', show ? 'true' : 'false');
    toggleBtn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  });

  document.getElementById('normal-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('normal-login-error');
    const id = String(document.getElementById('normal-id').value || '').trim().toLowerCase();
    const pw = String(document.getElementById('normal-password').value ?? '');

    let res = null;
    if (resolveEffectiveMode(appState) === 'live') {
      const liveRes = await callAppsScript(appState.appsScriptUrl, 'login', { id, password: pw });
      if (liveRes.ok) {
        if (liveRes.visibility) appState.visibility = liveRes.visibility;
        if (liveRes.visibilityLocks) appState.visibilityLocks = liveRes.visibilityLocks;
        const userWithToken = { ...liveRes.user, authToken: liveRes.authToken || '' };
        upsertLiveUserToLocalCache(liveRes.user);
        res = { ok: true, user: userWithToken };
      } else if (!liveRes.fallbackToDemo) {
        res = liveRes;
      }
    }
    if (!res) {
      res = loginStandard(appState, id, pw);
    }
    if (!res.ok) {
      errEl.textContent = res.error ? `${tr('invalidNormalLogin')} (${res.error})` : tr('invalidNormalLogin');
      errEl.classList.remove('hidden');
      return;
    }

    errEl.classList.add('hidden');
    hasShownAuthWarn = false;
    sessionUser = res.user;
    activeMobileTab = 'all';
    saveSession(sessionUser);
    const loginDropdown = document.getElementById('login-lang-select').value;
    currentLang = loginLangManuallyChosen ? (loginDropdown || 'en') : getDefaultLanguageForRole(sessionUser);
    showToast(
      tr('welcomeToast', {
        name: formatUiDisplayName(sessionUser.name, sessionUser.role),
        role: formatUiRoleLabel(sessionUser.role, 'Owner') || sessionUser.role,
      }),
      'success'
    );
    renderRoot({ preserveScroll: false });
    await refreshFromLiveBackend(true);
  });

  document.getElementById('admin-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('admin-login-error');
    const id = String(document.getElementById('admin-id').value || '').trim().toLowerCase();
    const pw = String(document.getElementById('admin-password').value ?? '');

    let res = null;
    if (resolveEffectiveMode(appState) === 'live') {
      const liveRes = await callAppsScript(appState.appsScriptUrl, 'adminLogin', { id, password: pw });
      if (liveRes.ok) {
        if (liveRes.visibility) appState.visibility = liveRes.visibility;
        if (liveRes.visibilityLocks) appState.visibilityLocks = liveRes.visibilityLocks;
        const adminWithToken = { ...liveRes.user, authToken: liveRes.authToken || '' };
        upsertLiveUserToLocalCache(liveRes.user);
        res = { ok: true, user: adminWithToken };
      } else if (!liveRes.fallbackToDemo) {
        res = liveRes;
      }
    }
    if (!res) {
      res = loginAdminEntry(appState, id, pw);
    }
    if (!res.ok) {
      errEl.textContent = res.error?.includes('Staff')
        ? tr('staffBlockedAdminLogin')
        : res.error
        ? `${tr('invalidAdminLogin')} (${res.error})`
        : tr('invalidAdminLogin');
      errEl.classList.remove('hidden');
      return;
    }

    errEl.classList.add('hidden');
    hasShownAuthWarn = false;
    sessionUser = res.user;
    activeTab = sessionUser.role === ROLES.SUPER_ADMIN ? 'visibility' : 'reports';
    activeMobileTab = 'all';
    saveSession(sessionUser);
    const adminLoginLang = document.getElementById('login-lang-select').value;
    currentLang =
      sessionUser.role === ROLES.SUPER_ADMIN
        ? 'en'
        : loginLangManuallyChosen
        ? (adminLoginLang || 'en')
        : getDefaultLanguageForRole(sessionUser);
    showToast(tr('adminAuthToast'), 'success');
    renderRoot({ preserveScroll: false });
    await refreshFromLiveBackend(true);
  });

  document.getElementById('logout-btn').addEventListener('click', () => {
    sessionUser = null;
    editingUserId = null;
    editingSalaryUserId = null;
    lastAddedOfferEmpId = null;
    activeMobileTab = 'all';
    saveSession(null);
    document.getElementById('normal-password').value = '';
    document.getElementById('admin-password').value = '';
    switchLoginTab('normal', true);
    renderRoot();
  });

  document.getElementById('active-month-input').addEventListener('change', (e) => {
    if (e.target.value) {
      activeMonthStr = e.target.value;
      renderRoot();
    }
  });

  document.getElementById('reset-demo-btn').addEventListener('click', async () => {
    if (!sessionUser || sessionUser.role !== ROLES.SUPER_ADMIN) return;
    const confirmed = await openConfirmModal(tr('resetDemoTitle'), tr('resetDemoMsg'));
    if (!confirmed) return;

    const isLive = resolveEffectiveMode(appState) === 'live';
    if (isLive) {
      const liveRes = await callAppsScript(appState.appsScriptUrl, 'resetAllData', {
        actorId: sessionUser.id,
        authToken: sessionUser.authToken || '',
      });
      if (!liveRes.ok) {
        showToast(liveRes.error || 'Failed to reset live Google Sheet.', 'error');
        return;
      }
    }

    const res = resetAllDataState(appState, sessionUser);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    appState = res.state;
    showToast(isLive ? tr('demoRestoredLiveSafe') : tr('demoRestored'), 'success');
    renderRoot();
  });

  window.addEventListener('storage', () => {
    appState = loadState();
    sessionUser = loadSession();
    renderRoot();
  });

  document.getElementById('login-install-btn')?.addEventListener('click', handleInstallAppClick);
  document.getElementById('app-install-btn')?.addEventListener('click', handleInstallAppClick);
  document.getElementById('install-modal-close-btn')?.addEventListener('click', () => {
    document.getElementById('install-modal')?.classList.add('hidden');
  });
  const prepareSalarySlipPrintFit = () => {
    const slipModal = document.getElementById('salary-slip-modal');
    const slipSheet = document.getElementById('salary-slip-body');
    if (!slipModal || slipModal.classList.contains('hidden') || !slipSheet) return false;
    document.body.classList.remove('printing-offer-letter');
    document.body.classList.add('printing-salary-slip');
    slipSheet.style.removeProperty('--slip-auto-zoom');
    const h = slipSheet.scrollHeight || 0;
    const w = slipSheet.scrollWidth || 0;
    const heightScale = h > 560 ? 560 / h : 1;
    const widthScale = w > 780 ? 780 / w : 1;
    const autoScale = Math.max(0.72, Math.min(1, heightScale, widthScale));
    slipSheet.style.setProperty('--slip-auto-zoom', autoScale.toFixed(3));
    return true;
  };

  const cleanupSalarySlipPrint = () => {
    document.body.classList.remove('printing-salary-slip');
    const slipSheet = document.getElementById('salary-slip-body');
    if (slipSheet) slipSheet.style.removeProperty('--slip-auto-zoom');
  };

  const syncLetterPrintPageRule = (active) => {
    const styleId = 'dynamic-letter-print-page';
    let styleEl = document.getElementById(styleId);
    if (active) {
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = styleId;
        styleEl.textContent = '@page { size: A4 portrait; margin: 10mm 12mm; }';
        document.head.appendChild(styleEl);
      }
    } else if (styleEl) {
      styleEl.remove();
    }
  };

  const prepareLetterDocPrint = (preferredModalId = '') => {
    const candidates = preferredModalId
      ? [document.getElementById(preferredModalId)]
      : Array.from(document.querySelectorAll('.letter-doc-modal'));
    const targetModal = candidates.find((el) => el && !el.classList.contains('hidden'));
    if (!targetModal) return false;
    document.body.classList.remove('printing-salary-slip');
    document.querySelectorAll('.letter-doc-modal.is-printing-letter').forEach((el) => el.classList.remove('is-printing-letter'));
    targetModal.classList.add('is-printing-letter');
    document.body.classList.add('printing-letter-doc');
    if (targetModal.id === 'offer-letter-modal') {
      document.body.classList.add('printing-offer-letter');
      const offerBody = document.getElementById('offer-letter-body');
      if (offerBody) {
        offerBody.style.removeProperty('--offer-print-zoom');
        if ((offerBody.offsetWidth || 0) >= 600 && (offerBody.scrollHeight || 0) > 990) {
          const z = Math.max(0.84, Math.min(1, 990 / offerBody.scrollHeight));
          offerBody.style.setProperty('--offer-print-zoom', z.toFixed(3));
        }
      }
    } else if (targetModal.id === 'experience-letter-modal') {
      document.body.classList.add('printing-experience-letter');
    }
    syncLetterPrintPageRule(true);
    return true;
  };

  const cleanupLetterDocPrint = () => {
    document.body.classList.remove('printing-letter-doc', 'printing-offer-letter', 'printing-experience-letter');
    document.querySelectorAll('.letter-doc-modal.is-printing-letter').forEach((el) => el.classList.remove('is-printing-letter'));
    document.getElementById('offer-letter-body')?.style.removeProperty('--offer-print-zoom');
    syncLetterPrintPageRule(false);
  };

  window.addEventListener('beforeprint', () => {
    if (!prepareLetterDocPrint()) {
      prepareSalarySlipPrintFit();
    }
  });
  window.addEventListener('afterprint', () => {
    cleanupSalarySlipPrint();
    cleanupLetterDocPrint();
  });

  document.getElementById('salary-slip-close-btn')?.addEventListener('click', () => {
    cleanupSalarySlipPrint();
    document.getElementById('salary-slip-modal')?.classList.add('hidden');
  });
  document.getElementById('btn-print-salary-slip')?.addEventListener('click', () => {
    cleanupLetterDocPrint();
    prepareSalarySlipPrintFit();
    window.print();
  });
  document.getElementById('offer-letter-close-btn')?.addEventListener('click', () => {
    cleanupLetterDocPrint();
    document.getElementById('offer-letter-modal')?.classList.add('hidden');
  });
  document.getElementById('btn-print-offer-letter')?.addEventListener('click', () => {
    if (!canActorIssueLetter(sessionUser?.role)) {
      showToast('Restricted: Offer Letter access is only for Coordinator and above.', 'error');
      return;
    }
    if (resolveEffectiveMode(appState) === 'live' && sessionUser) {
      syncLiveAction('issueOfferLetter', {
        actorId: sessionUser.id,
        empId: activeOfferMeta.empId,
        candidateName: activeOfferMeta.name,
        designation: activeOfferMeta.designation,
        joinDate: activeOfferMeta.joinDate,
      });
    }
    prepareLetterDocPrint('offer-letter-modal');
    window.print();
  });
  document.getElementById('experience-letter-close-btn')?.addEventListener('click', () => {
    cleanupLetterDocPrint();
    document.getElementById('experience-letter-modal')?.classList.add('hidden');
  });
  document.getElementById('btn-print-experience-letter')?.addEventListener('click', () => {
    if (!canActorIssueLetter(sessionUser?.role)) {
      showToast('Restricted: Experience Letter access is only for Coordinator and above.', 'error');
      return;
    }
    if (resolveEffectiveMode(appState) === 'live' && sessionUser) {
      syncLiveAction('issueExperienceLetter', {
        actorId: sessionUser.id,
        empId: activeExpMeta.empId,
        candidateName: activeExpMeta.name,
        designation: activeExpMeta.designation,
        joinDate: activeExpMeta.joinDate,
        lastWorkingDate: activeExpMeta.lastWorkingDate,
      });
    }
    prepareLetterDocPrint('experience-letter-modal');
    window.print();
  });

  document.getElementById('app-change-pw-btn')?.addEventListener('click', () => {
    const modal = document.getElementById('change-pw-modal');
    const form = document.getElementById('change-pw-form');
    const errEl = document.getElementById('change-pw-error');
    if (form) form.reset();
    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
    bindPasswordStrengthWidget('cp-new-pw', 'cp-pw-strength-box');
    modal?.classList.remove('hidden');
  });

  document.getElementById('change-pw-cancel-btn')?.addEventListener('click', () => {
    document.getElementById('change-pw-modal')?.classList.add('hidden');
  });

  document.getElementById('change-pw-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!sessionUser) return;
    const errEl = document.getElementById('change-pw-error');
    const curPw = String(document.getElementById('cp-current-pw').value ?? '');
    const newPw = String(document.getElementById('cp-new-pw').value ?? '');
    const confirmPw = String(document.getElementById('cp-confirm-pw').value ?? '');

    const showErr = (msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.remove('hidden');
      }
    };

    if (!curPw || !newPw || !confirmPw) {
      showErr('All password fields are required.');
      return;
    }
    if (newPw.length < 6) {
      showErr('New password must be at least 6 characters.');
      return;
    }
    if (newPw !== confirmPw) {
      showErr('New password and Confirm New Password do not match.');
      return;
    }

    let usedLive = false;
    if (resolveEffectiveMode(appState) === 'live') {
      const liveRes = await callAppsScript(appState.appsScriptUrl, 'changePassword', {
        actorId: sessionUser.id,
        authToken: sessionUser.authToken || '',
        currentPassword: curPw,
        newPassword: newPw,
      });
      if (!liveRes.ok && !liveRes.fallbackToDemo) {
        showErr(liveRes.error || 'Failed to update password.');
        return;
      }
      if (liveRes.ok) usedLive = true;
    }

    const res = changeOwnPassword(appState, sessionUser, curPw, newPw, {
      skipLocalVerify: usedLive,
    });
    if (!res.ok) {
      showErr(res.error);
      return;
    }
    appState = res.state;
    document.getElementById('change-pw-modal')?.classList.add('hidden');
    showToast('Password updated successfully! Use your new password next time you login.', 'success');
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    syncInstallUI();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    syncInstallUI();
    showToast(tr('installSuccessToast'), 'success');
  });

  if ('serviceWorker' in navigator && (location.protocol === 'http:' || location.protocol === 'https:')) {
    let swRefreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (swRefreshing) return;
      swRefreshing = true;
      window.location.reload();
    });
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js?v=42', { updateViaCache: 'none' })
        .then((reg) => reg.update().catch(() => {}))
        .catch(() => {});
    });
  }

  switchLoginTab('normal', true);
  bindPasswordStrengthWidget('cp-new-pw', 'cp-pw-strength-box');
  renderRoot();
  if (sessionUser) {
    refreshFromLiveBackend(true);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && sessionUser) {
      refreshFromLiveBackend(true);
    }
  });
  setInterval(() => {
    if (document.visibilityState === 'visible' && sessionUser) {
      refreshFromLiveBackend(true);
    }
  }, 30000);
}

initApp();
