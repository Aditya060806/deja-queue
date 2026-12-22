import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildScenario, runScenario, ScenarioId, ScenarioDefinition, ScenarioObservation } from '../experiments/scenarios.js';
import { LabCatalog, LabCandidate, LabWorkerFiles } from './catalog.js';

export type LabAction = 'experiment' | 'repair' | 'verify';

export interface LabRequest {
  action: LabAction;
  scenario: ScenarioId;
  seed: number;
  candidate: string | null;
}

export class LabInputError extends Error {
  public readonly code: string;
  public readonly status: number;
  constructor(message: string, code: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export class LabTimeoutError extends Error {
  public readonly code = 'timeout';
  public readonly status = 504;
  constructor(message: string) {
    super(message);
  }
}

/** Parses and validates the input object against the catalog. */
export function parseLabRequest(input: unknown, catalog: LabCatalog): LabRequest {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new LabInputError('Invalid input body', 'invalid_body', 400);
  }
  const keys = Object.keys(input);
  for (const key of keys) {
    if (!['action', 'scenario', 'seed', 'candidate'].includes(key)) {
      throw new LabInputError(`Unknown field: ${key}`, 'unknown_field', 400);
    }
  }
  const obj = input as Record<string, unknown>;
  const action = parseAction(obj.action);
  const candidate = parseCandidate(action, obj, catalog);
  const scenario = action === 'verify' ? candidateOf(catalog, candidate).scenario : parseScenario(obj);
  return { action, scenario, seed: parseSeed(obj), candidate };
}

const ACTIONS: readonly LabAction[] = ['experiment', 'repair', 'verify'];
const SCENARIOS: readonly ScenarioId[] = ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07'];

function parseAction(value: unknown): LabAction {
  if (typeof value !== 'string' || !ACTIONS.includes(value as LabAction)) {
    throw new LabInputError('The action must be experiment, repair or verify.', 'invalid_action', 400);
  }
  return value as LabAction;
}

// An absent key takes its default; a key that is present must hold a valid value.
function parseScenario(obj: Record<string, unknown>): ScenarioId {
  if (!('scenario' in obj)) return 'T03';
  if (typeof obj.scenario !== 'string' || !SCENARIOS.includes(obj.scenario as ScenarioId)) {
    throw new LabInputError('The scenario must be one of T01 to T07.', 'invalid_scenario', 400);
  }
  return obj.scenario as ScenarioId;
}

function parseSeed(obj: Record<string, unknown>): number {
  if (!('seed' in obj)) return 1;
  const seed = obj.seed;
  if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 1 || seed > 999) {
    throw new LabInputError('The seed must be a whole number from 1 to 999.', 'invalid_seed', 400);
  }
  return seed;
}

function parseCandidate(action: LabAction, obj: Record<string, unknown>, catalog: LabCatalog): string | null {
  const value = obj.candidate;
  if (action === 'experiment') {
    if (value !== undefined && value !== null) throw new LabInputError('An experiment runs the original worker only; leave out the candidate.', 'candidate_not_used', 400);
    return null;
  }
  const id = value === undefined ? catalog.defaultCandidate : value;
  if (typeof id !== 'string' || !catalog.candidates.some(c => c.id === id)) {
    throw new LabInputError('No reviewed candidate has that id.', 'unknown_candidate', 404);
  }
  return id;
}

function candidateOf(catalog: LabCatalog, id: string | null): LabCandidate {
  const found = catalog.candidates.find(c => c.id === id);
  if (!found) throw new LabInputError('No reviewed candidate has that id.', 'unknown_candidate', 404);
  return found;
}

export interface LabRun {
  key: string;
  worker: 'original' | 'candidate';
  workerBlob: string;
  scenario: ScenarioId;
  seed: number;
  deliveries: ScenarioDefinition['deliveries'];
  observation: ScenarioObservation;
  durationMs: number;
}

export type LabSummary =
  | { kind: 'experiment'; verdict: string; invoices: number; expectedInvoices: number; reasons: string[] }
  | { kind: 'repair'; original: { verdict: string; invoices: number }; candidate: { verdict: string; invoices: number }; expectedInvoices: number; fixed: boolean }
  | { kind: 'verify'; verdict: 'PASS' | 'FAIL' | 'INCONCLUSIVE'; reasons: string[]; regression: { original: string; candidate: string }; controls: Array<{ id: string; original: string; candidate: string; candidateReasons: string[] }>; controlSeed: number; matchesRecord: boolean | null };

