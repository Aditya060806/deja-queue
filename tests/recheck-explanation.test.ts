import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ModelProviderHttpError } from '@future-agi/omega-core';
import { functionModel } from '@future-agi/omega-core/testing';
import { CampaignContext } from '../src/workflows/campaign-tools.js';
import { runBatch } from '../src/workflows/campaign-runner.js';
import { buildRecheck } from '../src/workflows/recheck.js';
import { recheckNote } from '../src/workflows/shift.js';

// Supervisor-written acceptance tests for fix A, part 2. In shift-20261220 nine recheck slots
// failed after Google refused the key: each recheck had run and saved a held result, and only the
// agent's closing explanation failed. A failed explanation must not change a saved recheck verdict,
// in either direction, and must be recorded where a person reads it.

function makeCtx(): { ctx: CampaignContext; root: string } {
  const runId = `rxtest-${crypto.randomBytes(4).toString('hex')}`;
  const root = path.resolve('.private', runId);
  const ctx: CampaignContext = { repoRoot: process.cwd(), runId, baseRevision: 'a'.repeat(40), runDir: path.join(root, 'run'), publicDir: path.join(root, 'public') };
  fs.mkdirSync(path.join(ctx.runDir, 'cases', 'T02-s1'), { recursive: true });
  return { ctx, root };
}

// A recheck that already ran: run_recheck returns a saved result without starting any worker.
function saveRecheck(ctx: CampaignContext, seed: number, status: 'HELD' | 'REGRESSED') {
  fs.writeFileSync(path.join(ctx.runDir, 'cases', 'T02-s1', `recheck-s${seed}.json`), JSON.stringify({
    runId: ctx.runId, caseId: 'T02-s1', attempt: 1, seed, candidateRevision: 'b'.repeat(40), status, evidenceProblems: [],
    controls: [{ id: 'T02', original: 'FAIL', candidate: status === 'HELD' ? 'PASS' : 'FAIL', candidateReasons: [] }],
    originalFailures: 5, candidateFailures: status === 'HELD' ? 0 : 1
  }));
}

function model(reply: () => string) {
  let calls = 0;
  const provider = functionModel({ id: 'rx-model', respond: () => { calls++; return reply(); } });
  return { provider, calls: () => calls };
}

