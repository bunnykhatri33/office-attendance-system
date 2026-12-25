import { NextResponse } from 'next/server';
import {
  isLiveAppsScriptConfigured,
  LEGACY_GAS_SCRIPT_ID,
  syncBatchToLegacyGas,
} from '@/lib/apps-script-bridge';
import { buildPayrollSanityNotes } from '@/lib/backup';
import { DEFAULT_CYCLE_MONTH, getIstTodayYmd } from '@/lib/clinic-config';
import { readPortalState, writePortalState } from '@/lib/json-store';
import { type BackupImportInput, mergeBackupIntoLiveState } from '@/lib/live-import';

export const dynamic = 'force-dynamic';

export async function GET() {
  const state = await readPortalState();
  const notes = buildPayrollSanityNotes(state, DEFAULT_CYCLE_MONTH);
  return NextResponse.json({
    ok: true,
    mode: state.mode,
    scriptId: LEGACY_GAS_SCRIPT_ID,
    appsScriptConfigured: isLiveAppsScriptConfigured(),
    payrollAuditNotes: notes,
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      backup?: BackupImportInput;
      pushToGas?: boolean;
      startDate?: string;
      endDate?: string;
    };

    const current = await readPortalState();
    let nextState = current;
    let importSummary = null;

    if (body?.backup) {
      const merged = mergeBackupIntoLiveState(current, body.backup);
      nextState = await writePortalState(merged.state);
      importSummary = merged.summary;
    }

    let gasSync = null;
    if (body?.pushToGas) {
      gasSync = await syncBatchToLegacyGas({
        employees: nextState.employees,
        attendance: nextState.attendance,
        leaves: nextState.leaves,
        startDate: body.startDate || `${DEFAULT_CYCLE_MONTH}-01`,
        endDate: body.endDate || getIstTodayYmd(),
      });
    }

    return NextResponse.json({
      ok: true,
      mode: nextState.mode,
      scriptId: LEGACY_GAS_SCRIPT_ID,
      appsScriptConfigured: isLiveAppsScriptConfigured(),
      importSummary,
      gasSync,
      state: nextState,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Sync failed' },
      { status: 500 }
    );
  }
}
