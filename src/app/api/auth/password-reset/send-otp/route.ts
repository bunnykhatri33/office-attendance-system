import { NextResponse } from 'next/server';
import { readPortalState } from '@/lib/json-store';
import { loadTenantWorkspaceState } from '@/lib/tenant-server';
import {
  OTP_RESEND_COOLDOWN_SECONDS,
  type OtpChannel,
  checkAndSetCooldown,
  findActiveEmployeeForOtp,
  issueAndSendOtp,
} from '@/lib/otp-store';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      identifier?: string;
      loginStage?: 'staff' | 'admin';
      channel?: OtpChannel;
      tenantSlug?: string;
    };
    const identifier = String(body?.identifier || '').trim();
    const loginStage = body?.loginStage === 'admin' ? 'admin' : 'staff';
    const channel: OtpChannel = body?.channel === 'whatsapp' ? 'whatsapp' : 'email';
    const tenantSlug = String(body?.tenantSlug || '').trim().toLowerCase();

    const state =
      tenantSlug && tenantSlug !== 'workspace'
        ? (await loadTenantWorkspaceState(tenantSlug)).state
        : await readPortalState();
    const lookup = findActiveEmployeeForOtp(state, identifier, loginStage, channel);
    if (!lookup.employee || !lookup.destination) {
      return NextResponse.json(
        {
          ok: false,
          error:
            lookup.error ||
            'Contact not found for this account. Please try the other channel or contact Admin.',
        },
        { status: 400 }
      );
    }

    const waitSeconds = checkAndSetCooldown(`${channel}:${lookup.destination}`);
    if (waitSeconds > 0) {
      return NextResponse.json(
        {
          ok: false,
          error: `Please wait ${waitSeconds}s before requesting another OTP.`,
          cooldownSeconds: waitSeconds,
        },
        { status: 429 }
      );
    }

    const sent = await issueAndSendOtp({
      empId: lookup.employee.id,
      empName: lookup.employee.name,
      loginStage,
      channel,
      destination: lookup.destination,
      tenantSlug: tenantSlug || state.tenant?.slug || 'workspace',
      companyName: state.tenant?.companyName,
    });

    if (!sent.ok) {
      return NextResponse.json({ ok: false, error: sent.error }, { status: sent.status });
    }

    return NextResponse.json({
      ok: true,
      channel: sent.channel,
      maskedDestination: sent.maskedDestination,
      maskedPhone: sent.maskedDestination,
      challengeToken: sent.challengeToken,
      cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Failed to send reset OTP.' },
      { status: 500 }
    );
  }
}
