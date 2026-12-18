# Night Shift | Evidence and submission

Verified against the [overview](https://www.wemakedevs.org/hackathons/nightshift), [rules](https://www.wemakedevs.org/hackathons/nightshift/rules) and [schedule](https://www.wemakedevs.org/hackathons/nightshift/schedule) on 18 December 2026. These pages supersede the earlier December 13 research notes.

## Target award

Aim for **Best use of both tools** ($1,500). The highest overall score wins this category. Sonar and Future AGI also select separate Tirion and Omega winners. A team can receive one cash award. Integration breaks a tied total. The morning report is judged separately. See [prizes](https://www.wemakedevs.org/hackathons/nightshift#prizes) and [judging](https://www.wemakedevs.org/hackathons/nightshift#judging).

| Points | What to capture during development | Where to show it |
|---|---|---|
| 25 · Tirion and SonarQube | Real Tirion session, change, analysis finding, correction and passing main gate on substantive code | Video and linked revision |
| 25 · Omega | Distinct decisions, handoffs, persisted stages, six-hour activity and a resumed job | Run log and recovery segment |
| 20 · Integration | Omega calls Tirion with a failing trace, evaluates actual analysis and blocks unverified changes | One incident receipt with linked evidence |
| 20 · Practical trust | Independent ledger, negative controls, limited changes and honest unresolved cases | Before/after replay and human decision |
| 10 · Demo | Clear story, readable labels, both tools and actual restart under three minutes | Publicly accessible video |

## Video edit · target 2 minutes 50 seconds

| Time | Screen | Narration cue |
|---|---|---|
| 0–12 s | One order and the ledger after a retry | “We ordered once. The worker crashed. Why are there two invoices?” Use only if recorded. |
| 12–34 s | Tirion developing the runner, actual SonarQube result and fix | Explain which code changed. Show the main gate. |
| 34–57 s | Omega investigator, receiver commit, worker termination, redelivery | Show how the ledger exposes a duplicate despite a completed job. Identify the sample. |
| 57–82 s | Saved reproduction, Tirion worker and narrow diff | Trace the failing case into the proposed repair. |
| 82–117 s | Stop the Omega controller during active verification, restart and finish | Keep run ID and patch hash visible. Show that completed work stayed complete. |
| 117–140 s | Same replay, pre-write interruption, second legitimate order and analysis | Explain what the repair preserved and which cases remain uncertain. |
| 140–160 s | Separate unattended run log and morning receipt | Show actual first and last timestamps, useful work between them, failures and pending review. |
| 160–170 s | Review action and repository | Close with the decision the maintainer can now make. |

Label cuts, sped-up footage and distinct runs. Never imply the manually interrupted demo is the qualifying unattended run. Keep a clean copy of the original clips. Judges may repeat the recovery test themselves.

## Morning report template

> Good morning. [One true observation from the ledger.]  
> During [duration], the crew exercised [completed / planned] cases on [revision].  
> [Case] produced [observed effect] after [trigger]. The replay showed [actual outcome].  
> [Failure or uncertainty] still needs attention because [reason].  
> Please [review the linked change / inspect the trace / resolve the missing prerequisite].  
> [Original evidence] · [Replay] · [Diff] · [Analysis] · [Run log]

Use a joke only if the evidence supports it. Replace every bracketed item. Surface failed and incomplete work even if no repair succeeds.

## Project description draft

Déjà Queue investigates what happens when a background worker finishes an action but loses the acknowledgement. Omega agents run controlled experiments against a local sample, collect a reproducible failure and ask Tirion to repair the worker. An independent verifier compares ledger entries before and after the change, tests a second legitimate request and checks SonarQube. The morning report shows what changed, what remains uncertain and what a maintainer should review.

Edit this draft to match delivered functionality. Include the actual tested revision, scenario count, supported workflows and limitations.

## Final checklist

- [ ] Confirm each participant registered and belongs to only one team. Current rules allow anyone worldwide, solo or up to four.
- [ ] Confirm the code, agents and SonarQube project were created during the event window, 17 December 12:01 AM through 23 December 11:59 PM IST. Use personal equipment and permitted material. No employer code, data or secrets.
- [ ] Provide the public GitHub URL, open-source license, credits and README. Include setup, environment variable names, exact commands, expected observations, recovery instructions, costs, target provenance and limitations.
- [ ] State how Tirion was the primary builder and disclose other AI tools, including Codex planning assistance. Give actual Omega roles and evidence links.
- [ ] Link the SonarQube Cloud project. Check the unchanged event gate passes on the latest main revision. Confirm the gate configuration with organizers if unclear.
- [ ] Provide a direct, accessible link to a real log spanning six consecutive unattended hours during the event. Answering an agent interrupts that window.
- [ ] Check video length is at most three minutes, links work signed out, audio is clear and no credentials or private data appear.
- [ ] Complete the required Tirion and Omega feedback form in the submission flow. For each tool describe what worked, a specific failure or friction, its impact and a missing feature. Use actual experience.
- [ ] Add the links and feedback through the WeMakeDevs project page. Check the live fields and submit before 23 December 2026 at 11:59 PM IST. Save confirmation and revisit the submitted links.
- [ ] Optional extras include showing the report in the demo, entering the social bonus per the current prize instructions and starring [Omega](https://github.com/future-agi/omega) by the deadline for the draw. None replaces a required deliverable.

The public instructions do not establish a specific video host or the account-specific feedback URL. Use the current submission flow. For clarification use the [event Discord](https://discord.gg/wemakedevs).
