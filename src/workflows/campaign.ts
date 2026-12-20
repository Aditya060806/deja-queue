import {
  tool,
  agentStep,
  toolStep,
  inputStep,
  outputStep,
  defineWorkflow,
  workflowEdge
} from '@future-agi/omega-core';
import {
  CampaignContext,
  runExperiment,
  runRepair,
  runVerify,
  writeCaseReceipt,
  caseDirFor,
  readSavedJson,
  writeJsonAtomic,
  readIfExists,
  INVESTIGABLE_SCENARIOS,
  parseScenarioSelection
} from './campaign-tools.js';
import { runAnalysis, AnalysisDeps } from './analysis.js';
import { AGENT_RETRY, agentModel, buildAgents } from './agents.js';
import { retryModelFailure, kindFromCode, failureSentence } from './model-failure.js';
import { RECEIVER_CONTRACT, REPAIR_RULES, WORKER_JOB } from '../repair/repair-task.js';
import { mergeAgentNotes } from './campaign-tools.js';
import { stripCodeFence } from './agent-text.js';

export { mergeAgentNotes };
import path from 'node:path';
import fs from 'node:fs';
import { git } from '../repair/git.js';

export const SCENARIO_NOTES: Record<string, string> = {
  T02: 'Two identical delivery attempts are made for the same invoice.',
  T03: 'The worker stops after the receiver committed the invoice and before it acknowledged the job, then the job is delivered again.',
  T04: 'The worker stops after sending the request but before receiving the acknowledgement, followed by a redelivery.',
  T05: 'The worker stops before writing to the ledger, and then the same job is redelivered.',
  T06: 'An invoice is delivered normally, then a different invoice is delivered, followed by a redelivery of the first one.',
  T07: 'A second delivery attempt is made for the same operation ID but with a different invoice amount.'
};

export type CampaignDeps = {
  tirionCommand?: string;
  tirionArgsPrefix?: string[];
  analysis?: AnalysisDeps;
  model?: string;
  agentRetry?: { maxAttempts: number; backoffMs: number; backoffFactor?: number };
};

