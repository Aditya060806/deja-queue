Edit only: src/worker/child-worker.ts
Do not run commands, character files, or edit tests, the receiver or the harness.
   - Case ID: T07-s1
   - Title: T07 key reuse
   - Seed: 1
   - Facts:
   - Operation op-A-1 had 2 delivery(ies) with amounts 12500, 99999.
   - Delivery dlv-T07-1-1 (operation op-A-1, attempt 1, fault none) ended with outcome completed and invoiceCountAfter 1.
   - Delivery dlv-T07-2-1 (operation op-A-1, attempt 2, fault none) ended with outcome completed and invoiceCountAfter 2.
   - Delivery dlv-T07-1-1 (operation op-A-1, attempt 1, fault none) ended with outcome completed and invoiceCountAfter 1.
   - Delivery dlv-T07-2-1 (operation op-A-1, attempt 2, fault none) ended with outcome completed and invoiceCountAfter 2.
   - For operation op-A-1, the ledger ended with 2 invoice(s).
   - No fault was injected in this case.
   - Failing checks:
   - Delivery dlv-T07-2-1: expected conflict outcome, observed completed
   - op-A-1: unexpected invoice observed at amount 99999 (count 1)

this receiver contract: the worker sends `COMMIT_REQUEST { invoiceId, operationId, amount, idempotencyKey? }` over IPC; with a key, the receiver keeps the first invoice for that key atomically, answers `replayed` with the first invoiceId for the same operationId and amount, and answers `conflict` without creating an invoice for a different payload;

these rules: a retry of the same logical operation must not create a second invoice; a different operation must still get its own invoice; a first attempt that stopped before writing must still produce exactly one invoice; never suppress or skip retries and keep no local done state; never use the delivery id `job.id` as the key; keep the IPC message types unchanged; use only erasable TypeScript syntax and Node built-ins;

Repairer notes:
During operation op-A-1, two separate delivery attempts reused the exact same invoice identifier string `inv_${job.id}` because the generated invoice ID depends solely on the job ID rather than incorporating the attempt or delivery identifier. As a result, the second delivery attempt was incorrectly processed as a duplicate completion instead of triggering a conflict. The child worker script causes this failure by deriving the invoice ID exclusively from `job.id` when sending commit requests. The worker must be changed to incorporate the attempt or delivery identifier into the invoice ID generation so that unique keys are used across different attempts.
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
   - regression: Delivery dlv-T07-2-1: expected conflict outcome, observed completed
   - regression: op-A-1: unexpected invoice observed at amount 99999 (count 1)
   - suite reproduce exited with code 1

Finish with two sentences: what you changed and why.