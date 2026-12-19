#!/usr/bin/env node
/**
 * Export live Google Sheet tabs (Staff Master, Attendance, Leaves / LWP,
 * Regularization / Missed Check-In, Checklist Logs) into clean CSV & JSON files.
 *
 * Usage:
 *   node scripts/export-sheet-data.mjs [--url <APPS_SCRIPT_URL>] [--actor <ADMIN_ID>] [--token <SESSION_TOKEN>] [--out <DIR>]
 *   node scripts/export-sheet-data.mjs --from-seed   # offline fallback using js/dec2026-import.js
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  DEC2026_BIOMETRIC_USERS,
  DEC2026_EXTRA_USERS,
  DEC2026_BIOMETRIC_ROWS,
  DEC2026_EXTRA_ROWS,
  DEC2026_APPROVED_LEAVES,
  DEC2026_REMOVED_USER_IDS,
  mapDec2026BiometricRowToAttendance,
} from '../js/dec2026-import.js';
import { DEFAULT_APPS_SCRIPT_URL } from '../js/config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const args = {
    url: process.env.APPS_SCRIPT_URL || DEFAULT_APPS_SCRIPT_URL,
    actor: process.env.OAS_ACTOR_ID || 'jatinkhatri119@gmail.com',
    token: process.env.OAS_SESSION_TOKEN || '',
    out: path.join(os.homedir(), 'backups', 'sheet-export-20261219'),
    fromSeed: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--url' && argv[i + 1]) args.url = argv[++i];
    else if (k === '--actor' && argv[i + 1]) args.actor = argv[++i];
    else if (k === '--token' && argv[i + 1]) args.token = argv[++i];
    else if (k === '--out' && argv[i + 1]) args.out = argv[++i];
    else if (k === '--from-seed') args.fromSeed = true;
  }
  return args;
}

function toCsv(rows, columns) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = columns.join(',');
  const body = rows.map((r) => columns.map((c) => esc(r[c])).join(',')).join('\n');
  return `${header}\n${body}\n`;
}

const TAB_COLUMNS = {
  staff_master: ['id', 'displayId', 'name', 'role', 'department', 'monthlySalary', 'joinDate', 'shiftStart', 'shiftEnd', 'weekOffDay', 'empCode'],
  attendance: ['id', 'empId', 'date', 'checkIn', 'checkOut', 'status', 'offUnits', 'manualOverrideStatus', 'overrideReason', 'overriddenBy', 'overriddenAt', 'workedOnWeekOff', 'compOffEarned', 'shiftCode'],
  leaves: ['id', 'empId', 'type', 'days', 'startDate', 'endDate', 'year', 'month', 'reason', 'status', 'reviewedBy', 'createdAt', 'requestKind'],
  regularization: ['id', 'empId', 'reqType', 'date', 'checkIn', 'checkOut', 'desiredStatus', 'reason', 'status', 'reviewedBy', 'createdAt'],
  checklist_logs: ['id', 'empId', 'empName', 'department', 'role', 'track', 'date', 'roomName', 'items', 'notes', 'attachmentName', 'submittedAt', 'status'],
};

async function fetchLiveDashboard(args) {
  const res = await fetch(args.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'getDashboardData',
      actorId: args.actor,
      sessionToken: args.token,
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from Apps Script`);
  const data = await res.json();
  if (!data || data.ok === false) {
    throw new Error(data?.error || 'Apps Script returned ok=false (check OAS_SESSION_TOKEN / actorId)');
  }
  return data;
}

function buildSeedFallback() {
  const users = [...DEC2026_BIOMETRIC_USERS, ...DEC2026_EXTRA_USERS].filter(
    (u) => !DEC2026_REMOVED_USER_IDS.includes(String(u.id).toLowerCase())
  );
  const attendance = [...DEC2026_BIOMETRIC_ROWS, ...DEC2026_EXTRA_ROWS]
    .filter((r) => !DEC2026_REMOVED_USER_IDS.includes(String(r.empId).toLowerCase()))
    .map((r) => mapDec2026BiometricRowToAttendance(r, '2026-12-11'))
    .filter(Boolean);
  return {
    users,
    attendance,
    leaves: DEC2026_APPROVED_LEAVES,
    attendanceRequests: [],
    roomChecklists: [],
  };
}

async function main() {
  const args = parseArgs(process.argv);
  fs.mkdirSync(args.out, { recursive: true });

  let payload;
  let sourceMode = 'live-apps-script';

  if (args.fromSeed) {
    sourceMode = 'dec2026-seed-fallback';
    payload = buildSeedFallback();
  } else {
    try {
      payload = await fetchLiveDashboard(args);
    } catch (err) {
      console.warn(`⚠️ Live fetch failed (${err.message}). Falling back to dec2026-import seed.`);
      sourceMode = 'dec2026-seed-fallback';
      payload = buildSeedFallback();
    }
  }

  const tabs = {
    staff_master: payload.users || [],
    attendance: payload.attendance || [],
    leaves: payload.leaves || [],
    regularization: payload.attendanceRequests || [],
    checklist_logs: payload.roomChecklists || [],
  };

  for (const [tabName, rows] of Object.entries(tabs)) {
    fs.writeFileSync(path.join(args.out, `${tabName}.json`), JSON.stringify(rows, null, 2));
    fs.writeFileSync(path.join(args.out, `${tabName}.csv`), toCsv(rows, TAB_COLUMNS[tabName]));
  }

  const summary = {
    exportedAt: new Date().toISOString(),
    sourceMode,
    counts: Object.fromEntries(Object.entries(tabs).map(([k, v]) => [k, v.length])),
  };
  fs.writeFileSync(path.join(args.out, 'export-summary.json'), JSON.stringify(summary, null, 2));
  console.log(`✅ Exported 5 tabs (${sourceMode}) to ${args.out}`);
  console.log(JSON.stringify(summary.counts));
}

main().catch((err) => {
  console.error('❌ Export failed:', err);
  process.exit(1);
});
