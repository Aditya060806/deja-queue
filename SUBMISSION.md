# Night Shift | Submission package

Checked against the [overview, judging](https://www.wemakedevs.org/hackathons/nightshift) and [rules](https://www.wemakedevs.org/hackathons/nightshift/rules) on 21 December 2026:

- **Rules:** a public repository with an open-source license, a README and no secrets. The project is built with Tirion, and its agents run on Omega. Code, agents and the SonarQube project are created during the event. Faked logs, staged demos or recycled projects mean disqualification.
- **Gate:** the main branch passes the event's SonarQube quality gate, which may not be changed or weakened.
- **Unattended run:** at least 6 unattended hours in a row, with a log whose timestamps show it.
- **Video:** 3 minutes or less. It must show Tirion building the project, the agents at work and the pull-the-plug test. For the top finalists, the judges run the pull-the-plug test themselves.
- **Feedback:** the short form on Tirion and Omega.
- **Deadline:** submissions close on 23 December 2026 at 11:59 PM IST. Our internal target is 8 PM IST.

## Copy-ready answers

Each answer below can be pasted into the form as it stands. Every number in them comes from the files linked under "Evidence".

**Project title:** Déjà Queue

**One-line pitch:** One order, two invoices: a night-shift crew of Omega agents that finds retries that repeat a side effect, has Tirion repair the worker, and accepts a repair only when independent tests and SonarQube Cloud pass its exact revision.

**Project description:**

> Déjà Queue is a night-shift crew for one boring, dangerous chore: finding background jobs that repeat a side effect after a crash and a retry.
>
> Three Omega agents with separate jobs drive it. An investigator picks the next crash experiment against a deliberately faulty invoice worker: the worker stops after the receiver commits, the reply is lost, or the job is delivered twice. Each reproduced failure is frozen with its inputs and hashes. A repairer agent turns the recorded facts into a brief for Tirion, which edits only the worker, in an isolated git checkout. Independent code replays the frozen case on the original and the candidate. It runs seven control scenarios on both, including a crash before the write and a second legitimate order, and the candidate's own test suite. It also checks that no protected file or saved evidence changed. A candidate that passes is pushed as a draft pull request, and its verdict waits for SonarQube Cloud's analysis of that exact revision. Nothing is merged.
>
> The shift runs for hours on Omega's durable workflows, with checkpoints written before each step, a tool journal and a controller lock. Kill it in the middle of verification, and it resumes at the same step without repeating finished work or asking Tirion twice. The morning report leads with what needs a person and admits what failed.
>
> Results:
> - A seven-hour unattended run of 21 slots, with one controller and no restart. Five of six crash scenarios reproduced a duplicate, and four repairs were verified and passed 15 rechecks with new seeds.
> - A second seven-hour run with SonarQube Cloud inside the workflow: three repairs verified and passed as draft pull requests during the shift, and two blocked. When Google stopped accepting the model key in the afternoon, the shift logged each failed slot and kept going to its planned end.
> - Wrong repairs rejected, then fixed: the verifier blocked ten. Twice its feedback was enough for Tirion's one revision to pass. After the other eight the brief was improved, and the next run's repair passed.
> - Fourteen draft pull requests, each passed by SonarQube Cloud at its exact revision.
> - All 39 findings of SonarQube Cloud's first analysis of main fixed by Tirion, and the two that later analyses reported.
> - Hardened afterwards by Tirion: a failed agent explanation can no longer fail a finished recheck, preflight asks Google whether the key works, and every run remembers where its checkouts live, so its evidence exports cleanly.
>
> Built with Tirion, run on Omega, models on the Gemini free tier: $0.

**Problem and solution:**

> A worker creates an invoice through a payment service, then crashes before it acknowledges the job. The queue delivers the job again, the retry succeeds, and the customer has two invoices while every dashboard stays green. The same happens when the service commits but its reply is lost. Payment APIs offer idempotency keys for exactly this reason, but the worker has to send one, and crash-after-commit paths are rarely tested.
>
> Déjà Queue runs those crash experiments unattended against a real worker and receiver. It freezes each reproduced duplicate as evidence and has Tirion repair the worker in an isolated checkout. A repair is accepted only when independent code replays the evidence and the controls and SonarQube Cloud passes the exact revision. In the morning, a person gets a draft pull request and a report.

**What makes it original:**

> - Evidence first. The crew proves the failure before anyone writes a fix, and deterministic code, not a model, judges the fix against that frozen evidence.
> - Rejected repairs are part of the product. The report lists every wrong attempt and the checks it failed, ten so far, and the verifier's reasons go back to Tirion for one revision.
> - A crash-safe crew for crash-and-retry bugs: it survives its own pulled plug, and that test is in its test suite.
> - A model-free rehearsal lets anyone, judges included, pull the plug with no key.

**Tirion integration:**

> - The builder. 65 headless development sessions from 18 to 21 December (`tirion --prompt` with result files, session ids and request limits), one supervised task at a time, with the acceptance tests written first. From commit 1b4c1fa, every code commit says what Tirion wrote and what the supervisor changed, and five of Tirion's own session records are published.
> - Guardrails for the builder. Deny rules in `tirion-settings.toml` refuse `git commit`, `push`, `reset`, `checkout`, `restore`, `clean` and `stash`, reading `.env`, and, since 21 December, any edit under `tests/`. The next session that tried to edit a test was refused and fixed the code instead.
> - The runtime repair agent. The crew starts Tirion as a supervised Omega subagent in an isolated git worktree, with deny rules, a request budget and a timeout. The verifier then checks that only the worker changed.
> - One revision. When verification or SonarQube Cloud fails with actionable reasons, Tirion gets those reasons for exactly one more attempt.
> - Quality. Tirion fixed all 39 findings of SonarQube Cloud's first analysis of main, and one more found later.

**Omega integration:**

> - Three agents with separate roles: investigator, repairer and verifier. Every code change is handed to Tirion.
> - Each batch is an `AgentWorkflowRunner` run, with branch and fallback edges for "bug confirmed, then repair" and for the one revision.
> - Failure handling. `retryOn` never retries a refused key. When an agent's closing explanation still fails, an `onError` handler and an `"error"` edge route it to a step that records why, so the verdict and the slot's result stand. In the second shift, before this fix, nine slots failed at that step.
> - Durability. Every checkpoint is written to disk atomically, through `onEvent`, before the next superstep. A file tool journal records each tool step, and `runner.resume` continues an interrupted batch without repeating a finished step. A controller lock takes over from a controller that died.
> - A shift scheduler decides each 20-minute slot from saved files: investigate each scenario, refresh SonarQube analyses, then recheck verified candidates with new seeds.
> - Model-free tests and the rehearsal use Omega's `scriptedModel` and `functionModel`.

**SonarQube integration:**

> - Main: imported on 19 December with automatic analysis and the default Sonar way gate, unchanged. The first analysis found 39 issues: 5 bugs, 27 vulnerabilities and 7 code smells. Tirion fixed all of them and the two that later analyses reported. Main now has 0 open issues and 0 security hotspots, with A ratings, on 5,973 lines of code.
> - Candidates: each verified candidate is pushed as a draft pull request. The analysis stage reads SonarQube Cloud's result for that pull request and accepts it only when the analysed commit is the candidate's revision and the gate passed. A failed gate goes back to Tirion as feedback for its one revision; that path is unit-tested, and every live candidate so far passed.
> - 14 of 14 draft pull requests passed at their exact revisions.

**Technical architecture:**

> - A harness runs the worker as a child process over IPC against a receiver ledger in `node:sqlite` that supports idempotency keys, with three fault points: after the commit, a lost reply, and before the write.
> - An Omega workflow per batch: investigate, experiment, plan the repair, repair with Tirion, verify, analyse, an optional one revision, then explain and write the receipt. A second workflow rechecks verified candidates.
> - A deterministic verifier compares the original and the candidate on the frozen case and seven controls, runs the candidate's own typecheck, tests and reproduction, and checks protected paths and saved hashes.
> - SonarQube Cloud through its web API, and `gh` for draft pull requests.
> - A shift scheduler, a static offline morning report built only from exported files, and an offline replay of any saved case.

**Autonomous execution evidence:**

> - Qualifying run, `night-20261219`: 11:46:18 to 18:46:19 UTC on 19 December (7.000 hours). One controller wrote 596 events with no gap and no restart, and 21 of 21 slots succeeded.
> - Second run, `shift-20261220`: 7.000 hours, 524 events from one controller, no restart, with SonarQube Cloud inside the workflow. 12 of 21 slots succeeded. The other nine failed at their last step, an agent's explanation, after Google refused the model key; their rechecks had run and saved their results, and all held.
> - Two real pull-the-plug drills, `drill-t04-20261219` and `drill-t03-20261220`, resumed with 0 repeated steps and no second Tirion call.

**Developer benefits:**

> - It finds a class of bug that ordinary tests miss, crash after commit, lost reply and duplicate delivery, before customers do.
> - It hands over a draft pull request with its evidence: the frozen case, invoice counts before and after, seven controls, the SonarQube result and a replay command that works offline.
> - It never merges. The morning report starts with what needs a person and admits what failed.
> - It costs nothing to run on free-tier models.

**Technology stack:** TypeScript on Node.js 24 (strict, ESM, run through `tsx`), `node:sqlite` and `node:test`. Omega 1.5.0 (`@future-agi/omega-core`: agents, workflows, checkpoints, tool journal, file lock and the Tirion subagent supervisor; `omega-sdk` and `omega-memory` are installed, as the event setup asks, but not used). Tirion 0.5.0. SonarQube Cloud. Gemini 3.5 Flash Lite and 3.1 Flash Lite on the free tier. Git worktrees for isolated checkouts, the GitHub CLI for draft pull requests, GitHub Actions on Windows and Ubuntu, and GitHub Pages.

**Limitations:**

> - The target is a local sample with deliberately faulty workers and an in-process receiver. It shows the method; it is not a claim that any real queue is safe.
> - The crew investigates the invoice job only. A second job, warehouse reservations, runs on the same harness and tests but not yet in the shift.
> - Concurrent deliveries of the same operation are not tested.
> - Free-tier models can hit a quota, which is recorded as a failure, never as a pass. In the second shift, a refused key made nine recheck slots fail at their explanation step although their results were saved.
> - The three fixes of 21 December, for those nine slots, for a preflight that did not check the key with Google, and for the candidate folder's path in exports, are covered by unit and integration tests and by an export of the two shifts' saved files. No live shift has run on them yet, because the Omega agents' key is still refused.

**AI tool disclosure:**

> Tirion (Sonar) is the primary builder: 65 headless sessions wrote the application code, and Tirion is the crew's repair agent at runtime. Omega (Future AGI) runs the three agents. Gemini models on the free tier power both. Claude, through Kiro, supervised Tirion: it wrote the task prompts and the acceptance tests, reviewed every change, wrote the evidence notes and documents, and rewrote parts of some Tirion drafts; the commit messages say which. ChatGPT and OpenAI Codex were used for ideation, competitive evaluation, planning, documentation and supervisory guidance, and Codex helped with dependency setup. Kiro Crew helped with the initial Git and tool setup. The full list is in the README.

**Demo video description (for the upload):**

> Déjà Queue, for the Night Shift hackathon (Sonar and Future AGI). One order, two invoices: Omega agents find job retries that repeat a side effect, Tirion repairs the worker, and independent tests and SonarQube Cloud verify each repair before a person reviews it. The video shows Tirion building the project, the agents at work, SonarQube Cloud passing a candidate's exact revision, the pull-the-plug test and the qualifying seven-hour run's morning report. Any cut or speed-up is labelled on screen.
> Repository: https://github.com/Aditya060806/deja-queue · Reports: https://aditya060806.github.io/deja-queue/ · SonarQube Cloud: https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue

## Links for the form

| Field | Value |
|---|---|
| Repository | https://github.com/Aditya060806/deja-queue |
| SonarQube Cloud project | https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue |
| Run log, six or more unattended hours | https://github.com/Aditya060806/deja-queue/blob/main/runs/night-20261219/events.jsonl |
| What the log shows | https://github.com/Aditya060806/deja-queue/blob/main/runs/night-20261219/NOTE.md |
| Its morning report | https://aditya060806.github.io/deja-queue/runs/night-20261219/report.html |
| Live demo (every report) | https://aditya060806.github.io/deja-queue/ |
| Repair pull requests (drafts) | https://github.com/Aditya060806/deja-queue/pulls |
| Tirion's own session records | https://github.com/Aditya060806/deja-queue/blob/main/runs/tirion-sessions/NOTE.md |
| SonarQube remediation record | https://github.com/Aditya060806/deja-queue/blob/main/runs/sonarqube-main-20261220/NOTE.md |
| Demo video | *(the participant's upload link)* |

## Evidence, by judging criterion

| Points | What we show | Where |
|---|---|---|
| 25 · Tirion and SonarQube | Tirion built the crew in 65 headless sessions. From commit 1b4c1fa on 18 December, every code commit says what Tirion wrote and what the supervisor changed, and most name the session; five of Tirion's own session records are published. Tirion is also the repair agent at runtime. SonarQube Cloud's 39 findings on main, and the two that later analyses reported, were fixed by Tirion and closed as fixed, and the gate passes on 5,973 lines of real code with 0 open issues. | [sonarqube-main-20261220](runs/sonarqube-main-20261220/NOTE.md), [tirion-sessions](runs/tirion-sessions/NOTE.md), the commit history, the SonarQube project |
| 25 · Omega | Three agents with separate roles: investigator, repairer, verifier. Checkpoints are written before each step, with a tool journal and a controller lock. Two real drills resumed with 0 repeated steps. Two 7.000-hour unattended runs with readable logs, one controller each and no restart. | [night-20261219](runs/night-20261219/NOTE.md), [shift-20261220](runs/shift-20261220/NOTE.md), [drill-t03-20261220](runs/drill-t03-20261220/NOTE.md), [drill-t04-20261219](runs/drill-t04-20261219/NOTE.md) |
| 20 · Working together ("Best") | Omega hands every code change to Tirion. Nothing is ready for review until independent verification passes and SonarQube Cloud passes the candidate's exact revision. The workflow opens the draft pull request and waits for the gate itself, and a failed gate goes back to Tirion as feedback for its one revision. In the second shift it did this three times, unattended. | [shift-20261220](runs/shift-20261220/NOTE.md), [t07-live-20261220b](runs/t07-live-20261220b/NOTE.md), PRs #1–#14 |
| 20 · Would a team leave it running? | An independent ledger, seven controls on both workers, protected paths, and honest blocked cases kept as found. The verifier blocked ten wrong repairs: a local done flag, a key sent only on retries, a unique id per attempt, a delivery id as the key, and a job field that does not exist. Two were fixed by Tirion's one revision from the verifier's feedback. After the others the brief was improved, and the next run's repair passed. When the model key stopped working, the shift logged each failed slot and finished on time. | [night-20261219](runs/night-20261219/NOTE.md), [t07-live-20261220](runs/t07-live-20261220/NOTE.md), [shift-20261220](runs/shift-20261220/NOTE.md), [t03-t04-live-20261220](runs/t03-t04-live-20261220/NOTE.md) |
| 10 · Demo | Tirion building the crew, the agents at work, a rejected repair and its revision, SonarQube Cloud on the exact revision, a pulled plug and the morning report, in under three minutes | The video |
| Bonus · Best Morning Report | It opens with "Good morning. One order had a twin." and the night in numbers, then what needs a person. Every repair attempt is listed, rejected ones included, with the checks that failed. The second shift's report shows its 9 failed slots plainly. The page works offline, by keyboard and at 360 px. | [the night report](https://aditya060806.github.io/deja-queue/runs/night-20261219/report.html), [the second shift's](https://aditya060806.github.io/deja-queue/runs/shift-20261220/report.html) |

## Demo video · recording package

Target length: 2 minutes 50 seconds. Record real screens only, and label any cut or speed-up on screen. Never present the rehearsal as the qualifying run.

Tirion's new key works. The Omega agents still read the refused one from the Windows user variable `GEMINI_API_KEY`, so set the new key there first if you can (participant step 1 below):

- **Tirion building the project:** use Tirion's own record of a real development session from 21 December (tab 1). It shows the task, the code Tirion wrote, a refused attempt to edit a test, and the tests passing.
- **The pull-the-plug test:** with the agents' key set, pull the plug on a live batch with the real agents and Tirion; the console also shows Tirion's real repair. Without it, use the rehearsal, which runs scripted agents on the real workflow, checkpoints and verification. Label it as a rehearsal on screen and follow it with the real drill's report.

### Before recording

1. In the project folder, run `npm ci` once. Then run `function prompt { 'PS> ' }` in each terminal, so the prompt does not show your folders, and clear the screen. Use a large font (about 20 pt).
2. Close notifications and other windows. Hide the browser's bookmarks bar, and set the zoom to 125%. Every page below is public; you need no sign-in.
3. Open these tabs, in this order:
   1. [Tirion's record of session sess_f83f2777de6cbb26](https://aditya060806.github.io/deja-queue/runs/tirion-sessions/sess_f83f2777de6cbb26.html)
   2. [the commit history](https://github.com/Aditya060806/deja-queue/commits/main)
   3. [the night report at T04](https://aditya060806.github.io/deja-queue/runs/night-20261219/report.html#case-T04-s1)
   4. [PR #6, T04's verified revision](https://github.com/Aditya060806/deja-queue/pull/6), scrolled to the SonarQube Cloud comment
   5. [the SonarQube Cloud project](https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue)
   6. [the record of the 39 findings](https://github.com/Aditya060806/deja-queue/blob/main/runs/sonarqube-main-20261220/NOTE.md)
   7. [the real drill's recovery trace](https://aditya060806.github.io/deja-queue/runs/drill-t03-20261220/report.html#recovery)
   8. [the preview index](https://aditya060806.github.io/deja-queue/)
   9. [the night report](https://aditya060806.github.io/deja-queue/runs/night-20261219/report.html)
   10. [the second shift's report](https://aditya060806.github.io/deja-queue/runs/shift-20261220/report.html)
   11. [the README's "Start here"](https://github.com/Aditya060806/deja-queue#start-here)
4. For the live pull-the-plug, also run `$env:DQ_CANDIDATE_ROOT = 'D:\dq-work\candidates'` in the terminal you will use. Tirion cannot work in this project's folder name, and the rehearsal needs nothing.

### Shot list

| Time | Screen and action | What the screen shows | Narration |
|---|---|---|---|
| 0:00–0:14 | Terminal: run `npm run reproduce` | `Reproduction invoice count: 2`, then the labelled failure and exit code 1 | "One order. Two invoices. The worker crashed right after the payment service saved the invoice, the queue retried, and the retry succeeded. Every dashboard is green. That's the bug Déjà Queue hunts at night." |
| 0:14–0:36 | Tab 1, Tirion's session record: scroll through Task, then press Ctrl+F, search for `Edit(tests` and scroll a little further. Then tab 2, the commit history | Tirion's task, the preflight key check; in the conversation, `patch tests/preflight.test.ts · failed` with "matched Shared deny rule `Edit(tests/**)`", then its patch to `src/cli/preflight.ts` and both test files passing; commits that name Tirion sessions | "Tirion, Sonar's coding agent, built this crew in sixty-five headless sessions, with the tests written first. In Tirion's own record of one session, it writes a key check and tries to edit a test. A deny rule stops it, so it fixes the code instead. And the commit history says what Tirion wrote." |
| 0:36–1:06 | Tab 3, T04's receipt: the steps from Investigator to Tirion, then "Every repair attempt": attempt 1 blocked with its reasons, attempt 2 ready for review; then the comparison table | 2 invoices on the original, 1 on the candidate; seven controls; the rejected first attempt | "At night, three Omega agents take over. The investigator picks a crash experiment. The harness reproduces the duplicate twice and freezes the evidence. The repairer briefs Tirion, which fixes only the worker, in an isolated checkout. Then trusted code, not a model, decides: it replays the frozen case and seven controls. Here, Tirion's first fix sent the key only on retries. The verifier rejected it, Tirion revised it, and the revision passed." |
| 1:06–1:24 | Tab 4, PR #6 with "Quality Gate passed"; tab 5, SonarQube Cloud: gate passed, 0 issues; tab 6, the record of 39 → 0 | A draft pull request with SonarQube Cloud's passed gate; the project's passed gate | "A verified fix becomes a draft pull request, and it's ready for review only when SonarQube Cloud passes that exact commit. All fourteen did. Tirion also fixed the thirty-nine findings from SonarQube's first scan of main. Nothing is merged until a person approves." |
| 1:24–2:10 | Terminal, live. With a key: `npm run investigate -- --run plug-live --scenarios T03`. Without one: `npm run investigate -- --run plug --scenarios T06 --rehearsal`, with an on-screen label "Rehearsal: scripted agents, real workflow". When it prints `b01 verify started`, close the window. Open a new terminal and run `npm run resume -- --run plug-live` (or `--run plug`). Cut once the resumed `verify` has started, label "a few minutes later", and show the end. Then tab 7, the real drill | The step lines; after the restart, `owner reclaimed: previous controller pid … had stopped` and `b01 resumed: next verify`; the final verdict; the drill's "No completed step ran again after a restart" | "Now, the pull-the-plug test. I start a batch, and the moment it prints 'verify started', I close the window. The controller dies mid-verification. In a new terminal, resume takes over the dead controller's lock and carries on at verify. Nothing that finished runs again, and Tirion isn't asked twice." *(Rehearsal only: "This is the no-key rehearsal: scripted agents, but the real workflow, checkpoints and verification.")* "A few minutes later, the verdict. And here's the same drill with the real agents." |
| 2:10–2:42 | Tab 8, the index, for two seconds; tab 9, the night report: the numbers, "Needs you", the slot list; tab 10, the second shift's report: "Slots succeeded 12 of 21" and its failed slots | 6 of 6 run, 5 failures reproduced, 4 of 5 verified, 4 attempts rejected, 21 of 21 slots, 15 of 15 rechecks held, 7 h 0 min unattended, 0 restarts | "And this is the morning report from the qualifying run: seven hours unattended, one controller, no restart. Six scenarios, five duplicates found, four repairs verified, four bad attempts rejected, and all fifteen rechecks held. It leads with what needs me: T07 stayed blocked that night, and was fixed the next day. The second seven-hour shift ran SonarQube inside the workflow. When Google stopped accepting our model key, it logged every failed slot and kept going." |
| 2:42–2:52 | Tab 11, the README's "Start here" | The links a judge needs | "Déjà Queue. Omega keeps the work going, Tirion writes the fix, and nothing is ready until the evidence and SonarQube agree. A person still decides." |

The narration is 366 words, about 2 minutes 26 seconds at 150 words a minute; pauses and actions fill the rest. The rehearsal line adds 14 words, and the video still ends before 3:00.

### What the terminal shows

From a dry run of the rehearsal in a fresh clone of faf1ec0, on 21 December. Times are UTC, and the pid differs on each run:

```text
PS> npm run investigate -- --run plug --scenarios T06 --rehearsal
Rehearsal: scripted agents and a scripted Tirion from tests/fixtures. No model is called and the repair is canned; ...
00:14:39 b01 input started
...
00:14:44 b01 repair finished
00:14:44 b01 verify started            <- close the window here

PS> npm run resume -- --run plug
Rehearsal: scripted agents and a scripted Tirion from tests/fixtures. ...
00:15:05 owner reclaimed: previous controller pid 5732 had stopped
00:15:05 b01 resumed: next verify
00:15:05 b01 verify started
00:18:38 b01 verify finished           <- a few minutes later: cut here
...
00:18:38 b01 finished: T06-s1 AWAITING_ANALYSIS
run plug batch b01 succeeded case T06-s1 verdict AWAITING_ANALYSIS
```

- `verify started` appears about 20 seconds after the command starts; most of that is npm and TypeScript starting up. Verification takes 3 to 4 minutes, before and after the restart (3 min 33 s in this dry run).
- The rehearsal ends at `AWAITING_ANALYSIS`, because a rehearsal never opens a pull request.
- A live batch prints the same lines, with Tirion's repair taking about 30 seconds before `verify started`. Without the SonarQube settings it also ends at `AWAITING_ANALYSIS`.
- `npm run reproduce` prints `Reproduction invoice count: 2`, then the labelled failing check, and exits with code 1.
- Each take needs a new run id (`plug2`, `plug3`, …). Do not commit the `runs/plug*` folders a take leaves behind.

## Feedback for the sponsors

**Tirion**
- **Worked:**
  - Headless `--prompt` with `--result-file`, a caller-chosen `--session-id`, `--resume` and `--max-model-requests` made it practical to supervise Tirion as a subagent. From 18 to 21 December, 65 headless development sessions (74 runs, counting resumed ones) wrote most of the application code.
  - `tirion sessions export --html` gave us a redacted, self-contained record of a session to publish, and `tirion savings` an estimate of what its context trimming saved: at most 49% across our 83 sessions, by its own report.
  - Clear failure messages. When Google stopped accepting the key, Tirion said that retrying would fail the same way and where to change the key. When a session reached the free tier's limit of input tokens per minute, the message named the metric, the limit and Tirion's own 12,000-token framing.
  - The deny rules in `tirion-settings.toml` refused every `git commit` Tirion attempted. On 19 December they also refused a `git checkout` and a `git reset --hard HEAD` that would have discarded the supervisor's uncommitted acceptance tests. On 21 December we added `Edit(tests/**)`; the next session's attempt to edit a test was refused with the rule's name, and the session fixed the code instead.
  - `tirion permissions check` explained a denial exactly, down to the rule and its source.
- **Friction:**
  - The path: in a workspace whose path has non-ASCII characters (`D:\...\Déjà Queue`), Tirion resolved it to a different spelling and treated every file as outside the workspace. The first live repair stopped after one model request under `fail-on-ask`, and we moved candidate checkouts to an ASCII folder.
  - Local settings belong to the repository, so a deny rule meant for the main checkout also blocked edits in every linked worktree.
  - Request limits: a session that reached `--max-model-requests` in the middle of a multi-file change stopped with the build broken (lost imports, duplicate exports). Once, a session rewrote a 600-line file with `write_file` and dropped its comments.
  - The sandbox: inside the session's restricted-token sandbox, creating a directory junction failed with `EPERM`. Two of our tests failed there and passed outside it, and sessions called them pre-existing failures.
  - Ignored instructions: twice, a session ran a plain `tsc`, which emitted 62 `.js` files beside the sources. One session started an integration test in the background against its instructions, then waited on it. On 20 December one session ran an integration test it had been told not to run, and another edited the acceptance tests it had been told not to touch; review reverted the edit. On 21 December one session changed `src/repair/candidate.ts`, outside its task, to make the two sandbox-only failures pass, and another began editing an acceptance test after a refused `git checkout` of it. We stopped both and reverted the edits.
  - The shell on Windows: a check Tirion wrote as `npm run typecheck && node --test ...` does not parse in Windows PowerShell 5.1, so the session stopped and reported that the check still failed, although its edit was correct.
  - `tirion sessions replay` of a finished session stopped with "replay model request diverged", so we could not replay a session for the video.
- **Missing:**
  - Per-checkout settings for linked worktrees.
  - Pacing for free-tier per-minute token limits: long sessions resend their context on every request and hit 250,000 input tokens per minute. On 21 December a resumed session stopped on that limit after 16 requests; a fresh session with a short prompt finished the change in 34.

**Omega**
- **Worked:**
  - Write-through checkpoints through `onEvent`, plus `runner.resume`, made the pull-the-plug test straightforward. Two real drills resumed with 0 repeated steps.
  - The file tool journal, with idempotent tools.
  - Branch and fallback edges for the one-revision repair loop.
  - `SubagentSupervisor` with a file session store, for supervising Tirion.
  - `scriptedModel` and `functionModel` for model-free tests of the whole workflow. The rehearsal mode uses the same scripted crew.
  - When Google refused the key during the second shift, each failed step recorded which variable to set and a link to the troubleshooting page.
  - `"error"` edges and a step's `onError` handler route a failed agent step to a compensation step, and a resume from the checkpoint after it does not call the model again. Since 21 December the crew uses them for its closing explanation, with `retryOn` so that a refused key is never retried.
- **Friction:** the lock-file helpers (`createLockFile`, `lockOwnerRecord` and others) appear in the type declarations but are not exported from the package root. We used `withFileLock` with a long stale time to hold a controller lock for hours.
- **Missing:**
  - A documented long-held owner lease for controllers.
  - A durable scheduler that works with any provider: the recipe 41 CLI worker drains only some providers.
  - The raw error in an `onError` handler. It gets the error's name and code but not its status, so telling a refused key from a rate limit needs a provider wrapper or a retry hook.

**SonarQube Cloud**
- **Worked:** automatic analysis of each draft pull request, usually within 30 seconds, reporting the pull request's own head commit, which let us match a verdict to an exact candidate revision. The web API was readable without a token for a public project.
- **Friction:** a project's first analysis computes no quality gate, so main showed `NONE` until the second push.

## What the participant must do

1. **Give the Omega agents the new key, if you can (2 minutes).** Tirion already has it, and Tirion finished the three hardening fixes with it. The agents still read the refused key, so `npm run preflight` reports "FAIL agent-key-works: Google refused the key". The submission works without this step; with it, the pull-the-plug shot can be live.
   - Set the new free-tier key as your Windows user variable `GEMINI_API_KEY` in "Edit environment variables for your account", replacing the old value.
   - Open a new terminal, so it reads the new value, and run `npm run preflight`. `agent-key-works` should pass.
   - Never paste the key into a chat, a file in this folder or a commit.
2. **Register** on the [Night Shift page](https://www.wemakedevs.org/hackathons/nightshift) with your WeMakeDevs account, if you have not.
3. **Record the video** from the package above, with your own voice, in under 3 minutes. Check that no key, token or personal folder is visible, then upload it (YouTube unlisted works).
4. **Submit** on the WeMakeDevs project page by 23 December, 8 PM IST (deadline 11:59 PM IST). Use the copy-ready answers and the links above, the run log link and the video link. Save the confirmation.
5. **Fill in the feedback form**, using the sponsor feedback above.
6. **Optional:** star Omega on GitHub for the HomeView draw, and post on X and LinkedIn tagging Sonar, Future AGI and WeMakeDevs for the social prize. Add the post links when you submit.
7. **Do not** merge any of the draft pull requests. Merging would fix the deliberately broken sample on main, and `npm run reproduce` would stop showing the duplicate.

## Final checklist

- [ ] Each participant registered and on one team. (Participant)
- [x] Code, agents and runs created during the event window, on personal equipment, with no employer material.
- [x] Public GitHub repository with the MIT license, credits and a README (setup, variable names, commands, expected observations, recovery, cost, limitations).
- [x] Tirion as the primary builder, with every AI tool disclosed in the README: Tirion, Omega's agents, Gemini, Claude through Kiro as supervisor, ChatGPT and OpenAI Codex, and Kiro Crew.
- [x] SonarQube Cloud project imported (19 Dec, `Aditya060806_deja-queue`) with the default Sonar way gate, unchanged. The project link and badge are in the README.
- [x] The 39 issues from the first analysis fixed with Tirion, and SonarQube Cloud shows all of them closed as fixed: 0 open issues from fb274a1 on ([record](runs/sonarqube-main-20261220/NOTE.md)).
- [x] The main gate checked again after the final code push: OK at faf1ec0, with 0 open issues and 0 security hotspots (21 Dec). Later commits change only documents and evidence; check the badge once more before submitting.
- [x] The three hardening fixes of 21 December, by Tirion: a failed explanation keeps its verdict and slot, preflight asks Google whether the key works, and a run remembers its candidate folder. Unit tests 164 of 164 and integration tests 19 of 19 pass, and CI passed on Windows and Ubuntu.
- [x] A fresh clone of faf1ec0 passes typecheck, 164 unit tests and 19 integration tests, reproduces the labelled duplicate (2 invoices, exit 1), and replays three saved repairs with no model (21 Dec). Its preflight fails only `agent-key-works`, because the agents' key is still refused. A dry run of the video's rehearsal in that clone resumed at `verify` after the kill and ended at `AWAITING_ANALYSIS`.
- [x] A direct link to a real log spanning six or more consecutive unattended hours: [night-20261219/events.jsonl](runs/night-20261219/events.jsonl). It covers 7.000 hours, with 596 events from one controller and no restart ([note](runs/night-20261219/NOTE.md)).
- [x] A pull-the-plug drill recorded with the real agents and Tirion on 20 December's release code, 54decaf ([drill-t03-20261220](runs/drill-t03-20261220/NOTE.md)), and dry runs of the video's rehearsal in fresh clones of 35ca1c5 (20 Dec) and faf1ec0 (21 Dec). A live drill on the hardened code waits for the agents' key.
- [ ] Video at most three minutes, showing Tirion building the project, the agents at work and the pull-the-plug test, with clear audio and no credentials or private paths. (Participant)
- [ ] Feedback form completed in the submission flow. (Participant)
- [ ] Links and feedback added on the WeMakeDevs project page and submitted before 23 December 2026, 11:59 PM IST; confirmation saved. (Participant)
- [ ] Optional: social posts, star Omega. (Participant)
