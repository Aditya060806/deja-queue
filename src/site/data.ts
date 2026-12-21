import fs from 'node:fs';
import path from 'node:path';
import { buildReportModel, ReportModel, ReportCase } from '../report/model.js';
import { byCodeUnit } from '../verify/manifest.js';

export type RunKind = 'shift' | 'live' | 'drill' | 'record';

export interface StepRecord { nodeId: string; starts: Array<{ at: string; pid: number | null; seq: number }>; finishedAt: string | null; failedAt: string | null }
export interface BatchRecord {
  batchId: string; caseId: string | null; slotKind: string | null; status: string | null;
  startedAt: string | null; finishedAt: string | null; steps: StepRecord[]; checkpoints: number;
  resumes: Array<{ at: string; pid: number | null; seq: number; line: number | null; note: string | null }>; repeatedSteps: string[];
}
export interface LedgerInvoice { id: string; operationId: string; amount: number; createdAt: string | null }
export interface LedgerRequest { seq: number; idempotencyKey: string | null; operationId: string; amount: number; status: string }
export interface LedgerDelivery { deliveryId: string; operationId: string; attempt: number; fault: string; outcome: string | null; invoiceCountAfter: number | null; triggerConfirmed: boolean | null }
export interface Ledger { invoices: LedgerInvoice[]; requests: LedgerRequest[]; deliveries: LedgerDelivery[]; verdict: string | null; reasons: string[] }
export interface SiteCase extends ReportCase {
  runId: string; batchId: string | null; rejectedAttempts: number; caseSha256: string | null; definition: unknown;
  facts: string[]; original: Ledger | null; regression: { original: Ledger | null; candidate: Ledger | null } | null;
  diffs: Array<{ attempt: number; file: string; text: string }>;
}
export interface SiteRun {
  id: string; kind: RunKind; title: string | null; date: string | null; publishedAt: string | null; revision: string | null;
  hasReport: boolean; hasLog: boolean; hasNote: boolean; files: string[]; model: ReportModel | null;
  batches: BatchRecord[]; cases: SiteCase[]; problems: string[];
  reclaims: Array<{ at: string; pid: number | null; seq: number; line: number; note: string | null }>;
}
export interface SiteTotals {
  runs: number; shifts: number; longShifts: number; unattendedMinutes: number; experiments: number; failuresReproduced: number;
  repairsAttempted: number; repairsVerified: number; rejectedAttempts: number; rechecks: number; rechecksHeld: number;
  analysesPassed: number; pullRequests: number; drills: number; repeatedAfterRestart: number;
}
export interface SiteData {
  generatedAt: string; revision: string | null; runs: SiteRun[]; cases: SiteCase[]; totals: SiteTotals;
  featured: { runId: string; caseId: string } | null; problems: string[];
}

function readJson(file: string, problems: string[], root: string): any {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    problems.push(`${path.relative(root, file).replaceAll('\\', '/')}: ${(err as Error).message.split('\n')[0]}`);
    return null;
  }
}

function getAllFiles(dir: string, baseDir: string): string[] {
  let files: string[] = [];
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(baseDir, fullPath).replaceAll('\\', '/');
    if (entry.isDirectory()) {
      files = files.concat(getAllFiles(fullPath, baseDir));
    } else {
      files.push(relPath);
    }
  }
  return files.sort(byCodeUnit);
}

function cleanLedger(l: any): Ledger {
  return {
    invoices: (l?.invoices ?? []).map((i: any) => ({ id: i.id ?? '', operationId: i.operationId ?? '', amount: i.amount ?? 0, createdAt: i.createdAt ?? null })),
    requests: (l?.requests ?? []).map((r: any) => ({ seq: r.seq ?? 0, idempotencyKey: r.idempotencyKey ?? null, operationId: r.operationId ?? '', amount: r.amount ?? 0, status: r.status ?? '' })),
    deliveries: (l?.deliveries ?? []).map((d: any) => ({ deliveryId: d.deliveryId ?? '', operationId: d.operationId ?? '', attempt: d.attempt ?? 0, fault: d.fault ?? '', outcome: d.outcome ?? null, invoiceCountAfter: d.invoiceCountAfter ?? null, triggerConfirmed: d.triggerConfirmed ?? null })),
    verdict: l?.verdict ?? null,
    reasons: (l?.reasons ?? []).map(String)
  };
}

