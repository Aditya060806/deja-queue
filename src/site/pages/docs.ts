import { SiteData } from '../data.js';
import { page, esc, githubBlob, SONAR, formatUtc } from '../html.js';
import { WORKFLOW_NODES, cmd } from '../parts.js';

export function renderDocs(data: SiteData): string {
  const body = `<div class="page-head"><h1>Documentation</h1><p class="lede">How the crew works, how to run it and check its work, and what every evidence file holds.</p></div>
<div class="docs grid-2">
  <nav class="toc" aria-label="On this page"><ul>
    ${[['modes', 'Two ways to use it'], ['lab', 'Experiment lab'], ['api', 'Lab API'], ...['architecture', 'stack', 'setup', 'commands', 'replay', 'recovery', 'evidence', 'limitations', 'disclosure', 'deployment'].map(id => [id, id.charAt(0).toUpperCase() + id.slice(1)])].map(([id, label]) => `<li><a href="#${id}">${esc(label)}</a></li>`).join('\n')}
  </ul></nav>
  <div class="stack">
    <section id="modes"><h2>Two ways to use it</h2><ul>
      <li><strong><a href="../lab/">Public lab</a></strong>: runs the same crash experiments, the same harness and the published Tirion candidates on this site's server, for anyone, with no account and no key. No model is called.</li>
      <li><strong><a href="../live/">Live workflow</a></strong>: the crew itself, three Omega agents on Gemini, Tirion writing the repair, the independent verifier and SonarQube Cloud, runs on the operator's machine with the operator's keys; this site publishes what it did.</li>
    </ul></section>
    <section id="lab"><h2>Experiment lab</h2><p>The lab calls <code>runScenario</code> from <code>src/experiments/scenarios.ts</code>, the same function the verifier uses. Each delivery starts the worker in a new child process and each run opens a new SQLite receiver ledger in a temporary folder that is removed afterwards.</p>
    <p>It runs only worker files the supervisor reviewed, listed in <a href="${esc(githubBlob('runs/lab-review-20261221/approved-workers.json'))}">approved-workers.json</a> (<a href="${esc(githubBlob('runs/lab-review-20261221/NOTE.md'))}">how they were reviewed</a>): each candidate is rebuilt from its saved patch, the patch must match the SHA-256 its repair recorded, and the rebuilt file must match a reviewed SHA-256. It never runs code a visitor sends.</p>
    ${cmd('npm run lab -- --action repair --scenario T03')}${cmd('npm run build:vercel')}${cmd('npm run preview:vercel')}</section>
    <section id="api"><h2>Lab API</h2><div class="table-wrap"><table><thead><tr><th>Endpoint</th><th>Description</th></tr></thead><tbody>
      <tr><td><code>GET /api/lab/scenarios</code></td><td>The seven scenarios as the harness defines them.</td></tr>
      <tr><td><code>GET /api/lab/candidates</code></td><td>The reviewed candidates and their provenance.</td></tr>
      <tr><td><code>POST /api/lab/execute</code></td><td>Runs one experiment, repair or verification.</td></tr>
    </tbody></table></div><p>Request example:</p>
<pre><code>{"action": "repair", "scenario": "T03", "seed": 1}</code></pre>
    <dl>
      <dt><code>action</code></dt><dd><code>experiment</code> (the original worker), <code>repair</code> (the original and a candidate) or <code>verify</code> (a candidate's frozen case and the seven controls, on both workers).</dd>
      <dt><code>scenario</code></dt><dd>T01 to T07; T03 when left out. A verification uses the candidate's own case.</dd>
      <dt><code>seed</code></dt><dd>A whole number from 1 to 999; 1 when left out.</dd>
      <dt><code>candidate</code></dt><dd>A candidate id from <code>/api/lab/candidates</code>, for <code>repair</code> and <code>verify</code>; the newest verified T03 candidate when left out.</dd>
    </dl>
    <p>The answer is a <code>deja-queue/lab-result@1</code> document with an <code>executionId</code>, the <code>runs</code> with every delivery, request and invoice, and a <code>summary</code>.</p>
    <p>Limits: at most 20 executions a minute from one address, 2 at a time with up to 4 waiting, a body of at most 2048 bytes, each execution stops after 20 seconds. A refused request gets HTTP 429 with a <code>Retry-After</code> header.</p>
    <div class="table-wrap"><table><thead><tr><th>Error</th><th>Status</th><th>Meaning</th></tr></thead><tbody>
      <tr><td><code>invalid_json</code></td><td>400</td><td>The body is not valid JSON.</td></tr>
      <tr><td><code>invalid_body</code></td><td>400</td><td>The body is not valid.</td></tr>
      <tr><td><code>unknown_field</code></td><td>400</td><td>Unknown field in input.</td></tr>
      <tr><td><code>invalid_action</code></td><td>400</td><td>Action must be experiment, repair or verify.</td></tr>
      <tr><td><code>invalid_scenario</code></td><td>400</td><td>Scenario must be T01 to T07.</td></tr>
      <tr><td><code>invalid_seed</code></td><td>400</td><td>Seed must be 1 to 999.</td></tr>
      <tr><td><code>unknown_candidate</code></td><td>404</td><td>No reviewed candidate has that id.</td></tr>
      <tr><td><code>candidate_not_used</code></td><td>400</td><td>Cannot use candidate for experiment.</td></tr>
      <tr><td><code>unsupported_media_type</code></td><td>415</td><td>Send request as application/json.</td></tr>
      <tr><td><code>body_too_large</code></td><td>413</td><td>Body is too large.</td></tr>
      <tr><td><code>rate_limited</code></td><td>429</td><td>Too many runs.</td></tr>
      <tr><td><code>busy</code></td><td>429</td><td>Lab is busy.</td></tr>
      <tr><td><code>timeout</code></td><td>504</td><td>Execution timed out.</td></tr>
      <tr><td><code>internal_error</code></td><td>500</td><td>The lab could not finish this run.</td></tr>
    </tbody></table></div></section>
    <section id="architecture"><h2>Architecture</h2><p>A shift scheduler starts one Omega workflow per batch. Each workflow is a chain of steps, checkpointed to disk after every step:</p>
      <ol>${WORKFLOW_NODES.map(n => `<li><strong>${esc(n.label)}</strong>: ${esc(n.role)}</li>`).join('')}</ol>
      <p>Durability comes from Omega: write-through checkpoints, a tool journal so a finished step never repeats its effect, and a controller lock that a new controller takes over when the old one has died. <a href="../recovery/">See the recovery drills</a>.</p></section>
    <section id="stack"><h2>Technology stack</h2><ul>
      <li>TypeScript on Node.js 24, strict ESM, run through tsx; node:test for tests</li>
      <li>The receiver ledger in node:sqlite, with the worker as a child process over IPC</li>
      <li>Omega 1.5.0 (@future-agi/omega-core): agents, workflows, checkpoints, tool journal, file lock and the Tirion subagent supervisor</li>
      <li>Tirion 0.5.0, Sonar&#39;s coding agent, as the builder and as the runtime repair agent</li>
      <li>SonarQube Cloud with the default Sonar way quality gate</li>
      <li>Gemini 3.5 Flash Lite and 3.1 Flash Lite on the free tier</li>
      <li>Git worktrees for isolated checkouts, the GitHub CLI for draft pull requests, GitHub Actions on Windows and Ubuntu</li>
      <li>This website: static HTML generated from runs/ by src/site, with no framework and three small browser scripts, deployed on Vercel and on GitHub Pages</li>
    </ul></section>
    <section id="setup"><h2>Setup</h2><p>Requirements: Node.js 24, git and npm. Live runs also need Tirion with a provider profile and a Gemini API key for the Omega agents. The tests, the replay and the rehearsal need neither.</p>${cmd('npm ci')}<div class="table-wrap"><table><thead><tr><th>Variable</th><th>Purpose</th></tr></thead><tbody><tr><td>GEMINI_API_KEY</td><td>Key for the Omega agents. Required for live runs; never stored or logged.</td></tr><tr><td>DQ_CANDIDATE_ROOT</td><td>Folder for candidate checkouts. Tirion cannot work in a path with non-ASCII characters. A run records it in its private manifest.</td></tr><tr><td>DQ_SONAR_PROJECT_KEY</td><td>SonarQube Cloud project for candidate analysis.</td></tr><tr><td>DQ_PUBLISH_CANDIDATES=1</td><td>Push each verified candidate to a candidate/... branch and open a draft pull request.</td></tr></tbody></table></div><p>Store Tirion&#39;s own key with <code>tirion auth set google-2</code>.</p></section>
    <section id="commands"><h2>Local commands</h2><p>Checks first, then a live batch, a shift and the morning report:</p>${['npm run typecheck', 'npm test', 'npm run test:integration', 'npm run reproduce', 'npm run preflight', 'npm run investigate -- --run my-run --scenarios T03', 'npm run shift -- --run my-night --hours 7', 'npm run report -- --run my-run'].map(cmd).join('')}<p><code>npm run reproduce</code> exits 1 on main with 2 invoices where 1 is expected: the labelled faulty sample stays broken on purpose.</p></section>
    <section id="replay"><h2>Offline replay</h2><p>Any saved case can be rebuilt from its files, with no model and no key. Replay applies the saved patch to a fresh checkout of the recorded revision and runs the frozen case on the original and the candidate.</p>${cmd('npm run replay -- --run night-20261219 --case T03-s1')}</section>
    <section id="recovery"><h2>Recovery: the pull-the-plug test</h2><p>Start a batch, close the terminal when it prints <code>b01 verify started</code>, then resume it. The rehearsal uses scripted agents and a scripted Tirion, so it needs no key; the workflow, checkpoints and verification are real.</p>${cmd('npm run investigate -- --run plug --scenarios T06 --rehearsal')}${cmd('npm run resume -- --run plug')}<p>The resume prints <code>owner reclaimed</code> and <code>b01 resumed: next verify</code>. No finished step runs again. <a href="../recovery/">Recorded drills with the real agents</a>.</p></section>
    <section id="evidence"><h2>Evidence format</h2><p>Every published run is a folder under <code>runs/</code>. Keys are never written, and local paths are replaced with placeholders such as <code>&lt;candidates&gt;</code>.</p><div class="table-wrap"><table><thead><tr><th>File</th><th>What it holds</th></tr></thead><tbody><tr><td>events.jsonl</td><td>The run log: one JSON event per line with time, sequence, controller pid, kind, batch, step, status and a short note.</td></tr><tr><td>shift.json</td><td>A shift&#39;s plan and its slots.</td></tr><tr><td>report.json, report.html</td><td>The morning report, built only from the files of the run.</td></tr><tr><td>cases/&lt;case&gt;/case.json, case.sha256</td><td>The frozen case definition and its hash.</td></tr><tr><td>experiment.json</td><td>Both runs of the experiment on the original worker, with deliveries, ledger and facts.</td></tr><tr><td>repair-a1.json, repair-task-a1.md</td><td>Tirion&#39;s request and result for attempt 1.</td></tr><tr><td>candidate-a1.diff</td><td>The candidate&#39;s patch.</td></tr><tr><td>verification-a1.json, decision-a1.json</td><td>The replay, the seven controls, the candidate&#39;s suite and the verdict.</td></tr><tr><td>publish-a1.json, analysis-a1.json</td><td>The draft pull request and SonarQube Cloud&#39;s result for that revision.</td></tr><tr><td>agent-notes.json</td><td>The three agents&#39; notes.</td></tr><tr><td>recheck-s2.json</td><td>A recheck of a verified candidate with a new seed.</td></tr><tr><td>receipt.json</td><td>The case&#39;s final record and the list of its evidence.</td></tr></tbody></table></div><p>This site also publishes its whole manifest at <a href="../data/site.json">data/site.json</a>.</p></section>
    <section id="limitations"><h2>Known limitations</h2><ul>
      <li>The target is a local sample with deliberately faulty workers and an in-process receiver that supports idempotency keys. It shows the method; it does not claim that any real queue is safe.</li>
      <li>The crew investigates and repairs the invoice job only. The warehouse reservation job runs on the same harness and tests, not yet in a shift.</li>
      <li>Concurrent deliveries of the same operation are not tested.</li>
      <li>Free-tier models can hit a quota. That is recorded as a failure, never as a pass.</li>
      <li>The second shift ran before the 21 December hardening: nine of its slots failed at their last step after Google refused the key, although their rechecks had held.</li>
    </ul></section>
    <section id="disclosure"><h2>Contributors and AI tools</h2><p>Project owner: <a href="https://github.com/Aditya060806">@Aditya060806</a>. The tools that built and run it:</p><ul>
      <li><strong>Tirion</strong> (Sonar) is the primary builder: supervised headless sessions, each given one task, wrote most of the application code, including this website. It is also the repair agent at runtime.</li>
      <li><strong>Omega</strong> (Future AGI) runs the three agents, the workflows, the checkpoints and the controller lock.</li>
      <li><strong>Gemini</strong> (Google), on the free tier, is the model behind every Tirion session and every Omega agent.</li>
      <li><strong>Claude, through Kiro</strong>, supervised Tirion: it wrote the task prompts, the acceptance tests and the documents, reviewed every change and made the corrections the commit messages name.</li>
      <li><strong>ChatGPT and OpenAI Codex</strong> were used for ideation, planning, documentation and supervisory guidance. Codex also refined the frontend, added the guided setup and generated the original landing imagery with the image generation tool.</li>
      <li><strong>Kiro Crew</strong> helped with the initial Git and tool setup.</li>
    </ul><p>The full list is in the <a href="${esc(githubBlob(''))}#how-it-was-built-ai-disclosure">README</a>.</p></section>
    <section id="deployment"><h2>Deployment</h2><p>Vercel builds the site and the lab's function with <code>npm run build:vercel</code> (the Build Output API), the morning reports keep their own inline code under a policy that admits it by hash, and GitHub Pages serves the same pages without the lab's API.</p>${cmd('npm run build:vercel')}${cmd('npm run preview:vercel')}<p>GitHub Pages serves the static build alone:</p>${cmd('npm run build:site')}${cmd('npm run preview:site')}</section>
  </div>
</div>`;
  return page({ title: 'Documentation', description: 'How Déjà Queue works, how to run it, and what its evidence files hold.', depth: 1, section: 'docs', body, data });
}
