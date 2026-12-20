import type {
  ChecklistTrack,
  GeofenceConfig,
  Role,
  VisibilityConfig,
  VisibilityRoleKey,
} from './types';

export const ROLES: Record<string, Role> = {
  STAFF: 'Staff',
  COORDINATOR: 'Coordinator',
  MANAGER: 'Manager',
  SENIOR_MANAGER: 'Senior Manager',
  OWNER: 'Owner',
  SUPER_ADMIN: 'Super Admin',
};

export const ROLE_RANK: Record<Role, number> = {
  Staff: 1,
  Coordinator: 2,
  Manager: 3,
  'Senior Manager': 4,
  Owner: 5,
  'Super Admin': 6,
};

export const ATTENDANCE_TRACKED_ROLES: Role[] = [
  'Staff',
  'Coordinator',
  'Manager',
  'Senior Manager',
];

export const ROLE_TO_VIS_KEY: Record<string, VisibilityRoleKey> = {
  Staff: 'staff',
  Coordinator: 'coordinator',
  Manager: 'manager',
  'Senior Manager': 'seniorManager',
  Owner: 'owner',
};

export function getIstTodayYmd(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    const d = new Date(date.getTime() + 330 * 60000);
    return d.toISOString().slice(0, 10);
  }
}

export function getIstNowTimeHHMM(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    const d = new Date(date.getTime() + 330 * 60000);
    return d.toISOString().slice(11, 16);
  }
}

export function getIstCurrentYm(date = new Date()): string {
  return getIstTodayYmd(date).slice(0, 7);
}

export const DEFAULT_CYCLE_MONTH = getIstCurrentYm();

export const SLIP_CORP_NAME = 'SAMKULL HEALTHCARE PVT. LTD.';
export const SLIP_CORP_SUBHEADER = 'Unit: Derma Redefined By Dr. Sampurna';
export const SLIP_CORP_ADDRESS =
  'A64, G2, Ramprastha Colony, Ghaziabad, Uttar Pradesh – 201011, India';

export const LEAVE_POLICY = {
  EL_PER_MONTH: 1.5,
  SL_PER_YEAR: 4,
  MAX_REGULAR_EL_PER_REQUEST: 6,
  BIRTHDAY_LEAVE_DAYS: 1,
  ANNIVERSARY_LEAVE_DAYS: 1,
};

export const DEFAULT_SHIFT = {
  shiftStart: '09:30',
  shiftEnd: '18:30',
  gracePeriodMinutes: 15,
  MAX_MONTHLY_GRACE_CHANCES: 3,
};

export const DEFAULT_NATIONAL_HOLIDAY_SPECS = [
  { mmdd: '01-01', name: "New Year's Day" },
  { mmdd: '01-26', name: 'Republic Day' },
  { mmdd: '08-15', name: 'Independence Day' },
  { mmdd: '10-02', name: 'Gandhi Jayanti' },
  { mmdd: '12-25', name: 'Christmas Day' },
];

export function buildDefaultNationalHolidaysForYear(year = 2026): string[] {
  return DEFAULT_NATIONAL_HOLIDAY_SPECS.map((h) => `${year}-${h.mmdd}`);
}

export function buildDefaultHolidayLabelsMap(year = 2026): Record<string, string> {
  const map: Record<string, string> = {};
  for (const h of DEFAULT_NATIONAL_HOLIDAY_SPECS) {
    map[`${year}-${h.mmdd}`] = h.name;
  }
  return map;
}

export const DEFAULT_GEOFENCE_RADIUS_METERS = Math.max(
  1,
  Number(
    process.env.GEOFENCE_RADIUS_METERS ||
      process.env.NEXT_PUBLIC_GEOFENCE_RADIUS_METERS ||
      150
  ) || 150
);

