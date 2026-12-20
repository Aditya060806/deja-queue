import { AnalysisResult } from '../verify/verdict.js';

export interface SonarConfig {
  host: string;
  projectKey: string;
  token?: string;
}

export function sonarConfigFromEnv(env: NodeJS.ProcessEnv = process.env): SonarConfig | null {
  const projectKey = env.DQ_SONAR_PROJECT_KEY;
  if (!projectKey || !/^[A-Za-z0-9_.:-]{1,200}$/.test(projectKey)) {
    return null;
  }

  let hostBase = env.DQ_SONAR_HOST || 'https://sonarcloud.io';
  while (hostBase.endsWith('/')) {
    hostBase = hostBase.slice(0, -1);
  }
  const host = hostBase;
  if (!host.startsWith('https://')) {
    throw new Error('DQ_SONAR_HOST must use https');
  }

  return env.SONAR_TOKEN ? { host, projectKey, token: env.SONAR_TOKEN } : { host, projectKey };
}

export async function sonarGet(
  cfg: SonarConfig,
  apiPath: string,
  params: Record<string, string>,
  fetchImpl: typeof fetch = fetch
): Promise<any> {
  const url = new URL(`${cfg.host}${apiPath}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.append(key, value);
  }

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (cfg.token) {
    headers.Authorization = `Bearer ${cfg.token}`;
  }

  const response = await fetchImpl(url.toString(), { headers, signal: AbortSignal.timeout(20000) });
  if (!response.ok) {
    throw new Error(`SonarQube request ${apiPath} failed: HTTP ${response.status}`);
  }
  return await response.json();
}

export type SonarReading = {
  state: 'analyzed' | 'not_analyzed' | 'not_found';
  analyzedRevision: string | null;
  analyzedAt: string | null;
  gate: string | null;
  failedConditions: string[];
  issues: string[];
  url: string;
};

type Scope = { pullRequest: string } | { branch: string };

function emptyReading(state: SonarReading['state'], url: string, analyzedRevision: string | null = null, analyzedAt: string | null = null): SonarReading {
  return { state, analyzedRevision, analyzedAt, gate: null, failedConditions: [], issues: [], url };
}

// Reads the quality gate and the open issues of one analysed branch or pull request.
async function readGateAndIssues(cfg: SonarConfig, scope: Scope, fetchImpl: typeof fetch): Promise<Pick<SonarReading, 'gate' | 'failedConditions' | 'issues'>> {
  const status = await sonarGet(cfg, '/api/qualitygates/project_status', { projectKey: cfg.projectKey, ...scope }, fetchImpl);
  const conditions: any[] = status?.projectStatus?.conditions ?? [];
  const failedConditions = conditions
    .filter(c => c.status === 'ERROR')
    .map(c => `${c.metricKey} is ${c.actualValue}, fails when ${c.comparator} ${c.errorThreshold}`);

  const found = await sonarGet(cfg, '/api/issues/search', { componentKeys: cfg.projectKey, ...scope, resolved: 'false', ps: '50' }, fetchImpl);
  const prefix = `${cfg.projectKey}:`;
  const issues = ((found?.issues ?? []) as any[]).slice(0, 50).map(i => {
    const component = String(i.component ?? '').startsWith(prefix) ? String(i.component).slice(prefix.length) : String(i.component ?? '?');
    return `${i.rule} ${i.severity} ${component} line ${i.line ?? '?'}: ${i.message}`;
  });

  return { gate: status?.projectStatus?.status ?? null, failedConditions, issues };
}

export async function readPullRequestAnalysis(
  cfg: SonarConfig,
  pullRequest: number,
  revision: string,
  fetchImpl: typeof fetch = fetch
): Promise<SonarReading> {
  const url = `${cfg.host}/summary/new_code?id=${encodeURIComponent(cfg.projectKey)}&pullRequest=${pullRequest}`;
  const list = await sonarGet(cfg, '/api/project_pull_requests/list', { project: cfg.projectKey }, fetchImpl);
  const pr = ((list?.pullRequests ?? []) as any[]).find(p => p.key === String(pullRequest));
  if (!pr) return emptyReading('not_found', url);

  const analyzedRevision: string | null = pr.commit?.sha ?? null;
  const analyzedAt: string | null = pr.analysisDate ?? null;
  if (!analyzedAt || analyzedRevision !== revision) return emptyReading('not_analyzed', url, analyzedRevision, analyzedAt);

  return { state: 'analyzed', analyzedRevision, analyzedAt, url, ...(await readGateAndIssues(cfg, { pullRequest: String(pullRequest) }, fetchImpl)) };
}

export async function readBranchAnalysis(
  cfg: SonarConfig,
  branch: string,
  fetchImpl: typeof fetch = fetch
): Promise<SonarReading> {
  const url = `${cfg.host}/summary/overall?id=${encodeURIComponent(cfg.projectKey)}&branch=${encodeURIComponent(branch)}`;
  const list = await sonarGet(cfg, '/api/project_branches/list', { project: cfg.projectKey }, fetchImpl);
  const br = ((list?.branches ?? []) as any[]).find(b => b.name === branch);
  if (!br) return emptyReading('not_found', url);

  const analyzedRevision: string | null = br.commit?.sha ?? null;
  const analyzedAt: string | null = br.analysisDate ?? null;
  if (!analyzedAt) return emptyReading('not_analyzed', url, analyzedRevision, analyzedAt);

  return { state: 'analyzed', analyzedRevision, analyzedAt, url, ...(await readGateAndIssues(cfg, { branch }, fetchImpl)) };
}

export function analysisFromReading(reading: SonarReading): AnalysisResult {
  let status: AnalysisResult['status'] = 'pending';
  if (reading.state === 'analyzed' && reading.gate === 'OK') status = 'passed';
  if (reading.state === 'analyzed' && reading.gate === 'ERROR') status = 'failed';

  const result: AnalysisResult = { status, url: reading.url };
  if (reading.analyzedRevision) {
    result.analyzedRevision = reading.analyzedRevision;
  }
  return result;
}
