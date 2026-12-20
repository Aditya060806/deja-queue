import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createCampaignContext, pathSpellings, publicSanitizer, runSanitizer } from '../src/workflows/campaign-tools.js';
import { candidatesRoot } from '../src/repair/candidate.js';
import { localPathsIn } from '../src/report/model.js';

// Supervisor-written acceptance tests for fix C. On 20 December a first export of shift-20261220,
// run without DQ_CANDIDATE_ROOT set, left four candidate-folder paths in failure output, and only
// the supervisor's own scan caught them. A run now records its candidate folder in its private
// manifest, and resumes and exports use that record, whatever the environment says.

const savedEnv = process.env.DQ_CANDIDATE_ROOT;
function restoreEnv() {
  if (savedEnv === undefined) delete process.env.DQ_CANDIDATE_ROOT;
  else process.env.DQ_CANDIDATE_ROOT = savedEnv;
}

function scratch(): { root: string; runId: string } {
  const runId = `crtest-${crypto.randomBytes(4).toString('hex')}`;
  return { root: path.resolve('.private', 'runs', runId), runId };
}

test('a new run records its candidate folder in the private manifest, and a reopened run keeps it', () => {
  const { root, runId } = scratch();
  const first = path.resolve('.private', `${runId}-cands-a`);
  const second = path.resolve('.private', `${runId}-cands-b`);
  try {
    process.env.DQ_CANDIDATE_ROOT = first;
    const ctx = createCampaignContext(process.cwd(), runId, 'a'.repeat(40));
    assert.strictEqual(ctx.candidateRoot, first);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')).candidateRoot, first);
    process.env.DQ_CANDIDATE_ROOT = second;
    assert.strictEqual(createCampaignContext(process.cwd(), runId).candidateRoot, first, 'a resumed run uses its own folder, not the new setting');
    delete process.env.DQ_CANDIDATE_ROOT;
    assert.strictEqual(createCampaignContext(process.cwd(), runId).candidateRoot, first, 'or no setting at all');
  } finally {
    restoreEnv();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a run made before manifests kept the folder falls back to the setting, then to the default', () => {
  const { root, runId } = scratch();
  try {
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify({ runId, baseRevision: 'a'.repeat(40), createdAt: '2026-12-19T11:00:00.000Z', verificationFiles: {} }));
    process.env.DQ_CANDIDATE_ROOT = path.resolve('.private', 'old-cands');
    assert.strictEqual(createCampaignContext(process.cwd(), runId).candidateRoot, path.resolve('.private', 'old-cands'));
    delete process.env.DQ_CANDIDATE_ROOT;
    assert.strictEqual(createCampaignContext(process.cwd(), runId).candidateRoot, candidatesRoot(process.cwd()));
    assert.ok(!('candidateRoot' in JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'))), 'an old manifest is read, never rewritten');
  } finally {
    restoreEnv();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('every spelling of a Windows and a POSIX folder is known, on any machine', () => {
  const win = pathSpellings('D:\\work\\cands');
  for (const s of ['D:\\work\\cands', 'D:\\\\work\\\\cands', 'D:/work/cands', 'file:///D:/work/cands']) assert.ok(win.includes(s), `${s} in ${JSON.stringify(win)}`);
  assert.deepStrictEqual(pathSpellings('D:/work/cands').sort(), [...win].sort(), 'forward slashes name the same Windows folder');
  const posix = pathSpellings('/home/ci/cands');
  for (const s of ['/home/ci/cands', 'file:///home/ci/cands']) assert.ok(posix.includes(s), `${s} in ${JSON.stringify(posix)}`);
  assert.ok(posix.every(s => !s.includes('\\')), 'a POSIX folder has no backslash spellings');
  assert.ok(pathSpellings('D:\\my work\\cands').includes('file:///D:/my%20work/cands'), 'URL-encoded spaces');
});

test('a sanitizer given folders replaces each of them in every spelling, Windows letter case aside', () => {
  const sanitize = publicSanitizer(process.cwd(), ['D:\\work\\cands', '/home/ci/cands']);
  assert.strictEqual(sanitize('at D:\\work\\cands\\run-T03-s1-a1\\x.ts:39:10'), 'at <candidates>\\run-T03-s1-a1\\x.ts:39:10');
  assert.strictEqual(sanitize('"at D:\\\\work\\\\cands\\\\run-T03-s1-a1"'), '"at <candidates>\\\\run-T03-s1-a1"', 'JSON-escaped');
  assert.strictEqual(sanitize('see d:\\WORK\\Cands\\a'), 'see <candidates>\\a');
  assert.strictEqual(sanitize('file:///D:/work/cands/a.ts and /home/ci/cands/b.ts'), '<candidates>/a.ts and <candidates>/b.ts');
});

test('an export uses the run\'s saved folder when DQ_CANDIDATE_ROOT is not set, and folders named in its repair files', () => {
  const { root, runId } = scratch();
  const saved = path.resolve('.private', `${runId}-saved-cands`);
  try {
    process.env.DQ_CANDIDATE_ROOT = saved;
    const ctx = createCampaignContext(process.cwd(), runId, 'a'.repeat(40));
    delete process.env.DQ_CANDIDATE_ROOT;
    // A historical run's candidates lived in a folder that no manifest or setting names.
    const caseDir = path.join(ctx.runDir, 'cases', 'T03-s1');
    fs.mkdirSync(caseDir, { recursive: true });
    fs.writeFileSync(path.join(caseDir, 'repair-a1.json'), JSON.stringify({ candidateWorktree: 'E:\\older\\cands\\old-run-T03-s1-a1' }));
    const sanitize = runSanitizer(ctx);
    const text = `${path.join(saved, `${runId}-T03-s1-a1`, 'src', 'x.ts')} | ${JSON.stringify(path.join(saved, 'y'))} | E:\\older\\cands\\old-run-T03-s1-a1\\src\\x.ts`;
    const out = sanitize(text);
    assert.ok(!out.includes(saved) && !out.includes(JSON.stringify(saved).slice(1, -1)), out);
    assert.ok(!out.includes('E:\\older\\cands'), out);
    assert.strictEqual((out.match(/<candidates>/g) ?? []).length, 3, out);
  } finally {
    restoreEnv();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the export check lists every local path left in public files', () => {
  const dir = path.resolve('.private', `crtest-${crypto.randomBytes(4).toString('hex')}`);
  try {
    fs.mkdirSync(path.join(dir, 'cases', 'T03-s1'), { recursive: true });
    // As an export writes it: JSON.stringify of a message that names a Windows path.
    fs.writeFileSync(path.join(dir, 'cases', 'T03-s1', 'verification-a1.json'), JSON.stringify({ tail: 'at Z:\\leak\\x.ts:1:1' }));
    fs.writeFileSync(path.join(dir, 'events.jsonl'), '{"note":"<candidates>/x.ts"}\n');
    fs.writeFileSync(path.join(dir, 'report.html'), '<p>/home/someone/project</p>');
    const found = localPathsIn(dir);
    assert.deepStrictEqual(found.map(f => f.file).sort(), ['cases/T03-s1/verification-a1.json', 'report.html']);
    fs.rmSync(path.join(dir, 'report.html'));
    fs.writeFileSync(path.join(dir, 'cases', 'T03-s1', 'verification-a1.json'), JSON.stringify({ tail: 'at <candidates>\\x.ts:1:1' }));
    assert.deepStrictEqual(localPathsIn(dir), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
