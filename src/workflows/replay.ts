import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { assertCaseId, assertAttempt } from './campaign-tools.js';
import { createCandidate, removeCandidate } from '../repair/candidate.js';
import { runScenario, ScenarioDefinition, ScenarioObservation } from '../experiments/scenarios.js';

export interface ReplaySide {
  verdict: ScenarioObservation['verdict'];
  invoices: ScenarioObservation['invoices'];
  deliveries: ScenarioObservation['deliveries'];
}

export interface ReplayResult {
  runId: string;
  caseId: string;
  attempt: number;
  baseRevision: string;
  diffSha256: string;
  original: ReplaySide;
  patched: ReplaySide;
  reproduced: boolean;
  repaired: boolean;
}

function sha256(file: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function side(obs: ScenarioObservation): ReplaySide {
  return { verdict: obs.verdict, invoices: obs.invoices, deliveries: obs.deliveries };
}

// Reproduces a case's before and after from the committed public evidence alone, with no model:
// the frozen case on the original revision, and on that revision with the saved patch applied.
export async function replayCase(repoRoot: string, req: { runId: string; caseId: string; attempt?: number }, opts: { keep?: boolean } = {}): Promise<ReplayResult> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(req.runId)) throw new Error(`Invalid runId: ${req.runId}`);
  assertCaseId(req.caseId);
  if (req.attempt !== undefined) assertAttempt(req.attempt);

  const caseDir = path.join(repoRoot, 'runs', req.runId, 'cases', req.caseId);
  const need = (name: string) => {
    const file = path.join(caseDir, name);
    if (!fs.existsSync(file)) throw new Error(`Missing evidence file: runs/${req.runId}/cases/${req.caseId}/${name}`);
    return file;
  };
  const receipt = JSON.parse(fs.readFileSync(need('receipt.json'), 'utf8'));
  const attempt = req.attempt ?? receipt.attempts;
  assertAttempt(attempt);
  const caseFile = need('case.json');
  if (sha256(caseFile) !== fs.readFileSync(need('case.sha256'), 'utf8').trim()) throw new Error('Evidence changed: case.json');

  const repairFile = path.join(caseDir, `repair-a${attempt}.json`);
  const expectedDiff: string | undefined = fs.existsSync(repairFile)
    ? JSON.parse(fs.readFileSync(repairFile, 'utf8')).diffSha256
    : (attempt === receipt.attempts ? receipt.latest?.diffSha256 : undefined);
  const diffFile = need(`candidate-a${attempt}.diff`);
  if (!expectedDiff || sha256(diffFile) !== expectedDiff) throw new Error(`Evidence changed: candidate-a${attempt}.diff`);

  const baseRevision: string = receipt.originalRevision;
  if (!/^[0-9a-f]{40}$/.test(baseRevision ?? '')) throw new Error('The receipt names no original revision');
  try {
    execFileSync('git', ['cat-file', '-e', `${baseRevision}^{commit}`], { cwd: repoRoot, stdio: 'ignore' });
  } catch {
    throw new Error(`Revision ${baseRevision} is not in this repository; fetch it first`);
  }

  const stamp = Date.now();
  const made: string[] = [];
  try {
    const original = createCandidate({ repoRoot, baseRevision, candidateId: `${req.runId}-${req.caseId}-replay-original-${stamp}` }).worktreePath;
    made.push(original);
    const patched = createCandidate({ repoRoot, baseRevision, candidateId: `${req.runId}-${req.caseId}-replay-patched-${stamp}` }).worktreePath;
    made.push(patched);
    try {
      execFileSync('git', ['apply', '--whitespace=nowarn', diffFile], { cwd: patched, stdio: ['ignore', 'ignore', 'pipe'] });
    } catch {
      throw new Error(`The saved patch does not apply to ${baseRevision}`);
    }
    const changed = execFileSync('git', ['diff', '--name-only'], { cwd: patched, encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
    if (changed.length !== 1 || changed[0] !== 'src/worker/child-worker.ts') throw new Error(`The saved patch changes ${changed.join(', ') || 'nothing'}, not only the worker`);

    const scenario = JSON.parse(fs.readFileSync(caseFile, 'utf8')) as ScenarioDefinition;
    const dbDir = path.join(repoRoot, '.private', 'replay', `${req.runId}-${req.caseId}-${stamp}`);
    const before = await runScenario(scenario, { workerPath: path.join(original, 'src', 'worker', 'child-worker.ts'), dbPath: path.join(dbDir, 'original.db') });
    const after = await runScenario(scenario, { workerPath: path.join(patched, 'src', 'worker', 'child-worker.ts'), dbPath: path.join(dbDir, 'patched.db') });
    return {
      runId: req.runId,
      caseId: req.caseId,
      attempt,
      baseRevision,
      diffSha256: expectedDiff,
      original: side(before),
      patched: side(after),
      reproduced: before.verdict === 'FAIL',
      repaired: after.verdict === 'PASS'
    };
  } finally {
    if (!opts.keep) for (const wt of made) removeCandidate(repoRoot, wt);
  }
}
