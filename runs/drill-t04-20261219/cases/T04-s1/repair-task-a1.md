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
Operation op-A-1 failed because the first delivery attempt sent a commit request that was processed and added an invoice to the ledger, but its reply was lost, causing the worker to crash. When a second attempt was executed due to a retry, it successfully completed and added another invoice, resulting in a total of two invoices instead of the expected one. The child worker script causes this issue by blindly sending a commit request on every job run without checking if an invoice for the operation has already been committed or created. To fix this, the worker must ensure idempotency or check the existing ledger state before submitting duplicate commit requests.

Finish with two sentences: what you changed and why.