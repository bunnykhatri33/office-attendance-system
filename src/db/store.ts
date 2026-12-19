import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseState } from '@/db/schema';

const DB_FILE_PATH = path.join(process.cwd(), 'data', 'attendance.db.json');

const EMPTY_STATE: DatabaseState = {
  version: '2.0.0-glass-ui',
  sourceMode: 'unseeded',
  importedAt: '',
  users: [],
  attendance: [],
  leaves: [],
  regularization: [],
  checklistLogs: [],
};

export function getDbFilePath(): string {
  return DB_FILE_PATH;
}

export function readDatabase(): DatabaseState {
  try {
    if (!fs.existsSync(DB_FILE_PATH)) {
      return EMPTY_STATE;
    }
    const raw = fs.readFileSync(DB_FILE_PATH, 'utf8');
    return JSON.parse(raw) as DatabaseState;
  } catch {
    return EMPTY_STATE;
  }
}

export function writeDatabase(state: DatabaseState): void {
  fs.mkdirSync(path.dirname(DB_FILE_PATH), { recursive: true });
  fs.writeFileSync(DB_FILE_PATH, JSON.stringify(state, null, 2));
}
