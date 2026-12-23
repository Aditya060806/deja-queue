# Déjà Queue

[![ci](https://github.com/Aditya060806/deja-queue/actions/workflows/ci.yml/badge.svg)](https://github.com/Aditya060806/deja-queue/actions/workflows/ci.yml) [![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=Aditya060806_deja-queue&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue)

**One order. Two invoices.** Déjà Queue is a night-shift crew of AI agents for one boring, dangerous chore: finding background jobs that repeat a side effect after a crash and a retry. Omega agents reproduce the failure, Tirion repairs the worker in an isolated checkout, and a repair counts only after independent tests and SonarQube Cloud pass its exact revision. Nothing is merged. A person reads the morning report and decides.

**[Website](https://deja-queue.vercel.app/)** · **[Experiment lab](https://deja-queue.vercel.app/lab/)** (no account or key) · [Guided setup](https://deja-queue.vercel.app/#setup) · [Command center](https://deja-queue.vercel.app/dashboard/) · [SonarQube Cloud](https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue) · [Seven-hour run log](runs/night-20261219/events.jsonl) · [Draft repair pull requests](https://github.com/Aditya060806/deja-queue/pulls)

![The Déjà Queue command center on the third unattended shift. Four numbers: 5 failures reproduced of 6 experiments, 5 repairs verified of 5 attempted, 5 cases that need a person, 15 of 15 rechecks held. Below them, a chart of 21 of 21 slots succeeding over seven hours and a verdict chart of 5 cases ready for review and 1 with no failure observed.](docs/images/dashboard.png)

The command center on the third seven-hour unattended shift, 21 December 2026. Its numbers and charts are read from that run's published log.

Built for the [Night Shift hackathon](https://www.wemakedevs.org/hackathons/nightshift) with Tirion (Sonar) and Omega (Future AGI).

## Try it in one minute

No account, key or model is needed.

1. Open the [experiment lab](https://deja-queue.vercel.app/lab/). Scenario T03, "crash after commit", is already selected.
2. Press **Run experiment**. The server starts the faulty worker as a child process, stops that process right after the receiver commits the invoice, and delivers the job again. Result: **2 invoices for one order**.
3. Press **Test repair**. The same experiment runs on the original worker and on Tirion's verified patch, each against a fresh ledger. Result: **2 invoices, then 1**.
4. Press **Run verification** to replay the frozen case and the seven control scenarios on both workers. Choose a rejected candidate in the list to watch it fail again.

![The experiment lab after a repair test on scenario T03. The original worker left 2 invoices and failed; Tirion's repair candidate left 1 invoice and passed. Above the result are its execution id, the Node 24 runtime and the four worker processes that ran.](docs/images/lab-repair-result.png)

The lab on the production site, seconds after a repair test. Every button press is a new execution on the server with its own id, and the page draws the server's answer. `npm ci` and then `npm run lab -- --action repair --scenario T03` run the same test on your machine.

## The problem

A worker creates an invoice through a payment service, then crashes before it acknowledges the job. The queue delivers the job again, the retry succeeds, and the customer has two invoices while every dashboard stays green. The same window opens when the service commits but its reply is lost. Payment APIs accept idempotency keys for exactly this case, but the worker has to send one, and crash-after-commit paths are rarely tested.

The sample worker in this repository, [`src/worker/child-worker.ts`](src/worker/child-worker.ts), is deliberately faulty and labelled as such: it sends no key. `npm run reproduce` prints `Reproduction invoice count: 2` and exits 1, on purpose. Repairs live only in candidate checkouts and draft pull requests, so main keeps showing the bug.

### Before and after

The crew's verifier ran each scenario on both workers from the same frozen input. These are the results it recorded for Tirion's T03 repair during the third shift ([verification file](runs/shift-20261221/cases/T03-s1/verification-a1.json), [receipt](https://deja-queue.vercel.app/incidents/shift-20261221/T03-s1/)):

| Scenario | What the harness does | Original worker | Tirion's repair |
|---|---|---|---|
| T01 | delivers order A once | Pass | Pass |
| T02 | delivers the same job twice | Fail: 2 invoices where 1 is expected | Pass |
| T03 | stops the worker after the receiver commits, then delivers again | Fail: 2 invoices where 1 is expected | Pass |
| T04 | the receiver commits but its reply is lost, then the job is delivered again | Fail: 2 invoices where 1 is expected | Pass |
| T05 | stops the worker before it writes, then delivers again (the retry must still happen) | Pass | Pass |
| T06 | delivers A, a different order B, then A again | Fail: 2 invoices for A where 1 is expected | Pass |
| T07 | retries with a different amount | Fail: no conflict, and a second invoice | Pass: refused as a conflict |

The candidate's own typecheck, tests and reproduction exited 0, and SonarQube Cloud passed [draft pull request #16](https://github.com/Aditya060806/deja-queue/pull/16) at the candidate's revision. Tirion's whole change ([patch](runs/shift-20261221/cases/T03-s1/candidate-a1.diff)):

```diff
       operationId: job.operationId,
-      amount: job.amount
+      amount: job.amount,
+      idempotencyKey: job.operationId
```

## How the crew works

```mermaid
flowchart TD
  shift["Shift scheduler<br/>durable slots, logged waits"] --> batch
  subgraph batch["One Omega workflow per case, checkpointed after every step"]
    inv["Investigator agent<br/>chooses an untested crash scenario"] --> exp["experiment<br/>reproduce twice on the original worker,<br/>freeze case.json and its hash"]
    exp -->|BUG_CONFIRMED| rep["Repairer agent<br/>brief from recorded facts only"]
    exp -->|no failure| receipt
    rep --> tir["Tirion subagent<br/>edits only src/worker/child-worker.ts<br/>in an isolated git worktree"]
    tir --> ver["verify (code, not a model)<br/>frozen case + 7 controls on both workers,<br/>candidate suite, evidence checks"]
    ver --> ana["analysis<br/>draft PR, SonarQube Cloud gate<br/>for the exact candidate revision"]
    ana -->|blocked with actionable feedback| tir2["one Tirion revision"]
    tir2 --> ver2["verify and analyse again"]
    ana --> expl["Verifier agent<br/>explains the decided verdict"]
    ver2 --> expl
    expl --> receipt["receipt<br/>private record + sanitized public copy"]
    expl -.->|"the agent call fails"| una["explanation unavailable<br/>the verdict stands"]
    una --> receipt
  end
  receipt --> report["Morning report"]
```

| Role | What it decides | What it can never do |
|---|---|---|
| Investigator (Omega agent) | Which untested crash scenario to run next, and why | Run anything itself; an invalid choice falls back to the first allowed scenario and is recorded |
| Repairer (Omega agent) | The brief Tirion receives, from recorded facts | Suggest changing tests, the receiver or the harness, or suppressing retries |
| Tirion (coding subagent) | The code change in the candidate checkout | Run shell commands, read outside its checkout, commit, push or edit protected paths without being rejected |
| Verifier code | The verdict, from observations | Count anything that did not run as a pass |
| Verifier (Omega agent) | A plain explanation of the verdict | Change or soften it |
| Shift scheduler | The next unit of work, from saved files | Repeat a finished step after a restart |

![The workflow explorer for case T03-s1 of the third shift. Nine steps are shown as tabs: Omega scheduler, investigator, reproduce failure, freeze evidence, repairer, Tirion, independent verifier, SonarQube Cloud and repair receipt, each marked done. The Tirion tab is open and shows its session id, the candidate revision and the Omega step that ran it.](docs/images/workflow-explorer.png)

The [workflow explorer](https://deja-queue.vercel.app/workflows/) shows each step of a recorded case with what it read, what it wrote, and the controller process and times from the run log.

### What the verifier rejects

Every candidate is checked against the original worker, on the same frozen input, by trusted code outside the candidate:

- **Suppressed retries.** Control T05 crashes the worker before the write; a candidate that skips redeliveries leaves zero invoices and is blocked.
- **Skipped work.** Control T01 needs exactly one correct invoice on the normal path; the candidate's own test suite must also exit 0.
- **Duplicate-only fixes.** T06 delivers a second, legitimate order between retries; it must still get its own invoice. T07 reuses the key with another amount; it must be refused as a conflict, not silently overwritten.
- **Edited tests or harness.** Only `src/worker/child-worker.ts` may change. Tests, the receiver, the harness, workflows, CLI, analysis settings and `runs/` are protected, and their hashes must match the original checkout.
- **Invalid revisions.** The candidate must be exactly one clean commit on the pinned base, at the expected path, matching the saved diff hash, before and after its suite runs.
- **Changed evidence.** A changed `case.json`, saved diff or checkout blocks the case instead of being regenerated.
- **Missing analysis.** No SonarQube result for the exact revision means `AWAITING_ANALYSIS`, never ready.

Verdicts: `READY_FOR_REVIEW` (everything passed, including the quality gate; a human must still approve), `AWAITING_ANALYSIS`, `BLOCKED` (a known failure, a prohibited edit or a failed repair) and `INCONCLUSIVE` (the experiment or analysis could not be verified). A first attempt that fails with actionable feedback gets exactly one Tirion revision.

![The incident receipt of T03-s1 in the third shift. The independent controls table lists T01 to T07: the original worker fails T02, T03, T04, T06 and T07, and Tirion's candidate passes all seven. Below it, SonarQube Cloud: quality gate OK on revision dfd7bf0, which matches the candidate, with links to the analysis and to draft pull request 16.](docs/images/incident-receipt.png)

Every [incident receipt](https://deja-queue.vercel.app/incidents/) shows the original and repaired ledgers, the frozen evidence and its hash, every repair attempt with its patch, the seven controls, the SonarQube Cloud result and a replay command.

## It survives a pulled plug

Kill the controller in the middle of a batch, and a new one takes over its lock and resumes at the step after the last checkpoint. Finished steps do not run again, and Tirion is not asked twice. Four drills with the real agents and Tirion did exactly that, the last one on 22 December as the live validation of the release with the lab ([drill-t03-20261222b](runs/drill-t03-20261222b/NOTE.md)).

![The recovery explorer. Three numbers: 4 drills with the real agents, 0 finished steps repeated after a restart, 0 Tirion calls repeated after a restart. Below, the timeline of the 22 December drill: the last finished step before the stop, controller pid 44516 stopped during verify, the lock taken over by pid 40276, verify resumed and finished under the new controller, and the receipt written.](docs/images/recovery-explorer.png)

The [recovery explorer](https://deja-queue.vercel.app/recovery/) draws each drill from its run log: which process stopped, which one took over, and what ran after the restart.

Try it without a key. The rehearsal uses scripted agents and a scripted Tirion; the Omega workflow, checkpoints, crash experiment and verification are the same code:

```powershell
npm ci
npm run investigate -- --run plug --scenarios T06 --rehearsal   # close the window when it prints "b01 verify started"
npm run resume -- --run plug                                    # prints "owner reclaimed" and "b01 resumed: next verify"
```

<details>
<summary>How the work survives a restart</summary>

- Each batch is an Omega `AgentWorkflowRunner` run. Every checkpoint is written to disk atomically before the next superstep starts, as in Omega's crash-safe recipe.
- Tool steps go through Omega's file tool journal, and every stage function returns what it saved, so a resumed step cannot repeat a finished effect. A Tirion call interrupted mid-flight is reconciled from its saved session and result files, or marked indeterminate and blocked rather than repeated.
- One controller owns a run through Omega's `withFileLock`; a lock left by a controller that died is taken over and logged as `owner.reclaimed`.
- An agent call that fails is sorted into a refused key, a rate limit, a network failure or a provider error, and Omega's `retryOn` never retries a refused key. When the closing explanation of a batch or a recheck still fails, an `onError` handler and an `"error"` edge route it to a step that records that the explanation is unavailable, and why. The verdict, the receipt and the slot's result stand; a recheck's slot note reads, for example, "recheck HELD; explanation unavailable (authentication)". The second shift ran before this change: nine of its slots failed at that step after Google refused the key.
- A shift resumes an interrupted batch in its next slot. A batch that fails on two resumes (a damaged checkpoint, for example) is abandoned with its last error, logged as `batch.abandoned`, and the shift moves on.
- Every step, wait, failure and resume is appended to `runs/<run>/events.jsonl` with ids, kinds, statuses and short notes. A note that names a local path, such as an error message, is published with the path replaced.

</details>

## The morning report

![The morning report of the first unattended shift. It opens with "Good morning. One order had a twin." and a summary: 6 of 6 scenarios ran, 5 produced a duplicate or a stuck job, 4 of 5 Tirion repairs passed independent verification, 1 blocked. Below are the night in numbers and the list of what needs a person, with T07 blocked first and four cases ready for review.](docs/images/morning-report.png)

Each run ends with a report generated only from its exported files. It opens with what needs a person, lists every repair attempt, rejected ones included, with the checks they failed, and works offline, by keyboard and on a 360 px screen. Read [the first night's report](https://deja-queue.vercel.app/runs/night-20261219/report.html) or [the third shift's](https://deja-queue.vercel.app/runs/shift-20261221/report.html).

[**Read The Morning Edition**](https://deja-queue.vercel.app/morning-report/) for an editorial digest across the three qualifying shifts, with the difficult second night, the subsequent recovery in results, each shift's schedule, and links to the agent's original report and case receipts. Its numbers are assembled from the existing published artifacts at build time.

[![The Morning Edition's overview of the three qualifying shifts, including the two-to-one invoice comparison and its verified outcome counts](docs/images/morning-edition.jpg)](https://deja-queue.vercel.app/morning-report/)

## Results from the unattended runs

| Shift | When (UTC) | Slots succeeded | Repairs verified | Rechecks held | Evidence |
|---|---|---|---|---|---|
| [night-20261219](runs/night-20261219/NOTE.md) | 19 Dec, 11:46 to 18:46 | 21 of 21 | 4 of 5; T07 blocked | 15 of 15 | [log](runs/night-20261219/events.jsonl), [report](https://deja-queue.vercel.app/runs/night-20261219/report.html) |
| [shift-20261220](runs/shift-20261220/NOTE.md) | 20 Dec, 09:23 to 16:23 | 12 of 21; nine failed at their last agent step after Google refused the key | 3 of 5; T03 and T04 blocked | 15 of 15 | [log](runs/shift-20261220/events.jsonl), [report](https://deja-queue.vercel.app/runs/shift-20261220/report.html) |
| [shift-20261221](runs/shift-20261221/NOTE.md) | 21 Dec, 08:30 to 15:30 | 21 of 21 | 5 of 5 | 15 of 15 | [log](runs/shift-20261221/events.jsonl), [report](https://deja-queue.vercel.app/runs/shift-20261221/report.html) |

Each shift ran for 7.000 hours with one controller process and no restart. Across every published run:

- 30 crash experiments; 26 reproduced a duplicate or a stuck job on the original worker.
- 21 Tirion repairs passed independent verification, and the verifier rejected 10 wrong ones.
- 48 of 48 rechecks with new seeds held.
- 21 draft pull requests, each passed by SonarQube Cloud at its exact revision. None is merged.
- 4 pull-the-plug drills with the real agents: 0 finished steps and 0 Tirion calls repeated after a restart.

<details>
<summary>Every run, in order, with what went wrong</summary>

| Run | What happened | Evidence |
|---|---|---|
| First live attempt, 19 Dec | The investigator chose T03 and reproduced 2 invoices for one order. Tirion could not read the candidate checkout, because the project path contains non-ASCII characters, so the repair failed. The verifier blocked the case and ran nothing. | [t03-live-20261219](runs/t03-live-20261219/NOTE.md) |
| First verified repair, 19 Dec | Tirion changed only the worker, to send the logical operation id as the receiver's idempotency key. On the frozen case the original worker makes 2 invoices and the candidate 1. The candidate passes all seven controls; the original fails five. The candidate's own typecheck, tests and reproduction exit 0. | [t03-live-20261219b](runs/t03-live-20261219b/NOTE.md) |
| Pull-the-plug drill, 19 Dec | The controller's process tree was killed as verification started. `npm run resume` took over the dead controller's lock and finished the batch. No completed step ran again, and Tirion was not asked twice. | [drill-t04-20261219](runs/drill-t04-20261219/NOTE.md) |
| Rehearsal shift, 19 Dec | A 30-minute shift. T02 was reproduced and repaired, T05 showed no failure, and three rechecks of the T02 repair with new seeds held. 5 of 5 slots succeeded. | [preflight-shift-20261219](runs/preflight-shift-20261219/NOTE.md) |
| **Seven-hour unattended shift, 19 Dec** | 21 of 21 slots over 7.000 hours, with one controller and no restart. Five of six scenarios reproduced a duplicate. Tirion's repairs of T02, T03, T04 and T06 passed verification; for T02 and T04 that came on the one revision, after the verifier blocked a first attempt. T07 stayed blocked: the repairer misread it, and both of Tirion's attempts failed five controls. All 15 rechecks with new seeds held. | [night-20261219](runs/night-20261219/NOTE.md), [log](runs/night-20261219/events.jsonl) |
| T07 again, 20 Dec | With the clearer brief, the repairer named the missing key but suggested the delivery id. Tirion used it twice, and the verifier blocked both candidates. | [t07-live-20261220](runs/t07-live-20261220/NOTE.md) |
| T07 repaired, 20 Dec | The brief now states the receiver's request log, and the repairer reads the rules. Tirion keyed by the operation id, and the receiver refused the changed amount as a conflict: 1 invoice, and all seven controls passed. The workflow itself opened draft PR #8 and waited for SonarQube Cloud's gate before calling it ready for review. | [t07-live-20261220b](runs/t07-live-20261220b/NOTE.md) |
| Pull-the-plug drill on the release code, 20 Dec | Killed as verification started, then resumed by a new process. No finished step ran again, and Tirion was not asked twice. The resumed workflow opened draft PR #9, and SonarQube Cloud passed it before the verdict became ready for review. | [drill-t03-20261220](runs/drill-t03-20261220/NOTE.md) |
| **Second seven-hour unattended shift, 20 Dec** | 7.000 hours with one controller and no restart, now with SonarQube Cloud inside the workflow. T02, T06 and T07 were verified at the first attempt, and each passed SonarQube Cloud as a draft PR (#10–#12) during the night. T03 and T04 were blocked twice each: the repairer named `job.idempotencyKey`, a field the job does not have. All 15 rechecks held. From 13:23 UTC Google refused the project's Gemini key. The last nine slots failed at their final agent step, eight on that refusal and one on a network error, and the shift logged each and carried on. | [shift-20261220](runs/shift-20261220/NOTE.md), [report](runs/shift-20261220/report.html) |
| T03 and T04 after the job-fields fix, 20 Dec | The second shift had blocked both, because the repairer named a job field that does not exist. With the job's fields in the brief, Tirion's first attempt passed for each: 2 invoices become 1, and all seven controls pass. The workflow opened draft PRs #13 and #14, and SonarQube Cloud passed both. | [t03-t04-live-20261220](runs/t03-t04-live-20261220/NOTE.md) |
| Pull-the-plug drill on the hardened release, 21 Dec | On 791a650, the controller was killed two seconds into `verify`; a new controller took over its lock and resumed at `verify`. None of the five finished steps ran again, Tirion was not asked twice, and SonarQube Cloud passed draft PR #15 before the verdict became ready for review. | [drill-t03-20261221](runs/drill-t03-20261221/NOTE.md) |
| **Third seven-hour unattended shift, 21 Dec** | 7.000 hours on the hardened release, 616 events from one controller and no restart, 21 of 21 slots. Five of six scenarios reproduced the failure, and Tirion's first attempt was verified for all five, including T04 and T07, which earlier shifts had blocked. SonarQube Cloud passed each as draft PRs #16–#20 during the shift, and all 15 rechecks held. | [shift-20261221](runs/shift-20261221/NOTE.md), [report](runs/shift-20261221/report.html) |
| Blocked by our own test, 22 Dec | A drill on 6c52392 was killed and resumed with no finished step repeated, but the verifier blocked both of Tirion's correct T03 repairs: a supervisor-written test failed inside the candidate checkout, which has no `node_modules` of its own. The CI integration tests had failed the same way. The test was fixed in b09f053; the run is kept privately because its failing test output holds local paths. | [drill-t03-20261222b's note](runs/drill-t03-20261222b/NOTE.md) |
| **Live validation and pull-the-plug drill, 22 Dec** | On 60070ba, the release with the public lab, preflight passed and the real agents and Tirion reproduced and repaired T03. The controller was killed three seconds into `verify`; a new one took over its lock and resumed at `verify`, with none of the five finished steps repeated and no second Tirion call. Verification passed, including the candidate's own test suite, and the workflow opened draft PR #21. SonarQube Cloud analysed it only after the supervisor reopened it; the gate passed at the exact revision, and `npm run analyze` made the verdict ready for review. | [drill-t03-20261222b](runs/drill-t03-20261222b/NOTE.md) |

A candidate is never called ready for review without a passing SonarQube Cloud analysis of its exact revision. SonarQube Cloud was connected on 19 December, after the first runs and the first night shift. `npm run analyze` then published their seven verified candidates as draft pull requests #1 to #7. From 20 December the workflow publishes each verified candidate itself and waits for the gate before it decides, as it did for #8 to #21. None is merged.

SonarQube Cloud's first analysis of main found 39 issues: 5 bugs, 27 vulnerabilities and 7 code smells. Tirion fixed all of them, and the findings later analyses reported in new code: one on 20 December, one in the 21 December hardening code, two in the website code on 21 December, and eleven in the experiment lab on 22 December, each in a following commit. The twelfth lab finding was in the supervisor's own Vercel build script, and the supervisor fixed it. One more, on 22 December, was in OpenAI Codex's setup page (`typescript:S7727`), and Codex fixed it in its next commit. The gate failed twice: on 2622f9a, because of the lab's findings, and passed again on 60070ba once they were fixed; and on dae6d04, because of the setup page's finding, and passed again on d359fd2 two minutes later. SonarQube Cloud records no other change of the gate. [The before-and-after record](runs/sonarqube-main-20261220/NOTE.md) is read from SonarQube Cloud's API. [runs/README.md](runs/README.md) lists every exported run and where to start reading.

</details>

## How Tirion, Omega and SonarQube Cloud are used

**Tirion (Sonar)**

- **The builder.** 107 headless Tirion sessions (134 runs, counting resumed ones) from 18 to 22 December wrote the crew, the website and the public lab, one supervised task at a time, against acceptance tests written first. From commit 1b4c1fa, every code commit says what Tirion wrote and what the supervisor changed. [Seven of Tirion's own session records](runs/tirion-sessions/NOTE.md) are published.
- **Guardrails for the builder.** Deny rules in [`tirion-settings.toml`](tirion-settings.toml) refuse git writes, reading `.env` and any edit under `tests/`. The session records show refused attempts, after which Tirion fixed the code instead.
- **The runtime repair agent.** For each reproduced failure, the crew starts Tirion as a supervised Omega subagent in an isolated git worktree, with a request budget, a timeout and no shell, and only the worker file may change. When verification or SonarQube Cloud fails with actionable reasons, Tirion gets exactly one revision with that feedback.

![Tirion's own record of session sess_bbfbd3085cfbf0ca, exported with tirion sessions export: Tirion 0.5.0 in build mode on gemini-3-flash-preview, 2 turns over 12 minutes 50 seconds, the task file l5-lab-page.md, and Tirion's answer listing the files it changed, src/site/pages/lab.ts, src/site/client/lab.js and src/site/styles/site.css, with its typecheck and test results.](docs/images/tirion-session.png)

[Tirion's own record](https://deja-queue.vercel.app/runs/tirion-sessions/sess_bbfbd3085cfbf0ca.html) of the session that wrote the lab page, exported with `tirion sessions export --html`: its task, every tool call, the files it changed and its checks.

**Omega (Future AGI)**

- Three agents with separate roles, the investigator, the repairer and the verifier, in one `AgentWorkflowRunner` workflow per case, with branch and fallback edges for "bug confirmed, then repair" and for the one revision.
- Checkpoints written to disk atomically through `onEvent` before the next superstep, a file tool journal, `runner.resume`, and `withFileLock` as the controller lock, with takeover of a lock left by a dead controller.
- `retryOn` never retries a refused key, and an `onError` handler with an `"error"` edge records a failed explanation without losing the verdict.
- `scriptedModel` and `functionModel` drive the model-free tests and the keyless rehearsal.

**SonarQube Cloud**

- Main is analysed on every push with the default Sonar way quality gate, unchanged. The first analysis found 39 issues: 5 bugs, 27 vulnerabilities and 7 code smells, all since fixed ([record](runs/sonarqube-main-20261220/NOTE.md)). In all, SonarQube Cloud has closed 56 findings on main as fixed: Tirion fixed 54, the supervisor 1 in its own build script, and OpenAI Codex 1 in its setup page. The gate passes with 0 open issues.
- Each verified candidate becomes a draft pull request. The workflow waits for SonarQube Cloud's analysis of that pull request and accepts the candidate only when the analysed commit is the candidate's revision and the gate passed. A failed gate goes back to Tirion as feedback. All 21 draft pull requests passed at their exact revisions.

## The experiment lab

Déjà Queue can be used in two ways:

| | Public lab | Live workflow |
|---|---|---|
| Where | [deja-queue.vercel.app/lab](https://deja-queue.vercel.app/lab/), or `npm run lab` | The operator's machine |
| What runs | The crew's own experiment harness, on the original worker and on Tirion's published candidates | Omega's three agents on Gemini, Tirion writing the repair, the verifier and SonarQube Cloud |
| Needs | Nothing: no account, key or model | `GEMINI_API_KEY`, Tirion's own key, a SonarQube Cloud project |
| Leaves | A fresh result document, which the page draws and offers as JSON | A run folder under `runs/`, draft pull requests and a morning report |

A lab run is a real execution, not a replay of saved results. The page posts the request to `POST /api/lab/execute`, a Node 24 function on Vercel. The function calls `runScenario` from `src/experiments/scenarios.ts`, the function the crew's verifier calls: each delivery starts the worker as a new child process (`node --import tsx`), the harness owns a new SQLite receiver ledger in a temporary folder, and at the fault point it stops the worker's process, as in the crew's verification. "Run verification" runs the candidate's frozen case and the seven controls on both workers and compares the fresh verdicts with the recorded verification. It does not run the candidate's own test suite or call SonarQube Cloud, which take minutes; the page shows the recorded results of those instead.

The lab never runs code that a visitor sends, and it runs only reviewed files. [runs/lab-review-20261221](runs/lab-review-20261221/NOTE.md) lists the nine distinct worker files in Tirion's published candidates, three verified and six rejected, by git blob id and SHA-256. The lab rebuilds each candidate from its saved patch, checks the patch against the SHA-256 its repair recorded, and offers it only when the rebuilt file is one of the reviewed files. Requests are limited: a scenario from T01 to T07, a seed from 1 to 999, a listed candidate, a body of at most 2048 bytes, 20 executions a minute from one address, 2 at a time with up to 4 waiting, and 20 seconds per execution. The function holds no key and makes no call to GitHub, Google or SonarQube.

| Endpoint | What it returns |
|---|---|
| `GET /api/lab/scenarios` | The seven scenarios, as the harness defines them |
| `GET /api/lab/candidates` | Every reviewed candidate with its provenance: run, case, revisions, Tirion session, patch and its SHA-256, pull request, SonarQube Cloud result and recorded verification |
| `POST /api/lab/execute` | A `deja-queue/lab-result@1` document: an execution id, every delivery, receiver request and invoice of every run, and a summary |

```sh
curl -s https://deja-queue.vercel.app/api/lab/execute -H 'Content-Type: application/json' -d '{"action": "repair", "scenario": "T03", "seed": 1}'
```

The rate limit and the concurrency limit are kept in the function's memory, so they apply on each running instance of the function rather than across all of them.

## Run it yourself

Requirements: Node.js 24 (the receiver uses `node:sqlite`), git, and npm. Live runs also need [Tirion](https://tirioncode.com/docs/) with a provider profile, and a Gemini API key for the Omega agents. The tests need neither.

```powershell
npm ci
npm run typecheck
npm test                  # 284 unit tests; no network, no model
npm run test:integration  # campaign stages, the Omega workflow and the rehearsal, with a fake Tirion and a scripted crew (about 12 minutes on CI)
npm run reproduce         # the labelled faulty sample: prints "Reproduction invoice count: 2" and exits 1 on main
npm run replay -- --run t03-live-20261219b --case T03-s1   # rebuilds the recorded before and after from runs/, no model
npm run lab -- --action repair --scenario T03             # the public lab's repair test, on this machine
npm run build:vercel; npm run preview:vercel               # the website and the lab's API as Vercel serves them, on http://127.0.0.1:4174/
npm run test:browser:site                                  # every page and the whole lab journey in headless Edge or Chrome
```

GitHub Actions runs the typecheck, the unit tests, the website build and the labelled reproduction on Windows and Ubuntu for every push and pull request, and the integration tests on Windows for every push ([ci.yml](.github/workflows/ci.yml)). The unit tests include T15: the morning report is checked for offline use, keyboard use, narrow screens, contrast and leaked credentials, and every file under `runs/` is checked for credentials, local paths and changed hashes. They also build the Vercel output outside the repository and run the lab's function from it, with no key.

A live campaign:

```powershell
$env:GEMINI_API_KEY = '<your key>'            # read by the Omega agents; never stored or logged
$env:DQ_CANDIDATE_ROOT = 'D:\candidates'          # an ASCII folder for candidate checkouts; needed if your checkout path has non-ASCII characters
npm run preflight                                # checks everything, and asks Google once whether the key works, before any agent runs
npm run investigate -- --run my-run --scenarios T03
npm run shift -- --run my-night --hours 7        # the overnight schedule
npm run report -- --run my-run                    # runs/my-run/report.html, the morning report
npm run analyze -- --run my-run                   # SonarQube analysis of verified candidates, once connected
```

Choose **Begin setup** on the [website](https://deja-queue.vercel.app/) or open the [guided setup](https://deja-queue.vercel.app/#setup) directly. The full-screen guide covers prerequisites, installation, the offline experiment, live credentials, investigation and recovery. Each step provides copyable commands, and the last step opens the command center. The guide also links directly to the no-key experiment lab.

### The pull-the-plug test with the real agents

1. Start a batch: `npm run investigate -- --run plug-test --scenarios T04`.
2. The console prints one line per step, such as `11:55:37 b01 verify started`. When it prints that line (or at any moment), close the terminal, press Ctrl+C, or run `taskkill /PID <pid> /T /F`.
3. Run `npm run resume -- --run plug-test`.

The resumed batch prints `owner reclaimed: previous controller pid … had stopped` and `b01 resumed: next verify`, and starts at the step after the last saved checkpoint. Compare `runs/plug-test/events.jsonl` before and after: completed steps do not start again, the repair keeps its Tirion session, revision and diff hash, and the case has one receipt. `npm run resume` also continues an interrupted shift.

No Gemini key or Tirion at hand? Rehearse the same test with scripted agents and a scripted Tirion. Nothing else changes: the Omega workflow, checkpoints, tool journal, crash experiment and verification are real, and the run says it is a rehearsal on the console and in its log. A rehearsal ignores the publishing and SonarQube settings, so its canned repair never becomes a pull request.

```powershell
npm run investigate -- --run plug-rehearsal --scenarios T06 --rehearsal   # kill it when the console prints "b01 verify started"
npm run resume -- --run plug-rehearsal
```

`tests/integration/rehearsal-cli.test.ts` does exactly this, killing the controller once verification starts. The runs under `runs/` used real models; rehearsal runs are for trying the recovery yourself.

<details>
<summary>Configuration</summary>

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Key for the Omega agents (`google:` models). Required for live runs. |
| `DQ_AGENT_MODEL` | Omega agent model, default `google:gemini-3.5-flash-lite`. |
| `DQ_TIRION_PROFILE`, `DQ_TIRION_MODEL` | Tirion provider profile and model, default `google-2` and `gemini-3.5-flash-lite`. Tirion keeps its own key. |
| `DQ_TIRION_PATH` | Path to the Tirion executable, when it is not in the default install location. |
| `DQ_GIT_PATH` | Absolute path to git. Unset: the usual install location, else the first absolute PATH directory that holds git. git is never started by name. |
| `DQ_CANDIDATE_ROOT` | Folder for candidate checkouts. Tirion cannot work in a path with non-ASCII characters. A run records the folder in its private manifest when it starts, and its resume, report and export use that record, so the setting matters only when a run starts. For runs made before 21 December, the export finds the folder from the run's repair files. `npm run report` warns about any local path left in a public file and exits 1. |
| `DQ_SONAR_PROJECT_KEY`, `DQ_SONAR_HOST` | SonarQube Cloud project for candidate analysis; this repository's is `Aditya060806_deja-queue`. Unset: candidates stay `AWAITING_ANALYSIS`. |
| `DQ_PUBLISH_CANDIDATES=1` | Push each verified candidate to a `candidate/...` branch and open a draft pull request for analysis. Never force-pushed, never merged. |
| `SONAR_TOKEN` | Optional. Public SonarQube Cloud projects can be read without it. |

</details>

## Evidence

| What | Where |
|---|---|
| The first seven-hour unattended run | [events.jsonl](runs/night-20261219/events.jsonl) (596 events, one controller), [what happened](runs/night-20261219/NOTE.md), [morning report](https://deja-queue.vercel.app/runs/night-20261219/report.html) |
| The third shift, on the hardened release | [events.jsonl](runs/shift-20261221/events.jsonl) (616 events), [what happened](runs/shift-20261221/NOTE.md), [morning report](https://deja-queue.vercel.app/runs/shift-20261221/report.html) |
| The live validation and pull-the-plug drill of 22 December | [what happened](runs/drill-t03-20261222b/NOTE.md), [drill transcript](runs/drill-t03-20261222b/drill.log), [consoles before the kill](runs/drill-t03-20261222b/console-before-kill.log) and [after the resume](runs/drill-t03-20261222b/console-after-resume.log) |
| Draft repair pull requests, none merged | [#1 to #21](https://github.com/Aditya060806/deja-queue/pulls) |
| SonarQube Cloud | [the project](https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue), [the remediation record](runs/sonarqube-main-20261220/NOTE.md) |
| Tirion at work | [the commit history](https://github.com/Aditya060806/deja-queue/commits/main), [Tirion's own session records](runs/tirion-sessions/NOTE.md) |
| The worker files the lab may run | [runs/lab-review-20261221](runs/lab-review-20261221/NOTE.md) |
| Every exported run and where to start reading | [runs/README.md](runs/README.md) |
| Continuous integration | [GitHub Actions](https://github.com/Aditya060806/deja-queue/actions/workflows/ci.yml) |

## Technology stack

- TypeScript on Node.js 24 (strict, ESM, run through `tsx`), with `node:sqlite` for the receiver ledger and `node:test` for the tests.
- Omega 1.5.0 (`@future-agi/omega-core`) for the agents, workflows, checkpoints, tool journal, file lock and Tirion subagent supervisor. `omega-sdk` and `omega-memory` are installed, as the event setup asks, but not used.
- Tirion 0.5.0, as the builder and as the runtime repair agent.
- Gemini 3.5 Flash Lite and 3.1 Flash Lite on the Google AI free tier for the Omega agents and Tirion.
- SonarQube Cloud with automatic analysis, read through its web API.
- Git worktrees for isolated candidate checkouts, and the GitHub CLI for draft pull requests.
- GitHub Actions on Windows and Ubuntu.
- A website generated from `runs/` with no framework, with Apache ECharts 6.1 for the campaign charts and the Geist typeface, both served from the site itself.
- Vercel (Build Output API, one Node 24 function for the lab) and GitHub Pages as a static fallback.

## More screens

<table>
  <tr>
    <td width="50%"><a href="docs/images/landing.jpg"><img src="docs/images/landing.jpg" alt="The landing page with the headline One order. Two invoices., the buttons Begin setup and Explore dashboard, the link Run an experiment without setup, and the recorded ledgers: 2 invoices from the original worker and 1 from Tirion's repair."></a></td>
    <td width="50%"><a href="docs/images/lab-before.png"><img src="docs/images/lab-before.png" alt="The experiment lab before a run: the seven scenarios with T03 selected, seed 1, the selected candidate with its revisions, Tirion session, patch SHA-256 and SonarQube Cloud result, and the run buttons."></a></td>
  </tr>
  <tr>
    <td>The landing page, with the recorded ledgers of the original worker and of Tirion's repair.</td>
    <td>The lab before a run: the scenarios, the seed and the selected candidate's provenance.</td>
  </tr>
</table>

![The full-screen guided setup on step one of six, showing progress, step navigation, tool-check terminal commands, the copy control and Continue.](docs/images/setup-guide.png)

[Open the guided setup](https://deja-queue.vercel.app/#setup) and continue through the six steps, or skip directly to the lab or dashboard.

<img src="docs/images/dashboard-mobile.png" alt="The command center on a phone: the campaign switch on the third unattended shift, its title and window, and the four numbers in a two-by-two grid." width="280">

The command center on a 390 px phone. Every page is checked by keyboard at 360, 720 and 1440 px.

Screenshots were captured from production on 23 December, including the welcome page and full-screen setup at commit `099c812`, in fresh browser profiles. The lab image follows a fresh experiment and repair test. Reproduce the captures with [`tests/browser/screenshots.ts`](tests/browser/screenshots.ts).

<details>
<summary>Repository layout</summary>

| Path | What it holds |
|---|---|
| `src/worker/child-worker.ts` | The labelled faulty sample worker: the only file a repair may change |
| `src/worker/reservation-worker.ts` | The second labelled faulty sample, for the reservation job (T14) |
| `src/worker/invoice-worker.ts`, `src/receiver/`, `src/experiments/` | Trusted harness: worker process control and fault injection, the receiver ledger, the T01–T07 and R01–R07 scenarios |
| `src/repair/` | Candidate checkouts, the path allowlist, the Tirion task and the supervised Tirion subagent, candidate publishing |
| `src/verify/` | Verdict rules, evidence and suite checks, the verification-file manifest, the SonarQube Cloud client |
| `src/workflows/` | Omega agents, the campaign and recheck workflows, stages, analysis, the durable runner, the shift, replay |
| `src/report/`, `src/cli/` | Morning report and the command line |
| `src/lab/` | The public experiment lab: the catalog of reviewed candidates, the engine around the harness, the HTTP API and `npm run lab` |
| `src/site/` | The framework-free website generated from `runs/`, with interactive ECharts campaign views and local styles and fonts |
| `src/deploy/vercel.ts`, `scripts/` | The Vercel build (Build Output API) and the local servers that preview it |
| `tests/`, `tests/integration/`, `tests/fixtures/`, `tests/browser/` | Unit tests, end-to-end tests with a fake Tirion and a scripted crew, and the browser checks |
| `runs/` | Sanitized public evidence of real runs |
| `.private/` | Ignored: databases, checkouts, raw logs, private run state |

</details>

<details>
<summary>Scenarios, and a second job</summary>

Every experiment starts from a fresh ledger. Order A is 12,500 minor units; the operation id stays the same across retries and each delivery gets its own id.

| Id | Experiment | The original worker |
|---|---|---|
| T01 | Deliver A once | 1 invoice |
| T02 | Deliver A twice | 2 invoices |
| T03 | Stop the worker after the receiver commits, before the acknowledgement; deliver again | 2 invoices |
| T04 | The receiver commits, the reply is lost; deliver again | 2 invoices |
| T05 | Stop the worker before the write; deliver again | 1 invoice |
| T06 | Deliver A, then a distinct order B, then A again | 3 invoices |
| T07 | Reuse A's operation with another amount | 2 invoices, no conflict |

A trigger that was not observed makes the case inconclusive; a harness timeout never counts as proof.

### A second job: warehouse reservations (T14)

The same harness, receiver and crash points run a second job. A warehouse holds 10 units of `SKU-1`, and each reservation takes 3. R01–R07 mirror T01–T07: on a correct worker one reservation leaves 7 units, every retry of it still leaves 7, a distinct second reservation leaves 4, and reusing the key with another quantity is a conflict. The labelled faulty sample `src/worker/reservation-worker.ts` sends no key, so a plain redelivery or a crash after commit leaves 4 units for one order. `tests/reservation.test.ts` runs every case on both workers.

Adding the job took four pieces, none of them in the crew: the effect and its key contract in the receiver (`src/receiver/ledger.ts`), a worker that speaks the harness protocol, one message handler in the harness with the same crash points (`src/worker/invoice-worker.ts`), and the scenario matrix with its expected effects and final state (`src/experiments/reservations.ts`). The crew does not investigate reservations yet. That needs the investigator's scenario list, the verifier's controls and the repair's allowed path to take the job into account; today they are written for invoices.

</details>

## Limitations

- The target is a local sample with deliberately faulty workers and an in-process receiver that supports idempotency keys. It shows the method; it is not a claim that any real queue is safe.
- The crew investigates and repairs the invoice job only; the reservation job runs on the harness and in the tests, not yet in the overnight shift.
- Concurrent deliveries of the same operation are not tested.
- Live runs use free-tier Gemini models; a daily quota can end a repair early, which is recorded as a failed repair, never as a pass.
- The three fixes of 21 December (a failed explanation no longer fails its slot, preflight asks Google whether the key works, and a run remembers its candidate folder) are covered by unit and integration tests. The third shift and the drill of 21 December ran on that code; no agent call failed after its retry during the shift, so the explanation route was not exercised live.
- Candidate analysis needs `DQ_SONAR_PROJECT_KEY` and `DQ_PUBLISH_CANDIDATES=1`, because SonarQube Cloud analyses a candidate only as a pull request. The first night shift ran before the project was connected, so its candidates were analysed after it ended.
- The public lab runs only the published candidates, all of which change `src/worker/child-worker.ts`; a visitor cannot submit a patch. Its verification runs the frozen case and the seven controls, not the candidate's own test suite or a new SonarQube Cloud analysis, and it says so. Its rate limits are kept per function instance. GitHub Pages has no lab server, so its lab page links to Vercel.
- Nothing on the website starts a live run with the agents: that would spend the operator's keys and quota for anonymous visitors. The live workflow is run from a terminal, and the website shows what it published.

## Cost

All model use ran on the Google AI free tier: $0. The website and the lab's function run on Vercel's free Hobby plan, and GitHub Pages and GitHub Actions on GitHub's free tier. The first verified repair took 21 Tirion model requests and three Omega agent calls.

## How it was built (AI disclosure)

- **Tirion** (Sonar) is the primary builder. Headless Tirion sessions, one supervised task at a time, wrote the application code:
  - the worker harness, scenarios and receiver contract;
  - the verdict rules, candidate handling and the Tirion worker;
  - the campaign stages, the SonarQube client, the Omega workflow, the runner, the CLI and the shift scheduling;
  - the reservation job, the shift's resume cap, and the fixes for the first 40 SonarQube Cloud findings on main;
  - the brief's request log and job fields, the console progress lines, the report's attempt history, pull requests and slots, and a first draft of the report's new sections;
  - on 21 December, the three hardening fixes: the model-failure classifier and the error routes for a failed explanation, the preflight key check, and the run's saved candidate folder with the export check, plus a SonarQube finding in that code;
  - on 21 December, the website: the data manifest read from `runs/`, the page shell, the stylesheet, every page, the three browser scripts, the static build and the preview server, and the two SonarQube findings in it (its final visual refinement on 22 December was by OpenAI Codex, below);
  - on 21 and 22 December, the public experiment lab: the catalog that rebuilds and checks each candidate, the engine around the harness, the HTTP API, the command line, the lab page and its browser script, and the fixes for eleven SonarQube findings in it.

  Most sessions ran on Gemini 3.1 Flash Lite or 3.5 Flash Lite. A few turns ran on models that Google served as 3.5 Flash Lite (Gemini 2.5 Flash and `gemini-flash-lite-latest`), on Gemini 3 Flash, and on `gemini-flash-latest`, served as Gemini 3.8 Flash. At runtime, Tirion is also the repair agent the crew calls, on Gemini 3.5 Flash Lite.
- **Omega** (Future AGI) is the runtime framework: the three agents, the workflows, the durable checkpoints, the tool journal and the controller lock. Omega's agents run on Gemini 3.5 Flash Lite.
- **Gemini** (Google), on the free tier, is the model behind every Tirion session and every Omega agent.
- **Claude, through Kiro**, supervised the Tirion sessions. It wrote each task prompt, reviewed every change, and wrote the acceptance tests, test fixtures, CI workflow, browser checks, evidence notes and documentation. Where review found defects, it made integration corrections and, for some modules, rewrote Tirion's draft. The commit messages say which, notably `runVerify`, the receipt sanitizer, the analysis polling, the controller lock, the shift loop, the rehearsal mode and the report's new sections (the night in numbers, the attempt list, the SonarQube column and the slot list). After Google stopped accepting the key on 20 December, it also made the one-line key pattern in the publisher that Tirion could not. On 21 December it stopped two Tirion sessions that edited files outside their task, one of them an acceptance test after a refused `git checkout` of it, reverted those edits, and added the `Edit(tests/**)` deny rule; later that day it added a deny rule for `git add` after a website session staged a file. For the website and the lab it wrote the acceptance tests and browser checks, made the layout and wording fixes the commits list, and rewrote the lab API's request handler and the request parser after two Tirion sessions left them broken. It wrote the Vercel build (`src/deploy/vercel.ts`) and its local server itself, when Google's free quota for every available model had run out or the model did not answer. On 22 and 23 December it ran the live validation drill, fixed one of its own tests that blocked correct repairs inside candidate checkouts (b09f053), restored narrow-screen styles, fixed the phone header padding (0170b77), and wrote `tests/browser/screenshots.ts`, which takes this README's screenshots from the production site. On 23 December it gave its lab tests a two-minute deadline after a slow Windows runner missed the deployed lab's 20 seconds.
- **ChatGPT and OpenAI Codex** (OpenAI) were used for ideation, competitive evaluation, planning, documentation and supervisory guidance. Codex also helped with dependency setup and the early documentation. On 22 and 23 December, OpenAI Codex, running GPT-6, made the final visual refinement of the website (commits 6620ce4, 31326dd, dae6d04, d359fd2 and 1ccd37c): the typography, palette and art direction, the Apache ECharts campaign charts, the self-hosted Geist typeface, the lab's visual comparison of invoice counts, the step-by-step setup guide on the landing page, and the landing page's hero image, an archival-architecture picture the participant selected, made with an image-generation tool. It did not change the crew, the lab's engine or the evidence.
- OpenAI Codex also implemented the full-screen six-step onboarding and the dashboard handoff in `099c812` and verified them on the deployed site. In `af574bb` it documented the guided setup in this README, added a check to the screenshot script and refreshed all eleven screenshots from the deployed `099c812`.
- OpenAI Codex built The Morning Edition, a presentation layer for the existing qualifying run reports and their published receipts. The historical execution artifacts and agent-generated reports are preserved.
- **Kiro Crew** helped with the initial Git and tool setup.

Do not put keys in the repository; `.env.example` lists the variable names only. Public evidence under `runs/` is sanitized: no keys, worktree paths or personal folders.

## Project documents

[Product requirements](PRD.md) · [Design](DESIGN.md) · [Technical rules](TECH-RULES.md) · [Verification plan](TEST-PLAN.md) · [Checklist](todo.md) · [Submission guide](SUBMISSION.md)

## License

MIT. See [LICENSE](LICENSE).
