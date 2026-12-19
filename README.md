# Déjà Queue

**One order. Two invoices. What happened between them?**

A Night Shift hackathon project investigating software that repeats or loses work after crash and retry. The intended overnight crew uses Omega to coordinate experiments, Tirion to propose repairs, and independent verification plus SonarQube to decide what is ready for human review.

## Current status

Milestone 1 is a deliberately faulty local sample, not a complete autonomous agent or a production reliability guarantee. The parent owns a persistent SQLite ledger and an in-memory disposable job queue. A real child worker uses IPC to request an invoice commit and report the post-commit barrier. The parent terminates that worker before acknowledgement and waits for its exit, then redelivers the same logical operation to a fresh worker. The original sample has no deduplication, so two invoice rows are possible.

The verified T01 and T03 harness tests passed. The independent ledger showed one invoice for the normal case and two invoices with the same logical operation ID after the controlled crash and redelivery. The separate regression assertion deliberately fails on the faulty baseline because it expects one invoice.

## Setup and replay

Use Node.js 24 or later (the sample uses built-in node:sqlite) and npm. From the repository root:

~~~powershell
npm ci
npm run typecheck
npm test
npm run reproduce
~~~

Expected: the typecheck succeeds and npm test passes both tests. npm run reproduce prints Reproduction invoice count: 2 and exits with assertion failure (2 !== 1). That failure is intentional and proves the baseline bug. No actual payment or external service is involved. Tests use disposable files under .private/.

[Actual milestone 1 verification log](runs/milestone-1/verification.log) includes observed command exits and independently queried SQLite invoice rows. It is a short development verification and is not the required six-hour unattended campaign.

## Project documents

- [Product requirements](PRD.md)
- [Design](DESIGN.md)
- [Technical rules](TECH-RULES.md)
- [Verification plan](TEST-PLAN.md)
- [Implementation checklist](todo.md)
- [Submission guide](SUBMISSION.md)

## Remaining work

A first Omega workflow now runs an investigator, the deterministic experiment and a verifier, with real workflow checkpoints. Runtime Tirion repair, SonarQube integration, independent acceptance of candidate changes, the morning report, the controller recovery drill and the six-hour run remain to be implemented. The current sample is IPC-based and supports only the normal and post-commit crash scenarios. No claim is made about concurrent delivery or exactly-once behavior.

## Development and AI disclosure

Tirion authored the application code through Gemini, including the real child-worker reproduction and corrections. OpenAI Codex assisted with planning, dependency setup, test verification, and repository documentation. Kiro Crew assisted with the initial Git, tool setup and Tirion orchestration. Claude, through Kiro, now supervises the Tirion sessions and reviews each change. It also wrote test code only: the integration-test cleanup fix, the fake Tirion test modes and the verifier acceptance tests. The runtime uses the official Omega SDK for the initial agent handoff and checkpoint persistence. The complete autonomous repair workflow is still in development.

Do not place API keys in the repository. Use protected provider configuration or environment variables. License: MIT. This project was created for the [Night Shift hackathon](https://www.wemakedevs.org/hackathons/nightshift).
## Omega workflow (milestone 2A)

After configuring a valid Gemini key locally, run from the repository root:

    npm run omega:smoke -- my-first-run

Use a new ID each time. The workflow runs the investigator, the real local experiment and the verifier. It persists checkpoints under .private/omega-run/. The actual short run with Gemini 3.5 Flash Lite completed, recorded a confirmed worker crash and two invoices, and reported BUG_CONFIRMED. The separate finished-run checks refused duplicate starts and resume without changing the stored checkpoint.

- [Observed run summary](runs/milestone-2a/summary.json)
- [Sanitized Omega events](runs/milestone-2a/events.jsonl)

The resume command exists, but the controller crash/restart test and durable tool-journal verification are pending. These files are short development evidence only.
