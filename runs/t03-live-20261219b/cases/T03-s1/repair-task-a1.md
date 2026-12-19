Edit only: src/worker/child-worker.ts
Do not run commands, character files, or edit tests, the receiver or the harness.
   - Case ID: T03-s1
   - Title: T03 crash after commit
   - Seed: 1
   - Facts:
   - Operation op-A-1 had 2 delivery(ies) with amounts 12500, 12500.
   - Delivery dlv-T03-1-1 (operation op-A-1, attempt 1, fault post_commit) ended with outcome crashed_post_commit and invoiceCountAfter 1.
   - Delivery dlv-T03-2-1 (operation op-A-1, attempt 2, fault none) ended with outcome completed and invoiceCountAfter 2.
   - Delivery dlv-T03-1-1 (operation op-A-1, attempt 1, fault post_commit) ended with outcome crashed_post_commit and invoiceCountAfter 1.
   - Delivery dlv-T03-2-1 (operation op-A-1, attempt 2, fault none) ended with outcome completed and invoiceCountAfter 2.
   - For operation op-A-1, the ledger ended with 2 invoice(s).
   - Trigger post_commit for delivery dlv-T03-1-1 was confirmed in 2 of 2 runs.
   - Failing checks:
   - op-A-1: expected 1 invoice(s) at amount 12500, observed 2

this receiver contract: the worker sends `COMMIT_REQUEST { invoiceId, operationId, amount, idempotencyKey? }` over IPC; with a key, the receiver keeps the first invoice for that key atomically, answers `replayed` with the first invoiceId for the same operationId and amount, and answers `conflict` without creating an invoice for a different payload;

these rules: a retry of the same logical operation must not create a second invoice; a different operation must still get its own invoice; a first attempt that stopped before writing must still produce exactly one invoice; never suppress or skip retries and keep no local done state; never use the delivery id `job.id` as the key; keep the IPC message types unchanged; use only erasable TypeScript syntax and Node built-ins;

Repairer notes:
Operation op-A-1 failed because the first delivery crashed post-commit after a commit request was sent, leading to a second attempt that created a duplicate invoice. The worker source script blindly sends a `COMMIT_REQUEST` for every job run without checking if an invoice has already been committed or generated for that operation. To fix this, the worker must be changed to prevent duplicate commit requests when recovering from a post-commit crash.

Finish with two sentences: what you changed and why.