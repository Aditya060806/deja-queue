import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { runAnalysis } from '../src/workflows/analysis.js';
import { CampaignContext } from '../src/workflows/campaign-tools.js';
import { checkChangedPaths } from '../src/repair/paths.js';
import { REQUIRED_CONTROL_IDS } from '../src/verify/verdict.js';
import { CommandResult } from '../src/repair/publish.js';

// Supervisor-written acceptance test for the analysis stage. No network and no git or gh command:
// a fake command runner and a fake SonarQube Cloud answer every call and record it.

const BASE = 'a'.repeat(40);
const REV = 'c'.repeat(40);
const OTHER = 'd'.repeat(40);
const ENV_KEYS = ['DQ_SONAR_PROJECT_KEY', 'DQ_SONAR_HOST', 'DQ_PUBLISH_CANDIDATES', 'SONAR_TOKEN'];

function passingFacts() {
  return {
    pathCheck: checkChangedPaths(['src/worker/child-worker.ts']),
    verificationFilesIntact: true,
    regressionOnOriginal: 'FAIL',
    regressionOnCandidate: 'PASS',
    controls: REQUIRED_CONTROL_IDS.map(id => ({ id, verdict: 'PASS', reasons: [] })),
    suiteExitCode: 0,
    candidateRevision: REV,
    analysis: { status: 'missing' },
    repairStatus: 'PROPOSED',
    evidenceProblems: []
  };
}

function makeCase(ctx: CampaignContext, caseId: string, opts: { verdict?: string; diff?: string } = {}) {
  const dir = path.join(ctx.runDir, 'cases', caseId);
  fs.mkdirSync(dir, { recursive: true });
  const write = (name: string, data: unknown) => fs.writeFileSync(path.join(dir, name), typeof data === 'string' ? data : JSON.stringify(data, null, 2), 'utf8');
  const diff = opts.diff ?? 'diff --git a/src/worker/child-worker.ts b/src/worker/child-worker.ts\n+      idempotencyKey: job.operationId\n';
  write('experiment.json', { caseId, scenario: caseId.slice(0, 3), seed: 1, status: 'BUG_CONFIRMED', title: `${caseId} title` });
  write('candidate-a1.diff', diff);
  write('repair-a1.json', {
    caseId,
    attempt: 1,
    requestId: `${ctx.runId}-${caseId}-a1`,
    status: 'PROPOSED',
    candidateRevision: REV,
    baseRevision: BASE,
    diffSha256: crypto.createHash('sha256').update(diff).digest('hex'),
    changedPaths: ['src/worker/child-worker.ts'],
    pathCheck: checkChangedPaths(['src/worker/child-worker.ts'])
  });
  const verdict = opts.verdict ?? 'AWAITING_ANALYSIS';
  write('verification-a1.json', {
    runId: ctx.runId,
    caseId,
    attempt: 1,
    verdict,
    reasons: verdict === 'AWAITING_ANALYSIS' ? ['analysis is pending or missing'] : ['control T05 failed'],
    nextAction: verdict === 'AWAITING_ANALYSIS' ? `Wait for SonarQube analysis of revision ${REV}.` : 'control T05 failed',
    retry: verdict !== 'AWAITING_ANALYSIS',
    feedback: verdict === 'AWAITING_ANALYSIS' ? [] : ['control T05 failed'],
    facts: passingFacts()
  });
  return dir;
}

// Answers git and gh like a remote with no candidate branch and no pull request, unless told otherwise.
function fakeRunner(opts: { remoteSha?: string; ancestor?: boolean; existingPr?: boolean } = {}) {
  const calls: string[][] = [];
  const ok = (stdout = ''): CommandResult => ({ status: 0, stdout, stderr: '' });
  const run = (command: string, args: string[]): CommandResult => {
    calls.push([command, ...args]);
    const line = [command, ...args].join(' ');
    if (line.startsWith('git fetch')) return ok();
    if (line.startsWith('git merge-base')) return opts.ancestor === false ? { status: 1, stdout: '', stderr: '' } : ok();
    if (line.startsWith('git ls-remote')) return ok(opts.remoteSha ? `${opts.remoteSha}\trefs/heads/${args[2].replace('refs/heads/', '')}\n` : '');
    if (line.startsWith('git push')) return ok();
    if (line.startsWith('gh pr list')) return ok(opts.existingPr ? '[{"number":7,"url":"https://github.com/o/r/pull/7"}]' : '[]');
    if (line.startsWith('gh pr create')) return ok('https://github.com/o/r/pull/7\n');
    return { status: 1, stdout: '', stderr: `unexpected command ${line}` };
  };
  return { run, calls };
}

