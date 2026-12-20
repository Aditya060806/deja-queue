import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildReportModel } from '../src/report/model.js';

// Supervisor-written tests of the report data on a hand-made public run folder.

function folder(): string {
  const dir = path.resolve('.private', `rtest-${crypto.randomBytes(4).toString('hex')}`, 'run-7');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function write(dir: string, rel: string, data: unknown) {
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data, null, 2), 'utf8');
}

const at = (min: number) => new Date(Date.parse('2026-12-19T16:00:00Z') + min * 60_000).toISOString();

function receipt(caseId: string, extra: Record<string, unknown>) {
  return { runId: 'run-7', caseId, scenario: caseId.slice(0, 3), title: `${caseId} title`, seed: 1, experimentStatus: 'BUG_CONFIRMED', attempts: 1, reasons: [], nextAction: 'next', analysis: { status: 'missing' }, evidence: ['case.json', 'receipt.json'], ...extra };
}

test('the report counts each case once, orders by urgency and reads the restart record from events', () => {
  const dir = folder();
  try {
    const ev = [
      { seq: 1, ts: at(0), kind: 'shift.started' },
      { seq: 2, ts: at(1), kind: 'batch.started', batchId: 'b01' },
      { seq: 3, ts: at(2), kind: 'workflow.step.finished', batchId: 'b01', nodeId: 'investigate' },
      { seq: 4, ts: at(3), kind: 'workflow.step.finished', batchId: 'b01', nodeId: 'repair' },
      { seq: 5, ts: at(4), kind: 'shift.waiting', note: 'until' },
      { seq: 6, ts: at(14), kind: 'owner.reclaimed' },
      { seq: 7, ts: at(14), kind: 'campaign.resumed' },
      { seq: 8, ts: at(14), kind: 'batch.resumed', batchId: 'b01' },
      { seq: 9, ts: at(15), kind: 'workflow.step.started', batchId: 'b01', nodeId: 'repair' },
      { seq: 10, ts: at(16), kind: 'workflow.step.started', batchId: 'b01', nodeId: 'verify' },
      { seq: 11, ts: at(17), kind: 'workflow.step.finished', batchId: 'b01', nodeId: 'verify' },
      { seq: 12, ts: at(18), kind: 'slot.failed', batchId: 'b02' },
      { seq: 13, ts: at(420), kind: 'shift.finished' }
    ];
    write(dir, 'events.jsonl', ev.map(e => JSON.stringify(e)).join('\n') + '\nnot json\n');
    write(dir, 'shift.json', { createdAt: at(0), endsAt: at(420), hours: 7, slotMinutes: 20, status: 'finished', agentModel: 'google:m', tirionModel: 't', baseRevision: 'f'.repeat(40), slots: [{ kind: 'investigate', status: 'succeeded' }, { kind: 'recheck', status: 'failed' }] });
    write(dir, 'cases/T03-s1/receipt.json', receipt('T03-s1', {
      verdict: 'AWAITING_ANALYSIS',
      latest: { repairStatus: 'PROPOSED', tirionStatus: 'succeeded', tirionSessionId: 'sess_1', candidateRevision: 'c'.repeat(40), diffSha256: 'd'.repeat(64) },
      comparison: { caseInvoiceCount: { original: 2, candidate: 1 }, controls: [{ id: 'T05', original: 'PASS', candidate: 'PASS' }] },
      agentNotes: { investigator: { rationale: 'why T03' }, repairer: { notes: 'brief' }, verifier: { summary: 'summary' } }
    }));
    write(dir, 'cases/T03-s1/recheck-s3.json', { seed: 3, status: 'HELD', candidateFailures: 0, originalFailures: 5 });
    write(dir, 'cases/T03-s1/recheck-s2.json', { seed: 2, status: 'REGRESSED', candidateFailures: 1, originalFailures: 5 });
    write(dir, 'cases/T07-s1/receipt.json', receipt('T07-s1', { verdict: 'BLOCKED', nextAction: 'repair status REPAIR_FAILED', latest: { repairStatus: 'REPAIR_FAILED' } }));
    write(dir, 'cases/T05-s1/receipt.json', receipt('T05-s1', { verdict: 'NO_FAILURE_OBSERVED', experimentStatus: 'NO_FAILURE_OBSERVED', attempts: 0 }));
    write(dir, 'cases/T06-s1/receipt.json', '{ damaged');

    const m = buildReportModel(dir, at(500));
    assert.strictEqual(m.runId, 'run-7');
    assert.deepStrictEqual(m.cases.map(c => c.caseId), ['T07-s1', 'T03-s1', 'T05-s1']);
    assert.deepStrictEqual(m.measures, {
      scenariosPlanned: 6, scenariosRun: 3, confirmedFailures: 2, repairsAttempted: 2, repairsVerified: 1,
      readyForReview: 0, awaitingAnalysis: 1, blocked: 1, inconclusive: 0, noFailureObserved: 1,
      rechecks: 2, rechecksHeld: 1, rechecksRegressed: 1
    });
    assert.strictEqual(m.headline, 'Good morning. One order had a twin. 3 of 6 scenarios ran. 2 produced a duplicate or a stuck job on the original worker. 1 of 2 Tirion repairs passed independent verification. 1 blocked and 0 inconclusive need attention. 1 await SonarQube analysis.');
    assert.deepStrictEqual(m.needsYou.map(n => n.caseId), ['T07-s1', 'T03-s1']);
    assert.deepStrictEqual(m.repeatedAfterRestart, [{ batchId: 'b01', nodeIds: ['repair'] }]);
    assert.strictEqual(m.repeatedCount, 1);
    assert.deepStrictEqual(m.timeline, { firstEventAt: at(0), lastEventAt: at(420), elapsedMinutes: 420, events: 13, workflowSteps: 3, waits: 1, waitMinutes: 10, resumes: 2, ownerReclaims: 1, failures: 1 });
    assert.deepStrictEqual(m.shift!.slots, { total: 2, succeeded: 1, failed: 1, byKind: { investigate: 1, recheck: 1 } });
    const t03 = m.cases.find(c => c.caseId === 'T03-s1')!;
    assert.deepStrictEqual(t03.rechecks.map(r => r.seed), [2, 3]);
    assert.deepStrictEqual(t03.notes, { investigator: 'why T03', repairer: 'brief', verifier: 'summary' });
    assert.deepStrictEqual(t03.invoices, { original: 2, candidate: 1 });
    assert.ok(m.problems.some(p => p.startsWith('cases/T06-s1/receipt.json')));
    assert.ok(m.problems.some(p => p.includes('line 14')));
  } finally {
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  }
});

