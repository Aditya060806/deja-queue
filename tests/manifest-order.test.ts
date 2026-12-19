import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { hashVerificationFiles, compareManifests } from '../src/verify/manifest.js';

// Supervisor-written: SonarQube Cloud asked for a compare function on these sorts (typescript:S2871).
// Saved run manifests were written in plain code-unit order, and a run resumed after the change
// compares against them, so the order must not change: "Z" before "a", "-" before "." before "/"
// before "_", and accented letters last. A locale-aware compare would reorder these.

const ORDER = ['tests/Zeta.ts', 'tests/a-b.ts', 'tests/a.b.ts', 'tests/a/b.ts', 'tests/a_b.ts', 'tests/alpha.ts', 'tests/é.ts'];

test('manifest keys keep plain code-unit order', () => {
  const root = path.resolve('.private', `manifest-order-${crypto.randomBytes(4).toString('hex')}`);
  try {
    for (const rel of [...ORDER].reverse()) {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.writeFileSync(path.join(root, rel), rel);
    }
    assert.deepStrictEqual(Object.keys(hashVerificationFiles(root, ['tests/'])), ORDER);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('changed, added and removed lists keep plain code-unit order', () => {
  const shuffled = [ORDER[4], ORDER[6], ORDER[0], ORDER[3], ORDER[1], ORDER[5], ORDER[2]];
  const before = Object.fromEntries(shuffled.map(k => [k, 'old']));
  const after = Object.fromEntries(shuffled.map(k => [k, 'new']));
  assert.deepStrictEqual(compareManifests({}, after).added, ORDER);
  assert.deepStrictEqual(compareManifests(before, {}).removed, ORDER);
  assert.deepStrictEqual(compareManifests(before, after).changed, ORDER);
});
