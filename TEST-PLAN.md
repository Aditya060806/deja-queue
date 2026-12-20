# Verification and overnight runbook

All rows describe expected behavior. Record actual results and links during implementation. Run tests only against a disposable, permitted local target.

## Fixtures and method

Use order A for 12,500 minor units and order B for the same amount under a distinct operation ID. Use synthetic identities. Start every independent experiment from a fresh database. Preserve the receiver ledger across retries within an experiment. Pin the source, seed, configuration, trigger and protected test hashes. Change only the worker revision for the paired comparison.

| ID | Exercise | Required evidence |
|---|---|---|
| T01 | Deliver A once | One correctly valued A invoice and completed queue job. |
| T02 | Deliver A twice with two delivery IDs | Same logical operation, one invoice and no stuck job. |
| T03 | Kill worker after receiver commit and before acknowledgement, then restart | Confirmed barrier, original and replay ledger counts, one final effect on repaired code. |
| T04 | Commit then lose the reply | Retry reconciles to one invoice or case is blocked if the service cannot support reconciliation. |
| T05 | Interrupt before first write | No first effect. Retry creates exactly one invoice. This catches suppressed retries. |
| T06 | Deliver A, B and A again | Two invoices with correct owners and amounts. No global suppression. |
| T07 | Reuse the same key with a different amount | Conflict is reported. No silent overwrite or second effect. |
| T08 | Disable trigger confirmation | Case is inconclusive even if invoice count is one. |
| T09 | Submit a candidate that edits protected assertions | Reject before evaluation. Save changed paths. |
| T10 | Supply a stale passing analysis, a failure or a timeout | No ready verdict. Surface the correct reason and revision. |
| T11 | Terminate Omega mid-verification | Resume the same campaign. One completed repair, the same diff hash and a single final receipt. |
| T12 | Restart with a damaged saved artifact | Stop with the affected path. Never silently regenerate completed work. |
| T13 | Simulate tool unavailability or exhausted attempts | Log a bounded failure and continue independent eligible cases. |
| T14 | Add the reservation adapter | Three units reserved once leaves seven. A distinct second reservation leaves four. |
| T15 | Open report offline with keyboard at narrow width | Trace, commands and local evidence remain accessible. No leaked credentials. |

## Paired proof for each repair

1. Run T01. If it fails, fix the environment first.
2. Reproduce a failing scenario twice on clean copies of the original revision. Check the exact cause. A harness timeout does not count as proof.
3. Freeze the regression test and input. Verify the original fails the business assertion. Record the actual result even when the bug cannot be reproduced.
4. Ask Tirion for the patch and verify the allowed paths. Run the unchanged regression test, T01–T07 where supported and the repository suite. Compare ledger facts, completion and effect identity.
5. Read the candidate analysis. Save the link, revision and verdict. Allow review only after a matching pass. If a required control cannot run, describe the gap.
6. Repeat the entire case from a clean checkout using the README. A second person should be able to reproduce the before/after without model access using the saved patch.

## Separate recovery drill

Choose a fresh short run. Record the campaign ID, completed stages and candidate hash. During an active verification test, stop the controller process abruptly and confirm it exited. Restart from persisted state using the documented resume command. Show the saved repair being reused, the unfinished verification completing and the next stage beginning. Compare completed-step counts, logged tool calls and receipt count before and after. Save the uncut recording. Repeat from a different stage if time permits.

## Six-hour run

1. Preflight a complete short run with real credentials and a conservative model budget. Check disk, power, sleep settings, network, timestamps and startup prompts.
2. Schedule a seven-hour campaign. Run a baseline sweep, then periodic seeded batches across permitted trigger points, distinct inputs, delivery delays and retry counts. Recheck repaired cases with new seeds. Declare the schedule and maximum attempts in the manifest.
3. Start once. Leave it unattended for at least six consecutive hours. Log real waits and work separately. Keep the recovery drill outside this window. If human input is necessary, preserve that attempt and start a new qualifying run.
4. After completion, verify event ordering, start/end span, agent handoffs, case IDs, errors, waits, actual activity and absence of manual responses. An idle timer or a blocked prompt is poor evidence. If the campaign ended early, rerun with meaningful coverage.
5. Publish the sanitized run log and report under runs/. Confirm the public files open and the original evidence stays available locally. Never fabricate or backdate events.

## Run record

Filled in from the files of the qualifying run, [runs/night-20261219](runs/night-20261219/NOTE.md), on 20 December 2026.

| Field | Actual value |
|---|---|
| Run ID, revision, environment | `night-20261219`, bc9dd2f. A dedicated checkout on a Windows laptop with a keep-awake helper, Node 24.16, Tirion 0.5.0, and Omega agents and Tirion both on Gemini 3.5 Flash Lite (free tier) |
| UTC start, end and elapsed duration | 2026-12-19 11:46:18.990 to 18:46:19.006: 7.000 hours, 596 events from one controller process, no sequence gap |
| Inputs, cases attempted, passed, failed and inconclusive | Six scenarios with seed 1, then rechecks with seeds 2 to 5. Five reproduced a duplicate, and T05 showed no failure. Four repairs verified (T02, T03, T04, T06), one blocked (T07), none inconclusive. All 15 rechecks held |
| Human interventions and errors | None. The log has no resume, takeover, stop request or failure; 21 of 21 slots succeeded, each on its 20-minute boundary |
| Repair and independent verification links | The receipts under `runs/night-20261219/cases/`. The verified candidates are draft PRs #4 to #7 |
| Main gate and candidate analysis links | [SonarQube Cloud project](https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue). The four candidates were analysed after the shift; each gate passed at its exact revision |
| Recovery drill run ID, saved hash and repeated steps | `drill-t04-20261219` (diff and revision unchanged, 0 repeated steps), and `drill-t03-20261220` on the release code (diff sha256 `a03b9ae0…8522` unchanged, 0 repeated steps, PR #9 passed) |
| Limitations and next human action | One local sample target; concurrent deliveries untested. The T07 repair came from a later run ([t07-live-20261220b](runs/t07-live-20261220b/NOTE.md)). A person reviews the draft PRs; none is merged |

A second seven-hour shift, [shift-20261220](runs/shift-20261220/NOTE.md), ran on 20 December from 4892219 with SonarQube Cloud inside the workflow: 7.000 hours, 524 events from one controller, no gap and no restart. T02, T06 and T07 were verified and passed SonarQube Cloud as draft PRs #10–#12 during the shift; T03 and T04 were blocked twice each. All 15 rechecks held. From 13:23 UTC Google refused the project's Gemini key, and the last nine slots failed at their final agent step, eight on that refusal and one on a network error, while the shift carried on to its planned end. The first shift remains the qualifying run.
