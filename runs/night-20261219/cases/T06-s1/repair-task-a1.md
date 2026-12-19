Edit only: src/worker/child-worker.ts
Do not run commands, character files, or edit tests, the receiver or the harness.
   - Case ID: T06-s1
   - Title: T06 distinct orders
   - Seed: 1
   - Facts:
   - Operation op-A-1 had 2 delivery(ies) with amounts 12500, 12500.
   - Operation op-B-1 had 1 delivery(ies) with amounts 12500.
   - Delivery dlv-T06-1-1 (operation op-A-1, attempt 1, fault none) ended with outcome completed and invoiceCountAfter 1.
   - Delivery dlv-T06-2-1 (operation op-B-1, attempt 1, fault none) ended with outcome completed and invoiceCountAfter 2.
   - Delivery dlv-T06-3-1 (operation op-A-1, attempt 2, fault none) ended with outcome completed and invoiceCountAfter 3.
   - Delivery dlv-T06-1-1 (operation op-A-1, attempt 1, fault none) ended with outcome completed and invoiceCountAfter 1.
   - Delivery dlv-T06-2-1 (operation op-B-1, attempt 1, fault none) ended with outcome completed and invoiceCountAfter 2.
   - Delivery dlv-T06-3-1 (operation op-A-1, attempt 2, fault none) ended with outcome completed and invoiceCountAfter 3.
   - For operation op-A-1, the ledger ended with 2 invoice(s).
   - For operation op-B-1, the ledger ended with 1 invoice(s).
   - No fault was injected in this case.
   - Failing checks:
   - op-A-1: expected 1 invoice(s) at amount 12500, observed 2

this receiver contract: the worker sends `COMMIT_REQUEST { invoiceId, operationId, amount, idempotencyKey? }` over IPC; with a key, the receiver keeps the first invoice for that key atomically, answers `replayed` with the first invoiceId for the same operationId and amount, and answers `conflict` without creating an invoice for a different payload;

these rules: a retry of the same logical operation must not create a second invoice; a different operation must still get its own invoice; a first attempt that stopped before writing must still produce exactly one invoice; never suppress or skip retries and keep no local done state; never use the delivery id `job.id` as the key; keep the IPC message types unchanged; use only erasable TypeScript syntax and Node built-ins;

Repairer notes:
Operation op-A-1 incorrectly ended with 2 invoices instead of the expected 1, because the worker generated duplicate invoice IDs using the job ID for repeated deliveries of the same operation. Specifically, the worker script constructs the invoice identifier as `inv_${job.id}` during IPC handling. Since operation op-A-1 executed twice, this static naming scheme caused the ledger to record multiple invoices for the same operation. The worker logic must change to generate distinct invoice identifiers for separate delivery attempts instead of relying solely on the job ID.

Finish with two sentences: what you changed and why.