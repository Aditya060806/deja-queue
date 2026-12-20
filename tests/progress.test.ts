import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { describeEvent, followEvents, lastSeq, rehearsalEnv } from '../src/cli/progress.js';

// Supervisor-written. A person running the pull-the-plug test needs to see on the console when
// verification starts, and a rehearsal must never publish its canned repair to GitHub.

const ev = (kind: string, extra: Record<string, unknown> = {}) => ({ ts: '2026-12-20T09:15:55.123Z', seq: 1, runId: 'r', pid: 7, kind, ...extra });

test('each event a person needs reads as one short line with its UTC time', () => {
  assert.strictEqual(describeEvent(ev('workflow.step.started', { batchId: 'b01', nodeId: 'verify' })), '09:15:55 b01 verify started');
  assert.strictEqual(describeEvent(ev('workflow.step.finished', { batchId: 'b01', nodeId: 'repair' })), '09:15:55 b01 repair finished');
  assert.strictEqual(describeEvent(ev('owner.reclaimed', { note: 'previous controller pid 17044 had stopped' })), '09:15:55 owner reclaimed: previous controller pid 17044 had stopped');
  assert.strictEqual(describeEvent(ev('batch.resumed', { batchId: 'b01', note: 'next verify' })), '09:15:55 b01 resumed: next verify');
  assert.strictEqual(describeEvent(ev('batch.finished', { batchId: 'b01', caseId: 'T06-s1', status: 'AWAITING_ANALYSIS' })), '09:15:55 b01 finished: T06-s1 AWAITING_ANALYSIS');
  assert.strictEqual(describeEvent(ev('slot.started', { batchId: 'b02', status: 'recheck' })), '09:15:55 slot b02 started: recheck');
  assert.strictEqual(describeEvent(ev('slot.finished', { batchId: 'b02', caseId: 'T03-s1', status: 'succeeded', note: 'recheck HELD' })), '09:15:55 slot b02 succeeded: T03-s1 recheck HELD');
  assert.strictEqual(describeEvent(ev('shift.waiting', { note: 'until 2026-12-20T09:43:23.028Z' })), '09:15:55 waiting until 2026-12-20T09:43:23.028Z');
  assert.strictEqual(describeEvent(ev('workflow.step.failed', { batchId: 'b01', nodeId: 'verify' })), '09:15:55 b01 verify failed');
  // An analysis slot has no batch and no case: a missing field is left out, never printed as undefined.
  assert.strictEqual(describeEvent(ev('slot.started', { status: 'analysis' })), '09:15:55 slot started: analysis');
  assert.strictEqual(describeEvent(ev('slot.finished', { status: 'succeeded', note: 'T02-s1 READY_FOR_REVIEW' })), '09:15:55 slot succeeded: T02-s1 READY_FOR_REVIEW');
});

test('checkpoints and unknown or malformed events print nothing', () => {
  assert.strictEqual(describeEvent(ev('workflow.checkpointed', { batchId: 'b01', status: 'after_superstep' })), null);
  assert.strictEqual(describeEvent(ev('something.else')), null);
  assert.strictEqual(describeEvent({ kind: 'workflow.step.started' }), null, 'no time');
  assert.strictEqual(describeEvent({ ...ev('workflow.step.started', { batchId: 'b01', nodeId: 'verify' }), ts: 'not a time' }), null, 'a time that does not parse');
  assert.strictEqual(describeEvent(null), null);
});

