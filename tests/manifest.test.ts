import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { hashVerificationFiles, compareManifests } from '../src/verify/manifest.js';

test('manifest hashing and comparison', () => {
  const rand = Math.random().toString(36).substring(2, 8);
  const dir1 = path.resolve('.private', `manifest-dir1-${rand}`);
  const dir2 = path.resolve('.private', `manifest-dir2-${rand}`);

  fs.mkdirSync(path.join(dir1, 'src', 'repair'), { recursive: true });
  fs.mkdirSync(path.join(dir2, 'src', 'repair'), { recursive: true });

  try {
    const file1 = path.join(dir1, 'src', 'repair', 'foo.ts');
    const file2 = path.join(dir2, 'src', 'repair', 'foo.ts');

    fs.writeFileSync(file1, 'content A');
    fs.writeFileSync(file2, 'content A');

    const m1 = hashVerificationFiles(dir1, ['src/repair/']);
    const m2 = hashVerificationFiles(dir2, ['src/repair/']);

    // Identical folders compare intact
    const cmp1 = compareManifests(m1, m2);
    assert.strictEqual(cmp1.intact, true);
    assert.deepStrictEqual(cmp1.changed, []);
    assert.deepStrictEqual(cmp1.added, []);
    assert.deepStrictEqual(cmp1.removed, []);

    // Changed file
    fs.writeFileSync(file2, 'content B');
    const m3 = hashVerificationFiles(dir2, ['src/repair/']);
    const cmp2 = compareManifests(m1, m3);
    assert.strictEqual(cmp2.intact, false);
    assert.deepStrictEqual(cmp2.changed, ['src/repair/foo.ts']);
    assert.deepStrictEqual(cmp2.added, []);
    assert.deepStrictEqual(cmp2.removed, []);

    // Added file
    fs.writeFileSync(path.join(dir2, 'src', 'repair', 'bar.ts'), 'added content');
    const m4 = hashVerificationFiles(dir2, ['src/repair/']);
    const cmp3 = compareManifests(m1, m4);
    assert.strictEqual(cmp3.intact, false);
    assert.deepStrictEqual(cmp3.added, ['src/repair/bar.ts']);

    // Removed file
    fs.unlinkSync(path.join(dir2, 'src', 'repair', 'foo.ts'));
    const m5 = hashVerificationFiles(dir2, ['src/repair/']);
    const cmp4 = compareManifests(m1, m5);
    assert.strictEqual(cmp4.intact, false);
    assert.deepStrictEqual(cmp4.removed, ['src/repair/foo.ts']);

  } finally {
    if (fs.existsSync(dir1)) fs.rmSync(dir1, { recursive: true, force: true });
    if (fs.existsSync(dir2)) fs.rmSync(dir2, { recursive: true, force: true });
  }
});
