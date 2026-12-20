# Second unattended shift · 20 December 2026, 09:23–16:23 UTC (14:53–21:53 IST)

`npm run shift -- --run shift-20261220 --hours 7 --slot-minutes 20` ran from a dedicated checkout at revision 4892219, the release code of that morning, with real Omega agents and real Tirion 0.5.0, both on Gemini 3.5 Flash Lite (free tier). Unlike the [first shift](../night-20261219/NOTE.md), SonarQube Cloud analysis ran inside the workflow (`DQ_SONAR_PROJECT_KEY` and `DQ_PUBLISH_CANDIDATES=1`). A keep-awake helper stopped the laptop from sleeping; it ran no model, read no run file, and exited by itself after the shift.

## Unattended for seven hours

- [events.jsonl](events.jsonl) runs from `shift.started` at 09:23:23.033 UTC to `shift.finished` at 16:23:23.058 UTC: 7.000 hours.
- One controller process (pid 22352) wrote all 524 events, with sequence numbers 1 to 524 and no gap.
- The log has no resume, takeover or stop request. Every one of the 21 slots started on its 20-minute boundary, within 0.4 seconds, and the longest gap between two events is a 19.9-minute scheduled wait.
- Nobody changed the shift's checkout, process or files until after its planned end; they were only read, to watch progress. Development continued in the main checkout and in other checkouts of the same repository: Tirion development sessions, and the live check [t03-t04-live-20261220](../t03-t04-live-20261220/NOTE.md) from 11:54 to 12:06 UTC.
- This file is byte-for-byte the controller's own log (sha256 `aa835f36cf9539b88f7575ace3912b9945801e067899308791372f0360be8b76`).

## What the crew did

The investigator chose the six scenarios in the order T03, T04, T07, T02, T05, T06. Five reproduced the failure on the original worker.

| Case | What happened | Verdict |
|---|---|---|
| [T03](cases/T03-s1/receipt.json), crash after commit | The repairer agent wrote that the key must be `job.idempotencyKey`, a field the job does not have. Tirion sent it in both attempts (sessions `sess_8fbc390552fadfe4` and `sess_2794f3bca082cf48`), so every request still reached the receiver without a key: 2 invoices on the candidate, as on the original. Five controls and the candidate's own suite failed, and the verifier blocked both attempts. | `BLOCKED` |
| [T04](cases/T04-s1/receipt.json), lost reply | The same misreading and the same field in both attempts (`sess_3f24d349d66ec1fa`, `sess_a56e4bab990fb47b`). Both blocked. | `BLOCKED` |
| [T07](cases/T07-s1/receipt.json), same key with another amount | Tirion's first change (`sess_33dc29dc437179ec`) sends the operation id as the key: 2 invoices become 1, and the changed amount is refused as a conflict. The workflow opened draft PR [#10](https://github.com/Aditya060806/deja-queue/pull/10), and SonarQube Cloud passed it at `50863b0c`. The first shift had blocked T07 twice. | `READY_FOR_REVIEW` |
| [T02](cases/T02-s1/receipt.json), the same job delivered twice | The first change (`sess_4272f661d5a0b380`): 2 invoices become 1. Draft PR [#11](https://github.com/Aditya060806/deja-queue/pull/11), passed at `61f15ebc`. | `READY_FOR_REVIEW` |
| [T05](cases/T05-s1/receipt.json), crash before the write | No failure: the original worker made exactly one invoice, so no repair was requested. | `NO_FAILURE_OBSERVED` |
| [T06](cases/T06-s1/receipt.json), orders A, B, then A again | The first change (`sess_011ef08fc1c1a794`): 3 invoices become 2, one per order. Draft PR [#12](https://github.com/Aditya060806/deja-queue/pull/12), passed at `be86e7ee`. | `READY_FOR_REVIEW` |

Each of the three verified candidates passes all seven controls, while the original fails T02, T03, T04, T06 and T07. Each candidate's own typecheck, unit tests and labelled reproduction exit 0. The workflow published each verified candidate as a draft pull request and waited for SonarQube Cloud's quality gate on the candidate's own revision before it decided, so all three became ready for review during the shift. The blocked candidates were never published. Nothing was merged.

The blocked T03 and T04 led to a fix while the shift ran: the brief now lists the job's fields (5f7969c). [t03-t04-live-20261220](../t03-t04-live-20261220/NOTE.md) ran both scenarios again with it, and Tirion's first attempt was verified for each.

## Rechecks, and the key Google stopped accepting

The last 15 slots rechecked the three verified candidates with seeds 2 to 6, five times each. Every recheck held: on each new seed the candidate passed all seven controls and the original failed five (`recheck-s<seed>.json` in each case folder, for example [T07 with seed 2](cases/T07-s1/recheck-s2.json)).

The first six recheck slots, 11:23 to 13:03 UTC, succeeded. From the slot at 13:23 UTC, Google refused the project's Gemini API key: the batch checkpoints record "Google refused the key (401)". A direct request to Google at about 15:35 UTC gave the reason, `401 UNAUTHENTICATED`: "The bound service account is deleted or disabled." Each later recheck still ran its re-verification and saved its result. Its last step, `explain`, asks an Omega agent to summarise the recheck, and that call failed, so the batch failed, the slot was logged as failed with the note "recheck unknown", and the shift went on to the next slot, as it is built to. This happened in the nine slots from 13:23 to 16:03 UTC: eight were refused with 401, and one, at 15:23, failed with a network error ("fetch failed"). The log has nine failed steps, nine failed workflows and nine failed batches, all from these slots, and no other failure.

The refusal came from Google's side. A search of every branch of the repository and of `runs/` found no copy of the key. A Tirion session started after 13:23 UTC was refused in the same way, so live runs wait for a new key.

## Files

- [report.html](report.html) is the morning report. Like [report.json](report.json), it was generated from the files in this folder after the shift ended. It lists every repair attempt, including the four rejected ones, each case's pull request, each slot and each recheck.
- [shift.json](shift.json) is the saved schedule, with every slot's result.
- `cases/<case>/` holds the frozen case, each attempt's brief, diff, verification and decision, the SonarQube Cloud analysis, the publication record, the rechecks and the receipt.
- `npm run replay -- --run shift-20261220 --case T07-s1` rebuilds a case's before and after from these files, with no model and no key. On 20 December it printed "the saved patch repairs it" for T07, and "the saved patch does not repair it" for the blocked T03.
