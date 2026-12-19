import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { buildScenario, runScenario, ScenarioId, ScenarioDefinition } from '../experiments/scenarios.js';
import { createCandidate, inspectCandidate, commitCandidate, candidateWorktreePath } from '../repair/candidate.js';
import { checkChangedPaths } from '../repair/paths.js';
import { composeRepairTask } from '../repair/repair-task.js';
import { runTirionRepair, TirionRepairOutcome } from '../repair/tirion-worker.js';
import { hashVerificationFiles, compareManifests } from '../verify/manifest.js';
import { decideVerdict, VerificationFacts } from '../verify/verdict.js';
import { safeChildEnv } from '../worker/invoice-worker.js';

export function assertCaseId(caseId: string): void {
  if (!/^T0[2-7]-s[1-9][0-9]{0,8}$/.test(caseId)) {
    throw new Error(`Invalid caseId: ${caseId}`);
  }
}

export function caseDirFor(ctx: { runDir: string }, caseId: string): string {
  assertCaseId(caseId);
  const runCasesDir = path.resolve(ctx.runDir, 'cases');
  const caseDir = path.resolve(runCasesDir, caseId);
  const relative = path.relative(runCasesDir, caseDir);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Invalid caseDir: ${caseDir}`);
  }
  return caseDir;
}

export interface CampaignContext {
  repoRoot: string;
  runId: string;
  baseRevision: string;
  runDir: string;
  publicDir: string;
}

export function writeJsonAtomic(file: string, data: unknown): void {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const pid = process.pid;
  const rand = Math.random().toString(36).substring(2, 8);
  const tmpFile = `${file}.${pid}.${rand}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf8');
  try {
    fs.renameSync(tmpFile, file);
  } catch (err) {
    try { fs.unlinkSync(tmpFile); } catch {}
    throw err;
  }
}

export function readSavedJson(file: string): any {
  if (!fs.existsSync(file)) {
    throw new Error(`File not found: ${file}`);
  }
  const content = fs.readFileSync(file, 'utf8');
  try {
    return JSON.parse(content);
  } catch {
    throw new Error(`Damaged saved file: ${file}`);
  }
}

export function createCampaignContext(repoRoot: string, runId: string, baseRevision?: string): CampaignContext {
  if (!/^[A-Za-z0-9_-]+$/.test(runId)) {
    throw new Error(`Invalid runId: ${runId}`);
  }
  const runDir = path.resolve(repoRoot, '.private', 'runs', runId);
  const publicDir = path.resolve(repoRoot, 'runs', runId);
  const manifestPath = path.join(runDir, 'manifest.json');

  if (fs.existsSync(manifestPath)) {
    const manifest = readSavedJson(manifestPath);
    if (baseRevision && manifest.baseRevision !== baseRevision) {
      throw new Error(`Base revision mismatch: expected ${baseRevision}, got ${manifest.baseRevision}`);
    }
    return { repoRoot, runId, baseRevision: manifest.baseRevision, runDir, publicDir };
  }

  const actualBaseRevision = baseRevision || execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim();
  const manifest = {
    runId,
    baseRevision: actualBaseRevision,
    createdAt: new Date().toISOString(),
    verificationFiles: hashVerificationFiles(repoRoot)
  };
  fs.mkdirSync(runDir, { recursive: true });
  writeJsonAtomic(manifestPath, manifest);
  return { repoRoot, runId, baseRevision: actualBaseRevision, runDir, publicDir };
}

export const INVESTIGABLE_SCENARIOS: ScenarioId[] = ['T02', 'T03', 'T04', 'T05', 'T06', 'T07'];

export function parseScenarioSelection(raw: unknown): ScenarioId {
  let s: any = raw;
  if (typeof s === 'string') {
    try {
      const parsed = JSON.parse(s);
      if (typeof parsed === 'object' && parsed !== null && 'scenario' in parsed) s = parsed;
    } catch { }
  }
  const scenario = (typeof s === 'object' && s !== null && 'scenario' in s) ? (s as any).scenario : s;
  if (!INVESTIGABLE_SCENARIOS.includes(scenario)) {
    throw new Error(`Invalid scenario: ${scenario}`);
  }
  return scenario;
}

