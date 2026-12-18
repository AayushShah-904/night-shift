import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export interface NightShiftConfig {
  readonly logDir: string;
  readonly hours: number;
  readonly maxCycles: number | null;
  readonly intervalSec: number;
  readonly dryRun: boolean;
  readonly reset: boolean;
  readonly sonarHostUrl: string;
  readonly sonarProjectKey: string;
  readonly sonarToken: string;
  readonly azureApiKey: string;
  readonly azureEndpoint: string;
  readonly azureApiVersion: string;
  readonly azureDeployment: string;
  readonly maxRetriesPerTask: number;
}

/**
 * Loads key=value pairs from a local .env file into process.env without
 * overwriting variables already provided by the shell environment.
 */
export function loadDotEnv(envPath = path.resolve(process.cwd(), '.env')): void {
  if (!existsSync(envPath)) {
    return;
  }
  const raw = readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function readNumericFlag(args: readonly string[], name: string): number | undefined {
  const idx = args.indexOf(name);
  if (idx === -1 || idx + 1 >= args.length) {
    return undefined;
  }
  const parsed = Number(args[idx + 1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export function loadConfig(argv: readonly string[] = process.argv.slice(2)): NightShiftConfig {
  loadDotEnv();
  const envHours = Number(process.env.NIGHT_SHIFT_HOURS || '6');
  const envInterval = Number(process.env.NIGHT_SHIFT_INTERVAL_SEC || '300');

  return {
    logDir: process.env.LOG_DIR || './runs',
    hours: readNumericFlag(argv, '--hours') ?? (Number.isFinite(envHours) && envHours > 0 ? envHours : 6),
    maxCycles: readNumericFlag(argv, '--cycles') ?? null,
    intervalSec:
      readNumericFlag(argv, '--interval-sec') ??
      (Number.isFinite(envInterval) && envInterval > 0 ? envInterval : 300),
    dryRun: argv.includes('--dry-run'),
    reset: argv.includes('--reset'),
    sonarHostUrl: (process.env.SONAR_HOST_URL || 'https://sonarcloud.io').replace(/\/+$/, ''),
    sonarProjectKey: process.env.SONAR_PROJECT_KEY || 'AayushShah-904_night-shift',
    sonarToken: process.env.SONAR_TOKEN || '',
    azureApiKey: process.env.AZURE_OPENAI_API_KEY || '',
    azureEndpoint: (process.env.AZURE_OPENAI_ENDPOINT || '').replace(/\/+$/, ''),
    azureApiVersion: process.env.AZURE_OPENAI_API_VERSION || '2024-12-01-preview',
    azureDeployment: process.env.AZURE_OPENAI_DEPLOYMENT_NAME || 'gpt-4.1-mini',
    maxRetriesPerTask: 3,
  };
}
