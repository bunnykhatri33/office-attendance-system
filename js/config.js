import { hashPassword } from './crypto.js';

export const STORAGE_KEYS = {
  STATE: 'oas_app_state_v6',
  SESSION: 'oas_active_session_v6',
};

export const DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbxQX2jlCkNhwKZRGIqdYzfVfwdpAyxD_Hrw1gBxbepVfisYvE3H6oIgUXq_mbeedMkA/exec';

export const ROLES = {
  STAFF: 'Staff',
  COORDINATOR: 'Coordinator',
  MANAGER: 'Manager',
  SENIOR_MANAGER: 'Senior Manager',
  OWNER: 'Owner',
  SUPER_ADMIN: 'Super Admin',
};

export const NORMAL_LOGIN_ROLES = [
  ROLES.STAFF,
  ROLES.COORDINATOR,
  ROLES.MANAGER,
  ROLES.SENIOR_MANAGER,
  ROLES.OWNER,
];

export const ATTENDANCE_TRACKED_ROLES = [
  ROLES.STAFF,
  ROLES.COORDINATOR,
  ROLES.MANAGER,
  ROLES.SENIOR_MANAGER,
];

export const ROLE_TO_VIS_KEY = {
  [ROLES.STAFF]: 'staff',
  [ROLES.COORDINATOR]: 'coordinator',
  [ROLES.MANAGER]: 'manager',
  [ROLES.SENIOR_MANAGER]: 'seniorManager',
  [ROLES.OWNER]: 'owner',
};

export const LEAVE_POLICY = {
  EL_PER_MONTH: 1.5,
  SL_PER_YEAR: 4,
  MAX_REGULAR_EL_PER_REQUEST: 6,
  BIRTHDAY_LEAVE_DAYS: 1,
  ANNIVERSARY_LEAVE_DAYS: 1,
};

export const DEFAULT_NATIONAL_HOLIDAY_SPECS = [
  { mmdd: '01-01', name: "New Year's Day" },
  { mmdd: '01-26', name: 'Republic Day' },
  { mmdd: '08-15', name: 'Independence Day' },
  { mmdd: '10-02', name: 'Gandhi Jayanti' },
  { mmdd: '12-25', name: 'Christmas Day' },
];

export function buildDefaultNationalHolidaysForYear(year = new Date().getFullYear()) {
  const y = Number(year) || new Date().getFullYear();
  return DEFAULT_NATIONAL_HOLIDAY_SPECS.map((h) => `${y}-${h.mmdd}`);
}

export function buildDefaultHolidayLabelsMap(year = new Date().getFullYear()) {
  const y = Number(year) || new Date().getFullYear();
  const map = {};
  for (const h of DEFAULT_NATIONAL_HOLIDAY_SPECS) {
    map[`${y}-${h.mmdd}`] = h.name;
  }
  return map;
}

export const DEFAULT_SHIFT = {
  shiftStart: '09:30',
  shiftEnd: '18:30',
  gracePeriodMinutes: 15,
  MAX_MONTHLY_GRACE_CHANCES: 3,
};

export const DEFAULT_GEOFENCE_CONFIG = {
  officeName: 'डर्मा रीडिफाइंड बाय डॉ संपूर्ण (Derma Redefined by Dr. Sampoorna)',
  officeAddress:
    'A64/ G II, Ramprastha Colony, Block A, Surya Nagar, Ghaziabad, Uttar Pradesh 201011 (Ramprastha Rd / Maharana Pratap Marg)',
  officeLat: 28.6585,
  officeLng: 77.3235,
  allowedRadiusMeters: 60,
  maxAccuracyMeters: 100,
  maxTravelSpeedKmh: 120,
  maxTimestampAgeMs: 120000,
  gracePeriodMinutes: 15,
  holidays: buildDefaultNationalHolidaysForYear(2026),
  holidayLabels: buildDefaultHolidayLabelsMap(2026),
  // Marked boundary polygon enclosing clinic building & entrance near Ramprastha Rd / Maharana Pratap Marg
  polygonPoints: [
    [28.65878, 77.32318],
    [28.65878, 77.32382],
    [28.65822, 77.32382],
    [28.65822, 77.32318],
  ],
};

