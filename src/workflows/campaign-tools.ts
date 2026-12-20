import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { buildScenario, runScenario, ScenarioId, ScenarioDefinition, ScenarioObservation } from '../experiments/scenarios.js';
import { createCandidate, inspectCandidate, commitCandidate, candidateWorktreePath, candidatesRoot } from '../repair/candidate.js';
import { git } from '../repair/git.js';
import { checkChangedPaths } from '../repair/paths.js';
import { composeRepairTask } from '../repair/repair-task.js';
import { runTirionRepair } from '../repair/tirion-worker.js';
import { hashVerificationFiles, compareManifests, byCodeUnit } from '../verify/manifest.js';
import { requestLogFacts } from '../verify/request-log.js';
import { decideVerdict, VerificationFacts, AnalysisResult, REQUIRED_CONTROL_IDS } from '../verify/verdict.js';
import { caseEvidenceProblems, candidateEvidenceProblems, originalEvidenceProblems, protectedFileProblems, runSuite, SuiteResult } from '../verify/checks.js';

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
  candidateRoot?: string;
}

export function writeJsonAtomic(file: string, data: unknown): void {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const pid = process.pid;
  const rand = crypto.randomBytes(4).toString('hex');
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
    const candidateRoot = (typeof manifest.candidateRoot === 'string' && manifest.candidateRoot.trim()) ? manifest.candidateRoot : candidatesRoot(repoRoot);
    return { repoRoot, runId, baseRevision: manifest.baseRevision, runDir, publicDir, candidateRoot };
  }

  const actualBaseRevision = baseRevision || git(['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim();
  const candidateRoot = candidatesRoot(repoRoot);
  const manifest = {
    runId,
    baseRevision: actualBaseRevision,
    candidateRoot,
    createdAt: new Date().toISOString(),
    verificationFiles: hashVerificationFiles(repoRoot)
  };
  fs.mkdirSync(runDir, { recursive: true });
  writeJsonAtomic(manifestPath, manifest);
  return { repoRoot, runId, baseRevision: actualBaseRevision, runDir, publicDir, candidateRoot };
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

// The facts the repairer and Tirion read about an experiment, from its observations only. A case
// runs twice: a delivery both runs observed alike is one fact, and runs that disagree are named.
export function experimentFacts(def: ScenarioDefinition, observations: ScenarioObservation[]): string[] {
  const facts: string[] = [];
  const distinctOpIds = Array.from(new Set(def.deliveries.map(d => d.operationId)));
  for (const opId of distinctOpIds) {
    const opDeliveries = def.deliveries.filter(d => d.operationId === opId);
    const amounts = opDeliveries.map(d => d.amount).join(', ');
    facts.push(`Operation ${opId} had ${opDeliveries.length} delivery(ies) with amounts ${amounts}.`);
  }
  const describe = (dlv: ScenarioObservation['deliveries'][number]) =>
    `delivery ${dlv.deliveryId} (operation ${dlv.operationId}, attempt ${dlv.attempt}, fault ${dlv.fault}) ended with outcome ${dlv.outcome} and invoiceCountAfter ${dlv.invoiceCountAfter}`;
  const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
  const deliveries = Math.max(0, ...observations.map(obs => obs.deliveries.length));
  for (let i = 0; i < deliveries; i++) {
    const seen = observations.map(obs => (obs.deliveries[i] ? describe(obs.deliveries[i]) : null));
    const first = seen[0];
    if (observations.length === 1) {
      if (first !== null) facts.push(`${sentence(first)}.`);
    } else if (first !== null && seen.every(text => text === first)) {
      facts.push(`${sentence(first)} in ${observations.length === 2 ? 'both' : `all ${observations.length}`} runs.`);
    } else {
      seen.forEach((text, run) => { if (text !== null) facts.push(`Run ${run + 1}: ${text}.`); });
    }
  }
  for (const opId of distinctOpIds) {
    const count = observations[observations.length - 1].invoices.filter(inv => inv.operationId === opId).length;
    facts.push(`For operation ${opId}, the ledger ended with ${count} invoice(s).`);
  }
  facts.push(...requestLogFacts(observations[observations.length - 1]));

  const faultDeliveries = def.deliveries.filter(d => d.fault !== 'none');
  if (faultDeliveries.length > 0) {
    for (const dlv of faultDeliveries) {
      const k = observations.filter(obs => obs.deliveries.find(d => d.deliveryId === dlv.deliveryId && d.triggerConfirmed)).length;
      facts.push(`Trigger ${dlv.fault} for delivery ${dlv.deliveryId} was confirmed in ${k} of ${observations.length} runs.`);
    }
  } else {
    facts.push(`No fault was injected in this case.`);
  }
  return facts;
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

  const { worktreePath } = createCandidate({ repoRoot: ctx.repoRoot, baseRevision: ctx.baseRevision, candidateId: `${ctx.runId}-original`, candidateRoot: ctx.candidateRoot });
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

  const facts = experimentFacts(def, observations);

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
  assertAttempt(req.attempt);
  
  const caseDir = caseDirFor(ctx, req.caseId);
  if (req.attempt === 2) {
    const v1Path = path.join(caseDir, 'verification-a1.json');
    const d1Path = path.join(caseDir, 'decision-a1.json');
    if (!fs.existsSync(v1Path)) throw new Error(`Attempt 2 for ${req.caseId} needs a first verification that allows a retry`);
    const d1 = fs.existsSync(d1Path) ? readSavedJson(d1Path) : null;
    const v1 = readSavedJson(v1Path);
    if (!(d1?.retry ?? v1.retry)) throw new Error(`Attempt 2 for ${req.caseId} needs a first verification that allows a retry`);
  }

  const experiment = readSavedJson(path.join(caseDir, 'experiment.json'));
  if (experiment.status !== 'BUG_CONFIRMED') {
    return { skipped: true, reason: `no confirmed failure for ${req.caseId}` };
  }

  const requestId = `${ctx.runId}-${req.caseId}-a${req.attempt}`;
  const repairPath = path.join(caseDir, `repair-a${req.attempt}.json`);
  const diffPath = path.join(caseDir, `candidate-a${req.attempt}.diff`);
  const tmpDiffPath = `${diffPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;

  if (fs.existsSync(repairPath)) {
    const existing = readSavedJson(repairPath);
    if (existing.status === 'PROPOSED') {
      const changed = (what: string) => new Error(`Evidence changed for ${req.caseId} attempt ${req.attempt}: ${what}`);
      const candidatePath = candidateWorktreePath(ctx.repoRoot, requestId, ctx.candidateRoot);
      let head: string;
      let liveDiffSha256: string;
      try {
        head = git(['rev-parse', 'HEAD'], { cwd: candidatePath, encoding: 'utf8' }).trim();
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
  const taskPathTmp = path.join(caseDir, `repair-task-a${req.attempt}.md.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  const taskPathFinal = path.join(caseDir, `repair-task-a${req.attempt}.md`);
  fs.writeFileSync(taskPathTmp, task, 'utf8');
  fs.renameSync(taskPathTmp, taskPathFinal);

  const candidate = createCandidate({ repoRoot: ctx.repoRoot, baseRevision: ctx.baseRevision, candidateId: requestId, candidateRoot: ctx.candidateRoot });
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

  const candidateHead = git(['rev-parse', 'HEAD'], { cwd: candidate.worktreePath, encoding: 'utf8' }).trim();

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

export function assertAttempt(attempt: number): void {
  if (attempt !== 1 && attempt !== 2) throw new Error(`Invalid attempt: ${attempt}. A case gets at most 2 repair attempts.`);
}

interface ControlResult { id: string; verdict: 'PASS' | 'FAIL' | 'INCONCLUSIVE'; reasons: string[] }

function savedAnalysis(caseDir: string, attempt: number): AnalysisResult {
  const file = path.join(caseDir, `analysis-a${attempt}.json`);
  return fs.existsSync(file) ? readSavedJson(file) : { status: 'missing' };
}

// Independent verification of one repair attempt. Every behavioural fact is observed here with the
// trusted harness; anything that did not run stays null or empty and can never count as a pass.
export async function runVerify(ctx: CampaignContext, req: { caseId: string; attempt: number }) {
  assertCaseId(req.caseId);
  assertAttempt(req.attempt);
  const caseDir = caseDirFor(ctx, req.caseId);
  const verifyPath = path.join(caseDir, `verification-a${req.attempt}.json`);
  if (fs.existsSync(verifyPath)) return readSavedJson(verifyPath);

  const startedAt = new Date().toISOString();
  const experiment = readSavedJson(path.join(caseDir, 'experiment.json'));
  const repair = readSavedJson(path.join(caseDir, `repair-a${req.attempt}.json`));
  const proposed = repair.status === 'PROPOSED';
  const original = createCandidate({ repoRoot: ctx.repoRoot, baseRevision: ctx.baseRevision, candidateId: `${ctx.runId}-original`, candidateRoot: ctx.candidateRoot }).worktreePath;
  const candidateChecks = () => candidateEvidenceProblems({
    repoRoot: ctx.repoRoot,
    baseRevision: ctx.baseRevision,
    requestId: repair.requestId,
    candidateWorktree: repair.candidateWorktree,
    candidateRevision: repair.candidateRevision,
    diffSha256: repair.diffSha256,
    diffPath: path.join(caseDir, `candidate-a${req.attempt}.diff`),
    candidateRoot: ctx.candidateRoot
  });

  const evidenceProblems = [
    ...caseEvidenceProblems(caseDir, experiment),
    ...originalEvidenceProblems(original, ctx.baseRevision),
    ...(proposed ? [...candidateChecks(), ...protectedFileProblems(original, repair.candidateWorktree)] : [])
  ];
  const verificationFilesIntact = compareManifests(readSavedJson(path.join(ctx.runDir, 'manifest.json')).verificationFiles, hashVerificationFiles(ctx.repoRoot)).intact;

  const regression: { original: ScenarioObservation | null; candidate: ScenarioObservation | null } = { original: null, candidate: null };
  const controls: ControlResult[] = [];
  const originalControls: ControlResult[] = [];
  let suite: SuiteResult | null = null;

  if (proposed && evidenceProblems.length === 0) {
    const verifyDir = path.join(caseDir, `verify-a${req.attempt}-${Date.now()}`);
    const workers = {
      original: path.join(original, 'src', 'worker', 'child-worker.ts'),
      candidate: path.join(repair.candidateWorktree, 'src', 'worker', 'child-worker.ts')
    };
    const frozen = readSavedJson(path.join(caseDir, 'case.json')) as ScenarioDefinition;
    regression.original = await runScenario(frozen, { workerPath: workers.original, dbPath: path.join(verifyDir, 'original-case.db') });
    regression.candidate = await runScenario(frozen, { workerPath: workers.candidate, dbPath: path.join(verifyDir, 'candidate-case.db') });
    for (const id of REQUIRED_CONTROL_IDS) {
      const def = buildScenario(id as ScenarioId, experiment.seed + 1);
      const onCandidate = await runScenario(def, { workerPath: workers.candidate, dbPath: path.join(verifyDir, `candidate-${id}.db`) });
      const onOriginal = await runScenario(def, { workerPath: workers.original, dbPath: path.join(verifyDir, `original-${id}.db`) });
      controls.push({ id, verdict: onCandidate.verdict, reasons: onCandidate.reasons });
      originalControls.push({ id, verdict: onOriginal.verdict, reasons: onOriginal.reasons });
    }
    suite = runSuite(repair.candidateWorktree, ctx.repoRoot);
    // The suite must leave the candidate exactly as it was proposed.
    for (const problem of candidateChecks()) {
      if (!evidenceProblems.includes(problem)) evidenceProblems.push(problem);
    }
  }

  const behaviourRan = regression.original !== null && regression.candidate !== null;
  const facts: VerificationFacts = {
    pathCheck: repair.pathCheck ?? checkChangedPaths([]),
    verificationFilesIntact,
    regressionOnOriginal: behaviourRan ? regression.original!.verdict : (experiment.status === 'BUG_CONFIRMED' ? 'FAIL' : 'INCONCLUSIVE'),
    regressionOnCandidate: behaviourRan ? regression.candidate!.verdict : 'INCONCLUSIVE',
    controls,
    suiteExitCode: suite ? suite.suiteExitCode : null,
    candidateRevision: repair.candidateRevision ?? '',
    analysis: savedAnalysis(caseDir, req.attempt),
    repairStatus: repair.status ?? 'UNKNOWN',
    evidenceProblems
  };
  const decision = decideVerdict(facts);
  const candidateFailed = facts.regressionOnCandidate === 'FAIL'
    || controls.some(c => c.verdict === 'FAIL')
    || (facts.suiteExitCode !== null && facts.suiteExitCode !== 0);
  const retry = decision.verdict === 'BLOCKED' && req.attempt === 1 && proposed && evidenceProblems.length === 0 && candidateFailed;
  const ranSuite = suite;
  const suiteFeedback = ranSuite
    ? (['typecheck', 'tests', 'reproduce'] as const)
        .filter(step => ranSuite[step].exitCode !== 0)
        .map(step => `suite ${step} exited with code ${ranSuite[step].exitCode}`)
    : [];
  const feedback = [
    ...decision.reasons,
    ...controls.filter(c => c.verdict === 'FAIL').flatMap(c => c.reasons.map(r => `${c.id}: ${r}`)),
    ...(regression.candidate?.verdict === 'FAIL' ? regression.candidate.reasons.map(r => `regression: ${r}`) : []),
    ...(regression.candidate?.verdict === 'FAIL' ? requestLogFacts(regression.candidate).map(fact => `regression: ${fact}`) : []),
    ...suiteFeedback
  ];

  writeJsonAtomic(verifyPath, {
    runId: ctx.runId,
    caseId: req.caseId,
    attempt: req.attempt,
    requestId: repair.requestId,
    scenario: experiment.scenario,
    seed: experiment.seed,
    controlSeed: experiment.seed + 1,
    verdict: decision.verdict,
    reasons: decision.reasons,
    nextAction: decision.nextAction,
    retry,
    feedback,
    facts,
    regression,
    controls,
    originalControls,
    suite,
    startedAt,
    finishedAt: new Date().toISOString()
  });
  return readSavedJson(verifyPath);
}

const PUBLIC_CASE_FILE = /^(case\.json|case\.sha256|experiment\.json|agent-notes\.json|receipt\.json|repair-task-a[12]\.md|(repair|verification|analysis|decision|publish)-a[12]\.json|candidate-a[12]\.diff)$/;
const PRIVATE_KEYS = new Set(['receiptPath', 'worktreePath', 'candidateWorktree']);

function writeTextAtomic(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Every spelling a local folder can take inside a text or JSON file: native and forward slashes,
// JSON-escaped backslashes and a percent-encoded file URL, matched in any letter case.
export function pathSpellings(folder: string): string[] {
  let end = folder.length;
  while (end > 0 && (folder[end - 1] === '\\' || folder[end - 1] === '/')) {
    end--;
  }
  const cleaned = folder.slice(0, end);
  const resolved = (/^[A-Za-z]:([\\\/]|$)/.test(cleaned) || cleaned.startsWith('/')) ? cleaned : path.resolve(cleaned);
  const winResolved = /^[A-Za-z]:/.test(resolved) ? path.win32.resolve(cleaned) : resolved;
  const spellings: string[] = [];

  const isWin = /^[A-Za-z]:/.test(winResolved);
  if (isWin) {
    const winBack = winResolved;
    const winDouble = winResolved.replace(/\\/g, '\\\\');
    const forward = winResolved.replace(/\\/g, '/');
    const drive = winResolved.slice(0, 2);
    const rest = winResolved.slice(2).replace(/\\/g, '/');
    const encodedRest = rest.split('/').map(seg => encodeURIComponent(seg)).join('/');
    const fileUrl = `file:///${drive}${encodedRest}`;
    const encodedNoScheme = `${drive}${encodedRest}`;
    spellings.push(winBack, winDouble, forward, fileUrl, encodedNoScheme);
  } else {
    const posixResolved = path.posix.resolve(cleaned);
    const posix = posixResolved.replace(/\\/g, '/');
    const encoded = posix.split('/').map(seg => encodeURIComponent(seg)).join('/');
    const fileUrl = `file://${encoded}`;
    const encodedNoScheme = encoded;
    spellings.push(posix, fileUrl, encodedNoScheme);
  }

  return Array.from(new Set(spellings.filter(s => s && s.length > 3)))
    .sort((a, b) => b.length - a.length);
}

export function publicSanitizer(repoRoot: string, extraFolders: string[] = []): (text: string) => string {
  const candidateFolders = [candidatesRoot(repoRoot), ...extraFolders];
  const rules: Array<{ pattern: RegExp; label: string; spelling: string }> = [];

  for (const folder of candidateFolders) {
    if (!folder) continue;
    const rel = path.relative(path.resolve(repoRoot), path.resolve(folder));
    const relSpellings = rel.startsWith('..') ? [rel, rel.replace(/\\/g, '/'), rel.replace(/\\/g, '\\\\')] : [];
    for (const spelling of relSpellings) {
      if (spelling.length > 3) {
        rules.push({ pattern: new RegExp(escapeRegExp(spelling), 'gi'), label: '<candidates>', spelling });
      }
    }
    for (const spelling of pathSpellings(folder)) {
      rules.push({ pattern: new RegExp(escapeRegExp(spelling), 'gi'), label: '<candidates>', spelling });
    }
  }

  // Sort candidate rules longest spelling first
  rules.sort((a, b) => b.spelling.length - a.spelling.length);

  const repoSpellings = pathSpellings(repoRoot).sort((a, b) => b.length - a.length);
  for (const spelling of repoSpellings) {
    rules.push({ pattern: new RegExp(escapeRegExp(spelling), 'gi'), label: '<repo>', spelling });
  }

  const homeSpellings = pathSpellings(os.homedir()).sort((a, b) => b.length - a.length);
  for (const spelling of homeSpellings) {
    rules.push({ pattern: new RegExp(escapeRegExp(spelling), 'gi'), label: '<home>', spelling });
  }

  // Skip a rule whose spelling, in lower case, an earlier rule already has.
  const seen = new Set<string>();
  const finalRules: Array<{ pattern: RegExp; label: string }> = [];
  for (const r of rules) {
    const key = r.spelling.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    finalRules.push({ pattern: r.pattern, label: r.label });
  }

  return (text: string) => finalRules.reduce((out, rule) => out.replace(rule.pattern, rule.label), text);
}

function readRepairFolder(file: string): string | null {
  try {
    const data = readSavedJson(file);
    if (typeof data.candidateWorktree === 'string' && data.candidateWorktree.trim()) {
      const wt = data.candidateWorktree.trim();
      const parent = wt.includes('\\') ? path.win32.dirname(wt) : path.posix.dirname(wt);
      if (parent && parent !== '.' && parent !== '/') {
        return parent;
      }
    }
  } catch {
    // An unreadable repair file names no folder.
  }
  return null;
}

export function runSanitizer(ctx: CampaignContext): (text: string) => string {
  const folders: string[] = [];
  if (ctx.candidateRoot) folders.push(ctx.candidateRoot);
  const casesDir = path.join(ctx.runDir, 'cases');
  if (fs.existsSync(casesDir)) {
    for (const caseId of fs.readdirSync(casesDir)) {
      const caseDir = path.join(casesDir, caseId);
      if (!fs.existsSync(caseDir)) continue;
      for (const name of fs.readdirSync(caseDir)) {
        if (!/^repair-a[1-9][0-9]*\.json$/.test(name)) continue;
        const parent = readRepairFolder(path.join(caseDir, name));
        if (parent) folders.push(parent);
      }
    }
  }
  return publicSanitizer(ctx.repoRoot, folders);
}

function withoutPrivateKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutPrivateKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([k]) => !PRIVATE_KEYS.has(k)).map(([k, v]) => [k, withoutPrivateKeys(v)]));
  }
  return value;
}