function readEvents(folderPath: string, runProblems: string[]): { events: any[]; eventLines: number[] } {
  const eventsFile = path.join(folderPath, 'events.jsonl');
  if (!fs.existsSync(eventsFile)) return { events: [], eventLines: [] };
  const events: any[] = [];
  const eventLines: number[] = [];
  const lines = fs.readFileSync(eventsFile, 'utf8').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line));
      eventLines.push(i + 1);
    } catch {
      // buildReportModel already reports errors.
    }
  }
  return { events, eventLines };
}

function stepsOf(bEvents: any[]): StepRecord[] {
  const steps: StepRecord[] = [];
  const nodeIds = [...new Set(bEvents.filter(e => e.kind === 'workflow.step.started').map(e => e.nodeId))];
  for (const nid of nodeIds) {
    const sEvents = bEvents.filter(e => e.nodeId === nid);
    const finishedE = sEvents.filter(e => e.kind === 'workflow.step.finished');
    const failedE = sEvents.filter(e => e.kind === 'workflow.step.failed');
    steps.push({
      nodeId: nid,
      starts: sEvents.filter(e => e.kind === 'workflow.step.started').map(e => ({ at: e.ts, pid: typeof e.pid === 'number' ? e.pid : null, seq: e.seq })),
      finishedAt: finishedE.length > 0 ? finishedE.at(-1)!.ts : null,
      failedAt: failedE.length > 0 ? failedE.at(-1)!.ts : null
    });
  }
  return steps;
}

function readBatches(run: SiteRun, eventPairs: Array<{ event: any; line: number }>): BatchRecord[] {
  const batches: BatchRecord[] = [];
  const events = eventPairs.map(p => p.event);
  const batchIds = [...new Set(events.filter(e => e.batchId).map(e => e.batchId))];
  for (const batchId of batchIds) {
    const bEventPairs = eventPairs.filter(p => p.event.batchId === batchId);
    const bEvents = bEventPairs.map(p => p.event);
    const started = bEvents.find(e => e.kind === 'batch.started');
    const finished = bEvents.find(e => e.kind === 'batch.finished');
    const failed = bEvents.find(e => e.kind === 'batch.failed');
    const slotStarted = bEvents.find(e => e.kind === 'slot.started');
    batches.push({
      batchId,
      caseId: (finished?.caseId ?? failed?.caseId ?? slotStarted?.caseId) ?? null,
      slotKind: slotStarted?.status ?? null,
      status: finished?.status ?? (failed ? 'failed' : null),
      startedAt: started?.ts ?? null,
      finishedAt: (finished?.ts ?? failed?.ts) ?? null,
      steps: stepsOf(bEvents),
      checkpoints: bEvents.filter(e => e.kind === 'workflow.checkpointed').length,
      resumes: bEventPairs.filter(p => p.event.kind === 'batch.resumed').map(p => ({ 
        at: p.event.ts, 
        pid: typeof p.event.pid === 'number' ? p.event.pid : null, 
        seq: p.event.seq, 
        line: p.line,
        note: p.event.note ?? null
      })),
      repeatedSteps: run.model!.repeatedAfterRestart.find(r => r.batchId === batchId)?.nodeIds ?? []
    });
  }
  return batches;
}

