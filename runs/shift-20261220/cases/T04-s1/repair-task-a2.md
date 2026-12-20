Edit only: src/worker/child-worker.ts
Do not run commands, create files, or edit tests, the receiver or the harness.
   - Case ID: T04-s1
   - Title: T04 lost reply
   - Seed: 1
   - Facts:
   - Operation op-A-1 had 2 delivery(ies) with amounts 12500, 12500.
   - Delivery dlv-T04-1-1 (operation op-A-1, attempt 1, fault lost_reply) ended with outcome crashed_lost_reply and invoiceCountAfter 1 in both runs.
   - Delivery dlv-T04-2-1 (operation op-A-1, attempt 2, fault none) ended with outcome completed and invoiceCountAfter 2 in both runs.
   - For operation op-A-1, the ledger ended with 2 invoice(s).
   - The receiver got 2 requests for operation op-A-1 (amounts 12500, 12500), and none carried an idempotency key, so it could not recognise the repeat.
   - Trigger lost_reply for delivery dlv-T04-1-1 was confirmed in 2 of 2 runs.
   - Failing checks:
   - op-A-1: expected 1 invoice(s) at amount 12500, observed 2

Receiver contract: The worker sends `COMMIT_REQUEST { invoiceId, operationId, amount, idempotencyKey? }` over IPC; with a key, the receiver keeps the first invoice for that key atomically, answers `replayed` with the first invoiceId for the same operationId and amount, and answers `conflict` without creating an invoice for a different payload.
Rules: A retry of the same logical operation must not create a second invoice; a different operation must still get its own invoice; a first attempt that stopped before writing must still produce exactly one invoice; never suppress or skip retries and keep no local done state; never use the delivery id `job.id` as the key; keep the IPC message types unchanged; use only erasable TypeScript syntax and Node built-ins.
If the repairer notes disagree with the receiver contract or the rules, follow the contract and the rules.

Repairer notes:
The worker failed because retried deliveries for operation `op-A-1` omitted the `idempotencyKey` field in the `COMMIT_REQUEST` IPC message, causing the receiver to create a second invoice instead of replaying the first. Specifically, the worker constructed the IPC payload using only `invoiceId`, `operationId`, and `amount`, failing to include an idempotency key. The child worker script must be changed to include the `idempotencyKey` property set to `job.idempotencyKey` in the `COMMIT_REQUEST` message.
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