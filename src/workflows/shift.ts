import fs from 'node:fs';
import path from 'node:path';
import { byCodeUnit } from '../verify/manifest.js';
import { CampaignContext, INVESTIGABLE_SCENARIOS, readIfExists, readSavedJson, writeJsonAtomic } from './campaign-tools.js';
import { appendEvent, abandonBatch, nextBatchId, runBatch, unfinishedBatch, CampaignRunDeps, BatchResult } from './campaign-runner.js';
import { runAnalysis } from './analysis.js';
import { campaignInput } from './campaign.js';
import { agentModel } from './agents.js';
import { verifiedAttempt } from './recheck.js';
import { sonarConfigFromEnv } from '../verify/sonar.js';
import { ScenarioId } from '../experiments/scenarios.js';

export type SlotKind = 'investigate' | 'recheck' | 'analysis' | 'resume';

export type ShiftSlot = {
  index: number;
  kind: SlotKind;
  batchId?: string;
  caseId?: string;
  seed?: number;
  status: 'running' | 'succeeded' | 'failed';
  note?: string;
  startedAt: string;
  finishedAt?: string;
};

export type ShiftPlan = {
  runId: string;
  baseRevision: string;
  createdAt: string;
  endsAt: string;
  hours: number;
  slotMinutes: number;
  scenarios: ScenarioId[];
  recheckSeeds: number[];
  maxRepairAttempts: 2;
  agentModel: string;
  tirionModel: string;
  status: 'running' | 'finished';
  slots: ShiftSlot[];
};

export type Work =
  | { kind: 'investigate'; seed: number }
  | { kind: 'analysis'; caseIds: string[] }
  | { kind: 'recheck'; caseId: string; seed: number }
  | { kind: 'resume'; batchId: string }
  | { kind: 'idle' };

