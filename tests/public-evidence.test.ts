import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// Supervisor-written checks of what is committed for reviewers: public evidence under runs/ holds no
// credentials and no local paths, saved files still match the hashes recorded beside them, and the
// documents link only to files that exist.

const ROOT = path.resolve('.');
const RUNS = path.join(ROOT, 'runs');

function filesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? filesUnder(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

const rel = (file: string) => path.relative(ROOT, file).replace(/\\/g, '/');
const sha256 = (file: string) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const evidence = filesUnder(RUNS);

const CREDENTIAL = /AIza[0-9A-Za-z_-]{30,}|AQ\.[0-9A-Za-z_-]{40,}|gh[pousr]_[0-9A-Za-z]{30,}|github_pat_[0-9A-Za-z_]{30,}|sq[pua]_[0-9a-f]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|Bearer [A-Za-z0-9._-]{20,}|\bsk-[A-Za-z0-9_-]{20,}/;
const LOCAL_PATH = /(?<![A-Za-z0-9])[A-Za-z]:(\\\\|\\|\/)[A-Za-z0-9._ -]|\/home\/[^/\s"]+\/|\/Users\/[^/\s"]+\/|AppData/;

test('public evidence holds no credentials and no local paths', () => {
  assert.ok(evidence.length > 0, 'runs/ has files');
  const found: string[] = [];
  for (const file of evidence) {
    const text = fs.readFileSync(file, 'utf8');
    // A credential is never echoed, not even in a failure message.
    if (CREDENTIAL.test(text)) found.push(`${rel(file)}: a credential-shaped string`);
    const local = text.match(LOCAL_PATH);
    if (local) found.push(`${rel(file)}: a local path at "${local[0]}"`);
  }
  assert.deepStrictEqual(found, []);
});

test('every saved case and candidate diff matches the hash recorded beside it', () => {
  let checked = 0;
  for (const file of evidence) {
    const dir = path.dirname(file);
    const name = path.basename(file);
    if (name === 'case.sha256') {
      assert.strictEqual(sha256(path.join(dir, 'case.json')), fs.readFileSync(file, 'utf8').trim(), rel(file));
      checked++;
    }
    const attempt = name.match(/^repair-a([0-9])\.json$/)?.[1];
    if (attempt) {
      const repair = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!repair.diffSha256) continue;
      const diff = path.join(dir, `candidate-a${attempt}.diff`);
      assert.ok(fs.existsSync(diff), `${rel(file)} records a diff hash, but ${rel(diff)} is missing`);
      assert.strictEqual(sha256(diff), repair.diffSha256, rel(diff));
      checked++;
    }
  }
  assert.ok(checked > 0, 'at least one hash was checked');
});

test('every file a receipt lists as evidence is in its case folder', () => {
  const receipts = evidence.filter(file => path.basename(file) === 'receipt.json');
  assert.ok(receipts.length > 0, 'at least one receipt');
  for (const file of receipts) {
    const receipt = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(Array.isArray(receipt.evidence) && receipt.evidence.length > 0, `${rel(file)} lists its evidence`);
    for (const name of receipt.evidence as string[]) {
      assert.ok(fs.existsSync(path.join(path.dirname(file), name)), `${rel(file)} lists ${name}, which is missing`);
    }
  }
});

test('the documents and run notes link only to files that exist', () => {
  const docs = [
    ...fs.readdirSync(ROOT).filter(name => name.endsWith('.md')).map(name => path.join(ROOT, name)),
    ...evidence.filter(file => file.endsWith('.md'))
  ];
  const repoFile = /^https:\/\/github\.com\/[^/]+\/deja-queue\/(?:blob|tree)\/main\/([^?#]+)/;
  const missing: string[] = [];
  for (const doc of docs) {
    const text = fs.readFileSync(doc, 'utf8');
    for (const link of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = link[1];
      const inRepo = target.match(repoFile)?.[1];
      let file: string;
      if (inRepo) file = path.join(ROOT, decodeURIComponent(inRepo));
      else if (/^(https?:|mailto:|#)/.test(target)) continue;
      else file = path.resolve(path.dirname(doc), decodeURIComponent(target.split('#')[0]));
      if (!fs.existsSync(file)) missing.push(`${rel(doc)} -> ${target}`);
    }
  }
  assert.deepStrictEqual(missing, []);
});
