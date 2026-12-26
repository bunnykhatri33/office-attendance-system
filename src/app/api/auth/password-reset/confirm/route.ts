import { NextResponse } from 'next/server';
import { estimatePasswordStrength, hashPasswordSync } from '@/lib/attendance-engine';
import { getAppsScriptWebAppUrl } from '@/lib/apps-script-bridge';
import { readPortalState, writePortalState } from '@/lib/json-store';
import { consumePasswordResetToken } from '@/lib/otp-store';
import { getSupabaseAdminConfig, supabaseAdminRest } from '@/lib/supabase/admin';
import { loadTenantWorkspaceState } from '@/lib/tenant-server';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      resetToken?: string;
      newPassword?: string;
      tenantSlug?: string;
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
    const tenantSlug = String(body?.tenantSlug || '').trim().toLowerCase();
    const newSalt = `RST_${Date.now()}`;
    const newHash = hashPasswordSync(newPassword, newSalt);

    const adminCfg = getSupabaseAdminConfig();
    if (adminCfg.configured && tenantSlug && tenantSlug !== 'workspace') {
      const ws = await loadTenantWorkspaceState(tenantSlug);
      if (ws.found && ws.state.tenant?.id) {
        const patchRes = await supabaseAdminRest<unknown[]>(
          `/staff?tenant_id=eq.${encodeURIComponent(ws.state.tenant.id)}&login_id=eq.${encodeURIComponent(empId.toLowerCase())}`,
          {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify({
              salt: newSalt,
              password_hash: newHash,
            }),
          }
        );
        if (patchRes.ok && patchRes.data && patchRes.data.length > 0) {
          return NextResponse.json({
            ok: true,
            sheetSynced: false,
            message: 'Password updated successfully. Please sign in with your new password.',
          });
        }
      }
    }

    const state = await readPortalState();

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
