# Notes for coding agents

Déjà Queue is an Omega agent crew. It reproduces duplicate side effects after a crash and retry, asks Tirion for a repair in an isolated checkout, and verifies the repair against frozen evidence.

## Ground rules

- Node 24, strict TypeScript, ESM. Relative imports end in `.js`. Code runs through `tsx`.
- Do not add npm dependencies unless the task asks for one.
- Tests use `node:test` and `node:assert`. Keep `npm run typecheck` and `npm test` passing.
- `npm run reproduce` is the labelled regression test for the faulty sample. On main it is expected to exit 1 with an invoice count of 2.
- `src/worker/child-worker.ts` is the intentionally faulty sample worker. Do not fix it on main. Repairs happen only in candidate checkouts.
- `src/worker/reservation-worker.ts` is the second labelled faulty sample, for the reservation job (T14). Do not fix it on main either.
- When a task lists the files you may edit, edit only those files.
- Never read or print API keys, `.env` files or files outside this folder. Tests make no network calls. The sample worker reaches the receiver only through IPC.
- Runtime data goes under `.private/`, which Git ignores. Public evidence goes under `runs/` and must not contain secrets or absolute personal paths.
- Leave your changes uncommitted. The supervisor reviews, tests and commits verified work. Never push or change SonarQube settings.
- This is Windows with PowerShell and little free memory. Use `npm.cmd` if `npm` is blocked by the execution policy. Run one command at a time, with no watch modes.
- End with the files you changed, each command you ran with its exit code, and anything left unresolved.
