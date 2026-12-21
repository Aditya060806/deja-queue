# Worker variants the public lab may run · 21 December 2026

The experiment lab on the website runs crash experiments against the original worker and against Tirion's published candidates. It never runs code a visitor sends. It runs only worker files whose exact content was reviewed and listed in [approved-workers.json](approved-workers.json), by git blob id.

The 25 published repair attempts up to the 21 December drill contain nine distinct worker files: three that the verifier accepted and six that it rejected. The supervisor read each one in full. Every one only answers the harness's IPC messages and sends the same three message types as the original; none imports a module or touches files, the network, child processes, the environment or `eval`.

The lab does not take these files from a copy. At build time it reapplies each candidate's saved patch (`runs/<run>/cases/<case>/candidate-aN.diff`) to the original worker, checks the patch's SHA-256 against the `diffSha256` that the repair recorded, and checks that the result has the git blob id the patch names. Before this review, the blob ids were also compared with the candidates' own commits: `git rev-parse <candidateRevision>:src/worker/child-worker.ts` gives the same nine ids.

A later candidate whose worker is one of these nine files can run in the lab at once. A new file needs a new review.