// Supervisor-written: the report shows every attempt, including the ones the verifier rejected, the
// pull request SonarQube Cloud analysed, and each slot of a shift.
test('a case keeps every attempt, its pull request, and a shift keeps its slots', () => {
  const dir = folder();
  try {
    write(dir, 'shift.json', {
      createdAt: at(0), endsAt: at(420), hours: 7, slotMinutes: 20, status: 'finished', agentModel: 'google:m', tirionModel: 't', baseRevision: 'f'.repeat(40),
      slots: [
        { index: 1, kind: 'investigate', batchId: 'b01', caseId: 'T02-s1', status: 'succeeded', note: 'verdict READY_FOR_REVIEW', startedAt: at(0), finishedAt: at(5) },
        { index: 2, kind: 'recheck', batchId: 'b02', caseId: 'T02-s1', seed: 2, status: 'succeeded', note: 'recheck HELD', startedAt: at(20), finishedAt: at(21) },
        { index: 3, kind: 'analysis', status: 'failed', note: 'boom', startedAt: at(40) }
      ]
    });
    write(dir, 'cases/T02-s1/receipt.json', receipt('T02-s1', {
      verdict: 'READY_FOR_REVIEW', attempts: 2,
      latest: { repairStatus: 'PROPOSED', tirionStatus: 'succeeded', tirionSessionId: 'sess_b', candidateRevision: 'b'.repeat(40), diffSha256: 'd'.repeat(64) },
      analysis: { status: 'passed', url: 'https://sonarcloud.io/summary/new_code?id=p&pullRequest=8', analyzedRevision: 'b'.repeat(40) },
      evidence: ['case.json', 'candidate-a1.diff', 'candidate-a2.diff', 'decision-a1.json', 'decision-a2.json', 'publish-a2.json', 'receipt.json', 'repair-a1.json', 'repair-a2.json', 'verification-a1.json', 'verification-a2.json']
    }));
    write(dir, 'cases/T02-s1/repair-a1.json', { status: 'PROPOSED', candidateRevision: 'a'.repeat(40), tirion: { tirionSessionId: 'sess_a' } });
    write(dir, 'cases/T02-s1/repair-a2.json', { status: 'PROPOSED', candidateRevision: 'b'.repeat(40), tirion: { tirionSessionId: 'sess_b' } });
    write(dir, 'cases/T02-s1/decision-a1.json', { verdict: 'BLOCKED', reasons: ['control T02 failed', 'control T03 failed'] });
    write(dir, 'cases/T02-s1/verification-a1.json', { verdict: 'BLOCKED', reasons: ['ignored: the decision wins'] });
    write(dir, 'cases/T02-s1/verification-a2.json', { verdict: 'AWAITING_ANALYSIS', reasons: ['analysis is pending or missing'] });
    write(dir, 'cases/T02-s1/decision-a2.json', { verdict: 'READY_FOR_REVIEW', reasons: [] });
    write(dir, 'cases/T02-s1/publish-a2.json', { branch: 'candidate/x', revision: 'b'.repeat(40), prNumber: 8, prUrl: 'https://github.com/o/r/pull/8' });
    write(dir, 'cases/T05-s1/receipt.json', receipt('T05-s1', { verdict: 'NO_FAILURE_OBSERVED', experimentStatus: 'NO_FAILURE_OBSERVED', attempts: 0 }));
    write(dir, 'cases/T06-s1/receipt.json', receipt('T06-s1', { verdict: 'AWAITING_ANALYSIS', attempts: 1, evidence: ['receipt.json', 'repair-a1.json', 'verification-a1.json'] }));
    write(dir, 'cases/T06-s1/repair-a1.json', { status: 'PROPOSED', candidateRevision: 'c'.repeat(40), tirion: { tirionSessionId: 'sess_c' } });
    write(dir, 'cases/T06-s1/verification-a1.json', { verdict: 'AWAITING_ANALYSIS', reasons: ['analysis is pending or missing'] });

    const m = buildReportModel(dir, at(500));
    assert.deepStrictEqual(m.problems, [], 'an optional file that does not exist is not a problem');
    const t02 = m.cases.find(c => c.caseId === 'T02-s1')!;
    assert.deepStrictEqual(t02.history, [
      { attempt: 1, verdict: 'BLOCKED', reasons: ['control T02 failed', 'control T03 failed'], repairStatus: 'PROPOSED', tirionSessionId: 'sess_a', candidateRevision: 'a'.repeat(40), diff: 'candidate-a1.diff' },
      { attempt: 2, verdict: 'READY_FOR_REVIEW', reasons: [], repairStatus: 'PROPOSED', tirionSessionId: 'sess_b', candidateRevision: 'b'.repeat(40), diff: 'candidate-a2.diff' }
    ]);
    assert.deepStrictEqual(t02.pullRequest, { number: 8, url: 'https://github.com/o/r/pull/8' });
    const t06 = m.cases.find(c => c.caseId === 'T06-s1')!;
    assert.deepStrictEqual(t06.history, [{ attempt: 1, verdict: 'AWAITING_ANALYSIS', reasons: ['analysis is pending or missing'], repairStatus: 'PROPOSED', tirionSessionId: 'sess_c', candidateRevision: 'c'.repeat(40), diff: null }], 'a decision is optional, and an unlisted diff is not linked');
    assert.strictEqual(t06.pullRequest, null);
    assert.deepStrictEqual(m.cases.find(c => c.caseId === 'T05-s1')!.history, []);
    assert.deepStrictEqual(m.shift!.slotList, [
      { index: 1, kind: 'investigate', batchId: 'b01', caseId: 'T02-s1', seed: null, status: 'succeeded', note: 'verdict READY_FOR_REVIEW', startedAt: at(0), finishedAt: at(5) },
      { index: 2, kind: 'recheck', batchId: 'b02', caseId: 'T02-s1', seed: 2, status: 'succeeded', note: 'recheck HELD', startedAt: at(20), finishedAt: at(21) },
      { index: 3, kind: 'analysis', batchId: null, caseId: null, seed: null, status: 'failed', note: 'boom', startedAt: at(40), finishedAt: null }
    ]);
  } finally {
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  }
});