export interface LabResult {
  schema: 'deja-queue/lab-result@1';
  executionId: string;
  action: LabAction;
  scenario: ScenarioId;
  seed: number;
  candidate: string | null;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  engine: { node: string; platform: string; harness: string; isolation: string; childProcesses: number };
  runs: LabRun[];
  summary: LabSummary;
}

async function runSingle(scenario: ScenarioId, seed: number, blob: string, workerKind: 'original' | 'candidate', workerPath: string, runDir: string, key: string, frozen?: ScenarioDefinition): Promise<LabRun> {
  // A frozen case runs exactly as saved; every other run is the harness's own definition.
  const def = frozen ?? buildScenario(scenario, seed);
  const dbPath = path.join(runDir, `${crypto.randomUUID()}.db`);
  const start = Date.now();
  const obs = await runScenario(def, { workerPath, dbPath });
  const durationMs = Date.now() - start;

  return {
    key,
    worker: workerKind,
    workerBlob: blob,
    scenario,
    seed,
    deliveries: def.deliveries,
    observation: {
      ...obs,
      workerPath: `workers/${blob}.ts`
    },
    durationMs
  };
}

/** Runs the requested lab experiments and returns a result. */
export async function runLab(request: LabRequest, ctx: { catalog: LabCatalog; workers: LabWorkerFiles; tmpRoot: string; deadlineMs?: number; concurrency?: number }): Promise<LabResult> {
  const executionId = crypto.randomUUID();
  const runDir = fs.mkdtempSync(path.join(ctx.tmpRoot, 'run-'));
  const startedAt = new Date().toISOString();
  const startTime = Date.now();
  const deadlineMs = ctx.deadlineMs ?? 20000;
  const runs: LabRun[] = [];

  let timeoutId: NodeJS.Timeout | undefined;
  const work = (async () => {
    const candidateInfo = request.candidate ? ctx.catalog.candidates.find(c => c.id === request.candidate) : null;
    const originalBlob = ctx.catalog.original.blob;
    const candidateBlob = candidateInfo?.worker.blob;
    const workerPath = (blob: string) => blob === originalBlob ? ctx.workers.original : ctx.workers.byBlob[blob];

    if (request.action === 'experiment') {
      runs.push(await runSingle(request.scenario, request.seed, originalBlob, 'original', workerPath(originalBlob), runDir, 'original'));
    } else if (request.action === 'repair') {
      runs.push(await runSingle(request.scenario, request.seed, originalBlob, 'original', workerPath(originalBlob), runDir, 'original'));
      runs.push(await runSingle(request.scenario, request.seed, candidateBlob!, 'candidate', workerPath(candidateBlob!), runDir, 'candidate'));
    } else if (request.action === 'verify') {
      const frozenCase = candidateOf(ctx.catalog, request.candidate).frozenCase;
      runs.push(await runSingle(frozenCase.id, frozenCase.seed, originalBlob, 'original', workerPath(originalBlob), runDir, 'regression:original', frozenCase));
      runs.push(await runSingle(frozenCase.id, frozenCase.seed, candidateBlob!, 'candidate', workerPath(candidateBlob!), runDir, 'regression:candidate', frozenCase));

      for (const id of ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07'] as ScenarioId[]) {
        runs.push(await runSingle(id, request.seed, originalBlob, 'original', workerPath(originalBlob), runDir, `control:${id}:original`, undefined));
        runs.push(await runSingle(id, request.seed, candidateBlob!, 'candidate', workerPath(candidateBlob!), runDir, `control:${id}:candidate`, undefined));
      }
    }

    const finishedAt = new Date().toISOString();
    const durationMs = Date.now() - startTime;
    return {
      schema: 'deja-queue/lab-result@1' as const,
      executionId,
      action: request.action,
      scenario: request.scenario,
      seed: request.seed,
      candidate: request.candidate,
      startedAt,
      finishedAt,
      durationMs,
      engine: {
        node: process.version,
        platform: process.platform,
        harness: 'runScenario (src/experiments/scenarios.ts)',
        isolation: 'Each delivery runs the worker in a new child process and each run has its own SQLite ledger.',
        childProcesses: runs.reduce((acc, r) => acc + r.deliveries.length, 0)
      },
      runs,
      summary: computeSummary(request, runs, ctx.catalog)
    };
  })();

  // The folder goes when every run this execution started has settled, even after a timeout.
  const wrappedWork = work.finally(() => {
    if (timeoutId) clearTimeout(timeoutId);
    fs.rmSync(runDir, { recursive: true, force: true, maxRetries: 3 });
  });
  // After a timeout nobody awaits the work any more; its later failure must not go unhandled.
  wrappedWork.catch(() => undefined);

  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new LabTimeoutError(`The run did not finish within ${deadlineMs} ms.`)), deadlineMs);
  });

  return await Promise.race([wrappedWork, timeout]);
}

