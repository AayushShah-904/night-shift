import { loadConfig } from './config.js';
import { loadOrCreateShiftState, saveShiftState } from './checkpoint/state.js';
import { createNightShiftCrew } from './agents/crew.js';
import { configureLogger, logEvent } from './logger.js';
import { writeMorningReport } from './reporting/morningReport.js';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const config = loadConfig();
  const { state, resumed } = await loadOrCreateShiftState(config.logDir, config.hours, config.reset);
  const logPath = configureLogger(state.runId, config.logDir);

  if (resumed) {
    await logEvent('Orchestrator', 'RESUMED_FROM_CHECKPOINT', {
      runId: state.runId,
      resumedCount: state.resumedCount,
      previousStep: state.currentStep,
      cycleCount: state.cycleCount,
    });
  } else {
    await logEvent('Orchestrator', 'SHIFT_STARTED', {
      runId: state.runId,
      hours: config.hours,
      dryRun: config.dryRun,
      logPath,
      sonarProjectKey: config.sonarProjectKey,
    });
  }

  let stopRequested = false;
  const handleSignal = (signal: string) => {
    stopRequested = true;
    console.log(`\nReceived ${signal}; finishing current checkpoint before exit...`);
  };
  process.on('SIGINT', () => handleSignal('SIGINT'));
  process.on('SIGTERM', () => handleSignal('SIGTERM'));

  const crew = createNightShiftCrew(config);
  const targetEndMs = Date.parse(state.targetEndAt);

  while (!stopRequested) {
    await crew.runCycle(state);

    const reachedCycleLimit = config.maxCycles !== null && state.cycleCount >= config.maxCycles;
    const reachedTimeLimit = Date.now() >= targetEndMs;
    if (reachedCycleLimit || reachedTimeLimit) {
      break;
    }

    await logEvent('Orchestrator', 'SLEEPING_UNTIL_NEXT_CYCLE', {
      intervalSec: config.intervalSec,
      targetEndAt: state.targetEndAt,
    });
    await sleep(config.intervalSec * 1000);
  }

  if (!stopRequested) {
    state.status = 'completed';
    state.currentStep = 'completed';
    await saveShiftState(config.logDir, state);
    const reportPath = await writeMorningReport(config.logDir, state);
    await logEvent('Orchestrator', 'SHIFT_COMPLETED', {
      cycles: state.cycleCount,
      resumedCount: state.resumedCount,
      reportPath,
    });
  }
}

main().catch((err) => {
  console.error('Night Shift fatal error:', err);
  process.exit(1);
});
