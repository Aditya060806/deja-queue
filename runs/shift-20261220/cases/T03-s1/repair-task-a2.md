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
If the repairer notes disagree with the receiver contract or the rules, follow the contract and the rules.

Repairer notes:
Operation op-A-1 failed because the worker sent two COMMIT_REQUEST messages without an idempotency key, causing the receiver to create two invoices instead of recognizing the second attempt as a replay. The child worker script causes this issue by omitting the `idempotencyKey` property from the `COMMIT_REQUEST` IPC message payload. The worker must be changed to include `idempotencyKey: job.idempotencyKey` in the `COMMIT_REQUEST` message sent to the parent ledger.
Your previous attempt failed verification:
   - regression on candidate failed
   - control T02 failed
   - control T03 failed
   - control T04 failed
   - control T06 failed
   - control T07 failed
   - test suite exited with code 1
   - T02: op-A-2: expected 1 invoice(s) at amount 12500, observed 2
   - T03: op-A-2: expected 1 invoice(s) at amount 12500, observed 2
   - T04: op-A-2: expected 1 invoice(s) at amount 12500, observed 2
   - T06: op-A-2: expected 1 invoice(s) at amount 12500, observed 2
   - T07: Delivery dlv-T07-2-2: expected conflict outcome, observed completed
   - T07: op-A-2: unexpected invoice observed at amount 99999 (count 1)
   - regression: op-A-1: expected 1 invoice(s) at amount 12500, observed 2
   - regression: The receiver got 2 requests for operation op-A-1 (amounts 12500, 12500), and none carried an idempotency key, so it could not recognise the repeat.
   - suite reproduce exited with code 1

Finish with two sentences: what you changed and why.