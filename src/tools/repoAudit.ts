import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { type NightShiftTask } from '../checkpoint/state.js';

const execFileAsync = promisify(execFile);

export interface CommandCheckResult {
  readonly ok: boolean;
  readonly output: string;
}

/**
 * Runs an npm script safely across Windows and POSIX without PowerShell ExecutionPolicy issues.
 */
export async function runNpmScript(scriptName: string): Promise<CommandCheckResult> {
  const isWindows = process.platform === 'win32';
  const command = isWindows ? 'cmd' : 'npm';
  const args = isWindows ? ['/c', 'npm', 'run', scriptName] : ['run', scriptName];

  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      cwd: process.cwd(),
      timeout: 60_000,
    });
    return { ok: true, output: `${stdout}\n${stderr}`.trim() };
  } catch (err) {
    const execErr = err as { stdout?: string; stderr?: string; message?: string };
    const combined = `${execErr.stdout ?? ''}\n${execErr.stderr ?? ''}\n${execErr.message ?? ''}`.trim();
    return { ok: false, output: combined.slice(0, 1000) };
  }
}

/**
 * Runs local repository health checks (TypeScript typecheck and Omega spec validation)
 * and returns any failures as actionable tasks.
 */
export async function runLocalRepoAudit(): Promise<{
  typecheckOk: boolean;
  validateOk: boolean;
  tasks: Omit<NightShiftTask, 'status' | 'attempts' | 'updatedAt'>[];
}> {
  const [typecheck, validate] = await Promise.all([
    runNpmScript('typecheck'),
    runNpmScript('validate'),
  ]);

  const tasks: Omit<NightShiftTask, 'status' | 'attempts' | 'updatedAt'>[] = [];

  if (!typecheck.ok) {
    tasks.push({
      id: 'repo-audit-typecheck',
      source: 'repo_audit',
      title: 'Resolve TypeScript compilation errors (npm run typecheck)',
      severity: 'CRITICAL',
      component: 'tsconfig.json',
      verificationNote: typecheck.output.slice(0, 400),
    });
  }

  if (!validate.ok) {
    tasks.push({
      id: 'repo-audit-omega-validate',
      source: 'repo_audit',
      title: 'Resolve Omega agent spec validation errors (npm run validate)',
      severity: 'HIGH',
      component: 'omega.agent.json',
      verificationNote: validate.output.slice(0, 400),
    });
  }

  return {
    typecheckOk: typecheck.ok,
    validateOk: validate.ok,
    tasks,
  };
}

/**
 * Reads a small window of lines around a target line in a workspace file so the Fixer agent
 * can inspect real source context without exceeding token budgets.
 */
export async function readCodeContext(
  relativeFilePath?: string,
  targetLine?: number,
  radius = 15,
): Promise<string> {
  if (!relativeFilePath) {
    return '(No file path specified.)';
  }
  const resolved = path.resolve(process.cwd(), relativeFilePath);
  if (!resolved.startsWith(path.resolve(process.cwd()))) {
    return '(Path outside workspace; skipped for safety.)';
  }
  try {
    const content = await fs.readFile(resolved, 'utf8');
    const lines = content.split(/\r?\n/);
    const center = Math.max(1, targetLine ?? 1);
    const start = Math.max(0, center - 1 - radius);
    const end = Math.min(lines.length, center - 1 + radius + 1);
    return lines
      .slice(start, end)
      .map((line, idx) => `${start + idx + 1}: ${line}`)
      .join('\n');
  } catch {
    return `(Could not read ${relativeFilePath} locally.)`;
  }
}
