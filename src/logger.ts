import { promises as fs } from 'node:fs';
import path from 'node:path';

export interface RunLogEvent {
  readonly timestamp: string;
  readonly runId: string;
  readonly agent: 'Orchestrator' | 'Scout' | 'Fixer' | 'Verifier' | 'Reporter';
  readonly event: string;
  readonly details?: Record<string, unknown>;
}

let activeRunId = 'default';
let activeLogDir = './runs';

export function configureLogger(runId: string, logDir = './runs'): string {
  activeRunId = runId;
  activeLogDir = logDir;
  return getRunLogPath(runId, logDir);
}

export function getRunLogPath(runId = activeRunId, logDir = activeLogDir): string {
  return path.join(logDir, `night-shift-${runId}.jsonl`);
}

/**
 * Appends a structured JSONL event to the persistent run log for the current shift
 * and prints a concise line to stdout.
 */
export async function logEvent(
  agent: RunLogEvent['agent'],
  event: string,
  details?: Record<string, unknown>,
): Promise<void> {
  const timestamp = new Date().toISOString();
  await fs.mkdir(activeLogDir, { recursive: true });
  const entry: RunLogEvent = {
    timestamp,
    runId: activeRunId,
    agent,
    event,
    ...(details ? { details } : {}),
  };
  await fs.appendFile(getRunLogPath(), `${JSON.stringify(entry)}\n`, 'utf8');
  const detailSuffix = details ? ` ${JSON.stringify(details)}` : '';
  console.log(`[${timestamp}] [${agent}] ${event}${detailSuffix}`);
}
