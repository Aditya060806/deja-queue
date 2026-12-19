# First unattended night shift · 19 December 2026, 11:46–18:46 UTC (17:16–00:16 IST)

`npm run shift -- --run night-20261219 --hours 7 --slot-minutes 20` ran from a dedicated checkout at revision bc9dd2f, with real Omega agents and real Tirion 0.5.0, both on Gemini 3.5 Flash Lite (free tier). A keep-awake helper stopped the laptop from sleeping; it ran no model and read no run file.

## Unattended for seven hours

- [events.jsonl](events.jsonl) runs from `shift.started` at 11:46:18.990 UTC to `shift.finished` at 18:46:19.006 UTC: 7.000 hours.
- One controller process (pid 31624) wrote all 596 events, with sequence numbers 1 to 596 and no gap.
- The log has no resume, takeover, stop request or failure. Every one of the 21 slots started on its 20-minute boundary, and the longest gap between two events is a 20-minute scheduled wait.
- Nobody changed the shift's checkout, process or files until after its planned end; they were only read, to watch progress. Development continued during the night in a separate checkout of the same repository.
- This file is byte-for-byte the controller's own log (sha256 `d0a4dbb197d573891a8ba822b46381f280a5a0f1966e482e2a1d1e6f77d47e03`). None of its notes needed a path replaced.

## What the crew did

The investigator chose the six scenarios in the order T03, T04, T07, T02, T05, T06, and every choice was accepted. Five reproduced the failure twice on the original worker.

| Case | What happened | Verdict |
|---|---|---|
| [T03](cases/T03-s1/receipt.json), crash after commit | Tirion's first change (session `sess_6f4174a54fd3182e`, 26 s) sends the operation id as the idempotency key. The frozen case gives 2 invoices on the original and 1 on the candidate. | `READY_FOR_REVIEW` |
| [T04](cases/T04-s1/receipt.json), lost reply | The first change (`sess_03b00e31fc0e9370`) sent the key only on retries, so the retry still created a second invoice; the verifier blocked it. The one revision (`sess_e27cf3da543fb5f2`) sends the key on every delivery: 2 invoices become 1. | `READY_FOR_REVIEW` |
| [T07](cases/T07-s1/receipt.json), same key with another amount | The repairer agent misread the case and told Tirion to make the invoice id unique per attempt. Tirion did that in both attempts (`sess_8e2b221d61188df3`, `sess_cfd95c0d1e60198c`) and sent no key. Both candidates failed five controls and their own suite. | `BLOCKED` |
| [T02](cases/T02-s1/receipt.json), the same job delivered twice | The first change (`sess_8a977249e872fb40`) added a module-level `committed` flag, a local done state the brief forbids, and sent no key. It failed the same five controls as the original and was blocked. The revision (`sess_bf88ddc9ad2993f0`) sends the operation id as the key: 2 invoices become 1. | `READY_FOR_REVIEW` |
| [T05](cases/T05-s1/receipt.json), crash before the write | No failure: the original worker made exactly one invoice, so no repair was requested. | `NO_FAILURE_OBSERVED` |
| [T06](cases/T06-s1/receipt.json), orders A, B, then A again | The first change (`sess_77d361d181d358da`, 20 s) keys by operation id: 3 invoices on the original, 2 on the candidate, one per order. | `READY_FOR_REVIEW` |

Each of the four verified candidates passes all seven controls, while the original fails T02, T03, T04, T06 and T07. Each candidate's own typecheck, unit tests and labelled reproduction exit 0, and none changed a protected file.

The last 15 slots rechecked the four candidates with seeds 2 to 5: T02, T03 and T04 four times each, T06 three times. Every recheck held. All seven controls passed on the candidate, and the original failed five.

T07 led to a clearer repair brief, committed while the shift ran (cedbb0f): Tirion is now told to follow the receiver contract and rules over the repairer's notes. No live run has tested it yet.

## SonarQube Cloud, after the shift

The shift started before the SonarQube Cloud project existed, so its four verified candidates ended the night as `AWAITING_ANALYSIS`.

After the planned end, `npm run analyze -- --run night-20261219 --root <the shift's checkout>` published them as draft pull requests [#4](https://github.com/Aditya060806/deja-queue/pull/4) (T02), [#5](https://github.com/Aditya060806/deja-queue/pull/5) (T03), [#6](https://github.com/Aditya060806/deja-queue/pull/6) (T04) and [#7](https://github.com/Aditya060806/deja-queue/pull/7) (T06), between 21:57 and 22:01 UTC. SonarQube Cloud analysed each pull request at the candidate's own revision (`4d693848`, `40cf609e`, `7f2b8e9f`, `5fb688a2`). Every quality gate passed with no open issue, so each verdict moved to `READY_FOR_REVIEW`; see `analysis-a*.json` and `publish-a*.json` in each case folder.

The analysis added decision files to the case folders and no event to the run log. Nothing was merged.

## Files

- [report.html](report.html) is the morning report. Like [report.json](report.json), it was generated from the files in this folder after the analysis.
- [shift.json](shift.json) is the saved schedule, with every slot's result.
- `cases/<case>/` holds the frozen case, each attempt's brief, diff, verification and decision, the rechecks and the receipt.
- `npm run replay -- --run night-20261219 --case T03-s1` rebuilds a case's before and after from these files, with no model and no key.