function readCase(run: SiteRun, folderPath: string, rCase: ReportCase): SiteCase {
  const caseDir = path.join(folderPath, 'cases', rCase.caseId);
  const batch = run.batches.find(b => b.caseId === rCase.caseId && b.slotKind !== 'recheck');
  const sha256 = fs.existsSync(path.join(caseDir, 'case.sha256')) ? fs.readFileSync(path.join(caseDir, 'case.sha256'), 'utf8').trim() : null;
  const def = fs.existsSync(path.join(caseDir, 'case.json')) ? readJson(path.join(caseDir, 'case.json'), run.problems, folderPath) : null;
  const exp = fs.existsSync(path.join(caseDir, 'experiment.json')) ? readJson(path.join(caseDir, 'experiment.json'), run.problems, folderPath) : null;
  const verFile = path.join(caseDir, `verification-a${rCase.attempts}.json`);
  let regression: { original: Ledger | null; candidate: Ledger | null } | null = null;
  if (fs.existsSync(verFile)) {
    const ver = readJson(verFile, run.problems, folderPath);
    if (ver?.regression) regression = { original: ver.regression.original ? cleanLedger(ver.regression.original) : null, candidate: ver.regression.candidate ? cleanLedger(ver.regression.candidate) : null };
  }
  const diffs: Array<{ attempt: number; file: string; text: string }> = [];
  for (let n = 1; n <= rCase.attempts; n++) {
    const diffFile = path.join(caseDir, `candidate-a${n}.diff`);
    if (fs.existsSync(diffFile)) {
      diffs.push({ attempt: n, file: `candidate-a${n}.diff`, text: fs.readFileSync(diffFile, 'utf8').replaceAll('\r\n', '\n') });
    }
  }
  return {
    ...rCase,
    runId: run.id,
    batchId: batch?.batchId ?? null,
    rejectedAttempts: rCase.history.filter(h => h.repairStatus === 'PROPOSED' && h.verdict === 'BLOCKED').length,
    caseSha256: sha256,
    definition: def,
    facts: (Array.isArray(exp?.facts) ? exp.facts : []).map(String),
    original: exp?.observations?.[0] ? cleanLedger(exp.observations[0]) : null,
    regression,
    diffs
  };
}

function compareRuns(a: SiteRun, b: SiteRun): number {
  if (a.date !== b.date) {
    if (!a.date) return 1;
    if (!b.date) return -1;
    return byCodeUnit(b.date, a.date);
  }
  const aFirst = a.model?.timeline.firstEventAt ?? '0';
  const bFirst = b.model?.timeline.firstEventAt ?? '0';
  if (aFirst !== bFirst) return byCodeUnit(bFirst, aFirst);
  return byCodeUnit(a.id, b.id);
}

function totalsOf(runs: SiteRun[]): SiteTotals {
  const allCases = runs.flatMap(r => r.cases);
  const shifts = runs.filter(r => r.kind === 'shift');
  return {
    runs: runs.filter(r => r.model).length,
    shifts: shifts.length,
    longShifts: shifts.filter(r => (r.model?.timeline.elapsedMinutes ?? 0) >= 360).length,
    unattendedMinutes: shifts.filter(r => (r.model?.timeline.elapsedMinutes ?? 0) >= 360).reduce((n, r) => n + (r.model?.timeline.elapsedMinutes ?? 0), 0),
    experiments: allCases.length,
    failuresReproduced: allCases.filter(c => c.experimentStatus === 'BUG_CONFIRMED').length,
    repairsAttempted: allCases.filter(c => c.attempts > 0).length,
    repairsVerified: allCases.filter(c => c.verdict === 'READY_FOR_REVIEW' || c.verdict === 'AWAITING_ANALYSIS').length,
    rejectedAttempts: allCases.reduce((n, c) => n + c.rejectedAttempts, 0),
    rechecks: runs.reduce((n, r) => n + (r.model?.measures.rechecks ?? 0), 0),
    rechecksHeld: runs.reduce((n, r) => n + (r.model?.measures.rechecksHeld ?? 0), 0),
    analysesPassed: allCases.filter(c => c.analysis.status === 'passed').length,
    pullRequests: new Set(allCases.map(c => c.pullRequest?.number).filter(n => n !== undefined)).size,
    drills: runs.filter(r => r.kind === 'drill').length,
    repeatedAfterRestart: runs.reduce((n, r) => n + (r.model?.repeatedCount ?? 0), 0)
  };
}

function featuredOf(runs: SiteRun[]): { runId: string; caseId: string } | null {
  for (const run of runs) {
    const fc = run.cases.find(c => c.scenario === 'T03' && c.verdict === 'READY_FOR_REVIEW' && c.analysis.status === 'passed');
    if (fc) return { runId: run.id, caseId: fc.caseId };
  }
  return null;
}

function readTitle(folderPath: string): string | null {
  const noteFile = path.join(folderPath, 'NOTE.md');
  if (!fs.existsSync(noteFile)) return null;
  const lines = fs.readFileSync(noteFile, 'utf8').split('\n');
  const heading = lines.find(l => l.startsWith('# '));
  return heading ? heading.substring(2).trim() : null;
}