function fakeSonar(opts: { analyzedRevision?: string | null; gate?: 'OK' | 'ERROR' }) {
  const requests: string[] = [];
  const fetchImpl = (async (input: string) => {
    const url = new URL(input);
    requests.push(url.pathname);
    let body: unknown = {};
    if (url.pathname === '/api/project_pull_requests/list') {
      body = { pullRequests: opts.analyzedRevision === null ? [{ key: '7' }] : [{ key: '7', commit: { sha: opts.analyzedRevision ?? REV }, analysisDate: '2026-12-19T10:00:00+0000' }] };
    } else if (url.pathname === '/api/qualitygates/project_status') {
      body = opts.gate === 'ERROR'
        ? { projectStatus: { status: 'ERROR', conditions: [{ status: 'ERROR', metricKey: 'new_reliability_rating', comparator: 'GT', errorThreshold: '1', actualValue: '3' }] } }
        : { projectStatus: { status: 'OK', conditions: [] } };
    } else if (url.pathname === '/api/issues/search') {
      body = opts.gate === 'ERROR'
        ? { issues: [{ rule: 'typescript:S6544', severity: 'MAJOR', component: 'proj:src/worker/child-worker.ts', line: 2, message: 'Promise returned in function argument where a void return was expected.' }] }
        : { issues: [] };
    }
    return { ok: true, status: 200, json: async () => body } as Response;
  }) as typeof fetch;
  return { fetchImpl, requests };
}

function noFlags(calls: string[][]): boolean {
  return calls.every(c => !c.includes('--force') && !c.includes('-f') && !c.some(a => a.startsWith('+')));
}

