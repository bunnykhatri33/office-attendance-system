import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildInitialPortalState } from './clinic-seed';
import { stripDemoRecordsFromState } from './live-import';
import type { PortalState } from './types';

let memoryCache: PortalState | null = null;

function resolveWritableStorePaths(): string[] {
  const localPath = path.join(process.cwd(), 'data', 'portal-db.json');
  const tmpPath = path.join(os.tmpdir(), 'derma-portal-db.json');
  return [localPath, tmpPath];
}

export async function readPortalState(): Promise<PortalState> {
  if (memoryCache) return memoryCache;

  for (const filePath of resolveWritableStorePaths()) {
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw) as PortalState;
      if (parsed && Array.isArray(parsed.employees)) {
        const cleaned = stripDemoRecordsFromState(parsed);
        memoryCache = cleaned;
        return cleaned;
      }
    } catch {
      // Try next fallback location
    }
  }

  const seeded = buildInitialPortalState();
  memoryCache = seeded;
  await writePortalState(seeded);
  return seeded;
}

export async function writePortalState(nextState: PortalState): Promise<PortalState> {
  const cleaned = stripDemoRecordsFromState(nextState);
  memoryCache = cleaned;
  const serialized = JSON.stringify(cleaned, null, 2);

  for (const filePath of resolveWritableStorePaths()) {
    try {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, serialized, 'utf8');
      return cleaned;
    } catch {
      // Read-only filesystem fallback (e.g. Vercel serverless -> /tmp)
    }
  }

  return cleaned;
}

export async function resetPortalState(): Promise<PortalState> {
  const seeded = buildInitialPortalState();
  return writePortalState(seeded);
}
