# Night Shift | Evidence and submission

Verified against the [overview](https://www.wemakedevs.org/hackathons/nightshift), [rules](https://www.wemakedevs.org/hackathons/nightshift/rules) and [schedule](https://www.wemakedevs.org/hackathons/nightshift/schedule). Rules checked again on 19 December 2026: public repo with a license, README and no secrets; built with Tirion, agents on Omega; the main branch passes the event's SonarQube quality gate, unchanged; at least 6 unattended hours with a log; a video of 3 minutes or less showing Tirion, the agents and the pull-the-plug test; the feedback form.

## Target award

Aim for **Best use of both tools** ($1,500). The highest overall score wins this category; integration breaks a tied total. The morning report is judged separately.

| Points | What we can show | Where |
|---|---|---|
| 25 · Tirion and SonarQube | Tirion sessions that built the crew (commit messages name each), Tirion as the repair agent at runtime, SonarQube Cloud findings and fixes, the main gate | Video, commits, SonarQube project |
| 25 · Omega | Three agents with distinct roles and handoffs, write-through checkpoints, tool journal, controller lock, a resumed batch with no repeated step, a seven-hour unattended shift | `runs/`, recovery segment |
| 20 · Integration | Omega hands every code change to Tirion; nothing is called ready until verification passes and SonarQube passes that exact revision | One receipt per case |
| 20 · Practical trust | Independent ledger, seven controls on both workers, protected paths, honest blocked and failed cases | `runs/t03-live-20261219`, receipts |
| 10 · Demo | One order, two invoices, a repair, a pulled plug, a morning report | Video |

## Project description

Déjà Queue is a night-shift crew for background jobs that repeat a side effect after a crash and a retry. Omega agents run controlled crash experiments against a deliberately faulty invoice worker: the worker stops after the receiver commits, the reply is lost, or the job is simply delivered twice. Each reproduced failure is frozen with its inputs and hashes, and a repairer agent briefs Tirion, which edits only the worker in an isolated git checkout. Independent code then replays the frozen case on the original and the candidate, runs seven control scenarios on both, runs the candidate's own suite and checks that no protected file or saved evidence changed. A candidate is ready for review only when SonarQube Cloud also passes its exact revision, and nothing is ever merged. The shift runs for hours on Omega's durable workflows, survives a pulled plug without repeating finished work, and leaves a morning report that leads with what needs a person.

Delivered and recorded (19 December 2026): the first independently verified Tirion repair of T03 (2 invoices before, 1 after, all controls pass), a real pull-the-plug drill with 0 repeated steps, and a 30-minute rehearsal shift with 5 of 5 slots succeeded. The seven-hour unattended shift `night-20261219` then ran 21 of 21 slots with one controller and no restart. Five of six scenarios reproduced a duplicate, and Tirion's repairs of four passed verification and 15 rechecks with new seeds. One case stayed blocked after the repairer misread it. SonarQube Cloud passed all seven verified candidates at their exact revisions, as draft pull requests #1 to #7. Limitations: one local sample target; concurrent deliveries are not tested; the night shift ran before SonarQube Cloud was connected, so its candidates were analysed after it ended.

## Demo video · target 2 minutes 50 seconds

Every clip must be a real recording; label cuts and speed-ups on screen.

| Time | Screen | Narration | Source |
|---|---|---|---|
| 0:00–0:15 | `npm run reproduce` printing `Reproduction invoice count: 2` | "We ordered once. The worker crashed after the invoice was committed. The retry succeeded. Why are there two invoices?" | Terminal |
| 0:15–0:35 | Tirion headless session log and a commit naming the Tirion task; SonarQube project page | "Tirion built this crew: the harness, the verifier, the Omega workflow. SonarQube checks every push." | `.private/tirion-build` stream, GitHub commits, SonarQube Cloud |
| 0:35–1:00 | `npm run investigate -- --run demo --scenarios T03` with events scrolling; the investigator's rationale | "The investigator picks the crash. The experiment kills the worker between commit and acknowledgement, twice, and freezes the case." | Live run, `events.jsonl` |
| 1:00–1:25 | The repair task, Tirion's one-file diff, the verification table | "The repairer briefs Tirion. Tirion sends the operation id as an idempotency key. The verifier replays the frozen case: two invoices before, one after, and all seven controls, including a crash before the write and a second legitimate order." | `runs/t03-live-20261219b` |
| 1:25–2:00 | Pull the plug during `verify`: close the terminal, run `npm run resume`, events show `owner.reclaimed`, `batch.resumed next verify` | "We pull the plug in the middle of verification. Resume takes over the dead controller's lock and continues at verify. Nothing finished runs again, and Tirion is not asked twice." | Fresh drill, same as `runs/drill-t04-20261219` |
| 2:00–2:25 | The overnight shift's report: span, slots, waits, rechecks | "Overnight the shift investigated every scenario and soaked each verified repair with new seeds. Waits are logged as waits." | `night-20261219` report, clearly labelled as a separate run |
| 2:25–2:50 | A blocked case and `AWAITING_ANALYSIS`, then the replay command | "It admits what failed: here Tirion could not read its checkout, and the case was blocked. Nothing is ready until SonarQube passes that exact revision. Anyone can replay the evidence without a model." | `runs/t03-live-20261219`, `npm run replay` |

Never imply the demo drill is the qualifying unattended run. Keep the uncut originals.

## Feedback for the sponsors (from this build)

**Tirion**
- Worked: headless `--prompt` with `--result-file`, caller-chosen `--session-id`, `--resume` and `--max-model-requests` made it practical to supervise Tirion as a subagent. Deny rules in `tirion-settings.toml` refused every `git commit` Tirion attempted during development, and on 19 December also a `git checkout` and a `git reset --hard HEAD` that would have discarded the supervisor's uncommitted acceptance tests. `tirion permissions check` explained a denial exactly, down to the rule and its source.
- Friction: in a workspace whose path has non-ASCII characters (`D:\...\Déjà Queue`), Tirion resolved the path to a different spelling and treated every file as outside the workspace. Impact: the first live repair stopped after one model request under `fail-on-ask`; we moved candidate checkouts to an ASCII folder. Also, Local settings belong to the repository, so a deny rule meant for the main checkout also blocked edits in every linked worktree.
- Friction: a session that reached `--max-model-requests` in the middle of a multi-file change stopped with the build broken (lost imports, duplicate exports); once it rewrote a 600-line file with `write_file` and dropped its comments. Inside the session's restricted-token sandbox, creating a directory junction failed with `EPERM`, so two of our tests failed there and passed outside it; the session called them pre-existing failures.
- Missing: per-checkout settings for linked worktrees, and pacing for free-tier per-minute token limits (long sessions resend their context on every request and hit 250,000 input tokens per minute).

**Omega**
- Worked: write-through checkpoints through `onEvent` plus `runner.resume` made the pull-the-plug test straightforward; the file tool journal with idempotent tools; branch and fallback edges for the one-revision repair loop; `SubagentSupervisor` with a file session store for supervising Tirion; `scriptedModel` and `functionModel` for model-free tests of the whole workflow.
- Friction: the lock-file helpers (`createLockFile`, `lockOwnerRecord` and others) appear in the type declarations but are not exported from the package root; we used `withFileLock` with a long stale time to hold a controller lock for hours.
- Missing: a documented long-held owner lease for controllers, and a durable scheduler that works with any provider (the recipe 41 CLI worker drains only some providers).

## Final checklist

- [ ] Each participant registered and on one team. (Participant)
- [x] Code, agents and runs created during the event window, on personal equipment, with no employer material.
- [x] Public GitHub repository with the MIT license, credits and README (setup, variable names, commands, expected observations, recovery, cost, target provenance, limitations).
- [x] Tirion as the primary builder, with every AI tool disclosed in the README: Tirion, Omega's agents, Gemini, Claude through Kiro as supervisor, ChatGPT and OpenAI Codex, and Kiro Crew.
- [x] SonarQube Cloud project imported (19 Dec, `Aditya060806_deja-queue`, default Sonar way gate, unchanged), the gate passing on main (first passing analysis at 6c31c18), and the project link and badge in the README.
- [x] The 39 issues from the first analysis (5 bugs, 27 vulnerabilities, 7 code smells) fixed with Tirion, and SonarQube Cloud shows all of them closed as fixed: 0 open issues from fb274a1 on ([record](runs/sonarqube-main-20261220/NOTE.md)).
- [ ] Check the main gate again after the final push.
- [x] A direct link to a real log spanning six consecutive unattended hours: https://github.com/Aditya060806/deja-queue/blob/main/runs/night-20261219/events.jsonl (7.000 hours, 596 events from one controller, no restart; see [the run note](runs/night-20261219/NOTE.md)).
- [ ] Video at most three minutes, links work signed out, clear audio, no credentials or private paths. (Participant records the narration.)
- [ ] Feedback form completed in the submission flow, using the notes above.
- [ ] Links and feedback added on the WeMakeDevs project page and submitted before 23 December 2026, 11:59 PM IST; confirmation saved. (Participant)
- [ ] Optional: report in the demo (planned), social posts, star Omega.