function computeSummary(request: LabRequest, runs: LabRun[], catalog: LabCatalog): LabSummary {
  const originalRun = runs.find(r => r.key === 'original')!;
  const candidateRun = runs.find(r => r.key === 'candidate');

  if (request.action === 'experiment') {
    const obs = originalRun.observation;
    return { kind: 'experiment', verdict: obs.verdict, invoices: obs.invoices.length, expectedInvoices: buildScenario(request.scenario, request.seed).expected.invoices.length, reasons: obs.reasons };
  }

  if (request.action === 'repair') {
    const origVerdict = originalRun.observation.verdict;
    const candVerdict = candidateRun!.observation.verdict;
    return {
      kind: 'repair',
      original: { verdict: origVerdict, invoices: originalRun.observation.invoices.length },
      candidate: { verdict: candVerdict, invoices: candidateRun!.observation.invoices.length },
      expectedInvoices: buildScenario(request.scenario, request.seed).expected.invoices.length,
      fixed: origVerdict === 'FAIL' && candVerdict === 'PASS'
    };
  }

  // verify
  const regOrig = runs.find(r => r.key === 'regression:original')!;
  const regCand = runs.find(r => r.key === 'regression:candidate')!;
  const controls: Array<{ id: string; original: string; candidate: string; candidateReasons: string[] }> = [];
  for (const id of ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07'] as ScenarioId[]) {
    const orig = runs.find(r => r.key === `control:${id}:original`)!;
    const cand = runs.find(r => r.key === `control:${id}:candidate`)!;
    controls.push({ id, original: orig.observation.verdict, candidate: cand.observation.verdict, candidateReasons: cand.observation.reasons });
  }

  let verdict: 'PASS' | 'FAIL' | 'INCONCLUSIVE' = 'PASS';
  const reasons: string[] = [];
  if (regCand.observation.verdict === 'INCONCLUSIVE') {
    verdict = 'INCONCLUSIVE';
    reasons.push('regression on candidate is inconclusive');
  }
  for (const c of controls) {
    if (c.candidate === 'INCONCLUSIVE') {
      verdict = 'INCONCLUSIVE';
      reasons.push(`control ${c.id} is inconclusive`);
    }
  }
  if (verdict === 'PASS') {
    if (regCand.observation.verdict === 'FAIL') {
      verdict = 'FAIL';
      reasons.push('regression on candidate failed');
    }
    for (const c of controls) {
      if (c.candidate === 'FAIL') {
        verdict = 'FAIL';
        reasons.push(`control ${c.id} failed`);
      }
    }
  }
  if (verdict === 'PASS' && regOrig.observation.verdict !== 'FAIL' && regCand.observation.verdict === 'PASS') {
      verdict = 'INCONCLUSIVE';
      reasons.push('the failure did not reproduce on the original worker');
  }

  const candidateRecord = catalog.candidates.find(c => c.id === request.candidate)?.recorded;
  let matchesRecord: boolean | null = null;
  if (candidateRecord) {
    matchesRecord = regOrig.observation.verdict === candidateRecord.regression.original &&
      regCand.observation.verdict === candidateRecord.regression.candidate &&
      controls.every(c => c.candidate === candidateRecord.controls.find(ctrl => ctrl.id === c.id)?.verdict);
  }

  return { kind: 'verify', verdict, reasons, regression: { original: regOrig.observation.verdict, candidate: regCand.observation.verdict }, controls, controlSeed: request.seed, matchesRecord };
}
