# Night Shift | Submission package

Checked against the [overview, judging](https://www.wemakedevs.org/hackathons/nightshift) and [rules](https://www.wemakedevs.org/hackathons/nightshift/rules) on 22 December 2026:

- **Rules:** a public repository with an open-source license, a README and no secrets. The project is built with Tirion, and its agents run on Omega. Code, agents and the SonarQube project are created during the event. Faked logs, staged demos or recycled projects mean disqualification.
- **Gate:** the main branch passes the event's SonarQube quality gate, which may not be changed or weakened.
- **Unattended run:** at least 6 unattended hours in a row, with a log whose timestamps show it.
- **Video:** 3 minutes or less. It must show Tirion building the project, the agents at work and the pull-the-plug test. For the top finalists, the judges run the pull-the-plug test themselves.
- **Feedback:** the short form on Tirion and Omega.
- **Deadline:** submissions close on 23 December 2026 at 11:59 PM IST. Our internal target is 8 PM IST.

## Links for the form

| Field | Value |
|---|---|
| Repository | https://github.com/Aditya060806/deja-queue |
| Website | https://deja-queue.vercel.app/ |
| Experiment lab (no account or key) | https://deja-queue.vercel.app/lab/ |
| SonarQube Cloud project | https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue |
| Run log, six or more unattended hours | https://github.com/Aditya060806/deja-queue/blob/main/runs/night-20261219/events.jsonl |
| What the log shows | https://github.com/Aditya060806/deja-queue/blob/main/runs/night-20261219/NOTE.md |
| Its morning report | https://deja-queue.vercel.app/runs/night-20261219/report.html |
| The latest seven-hour shift | https://deja-queue.vercel.app/runs/shift-20261221/report.html |
| Recovery drills | https://deja-queue.vercel.app/recovery/ |
| Repair pull requests (drafts) | https://github.com/Aditya060806/deja-queue/pulls |
| Tirion's own session records | https://github.com/Aditya060806/deja-queue/blob/main/runs/tirion-sessions/NOTE.md |
| SonarQube remediation record | https://github.com/Aditya060806/deja-queue/blob/main/runs/sonarqube-main-20261220/NOTE.md |
| Fallback copy of the website (no lab server) | https://aditya060806.github.io/deja-queue/ |
| Demo video | *(the participant's upload link)* |

## Copy-ready answers

Each answer below can be pasted into the form as it stands. Every number in them comes from the files linked under "Evidence".

**Project title:** Déjà Queue

**One-line pitch:** One order, two invoices: a night-shift crew of Omega agents that finds retries that repeat a side effect, has Tirion repair the worker, and accepts a repair only when independent tests and SonarQube Cloud pass its exact revision. Anyone can rerun the experiments in the browser.

**Project description:**

> Déjà Queue is a night-shift crew for one boring, dangerous chore: finding background jobs that repeat a side effect after a crash and a retry.
>
> Three Omega agents with separate jobs drive it. An investigator picks the next crash experiment against a deliberately faulty invoice worker: the worker stops after the receiver commits, the reply is lost, or the job is delivered twice. Each reproduced failure is frozen with its inputs and hashes. A repairer agent turns the recorded facts into a brief for Tirion, which edits only the worker, in an isolated git checkout. Independent code replays the frozen case on the original and the candidate. It runs seven control scenarios on both, including a crash before the write and a second legitimate order, and the candidate's own test suite. It also checks that no protected file or saved evidence changed. A candidate that passes is pushed as a draft pull request, and its verdict waits for SonarQube Cloud's analysis of that exact revision. Nothing is merged.
>
> The shift runs for hours on Omega's durable workflows, with checkpoints written before each step, a tool journal and a controller lock. Kill it in the middle of verification, and it resumes at the same step without repeating finished work or asking Tirion twice. The morning report leads with what needs a person and admits what failed.
>
> The website, https://deja-queue.vercel.app, is built from the published evidence, and its experiment lab runs the crew's own harness for anyone, with no account or key: the original worker leaves two invoices for one order, Tirion's verified repair leaves one, and a rejected repair fails its controls again.
>
> Results:
> - Three seven-hour unattended shifts of 21 slots each, each with one controller and no restart. In the third, on the hardened release, five of six crash scenarios reproduced the failure, Tirion's first attempt was verified for all five, SonarQube Cloud passed each as a draft pull request during the shift, and 15 of 15 rechecks with new seeds held.
> - Wrong repairs rejected, then fixed: the verifier blocked ten. Twice its feedback was enough for Tirion's one revision to pass. After the other eight the brief was improved, and later runs' repairs passed.
> - Twenty-one draft pull requests, each passed by SonarQube Cloud at its exact revision. None merged.
> - Four pull-the-plug drills with the real agents, the last on 22 December as the live validation of the release with the lab, each resumed with no finished step repeated and no second Tirion call.
> - All 39 findings of SonarQube Cloud's first analysis of main fixed by Tirion, and the ones later analyses reported in new code.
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

**Tirion integration:**

> - The builder. 107 headless development sessions (134 runs, counting resumed ones) from 18 to 22 December (`tirion --prompt` with result files, session ids and request limits), one supervised task at a time, with the acceptance tests written first. They wrote the crew, the website and the public lab. From commit 1b4c1fa, every code commit says what Tirion wrote and what the supervisor changed, and Tirion's own session records are published.
> - Guardrails for the builder. Deny rules in `tirion-settings.toml` refuse `git add`, `commit`, `push`, `reset`, `checkout`, `restore`, `clean` and `stash`, reading `.env`, and any edit under `tests/`. Sessions that tried to edit a test were refused and fixed the code instead.
> - The runtime repair agent. The crew starts Tirion as a supervised Omega subagent in an isolated git worktree, with deny rules, a request budget and a timeout. The verifier then checks that only the worker changed.
> - One revision. When verification or SonarQube Cloud fails with actionable reasons, Tirion gets those reasons for exactly one more attempt.
> - Quality. Tirion fixed all 39 findings of SonarQube Cloud's first analysis of main, and the findings later analyses reported in its new code.

**Omega integration:**

> - Three agents with separate roles: investigator, repairer and verifier. Every code change is handed to Tirion.
> - Each batch is an `AgentWorkflowRunner` run, with branch and fallback edges for "bug confirmed, then repair" and for the one revision.
> - Failure handling. `retryOn` never retries a refused key. When an agent's closing explanation still fails, an `onError` handler and an `"error"` edge route it to a step that records why, so the verdict and the slot's result stand.
> - Durability. Every checkpoint is written to disk atomically, through `onEvent`, before the next superstep. A file tool journal records each tool step, and `runner.resume` continues an interrupted batch without repeating a finished step. A controller lock takes over from a controller that died.
> - A shift scheduler decides each 20-minute slot from saved files: investigate each scenario, refresh SonarQube analyses, then recheck verified candidates with new seeds.
> - Model-free tests and the rehearsal use Omega's `scriptedModel` and `functionModel`.

**SonarQube integration:**

> - Main: imported on 19 December with automatic analysis and the default Sonar way gate, unchanged. The first analysis found 39 issues: 5 bugs, 27 vulnerabilities and 7 code smells. Tirion fixed all of them and the findings later analyses reported in new code. The gate failed once, on 2622f9a, when the lab brought twelve new findings (Tirion fixed eleven; the supervisor fixed one in its own Vercel build script), and it has passed on every analysis since 60070ba, with 0 open issues on main.
> - Candidates: each verified candidate is pushed as a draft pull request. The analysis stage reads SonarQube Cloud's result for that pull request and accepts it only when the analysed commit is the candidate's revision and the gate passed. A failed gate goes back to Tirion as feedback for its one revision; that path is unit-tested, and every live candidate so far passed.
> - 21 of 21 draft pull requests passed at their exact revisions.

**Technical architecture:**

> - A harness runs the worker as a child process over IPC against a receiver ledger in `node:sqlite` that supports idempotency keys, with three fault points: after the commit, a lost reply, and before the write.
> - An Omega workflow per batch: investigate, experiment, plan the repair, repair with Tirion, verify, analyse, an optional one revision, then explain and write the receipt. A second workflow rechecks verified candidates.
> - A deterministic verifier compares the original and the candidate on the frozen case and seven controls, runs the candidate's own typecheck, tests and reproduction, and checks protected paths and saved hashes.
> - SonarQube Cloud through its web API, and `gh` for draft pull requests.
> - A shift scheduler, a static offline morning report built only from exported files, and an offline replay of any saved case.
> - A website generated from `runs/` with no framework, deployed on Vercel with the Build Output API. Its lab is a Node 24 function, `POST /api/lab/execute`, that runs the same harness on a fresh ledger for each request, only on reviewed worker files, with input allowlists, a body limit, rate and concurrency limits and a 20-second deadline. It holds no key.

**Autonomous execution evidence:**

> - Qualifying run, `night-20261219`: 11:46:18 to 18:46:19 UTC on 19 December (7.000 hours). One controller wrote 596 events with no gap and no restart, and 21 of 21 slots succeeded.
> - Second run, `shift-20261220`: 7.000 hours, 524 events from one controller, no restart, with SonarQube Cloud inside the workflow. 12 of 21 slots succeeded. The other nine failed at their last step, an agent's explanation, after Google refused the model key; their rechecks had run and saved their results, and all held.
> - Third run, `shift-20261221`, on the hardened release: 08:30:16 to 15:30:16 UTC on 21 December (7.000 hours), 616 events from one controller, no restart, 21 of 21 slots.
> - Four real pull-the-plug drills, `drill-t04-20261219`, `drill-t03-20261220`, `drill-t03-20261221` and `drill-t03-20261222b`, resumed with 0 repeated steps and no second Tirion call. The last was the live validation of the release with the lab, on 22 December.

**Developer benefits:**

> - It finds a class of bug that ordinary tests miss, crash after commit, lost reply and duplicate delivery, before customers do.
> - It hands over a draft pull request with its evidence: the frozen case, invoice counts before and after, seven controls, the SonarQube result and a replay command that works offline.
> - A reviewer can rerun the experiment and the repair in the browser before reading the patch.
> - It never merges. The morning report starts with what needs a person and admits what failed.
> - It costs nothing to run on free-tier models.

**Technology stack:** TypeScript on Node.js 24 (strict, ESM, run through `tsx`), `node:sqlite` and `node:test`. Omega 1.5.0 (`@future-agi/omega-core`: agents, workflows, checkpoints, tool journal, file lock and the Tirion subagent supervisor; `omega-sdk` and `omega-memory` are installed, as the event setup asks, but not used). Tirion 0.5.0. SonarQube Cloud. Gemini 3.5 Flash Lite and 3.1 Flash Lite on the free tier. Git worktrees for isolated checkouts, the GitHub CLI for draft pull requests, GitHub Actions on Windows and Ubuntu. Vercel (Build Output API, one Node 24 function) and GitHub Pages for the framework-free website, with Apache ECharts for interactive campaign charts and a locally served Geist font.

**Limitations:**

> - The target is a local sample with deliberately faulty workers and an in-process receiver. It shows the method; it is not a claim that any real queue is safe.
> - The crew investigates the invoice job only. A second job, warehouse reservations, runs on the same harness and tests but not yet in the shift.
> - Concurrent deliveries of the same operation are not tested.
> - Free-tier models can hit a quota, which is recorded as a failure, never as a pass. In the second shift, a refused key made nine recheck slots fail at their explanation step although their results were saved.
> - The public lab runs only the published candidates, and its verification runs the frozen case and the seven controls, not the candidate's own test suite or a new SonarQube analysis; the page shows the recorded results of those. Its rate limits are kept per function instance. Nothing on the website starts a live run with the agents, because that would spend the operator's keys and quota for anonymous visitors.

**AI tool disclosure:**

> Tirion (Sonar) is the primary builder: 107 headless sessions wrote the application code, the website and the public lab, and Tirion is the crew's repair agent at runtime. Omega (Future AGI) runs the three agents. Gemini models on the free tier power both. Claude, through Kiro, supervised Tirion: it wrote the task prompts, the acceptance tests and browser checks, reviewed every change, wrote the evidence notes and documents, rewrote parts of some Tirion drafts, and wrote the Vercel build script when no free model was available; the commit messages say which. ChatGPT and OpenAI Codex were used for ideation, competitive evaluation, planning, documentation and supervisory guidance, and Codex helped with dependency setup and the final frontend visual refinement, including campaign charts and typography. Kiro Crew helped with the initial Git and tool setup. The full list is in the README.

**Demo video description (for the upload):**

> Déjà Queue, for the Night Shift hackathon (Sonar and Future AGI). One order, two invoices: Omega agents find job retries that repeat a side effect, Tirion repairs the worker, and independent tests and SonarQube Cloud verify each repair before a person reviews it. The video runs the experiment and the repair in the public lab, shows the agents at work and Tirion building the project, pulls the plug on a live batch, and shows the seven-hour shifts and SonarQube Cloud. Any cut or speed-up is labelled on screen.
> Website and lab: https://deja-queue.vercel.app · Repository: https://github.com/Aditya060806/deja-queue · SonarQube Cloud: https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue

## Evidence, by judging criterion

| Points | What we show | Where |
|---|---|---|
| 25 · Tirion and SonarQube | Tirion built the crew, the website and the lab in 107 headless sessions. From commit 1b4c1fa on 18 December, every code commit says what Tirion wrote and what the supervisor changed, and most name the session; Tirion's own session records are published. Tirion is also the repair agent at runtime. SonarQube Cloud's 39 findings on main, and the ones later analyses reported in new code, were fixed by Tirion and closed as fixed, and the gate passes on real code. | [sonarqube-main-20261220](runs/sonarqube-main-20261220/NOTE.md), [tirion-sessions](runs/tirion-sessions/NOTE.md), the commit history, the SonarQube project |
| 25 · Omega | Three agents with separate roles: investigator, repairer, verifier. Checkpoints are written before each step, with a tool journal and a controller lock. Four real drills resumed with 0 repeated steps. Three 7.000-hour unattended runs with readable logs, one controller each and no restart. | [night-20261219](runs/night-20261219/NOTE.md), [shift-20261221](runs/shift-20261221/NOTE.md), [drill-t03-20261221](runs/drill-t03-20261221/NOTE.md), [the recovery explorer](https://deja-queue.vercel.app/recovery/) |
| 20 · Working together ("Best") | Omega hands every code change to Tirion. Nothing is ready for review until independent verification passes and SonarQube Cloud passes the candidate's exact revision. The workflow opens the draft pull request and waits for the gate itself, and a failed gate goes back to Tirion as feedback for its one revision. In the third shift it did this five times, unattended. | [shift-20261221](runs/shift-20261221/NOTE.md), PRs #1–#21 |
| 20 · Would a team leave it running? | An independent ledger, seven controls on both workers, protected paths, and honest blocked cases kept as found. The verifier blocked ten wrong repairs: a local done flag, a key sent only on retries, a unique id per attempt, a delivery id as the key, and a job field that does not exist. Anyone can rerun each of those in the lab and watch it fail again. When the model key stopped working, the second shift logged each failed slot and finished on time. | [the lab](https://deja-queue.vercel.app/lab/), [night-20261219](runs/night-20261219/NOTE.md), [shift-20261220](runs/shift-20261220/NOTE.md) |
| 10 · Demo | The lab's duplicate and repair on the deployed site, the agents and Tirion at work, a pulled plug, the shifts and SonarQube Cloud, in under three minutes | The video |
| Bonus · Best Morning Report | It opens with "Good morning. One order had a twin." and the night in numbers, then what needs a person. Every repair attempt is listed, rejected ones included, with the checks that failed. The second shift's report shows its 9 failed slots plainly. The page works offline, by keyboard and at 360 px. | [the night report](https://deja-queue.vercel.app/runs/night-20261219/report.html), [the third shift's](https://deja-queue.vercel.app/runs/shift-20261221/report.html) |

## Demo video · recording package

The video must stay under 3 minutes and show Tirion building the project, the agents at work and the pull-the-plug test. Everything below is recorded live except where the label says "recorded on …". Label every cut and speed-up on screen.

**Before recording (off camera)**

1. A clean clone at the release tag in a folder whose path shows no personal name, for example `D:\dq-video`: `git clone https://github.com/Aditya060806/deja-queue D:\dq-video`, then `git -C D:\dq-video checkout <release tag>` and `npm ci`.
2. In that terminal, set `GEMINI_API_KEY`, `DQ_CANDIDATE_ROOT`, `DQ_SONAR_PROJECT_KEY` and `DQ_PUBLISH_CANDIDATES=1` without echoing them, and check `tirion auth status`. Run `npm run preflight`; it must pass. Clear the screen.
3. Use Gemini's free quota after it resets (about 13:30 IST). A live batch needs about 15 model requests.
4. A private browser window at 1440×900 or larger, zoom 100%, no bookmarks bar, no other tabs. Terminal font 16 pt or larger.
5. Open these tabs in order: the site, `https://github.com/Aditya060806/deja-queue/commits/main`, the Tirion session record of the lab page (`runs/tirion-sessions/` on the site), the SonarQube Cloud project, and the pull request list.

**Shot list**

| Time | Screen | Do | Say (about 150 words a minute) |
|---|---|---|---|
| 0:00–0:35 | Website, then the lab | Open https://deja-queue.vercel.app/. Click "Run an experiment". T03 is selected; click "Run experiment". Point at the result: 2 invoices for 1 order, and the delivery timeline with the killed worker. | "A worker creates an invoice, then crashes before it acknowledges the job. The queue delivers it again, and the customer pays twice while every dashboard stays green. This lab runs that crash for anyone, with no account or key. Each delivery starts the worker as a new process on the server, and the harness kills it right after the receiver commits. One order, two invoices." |
| 0:35–1:00 | Lab | Click "Test repair": original 2 invoices, Tirion's repair 1. Show the candidate's patch, its hash, the revisions and SonarQube Cloud's result. Choose a rejected candidate and click "Test repair": still 2. | "Tirion's repair sends the operation id as an idempotency key. The lab rebuilds it from the published patch, checks its hash and runs both workers again: two invoices become one. A repair the verifier rejected fails again, right here." |
| 1:00–1:35 | Terminal, then GitHub | Run `npm run investigate -- --run video-t03 --scenarios T03`. Let `investigate`, `experiment`, `plan_repair` and `repair` print. Cut Tirion's repair if it is long and label "cut: 20 s". Switch to the commit history and the Tirion session record; label it "recorded on 22 December". | "Now the real crew. Three Omega agents: the investigator reproduces the failure and freezes it, the repairer briefs Tirion, and Tirion edits only the worker in an isolated checkout. Tirion also built this project: every code commit says what it wrote, and its session records are published." |
| 1:35–2:05 | Terminal | When the console prints `b01 verify started`, close the terminal window. Open a new one in the same folder and run `npm run resume -- --run video-t03`. Show `owner reclaimed` and `b01 resumed: next verify`. Speed up the verification and label "4× speed". End on the verdict line. | "Verification has started. I pull the plug. A new controller takes over the lock and resumes at verify: no finished step runs again, and Tirion is not asked twice. The verdict waits for SonarQube Cloud's analysis of this exact revision." |
| 2:05–2:40 | Dashboard, morning report, SonarQube Cloud, pull requests | Open Dashboard, then the third shift's morning report. Then the SonarQube Cloud project with its passed gate, then the draft pull requests. | "It runs unattended. Three seven-hour shifts, each with one controller and no restart. The morning report starts with what needs a person, rejected repairs included. SonarQube Cloud's gate passes on main, and every draft pull request passed at its exact revision. Nothing is merged without a person." |
| 2:40–2:58 | Landing page | Show the lab link. | "Déjà Queue finds retries that repeat a side effect, has Tirion repair them, and accepts only what independent tests and SonarQube Cloud pass. Try it at deja-queue.vercel.app." |

If Gemini's quota is not available on the day, replace the live batch at 1:00–2:05 with the recorded drill of 22 December, from its console transcript and its recovery page, labelled "recorded on 22 December". Never present it as a new run.

**After recording**

1. Watch it through: under 3:00, every cut and speed-up labelled, and no key, token, e-mail address or personal folder visible.
2. Upload it (YouTube, unlisted) with the description above, and put the link in the form and in the table at the top of this file.
3. If the live batch opened a pull request, leave it as a draft.

## Feedback for the sponsors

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

1. **Register** on the [Night Shift page](https://www.wemakedevs.org/hackathons/nightshift) with your WeMakeDevs account, if you have not.
2. **Record the video** from the package above, with your own voice, in under 3 minutes. Check that no key, token or personal folder is visible, then upload it (YouTube unlisted works).
3. **Submit** on the WeMakeDevs project page by 23 December, 8 PM IST (deadline 11:59 PM IST). Use the copy-ready answers and the links above, the run log link and the video link. Save the confirmation.
4. **Fill in the feedback form**, using the sponsor feedback above.
5. **Optional:** star Omega on GitHub for the HomeView draw, and post on X and LinkedIn tagging Sonar, Future AGI and WeMakeDevs for the social prize. Add the post links when you submit.
6. **Do not** merge any of the draft pull requests. Merging would fix the deliberately broken sample on main, and `npm run reproduce` would stop showing the duplicate.

## Final checklist

Checked on 22 December 2026 against the final main revision, signed out. The participant ticks the last four.

- [x] Public repository with the MIT license and a README; every push was scanned for keys, tokens and local paths, and `tests/public-evidence.test.ts` scans every file under `runs/`.
- [x] SonarQube Cloud's quality gate on main is OK with 0 open issues, on the default Sonar way gate, unchanged.
- [x] At least six unattended hours with a timestamped log: `night-20261219`, 7.000 hours, 596 events, one controller.
- [x] The pull-the-plug test with the real agents on the release: `drill-t03-20261222b`, 0 repeated steps, one Tirion call.
- [x] CI passes on the final commit: typecheck, 284 unit tests and the reproduction on Windows and Ubuntu, 19 integration tests on Windows.
- [x] The lab works in a fresh browser profile with no account or key: the browser check drove every lab step against https://deja-queue.vercel.app/ and passed all 19 interactions; every page was checked by keyboard at 360, 720 and 1440 px.
- [x] `npm run reproduce` exits 1 with 2 invoices on main, as labelled; no draft pull request is merged.
- [ ] Record the video from the package above and upload it (participant).
- [ ] Submit the form with the links and answers above by 8 PM IST on 23 December (participant).
- [ ] Fill in the sponsors' feedback form (participant).
- [ ] Optional: the Omega star and the social posts (participant).
