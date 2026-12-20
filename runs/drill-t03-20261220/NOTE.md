# Recovery drill on the release code · T03 · 20 December 2026, 09:15–09:19 UTC

A real, uncut pull-the-plug drill on revision 54decaf, run from a dedicated checkout with real Omega agents and real Tirion (both Gemini 3.5 Flash Lite), with candidate analysis on. The supervisor's drill script ran it. [drill.log](drill.log) is that script's transcript. Its times are IST, and its pid is the `npm` wrapper's; the controller's own pid is in the run log.

1. `npm run investigate -- --run drill-t03-20261220 --seed 1 --scenarios T03` started the controller, pid 17044 in [events.jsonl](events.jsonl). The investigator chose T03, and the experiment reproduced 2 invoices for one order twice. Tirion (session `sess_76b51df7106bacda`) proposed candidate `996bb198` with diff sha256 `a03b9ae0…8522`.
2. The `verify` step started at 09:15:55 UTC (event 18). Three seconds later, the drill killed the controller's whole process tree with `taskkill /T /F`. At that moment the saved checkpoint was `after_superstep` 4 with next step `verify`, and no verification file existed.
3. `npm run resume -- --run drill-t03-20261220` started a new controller, pid 29772. It took over the dead controller's lock (`owner.reclaimed`, event 19) and resumed the batch at `verify` (events 20 and 21).
4. After the resume, the steps that ran were `verify, analyze, latest, explain, record_explanation, report, final`. Of the five steps that had finished before the kill, none ran again. Tirion was not called again: there is one Tirion result file, and the session, candidate revision and diff hash are unchanged.
5. Verification completed: 2 invoices on the original and 1 on the candidate, and all seven controls pass on the candidate. The resumed workflow's analysis step opened draft pull request [#9](https://github.com/Aditya060806/deja-queue/pull/9). SonarQube Cloud passed that exact revision, and the verdict is `READY_FOR_REVIEW`. The case has exactly one receipt ([receipt.json](cases/T03-s1/receipt.json)).

One transcript line, "resuming: npm run resume -- --run ", is missing the run id. That is a quoting bug in the drill script's log call. The resume command itself named the run, as its own output on the next line shows. The script is fixed for later drills; this transcript is kept as it was written.

This drill is separate from any unattended run, as the test plan requires. The [first drill](../drill-t04-20261219/NOTE.md), on 19 December, killed a T04 batch the same way.