const notes = (ctx: CampaignContext) => JSON.parse(fs.readFileSync(path.join(ctx.runDir, 'cases', 'T02-s1', 'agent-notes.json'), 'utf8'));
const events = (ctx: CampaignContext) => fs.readFileSync(path.join(ctx.runDir, 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const fast = { maxAttempts: 3, backoffMs: 1, backoffFactor: 1 };

test('the recheck graph routes a failed explanation to a recorded step and ends at the saved result', () => {
  const { ctx, root } = makeCtx();
  try {
    const graph: any = buildRecheck(ctx).workflow.workflow;
    assert.deepStrictEqual(graph.nodes.map((n: any) => n.id), ['input', 'recheck', 'explain', 'record', 'explanation_unavailable', 'recheck_result', 'final']);
    assert.deepStrictEqual(graph.edges.map((e: any) => `${e.source}>${e.target}:${e.kind ?? 'next'}`), [
      'input>recheck:next', 'recheck>explain:next', 'explain>record:next', 'explain>explanation_unavailable:error',
      'record>recheck_result:next', 'explanation_unavailable>recheck_result:next', 'recheck_result>final:next'
    ]);
    const explain = graph.nodes.find((n: any) => n.id === 'explain');
    assert.strictEqual(typeof explain.onError, 'function', 'the explanation step handles its own failure');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a refused key does not fail a held recheck: the batch succeeds, and the missing explanation is recorded', async () => {
  const { ctx, root } = makeCtx();
  try {
    saveRecheck(ctx, 2, 'HELD');
    const m = model(() => { throw new ModelProviderHttpError('Google refused the key (401: UNAUTHENTICATED). Set GEMINI_API_KEY to a valid key.', 401); });
    const result: any = await runBatch(ctx, { batchId: 'b01', kind: 'recheck', input: { caseId: 'T02-s1', seed: 2 }, deps: { provider: m.provider, model: 'rx-model', agentRetry: fast } });
    assert.strictEqual(result.status, 'succeeded');
    assert.strictEqual(result.verdict, 'HELD', 'the saved verdict');
    assert.strictEqual(result.explanation, 'unavailable');
    assert.strictEqual(result.explanationFailure, 'authentication');
    assert.strictEqual(m.calls(), 1, 'a refused key is not retried');
    const note = notes(ctx)['recheck-s2'];
    assert.strictEqual(note.explanation, 'unavailable');
    assert.strictEqual(note.reason, 'authentication');
    assert.match(note.summary, /refused the key/);
    assert.ok(!JSON.stringify(notes(ctx)).includes('GEMINI_API_KEY to a valid key'), 'the provider message itself is not copied');
    const ev = events(ctx);
    assert.ok(ev.some(e => e.kind === 'workflow.step.finished' && e.nodeId === 'explanation_unavailable'), 'the log shows the recorded failure');
    assert.ok(ev.some(e => e.kind === 'batch.finished' && e.status === 'HELD'));
    assert.ok(!ev.some(e => e.kind === 'batch.failed'));
    assert.strictEqual(recheckNote(result), 'recheck HELD; explanation unavailable (authentication)');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a failed explanation cannot make a regressed recheck pass', async () => {
  const { ctx, root } = makeCtx();
  try {
    saveRecheck(ctx, 3, 'REGRESSED');
    const m = model(() => { throw new ModelProviderHttpError('refused', 401); });
    const result: any = await runBatch(ctx, { batchId: 'b01', kind: 'recheck', input: { caseId: 'T02-s1', seed: 3 }, deps: { provider: m.provider, model: 'rx-model', agentRetry: fast } });
    assert.strictEqual(result.verdict, 'REGRESSED');
    assert.strictEqual(recheckNote(result), 'recheck REGRESSED; explanation unavailable (authentication)');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a rate limit and a network failure are retried, then recorded as what they were', async () => {
  for (const [kind, fail] of [
    ['rate_limit', () => new ModelProviderHttpError('Model provider google failed: 429 RESOURCE_EXHAUSTED', 429)],
    ['network', () => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }) })]
  ] as const) {
    const { ctx, root } = makeCtx();
    try {
      saveRecheck(ctx, 4, 'HELD');
      const m = model(() => { throw fail(); });
      const result: any = await runBatch(ctx, { batchId: 'b01', kind: 'recheck', input: { caseId: 'T02-s1', seed: 4 }, deps: { provider: m.provider, model: 'rx-model', agentRetry: fast } });
      assert.strictEqual(m.calls(), 3, `${kind}: every attempt was made`);
      assert.strictEqual(result.status, 'succeeded');
      assert.strictEqual(result.verdict, 'HELD');
      assert.strictEqual(result.explanationFailure, kind);
      assert.strictEqual(notes(ctx)['recheck-s4'].reason, kind);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

test('a recheck that cannot run still fails its batch, and its slot says so', async () => {
  const { ctx, root } = makeCtx();
  try {
    // No saved result and no verified candidate: the deterministic step itself fails.
    const m = model(() => 'never asked');
    const result: any = await runBatch(ctx, { batchId: 'b01', kind: 'recheck', input: { caseId: 'T02-s1', seed: 5 }, deps: { provider: m.provider, model: 'rx-model', agentRetry: fast } });
    assert.strictEqual(result.status, 'failed');
    assert.strictEqual(result.verdict, null);
    assert.strictEqual(m.calls(), 0, 'nothing is explained without a result');
    assert.strictEqual(recheckNote(result), 'recheck unknown');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a working explanation is saved as before, and the failure step does not run', async () => {
  const { ctx, root } = makeCtx();
  try {
    saveRecheck(ctx, 6, 'HELD');
    const m = model(() => 'The candidate held on seed 6: every control passed, and the original failed five.');
    const result: any = await runBatch(ctx, { batchId: 'b01', kind: 'recheck', input: { caseId: 'T02-s1', seed: 6 }, deps: { provider: m.provider, model: 'rx-model', agentRetry: fast } });
    assert.strictEqual(result.status, 'succeeded');
    assert.strictEqual(result.verdict, 'HELD');
    assert.strictEqual(result.explanation, 'recorded');
    assert.strictEqual(result.explanationFailure ?? null, null);
    assert.match(notes(ctx)['recheck-s6'].summary, /held on seed 6/);
    assert.strictEqual(notes(ctx)['recheck-s6'].explanation, undefined);
    assert.ok(!events(ctx).some(e => e.nodeId === 'explanation_unavailable'));
    assert.strictEqual(recheckNote(result), 'recheck HELD');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
