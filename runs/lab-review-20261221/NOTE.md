# Worker variants the public lab may run · 21 December 2026

The experiment lab on the website runs crash experiments against the original worker and against Tirion's published candidates. It never runs code a visitor sends. It runs only worker files whose exact content was reviewed and listed in [approved-workers.json](approved-workers.json), by the SHA-256 of the file and by its git blob id.

The 25 published repair attempts up to the 21 December drill contain nine distinct worker files: three that the verifier accepted and six that it rejected. The supervisor read each one in full. Every one only answers the harness's IPC messages and sends the same three message types as the original; none imports a module or touches files, the network, child processes, the environment or `eval`.

The lab does not take these files from a copy. It starts from the original worker as this review recorded it, [child-worker.original.ts](child-worker.original.ts): byte for byte the labelled faulty sample, `src/worker/child-worker.ts` on main. It reapplies each candidate's saved patch (`runs/<run>/cases/<case>/candidate-aN.diff`), checks the patch's SHA-256 against the `diffSha256` that the repair recorded, and offers the candidate only when the SHA-256 of the result is one of the reviewed files and the patch's `index` line names that file's git blob id. Before this review, the blob ids were also compared with the candidates' own commits: `git rev-parse <candidateRevision>:src/worker/child-worker.ts` gives the same nine ids.

On 22 December the record gained each file's SHA-256 and the copy of the original. SonarQube Cloud had flagged the catalog's own SHA-1 computation (typescript:S4790), and the integration tests showed that the catalog failed inside a candidate checkout, where `src/worker/child-worker.ts` is the repaired file. The lab now computes no SHA-1 and never reads the worker in the working tree; the tests recompute the blob ids to show that this record matches git. The reviewed files did not change.

A later candidate whose worker is one of these nine files can run in the lab at once. A new file needs a new review.
