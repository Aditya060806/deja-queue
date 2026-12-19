import fs from 'node:fs';
import path from 'node:path';
import { analysisFromReading, readPullRequestAnalysis, sonarConfigFromEnv, SonarConfig, SonarReading } from '../verify/sonar.js';
import { CommandRunner, defaultRunner, publishCandidate } from '../repair/publish.js';
import { readSavedJson, writeJsonAtomic, CampaignContext, caseDirFor, readIfExists, assertAttempt, assertCaseId } from './campaign-tools.js';
import { decideVerdict } from '../verify/verdict.js';

export interface AnalysisDeps {
  fetchImpl?: typeof fetch;
  run?: CommandRunner;
  sleep?: (ms: number) => Promise<void>;
  waitMs?: number;
  pollMs?: number;
  now?: () => number;
}

interface CandidateAnalysis {
  status: 'passed' | 'failed' | 'pending' | 'missing' | 'timeout';
  analyzedRevision?: string;
  url?: string;
  gate?: string | null;
  failedConditions?: string[];
  issues?: string[];
  checkedAt: string;
  note: string;
}

const sleepFor = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

function missing(note: string): CandidateAnalysis {
  return { status: 'missing', checkedAt: new Date().toISOString(), note };
}

// Reads the pull request's analysis at least once, then polls until SonarQube reports the exact
// candidate revision or the wait ends. A failed read is kept as a note; it is never a result.
async function pollAnalysis(cfg: SonarConfig, prNumber: number, revision: string, deps: AnalysisDeps): Promise<CandidateAnalysis> {
  const now = deps.now ?? Date.now;
  const deadline = now() + (deps.waitMs ?? 900_000);
  let reading: SonarReading | null = null;
  let note = '';
  for (;;) {
    try {
      reading = await readPullRequestAnalysis(cfg, prNumber, revision, deps.fetchImpl);
      note = reading.state === 'analyzed' ? '' : `SonarQube has not analysed revision ${revision} of pull request ${prNumber} yet (${reading.state})`;
    } catch (err) {
      note = `SonarQube check failed: ${(err as Error).message}`;
    }
    if (reading?.state === 'analyzed' || now() >= deadline) break;
    await (deps.sleep ?? sleepFor)(deps.pollMs ?? 30_000);
  }
  if (!reading) return { status: 'pending', checkedAt: new Date().toISOString(), note };
  return {
    ...analysisFromReading(reading),
    gate: reading.gate,
    failedConditions: reading.failedConditions,
    issues: reading.issues,
    checkedAt: new Date().toISOString(),
    note
  };
}

// The analysis stage: a candidate that passed every behavioural check is published as a draft pull
// request, and its verdict is decided again with the SonarQube result for that exact revision.
export async function runAnalysis(ctx: CampaignContext, req: { caseId: string; attempt: number }, deps: AnalysisDeps = {}) {
  assertCaseId(req.caseId);
  assertAttempt(req.attempt);
  const caseDir = caseDirFor(ctx, req.caseId);
  const decisionPath = path.join(caseDir, `decision-a${req.attempt}.json`);
  const analysisPath = path.join(caseDir, `analysis-a${req.attempt}.json`);
  const publishPath = path.join(caseDir, `publish-a${req.attempt}.json`);

  const saved = readIfExists(decisionPath);
  if (saved && (saved.analysis?.status === 'passed' || saved.analysis?.status === 'failed')) return saved;

  const verification = readSavedJson(path.join(caseDir, `verification-a${req.attempt}.json`));
  const repair = readSavedJson(path.join(caseDir, `repair-a${req.attempt}.json`));

  if (verification.verdict !== 'AWAITING_ANALYSIS') {
    const analysis = verification.facts?.analysis ?? { status: 'missing' };
    writeJsonAtomic(analysisPath, analysis);
    writeJsonAtomic(decisionPath, {
      runId: ctx.runId,
      caseId: req.caseId,
      attempt: req.attempt,
      verdict: verification.verdict,
      reasons: verification.reasons,
      nextAction: verification.nextAction,
      retry: verification.retry,
      feedback: verification.feedback,
      analysis,
      publish: null,
      decidedAt: new Date().toISOString()
    });
    return readSavedJson(decisionPath);
  }

  const cfg = sonarConfigFromEnv();
  let analysis: CandidateAnalysis;
  let publish = readIfExists(publishPath);
  if (!cfg) {
    analysis = missing('SonarQube Cloud project is not configured (DQ_SONAR_PROJECT_KEY)');
  } else if (process.env.DQ_PUBLISH_CANDIDATES !== '1') {
    analysis = missing('candidate publishing is off (DQ_PUBLISH_CANDIDATES)');
  } else {
    if (!publish) {
      try {
        publish = await publishCandidate({
          repoRoot: ctx.repoRoot,
          runId: ctx.runId,
          caseId: req.caseId,
          attempt: req.attempt,
          baseRevision: ctx.baseRevision,
          candidateRevision: repair.candidateRevision,
          diffText: fs.readFileSync(path.join(caseDir, `candidate-a${req.attempt}.diff`), 'utf8'),
          title: `Déjà Queue candidate ${req.caseId} attempt ${req.attempt} (do not merge without review)`,
          body: [
            `Case ${req.caseId}: ${readIfExists(path.join(caseDir, 'experiment.json'))?.title ?? 'unknown title'}`,
            `Verification verdict before analysis: ${verification.verdict}`,
            `Base revision: ${ctx.baseRevision}`,
            `Candidate revision: ${repair.candidateRevision}`,
            '',
            'Proposed by Tirion, verified by Déjà Queue. Human review is required before any merge.'
          ].join('\n'),
          bodyFile: path.join(caseDir, `pr-body-a${req.attempt}.md`)
        }, deps.run ?? defaultRunner);
        writeJsonAtomic(publishPath, publish);
      } catch (err) {
        publish = null;
        analysis = missing((err as Error).message);
      }
    }
    analysis ??= await pollAnalysis(cfg, publish.prNumber, repair.candidateRevision, deps);
  }

  const decision = decideVerdict({ ...verification.facts, analysis });
  const retry = decision.verdict === 'BLOCKED' && req.attempt === 1 && analysis.status === 'failed';
  const feedback = [
    ...decision.reasons,
    ...(analysis.failedConditions ?? []).map(c => `SonarQube: ${c}`),
    ...(analysis.issues ?? []).map(i => `SonarQube: ${i}`)
  ];
  writeJsonAtomic(analysisPath, analysis);
  writeJsonAtomic(decisionPath, {
    runId: ctx.runId,
    caseId: req.caseId,
    attempt: req.attempt,
    ...decision,
    retry,
    feedback,
    analysis,
    publish,
    decidedAt: new Date().toISOString()
  });
  return readSavedJson(decisionPath);
}