test('followEvents prints only events after the starting point, once each, and skips a torn last line', async () => {
  const dir = path.resolve('.private', `progress-${crypto.randomBytes(4).toString('hex')}`);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'events.jsonl');
  const line = (seq: number, nodeId: string) => `${JSON.stringify({ ts: '2026-12-20T09:15:55.000Z', seq, runId: 'r', pid: 1, kind: 'workflow.step.started', batchId: 'b01', nodeId })}\n`;
  try {
    fs.writeFileSync(file, line(1, 'input') + line(2, 'investigate'));
    const printed: string[] = [];
    const stop = followEvents(file, printed.push.bind(printed), { fromSeq: 1, intervalMs: 20 });
    await new Promise(r => setTimeout(r, 120));
    fs.appendFileSync(file, line(3, 'experiment') + '{"ts":"2026-12-20T09:15:55.000Z","seq":4,"kind":"workflow.st');
    await new Promise(r => setTimeout(r, 120));
    fs.appendFileSync(file, 'ep.started","batchId":"b01","nodeId":"verify"}\n');
    await new Promise(r => setTimeout(r, 120));
    stop();
    fs.appendFileSync(file, line(5, 'analyze'));
    await new Promise(r => setTimeout(r, 120));
    assert.deepStrictEqual(printed, ['09:15:55 b01 investigate started', '09:15:55 b01 experiment started', '09:15:55 b01 verify started']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('followEvents waits for a file that does not exist yet', async () => {
  const dir = path.resolve('.private', `progress-${crypto.randomBytes(4).toString('hex')}`);
  const file = path.join(dir, 'events.jsonl');
  try {
    const printed: string[] = [];
    const stop = followEvents(file, printed.push.bind(printed), { intervalMs: 20 });
    await new Promise(r => setTimeout(r, 80));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(ev('owner.reclaimed', { note: 'previous controller pid 9 had stopped' }))}\n`);
    await new Promise(r => setTimeout(r, 120));
    stop();
    assert.deepStrictEqual(printed, ['09:15:55 owner reclaimed: previous controller pid 9 had stopped']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('stopping prints what arrived since the last read, and lastSeq counts only complete lines', () => {
  const dir = path.resolve('.private', `progress-${crypto.randomBytes(4).toString('hex')}`);
  const file = path.join(dir, 'events.jsonl');
  const line = (seq: number, nodeId: string) => `${JSON.stringify({ ts: '2026-12-20T09:15:55.000Z', seq, runId: 'r', pid: 1, kind: 'workflow.step.finished', batchId: 'b01', nodeId })}\n`;
  try {
    assert.strictEqual(lastSeq(file), 0, 'no file yet');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, line(1, 'input') + line(2, 'verify'));
    assert.strictEqual(lastSeq(file), 2);
    fs.appendFileSync(file, '{"ts":"2026-12-20T09:15:55.000Z","seq":3,"kind":"workflow.st');
    assert.strictEqual(lastSeq(file), 2, 'a torn last line is not counted');
    fs.writeFileSync(file, line(1, 'input') + line(2, 'verify'));
    const printed: string[] = [];
    const stop = followEvents(file, printed.push.bind(printed), { fromSeq: lastSeq(file), intervalMs: 60_000 });
    fs.appendFileSync(file, line(3, 'analyze') + line(4, 'final'));
    stop();
    assert.deepStrictEqual(printed, ['09:15:55 b01 analyze finished', '09:15:55 b01 final finished'], 'the last steps of a batch are not lost');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a rehearsal never publishes: the publishing and SonarQube settings are removed, nothing else', () => {
  const env = { DQ_PUBLISH_CANDIDATES: '1', DQ_SONAR_PROJECT_KEY: 'p', DQ_SONAR_HOST: 'https://h', SONAR_TOKEN: 't', DQ_CANDIDATE_ROOT: 'D:/c', PATH: 'x' };
  const out = rehearsalEnv(env);
  assert.deepStrictEqual(out, { DQ_CANDIDATE_ROOT: 'D:/c', PATH: 'x' });
  assert.strictEqual(env.DQ_PUBLISH_CANDIDATES, '1', 'the input is not changed');
  assert.deepStrictEqual(rehearsalEnv({ dq_publish_candidates: '1', Sonar_Token: 't', Path: 'x' }), { Path: 'x' }, 'Windows reads names in any case');
});
