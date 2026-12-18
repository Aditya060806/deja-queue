# Déjà Queue | Interface and interaction design

## Design direction

Build a read-only report that opens locally after a run. Use the visual hierarchy of a printed receipt with a developer trace underneath. The first screen should answer what broke, what changed and where a human is needed. A CLI starts and resumes campaigns. The report never runs shell commands on click.

## Screen 1 · Morning handover

All values in these wireframes are illustrative. Production copy must derive from run records. Never ship these examples as evidence.

```text
DÉJÀ QUEUE                 NIGHT SHIFT        [Run history]
Campaign 07       Finished · local sample       [Run log]

Good morning. One order had a twin.
1 ready for review     1 blocked     1 no failure observed

NEEDS YOU
Reservation     Lost response      Blocked       [Why?]
Invoice         Worker stopped     Ready         [Review]

ALL EXPERIMENTS                  [All statuses v]
Invoice         Redelivery         No failure    [Trace]

Shift duration   [actual]     Main gate  [View analysis]
Resume events    [actual]     Coverage   [run / planned]
```

Order rows by blocked, inconclusive, ready, then unaffected. Count unique cases. The summary links filter the list. Show the unfiltered total alongside filtered results. Run history opens a local index of completed reports. For the first release, hide it if only one exists.

## Screen 2 · Incident receipt

```text
< Morning report                           CASE INV-02
One order created two invoices              READY FOR REVIEW
Local sample · order A · interruption after ledger commit

                         Original          Candidate
Invoice count               2                  1
Order B control             1                  1
Job completed              Yes                Yes

01  Receiver committed the invoice          [Ledger]
02  Worker stopped before acknowledgement   [Trace]
03  Queue redelivered order A               [Input]
04  Tirion proposed a change                [Diff]
05  Verifier replayed the case              [Tests]

Candidate analysis  [revision + result]     [SonarQube]
Remaining risk      Concurrent workers were not tested.
Next action         Review the patch before merging.
[Copy replay command]   [Open evidence]   [Back to report]
```

The receipt links both revisions. The original and candidate must share the same scenario definition. A missing value reads “Unknown”. Show the trigger, result and next action even if every expandable section remains closed. The report should work offline apart from clearly marked external links.

## Screen 3 · Recovery trace

Use a vertical sequence with timestamps, run ID, agent, completed stage, saved artifact and next stage. A restart inserts a visible “Resumed” event. Show “Using saved repair” only when the saved hash matches. On a mismatch show “Blocked · evidence changed” and link to diagnostics. Separate the target worker stopping from the Omega process stopping.

## Interaction contract

| Situation | Required response |
|---|---|
| No cases yet | Explain the first CLI action. Never show fabricated counts. |
| Running | Show last recorded event and refresh time. A stale snapshot stays labelled as such. |
| Missing analysis | Display “Awaiting analysis” while polling and “Inconclusive” after timeout. |
| Blocked | Give the exact failed check, expected value, observed value and next action. |
| Copy unavailable | Reveal the complete selectable command with keyboard focus. |
| Evidence missing | Disable the broken link and remove the ready verdict. |
| All checks pass | Use neutral copy when no duplicate was observed. Never imply a failure for the sake of a joke. |

## Visual specification

- Use warm paper #FAF8F2, near-black ink #172321, dark green #146044 for verified outcomes, rust #97381F for blockers and slate #40526A for pending work. Pair every color with text and an icon.
- Use system sans at 16 px with 1.5 line height, 32 px report headline, 22 px case names and 14 px monospace IDs. Keep timestamps legible. Use a single dotted divider at the receipt total.
- At desktop widths cap content at 1040 px. Place the timeline beside the receipt above 900 px. Below 720 px stack sections, label every before/after value and wrap long hashes. Let code scroll within its own panel.
- Use semantic headings, native links and buttons, visible focus, keyboard-accessible details, text alternatives and no animation dependency. Test at 360 px and 1440 px, 200% zoom and with a keyboard.
- Render escaped text from logs. Only link to validated local evidence and expected external hosts. Never expose credentials or raw model prompts.

## Copy rule

“Good morning. One order had a twin.” is allowed only for a recorded two-invoice incident. Follow it immediately with the concrete outcome. If a repair fails, lead with what remains broken. Keep humor out of missing-data and error messages.
