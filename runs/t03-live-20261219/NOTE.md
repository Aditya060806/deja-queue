# First live attempt · T03 · 19 December 2026, 09:13–09:14 UTC

This is a real run with real Omega agents (Gemini 3.5 Flash Lite) and real Tirion. The repair failed, and the verifier blocked the case.

- The investigator chose T03 and the experiment reproduced the duplicate twice: 2 invoices for one order.
- The repairer wrote a brief for Tirion from the recorded facts.
- Tirion made one model request and stopped with `permission_fail`: both file reads it attempted were refused. The candidate checkout was inside the project folder, whose path contains non-ASCII characters (`Déjà Queue`). Tirion resolved that path to a different spelling and treated every file in the checkout as outside its workspace. The run uses `--prompt-permission-mode fail-on-ask`, so nothing outside the workspace is approved.
- The verifier ran no behaviour checks on a failed repair and recorded `BLOCKED`, with reasons `no change was proposed` and `repair status REPAIR_FAILED`.

A second cause showed up while diagnosing: an earlier Tirion local setting denied edits to `src/worker/child-worker.ts`. It protected the faulty sample on main, but it also applied to every candidate checkout of this repository. It was removed from the local settings. The faulty sample on main is still guarded by `npm run reproduce`, which must fail with 2 invoices.

Resolution: candidate checkouts can live in an ASCII folder (`DQ_CANDIDATE_ROOT`), with one `node_modules` link beside them, and `npm run investigate` refuses a non-ASCII candidate folder before calling any model.