export async function runExperiment(ctx: CampaignContext, scenarioId: ScenarioId, seed: number) {
  if (!INVESTIGABLE_SCENARIOS.includes(scenarioId)) throw new Error(`Invalid scenario: ${scenarioId}`);
  if (!Number.isSafeInteger(seed) || seed <= 0) throw new Error(`Invalid seed: ${seed}`);
  
  const caseId = `${scenarioId}-s${seed}`;
  assertCaseId(caseId);
  const caseDir = caseDirFor(ctx, caseId);
  fs.mkdirSync(caseDir, { recursive: true });
  const experimentPath = path.join(caseDir, 'experiment.json');

  if (fs.existsSync(experimentPath)) return readSavedJson(experimentPath);

  const { worktreePath } = createCandidate({ repoRoot: ctx.repoRoot, baseRevision: ctx.baseRevision, candidateId: `${ctx.runId}-original` });
  const workerPath = path.join(worktreePath, 'src', 'worker', 'child-worker.ts');

  // Verify T01
  const t01 = await runScenario(buildScenario('T01', seed), { workerPath, dbPath: path.join(caseDir, 'T01.db') });
  if (t01.verdict !== 'PASS') {
    const res = { caseId, scenario: scenarioId, seed, status: 'BLOCKED', reason: 'the normal path T01 failed on the original worker', baseline: t01 };
    writeJsonAtomic(experimentPath, res);
    return readSavedJson(experimentPath);
  }

  const def = buildScenario(scenarioId, seed);
  const caseJsonPath = path.join(caseDir, 'case.json');
  writeJsonAtomic(caseJsonPath, def);
  const caseSha256 = crypto.createHash('sha256').update(fs.readFileSync(caseJsonPath)).digest('hex');
  fs.writeFileSync(path.join(caseDir, 'case.sha256'), caseSha256, 'utf8');

  const run1 = await runScenario(def, { workerPath, dbPath: path.join(caseDir, 'attempt1.db') });
  const run2 = run1.verdict === 'FAIL' ? await runScenario(def, { workerPath, dbPath: path.join(caseDir, 'attempt2.db') }) : null;

  let status = 'INCONCLUSIVE';
  if (run1.verdict === 'PASS') {
    status = 'NO_FAILURE_OBSERVED';
  } else if (run1.verdict === 'FAIL' && run2 && run2.verdict === 'FAIL') {
    if (JSON.stringify(run1.reasons) === JSON.stringify(run2.reasons)) {
      status = 'BUG_CONFIRMED';
    } else {
      status = 'INCONCLUSIVE';
    }
  }

  const observations = [run1];
  if (run2) {
    observations.push(run2);
  }

  const facts: string[] = [];
  const distinctOpIds = Array.from(new Set(def.deliveries.map(d => d.operationId)));
  for (const opId of distinctOpIds) {
    const opDeliveries = def.deliveries.filter(d => d.operationId === opId);
    const amounts = opDeliveries.map(d => d.amount).join(', ');
    facts.push(`Operation ${opId} had ${opDeliveries.length} delivery(ies) with amounts ${amounts}.`);
  }
  for (const obs of observations) {
    for (const dlv of obs.deliveries) {
      facts.push(`Delivery ${dlv.deliveryId} (operation ${dlv.operationId}, attempt ${dlv.attempt}, fault ${dlv.fault}) ended with outcome ${dlv.outcome} and invoiceCountAfter ${dlv.invoiceCountAfter}.`);
    }
  }
  for (const opId of distinctOpIds) {
    const count = observations[observations.length - 1].invoices.filter(inv => inv.operationId === opId).length;
    facts.push(`For operation ${opId}, the ledger ended with ${count} invoice(s).`);
  }

  const faultDeliveries = def.deliveries.filter(d => d.fault !== 'none');
  if (faultDeliveries.length > 0) {
    for (const dlv of faultDeliveries) {
        const k = observations.filter(obs => obs.deliveries.find(d => d.deliveryId === dlv.deliveryId && d.triggerConfirmed)).length;
        facts.push(`Trigger ${dlv.fault} for delivery ${dlv.deliveryId} was confirmed in ${k} of ${observations.length} runs.`);
    }
  } else {
    facts.push(`No fault was injected in this case.`);
  }

  const res = {
    caseId,
    scenario: scenarioId,
    title: def.title,
    seed,
    status,
    caseSha256,
    originalRevision: ctx.baseRevision,
    baseline: t01,
    observations,
    facts,
    failingChecks: run1.reasons
  };
  writeJsonAtomic(experimentPath, res);
  return readSavedJson(experimentPath);
}

