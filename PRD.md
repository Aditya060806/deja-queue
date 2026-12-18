# Déjà Queue | Product requirements

Version 1 · Night Shift · 18 December 2026 · Proposed scope

## The problem

A worker creates an invoice and crashes just before acknowledging the job. The queue sees an unfinished task and delivers it again. The customer sees two invoices. A green build and a successful retry can both hide that mistake.

A backend maintainer needs to know which retries are safe after code changes. Reproducing the precise interruption by hand is tedious. Déjà Queue runs those experiments overnight in an isolated copy, gives Tirion the smallest proven failure and checks the proposed change against the original evidence.

## Who uses it

| User | Decision | Evidence needed |
|---|---|---|
| Developer finishing a shift | Can I leave this running? | Local target, allowed jobs, time and model limits, preflight result |
| Maintainer arriving in the morning | Should I review this change? | Before and after ledger entries, diff, tests, SonarQube analysis and unresolved risks |
| Reviewer reproducing a claim | Can I trust the result? | Source revision, saved operation, failure point, replay command and independent counts |

## What a successful shift feels like

Select the local sample, pick invoice creation and start a campaign. The investigator confirms the normal path, then tries redelivery, a stopped worker and a lost acknowledgement. Each case gets a fresh database. A failure produces an incident receipt linked to its trace. The repairer sends the relevant case to Tirion. A separate verifier replays it and tests for regressions. The morning report puts blocked cases and decisions first. The maintainer chooses whether to merge.

## Scope and priorities

**P0 means necessary for our credible demo.** Deliver one TypeScript repository, an invoice worker, all three failure cases, three cooperating Omega roles, a bounded Tirion repair, independent verification, durable recovery, a real SonarQube check, a six-hour log and a readable report.

**P1 means demonstrate reuse.** Add a warehouse reservation job using the same runner. Reserve three units against a ten-unit stock level. Retrying the same operation must leave seven units and one reservation. Two distinct three-unit requests must leave four. Add a permitted existing project example if time allows and clearly identify its origin.

**Out of scope.** No real invoices, production credentials, customer data, arbitrary repository execution, automatic merges or claims that every possible retry is safe. The target must expose controllable boundaries and observable effects. A local sample is acceptable under the event FAQ.

## Product requirements and acceptance

| ID | Requirement | Acceptance condition |
|---|---|---|
| R1 | Validate the campaign | A missing adapter, unsafe endpoint, dirty baseline or unavailable required tool stops the run with a corrective message before any experiment. |
| R2 | Establish a baseline | One normal order yields exactly one correct invoice and a completed job. A broken normal path blocks that case. |
| R3 | Reproduce a failure | Each case records a stable operation ID, fresh attempt IDs, trigger confirmation, ledger and completion state. An unobserved trigger is inconclusive. |
| R4 | Preserve a regression test | The saved test fails on the original revision for the recorded reason. It can run independently of the model. |
| R5 | Propose a narrow change | Tirion edits only the allowed worker path in an isolated copy. The reviewer can inspect the diff and the acting agent. |
| R6 | Verify independently | Replay the same input, check a distinct order, run the existing suite and inspect the matching SonarQube result. Any missing evidence prevents approval. |
| R7 | Resume work | Stopping the campaign during verification preserves completed investigation and repair work. Restart uses the same run and patch without a second repair request. |
| R8 | Hand over the result | A maintainer can open each issue, see the observed outcome and find the next action from a single report without reading raw logs. |
| R9 | Prove autonomy | Export a sanitized chronological record covering at least six consecutive unattended hours, with meaningful work, waits, errors and handoffs distinguished. |

## Decision rules

- **Ready for review** requires a reproduced failure, passing replay and controls, intact verification files, a passing suite and a matching green analysis. Human approval remains outstanding.
- **Blocked** means a known failure remains, a prohibited edit occurred or a budget ran out. Show the reason and next action.
- **Inconclusive** means the experiment, trigger or analysis could not be verified. Preserve the uncertainty.
- **No failure observed** applies only to the tested cases that actually ran. A passing case never creates a repair request.

## Measures to publish

Report unique scenarios completed out of planned, confirmed failures, verified repairs out of attempted repairs, blocked and inconclusive cases, elapsed unattended time and repeated completed steps after restart. Show absolute counts with denominators. Count a repaired incident once even after many replays. Target at least one independently verified repair and zero repeated completed stages in the recovery drill. These are project goals, not measured results.

## Product risk

The easiest false fix suppresses all retries. It passes a duplicate-only test while losing work when the first attempt failed before writing. The verifier must therefore test both sides of the write and a second legitimate order. If the receiver cannot distinguish a lost response from a lost request, escalate for reconciliation instead of reporting success.
