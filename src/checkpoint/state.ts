import { promises as fs } from 'node:fs';
import path from 'node:path';

export type TaskStatus = 'pending' | 'in_progress' | 'fixed' | 'needs_human' | 'skipped';

export interface NightShiftTask {
  id: string;
  source: 'sonarqube' | 'hotspot' | 'repo_audit';
  title: string;
  severity: string;
  component?: string;
  line?: number;
  rule?: string;
  status: TaskStatus;
  attempts: number;
  analysis?: string;
  proposedFix?: string;
  verificationNote?: string;
  updatedAt: string;
}

export interface SonarSnapshot {
  capturedAt: string;
  qualityGateStatus: string;
  openIssues: number;
  openHotspots: number;
}

export interface RecoveryEvent {
  recoveredAt: string;
  interruptedTaskId: string | null;
  resumedFromStep: string;
}

export interface ShiftState {
  runId: string;
  startedAt: string;
  targetEndAt: string;
  lastHeartbeatAt: string;
  status: 'running' | 'completed';
  cycleCount: number;
  resumedCount: number;
  totalTokensUsed: number;
  currentStep: string;
  initialSonar: SonarSnapshot | null;
  latestSonar: SonarSnapshot | null;
  recoveries: RecoveryEvent[];
  tasks: NightShiftTask[];
}

export function getStateFilePath(logDir: string): string {
  return path.join(logDir, 'night-shift-state.json');
}

/**
 * Atomically writes state to disk via a temporary file and rename so a mid-write
 * crash (SIGKILL / power loss) never leaves a truncated JSON file.
 */
export async function saveShiftState(logDir: string, state: ShiftState): Promise<void> {
  await fs.mkdir(logDir, { recursive: true });
  const targetPath = getStateFilePath(logDir);
  const tmpPath = `${targetPath}.${process.pid}.tmp`;
  state.lastHeartbeatAt = new Date().toISOString();
  await fs.writeFile(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  await fs.rename(tmpPath, targetPath);
}

export async function loadShiftState(logDir: string): Promise<ShiftState | null> {
  const targetPath = getStateFilePath(logDir);
  try {
    const raw = await fs.readFile(targetPath, 'utf8');
    return JSON.parse(raw) as ShiftState;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

export function createInitialShiftState(hours: number): ShiftState {
  const now = new Date();
  const runId = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const targetEnd = new Date(now.getTime() + hours * 60 * 60 * 1000);
  return {
    runId,
    startedAt: now.toISOString(),
    targetEndAt: targetEnd.toISOString(),
    lastHeartbeatAt: now.toISOString(),
    status: 'running',
    cycleCount: 0,
    resumedCount: 0,
    totalTokensUsed: 0,
    currentStep: 'init',
    initialSonar: null,
    latestSonar: null,
    recoveries: [],
    tasks: [],
  };
}

/**
 * Loads an existing incomplete shift from disk for crash recovery ("pull-the-plug"),
 * or creates a fresh shift if none exists (or if reset is requested).
 */
export async function loadOrCreateShiftState(
  logDir: string,
  hours: number,
  reset: boolean,
): Promise<{ state: ShiftState; resumed: boolean }> {
  if (!reset) {
    const existing = await loadShiftState(logDir);
    if (existing && existing.status === 'running') {
      const inProgress = existing.tasks.find((t) => t.status === 'in_progress') ?? null;
      existing.resumedCount += 1;
      existing.recoveries.push({
        recoveredAt: new Date().toISOString(),
        interruptedTaskId: inProgress?.id ?? null,
        resumedFromStep: existing.currentStep,
      });
      await saveShiftState(logDir, existing);
      return { state: existing, resumed: true };
    }
  }
  const fresh = createInitialShiftState(hours);
  await saveShiftState(logDir, fresh);
  return { state: fresh, resumed: false };
}

export function upsertDiscoveredTasks(
  state: ShiftState,
  discovered: Omit<NightShiftTask, 'status' | 'attempts' | 'updatedAt'>[],
): number {
  const existingIds = new Set(state.tasks.map((t) => t.id));
  let added = 0;
  const now = new Date().toISOString();
  for (const item of discovered) {
    if (!existingIds.has(item.id)) {
      state.tasks.push({
        ...item,
        status: 'pending',
        attempts: 0,
        updatedAt: now,
      });
      existingIds.add(item.id);
      added += 1;
    }
  }
  return added;
}