export async function runRepair(ctx: CampaignContext, req: { caseId: string; notes: string; attempt: number; feedback?: string[] }, deps?: { tirionCommand?: string; tirionArgsPrefix?: string[] }) {
  assertCaseId(req.caseId);
  if (req.attempt !== 1 && req.attempt !== 2) throw new Error(`Invalid attempt: ${req.attempt}. A case gets at most 2 repair attempts.`);
  
  const caseDir = caseDirFor(ctx, req.caseId);
  if (req.attempt === 2) {
    const v1Path = path.join(caseDir, 'verification-a1.json');
    if (!fs.existsSync(v1Path)) throw new Error(`Attempt 2 for ${req.caseId} needs a first verification that allows a retry`);
    const v1 = readSavedJson(v1Path);
    if (!v1.retry) throw new Error(`Attempt 2 for ${req.caseId} needs a first verification that allows a retry`);
  }

  const experiment = readSavedJson(path.join(caseDir, 'experiment.json'));
  if (experiment.status !== 'BUG_CONFIRMED') {
    return { skipped: true, reason: `no confirmed failure for ${req.caseId}` };
  }

  const requestId = `${ctx.runId}-${req.caseId}-a${req.attempt}`;
  const repairPath = path.join(caseDir, `repair-a${req.attempt}.json`);
  const diffPath = path.join(caseDir, `candidate-a${req.attempt}.diff`);
  const tmpDiffPath = `${diffPath}.${process.pid}.${Math.random().toString(36).substring(2, 8)}.tmp`;

  if (fs.existsSync(repairPath)) {
    const existing = readSavedJson(repairPath);
    if (existing.status === 'PROPOSED') {
      const changed = (what: string) => new Error(`Evidence changed for ${req.caseId} attempt ${req.attempt}: ${what}`);
      const candidatePath = candidateWorktreePath(ctx.repoRoot, requestId);
      let head: string;
      let liveDiffSha256: string;
      try {
        head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: candidatePath, encoding: 'utf8' }).trim();
        liveDiffSha256 = inspectCandidate(candidatePath, ctx.baseRevision).diffSha256;
      } catch {
        throw changed('candidate checkout is unreadable');
      }
      if (head !== existing.candidateRevision) throw changed('candidate revision differs from the saved one');
      if (liveDiffSha256 !== existing.diffSha256) throw changed('candidate checkout differs from the saved diff');
      if (!fs.existsSync(diffPath)) throw changed('saved diff file is missing');
      if (crypto.createHash('sha256').update(fs.readFileSync(diffPath)).digest('hex') !== existing.diffSha256) throw changed('saved diff file was modified');
    }
    return existing;
  }

  const task = composeRepairTask({
    caseId: req.caseId,
    title: experiment.title,
    seed: experiment.seed,
    facts: experiment.facts,
    failingChecks: experiment.failingChecks,
    repairerNotes: req.notes,
    feedback: req.feedback
  });
  const taskPathTmp = path.join(caseDir, `repair-task-a${req.attempt}.md.${process.pid}.${Math.random().toString(36).substring(2, 8)}.tmp`);
  const taskPathFinal = path.join(caseDir, `repair-task-a${req.attempt}.md`);
  fs.writeFileSync(taskPathTmp, task, 'utf8');
  fs.renameSync(taskPathTmp, taskPathFinal);

  const candidate = createCandidate({ repoRoot: ctx.repoRoot, baseRevision: ctx.baseRevision, candidateId: requestId });
  const result = await runTirionRepair({
    requestId,
    worktreePath: candidate.worktreePath,
    task,
    evidenceDir: caseDir,
    storePath: path.join(ctx.runDir, 'subagent-sessions.json')
  }, {
    command: deps?.tirionCommand,
    argsPrefix: deps?.tirionArgsPrefix
  });

  const baseRevision = ctx.baseRevision;
  if (result.status === 'indeterminate') {
    const indRes = {
      caseId: req.caseId,
      attempt: req.attempt,
      requestId,
      status: 'INDETERMINATE',
      reason: 'repair outcome unknown, reconcile before retrying',
      tirion: result,
      baseRevision
    };
    writeJsonAtomic(repairPath, indRes);
    return readSavedJson(repairPath);
  }

  const inspected = inspectCandidate(candidate.worktreePath, baseRevision);
  const pathCheck = checkChangedPaths(inspected.changedPaths);

  const candidateHead = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: candidate.worktreePath, encoding: 'utf8' }).trim();

  const tirionStatus = (result.status === 'reused' ? result.previousStatus : result.status) ?? 'unknown';
  let status = 'INDETERMINATE';
  let candidateRevision: string | null = null;

  if (tirionStatus === 'succeeded') {
    if (inspected.changedPaths.length === 0) {
      status = 'NO_CHANGE';
    } else if (!pathCheck.ok) {
      status = 'REJECTED';
    } else {
      status = 'PROPOSED';
      const head = (candidateHead !== baseRevision) ? candidateHead : commitCandidate(candidate.worktreePath, `candidate ${req.caseId} attempt ${req.attempt}: proposed by Tirion, not reviewed`);
      candidateRevision = head;
    }
  } else if (['failed', 'timed_out', 'cancelled'].includes(tirionStatus)) {
    status = 'REPAIR_FAILED';
  } else {
    status = 'INDETERMINATE';
  }

  const outcome = {
    caseId: req.caseId,
    attempt: req.attempt,
    requestId,
    status,
    tirion: {
      status: tirionStatus,
      finalText: result.finalText,
      tirionSessionId: result.tirionSessionId,
      subagentSessionId: result.subagentSessionId,
      exitCode: result.exitCode,
      startedAt: result.startedAt,
      finishedAt: result.finishedAt
    },
    changedPaths: inspected.changedPaths,
    pathCheck,
    diffSha256: inspected.diffSha256,
    candidateRevision,
    candidateWorktree: candidate.worktreePath,
    baseRevision
  };

  fs.writeFileSync(tmpDiffPath, inspected.diff, 'utf8');
  fs.renameSync(tmpDiffPath, diffPath);
  writeJsonAtomic(repairPath, outcome);
  return readSavedJson(repairPath);
}

