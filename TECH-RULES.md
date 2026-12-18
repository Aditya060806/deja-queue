# Déjà Queue | Architecture and technical rules

These are implementation decisions for the proposed build. Only the linked event requirements are mandatory for the hackathon. Confirm installed APIs against the official examples before coding.

## Stack

| Layer | Choice and rationale |
|---|---|
| Runtime | Node.js 22.18 or newer, npm lockfile, strict TypeScript. Pin the version that passes the first clean install. |
| Agent runtime | Omega core, SDK and memory from the @future-agi scope. Use documented durable workflows and role handoffs. |
| Development and repairs | Tirion as primary builder and headless coding worker. Record the exact installed CLI version and supported flags. |
| Local system | Separate worker child process, loopback-only receiver and separate SQLite stores for the job queue, receiver ledger and campaign evidence index. |
| Verification | Node test runner, Git diffs, SHA-256 artifact hashes and SonarQube Cloud. |
| Presentation | Static HTML and CSS generated from a structured report. Minimal browser JavaScript for filtering and copying. |

## Proposed repository layout

```text
src/cli/            start, resume, replay, report
src/agents/         investigator, repairer, verifier
src/workflows/      Omega workflow and persisted handoffs
src/adapters/       invoice and reservation job adapters
src/evidence/       event writer, hashes, report data
src/report/         HTML templates and stylesheet
sample/worker/      allowed repair scope
sample/receiver/    independent service and ledger
tests/contracts/    protected assertions and controls
tests/recovery/     forced stop and resume tests
runs/<run-id>/      sanitized export for reviewers
.private/           ignored state, databases and raw traces
```

## What each agent decides

1. **Investigator** reads job configuration, past results and allowed trigger points. It chooses an untested case and explains the choice. The runner checks that the choice is allowed, executes the baseline and failure case, and returns observed counts. Save the minimal reproducible input and an executable regression test before requesting edits.
2. **Repairer** receives the failing trace, relevant worker files and constraints. It asks Tirion to propose a minimal change in an isolated checkout. It can request one revision after actionable test or SonarQube feedback. Record attempts and diffs. Block after two attempts per incident by default.
3. **Verifier** receives an immutable case definition and candidate revision. It selects relevant extra controls and explains results. Protected code always runs the required matrix and computes the verdict. The agent cannot override it. The reporter renders the resulting facts even if the model is unavailable.

Use Omega for actual scheduling, handoffs and persisted progress. The evidence index provides independent audit data. Do not use an ordinary loop with decorative agent labels.

## Job adapter

Each adapter declares a job type, test data factory, permitted interrupt points, delivery mechanism, independent readout and expected result. Keep the following calls in the runner contract. Names here are proposed application interfaces.

| Operation | Meaning |
|---|---|
| prepare(seed) | Create a fresh isolated test namespace and return the logical order and expected facts. |
| deliver(operation, attempt) | Dispatch the same logical input under a unique attempt ID. |
| interrupt(point) | Wait for the named barrier and apply the requested fault once. Record confirmation or timeout. |
| observe() | Query the receiver ledger and queue independently, including amount, count, owner and final job state. |
| reset() | Dispose only of this case’s sandbox after exporting evidence. Never modify a saved baseline. |

## The invoice experiment

Use integer minor units and a fixed currency. One logical order is entitled to one invoice in this sample. Keep its operation ID stable across retries. Record delivery IDs separately. An original worker can submit a fresh creation request on each attempt. The receiver must keep a durable record of all accepted effects.

For a precise interruption, the receiver commits first. The worker signals the harness and pauses before acknowledging. The harness confirms the ledger entry, terminates only the worker and redelivers the job. For the lost-response case the receiver commits but closes the connection before sending a reply. For the pre-write control the receiver accepts nothing on the first attempt. Never depend on a guessed sleep interval.

A candidate may reuse an operation key when the receiver supports it. Enforce uniqueness at the receiver atomically and compare the payload before returning a previous result. Do not use a fresh delivery ID as the logical key. If the service lacks deduplication or a reliable lookup, block ambiguous outcomes for human reconciliation. A local “done” flag alone cannot close the remote crash window.

Keep receiver behavior identical across original and candidate runs. If the receiver already supports optional keys, document that capability. If it requires modification, treat that as a separate reviewed change beyond the worker-only demo.

## Durable execution

Campaign stages proceed through preflight, baseline, experiment, reproduction, repair, verification, analysis and report. A case with no failure goes directly to reporting. A failed prerequisite records a blocked decision. Store the Omega run identifier, campaign ID, source revision, case ID, seed, stage, attempt, input hash, output hash and artifact path at each boundary.

- Use one campaign owner at a time. On resume, acquire ownership and validate the pinned source and saved hashes.
- Write artifacts to temporary files, publish atomically and record a durable completion marker. Reconcile incomplete writes before scheduling new work.
- Give each repair attempt a stable request ID. If the process dies during a call, inspect its isolated checkout and receipt first. Reuse a valid completed result. When the outcome is unknown and cannot be reconciled, block instead of duplicating a costly action.
- Only redo an interrupted, repeatable experiment in a clean namespace. Never discard completed stages. Use one receipt per run and case and regenerate the index from receipts.
- Keep the campaign’s recovery separate from fault injection in the target application. The target runner cannot terminate the controller.

## Evidence and analysis

Each public event contains UTC time, sequence, run, case, role, stage, attempt, status, observation and relative evidence link. Capture start/end timestamps, scheduled waits and errors. Export sanitized events as events.jsonl, a manifest of revisions, a report and per-case input, ledger snapshots, test output, diff and analysis metadata. Use synthetic values. Keep credentials, raw prompts, databases and personal paths private.

Use a separate checkout for the candidate. Reject changes outside the allowlist, changes to tests or analysis settings, skipped checks and missing files. Apply the candidate against the pinned baseline and run the verifier from trusted source. Persist the exact revision and analysis ID. A passing main analysis cannot stand in for a different patch. Check available branch or PR analysis in the actual account on day one. If unavailable, leave the candidate pending or blocked and report the main gate separately. Never weaken the event gate. Human review precedes any merge.

## Operating limits

Default to one active experiment, two repair attempts per incident and bounded waits for tools. Configure the model budget before starting. Log budget use when measurable. On exhaustion, stop new model calls and report incomplete cases. Pass repository data as data, never executable instructions. Restrict test traffic to loopback, with explicit exceptions for configured model, GitHub and SonarQube integrations. Use only a personally controlled target.

## References

[Event setup](https://www.wemakedevs.org/hackathons/nightshift#get-started) · [Omega cookbook](https://github.com/future-agi/omega/blob/main/examples/cookbook/README.md) · [Tirion automation](https://tirioncode.com/docs/automation/) · [SonarQube Cloud and GitHub](https://docs.sonarsource.com/sonarqube-cloud/getting-started/github/) · [Temporal retry semantics](https://docs.temporal.io/activity-definition) · [BullMQ jobs](https://docs.bullmq.io/patterns/idempotent-jobs)