test('analysis stage publishes a verified candidate and decides on its exact SonarQube result', async (t) => {
  const runId = `atest-${crypto.randomBytes(4).toString('hex')}`;
  const root = path.resolve('.private', runId);
  const ctx: CampaignContext = { repoRoot: process.cwd(), runId, baseRevision: BASE, runDir: path.join(root, 'run'), publicDir: path.join(root, 'public') };
  const savedEnv = Object.fromEntries(ENV_KEYS.map(k => [k, process.env[k]]));
  const setEnv = (values: Record<string, string | undefined>) => {
    for (const k of ENV_KEYS) delete process.env[k];
    for (const [k, v] of Object.entries(values)) if (v !== undefined) process.env[k] = v;
  };
  const fast = { waitMs: 0, pollMs: 1, sleep: async () => {} };

  try {
    await t.test('without a SonarQube project the case awaits analysis and nothing is published', async () => {
      setEnv({});
      makeCase(ctx, 'T03-s1');
      const runner = fakeRunner();
      const d: any = await runAnalysis(ctx, { caseId: 'T03-s1', attempt: 1 }, { run: runner.run, ...fast });
      assert.strictEqual(d.verdict, 'AWAITING_ANALYSIS');
      assert.strictEqual(d.analysis.status, 'missing');
      assert.match(d.analysis.note, /DQ_SONAR_PROJECT_KEY/);
      assert.strictEqual(runner.calls.length, 0);
      assert.ok(fs.existsSync(path.join(ctx.runDir, 'cases', 'T03-s1', 'decision-a1.json')));
    });

    await t.test('with publishing off nothing is pushed', async () => {
      setEnv({ DQ_SONAR_PROJECT_KEY: 'proj' });
      makeCase(ctx, 'T03-s2');
      const runner = fakeRunner();
      const d: any = await runAnalysis(ctx, { caseId: 'T03-s2', attempt: 1 }, { run: runner.run, ...fast });
      assert.strictEqual(d.verdict, 'AWAITING_ANALYSIS');
      assert.match(d.analysis.note, /DQ_PUBLISH_CANDIDATES/);
      assert.strictEqual(runner.calls.length, 0);
    });

    await t.test('a passing gate on the exact revision makes the case ready for review', async () => {
      setEnv({ DQ_SONAR_PROJECT_KEY: 'proj', DQ_PUBLISH_CANDIDATES: '1' });
      const dir = makeCase(ctx, 'T03-s3');
      const runner = fakeRunner();
      const sonar = fakeSonar({ gate: 'OK' });
      const d: any = await runAnalysis(ctx, { caseId: 'T03-s3', attempt: 1 }, { run: runner.run, fetchImpl: sonar.fetchImpl, ...fast });
      assert.strictEqual(d.verdict, 'READY_FOR_REVIEW', JSON.stringify(d.reasons));
      assert.strictEqual(d.analysis.status, 'passed');
      assert.strictEqual(d.analysis.analyzedRevision, REV);
      assert.strictEqual(d.retry, false);
      const pub = JSON.parse(fs.readFileSync(path.join(dir, 'publish-a1.json'), 'utf8'));
      assert.strictEqual(pub.branch, `candidate/${runId}-T03-s3-a1`);
      assert.strictEqual(pub.prNumber, 7);
      assert.strictEqual(pub.revision, REV);
      assert.ok(runner.calls.some(c => c.join(' ') === `git push origin ${REV}:refs/heads/candidate/${runId}-T03-s3-a1`), JSON.stringify(runner.calls));
      assert.ok(runner.calls.some(c => c[0] === 'gh' && c[1] === 'pr' && c[2] === 'create' && c.includes('--draft')));
      const list = runner.calls.find(c => c[0] === 'gh' && c[2] === 'list')!;
      assert.strictEqual(list[list.indexOf('--json') + 1], 'number,url');
      assert.ok(noFlags(runner.calls));
      assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'analysis-a1.json'), 'utf8')).status, 'passed');

      // A finished analysis is returned as saved, without any call.
      const again: any = await runAnalysis(ctx, { caseId: 'T03-s3', attempt: 1 }, { run: fakeRunner().run, fetchImpl: fakeSonar({}).fetchImpl, ...fast });
      assert.deepStrictEqual(again, d);
    });

    await t.test('a failing gate blocks the case and hands the SonarQube findings back for one revision', async () => {
      setEnv({ DQ_SONAR_PROJECT_KEY: 'proj', DQ_PUBLISH_CANDIDATES: '1' });
      makeCase(ctx, 'T04-s1');
      const d: any = await runAnalysis(ctx, { caseId: 'T04-s1', attempt: 1 }, { run: fakeRunner().run, fetchImpl: fakeSonar({ gate: 'ERROR' }).fetchImpl, ...fast });
      assert.strictEqual(d.verdict, 'BLOCKED');
      assert.strictEqual(d.analysis.status, 'failed');
      assert.strictEqual(d.retry, true);
      assert.ok(d.feedback.includes('SonarQube: new_reliability_rating is 3, fails when GT 1'), JSON.stringify(d.feedback));
      assert.ok(d.feedback.some((f: string) => f.startsWith('SonarQube: typescript:S6544 MAJOR src/worker/child-worker.ts line 2')), JSON.stringify(d.feedback));
    });

    await t.test('a remote branch at another revision is never overwritten', async () => {
      setEnv({ DQ_SONAR_PROJECT_KEY: 'proj', DQ_PUBLISH_CANDIDATES: '1' });
      makeCase(ctx, 'T06-s1');
      const runner = fakeRunner({ remoteSha: OTHER });
      const d: any = await runAnalysis(ctx, { caseId: 'T06-s1', attempt: 1 }, { run: runner.run, fetchImpl: fakeSonar({}).fetchImpl, ...fast });
      assert.strictEqual(d.verdict, 'AWAITING_ANALYSIS');
      assert.strictEqual(d.analysis.status, 'missing');
      assert.match(d.analysis.note, /already exists at another revision/);
      assert.ok(!runner.calls.some(c => c[1] === 'push'));
      assert.ok(noFlags(runner.calls));
    });

    await t.test('a branch already pushed at the same revision is reused after a restart', async () => {
      setEnv({ DQ_SONAR_PROJECT_KEY: 'proj', DQ_PUBLISH_CANDIDATES: '1' });
      makeCase(ctx, 'T06-s2');
      const runner = fakeRunner({ remoteSha: REV, existingPr: true });
      const d: any = await runAnalysis(ctx, { caseId: 'T06-s2', attempt: 1 }, { run: runner.run, fetchImpl: fakeSonar({ gate: 'OK' }).fetchImpl, ...fast });
      assert.strictEqual(d.verdict, 'READY_FOR_REVIEW');
      assert.ok(!runner.calls.some(c => c[1] === 'push'));
      assert.ok(!runner.calls.some(c => c[2] === 'create'));
      assert.strictEqual(d.publish.prNumber, 7);
    });

    await t.test('a base revision that is not on origin/main is not published', async () => {
      setEnv({ DQ_SONAR_PROJECT_KEY: 'proj', DQ_PUBLISH_CANDIDATES: '1' });
      makeCase(ctx, 'T06-s3');
      const runner = fakeRunner({ ancestor: false });
      const d: any = await runAnalysis(ctx, { caseId: 'T06-s3', attempt: 1 }, { run: runner.run, fetchImpl: fakeSonar({}).fetchImpl, ...fast });
      assert.match(d.analysis.note, /not on origin\/main/);
      assert.ok(!runner.calls.some(c => c[1] === 'push'));
    });

    await t.test('a diff that looks like it holds a key is never published', async () => {
      setEnv({ DQ_SONAR_PROJECT_KEY: 'proj', DQ_PUBLISH_CANDIDATES: '1' });
      makeCase(ctx, 'T07-s1', { diff: `+const key = "AIza${'x'.repeat(35)}";\n` });
      const runner = fakeRunner();
      const d: any = await runAnalysis(ctx, { caseId: 'T07-s1', attempt: 1 }, { run: runner.run, fetchImpl: fakeSonar({}).fetchImpl, ...fast });
      assert.strictEqual(d.analysis.status, 'missing');
      assert.match(d.analysis.note, /secret pattern/);
      assert.strictEqual(runner.calls.length, 0);
    });

    // Supervisor-written: Google also issues keys that start with "AQ.", and this project's own
    // Gemini key has that form.
    await t.test('a diff with a key in Google\'s newer format is never published', async () => {
      setEnv({ DQ_SONAR_PROJECT_KEY: 'proj', DQ_PUBLISH_CANDIDATES: '1' });
      makeCase(ctx, 'T02-s9', { diff: `+const key = "AQ.${'Ab3_-'.repeat(10)}";\n` });
      const runner = fakeRunner();
      const d: any = await runAnalysis(ctx, { caseId: 'T02-s9', attempt: 1 }, { run: runner.run, fetchImpl: fakeSonar({}).fetchImpl, ...fast });
      assert.strictEqual(d.analysis.status, 'missing');
      assert.match(d.analysis.note, /secret pattern/);
      assert.strictEqual(runner.calls.length, 0);
    });

    await t.test('a pull request that is not analysed before the deadline stays pending', async () => {
      setEnv({ DQ_SONAR_PROJECT_KEY: 'proj', DQ_PUBLISH_CANDIDATES: '1' });
      makeCase(ctx, 'T07-s2');
      const sonar = fakeSonar({ analyzedRevision: null });
      const d: any = await runAnalysis(ctx, { caseId: 'T07-s2', attempt: 1 }, { run: fakeRunner().run, fetchImpl: sonar.fetchImpl, ...fast });
      assert.strictEqual(d.verdict, 'AWAITING_ANALYSIS');
      assert.strictEqual(d.analysis.status, 'pending');
      assert.ok(sonar.requests.includes('/api/project_pull_requests/list'));

      // The next call polls again and picks up the finished analysis.
      const later: any = await runAnalysis(ctx, { caseId: 'T07-s2', attempt: 1 }, { run: fakeRunner({ remoteSha: REV, existingPr: true }).run, fetchImpl: fakeSonar({ gate: 'OK' }).fetchImpl, ...fast });
      assert.strictEqual(later.verdict, 'READY_FOR_REVIEW');
    });

    await t.test('a blocked verification is copied without publishing or reading SonarQube', async () => {
      setEnv({ DQ_SONAR_PROJECT_KEY: 'proj', DQ_PUBLISH_CANDIDATES: '1' });
      makeCase(ctx, 'T02-s1', { verdict: 'BLOCKED' });
      const runner = fakeRunner();
      const sonar = fakeSonar({ gate: 'OK' });
      const d: any = await runAnalysis(ctx, { caseId: 'T02-s1', attempt: 1 }, { run: runner.run, fetchImpl: sonar.fetchImpl, ...fast });
      assert.strictEqual(d.verdict, 'BLOCKED');
      assert.strictEqual(d.retry, true);
      assert.deepStrictEqual(d.feedback, ['control T05 failed']);
      assert.strictEqual(runner.calls.length, 0);
      assert.strictEqual(sonar.requests.length, 0);
    });

    await t.test('ids and attempts are validated first', async () => {
      await assert.rejects(runAnalysis(ctx, { caseId: '../x', attempt: 1 }), /Invalid caseId/);
      await assert.rejects(runAnalysis(ctx, { caseId: 'T03-s1', attempt: 3 }), /Invalid attempt/);
    });
  } finally {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});
