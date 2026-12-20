import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CampaignContext, runSanitizer, writeCaseReceipt } from '../workflows/campaign-tools.js';
import { byCodeUnit } from '../verify/manifest.js';

const LOCAL_PATH_PATTERNS = [
  /(?<![A-Za-z0-9])[A-Za-z]:(\\\\|\\|\/)[A-Za-z0-9._ -]/,
  /\/home\/[^/\s"]+\//,
  /\/Users\/[^/\s"]+\//,
  /AppData/
];

export function localPathsIn(dir: string): Array<{ file: string; match: string }> {
  const results: Array<{ file: string; match: string }> = [];
  
  function walk(current: string) {
    if (!fs.existsSync(current)) return;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        const content = fs.readFileSync(full, 'utf8');
        for (const rx of LOCAL_PATH_PATTERNS) {
          const m = content.match(rx);
          if (m) {
            const rel = path.relative(dir, full).replace(/\\/g, '/');
            results.push({ file: rel, match: m[0] });
            break;
          }
        }
      }
    }
  }
  walk(dir);
  return results.sort((a, b) => byCodeUnit(a.file, b.file));
}

// The morning report's facts, built only from the exported public folder of one run. A fact that is
// not in a file is null; nothing here is estimated or invented.

export interface ReportCase {
  caseId: string;
  scenario: string | null;
  title: string | null;
  seed: number | null;
  experimentStatus: string | null;
  verdict: string;
  reasons: string[];
  nextAction: string | null;
  attempts: number;
  repairStatus: string | null;
  tirionStatus: string | null;
  tirionSessionId: string | null;
  candidateRevision: string | null;
  diffSha256: string | null;
  originalRevision: string | null;
  invoices: { original: number; candidate: number } | null;
  controls: Array<{ id: string; original: string | null; candidate: string | null }> | null;
  analysis: { status: string; url?: string; analyzedRevision?: string; note?: string };
  notes: { investigator: string | null; repairer: string | null; verifier: string | null };
  rechecks: Array<{ seed: number; status: string; candidateFailures: number | null; originalFailures: number | null }>;
  evidence: string[];
  history: Array<{ attempt: number; verdict: string | null; reasons: string[]; repairStatus: string | null; tirionSessionId: string | null; candidateRevision: string | null; diff: string | null }>;
  pullRequest: { number: number; url: string } | null;
}

export interface TraceEvent { ts: string; seq: number; pid: number | null; kind: string; batchId: string | null; caseId: string | null; status: string | null; note: string | null }

export interface ReportModel {
  runId: string;
  generatedAt: string;
  shift: null | {
    createdAt: string;
    endsAt: string;
    hours: number;
    slotMinutes: number;
    status: string;
    agentModel: string;
    tirionModel: string;
    revision: string | null;
    slots: { total: number; succeeded: number; failed: number; byKind: Record<string, number> };
    slotList: Array<{ index: number; kind: string; batchId: string | null; caseId: string | null; seed: number | null; status: string; note: string | null; startedAt: string | null; finishedAt: string | null }>;
  };
  timeline: {
    firstEventAt: string | null;
    lastEventAt: string | null;
    elapsedMinutes: number | null;
    events: number;
    workflowSteps: number;
    waits: number;
    waitMinutes: number;
    resumes: number;
    ownerReclaims: number;
    failures: number;
  };
  repeatedAfterRestart: Array<{ batchId: string; nodeIds: string[] }>;
  repeatedCount: number;
  trace: TraceEvent[];
  cases: ReportCase[];
  measures: {
    scenariosPlanned: number;
    scenariosRun: number;
    confirmedFailures: number;
    repairsAttempted: number;
    repairsVerified: number;
    readyForReview: number;
    awaitingAnalysis: number;
    blocked: number;
    inconclusive: number;
    noFailureObserved: number;
    rechecks: number;
    rechecksHeld: number;
    rechecksRegressed: number;
  };
  headline: string;
  needsYou: Array<{ caseId: string; title: string | null; verdict: string; nextAction: string | null }>;
  problems: string[];
}

// The events a person reads to follow the night: starts, resumes, takeovers, slots, waits and ends.
const TRACE_KINDS = /^(campaign|shift|batch|owner|slot)\./;

const VERDICT_ORDER = ['BLOCKED', 'INCONCLUSIVE', 'AWAITING_ANALYSIS', 'READY_FOR_REVIEW', 'PENDING', 'NO_FAILURE_OBSERVED'];

function writeTextAtomic(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}

