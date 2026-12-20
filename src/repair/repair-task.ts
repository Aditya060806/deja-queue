// What the receiver guarantees and what a repair must respect. The repairer agent reads the same
// contract with the facts, and Tirion is told to follow these over the repairer's notes.
export const RECEIVER_CONTRACT = 'The worker sends `COMMIT_REQUEST { invoiceId, operationId, amount, idempotencyKey? }` over IPC; with a key, the receiver keeps the first invoice for that key atomically, answers `replayed` with the first invoiceId for the same operationId and amount, and answers `conflict` without creating an invoice for a different payload.';
export const REPAIR_RULES = 'A retry of the same logical operation must not create a second invoice; a different operation must still get its own invoice; a first attempt that stopped before writing must still produce exactly one invoice; never suppress or skip retries and keep no local done state; never use the delivery id `job.id` as the key; keep the IPC message types unchanged; use only erasable TypeScript syntax and Node built-ins.';
export const WORKER_JOB = 'The worker receives RUN_JOB with job { id, operationId, amount, attempt }: id is the delivery id, new on every delivery; operationId identifies the logical operation and is the same on every retry; amount is the invoice amount; attempt counts deliveries from 1. The job has no other field.';

export interface ComposeRepairTaskInput {
  caseId: string;
  title: string;
  seed: number;
  facts: string[];
  failingChecks: string[];
  repairerNotes: string;
  feedback?: string[];
}

export function composeRepairTask(input: ComposeRepairTaskInput): string {
  const bulletFacts = input.facts.map(f => `   - ${f}`).join('\n');
  const bulletFailing = input.failingChecks.map(c => `   - ${c}`).join('\n');

  let feedbackSection = '';
  if (input.feedback && input.feedback.length > 0) {
    const feedbackItems = input.feedback.map(item => `   - ${item}`).join('\n');
    feedbackSection = `\nYour previous attempt failed verification:\n${feedbackItems}`;
  }

  return `Edit only: src/worker/child-worker.ts
Do not run commands, create files, or edit tests, the receiver or the harness.
   - Case ID: ${input.caseId}
   - Title: ${input.title}
   - Seed: ${input.seed}
   - Facts:
${bulletFacts}
   - Failing checks:
${bulletFailing}

Receiver contract: ${RECEIVER_CONTRACT}
Rules: ${REPAIR_RULES}
Job fields: ${WORKER_JOB}
If the repairer notes disagree with the receiver contract or the rules, follow the contract and the rules.

Repairer notes:
${input.repairerNotes}${feedbackSection}

Finish with two sentences: what you changed and why.`;
}
