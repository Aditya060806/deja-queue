# T03 and T04 again, after the job-fields fix · 20 December 2026, 11:54–12:06 UTC

In the second seven-hour shift, `shift-20261220` (revision 4892219), the repairer agent named `job.idempotencyKey` for T03 and T04. The job has no such field. Tirion used it in all four attempts, every request reached the receiver without a key, and the verifier blocked all four candidates.

Commit 5f7969c adds one line to the brief that Tirion and the repairer read: the job's fields, `{ id, operationId, amount, attempt }`, what each one means, and that the job has no other field. The repairer is also told to name only fields the job has. This run checks that fix on the same two scenarios, with real Omega agents and real Tirion 0.5.0, both on Gemini 3.5 Flash Lite (free tier), from a dedicated checkout at 5f7969c, while the second shift kept running untouched in its own checkout. SonarQube Cloud analysis ran inside the workflow (`DQ_SONAR_PROJECT_KEY` and `DQ_PUBLISH_CANDIDATES=1`).

## What happened

| Batch | Case | What happened | Verdict |
|---|---|---|---|
| b01, 11:54:54–11:59:14 UTC | [T03](cases/T03-s1/receipt.json), crash after commit | The repairer wrote that the worker "must pass the job's `operationId` as the `idempotencyKey`". Tirion (session `sess_8defc711a752f398`, 5 requests, 35 s) added that one line. The frozen case gives 2 invoices on the original and 1 on the candidate. The workflow opened draft PR [#13](https://github.com/Aditya060806/deja-queue/pull/13), and SonarQube Cloud passed it at the candidate's own revision `4c6a984b`. | `READY_FOR_REVIEW` |
| b02, 12:01:43–12:06:00 UTC | [T04](cases/T04-s1/receipt.json), lost reply | Tirion (`sess_60f98d49704c8659`, 4 requests, 27 s) made the same change: 2 invoices become 1. Draft PR [#14](https://github.com/Aditya060806/deja-queue/pull/14) passed SonarQube Cloud at `86bdc7e3`. | `READY_FOR_REVIEW` |

Both candidates pass all seven controls, while the original fails T02, T03, T04, T06 and T07. Each candidate's own typecheck, unit tests and labelled reproduction exit 0, and neither changed a protected file. Both repairs were accepted at the first attempt. The two diffs are identical (sha256 `a03b9ae0d587…`), and the same as the diff of the [drill on the release code](../drill-t03-20261220/NOTE.md).

The console of each batch printed its steps as they ran, for example `11:55:37 b01 verify started`, from the progress lines added in cd0569e.

## Files

- [events.jsonl](events.jsonl) has 82 events from two controller processes, one for each `investigate` command. It is byte-for-byte the controllers' own log (sha256 `b227f496c414194c98ec2ceaf9f5fce17a6fe5f5178c48ba60345cd2960d1535`).
- `cases/<case>/` holds the frozen case, the brief given to Tirion (`repair-task-a1.md`, with the new `Job fields:` line), the diff, the verification, the SonarQube Cloud analysis, the publication record and the receipt.
- [report.html](report.html) is the morning report for this run.
- `npm run replay -- --run t03-t04-live-20261220 --case T03-s1` (or `T04-s1`) rebuilds the before and after from these files, with no model and no key. On 20 December both printed "the original reproduces the failure and the saved patch repairs it."