export function buildCampaign(ctx: CampaignContext, deps: CampaignDeps = {}) {
  const model = agentModel(deps.model);

  const { investigator, repairer, verifier } = buildAgents(model);

  const run_experiment = tool({
    name: 'run_experiment',
    description: 'Run a crash-and-retry experiment',
    inputSchema: { selection: 'string', allowed: 'string', fallback: 'string', seed: 'number' },
    annotations: { idempotent: true },
    execute: async (input: any) => {
      const allowed = String(input.allowed ?? '').split(',').map(s => s.trim()).filter(Boolean);
      if (!allowed.includes(input.fallback)) throw new Error(`Fallback ${input.fallback} is not an allowed scenario`);
      // Models often wrap JSON in a code fence; the runner still decides whether the choice is allowed.
      const selection = stripCodeFence(String(input.selection ?? ''));
      let chosen: string;
      let rationale = '';
      let accepted = true;
      try {
        chosen = parseScenarioSelection(selection);
        if (!allowed.includes(chosen)) throw new Error('Not allowed');
        try {
          rationale = String(JSON.parse(selection).rationale ?? '');
        } catch {}
      } catch {
        chosen = input.fallback;
        accepted = false;
      }
      const result = await runExperiment(ctx, chosen as any, input.seed);
      mergeAgentNotes(ctx, result.caseId, { investigator: { chosen, accepted, rationale } });
      return {
        caseId: result.caseId,
        scenario: result.scenario,
        title: result.title,
        seed: result.seed,
        status: result.status,
        selectionAccepted: accepted,
        factsText: result.facts.join('\n'),
        failingText: result.failingChecks.join('\n')
      };
    }
  });

  const request_tirion_repair = tool({
    name: 'request_tirion_repair',
    description: 'Request repair from Tirion',
    inputSchema: { caseId: 'string', notes: 'string' },
    annotations: { idempotent: true },
    execute: async (input: any) => {
      mergeAgentNotes(ctx, input.caseId, { repairer: { notes: input.notes } });
      const result = await runRepair(ctx, { caseId: input.caseId, notes: input.notes, attempt: 1 }, {
        tirionCommand: deps.tirionCommand,
        tirionArgsPrefix: deps.tirionArgsPrefix
      });
      return {
        caseId: input.caseId,
        attempt: 1,
        status: result.status,
        tirionStatus: result.tirion?.status,
        changedPaths: result.changedPaths,
        diffSha256: result.diffSha256,
        candidateRevision: result.candidateRevision
      };
    }
  });

  const verify_candidate = tool({
    name: 'verify_candidate',
    description: 'Verify the repair candidate',
    inputSchema: { caseId: 'string' },
    annotations: { idempotent: true },
    execute: async (input: any) => {
      const result = await runVerify(ctx, { caseId: input.caseId, attempt: 1 });
      return {
        caseId: input.caseId,
        attempt: 1,
        verdict: result.verdict,
        nextAction: result.nextAction,
        retry: result.retry
      };
    }
  });

  const check_analysis = tool({
    name: 'check_analysis',
    description: 'Check analysis for the candidate',
    inputSchema: { caseId: 'string' },
    annotations: { idempotent: true },
    execute: async (input: any) => {
      const result = await runAnalysis(ctx, { caseId: input.caseId, attempt: 1 }, deps.analysis);
      return {
        caseId: input.caseId,
        attempt: 1,
        verdict: result.verdict,
        nextAction: result.nextAction,
        retry: result.retry,
        analysisStatus: result.analysis?.status
      };
    }
  });

  const request_tirion_revision = tool({
    name: 'request_tirion_revision',
    description: 'Request revision from Tirion',
    inputSchema: { caseId: 'string', notes: 'string' },
    annotations: { idempotent: true },
    execute: async (input: any) => {
      const caseDir = caseDirFor(ctx, input.caseId);
      const decision = readIfExists(path.join(caseDir, 'decision-a1.json'));
      const verification = readSavedJson(path.join(caseDir, 'verification-a1.json'));
      const feedback = decision?.feedback ?? verification.feedback;
      const result = await runRepair(ctx, { caseId: input.caseId, notes: input.notes, attempt: 2, feedback }, {
        tirionCommand: deps.tirionCommand,
        tirionArgsPrefix: deps.tirionArgsPrefix
      });
      return {
        caseId: input.caseId,
        attempt: 2,
        status: result.status,
        tirionStatus: result.tirion?.status,
        changedPaths: result.changedPaths,
        diffSha256: result.diffSha256,
        candidateRevision: result.candidateRevision
      };
    }
  });

  const verify_revision = tool({
    name: 'verify_revision',
    description: 'Verify the revision candidate',
    inputSchema: { caseId: 'string' },
    annotations: { idempotent: true },
    execute: async (input: any) => {
      const result = await runVerify(ctx, { caseId: input.caseId, attempt: 2 });
      return {
        caseId: input.caseId,
        attempt: 2,
        verdict: result.verdict,
        nextAction: result.nextAction,
        retry: result.retry
      };
    }
  });

  const check_revision_analysis = tool({
    name: 'check_revision_analysis',
    description: 'Check analysis for the revision',
    inputSchema: { caseId: 'string' },
    annotations: { idempotent: true },
    execute: async (input: any) => {
      const result = await runAnalysis(ctx, { caseId: input.caseId, attempt: 2 }, deps.analysis);
      return {
        caseId: input.caseId,
        attempt: 2,
        verdict: result.verdict,
        nextAction: result.nextAction,
        retry: result.retry,
        analysisStatus: result.analysis?.status
      };
    }
  });

  const latest_decision = tool({
    name: 'latest_decision',
    description: 'Get latest decision for the case',
    inputSchema: { caseId: 'string' },
    annotations: { idempotent: true },
    execute: async (input: any) => {
      const caseDir = caseDirFor(ctx, input.caseId);
      const attempt = [2, 1].find(a => fs.existsSync(path.join(caseDir, `decision-a${a}.json`)) || fs.existsSync(path.join(caseDir, `verification-a${a}.json`))) || 1;
      const decision = readIfExists(path.join(caseDir, `decision-a${attempt}.json`));
      const verification = readSavedJson(path.join(caseDir, `verification-a${attempt}.json`));
      const outcome = decision || verification;
      const originalInvoices = verification.regression?.original?.invoices?.length ?? null;
      const candidateInvoices = verification.regression?.candidate?.invoices?.length ?? null;
      const controlsText = (verification.controls || []).map((c: any, i: number) => {
        const orig = verification.originalControls?.[i]?.verdict ?? 'unknown';
        return `${c.id} original ${orig} candidate ${c.verdict}`;
      }).join('\n');
      return {
        caseId: input.caseId,
        attempt,
        verdict: outcome.verdict,
        reasonsText: outcome.reasons.join('; '),
        nextAction: outcome.nextAction,
        originalInvoices,
        candidateInvoices,
        controlsText
      };
    }
  });

  const record_explanation = tool({
    name: 'record_explanation',
    description: 'Record verifier explanation',
    inputSchema: { caseId: 'string', summary: 'string' },
    annotations: { idempotent: true },
    execute: async (input: any) => {
      mergeAgentNotes(ctx, input.caseId, { verifier: { summary: input.summary } });
      return { caseId: input.caseId, saved: true };
    }
  });

  const record_explanation_unavailable = tool({
    name: 'record_explanation_unavailable',
    description: 'Record that an explanation was unavailable',
    inputSchema: { caseId: 'string', reason: 'string' },
    annotations: { idempotent: true },
    execute: async (input: { caseId: string; reason: string }) => {
      mergeAgentNotes(ctx, input.caseId, { verifier: { summary: failureSentence(input.reason), explanation: 'unavailable', reason: input.reason } });
      return { caseId: input.caseId, saved: true };
    }
  });

  const write_case_receipt = tool({
    name: 'write_case_receipt',
    description: 'Write final case receipt',
    inputSchema: { caseId: 'string' },
    annotations: { idempotent: true },
    execute: async (input: any) => {
      const res = writeCaseReceipt(ctx, input.caseId);
      const caseDir = caseDirFor(ctx, input.caseId);
      const attempts = [2, 1].find(a => fs.existsSync(path.join(caseDir, `repair-a${a}.json`))) || 0;
      const notes = readIfExists(path.join(caseDir, 'agent-notes.json')) ?? {};
      const verifierNote = notes.verifier ?? {};
      const explanation = verifierNote.explanation === 'unavailable' ? 'unavailable' : 'recorded';
      const explanationFailure = verifierNote.reason ?? null;
      return {
        caseId: input.caseId,
        verdict: res.verdict,
        nextAction: res.nextAction,
        attempts,
        explanation,
        explanationFailure
      };
    }
  });

  const agents = [investigator, repairer, verifier];
  const tools = [
    run_experiment,
    request_tirion_repair,
    verify_candidate,
    check_analysis,
    request_tirion_revision,
    verify_revision,
    check_revision_analysis,
    latest_decision,
    record_explanation,
    record_explanation_unavailable,
    write_case_receipt
  ];

  const workflow = defineWorkflow({
    id: 'deja-queue-campaign',
    name: 'Déjà Queue campaign',
    steps: [
      inputStep(),
      agentStep('investigate', investigator, {
        retry: deps.agentRetry ?? AGENT_RETRY,
        input: 'Allowed scenarios:\n{{input.allowedText}}\nCases already run: {{input.historyText}}\nChoose the next experiment.'
      }),
      toolStep('experiment', run_experiment, {
        arguments: {
          selection: '{{nodes.investigate.content}}',
          allowed: '{{input.allowed}}',
          fallback: '{{input.fallback}}',
          seed: '{{input.seed}}'
        }
      }),
      agentStep('plan_repair', repairer, {
        retry: deps.agentRetry ?? AGENT_RETRY,
        input: `Case: {{nodes.experiment.content.caseId}} - {{nodes.experiment.content.title}}\nReceiver contract: ${RECEIVER_CONTRACT}\nRules: ${REPAIR_RULES}\nJob fields: ${WORKER_JOB}\nFacts:\n{{nodes.experiment.content.factsText}}\nFailing Checks:\n{{nodes.experiment.content.failingText}}\nWorker Source:\n{{input.workerSource}}`
      }),
      toolStep('repair', request_tirion_repair, {
        arguments: {
          caseId: '{{nodes.experiment.content.caseId}}',
          notes: '{{nodes.plan_repair.content}}'
        }
      }),
      toolStep('verify', verify_candidate, {
        arguments: { caseId: '{{nodes.experiment.content.caseId}}' }
      }),
      toolStep('analyze', check_analysis, {
        arguments: { caseId: '{{nodes.experiment.content.caseId}}' }
      }),
      toolStep('repair_retry', request_tirion_revision, {
        arguments: {
          caseId: '{{nodes.experiment.content.caseId}}',
          notes: '{{nodes.plan_repair.content}}'
        }
      }),
      toolStep('verify_retry', verify_revision, {
        arguments: { caseId: '{{nodes.experiment.content.caseId}}' }
      }),
      toolStep('analyze_retry', check_revision_analysis, {
        arguments: { caseId: '{{nodes.experiment.content.caseId}}' }
      }),
      toolStep('latest', latest_decision, {
        arguments: { caseId: '{{nodes.experiment.content.caseId}}' }
      }),
      agentStep('explain', verifier, {
        retry: { ...(deps.agentRetry ?? AGENT_RETRY), retryOn: retryModelFailure },
        onError: error => ({ goto: 'explanation_unavailable', update: { reason: kindFromCode(error.code) } }),
        input: 'Verdict: {{nodes.latest.content.verdict}}\nReasons: {{nodes.latest.content.reasonsText}}\nNext Action: {{nodes.latest.content.nextAction}}\nOriginal Invoices: {{nodes.latest.content.originalInvoices}}\nCandidate Invoices: {{nodes.latest.content.candidateInvoices}}\nControls:\n{{nodes.latest.content.controlsText}}'
      }),
      toolStep('record_explanation', record_explanation, {
        arguments: {
          caseId: '{{nodes.experiment.content.caseId}}',
          summary: '{{nodes.explain.content}}'
        }
      }),
      toolStep('explanation_unavailable', record_explanation_unavailable, {
        arguments: {
          caseId: '{{nodes.experiment.content.caseId}}',
          reason: '{{nodes.explain.reason}}'
        }
      }),
      toolStep('report', write_case_receipt, {
        arguments: { caseId: '{{nodes.experiment.content.caseId}}' }
      }),
      outputStep('final', {
        inputFrom: 'nodes.report.content'
      })
    ],
    edges: [
      workflowEdge('input', 'investigate'),
      workflowEdge('investigate', 'experiment'),
      workflowEdge('experiment', 'plan_repair', { kind: 'branch', condition: { path: 'output.content.status', equals: 'BUG_CONFIRMED' } }),
      workflowEdge('experiment', 'report', { kind: 'fallback' }),
      workflowEdge('plan_repair', 'repair'),
      workflowEdge('repair', 'verify'),
      workflowEdge('verify', 'analyze'),
      workflowEdge('analyze', 'repair_retry', { kind: 'branch', condition: { path: 'output.content.retry', equals: true } }),
      workflowEdge('analyze', 'latest', { kind: 'fallback' }),
      workflowEdge('repair_retry', 'verify_retry'),
      workflowEdge('verify_retry', 'analyze_retry'),
      workflowEdge('analyze_retry', 'latest'),
      workflowEdge('latest', 'explain'),
      workflowEdge('explain', 'record_explanation'),
      workflowEdge('explain', 'explanation_unavailable', { kind: 'error' }),
      workflowEdge('record_explanation', 'report'),
      workflowEdge('explanation_unavailable', 'report'),
      workflowEdge('report', 'final')
    ]
  });

  return { workflow, agents, tools, model };
}

export function campaignInput(ctx: CampaignContext, { seed, scenarios = INVESTIGABLE_SCENARIOS }: { seed: number; scenarios?: string[] }) {
  const casesDir = path.join(ctx.runDir, 'cases');
  const allowed = scenarios.filter(id => !fs.existsSync(path.join(casesDir, `${id}-s${seed}`, 'experiment.json')));
  if (allowed.length === 0) throw new Error(`No untested scenario left for seed ${seed}`);
  const allowedText = allowed.map(id => `${id}: ${SCENARIO_NOTES[id]}`).join('\n');
  const history = fs.existsSync(casesDir) ? fs.readdirSync(casesDir).filter(n => /T0[2-7]-s[0-9]+/.test(n)) : [];
  const historyText = history.length > 0 ? history.join(', ') : 'none';
  const workerSource = git(['show', `${ctx.baseRevision}:src/worker/child-worker.ts`], { cwd: ctx.repoRoot, encoding: 'utf8' });
  return {
    seed,
    allowed: allowed.join(','),
    allowedText,
    historyText,
    fallback: allowed[0],
    workerSource
  };
}
