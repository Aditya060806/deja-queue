import fs from 'node:fs';
import path from 'node:path';
import { tool, agentStep, toolStep, inputStep, outputStep, defineWorkflow, workflowEdge } from '@future-agi/omega-core';
import { buildScenario, runScenario, ScenarioId } from '../experiments/scenarios.js';
import { createCandidate } from '../repair/candidate.js';
import { candidateEvidenceProblems, originalEvidenceProblems } from '../verify/checks.js';
import { REQUIRED_CONTROL_IDS } from '../verify/verdict.js';
import { CampaignContext, assertCaseId, caseDirFor, readIfExists, readSavedJson, writeJsonAtomic, mergeAgentNotes } from './campaign-tools.js';
import { AGENT_RETRY, agentModel, buildAgents } from './agents.js';
import type { CampaignDeps } from './campaign.js';
import { retryModelFailure, kindFromCode, failureSentence } from './model-failure.js';

const VERIFIED = new Set(['AWAITING_ANALYSIS', 'READY_FOR_REVIEW']);

// The latest attempt of a case whose candidate passed independent verification, or null.
export function verifiedAttempt(caseDir: string): number | null {
  const n = [2, 1].find(a => fs.existsSync(path.join(caseDir, `verification-a${a}.json`)));
  if (!n) return null;
  const repair = readIfExists(path.join(caseDir, `repair-a${n}.json`));
  const latest = readIfExists(path.join(caseDir, `decision-a${n}.json`)) ?? readSavedJson(path.join(caseDir, `verification-a${n}.json`));
  return repair?.status === 'PROPOSED' && VERIFIED.has(latest.verdict) ? n : null;
}

// A soak test of an already verified candidate: every control scenario again with a new seed, on the
// candidate and on the original worker. No model is involved and nothing is repaired.
export async function runRecheck(ctx: CampaignContext, req: { caseId: string; seed: number }) {
  assertCaseId(req.caseId);
  if (!Number.isSafeInteger(req.seed) || req.seed <= 0) throw new Error(`Invalid seed: ${req.seed}`);
  const caseDir = caseDirFor(ctx, req.caseId);
  const recheckPath = path.join(caseDir, `recheck-s${req.seed}.json`);
  if (fs.existsSync(recheckPath)) return readSavedJson(recheckPath);

  const attempt = verifiedAttempt(caseDir);
  if (attempt === null) throw new Error(`Case ${req.caseId} has no verified candidate to recheck`);
  const repair = readSavedJson(path.join(caseDir, `repair-a${attempt}.json`));
  const original = createCandidate({ repoRoot: ctx.repoRoot, baseRevision: ctx.baseRevision, candidateId: `${ctx.runId}-original`, candidateRoot: ctx.candidateRoot }).worktreePath;
  const startedAt = new Date().toISOString();
  const base = { runId: ctx.runId, caseId: req.caseId, attempt, seed: req.seed, candidateRevision: repair.candidateRevision };

  const evidenceProblems = [
    ...candidateEvidenceProblems({
      repoRoot: ctx.repoRoot,
      baseRevision: ctx.baseRevision,
      requestId: repair.requestId,
      candidateWorktree: repair.candidateWorktree,
      candidateRevision: repair.candidateRevision,
      diffSha256: repair.diffSha256,
      diffPath: path.join(caseDir, `candidate-a${attempt}.diff`),
      candidateRoot: ctx.candidateRoot
    }),
    ...originalEvidenceProblems(original, ctx.baseRevision)
  ];
  if (evidenceProblems.length > 0) {
    writeJsonAtomic(recheckPath, { ...base, status: 'BLOCKED', evidenceProblems, controls: [], originalFailures: null, candidateFailures: null, startedAt, finishedAt: new Date().toISOString() });
    return readSavedJson(recheckPath);
  }

  const dir = path.join(caseDir, `recheck-s${req.seed}-${Date.now()}`);
  const workers = {
    original: path.join(original, 'src', 'worker', 'child-worker.ts'),
    candidate: path.join(repair.candidateWorktree, 'src', 'worker', 'child-worker.ts')
  };
  const controls: Array<{ id: string; original: string; candidate: string; candidateReasons: string[] }> = [];
  for (const id of REQUIRED_CONTROL_IDS) {
    const def = buildScenario(id as ScenarioId, req.seed);
    const onCandidate = await runScenario(def, { workerPath: workers.candidate, dbPath: path.join(dir, `candidate-${id}.db`) });
    const onOriginal = await runScenario(def, { workerPath: workers.original, dbPath: path.join(dir, `original-${id}.db`) });
    controls.push({ id, original: onOriginal.verdict, candidate: onCandidate.verdict, candidateReasons: onCandidate.reasons });
  }
  const candidateFailures = controls.filter(c => c.candidate === 'FAIL').length;
  const originalFailures = controls.filter(c => c.original === 'FAIL').length;
  const status = candidateFailures > 0 ? 'REGRESSED' : controls.every(c => c.candidate === 'PASS') ? 'HELD' : 'INCONCLUSIVE';

  writeJsonAtomic(recheckPath, { ...base, status, evidenceProblems: [], controls, originalFailures, candidateFailures, startedAt, finishedAt: new Date().toISOString() });
  return readSavedJson(recheckPath);
}

