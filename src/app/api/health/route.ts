import { NextResponse } from 'next/server';
import { readDatabase } from '@/db/store';

export async function GET() {
  const db = readDatabase();
  return NextResponse.json({
    ok: true,
    mode: 'sheets-free-standalone',
    importedAt: db.importedAt,
    counts: {
      users: db.users.length,
      attendance: db.attendance.length,
      leaves: db.leaves.length,
      regularization: db.regularization.length,
      checklistLogs: db.checklistLogs.length,
    },
  });
}
