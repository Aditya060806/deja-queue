# T07 repaired, verified and passed by SonarQube Cloud inside the workflow · 20 December 2026, 09:07–09:10 UTC

`npm run investigate -- --run t07-live-20261220b --seed 1 --scenarios T07` ran from a dedicated checkout at 86e17ee, with real Omega agents and real Tirion (both Gemini 3.5 Flash Lite). Candidate analysis was switched on: `DQ_SONAR_PROJECT_KEY` was set, with `DQ_PUBLISH_CANDIDATES=1`.

T07 reuses an operation's idempotency key with a different amount. The receiver must refuse it as a conflict and keep the first invoice. Two runs had already been blocked on this case, and their attempts are kept:

- In [night-20261219](../night-20261219/NOTE.md), the repairer agent asked for a unique invoice id per attempt.
- In [t07-live-20261220](../t07-live-20261220/NOTE.md), it suggested the delivery id as the key.

86e17ee changed two things. The brief now states the receiver's request log: "none carried an idempotency key". The repairer now reads the rules as well as the contract.

What happened, from the files in this folder:

1. The investigator chose T07. The experiment reproduced the failure twice on the original worker: the second delivery of `op-A-1`, with amount 99999 instead of 12500, completed and became a second invoice.
2. The repairer wrote that the worker sends no idempotency key, "and its value must be `job.operationId`".
3. Tirion (session `sess_18f934eb43067192`, 22 seconds) added `idempotencyKey: job.operationId` to the commit request, and nothing else ([candidate-a1.diff](cases/T07-s1/candidate-a1.diff)).
4. The verifier replayed the frozen case. On the original worker, both deliveries completed and the ledger holds 2 invoices, at 12500 and 99999. On the candidate, the receiver created the first invoice and answered `conflict` to the second request. The second delivery ended as `conflict`, and the ledger holds 1 invoice, at 12500.
5. All seven controls pass on the candidate, while the original fails five. T06 shows that a second, legitimate order still gets its own invoice, and T05 that a crash before the write still ends with exactly one. The candidate's typecheck, unit tests and labelled reproduction exit 0, and no protected file changed.
6. The workflow's analysis step pushed the candidate to `candidate/t07-live-20261220b-T07-s1-a1` and opened draft pull request [#8](https://github.com/Aditya060806/deja-queue/pull/8) at 09:10:03. It then waited for SonarQube Cloud, which analysed exactly that revision (`84ee145f`) and passed it with no issue. The verdict became `READY_FOR_REVIEW` at 09:10:35 UTC. This was the first time the analysis happened inside the autonomous run, not after it.
7. The case has one receipt ([receipt.json](cases/T07-s1/receipt.json)). Nothing was merged; a person decides.

`npm run replay -- --run t07-live-20261220b --case T07-s1` shows the original's two invoices and the candidate's conflict without a model. [report.html](report.html) is the run's morning report, and [events.jsonl](events.jsonl) is its log: one controller, 41 events.
