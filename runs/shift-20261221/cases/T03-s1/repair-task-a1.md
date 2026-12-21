Edit only: src/worker/child-worker.ts
Do not run commands, create files, or edit tests, the receiver or the harness.
   - Case ID: T03-s1
   - Title: T03 crash after commit
   - Seed: 1
   - Facts:
   - Operation op-A-1 had 2 delivery(ies) with amounts 12500, 12500.
   - Delivery dlv-T03-1-1 (operation op-A-1, attempt 1, fault post_commit) ended with outcome crashed_post_commit and invoiceCountAfter 1 in both runs.
   - Delivery dlv-T03-2-1 (operation op-A-1, attempt 2, fault none) ended with outcome completed and invoiceCountAfter 2 in both runs.
   - For operation op-A-1, the ledger ended with 2 invoice(s).
   - The receiver got 2 requests for operation op-A-1 (amounts 12500, 12500), and none carried an idempotency key, so it could not recognise the repeat.
   - Trigger post_commit for delivery dlv-T03-1-1 was confirmed in 2 of 2 runs.
   - Failing checks:
   - op-A-1: expected 1 invoice(s) at amount 12500, observed 2

Receiver contract: The worker sends `COMMIT_REQUEST { invoiceId, operationId, amount, idempotencyKey? }` over IPC; with a key, the receiver keeps the first invoice for that key atomically, answers `replayed` with the first invoiceId for the same operationId and amount, and answers `conflict` without creating an invoice for a different payload.
Rules: A retry of the same logical operation must not create a second invoice; a different operation must still get its own invoice; a first attempt that stopped before writing must still produce exactly one invoice; never suppress or skip retries and keep no local done state; never use the delivery id `job.id` as the key; keep the IPC message types unchanged; use only erasable TypeScript syntax and Node built-ins.
Job fields: The worker receives RUN_JOB with job { id, operationId, amount, attempt }: id is the delivery id, new on every delivery; operationId identifies the logical operation and is the same on every retry; amount is the invoice amount; attempt counts deliveries from 1. The job has no other field.
If the repairer notes disagree with the receiver contract or the rules, follow the contract and the rules.

Repairer notes:
The worker failed because it omitted the `idempotencyKey` field in its `COMMIT_REQUEST` message, causing the receiver to treat retries as distinct operations and create duplicate invoices. Specifically, the worker uses `job.id` to construct `invoiceId`, but it must pass `job.operationId` as the `idempotencyKey` property in the IPC message. The worker source script is responsible for building and sending the `COMMIT_REQUEST` payload. To fix this, the worker must include `idempotencyKey: job.operationId` in the `COMMIT_REQUEST` object sent via IPC.

Finish with two sentences: what you changed and why.