import test from 'node:test';
import assert from 'node:assert';
import {
  sonarConfigFromEnv,
  sonarGet,
  readPullRequestAnalysis,
  readBranchAnalysis,
  analysisFromReading,
  SonarConfig
} from '../src/verify/sonar.js';

// A fake SonarQube Cloud: answers from a table keyed by URL pathname and records every request.
function fakeSonar(table: Record<string, unknown | ((url: URL) => unknown)>, status: Record<string, number> = {}) {
  const requests: Array<{ url: URL; headers: Record<string, string> }> = [];
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    requests.push({ url, headers: { ...(init?.headers as Record<string, string>) } });
    const code = status[url.pathname] ?? 200;
    const entry = table[url.pathname];
    const body = typeof entry === 'function' ? (entry as (u: URL) => unknown)(url) : entry;
    return { ok: code >= 200 && code < 300, status: code, json: async () => body } as Response;
  }) as typeof fetch;
  return { fetchImpl, requests };
}

const REV = 'a'.repeat(40);
const cfg: SonarConfig = { host: 'https://sonar.example', projectKey: 'proj' };

const failingGate = {
  projectStatus: {
    status: 'ERROR',
    conditions: [
      { status: 'ERROR', metricKey: 'new_reliability_rating', comparator: 'GT', errorThreshold: '1', actualValue: '3' },
      { status: 'OK', metricKey: 'new_coverage', comparator: 'LT', errorThreshold: '80', actualValue: '90' }
    ]
  }
};
const oneIssue = {
  issues: [{ rule: 'typescript:S1854', severity: 'MAJOR', component: 'proj:src/worker/child-worker.ts', line: 7, message: 'Remove this useless assignment.' }]
};

test('sonarConfigFromEnv reads the key, host and token', () => {
  assert.strictEqual(sonarConfigFromEnv({}), null);
  assert.strictEqual(sonarConfigFromEnv({ DQ_SONAR_PROJECT_KEY: 'a b' }), null);
  assert.throws(() => sonarConfigFromEnv({ DQ_SONAR_PROJECT_KEY: 'p', DQ_SONAR_HOST: 'http://sonar.example' }), /must use https/);
  assert.deepStrictEqual(sonarConfigFromEnv({ DQ_SONAR_PROJECT_KEY: 'p' }), { host: 'https://sonarcloud.io', projectKey: 'p' });
  assert.deepStrictEqual(
    sonarConfigFromEnv({ DQ_SONAR_PROJECT_KEY: 'Org_repo', DQ_SONAR_HOST: 'https://sonar.example//', SONAR_TOKEN: 'tok-123' }),
    { host: 'https://sonar.example', projectKey: 'Org_repo', token: 'tok-123' }
  );
});

test('a pull request missing from the list is not_found after one request', async () => {
  const sonar = fakeSonar({ '/api/project_pull_requests/list': { pullRequests: [{ key: '8', commit: { sha: REV }, analysisDate: '2026-12-19T10:00:00+0000' }] } });
  const reading = await readPullRequestAnalysis(cfg, 7, REV, sonar.fetchImpl);
  assert.strictEqual(reading.state, 'not_found');
  assert.strictEqual(sonar.requests.length, 1);
  assert.strictEqual(sonar.requests[0].url.searchParams.get('project'), 'proj');
  assert.strictEqual(reading.url, 'https://sonar.example/summary/new_code?id=proj&pullRequest=7');
});

test('an analysis of another revision is not_analyzed and maps to pending', async () => {
  const sonar = fakeSonar({ '/api/project_pull_requests/list': { pullRequests: [{ key: '7', commit: { sha: 'b'.repeat(40) }, analysisDate: '2026-12-19T10:00:00+0000' }] } });
  const reading = await readPullRequestAnalysis(cfg, 7, REV, sonar.fetchImpl);
  assert.strictEqual(reading.state, 'not_analyzed');
  assert.strictEqual(reading.analyzedRevision, 'b'.repeat(40));
  assert.strictEqual(sonar.requests.length, 1);
  assert.deepStrictEqual(analysisFromReading(reading), { status: 'pending', url: reading.url, analyzedRevision: 'b'.repeat(40) });
});

test('a pull request without an analysis date is not_analyzed', async () => {
  const sonar = fakeSonar({ '/api/project_pull_requests/list': { pullRequests: [{ key: '7', commit: { sha: REV } }] } });
  assert.strictEqual((await readPullRequestAnalysis(cfg, 7, REV, sonar.fetchImpl)).state, 'not_analyzed');
});