// The recheck as an Omega workflow: a deterministic soak test, then the verifier explains it. When
// the explanation cannot be written (a refused key, a rate limit, the network), the step's error
// handler records why, and the saved recheck result still decides the batch.
export function buildRecheck(ctx: CampaignContext, deps: CampaignDeps = {}) {
  const model = agentModel(deps.model);
  const { verifier } = buildAgents(model);

  const run_recheck = tool({
    name: 'run_recheck',
    description: 'Run every control scenario again with a new seed on a verified candidate and on the original worker',
    inputSchema: { caseId: 'string', seed: 'number' },
    annotations: { idempotent: true },
    execute: async (input: { caseId: string; seed: number }) => {
      const r = await runRecheck(ctx, input);
      return {
        caseId: r.caseId,
        seed: r.seed,
        status: r.status,
        candidateFailures: r.candidateFailures,
        originalFailures: r.originalFailures,
        controlsText: (r.controls as Array<{ id: string; original: string; candidate: string }>).map(c => `${c.id} original ${c.original} candidate ${c.candidate}`).join('\n') || (r.evidenceProblems as string[]).join('; ')
      };
    }
  });

  const record_explanation_unavailable = tool({
    name: 'record_explanation_unavailable',
    description: 'Record that an explanation was unavailable',
    inputSchema: { caseId: 'string', seed: 'number', reason: 'string' },
    annotations: { idempotent: true },
    execute: async (input: { caseId: string; seed: number; reason: string }) => {
      mergeAgentNotes(ctx, input.caseId, { [`recheck-s${input.seed}`]: { explanation: 'unavailable', reason: input.reason, summary: failureSentence(input.reason) } });
      return { caseId: input.caseId, saved: true };
    }
  });

  const record_recheck_note = tool({
    name: 'record_recheck_note',
    description: "Save the verifier's explanation of a recheck",
    inputSchema: { caseId: 'string', seed: 'number', summary: 'string' },
    annotations: { idempotent: true },
    execute: async (input: { caseId: string; seed: number; summary: string }) => {
      mergeAgentNotes(ctx, input.caseId, { [`recheck-s${input.seed}`]: { summary: input.summary } });
      return { caseId: input.caseId, saved: true };
    }
  });

  const recheck_result = tool({
    name: 'recheck_result',
    description: 'Read the saved recheck result and agent notes',
    inputSchema: { caseId: 'string', seed: 'number' },
    annotations: { idempotent: true },
    execute: async (input: { caseId: string; seed: number }) => {
      const r = readSavedJson(path.join(caseDirFor(ctx, input.caseId), `recheck-s${input.seed}.json`));
      const notes = readIfExists(path.join(caseDirFor(ctx, input.caseId), 'agent-notes.json')) ?? {};
      const note = notes[`recheck-s${input.seed}`] ?? {};
      const explanation = note.explanation === 'unavailable' ? 'unavailable' : 'recorded';
      const explanationFailure = note.reason ?? null;
      return {
        caseId: r.caseId,
        seed: r.seed,
        status: r.status,
        candidateFailures: r.candidateFailures,
        originalFailures: r.originalFailures,
        explanation,
        explanationFailure
      };
    }
  });

  const workflow = defineWorkflow({
    id: 'deja-queue-recheck',
    name: 'Déjà Queue recheck',
    steps: [
      inputStep(),
      toolStep('recheck', run_recheck, { arguments: { caseId: '{{input.caseId}}', seed: '{{input.seed}}' } }),
      agentStep('explain', verifier, {
        retry: { ...(deps.agentRetry ?? AGENT_RETRY), retryOn: retryModelFailure },
        onError: error => ({ goto: 'explanation_unavailable', update: { reason: kindFromCode(error.code) } }),
        input: 'This is a soak test of an already verified candidate with a new seed. Status {{nodes.recheck.content.status}} for case {{nodes.recheck.content.caseId}} with seed {{nodes.recheck.content.seed}}. Candidate failures: {{nodes.recheck.content.candidateFailures}}. Original failures: {{nodes.recheck.content.originalFailures}}.\nControls:\n{{nodes.recheck.content.controlsText}}'
      }),
      toolStep('record', record_recheck_note, { arguments: { caseId: '{{input.caseId}}', seed: '{{input.seed}}', summary: '{{nodes.explain.content}}' } }),
      toolStep('explanation_unavailable', record_explanation_unavailable, { arguments: { caseId: '{{input.caseId}}', seed: '{{input.seed}}', reason: '{{nodes.explain.reason}}' } }),
      toolStep('recheck_result', recheck_result, { arguments: { caseId: '{{input.caseId}}', seed: '{{input.seed}}' } }),
      outputStep('final', { inputFrom: 'nodes.recheck_result.content' })
    ],
    edges: [
      workflowEdge('input', 'recheck'),
      workflowEdge('recheck', 'explain'),
      workflowEdge('explain', 'record'),
      workflowEdge('explain', 'explanation_unavailable', { kind: 'error' }),
      workflowEdge('record', 'recheck_result'),
      workflowEdge('explanation_unavailable', 'recheck_result'),
      workflowEdge('recheck_result', 'final')
    ]
  });

  return { workflow, agents: [verifier], tools: [run_recheck, record_explanation_unavailable, record_recheck_note, recheck_result], model };
}
