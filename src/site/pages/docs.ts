import { SiteData } from '../data.js';
import { page, esc, githubBlob, SONAR, formatUtc } from '../html.js';
import { WORKFLOW_NODES, cmd } from '../parts.js';

export function renderDocs(data: SiteData): string {
  const body = `<div class="page-head"><h1>Documentation</h1><p class="lede">How the crew works, how to run it and check its work, and what every evidence file holds.</p></div>
<div class="docs grid-2">
  <nav class="toc" aria-label="On this page"><ul>
    ${['architecture', 'stack', 'setup', 'commands', 'replay', 'recovery', 'evidence', 'limitations', 'disclosure', 'deployment'].map(id => `<li><a href="#${id}">${esc(id.charAt(0).toUpperCase() + id.slice(1))}</a></li>`).join('\n')}
  </ul></nav>
  <div class="stack">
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
      <li><strong>ChatGPT and OpenAI Codex</strong> were used for ideation, planning, documentation and supervisory guidance, and Codex helped with dependency setup.</li>
      <li><strong>Kiro Crew</strong> helped with the initial Git and tool setup.</li>
    </ul><p>The full list is in the <a href="${esc(githubBlob(''))}#how-it-was-built-ai-disclosure">README</a>.</p></section>
    <section id="deployment"><h2>Deployment</h2><p>The site is generated from <code>runs/</code> at build time. A new published run appears after the next deployment. It never runs a command or calls a model.</p>${cmd('npm run build:site')}${cmd('npm run preview:site')}<p>Vercel builds it with the settings in <code>vercel.json</code> and serves the <code>dist</code> folder. GitHub Pages serves the same build as a fallback.</p></section>
  </div>
</div>`;
  return page({ title: 'Documentation', description: 'How Déjà Queue works, how to run it, and what its evidence files hold.', depth: 1, section: 'docs', body, data });
}
