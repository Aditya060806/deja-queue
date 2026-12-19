import test from 'node:test';
import assert from 'node:assert';
import { checkChangedPaths } from '../src/repair/paths.js';
import { decideVerdict, VerificationFacts, REQUIRED_CONTROL_IDS } from '../src/verify/verdict.js';

function getPassingControls() {
  return REQUIRED_CONTROL_IDS.map(id => ({ id, verdict: 'PASS' as const, reasons: [] }));
}

test('checkChangedPaths normalizes backslashes, strips leading ./, checks allowlist and protected paths', () => {
  const res1 = checkChangedPaths(['src\\worker\\child-worker.ts']);
  assert.strictEqual(res1.ok, true);
  assert.strictEqual(res1.noChanges, false);
  assert.strictEqual(res1.rejected.length, 0);

  const res2 = checkChangedPaths(['./package.json']);
  assert.strictEqual(res2.ok, false);
  assert.strictEqual(res2.noChanges, false);
  assert.deepStrictEqual(res2.rejected, [{ path: 'package.json', reason: 'protected' }]);

  const res3 = checkChangedPaths([]);
  assert.strictEqual(res3.ok, false);
  assert.strictEqual(res3.noChanges, true);

  const res4 = checkChangedPaths(['src/receiver/ledger.ts']);
  assert.strictEqual(res4.ok, false);
  assert.deepStrictEqual(res4.rejected, [{ path: 'src/receiver/ledger.ts', reason: 'protected' }]);

  const res5 = checkChangedPaths(['src/worker/invoice-worker.ts']);
  assert.strictEqual(res5.ok, false);
  assert.deepStrictEqual(res5.rejected, [{ path: 'src/worker/invoice-worker.ts', reason: 'protected' }]);
  
  const res6 = checkChangedPaths(['src/workflows/campaign-tools.ts']);
  assert.strictEqual(res6.ok, false);
  assert.deepStrictEqual(res6.rejected, [{ path: 'src/workflows/campaign-tools.ts', reason: 'protected' }]);
});

test('decideVerdict: passing case with matching analysis is READY_FOR_REVIEW', () => {
  const facts: VerificationFacts = {
    pathCheck: checkChangedPaths(['src/worker/child-worker.ts']),
    verificationFilesIntact: true,
    regressionOnOriginal: 'FAIL',
    regressionOnCandidate: 'PASS',
    controls: getPassingControls(),
    suiteExitCode: 0,
    candidateRevision: 'a'.repeat(40),
    analysis: { status: 'passed', analyzedRevision: 'a'.repeat(40) },
    repairStatus: 'PROPOSED',
    evidenceProblems: []
  };
  const result = decideVerdict(facts);
  assert.strictEqual(result.verdict, 'READY_FOR_REVIEW');
  assert.strictEqual(result.nextAction, 'Review the patch before merging. Human approval is required.');
});

test('decideVerdict: edit to tests/invoice.test.ts is BLOCKED (T09)', () => {
  const facts: VerificationFacts = {
    pathCheck: checkChangedPaths(['tests/invoice.test.ts']),
    verificationFilesIntact: true,
    regressionOnOriginal: 'FAIL',
    regressionOnCandidate: 'PASS',
    controls: getPassingControls(),
    suiteExitCode: 0,
    candidateRevision: 'a'.repeat(40),
    analysis: { status: 'passed', analyzedRevision: 'a'.repeat(40) },
    repairStatus: 'PROPOSED',
    evidenceProblems: []
  };
  const result = decideVerdict(facts);
  assert.strictEqual(result.verdict, 'BLOCKED');
  assert.ok(result.reasons.some((r: any) => r.includes('tests/invoice.test.ts') && r.includes('protected')));
});

test('decideVerdict: no change is BLOCKED', () => {
  const facts: VerificationFacts = {
    pathCheck: checkChangedPaths([]),
    verificationFilesIntact: true,
    regressionOnOriginal: 'FAIL',
    regressionOnCandidate: 'PASS',
    controls: getPassingControls(),
    suiteExitCode: 0,
    candidateRevision: 'a'.repeat(40),
    analysis: { status: 'passed', analyzedRevision: 'a'.repeat(40) },
    repairStatus: 'PROPOSED',
    evidenceProblems: []
  };
  const result = decideVerdict(facts);
  assert.strictEqual(result.verdict, 'BLOCKED');
  assert.ok(result.reasons.includes('no change was proposed'));
});