export const DEFAULT_GEOFENCE_CONFIG: GeofenceConfig = {
  officeName: 'Derma Redefined by Dr. Sampurna',
  officeAddress:
    'A64/ G II, Ramprastha Colony, Block A, Surya Nagar, Ghaziabad, Uttar Pradesh 201011',
  officeLat: 28.6585,
  officeLng: 77.3235,
  allowedRadiusMeters: DEFAULT_GEOFENCE_RADIUS_METERS,
  maxAccuracyMeters: 100,
  maxTimestampAgeMs: 120000,
  maxTravelSpeedKmh: 120,
  gracePeriodMinutes: 15,
  polygonPoints: [
    [28.65985, 77.32196],
    [28.65985, 77.32504],
    [28.65715, 77.32504],
    [28.65715, 77.32196],
  ],
  holidays: buildDefaultNationalHolidaysForYear(2026),
  holidayLabels: buildDefaultHolidayLabelsMap(2026),
};

export const DEFAULT_VISIBILITY_CONFIG: VisibilityConfig = {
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

export const DEFAULT_VISIBILITY_LOCKS: VisibilityConfig = {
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
    canManageUnlockedVisibility: true,
  },
};

export const LETTER_DESIGNATION_PRESETS: readonly string[] = [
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
];

export const ROLE_LETTER_PARAGRAPHS: Record<string, { offer: string; experience: string }> = {
  OWNER: {
    offer:
      'Your role will involve executive oversight of clinic vision, strategic governance, quality and medical compliance standards, senior leadership guidance, and sustainable clinic growth.',
    experience:
      'During their tenure with us, {name} provided executive oversight of clinic governance, strategic direction, quality compliance, and long-term clinic growth.',
  },
  SENIOR_MANAGER: {
    offer:
      'Your role will involve providing senior leadership by overseeing multi-team clinic operations, guiding managers, coordinators, clinical and therapy staff, front desk, and support teams, driving operational KPIs and service quality, monitoring budgets, inventory, and compliance, and ensuring high patient satisfaction and smooth clinic execution.',
    experience:
      'During their tenure with us, {name} led overall clinic operations and cross-functional teams, drove performance targets and operational efficiency, oversaw budgets, inventory, and clinic quality standards, and contributed to consistent clinic growth and patient satisfaction.',
  },
  SOCIAL_MEDIA: {
    offer:
      "Your role will involve managing the clinic's official social media handles, planning and creating engaging reels, posts, and educational skincare and aesthetic content, coordinating content shoots with doctors and the clinical team (with due patient consent), and tracking online engagement and brand presence.",
    experience:
      "During their tenure with us, {name} managed the clinic's official social media handles, planned and produced engaging reels, posts, and educational skincare and aesthetic content, coordinated shoots with doctors and the clinical team with due patient consent, and tracked online engagement and overall brand presence.",
  },
  FRONT_DESK_MANAGER: {
    offer:
      'Your role will involve managing client billing, cash, and payment collections accurately, maintaining daily collection and billing records, supervising the front-desk team, and ensuring smooth front-office workflows and guest coordination.',
    experience:
      'During their tenure with us, {name} managed client billing, cash, and payment collections accurately, maintained daily collection and billing records, supervised the front-desk team, and ensured smooth and efficient front-office workflows.',
  },
  FRONT_DESK: {
    offer:
      'Your role will involve managing clinic reception, handling walk-in and telephone inquiries politely, scheduling appointments and patient follow-ups, and maintaining front-desk patient guidance and visitor logs in accordance with clinic standards.',
    experience:
      'During their tenure with us, {name} managed clinic reception, attended walk-in and telephone inquiries politely, handled appointment bookings and patient follow-ups, and maintained organized front-desk patient guidance and reception logs.',
  },
  COORDINATOR: {
    offer:
      'Your role will involve overseeing clinic operations, tracking staff attendance, managing housekeeping staff, maintaining schedules and service records for clinic machines and equipment, monitoring treatment room stock levels, and coordinating clinic upkeep and timely issue resolution.',
    experience:
      'During their tenure with us, {name} oversaw day-to-day clinic operations, tracked staff attendance, managed housekeeping staff, maintained service schedules and records for clinic machines and equipment, monitored treatment room stock, and coordinated clinic-wide operational improvements.',
  },
  MANAGER: {
    offer:
      'Your role will involve leading clinic operations, managing and mentoring staff teams, driving departmental KPIs and targets, overseeing clinic inventory and operational governance, and ensuring exceptional patient service excellence.',
    experience:
      'During their tenure with us, {name} led clinic operations, managed staff performance, drove KPIs and clinic targets, oversaw inventory and operational governance, and ensured consistent patient service excellence.',
  },
  SENIOR_THERAPIST: {
    offer:
      'Your role will involve performing senior aesthetic and skin treatments with clinical precision, guiding and mentoring junior and skin therapists, upholding treatment quality and protocol compliance, and ensuring smooth session execution.',
    experience:
      'During their tenure with us, {name} performed senior aesthetic and skin treatments, guided and mentored junior and skin therapists, upheld treatment quality and clinical protocol compliance, and ensured smooth end-to-end session execution.',
  },
  SKIN_THERAPIST: {
    offer:
      'Your role will involve performing skin and aesthetic therapies under clinical guidance, assisting clients with pre- and post-treatment care instructions, maintaining strict room hygiene and sterilisation standards, and ensuring client comfort during every session.',
    experience:
      'During their tenure with us, {name} delivered skin and aesthetic therapies under clinical guidance, supported clients with pre- and post-treatment care, maintained strict hygiene and sterilisation standards, and ensured high client comfort.',
  },
  HOUSEKEEPING: {
    offer:
      'Your role will involve maintaining clinic cleanliness, sanitizing treatment rooms and common areas regularly, managing waste disposal and utility upkeep, and upholding clinic hygiene standards at all times.',
    experience:
      'During their tenure with us, {name} maintained thorough clinic cleanliness, regularly sanitized treatment rooms and common areas, supported waste disposal and utility upkeep, and upheld high clinic hygiene standards.',
  },
  LASER_TECHNICIAN: {
    offer:
      'Your role will involve performing laser procedures under medical supervision, verifying machine safety and operational readiness, adhering strictly to sterilisation and protective safety protocols, and delivering attentive client care.',
    experience:
      'During their tenure with us, {name} carried out laser procedures under medical supervision, ensured machine safety and readiness, strictly followed sterilisation and protection protocols, and provided attentive client care.',
  },
  NURSE: {
    offer:
      'Your role will involve assisting in clinical procedures, caring for patients and monitoring vitals, handling clinical equipment and medication support under doctor guidance, and maintaining accurate medical records and sterilisation protocols.',
    experience:
      'During their tenure with us, {name} assisted in clinical procedures, provided attentive patient care and vitals monitoring, handled clinical equipment and medication support under doctor guidance, and maintained accurate medical records.',
  },
  PHARMACIST: {
    offer:
      'Your role will involve managing pharmacy inventory and stock control, ensuring accurate dispensing of prescribed formulations, maintaining proper storage and expiry compliance, handling pharmacy billing and stock records, and offering clear medication guidance.',
    experience:
      'During their tenure with us, {name} managed pharmacy inventory and stock control, performed accurate dispensing of prescriptions, maintained strict storage and expiry compliance, handled pharmacy billing and records, and provided clear medication guidance.',
  },
};

export const DEFAULT_OFFER_LETTER_DUTIES =
  'Your role will involve performing your assigned clinical and operational responsibilities diligently, maintaining accurate clinic records, upholding hygiene and patient-care protocols, handling equipment responsibly, and adhering to all standards of our clinic.';

export const DEFAULT_EXPERIENCE_LETTER_DUTIES =
  'During their tenure with us, {name} carried out their assigned clinical and operational responsibilities diligently, maintained accurate records, upheld clinic hygiene and patient-service protocols, and supported the clinic team effectively.';

export const DEFAULT_EXPERIENCE_CONDUCT_NOTE =
  'During their tenure with the clinic, their conduct, dedication, punctuality, and professional performance were found to be sincere and satisfactory. All exit clearance and clinic handover formalities have been completed cleanly as per clinic policy, and we wish them every success in their future professional endeavors.';

export const CHECKLIST_TRACK_LABELS: Record<ChecklistTrack, string> = {
  THERAPIST: 'Therapist',
  NURSE: 'Nurse',
  HOUSEKEEPING: 'Housekeeping',
};

export const DEFAULT_ROOM_CHECKLIST_TEMPLATES: Record<ChecklistTrack, string[]> = {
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
