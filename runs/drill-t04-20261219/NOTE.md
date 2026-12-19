# Recovery drill · T04 · 19 December 2026, 10:50–10:53 UTC

A real, uncut pull-the-plug drill on revision e3e86df, with real Omega agents and real Tirion (both Gemini 3.5 Flash Lite). The script that ran it is `.private/tirion-build/drill.ps1` in the supervisor's workspace; its transcript is [drill.log](drill.log).

1. `npm run investigate -- --run drill-t04-20261219 --seed 1 --scenarios T04` started controller pid 36532. The investigator chose T04 (the receiver commits the invoice and the reply is lost), the experiment reproduced 2 invoices for one order twice, and Tirion proposed a repair (session `sess_b325a49257386bb4`, [candidate-a1.diff](cases/T04-s1/candidate-a1.diff)).
2. When the `verify` step started (event 18), the drill killed the controller's whole process tree with `taskkill /T /F`. At that moment the saved checkpoint was `after_superstep` 4 with next step `verify`, and no verification file existed.
3. `npm run resume -- --run drill-t04-20261219` started pid 36200. It took over the dead controller's lock (`owner.reclaimed`, event 19), resumed the batch at `verify` (event 21) and finished it.
4. After the resume, the steps that ran were `verify, analyze, latest, explain, record_explanation, report, final`. None of the five steps that had finished before the kill ran again, Tirion was not called again (same session, same candidate revision `fd0fa8d6`, same diff hash), and the case has exactly one receipt.

Verdict: `AWAITING_ANALYSIS`. The frozen case gives 2 invoices on the original and 1 on the candidate, and the candidate passes all seven controls. SonarQube Cloud is not connected yet.

Update, 19 December, 16:13 UTC: `npm run analyze -- --run drill-t04-20261219` published the candidate as draft pull request [#2](https://github.com/Aditya060806/deja-queue/pull/2). SonarQube Cloud analysed the exact revision `fd0fa8d6` and its quality gate passed ([analysis-a1.json](cases/T04-s1/analysis-a1.json)), so the verdict is now `READY_FOR_REVIEW`. Nothing was merged.

This drill is separate from any unattended run, as the test plan requires.
