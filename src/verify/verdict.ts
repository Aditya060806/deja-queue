import { checkChangedPaths } from '../repair/paths.js';

export const REQUIRED_CONTROL_IDS = ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07'];

export type CaseVerdict = 'READY_FOR_REVIEW' | 'AWAITING_ANALYSIS' | 'BLOCKED' | 'INCONCLUSIVE';

export interface AnalysisResult {
  status: 'passed' | 'failed' | 'pending' | 'missing' | 'timeout';
  analyzedRevision?: string;
  url?: string;
}

export interface VerificationFacts {
  pathCheck: ReturnType<typeof checkChangedPaths>;
  verificationFilesIntact: boolean;
  regressionOnOriginal: 'PASS' | 'FAIL' | 'INCONCLUSIVE';
  regressionOnCandidate: 'PASS' | 'FAIL' | 'INCONCLUSIVE';
  controls: Array<{ id: string; verdict: 'PASS' | 'FAIL' | 'INCONCLUSIVE'; reasons: string[] }>;
  suiteExitCode: number | null;
  candidateRevision: string;
  analysis: AnalysisResult;
  repairStatus: string;
  evidenceProblems: string[];
}

export function decideVerdict(facts: VerificationFacts): { verdict: CaseVerdict; reasons: string[]; nextAction: string } {
  const reasons: string[] = [];
  let verdict: CaseVerdict = 'READY_FOR_REVIEW';
  let firstBlockedReason: string | null = null;
  let firstInconclusiveReason: string | null = null;

  function pushReason(msg: string, type: 'BLOCKED' | 'INCONCLUSIVE') {
    reasons.push(msg);
    if (type === 'BLOCKED') {
      if (verdict !== 'BLOCKED') firstBlockedReason = msg;
      verdict = 'BLOCKED';
    } else {
      if (verdict !== 'BLOCKED') {
        if (verdict !== 'INCONCLUSIVE') firstInconclusiveReason = msg;
        verdict = 'INCONCLUSIVE';
      }
    }
  }

  // Rule 1: pathCheck.noChanges -> BLOCKED
  if (facts.pathCheck.noChanges) {
    pushReason('no change was proposed', 'BLOCKED');
  }

  // Rule 2: Any rejected path -> BLOCKED
  if (facts.pathCheck.rejected && facts.pathCheck.rejected.length > 0) {
    for (const rej of facts.pathCheck.rejected) {
      if (rej.reason === 'protected') {
        pushReason(`prohibited edit: ${rej.path} (protected)`, 'BLOCKED');
      } else {
        pushReason(`prohibited edit: ${rej.path} (outside allowlist)`, 'BLOCKED');
      }
    }
  }

  // Rule 3: verificationFilesIntact false -> BLOCKED
  if (!facts.verificationFilesIntact) {
    pushReason('verification files changed during the run', 'BLOCKED');
  }

  // Rule new-a: repairStatus
  if (facts.repairStatus !== 'PROPOSED') {
    pushReason(`repair status ${facts.repairStatus}`, 'BLOCKED');
  }

  // Rule new-b: evidenceProblems
  for (const prob of facts.evidenceProblems) {
    pushReason(`evidence changed: ${prob}`, 'BLOCKED');
  }

  // Rule new-c: missing required controls
  const missingControls = REQUIRED_CONTROL_IDS.filter(id => !facts.controls.some(c => c.id === id));
  if (missingControls.length > 0) {
    pushReason(`required controls did not run: ${missingControls.join(', ')}`, 'INCONCLUSIVE');
  }

  // Rule new-d: candidateRevision format
  if (!/^[0-9a-f]{40}$/.test(facts.candidateRevision)) {
    pushReason('candidate revision unknown', 'INCONCLUSIVE');
  }

  // Rule 4: regressionOnOriginal is not FAIL -> INCONCLUSIVE
  if (facts.regressionOnOriginal !== 'FAIL') {
    pushReason('the failure did not reproduce on the original revision', 'INCONCLUSIVE');
  }

  // Rule 5: Any INCONCLUSIVE regression or control -> INCONCLUSIVE
  if (facts.regressionOnCandidate === 'INCONCLUSIVE') {
    pushReason('regression on candidate is inconclusive', 'INCONCLUSIVE');
  }

  for (const ctrl of facts.controls) {
    if (ctrl.verdict === 'INCONCLUSIVE') {
      pushReason(`control ${ctrl.id} is inconclusive`, 'INCONCLUSIVE');
    }
  }

  // Rule 6: regressionOnCandidate FAIL, any control FAIL, or suiteExitCode not 0 -> BLOCKED. null suiteExitCode -> INCONCLUSIVE.
  if (facts.regressionOnCandidate === 'FAIL') {
    pushReason('regression on candidate failed', 'BLOCKED');
  }

  for (const ctrl of facts.controls) {
    if (ctrl.verdict === 'FAIL') {
      pushReason(`control ${ctrl.id} failed`, 'BLOCKED');
    }
  }

  if (facts.suiteExitCode === null) {
    pushReason('test suite did not run (exit code null)', 'INCONCLUSIVE');
  } else if (facts.suiteExitCode !== 0) {
    pushReason(`test suite exited with code ${facts.suiteExitCode}`, 'BLOCKED');
  }

  // Rule 7: Behaviour passed, then look at analysis
  // BLOCKED wins over INCONCLUSIVE, and both win over AWAITING_ANALYSIS and READY_FOR_REVIEW.
  if (verdict === 'READY_FOR_REVIEW') {
    const analysis = facts.analysis;
    if (analysis.status === 'passed') {
      if (analysis.analyzedRevision !== facts.candidateRevision) {
        pushReason(`analysis is for revision ${analysis.analyzedRevision || 'unknown'}, candidate is ${facts.candidateRevision}`, 'INCONCLUSIVE');
      }
    } else if (analysis.status === 'failed') {
      pushReason('analysis failed', 'BLOCKED');
    } else if (analysis.status === 'pending' || analysis.status === 'missing') {
      verdict = 'AWAITING_ANALYSIS';
      reasons.push('analysis is pending or missing');
    } else if (analysis.status === 'timeout') {
      pushReason('analysis timed out', 'INCONCLUSIVE');
    }
  }

  // Compute nextAction
  let nextAction = '';
  if (verdict === 'READY_FOR_REVIEW') {
    nextAction = 'Review the patch before merging. Human approval is required.';
  } else if (verdict === 'AWAITING_ANALYSIS') {
    nextAction = `Wait for SonarQube analysis of revision ${facts.candidateRevision}.`;
  } else if (verdict === 'BLOCKED') {
    nextAction = firstBlockedReason || reasons[0];
  } else {
    nextAction = firstInconclusiveReason || reasons[0];
  }

  return {
    verdict,
    reasons,
    nextAction
  };
}
