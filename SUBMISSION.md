# Night Shift | Submission package

Checked against the [overview, rules and judging](https://www.wemakedevs.org/hackathons/nightshift) on 20 December 2026:

- **Rules:** a public repository with an open-source license, a README and no secrets. The project is built with Tirion, and its agents run on Omega.
- **Gate:** the main branch passes the event's SonarQube quality gate, which may not be changed.
- **Unattended run:** at least 6 unattended hours, with a log to show it.
- **Video:** 3 minutes or less, showing Tirion, the agents and the pull-the-plug test.
- **Feedback:** the feedback form.
- **Deadline:** submissions close on 23 December 2026 at 11:59 PM IST. Our internal target is 8 PM IST.

## The pitch

**Title:** Déjà Queue

**Tagline:** One order. Two invoices. A night-shift crew that finds retries that repeat a side effect, has Tirion fix them, and proves the fix before anyone merges it.

**Elevator pitch:** Background jobs crash and get retried, and a retry that succeeds can still charge a customer twice. Déjà Queue's Omega agents run crash experiments overnight and freeze each duplicate they reproduce. Tirion repairs the worker in an isolated checkout. Independent code then replays the frozen case and seven controls. Each repair becomes a draft pull request, and it is not ready for review until SonarQube Cloud passes that exact revision. In the morning, a report says what broke, what was fixed, what was rejected and what needs a person.

**Description, for the project page:**

> Déjà Queue is a night-shift crew for one boring, dangerous chore: finding background jobs that repeat a side effect after a crash and a retry.
>
> Three Omega agents with separate jobs drive it. An investigator picks the next crash experiment against a deliberately faulty invoice worker: the worker stops after the receiver commits, the reply is lost, or the job is delivered twice. Each reproduced failure is frozen with its inputs and hashes. A repairer agent turns the recorded facts into a brief for Tirion, which edits only the worker, in an isolated git checkout. Independent code replays the frozen case on the original and the candidate. It runs seven control scenarios on both, including a crash before the write and a second legitimate order, and the candidate's own test suite. It also checks that no protected file or saved evidence changed. A candidate that passes is pushed as a draft pull request, and its verdict waits for SonarQube Cloud's analysis of that exact revision. Nothing is merged.
>
> The shift runs for hours on Omega's durable workflows, with checkpoints written before each step, a tool journal and a controller lock. Kill it in the middle of verification, and it resumes at the same step without repeating finished work or asking Tirion twice. The morning report leads with what needs a person and admits what failed.
>
> Results:
> - A seven-hour unattended run of 21 slots, with one controller and no restart. Five of six crash scenarios reproduced a duplicate, and four repairs were verified and passed 15 rechecks with new seeds.
> - A second seven-hour run with SonarQube Cloud inside the workflow: three repairs verified and passed as draft pull requests during the night, and two blocked. When Google stopped accepting the model key in the afternoon, the shift logged each failed slot and kept going to its planned end.
> - Wrong repairs rejected, then fixed: the verifier blocked ten. Twice its feedback was enough for Tirion's one revision to pass; after the other eight the brief was improved, and the next run's repair passed.
> - Fourteen draft pull requests, each passed by SonarQube Cloud at its exact revision.
> - All 39 SonarQube findings on main fixed by Tirion.
>
> Built with Tirion, run on Omega, models on the Gemini free tier: $0.

**Built with:** Tirion (Sonar) as the coding agent. Omega (Future AGI) with `@future-agi/omega-core`, `omega-sdk` and `omega-memory`. SonarQube Cloud. Gemini 3.5 Flash Lite and 3.1 Flash Lite on the free tier. TypeScript on Node.js 24, with `node:sqlite` for the receiver ledger, `node:test`, and GitHub Actions and GitHub Pages.

## Links for the form

| Field | Value |
|---|---|
| Repository | https://github.com/Aditya060806/deja-queue |
| SonarQube Cloud project | https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue |
| Run log, six or more unattended hours | https://github.com/Aditya060806/deja-queue/blob/main/runs/night-20261219/events.jsonl |
| What the log shows | https://github.com/Aditya060806/deja-queue/blob/main/runs/night-20261219/NOTE.md |
| Morning reports, live | https://aditya060806.github.io/deja-queue/ |
| Repair pull requests (drafts) | https://github.com/Aditya060806/deja-queue/pulls |
| Demo video | *(the participant's upload link)* |

## Evidence, by judging criterion

| Points | What we show | Where |
|---|---|---|
| 25 · Tirion and SonarQube | Tirion built the crew in headless sessions; each commit message names the session and what the supervisor changed. Tirion is also the repair agent at runtime. SonarQube Cloud's 39 findings on main were fixed by Tirion and closed as fixed, and the gate passes on 5,000+ lines of real code. | [sonarqube-main-20261220](runs/sonarqube-main-20261220/NOTE.md), the commit history, the SonarQube project |
| 25 · Omega | Three agents with separate roles: investigator, repairer, verifier. Checkpoints are written before each step; tool journal; controller lock. Two real drills resumed with 0 repeated steps. Two 7.000-hour unattended runs with readable logs, one controller each and no restart. | [night-20261219](runs/night-20261219/NOTE.md), [shift-20261220](runs/shift-20261220/NOTE.md), [drill-t03-20261220](runs/drill-t03-20261220/NOTE.md), [drill-t04-20261219](runs/drill-t04-20261219/NOTE.md) |
| 20 · Working together ("Best") | Omega hands every code change to Tirion. Nothing is ready for review until independent verification passes and SonarQube Cloud passes the candidate's exact revision. The workflow opens the draft pull request and waits for the gate itself, and a failed gate goes back to Tirion as feedback for its one revision. In the second shift it did this three times during the night. | [shift-20261220](runs/shift-20261220/NOTE.md), [t07-live-20261220b](runs/t07-live-20261220b/NOTE.md), PRs #1–#14 |
| 20 · Would a team leave it running? | An independent ledger, seven controls on both workers, protected paths, and honest blocked cases kept as found. The verifier blocked ten wrong repairs (a local done flag, a key sent only on retries, a unique id per attempt, a delivery id as key, a job field that does not exist). Two were fixed by Tirion's one revision from the verifier's feedback; after the others the brief was improved, and the next run's repair passed. When the model key stopped working, the shift logged each failed slot and finished on time. | [night-20261219](runs/night-20261219/NOTE.md), [t07-live-20261220](runs/t07-live-20261220/NOTE.md), [shift-20261220](runs/shift-20261220/NOTE.md), [t03-t04-live-20261220](runs/t03-t04-live-20261220/NOTE.md) |
| 10 · Demo | One order, two invoices, a repair, a rejected repair, a pulled plug and a morning report, in under three minutes | The video |

## Demo video · 2 minutes 55 seconds

Record real screens only, and label any cut or speed-up on screen. Never present a drill or a rehearsal as the qualifying unattended run. Prepare these before recording:

1. Run `npm ci` in the project folder, once.
2. Open these browser tabs:
   1. [the preview index](https://aditya060806.github.io/deja-queue/);
   2. [the night shift report](https://aditya060806.github.io/deja-queue/runs/night-20261219/report.html);
   3. [the T07 report](https://aditya060806.github.io/deja-queue/runs/t07-live-20261220b/report.html);
   4. [PR #8](https://github.com/Aditya060806/deja-queue/pull/8);
   5. [the SonarQube Cloud project](https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue);
   6. [the SonarQube record](https://github.com/Aditya060806/deja-queue/blob/main/runs/sonarqube-main-20261220/NOTE.md);
   7. [the commit history](https://github.com/Aditya060806/deja-queue/commits/main).
3. In a terminal, change to the project folder and clear the screen. Use a large font, and hide the prompt's path if it shows a personal folder.

| Time | Screen | Narration (about 150 words a minute) |
|---|---|---|
| 0:00–0:20 | Terminal: `npm run reproduce`, which prints `Reproduction invoice count: 2` | "A customer ordered once. The worker crashed after the payment service committed the invoice, the queue retried, and the retry succeeded. Every dashboard is green, and the customer has two invoices. Déjà Queue is a night-shift crew that finds these retries and fixes them." |
| 0:20–0:50 | The T07 report's receipt, steps 01 and 02: the investigator's choice, the frozen case and the experiment facts | "Three Omega agents share the night. The investigator chooses a crash experiment. Here it reuses an order's key with a different amount. The harness runs it twice on the original worker, records the receiver's ledger and request log, and freezes the case with its hash. Two invoices, and the receiver never saw a key." |
| 0:50–1:20 | The receipt's repairer and Tirion steps, then the one-line diff; the commit history with "Tirion (session …)" | "The repairer turns those facts into a brief for Tirion, Sonar's coding agent. Tirion edits only the worker, in an isolated checkout: it sends the operation id as the idempotency key. Tirion also built this crew. Every commit names the Tirion session that wrote it." |
| 1:20–1:45 | The comparison table, 2 invoices against 1 with the conflict, and the seven controls; then PR #8 and its SonarQube Cloud check; then the SonarQube record of 39 → 0 | "Independent code, not a model, replays the frozen case: two invoices before, one after, and the changed amount refused as a conflict. Seven controls run on both workers. The candidate becomes a draft pull request, and it is ready only after SonarQube Cloud passes that exact revision. Tirion also fixed all 39 SonarQube findings on main." |
| 1:45–2:15 | Terminal, live: `npm run investigate -- --run plug --scenarios T06 --rehearsal`. When it prints `b01 verify started`, close the terminal window. Open a new one and run `npm run resume -- --run plug`. It prints `owner reclaimed`, resumes at `verify` and ends with the verdict | "We pull the plug in the middle of verification. This rehearsal uses scripted agents, so anyone can run it without a key; the real drill is in the repository. Resume takes over the dead controller's lock and continues at verify. Nothing that finished runs again, and Tirion is not asked twice." |
| 2:15–2:45 | The night shift report: the night in numbers (6 of 6 run, 4 of 5 verified, 4 attempts rejected, 21 of 21 slots, 15 of 15 rechecks held, 7 h 0 min unattended, 0 restarts); then T04's receipt, "Every repair attempt": attempt 1 blocked with its reasons, attempt 2 ready for review; then the preview index | "Overnight, the crew ran seven hours unattended: six of six scenarios, four repairs verified, fifteen rechecks held, no restart. It also rejected four wrong repairs. For T04, Tirion's first change sent the key only on retries. The verifier blocked it, Tirion revised it, and the revision passed. A second night ran SonarQube inside the workflow." |
| 2:45–2:55 | The README's "Start here" section | "Déjà Queue: Omega keeps the work going, Tirion writes the fix, and nothing is ready until the evidence and SonarQube agree. A person still decides." |

### Recording commands

```powershell
npm ci                                              # once, in the project folder
npm run reproduce                                   # 0:00, prints 2 invoices and exits 1, as labelled
npm run investigate -- --run plug --scenarios T06 --rehearsal   # 1:45, close the window at "verify started"
npm run resume -- --run plug                        # in a new terminal
npm run report -- --run plug                        # optional: runs/plug/report.html for the rehearsal
```

Before you record again, delete `.private/runs/plug` and `runs/plug`, or use a new run id.

## Feedback for the sponsors

**Tirion**
- **Worked:**
  - Headless `--prompt` with `--result-file`, a caller-chosen `--session-id`, `--resume` and `--max-model-requests` made it practical to supervise Tirion as a subagent. From 18 to 20 December, 58 headless development sessions (64 runs, counting resumed ones) wrote most of the application code.
  - Clear failure messages. When Google stopped accepting the key, Tirion said that retrying would fail the same way and where to change the key. When a session reached the free tier's limit of input tokens per minute, the message named the metric, the limit and Tirion's own 12,000-token framing.
  - The deny rules in `tirion-settings.toml` refused every `git commit` Tirion attempted. On 19 December they also refused a `git checkout` and a `git reset --hard HEAD` that would have discarded the supervisor's uncommitted acceptance tests.
  - `tirion permissions check` explained a denial exactly, down to the rule and its source.
- **Friction:**
  - The path: in a workspace whose path has non-ASCII characters (`D:\...\Déjà Queue`), Tirion resolved it to a different spelling and treated every file as outside the workspace. The first live repair stopped after one model request under `fail-on-ask`, and we moved candidate checkouts to an ASCII folder.
  - Local settings belong to the repository, so a deny rule meant for the main checkout also blocked edits in every linked worktree.
  - Request limits: a session that reached `--max-model-requests` in the middle of a multi-file change stopped with the build broken (lost imports, duplicate exports). Once, a session rewrote a 600-line file with `write_file` and dropped its comments.
  - The sandbox: inside the session's restricted-token sandbox, creating a directory junction failed with `EPERM`. Two of our tests failed there and passed outside it, and sessions called them pre-existing failures.
  - Ignored instructions: twice, a session ran a plain `tsc`, which emitted 62 `.js` files beside the sources. One session started an integration test in the background against its instructions, then waited on it. On 20 December one session ran an integration test it had been told not to run, and another edited the acceptance tests it had been told not to touch; review reverted the edit.
- **Missing:**
  - Per-checkout settings for linked worktrees.
  - Pacing for free-tier per-minute token limits: long sessions resend their context on every request and hit 250,000 input tokens per minute.

**Omega**
- **Worked:**
  - Write-through checkpoints through `onEvent`, plus `runner.resume`, made the pull-the-plug test straightforward. Two real drills resumed with 0 repeated steps.
  - The file tool journal, with idempotent tools.
  - Branch and fallback edges for the one-revision repair loop.
  - `SubagentSupervisor` with a file session store, for supervising Tirion.
  - `scriptedModel` and `functionModel` for model-free tests of the whole workflow. The rehearsal mode uses the same scripted crew.
  - When Google refused the key during the second shift, each failed step recorded which variable to set and a link to the troubleshooting page.
- **Friction:** the lock-file helpers (`createLockFile`, `lockOwnerRecord` and others) appear in the type declarations but are not exported from the package root. We used `withFileLock` with a long stale time to hold a controller lock for hours.
- **Missing:**
  - A documented long-held owner lease for controllers.
  - A durable scheduler that works with any provider: the recipe 41 CLI worker drains only some providers.

**SonarQube Cloud**
- **Worked:** automatic analysis of each draft pull request, usually within 30 seconds, reporting the pull request's own head commit, which let us match a verdict to an exact candidate revision. The web API was readable without a token for a public project.
- **Friction:** a project's first analysis computes no quality gate, so main showed `NONE` until the second push.

## What the participant must do

1. **Register** on the [Night Shift page](https://www.wemakedevs.org/hackathons/nightshift) with your WeMakeDevs account, if you have not.
2. **Record the video** from the plan above, with your own voice. Keep it under 3 minutes, check that no credential, token or personal folder is visible, and upload it (YouTube unlisted works).
3. **Fill in the feedback form** in the submission flow, using the notes above.
4. **Submit** on the WeMakeDevs project page: the repository, the SonarQube Cloud project link, the run log link, the video and the feedback, before 23 December, 11:59 PM IST (target 8 PM). Save the confirmation.
5. **Optional:** star Omega on GitHub for the HomeView draw, and post on X and LinkedIn tagging Sonar, Future AGI and WeMakeDevs for the social prize.
6. **Do not** merge any of the draft pull requests. Merging would fix the deliberately broken sample on main, and `npm run reproduce` would stop showing the duplicate.
7. **Optional, only for more live runs or Tirion sessions:** create a new free-tier Gemini key in Google AI Studio. Since 20 December Google refuses the old one ("The bound service account is deleted or disabled"); delete it there if it is still listed. Set the new key as `GEMINI_API_KEY` for the Omega agents and in Tirion's `google-2` provider profile (`/config`, then Provider profiles). The video and the submission need no key: `npm run reproduce`, the rehearsal and the reports run without one.

## Final checklist

- [ ] Each participant registered and on one team. (Participant)
- [x] Code, agents and runs created during the event window, on personal equipment, with no employer material.
- [x] Public GitHub repository with the MIT license, credits and a README (setup, variable names, commands, expected observations, recovery, cost, limitations).
- [x] Tirion as the primary builder, with every AI tool disclosed in the README: Tirion, Omega's agents, Gemini, Claude through Kiro as supervisor, ChatGPT and OpenAI Codex, and Kiro Crew.
- [x] SonarQube Cloud project imported (19 Dec, `Aditya060806_deja-queue`) with the default Sonar way gate, unchanged. The project link and badge are in the README.
- [x] The 39 issues from the first analysis fixed with Tirion, and SonarQube Cloud shows all of them closed as fixed: 0 open issues from fb274a1 on ([record](runs/sonarqube-main-20261220/NOTE.md)).
- [x] The main gate checked again after the final code push: OK at 35ca1c5, with 0 open issues (20 Dec). Later commits change only documents; check the badge once more before submitting.
- [x] A fresh clone of 35ca1c5 passes typecheck, 140 unit tests, 19 integration tests and preflight, reproduces the labelled duplicate, and replays three saved repairs with no model (20 Dec).
- [x] A direct link to a real log spanning six or more consecutive unattended hours: [night-20261219/events.jsonl](runs/night-20261219/events.jsonl). It covers 7.000 hours, with 596 events from one controller and no restart ([note](runs/night-20261219/NOTE.md)).
- [x] A pull-the-plug drill recorded on the release code ([drill-t03-20261220](runs/drill-t03-20261220/NOTE.md)).
- [ ] Video at most three minutes, with links that work signed out, clear audio and no credentials or private paths. (Participant)
- [ ] Feedback form completed in the submission flow. (Participant)
- [ ] Links and feedback added on the WeMakeDevs project page and submitted before 23 December 2026, 11:59 PM IST; confirmation saved. (Participant)
- [ ] Optional: social posts, star Omega. (Participant)
