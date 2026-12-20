# Tirion at work: three of its own session records

Tirion wrote most of Déjà Queue's code in headless sessions, one supervised task at a time, and it is also the repair agent the crew calls at runtime. These pages are Tirion's own records of three of those sessions, exported on 20 December 2026 with `tirion sessions export <id> --html`. Each page has Tirion's sections for the session: the task it was given, the conversation with its tool calls, the files, the cost, the savings and the work log.

| Session | What Tirion did | Model and size |
|---|---|---|
| [`sess_701efcc1a70851cb`](sess_701efcc1a70851cb.html) | Fixed twelve of SonarQube Cloud's findings from its first analysis of main (task 2b-18a): five bugs (S2871), four pseudorandom-number vulnerabilities (S2245) and three more. [The full record of all 39](../sonarqube-main-20261220/NOTE.md). | Gemini 3.5 Flash Lite, 42 model calls |
| [`sess_bc71ab350a8daaa9`](sess_bc71ab350a8daaa9.html) | Added the job's fields to the repair brief (task 2b-21), the fix for the two repairs the second night shift blocked ([commit 5f7969c](https://github.com/Aditya060806/deja-queue/commit/5f7969c), [the live check](../t03-t04-live-20261220/NOTE.md)). | Gemini 3.1 Flash Lite, 11 model calls |
| [`sess_18f934eb43067192`](sess_18f934eb43067192.html) | Called by the crew itself, not by a person: the repair of T07 in [t07-live-20261220b](../t07-live-20261220b/NOTE.md). Told to edit only the worker, in an isolated checkout, Tirion made the worker send the operation id as the idempotency key. Independent verification passed the candidate, and SonarQube Cloud passed it as draft PR [#8](https://github.com/Aditya060806/deja-queue/pull/8). | Gemini 3.5 Flash Lite, 5 model calls |

The pages work offline: each is a single file with inline styles and no scripts. On GitHub they show as source, so open them from the [report preview](https://aditya060806.github.io/deja-queue/runs/tirion-sessions/sess_18f934eb43067192.html).

How these copies were made:

- Tirion's export withholds secret values itself. Each page says "0 values withheld".
- Before publishing, `.private/tirion-build/publish-tirion-sessions.mjs` replaced local folder paths with placeholders (`<repo>`, `<home>`, `<temp>`, `<candidates>`, `<work>`). It refuses any page in which a local path, a personal name or a credential-shaped string remains. Nothing else was changed.
- The costs the pages show are Tirion's estimates at list prices. Every session ran on Gemini's free tier, so nothing was billed.

From 18 to 20 December there were 58 development sessions. From commit 1b4c1fa on the evening of 18 December, every code commit says what Tirion wrote, or that the supervisor wrote the change, and most name the Tirion session. The five code commits before it do not say who wrote them. Tirion's savings report for this workspace and its worktrees (`tirion savings --scope workspace`), across 83 sessions that include the runtime repairs, estimates $4.71 at list prices against about $9.27 without its savings: "a reduction of at most 49.15%".
