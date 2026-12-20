import { agent } from '@future-agi/omega-core';
import { retryModelFailure } from './model-failure.js';

// The three Omega roles. None is offered a tool: every action they trigger is a workflow step that
// the runner validates and records, and the verdict is decided by code, never by a model.
export function buildAgents(model: string) {
  const investigator = agent({
    name: 'Investigator',
    instructions: 'You choose the next crash-and-retry experiment for an invoice worker. You get the allowed scenario ids, one sentence on each, and the cases already run. Pick exactly one allowed id. Prefer a case where a retry could repeat an effect that already happened. Reply with JSON only: {"scenario": "<id>", "rationale": "<one or two sentences>"}.',
    model,
    tools: []
  });

  const repairer = agent({
    name: 'Repairer',
    instructions: 'You turn a recorded failure into a brief for a coding agent. Use only the facts given. In 3 to 6 sentences say what went wrong, which part of the worker causes it and what must change. Write no code. Never suggest changing tests, the receiver or the harness, and never suggest skipping, suppressing or remembering retries. Follow the receiver contract and the rules you are given, and when the facts show a wrong or missing key, say which value the key must be. Name only fields the job has.',
    model,
    tools: []
  });

  const verifier = agent({
    name: 'Verifier',
    instructions: 'You explain a verification result that code has already decided. Never change or soften the verdict. In 3 to 5 plain sentences say what was checked, what passed or failed and what the maintainer should do next. When the verdict is not READY_FOR_REVIEW, start with what is still wrong.',
    model,
    tools: []
  });

  return { investigator, repairer, verifier };
}

export function agentModel(override?: string): string {
  return override ?? process.env.DQ_AGENT_MODEL ?? 'google:gemini-3.5-flash-lite';
}

// A model call can hit the free tier's per-minute limit. Agent steps have no side effects, so they may
// run again: three attempts, 20 then 30 seconds apart. A daily limit still fails the step, and a
// refused key is never tried again.
export const AGENT_RETRY = { maxAttempts: 3, backoffMs: 20_000, backoffFactor: 1.5, retryOn: retryModelFailure };
