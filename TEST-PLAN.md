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
| Recovery drill run ID, saved hash and repeated steps | `drill-t04-20261219` (diff and revision unchanged, 0 repeated steps), `drill-t03-20261220` on the release code (diff sha256 `a03b9ae0…8522` unchanged, 0 repeated steps, PR #9 passed), `drill-t03-20261221` on the hardened release (0 repeated steps, PR #15 passed) and `drill-t03-20261222b`, the live validation of the release with the lab (diff sha256 `a03b9ae0…8522` unchanged, 0 repeated steps, PR #21 passed after a reopen) |
| Limitations and next human action | One local sample target; concurrent deliveries untested. The T07 repair came from a later run ([t07-live-20261220b](runs/t07-live-20261220b/NOTE.md)). A person reviews the draft PRs; none is merged |

A second seven-hour shift, [shift-20261220](runs/shift-20261220/NOTE.md), ran on 20 December from 4892219 with SonarQube Cloud inside the workflow: 7.000 hours, 524 events from one controller, no gap and no restart. T02, T06 and T07 were verified and passed SonarQube Cloud as draft PRs #10–#12 during the shift; T03 and T04 were blocked twice each. All 15 rechecks held. From 13:23 UTC Google refused the project's Gemini key, and the last nine slots failed at their final agent step, eight on that refusal and one on a network error, while the shift carried on to its planned end. The first shift remains the qualifying run.

A third seven-hour shift, [shift-20261221](runs/shift-20261221/NOTE.md), ran on 21 December from 791a650, the hardened release: 08:30:16.485 to 15:30:16.508 UTC, 616 events from one controller (pid 15876), 21 of 21 slots succeeded, no gap and no restart. All five failing scenarios were verified and passed SonarQube Cloud at their exact revisions as draft PRs #16–#20, opened by the workflow during the shift. All 15 rechecks held.

## Public experiment lab

The lab at [deja-queue.vercel.app/lab/](https://deja-queue.vercel.app/lab/) runs the same harness as the crew, in a Vercel Node 24 function. Each delivery starts the worker in a new child process, the harness kills that process at the fault point, and each request gets a new SQLite ledger in a temporary folder. The lab runs only the worker files the supervisor reviewed ([runs/lab-review-20261221](runs/lab-review-20261221/NOTE.md)), rebuilt from Tirion's published patches and checked against their recorded SHA-256. It uses no key, no model and no GitHub write.

| ID | Check | Expected |
|---|---|---|
| L01 | `GET /api/lab/scenarios` | 200 JSON: T01–T07 with their deliveries, fault point and expected invoices; T03 is the default |
| L02 | `GET /api/lab/candidates` | 200 JSON: every reviewed candidate with its revisions, patch, patch SHA-256, Tirion session, verdict, pull request and SonarQube Cloud result |
| L03 | `POST /api/lab/execute` `{"action":"experiment","scenario":"T03","seed":7}` | 200: the original worker leaves 2 invoices where 1 is expected, FAIL, with the server's Node version and child-process count |
| L04 | `{"action":"repair","scenario":"T03","seed":7,"candidate":<verified T03>}` | Original 2 invoices (FAIL), candidate 1 (PASS), both from this request |
| L05 | `{"action":"verify","candidate":<verified T03>}` | The frozen regression on both revisions and the seven controls run again; PASS, and the result matches the crew's recorded verdict |
| L06 | `verify` on a rejected candidate, such as `night-20261219/T04-s1/a1` | FAIL, and the result matches the verifier's recorded rejection |
| L07 | Bad input: unknown field, unknown action or scenario, seed 0, 1000 or 1.5, a candidate on `experiment`, a wrong media type, a body over 2 KB, malformed JSON | 400, 413 or 415 with its error code; nothing runs |
| L08 | More than 20 runs a minute from one address | 429 `rate_limited` with `Retry-After` |
| L09 | More than 2 running and 4 waiting requests on one instance | 429 `busy` with `Retry-After: 5`; a queued request waits at most 10 s |
| L10 | A run that does not finish | Each worker child is stopped after 8 s and the whole request after 20 s; the answer is `timeout`, never a pass |

### Judge journey

Run in a private window with no account, first at desktop size (1440×900), then at phone width (390×844).

| ID | Step | Expected |
|---|---|---|
| J01 | Open https://deja-queue.vercel.app/ | "One order. Two invoices.", with "Run an experiment" and "Explore dashboard" |
| J02 | Click "Run an experiment" | The lab, with T03 selected and seed 1; the scenarios and the run buttons are visible without scrolling at desktop size |
| J03 | Click "Run experiment" | FAIL: 2 invoices where 1 is expected, with the delivery timeline and the point where the worker process was killed |
| J04 | Click "Run again" | The same request runs again: a new duration and new run time, the same verdict |
| J05 | Click "Test repair" | Original 2 invoices (FAIL), repaired candidate 1 (PASS) |
| J06 | Read "Selected candidate" | Original and candidate revisions, the patch, its SHA-256, the Tirion session, the draft pull request and SonarQube Cloud's result at that revision |
| J07 | Click "Run verification" | The regression and the controls run again; the result matches the recorded verdict |
| J08 | Choose a rejected candidate and click "Test repair" | The candidate still leaves 2 invoices; FAIL, as the verifier recorded |
| J09 | Click "Run verification" on it | FAIL, matching the recorded rejection |
| J10 | Choose T06, then click "Run experiment" | Orders A, B, then A again: FAIL, 3 invoices where 2 are expected |
| J11 | Set seed 42 and run T03 again | The result names seed 42 and its own order ids |
| J12 | Type `12abc`, `0` or `1000` as the seed | Refused next to the field; no request is sent |
| J13 | Click "Download JSON" | A JSON file with the request and the full result |
| J14 | Click the copy button of the command | The `npm run lab -- …` command for this run is on the clipboard |
| J15 | Run that command in a fresh clone after `npm ci` | The same verdict and invoice counts |
| J16 | Open the candidate's evidence links | The receipt, frozen case, patch, pull request and SonarQube Cloud analysis open signed out |
| J17 | Click "Reset" | The form returns to T03 and seed 1, and the results clear |
| J18 | Open Dashboard | The latest shift, its cases and its pull requests |
| J19 | Open Live | The crew's latest published run and the commands to run it; nothing on the page starts a run |
| J20 | Open Docs | The lab API and the setup commands |
| J21 | Use only the keyboard on the lab | Every control is reachable with visible focus; results are announced |
| J22 | Repeat J02–J09 at phone width | No horizontal scrolling; buttons and tables stay usable |
