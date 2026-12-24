import { NextResponse } from 'next/server';
import { readPortalState } from '@/lib/json-store';
import {
  OTP_RESEND_COOLDOWN_SECONDS,
  checkAndSetCooldown,
  findActiveEmployeeForOtp,
  issueAndSendWhatsAppOtp,
} from '@/lib/otp-store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      identifier?: string;
      loginStage?: 'staff' | 'admin';
    };
    const identifier = String(body?.identifier || '').trim();
    const loginStage = body?.loginStage === 'admin' ? 'admin' : 'staff';

    const state = await readPortalState();
    const lookup = findActiveEmployeeForOtp(state, identifier, loginStage);
    if (!lookup.employee || !lookup.phone) {
      return NextResponse.json(
        {
          ok: false,
          error:
            lookup.error ||
            'No WhatsApp number found for this account. Please contact Admin to add your WhatsApp number.',
        },
        { status: 400 }
      );
    }

    const waitSeconds = checkAndSetCooldown(lookup.phone);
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

    const sent = await issueAndSendWhatsAppOtp({
      empId: lookup.employee.id,
      loginStage,
      phone: lookup.phone,
    });

    if (!sent.ok) {
      return NextResponse.json({ ok: false, error: sent.error }, { status: sent.status });
    }

    return NextResponse.json({
      ok: true,
      maskedPhone: sent.maskedPhone,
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
