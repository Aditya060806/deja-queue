import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CampaignContext, INVESTIGABLE_SCENARIOS } from '../src/workflows/campaign-tools.js';
import { createShiftPlan, nextWork, runShift, readShiftPlan, ShiftPlan } from '../src/workflows/shift.js';
import { unfinishedBatch } from '../src/workflows/campaign-runner.js';
import { scriptedCrew } from './fixtures/scripted-crew.js';

// Supervisor-written tests of the shift schedule on hand-made run folders: no model, no git checkout.

function makeCtx(): { ctx: CampaignContext; root: string } {
  const runId = `shtest-${crypto.randomBytes(4).toString('hex')}`;
  const root = path.resolve('.private', runId);
  const ctx: CampaignContext = { repoRoot: process.cwd(), runId, baseRevision: 'a'.repeat(40), runDir: path.join(root, 'run'), publicDir: path.join(root, 'public') };
  fs.mkdirSync(ctx.runDir, { recursive: true });
  return { ctx, root };
}

function writeCase(ctx: CampaignContext, caseId: string, files: Record<string, unknown>) {
  const dir = path.join(ctx.runDir, 'cases', caseId);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), JSON.stringify(data), 'utf8');
}

function allExperiments(ctx: CampaignContext, status = 'NO_FAILURE_OBSERVED') {
  for (const id of INVESTIGABLE_SCENARIOS) writeCase(ctx, `${id}-s1`, { 'experiment.json': { caseId: `${id}-s1`, status } });
}

function fakeClock(startMs: number) {
  let now = startMs;
  const sleeps: number[] = [];
  return { clock: { now: () => now, sleep: async (ms: number) => { sleeps.push(ms); now += ms; } }, sleeps, advance: (ms: number) => { now += ms; } };
}

function events(ctx: CampaignContext): any[] {
  const file = path.join(ctx.runDir, 'events.jsonl');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
}