// Refreshes the public folder from the private run: one receipt per case, every recheck and the
// shift plan, all through the same sanitizer as the receipts.
export function exportRunEvidence(ctx: CampaignContext): void {
  const sanitize = runSanitizer(ctx);
  const exportJson = (from: string, to: string) => writeTextAtomic(to, sanitize(JSON.stringify(JSON.parse(fs.readFileSync(from, 'utf8')), null, 2)));
  const casesDir = path.join(ctx.runDir, 'cases');
  for (const caseId of fs.existsSync(casesDir) ? fs.readdirSync(casesDir).sort(byCodeUnit) : []) {
    const caseDir = path.join(casesDir, caseId);
    if (!fs.existsSync(path.join(caseDir, 'experiment.json'))) continue;
    writeCaseReceipt(ctx, caseId);
    for (const name of fs.readdirSync(caseDir).filter(n => /^recheck-s[1-9][0-9]*\.json$/.test(n))) {
      exportJson(path.join(caseDir, name), path.join(ctx.publicDir, 'cases', caseId, name));
    }
  }

  // The public log is rebuilt from the private one, so a note written by an older controller
  // without path replacement is published with its paths replaced too.
  const eventsFile = path.join(ctx.runDir, 'events.jsonl');
  if (fs.existsSync(eventsFile)) {
    const publicEvents: string[] = [];
    for (const line of fs.readFileSync(eventsFile, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const entry = JSON.parse(line);
        if (typeof entry.note === 'string') entry.note = sanitize(entry.note);
        publicEvents.push(`${JSON.stringify(entry)}\n`);
      } catch {
        // A torn last line from a killed process is skipped, as the controller does.
      }
    }
    writeTextAtomic(path.join(ctx.publicDir, 'events.jsonl'), publicEvents.join(''));
  }

  const plan = path.join(ctx.runDir, 'shift.json');
  if (fs.existsSync(plan)) exportJson(plan, path.join(ctx.publicDir, 'shift.json'));
}

function readJson(file: string, problems: string[], root: string): any {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    problems.push(`${path.relative(root, file).replace(/\\/g, '/')}: ${(err as Error).message.split('\n')[0]}`);
    return null;
  }
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

function readEvents(publicDir: string, problems: string[]): any[] {
  const file = path.join(publicDir, 'events.jsonl');
  if (!fs.existsSync(file)) return [];
  const events: any[] = [];
  fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    try {
      events.push(JSON.parse(line));
    } catch {
      problems.push(`events.jsonl: line ${i + 1} is not JSON`);
    }
  });
  return events.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
}

function timelineOf(events: any[]): ReportModel['timeline'] {
  const stamps = events.map(e => Date.parse(e.ts)).filter(Number.isFinite);
  const first = stamps.length ? Math.min(...stamps) : null;
  const last = stamps.length ? Math.max(...stamps) : null;
  let waitMs = 0;
  events.forEach((e, i) => {
    if (e.kind !== 'shift.waiting' || i + 1 >= events.length) return;
    const gap = Date.parse(events[i + 1].ts) - Date.parse(e.ts);
    if (Number.isFinite(gap) && gap > 0) waitMs += gap;
  });
  const count = (...kinds: string[]) => events.filter(e => kinds.includes(e.kind)).length;
  return {
    firstEventAt: first === null ? null : new Date(first).toISOString(),
    lastEventAt: last === null ? null : new Date(last).toISOString(),
    elapsedMinutes: first === null || last === null ? null : Math.floor((last - first) / 60_000),
    events: events.length,
    workflowSteps: count('workflow.step.finished'),
    waits: count('shift.waiting'),
    waitMinutes: Math.floor(waitMs / 60_000),
    resumes: count('campaign.resumed', 'batch.resumed', 'shift.resumed'),
    ownerReclaims: count('owner.reclaimed'),
    failures: count('slot.failed', 'batch.failed', 'workflow.step.failed')
  };
}

// For each resume of a batch, the steps that had finished before it and started again after it.
function repeatedSteps(events: any[]): Array<{ batchId: string; nodeIds: string[] }> {
  const out: Array<{ batchId: string; nodeIds: string[] }> = [];
  for (const resume of events.filter(e => e.kind === 'batch.resumed' && e.batchId)) {
    const ofBatch = events.filter(e => e.batchId === resume.batchId);
    const finishedBefore = new Set(ofBatch.filter(e => e.seq < resume.seq && e.kind === 'workflow.step.finished').map(e => e.nodeId));
    const startedAfter = new Set(ofBatch.filter(e => e.seq > resume.seq && e.kind === 'workflow.step.started').map(e => e.nodeId));
    const nodeIds = [...startedAfter].filter(id => finishedBefore.has(id)).sort(byCodeUnit);
    if (nodeIds.length) out.push({ batchId: resume.batchId, nodeIds });
  }
  return out;
}

