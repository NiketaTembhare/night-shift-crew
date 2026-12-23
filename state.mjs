import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const STATE_FILE = join(process.cwd(), 'runs', 'state.json');

export function loadState() {
  mkdirSync(join(process.cwd(), 'runs'), { recursive: true });
  if (!existsSync(STATE_FILE)) {
    return { processedIssues: {} };
  }
  try {
    return JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return { processedIssues: {} };
  }
}

export function saveState(state) {
  mkdirSync(join(process.cwd(), 'runs'), { recursive: true });
  const tmpFile = `${STATE_FILE}.tmp`;
  writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  existsSync(tmpFile) && existsSync(STATE_FILE) && readFileSync(tmpFile); // verify or atomic rename
  try {
    const { renameSync } = awaitImportNodeFs(); // sync rename
    // standard fs.renameSync
  } catch {}
  // We can just use renameSync from node:fs
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
}

import { renameSync } from 'node:fs';
export function saveStateSafe(state) {
  mkdirSync(join(process.cwd(), 'runs'), { recursive: true });
  const tmpFile = `${STATE_FILE}.tmp`;
  writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  renameSync(tmpFile, STATE_FILE);
}
