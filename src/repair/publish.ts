import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { gitExecutable } from './git.js';

export type CommandResult = { status: number | null; stdout: string; stderr: string };
export type CommandRunner = (command: string, args: string[], cwd: string) => CommandResult;

// git runs from the absolute path src/repair/git.ts resolves, like every other git call.
export const defaultRunner: CommandRunner = (command, args, cwd) => {
  const result = spawnSync(command === 'git' ? gitExecutable() : command, args, {
    cwd,
    encoding: 'utf8',
    timeout: 120000,
    windowsHide: true,
  });
  return {
    status: result.error ? null : result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
  };
};

export const SECRET_PATTERNS = [
  /AIza[0-9A-Za-z_-]{35}/,
  /AQ\.[0-9A-Za-z_-]{40,}/,
  /gh[pousr]_[A-Za-z0-9]{36,}/,
  /sq[pua]_[0-9a-f]{40}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /(api[_-]?key|secret|password|token)\s*[:=]\s*['"][^'"\s]{8,}['"]/i,
];

export async function publishCandidate(
  opts: {
    repoRoot: string;
    runId: string;
    caseId: string;
    attempt: number;
    baseRevision: string;
    candidateRevision: string;
    diffText: string;
    title: string;
    body: string;
    bodyFile: string;
  },
  run: CommandRunner = defaultRunner
) {
  const { repoRoot, caseId, attempt, runId, baseRevision, candidateRevision, diffText, title, body, bodyFile } = opts;

  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test(diffText) || pattern.test(title) || pattern.test(body)) {
      throw new Error(`Refusing to publish ${caseId} attempt ${attempt}: the change matches a secret pattern`);
    }
  }

  const branch = `candidate/${runId}-${caseId}-a${attempt}`;

  // git fetch origin main
  let res = run('git', ['fetch', 'origin', 'main'], repoRoot);
  if (res.status !== 0) throw new Error(`git fetch failed: ${res.stderr.split('\n')[0]}`);

  // git merge-base --is-ancestor
  res = run('git', ['merge-base', '--is-ancestor', baseRevision, 'origin/main'], repoRoot);
  if (res.status !== 0) throw new Error(`base revision ${baseRevision} is not on origin/main; push main first`);

  // git ls-remote
  res = run('git', ['ls-remote', 'origin', `refs/heads/${branch}`], repoRoot);
  if (res.status !== 0) throw new Error(`git ls-remote failed: ${res.stderr.split('\n')[0]}`);
  
  if (res.stdout.trim() !== '') {
    const sha = res.stdout.trim().split(/\s+/)[0];
    if (sha !== candidateRevision) {
        throw new Error(`remote branch ${branch} already exists at another revision: ${sha}`);
    }
  } else {
    // git push
    res = run('git', ['push', 'origin', `${candidateRevision}:refs/heads/${branch}`], repoRoot);
    if (res.status !== 0) throw new Error(`git push failed: ${res.stderr.split('\n')[0]}`);
  }

  // gh pr list
  res = run('gh', ['pr', 'list', '--head', branch, '--state', 'all', '--json', 'number,url', '--limit', '1'], repoRoot);
  if (res.status !== 0) throw new Error(`gh pr list failed: ${res.stderr.split('\n')[0]}`);

  const prData = JSON.parse(res.stdout || '[]');
  let prNumber: number;
  let prUrl: string;

  if (prData.length > 0) {
    prNumber = prData[0].number;
    prUrl = prData[0].url;
  } else {
    // gh pr create
    fs.writeFileSync(bodyFile, body, 'utf8');
    
    res = run('gh', ['pr', 'create', '--draft', '--base', 'main', '--head', branch, '--title', title, '--body-file', bodyFile], repoRoot);
    if (res.status !== 0) throw new Error(`gh pr create failed: ${res.stderr.split('\n')[0]}`);

    const match = res.stdout.match(/\/pull\/(\d+)/);
    if (!match) throw new Error(`could not parse PR number from output: ${res.stdout}`);
    prNumber = Number.parseInt(match[1], 10);
    prUrl = res.stdout.trim();
  }

  return { branch, revision: candidateRevision, prNumber, prUrl, publishedAt: new Date().toISOString() };
}
