# Déjà Queue | Build in this order

18–23 December 2026 · IST · Suggested solo schedule. Check a box only after its evidence exists. The project starts with documentation. All commands beginning with npm run below are proposed interfaces to implement.

## Friday 18 December · Get one real failure

- [ ] Register each member at [Night Shift](https://www.wemakedevs.org/hackathons/nightshift). Use one team of one to four people. Read the [rules](https://www.wemakedevs.org/hackathons/nightshift/rules).
- [x] Open the folder containing this file. Run git status. If using an extracted ZIP without Git history, run git init -b main. Keep the project separate from any parent repository.
- [x] Select an open-source license, add LICENSE and review .gitignore. Check staged files for secrets. Commit the plan. Create a new empty public GitHub repo, connect its remote and push main. Check the actual public URL.
- [x] Import the GitHub project into [SonarQube Cloud](https://www.sonarsource.com/products/sonarqube/cloud/signup-free/). Check which event gate applies. Keep it unchanged. Confirm how to obtain analysis for a specific candidate revision.
  - 19 Dec, 21:20 IST: imported as `Aditya060806_deja-queue` with automatic analysis and the default Sonar way gate (new-code conditions only), unchanged. The first analysis (86c389b) found 39 issues: 5 bugs (S2871), 27 vulnerabilities (23 S4036, 4 S2245) and 7 code smells (4 S8786, 3 S7773). The second analysis (6c31c18) computed the gate: passed. A candidate is analysed as a draft pull request, and SonarQube Cloud reports the pull request's own head commit, so the exact-revision match works.
- [x] Install [Tirion](https://tirioncode.com/docs/) using its Windows instructions and choose a model. Record real development sessions from the first change. Capture only non-secret parts of the screen.
  - Tirion 0.5.0 with the google-2 provider profile on free Gemini models. Every headless session is recorded as a stream, a result file and a final summary under `.private/tirion-build/`. These are not published, because the streams hold full prompts. Instead, three of Tirion's own redacted session exports are published, with local paths replaced ([runs/tirion-sessions](runs/tirion-sessions/NOTE.md), 20 Dec). From commit 1b4c1fa, each code commit says what Tirion wrote and what the supervisor changed, and most name the session; the five code commits before it do not say who wrote them.
- [x] Confirm Node 22.18+ and npm. Follow the [event setup](https://www.wemakedevs.org/hackathons/nightshift#get-started). Use the global CLI for setup. Let Tirion initialize the local package in this existing folder and install the three libraries once.
  - Node 24.16 and npm 11.13. `@future-agi/omega-core`, `omega-sdk` and `omega-memory` 1.5.0 are pinned in package-lock.json, and `npm run preflight` checks the Node version.

```powershell
node --version
npm --version
npm i -g @future-agi/omega
omega setup
```

### First prompt for Tirion

> Read README.md, PRD.md, DESIGN.md, TECH-RULES.md, TEST-PLAN.md, todo.md and SUBMISSION.md. Preserve these files. Plan the first milestone, then implement it here with strict TypeScript, npm and a lockfile. Install @future-agi/omega-core, @future-agi/omega-sdk and @future-agi/omega-memory. Avoid the @omega scope. Review the official Omega examples before using its APIs. Create a local invoice worker, disposable queue, independent receiver ledger and deterministic barrier after commit. Implement T01 and T03. Save actual evidence and a regression test that fails on the original sample for the duplicate invoice reason. Keep the faulty sample clearly labelled and isolated from the normal passing test suite. Add .env.example with names only. Document the exact commands. Stop after showing the observed results and unresolved risks.

- [x] Verify the receiver committed before termination. Inspect the actual invoice rows. Capture the normal and interrupted paths. Commit this milestone and inspect SonarQube findings on substantive code.
  - Verified the normal and faulted worker paths, typecheck, both harness tests and intentional regression failure (18 Dec). Evidence: [verification.log](runs/milestone-1/verification.log).
  - 20 Dec: this milestone has long been committed. SonarQube Cloud's findings on that code were inspected, and all 39 were fixed ([record](runs/sonarqube-main-20261220/NOTE.md)). Every experiment records the receiver's committed invoice rows before redelivery, as `invoiceCountAfter` for each delivery.
- [x] Prove a minimal Omega handoff, restart and a bounded headless Tirion invocation in an isolated copy. Check the installed CLI help and permission behavior. Resolve any unexpected prompt before the overnight campaign.
  - 19 Dec: the workflow integration test kills the controller during verification and resumes with no completed step repeated and no second Tirion call. The first live Tirion call was refused every read (fail-on-ask) because the checkout path has non-ASCII characters; candidates now live in an ASCII folder (DQ_CANDIDATE_ROOT). See [the first attempt](runs/t03-live-20261219/NOTE.md).

**Exit condition** — A reviewer can reproduce the duplicate from a clean checkout and identify the precise interruption.

## Saturday 19 December · Close the repair loop

- [x] Read [Omega recipes](https://github.com/future-agi/omega/blob/main/examples/cookbook/README.md) 39 for recovery, 41 for scheduling, 46 for team roles and 52 for supervising a coding CLI.
- [x] Implement the investigator, repairer and verifier with real Omega handoffs. Persist run and case IDs, stage artifacts and durable checkpoints.
- [x] Implement T02 and T04–T07. Freeze the test inputs outside the repair workspace. Commit the verifier separately.
- [x] Add the Tirion worker, allowed-path diff check, two-attempt limit, candidate revision tracking and matching SonarQube analysis. Save a real issue and its resolution when one occurs.
  - 20 Dec: matching analysis is real. Nine verified candidates are draft PRs, each passed by SonarQube Cloud at its exact revision, and from #8 on the workflow publishes them and waits for the gate itself. A real issue and its resolution: the 39 findings on main and their fixes ([record](runs/sonarqube-main-20261220/NOTE.md)).
  - 19 Dec: all done except a real analysis. The SonarQube Cloud client and analysis stage exist (draft PR per verified candidate, exact-revision match), but the SonarQube Cloud project is not connected yet, so candidates stay AWAITING_ANALYSIS.
  - 19 Dec, 16:11–16:14 UTC: real analysis. `npm run analyze` published the three verified candidates (t03-live-20261219b T03, drill-t04-20261219 T04, preflight-shift-20261219 T02) as draft pull requests #1–#3. SonarQube Cloud analysed each at the candidate's own revision, each gate passed with no new issue, and each verdict moved to READY_FOR_REVIEW. Nothing merged.
- [x] Run the failing case and controls against original and candidate. Confirm the verifier blocks a patch that suppresses all retries.
  - 19 Dec, 15:09 IST: first independently verified Tirion repair, [runs/t03-live-20261219b](runs/t03-live-20261219b/NOTE.md). Original 2 invoices, candidate 1; the candidate passes T01–T07, the original fails T02, T03, T04, T06 and T07; the candidate's suite exits 0. Verdict AWAITING_ANALYSIS.
  - 18 Dec, 23:55 IST: the integration test now removes only its own worktrees and folders. Probe worktrees and a saved-evidence folder survived a full run. The test also holds the verifier's acceptance checks: one of twelve passes until the real `runVerify` lands. Fake Tirion modes cover a correct fix, retry suppression, skipped work, a protected-test edit, a failed run and a no-op. Tirion is paused on the Gemini free-tier daily limit until 13:30 IST, 19 Dec.
  - 19 Dec, 13:30 IST: the deterministic verifier is complete (commits 0e2f301 to 9aa761c, pushed). All 11 campaign stage subtests pass with fake Tirion candidates, and 33 unit tests pass. The verifier blocks the retry-suppressing candidate (T05 control fails), the work-skipping candidate (T01 fails, suite exits 1), a protected-test edit, a failed Tirion run and a changed case definition, and offers one revision after a duplicate-only change. `npm run reproduce` still fails on main with 2 invoices. Still open: Omega workflow wiring, a real Tirion repair and SonarQube analysis.

### Second prompt for Tirion

> Implement R3–R7 from the PRD using the installed Omega interfaces. Have the investigator preserve a failing case, the repairer call Tirion on an isolated worker copy and the verifier run the original frozen test plus independent controls. Return actual SonarQube findings to the repairer when available. Preserve saved work on restart. Keep main and candidate analysis separate. Never mark missing analysis green. Show the handoff records, hashes, test results and the actual commands I can repeat.

**Exit condition** — One trace leads to a patch and an independently computed verdict. If behind, cut the second workflow and history view first.

## Sunday 20 December · Prove recovery and start the first full shift

- [x] Implement T08–T13 and rehearse [the recovery drill](TEST-PLAN.md). Fix repeated work before proceeding.
  - 19 Dec: T08 (unconfirmed trigger is inconclusive) and T10 (stale, failed or late analysis) are unit tests; T09 (protected edit rejected before evaluation), T11 (controller killed mid-verification resumes with no repeated step and one receipt) and T12 (a damaged or changed saved file stops with its path) are integration tests; T13 (a failed tool or slot is logged and the shift continues) is a shift unit test plus the first live attempt. Real drill: [runs/drill-t04-20261219](runs/drill-t04-20261219/NOTE.md), 0 completed steps repeated.
- [x] Implement the report and receipt in DESIGN.md. Link every claim to a real artifact. Add CLI help, install steps and a preflight check.
  - 19 Dec: `npm run report` writes report.html and report.json from exported files only; `npm run preflight` checks tools, keys by name, the candidate folder and the T01 baseline.
- [x] Implement and document these proposed commands. Verify on a clean checkout. Substitute actual IDs when running.
  - 19 Dec, 17:40 IST: fresh clone of e507325 from GitHub: `npm ci`, `npm run typecheck` and `npm test` (82 pass) exit 0, `npm run reproduce` exits 1 as labelled, and `npm run replay -- --run t03-live-20261219b --case T03-s1` rebuilds 2 invoices on the original and 1 with the saved patch, with no model. The shift's resume is `npm run resume -- --run RUN_ID`.

```text
npm ci
npm test
npm run preflight
npm run shift -- --hours 7
npm run resume -- --run RUN_ID
npm run replay -- --case CASE_ID --run RUN_ID
npm run report -- --run RUN_ID
```

### Third prompt for Tirion

> Implement the report from DESIGN.md using only exported facts. Add pending, blocked, inconclusive and missing-evidence states. Add the bounded nightly schedule and recovery drill from TEST-PLAN.md. Run a short real campaign and report all failures. Do not fabricate the six-hour record or label wireframe values as results.

- [x] Run a short preflight campaign end to end. Commit the tested revision. Reserve 10 PM to 5 AM for the first unattended run. Use the full runbook and keep the laptop awake.
  - 19 Dec: [runs/preflight-shift-20261219](runs/preflight-shift-20261219/NOTE.md), 5 of 5 slots succeeded. The first unattended seven-hour shift, `night-20261219`, started at 17:16 IST from a dedicated checkout at bc9dd2f with a keep-awake helper and ended as planned at 00:16 IST on 20 Dec (see Monday).

## Monday 21 December · Inspect evidence and extend coverage

- [x] Validate the first run and save sanitized evidence. Record what worked, broke or was missing in each sponsor tool while details are fresh.
  - 20 Dec, 03:25 IST: [runs/night-20261219](runs/night-20261219/NOTE.md) validated. The shift ran 11:46:18–18:46:19 UTC (7.000 hours), and one controller wrote 596 events with no sequence gap and no resume, takeover, stop request or failure. 21 of 21 slots ran: 6 investigations, then 15 rechecks that all held. T02, T03, T04 and T06 were verified, T07 blocked, T05 showed no failure. The public log is byte-for-byte the controller's. After the end, `npm run analyze` opened draft PRs #4–#7 and SonarQube Cloud passed each at its exact revision. Sponsor feedback is in SUBMISSION.md.
- [x] Add the reservation adapter only if the invoice loop is stable. Run T14 and T15. Document what changes when onboarding a new job.
  - 20 Dec: T15 in a real browser. `npm run test:browser -- --run ID` drives headless Edge with no new dependency, offline, at 360, 720 (a 1440 px screen at 200%) and 1440 px. It walks the page with Tab and Shift+Tab, operates the status filter, a summary, the Copy button and an in-page link from the keyboard, and checks focus outlines, sideways scrolling and network requests. The night-20261219 report passed at each width (173 of 173 elements), and again after the report gained the night in numbers, every repair attempt, pull requests and slots (195 of 195); so did shift-20261220 (184), t03-t04-live-20261220 (72) and drill-t03-20261220 (41), with no problem at any width. A copy with the outline removed, an external image and a 900 px element fails, naming each.
  - 19 Dec: T15 is a unit test. The report is checked for offline use, structure, narrow screens, keyboard use, names, contrast and leaked credentials, on a page with every state and on every saved report; each check is shown to catch its defect. Rendered in headless Edge inside a 360 px frame, the t03-live-20261219b report reflows to one column and its experiments table scrolls inside its own box; a 40-character revision in a trace note reached the right edge, so notes and next actions now wrap long ids. A keyboard pass in a real browser is still to do.
  - 19 Dec: T14 passes as a unit test on the harness. Reservations use the same receiver, harness and crash points; one reservation leaves 7 units, any retry of it 7, a distinct second one 4, and the labelled faulty sample leaves 4 after a redelivery. README "A second job" lists the four pieces it took. The crew does not investigate reservations yet (investigator list, verifier controls and allowed path are invoice-only).
  - 19 Dec: rehearsal mode for the pull-the-plug test (`--rehearsal`): scripted agents and Tirion, real workflow and verification, killed and resumed by an integration test.
- [x] Rehearse the judge’s stop and restart from the README. Record the actual controller termination, restored state and final result.
  - 20 Dec: [runs/drill-t03-20261220](runs/drill-t03-20261220/NOTE.md), on the release code:
    - `taskkill /T /F` killed the controller three seconds into `verify`.
    - `npm run resume` took over the lock and resumed at `verify`.
    - None of the 5 finished steps ran again, and Tirion was not called again.
    - SonarQube Cloud passed draft PR #9, and the case has one receipt.
    
    The model-free rehearsal of the same test is an integration test.
- [x] Run another seven-hour shift overnight if the first failed or if changes affect the claims. Preserve earlier runs.
  - 20 Dec, 22:15 IST: [runs/shift-20261220](runs/shift-20261220/NOTE.md) validated. 09:23:23–16:23:23 UTC (7.000 hours), 524 events from one controller (pid 22352), no sequence gap, no resume or takeover, every slot on its boundary. With SonarQube Cloud inside the workflow, T02, T06 and T07 were verified at the first attempt and passed as draft PRs #10–#12 during the shift; T03 and T04 were blocked twice each; T05 showed no failure. All 15 rechecks held. From 13:23 UTC Google refused the Gemini key (401; a later check gave the reason, "the bound service account is deleted or disabled"). The last nine slots failed at their final agent step, `explain`, after their rechecks had run: eight on that refusal, one on a network error. The shift logged each and finished on time. The public log is byte-for-byte the controller's.
  - 20 Dec, 17:36 IST: the fix for T03 and T04 (the job's fields in the brief, 5f7969c) was checked live in [runs/t03-t04-live-20261220](runs/t03-t04-live-20261220/NOTE.md): Tirion's first attempt was verified for both, and SonarQube Cloud passed PRs #13 and #14.
  - 20 Dec, 14:53 IST: the second seven-hour shift, `shift-20261220`, started from a dedicated checkout at 4892219, with SonarQube analysis inside the workflow. Its first two investigations, T03 and T04, were blocked: the repairer named `job.idempotencyKey`, a field the job does not have, and the verifier rejected all four attempts. The fix is to list the job's fields in the brief; its tests are written, and Tirion will implement it after the shift's repair slots.
  - 19 Dec, during the first shift: the repairer agent misdiagnosed T07, Tirion followed its notes twice, and the verifier blocked both candidates. The brief now ranks the receiver contract and rules above the repairer's notes, the repairer reads the contract too, and experiment facts no longer repeat each delivery per run. A shift now abandons a batch after two failed resumes instead of resuming it all night, and error notes reach the public log with local paths replaced. A second shift would test the new brief on T07.

## Tuesday 22 December · Freeze and record

- [x] Reproduce everything from a fresh clone, including offline replay. Resolve final findings with Tirion. Confirm the main gate after the final code push.
  - 21 Dec, 05:36 IST: a fresh clone of faf1ec0, after the hardening: `npm ci`, typecheck, `npm test` (164 of 164) and `npm run test:integration` (19 of 19) exit 0. `npm run reproduce` exits 1 with 2 invoices, as labelled. The three replays pass with no model, and `npm run report` finds no local path in t03-live-20261219b's public files. `npm run preflight` exits 1 on one check only, `agent-key-works`: the agents' key is still refused. SonarQube Cloud analysed faf1ec0, which has the last code change (eceed8e): gate OK, 0 open issues, 0 security hotspots. The browser check passed again on night-20261219 (195 of 195 elements) and shift-20261220 (184 of 184) at 360, 720 and 1440 px, with no network request.
  - 20 Dec, 23:05 IST: a fresh clone of 35ca1c5 from GitHub, with no key needed: `npm ci`, `npm run typecheck`, `npm test` (140 of 140) and `npm run test:integration` (19 of 19) exit 0. `npm run preflight` exits 0, with SonarQube as a warning; its key check passed only because the refused key is still set. `npm run reproduce` exits 1 with 2 invoices where 1 is expected, as labelled. Replay from the saved files repairs t03-live-20261219b T03, shift-20261220 T07 and t03-t04-live-20261220 T04, with no model. SonarQube Cloud analysed 35ca1c5: gate OK, 0 open issues. Tirion fixed all 39 original findings and one later one ([record](runs/sonarqube-main-20261220/NOTE.md)).
  - 19 Dec: the fresh-clone check and offline replay pass (see Sunday). The main gate passes since 6c31c18. The 39 issues of the first analysis are next, with Tirion, once its free quota resets on 20 Dec at about 13:30 IST; prompts 2b-18a to 2b-18d are written.
  - 19 Dec: GitHub Actions now repeats the clean-checkout check on every push: typecheck, 90 unit tests and the labelled reproduction on Windows and Ubuntu, and the integration tests on Windows. The first runs passed (17 of 17 integration tests).
- [ ] Capture the report, handoffs, interrupted worker, controller recovery, repair diff and verified results. Assemble the [video](SUBMISSION.md) from genuine recordings.
  - 21 Dec, 05:50 IST: the rehearsal's dry run again, in a fresh clone of faf1ec0: `b01 verify started` about 21 s after the command, killed 3.6 s later; the resume printed `owner reclaimed` and `b01 resumed: next verify`, verified for 3 min 33 s and ended at `AWAITING_ANALYSIS`. SUBMISSION.md's terminal transcript is from this run.
  - 21 Dec, 05:10 IST: two records of the hardening sessions are published, five in all ([runs/tirion-sessions](runs/tirion-sessions/NOTE.md)). The video's Tirion shot now uses `sess_f83f2777de6cbb26`, where the deny rule refuses an edit of a test and Tirion fixes the code instead; the narration is 366 words. The publisher now writes its placeholders as text, which browsers had hidden as unknown tags.
  - 21 Dec, 01:00 IST: the recording package is in SUBMISSION.md: tabs in recording order, a shot list with what each screen shows and 364 words of narration, cuts and labels, and the terminal output to expect. A dry run of the rehearsal in a fresh clone of 35ca1c5 printed `b01 verify started` about 20 s after the command, was killed 3 s later, and resumed with `owner reclaimed` and `b01 resumed: next verify`; the resume ended in 194 s at `AWAITING_ANALYSIS`. For the required "Tirion building the project" shot, three of Tirion's own session records are published in [runs/tirion-sessions](runs/tirion-sessions/NOTE.md). The rules ask the video to show Tirion building the project, so a live Tirion shot and a live pull-the-plug need a working key. The recording itself is the participant's.
  - 21 Dec: the preview index now explains the crew in seven steps, each linked to real evidence, before the list of runs. Its links to logs and diffs open GitHub's file view, because GitHub Pages serves `.jsonl` and `.diff` files as downloads. It passed the browser check at 360, 720 and 1440 px (62 of 62 elements). The README's "Start here" links the live demo, the qualifying run, the architecture, a repair receipt, Tirion's records, the SonarQube record, the recovery drill and local reproduction.
- [x] Reserve 10 PM to 5 AM as a recovery window for a replacement unattended run. Avoid changing the tested implementation afterward.
  - Not needed: the first shift qualified, and the third ran on 21 December from 791a650 ([shift-20261221](runs/shift-20261221/NOTE.md)).
- [x] The public website and experiment lab, on Vercel, built by Tirion against the supervisor's acceptance tests and browser checks.
  - 21 Dec: the website generated from `runs/` (811a475 to e5d5d36): landing page, command center, workflow explorer, incidents, recovery explorer, demo and documentation, published at [deja-queue.vercel.app](https://deja-queue.vercel.app/) and on GitHub Pages.
  - 21–22 Dec: the lab (43fa67e, 3301013, f1a1a67, 2622f9a): a reviewed catalog of Tirion's published candidates ([runs/lab-review-20261221](runs/lab-review-20261221/NOTE.md)), the engine around the crew's own harness, the API as a Vercel Node 24 function, the lab page and its browser check.
  - 22 Dec: SonarQube Cloud's twelve findings in the lab fixed (6c52392, 60070ba; gate OK, 0 open issues on 60070ba); the live workflow page (5a7fecc) and the documentation of the lab and its API (99756b4); a supervisor test that failed inside candidate checkouts fixed (b09f053), after which the CI integration tests passed again. The browser check passed against the production site, every page at three widths and every lab step.
- [x] Live validation on the release with the lab. 22 Dec, 15:19 IST: preflight passed on 60070ba, then a real pull-the-plug drill with the agents and Tirion ([drill-t03-20261222b](runs/drill-t03-20261222b/NOTE.md)): killed in `verify`, resumed at `verify`, 0 repeated steps, one Tirion call, draft PR #21 passed by SonarQube Cloud at its exact revision after the supervisor reopened it.
- [x] Replace the Gemini key (participant). Done: on 22 December `npm run preflight` reported "Google accepted the key". Since some time between 18:33 and 18:53 IST on 20 December (13:03–13:23 UTC), Google answers every request with the old key with 401 UNAUTHENTICATED, "The bound service account is deleted or disabled". A search of every branch and of `runs/` found no copy of the old key.
  - 21 Dec, 02:16 IST: Tirion's new key works (a probe session made its request). The Windows user variable `GEMINI_API_KEY`, which the Omega agents read, still holds the old key: at 04:07 IST `npm run preflight` printed "FAIL agent-key-works: Google refused the key (401 UNAUTHENTICATED ...)". Until it is replaced, no live drill or shift can run.
- [x] With Tirion, once it has a key: the three hardening fixes. Each changed tested code, so the fresh-clone check and the browser check run again after them.
  - 21 Dec, 05:00 IST: done, all written by Tirion on Gemini 3.5 Flash Lite against the supervisor's acceptance tests, and pushed. Unit tests 164 of 164, integration tests 19 of 19, CI passed on Windows and Ubuntu, and SonarQube Cloud's gate is OK with 0 open issues at c34c741.
  - Fix A, a failed explanation (e696cac, 6cb6bd4, e14d127): `src/workflows/model-failure.ts` sorts a failed model call into a refused key, a rate limit, a network failure or a provider error; `retryOn` never retries a refused key; the recheck and campaign workflows route a failed explanation through an `onError` handler and an `"error"` edge to a step that records why. The verdict, the receipt and the slot's result stand, and a recheck's slot note reads "recheck HELD; explanation unavailable (authentication)". Model-free tests cover each kind, retries, a held and a regressed recheck, and a recheck that cannot run; a model-free probe of Omega showed that a resume after the recorded step does not call the model again.
  - Fix B, the key check (784395c): preflight makes one request to Google's model endpoint, with the key only in a header, and tells a refused key, a rate limit, a missing model, a provider error and an unreachable network apart. Against Google with the refused key it printed the reason and not the key.
  - Fix C, the candidate folder (7788aa8, then eceed8e for a SonarQube finding): a run records its candidate folder in its private manifest, and its resume, recheck, evidence checks and export use it. The export also reads the folders named in the run's repair files, so old runs export cleanly. Exported again from scratch copies with `DQ_CANDIDATE_ROOT` unset, night-20261219 and shift-20261220 matched their committed exports apart from the receipts' `generatedAt`, with no local path; `npm run report` now warns and exits 1 if one remains.
  - Review stopped two sessions that edited files outside their task and reverted the edits, then added the `Edit(tests/**)` deny rule (1733705). The next session's attempt to edit a test was refused, and it fixed the code instead ([its record](runs/tirion-sessions/sess_f83f2777de6cbb26.html)).

## Wednesday 23 December · Submit

- [ ] Follow [SUBMISSION.md](SUBMISSION.md). Verify all URLs while signed out, including evidence files. Check the final main revision after documentation commits.
- [ ] Target 8 PM IST for submission. Complete the feedback form and save confirmation. The official deadline is 11:59 PM IST on 23 December.
