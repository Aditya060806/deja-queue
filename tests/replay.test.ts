import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { replayCase } from '../src/workflows/replay.js';

// The replay's evidence checks, on a hand-made public case folder. No worktree is created: every case
// here is refused before any git command runs. A real replay is in the README.

const sha = (text: string) => crypto.createHash('sha256').update(text).digest('hex');

function setup(opts: { caseHash?: string; diffHash?: string; revision?: string } = {}) {
  const root = path.resolve('.private', `rptest-${crypto.randomBytes(4).toString('hex')}`);
  const dir = path.join(root, 'runs', 'r1', 'cases', 'T02-s1');
  fs.mkdirSync(dir, { recursive: true });
  const caseJson = '{"id":"T02"}';
  const diff = 'diff --git a/src/worker/child-worker.ts b/src/worker/child-worker.ts\n';
  fs.writeFileSync(path.join(dir, 'case.json'), caseJson);
  fs.writeFileSync(path.join(dir, 'case.sha256'), opts.caseHash ?? sha(caseJson));
  fs.writeFileSync(path.join(dir, 'candidate-a1.diff'), diff);
  fs.writeFileSync(path.join(dir, 'repair-a1.json'), JSON.stringify({ diffSha256: opts.diffHash ?? sha(diff) }));
  fs.writeFileSync(path.join(dir, 'receipt.json'), JSON.stringify({ attempts: 1, originalRevision: opts.revision ?? 'f'.repeat(40), latest: { diffSha256: opts.diffHash ?? sha(diff) } }));
  return { root, dir };
}

test('a missing receipt is named with its path', async () => {
  const root = path.resolve('.private', `rptest-${crypto.randomBytes(4).toString('hex')}`);
  await assert.rejects(replayCase(root, { runId: 'r1', caseId: 'T02-s1' }), /Missing evidence file: runs\/r1\/cases\/T02-s1\/receipt\.json/);
});

test('a changed case definition is refused', async () => {
  const { root } = setup({ caseHash: sha('something else') });
  try {
    await assert.rejects(replayCase(root, { runId: 'r1', caseId: 'T02-s1' }), /Evidence changed: case\.json/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a diff that does not match its recorded hash is refused', async () => {
  const { root } = setup({ diffHash: sha('another diff') });
  try {
    await assert.rejects(replayCase(root, { runId: 'r1', caseId: 'T02-s1' }), /Evidence changed: candidate-a1\.diff/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a receipt without a full original revision is refused', async () => {
  const { root } = setup({ revision: 'abc' });
  try {
    await assert.rejects(replayCase(root, { runId: 'r1', caseId: 'T02-s1' }), /no original revision/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('bad ids and attempts are refused before any file is read', async () => {
  await assert.rejects(replayCase('Z:/nowhere', { runId: '../x', caseId: 'T02-s1' }), /Invalid runId/);
  await assert.rejects(replayCase('Z:/nowhere', { runId: 'r1', caseId: '../T02-s1' }), /Invalid caseId/);
  await assert.rejects(replayCase('Z:/nowhere', { runId: 'r1', caseId: 'T02-s1', attempt: 3 }), /Invalid attempt/);
});
