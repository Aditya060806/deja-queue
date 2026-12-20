import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import util from 'node:util';
import { spawnSync } from 'node:child_process';
import { buildScenario, ScenarioId } from '../experiments/scenarios.js';
import { hashVerificationFiles, compareManifests } from './manifest.js';
import { candidateWorktreePath, samePath } from '../repair/candidate.js';
import { checkChangedPaths } from '../repair/paths.js';
import { safeChildEnv } from '../worker/invoice-worker.js';
import { git as gitRepair } from '../repair/git.js';

export interface SuiteStep { exitCode: number | null; tail: string }
export interface SuiteResult { typecheck: SuiteStep; tests: SuiteStep; reproduce: SuiteStep; suiteExitCode: number | null }

function sha256(bytes: Buffer): string {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function git(cwd: string, args: string[]): string {
  return gitRepair(args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim();
}

// Runs the repository's own checks inside a candidate checkout, without API keys or DQ_ overrides.
// A step that could not run has exitCode null, and then the whole suite is null: never a pass.
export function runSuite(worktreePath: string, repoRoot: string): SuiteResult {
  const env = safeChildEnv();
  for (const key of Object.keys(env)) {
    if (key.startsWith('DQ_')) delete env[key];
  }
  const run = (args: string[]): SuiteStep => {
    const res = spawnSync(process.execPath, args, { cwd: worktreePath, env, encoding: 'utf8', timeout: 900_000, windowsHide: true });
    const lines = `${res.stdout ?? ''}${res.stderr ?? ''}`.split(/\r?\n/);
    return { exitCode: res.error ? null : res.status, tail: lines.slice(-40).join('\n') };
  };
  const typecheck = run([path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc'), '--noEmit', '-p', 'tsconfig.json']);
  const tests = run(['--test', '--test-concurrency=1', '--import', 'tsx', 'tests/*.test.ts']);
  const reproduce = run(['--import', 'tsx', 'sample/worker/faulty-reproduce.ts']);
  const codes = [typecheck.exitCode, tests.exitCode, reproduce.exitCode];
  const suiteExitCode = codes.includes(null) ? null : (codes.find(code => code !== 0) ?? 0);
  return { typecheck, tests, reproduce, suiteExitCode };
}

// The frozen case must still be the bytes and the definition the experiment recorded.
export function caseEvidenceProblems(caseDir: string, experiment: { caseSha256: string; scenario: ScenarioId; seed: number }): string[] {
  try {
    const bytes = fs.readFileSync(path.join(caseDir, 'case.json'));
    const digest = sha256(bytes);
    const saved = fs.readFileSync(path.join(caseDir, 'case.sha256'), 'utf8').trim();
    const sameDefinition = util.isDeepStrictEqual(JSON.parse(bytes.toString('utf8')), buildScenario(experiment.scenario, experiment.seed));
    return digest === saved && digest === experiment.caseSha256 && sameDefinition ? [] : ['case definition changed'];
  } catch {
    return ['case definition changed'];
  }
}

// A proposed candidate must be exactly one clean commit on the pinned base, at the expected path,
// touching only allowed paths, and its saved diff must be unchanged.
export function candidateEvidenceProblems(opts: {
  repoRoot: string;
  baseRevision: string;
  requestId: string;
  candidateWorktree: string;
  candidateRevision: string;
  diffSha256: string;
  diffPath: string;
  candidateRoot?: string;
}): string[] {
  const problems: string[] = [];
  const expected = candidateWorktreePath(opts.repoRoot, opts.requestId, opts.candidateRoot);
  if (!samePath(opts.candidateWorktree, expected)) problems.push('candidate checkout path differs');
  try {
    if (git(expected, ['rev-parse', 'HEAD']) !== opts.candidateRevision) problems.push('candidate revision differs');
    if (git(expected, ['rev-parse', 'HEAD^']) !== opts.baseRevision) problems.push('candidate is not one commit on the base');
    if (git(expected, ['status', '--porcelain']) !== '') problems.push('candidate checkout has uncommitted changes');
    const committed = git(expected, ['diff', '--name-only', opts.baseRevision, 'HEAD']).split(/\r?\n/).filter(Boolean);
    if (!checkChangedPaths(committed).ok) problems.push('candidate commit edits a path outside the allowlist');
  } catch {
    problems.push('candidate checkout is unreadable');
  }
  if (!fs.existsSync(opts.diffPath) || sha256(fs.readFileSync(opts.diffPath)) !== opts.diffSha256) problems.push('saved diff changed');
  return problems;
}

export function originalEvidenceProblems(originalWorktree: string, baseRevision: string): string[] {
  try {
    const clean = git(originalWorktree, ['status', '--porcelain']) === '';
    return clean && git(originalWorktree, ['rev-parse', 'HEAD']) === baseRevision ? [] : ['original checkout changed'];
  } catch {
    return ['original checkout is unreadable'];
  }
}

// Tests, harness, receiver and every other protected file must be byte-identical to the original.
export function protectedFileProblems(originalWorktree: string, candidateWorktree: string): string[] {
  return compareManifests(hashVerificationFiles(originalWorktree), hashVerificationFiles(candidateWorktree)).intact
    ? []
    : ['protected files differ from the original'];
}
