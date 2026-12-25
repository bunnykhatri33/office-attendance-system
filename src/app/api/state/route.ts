import { NextResponse } from 'next/server';
import { extractEmployeePhone, normalizeEmail } from '@/lib/attendance-engine';
import { readPortalState, resetPortalState, writePortalState } from '@/lib/json-store';
import type { PortalState } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET() {
  const state = await readPortalState();
  return NextResponse.json({ ok: true, state });
}

export async function PUT(request: Request) {
  try {
    const body = (await request.json()) as { state?: PortalState };
    if (!body?.state || !Array.isArray(body.state.employees)) {
      return NextResponse.json({ ok: false, error: 'Invalid portal state payload' }, { status: 400 });
    }
    const normalizedState: PortalState = {
      ...body.state,
      employees: body.state.employees.map((emp) => ({
        ...emp,
        email: normalizeEmail(emp.email),
        phone: extractEmployeePhone(emp as unknown as Record<string, unknown>),
      })),
    };
    const saved = await writePortalState(normalizedState);
    return NextResponse.json({ ok: true, state: saved });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Failed to save state' },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const reset = await resetPortalState();
  return NextResponse.json({ ok: true, state: reset });
}
