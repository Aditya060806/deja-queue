# First verified Tirion repair · T03 · 19 December 2026, 09:35–09:39 UTC

A real run of `npm run investigate -- --run t03-live-20261219b --seed 1 --scenarios T03` on revision ee9d6e5, with real Omega agents (Gemini 3.5 Flash Lite) and real Tirion 0.5.0 (Gemini 3.5 Flash Lite). Candidate checkouts were in an ASCII folder outside the project (`DQ_CANDIDATE_ROOT`), after the [first attempt](../t03-live-20261219/NOTE.md) failed because Tirion could not read a checkout under a non-ASCII path.

What happened, from the files in this folder:

1. The investigator chose T03. The experiment reproduced the failure twice on the original worker: order `op-A-1` ended with 2 invoices after the worker stopped between the receiver's commit and its acknowledgement, and the job was delivered again.
2. The repairer turned the recorded facts into a brief, and Tirion edited only `src/worker/child-worker.ts` in an isolated checkout (session `sess_071b3073ef49d8e6`, 21 model requests, about 67 seconds). The change sends the logical operation id as the receiver's idempotency key: [candidate-a1.diff](cases/T03-s1/candidate-a1.diff).
3. The verifier replayed the frozen case: 2 invoices on the original worker, 1 on the candidate. It ran all seven controls with a new seed on both workers. The original fails T02, T03, T04, T06 and T07; the candidate passes all seven, including T05 (a crash before the write still produces exactly one invoice) and T06 (a second legitimate order still gets its own invoice). The candidate's typecheck, unit tests and labelled reproduction exited 0, and no protected file changed.
4. The verdict is `AWAITING_ANALYSIS`: the SonarQube Cloud project is not connected yet, so the candidate is not ready for review. Human approval is required before any merge.
5. Update, 19 December, 16:11 UTC. Once the SonarQube Cloud project was connected, `npm run analyze -- --run t03-live-20261219b` pushed the candidate to `candidate/t03-live-20261219b-T03-s1-a1` and opened draft pull request [#1](https://github.com/Aditya060806/deja-queue/pull/1). SonarQube Cloud analysed that exact revision, `597314c8`, and its quality gate passed with no new issue ([analysis](https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue&pullRequest=1), [analysis-a1.json](cases/T03-s1/analysis-a1.json)). The verdict is now `READY_FOR_REVIEW`. Nothing was merged; a person decides.

The receipt with every count is [cases/T03-s1/receipt.json](cases/T03-s1/receipt.json), and [events.jsonl](events.jsonl) is the run's own chronological log.
