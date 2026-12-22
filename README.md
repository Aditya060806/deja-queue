# Déjà Queue

[![ci](https://github.com/Aditya060806/deja-queue/actions/workflows/ci.yml/badge.svg)](https://github.com/Aditya060806/deja-queue/actions/workflows/ci.yml) [![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=Aditya060806_deja-queue&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue)

**One order. Two invoices. What happened between them?**

Déjà Queue is a night-shift crew for one boring, dangerous chore: finding background jobs that repeat a side effect after a crash and a retry. Omega agents run controlled crash experiments against a worker, hand each reproduced failure to Tirion for a narrow repair in an isolated checkout, and accept the repair only after an independent verifier replays the frozen evidence. Nothing is merged. A person reads the morning receipt and decides.

Built for the [Night Shift hackathon](https://www.wemakedevs.org/hackathons/nightshift) with Tirion (Sonar) and Omega (Future AGI).

## Why a successful retry can be dangerous

A worker creates an invoice through a payment service, then crashes before it acknowledges the job. The queue sees an unfinished job and delivers it again. The second delivery succeeds too, so every dashboard is green, and the customer now has two invoices. The same window opens when the service commits but its reply is lost.

A retry is safe only when the receiver can recognise a repeat of the same logical operation. The sample worker in this repository (`src/worker/child-worker.ts`, deliberately faulty and labelled as such) sends no idempotency key, so every redelivery creates a new invoice.

## Start here

- **Run it in your browser, with no account or key:** [deja-queue.vercel.app/lab](https://deja-queue.vercel.app/lab/). Choose T03, press "Run experiment" and the server runs the crash experiment now: the original worker leaves 2 invoices for one order. "Test repair" runs Tirion's verified candidate on a fresh ledger and leaves 1; "Run verification" replays the frozen case and the seven controls on both workers. Rejected candidates can be run too, to see why the verifier refused them ([how the lab works](#the-experiment-lab)).
- **The website:** [deja-queue.vercel.app](https://deja-queue.vercel.app/) is built only from the files in `runs/`: the [command center](https://deja-queue.vercel.app/dashboard/), the [workflow explorer](https://deja-queue.vercel.app/workflows/), every [incident](https://deja-queue.vercel.app/incidents/), the [recovery drills](https://deja-queue.vercel.app/recovery/) and every morning report. [GitHub Pages](https://aditya060806.github.io/deja-queue/) serves the same pages as a fallback, without the lab's server.
- **The qualifying unattended run:** the first seven-hour shift. Read [its log](runs/night-20261219/events.jsonl): 596 events from one controller, with no restart. Then [what happened](runs/night-20261219/NOTE.md) and [its morning report](https://deja-queue.vercel.app/runs/night-20261219/report.html). Two more seven-hour shifts followed: [the second](runs/shift-20261220/NOTE.md) ran SonarQube Cloud inside the workflow and records the nine slots that failed after Google refused the key, and [the third](runs/shift-20261221/NOTE.md), on the hardened release, ran 21 of 21 slots with every repair verified at the first attempt.
- **How it works:** [the architecture](#how-it-works): the agents, the verifier and what it rejects, and how the work survives a restart.
- **A repair receipt:** [T04 in the night report](https://deja-queue.vercel.app/runs/night-20261219/report.html#case-T04-s1). The verifier rejected Tirion's first attempt, and the revision passed. Every receipt's files are under `runs/<run>/cases/<case>/`.
- **Tirion at work:** from commit 1b4c1fa on the evening of 18 December, every code commit in the [history](https://github.com/Aditya060806/deja-queue/commits/main) says what Tirion wrote, or that the supervisor wrote the change, and most name the Tirion session. The five code commits before it do not say who wrote them. [Seven of Tirion's own session records](runs/tirion-sessions/NOTE.md) show it fixing SonarQube findings, changing the crew, hardening it on 21 December, building the public lab, and repairing T07 at the crew's request.
- **SonarQube Cloud:** [the project](https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue). Tirion fixed the 39 findings of the first analysis of main, and SonarQube Cloud shows each one closed ([record](runs/sonarqube-main-20261220/NOTE.md)). Draft pull requests [#1](https://github.com/Aditya060806/deja-queue/pull/1) to [#21](https://github.com/Aditya060806/deja-queue/pull/21) are the verified repairs. SonarQube Cloud passed each one at its exact revision, and none is merged.
- **Recovery:** [the live validation of 22 December](runs/drill-t03-20261222b/NOTE.md), a pull-the-plug drill with the real agents and Tirion on the release with the lab (60070ba), and the [recovery trace](https://deja-queue.vercel.app/recovery/). To pull the plug yourself, with no key, run `npm ci`, then `npm run investigate -- --run plug --scenarios T06 --rehearsal`. Close the window when it prints `b01 verify started`, then run `npm run resume -- --run plug` ([details](#the-pull-the-plug-test)).
- **Reproduce it locally, with no key:** `npm run reproduce` shows the duplicate (2 invoices, exit 1 as labelled), `npm run lab -- --action repair --scenario T03` runs the lab's repair test, and `npm run replay -- --run night-20261219 --case T03-s1` rebuilds a repair from its saved files ([all commands](#run-it-yourself)).

## What the crew found and fixed (real runs)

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

SonarQube Cloud's first analysis of main found 39 issues: 5 bugs, 27 vulnerabilities and 7 code smells. Tirion fixed all of them, and the findings later analyses reported in new code: one on 20 December, one in the 21 December hardening code, two in the website code on 21 December, and eleven in the experiment lab on 22 December, each in a following commit. The twelfth lab finding was in the supervisor's own Vercel build script, and the supervisor fixed it. The gate failed once, on 2622f9a, because of the lab's findings, and passed again on 60070ba once they were fixed; SonarQube Cloud records no other change of the gate. [The before-and-after record](runs/sonarqube-main-20261220/NOTE.md) is read from SonarQube Cloud's API. [runs/README.md](runs/README.md) lists every exported run and where to start reading.
## How it works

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

### Durable execution

- Each batch is an Omega `AgentWorkflowRunner` run. Every checkpoint is written to disk atomically before the next superstep starts, as in Omega's crash-safe recipe.
- Tool steps go through Omega's file tool journal, and every stage function returns what it saved, so a resumed step cannot repeat a finished effect. A Tirion call interrupted mid-flight is reconciled from its saved session and result files, or marked indeterminate and blocked rather than repeated.
- One controller owns a run through Omega's `withFileLock`; a lock left by a controller that died is taken over and logged as `owner.reclaimed`.
- An agent call that fails is sorted into a refused key, a rate limit, a network failure or a provider error, and Omega's `retryOn` never retries a refused key. When the closing explanation of a batch or a recheck still fails, an `onError` handler and an `"error"` edge route it to a step that records that the explanation is unavailable, and why. The verdict, the receipt and the slot's result stand; a recheck's slot note reads, for example, "recheck HELD; explanation unavailable (authentication)". The second shift ran before this change: nine of its slots failed at that step after Google refused the key.
- A shift resumes an interrupted batch in its next slot. A batch that fails on two resumes (a damaged checkpoint, for example) is abandoned with its last error, logged as `batch.abandoned`, and the shift moves on.
- Every step, wait, failure and resume is appended to `runs/<run>/events.jsonl` with ids, kinds, statuses and short notes. A note that names a local path, such as an error message, is published with the path replaced.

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
$env:DQ_CANDIDATE_ROOT = 'D:\dq-work\candidates'  # only if your checkout path has non-ASCII characters
npm run preflight                                # checks everything, and asks Google once whether the key works, before any agent runs
npm run investigate -- --run my-run --scenarios T03
npm run shift -- --run my-night --hours 7        # the overnight schedule
npm run report -- --run my-run                    # runs/my-run/report.html, the morning report
npm run analyze -- --run my-run                   # SonarQube analysis of verified candidates, once connected
```

### The pull-the-plug test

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

### Configuration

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

## Repository layout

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

## Scenarios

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

All model use so far ran on the Google AI free tier: $0. The website and the lab's function run on Vercel's free Hobby plan, and GitHub Pages and GitHub Actions on GitHub's free tier. The first verified repair took 21 Tirion model requests and three Omega agent calls.

## How it was built (AI disclosure)

- **Tirion** (Sonar) is the primary builder. Headless Tirion sessions, one supervised task at a time, wrote the application code:
  - the worker harness, scenarios and receiver contract;
  - the verdict rules, candidate handling and the Tirion worker;
  - the campaign stages, the SonarQube client, the Omega workflow, the runner, the CLI and the shift scheduling;
  - the reservation job, the shift's resume cap, and the fixes for all 40 SonarQube Cloud findings on main;
  - the brief's request log and job fields, the console progress lines, the report's attempt history, pull requests and slots, and a first draft of the report's new sections;
  - on 21 December, the three hardening fixes: the model-failure classifier and the error routes for a failed explanation, the preflight key check, and the run's saved candidate folder with the export check, plus a SonarQube finding in that code;
  - on 21 December, the website: the data manifest read from `runs/`, the page shell, the stylesheet, every page, the three browser scripts, the static build and the preview server, and the two SonarQube findings in it;
  - on 21 and 22 December, the public experiment lab: the catalog that rebuilds and checks each candidate, the engine around the harness, the HTTP API, the command line, the lab page and its browser script.

  Most sessions ran on Gemini 3.1 Flash Lite or 3.5 Flash Lite; some on Gemini 2.5 Flash, which Google served as 3.5 Flash Lite, and two on Gemini 3 Flash. At runtime, Tirion is also the repair agent the crew calls, on Gemini 3.5 Flash Lite.
- **Omega** (Future AGI) is the runtime framework: the three agents, the workflows, the durable checkpoints, the tool journal and the controller lock. Omega's agents run on Gemini 3.5 Flash Lite.
- **Gemini** (Google), on the free tier, is the model behind every Tirion session and every Omega agent.
- **Claude, through Kiro**, supervised the Tirion sessions. It wrote each task prompt, reviewed every change, and wrote the acceptance tests, test fixtures, CI workflow, browser checks, evidence notes and documentation. Where review found defects, it made integration corrections and, for some modules, rewrote Tirion's draft. The commit messages say which, notably `runVerify`, the receipt sanitizer, the analysis polling, the controller lock, the shift loop, the rehearsal mode and the report's new sections (the night in numbers, the attempt list, the SonarQube column and the slot list). After Google stopped accepting the key on 20 December, it also made the one-line key pattern in the publisher that Tirion could not. On 21 December it stopped two Tirion sessions that edited files outside their task, one of them an acceptance test after a refused `git checkout` of it, reverted those edits, and added the `Edit(tests/**)` deny rule; later that day it added a deny rule for `git add` after a website session staged a file. For the website and the lab it wrote the acceptance tests and browser checks, made the layout and wording fixes the commits list, and rewrote the lab API's request handler and the request parser after two Tirion sessions left them broken. It wrote the Vercel build (`src/deploy/vercel.ts`) and its local server itself, when Google's free quota for every available model had run out or the model did not answer.
- **ChatGPT and OpenAI Codex** (OpenAI) were used for ideation, competitive evaluation, planning, documentation and supervisory guidance. Codex also helped with dependency setup, the early documentation and the final visual refinement of the website, including the data-driven Apache ECharts graphs and the self-hosted Geist typeface.
- **Kiro Crew** helped with the initial Git and tool setup.

Do not put keys in the repository; `.env.example` lists the variable names only. Public evidence under `runs/` is sanitized: no keys, worktree paths or personal folders.

## Project documents

[Product requirements](PRD.md) · [Design](DESIGN.md) · [Technical rules](TECH-RULES.md) · [Verification plan](TEST-PLAN.md) · [Checklist](todo.md) · [Submission guide](SUBMISSION.md)

## License

MIT. See [LICENSE](LICENSE).