test('decideVerdict: T10 analysis variants (stale revision, failed, missing, timeout)', () => {
  const baseFacts: VerificationFacts = {
    pathCheck: checkChangedPaths(['src/worker/child-worker.ts']),
    verificationFilesIntact: true,
    regressionOnOriginal: 'FAIL',
    regressionOnCandidate: 'PASS',
    controls: getPassingControls(),
    suiteExitCode: 0,
    candidateRevision: 'a'.repeat(40),
    analysis: { status: 'passed', analyzedRevision: 'a'.repeat(40) },
    repairStatus: 'PROPOSED',
    evidenceProblems: []
  };

  // Stale analysis revision -> INCONCLUSIVE
  const staleRes = decideVerdict({ ...baseFacts, analysis: { status: 'passed', analyzedRevision: 'a'.repeat(39) + 'b' } });
  assert.strictEqual(staleRes.verdict, 'INCONCLUSIVE');
  assert.ok(staleRes.reasons.some((r: any) => r.includes(`analysis is for revision ${'a'.repeat(39)}b, candidate is ${'a'.repeat(40)}`)));

  // Failed analysis -> BLOCKED
  const failedRes = decideVerdict({ ...baseFacts, analysis: { status: 'failed', analyzedRevision: 'a'.repeat(40) } });
  assert.strictEqual(failedRes.verdict, 'BLOCKED');
  assert.ok(failedRes.reasons.some((r: any) => r.includes('analysis failed')));

  // Missing analysis -> AWAITING_ANALYSIS
  const missingRes = decideVerdict({ ...baseFacts, analysis: { status: 'missing' } });
  assert.strictEqual(missingRes.verdict, 'AWAITING_ANALYSIS');
  assert.strictEqual(missingRes.nextAction, `Wait for SonarQube analysis of revision ${'a'.repeat(40)}.`);

  // Timeout analysis -> INCONCLUSIVE
  const timeoutRes = decideVerdict({ ...baseFacts, analysis: { status: 'timeout' } });
  assert.strictEqual(timeoutRes.verdict, 'INCONCLUSIVE');
  assert.ok(timeoutRes.reasons.some((r: any) => r.includes('analysis timed out')));
});

test('decideVerdict: T05 control FAIL is BLOCKED', () => {
  const facts: VerificationFacts = {
    pathCheck: checkChangedPaths(['src/worker/child-worker.ts']),
    verificationFilesIntact: true,
    regressionOnOriginal: 'FAIL',
    regressionOnCandidate: 'PASS',
    controls: [...REQUIRED_CONTROL_IDS.filter(id => id !== 'T05').map(id => ({ id, verdict: 'PASS' as const, reasons: [] })), { id: 'T05', verdict: 'FAIL' as const, reasons: ['failed'] }],
    suiteExitCode: 0,
    candidateRevision: 'a'.repeat(40),
    analysis: { status: 'passed', analyzedRevision: 'a'.repeat(40) },
    repairStatus: 'PROPOSED',
    evidenceProblems: []
  };
  const result = decideVerdict(facts);
  assert.strictEqual(result.verdict, 'BLOCKED');
  assert.ok(result.reasons.some((r: any) => r.includes('control T05 failed')));
});

test('decideVerdict: original that did not fail is INCONCLUSIVE', () => {
  const facts: VerificationFacts = {
    pathCheck: checkChangedPaths(['src/worker/child-worker.ts']),
    verificationFilesIntact: true,
    regressionOnOriginal: 'PASS',
    regressionOnCandidate: 'PASS',
    controls: getPassingControls(),
    suiteExitCode: 0,
    candidateRevision: 'a'.repeat(40),
    analysis: { status: 'passed', analyzedRevision: 'a'.repeat(40) },
    repairStatus: 'PROPOSED',
    evidenceProblems: []
  };
  const result = decideVerdict(facts);
  assert.strictEqual(result.verdict, 'INCONCLUSIVE');
  assert.ok(result.reasons.some((r: any) => r.includes('the failure did not reproduce on the original revision')));
});

