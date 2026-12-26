import {
  DEFAULT_GEOFENCE_CONFIG,
  DEFAULT_VISIBILITY_CONFIG,
  DEFAULT_VISIBILITY_LOCKS,
  getIstTodayYmd,
} from './clinic-config';
import { readPortalState } from './json-store';
import { getSupabaseAdminConfig, supabaseAdminRest } from './supabase/admin';
import { DEFAULT_TENANT_BRANDING, resolveTenantBranding } from './tenant';
import type {
  AttendanceRecord,
  Employee,
  LeaveRequest,
  PlanTier,
  PortalState,
  RoomChecklistEntry,
  TenantBranding,
} from './types';

interface SupabaseTenantRow {
  id: string;
  slug: string;
  company_name: string;
  logo_url?: string;
  address?: string;
  signatory_name?: string;
  plan_tier?: PlanTier;
  contact_phone?: string | null;
  plan_expires_at?: string | null;
  is_active?: boolean | null;
  payment_status?: 'pending_verification' | 'verified' | 'rejected' | null;
  entitlements_enabled?: boolean | null;
  ad_max_slots?: number | null;
  ad_cpm_inr?: number | null;
  ad_cpc_inr?: number | null;
}

async function fetchTenantRowBySlug(
  slug: string
): Promise<SupabaseTenantRow | null> {
  const fullSelect =
    'id,slug,company_name,logo_url,address,signatory_name,plan_tier,contact_phone,plan_expires_at,is_active,payment_status,entitlements_enabled,ad_max_slots,ad_cpm_inr,ad_cpc_inr';
  const res = await supabaseAdminRest<SupabaseTenantRow[]>(
    `/tenants?slug=eq.${encodeURIComponent(slug)}&select=${fullSelect}&limit=1`
  );
  if (res.ok) {
    return res.data?.[0] || null;
  }
  const midSelect =
    'id,slug,company_name,logo_url,address,signatory_name,plan_tier,contact_phone,plan_expires_at,is_active,ad_max_slots,ad_cpm_inr,ad_cpc_inr';
  const midRes = await supabaseAdminRest<SupabaseTenantRow[]>(
    `/tenants?slug=eq.${encodeURIComponent(slug)}&select=${midSelect}&limit=1`
  );
  if (midRes.ok) {
    return midRes.data?.[0] || null;
  }
  const fallbackRes = await supabaseAdminRest<SupabaseTenantRow[]>(
    `/tenants?slug=eq.${encodeURIComponent(slug)}&select=id,slug,company_name,logo_url,address,signatory_name,plan_tier&limit=1`
  );
  return fallbackRes.ok ? fallbackRes.data?.[0] || null : null;
}

export async function assertTenantActiveById(
  tenantId?: string | null
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const id = String(tenantId || '').trim();
  if (!id || id === 'default-tenant') return { ok: true };

  const adminCfg = getSupabaseAdminConfig();
  if (!adminCfg.configured) return { ok: true };

  let res = await supabaseAdminRest<
    Array<{
      is_active?: boolean | null;
      payment_status?: string | null;
      entitlements_enabled?: boolean | null;
    }>
  >(
    `/tenants?id=eq.${encodeURIComponent(id)}&select=is_active,payment_status,entitlements_enabled&limit=1`
  );

  if (!res.ok) {
    res = await supabaseAdminRest<Array<{ is_active?: boolean | null }>>(
      `/tenants?id=eq.${encodeURIComponent(id)}&select=is_active&limit=1`
    );
  }

  const row = res.ok ? res.data?.[0] : null;
  if (!row) return { ok: true };

  const paymentStatus = String(row.payment_status || 'verified').toLowerCase();
  if (
    row.is_active === false ||
    paymentStatus === 'pending_verification' ||
    paymentStatus === 'rejected' ||
    row.entitlements_enabled === false
  ) {
    return {
      ok: false,
      status: 403,
      error: 'Workspace is pending payment verification and Super-Admin approval.',
    };
  }
  return { ok: true };
}

export async function loadTenantBrandingFromSupabase(
  slug?: string
): Promise<TenantBranding> {
  const targetSlug = String(slug || process.env.NEXT_PUBLIC_DEFAULT_TENANT_SLUG || '')
    .trim()
    .toLowerCase();
  if (!targetSlug) return DEFAULT_TENANT_BRANDING;

  const adminCfg = getSupabaseAdminConfig();
  if (adminCfg.configured) {
    const row = await fetchTenantRowBySlug(targetSlug);
    if (row) {
      return resolveTenantBranding({
        id: row.id,
        slug: row.slug,
        companyName: row.company_name,
        logoUrl: row.logo_url,
        address: row.address,
        signatoryName: row.signatory_name,
        planTier: row.plan_tier,
        contactPhone: row.contact_phone || '',
        planExpiresAt: row.plan_expires_at || null,
        isActive: row.is_active !== false,
        paymentStatus: row.payment_status || 'verified',
        entitlementsEnabled: row.entitlements_enabled !== false,
        adMaxSlots: row.ad_max_slots ?? 1,
        adCpmInr: row.ad_cpm_inr ?? 120,
        adCpcInr: row.ad_cpc_inr ?? 8,
      });
    }
  }

  return DEFAULT_TENANT_BRANDING;
}