export function readIfExists(file: string): any {
  return fs.existsSync(file) ? readSavedJson(file) : null;
}

function verdictWithoutVerification(experiment: any, repair: any): { verdict: string; reasons: string[]; nextAction: string } {
  if (repair) return { verdict: 'PENDING', reasons: [`repair status ${repair.status}`], nextAction: 'Verification has not run yet.' };
  switch (experiment.status) {
    case 'NO_FAILURE_OBSERVED':
      return { verdict: 'NO_FAILURE_OBSERVED', reasons: [], nextAction: 'No action needed. Only this scenario and seed were tested.' };
    case 'BLOCKED':
      return { verdict: 'BLOCKED', reasons: [experiment.reason ?? 'the experiment was blocked'], nextAction: experiment.reason ?? 'Fix the environment and rerun the case.' };
    case 'INCONCLUSIVE':
      return { verdict: 'INCONCLUSIVE', reasons: experiment.failingChecks ?? [], nextAction: 'Rerun the case; its trigger or outcome could not be confirmed.' };
    default:
      return { verdict: 'PENDING', reasons: [], nextAction: 'Waiting for the repair stage.' };
  }
}

// One receipt per run and case, rebuilt from the saved stage records, plus a sanitized public copy
// of the evidence it cites. Calling it again replaces both.
export function writeCaseReceipt(ctx: CampaignContext, caseId: string) {
  assertCaseId(caseId);
  const caseDir = caseDirFor(ctx, caseId);
  const experiment = readSavedJson(path.join(caseDir, 'experiment.json'));
  const attempts = [2, 1].find(n => fs.existsSync(path.join(caseDir, `repair-a${n}.json`))) ?? 0;
  const repair = attempts ? readSavedJson(path.join(caseDir, `repair-a${attempts}.json`)) : null;
  const verification = attempts ? readIfExists(path.join(caseDir, `verification-a${attempts}.json`)) : null;
  const decision = attempts ? readIfExists(path.join(caseDir, `decision-a${attempts}.json`)) : null;
  const outcome = decision ?? verification ?? verdictWithoutVerification(experiment, repair);
  const ran = verification?.regression?.original && verification?.regression?.candidate;

  const sanitize = runSanitizer(ctx);
  const pubCaseDir = path.join(ctx.publicDir, 'cases', caseId);
  const evidence = fs.readdirSync(caseDir).filter(name => PUBLIC_CASE_FILE.test(name) && name !== 'receipt.json').sort(byCodeUnit);

  const receipt = {
    runId: ctx.runId,
    caseId,
    scenario: experiment.scenario,
    title: experiment.title ?? null,
    seed: experiment.seed,
    generatedAt: new Date().toISOString(),
    experimentStatus: experiment.status,
    originalRevision: experiment.originalRevision ?? ctx.baseRevision,
    attempts,
    verdict: outcome.verdict,
    reasons: outcome.reasons ?? [],
    nextAction: outcome.nextAction,
    humanApprovalRequired: true,
    latest: repair ? {
      attempt: attempts,
      repairStatus: repair.status,
      tirionStatus: repair.tirion?.status ?? null,
      tirionSessionId: repair.tirion?.tirionSessionId ?? null,
      changedPaths: repair.changedPaths ?? [],
      diffSha256: repair.diffSha256 ?? null,
      candidateRevision: repair.candidateRevision ?? null
    } : null,
    comparison: ran ? {
      caseInvoiceCount: { original: verification.regression.original.invoices.length, candidate: verification.regression.candidate.invoices.length },
      controls: REQUIRED_CONTROL_IDS.map((id, i) => ({
        id,
        original: verification.originalControls?.[i]?.verdict ?? null,
        candidate: verification.controls?.[i]?.verdict ?? null
      }))
    } : null,
    analysis: decision?.analysis ?? verification?.facts?.analysis ?? { status: 'missing' },
    agentNotes: readIfExists(path.join(caseDir, 'agent-notes.json')),
    evidence: [...evidence, 'receipt.json']
  };
  const receiptPath = path.join(caseDir, 'receipt.json');
  writeJsonAtomic(receiptPath, receipt);

  for (const name of [...evidence, 'receipt.json']) {
    const raw = fs.readFileSync(path.join(caseDir, name), 'utf8');
    const text = name.endsWith('.json') ? JSON.stringify(withoutPrivateKeys(JSON.parse(raw)), null, 2) : raw;
    writeTextAtomic(path.join(pubCaseDir, name), sanitize(text));
  }
  return readSavedJson(receiptPath);
}

// Notes from the Omega agents for one case. Model text is data: control characters are removed and
// every string is cut to 1500 characters before it is saved or shown.
export function mergeAgentNotes(ctx: CampaignContext, caseId: string, patch: Record<string, unknown>) {
  const caseDir = caseDirFor(ctx, caseId);
  const notesPath = path.join(caseDir, 'agent-notes.json');
  let notes = {};
  if (fs.existsSync(notesPath)) {
    try {
      notes = readSavedJson(notesPath);
    } catch {}
  }
  const merged = { ...notes, ...patch };

  const sanitize = (val: any): any => {
    if (typeof val === 'string') {
      return val.replace(/[\x00-\x09\x0B-\x1F\x7F]/g, '').trim().substring(0, 1500);
    }
    if (Array.isArray(val)) {
      return val.map(sanitize);
    }
    if (val && typeof val === 'object' && val !== null) {
      const out: any = {};
      for (const [k, v] of Object.entries(val)) {
        out[k] = sanitize(v);
      }
      return out;
    }
    return val;
  };

  writeJsonAtomic(notesPath, sanitize(merged));
}
