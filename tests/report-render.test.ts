import test from 'node:test';
import assert from 'node:assert';
import { renderReport, escapeHtml } from '../src/report/render.js';
import { ReportModel, ReportCase } from '../src/report/model.js';

// Supervisor-written tests of the rendered page: escaping, links, empty and blocked states.

function model(cases: ReportCase[] = [], extra: Partial<ReportModel> = {}): ReportModel {
  const count = (v: string) => cases.filter(c => c.verdict === v).length;
  return {
    runId: 'run-1',
    generatedAt: '2026-12-20T00:30:00.000Z',
    shift: null,
    timeline: { firstEventAt: null, lastEventAt: null, elapsedMinutes: null, events: 0, workflowSteps: 0, waits: 0, waitMinutes: 0, resumes: 0, ownerReclaims: 0, failures: 0 },
    repeatedAfterRestart: [],
    repeatedCount: 0,
    trace: [],
    cases,
    measures: { scenariosPlanned: 6, scenariosRun: cases.length, confirmedFailures: 0, repairsAttempted: 0, repairsVerified: 0, readyForReview: count('READY_FOR_REVIEW'), awaitingAnalysis: count('AWAITING_ANALYSIS'), blocked: count('BLOCKED'), inconclusive: 0, noFailureObserved: count('NO_FAILURE_OBSERVED'), rechecks: 0, rechecksHeld: 0, rechecksRegressed: 0 },
    headline: `Good morning. ${cases.length} of 6 scenarios ran. 0 produced a duplicate or a stuck job on the original worker. 0 of 0 Tirion repairs passed independent verification.`,
    needsYou: cases.filter(c => c.verdict !== 'NO_FAILURE_OBSERVED').map(c => ({ caseId: c.caseId, title: c.title, verdict: c.verdict, nextAction: c.nextAction })),
    problems: [],
    ...extra
  };
}

function aCase(caseId: string, extra: Partial<ReportCase> = {}): ReportCase {
  return {
    caseId, scenario: caseId.slice(0, 3), title: `${caseId} title`, seed: 1, experimentStatus: 'BUG_CONFIRMED', verdict: 'AWAITING_ANALYSIS', reasons: [], nextAction: 'Wait for analysis.',
    attempts: 1, repairStatus: 'PROPOSED', tirionStatus: 'succeeded', tirionSessionId: 'sess_1', candidateRevision: 'c'.repeat(40), diffSha256: 'd'.repeat(64), originalRevision: 'a'.repeat(40),
    invoices: { original: 2, candidate: 1 }, controls: [{ id: 'T05', original: 'PASS', candidate: 'PASS' }], analysis: { status: 'missing' },
    notes: { investigator: 'why', repairer: 'brief', verifier: 'summary' }, rechecks: [], evidence: ['case.json', 'receipt.json'],
    history: [], pullRequest: null,
    ...extra
  };
}

test('escapeHtml escapes the five characters that matter', () => {
  assert.strictEqual(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

test('text from runs and models is escaped everywhere', () => {
  const evil = '<script>alert(1)</script><img src=x onerror=alert(2)>';
  const html = renderReport(model([aCase('T03-s1', { title: evil, reasons: [evil], nextAction: evil, notes: { investigator: evil, repairer: evil, verifier: evil } })], { problems: [evil] }));
  assert.ok(!html.includes('<script>alert'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.strictEqual((html.match(/<script>/g) ?? []).length, 1, 'only the page script');
});

test('only https links to sonarcloud.io and github.com, and only listed evidence files, are links', () => {
  const html = renderReport(model([
    aCase('T03-s1', { analysis: { status: 'passed', url: 'https://sonarcloud.io/summary/new_code?id=p&pullRequest=7', analyzedRevision: 'c'.repeat(40) } }),
    aCase('T04-s1', { analysis: { status: 'failed', url: 'javascript:alert(1)' } }),
    aCase('T06-s1', { analysis: { status: 'failed', url: 'http://sonarcloud.io/x' } }),
    aCase('T07-s1', { analysis: { status: 'failed', url: 'https://evil.example/x' } })
  ]));
  assert.ok(html.includes('href="https://sonarcloud.io/summary/new_code?id=p&amp;pullRequest=7"'));
  assert.ok(!html.includes('href="javascript:'));
  assert.ok(!html.includes('href="http://'));
  assert.ok(!html.includes('href="https://evil.example'));
  assert.ok(html.includes('href="cases/T03-s1/case.json"'));
  assert.ok(!html.includes('href="cases/T03-s1/experiment.json"'), 'experiment.json is not in the evidence list');
  assert.ok(!/<link\b/.test(html));
  assert.ok(!/\ssrc=/.test(html));
});

test('an empty run explains the first step and never shows invented numbers', () => {
  const html = renderReport(model());
  assert.ok(html.includes('0 of 6 scenarios ran.'));
  assert.ok(html.includes('Nothing needs you this morning.'));
  assert.ok(html.includes('npm run investigate -- --run ID'));
  assert.ok(html.includes('No scheduled shift in this run.'));
  assert.ok(html.includes('No restart happened in this run.'));
});

test('a blocked case leads with its next action, a cross and the word Blocked', () => {
  const html = renderReport(model([aCase('T07-s1', { verdict: 'BLOCKED', nextAction: 'repair status REPAIR_FAILED', invoices: null, controls: null })]));
  const needs = html.slice(html.indexOf('id="h-needs"'), html.indexOf('id="all"'));
  assert.ok(needs.includes('repair status REPAIR_FAILED'));
  assert.ok(needs.includes('✗'));
  assert.ok(needs.includes('Blocked'));
  assert.ok(html.includes('The verifier ran no behaviour checks on this attempt.'));
});

test('the experiment list states how many rows show, and each receipt has its replay command', () => {
  const html = renderReport(model([aCase('T02-s1'), aCase('T03-s1'), aCase('T05-s1', { verdict: 'NO_FAILURE_OBSERVED', attempts: 0, invoices: null })]));
  assert.ok(html.includes('Showing 3 of 3'));
  assert.ok(html.includes('npm run replay -- --run run-1 --case T03-s1'));
  assert.ok(html.includes('No repair was requested for this case.'));
  assert.ok(html.includes('Human approval is required before any merge.'));
});

test('a restart that repeated a completed step is reported in red, and a clean one says so', () => {
  const repeated = renderReport(model([], { repeatedAfterRestart: [{ batchId: 'b01', nodeIds: ['repair'] }], repeatedCount: 1, timeline: { ...model().timeline, resumes: 1 } }));
  assert.ok(repeated.includes('Completed steps ran again after a restart: b01 (repair).'));
  const clean = renderReport(model([], { timeline: { ...model().timeline, resumes: 2 } }));
  assert.ok(clean.includes('No completed step ran again after a restart.'));
});
