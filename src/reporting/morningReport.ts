import { promises as fs } from 'node:fs';
import path from 'node:path';
import { type ShiftState } from '../checkpoint/state.js';

export function buildMorningReportMarkdown(state: ShiftState): string {
  const fixed = state.tasks.filter((t) => t.status === 'fixed');
  const needsHuman = state.tasks.filter((t) => t.status === 'needs_human');
  const pending = state.tasks.filter((t) => t.status === 'pending' || t.status === 'in_progress');

  const lines: string[] = [
    '# Night Shift — Morning Report',
    '',
    `> **Run ID:** \`${state.runId}\`  `,
    `> **Shift Window:** ${state.startedAt} → ${state.lastHeartbeatAt}  `,
    `> **Status:** \`${state.status}\` | **Cycles Completed:** ${state.cycleCount} | **Crash Recoveries:** ${state.resumedCount}`,
    '',
    '## Good Morning — TL;DR',
    `- **Tasks resolved & verified:** ${fixed.length}`,
    `- **Escalated for human review:** ${needsHuman.length}`,
    `- **Still pending in backlog:** ${pending.length}`,
    `- **Total LLM tokens used:** ${state.totalTokensUsed}`,
  ];

  if (state.latestSonar) {
    const beforeGate = state.initialSonar?.qualityGateStatus ?? 'UNKNOWN';
    const afterGate = state.latestSonar.qualityGateStatus;
    const beforeIssues = state.initialSonar?.openIssues ?? 0;
    const afterIssues = state.latestSonar.openIssues;
    lines.push(
      `- **SonarQube Quality Gate:** ${beforeGate} → **${afterGate}** (open issues: ${beforeIssues} → ${afterIssues}, hotspots: ${state.latestSonar.openHotspots})`,
    );
  }

  lines.push('', '## Crash Recovery & Reliability Log');
  if (state.recoveries.length === 0) {
    lines.push('- Clean run — no mid-shift interruptions recorded.');
  } else {
    for (const r of state.recoveries) {
      const taskText = r.interruptedTaskId ? ` (resumed task \`${r.interruptedTaskId}\`)` : '';
      lines.push(`- **${r.recoveredAt}:** Process restarted and resumed from step \`${r.resumedFromStep}\`${taskText}.`);
    }
  }

  lines.push('', '## Completed & Verified Work');
  if (fixed.length === 0) {
    lines.push('- No code remediation tasks were completed in this shift.');
  } else {
    for (const t of fixed) {
      const loc = t.component ? ` (\`${t.component}${t.line ? `:${t.line}` : ''}\`)` : '';
      lines.push(`- **[${t.severity}] ${t.title}**${loc}`);
      if (t.proposedFix) {
        lines.push(`  - *Remediation:* ${t.proposedFix.replace(/\s+/g, ' ').slice(0, 220)}`);
      }
      if (t.verificationNote) {
        lines.push(`  - *Verification:* ${t.verificationNote}`);
      }
    }
  }

  lines.push('', '## Needs You (Honest Escalations)');
  if (needsHuman.length === 0) {
    lines.push('- Nothing blocked — no manual escalations required.');
  } else {
    for (const t of needsHuman) {
      const loc = t.component ? ` (\`${t.component}${t.line ? `:${t.line}` : ''}\`)` : '';
      lines.push(`- **[${t.severity}] ${t.title}**${loc} — *Attempts: ${t.attempts}*`);
      if (t.proposedFix) {
        lines.push(`  - *Suggested next step:* ${t.proposedFix.replace(/\s+/g, ' ').slice(0, 260)}`);
      }
      if (t.verificationNote) {
        lines.push(`  - *Why it stopped:* ${t.verificationNote}`);
      }
    }
  }

  lines.push('');
  return lines.join('\n');
}

export async function writeMorningReport(logDir: string, state: ShiftState): Promise<string> {
  await fs.mkdir(logDir, { recursive: true });
  const reportPath = path.join(logDir, 'MORNING_REPORT.md');
  const markdown = buildMorningReportMarkdown(state);
  await fs.writeFile(reportPath, markdown, 'utf8');
  return reportPath;
}
