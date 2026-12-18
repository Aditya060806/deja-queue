import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function createCandidate(options: { repoRoot: string; baseRevision: string; candidateId: string }): { worktreePath: string; baseRevision: string; reused: boolean } {
  const { repoRoot, baseRevision, candidateId } = options;
  if (!/^[A-Za-z0-9_-]+$/.test(candidateId)) {
    throw new Error(`Invalid candidateId: ${candidateId}`);
  }

  const candidatesRoot = process.env.DQ_CANDIDATE_ROOT || path.resolve(repoRoot, '.private', 'candidates');
  const worktreePath = path.resolve(candidatesRoot, candidateId);
  const gitDir = path.join(worktreePath, '.git');
  if (fs.existsSync(gitDir)) {
    return { worktreePath, baseRevision, reused: true };
  }

  fs.mkdirSync(path.dirname(worktreePath), { recursive: true });
  execFileSync('git', ['worktree', 'add', '--detach', worktreePath, baseRevision], {
    cwd: repoRoot,
    encoding: 'utf8'
  });

  return { worktreePath, baseRevision, reused: false };
}

export function inspectCandidate(worktreePath: string, baseRevision: string): { changedPaths: string[]; diff: string; diffSha256: string } {
  execFileSync('git', ['add', '--intent-to-add', '--all'], {
    cwd: worktreePath,
    encoding: 'utf8'
  });

  const rawDiff = execFileSync('git', ['diff', '--no-color', '--no-ext-diff', baseRevision], {
    cwd: worktreePath,
    encoding: 'utf8'
  });

  const rawPaths = execFileSync('git', ['diff', '--name-only', baseRevision], {
    cwd: worktreePath,
    encoding: 'utf8'
  });

  const changedPaths = rawPaths
    .split(/\r?\n/)
    .map(p => p.trim())
    .filter(Boolean)
    .sort();

  // Normalize diff to LF line endings
  const diff = rawDiff.replace(/\r\n/g, '\n');
  const diffSha256 = crypto.createHash('sha256').update(diff, 'utf8').digest('hex');

  return { changedPaths, diff, diffSha256 };
}

export function commitCandidate(worktreePath: string, message: string): string {
  execFileSync('git', ['add', '--all'], {
    cwd: worktreePath,
    encoding: 'utf8'
  });

  execFileSync('git', ['commit', '-m', message], {
    cwd: worktreePath,
    encoding: 'utf8'
  });

  const commitSha = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: worktreePath,
    encoding: 'utf8'
  }).trim();

  return commitSha;
}

export function removeCandidate(repoRoot: string, worktreePath: string): void {
  try {
    execFileSync('git', ['worktree', 'remove', '--force', worktreePath], {
      cwd: repoRoot,
      encoding: 'utf8'
    });
  } catch {
    // Fallback rm if git worktree remove fails or path issues
    if (fs.existsSync(worktreePath)) {
      fs.rmSync(worktreePath, { recursive: true, force: true });
    }
  }
}
