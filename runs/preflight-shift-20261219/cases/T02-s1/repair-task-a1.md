Edit only: src/worker/child-worker.ts
Do not run commands, character files, or edit tests, the receiver or the harness.
   - Case ID: T02-s1
   - Title: T02 duplicate delivery
   - Seed: 1
   - Facts:
   - Operation op-A-1 had 2 delivery(ies) with amounts 12500, 12500.
   - Delivery dlv-T02-1-1 (operation op-A-1, attempt 1, fault none) ended with outcome completed and invoiceCountAfter 1.
   - Delivery dlv-T02-2-1 (operation op-A-1, attempt 2, fault none) ended with outcome completed and invoiceCountAfter 2.
   - Delivery dlv-T02-1-1 (operation op-A-1, attempt 1, fault none) ended with outcome completed and invoiceCountAfter 1.
   - Delivery dlv-T02-2-1 (operation op-A-1, attempt 2, fault none) ended with outcome completed and invoiceCountAfter 2.
   - For operation op-A-1, the ledger ended with 2 invoice(s).
   - No fault was injected in this case.
   - Failing checks:
   - op-A-1: expected 1 invoice(s) at amount 12500, observed 2

this receiver contract: the worker sends `COMMIT_REQUEST { invoiceId, operationId, amount, idempotencyKey? }` over IPC; with a key, the receiver keeps the first invoice for that key atomically, answers `replayed` with the first invoiceId for the same operationId and amount, and answers `conflict` without creating an invoice for a different payload;

these rules: a retry of the same logical operation must not create a second invoice; a different operation must still get its own invoice; a first attempt that stopped before writing must still produce exactly one invoice; never suppress or skip retries and keep no local done state; never use the delivery id `job.id` as the key; keep the IPC message types unchanged; use only erasable TypeScript syntax and Node built-ins;

Repairer notes:
Operation op-A-1 resulted in duplicate deliveries and two invoices instead of the expected one because the child worker blindly sends a commit request upon receiving a job without checking for prior completion or deduplication. The child worker script handling IPC messages causes this issue by unconditionally triggering a `COMMIT_REQUEST` on every `RUN_JOB` message. To fix this, the worker must be modified to prevent duplicate commit requests for the same operation or job.

Finish with two sentences: what you changed and why.