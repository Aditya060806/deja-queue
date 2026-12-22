import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { applyPatch, loadCatalog, writeWorkers, LabCatalog, LabCandidate } from '../src/lab/catalog.js';

// Supervisor-written acceptance tests for the public lab's candidate catalog. The lab never runs a
// copy of a worker: it rebuilds each one from Tirion's published patch, checks the patch against the
// hash the repair recorded, and offers it only when the SHA-256 of the rebuilt file is one the
// supervisor reviewed (runs/*/approved-workers.json), and the patch's index line names that file's git
// blob id. The lab computes no SHA-1 itself: git's blob ids come from the review record, and only
// this test recomputes them, to show the record matches git.

// git's blob id: the SHA-1 of "blob <bytes>\0" and the content. Test code only.
const gitBlobId = (content: string) => crypto.createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${Buffer.byteLength(content)}\0`), Buffer.from(content, 'utf8')])).digest('hex');

const ROOT = process.cwd();
const ORIGINAL_BLOB = 'afcac5793934449cb48ca1fb34f3f3cd4d7dac11';
// One published candidate for each reviewed worker file. The blob ids are what
// `git rev-parse <candidateRevision>:src/worker/child-worker.ts` gave for those commits.
const KNOWN: Record<string, { id: string; outcome: 'verified' | 'rejected' }> = {
  '5277ff2b0ae7d0aa2d5a5eecd8cd002fc9b622a8': { id: 'drill-t03-20261221/T03-s1/a1', outcome: 'verified' },
  '6fb2d01220d8f10eaf0fb6fcf3225a1b97618730': { id: 'night-20261219/T03-s1/a1', outcome: 'verified' },
  '1e1754c3f1bbb7559b8baa9ac8bd3886a4bf9202': { id: 'night-20261219/T04-s1/a2', outcome: 'verified' },
  'ca90459250bb0b63ff3ae6d57394ebd1b4eab15f': { id: 'night-20261219/T04-s1/a1', outcome: 'rejected' },
  'f24c536f32f4769c9a7add7fc5948fca1761dc3c': { id: 'night-20261219/T02-s1/a1', outcome: 'rejected' },
  'ef1ac68b8c22f1993c2aa5630473cdc23e239e15': { id: 'shift-20261220/T03-s1/a1', outcome: 'rejected' },
  'ab61ecb0991b693ff41f0b949cbd723ba8503614': { id: 't07-live-20261220/T07-s1/a1', outcome: 'rejected' },
  '028c2906cbf3fe6a64ee345a950b35ba9a0069be': { id: 'night-20261219/T07-s1/a1', outcome: 'rejected' },
  'f04788e96d072d655b46dc1dcdf14cb1bdddfac0': { id: 'night-20261219/T07-s1/a2', outcome: 'rejected' }
};

let cached: LabCatalog | null = null;
const catalog = (): LabCatalog => (cached ??= loadCatalog(ROOT));
function find(id: string, from: LabCatalog = catalog()): LabCandidate {
  const c = from.candidates.find(x => x.id === id);
  assert.ok(c, `the catalog offers ${id}`);
  return c;
}
const sha256 = (data: string | Buffer) => crypto.createHash('sha256').update(data).digest('hex');
// The original every candidate was made from, as the review recorded it. In a candidate checkout
// src/worker/child-worker.ts is the repaired file, so the lab never reads the working tree's worker.
const ORIGINAL_FILE = 'runs/lab-review-20261221/child-worker.original.ts';
const originalSource = () => fs.readFileSync(path.join(ROOT, ORIGINAL_FILE), 'utf8');
const readJson = (rel: string) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

// Every proposed repair attempt in the published evidence.
function publishedAttempts(root: string): string[] {
  const ids: string[] = [];
  for (const run of fs.readdirSync(path.join(root, 'runs'))) {
    const cases = path.join(root, 'runs', run, 'cases');
    if (!fs.existsSync(cases)) continue;
    for (const kase of fs.readdirSync(cases)) {
      for (const file of fs.readdirSync(path.join(cases, kase))) {
        const m = /^repair-a(\d+)\.json$/.exec(file);
        if (!m) continue;
        const repair = JSON.parse(fs.readFileSync(path.join(cases, kase, file), 'utf8'));
        if (repair.status === 'PROPOSED' && fs.existsSync(path.join(cases, kase, `candidate-a${m[1]}.diff`))) ids.push(`${run}/${kase}/a${m[1]}`);
      }
    }
  }
  return ids.sort();
}

test('the review record names each file by its git blob id and its SHA-256, and both match the file', () => {
  assert.strictEqual(gitBlobId(''), 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');
  assert.strictEqual(gitBlobId('hello\n'), 'ce013625030ba8dba906f756967f9e9ca394464a');
  assert.strictEqual(gitBlobId('é\n'), 'c6003325155f475bd7c87731607525dce73be9cf', 'the length counts bytes, not characters');
  assert.strictEqual(gitBlobId(originalSource()), ORIGINAL_BLOB, 'the labelled faulty sample is the file every candidate was made from');
  const approvals = readJson('runs/lab-review-20261221/approved-workers.json');
  assert.strictEqual(approvals.original.blob, ORIGINAL_BLOB);
  assert.strictEqual(approvals.original.sha256, sha256(originalSource()));
  assert.strictEqual(catalog().original.sha256, approvals.original.sha256);
  for (const c of catalog().candidates) {
    assert.strictEqual(gitBlobId(c.worker.source), c.worker.blob, `: the recorded blob id is git's id of the rebuilt file`);
    assert.strictEqual(approvals.workers[c.worker.blob].sha256, c.worker.sha256, `: the reviewed SHA-256`);
  }
  const source = fs.readFileSync(path.join(ROOT, 'src/lab/catalog.ts'), 'utf8');
  assert.doesNotMatch(source, /createHash\(\s*['"]sha1['"]/, 'the catalog itself uses no SHA-1');
});

test('each published patch, applied to the original, rebuilds the exact file of the candidate commit', () => {
  for (const [blob, { id }] of Object.entries(KNOWN)) {
    const c = find(id);
    const diff = fs.readFileSync(path.join(ROOT, c.diffFile), 'utf8');
    const rebuilt = applyPatch(originalSource(), diff);
    assert.strictEqual(gitBlobId(rebuilt), blob, `${id} rebuilds ${blob}`);
    assert.strictEqual(c.worker.blob, blob);
    assert.strictEqual(c.worker.source, rebuilt);
    assert.strictEqual(c.worker.sha256, sha256(rebuilt));
  }
});

test('a patch is applied exactly where it says, or not at all', () => {
  const diff = fs.readFileSync(path.join(ROOT, find('drill-t03-20261221/T03-s1/a1').diffFile), 'utf8');
  assert.throws(() => applyPatch(originalSource().replace('amount: job.amount', 'amount: job.total'), diff), 'a context line that differs');
  assert.throws(() => applyPatch(originalSource(), diff.replace(/@@ -(\d+),/, (_m, n) => `@@ -${Number(n) + 9},`)), 'a hunk moved to another line');
  assert.throws(() => applyPatch(originalSource(), 'not a diff\n'), 'no hunk at all');
  assert.throws(() => applyPatch(originalSource(), `${diff}${diff.replace('src/worker/child-worker.ts', 'src/other.ts')}`), 'a second file');
});

test('the catalog accounts for every proposed repair attempt in runs/, with its recorded facts', () => {
  const all = [...catalog().candidates.map(c => c.id), ...catalog().unreviewed.map(u => u.id)].sort();
  assert.deepStrictEqual(all, publishedAttempts(ROOT));
  assert.ok(catalog().candidates.length >= 25, `${catalog().candidates.length} candidates`);
  assert.deepStrictEqual(catalog().problems, []);
  assert.strictEqual(catalog().original.blob, ORIGINAL_BLOB);
  assert.strictEqual(catalog().original.path, ORIGINAL_FILE);
  assert.strictEqual(catalog().original.source, originalSource());
  const approvals = readJson('runs/lab-review-20261221/approved-workers.json');
  for (const c of catalog().candidates) {
    const dir = `runs/${c.runId}/cases/${c.caseId}`;
    assert.strictEqual(c.id, `${c.runId}/${c.caseId}/a${c.attempt}`);
    assert.strictEqual(c.diffFile, `${dir}/candidate-a${c.attempt}.diff`);
    assert.strictEqual(c.receiptFile, `${dir}/receipt.json`);
    const repair = readJson(`${dir}/repair-a${c.attempt}.json`);
    assert.strictEqual(c.diffSha256, repair.diffSha256, `${c.id} keeps the recorded patch hash`);
    assert.strictEqual(sha256(fs.readFileSync(path.join(ROOT, c.diffFile))), c.diffSha256);
    assert.strictEqual(c.diff, fs.readFileSync(path.join(ROOT, c.diffFile), 'utf8'));
    assert.strictEqual(c.candidateRevision, repair.candidateRevision);
    assert.match(c.candidateRevision, /^[0-9a-f]{40}$/);
    assert.strictEqual(c.baseRevision, readJson(c.receiptFile).originalRevision);
    assert.strictEqual(c.tirionSessionId, repair.tirion?.tirionSessionId ?? null);
    assert.strictEqual(c.verdict, readJson(`${dir}/decision-a${c.attempt}.json`).verdict);
    assert.deepStrictEqual(c.reasons, readJson(`${dir}/decision-a${c.attempt}.json`).reasons);
    assert.strictEqual(c.outcome, approvals.workers[c.worker.blob]?.outcome, `${c.id} carries its review`);
    assert.strictEqual(c.review, approvals.workers[c.worker.blob]?.note);
    assert.strictEqual(c.caseSha256, fs.readFileSync(path.join(ROOT, dir, 'case.sha256'), 'utf8').trim());
    assert.strictEqual(sha256(fs.readFileSync(path.join(ROOT, dir, 'case.json'))), c.caseSha256);
    assert.deepStrictEqual(c.frozenCase, readJson(`${dir}/case.json`));
    assert.strictEqual(c.scenario, c.frozenCase.id);
    assert.strictEqual(c.title, readJson(c.receiptFile).title ?? null);
  }
});

test('a verified and a rejected candidate carry what the crew recorded about them', () => {
  const drill = find('drill-t03-20261221/T03-s1/a1');
  assert.strictEqual(drill.outcome, 'verified');
  assert.strictEqual(drill.verdict, 'READY_FOR_REVIEW');
  assert.strictEqual(drill.scenario, 'T03');
  assert.ok(drill.candidateRevision.startsWith('99fd044a'));
  assert.strictEqual(drill.tirionSessionId, 'sess_2e66be3b25b0c744');
  assert.deepStrictEqual(drill.pullRequest, { number: 15, url: 'https://github.com/Aditya060806/deja-queue/pull/15' });
  assert.strictEqual(drill.analysis?.status, 'passed');
  assert.strictEqual(drill.analysis?.analyzedRevision, drill.candidateRevision);
  assert.match(drill.analysis?.url ?? '', /^https:\/\/sonarcloud\.io\/.*pullRequest=15/);
  assert.strictEqual(drill.controlSeed, 2);
  assert.strictEqual(drill.recordedAt, readJson('runs/drill-t03-20261221/cases/T03-s1/verification-a1.json').startedAt);
  assert.deepStrictEqual(drill.recorded?.regression, { original: 'FAIL', candidate: 'PASS' });
  assert.deepStrictEqual(drill.recorded?.controls.map(c => `${c.id}:${c.verdict}`), ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07'].map(id => `${id}:PASS`));
  assert.deepStrictEqual(drill.recorded?.originalControls.map(c => `${c.id}:${c.verdict}`), ['T01:PASS', 'T02:FAIL', 'T03:FAIL', 'T04:FAIL', 'T05:PASS', 'T06:FAIL', 'T07:FAIL']);
  assert.deepStrictEqual(drill.recorded?.suite, { typecheck: 0, tests: 0, reproduce: 0 });

  const retryOnly = find('night-20261219/T04-s1/a1');
  assert.strictEqual(retryOnly.outcome, 'rejected');
  assert.strictEqual(retryOnly.verdict, 'BLOCKED');
  assert.ok(retryOnly.reasons.includes('regression on candidate failed'));
  assert.strictEqual(retryOnly.pullRequest, null);
  assert.deepStrictEqual(retryOnly.recorded?.regression, { original: 'FAIL', candidate: 'FAIL' });
  assert.deepStrictEqual(retryOnly.recorded?.suite, { typecheck: 0, tests: 0, reproduce: 1 });
});

test('verified candidates come first, newest first, and the default is the newest verified T03 candidate', () => {
  const list = catalog().candidates;
  const firstRejected = list.findIndex(c => c.outcome === 'rejected');
  assert.ok(firstRejected > 0);
  assert.ok(list.slice(firstRejected).every(c => c.outcome === 'rejected'), 'no verified candidate after a rejected one');
  for (const group of [list.slice(0, firstRejected), list.slice(firstRejected)]) {
    for (let i = 1; i < group.length; i++) {
      assert.ok((group[i - 1].recordedAt ?? '') >= (group[i].recordedAt ?? ''), `${group[i - 1].id} is not older than ${group[i].id}`);
    }
  }
  const newestT03 = list.find(c => c.outcome === 'verified' && c.scenario === 'T03');
  assert.strictEqual(catalog().defaultCandidate, newestT03?.id);
});

function copyRoot(runs: string[]): string {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-lab-catalog-'));
  fs.mkdirSync(path.join(tmp, 'src', 'worker'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'src/worker/child-worker.ts'), path.join(tmp, 'src/worker/child-worker.ts'));
  for (const run of [...runs, 'lab-review-20261221']) fs.cpSync(path.join(ROOT, 'runs', run), path.join(tmp, 'runs', run), { recursive: true });
  return tmp;
}

test('a tampered patch, a patch that names another result, or an unreviewed worker is never offered', () => {
  const tmp = copyRoot(['drill-t03-20261221', 't07-live-20261220']);
  try {
    assert.strictEqual(loadCatalog(tmp).candidates.length, 3, 'the copy offers what the repository offers');

    const diffFile = path.join(tmp, 'runs/drill-t03-20261221/cases/T03-s1/candidate-a1.diff');
    const diff = fs.readFileSync(diffFile, 'utf8');
    fs.writeFileSync(diffFile, diff.replace('idempotencyKey: job.operationId', 'idempotencyKey: job.id'));
    let c = loadCatalog(tmp);
    assert.ok(!c.candidates.some(x => x.runId === 'drill-t03-20261221'), 'a patch that no longer matches its recorded hash');
    assert.ok(c.problems.some(p => p.includes('runs/drill-t03-20261221/cases/T03-s1/candidate-a1.diff') && /SHA-256/i.test(p)), c.problems.join('; '));

    const repairFile = path.join(tmp, 'runs/drill-t03-20261221/cases/T03-s1/repair-a1.json');
    const repair = JSON.parse(fs.readFileSync(repairFile, 'utf8'));
    repair.diffSha256 = sha256(fs.readFileSync(diffFile));
    fs.writeFileSync(repairFile, JSON.stringify(repair));
    c = loadCatalog(tmp);
    assert.ok(!c.candidates.some(x => x.runId === 'drill-t03-20261221'), 'a patch whose result is not the blob it names');
    assert.ok(c.problems.some(p => p.includes('candidate-a1.diff') && /blob/i.test(p)), c.problems.join('; '));

    fs.writeFileSync(diffFile, diff);
    const approvalsFile = path.join(tmp, 'runs/lab-review-20261221/approved-workers.json');
    const approvals = JSON.parse(fs.readFileSync(approvalsFile, 'utf8'));
    delete approvals.workers['ab61ecb0991b693ff41f0b949cbd723ba8503614'];
    fs.writeFileSync(approvalsFile, JSON.stringify(approvals));
    repair.diffSha256 = sha256(fs.readFileSync(diffFile));
    fs.writeFileSync(repairFile, JSON.stringify(repair));
    c = loadCatalog(tmp);
    assert.deepStrictEqual(c.candidates.map(x => x.id), ['drill-t03-20261221/T03-s1/a1']);
    const unreviewedSha = '3a333fba165aed0454730c3868d471ae9d6f61bca0e26a566818f16ea29c4984';
    assert.deepStrictEqual(c.unreviewed, [
      { id: 't07-live-20261220/T07-s1/a1', sha256: unreviewedSha },
      { id: 't07-live-20261220/T07-s1/a2', sha256: unreviewedSha }
    ]);

    fs.appendFileSync(path.join(tmp, 'src/worker/child-worker.ts'), '\n// a repaired worker, as in a candidate checkout\n');
    assert.strictEqual(loadCatalog(tmp).candidates.length, 1, 'the worker in the working tree does not matter');
    fs.appendFileSync(path.join(tmp, ORIGINAL_FILE), '\n// changed\n');
    c = loadCatalog(tmp);
    assert.deepStrictEqual(c.candidates, [], 'a changed original is not the reviewed one');
    assert.ok(c.problems.some(p => p.includes(ORIGINAL_FILE)), c.problems.join('; '));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('the reviewed workers are written once each, named by their blob id', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-lab-workers-'));
  try {
    const files = writeWorkers(catalog(), dir);
    assert.strictEqual(files.original, path.join(dir, `${ORIGINAL_BLOB}.ts`));
    const blobs = [...new Set(catalog().candidates.map(c => c.worker.blob))].sort();
    assert.deepStrictEqual(Object.keys(files.byBlob).sort(), blobs);
    assert.deepStrictEqual(fs.readdirSync(dir).sort(), [ORIGINAL_BLOB, ...blobs].map(b => `${b}.ts`).sort());
    for (const name of fs.readdirSync(dir)) {
      assert.strictEqual(gitBlobId(fs.readFileSync(path.join(dir, name), 'utf8')), name.replace(/\.ts$/, ''), `${name} holds that exact file`);
    }
    for (const c of catalog().candidates) assert.strictEqual(files.byBlob[c.worker.blob], path.join(dir, `${c.worker.blob}.ts`));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
