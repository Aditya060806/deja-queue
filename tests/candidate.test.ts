import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createCandidate, inspectCandidate, commitCandidate, removeCandidate, candidateRootProblem } from '../src/repair/candidate.js';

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

test('a candidate root outside the repository links node_modules beside the checkouts, and a non-ASCII root is refused', () => {
  const rand = Math.random().toString(36).substring(2, 8);
  const tmpRepo = path.resolve('.private', `tmp-git-link-${rand}`);
  const outsideRoot = path.join(os.tmpdir(), `dq-candidates-${rand}`);
  const oldEnv = process.env.DQ_CANDIDATE_ROOT;
  fs.mkdirSync(path.join(tmpRepo, 'node_modules', 'marker-pkg'), { recursive: true });
  fs.writeFileSync(path.join(tmpRepo, 'node_modules', 'marker-pkg', 'index.js'), 'module.exports = 1;\n');
  try {
    process.env.DQ_CANDIDATE_ROOT = path.join(tmpRepo, 'D\u00e9j\u00e0');
    assert.match(candidateRootProblem(tmpRepo) ?? '', /non-ASCII/);
    process.env.DQ_CANDIDATE_ROOT = outsideRoot;
    assert.strictEqual(candidateRootProblem(tmpRepo), null);

    execFileSync('git', ['init'], { cwd: tmpRepo, encoding: 'utf8' });
    execFileSync('git', ['config', 'user.name', 'test'], { cwd: tmpRepo, encoding: 'utf8' });
    execFileSync('git', ['config', 'user.email', 'test@example.invalid'], { cwd: tmpRepo, encoding: 'utf8' });
    fs.writeFileSync(path.join(tmpRepo, '.gitignore'), 'node_modules/\n');
    fs.writeFileSync(path.join(tmpRepo, 'a.txt'), 'a\n');
    execFileSync('git', ['add', '.'], { cwd: tmpRepo, encoding: 'utf8' });
    execFileSync('git', ['commit', '-m', 'initial'], { cwd: tmpRepo, encoding: 'utf8' });
    const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: tmpRepo, encoding: 'utf8' }).trim();

    const cand = createCandidate({ repoRoot: tmpRepo, baseRevision: base, candidateId: `link-${rand}` });
    const link = path.join(outsideRoot, 'node_modules');
    assert.ok(fs.lstatSync(link).isSymbolicLink() || fs.lstatSync(link).isDirectory());
    assert.ok(fs.existsSync(path.join(link, 'marker-pkg', 'index.js')));
    assert.ok(!fs.existsSync(path.join(cand.worktreePath, 'node_modules')));

    removeCandidate(tmpRepo, cand.worktreePath);
    assert.ok(fs.existsSync(path.join(tmpRepo, 'node_modules', 'marker-pkg', 'index.js')), 'removing a checkout must not touch the shared packages');
  } finally {
    if (oldEnv === undefined) delete process.env.DQ_CANDIDATE_ROOT;
    else process.env.DQ_CANDIDATE_ROOT = oldEnv;
    try { fs.unlinkSync(path.join(outsideRoot, 'node_modules')); } catch { try { fs.rmdirSync(path.join(outsideRoot, 'node_modules')); } catch {} }
    fs.rmSync(outsideRoot, { recursive: true, force: true });
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});