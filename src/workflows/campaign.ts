import {
  agent,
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
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

export const SCENARIO_NOTES: Record<string, string> = {
  T02: 'Two identical delivery attempts are made for the same invoice.',
  T03: 'The worker stops after the receiver committed the invoice and before it acknowledged the job, then the job is delivered again.',
  T04: 'The worker stops after sending the request but before receiving the acknowledgement, followed by a redelivery.',
  T05: 'The worker stops before writing to the ledger, and then the same job is redelivered.',
  T06: 'An invoice is delivered normally, then a different invoice is delivered, followed by a redelivery of the first one.',
  T07: 'A second delivery attempt is made for the same operation ID but with a different invoice amount.'
};

export function mergeAgentNotes(ctx: CampaignContext, caseId: string, patch: any) {
  const caseDir = caseDirFor(ctx, caseId);
  const notesPath = path.join(caseDir, 'agent-notes.json');
  let notes = {};
  if (fs.existsSync(notesPath)) {
    try {
      notes = readSavedJson(notesPath);
    } catch {}
  }
  const merged = { ...notes, ...patch };

  const sanitize = (val: any): any => {
    if (typeof val === 'string') {
      return val.replace(/[\x00-\x09\x0B-\x1F\x7F]/g, '').trim().substring(0, 1500);
    }
    if (Array.isArray(val)) {
      return val.map(sanitize);
    }
    if (val && typeof val === 'object' && val !== null) {
      const out: any = {};
      for (const [k, v] of Object.entries(val)) {
        out[k] = sanitize(v);
      }
      return out;
    }
    return val;
  };

  writeJsonAtomic(notesPath, sanitize(merged));
}

export type CampaignDeps = {
  tirionCommand?: string;
  tirionArgsPrefix?: string[];
  analysis?: AnalysisDeps;
  model?: string;
};

export function buildCampaign(ctx: CampaignContext, deps: CampaignDeps = {}) {
  const model = deps.model ?? process.env.DQ_AGENT_MODEL ?? 'google:gemini-3.5-flash-lite';

  const investigator = agent({
    name: 'Investigator',
    instructions: 'You choose the next crash-and-retry experiment for an invoice worker. You get the allowed scenario ids, one sentence on each, and the cases already run. Pick exactly one allowed id. Prefer a case where a retry could repeat an effect that already happened. Reply with JSON only: {"scenario": "<id>", "rationale": "<one or two sentences>"}.',
    model,
    tools: []
  });

  const repairer = agent({
    name: 'Repairer',
    instructions: 'You turn a recorded failure into a brief for a coding agent. Use only the facts given. In 3 to 6 sentences say what went wrong, which part of the worker causes it and what must change. Write no code. Never suggest changing tests, the receiver or the harness, and never suggest skipping, suppressing or remembering retries.',
    model,
    tools: []
  });

  const verifier = agent({
    name: 'Verifier',
    instructions: 'You explain a verification result that code has already decided. Never change or soften the verdict. In 3 to 5 plain sentences say what was checked, what passed or failed and what the maintainer should do next. When the verdict is not READY_FOR_REVIEW, start with what is still wrong.',
    model,
    tools: []
  });

  const run_experiment = tool({
    name: 'run_experiment',
    description: 'Run a crash-and-retry experiment',
    inputSchema: { selection: 'string', allowed: 'string', fallback: 'string', seed: 'number' },
    annotations: { idempotent: true },
    execute: async (input: any) => {
      const allowed = String(input.allowed ?? '').split(',').map(s => s.trim()).filter(Boolean);
      if (!allowed.includes(input.fallback)) throw new Error(`Fallback ${input.fallback} is not an allowed scenario`);
      // Models often wrap JSON in a code fence; the runner still decides whether the choice is allowed.
      const selection = String(input.selection ?? '').replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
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

  const write_case_receipt = tool({
    name: 'write_case_receipt',
    description: 'Write final case receipt',
    inputSchema: { caseId: 'string' },
    annotations: { idempotent: true },
    execute: async (input: any) => {
      const res = writeCaseReceipt(ctx, input.caseId);
      const caseDir = caseDirFor(ctx, input.caseId);
      const attempts = [2, 1].find(a => fs.existsSync(path.join(caseDir, `repair-a${a}.json`))) || 0;
      return {
        caseId: input.caseId,
        verdict: res.verdict,
        nextAction: res.nextAction,
        attempts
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
    write_case_receipt
  ];

  const workflow = defineWorkflow({
    id: 'deja-queue-campaign',
    name: 'Déjà Queue campaign',
    steps: [
      inputStep(),
      agentStep('investigate', investigator, {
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
        input: 'Case: {{nodes.experiment.content.caseId}} - {{nodes.experiment.content.title}}\nFacts:\n{{nodes.experiment.content.factsText}}\nFailing Checks:\n{{nodes.experiment.content.failingText}}\nWorker Source:\n{{input.workerSource}}'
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
        input: 'Verdict: {{nodes.latest.content.verdict}}\nReasons: {{nodes.latest.content.reasonsText}}\nNext Action: {{nodes.latest.content.nextAction}}\nOriginal Invoices: {{nodes.latest.content.originalInvoices}}\nCandidate Invoices: {{nodes.latest.content.candidateInvoices}}\nControls:\n{{nodes.latest.content.controlsText}}'
      }),
      toolStep('record_explanation', record_explanation, {
        arguments: {
          caseId: '{{nodes.experiment.content.caseId}}',
          summary: '{{nodes.explain.content}}'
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
      workflowEdge('record_explanation', 'report'),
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
  const workerSource = execFileSync('git', ['show', `${ctx.baseRevision}:src/worker/child-worker.ts`], { cwd: ctx.repoRoot, encoding: 'utf8' });
  return {
    seed,
    allowed: allowed.join(','),
    allowedText,
    historyText,
    fallback: allowed[0],
    workerSource
  };
}
