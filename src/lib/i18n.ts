import type { LanguageCode, Role } from './types';

export const LANGUAGES: Record<LanguageCode, { code: LanguageCode; label: string }> = {
  en: { code: 'en', label: 'English' },
  hinglish: { code: 'hinglish', label: 'Hinglish' },
};

export function isHousekeepingUser(
  userOrRole?: { role?: string; department?: string } | string,
  department = ''
): boolean {
  if (!userOrRole) return false;
  const roleStr =
    typeof userOrRole === 'string'
      ? userOrRole
      : String(userOrRole.role || '');
  const deptStr =
    typeof userOrRole === 'string'
      ? department
      : String(userOrRole.department || department || '');
  return /house\s*keep|housekeeping/i.test(`${roleStr} ${deptStr}`);
}

export function getDefaultLanguageForUser(
  user?: { role?: Role | string; department?: string } | null
): LanguageCode {
  if (!user) return 'en';
  return isHousekeepingUser(user) ? 'hinglish' : 'en';
}

const DICT: Record<LanguageCode, Record<string, string>> = {
  en: {
    portalTitle: 'Derma Redefined Operations Portal',
    portalSubtitle: 'Attendance, Leave, Room Checklist & Payroll Control',
    cycleMonth: 'Cycle Month',
    languageLabel: 'Language',
    resetDemo: 'Reset Demo',
    signOut: 'Sign Out',
    navAll: 'All',
    navPunch: 'Punch',
    navLeaves: 'Leaves',
    navChecklist: 'Checklist',
    navReports: 'Reports',
    kpiPresent: 'Present Days (P)',
    kpiHours: 'Worked / Expected Hrs',
    kpiLeaves: 'EL / SL / CO Balance',
    kpiPending: 'Pending Approvals',
    kpiSalaryCut: 'LOP / Salary Cut Days',
    punchTitle: 'Daily Attendance Punch & Shift Status',
    punchSub: 'Clinic geofence verification & live shift check-in / check-out',
    checkInBtn: 'Check In Now',
    checkOutBtn: 'Check Out Now',
    leaveApplyTitle: 'Leave Application & Regularization',
    leaveApplySub: 'Apply for EL, SL, CO, Birthday/Anniversary Leave or LWP',
    leaveHistoryTitle: 'Leave History',
    regHistoryTitle: 'Regularization & Missed Punch Logs',
    attendanceMatrixTitle: 'Attendance Calendar Matrix',
    attendanceMatrixSub:
      'P = Present, HD = Half Day, WO = Week Off, NH = Holiday, CO = Comp-Off, L = Leave/Off • Pre-joining & future dates (> 12-12-2026) blank',
    monthlySummaryTitle: 'Monthly Payroll, Hours & Salary Cut Report',
    monthlySummarySub:
      'P-only working hours (includes early-in & late-out) • Formula: max(0, Total Offs - Paid Leaves)',
    staffMgmtTitle: 'Staff Onboarding & Directory',
    staffMgmtSub:
      '13-role multi-select, live Staff Card preview, Password Strength meter, Offer & Experience Letters',
    checklistSubmitTitle: 'Room & Hygiene Checklist',
    checklistSubmitSub:
      'DEMO preview — only Therapist, Nurse & Housekeeping staff can submit checklists',
    checklistReviewTitle: 'Checklist Audit Review',
    checklistReviewSub:
      'Manager+ read-only oversight view across Therapist, Nurse & Housekeeping submissions (DEMO)',
    visibilityTitle: 'Role Visibility Governance',
    visibilitySub:
      'Control section access & locks across operational roles',
    offerLetterBtn: 'Offer Letter',
    expLetterBtn: 'Experience Letter',
    salarySlipBtn: 'Salary Slip',
    noRecordsMonth: 'No records found for this cycle month.',
  },
  hinglish: {
    portalTitle: 'Derma Redefined Operations Portal',
    portalSubtitle: 'Attendance, Chhutti, Room Checklist aur Salary Control',
    cycleMonth: 'Cycle Mahina',
    languageLabel: 'Bhasha',
    resetDemo: 'Demo Reset Karein',
    signOut: 'Sign Out Karein',
    navAll: 'Sabhi',
    navPunch: 'Punch',
    navLeaves: 'Chhutti',
    navChecklist: 'Checklist',
    navReports: 'Reports',
    kpiPresent: 'Present Din (P)',
    kpiHours: 'Kaam / Shift Ghante',
    kpiLeaves: 'EL / SL / CO Balance',
    kpiPending: 'Pending Requests',
    kpiSalaryCut: 'LOP / Salary Cut Din',
    punchTitle: 'Rozana Attendance Punch & Shift Status',
    punchSub: 'Clinic geofence verification aur live Check-In / Check-Out',
    checkInBtn: 'Abhi Check-In Karein',
    checkOutBtn: 'Abhi Check-Out Karein',
    leaveApplyTitle: 'Chhutti (Leave) aur Regularization Apply',
    leaveApplySub: 'EL, SL, CO, Birthday/Anniversary ya LWP ke liye apply karein',
    leaveHistoryTitle: 'Chhutti History (Leave Log)',
    regHistoryTitle: 'Missed Punch / Regularization History',
    attendanceMatrixTitle: 'Attendance Calendar Matrix',
    attendanceMatrixSub:
      'P = Present, HD = Half Day, WO = Week Off, NH = Holiday, CO = Comp-Off, L = Leave • Joining se pehle aur 12-12-2026 ke baad blank',
    monthlySummaryTitle: 'Mahine Ki Salary, Working Hours & Deduction Report',
    monthlySummarySub:
      'Sirf P dinon ke hours (early-in aur late-out sahit) • Formula: max(0, Total Offs - Paid Leaves)',
    staffMgmtTitle: 'Naye Staff Onboarding & Directory',
    staffMgmtSub:
      '13-role multi-select, live Staff Card preview, Password Strength meter, Offer aur Experience Letter',
    checklistSubmitTitle: 'Room & Safai Checklist',
    checklistSubmitSub:
      'DEMO mode — sirf Therapist, Nurse aur Housekeeping staff checklist submit kar sakte hain',
    checklistReviewTitle: 'Checklist Audit Review',
    checklistReviewSub:
      'Manager+ ke liye read-only review (Therapist, Nurse aur Housekeeping submissions — DEMO)',
    visibilityTitle: 'Role Visibility Governance',
    visibilitySub:
      'Har role ke liye features aur locks control karein',
    offerLetterBtn: 'Offer Letter',
    expLetterBtn: 'Experience Letter',
    salarySlipBtn: 'Salary Slip',
    noRecordsMonth: 'Is cycle mahine ke liye koi record nahi mila.',
  },
};

export function tr(lang: LanguageCode, key: string): string {
  return DICT[lang]?.[key] ?? DICT.en[key] ?? key;
}