export const DEFAULT_VISIBILITY_CONFIG = {
  staff: {
    showLeaveBalance: true,
    canApplyLeave: true,
    showMonthlySummary: true,
    showAttendanceStatusLog: true,
    showAntiSpoofAuditLog: false,
  },
  coordinator: {
    showSalaryCutExport: true,
    showSalaryColumns: false,
    canManageEmployees: true,
    canApproveLeaves: true,
    showAttendanceStatusLog: true,
    showAntiSpoofAuditLog: false,
  },
  manager: {
    showSalaryCutExport: true,
    showSalaryColumns: true,
    canManageEmployees: true,
    canApproveLeaves: true,
    showAttendanceStatusLog: true,
    showAntiSpoofAuditLog: false,
  },
  seniorManager: {
    showSalaryCutExport: true,
    showSalaryColumns: true,
    canManageEmployees: true,
    canApproveLeaves: true,
    showAttendanceStatusLog: true,
    showAntiSpoofAuditLog: false,
  },
  owner: {
    showSalaryCutExport: true,
    showSalaryColumns: true,
    canManageEmployees: true,
    canApproveLeaves: true,
    showAttendanceStatusLog: true,
    showAntiSpoofAuditLog: false,
    canEditGeofence: false,
    canManageUnlockedVisibility: true,
  },
};

export const DEFAULT_VISIBILITY_LOCKS = {
  staff: {
    showLeaveBalance: false,
    canApplyLeave: false,
    showMonthlySummary: false,
    showAttendanceStatusLog: false,
    showAntiSpoofAuditLog: false,
  },
  coordinator: {
    showSalaryCutExport: false,
    showSalaryColumns: false,
    canManageEmployees: false,
    canApproveLeaves: false,
    showAttendanceStatusLog: false,
    showAntiSpoofAuditLog: false,
  },
  manager: {
    showSalaryCutExport: false,
    showSalaryColumns: false,
    canManageEmployees: false,
    canApproveLeaves: false,
    showAttendanceStatusLog: false,
    showAntiSpoofAuditLog: false,
  },
  seniorManager: {
    showSalaryCutExport: false,
    showSalaryColumns: false,
    canManageEmployees: false,
    canApproveLeaves: false,
    showAttendanceStatusLog: false,
    showAntiSpoofAuditLog: false,
  },
  owner: {
    showSalaryCutExport: false,
    showSalaryColumns: false,
    canManageEmployees: false,
    canApproveLeaves: false,
    showAttendanceStatusLog: false,
    showAntiSpoofAuditLog: false,
    canEditGeofence: false,
    canManageUnlockedVisibility: true, // Locked by default so only Super Admin controls visibility governance unless unlocked
  },
};

