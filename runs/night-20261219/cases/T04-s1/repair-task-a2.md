Edit only: src/worker/child-worker.ts
Do not run commands, character files, or edit tests, the receiver or the harness.
   - Case ID: T04-s1
   - Title: T04 lost reply
   - Seed: 1
   - Facts:
   - Operation op-A-1 had 2 delivery(ies) with amounts 12500, 12500.
   - Delivery dlv-T04-1-1 (operation op-A-1, attempt 1, fault lost_reply) ended with outcome crashed_lost_reply and invoiceCountAfter 1.
   - Delivery dlv-T04-2-1 (operation op-A-1, attempt 2, fault none) ended with outcome completed and invoiceCountAfter 2.
   - Delivery dlv-T04-1-1 (operation op-A-1, attempt 1, fault lost_reply) ended with outcome crashed_lost_reply and invoiceCountAfter 1.
   - Delivery dlv-T04-2-1 (operation op-A-1, attempt 2, fault none) ended with outcome completed and invoiceCountAfter 2.
   - For operation op-A-1, the ledger ended with 2 invoice(s).
   - Trigger lost_reply for delivery dlv-T04-1-1 was confirmed in 2 of 2 runs.
   - Failing checks:
   - op-A-1: expected 1 invoice(s) at amount 12500, observed 2

this receiver contract: the worker sends `COMMIT_REQUEST { invoiceId, operationId, amount, idempotencyKey? }` over IPC; with a key, the receiver keeps the first invoice for that key atomically, answers `replayed` with the first invoiceId for the same operationId and amount, and answers `conflict` without creating an invoice for a different payload;

these rules: a retry of the same logical operation must not create a second invoice; a different operation must still get its own invoice; a first attempt that stopped before writing must still produce exactly one invoice; never suppress or skip retries and keep no local done state; never use the delivery id `job.id` as the key; keep the IPC message types unchanged; use only erasable TypeScript syntax and Node built-ins;

Repairer notes:
During operation op-A-1, delivery dlv-T04-1-1 crashed with a lost reply after successfully sending a commit request, which caused an invoice to be created despite the crash. The subsequent retry (dlv-T04-2-1) ran successfully and created a second invoice, resulting in 2 total invoices in the ledger instead of the expected 1. This failure is caused by the child worker script unconditionally sending a `COMMIT_REQUEST` for every run job without checking for idempotency or prior execution state. The worker must be changed to prevent duplicate commit requests or invoice creations when a job is retried after a lost reply.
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
   - suite reproduce exited with code 1

Finish with two sentences: what you changed and why.