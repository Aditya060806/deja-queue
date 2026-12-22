import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCatalog, writeWorkers, LabCatalog, LabWorkerFiles } from '../src/lab/catalog.js';
import { parseLabRequest, runLab, LabInputError, LabTimeoutError, LabResult, LabRun } from '../src/lab/engine.js';
import { buildScenario, ScenarioId } from '../src/experiments/scenarios.js';

// Supervisor-written acceptance tests for the public lab's engine. Every result comes from a fresh
// run of the existing harness (runScenario in src/experiments/scenarios.ts): one child process per
// delivery and a new receiver ledger per run. Nothing here may use a model, a key or the network.

const ROOT = process.cwd();
const DRILL = 'drill-t03-20261221/T03-s1/a1';        // verified, PR #15
const RETRY_ONLY = 'night-20261219/T04-s1/a1';      // rejected: a key only on retries
const FLAG = 'night-20261219/T02-s1/a1';            // rejected: a committed flag in memory

let catalog: LabCatalog;
let workers: LabWorkerFiles;
let workerDir: string;
let tmpRoot: string;
test.before(() => {
  catalog = loadCatalog(ROOT);
  workerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-lab-engine-workers-'));
  workers = writeWorkers(catalog, workerDir);
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-lab-engine-runs-'));
});
test.after(() => {
  fs.rmSync(workerDir, { recursive: true, force: true });
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});
// The deployed lab gives a run 20 seconds. These tests check results, not speed: on a slow Windows
// runner one verification took 20.4 s, so they allow two minutes. The deadline test sets its own.
const TEST_DEADLINE_MS = 120_000;
const ctx = (extra: Record<string, unknown> = {}) => ({ catalog, workers, tmpRoot, deadlineMs: TEST_DEADLINE_MS, ...extra });
const run = (body: unknown) => runLab(parseLabRequest(body, catalog), ctx());
const byKey = (r: LabResult, key: string): LabRun => {
  const found = r.runs.find(x => x.key === key);
  assert.ok(found, `a run ${key} in ${r.runs.map(x => x.key).join(', ')}`);
  return found;
};
const ids = (r: LabRun) => r.observation.invoices.map(i => i.id);

function inputError(body: unknown, code: string, status: number) {
  assert.throws(() => parseLabRequest(body, catalog), (err: unknown) => {
    assert.ok(err instanceof LabInputError, `${JSON.stringify(body)} gives a LabInputError`);
    assert.strictEqual(err.code, code, JSON.stringify(body));
    assert.strictEqual(err.status, status);
    assert.ok(err.message.length > 0);
    return true;
  });
}

test('a request names an action, a supported scenario, a bounded seed and, to test a repair, a published candidate', () => {
  assert.deepStrictEqual(parseLabRequest({ action: 'experiment' }, catalog), { action: 'experiment', scenario: 'T03', seed: 1, candidate: null });
  assert.deepStrictEqual(parseLabRequest({ action: 'repair' }, catalog), { action: 'repair', scenario: 'T03', seed: 1, candidate: catalog.defaultCandidate });
  assert.deepStrictEqual(parseLabRequest({ action: 'verify', candidate: RETRY_ONLY, seed: 999 }, catalog), { action: 'verify', scenario: 'T04', seed: 999, candidate: RETRY_ONLY });
  assert.deepStrictEqual(parseLabRequest({ action: 'repair', scenario: 'T06', seed: 42, candidate: DRILL }, catalog), { action: 'repair', scenario: 'T06', seed: 42, candidate: DRILL });
  assert.deepStrictEqual(parseLabRequest({ action: 'verify', scenario: 'T06', candidate: DRILL }, catalog), { action: 'verify', scenario: 'T03', seed: 1, candidate: DRILL }, 'verification always uses the candidate\'s own frozen case');
  inputError(null, 'invalid_body', 400);
  inputError([], 'invalid_body', 400);
  inputError('experiment', 'invalid_body', 400);
  inputError({ action: 'experiment', patch: 'diff --git' }, 'unknown_field', 400);
  inputError({ action: 'run' }, 'invalid_action', 400);
  inputError({}, 'invalid_action', 400);
  for (const scenario of ['T08', 't03', 'T3', '', 3, null]) inputError({ action: 'experiment', scenario }, 'invalid_scenario', 400);
  for (const seed of [0, 1000, -1, 1.5, '7', null, Number.NaN, Number.POSITIVE_INFINITY]) inputError({ action: 'experiment', seed }, 'invalid_seed', 400);
  inputError({ action: 'repair', candidate: 'night-20261219/T04-s1/a9' }, 'unknown_candidate', 404);
  inputError({ action: 'repair', candidate: '../../etc/passwd' }, 'unknown_candidate', 404);
  inputError({ action: 'verify', candidate: 42 }, 'unknown_candidate', 404);
  inputError({ action: 'experiment', candidate: DRILL }, 'candidate_not_used', 400);
});

