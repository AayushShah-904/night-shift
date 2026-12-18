import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ActionEpisodeLedger } from '@future-agi/omega-memory';
import { DiskBackedMemoryStore } from '../src/checkpoint/memoryStore.js';
import {
  loadOrCreateShiftState,
  saveShiftState,
  upsertDiscoveredTasks,
} from '../src/checkpoint/state.js';
import { buildMorningReportMarkdown } from '../src/reporting/morningReport.js';
import { stripComponentPrefix } from '../src/tools/sonarqube.js';

test('loadOrCreateShiftState resumes interrupted run from disk (pull-the-plug recovery)', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'night-shift-test-'));
  try {
    const first = await loadOrCreateShiftState(tempDir, 6, false);
    assert.equal(first.resumed, false);

    upsertDiscoveredTasks(first.state, [
      { id: 'task-1', source: 'sonarqube', title: 'Done task', severity: 'MAJOR' },
      { id: 'task-2', source: 'sonarqube', title: 'Interrupted task', severity: 'CRITICAL' },
    ]);
    first.state.tasks[0].status = 'fixed';
    first.state.tasks[1].status = 'in_progress';
    first.state.currentStep = 'fixer:task-2';
    await saveShiftState(tempDir, first.state);

    const second = await loadOrCreateShiftState(tempDir, 6, false);
    assert.equal(second.resumed, true);
    assert.equal(second.state.runId, first.state.runId);
    assert.equal(second.state.resumedCount, 1);
    assert.equal(second.state.recoveries[0]?.interruptedTaskId, 'task-2');
    assert.equal(second.state.tasks[0]?.status, 'fixed');
    assert.equal(second.state.tasks[1]?.status, 'in_progress');
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('DiskBackedMemoryStore + ActionEpisodeLedger persists episodes across restarts', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'night-shift-mem-'));
  const memFile = path.join(tempDir, 'omega-memory.json');
  try {
    const store1 = new DiskBackedMemoryStore(memFile);
    const ledger1 = new ActionEpisodeLedger(store1, { orgId: 'night-shift-org' });
    await ledger1.recordEpisode({
      goal: 'Scan SonarQube issues',
      actions: [{ tool: 'sonarqube_scan', status: 'ok', durationMs: 120 }],
      outcome: 'success',
    });

    const store2 = new DiskBackedMemoryStore(memFile);
    const ledger2 = new ActionEpisodeLedger(store2, { orgId: 'night-shift-org' });
    const episodes = await ledger2.listEpisodes();
    assert.equal(episodes.length, 1);
    assert.equal(episodes[0]?.goal, 'Scan SonarQube issues');
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('buildMorningReportMarkdown formats SonarQube delta, recoveries, and escalations', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'night-shift-report-'));
  try {
    const { state } = await loadOrCreateShiftState(tempDir, 6, false);
    state.initialSonar = {
      capturedAt: state.startedAt,
      qualityGateStatus: 'ERROR',
      openIssues: 3,
      openHotspots: 1,
    };
    state.latestSonar = {
      capturedAt: state.startedAt,
      qualityGateStatus: 'OK',
      openIssues: 0,
      openHotspots: 0,
    };
    state.recoveries.push({
      recoveredAt: '2026-12-18T03:13:00.000Z',
      interruptedTaskId: 'sonar-issue-1',
      resumedFromStep: 'fixer:sonar-issue-1',
    });
    upsertDiscoveredTasks(state, [
      { id: 't1', source: 'repo_audit', title: 'Fix typecheck', severity: 'CRITICAL' },
      { id: 't2', source: 'sonarqube', title: 'Review auth hotspot', severity: 'HIGH' },
    ]);
    state.tasks[0].status = 'fixed';
    state.tasks[1].status = 'needs_human';

    const md = buildMorningReportMarkdown(state);
    assert.match(md, /SonarQube Quality Gate:\*\* ERROR → \*\*OK\*\*/);
    assert.match(md, /resumed task `sonar-issue-1`/);
    assert.match(md, /Fix typecheck/);
    assert.match(md, /Review auth hotspot/);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('stripComponentPrefix removes SonarQube project key prefix cleanly', () => {
  assert.equal(
    stripComponentPrefix('AayushShah-904_night-shift:src/main.ts', 'AayushShah-904_night-shift'),
    'src/main.ts',
  );
  assert.equal(
    stripComponentPrefix('other-project:src/main.ts', 'AayushShah-904_night-shift'),
    'other-project:src/main.ts',
  );
});
