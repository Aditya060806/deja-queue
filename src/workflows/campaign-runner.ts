import fs from 'node:fs';
import path from 'node:path';
import {
  AgentWorkflowRunner,
  createOmega,
  createProviderFromModel,
  requireToolJournal,
  toolJournalSource,
  withFileLock,
  FileOmegaDurableTaskJournalStore,
  AgentWorkflowCheckpoint,
  AgentWorkflowStreamEvent,
  JsonValue,
  ModelProvider
} from '@future-agi/omega-core';
import { CampaignContext, publicSanitizer, readIfExists, readSavedJson, writeJsonAtomic } from './campaign-tools.js';
import { buildCampaign, CampaignDeps } from './campaign.js';
import { buildRecheck } from './recheck.js';
import { withFailureCodes } from './model-failure.js';

export type BatchKind = 'investigate' | 'recheck';

export interface CampaignRunDeps extends CampaignDeps {
  provider?: ModelProvider;
}

export interface CampaignEvent {
  kind: string;
  batchId?: string;
  nodeId?: string;
  status?: string;
  caseId?: string;
  note?: string;
}

export interface BatchResult {
  batchId: string;
  kind: BatchKind;
  status: string;
  caseId: string | null;
  verdict: string | null;
  explanation?: string | null;
  explanationFailure?: string | null;
  finishedAt: string;
}

const BATCH_ID = /^b[0-9]{2,4}$/;
const STEP_EVENTS = new Set(['workflow.step.started', 'workflow.step.finished', 'workflow.step.failed', 'workflow.step.retrying', 'workflow.finished', 'workflow.failed']);

function lastSeq(file: string): number {
  if (!fs.existsSync(file)) return 0;
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      return Number(JSON.parse(lines[i]).seq) || 0;
    } catch {
      // A torn last line from a killed process is skipped; the next event continues the sequence.
    }
  }
  return 0;
}