function dateOf(id: string): string | null {
  const match = /20\d{6}/.exec(id);
  return match ? `${match[0].slice(0, 4)}-${match[0].slice(4, 6)}-${match[0].slice(6, 8)}` : null;
}

function readPublishedAt(folderPath: string, problems: string[]): string | null {
  const p = path.join(folderPath, 'report.json');
  if (!fs.existsSync(p)) return null;
  const report = readJson(p, problems, folderPath);
  return report?.generatedAt ?? null;
}

function kindOf(folderPath: string, events: any[]): RunKind {
  if (fs.existsSync(path.join(folderPath, 'shift.json'))) return 'shift';
  if (events.some(e => e.kind === 'batch.resumed')) return 'drill';
  if (fs.existsSync(path.join(folderPath, 'cases'))) return 'live';
  return 'record';
}

function revisionOf(model: ReportModel | null, events: any[]): string | null {
  const rev = model?.shift?.revision ?? model?.cases?.[0]?.originalRevision ?? null;
  if (rev) return rev;
  for (const e of events) {
    if (e.kind === 'campaign.started' && typeof e.note === 'string') {
      const match = /base ([0-9a-f]{40})/.exec(e.note);
      if (match) return match[1];
    }
  }
  return null;
}

function readRun(runsDir: string, id: string, generatedAt: string): SiteRun {
  const folderPath = path.join(runsDir, id);
  const runProblems: string[] = [];
  const eventsData = readEvents(folderPath, runProblems);
  // Each event keeps the line it was read from; then the log is put in sequence order.
  const eventPairs = eventsData.events.map((e, i) => ({ event: e, line: eventsData.eventLines[i] })).sort((a, b) => a.event.seq - b.event.seq);
  const events = eventPairs.map(p => p.event);
  const reclaims = eventPairs
    .filter(p => p.event.kind === 'owner.reclaimed')
    .map(p => ({ at: p.event.ts, pid: typeof p.event.pid === 'number' ? p.event.pid : null, seq: p.event.seq, line: p.line, note: p.event.note ?? null }));

  const model = (fs.existsSync(path.join(folderPath, 'cases')) || fs.existsSync(path.join(folderPath, 'shift.json'))) 
    ? buildReportModel(folderPath, generatedAt) : null;
  if (model) runProblems.push(...model.problems);
  const run: SiteRun = {
    id,
    kind: kindOf(folderPath, events),
    title: readTitle(folderPath),
    date: dateOf(id),
    publishedAt: readPublishedAt(folderPath, runProblems),
    revision: revisionOf(model, events),
    hasReport: fs.existsSync(path.join(folderPath, 'report.html')),
    hasLog: fs.existsSync(path.join(folderPath, 'events.jsonl')),
    hasNote: fs.existsSync(path.join(folderPath, 'NOTE.md')),
    files: getAllFiles(folderPath, folderPath),
    model,
    batches: [],
    cases: [],
    problems: runProblems,
    reclaims
  };
  if (model) {
    run.batches = readBatches(run, eventPairs);
    run.cases = model.cases.map(rCase => readCase(run, folderPath, rCase));
  }
  return run;
}

export function buildSiteData(root: string, options: { generatedAt?: string; revision?: string | null } = {}): SiteData {
  const runsDir = path.join(root, 'runs');
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const revision = ('revision' in options) ? (options.revision ?? null) : (process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GITHUB_SHA ?? null);
  const runs: SiteRun[] = [];
  if (fs.existsSync(runsDir)) {
    for (const folder of fs.readdirSync(runsDir)) {
      if (fs.statSync(path.join(runsDir, folder)).isDirectory()) {
        runs.push(readRun(runsDir, folder, generatedAt));
      }
    }
  }
  runs.sort(compareRuns);
  const globalProblems = runs.flatMap(r => r.problems.map(p => p.startsWith('runs/') ? p : `runs/${r.id}/${p}`));
  return { generatedAt, revision, runs, cases: runs.flatMap(r => r.cases), totals: totalsOf(runs), featured: featuredOf(runs), problems: [...new Set(globalProblems)] };
}