test('a damaged attempt file is a problem in the report, not a crash', () => {
  const dir = folder();
  try {
    write(dir, 'cases/T03-s1/receipt.json', receipt('T03-s1', { verdict: 'BLOCKED', attempts: 2, evidence: 'not a list' }));
    write(dir, 'cases/T03-s1/repair-a1.json', '{ torn');
    write(dir, 'cases/T03-s1/repair-a2.json', { status: 'PROPOSED', candidateRevision: 'b'.repeat(40), tirion: { tirionSessionId: 'sess_b' } });
    write(dir, 'cases/T03-s1/verification-a2.json', { verdict: 'BLOCKED', reasons: 'not a list' });
    const m = buildReportModel(dir, at(500));
    const c = m.cases.find(x => x.caseId === 'T03-s1')!;
    assert.deepStrictEqual(c.history.map(h => h.attempt), [2], 'the damaged attempt is left out');
    assert.deepStrictEqual(c.history[0].reasons, []);
    assert.strictEqual(c.history[0].diff, null);
    assert.ok(m.problems.length === 1 && m.problems[0].startsWith('cases/T03-s1/repair-a1.json'), m.problems.join('; '));
  } finally {
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  }
});

test('an empty run folder gives zero counts, unknown times and a plain greeting', () => {
  const dir = folder();
  try {
    const m = buildReportModel(dir);
    assert.strictEqual(m.headline, 'Good morning. 0 of 6 scenarios ran. 0 produced a duplicate or a stuck job on the original worker. 0 of 0 Tirion repairs passed independent verification.');
    assert.strictEqual(m.timeline.firstEventAt, null);
    assert.strictEqual(m.timeline.elapsedMinutes, null);
    assert.strictEqual(m.shift, null);
    assert.deepStrictEqual(m.cases, []);
    assert.deepStrictEqual(m.problems, []);
  } finally {
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  }
});
