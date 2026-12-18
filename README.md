# Déjà Queue
**One order. Two invoices. What happened between them?**

Night Shift · 18–23 December 2026 build plan · All dates and deadlines use IST

Déjà Queue investigates background jobs that repeat or lose work after an interruption. Each morning, the maintainer gets a reproducible failure, a proposed repair and the evidence for accepting or rejecting it. This repository starts as a planning pack. Replace this introduction with actual install, run and recovery instructions as the implementation lands.

## Start here

1. Open [todo.md](todo.md) for the build order, first Tirion prompt and deadlines.
2. Read the [PRD](PRD.md) for scope, outcomes and acceptance criteria.
3. Follow the [interface design](DESIGN.md) for the receipt, report and interaction states.
4. Use the [technical rules](TECH-RULES.md) for architecture, data, recovery and integrations.
5. Execute the [verification plan](TEST-PLAN.md) before signing off a repair.
6. Use the [submission guide](SUBMISSION.md) to collect proof from day one and edit the video.

## The first milestone

Run one invoice job locally. Interrupt it after the invoice exists. Retry the same order. Count the invoices in the independent ledger. Save the evidence. Have Tirion repair the worker, then replay the identical case against the patch. A genuine second order must still succeed. Get this working before adding any visual polish.

## Project status and disclosure

Planning assistance came from OpenAI Codex. Use Tirion as the primary development tool. Update this disclosure with the actual scope of each tool used. Keep actual results, links and run times separate from design examples. The final README must identify the sample application, its license, required model access, setup and operating costs, supported cases and limits, and link the submission artifacts. See [submission guide](SUBMISSION.md).

[Official challenge](https://www.wemakedevs.org/hackathons/nightshift) · [Rules](https://www.wemakedevs.org/hackathons/nightshift/rules) · [Schedule](https://www.wemakedevs.org/hackathons/nightshift/schedule) · [Resources](https://www.wemakedevs.org/hackathons/nightshift/resources)
