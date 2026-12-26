import { NextResponse } from 'next/server';
import { readPortalState } from '@/lib/json-store';
import { loadTenantWorkspaceState } from '@/lib/tenant-server';
import {
  buildSessionUserFromEmployee,
  findActiveEmployeeForOtp,
  verifyOtpAgainstChallenge,
} from '@/lib/otp-store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      otp?: string;
      challengeToken?: string;
      tenantSlug?: string;
    };

    const verified = await verifyOtpAgainstChallenge(
      String(body?.otp || ''),
      String(body?.challengeToken || '')
    );

    if (!verified.ok) {
      return NextResponse.json({ ok: false, error: verified.error }, { status: 400 });
    }

    const tenantSlug = String(body?.tenantSlug || '').trim().toLowerCase();
    const state =
      tenantSlug && tenantSlug !== 'workspace'
        ? (await loadTenantWorkspaceState(tenantSlug)).state
        : await readPortalState();
    const lookup = findActiveEmployeeForOtp(
      state,
      verified.payload.empId,
      verified.payload.loginStage,
      verified.payload.channel
    );

    if (!lookup.employee) {
      return NextResponse.json(
        { ok: false, error: lookup.error || 'Active employee not found.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      ok: true,
      sessionUser: buildSessionUserFromEmployee(lookup.employee),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'OTP verification failed.' },
      { status: 500 }
    );
  }
}