test('a passing gate at the candidate revision maps to passed with the revision and url', async () => {
  const sonar = fakeSonar({
    '/api/project_pull_requests/list': { pullRequests: [{ key: '7', commit: { sha: REV }, analysisDate: '2026-12-19T10:00:00+0000' }] },
    '/api/qualitygates/project_status': { projectStatus: { status: 'OK', conditions: [] } },
    '/api/issues/search': { issues: [] }
  });
  const reading = await readPullRequestAnalysis(cfg, 7, REV, sonar.fetchImpl);
  assert.strictEqual(reading.state, 'analyzed');
  assert.strictEqual(reading.gate, 'OK');
  assert.deepStrictEqual(analysisFromReading(reading), { status: 'passed', url: reading.url, analyzedRevision: REV });
  const gateCall = sonar.requests.find(r => r.url.pathname === '/api/qualitygates/project_status')!;
  assert.strictEqual(gateCall.url.searchParams.get('pullRequest'), '7');
  assert.strictEqual(gateCall.url.searchParams.get('projectKey'), 'proj');
});

test('a failing gate lists the failed condition and the open issue', async () => {
  const sonar = fakeSonar({
    '/api/project_pull_requests/list': { pullRequests: [{ key: '7', commit: { sha: REV }, analysisDate: '2026-12-19T10:00:00+0000' }] },
    '/api/qualitygates/project_status': failingGate,
    '/api/issues/search': oneIssue
  });
  const reading = await readPullRequestAnalysis(cfg, 7, REV, sonar.fetchImpl);
  assert.deepStrictEqual(reading.failedConditions, ['new_reliability_rating is 3, fails when GT 1']);
  assert.deepStrictEqual(reading.issues, ['typescript:S1854 MAJOR src/worker/child-worker.ts line 7: Remove this useless assignment.']);
  assert.strictEqual(analysisFromReading(reading).status, 'failed');
  const issueCall = sonar.requests.find(r => r.url.pathname === '/api/issues/search')!;
  assert.strictEqual(issueCall.url.searchParams.get('resolved'), 'false');
  assert.strictEqual(issueCall.url.searchParams.get('pullRequest'), '7');
});

test('a branch reading uses the branch list and the branch scope', async () => {
  const sonar = fakeSonar({
    '/api/project_branches/list': { branches: [{ name: 'main', isMain: true, commit: { sha: REV }, analysisDate: '2026-12-19T10:00:00+0000' }] },
    '/api/qualitygates/project_status': { projectStatus: { status: 'OK', conditions: [] } },
    '/api/issues/search': { issues: [] }
  });
  const reading = await readBranchAnalysis(cfg, 'main', sonar.fetchImpl);
  assert.strictEqual(reading.state, 'analyzed');
  assert.strictEqual(reading.analyzedRevision, REV);
  assert.strictEqual(reading.url, 'https://sonar.example/summary/overall?id=proj&branch=main');
  assert.ok(sonar.requests.filter(r => r.url.pathname !== '/api/project_branches/list').every(r => r.url.searchParams.get('branch') === 'main'));
  assert.strictEqual((await readBranchAnalysis(cfg, 'other', sonar.fetchImpl)).state, 'not_found');
});

test('an HTTP error names the path and status', async () => {
  const sonar = fakeSonar({}, { '/api/project_pull_requests/list': 500 });
  await assert.rejects(readPullRequestAnalysis(cfg, 7, REV, sonar.fetchImpl), /SonarQube request \/api\/project_pull_requests\/list failed: HTTP 500/);
});

test('a token is sent only as a Bearer header and never returned or thrown', async () => {
  const token = 'token-that-must-stay-secret';
  const withToken: SonarConfig = { ...cfg, token };
  const sonar = fakeSonar({
    '/api/project_pull_requests/list': { pullRequests: [{ key: '7', commit: { sha: REV }, analysisDate: '2026-12-19T10:00:00+0000' }] },
    '/api/qualitygates/project_status': failingGate,
    '/api/issues/search': oneIssue
  });
  const reading = await readPullRequestAnalysis(withToken, 7, REV, sonar.fetchImpl);
  assert.ok(sonar.requests.every(r => r.headers.Authorization === `Bearer ${token}`));
  assert.ok(!JSON.stringify(reading).includes(token));
  assert.ok(sonar.requests.every(r => !r.url.toString().includes(token)));

  const failing = fakeSonar({}, { '/api/x': 401 });
  await assert.rejects(sonarGet(withToken, '/api/x', {}, failing.fetchImpl), (err: Error) => !err.message.includes(token));

  const anonymous = fakeSonar({ '/api/x': {} });
  await sonarGet(cfg, '/api/x', {}, anonymous.fetchImpl);
  assert.strictEqual(anonymous.requests[0].headers.Authorization, undefined);
  assert.strictEqual(anonymous.requests[0].headers.Accept, 'application/json');
});