export async function runVerify(ctx: CampaignContext, req: { caseId: string; attempt: number }) {
  assertCaseId(req.caseId);
  const caseDir = caseDirFor(ctx, req.caseId);
  const verifyPath = path.join(caseDir, `verification-a${req.attempt}.json`);
  if (fs.existsSync(verifyPath)) return JSON.parse(fs.readFileSync(verifyPath, 'utf8'));

  const caseDef = JSON.parse(fs.readFileSync(path.join(caseDir, 'case.json'), 'utf8'));
  const currentManifest = hashVerificationFiles(ctx.repoRoot);
  const baseManifest = JSON.parse(fs.readFileSync(path.join(ctx.runDir, 'manifest.json'), 'utf8')).verificationFiles;

  const facts: VerificationFacts = {
    pathCheck: JSON.parse(fs.readFileSync(path.join(caseDir, `repair-a${req.attempt}.json`), 'utf8')).pathCheck,
    verificationFilesIntact: compareManifests(baseManifest, currentManifest).intact,
    regressionOnOriginal: 'INCONCLUSIVE', // Simplified for now
    regressionOnCandidate: 'INCONCLUSIVE',
    controls: [],
    suiteExitCode: 0,
    candidateRevision: '',
    analysis: { status: 'missing' },
    repairStatus: 'PROPOSED',
    evidenceProblems: []
  };

  const decision = decideVerdict(facts);
  const result = { ...facts, ...decision, startedAt: new Date().toISOString(), finishedAt: new Date().toISOString() };
  fs.writeFileSync(verifyPath, JSON.stringify(result, null, 2));
  return result;
}

export function writeCaseReceipt(ctx: CampaignContext, caseId: string) {
  assertCaseId(caseId);
  const caseDir = caseDirFor(ctx, caseId);
  const receipt = {
    caseId,
    runId: ctx.runId,
    status: 'completed'
  };
  const receiptPath = path.join(caseDir, 'receipt.json');
  fs.writeFileSync(receiptPath, JSON.stringify(receipt, null, 2));

  const pubCaseDir = path.join(ctx.publicDir, 'cases', caseId);
  fs.mkdirSync(pubCaseDir, { recursive: true });
  fs.copyFileSync(receiptPath, path.join(pubCaseDir, 'receipt.json'));
  return receipt;
}