test('every scenario on the original worker gives the documented result, from a fresh run', async () => {
  const expected: Record<string, { verdict: string; invoices: number; outcomes: string[] }> = {
    T01: { verdict: 'PASS', invoices: 1, outcomes: ['completed'] },
    T02: { verdict: 'FAIL', invoices: 2, outcomes: ['completed', 'completed'] },
    T03: { verdict: 'FAIL', invoices: 2, outcomes: ['crashed_post_commit', 'completed'] },
    T04: { verdict: 'FAIL', invoices: 2, outcomes: ['crashed_lost_reply', 'completed'] },
    T05: { verdict: 'PASS', invoices: 1, outcomes: ['crashed_pre_write', 'completed'] },
    T06: { verdict: 'FAIL', invoices: 3, outcomes: ['completed', 'completed', 'completed'] },
    T07: { verdict: 'FAIL', invoices: 2, outcomes: ['completed', 'completed'] }
  };
  for (const [scenario, want] of Object.entries(expected)) {
    const r = await run({ action: 'experiment', scenario, seed: 3 });
    assert.strictEqual(r.runs.length, 1);
    const o = byKey(r, 'original');
    assert.strictEqual(o.worker, 'original');
    assert.strictEqual(o.workerBlob, catalog.original.blob);
    assert.strictEqual(o.scenario, scenario);
    assert.strictEqual(o.seed, 3);
    assert.strictEqual(o.observation.verdict, want.verdict, scenario);
    assert.strictEqual(o.observation.invoices.length, want.invoices, scenario);
    assert.deepStrictEqual(o.observation.deliveries.map(d => d.outcome), want.outcomes, scenario);
    assert.ok(o.observation.deliveries.every(d => d.deliveryId.endsWith('-3')), 'the seed names every delivery');
    assert.deepStrictEqual(o.deliveries, buildScenario(scenario as ScenarioId, 3).deliveries, 'the scenario as the harness defines it');
    assert.deepStrictEqual(r.summary, { kind: 'experiment', verdict: want.verdict, invoices: want.invoices, expectedInvoices: buildScenario(scenario as ScenarioId, 3).expected.invoices.length, reasons: o.observation.reasons });
    assert.strictEqual(r.engine.childProcesses, o.deliveries.length, 'one child process per delivery');
  }
});