function caseFrom(receipt: any, rechecks: ReportCase['rechecks'], history: ReportCase['history'], pullRequest: ReportCase['pullRequest']): ReportCase {
  const notes = receipt.agentNotes ?? {};
  return {
    caseId: receipt.caseId,
    scenario: text(receipt.scenario),
    title: text(receipt.title),
    seed: typeof receipt.seed === 'number' ? receipt.seed : null,
    experimentStatus: text(receipt.experimentStatus),
    verdict: text(receipt.verdict) ?? 'PENDING',
    reasons: Array.isArray(receipt.reasons) ? receipt.reasons.map(String) : [],
    nextAction: text(receipt.nextAction),
    attempts: typeof receipt.attempts === 'number' ? receipt.attempts : 0,
    repairStatus: text(receipt.latest?.repairStatus),
    tirionStatus: text(receipt.latest?.tirionStatus),
    tirionSessionId: text(receipt.latest?.tirionSessionId),
    candidateRevision: text(receipt.latest?.candidateRevision),
    diffSha256: text(receipt.latest?.diffSha256),
    originalRevision: text(receipt.originalRevision),
    invoices: receipt.comparison?.caseInvoiceCount ?? null,
    controls: receipt.comparison?.controls ?? null,
    analysis: receipt.analysis ?? { status: 'missing' },
    notes: {
      investigator: text(notes.investigator?.rationale),
      repairer: text(notes.repairer?.notes),
      verifier: text(notes.verifier?.summary)
    },
    rechecks,
    evidence: Array.isArray(receipt.evidence) ? receipt.evidence.map(String) : [],
    history,
    pullRequest
  };
}

