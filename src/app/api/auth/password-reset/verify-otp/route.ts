import { NextResponse } from 'next/server';
import {
  issuePasswordResetToken,
  verifyOtpAgainstChallenge,
} from '@/lib/otp-store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      otp?: string;
      challengeToken?: string;
    };

    const verified = await verifyOtpAgainstChallenge(
      String(body?.otp || ''),
      String(body?.challengeToken || '')
    );

    if (!verified.ok) {
      return NextResponse.json({ ok: false, error: verified.error }, { status: 400 });
    }

    const resetToken = issuePasswordResetToken(
      verified.payload.empId,
      verified.payload.loginStage,
      verified.payload.destination
    );

    return NextResponse.json({
      ok: true,
      resetToken,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'OTP verification failed.' },
      { status: 500 }
    );
  }
}
