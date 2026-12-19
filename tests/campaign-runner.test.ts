import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { CampaignContext } from '../src/workflows/campaign-tools.js';
import { appendEvent } from '../src/workflows/campaign-runner.js';
import { exportRunEvidence } from '../src/report/model.js';

// Supervisor-written tests: the public copy of a run's log is published as evidence, so an error
// note that names a local file must reach it with the path replaced, while the private log that
// the controller reads keeps the full note.

function makeCtx(): { ctx: CampaignContext; root: string } {
  const runId = `rntest-${crypto.randomBytes(4).toString('hex')}`;
  const root = path.resolve('.private', runId);
  const ctx: CampaignContext = { repoRoot: process.cwd(), runId, baseRevision: 'a'.repeat(40), runDir: path.join(root, 'run'), publicDir: path.join(root, 'public') };
  fs.mkdirSync(ctx.runDir, { recursive: true });
  return { ctx, root };
}

function lines(file: string): any[] {
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
}

const repoFile = (ctx: CampaignContext) => path.join(ctx.repoRoot, '.private', 'runs', ctx.runId, 'batches', 'b07', 'checkpoint.json');
const homeFile = () => path.join(os.homedir(), 'some-folder', 'tool.log');

test('an error note in the public log has local paths replaced; the private log keeps them', () => {
  const { ctx, root } = makeCtx();
  try {
    appendEvent(ctx, { kind: 'slot.failed', batchId: 'b07', note: `Damaged saved file: ${repoFile(ctx)}` });
    appendEvent(ctx, { kind: 'slot.failed', batchId: 'b08', note: `ENOENT: no such file or directory, open '${homeFile()}'` });
    appendEvent(ctx, { kind: 'slot.finished', batchId: 'b08', status: 'failed' });

    const publicText = fs.readFileSync(path.join(ctx.publicDir, 'events.jsonl'), 'utf8');
    const privateText = fs.readFileSync(path.join(ctx.runDir, 'events.jsonl'), 'utf8');
    for (const folder of [ctx.repoRoot, os.homedir()]) {
      for (const spelling of [folder, folder.replace(/\\/g, '/'), JSON.stringify(folder).slice(1, -1)]) {
        assert.ok(!publicText.includes(spelling), `the public log names ${spelling === folder ? 'a local folder' : 'a spelling of a local folder'}`);
      }
    }
    const pub = lines(path.join(ctx.publicDir, 'events.jsonl'));
    const priv = lines(path.join(ctx.runDir, 'events.jsonl'));
    assert.strictEqual(pub.length, 3);
    assert.match(pub[0].note, /^Damaged saved file: <repo>/);
    assert.match(pub[1].note, /<home>/);
    assert.deepStrictEqual(pub.map(e => [e.seq, e.kind, e.batchId, e.status]), priv.map(e => [e.seq, e.kind, e.batchId, e.status]), 'the same events in the same order');
    assert.strictEqual(priv[0].note, `Damaged saved file: ${repoFile(ctx)}`);
    assert.ok(privateText.includes(JSON.stringify(homeFile()).slice(1, -1)));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('exporting a run rewrites its public log from the private one with local paths replaced', () => {
  const { ctx, root } = makeCtx();
  try {
    // A public copy written by an older controller that did not replace paths.
    const raw = [
      { ts: '2026-12-19T12:00:00.000Z', seq: 1, runId: ctx.runId, pid: 1, kind: 'shift.started', note: 'ends 2026-12-19T19:00:00.000Z' },
      { ts: '2026-12-19T12:20:00.000Z', seq: 2, runId: ctx.runId, pid: 1, kind: 'slot.failed', batchId: 'b02', note: `Damaged saved file: ${repoFile(ctx)}` }
    ].map(e => `${JSON.stringify(e)}\n`).join('');
    fs.mkdirSync(ctx.publicDir, { recursive: true });
    fs.writeFileSync(path.join(ctx.runDir, 'events.jsonl'), raw, 'utf8');
    fs.writeFileSync(path.join(ctx.publicDir, 'events.jsonl'), raw, 'utf8');

    exportRunEvidence(ctx);

    const pub = lines(path.join(ctx.publicDir, 'events.jsonl'));
    assert.strictEqual(pub.length, 2);
    assert.strictEqual(pub[0].note, 'ends 2026-12-19T19:00:00.000Z');
    assert.match(pub[1].note, /^Damaged saved file: <repo>/);
    assert.ok(!fs.readFileSync(path.join(ctx.publicDir, 'events.jsonl'), 'utf8').includes(JSON.stringify(ctx.repoRoot).slice(1, -1)));
    assert.strictEqual(fs.readFileSync(path.join(ctx.runDir, 'events.jsonl'), 'utf8'), raw, 'the private log is not changed');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
