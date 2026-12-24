import { NextResponse } from 'next/server';
import { estimatePasswordStrength, hashPasswordSync } from '@/lib/attendance-engine';
import { getAppsScriptWebAppUrl } from '@/lib/apps-script-bridge';
import { readPortalState, writePortalState } from '@/lib/json-store';
import { consumePasswordResetToken } from '@/lib/otp-store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      resetToken?: string;
      newPassword?: string;
    };

    const newPassword = String(body?.newPassword || '');
    const strength = estimatePasswordStrength(newPassword);
    if (!newPassword || newPassword.length < 8 || strength.level < 2) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Password must be at least 8 characters and include letters with numbers or symbols.',
        },
        { status: 400 }
      );
    }

    const tokenCheck = consumePasswordResetToken(String(body?.resetToken || ''));
    if (!tokenCheck.ok) {
      return NextResponse.json({ ok: false, error: tokenCheck.error }, { status: 400 });
    }

    const { empId, loginStage } = tokenCheck.payload;
    const state = await readPortalState();
    const newSalt = `RST_${Date.now()}`;
    const newHash = hashPasswordSync(newPassword, newSalt);

    let updated = false;
    let nextState = state;

    if (loginStage === 'admin' && state.superAdminAuth.id.toLowerCase() === empId.toLowerCase()) {
      nextState = {
        ...state,
        superAdminAuth: {
          ...state.superAdminAuth,
          salt: newSalt,
          passwordHash: newHash,
        },
      };
      updated = true;
    } else {
      const idx = state.employees.findIndex((e) => e.id.toLowerCase() === empId.toLowerCase());
      if (idx !== -1) {
        const nextEmployees = [...state.employees];
        nextEmployees[idx] = {
          ...nextEmployees[idx],
          salt: newSalt,
          passwordHash: newHash,
        };
        nextState = {
          ...state,
          employees: nextEmployees,
        };
        updated = true;
      }
    }

    if (!updated) {
      return NextResponse.json({ ok: false, error: 'Employee account not found.' }, { status: 404 });
    }

    await writePortalState(nextState);

    // Best-effort sync to Google Sheet (Code.js) if Apps Script Web App URL is configured
    const gasUrl = getAppsScriptWebAppUrl();
    let sheetSynced = false;
    if (gasUrl) {
      try {
        const res = await fetch(gasUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'resetPasswordByOtp',
            id: empId,
            newPassword,
          }),
        });
        const gasData = (await res.json()) as { ok?: boolean };
        sheetSynced = Boolean(gasData?.ok);
      } catch {
        sheetSynced = false;
      }
    }

    return NextResponse.json({
      ok: true,
      sheetSynced,
      message: 'Password updated successfully. Please sign in with your new password.',
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Failed to reset password.' },
      { status: 500 }
    );
  }
}