// One chronological record per run: the private copy for the controller and a public copy for
// reviewers with the same events. Only ids, kinds, statuses and short notes are written, never
// prompts or output; a note that names a local path (an error message, say) reaches the public
// copy with the path replaced.
export function appendEvent(ctx: CampaignContext, event: CampaignEvent): void {
  const privateLog = path.join(ctx.runDir, 'events.jsonl');
  const publicLog = path.join(ctx.publicDir, 'events.jsonl');
  const entry: Record<string, string | number> = { ts: new Date().toISOString(), seq: lastSeq(privateLog) + 1, runId: ctx.runId, pid: process.pid, kind: event.kind };
  for (const key of ['batchId', 'nodeId', 'status', 'caseId'] as const) {
    if (event[key] !== undefined) entry[key] = event[key] as string;
  }
  if (event.note !== undefined) entry.note = event.note.slice(0, 300);
  const publicEntry = { ...entry };
  // Built for each note: the sanitizer reads DQ_CANDIDATE_ROOT, which a long-lived process may change.
  if (event.note !== undefined) publicEntry.note = publicSanitizer(ctx.repoRoot)(event.note.slice(0, 300));

  for (const [file, data] of [[privateLog, entry], [publicLog, publicEntry]] as const) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${JSON.stringify(data)}\n`, 'utf8');
  }
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

// One owner per run, through Omega's file lock: a second live controller is refused, and a lock
// left by a controller that died is taken over at once and logged.
export async function withOwner<T>(ctx: CampaignContext, operation: () => Promise<T>): Promise<T> {
  const lockPath = path.join(ctx.runDir, 'owner.lock');
  fs.mkdirSync(ctx.runDir, { recursive: true });
  let previousPid: number | null = null;
  try {
    previousPid = Number(JSON.parse(fs.readFileSync(lockPath, 'utf8')).pid) || null;
  } catch {
    previousPid = null;
  }
  try {
    return await withFileLock(lockPath, async () => {
      if (previousPid !== null && previousPid !== process.pid && !processAlive(previousPid)) {
        appendEvent(ctx, { kind: 'owner.reclaimed', note: `previous controller pid ${previousPid} had stopped` });
      }
      return operation();
    }, { timeoutMs: 3000, staleMs: 7 * 24 * 60 * 60 * 1000 });
  } catch (err) {
    if (/waiting for the lock/.test((err as Error).message)) {
      throw new Error(`Run ${ctx.runId} is already owned by another running controller`);
    }
    throw err;
  }
}

export function batchDir(ctx: CampaignContext, batchId: string): string {
  if (!BATCH_ID.test(batchId)) throw new Error(`Invalid batchId: ${batchId}`);
  return path.join(ctx.runDir, 'batches', batchId);
}

function batchIds(ctx: CampaignContext): string[] {
  const root = path.join(ctx.runDir, 'batches');
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).filter(name => BATCH_ID.test(name)).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
}

export function nextBatchId(ctx: CampaignContext): string {
  const ids = batchIds(ctx);
  const next = ids.length ? Number(ids.at(-1)!.slice(1)) + 1 : 1;
  return `b${String(next).padStart(2, '0')}`;
}

export function unfinishedBatch(ctx: CampaignContext): string | null {
  const open = batchIds(ctx).filter(id => {
    const dir = batchDir(ctx, id);
    return fs.existsSync(path.join(dir, 'input.json')) && !fs.existsSync(path.join(dir, 'result.json')) && !isAbandoned(ctx, id);
  });
  return open.at(-1) ?? null;
}

export function abandonBatch(ctx: CampaignContext, batchId: string, reason: string): void {
  const dir = batchDir(ctx, batchId);
  writeJsonAtomic(path.join(dir, 'abandoned.json'), { batchId, abandonedAt: new Date().toISOString(), reason });
  appendEvent(ctx, { kind: 'batch.abandoned', batchId, note: reason });
}

export function isAbandoned(ctx: CampaignContext, batchId: string): boolean {
  return fs.existsSync(path.join(batchDir(ctx, batchId), 'abandoned.json'));
}

function resultFromOutput(batchId: string, kind: BatchKind, status: string, output: unknown, input: JsonValue): BatchResult {
  const out = (output && typeof output === 'object' ? output : {}) as Record<string, unknown>;
  const fromInput = (input && typeof input === 'object' && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
  return {
    batchId,
    kind,
    status,
    caseId: typeof out.caseId === 'string' ? out.caseId : (typeof fromInput.caseId === 'string' ? fromInput.caseId : null),
    verdict: typeof out.verdict === 'string' ? out.verdict : (typeof out.status === 'string' ? out.status : null),
    explanation: typeof out.explanation === 'string' ? out.explanation : null,
    explanationFailure: typeof out.explanationFailure === 'string' ? out.explanationFailure : null,
    finishedAt: new Date().toISOString()
  };
}

// Runs or resumes one campaign batch as a durable Omega workflow. Each checkpoint is on disk before
// the next superstep starts, and the tool journal records every tool step's outcome, so a restart
// continues from the last saved step and never repeats a finished one.
export async function runBatch(ctx: CampaignContext, opts: { batchId: string; input?: JsonValue; deps?: CampaignRunDeps; kind?: BatchKind }): Promise<BatchResult> {
  const { batchId, deps = {} } = opts;
  const dir = batchDir(ctx, batchId);
  const inputPath = path.join(dir, 'input.json');
  const checkpointPath = path.join(dir, 'checkpoint.json');

  // A batch records its workflow kind with its input, so a resume rebuilds the same graph.
  const saved = opts.input === undefined ? readSavedJson(inputPath) : null;
  const legacy = saved && !(saved.kind && 'input' in saved);
  const kind: BatchKind = opts.input !== undefined ? (opts.kind ?? 'investigate') : (legacy ? 'investigate' : saved.kind);
  const { workflow, agents, tools, model } = kind === 'recheck' ? buildRecheck(ctx, deps) : buildCampaign(ctx, deps);
  requireToolJournal();
  const app = createOmega({ providers: [withFailureCodes(deps.provider ?? createProviderFromModel(model))], tools });
  const runner = new AgentWorkflowRunner({
    runtime: app.runtime,
    agents: agents.map(a => a.spec),
    journal: { store: new FileOmegaDurableTaskJournalStore(path.join(dir, 'tool-journal.json')), runId: `${ctx.runId}-${batchId}` },
    onEvent: async (event: AgentWorkflowStreamEvent) => {
      const e = event as AgentWorkflowStreamEvent & { nodeId?: string; status?: string; checkpoint?: AgentWorkflowCheckpoint };
      if (e.kind === 'workflow.checkpointed' && e.checkpoint) {
        writeJsonAtomic(checkpointPath, { workflowRunId: e.workflowRunId, checkpoint: e.checkpoint });
        appendEvent(ctx, { kind: e.kind, batchId, status: e.checkpoint.phase });
      } else if (STEP_EVENTS.has(e.kind)) {
        appendEvent(ctx, { kind: e.kind, batchId, nodeId: e.nodeId, status: e.status });
      }
    }
  });

  let input: JsonValue;
  let run;
  if (opts.input !== undefined) {
    if (fs.existsSync(inputPath)) throw new Error(`Batch ${batchId} already exists; resume it instead`);
    input = opts.input;
    writeJsonAtomic(inputPath, { kind, input });
    appendEvent(ctx, { kind: 'batch.started', batchId, note: `tool journal ${toolJournalSource(runner)}` });
    run = await runner.run(workflow.workflow, { input });
  } else {
    if (isAbandoned(ctx, batchId)) throw new Error(`Batch ${batchId} was abandoned`);
    input = legacy ? saved : saved.input;
    const savedCheckpoint = readIfExists(checkpointPath);
    if (!savedCheckpoint) {
      appendEvent(ctx, { kind: 'batch.restarted', batchId, note: 'no checkpoint was saved before the stop' });
      run = await runner.run(workflow.workflow, { input });
    } else {
      const checkpoint = savedCheckpoint.checkpoint as AgentWorkflowCheckpoint;
      if (checkpoint.phase === 'finished') throw new Error(`Batch ${batchId} already finished`);
      appendEvent(ctx, { kind: 'batch.resumed', batchId, note: `next ${(checkpoint.nextNodeIds ?? []).join(',')}` });
      run = await runner.resume(workflow.workflow, { input }, { checkpoint });
    }
  }

  const result = resultFromOutput(batchId, kind, run.status, run.output, input);
  writeJsonAtomic(path.join(dir, 'result.json'), result);
  appendEvent(ctx, { kind: run.status === 'succeeded' ? 'batch.finished' : 'batch.failed', batchId, caseId: result.caseId ?? undefined, status: result.verdict ?? run.status });
  return result;
}
