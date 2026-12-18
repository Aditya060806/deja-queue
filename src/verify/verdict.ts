import { checkChangedPaths } from '../repair/paths.js';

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
}

export function decideVerdict(facts: VerificationFacts): { verdict: CaseVerdict; reasons: string[]; nextAction: string } {
  const reasons: string[] = [];
  let verdict: CaseVerdict = 'READY_FOR_REVIEW';

  // Rule 1: pathCheck.noChanges -> BLOCKED
  if (facts.pathCheck.noChanges) {
    verdict = 'BLOCKED';
    reasons.push('no change was proposed');
  }

  // Rule 2: Any rejected path -> BLOCKED
  if (facts.pathCheck.rejected && facts.pathCheck.rejected.length > 0) {
    verdict = 'BLOCKED';
    for (const rej of facts.pathCheck.rejected) {
      if (rej.reason === 'protected') {
        reasons.push(`prohibited edit: ${rej.path} (protected)`);
      } else {
        reasons.push(`prohibited edit: ${rej.path} (outside allowlist)`);
      }
    }
  }

  // Rule 3: verificationFilesIntact false -> BLOCKED
  if (!facts.verificationFilesIntact) {
    verdict = 'BLOCKED';
    reasons.push('verification files changed during the run');
  }

  // Rule 4: regressionOnOriginal is not FAIL -> INCONCLUSIVE
  if (facts.regressionOnOriginal !== 'FAIL') {
    if (verdict !== 'BLOCKED') {
      verdict = 'INCONCLUSIVE';
    }
    reasons.push('the failure did not reproduce on the original revision');
  }

  // Rule 5: Any INCONCLUSIVE regression or control -> INCONCLUSIVE
  if (facts.regressionOnCandidate === 'INCONCLUSIVE') {
    if (verdict !== 'BLOCKED') {
      verdict = 'INCONCLUSIVE';
    }
    reasons.push('regression on candidate is inconclusive');
  }

  for (const ctrl of facts.controls) {
    if (ctrl.verdict === 'INCONCLUSIVE') {
      if (verdict !== 'BLOCKED') {
        verdict = 'INCONCLUSIVE';
      }
      reasons.push(`control ${ctrl.id} is inconclusive`);
    }
  }

  // Rule 6: regressionOnCandidate FAIL, any control FAIL, or suiteExitCode not 0 -> BLOCKED. null suiteExitCode -> INCONCLUSIVE.
  if (facts.regressionOnCandidate === 'FAIL') {
    verdict = 'BLOCKED';
    reasons.push('regression on candidate failed');
  }

  for (const ctrl of facts.controls) {
    if (ctrl.verdict === 'FAIL') {
      verdict = 'BLOCKED';
      reasons.push(`control ${ctrl.id} failed`);
    }
  }

  if (facts.suiteExitCode === null) {
    if (verdict !== 'BLOCKED') {
      verdict = 'INCONCLUSIVE';
    }
    reasons.push('test suite did not run (exit code null)');
  } else if (facts.suiteExitCode !== 0) {
    verdict = 'BLOCKED';
    reasons.push(`test suite exited with code ${facts.suiteExitCode}`);
  }

  // Rule 7: Behaviour passed, then look at analysis
  // BLOCKED wins over INCONCLUSIVE, and both win over AWAITING_ANALYSIS and READY_FOR_REVIEW.
  if (verdict !== 'BLOCKED' && verdict !== 'INCONCLUSIVE') {
    const analysis = facts.analysis;
    if (analysis.status === 'passed') {
      if (analysis.analyzedRevision === facts.candidateRevision) {
        verdict = 'READY_FOR_REVIEW';
      } else {
        verdict = 'INCONCLUSIVE';
        reasons.push(`analysis is for revision ${analysis.analyzedRevision || 'unknown'}, candidate is ${facts.candidateRevision}`);
      }
    } else if (analysis.status === 'failed') {
      verdict = 'BLOCKED';
      reasons.push('analysis failed');
    } else if (analysis.status === 'pending' || analysis.status === 'missing') {
      verdict = 'AWAITING_ANALYSIS';
      reasons.push('analysis is pending or missing');
    } else if (analysis.status === 'timeout') {
      verdict = 'INCONCLUSIVE';
      reasons.push('analysis timed out');
    }
  }

  // Compute nextAction
  let nextAction = '';
  if (verdict === 'READY_FOR_REVIEW') {
    nextAction = 'Review the patch before merging. Human approval is required.';
  } else if (verdict === 'AWAITING_ANALYSIS') {
    nextAction = `Wait for SonarQube analysis of revision ${facts.candidateRevision}.`;
  } else {
    nextAction = reasons.length > 0 ? reasons[0] : 'Action required.';
  }

  return {
    verdict,
    reasons,
    nextAction
  };
}
