import { hashPasswordSync } from './attendance-engine';
import {
  DEFAULT_GEOFENCE_CONFIG,
  DEFAULT_VISIBILITY_CONFIG,
  DEFAULT_VISIBILITY_LOCKS,
  getIstTodayYmd,
} from './clinic-config';
import { DEFAULT_TENANT_BRANDING } from './tenant';
import type { PortalState } from './types';

/**
 * Clean multi-tenant B2B SaaS starter state (no hardcoded tenant or staff records).
 */
export function buildInitialPortalState(): PortalState {
  const adminPassword =
    process.env.INITIAL_ADMIN_PASSWORD || 'Admin@1234';
  const adminId = (
    process.env.INITIAL_ADMIN_ID || 'admin@workspace.com'
  ).toLowerCase();

  return {
    mode: 'live',
    cutoffDate: getIstTodayYmd(),
    tenant: { ...DEFAULT_TENANT_BRANDING },
    superAdminAuth: {
      id: adminId,
      displayId: adminId,
      name: 'Workspace Admin',
      role: 'Super Admin',
      salt: 'SADM_TENANT_SALT',
      passwordHash: hashPasswordSync(adminPassword, 'SADM_TENANT_SALT'),
    },
    geofence: JSON.parse(JSON.stringify(DEFAULT_GEOFENCE_CONFIG)),
    visibility: JSON.parse(JSON.stringify(DEFAULT_VISIBILITY_CONFIG)),
    visibilityLocks: JSON.parse(JSON.stringify(DEFAULT_VISIBILITY_LOCKS)),
    employees: [],
    attendance: [],
    leaves: [],
    attendanceRequests: [],
    roomChecklists: [],
    auditLogs: [],
  };
}