export const VISIBILITY_CONTROL_META = {
  staff: [
    {
      key: 'showLeaveBalance',
      labels: {
        en: 'Show EL / SL Balance',
        hi: 'EL / SL बैलेंस दिखाना',
        hinglish: 'EL / SL Balance Dikhana',
      },
      desc: 'Earned Leave (1.5/mo) & Sick Leave (4/yr) balance cards.',
    },
    {
      key: 'canApplyLeave',
      labels: {
        en: 'Show Leave Apply Option',
        hi: 'छुट्टी आवेदन विकल्प दिखाना',
        hinglish: 'Leave Apply Option Dikhana',
      },
      desc: 'Allow Staff to apply for EL / SL.',
    },
    {
      key: 'showMonthlySummary',
      labels: {
        en: 'Show Monthly Attendance Summary',
        hi: 'मासिक उपस्थिति सारांश दिखाना',
        hinglish: 'Monthly Attendance Summary Dikhana',
      },
      desc: 'Present days, Offs, EL/SL & Salary Cut summary.',
    },
    {
      key: 'showAttendanceStatusLog',
      labels: {
        en: 'Show Attendance Status Log',
        hi: 'उपस्थिति स्थिति लॉग दिखाना',
        hinglish: 'Attendance Status Log Dikhana',
      },
      desc: 'Shows only Present, Leave/Off, EL, or SL status.',
    },
    {
      key: 'showAntiSpoofAuditLog',
      labels: {
        en: 'Show Anti-Spoof & Geofence Log',
        hi: 'एंटी-स्पूफ और जियोफेंस लॉग दिखाना',
        hinglish: 'Anti-Spoof & Geofence Audit Log Dikhana',
      },
      desc: 'Shows spoof flags, distance, and rejected attempts.',
    },
  ],
  coordinator: [
    {
      key: 'showSalaryCutExport',
      labels: {
        en: 'Show Monthly Report Export',
        hi: 'मासिक रिपोर्ट एक्सपोर्ट दिखाना',
        hinglish: 'Monthly Report Export Dikhana',
      },
      desc: 'Monthly Report table, CSV & Print/PDF.',
    },
    {
      key: 'showSalaryColumns',
      labels: {
        en: 'Show Salary, Deduction & Net Payable Columns',
        hi: 'सैलरी, कटौती और शुद्ध वेतन कॉलम दिखाना',
        hinglish: 'Salary, Deduction & Net Payable Columns Dikhana',
      },
      desc: 'Show Monthly Salary, Deduction & Net Payable in dashboard & reports.',
    },
    {
      key: 'canManageEmployees',
      labels: {
        en: 'Show User Add / Edit / Delete',
        hi: 'यूज़र जोड़ना / संपादन / हटाना दिखाना',
        hinglish: 'Employee Add / Edit / Delete Dikhana',
      },
      desc: 'Create/edit/delete lower operational users.',
    },
    {
      key: 'canApproveLeaves',
      labels: {
        en: 'Show Leave Approval',
        hi: 'छुट्टी स्वीकृति दिखाना',
        hinglish: 'Leave Approval Dikhana',
      },
      desc: 'Approve or reject EL / SL requests.',
    },
    {
      key: 'showAttendanceStatusLog',
      labels: {
        en: 'Show Attendance Status Log',
        hi: 'उपस्थिति स्थिति लॉग दिखाना',
        hinglish: 'Attendance Status Log Dikhana',
      },
      desc: 'Clean staff status: Present / Leave-Off / EL / SL.',
    },
    {
      key: 'showAntiSpoofAuditLog',
      labels: {
        en: 'Show Anti-Spoof & Geofence Audit Log',
        hi: 'एंटी-स्पूफ और जियोफेंस ऑडिट लॉग दिखाना',
        hinglish: 'Anti-Spoof & Geofence Audit Log Dikhana',
      },
      desc: 'Spoof flags, distance & rejected punch attempts.',
    },
  ],
  manager: [
    {
      key: 'showSalaryCutExport',
      labels: {
        en: 'Show Monthly Report Export',
        hi: 'मासिक रिपोर्ट एक्सपोर्ट दिखाना',
        hinglish: 'Monthly Report Export Dikhana',
      },
      desc: 'Monthly Report table, CSV & Print/PDF.',
    },
    {
      key: 'showSalaryColumns',
      labels: {
        en: 'Show Salary, Deduction & Net Payable Columns',
        hi: 'सैलरी, कटौती और शुद्ध वेतन कॉलम दिखाना',
        hinglish: 'Salary, Deduction & Net Payable Columns Dikhana',
      },
      desc: 'Show Monthly Salary, Deduction & Net Payable in dashboard & reports.',
    },
    {
      key: 'canManageEmployees',
      labels: {
        en: 'Show User Add / Edit / Delete',
        hi: 'यूज़र जोड़ना / संपादन / हटाना दिखाना',
        hinglish: 'Employee Add / Edit / Delete Dikhana',
      },
      desc: 'Create/edit/delete Staff & Coordinator accounts.',
    },
    {
      key: 'canApproveLeaves',
      labels: {
        en: 'Show Leave Approval',
        hi: 'छुट्टी स्वीकृति दिखाना',
        hinglish: 'Leave Approval Dikhana',
      },
      desc: 'Approve or reject EL / SL requests.',
    },
    {
      key: 'showAttendanceStatusLog',
      labels: {
        en: 'Show Attendance Status Log',
        hi: 'उपस्थिति स्थिति लॉग दिखाना',
        hinglish: 'Attendance Status Log Dikhana',
      },
      desc: 'Clean staff status: Present / Leave-Off / EL / SL.',
    },
    {
      key: 'showAntiSpoofAuditLog',
      labels: {
        en: 'Show Anti-Spoof & Geofence Audit Log',
        hi: 'एंटी-स्पूफ और जियोफेंस ऑडिट लॉग दिखाना',
        hinglish: 'Anti-Spoof & Geofence Audit Log Dikhana',
      },
      desc: 'Spoof flags, distance & rejected punch attempts.',
    },
  ],
  seniorManager: [
    {
      key: 'showSalaryCutExport',
      labels: {
        en: 'Show Monthly Report Export',
        hi: 'मासिक रिपोर्ट एक्सपोर्ट दिखाना',
        hinglish: 'Monthly Report Export Dikhana',
      },
      desc: 'Monthly Report table, CSV & Print/PDF.',
    },
    {
      key: 'showSalaryColumns',
      labels: {
        en: 'Show Salary, Deduction & Net Payable Columns',
        hi: 'सैलरी, कटौती और शुद्ध वेतन कॉलम दिखाना',
        hinglish: 'Salary, Deduction & Net Payable Columns Dikhana',
      },
      desc: 'Show Monthly Salary, Deduction & Net Payable in dashboard & reports.',
    },
    {
      key: 'canManageEmployees',
      labels: {
        en: 'Show User Add / Edit / Delete',
        hi: 'यूज़र जोड़ना / संपादन / हटाना दिखाना',
        hinglish: 'Employee Add / Edit / Delete Dikhana',
      },
      desc: 'Manage Staff, Coordinator & Manager accounts.',
    },
    {
      key: 'canApproveLeaves',
      labels: {
        en: 'Show Leave Approval',
        hi: 'छुट्टी स्वीकृति दिखाना',
        hinglish: 'Leave Approval Dikhana',
      },
      desc: 'Approve or reject EL / SL requests.',
    },
    {
      key: 'showAttendanceStatusLog',
      labels: {
        en: 'Show Attendance Status Log',
        hi: 'उपस्थिति स्थिति लॉग दिखाना',
        hinglish: 'Attendance Status Log Dikhana',
      },
      desc: 'Clean staff status: Present / Leave-Off / EL / SL.',
    },
    {
      key: 'showAntiSpoofAuditLog',
      labels: {
        en: 'Show Anti-Spoof & Geofence Audit Log',
        hi: 'एंटी-स्पूफ और जियोफेंस ऑडिट लॉग दिखाना',
        hinglish: 'Anti-Spoof & Geofence Audit Log Dikhana',
      },
      desc: 'Spoof flags, distance & rejected punch attempts.',
    },
  ],
  owner: [
    {
      key: 'showSalaryCutExport',
      labels: {
        en: 'Show Monthly Report Export',
        hi: 'मासिक रिपोर्ट एक्सपोर्ट दिखाना',
        hinglish: 'Monthly Report Export Dikhana',
      },
      desc: 'Full operational Monthly Report CSV & Print/PDF export.',
    },
    {
      key: 'showSalaryColumns',
      labels: {
        en: 'Show Salary, Deduction & Net Payable Columns',
        hi: 'सैलरी, कटौती और शुद्ध वेतन कॉलम दिखाना',
        hinglish: 'Salary, Deduction & Net Payable Columns Dikhana',
      },
      desc: 'Show Monthly Salary, Deduction & Net Payable in dashboard & reports.',
    },
    {
      key: 'canManageEmployees',
      labels: {
        en: 'Show User Add / Edit / Delete',
        hi: 'यूज़र जोड़ना / संपादन / हटाना दिखाना',
        hinglish: 'Employee Add / Edit / Delete Dikhana',
      },
      desc: 'Manage Staff, Coordinator, Manager & Senior Manager.',
    },
    {
      key: 'canApproveLeaves',
      labels: {
        en: 'Show Leave Approval',
        hi: 'छुट्टी स्वीकृति दिखाना',
        hinglish: 'Leave Approval Dikhana',
      },
      desc: 'Approve or reject EL / SL requests.',
    },
    {
      key: 'showAttendanceStatusLog',
      labels: {
        en: 'Show Attendance Status Log',
        hi: 'उपस्थिति स्थिति लॉग दिखाना',
        hinglish: 'Attendance Status Log Dikhana',
      },
      desc: 'Clean staff status: Present / Leave-Off / EL / SL.',
    },
    {
      key: 'showAntiSpoofAuditLog',
      labels: {
        en: 'Show Anti-Spoof & Geofence Audit Log',
        hi: 'एंटी-स्पूफ और जियोफेंस ऑडिट लॉग दिखाना',
        hinglish: 'Anti-Spoof & Geofence Audit Log Dikhana',
      },
      desc: 'Spoof flags, distance & rejected punch attempts.',
    },
    {
      key: 'canEditGeofence',
      labels: {
        en: 'Allow Marked Zone Polygon Editing',
        hi: 'मार्क्ड ज़ोन बाउंड्री संपादन अनुमति',
        hinglish: 'Marked Zone Boundary Edit Dikhana',
      },
      desc: 'Edit clinic coordinates & polygon (unless locked by Admin).',
    },
    {
      key: 'canManageUnlockedVisibility',
      labels: {
        en: 'Allow Unlocked Role Visibility Toggles',
        hi: 'अनलॉक रोल विज़िबिलिटी नियंत्रण अनुमति',
        hinglish: 'Unlocked Role Visibility Toggles Dikhana',
      },
      desc: 'Adjust unlocked toggles for Staff–Senior Manager.',
    },
  ],
};

