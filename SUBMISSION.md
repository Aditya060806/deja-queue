# Night Shift | Submission package

Checked against the [overview, judging](https://www.wemakedevs.org/hackathons/nightshift) and [rules](https://www.wemakedevs.org/hackathons/nightshift/rules) on 23 December 2026:

- **Rules:** a public repository with an open-source license, a README and no secrets. The project is built with Tirion, and its agents run on Omega. Code, agents and the SonarQube project are created during the event. Faked logs, staged demos or recycled projects mean disqualification.
- **Gate:** the main branch passes the event's SonarQube quality gate, which may not be changed or weakened.
- **Unattended run:** at least 6 unattended hours in a row, with a log whose timestamps show it.
- **Video:** 3 minutes or less. It must show Tirion building the project, the agents at work and the pull-the-plug test. For the top finalists, the judges run the pull-the-plug test themselves.
- **Feedback:** the short form on Tirion and Omega.
- **Deadline:** submissions close on 23 December 2026 at 11:59 PM IST. Our target is 8 PM IST.

## The form, field by field

Each answer can be pasted as it stands. Every number in it comes from a file linked here or in [Evidence](#evidence-by-judging-criterion).

**Project title**

```
Déjà Queue
```

**Demo video**

```
<paste the unlisted YouTube link after the upload>
```

For the upload itself, the title is `Déjà Queue: one order, two invoices (Night Shift, Tirion + Omega)` and the description is the "Demo video description" under [Other answers](#other-answers-if-the-form-asks).

**GitHub repository**

```
https://github.com/Aditya060806/deja-queue
```

**SonarQube Cloud project**

```
https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue
```

If the field has room for a note: the default Sonar way quality gate, unchanged; it passes with 0 open issues on main.

**Unattended run log**

```
https://github.com/Aditya060806/deja-queue/blob/main/runs/night-20261219/events.jsonl
```

If the field has room for a note:

```
7.000 hours unattended on 19 December 2026, 11:46:18 to 18:46:19 UTC: 596 events from one controller process, no restart, 21 of 21 slots succeeded. What the log shows: https://github.com/Aditya060806/deja-queue/blob/main/runs/night-20261219/NOTE.md. Two more seven-hour shifts followed; in the third (https://github.com/Aditya060806/deja-queue/blob/main/runs/shift-20261221/events.jsonl), 21 of 21 slots succeeded, all five repairs were verified, and SonarQube Cloud passed each as a draft pull request during the shift.
```

**What chore the agents handle and how they work**

```
The chore: finding background jobs that repeat a side effect after a crash and a retry. A worker creates an invoice, crashes before it acknowledges the job, the queue delivers it again, and the customer gets two invoices while every dashboard stays green. Testing every crash point by hand is tedious, so it rarely happens. Déjà Queue's crew does it overnight and leaves a repair for a person to review.

How it works, one 20-minute slot at a time for seven hours:
1. An Omega investigator agent picks an untested crash scenario: a crash after the receiver commits, a lost reply, a duplicate delivery, and four more.
2. The experiment runs the faulty worker as a child process against a receiver ledger, kills it at the fault point, reproduces the duplicate twice and freezes the case with its hash.
3. An Omega repairer agent writes a brief from the recorded facts, and Tirion changes only the worker, in an isolated git worktree.
4. Deterministic code, not a model, verifies the candidate: the frozen case and seven control scenarios on both workers, the candidate's own tests, protected paths and saved hashes.
5. A verified candidate becomes a draft pull request, and its verdict waits for SonarQube Cloud's analysis of that exact revision. A failed check gives Tirion one revision with the reasons.
6. An Omega verifier agent explains the verdict, and the morning report starts with what needs a person. Nothing is merged.

Every step is checkpointed: a killed controller is replaced and resumes without repeating work. Anyone can rerun the experiment and the repair, with no key, at https://deja-queue.vercel.app/lab/
```

**Depth of Tirion, Omega and SonarQube integration**

```
Tirion, the builder and the runtime repair agent:
- 107 headless Tirion sessions (134 runs, counting resumed ones) from 18 to 22 December wrote the crew and the public lab, one supervised task at a time, against acceptance tests written first. From commit 1b4c1fa, every code commit says what Tirion wrote and what the supervisor changed. Seven of Tirion's own session records are published.
- Deny rules in tirion-settings.toml refuse git writes, reading .env and edits under tests/; the session records show refused attempts.
- At runtime, the crew starts Tirion as a supervised Omega subagent in an isolated git worktree, with a request budget, a timeout and no shell, and only the worker file may change. A failed verification or SonarQube gate gives Tirion one revision with the reasons. 21 Tirion repairs passed independent verification; the verifier rejected 10 wrong ones.

Omega, the runtime:
- Three agents with separate roles (investigator, repairer, verifier) in one AgentWorkflowRunner workflow per case, with branch and fallback edges for the repair and the one revision.
- Checkpoints written to disk atomically through onEvent before every superstep, a file tool journal, runner.resume, and withFileLock as the controller lock, with takeover of a dead controller's lock. Four pull-the-plug drills with the real agents repeated 0 finished steps and 0 Tirion calls.
- retryOn never retries a refused key; onError and an "error" edge keep the verdict when an explanation fails. SubagentSupervisor runs Tirion. scriptedModel and functionModel drive the model-free tests and the keyless rehearsal.
- Three seven-hour unattended shifts, each with one controller and no restart. 48 of 48 rechecks of verified repairs, with new seeds, held.

SonarQube Cloud, inside the workflow:
- Main uses the default Sonar way gate, unchanged. SonarQube Cloud has closed 56 findings on main as fixed, 39 of them from its first analysis. Tirion fixed 54; the other two were in the supervisor's build script and in OpenAI Codex's setup page, and each was fixed by its author. The gate passes with 0 open issues and 0 security hotspots to review.
- Each verified candidate is published as a draft pull request. The workflow accepts it only when SonarQube Cloud's analysed commit is the candidate's revision and the gate passed; a failed gate becomes Tirion's feedback. 21 of 21 draft pull requests passed at their exact revisions. None is merged.
```

**Optional: Best Morning Report**

The Morning Edition is the public editorial digest of the qualifying shifts, with their actual outcomes, blocked cases and direct links to the original agent reports: https://deja-queue.vercel.app/morning-report/. OpenAI Codex designed this presentation from the existing run artifacts.

```
Every run ends with a morning report generated only from its exported files, as one offline HTML page:
https://deja-queue.vercel.app/runs/night-20261219/report.html (the first seven-hour shift)
https://deja-queue.vercel.app/runs/shift-20261221/report.html (the third)

- It opens with "Good morning. One order had a twin." and the night in numbers: scenarios run, failures reproduced, repairs verified, attempts rejected, slots, rechecks, unattended time and restarts.
- Then what needs a person: blocked cases first with the reason, then each repair ready for review with its draft pull request and its SonarQube Cloud result.
- Every repair attempt is listed, rejected ones included, with the checks they failed. The second shift's report shows its nine failed slots plainly.
- Each case gives its receipt, frozen evidence, patch and a replay command that works offline with no key.
- It works offline, by keyboard and at 360 px; the tests check its contrast and that it holds no credentials or local paths.
```

**Tirion feedback**

```
Worked: headless --prompt with --result-file, --session-id, --resume and --max-model-requests made Tirion easy to supervise as a subagent; 107 sessions wrote most of the code. --resume with another --build-base-model continued a session on a second model when a daily quota ran out. sessions export --html gave a redacted record we could publish. Failure messages named the quota, the limit and the reset time. Deny rules refused every git commit, git add and test edit with the rule's name, and sessions then fixed the code instead.

Friction: a workspace path with non-ASCII characters (Déjà Queue) was treated as outside the workspace, so candidate checkouts had to move to an ASCII folder. Local settings belong to the repository, so a deny rule for the main checkout also applied to every linked worktree. Sessions that reached --max-model-requests mid-change left files that did not parse. In the restricted sandbox, creating a directory junction failed with EPERM. Sessions sometimes ran plain tsc, background tests or git despite instructions; the deny rules and review caught each. Checks written as "a && b" fail in Windows PowerShell 5.1. sessions replay of a finished session stopped with "replay model request diverged".

Missing: per-checkout settings for linked worktrees; pacing that stops cleanly before a free-tier quota or token-per-minute limit; a heartbeat in headless mode, so a supervisor can tell a slow model from a stalled one.
```

**Omega feedback**

```
Worked: write-through checkpoints through onEvent plus runner.resume made the pull-the-plug test straightforward: four live drills resumed with 0 repeated steps. The file tool journal with idempotent tools, branch and fallback edges for the one-revision loop, SubagentSupervisor with a file session store for Tirion, and scriptedModel and functionModel for model-free tests of the whole workflow. "error" edges with an onError handler route a failed agent step to a compensation step, and a resume after it does not call the model again. When Google refused the key, each failed step named the variable to set.

Friction: the lock-file helpers (createLockFile, lockOwnerRecord and others) appear in the type declarations but are not exported from the package root, so we held a controller lock for hours with withFileLock and a long stale time.

Missing: a documented long-held owner lease for controllers; a durable scheduler that works with any provider (the recipe 41 CLI worker drains only some); the raw error status in an onError handler, to tell a refused key from a rate limit; and the cause of a step retry in the event stream (the third shift logged two workflow.step.retrying events with no reason).
```

## Links

| What | Link |
|---|---|
| Repository | https://github.com/Aditya060806/deja-queue |
| Website | https://deja-queue.vercel.app/ |
| Experiment lab, no account or key | https://deja-queue.vercel.app/lab/ |
| Command center | https://deja-queue.vercel.app/dashboard/ |
| SonarQube Cloud project | https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue |
| Run log, seven unattended hours | https://github.com/Aditya060806/deja-queue/blob/main/runs/night-20261219/events.jsonl |
| What the log shows | https://github.com/Aditya060806/deja-queue/blob/main/runs/night-20261219/NOTE.md |
| Its morning report | https://deja-queue.vercel.app/runs/night-20261219/report.html |
| The third seven-hour shift and its report | https://github.com/Aditya060806/deja-queue/blob/main/runs/shift-20261221/NOTE.md, https://deja-queue.vercel.app/runs/shift-20261221/report.html |
| Recovery drills | https://deja-queue.vercel.app/recovery/ |
| The live validation drill of 22 December | https://github.com/Aditya060806/deja-queue/blob/main/runs/drill-t03-20261222b/NOTE.md |
| Draft repair pull requests, none merged | https://github.com/Aditya060806/deja-queue/pulls |
| Tirion's own session records | https://github.com/Aditya060806/deja-queue/blob/main/runs/tirion-sessions/NOTE.md |
| A Tirion session record, rendered | https://deja-queue.vercel.app/runs/tirion-sessions/sess_bbfbd3085cfbf0ca.html |
| SonarQube remediation record | https://github.com/Aditya060806/deja-queue/blob/main/runs/sonarqube-main-20261220/NOTE.md |
| Fallback copy of the website, no lab server | https://aditya060806.github.io/deja-queue/ |
| Demo video | the participant's upload link |

## Other answers, if the form asks

**One-line pitch:** One order, two invoices: a night-shift crew of Omega agents finds retries that repeat a side effect, has Tirion repair the worker, and accepts a repair only when independent tests and SonarQube Cloud pass its exact revision. Anyone can rerun the experiments in the browser.

**Project description:**

> Déjà Queue is a night-shift crew for one boring, dangerous chore: finding background jobs that repeat a side effect after a crash and a retry.
>
> Three Omega agents with separate jobs drive it. An investigator picks the next crash experiment against a deliberately faulty invoice worker: the worker stops after the receiver commits, the reply is lost, or the job is delivered twice. Each reproduced failure is frozen with its inputs and hashes. A repairer agent turns the recorded facts into a brief for Tirion, which edits only the worker, in an isolated git checkout. Independent code replays the frozen case on the original and the candidate, runs seven control scenarios on both, including a crash before the write and a second legitimate order, and runs the candidate's own test suite. It also checks that no protected file or saved evidence changed. A candidate that passes is pushed as a draft pull request, and its verdict waits for SonarQube Cloud's analysis of that exact revision. Nothing is merged.
>
> The shift runs for hours on Omega's durable workflows, with checkpoints written before each step, a tool journal and a controller lock. Kill it in the middle of verification, and it resumes at the same step without repeating finished work or asking Tirion twice. The morning report leads with what needs a person and admits what failed.
>
> The website, https://deja-queue.vercel.app, is built from the published evidence. Its experiment lab runs the crew's own harness for anyone, with no account or key: the original worker leaves two invoices for one order, Tirion's verified repair leaves one, and a rejected repair fails its controls again.
>
> Results:
> - Three seven-hour unattended shifts of 21 slots each, each with one controller and no restart. In the third, five of six crash scenarios reproduced the failure, Tirion's first attempt was verified for all five, SonarQube Cloud passed each as a draft pull request during the shift, and 15 of 15 rechecks with new seeds held.
> - 21 Tirion repairs verified and 10 wrong ones rejected. Twice the verifier's feedback was enough for Tirion's one revision to pass; after the others the brief was improved, and later repairs passed. 48 of 48 rechecks of the verified repairs, with new seeds, held.
> - 21 draft pull requests, each passed by SonarQube Cloud at its exact revision. None merged.
> - Four pull-the-plug drills with the real agents, the last on 22 December as the live validation of the release with the lab, each resumed with no finished step repeated and no second Tirion call.
> - 56 SonarQube Cloud findings on main closed as fixed, 54 of them by Tirion, and the gate passes with 0 open issues.
>
> Built with Tirion, run on Omega, models on the Gemini free tier, hosted on Vercel's free plan: $0.

**Problem and solution:**

> A worker creates an invoice through a payment service, then crashes before it acknowledges the job. The queue delivers the job again, the retry succeeds, and the customer has two invoices while every dashboard stays green. The same happens when the service commits but its reply is lost. Payment APIs offer idempotency keys for exactly this reason, but the worker has to send one, and crash-after-commit paths are rarely tested.
>
> Déjà Queue runs those crash experiments unattended against a real worker and receiver. It freezes each reproduced duplicate as evidence and has Tirion repair the worker in an isolated checkout. A repair is accepted only when independent code replays the evidence and the controls and SonarQube Cloud passes the exact revision. In the morning, a person gets a draft pull request and a report, and can rerun the experiment in the browser before reviewing it.

**What makes it original:**

> - Evidence first. The crew proves the failure before anyone writes a fix, and deterministic code, not a model, judges the fix against that frozen evidence.
> - Rejected repairs are part of the product. The report lists every wrong attempt and the checks it failed, ten so far, and the verifier's reasons go back to Tirion for one revision. In the lab, anyone can rerun a rejected repair and watch it fail the same controls.
> - A crash-safe crew for crash-and-retry bugs: it survives its own pulled plug, and that test is in its test suite.
> - Verification anyone can repeat: the lab rebuilds each published candidate from its patch, checks the hashes, and runs the same harness on a fresh ledger, with no key; a model-free rehearsal lets anyone pull the plug locally.

**Technical architecture:**

> - A harness runs the worker as a child process over IPC against a receiver ledger in `node:sqlite` that supports idempotency keys, with three fault points: after the commit, a lost reply, and before the write.
> - An Omega workflow per batch: investigate, experiment, plan the repair, repair with Tirion, verify, analyse, an optional one revision, then explain and write the receipt. A second workflow rechecks verified candidates.
> - A deterministic verifier compares the original and the candidate on the frozen case and seven controls, runs the candidate's own typecheck, tests and reproduction, and checks protected paths and saved hashes.
> - SonarQube Cloud through its web API, and `gh` for draft pull requests.
> - A shift scheduler, a static offline morning report built only from exported files, and an offline replay of any saved case.
> - A website generated from `runs/` with no framework, with Apache ECharts campaign charts and a step-by-step local setup guide, deployed on Vercel with the Build Output API. Its lab is a Node 24 function, `POST /api/lab/execute`, that runs the same harness on a fresh ledger for each request, only on reviewed worker files, with input allowlists, a body limit, rate and concurrency limits and a 20-second deadline. It holds no key.

**Autonomous execution evidence:**

> - First run, `night-20261219`: 11:46:18 to 18:46:19 UTC on 19 December (7.000 hours). One controller wrote 596 events with no gap and no restart, and 21 of 21 slots succeeded.
> - Second run, `shift-20261220`: 7.000 hours, 524 events from one controller, no restart, with SonarQube Cloud inside the workflow. 12 of 21 slots succeeded. The other nine failed at their last step, an agent's explanation, after Google refused the model key; their rechecks had run and saved their results, and all held.
> - Third run, `shift-20261221`, on the hardened release: 08:30:16 to 15:30:16 UTC on 21 December (7.000 hours), 616 events from one controller, no restart, 21 of 21 slots.
> - Four pull-the-plug drills with the real agents, `drill-t04-20261219`, `drill-t03-20261220`, `drill-t03-20261221` and `drill-t03-20261222b`, resumed with 0 repeated steps and no second Tirion call.

**Developer benefits:**

> - It finds a class of bug that ordinary tests miss, crash after commit, lost reply and duplicate delivery, before customers do.
> - It hands over a draft pull request with its evidence: the frozen case, invoice counts before and after, seven controls, the SonarQube result and a replay command that works offline.
> - A reviewer can rerun the experiment and the repair in the browser before reading the patch.
> - It never merges. The morning report starts with what needs a person and admits what failed.
> - It costs nothing to run on free-tier models.

**Technology stack:** TypeScript on Node.js 24 (strict, ESM, run through `tsx`), `node:sqlite` and `node:test`. Omega 1.5.0 (`@future-agi/omega-core`: agents, workflows, checkpoints, tool journal, file lock and the Tirion subagent supervisor; `omega-sdk` and `omega-memory` are installed, as the event setup asks, but not used). Tirion 0.5.0. SonarQube Cloud. Gemini 3.5 Flash Lite and 3.1 Flash Lite on the free tier. Git worktrees for isolated checkouts, the GitHub CLI for draft pull requests, GitHub Actions on Windows and Ubuntu. Vercel (Build Output API, one Node 24 function) and GitHub Pages for the website, which has no framework and uses Apache ECharts 6.1 for its charts and the Geist typeface, both served from the site.

**Limitations:**

> - The target is a local sample with deliberately faulty workers and an in-process receiver. It shows the method; it is not a claim that any real queue is safe.
> - The crew investigates the invoice job only. A second job, warehouse reservations, runs on the same harness and tests but not yet in the shift.
> - Concurrent deliveries of the same operation are not tested.
> - Free-tier models can hit a quota, which is recorded as a failure, never as a pass. In the second shift, a refused key made nine recheck slots fail at their explanation step although their results were saved.
> - The public lab runs only the published candidates, and its verification runs the frozen case and the seven controls, not the candidate's own test suite or a new SonarQube analysis; the page shows the recorded results of those. Its rate limits are kept per function instance. Nothing on the website starts a live run with the agents, because that would spend the operator's keys and quota for anonymous visitors.

**AI tool disclosure:**

> Tirion (Sonar) is the primary builder: 107 headless sessions wrote the application code, the website and the public lab, and Tirion is the crew's repair agent at runtime. Omega (Future AGI) runs the three agents. Gemini models on the free tier power both. Claude, through Kiro, supervised Tirion: it wrote the task prompts, the acceptance tests and browser checks, reviewed every change, wrote the evidence notes and documents, rewrote parts of some Tirion drafts, wrote the Vercel build script when no free model was available, and wrote the script that takes the README's screenshots; the commit messages say which. OpenAI Codex, running GPT-6, made the final visual refinement of the website on 22 and 23 December: the typography, palette and campaign charts, the lab's invoice comparison, the landing page with its full-screen six-step guided setup and the handoff to the dashboard, and the landing page's hero image, which the participant selected and which was made with an image-generation tool. Codex also documented the guided setup in the README and refreshed its eleven screenshots from the deployed site. It did not change the crew, the lab's engine or the evidence. ChatGPT and Codex were also used for ideation, planning, documentation and supervisory guidance, and Codex helped with dependency setup. Kiro Crew helped with the initial Git and tool setup. The full list is in the README.

**Demo video description:**

> Déjà Queue, for the Night Shift hackathon (Sonar and Future AGI). One order, two invoices: Omega agents find job retries that repeat a side effect, Tirion repairs the worker, and independent tests and SonarQube Cloud verify each repair before a person reviews it. The video runs the experiment and the repair in the public lab, runs the real crew and pulls the plug on it, and shows Tirion building the project, the seven-hour shifts and SonarQube Cloud. Every cut and speed-up is labelled on screen.
> Website and lab: https://deja-queue.vercel.app · Repository: https://github.com/Aditya060806/deja-queue · SonarQube Cloud: https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue

## Evidence, by judging criterion

| Points | What we show | Where |
|---|---|---|
| 25 · Tirion and SonarQube | Tirion built the crew, the website and the lab in 107 headless sessions. From commit 1b4c1fa on 18 December, every code commit says what Tirion wrote and what the supervisor changed, and most name the session; Tirion's own session records are published. Tirion is also the repair agent at runtime. SonarQube Cloud has closed 56 findings on main as fixed, 39 of them from its first analysis, and Tirion fixed 54; the gate passes with 0 open issues. | [sonarqube-main-20261220](runs/sonarqube-main-20261220/NOTE.md), [tirion-sessions](runs/tirion-sessions/NOTE.md), the commit history, the SonarQube project |
| 25 · Omega | Three agents with separate roles: investigator, repairer, verifier. Checkpoints are written before each step, with a tool journal and a controller lock. Four real drills resumed with 0 repeated steps. Three 7.000-hour unattended runs with readable logs, one controller each and no restart. | [night-20261219](runs/night-20261219/NOTE.md), [shift-20261221](runs/shift-20261221/NOTE.md), [drill-t03-20261222b](runs/drill-t03-20261222b/NOTE.md), [the recovery explorer](https://deja-queue.vercel.app/recovery/) |
| 20 · Working together ("Best") | Omega hands every code change to Tirion. Nothing is ready for review until independent verification passes and SonarQube Cloud passes the candidate's exact revision. The workflow opens the draft pull request and waits for the gate itself, and a failed gate goes back to Tirion as feedback for its one revision. In the third shift it did this five times, unattended. | [shift-20261221](runs/shift-20261221/NOTE.md), PRs #1–#21 |
| 20 · Would a team leave it running? | An independent ledger, seven controls on both workers, protected paths, and honest blocked cases kept as found. The verifier blocked ten wrong repairs: a local done flag, a key sent only on retries, a unique id per attempt, a delivery id as the key, and a job field that does not exist. Anyone can rerun each of those in the lab and watch it fail again. When the model key stopped working, the second shift logged each failed slot and finished on time. | [the lab](https://deja-queue.vercel.app/lab/), [night-20261219](runs/night-20261219/NOTE.md), [shift-20261220](runs/shift-20261220/NOTE.md) |
| 10 · Demo | The lab's duplicate and repair on the deployed site, the agents and Tirion at work, a pulled plug, the shifts and SonarQube Cloud, in under three minutes | The video |
| Bonus · Best Morning Report | It opens with "Good morning. One order had a twin." and the night in numbers, then what needs a person. Every repair attempt is listed, rejected ones included, with the checks that failed. The second shift's report shows its 9 failed slots plainly. The page works offline, by keyboard and at 360 px. | [the night report](https://deja-queue.vercel.app/runs/night-20261219/report.html), [the third shift's](https://deja-queue.vercel.app/runs/shift-20261221/report.html) |

## Demo video · recording package

At most 2:58. It must show the public lab with the original duplicate and Tirion's verified repair, the real Omega agents and Tirion at work, the pull-the-plug recovery, independent verification and SonarQube Cloud, Tirion building the project, and the overnight results. Label every cut and speed-up on screen.

**What is live and what is recorded**

| In the video | What it is | Label on screen |
|---|---|---|
| The lab, 0:14–1:00 | Live: each click runs the harness on Vercel, on a fresh ledger | "Live" |
| The crew run and the pulled plug, 1:00–1:52 | Live: the real Omega agents on Gemini and real Tirion, with SonarQube Cloud and publishing on | "Live", and "2× speed" while Tirion works |
| The receipt, 1:52–2:12 | Recorded evidence of the third shift's T03 case | "Recorded on 21 December" |
| The commits and Tirion's session record, 2:12–2:27 | Recorded evidence of how the project was built | "Recorded 18–22 December" |
| The dashboard, morning report and SonarQube Cloud, 2:27–2:47 | Recorded evidence of the unattended shifts | "Recorded 19–21 December" |

Never show the keyless rehearsal (`--rehearsal`) as the agents at work: it runs scripted agents and a canned repair, for judges to try locally. If the live run cannot be recorded, use the recorded live drill of 22 December instead, labelled "Recorded on 22 December" (see the fallback below).

**Materials in the repository**

- Eleven screenshots of the production site, taken in a fresh browser profile with `node --import tsx tests/browser/screenshots.ts --origin https://deja-queue.vercel.app/ --out docs/images`, all in [docs/images](docs/images):
  - `landing.jpg`: the landing page, "One order. Two invoices.", with Begin setup and the recorded ledgers (0:00)
  - `setup-guide.png`: the full-screen guided setup on step 1 of 6, "Check your tools"
  - `lab-before.png`: the lab before a run, with T03 selected and the selected candidate (0:14)
  - `lab-repair-result.png`: the lab after **Test repair**: the original worker left 2 invoices, the repair candidate 1 (0:38)
  - `workflow-explorer.png`: the third shift's T03 case as the nine workflow steps, with the Tirion step open
  - `incident-receipt.png`: the receipt of that case: the seven controls and SonarQube Cloud passing at `dfd7bf0` (1:52)
  - `recovery-explorer.png`: the recovery explorer: 4 drills, 0 steps repeated, and the 22 December drill's timeline (the fallback)
  - `tirion-session.png`: Tirion's own record of session `sess_bbfbd3085cfbf0ca` (2:12)
  - `dashboard.png`: the command center on the third shift, with its charts (2:27)
  - `morning-report.png`: the first shift's morning report (2:27)
  - `dashboard-mobile.png`: the command center on a 390 px phone
- What the terminal prints, from the live drill of 22 December: [before the kill](runs/drill-t03-20261222b/console-before-kill.log) and [after the resume](runs/drill-t03-20261222b/console-after-resume.log). The video's run prints the same lines with new times and pids; they are written out below.
- The fallback if the live run cannot be recorded: [drill-t03-20261222b](runs/drill-t03-20261222b/NOTE.md), its [transcript](runs/drill-t03-20261222b/drill.log) and the [recovery explorer](https://deja-queue.vercel.app/recovery/), always labelled "Recorded on 22 December".

**Before recording, off camera (about 15 minutes)**

1. Record after 13:30 IST, when Gemini's free daily quota has reset. The live batch needs about 15 Omega and Tirion model requests.
2. Make a clean clone in a folder whose path shows no personal name:

   ```powershell
   git clone https://github.com/Aditya060806/deja-queue D:\dq-video
   cd D:\dq-video
   npm ci
   ```

3. `GEMINI_API_KEY`, `DQ_CANDIDATE_ROOT` and `DQ_SONAR_PROJECT_KEY` are already set as user environment variables on this machine, so every new terminal has them and no key is typed on camera. Make every new terminal publish candidates too, because the second terminal of the shot list needs it:

   ```powershell
   [Environment]::SetEnvironmentVariable('DQ_PUBLISH_CANDIDATES', '1', 'User')
   ```

4. Open a new PowerShell window (it reads the variable above), then check everything once:

   ```powershell
   cd D:\dq-video
   npm run preflight
   ```

   Every line must start with PASS, including `agent-key-works`, `sonarqube` and `publishing`. Then run `cls`. Use a terminal font of 18 pt or more and make the window the size of the screen. This is the first window, where the crew starts.
5. Open a second new PowerShell window the same size, run `cd D:\dq-video` and `cls` in it, and leave it behind the first. It is the window the crew resumes in after the plug is pulled.
6. Choose a run id that has never been used, for example `video-t03`. For a retake, use `video-t03b`, `video-t03c` and so on; never reuse one.
7. Open a private browser window at 1920×1080 or 1440×900, zoom 100%, bookmarks bar hidden, and these tabs in this order:
   1. https://deja-queue.vercel.app/
   2. https://github.com/Aditya060806/deja-queue/commits/main
   3. https://deja-queue.vercel.app/runs/tirion-sessions/sess_bbfbd3085cfbf0ca.html
   4. https://deja-queue.vercel.app/incidents/shift-20261221/T03-s1/, scrolled to "Independent controls"
   5. https://deja-queue.vercel.app/dashboard/#shift-20261221
   6. https://deja-queue.vercel.app/runs/night-20261219/report.html
   7. https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue
   8. https://github.com/Aditya060806/deja-queue/pulls
8. Record the whole screen with OBS Studio (Display Capture, 1920×1080, 30 fps) or Clipchamp's screen recorder, both free, with the microphone on. Close chat apps and notifications (Focus assist on).

**Shot list**

| Time | Screen | Do | Say |
|---|---|---|---|
| 0:00–0:14 | Tab 1, landing page | Rest on the headline and the two ledgers: 2 invoices from the original worker, 1 from Tirion's repair. | "A worker creates an invoice, then crashes before it acknowledges the job. The queue delivers it again, the retry succeeds, and the customer is billed twice while every dashboard stays green." |
| 0:14–0:38 | Lab, label "Live" | Click **Run an experiment without setup**, under the buttons. T03 is selected; click **Run experiment**. When the result appears, point at the 2 invoices, then scroll to the delivery table: the first delivery reads `crashed_post_commit`. | "This lab runs that crash for anyone, with no account or key. The server starts the faulty worker as a real child process, kills it right after the receiver commits, and delivers the job again. One order, two invoices." |
| 0:38–1:00 | Lab, label "Live" | Click **Test repair**: Original worker 2, Repair candidate 1. Scroll to **Selected candidate**: PR #21, the patch SHA-256 and SonarQube Cloud passed. Then, under "Rejected by the verifier" in the candidate list, choose "T04, night-20261219, attempt 1" and click **Test repair**: the candidate still leaves 2. | "Tirion's repair sends the operation id as an idempotency key. The lab rebuilds it from the published patch, checks its hash, and runs both workers on fresh ledgers: two invoices become one. A repair the verifier rejected still leaves two." |
| 1:00–1:30 | First terminal window, label "Live" | Type `npm run investigate -- --run video-t03 --scenarios T03` and press Enter. One line per step: `input`, `investigate`, `experiment`, `plan_repair`, `repair`. Speed up Tirion's 20 to 30 seconds and label it "2× speed". | "Now the crew itself, live. Omega runs three agents on Gemini. The investigator picked the crash scenario, the experiment reproduced the duplicate and froze the evidence, the repairer briefed Tirion, and Tirion is editing only the worker, in an isolated git checkout." |
| 1:30–1:52 | Second terminal window, label "Live" | The moment the first window prints `b01 verify started`, close it with its X. In the second window, now in front, type `npm run resume -- --run video-t03` and press Enter. Point at `owner reclaimed: previous controller pid … had stopped` and `b01 resumed: next verify`. | "Verification has started, and I pull the plug. A new controller takes over the lock and resumes at verify. No finished step runs again, and Tirion is not asked twice." |
| 1:52–2:12 | Tab 4, incident receipt, label "Recorded on 21 December" | Cut away while verification runs, with the label "Verification continues, about 6 minutes". Show the seven controls and SonarQube Cloud passing at revision `dfd7bf0`. | "The verifier is code, not a model. It replays the frozen case and seven control scenarios on both workers and runs the candidate's own tests. Then the workflow opens a draft pull request and waits for SonarQube Cloud to pass that exact revision." |
| 2:12–2:27 | Tabs 2 and 3, label "Recorded 18–22 December" | Scroll the commit list: the messages say what Tirion wrote. Switch to Tirion's session record and scroll through its task and tool calls. | "Tirion also built this project. A hundred and seven headless sessions wrote the crew and the experiment lab, and every code commit says what Tirion wrote. This is Tirion's own record of one of them." |
| 2:27–2:47 | Tabs 5, 6 and 7, label "Recorded 19–21 December" | The dashboard on the third shift with its charts, then the morning report, then SonarQube Cloud's passed gate. | "It works unattended. Three seven-hour shifts, one controller each, no restart. Twenty-one repairs verified, ten wrong ones rejected, forty-eight of forty-eight rechecks held, and every draft pull request passed SonarQube Cloud. The morning report starts with what needs a person." |
| 2:47–2:58 | Tab 8, then tab 1 | The draft pull requests, none merged, then the landing page. | "Nothing merges without a person. Déjà Queue finds the retry that bills twice and trusts only verified repairs. Try it at deja-queue dot vercel dot app." |

The narration is about 330 words: about 2 minutes 20 seconds at 140 words a minute, which leaves room for the clicks. No shot needs more than about 140 words a minute.

**What the terminals print**

The first window, from Enter to the pulled plug, about 35 seconds (times and pids differ):

```text
> deja-queue@0.1.0 investigate
> node --import tsx src/cli/campaign.ts investigate --run video-t03 --scenarios T03

09:49:10 b01 input started
09:49:10 b01 input finished
09:49:10 b01 investigate started
09:49:11 b01 investigate finished
09:49:11 b01 experiment started
09:49:13 b01 experiment finished
09:49:13 b01 plan_repair started
09:49:14 b01 plan_repair finished
09:49:14 b01 repair started
09:49:43 b01 repair finished
09:49:43 b01 verify started
```

The second window, after `npm run resume -- --run video-t03`:

```text
> deja-queue@0.1.0 resume
> node --import tsx src/cli/campaign.ts resume --run video-t03

09:50:00 owner reclaimed: previous controller pid 44516 had stopped
09:50:00 b01 resumed: next verify
09:50:00 b01 verify started
```

Git may also print `Preparing worktree (detached HEAD …)` or a warning that LF will be replaced by CRLF when a checkout is made; both are normal. About 6 minutes later the second window prints `b01 verify finished` and `b01 analyze started`: the workflow opens a draft pull request and waits up to 15 minutes for SonarQube Cloud's analysis of its revision. Then `latest`, `explain`, `record_explanation`, `report` and `final` each start and finish within seconds, and the run ends with these two lines (hh:mm:ss is the time):

```text
hh:mm:ss b01 finished: T03-s1 READY_FOR_REVIEW
run video-t03 batch b01 succeeded case T03-s1 verdict READY_FOR_REVIEW
```

If SonarQube Cloud has not analysed the pull request within the 15 minutes, the last lines read `AWAITING_ANALYSIS` instead, as on 22 December.

Keep recording the second window until the run ends, off the final cut. When editing, you may put its last two lines and the new draft pull request with its SonarQube Cloud check at 1:52, in place of the recorded receipt, labelled "Same live run, N minutes later" with the real number of minutes. If the pull request shows no SonarQube Cloud check after two minutes, close and reopen it once, as on 22 December, and run `npm run analyze -- --run video-t03` in the second window afterwards.

If Gemini's quota or anything else stops the live batch, do not fake it and do not use the keyless rehearsal: replace 1:00–1:52 with the recorded drill of 22 December, its two console files and the recovery explorer, labelled "Recorded on 22 December".

**After recording**

1. Watch it through: at most 2:58, every cut and speed-up labelled, and no key, token, e-mail address or personal folder on screen.
2. Upload it to YouTube as unlisted, with the title and description above, and put the link in the form's Demo video field. The repository is frozen: the link does not go into any file.
3. Leave the new draft pull request (the next number, normally #22) open as a draft; the documents count the 21 published before the video. Do not commit or push anything from `D:\dq-video`. Optionally remove the publishing setting again: `[Environment]::SetEnvironmentVariable('DQ_PUBLISH_CANDIDATES', $null, 'User')`.

## Feedback for the sponsors

The full notes behind the two feedback answers above.

**Tirion**
- **Worked:**
  - Headless `--prompt` with `--result-file`, a caller-chosen `--session-id`, `--resume` and `--max-model-requests` made it practical to supervise Tirion as a subagent. From 18 to 22 December, 107 headless development sessions wrote most of the application code, the website and the public lab.
  - `--resume` with another `--build-base-model` continued a session on a second model when Google's daily quota for the first ran out, with the session's context intact.
  - `tirion sessions export --html` gave us a redacted, self-contained record of a session to publish, and `tirion savings` an estimate of what its context trimming saved.
  - Clear failure messages. When Google stopped accepting the key, Tirion said that retrying would fail the same way and where to change the key. When a session reached a free-tier quota, the message named the metric, the limit and when it resets.
  - The deny rules in `tirion-settings.toml` refused every `git commit` and `git add` Tirion attempted, and every edit under `tests/`, with the rule's name; sessions then fixed the code instead.
  - `tirion permissions check` explained a denial exactly, down to the rule and its source.
- **Friction:**
  - The path: in a workspace whose path has non-ASCII characters (`D:\...\Déjà Queue`), Tirion resolved it to a different spelling and treated every file as outside the workspace. The first live repair stopped after one model request under `fail-on-ask`, and we moved candidate checkouts to an ASCII folder.
  - Local settings belong to the repository, so a deny rule meant for the main checkout also blocked edits in every linked worktree.
  - Request limits: a session that reached `--max-model-requests` in the middle of a multi-file change stopped with the build broken. On 21 and 22 December three sessions stopped in the middle of an edit and left a file that did not parse.
  - The sandbox: inside the session's restricted-token sandbox, creating a directory junction failed with `EPERM`. Two of our tests failed there and passed outside it, and sessions called them pre-existing failures.
  - Ignored instructions: sessions ran a plain `tsc` (which emitted `.js` files beside the sources), started tests in the background, ran `git add` and `git commit` although told never to run `git`, edited files outside their task (one wrote a fixed "Quality gate OK" into a page), and twice wrote TypeScript syntax into a `.js` file. Review and the deny rules caught each; we reverted the edits.
  - The shell on Windows: checks Tirion writes as `npm run typecheck && node --test ...` do not parse in Windows PowerShell 5.1, so a session stops and reports that the check still failed, although its edit was correct.
  - `tirion sessions replay` of a finished session stopped with "replay model request diverged", so we could not replay a session for the video.
- **Missing:**
  - Per-checkout settings for linked worktrees.
  - Pacing for free-tier quotas: long sessions resend their context on every request and hit 250,000 input tokens per minute, and the free daily request limits (500 for the Flash Lite models, 20 for Gemini 3 Flash) end a session in the middle of a task. A budget that stops before the quota, at a clean point, would help.
  - A heartbeat in headless mode: a session whose model never answered printed nothing for minutes, so a supervisor cannot tell a slow model from a stalled one.

**Omega**
- **Worked:**
  - Write-through checkpoints through `onEvent`, plus `runner.resume`, made the pull-the-plug test straightforward. Four real drills resumed with 0 repeated steps.
  - The file tool journal, with idempotent tools.
  - Branch and fallback edges for the one-revision repair loop.
  - `SubagentSupervisor` with a file session store, for supervising Tirion.
  - `scriptedModel` and `functionModel` for model-free tests of the whole workflow. The rehearsal mode uses the same scripted crew.
  - When Google refused the key during the second shift, each failed step recorded which variable to set and a link to the troubleshooting page.
  - `"error"` edges and a step's `onError` handler route a failed agent step to a compensation step, and a resume from the checkpoint after it does not call the model again.
- **Friction:** the lock-file helpers (`createLockFile`, `lockOwnerRecord` and others) appear in the type declarations but are not exported from the package root. We used `withFileLock` with a long stale time to hold a controller lock for hours.
- **Missing:**
  - A documented long-held owner lease for controllers.
  - A durable scheduler that works with any provider: the recipe 41 CLI worker drains only some providers.
  - The raw error in an `onError` handler. It gets the error's name and code but not its status, so telling a refused key from a rate limit needs a provider wrapper or a retry hook.
  - The cause of a step retry in the event stream: the third shift logged two `workflow.step.retrying` events, and nothing says why.

**SonarQube Cloud**
- **Worked:** automatic analysis of each draft pull request, usually within 30 seconds, reporting the pull request's own head commit, which let us match a verdict to an exact candidate revision. The web API was readable without a token for a public project, so the crew, the website and this package all read results directly.
- **Friction:**
  - A project's first analysis computes no quality gate, so main showed `NONE` until the second push.
  - On 22 December the automatic analysis of draft pull request #21 did not start: SonarQube Cloud listed the pull request but analysed nothing for 28 minutes, and the crew's 15-minute wait ended with `AWAITING_ANALYSIS`. Closing and reopening the pull request started it, and it finished in 27 seconds. Nothing in the API told us the analysis had not been queued.

## What the participant must do

1. Registration: make sure every team member is registered for Night Shift on WeMakeDevs.
2. Narration and recording: record the video from the package above, in your own voice, at most 2:58.
3. Upload: put it on YouTube as unlisted, with the title and description above.
4. Feedback: fill in the sponsors' feedback form with the Tirion and Omega answers above.
5. Final submission: submit on the WeMakeDevs project page by 23 December, 8 PM IST (deadline 11:59 PM IST), with the field answers above and the video link. Save the confirmation.

Optional, for the social prize: post on X and LinkedIn tagging Sonar, Future AGI and WeMakeDevs, and add the post links when you submit. Do not merge any draft pull request, and do not edit `src/worker/child-worker.ts` on main: it is the labelled faulty sample, and `npm run reproduce` must keep showing the duplicate.

## Final checklist

Checked on 23 December 2026 against main at the release commit, signed out. The release commit is the last one on main; the commits after 099c812, the last change to the website, change only documents, the screenshots and their script, and two lab tests. The participant ticks the last four.

- [x] Public repository with the MIT license and a README. Every push was scanned for keys, tokens and local paths, and `tests/public-evidence.test.ts` scans every file under `runs/`.
- [x] SonarQube Cloud's quality gate on main is OK at the release commit, with 0 open issues and 0 security hotspots to review, on the default Sonar way gate, unchanged.
- [x] At least six unattended hours with a timestamped log: `night-20261219`, 7.000 hours, 596 events, one controller. Two more seven-hour shifts are published.
- [x] The pull-the-plug test with the real agents: `drill-t03-20261222b` on 60070ba, the release with the lab, 0 repeated steps, one Tirion call. The video's method, closing the controller's window during `verify`, was rehearsed without a key on d359fd2: the resume took over the lock and finished with no finished step repeated. The commits since d359fd2 change the website, tests and documents, not the crew.
- [x] CI passes at the release commit: typecheck, 284 unit tests and the labelled reproduction on Windows and Ubuntu, and 19 integration tests on Windows. Runs that a newer push cancelled are not counted.
- [x] Production at https://deja-queue.vercel.app/ serves the release commit; its `data/site.json` names the revision. The browser check, in a fresh profile, passed every page at 360, 720 and 1440 px by keyboard, and all 20 interactions, from the guided setup to the lab's verification. GitHub Pages serves the same website from 099c812, and its lab page links to the Vercel lab.
- [x] Every link in README.md and SUBMISSION.md opens while signed out, and the README renders on GitHub with its eleven screenshots.
- [x] `npm run reproduce` exits 1 with 2 invoices on main, as labelled. All 21 draft pull requests are open and unmerged.
- [ ] Registration of every team member (participant).
- [ ] Record the video from the package above and upload it (participant).
- [ ] Fill in the sponsors' feedback form (participant).
- [ ] Submit the form with the answers above by 8 PM IST on 23 December (participant).
