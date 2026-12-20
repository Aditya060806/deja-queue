Edit only: src/worker/child-worker.ts
Do not run commands, create files, or edit tests, the receiver or the harness.
   - Case ID: T02-s1
   - Title: T02 duplicate delivery
   - Seed: 1
   - Facts:
   - Operation op-A-1 had 2 delivery(ies) with amounts 12500, 12500.
   - Delivery dlv-T02-1-1 (operation op-A-1, attempt 1, fault none) ended with outcome completed and invoiceCountAfter 1 in both runs.
   - Delivery dlv-T02-2-1 (operation op-A-1, attempt 2, fault none) ended with outcome completed and invoiceCountAfter 2 in both runs.
   - For operation op-A-1, the ledger ended with 2 invoice(s).
   - The receiver got 2 requests for operation op-A-1 (amounts 12500, 12500), and none carried an idempotency key, so it could not recognise the repeat.
   - No fault was injected in this case.
   - Failing checks:
   - op-A-1: expected 1 invoice(s) at amount 12500, observed 2

Receiver contract: The worker sends `COMMIT_REQUEST { invoiceId, operationId, amount, idempotencyKey? }` over IPC; with a key, the receiver keeps the first invoice for that key atomically, answers `replayed` with the first invoiceId for the same operationId and amount, and answers `conflict` without creating an invoice for a different payload.
Rules: A retry of the same logical operation must not create a second invoice; a different operation must still get its own invoice; a first attempt that stopped before writing must still produce exactly one invoice; never suppress or skip retries and keep no local done state; never use the delivery id `job.id` as the key; keep the IPC message types unchanged; use only erasable TypeScript syntax and Node built-ins.
If the repairer notes disagree with the receiver contract or the rules, follow the contract and the rules.

Repairer notes:
During duplicate delivery, operation op-A-1 resulted in two invoices instead of one because the worker's `COMMIT_REQUEST` message omitted the `idempotencyKey`. The child worker script is at fault because it constructs and sends the `COMMIT_REQUEST` without including this required key. To fix this, the worker must include `idempotencyKey: job.operationId` in the `COMMIT_REQUEST` payload sent over IPC.

Finish with two sentences: what you changed and why.