function pad2(n) {
  return String(n).padStart(2, '0');
}

export const DEFAULT_ROOM_CHECKLIST_TEMPLATES = {
  THERAPIST: [
    'Treatment Room 1–3 sanitised & fresh bedsheet laid (DEMO)',
    'Hydra / RF / Steamer handpieces cleaned & tested (DEMO)',
    'Cotton pads, bowls, serums & consumables stocked (DEMO)',
  ],
  NURSE: [
    'Procedure trolley & clinical instruments sterilised (DEMO)',
    'Vitals monitor, emergency kit & sharps container checked (DEMO)',
    'Patient prep station & consent forms arranged (DEMO)',
  ],
  HOUSEKEEPING: [
    'Reception, lobby & treatment rooms swept, mopped & sanitised (DEMO)',
    'Washrooms, mirrors, glass doors & touchpoints disinfected (DEMO)',
    'Dustbins emptied, bio-waste lined & fresh linen/water stocked (DEMO)',
  ],
};

export function buildDefaultSuperAdminAuth() {
  return {
    id: 'jatinkhatri119@gmail.com',
    displayId: 'Jatinkhatri119@gmail.com',
    name: 'Jatin Khatri (Super Admin)',
    role: ROLES.SUPER_ADMIN,
    salt: 'SADM_ROOT_2026',
    passwordHash: hashPassword('Komal@1201', 'SADM_ROOT_2026'),
  };
}

