import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildSiteData, SiteData, SiteRun } from '../src/site/data.js';

// Supervisor-written acceptance tests for the website's data manifest. Every number the site shows
// must come from the published files under runs/. The facts pinned here belong to runs that are
// finished and never change; totals are checked as sums, so a new run cannot break them.

const ROOT = process.cwd();
const AT = '2026-12-21T12:00:00.000Z';
let cached: SiteData | null = null;
function data(): SiteData {
  cached ??= buildSiteData(ROOT, { generatedAt: AT, revision: 'a'.repeat(40) });
  return cached;
}
function run(id: string): SiteRun {
  const found = data().runs.find(r => r.id === id);
  assert.ok(found, `run ${id} is listed`);
  return found;
}

test('every folder under runs/ is a run, with its kind, date, title and files', () => {
  const folders = fs.readdirSync(path.join(ROOT, 'runs'), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort();
  assert.deepStrictEqual(data().runs.map(r => r.id).sort(), folders);
  assert.strictEqual(data().generatedAt, AT);
  assert.strictEqual(data().revision, 'a'.repeat(40));
  assert.strictEqual(run('night-20261219').kind, 'shift');
  assert.strictEqual(run('shift-20261220').kind, 'shift');
  assert.strictEqual(run('drill-t03-20261220').kind, 'drill');
  assert.strictEqual(run('t03-t04-live-20261220').kind, 'live');
  assert.strictEqual(run('tirion-sessions').kind, 'record');
  assert.strictEqual(run('milestone-2a').kind, 'record');
  assert.strictEqual(run('milestone-2a').model, null, 'a folder without cases or a shift plan has no report model');
  assert.strictEqual(run('night-20261219').date, '2026-12-19');
  assert.strictEqual(run('tirion-sessions').date, null);
  assert.match(run('night-20261219').title ?? '', /night|shift|seven/i, 'the title is the first heading of NOTE.md');
  const night = run('night-20261219');
  assert.ok(night.hasReport && night.hasLog && night.hasNote);
  assert.ok(night.files.includes('events.jsonl') && night.files.includes('cases/T04-s1/receipt.json'), 'files are relative, with forward slashes');
  assert.deepStrictEqual(night.files, [...night.files].sort(), 'files are sorted');
  assert.strictEqual(night.revision?.slice(0, 7), 'bc9dd2f');
  assert.strictEqual(run('drill-t03-20261221').revision?.slice(0, 7), '791a650');
  assert.match(night.publishedAt ?? '', /^2026-12-\d\dT/, 'publishedAt is the exported report.json generatedAt');
});

test('runs are ordered newest first by the date in their name, then by their first event', () => {
  const dates = data().runs.map(r => r.date ?? '');
  const dated = dates.filter(Boolean);
  assert.deepStrictEqual(dated, [...dated].sort().reverse());
  assert.ok(dates.indexOf('') > dates.lastIndexOf(dated[dated.length - 1]), 'runs without a date come last');
  const sameDay = data().runs.filter(r => r.date === '2026-12-20').map(r => r.id);
  assert.deepStrictEqual(sameDay, ['t03-t04-live-20261220', 'shift-20261220', 'drill-t03-20261220', 't07-live-20261220b', 't07-live-20261220', 'sonarqube-main-20261220'], 'on one day, the latest first event comes first, and a run without events last');
  assert.ok(run('night-20261219').hasReport, 'hasReport means the morning report page exists');
  assert.ok(!run('tirion-sessions').hasReport);
});

test('the report model of each run is the one the morning report uses', () => {
  const night = run('night-20261219');
  assert.ok(night.model);
  assert.strictEqual(night.model.shift?.slots.total, 21);
  assert.strictEqual(night.model.shift?.slots.succeeded, 21);
  assert.strictEqual(night.model.timeline.elapsedMinutes, 420);
  assert.strictEqual(night.model.timeline.events, 596);
  assert.strictEqual(night.model.measures.rechecksHeld, 15);
  const second = run('shift-20261220');
  assert.strictEqual(second.model?.shift?.slots.succeeded, 12);
  assert.strictEqual(second.model?.shift?.slots.failed, 9);
  assert.deepStrictEqual(data().problems, [], 'the published runs have no damaged files');
});

test('batches follow the run log: steps, pids, checkpoints, resumes and repeated steps', () => {
  const drill = run('drill-t03-20261221');
  assert.strictEqual(drill.batches.length, 1);
  const b = drill.batches[0];
  assert.strictEqual(b.batchId, 'b01');
  assert.strictEqual(b.caseId, 'T03-s1');
  assert.strictEqual(b.status, 'READY_FOR_REVIEW');
  assert.deepStrictEqual(b.steps.map(s => s.nodeId), ['input', 'investigate', 'experiment', 'plan_repair', 'repair', 'verify', 'analyze', 'latest', 'explain', 'record_explanation', 'report', 'final']);
  const verify = b.steps.find(s => s.nodeId === 'verify');
  assert.strictEqual(verify?.starts.length, 2, 'verify started before the kill and again after the resume');
  assert.deepStrictEqual(verify?.starts.map(s => s.pid), [37008, 37132]);
  assert.strictEqual(verify?.finishedAt, '2026-12-21T08:24:44.978Z');
  assert.strictEqual(b.steps.find(s => s.nodeId === 'repair')?.starts.length, 1, 'Tirion was not asked twice');
  assert.strictEqual(b.resumes.length, 1);
  assert.strictEqual(b.resumes[0].pid, 37132);
  assert.strictEqual(b.resumes[0].note, 'next verify');
  assert.deepStrictEqual(b.repeatedSteps, []);
  assert.ok(b.checkpoints >= 12);
  assert.strictEqual(b.startedAt, '2026-12-21T08:21:44.859Z');
  assert.strictEqual(b.finishedAt, '2026-12-21T08:25:30.117Z');

  const second = run('shift-20261220');
  const recheck = second.batches.find(x => x.batchId === 'b13');
  assert.strictEqual(recheck?.slotKind, 'recheck');
  assert.strictEqual(recheck?.caseId, 'T02-s1');
  assert.strictEqual(recheck?.status, 'failed');
  assert.ok(recheck?.steps.find(s => s.nodeId === 'explain')?.failedAt, 'a failed step keeps the time it failed');
  assert.strictEqual(second.batches.find(x => x.batchId === 'b01')?.slotKind, 'investigate');
  assert.strictEqual(second.batches.length, 21);
});

test('each case carries its receipt facts, frozen evidence, ledgers and every diff', () => {
  const t03 = data().cases.find(c => c.runId === 'drill-t03-20261221' && c.caseId === 'T03-s1');
  assert.ok(t03);
  assert.strictEqual(t03.verdict, 'READY_FOR_REVIEW');
  assert.strictEqual(t03.batchId, 'b01');
  assert.strictEqual(t03.pullRequest?.number, 15);
  assert.match(t03.caseSha256 ?? '', /^[0-9a-f]{64}$/);
  assert.strictEqual((t03.definition as any)?.deliveries?.[0]?.fault, 'post_commit');
  assert.ok(t03.facts.some(f => /none carried an idempotency key/.test(f)));
  assert.strictEqual(t03.original?.invoices.length, 2);
  assert.deepStrictEqual(t03.original?.deliveries.map(d => d.outcome), ['crashed_post_commit', 'completed']);
  assert.strictEqual(t03.original?.requests[0].idempotencyKey, null);
  assert.strictEqual(t03.regression?.original?.invoices.length, 2);
  assert.strictEqual(t03.regression?.candidate?.invoices.length, 1);
  assert.strictEqual(t03.diffs.length, 1);
  assert.strictEqual(t03.diffs[0].file, 'candidate-a1.diff');
  assert.match(t03.diffs[0].text, /^\+\s+idempotencyKey: job\.operationId$/m);
  assert.ok(!t03.diffs[0].text.includes('\r'), 'diffs use LF line endings');
  assert.strictEqual(t03.rejectedAttempts, 0);

  const t04 = data().cases.find(c => c.runId === 'night-20261219' && c.caseId === 'T04-s1');
  assert.strictEqual(t04?.attempts, 2);
  assert.strictEqual(t04?.rejectedAttempts, 1, 'the verifier blocked the first attempt');
  assert.deepStrictEqual(t04?.diffs.map(d => d.attempt), [1, 2]);
  assert.strictEqual(t04?.history[0].verdict, 'BLOCKED');

  const t05 = data().cases.find(c => c.runId === 'night-20261219' && c.caseId === 'T05-s1');
  assert.strictEqual(t05?.verdict, 'NO_FAILURE_OBSERVED');
  assert.deepStrictEqual(t05?.diffs, []);
  assert.strictEqual(t05?.regression, null, 'no repair, so no regression run');

  const failedRepair = data().cases.find(c => c.runId === 't03-live-20261219' && c.caseId === 'T03-s1');
  assert.strictEqual(failedRepair?.rejectedAttempts, 0, 'a repair that proposed nothing is not a rejected attempt');
});

test('totals are sums over the runs, and match the published claims', () => {
  const d = data();
  const withModel = d.runs.filter(r => r.model);
  const t = d.totals;
  assert.strictEqual(t.runs, withModel.length);
  assert.strictEqual(t.experiments, d.cases.length);
  assert.strictEqual(d.cases.length, withModel.reduce((n, r) => n + r.cases.length, 0));
  assert.strictEqual(t.failuresReproduced, d.cases.filter(c => c.experimentStatus === 'BUG_CONFIRMED').length);
  assert.strictEqual(t.repairsAttempted, d.cases.filter(c => c.attempts > 0).length);
  assert.strictEqual(t.repairsVerified, d.cases.filter(c => c.verdict === 'READY_FOR_REVIEW' || c.verdict === 'AWAITING_ANALYSIS').length);
  assert.strictEqual(t.rejectedAttempts, d.cases.reduce((n, c) => n + c.rejectedAttempts, 0));
  assert.strictEqual(t.rechecks, withModel.reduce((n, r) => n + (r.model?.measures.rechecks ?? 0), 0));
  assert.strictEqual(t.rechecksHeld, withModel.reduce((n, r) => n + (r.model?.measures.rechecksHeld ?? 0), 0));
  assert.strictEqual(t.analysesPassed, d.cases.filter(c => c.analysis.status === 'passed').length);
  assert.strictEqual(t.pullRequests, new Set(d.cases.map(c => c.pullRequest?.number).filter(n => n !== undefined)).size);
  assert.strictEqual(t.shifts, d.runs.filter(r => r.kind === 'shift').length);
  assert.strictEqual(t.drills, d.runs.filter(r => r.kind === 'drill').length);
  const long = d.runs.filter(r => r.kind === 'shift' && (r.model?.timeline.elapsedMinutes ?? 0) >= 360);
  assert.strictEqual(t.longShifts, long.length);
  assert.strictEqual(t.unattendedMinutes, long.reduce((n, r) => n + (r.model?.timeline.elapsedMinutes ?? 0), 0));
  assert.strictEqual(t.repeatedAfterRestart, 0);
  // Claims the documents make about the finished runs.
  assert.ok(t.rejectedAttempts >= 10, 'the verifier blocked ten wrong repairs by 20 December');
  assert.ok(t.pullRequests >= 15);
  assert.ok(t.longShifts >= 2 && t.unattendedMinutes >= 840);
});

test('the featured case is a verified T03 with a passed analysis, from the newest such run', () => {
  const f = data().featured;
  assert.ok(f);
  const kase = data().cases.find(c => c.runId === f.runId && c.caseId === f.caseId);
  assert.strictEqual(kase?.scenario, 'T03');
  assert.strictEqual(kase?.verdict, 'READY_FOR_REVIEW');
  assert.strictEqual(kase?.analysis.status, 'passed');
  const candidates = data().runs.filter(r => r.cases.some(c => c.scenario === 'T03' && c.verdict === 'READY_FOR_REVIEW' && c.analysis.status === 'passed'));
  assert.strictEqual(f.runId, candidates[0].id);
});

test('a damaged or incomplete run folder is reported, not thrown', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-site-'));
  try {
    const caseDir = path.join(root, 'runs', 'broken-20261221', 'cases', 'T03-s1');
    fs.mkdirSync(caseDir, { recursive: true });
    fs.writeFileSync(path.join(caseDir, 'receipt.json'), '{ not json');
    // A second case whose receipt reads, but whose frozen definition is damaged.
    const okDir = path.join(root, 'runs', 'broken-20261221', 'cases', 'T05-s1');
    fs.mkdirSync(okDir, { recursive: true });
    fs.writeFileSync(path.join(okDir, 'receipt.json'), JSON.stringify({ caseId: 'T05-s1', scenario: 'T05', verdict: 'NO_FAILURE_OBSERVED', attempts: 0 }));
    fs.writeFileSync(path.join(okDir, 'case.json'), '{ damaged');
    fs.writeFileSync(path.join(root, 'runs', 'broken-20261221', 'events.jsonl'), '{"ts":"2026-12-21T00:00:00.000Z","seq":1,"kind":"batch.started","batchId":"b01"}\nnot json\n');
    fs.mkdirSync(path.join(root, 'runs', 'empty-20261221'));
    const d = buildSiteData(root, { generatedAt: AT, revision: null });
    const broken = d.runs.find(r => r.id === 'broken-20261221');
    assert.ok(broken);
    assert.ok(broken.problems.length >= 3, broken.problems.join('; '));
    assert.ok(d.problems.every(p => p.startsWith('runs/broken-20261221/')), d.problems.join('; '));
    assert.strictEqual(new Set(d.problems).size, d.problems.length, 'each problem is reported once');
    assert.ok(d.problems.includes('runs/broken-20261221/events.jsonl: line 2 is not JSON'), d.problems.join('; '));
    assert.ok(d.problems.some(p => p.startsWith('runs/broken-20261221/cases/T05-s1/case.json: ')), 'problems found while reading case files reach the site-wide list');
    assert.strictEqual(broken.cases.find(c => c.caseId === 'T05-s1')?.definition, null);
    assert.strictEqual(broken.batches[0]?.status, null, 'a batch with no end is unfinished');
    assert.strictEqual(d.runs.find(r => r.id === 'empty-20261221')?.kind, 'record');
    assert.strictEqual(d.featured, null);
    assert.strictEqual(d.revision, null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a root with no runs folder gives an empty manifest', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-site-'));
  try {
    const d = buildSiteData(root, { generatedAt: AT, revision: null });
    assert.deepStrictEqual(d.runs, []);
    assert.deepStrictEqual(d.cases, []);
    assert.strictEqual(d.totals.runs, 0);
    assert.strictEqual(d.featured, null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
