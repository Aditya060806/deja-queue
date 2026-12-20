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

// Supervisor-written: what a judge needs in the first 30 seconds, each from fields of the model.
test('the night in numbers leads the page, with every count over its denominator', () => {
  const shift = { createdAt: '2026-12-19T11:46:18.988Z', endsAt: '2026-12-19T18:46:18.988Z', hours: 7, slotMinutes: 20, status: 'finished', agentModel: 'google:m', tirionModel: 't', revision: 'f'.repeat(40), slots: { total: 21, succeeded: 21, failed: 0, byKind: { investigate: 6, recheck: 15 } }, slotList: [] };
  const timeline = { firstEventAt: '2026-12-19T11:46:18.990Z', lastEventAt: '2026-12-19T18:46:19.006Z', elapsedMinutes: 420, events: 596, workflowSteps: 149, waits: 21, waitMinutes: 400, resumes: 0, ownerReclaims: 0, failures: 0 };
  const cases = [aCase('T03-s1', { verdict: 'READY_FOR_REVIEW' }), aCase('T07-s1', { verdict: 'BLOCKED' })];
  const m = model(cases, { shift, timeline });
  m.measures = { ...m.measures, scenariosPlanned: 6, scenariosRun: 6, confirmedFailures: 5, repairsAttempted: 5, repairsVerified: 4, readyForReview: 4, blocked: 1, rechecks: 15, rechecksHeld: 15 };
  const html = renderReport(m);
  const band = html.slice(html.indexOf('<dl class="numbers"'), html.indexOf('</dl>', html.indexOf('<dl class="numbers"')));
  for (const [label, value] of [
    ['Scenarios run', '6 of 6'], ['Failures reproduced', '5'], ['Repairs verified', '4 of 5'], ['Attempts rejected', '0'], ['Slots succeeded', '21 of 21'],
    ['Rechecks held', '15 of 15'], ['Unattended', '7 h 0 min'], ['Restarts', '0']
  ]) assert.ok(band.includes(`<dt>${label}</dt><dd>${value}</dd>`), `${label}: ${value} in ${band}`);
  assert.ok(!band.includes('<dt>Ready for review</dt>'), 'a shift shows its slots; the counts above give the cases ready for review');
  assert.ok(html.indexOf('<dl class="numbers"') < html.indexOf('id="h-needs"'), 'the numbers come before Needs you');
  const manual = renderReport(model([aCase('T03-s1')]));
  assert.ok(manual.includes('<dt>Elapsed</dt><dd>Unknown</dd>') || manual.includes('<dt>Elapsed</dt><dd><span class="unknown">Unknown</span></dd>'), 'a run without a shift shows its elapsed time, here unknown');
  assert.ok(!manual.includes('<dt>Unattended</dt>'), 'only a shift claims unattended time');
  assert.ok(manual.includes('<dt>Ready for review</dt><dd>0</dd>'), 'a manual run has no slots and shows the cases ready for review');
});

test('the experiments table shows each case\'s attempts and its SonarQube pull request', () => {
  const html = renderReport(model([
    aCase('T02-s1', {
      verdict: 'READY_FOR_REVIEW', attempts: 2,
      analysis: { status: 'passed', url: 'https://sonarcloud.io/summary/new_code?id=p&pullRequest=4', analyzedRevision: 'b'.repeat(40) },
      pullRequest: { number: 4, url: 'https://github.com/Aditya060806/deja-queue/pull/4' },
      history: [
        { attempt: 1, verdict: 'BLOCKED', reasons: ['control T02 failed'], repairStatus: 'PROPOSED', tirionSessionId: 'sess_a', candidateRevision: 'a'.repeat(40), diff: 'candidate-a1.diff' },
        { attempt: 2, verdict: 'READY_FOR_REVIEW', reasons: [], repairStatus: 'PROPOSED', tirionSessionId: 'sess_b', candidateRevision: 'b'.repeat(40), diff: 'candidate-a2.diff' }
      ]
    }),
    aCase('T05-s1', { verdict: 'NO_FAILURE_OBSERVED', attempts: 0, invoices: null, analysis: { status: 'missing' } })
  ]));
  const table = html.slice(html.indexOf('<table id="experiments"'), html.indexOf('</table>', html.indexOf('<table id="experiments"')));
  assert.ok(table.includes('<th scope="col">Attempts</th>'));
  assert.ok(table.includes('<th scope="col">SonarQube</th>'));
  assert.ok(table.includes('2 (1 rejected)'), table);
  assert.ok(table.includes('href="https://github.com/Aditya060806/deja-queue/pull/4"'));
  assert.ok(table.includes('PR #4'));
  assert.match(table, /T05-s1[\s\S]*?No repair/);
});

