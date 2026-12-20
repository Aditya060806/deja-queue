# T07 again, with the clearer brief · 20 December 2026, 08:05–08:11 UTC

`npm run investigate -- --run t07-live-20261220 --seed 1 --scenarios T07` ran from a dedicated checkout at ed9bc9e, with real Omega agents and real Tirion (both Gemini 3.5 Flash Lite). That revision includes the clearer repair brief from cedbb0f and the SonarQube Cloud fixes. Candidate analysis was switched on, so a verified candidate would have become a draft pull request; none was verified, so nothing was published.

In the [first night shift](../night-20261219/NOTE.md), the repairer agent misread T07 and asked for a unique invoice id per attempt. This run asks whether the clearer brief fixes that. It does not, yet.

What happened, from the files in this folder:

1. The investigator chose T07. The experiment reproduced the failure twice on the original worker: the second delivery of `op-A-1`, with amount 99999 instead of 12500, became a second invoice instead of a conflict.
2. The repairer named the right mechanism this time: the worker sends no idempotency key. But it suggested using "`job.id` or the appropriate key", and `job.id` is the delivery id, which changes with every delivery.
3. Tirion (session `sess_698f5ecc4bba23b2`) followed that suggestion and added `idempotencyKey: job.id` ([candidate-a1.diff](cases/T07-s1/candidate-a1.diff)). The brief's rules forbid using `job.id` as the key and say to follow the rules when the notes disagree.
4. The verifier replayed the frozen case. Each delivery now carried its own key, so the receiver saw no repeat: still 2 invoices and no conflict. Five controls (T02, T03, T04, T06, T07) and the candidate's own suite failed, and the verifier blocked the case and allowed one revision.
5. The revision brief listed the failed checks but not their cause. Tirion (`sess_bc79685714c3d57e`) made the same change again, and the verifier blocked it. With two attempts used, the case stops: `BLOCKED` ([receipt.json](cases/T07-s1/receipt.json)).

What it shows:

- The verifier caught a plausible-looking fix that sends an idempotency key: the key was wrong. Like the first night's attempts, these blocked attempts are kept.
- The repairer reads the receiver contract but not the rules, so nothing stopped it from suggesting the delivery id.
- The verifier saw the cause, because the receiver's request log shows a different key on each delivery of one operation. It did not pass that on to Tirion.

[report.html](report.html) is the morning report for this run, and [events.jsonl](events.jsonl) is its log: one controller, 50 events.
