# Preflight shift · 19 December 2026, 11:13–11:43 UTC

The short rehearsal the test plan asks for before an unattended run: `npm run shift -- --run preflight-shift-20261219 --hours 0.5 --slot-minutes 5 --scenarios T02,T05`, from a dedicated checkout at revision 19e64c1, with real Omega agents and real Tirion (both Gemini 3.5 Flash Lite). It is not the six-hour run.

- Slot 1 investigated T02 (the same order delivered twice). The original worker produced 2 invoices in both runs. Tirion (session `sess_d3d723a23ac1e18f`, about 71 seconds) added the logical operation id as the idempotency key. The verifier replayed the frozen case: 2 invoices on the original, 1 on the candidate; all seven controls pass on the candidate and the candidate's suite exits 0. Verdict `AWAITING_ANALYSIS`.
- Slot 2 investigated T05 (a crash before the write). No failure was observed, so no repair was requested.
- Slots 3 to 5 rechecked the T02 candidate with seeds 2, 3 and 4: every control passed on the candidate each time (`HELD`), while the original failed five of seven.
- All 5 slots succeeded; the shift logged 5 scheduled waits and ended at its planned time.
- Update, 19 December, 16:14 UTC: `npm run analyze -- --run preflight-shift-20261219` published the T02 candidate as draft pull request [#3](https://github.com/Aditya060806/deja-queue/pull/3). SonarQube Cloud analysed the exact revision `b619aa52` and its quality gate passed ([analysis-a1.json](cases/T02-s1/analysis-a1.json)), so the verdict is now `READY_FOR_REVIEW`. Nothing was merged.

[report.html](report.html) is the generated morning report for this run, and [events.jsonl](events.jsonl) its log.
