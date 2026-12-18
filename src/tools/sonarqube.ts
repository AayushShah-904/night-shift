import { type NightShiftConfig } from '../config.js';
import { type NightShiftTask, type SonarSnapshot } from '../checkpoint/state.js';

export interface SonarIssue {
  key: string;
  rule: string;
  severity: string;
  component: string;
  line?: number;
  message: string;
  type?: string;
}

export interface SonarHotspot {
  key: string;
  component: string;
  line?: number;
  message: string;
  vulnerabilityProbability?: string;
}

interface SonarIssuesResponse {
  total?: number;
  issues?: SonarIssue[];
}

interface SonarHotspotsResponse {
  paging?: { total?: number };
  hotspots?: SonarHotspot[];
}

interface SonarQualityGateResponse {
  projectStatus?: {
    status?: string;
  };
}

async function sonarGet<T>(config: NightShiftConfig, pathWithQuery: string): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (config.sonarToken) {
    headers.Authorization = `Bearer ${config.sonarToken}`;
  }
  const response = await fetch(`${config.sonarHostUrl}${pathWithQuery}`, { headers });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`SonarQube API error (${response.status}) on ${pathWithQuery}: ${body.slice(0, 200)}`);
  }
  return (await response.json()) as T;
}

export function stripComponentPrefix(component: string, projectKey: string): string {
  const prefix = `${projectKey}:`;
  return component.startsWith(prefix) ? component.slice(prefix.length) : component;
}

/**
 * Fetches open issues, security hotspots, and Quality Gate status from SonarQube Cloud
 * and converts them into prioritized NightShiftTask items.
 */
export async function scanSonarQube(config: NightShiftConfig): Promise<{
  snapshot: SonarSnapshot;
  tasks: Omit<NightShiftTask, 'status' | 'attempts' | 'updatedAt'>[];
}> {
  const key = encodeURIComponent(config.sonarProjectKey);

  const [issuesData, hotspotsData, gateData] = await Promise.all([
    sonarGet<SonarIssuesResponse>(
      config,
      `/api/issues/search?componentKeys=${key}&resolved=false&ps=25`,
    ),
    sonarGet<SonarHotspotsResponse>(
      config,
      `/api/hotspots/search?projectKey=${key}&status=TO_REVIEW&ps=25`,
    ).catch(() => ({ paging: { total: 0 }, hotspots: [] }) as SonarHotspotsResponse),
    sonarGet<SonarQualityGateResponse>(
      config,
      `/api/qualitygates/project_status?projectKey=${key}`,
    ).catch(() => ({ projectStatus: { status: 'UNKNOWN' } }) as SonarQualityGateResponse),
  ]);

  const issues = issuesData.issues ?? [];
  const hotspots = hotspotsData.hotspots ?? [];
  const gateStatus = gateData.projectStatus?.status || 'NONE';

  const tasks: Omit<NightShiftTask, 'status' | 'attempts' | 'updatedAt'>[] = [];

  for (const issue of issues) {
    tasks.push({
      id: `sonar-issue-${issue.key}`,
      source: 'sonarqube',
      title: issue.message,
      severity: issue.severity || 'MAJOR',
      component: stripComponentPrefix(issue.component, config.sonarProjectKey),
      line: issue.line,
      rule: issue.rule,
    });
  }

  for (const hotspot of hotspots) {
    tasks.push({
      id: `sonar-hotspot-${hotspot.key}`,
      source: 'hotspot',
      title: hotspot.message,
      severity: hotspot.vulnerabilityProbability || 'MEDIUM',
      component: stripComponentPrefix(hotspot.component, config.sonarProjectKey),
      line: hotspot.line,
      rule: 'security-hotspot',
    });
  }

  return {
    snapshot: {
      capturedAt: new Date().toISOString(),
      qualityGateStatus: gateStatus,
      openIssues: issuesData.total ?? issues.length,
      openHotspots: hotspotsData.paging?.total ?? hotspots.length,
    },
    tasks,
  };
}