test('a shift plan has bounds and exists once per run', () => {
  const { ctx, root } = makeCtx();
  try {
    assert.throws(() => createShiftPlan(ctx, { hours: 0, slotMinutes: 20 }), /Hours/);
    assert.throws(() => createShiftPlan(ctx, { hours: 13, slotMinutes: 20 }), /Hours/);
    assert.throws(() => createShiftPlan(ctx, { hours: 7, slotMinutes: 0 }), /Slot minutes/);
    const plan = createShiftPlan(ctx, { hours: 7, slotMinutes: 20 }, Date.parse('2026-12-19T16:30:00Z'));
    assert.strictEqual(plan.endsAt, '2026-12-19T23:30:00.000Z');
    assert.strictEqual(plan.maxRepairAttempts, 2);
    assert.strictEqual(plan.recheckSeeds[0], 2);
    assert.throws(() => createShiftPlan(ctx, { hours: 7, slotMinutes: 20 }), /already has a shift plan/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the next work investigates every scenario, then soaks verified candidates with new seeds', () => {
  const { ctx, root } = makeCtx();
  const saved = process.env.DQ_SONAR_PROJECT_KEY;
  delete process.env.DQ_SONAR_PROJECT_KEY;
  try {
    const plan = createShiftPlan(ctx, { hours: 1, slotMinutes: 10 });
    assert.deepStrictEqual(nextWork(ctx, plan), { kind: 'investigate', seed: 1 });

    allExperiments(ctx);
    assert.deepStrictEqual(nextWork(ctx, plan), { kind: 'idle' });

    writeCase(ctx, 'T03-s1', {
      'experiment.json': { caseId: 'T03-s1', status: 'BUG_CONFIRMED' },
      'repair-a1.json': { status: 'PROPOSED' },
      'verification-a1.json': { verdict: 'AWAITING_ANALYSIS' }
    });
    writeCase(ctx, 'T04-s1', {
      'experiment.json': { caseId: 'T04-s1', status: 'BUG_CONFIRMED' },
      'repair-a1.json': { status: 'PROPOSED' },
      'verification-a1.json': { verdict: 'BLOCKED' }
    });
    assert.deepStrictEqual(nextWork(ctx, plan), { kind: 'recheck', caseId: 'T03-s1', seed: 2 });
    fs.writeFileSync(path.join(ctx.runDir, 'cases', 'T03-s1', 'recheck-s2.json'), '{}');
    assert.deepStrictEqual(nextWork(ctx, plan), { kind: 'recheck', caseId: 'T03-s1', seed: 3 });

    // A blocked first attempt that was revised and verified counts by its latest attempt.
    writeCase(ctx, 'T04-s1', { 'repair-a2.json': { status: 'PROPOSED' }, 'verification-a2.json': { verdict: 'AWAITING_ANALYSIS' } });
    assert.deepStrictEqual(nextWork(ctx, plan), { kind: 'recheck', caseId: 'T04-s1', seed: 2 });
  } finally {
    if (saved !== undefined) process.env.DQ_SONAR_PROJECT_KEY = saved;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('three failed investigations in a row stop new investigations for the rest of the shift', () => {
  const { ctx, root } = makeCtx();
  try {
    const plan = createShiftPlan(ctx, { hours: 1, slotMinutes: 10 });
    plan.slots = [1, 2, 3].map(index => ({ index, kind: 'investigate' as const, status: 'failed' as const, startedAt: '2026-12-19T10:00:00Z' }));
    assert.deepStrictEqual(nextWork(ctx, plan), { kind: 'idle' });
    plan.slots[2].status = 'succeeded';
    assert.deepStrictEqual(nextWork(ctx, plan), { kind: 'investigate', seed: 1 });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('an idle shift waits slot by slot until its planned end and logs every wait', async () => {
  const { ctx, root } = makeCtx();
  const saved = process.env.DQ_SONAR_PROJECT_KEY;
  delete process.env.DQ_SONAR_PROJECT_KEY;
  try {
    const start = Date.parse('2026-12-19T16:30:00Z');
    createShiftPlan(ctx, { hours: 1, slotMinutes: 20 }, start);
    allExperiments(ctx);
    const { clock, sleeps } = fakeClock(start);
    const plan = await runShift(ctx, {}, clock);
    assert.strictEqual(plan.status, 'finished');
    assert.strictEqual(plan.slots.length, 0);
    assert.ok(sleeps.every(ms => ms <= 30_000), 'sleeps are short enough to notice a stop request');
    assert.strictEqual(sleeps.reduce((a, b) => a + b, 0), 3_600_000, 'the shift runs to its planned end');
    const kinds = events(ctx).map(e => e.kind);
    assert.strictEqual(kinds[0], 'shift.started');
    assert.strictEqual(kinds.filter(k => k === 'shift.waiting').length, 3);
    assert.strictEqual(kinds.at(-1), 'shift.finished');
    assert.strictEqual(readShiftPlan(ctx)!.status, 'finished');
    await assert.rejects(runShift(ctx, {}, clock), /already finished/);
  } finally {
    if (saved !== undefined) process.env.DQ_SONAR_PROJECT_KEY = saved;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// An unfinished investigate batch whose saved checkpoint is damaged, so that every resume throws.
function damagedBatch(ctx: CampaignContext, batchId: string): string {
  const dir = path.join(ctx.runDir, 'batches', batchId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'input.json'), JSON.stringify({ kind: 'investigate', input: { runId: ctx.runId, seed: 1, scenarios: [...INVESTIGABLE_SCENARIOS] } }));
  fs.writeFileSync(path.join(dir, 'checkpoint.json'), '{ "workflowRunId": "damaged');
  return dir;
}

test('a batch that fails on every resume is abandoned after its second failed resume, and the shift moves on', async () => {
  const { ctx, root } = makeCtx();
  const saved = process.env.DQ_SONAR_PROJECT_KEY;
  delete process.env.DQ_SONAR_PROJECT_KEY;
  try {
    const start = Date.parse('2026-12-19T16:30:00Z');
    const plan = createShiftPlan(ctx, { hours: 1, slotMinutes: 10 }, start);
    // The controller stopped during the slot that started b01; that slot is not a failed resume.
    plan.slots.push({ index: 1, kind: 'investigate', batchId: 'b01', status: 'running', startedAt: '2026-12-19T16:30:00Z' });
    fs.writeFileSync(path.join(ctx.runDir, 'shift.json'), JSON.stringify(plan));
    allExperiments(ctx);
    const dir = damagedBatch(ctx, 'b01');
    const before = ['input.json', 'checkpoint.json'].map(name => fs.readFileSync(path.join(dir, name), 'utf8'));
    const crew = scriptedCrew('T03');
    const { clock } = fakeClock(start + 60_000);

    const finished = await runShift(ctx, { provider: crew.provider }, clock);

    const resumes = finished.slots.filter(s => s.kind === 'resume');
    assert.strictEqual(resumes.length, 2, 'resumed exactly twice');
    for (const slot of resumes) {
      assert.strictEqual(slot.batchId, 'b01');
      assert.strictEqual(slot.status, 'failed');
      assert.match(slot.note!, /Damaged saved file/);
    }
    assert.strictEqual(finished.slots.length, 3, 'nothing else ran: every scenario already had an experiment');
    assert.strictEqual(finished.status, 'finished');

    const abandoned = events(ctx).filter(e => e.kind === 'batch.abandoned');
    assert.strictEqual(abandoned.length, 1);
    assert.strictEqual(abandoned[0].batchId, 'b01');
    assert.match(abandoned[0].note, /Damaged saved file/);
    const marker = JSON.parse(fs.readFileSync(path.join(dir, 'abandoned.json'), 'utf8'));
    assert.strictEqual(marker.batchId, 'b01');
    assert.match(marker.reason, /Damaged saved file/);
    assert.strictEqual(unfinishedBatch(ctx), null, 'an abandoned batch is no longer unfinished');
    assert.deepStrictEqual(['input.json', 'checkpoint.json'].map(name => fs.readFileSync(path.join(dir, name), 'utf8')), before, 'the batch files are kept as they were');
    assert.deepStrictEqual(crew.calls, [], 'no agent was called for the damaged batch');
  } finally {
    if (saved !== undefined) process.env.DQ_SONAR_PROJECT_KEY = saved;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("failed resumes of one batch never count against another batch", async () => {
  const { ctx, root } = makeCtx();
  const saved = process.env.DQ_SONAR_PROJECT_KEY;
  delete process.env.DQ_SONAR_PROJECT_KEY;
  try {
    const start = Date.parse('2026-12-19T16:30:00Z');
    const plan: ShiftPlan = createShiftPlan(ctx, { hours: 0.5, slotMinutes: 10 }, start);
    plan.slots.push(
      { index: 1, kind: 'resume', batchId: 'b01', status: 'failed', note: 'Damaged saved file: b01', startedAt: '2026-12-19T16:30:00Z' },
      { index: 2, kind: 'resume', batchId: 'b01', status: 'failed', note: 'Damaged saved file: b01', startedAt: '2026-12-19T16:40:00Z' }
    );
    fs.writeFileSync(path.join(ctx.runDir, 'shift.json'), JSON.stringify(plan));
    allExperiments(ctx);
    damagedBatch(ctx, 'b02');
    const { clock } = fakeClock(start + 60_000);

    const finished = await runShift(ctx, { provider: scriptedCrew('T03').provider }, clock);

    const b02 = finished.slots.filter(s => s.batchId === 'b02');
    assert.strictEqual(b02.length, 2, 'b02 gets its own two resumes');
    assert.deepStrictEqual(events(ctx).filter(e => e.kind === 'batch.abandoned').map(e => e.batchId), ['b02']);
  } finally {
    if (saved !== undefined) process.env.DQ_SONAR_PROJECT_KEY = saved;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a stop-shift file ends the shift, and a slot left running by a dead controller is marked', async () => {
  const { ctx, root } = makeCtx();
  try {
    const start = Date.parse('2026-12-19T16:30:00Z');
    const plan = createShiftPlan(ctx, { hours: 2, slotMinutes: 20 }, start);
    plan.slots.push({ index: 1, kind: 'recheck', status: 'running', startedAt: '2026-12-19T16:31:00Z', caseId: 'T03-s1', seed: 2 });
    fs.writeFileSync(path.join(ctx.runDir, 'shift.json'), JSON.stringify(plan));
    allExperiments(ctx);
    fs.writeFileSync(path.join(ctx.runDir, 'stop-shift'), '');
    const { clock } = fakeClock(start + 60_000);
    const finished = await runShift(ctx, {}, clock);
    assert.strictEqual(finished.status, 'finished');
    assert.strictEqual(finished.slots[0].status, 'failed');
    assert.match(finished.slots[0].note!, /controller stopped during this slot/);
    const kinds = events(ctx).map(e => e.kind);
    assert.deepStrictEqual(kinds, ['shift.resumed', 'shift.stop_requested', 'shift.finished']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