test('T03 on the original worker leaves two invoices for one order; the verified repair leaves one', async () => {
  const r = await run({ action: 'repair', scenario: 'T03', seed: 1, candidate: DRILL });
  assert.strictEqual(r.schema, 'deja-queue/lab-result@1');
  assert.match(r.executionId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.strictEqual(r.action, 'repair');
  assert.strictEqual(r.candidate, DRILL);
  const original = byKey(r, 'original');
  const candidate = byKey(r, 'candidate');
  assert.deepStrictEqual(ids(original), ['inv_dlv-T03-1-1', 'inv_dlv-T03-2-1']);
  assert.deepStrictEqual(ids(candidate), ['inv_dlv-T03-1-1']);
  assert.deepStrictEqual(original.observation.requests.map(q => [q.idempotencyKey, q.status]), [[null, 'created'], [null, 'created']]);
  assert.deepStrictEqual(candidate.observation.requests.map(q => [q.idempotencyKey, q.status]), [['op-A-1', 'created'], ['op-A-1', 'replayed']]);
  assert.deepStrictEqual(original.observation.triggerEvents, ['trigger_post_commit']);
  assert.strictEqual(candidate.worker, 'candidate');
  assert.strictEqual(candidate.workerBlob, '5277ff2b0ae7d0aa2d5a5eecd8cd002fc9b622a8');
  assert.deepStrictEqual(r.summary, { kind: 'repair', original: { verdict: 'FAIL', invoices: 2 }, candidate: { verdict: 'PASS', invoices: 1 }, expectedInvoices: 1, fixed: true });
  assert.strictEqual(r.engine.childProcesses, 4);
  assert.strictEqual(r.engine.node, process.version);
  assert.match(r.engine.harness, /runScenario/);
  assert.ok(Date.parse(r.finishedAt) >= Date.parse(r.startedAt));
  assert.ok(r.durationMs >= 0 && r.durationMs < 60000);
  for (const x of r.runs) assert.ok(x.durationMs >= 0);
});

test('a rejected repair is run exactly as it was proposed, and fails the same way again', async () => {
  const r = await run({ action: 'repair', scenario: 'T04', seed: 2, candidate: RETRY_ONLY });
  const candidate = byKey(r, 'candidate');
  assert.strictEqual(candidate.observation.verdict, 'FAIL');
  assert.deepStrictEqual(candidate.observation.requests.map(q => [q.idempotencyKey, q.status]), [[null, 'created'], ['idem_op-A-2', 'created']], 'no key on the first delivery');
  assert.deepStrictEqual(r.summary, { kind: 'repair', original: { verdict: 'FAIL', invoices: 2 }, candidate: { verdict: 'FAIL', invoices: 2 }, expectedInvoices: 1, fixed: false });
});

test('verification replays the frozen case and the seven controls on both workers, and matches the record', async () => {
  const r = await run({ action: 'verify', candidate: DRILL, seed: 5 });
  assert.strictEqual(r.scenario, 'T03');
  const keys = r.runs.map(x => x.key);
  const controls = ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07'];
  assert.deepStrictEqual(keys, ['regression:original', 'regression:candidate', ...controls.flatMap(id => [`control:${id}:original`, `control:${id}:candidate`])]);
  const frozen = catalog.candidates.find(c => c.id === DRILL)!.frozenCase;
  assert.deepStrictEqual(byKey(r, 'regression:candidate').deliveries, frozen.deliveries, 'the frozen case, not a new one');
  assert.strictEqual(byKey(r, 'regression:candidate').seed, frozen.seed);
  assert.ok(byKey(r, 'control:T06:candidate').deliveries.every(d => d.deliveryId.endsWith('-5')), 'controls use the chosen seed');
  assert.strictEqual(r.summary.kind, 'verify');
  if (r.summary.kind !== 'verify') return;
  assert.strictEqual(r.summary.verdict, 'PASS');
  assert.deepStrictEqual(r.summary.reasons, []);
  assert.deepStrictEqual(r.summary.regression, { original: 'FAIL', candidate: 'PASS' });
  assert.strictEqual(r.summary.controlSeed, 5);
  assert.deepStrictEqual(r.summary.controls.map(c => `${c.id}:${c.original}:${c.candidate}`), ['T01:PASS:PASS', 'T02:FAIL:PASS', 'T03:FAIL:PASS', 'T04:FAIL:PASS', 'T05:PASS:PASS', 'T06:FAIL:PASS', 'T07:FAIL:PASS']);
  assert.ok(r.summary.controls.every(c => Array.isArray(c.candidateReasons) && c.candidateReasons.length === 0));
  assert.strictEqual(r.summary.matchesRecord, true);
  assert.strictEqual(r.engine.childProcesses, 32, 'two deliveries twice for the frozen case and 14 deliveries twice for the controls');
  assert.strictEqual(byKey(r, 'control:T07:candidate').observation.deliveries[1].outcome, 'conflict', 'the changed amount is refused');
});

test('verification of a rejected candidate fails for the reasons the verifier recorded', async () => {
  const r = await run({ action: 'verify', candidate: FLAG, seed: 8 });
  if (r.summary.kind !== 'verify') return assert.fail('a verify summary');
  assert.strictEqual(r.summary.verdict, 'FAIL');
  for (const reason of ['regression on candidate failed', 'control T02 failed', 'control T03 failed', 'control T04 failed', 'control T06 failed', 'control T07 failed']) {
    assert.ok(r.summary.reasons.includes(reason), `${reason} in ${r.summary.reasons.join('; ')}`);
  }
  assert.ok(!r.summary.reasons.includes('control T01 failed'));
  assert.strictEqual(r.summary.matchesRecord, true);
  const t02 = r.summary.controls.find(c => c.id === 'T02')!;
  assert.ok(t02.candidateReasons.some(x => /expected 1 invoice/.test(x)), t02.candidateReasons.join('; '));
});

test('concurrent runs never share a ledger, and nothing is left behind', async () => {
  const [a, b] = await Promise.all([
    run({ action: 'experiment', scenario: 'T03', seed: 11 }),
    run({ action: 'repair', scenario: 'T03', seed: 12, candidate: DRILL })
  ]);
  assert.notStrictEqual(a.executionId, b.executionId);
  assert.deepStrictEqual(ids(byKey(a, 'original')), ['inv_dlv-T03-1-11', 'inv_dlv-T03-2-11']);
  assert.deepStrictEqual(ids(byKey(b, 'original')), ['inv_dlv-T03-1-12', 'inv_dlv-T03-2-12']);
  assert.deepStrictEqual(ids(byKey(b, 'candidate')), ['inv_dlv-T03-1-12']);
  assert.deepStrictEqual(fs.readdirSync(tmpRoot), [], 'each execution removes its own folder');
});

test('a result names files by blob id, never by a local path, and holds no secret', async () => {
  const before = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'dq-test-value-that-must-not-appear';
  try {
    const r = await run({ action: 'repair', scenario: 'T02', seed: 9, candidate: DRILL });
    const text = JSON.stringify(r);
    assert.ok(!text.includes('dq-test-value-that-must-not-appear'), 'no key');
    assert.ok(!text.includes(os.tmpdir()) && !text.includes(os.homedir()) && !text.includes(ROOT), 'no local path');
    assert.doesNotMatch(text, /[A-Za-z]:\\\\|\/home\/|\/Users\/|\/tmp\//);
    for (const x of r.runs) assert.strictEqual(x.observation.workerPath, `workers/${x.workerBlob}.ts`);
  } finally {
    if (before === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = before;
  }
});

test('a run that passes its deadline is reported as a timeout, and still cleans up', async () => {
  await assert.rejects(runLab(parseLabRequest({ action: 'verify', candidate: DRILL }, catalog), ctx({ deadlineMs: 1 })), (err: unknown) => {
    assert.ok(err instanceof LabTimeoutError);
    assert.strictEqual(err.code, 'timeout');
    assert.strictEqual(err.status, 504);
    return true;
  });
  const until = Date.now() + TEST_DEADLINE_MS;
  while (fs.readdirSync(tmpRoot).length > 0 && Date.now() < until) await new Promise(r => setTimeout(r, 200));
  assert.deepStrictEqual(fs.readdirSync(tmpRoot), [], 'the folder goes once the runs it started have stopped');
});

test('the lab code reads no key and starts no process of its own', () => {
  for (const file of fs.readdirSync(path.join(ROOT, 'src/lab')).filter(f => f.endsWith('.ts'))) {
    const text = fs.readFileSync(path.join(ROOT, 'src/lab', file), 'utf8');
    assert.doesNotMatch(text, /GEMINI|TIRION|SONAR_TOKEN|GH_TOKEN|GITHUB_TOKEN/, `${file} names no credential`);
    assert.doesNotMatch(text, /from ['"]node:child_process['"]|require\(['"](node:)?child_process['"]\)/, `${file} leaves processes to the harness`);
    assert.doesNotMatch(text, /\beval\(|new Function\(/, `${file} evaluates no code`);
  }
});
