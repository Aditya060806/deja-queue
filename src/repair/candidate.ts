import { git } from './git.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { byCodeUnit } from '../verify/manifest.js';

// Resolved path equality; Windows paths ignore letter case and slash direction.
export function samePath(a: string, b: string): boolean {
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

export function candidatesRoot(repoRoot: string): string {
  return path.resolve(process.env.DQ_CANDIDATE_ROOT || path.resolve(repoRoot, '.private', 'candidates'));
}

export function candidateWorktreePath(repoRoot: string, candidateId: string, root = candidatesRoot(repoRoot)): string {
  if (!/^[A-Za-z0-9_-]+$/.test(candidateId)) {
    throw new Error(`Invalid candidateId: ${candidateId}`);
  }
  return path.resolve(root, candidateId);
}

// Tirion resolves a workspace whose path has non-ASCII characters to a different spelling and then
// treats every file in it as outside the workspace, so a real repair cannot read the worker.
export function candidateRootProblem(repoRoot: string): string | null {
  const root = candidatesRoot(repoRoot);
  return /[^\x20-\x7E]/.test(root)
    ? `Candidate folder ${root} has non-ASCII characters, which Tirion cannot work in. Set DQ_CANDIDATE_ROOT to an ASCII folder such as D:\\dq-work\\candidates.`
    : null;
}

// Node finds packages by walking up from a checkout. A candidate root outside the repository gets one
// link to the repository's node_modules beside the checkouts, never inside one, so removing a
// checkout can never reach the shared packages.
function ensureModuleLink(repoRoot: string, root: string): void {
  const rel = path.relative(path.resolve(repoRoot), root);
  if (rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)) return;
  const link = path.join(root, 'node_modules');
  if (fs.existsSync(link)) return;
  fs.mkdirSync(root, { recursive: true });
  fs.symlinkSync(path.resolve(repoRoot, 'node_modules'), link, process.platform === 'win32' ? 'junction' : 'dir');
}

export function createCandidate(options: { repoRoot: string; baseRevision: string; candidateId: string; candidateRoot?: string }): { worktreePath: string; baseRevision: string; reused: boolean } {
  const { repoRoot, baseRevision, candidateId, candidateRoot } = options;
  const worktreePath = candidateWorktreePath(repoRoot, candidateId, candidateRoot);
  const gitDir = path.join(worktreePath, '.git');
  
  if (fs.existsSync(gitDir)) {
    try {
      const registered = git(['worktree', 'list', '--porcelain'], { cwd: repoRoot, encoding: 'utf8' })
        .split(/\r?\n/)
        .filter(line => line.startsWith('worktree '))
        .map(line => line.slice('worktree '.length).trim());
      if (!registered.some(p => samePath(p, worktreePath))) {
        throw new Error(`Refusing to reuse candidate ${candidateId} at ${worktreePath}: not a managed worktree`);
      }

      const commonDirWorktree = git(['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: worktreePath, encoding: 'utf8' }).trim();
      const commonDirRepo = git(['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: repoRoot, encoding: 'utf8' }).trim();
      if (!samePath(commonDirWorktree, commonDirRepo)) {
        throw new Error(`Refusing to reuse candidate ${candidateId} at ${worktreePath}: git common dir mismatch`);
      }
      
      const head = git(['rev-parse', 'HEAD'], { cwd: worktreePath, encoding: 'utf8' }).trim();
      if (head !== baseRevision) {
        const headParent = git(['rev-parse', 'HEAD^'], { cwd: worktreePath, encoding: 'utf8' }).trim();
        if (headParent !== baseRevision) {
          throw new Error(`Refusing to reuse candidate ${candidateId} at ${worktreePath}: HEAD mismatch`);
        }
      }
      
      return { worktreePath, baseRevision, reused: true };
    } catch (e) {
      if (e instanceof Error && e.message.includes('Refusing')) throw e;
      throw new Error(`Refusing to reuse candidate ${candidateId} at ${worktreePath}: git could not read the checkout`);
    }
  }

  fs.mkdirSync(path.dirname(worktreePath), { recursive: true });
  ensureModuleLink(repoRoot, path.dirname(worktreePath));
  git(['worktree', 'add', '--detach', worktreePath, baseRevision], {
    cwd: repoRoot,
    encoding: 'utf8'
  });

  return { worktreePath, baseRevision, reused: false };
}

export function inspectCandidate(worktreePath: string, baseRevision: string): { changedPaths: string[]; diff: string; diffSha256: string } {
  git(['add', '--intent-to-add', '--all'], {
    cwd: worktreePath,
    encoding: 'utf8'
  });

  const rawDiff = git(['diff', '--no-color', '--no-ext-diff', baseRevision], {
    cwd: worktreePath,
    encoding: 'utf8'
  });

  const rawPaths = git(['diff', '--name-only', baseRevision], {
    cwd: worktreePath,
    encoding: 'utf8'
  });

  const changedPaths = rawPaths
    .split(/\r?\n/)
    .map(p => p.trim())
    .filter(Boolean)
    .sort(byCodeUnit);

  // Normalize diff to LF line endings
  const diff = rawDiff.replace(/\r\n/g, '\n');
  const diffSha256 = crypto.createHash('sha256').update(diff, 'utf8').digest('hex');

  return { changedPaths, diff, diffSha256 };
}

export function commitCandidate(worktreePath: string, message: string): string {
  git(['add', '--all'], {
    cwd: worktreePath,
    encoding: 'utf8'
  });

  git(['commit', '-m', message], {
    cwd: worktreePath,
    encoding: 'utf8'
  });

  const commitSha = git(['rev-parse', 'HEAD'], {
    cwd: worktreePath,
    encoding: 'utf8'
  }).trim();

  return commitSha;
}

export function removeCandidate(repoRoot: string, worktreePath: string): void {
  try {
    git(['worktree', 'remove', '--force', worktreePath], {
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
