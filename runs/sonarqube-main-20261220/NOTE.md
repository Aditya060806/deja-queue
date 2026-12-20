# SonarQube Cloud findings on main, and their fixes · 19–20 December 2026

Project [`Aditya060806_deja-queue`](https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue), automatic analysis, the default Sonar way quality gate, unchanged. Both files here are read from the SonarQube Cloud web API (`api/issues/search`, `api/qualitygates/project_status`, `api/measures/component`). Each keeps the fields shown and drops the rest, such as the git author of each line.

## Before

[before.json](before.json), read on 20 December at 06:50 UTC, holds the 39 open issues from the first analysis of main (86c389b, 19 December, 15:50 UTC). They were unchanged through a14b9d1, and the ratings were D for reliability and C for security:

- 5 bugs, all typescript:S2871: sorts without a compare function.
- 27 vulnerabilities: 23 typescript:S4036 (`git` started by name, found through PATH) and 4 typescript:S2245 (`Math.random` for temporary file names).
- 7 code smells: 4 typescript:S8786 (regular expressions with super-linear backtracking) and 3 typescript:S7773 (`parseInt` instead of `Number.parseInt`).

The gate already passed, because it checks only new code.

## After

[after.json](after.json), read on 20 December at 07:44 UTC, has 0 open issues.

- All 39 original issues are `CLOSED` as `FIXED`, by the analysis of 4931e21 at 07:34 UTC.
- That analysis flagged one more S2871, an older sort in `src/repair/candidate.ts` that no earlier analysis had reported. The analysis of fb274a1 at 07:43 UTC closed it as `FIXED`.
- Measures: 0 bugs, 0 vulnerabilities, 0 code smells, 0 security hotspots, an A rating for reliability, security and maintainability, and 1.5% duplication over 5,172 lines.
- The gate passes.

## The fixes

Tirion made every application change, from the supervisor's prompts, on Gemini 3.5 Flash Lite. The supervisor reviewed each batch, ran the typecheck and unit tests, and committed it.

| Finding | Fix | Commit | Tirion session |
|---|---|---|---|
| S2871, 5 + 1 | Every sort uses `byCodeUnit`, which keeps the plain code-unit order. Saved manifests and receipts depend on that order, and `tests/manifest-order.test.ts` pins it. | d7b682b, fb274a1 | `sess_701efcc1a70851cb`, `sess_3b48c7fc400a521a` |
| S2245, 4 | Temporary file names use `crypto.randomBytes`. | d7b682b | `sess_701efcc1a70851cb` |
| S7773, 3 | `Number.parseInt`. | d7b682b | `sess_701efcc1a70851cb` |
| S8786, 4 | The SonarQube host's trailing slashes are trimmed in a loop. Code fences are removed from agent replies with string methods (`src/workflows/agent-text.ts`). | d7b682b, b7090ed | `sess_701efcc1a70851cb`, `sess_2494f4709753cbd2` |
| S4036, 23 | git runs from one absolute path: `DQ_GIT_PATH`, else the usual install location, else the first absolute PATH directory that holds it (`src/repair/git.ts`). | 698b243, 30a1921 | `sess_989789092e7d443f`, `sess_65fede65ef0b42ee` |

In review, the supervisor (Kiro) fixed three defects in `git.ts`:

- It read the wrong variable for the 32-bit Program Files folder.
- It accepted a directory as the executable.
- It cast the options to `any`.

The supervisor also routed the preflight and publishing runners through the same git path (4931e21), although SonarQube Cloud had not flagged them. After the remediation, all of these pass: the typecheck, 119 unit tests, 18 integration tests and the labelled reproduction (exit 1, 2 invoices).

## Later: 21 December

The analysis of 7788aa8 (20 December, 23:15 UTC) reported one new issue, typescript:S8786 (major), in the hardening code: `/[\\\/]+$/` in `pathSpellings` (`src/workflows/campaign-tools.ts`) backtracks super-linearly. The gate stayed OK. Tirion (`sess_fabad0c7e84d9088`) replaced it with a loop in eceed8e, and the analysis of c34c741 at 23:29 UTC closed it as `FIXED`. That makes 41 issues reported on main since the first analysis, all closed as fixed; main then had 0 open issues and 0 security hotspots, A ratings and 1.3% duplication over 5,973 lines.