interface SupabaseBranchRow {
  name?: string;
  address?: string;
  lat?: number | null;
  lng?: number | null;
  allowed_radius_meters?: number;
  polygon_points?: [number, number][];
}

interface SupabaseStaffRow {
  login_id: string;
  display_id?: string;
  emp_code?: string;
  name: string;
  email?: string;
  phone?: string;
  role?: string;
  department?: string;
  monthly_salary?: number;
  shift_start?: string;
  shift_end?: string;
  week_off_day?: string;
  join_date?: string;
  dob?: string;
  anniversary_date?: string;
  password_hash?: string;
  salt?: string;
}

export async function loadTenantWorkspaceState(
  slug: string
): Promise<{ found: boolean; supabaseConfigured: boolean; state: PortalState }> {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  const baseState = await readPortalState();
  const adminCfg = getSupabaseAdminConfig();

  if (!adminCfg.configured || !cleanSlug) {
    return {
      found: true,
      supabaseConfigured: adminCfg.configured,
      state: {
        ...baseState,
        tenant: resolveTenantBranding({
          ...baseState.tenant,
          slug: cleanSlug || baseState.tenant?.slug,
        }),
      },
    };
  }

  const tenantRow = await fetchTenantRowBySlug(cleanSlug);
  if (!tenantRow) {
    return {
      found: false,
      supabaseConfigured: true,
      state: baseState,
    };
  }

  const tenant = resolveTenantBranding({
    id: tenantRow.id,
    slug: tenantRow.slug,
    companyName: tenantRow.company_name,
    logoUrl: tenantRow.logo_url,
    address: tenantRow.address,
    signatoryName: tenantRow.signatory_name,
    planTier: tenantRow.plan_tier,
    contactPhone: tenantRow.contact_phone || '',
    planExpiresAt: tenantRow.plan_expires_at || null,
    isActive: tenantRow.is_active !== false,
    paymentStatus: tenantRow.payment_status || 'verified',
    entitlementsEnabled: tenantRow.entitlements_enabled !== false,
    adMaxSlots: tenantRow.ad_max_slots ?? 1,
    adCpmInr: tenantRow.ad_cpm_inr ?? 120,
    adCpcInr: tenantRow.ad_cpc_inr ?? 8,
  });

  const [branchesRes, staffRes, attRes, leavesRes, checkRes] = await Promise.all([
    supabaseAdminRest<SupabaseBranchRow[]>(
      `/branches?tenant_id=eq.${encodeURIComponent(tenant.id)}&order=created_at.asc&limit=1`
    ),
    supabaseAdminRest<SupabaseStaffRow[]>(
      `/staff?tenant_id=eq.${encodeURIComponent(tenant.id)}&is_active=eq.true&order=emp_code.asc`
    ),
    supabaseAdminRest<Array<Record<string, unknown>>>(
      `/attendance_logs?tenant_id=eq.${encodeURIComponent(tenant.id)}&order=date.desc&limit=500`
    ),
    supabaseAdminRest<Array<Record<string, unknown>>>(
      `/leaves?tenant_id=eq.${encodeURIComponent(tenant.id)}&order=created_at.desc&limit=200`
    ),
    supabaseAdminRest<Array<Record<string, unknown>>>(
      `/checklist_logs?tenant_id=eq.${encodeURIComponent(tenant.id)}&order=created_at.desc&limit=200`
    ),
  ]);

  const branch = branchesRes.ok ? branchesRes.data?.[0] : null;
  const employees: Employee[] = (staffRes.ok && staffRes.data ? staffRes.data : []).map((s) => ({
    id: String(s.login_id).toLowerCase(),
    displayId: String(s.display_id || s.login_id),
    empCode: String(s.emp_code || 'EMP001').toUpperCase(),
    name: String(s.name || s.login_id),
    email: s.email || undefined,
    phone: s.phone || undefined,
    role: (s.role || 'Staff') as Employee['role'],
    department: String(s.department || 'Operations'),
    monthlySalary: Number(s.monthly_salary || 0),
    shiftStart: String(s.shift_start || '09:30'),
    shiftEnd: String(s.shift_end || '18:30'),
    weekOffDay: String(s.week_off_day || 'Sunday'),
    joinDate: String(s.join_date || getIstTodayYmd()),
    dob: s.dob || undefined,
    anniversaryDate: s.anniversary_date || undefined,
    passwordHash: String(s.password_hash || ''),
    salt: String(s.salt || ''),
  }));

  const ownerEmp =
    employees.find((e) => e.role === 'Super Admin' || e.role === 'Owner') || employees[0];

  const attendance: AttendanceRecord[] = (attRes.ok && attRes.data ? attRes.data : []).map((r) => ({
    id: String(r.id || ''),
    empId: String(r.emp_id || '').toLowerCase(),
    date: String(r.date || ''),
    checkIn: String(r.check_in || ''),
    checkOut: String(r.check_out || ''),
    status: (r.status || 'PRESENT') as AttendanceRecord['status'],
    offUnits: Number(r.off_units || 0),
    manualOverrideStatus: (r.manual_override_status || '') as AttendanceRecord['manualOverrideStatus'],
    manualOverrideReason: String(r.manual_override_reason || ''),
    workedOnWeekOff: Boolean(r.worked_on_week_off),
    compOffEarned: Number(r.comp_off_earned || 0),
    shiftCode: String(r.shift_code || ''),
    lat: r.lat !== null && r.lat !== undefined ? Number(r.lat) : null,
    lng: r.lng !== null && r.lng !== undefined ? Number(r.lng) : null,
    accuracy_m: r.accuracy_m !== null && r.accuracy_m !== undefined ? Number(r.accuracy_m) : null,
    distanceMeters:
      r.distance_meters !== null && r.distance_meters !== undefined
        ? Number(r.distance_meters)
        : null,
    insidePolygon:
      r.inside_polygon !== null && r.inside_polygon !== undefined
        ? Boolean(r.inside_polygon)
        : null,
    zone_verified: Boolean(r.zone_verified),
    antiSpoofStatus: String(r.anti_spoof_status || 'VERIFIED'),
    antiSpoofNotes: String(r.anti_spoof_notes || ''),
    timestamp: r.created_at ? new Date(String(r.created_at)).getTime() : Date.now(),
  }));

  const leaves: LeaveRequest[] = (leavesRes.ok && leavesRes.data ? leavesRes.data : []).map((l) => ({
    id: String(l.id || ''),
    empId: String(l.emp_id || '').toLowerCase(),
    type: String(l.type || 'EL') as LeaveRequest['type'],
    days: Number(l.days || 1),
    durationMode: (l.duration_mode || 'FULL') as LeaveRequest['durationMode'],
    requestKind: (l.request_kind || 'REGULAR') as LeaveRequest['requestKind'],
    startDate: String(l.start_date || ''),
    endDate: String(l.end_date || ''),
    year: Number(l.year || new Date().getFullYear()),
    month: Number(l.month || new Date().getMonth() + 1),
    reason: String(l.reason || ''),
    status: (l.status || 'PENDING') as LeaveRequest['status'],
    reviewedBy: l.reviewed_by ? String(l.reviewed_by) : undefined,
    createdAt: String(l.created_at || getIstTodayYmd()),
    attachments: Array.isArray(l.attachments) ? (l.attachments as LeaveRequest['attachments']) : [],
  }));

  const roomChecklists: RoomChecklistEntry[] = (
    checkRes.ok && checkRes.data ? checkRes.data : []
  ).map((c) => ({
    id: String(c.id || ''),
    empId: String(c.emp_id || '').toLowerCase(),
    empName: String(c.emp_name || ''),
    empCode: String(c.emp_code || ''),
    department: String(c.department || ''),
    track: String(c.track || 'THERAPIST') as RoomChecklistEntry['track'],
    roomName: String(c.room_name || ''),
    date: String(c.date || ''),
    submittedTime: String(c.submitted_time || ''),
    checkedItems: Array.isArray(c.checked_items) ? (c.checked_items as string[]) : [],
    notes: String(c.notes || ''),
    attachments: Array.isArray(c.attachments)
      ? (c.attachments as RoomChecklistEntry['attachments'])
      : [],
    status: (c.status || 'RECORDED') as RoomChecklistEntry['status'],
    timestamp: c.created_at ? new Date(String(c.created_at)).getTime() : Date.now(),
  }));

  const state: PortalState = {
    mode: 'live',
    cutoffDate: getIstTodayYmd(),
    tenant,
    superAdminAuth: ownerEmp
      ? {
          id: ownerEmp.id,
          displayId: ownerEmp.displayId,
          name: ownerEmp.name,
          role: 'Super Admin',
          salt: ownerEmp.salt,
          passwordHash: ownerEmp.passwordHash,
        }
      : baseState.superAdminAuth,
    geofence: {
      ...DEFAULT_GEOFENCE_CONFIG,
      officeName: branch?.name || tenant.companyName,
      officeAddress: branch?.address || tenant.address,
      officeLat: branch?.lat ?? DEFAULT_GEOFENCE_CONFIG.officeLat,
      officeLng: branch?.lng ?? DEFAULT_GEOFENCE_CONFIG.officeLng,
      allowedRadiusMeters:
        branch?.allowed_radius_meters ?? DEFAULT_GEOFENCE_CONFIG.allowedRadiusMeters,
      polygonPoints:
        Array.isArray(branch?.polygon_points) && branch.polygon_points.length >= 3
          ? branch.polygon_points
          : DEFAULT_GEOFENCE_CONFIG.polygonPoints,
    },
    visibility: JSON.parse(JSON.stringify(DEFAULT_VISIBILITY_CONFIG)),
    visibilityLocks: JSON.parse(JSON.stringify(DEFAULT_VISIBILITY_LOCKS)),
    employees,
    attendance,
    leaves,
    attendanceRequests: [],
    roomChecklists,
    auditLogs: [],
  };

  return { found: true, supabaseConfigured: true, state };
}