export interface ShiftClock {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

const realClock: ShiftClock = { now: () => Date.now(), sleep: ms => new Promise(resolve => setTimeout(resolve, ms)) };
const ANALYSIS_REFRESH_MS = 30 * 60 * 1000;
const MAX_FAILED_INVESTIGATIONS = 3;
const MAX_FAILED_RESUMES = 2;

function shiftPath(ctx: CampaignContext): string {
  return path.join(ctx.runDir, 'shift.json');
}

function savePlan(ctx: CampaignContext, plan: ShiftPlan): void {
  writeJsonAtomic(shiftPath(ctx), plan);
}

export function readShiftPlan(ctx: CampaignContext): ShiftPlan | null {
  return readIfExists(shiftPath(ctx));
}

export function createShiftPlan(ctx: CampaignContext, opts: { hours: number; slotMinutes: number; scenarios?: ScenarioId[] }, now: number = Date.now()): ShiftPlan {
  const scenarios = opts.scenarios ?? [...INVESTIGABLE_SCENARIOS];
  if (scenarios.length === 0 || scenarios.some(s => !INVESTIGABLE_SCENARIOS.includes(s))) throw new Error(`Unknown scenario in ${scenarios.join(',')}`);
  if (!Number.isFinite(opts.hours) || opts.hours < 0.05 || opts.hours > 12) throw new Error('Hours must be between 0.05 and 12');
  if (!Number.isFinite(opts.slotMinutes) || opts.slotMinutes < 1 || opts.slotMinutes > 120) throw new Error('Slot minutes must be between 1 and 120');
  if (fs.existsSync(shiftPath(ctx))) throw new Error(`Run ${ctx.runId} already has a shift plan`);
  const plan: ShiftPlan = {
    runId: ctx.runId,
    baseRevision: ctx.baseRevision,
    createdAt: new Date(now).toISOString(),
    endsAt: new Date(now + opts.hours * 3_600_000).toISOString(),
    hours: opts.hours,
    slotMinutes: opts.slotMinutes,
    scenarios,
    recheckSeeds: Array.from({ length: 59 }, (_, i) => i + 2),
    maxRepairAttempts: 2,
    agentModel: agentModel(),
    tirionModel: process.env.DQ_TIRION_MODEL ?? 'gemini-3.5-flash-lite',
    status: 'running',
    slots: []
  };
  savePlan(ctx, plan);
  return plan;
}

function caseIds(ctx: CampaignContext): string[] {
  const dir = path.join(ctx.runDir, 'cases');
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter(name => /^T0[2-7]-s[1-9][0-9]*$/.test(name)).sort(byCodeUnit) : [];
}

function failedInvestigationsInARow(plan: ShiftPlan): number {
  let count = 0;
  for (const slot of [...plan.slots].reverse().filter(s => s.kind === 'investigate')) {
    if (slot.status !== 'failed') break;
    count++;
  }
  return count;
}

// What the shift should do next, decided only from saved files: investigate every scenario once,
// refresh outstanding SonarQube analyses, then soak verified candidates with new seeds.
export function nextWork(ctx: CampaignContext, plan: ShiftPlan, now: number = Date.now()): Work {
  const casesDir = path.join(ctx.runDir, 'cases');
  const untested = (plan.scenarios ?? INVESTIGABLE_SCENARIOS).some(id => !fs.existsSync(path.join(casesDir, `${id}-s1`, 'experiment.json')));
  if (untested && failedInvestigationsInARow(plan) < MAX_FAILED_INVESTIGATIONS) return { kind: 'investigate', seed: 1 };

  const verified = caseIds(ctx).filter(id => verifiedAttempt(path.join(casesDir, id)) !== null);
  if (sonarConfigFromEnv()) {
    const stale = verified.filter(id => {
      const n = verifiedAttempt(path.join(casesDir, id))!;
      const decisionFile = path.join(casesDir, id, `decision-a${n}.json`);
      const decision = readIfExists(decisionFile);
      if (decision && decision.verdict !== 'AWAITING_ANALYSIS') return false;
      return !decision || now - fs.statSync(decisionFile).mtimeMs > ANALYSIS_REFRESH_MS;
    });
    if (stale.length > 0) return { kind: 'analysis', caseIds: stale };
  }

  for (const seed of plan.recheckSeeds) {
    for (const caseId of verified) {
      if (!fs.existsSync(path.join(casesDir, caseId, `recheck-s${seed}.json`))) return { kind: 'recheck', caseId, seed };
    }
  }
  return { kind: 'idle' };
}

export function recheckNote(result: BatchResult): string {
  if (result.status !== 'succeeded' || !result.verdict) {
    return 'recheck unknown';
  }
  let note = `recheck ${result.verdict}`;
  if (result.explanation === 'unavailable') {
    note += `; explanation unavailable (${result.explanationFailure ?? 'unknown'})`;
  }
  return note;
}

function cut(text: string): string {
  return text.length > 300 ? `${text.slice(0, 297)}...` : text;
}

async function runSlot(ctx: CampaignContext, plan: ShiftPlan, work: Exclude<Work, { kind: 'idle' }>, deps: CampaignRunDeps, clock: ShiftClock): Promise<void> {
  const slot: ShiftSlot = { index: plan.slots.length + 1, kind: work.kind, status: 'running', startedAt: new Date(clock.now()).toISOString() };
  if (work.kind === 'recheck') Object.assign(slot, { caseId: work.caseId, seed: work.seed });
  if (work.kind === 'resume') slot.batchId = work.batchId;
  if (work.kind === 'investigate' || work.kind === 'recheck') slot.batchId = nextBatchId(ctx);
  plan.slots.push(slot);
  savePlan(ctx, plan);
  appendEvent(ctx, { kind: 'slot.started', batchId: slot.batchId, caseId: slot.caseId, status: work.kind });

  try {
    if (work.kind === 'investigate') {
      const result = await runBatch(ctx, { batchId: slot.batchId!, input: campaignInput(ctx, { seed: work.seed, scenarios: plan.scenarios }), deps });
      slot.caseId = result.caseId ?? undefined;
      slot.status = result.status === 'succeeded' ? 'succeeded' : 'failed';
      slot.note = `verdict ${result.verdict ?? 'unknown'}`;
    } else if (work.kind === 'recheck') {
      const result = await runBatch(ctx, { batchId: slot.batchId!, kind: 'recheck', input: { caseId: work.caseId, seed: work.seed }, deps });
      slot.status = result.status === 'succeeded' ? 'succeeded' : 'failed';
      slot.note = recheckNote(result);
    } else if (work.kind === 'resume') {
      const result = await runBatch(ctx, { batchId: work.batchId, deps });
      slot.caseId = result.caseId ?? undefined;
      slot.status = result.status === 'succeeded' ? 'succeeded' : 'failed';
      slot.note = `resumed ${result.kind} batch, verdict ${result.verdict ?? 'unknown'}`;
    } else {
      const verdicts: string[] = [];
      for (const caseId of work.caseIds) {
        const attempt = verifiedAttempt(path.join(ctx.runDir, 'cases', caseId));
        if (attempt === null) continue;
        const decision = await runAnalysis(ctx, { caseId, attempt }, deps.analysis);
        verdicts.push(`${caseId} ${decision.verdict}`);
      }
      slot.status = 'succeeded';
      slot.note = verdicts.join(', ');
    }
  } catch (err) {
    slot.status = 'failed';
    slot.note = cut((err as Error).message);
    appendEvent(ctx, { kind: 'slot.failed', batchId: slot.batchId, caseId: slot.caseId, note: slot.note });
  }
  slot.finishedAt = new Date(clock.now()).toISOString();
  savePlan(ctx, plan);
  appendEvent(ctx, { kind: 'slot.finished', batchId: slot.batchId, caseId: slot.caseId, status: slot.status, note: slot.note });
}

// Sleeps until the next slot boundary in short steps, so a stop request or the end of the shift
// takes effect within half a minute. Waits are logged as waits, never as work.
async function waitForNextSlot(ctx: CampaignContext, plan: ShiftPlan, clock: ShiftClock): Promise<'continue' | 'stop'> {
  const start = Date.parse(plan.createdAt);
  const slotMs = plan.slotMinutes * 60_000;
  const endsAt = Date.parse(plan.endsAt);
  const now = clock.now();
  const boundary = Math.min(endsAt, start + Math.ceil((now + 5_000 - start) / slotMs) * slotMs);
  if (boundary <= now) return 'continue';
  appendEvent(ctx, { kind: 'shift.waiting', note: `until ${new Date(boundary).toISOString()}` });
  while (clock.now() < boundary) {
    if (fs.existsSync(path.join(ctx.runDir, 'stop-shift'))) return 'stop';
    await clock.sleep(Math.min(30_000, boundary - clock.now()));
  }
  return 'continue';
}

// The overnight shift: a durable schedule whose every unit of work is an Omega workflow batch or a
// deterministic stage, saved before and after each slot. A restart marks the interrupted slot,
// resumes its batch from the last checkpoint, and carries on until the planned end.
export async function runShift(ctx: CampaignContext, deps: CampaignRunDeps = {}, clock: ShiftClock = realClock): Promise<ShiftPlan> {
  const plan = readShiftPlan(ctx);
  if (!plan) throw new Error(`Run ${ctx.runId} has no shift plan`);
  if (plan.status === 'finished') throw new Error(`The shift of run ${ctx.runId} already finished`);

  const interrupted = plan.slots.filter(s => s.status === 'running');
  for (const slot of interrupted) {
    slot.status = 'failed';
    slot.note = 'the controller stopped during this slot; an unfinished batch is resumed next';
    slot.finishedAt = new Date(clock.now()).toISOString();
  }
  savePlan(ctx, plan);
  appendEvent(ctx, { kind: plan.slots.length === 0 ? 'shift.started' : 'shift.resumed', note: `ends ${plan.endsAt}; ${interrupted.length} interrupted slot(s)` });

  let stopped = false;
  while (clock.now() < Date.parse(plan.endsAt)) {
    if (fs.existsSync(path.join(ctx.runDir, 'stop-shift'))) {
      stopped = true;
      break;
    }
    let open = unfinishedBatch(ctx);
    while (open !== null) {
      const planSlots = [...plan.slots].reverse();
      const failedResumes = planSlots.filter(s => s.kind === 'resume' && s.batchId === open && s.status === 'failed');
      if (failedResumes.length >= MAX_FAILED_RESUMES) {
        abandonBatch(ctx, open, `resumed ${failedResumes.length} times without finishing; last error: ${failedResumes[0].note ?? 'unknown'}`);
        open = unfinishedBatch(ctx);
      } else {
        break;
      }
    }
    const work: Work = open ? { kind: 'resume', batchId: open } : nextWork(ctx, plan, clock.now());
    if (work.kind !== 'idle') await runSlot(ctx, plan, work, deps, clock);
    if (clock.now() >= Date.parse(plan.endsAt)) break;
    if ((await waitForNextSlot(ctx, plan, clock)) === 'stop') {
      stopped = true;
      break;
    }
  }
  if (stopped) appendEvent(ctx, { kind: 'shift.stop_requested', note: 'a stop-shift file was found' });

  plan.status = 'finished';
  savePlan(ctx, plan);
  const counts = ['succeeded', 'failed'].map(status => `${plan.slots.filter(s => s.status === status).length} ${status}`).join(', ');
  appendEvent(ctx, { kind: 'shift.finished', note: `${plan.slots.length} slots: ${counts}` });
  return plan;
}
