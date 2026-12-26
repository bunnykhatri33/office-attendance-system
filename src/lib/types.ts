export type PlanTier = 'free' | 'silver' | 'gold' | 'diamond' | 'pro';

export interface TenantBranding {
  id: string;
  slug: string;
  companyName: string;
  logoUrl: string;
  address: string;
  signatoryName: string;
  planTier: PlanTier;
  contactPhone?: string;
  planExpiresAt?: string | null;
  isActive?: boolean;
  paymentStatus?: 'pending_verification' | 'verified' | 'rejected';
  entitlementsEnabled?: boolean;
  adMaxSlots?: number;
  adCpmInr?: number;
  adCpcInr?: number;
}

export type Role =
  | 'Staff'
  | 'Coordinator'
  | 'Manager'
  | 'Senior Manager'
  | 'Owner'
  | 'Super Admin';

export type LanguageCode = 'en' | 'hinglish';

export type NavTabId = 'all' | 'punch' | 'leaves' | 'checklist' | 'reports';

export type ChecklistTrack = 'THERAPIST' | 'NURSE' | 'HOUSEKEEPING';

export interface UploadedAttachment {
  id: string;
  name: string;
  sizeBytes: number;
  sizeLabel: string;
  ext: string;
  dataUrl?: string;
}

export interface Employee {
  id: string;
  displayId: string;
  empCode: string;
  name: string;
  email?: string;
  phone?: string;
  role: Role;
  department: string;
  monthlySalary: number;
  shiftStart: string;
  shiftEnd: string;
  weekOffDay: string;
  joinDate: string;
  dob?: string;
  anniversaryDate?: string;
  passwordHash: string;
  salt: string;
}

export type AttendanceStatus = 'PRESENT' | 'HALF_DAY' | 'LEAVE_OFF' | 'WEEK_OFF';

export interface AttendanceRecord {
  id: string;
  empId: string;
  date: string; // YYYY-MM-DD
  checkIn: string;
  checkOut: string;
  status: AttendanceStatus;
  offUnits: number;
  durationUnits?: number;
  manualOverrideStatus?: AttendanceStatus | '';
  manualOverrideReason?: string;
  workedOnWeekOff?: boolean;
  compOffEarned?: number;
  shiftCode?: string;
  lat?: number | null;
  lng?: number | null;
  accuracy_m?: number | null;
  distanceMeters?: number | null;
  accuracy?: number | null;
  insidePolygon?: boolean | null;
  zone_verified: boolean;
  antiSpoofStatus: string;
  antiSpoofNotes: string;
  timestamp: number;
}

export type LeaveType = 'EL' | 'SL' | 'CO' | 'BL' | 'AL' | 'LWP';
export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface LeaveRequest {
  id: string;
  empId: string;
  type: LeaveType;
  days: number;
  durationMode?: 'FULL' | 'HALF';
  requestKind?: 'REGULAR' | 'SPECIAL_ADVANCE';
  startDate: string;
  endDate: string;
  year: number;
  month: number;
  reason: string;
  status: LeaveStatus;
  reviewedBy?: string;
  createdAt: string;
  attachments?: UploadedAttachment[];
}

export interface RegularizationRequest {
  id: string;
  empId: string;
  date: string;
  requestedCheckIn: string;
  requestedCheckOut: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedBy?: string;
  createdAt: string;
}

export interface RoomChecklistEntry {
  id: string;
  empId: string;
  empName: string;
  empCode: string;
  department: string;
  track: ChecklistTrack;
  roomName: string;
  date: string;
  submittedTime: string;
  checkedItems: string[];
  notes: string;
  attachments: UploadedAttachment[];
  status: 'RECORDED' | 'DEMO_RECORDED';
  timestamp: number;
}

export interface AuditLog {
  id: string;
  empId: string;
  date: string;
  actionType: string;
  lat?: number | null;
  lng?: number | null;
  accuracy_m?: number | null;
  distanceMeters?: number | null;
  accuracy?: number | null;
  insidePolygon?: boolean | null;
  zone_verified: boolean;
  antiSpoofStatus: string;
  reasons: string[];
  timestamp: number;
}

export type VisibilityRoleKey =
  | 'staff'
  | 'coordinator'
  | 'manager'
  | 'seniorManager'
  | 'owner';

export interface RoleVisibilityFlags {
  showLeaveBalance?: boolean;
  canApplyLeave?: boolean;
  showMonthlySummary?: boolean;
  showAttendanceStatusLog?: boolean;
  showAntiSpoofAuditLog?: boolean;
  showSalaryCutExport?: boolean;
  showSalaryColumns?: boolean;
  canManageEmployees?: boolean;
  canApproveLeaves?: boolean;
  canEditGeofence?: boolean;
  canManageUnlockedVisibility?: boolean;
}

export type VisibilityConfig = Record<VisibilityRoleKey, RoleVisibilityFlags>;

export interface GeofenceConfig {
  officeName: string;
  officeAddress: string;
  officeLat: number;
  officeLng: number;
  allowedRadiusMeters: number;
  maxAccuracyMeters: number;
  maxTimestampAgeMs: number;
  maxTravelSpeedKmh: number;
  gracePeriodMinutes: number;
  polygonPoints: [number, number][];
  holidays: string[];
  holidayLabels: Record<string, string>;
}

export interface SuperAdminAuth {
  id: string;
  displayId: string;
  name: string;
  role: 'Super Admin';
  salt: string;
  passwordHash: string;
}

export interface PortalState {
  mode: 'demo' | 'live';
  cutoffDate: string; // '2026-12-12' — dates after this remain blank
  tenant?: TenantBranding;
  superAdminAuth: SuperAdminAuth;
  geofence: GeofenceConfig;
  visibility: VisibilityConfig;
  visibilityLocks: VisibilityConfig;
  employees: Employee[];
  attendance: AttendanceRecord[];
  leaves: LeaveRequest[];
  attendanceRequests: RegularizationRequest[];
  roomChecklists: RoomChecklistEntry[];
  auditLogs: AuditLog[];
}

export interface SessionUser {
  id: string;
  displayId: string;
  empCode: string;
  name: string;
  role: Role;
  department: string;
  shiftStart: string;
  shiftEnd: string;
  weekOffDay: string;
  joinDate: string;
}

export interface PasswordStrengthResult {
  fill: number;
  level: 0 | 1 | 2 | 3 | 4;
  label: string;
  crack: string;
  rules: {
    length: boolean;
    case: boolean;
    number: boolean;
    symbol: boolean;
  };
  common: boolean;
  missing: string[];
}

export interface OfferLetterData {
  name: string;
  designation: string;
  reportingTo: string;
  joinDateRaw: string;
  joinDateFormatted: string;
  monthlySalary: number;
  salaryFormatted: string;
  salaryWords: string;
  roleDuties: string;
  signatoryName: string;
  signatoryTitle: string;
  clinicHeaderUpper: string;
  clinicName: string;
  clinicAddress: string;
}

export interface ExperienceLetterData {
  name: string;
  shplEmpId: string;
  designation: string;
  joinDateRaw: string;
  joinDateFormatted: string;
  lastWorkingDateRaw: string;
  lastWorkingDateFormatted: string;
  issueDateRaw: string;
  issueDateFormatted: string;
  experienceDuties: string;
  conductNote: string;
  signatoryName: string;
  signatoryTitle: string;
  clinicHeaderUpper: string;
  clinicName: string;
  clinicAddress: string;
}