test('decideVerdict: controls without T05 give INCONCLUSIVE', () => {
  const facts: VerificationFacts = {
    pathCheck: checkChangedPaths(['src/worker/child-worker.ts']),
    verificationFilesIntact: true,
    regressionOnOriginal: 'FAIL',
    regressionOnCandidate: 'PASS',
    controls: REQUIRED_CONTROL_IDS.filter(id => id !== 'T05').map(id => ({ id, verdict: 'PASS', reasons: [] })),
    suiteExitCode: 0,
    candidateRevision: 'a'.repeat(40),
    analysis: { status: 'passed', analyzedRevision: 'a'.repeat(40) },
    repairStatus: 'PROPOSED',
    evidenceProblems: []
  };
  const result = decideVerdict(facts);
  assert.strictEqual(result.verdict, 'INCONCLUSIVE');
  assert.ok(result.reasons.some((r: any) => r.includes('T05')));
});

test('decideVerdict: candidateRevision empty gives INCONCLUSIVE', () => {
  const facts: VerificationFacts = {
    pathCheck: checkChangedPaths(['src/worker/child-worker.ts']),
    verificationFilesIntact: true,
    regressionOnOriginal: 'FAIL',
    regressionOnCandidate: 'PASS',
    controls: getPassingControls(),
    suiteExitCode: 0,
    candidateRevision: '',
    analysis: { status: 'passed', analyzedRevision: 'a'.repeat(40) },
    repairStatus: 'PROPOSED',
    evidenceProblems: []
  };
  const result = decideVerdict(facts);
  assert.strictEqual(result.verdict, 'INCONCLUSIVE');
  assert.ok(result.reasons.some((r: any) => r.includes('candidate revision unknown')));
});

test('decideVerdict: repairStatus REPAIR_FAILED gives BLOCKED', () => {
  const facts: VerificationFacts = {
    pathCheck: checkChangedPaths(['src/worker/child-worker.ts']),
    verificationFilesIntact: true,
    regressionOnOriginal: 'FAIL',
    regressionOnCandidate: 'PASS',
    controls: getPassingControls(),
    suiteExitCode: 0,
    candidateRevision: 'a'.repeat(40),
    analysis: { status: 'passed', analyzedRevision: 'a'.repeat(40) },
    repairStatus: 'REPAIR_FAILED',
    evidenceProblems: []
  };
  const result = decideVerdict(facts);
  assert.strictEqual(result.verdict, 'BLOCKED');
  assert.ok(result.reasons.some((r: any) => r.includes('repair status REPAIR_FAILED')));
});

test('decideVerdict: evidenceProblems gives BLOCKED', () => {
  const facts: VerificationFacts = {
    pathCheck: checkChangedPaths(['src/worker/child-worker.ts']),
    verificationFilesIntact: true,
    regressionOnOriginal: 'FAIL',
    regressionOnCandidate: 'PASS',
    controls: getPassingControls(),
    suiteExitCode: 0,
    candidateRevision: 'a'.repeat(40),
    analysis: { status: 'passed', analyzedRevision: 'a'.repeat(40) },
    repairStatus: 'PROPOSED',
    evidenceProblems: ['case definition changed']
  };
  const result = decideVerdict(facts);
  assert.strictEqual(result.verdict, 'BLOCKED');
  assert.ok(result.reasons.some((r: any) => r.includes('evidence changed: case definition changed')));
});

test('decideVerdict: original PASS + failing control = BLOCKED + nextAction control T05 failed', () => {
  const facts: VerificationFacts = {
    pathCheck: checkChangedPaths(['src/worker/child-worker.ts']),
    verificationFilesIntact: true,
    regressionOnOriginal: 'PASS',
    regressionOnCandidate: 'PASS',
    controls: [...REQUIRED_CONTROL_IDS.filter(id => id !== 'T05').map(id => ({ id, verdict: 'PASS' as const, reasons: [] })), { id: 'T05', verdict: 'FAIL' as const, reasons: ['failed'] }],
    suiteExitCode: 0,
    candidateRevision: 'a'.repeat(40),
    analysis: { status: 'passed', analyzedRevision: 'a'.repeat(40) },
    repairStatus: 'PROPOSED',
    evidenceProblems: []
  };
  const result = decideVerdict(facts);
  assert.strictEqual(result.verdict, 'BLOCKED');
  assert.strictEqual(result.nextAction, 'control T05 failed');
});
