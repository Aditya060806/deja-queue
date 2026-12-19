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
Operation op-A-1 resulted in duplicate deliveries, causing two invoices to be recorded in the ledger instead of the expected one. The child worker script causes this failure because it unconditionally sends a `COMMIT_REQUEST` to the parent ledger upon receiving a job, without verifying whether permission or an acknowledgement has been granted for that specific delivery attempt. The worker logic must change to require an explicit permission acknowledgement or gating mechanism before executing and committing work to the ledger.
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