test('a receipt shows every attempt, the rejected ones first, and the SonarQube step with its pull request', () => {
  const c = aCase('T02-s1', {
    verdict: 'READY_FOR_REVIEW', attempts: 2,
    evidence: ['case.json', 'receipt.json', 'candidate-a1.diff', 'candidate-a2.diff'],
    analysis: { status: 'passed', url: 'https://sonarcloud.io/summary/new_code?id=p&pullRequest=4', analyzedRevision: 'b'.repeat(40) },
    pullRequest: { number: 4, url: 'https://github.com/Aditya060806/deja-queue/pull/4' },
    history: [
      { attempt: 1, verdict: 'BLOCKED', reasons: ['control T02 failed', 'control T03 failed'], repairStatus: 'PROPOSED', tirionSessionId: 'sess_a', candidateRevision: 'a'.repeat(40), diff: 'candidate-a1.diff' },
      { attempt: 2, verdict: 'READY_FOR_REVIEW', reasons: [], repairStatus: 'PROPOSED', tirionSessionId: 'sess_b', candidateRevision: 'b'.repeat(40), diff: 'candidate-a2.diff' }
    ]
  });
  const html = renderReport(model([c]));
  const r = html.slice(html.indexOf('id="case-T02-s1"'));
  const attempts = r.slice(r.indexOf('<ol class="attempts"'), r.indexOf('</ol>', r.indexOf('<ol class="attempts"')));
  assert.ok(attempts.indexOf('Attempt 1') < attempts.indexOf('Attempt 2'));
  assert.match(attempts, /Attempt 1[\s\S]*Blocked[\s\S]*control T02 failed[\s\S]*control T03 failed/);
  assert.match(attempts, /Attempt 2[\s\S]*Ready for review/);
  assert.ok(attempts.includes('href="cases/T02-s1/candidate-a1.diff"') && attempts.includes('href="cases/T02-s1/candidate-a2.diff"'));
  assert.ok(attempts.includes('<code>sess_a</code>') && attempts.includes('<code>sess_b</code>'));
  const steps = r.slice(r.indexOf('<ol class="steps"'), r.indexOf('</ol>', r.indexOf('<ol class="steps"')));
  assert.match(steps, /<strong>SonarQube Cloud<\/strong>/);
  assert.ok(steps.includes('href="https://github.com/Aditya060806/deja-queue/pull/4"'));
  assert.ok(steps.indexOf('<strong>Verifier</strong>') < steps.indexOf('<strong>SonarQube Cloud</strong>'));
  const single = renderReport(model([aCase('T03-s1', { history: [{ attempt: 1, verdict: 'AWAITING_ANALYSIS', reasons: [], repairStatus: 'PROPOSED', tirionSessionId: 's', candidateRevision: 'c'.repeat(40), diff: null }] })]));
  assert.ok(single.includes('Attempt 1') && !single.includes('Attempt 2'));
  assert.ok(!renderReport(model([aCase('T05-s1', { attempts: 0, history: [] })])).includes('<ol class="attempts"'), 'no list when nothing was attempted');
});

test('a shift lists each slot with its time, its work and its result', () => {
  const shift = {
    createdAt: '2026-12-19T11:46:18.988Z', endsAt: '2026-12-19T18:46:18.988Z', hours: 7, slotMinutes: 20, status: 'finished', agentModel: 'google:m', tirionModel: 't', revision: 'f'.repeat(40),
    slots: { total: 3, succeeded: 2, failed: 1, byKind: { investigate: 1, recheck: 2 } },
    slotList: [
      { index: 1, kind: 'investigate', batchId: 'b01', caseId: 'T03-s1', seed: null, status: 'succeeded', note: 'verdict AWAITING_ANALYSIS', startedAt: '2026-12-19T11:46:18.991Z', finishedAt: '2026-12-19T11:48:06.000Z' },
      { index: 2, kind: 'recheck', batchId: 'b02', caseId: 'T03-s1', seed: 2, status: 'succeeded', note: 'recheck HELD', startedAt: '2026-12-19T12:06:19.000Z', finishedAt: '2026-12-19T12:06:25.000Z' },
      { index: 3, kind: 'recheck', batchId: 'b03', caseId: 'T03-s1', seed: 3, status: 'failed', note: '<boom>', startedAt: '2026-12-19T12:26:19.000Z', finishedAt: null }
    ]
  };
  const html = renderReport(model([aCase('T03-s1')], { shift }));
  const list = html.slice(html.indexOf('<ol class="slots"'), html.indexOf('</ol>', html.indexOf('<ol class="slots"')));
  assert.ok(list.length > 0, 'a slot list');
  assert.strictEqual((list.match(/<li/g) ?? []).length, 3);
  assert.match(list, /11:46[\s\S]*investigate[\s\S]*T03-s1[\s\S]*verdict AWAITING_ANALYSIS/);
  assert.match(list, /12:06[\s\S]*recheck[\s\S]*seed 2[\s\S]*recheck HELD/);
  assert.ok(list.includes('&lt;boom&gt;') && !list.includes('<boom>'), 'notes are escaped');
  assert.match(list, /Failed/);
  assert.ok(!renderReport(model([aCase('T03-s1')])).includes('<ol class="slots"'), 'no slot list without a shift');
});

test('a restart that repeated a completed step is reported in red, and a clean one says so', () => {
  const repeated = renderReport(model([], { repeatedAfterRestart: [{ batchId: 'b01', nodeIds: ['repair'] }], repeatedCount: 1, timeline: { ...model().timeline, resumes: 1 } }));
  assert.ok(repeated.includes('Completed steps ran again after a restart: b01 (repair).'));
  const clean = renderReport(model([], { timeline: { ...model().timeline, resumes: 2 } }));
  assert.ok(clean.includes('No completed step ran again after a restart.'));
});