export function buildReportModel(publicDir: string, generatedAt: string = new Date().toISOString()): ReportModel {
  const problems: string[] = [];
  const events = readEvents(publicDir, problems);

  const planFile = path.join(publicDir, 'shift.json');
  const plan = fs.existsSync(planFile) ? readJson(planFile, problems, publicDir) : null;
  const slots: any[] = Array.isArray(plan?.slots) ? plan.slots : [];
  const shift: ReportModel['shift'] = plan ? {
    createdAt: plan.createdAt,
    endsAt: plan.endsAt,
    hours: plan.hours,
    slotMinutes: plan.slotMinutes,
    status: plan.status,
    agentModel: plan.agentModel,
    tirionModel: plan.tirionModel,
    revision: text(plan.baseRevision),
    slots: {
      total: slots.length,
      succeeded: slots.filter(s => s.status === 'succeeded').length,
      failed: slots.filter(s => s.status === 'failed').length,
      byKind: slots.reduce((acc: Record<string, number>, s) => ({ ...acc, [s.kind]: (acc[s.kind] ?? 0) + 1 }), {})
    },
    slotList: slots.map(s => ({
      index: s.index,
      kind: s.kind,
      batchId: text(s.batchId),
      caseId: text(s.caseId),
      seed: typeof s.seed === 'number' ? s.seed : null,
      status: s.status,
      note: text(s.note),
      startedAt: text(s.startedAt),
      finishedAt: text(s.finishedAt)
    }))
  } : null;

  const cases: ReportCase[] = [];
  const casesDir = path.join(publicDir, 'cases');
  for (const caseId of fs.existsSync(casesDir) ? fs.readdirSync(casesDir).sort(byCodeUnit) : []) {
    const dir = path.join(casesDir, caseId);
    const receiptFile = path.join(dir, 'receipt.json');
    if (!fs.existsSync(receiptFile)) {
      problems.push(`cases/${caseId}/receipt.json: missing`);
      continue;
    }
    const receipt = readJson(receiptFile, problems, publicDir);
    if (!receipt || typeof receipt.caseId !== 'string') {
      if (receipt) problems.push(`cases/${caseId}/receipt.json: no caseId`);
      continue;
    }
    const rechecks = fs.readdirSync(dir)
      .filter(n => /^recheck-s[1-9][0-9]*\.json$/.test(n))
      .map(n => readJson(path.join(dir, n), problems, publicDir))
      .filter(Boolean)
      .map((r: any) => ({ seed: r.seed, status: r.status, candidateFailures: r.candidateFailures ?? null, originalFailures: r.originalFailures ?? null }))
      .sort((a, b) => a.seed - b.seed);

    const history: ReportCase['history'] = [];
    let pullRequest: ReportCase['pullRequest'] = null;
    if (typeof receipt.attempts === 'number') {
      for (let n = 1; n <= receipt.attempts; n++) {
        const repairFile = path.join(dir, `repair-a${n}.json`);
        if (!fs.existsSync(repairFile)) continue;
        const repair = readJson(repairFile, problems, publicDir);
        // A damaged repair file is already listed as a problem; its attempt is left out.
        if (!repair) continue;
        const decisionFile = path.join(dir, `decision-a${n}.json`);
        const decision = fs.existsSync(decisionFile) ? readJson(decisionFile, problems, publicDir) : null;
        const verificationFile = path.join(dir, `verification-a${n}.json`);
        const verification = fs.existsSync(verificationFile) ? readJson(verificationFile, problems, publicDir) : null;

        const evidence = Array.isArray(receipt.evidence) ? receipt.evidence : [];
        history.push({
          attempt: n,
          verdict: text(decision?.verdict ?? verification?.verdict),
          reasons: strings(Array.isArray(decision?.reasons) ? decision.reasons : verification?.reasons),
          repairStatus: text(repair.status),
          tirionSessionId: text(repair.tirion?.tirionSessionId),
          candidateRevision: text(repair.candidateRevision),
          diff: evidence.includes(`candidate-a${n}.diff`) ? `candidate-a${n}.diff` : null
        });
      }

      const lastPublish = path.join(dir, `publish-a${receipt.attempts}.json`);
      if (fs.existsSync(lastPublish)) {
        const pub = readJson(lastPublish, problems, publicDir);
        if (pub && typeof pub.prNumber === 'number' && typeof pub.prUrl === 'string') {
          pullRequest = { number: pub.prNumber, url: pub.prUrl };
        }
      }
    }

    cases.push(caseFrom(receipt, rechecks, history, pullRequest));
  }
  const rank = (v: string) => (VERDICT_ORDER.includes(v) ? VERDICT_ORDER.indexOf(v) : VERDICT_ORDER.length);
  cases.sort((a, b) => rank(a.verdict) - rank(b.verdict) || a.caseId.localeCompare(b.caseId));

  const countVerdict = (v: string) => cases.filter(c => c.verdict === v).length;
  const allRechecks = cases.flatMap(c => c.rechecks);
  const measures: ReportModel['measures'] = {
    scenariosPlanned: 6,
    scenariosRun: new Set(cases.map(c => c.scenario).filter(Boolean)).size,
    confirmedFailures: cases.filter(c => c.experimentStatus === 'BUG_CONFIRMED').length,
    repairsAttempted: cases.filter(c => c.attempts > 0).length,
    repairsVerified: countVerdict('AWAITING_ANALYSIS') + countVerdict('READY_FOR_REVIEW'),
    readyForReview: countVerdict('READY_FOR_REVIEW'),
    awaitingAnalysis: countVerdict('AWAITING_ANALYSIS'),
    blocked: countVerdict('BLOCKED'),
    inconclusive: countVerdict('INCONCLUSIVE'),
    noFailureObserved: countVerdict('NO_FAILURE_OBSERVED'),
    rechecks: allRechecks.length,
    rechecksHeld: allRechecks.filter(r => r.status === 'HELD').length,
    rechecksRegressed: allRechecks.filter(r => r.status === 'REGRESSED').length
  };

  const twin = cases.some(c => c.experimentStatus === 'BUG_CONFIRMED' && (c.invoices?.original ?? 0) >= 2);
  const sentences = [
    twin ? 'Good morning. One order had a twin.' : 'Good morning.',
    `${measures.scenariosRun} of 6 scenarios ran.`,
    `${measures.confirmedFailures} produced a duplicate or a stuck job on the original worker.`,
    `${measures.repairsVerified} of ${measures.repairsAttempted} Tirion repairs passed independent verification.`
  ];
  if (measures.blocked || measures.inconclusive) sentences.push(`${measures.blocked} blocked and ${measures.inconclusive} inconclusive need attention.`);
  if (measures.awaitingAnalysis) sentences.push(`${measures.awaitingAnalysis} await SonarQube analysis.`);

  const repeated = repeatedSteps(events);
  return {
    runId: path.basename(path.resolve(publicDir)),
    generatedAt,
    shift,
    timeline: timelineOf(events),
    repeatedAfterRestart: repeated,
    repeatedCount: repeated.reduce((n, r) => n + r.nodeIds.length, 0),
    trace: events.filter(e => TRACE_KINDS.test(String(e.kind))).map(e => ({ ts: String(e.ts), seq: Number(e.seq) || 0, pid: typeof e.pid === 'number' ? e.pid : null, kind: String(e.kind), batchId: text(e.batchId), caseId: text(e.caseId), status: text(e.status), note: text(e.note) })),
    cases,
    measures,
    headline: sentences.join(' '),
    needsYou: cases.filter(c => c.verdict !== 'NO_FAILURE_OBSERVED').map(c => ({ caseId: c.caseId, title: c.title, verdict: c.verdict, nextAction: c.nextAction })),
    problems
  };
}
