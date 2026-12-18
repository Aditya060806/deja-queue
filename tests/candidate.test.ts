import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createCandidate, inspectCandidate, commitCandidate, removeCandidate } from '../src/repair/candidate.js';

test('candidate management and inspection workflow', () => {
  const rand = Math.random().toString(36).substring(2, 8);
  const tmpRepo = path.resolve('.private', `tmp-git-${rand}`);
  fs.mkdirSync(tmpRepo, { recursive: true });

  try {
    execFileSync('git', ['init'], { cwd: tmpRepo, encoding: 'utf8' });
    execFileSync('git', ['config', 'user.name', 'test'], { cwd: tmpRepo, encoding: 'utf8' });
    execFileSync('git', ['config', 'user.email', 'test@example.invalid'], { cwd: tmpRepo, encoding: 'utf8' });

    // Create initial commit with src/worker/child-worker.ts and tests/a.test.ts
    fs.mkdirSync(path.join(tmpRepo, 'src', 'worker'), { recursive: true });
    fs.mkdirSync(path.join(tmpRepo, 'tests'), { recursive: true });

    fs.writeFileSync(path.join(tmpRepo, 'src', 'worker', 'child-worker.ts'), '// initial worker\n');
    fs.writeFileSync(path.join(tmpRepo, 'tests', 'a.test.ts'), '// initial test\n');

    execFileSync('git', ['add', '.'], { cwd: tmpRepo, encoding: 'utf8' });
    execFileSync('git', ['commit', '-m', 'initial commit'], { cwd: tmpRepo, encoding: 'utf8' });

    const baseRevision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: tmpRepo, encoding: 'utf8' }).trim();
    const candidateId = `cand-${rand}`;

    // 1. createCandidate
    const cand1 = createCandidate({ repoRoot: tmpRepo, baseRevision, candidateId });
    assert.strictEqual(cand1.reused, false);
    assert.strictEqual(fs.existsSync(cand1.worktreePath), true);

    // 2. createCandidate second call should reuse
    const cand2 = createCandidate({ repoRoot: tmpRepo, baseRevision, candidateId });
    assert.strictEqual(cand2.reused, true);
    assert.strictEqual(cand2.worktreePath, cand1.worktreePath);

    // 3. Edit only the worker
    const workerPath = path.join(cand1.worktreePath, 'src', 'worker', 'child-worker.ts');
    fs.writeFileSync(workerPath, '// updated worker\n');

    const inspection = inspectCandidate(cand1.worktreePath, baseRevision);
    assert.deepStrictEqual(inspection.changedPaths, ['src/worker/child-worker.ts']);
    assert.strictEqual(typeof inspection.diffSha256, 'string');
    assert.strictEqual(inspection.diffSha256.length, 64);

    // 4. Also editing tests/a.test.ts (simulating protected file or checkChangedPaths check)
    fs.writeFileSync(path.join(cand1.worktreePath, 'tests', 'a.test.ts'), '// updated test\n');
    const inspection2 = inspectCandidate(cand1.worktreePath, baseRevision);
    assert.deepStrictEqual(inspection2.changedPaths, ['src/worker/child-worker.ts', 'tests/a.test.ts']);

    // 5. commitCandidate returns 40-character SHA different from base
    const commitSha = commitCandidate(cand1.worktreePath, 'repair attempt');
    assert.strictEqual(typeof commitSha, 'string');
    assert.strictEqual(commitSha.length, 40);
    assert.notStrictEqual(commitSha, baseRevision);

    // 6. removeCandidate deletes the worktree folder
    removeCandidate(tmpRepo, cand1.worktreePath);
    assert.strictEqual(fs.existsSync(cand1.worktreePath), false);

  } finally {
    if (fs.existsSync(tmpRepo)) {
      try {
        fs.rmSync(tmpRepo, { recursive: true, force: true });
      } catch {}
    }
  }
});

test('candidate management respects DQ_CANDIDATE_ROOT env var', () => {
  const rand = Math.random().toString(36).substring(2, 8);
  const tmpRepo = path.resolve('.private', `tmp-git-env-${rand}`);
  const customRoot = path.resolve('.private', `tmp-candidates-${rand}`);
  fs.mkdirSync(tmpRepo, { recursive: true });

  const oldEnv = process.env.DQ_CANDIDATE_ROOT;
  process.env.DQ_CANDIDATE_ROOT = customRoot;

  try {
    execFileSync('git', ['init'], { cwd: tmpRepo, encoding: 'utf8' });
    execFileSync('git', ['config', 'user.name', 'test'], { cwd: tmpRepo, encoding: 'utf8' });
    execFileSync('git', ['config', 'user.email', 'test@example.invalid'], { cwd: tmpRepo, encoding: 'utf8' });

    fs.mkdirSync(path.join(tmpRepo, 'src', 'worker'), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, 'src', 'worker', 'child-worker.ts'), '// initial worker\n');
    execFileSync('git', ['add', '.'], { cwd: tmpRepo, encoding: 'utf8' });
    execFileSync('git', ['commit', '-m', 'initial commit'], { cwd: tmpRepo, encoding: 'utf8' });

    const baseRevision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: tmpRepo, encoding: 'utf8' }).trim();
    const candidateId = `cand-custom-${rand}`;

    const cand = createCandidate({ repoRoot: tmpRepo, baseRevision, candidateId });
    assert.strictEqual(cand.worktreePath.startsWith(customRoot), true);
    assert.strictEqual(fs.existsSync(cand.worktreePath), true);

    removeCandidate(tmpRepo, cand.worktreePath);
  } finally {
    if (oldEnv === undefined) {
      delete process.env.DQ_CANDIDATE_ROOT;
    } else {
      process.env.DQ_CANDIDATE_ROOT = oldEnv;
    }
    if (fs.existsSync(tmpRepo)) {
      try {
        fs.rmSync(tmpRepo, { recursive: true, force: true });
      } catch {}
    }
    if (fs.existsSync(customRoot)) {
      try {
        fs.rmSync(customRoot, { recursive: true, force: true });
      } catch {}
    }
  }
});