export function buildEmptyLiveState() {
  return {
    mode: 'live',
    appsScriptUrl: DEFAULT_APPS_SCRIPT_URL,
    superAdminAuth: buildDefaultSuperAdminAuth(),
    geofence: JSON.parse(JSON.stringify(DEFAULT_GEOFENCE_CONFIG)),
    visibility: JSON.parse(JSON.stringify(DEFAULT_VISIBILITY_CONFIG)),
    visibilityLocks: JSON.parse(JSON.stringify(DEFAULT_VISIBILITY_LOCKS)),
    employees: [],
    attendance: [],
    auditLogs: [],
    leaves: [],
    attendanceRequests: [],
    roomChecklists: [],
  };
}

export function buildDemoSeedState(referenceDate = new Date()) {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth() + 1;
  const ym = `${year}-${pad2(month)}`;
  const prevYear = year - 1;

  // Super Admin stored strictly outside `employees` with SHA-256 hash
  const superAdminAuth = buildDefaultSuperAdminAuth();

  // Operational users (passwords stored as salted SHA-256 hashes, never plain text)
  const employees = [
    {
      id: 'emp101',
      displayId: 'EMP101',
      empCode: 'EMP001',
      salt: 'EMP101_SALT',
      passwordHash: hashPassword('Staff@123', 'EMP101_SALT'),
      name: 'Rahul Verma',
      role: ROLES.STAFF,
      department: 'Clinic Operations',
      monthlySalary: 30000,
      shiftStart: '09:30',
      shiftEnd: '18:30',
      joinDate: `${prevYear}-01-10`,
      dob: '1995-12-28',
      anniversaryDate: '2022-11-18',
    },
    {
      id: 'emp102',
      displayId: 'EMP102',
      empCode: 'EMP002',
      salt: 'EMP102_SALT',
      passwordHash: hashPassword('Staff@123', 'EMP102_SALT'),
      name: 'Priya Sharma',
      role: ROLES.STAFF,
      department: 'Patient Desk',
      monthlySalary: 32000,
      shiftStart: '09:30',
      shiftEnd: '18:30',
      joinDate: `${prevYear}-03-01`,
      dob: '1997-04-12',
      anniversaryDate: '2023-12-30',
    },
    {
      id: 'emp103',
      displayId: 'EMP103',
      empCode: 'EMP003',
      salt: 'EMP103_SALT',
      passwordHash: hashPassword('Staff@123', 'EMP103_SALT'),
      name: 'Amit Patel',
      role: ROLES.STAFF,
      department: 'Diagnostics',
      monthlySalary: 28000,
      shiftStart: '09:30',
      shiftEnd: '18:30',
      joinDate: `${year}-01-05`,
    },
    {
      id: 'crd201',
      displayId: 'CRD201',
      empCode: 'EMP004',
      salt: 'CRD201_SALT',
      passwordHash: hashPassword('Coord@123', 'CRD201_SALT'),
      name: 'Neha Kapoor',
      role: ROLES.COORDINATOR,
      department: 'Clinic Operations',
      monthlySalary: 45000,
      shiftStart: '09:30',
      shiftEnd: '18:30',
      joinDate: `${prevYear}-02-15`,
    },
    {
      id: 'mgr301',
      displayId: 'MGR301',
      empCode: 'EMP005',
      salt: 'MGR301_SALT',
      passwordHash: hashPassword('Mgr@123', 'MGR301_SALT'),
      name: 'Vikram Singh',
      role: ROLES.MANAGER,
      department: 'Administration',
      monthlySalary: 65000,
      shiftStart: '09:30',
      shiftEnd: '18:30',
      joinDate: `${prevYear}-01-01`,
    },
    {
      id: 'smg401',
      displayId: 'SMG401',
      empCode: 'EMP006',
      salt: 'SMG401_SALT',
      passwordHash: hashPassword('Smgr@123', 'SMG401_SALT'),
      name: 'Ananya Mehta',
      role: ROLES.SENIOR_MANAGER,
      department: 'Clinic Management',
      monthlySalary: 82000,
      shiftStart: '09:30',
      shiftEnd: '18:30',
      joinDate: `${prevYear}-01-01`,
    },
    {
      id: 'own501',
      displayId: 'OWN501',
      empCode: 'EMP007',
      salt: 'OWN501_SALT',
      passwordHash: hashPassword('Owner@123', 'OWN501_SALT'),
      name: 'Dr. Sampoorna',
      role: ROLES.OWNER,
      department: 'Clinic Owner',
      monthlySalary: 0,
      shiftStart: '09:30',
      shiftEnd: '18:30',
      joinDate: `${prevYear}-01-01`,
    },
  ];

  // Demo scenario for emp101:
  // Total Offs = 10, Approved EL = 1.5, Approved SL = 4 => Salary Cut = 10 - (1.5 + 4) = 4.5 days
  const attendance = [
    ...Array.from({ length: 12 }, (_, idx) => ({
      id: `ATT-101-P-${idx + 1}`,
      empId: 'emp101',
      date: `${ym}-${pad2(idx + 1)}`,
      checkIn: idx < 2 ? '09:40' : '09:30',
      checkOut: '18:30',
      status: 'PRESENT',
      offUnits: 0,
      lat: DEFAULT_GEOFENCE_CONFIG.officeLat + 0.0001,
      lng: DEFAULT_GEOFENCE_CONFIG.officeLng - 0.0001,
      accuracy: 14,
      distanceMeters: 15,
      insidePolygon: true,
      antiSpoofStatus: 'VERIFIED',
      antiSpoofNotes: 'Inside marked clinic polygon (15m, acc 14m)',
      timestamp: new Date(year, month - 1, idx + 1, 9, 45).getTime(),
    })),
    ...Array.from({ length: 10 }, (_, idx) => ({
      id: `ATT-101-O-${idx + 1}`,
      empId: 'emp101',
      date: `${ym}-${pad2(13 + idx)}`,
      checkIn: null,
      checkOut: null,
      status: 'LEAVE_OFF',
      offUnits: 1,
      lat: null,
      lng: null,
      accuracy: null,
      distanceMeters: null,
      insidePolygon: null,
      antiSpoofStatus: 'N/A',
      antiSpoofNotes: 'Recorded Leave / Off day',
      timestamp: new Date(year, month - 1, 13 + idx, 10, 0).getTime(),
    })),
    ...Array.from({ length: 18 }, (_, idx) => ({
      id: `ATT-102-P-${idx + 1}`,
      empId: 'emp102',
      date: `${ym}-${pad2(idx + 1)}`,
      checkIn: '09:00',
      checkOut: '18:40',
      status: 'PRESENT',
      offUnits: 0,
      lat: DEFAULT_GEOFENCE_CONFIG.officeLat + 0.00008,
      lng: DEFAULT_GEOFENCE_CONFIG.officeLng + 0.00008,
      accuracy: 12,
      distanceMeters: 12,
      insidePolygon: true,
      antiSpoofStatus: 'VERIFIED',
      antiSpoofNotes: 'Inside marked clinic polygon (12m, acc 12m)',
      timestamp: new Date(year, month - 1, idx + 1, 9, 0).getTime(),
    })),
    ...Array.from({ length: 3 }, (_, idx) => ({
      id: `ATT-102-O-${idx + 1}`,
      empId: 'emp102',
      date: `${ym}-${pad2(19 + idx)}`,
      checkIn: null,
      checkOut: null,
      status: 'LEAVE_OFF',
      offUnits: 1,
      lat: null,
      lng: null,
      accuracy: null,
      distanceMeters: null,
      insidePolygon: null,
      antiSpoofStatus: 'N/A',
      antiSpoofNotes: 'Recorded Leave / Off day',
      timestamp: new Date(year, month - 1, 19 + idx, 10, 0).getTime(),
    })),
    ...Array.from({ length: 19 }, (_, idx) => ({
      id: `ATT-103-P-${idx + 1}`,
      empId: 'emp103',
      date: `${ym}-${pad2(idx + 1)}`,
      checkIn: '09:30',
      checkOut: '18:30',
      status: 'PRESENT',
      offUnits: 0,
      lat: DEFAULT_GEOFENCE_CONFIG.officeLat - 0.0001,
      lng: DEFAULT_GEOFENCE_CONFIG.officeLng + 0.0001,
      accuracy: 18,
      distanceMeters: 15,
      insidePolygon: true,
      antiSpoofStatus: 'VERIFIED',
      antiSpoofNotes: 'Inside marked clinic polygon (15m, acc 18m)',
      timestamp: new Date(year, month - 1, idx + 1, 9, 30).getTime(),
    })),
    {
      id: 'ATT-103-H-1',
      empId: 'emp103',
      date: `${ym}-20`,
      checkIn: '09:30',
      checkOut: '14:00',
      status: 'HALF_DAY',
      offUnits: 0.5,
      lat: DEFAULT_GEOFENCE_CONFIG.officeLat,
      lng: DEFAULT_GEOFENCE_CONFIG.officeLng,
      accuracy: 15,
      distanceMeters: 0,
      insidePolygon: true,
      antiSpoofStatus: 'VERIFIED',
      antiSpoofNotes: 'Half-day verified inside marked zone',
      timestamp: new Date(year, month - 1, 20, 9, 30).getTime(),
    },
    {
      id: 'ATT-103-O-21',
      empId: 'emp103',
      date: `${ym}-21`,
      checkIn: null,
      checkOut: null,
      status: 'LEAVE_OFF',
      offUnits: 1,
      lat: null,
      lng: null,
      accuracy: null,
      distanceMeters: null,
      insidePolygon: false,
      antiSpoofStatus: 'N/A',
      antiSpoofNotes: 'Auto-marked Leave / Off after rejected punch outside marked zone',
      timestamp: new Date(year, month - 1, 21, 9, 50).getTime(),
    },
  ];

  // Separate security audit log for Anti-Spoof & Geofence attempts
  const auditLogs = [
    {
      id: 'AUD-103-1',
      empId: 'emp103',
      date: `${ym}-21`,
      actionType: 'CHECK_IN',
      lat: 28.6608,
      lng: 77.3260,
      accuracy: 0,
      distanceMeters: 354,
      insidePolygon: false,
      antiSpoofStatus: 'BLOCKED',
      reasons: ['Mock GPS suspected (accuracy <= 0m)', 'Outside marked clinic polygon', 'Outside 60m tight radius (354m)'],
      timestamp: new Date(year, month - 1, 21, 9, 50).getTime(),
    },
    {
      id: 'AUD-101-1',
      empId: 'emp101',
      date: `${ym}-12`,
      actionType: 'CHECK_IN',
      lat: DEFAULT_GEOFENCE_CONFIG.officeLat + 0.0001,
      lng: DEFAULT_GEOFENCE_CONFIG.officeLng - 0.0001,
      accuracy: 14,
      distanceMeters: 15,
      insidePolygon: true,
      antiSpoofStatus: 'VERIFIED',
      reasons: ['Approved inside marked clinic boundary'],
      timestamp: new Date(year, month - 1, 12, 9, 30).getTime(),
    },
  ];

  const leaves = [
    {
      id: 'LV-PREV-1',
      empId: 'emp101',
      type: 'EL',
      days: 3,
      startDate: `${prevYear}-11-10`,
      endDate: `${prevYear}-11-12`,
      year: prevYear,
      month: 11,
      reason: 'Previous cycle EL',
      status: 'APPROVED',
      reviewedBy: 'MGR301',
      createdAt: `${prevYear}-11-05`,
    },
    {
      id: 'LV-101-EL',
      empId: 'emp101',
      type: 'EL',
      days: 1.5,
      startDate: `${ym}-13`,
      endDate: `${ym}-14`,
      year,
      month,
      reason: 'Personal travel (1.5 days EL)',
      status: 'APPROVED',
      reviewedBy: 'CRD201',
      createdAt: `${ym}-10`,
    },
    {
      id: 'LV-101-SL',
      empId: 'emp101',
      type: 'SL',
      days: 4,
      startDate: `${ym}-15`,
      endDate: `${ym}-18`,
      year,
      month,
      reason: 'Medical recovery (4 days SL)',
      status: 'APPROVED',
      reviewedBy: 'MGR301',
      createdAt: `${ym}-15`,
    },
    {
      id: 'LV-102-EL',
      empId: 'emp102',
      type: 'EL',
      days: 2,
      startDate: `${ym}-19`,
      endDate: `${ym}-20`,
      year,
      month,
      reason: 'Scheduled EL',
      status: 'APPROVED',
      reviewedBy: 'SMG401',
      createdAt: `${ym}-14`,
    },
    {
      id: 'LV-102-PENDING',
      empId: 'emp102',
      type: 'SL',
      days: 1,
      startDate: `${ym}-24`,
      endDate: `${ym}-24`,
      year,
      month,
      reason: 'Fever checkup',
      status: 'PENDING',
      reviewedBy: null,
      createdAt: `${ym}-22`,
    },
    {
      id: 'LV-201-PENDING',
      empId: 'crd201',
      type: 'EL',
      days: 1,
      startDate: `${ym}-26`,
      endDate: `${ym}-26`,
      year,
      month,
      reason: 'Coordinator personal leave (Upper role approval required)',
      status: 'PENDING',
      reviewedBy: null,
      createdAt: `${ym}-23`,
    },
    {
      id: 'LV-301-PENDING',
      empId: 'mgr301',
      type: 'EL',
      days: 1,
      startDate: `${ym}-27`,
      endDate: `${ym}-27`,
      year,
      month,
      reason: 'Manager leave (Senior Manager / Owner / Super Admin approval required)',
      status: 'PENDING',
      reviewedBy: null,
      createdAt: `${ym}-23`,
    },
    {
      id: 'LV-401-PENDING',
      empId: 'smg401',
      type: 'SL',
      days: 1,
      startDate: `${ym}-28`,
      endDate: `${ym}-28`,
      year,
      month,
      reason: 'Senior Manager medical leave (Owner / Super Admin approval required)',
      status: 'PENDING',
      reviewedBy: null,
      createdAt: `${ym}-24`,
    },
  ];

  return {
    mode: 'live',
    appsScriptUrl: DEFAULT_APPS_SCRIPT_URL,
    superAdminAuth,
    geofence: JSON.parse(JSON.stringify(DEFAULT_GEOFENCE_CONFIG)),
    visibility: JSON.parse(JSON.stringify(DEFAULT_VISIBILITY_CONFIG)),
    visibilityLocks: JSON.parse(JSON.stringify(DEFAULT_VISIBILITY_LOCKS)),
    employees,
    attendance,
    auditLogs,
    leaves,
    attendanceRequests: [],
    roomChecklists: [],
  };
}
