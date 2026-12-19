import { NextResponse } from 'next/server';
import type { ChecklistLogRecord } from '@/db/schema';
import { readDatabase, writeDatabase } from '@/db/store';

export async function GET() {
  const db = readDatabase();
  return NextResponse.json({ ok: true, state: db });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { action?: string; log?: ChecklistLogRecord };
    if (body.action === 'submitChecklist' && body.log) {
      const db = readDatabase();
      const next = {
        ...db,
        checklistLogs: [body.log, ...db.checklistLogs],
      };
      writeDatabase(next);
      return NextResponse.json({ ok: true, checklistLogs: next.checklistLogs });
    }
    return NextResponse.json({ ok: false, error: 'Unsupported action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Invalid request' },
      { status: 400 }
    );
  }
}
