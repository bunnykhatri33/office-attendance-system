export type UserRole =
  | 'Staff'
  | 'Coordinator'
  | 'Manager'
  | 'Senior Manager'
  | 'Owner'
  | 'Super Admin';

export type LanguageCode = 'en' | 'hinglish';

export type ChecklistTrack = 'THERAPIST' | 'NURSE' | 'HOUSEKEEPING';

export interface UserRecord {
  id: string;
  displayId: string;
  name: string;
  role: UserRole;
  department: string;
  designations?: string[];
  monthlySalary: number;
  joinDate: string;
  shiftStart: string;
  shiftEnd: string;
  weekOffDay: string;
  empCode?: string;
  defaultLanguage?: LanguageCode;
}

export interface AttendanceRecord {
  id: string;
  empId: string;
  date: string;
  checkIn: string;
  checkOut: string;
  status: string;
  offUnits?: number;
  workingHours?: string;
  manualOverrideStatus?: string;
  overrideReason?: string;
  overriddenBy?: string;
  overriddenAt?: string;
  workedOnWeekOff?: boolean;
  compOffEarned?: number;
  shiftCode?: string;
}

export interface LeaveRecord {
  id: string;
  empId: string;
  type: string;
  days: number;
  startDate: string;
  endDate: string;
  year: number;
  month: number;
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected' | string;
  reviewedBy?: string;
  createdAt: number;
  requestKind?: string;
}

export interface RegularizationRecord {
  id: string;
  empId: string;
  reqType: string;
  date: string;
  checkIn?: string;
  checkOut?: string;
  desiredStatus?: string;
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected' | string;
  reviewedBy?: string;
  createdAt: number;
}

export interface ChecklistLogRecord {
  id: string;
  empId: string;
  empName: string;
  department: string;
  role: UserRole | string;
  track: ChecklistTrack;
  date: string;
  roomName: string;
  items: Record<string, boolean>;
  notes?: string;
  attachmentName?: string;
  submittedAt: number;
  status: 'SUBMITTED' | 'REVIEWED';
}

export interface DatabaseState {
  version: string;
  sourceMode: string;
  importedAt: string;
  users: UserRecord[];
  attendance: AttendanceRecord[];
  leaves: LeaveRecord[];
  regularization: RegularizationRecord[];
  checklistLogs: ChecklistLogRecord[];
}
