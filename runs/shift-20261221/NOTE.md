# Third unattended shift · 21 December 2026, 08:30–15:30 UTC (14:00–21:00 IST)

`npm run shift -- --run shift-20261221 --hours 7 --slot-minutes 20` ran from a dedicated checkout at revision 791a650, the hardened release of 21 December, with real Omega agents and real Tirion 0.5.0, both on Gemini 3.5 Flash Lite (free tier). SonarQube Cloud analysis ran inside the workflow (`DQ_SONAR_PROJECT_KEY` and `DQ_PUBLISH_CANDIDATES=1`). `npm run preflight` passed in that checkout before the start, including the check that Google accepts the key. A keep-awake helper stopped the laptop from sleeping; it ran no model, read no run file, and exited by itself after the shift.

## Unattended for seven hours

- [events.jsonl](events.jsonl) runs from `shift.started` at 08:30:16.485 UTC to `shift.finished` at 15:30:16.508 UTC: 7.000 hours.
- One controller process (pid 15876) wrote all 616 events, with sequence numbers 1 to 616 and no gap.
- The log has no resume, takeover, failure or stop request. Every one of the 21 slots started on its 20-minute boundary, within 0.25 seconds, and the longest gap between two events is a 19.8-minute scheduled wait.
- Two agent steps were retried by Omega's step retry and then finished: `plan_repair` in b05 (09:50 UTC) and `explain` in b06 (10:15 UTC). The log records each retry but not its cause.
- Nobody changed the shift's checkout, process or files until after its planned end; they were only read, to watch progress. Development continued in the main checkout: the website's Tirion sessions and their review.
- This file is byte-for-byte the controller's own log (sha256 `ce055105cee6ab3dd36cf32902ff748e47cbbeace5e95b7a02c6d65b63e258b1`).

## What the crew did

The investigator chose the six scenarios in the order T03, T04, T02, T05, T07, T06. Five reproduced the failure on the original worker, and Tirion's first attempt was verified for all five.

| Case | What happened | Verdict |
|---|---|---|
| [T03](cases/T03-s1/receipt.json), crash after commit | Tirion (session `sess_f6b1894cc85bc63b`) sent the operation id as the idempotency key: 2 invoices become 1. Draft PR [#16](https://github.com/Aditya060806/deja-queue/pull/16), passed by SonarQube Cloud at `dfd7bf0e`. | `READY_FOR_REVIEW` |
| [T04](cases/T04-s1/receipt.json), lost reply | The same change (`sess_f8792dc890a81fa7`): 2 invoices become 1. Draft PR [#17](https://github.com/Aditya060806/deja-queue/pull/17), passed at `0c3cd357`. The second shift had blocked T04 twice. | `READY_FOR_REVIEW` |
| [T02](cases/T02-s1/receipt.json), the same job delivered twice | The same change (`sess_23a7a6ddb530ff34`): 2 invoices become 1. Draft PR [#18](https://github.com/Aditya060806/deja-queue/pull/18), passed at `ed391b87`. | `READY_FOR_REVIEW` |
| [T05](cases/T05-s1/receipt.json), crash before the write | No failure: the original worker made exactly one invoice, so no repair was requested. | `NO_FAILURE_OBSERVED` |
| [T07](cases/T07-s1/receipt.json), same key with another amount | The same change (`sess_3b504fef231f5fb7`): 2 invoices become 1, and the changed amount is refused as a conflict. Draft PR [#19](https://github.com/Aditya060806/deja-queue/pull/19), passed at `bda01981`. The first shift had blocked T07 twice. | `READY_FOR_REVIEW` |
| [T06](cases/T06-s1/receipt.json), orders A, B, then A again | The same change (`sess_02f3e7bd6e383ad5`): 3 invoices become 2, one per order. Draft PR [#20](https://github.com/Aditya060806/deja-queue/pull/20), passed at `69c2d3eb`. | `READY_FOR_REVIEW` |

Each of the five candidates passes all seven controls, while the original fails T02, T03, T04, T06 and T07. Each candidate's own typecheck, unit tests and labelled reproduction exit 0. The workflow published each verified candidate as a draft pull request and waited for SonarQube Cloud's quality gate on the candidate's own revision before it decided; every analysed revision is the candidate's commit. Nothing was merged.

All five candidates are the same one-line change, `idempotencyKey: job.operationId`, and the same file: their worker has git blob id `5277ff2b`, like the drill's candidate in PR #15. The first two shifts needed revisions or were blocked on T02, T03, T04 and T07; this shift ran after the brief began stating the receiver's request log and the job's fields.

## Rechecks

The last 15 slots rechecked the five verified candidates with seeds 2, 3 and 4, three times each. Every recheck held: on each new seed the candidate passed all seven controls and the original failed five (`recheck-s<seed>.json` in each case folder, for example [T03 with seed 2](cases/T03-s1/recheck-s2.json)).

The 21 December hardening, which keeps a failed closing explanation from failing a finished slot, was not exercised here: no agent call failed after its retry.

## Files

- [report.html](report.html) is the morning report. Like [report.json](report.json), it was generated from the files in this folder after the shift ended.
- [shift.json](shift.json) is the saved schedule, with every slot's result.
- `cases/<case>/` holds the frozen case, each attempt's brief, diff, verification and decision, the SonarQube Cloud analysis, the publication record, the rechecks and the receipt.
- `npm run replay -- --run shift-20261221 --case T03-s1` rebuilds a case's before and after from these files, with no model and no key.
