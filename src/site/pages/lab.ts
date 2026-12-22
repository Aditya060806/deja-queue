import { SiteData } from '../data.js';
import { LabCatalog, LabCandidate } from '../../lab/catalog.js';
import { page, esc, badge } from '../html.js';
import { cmd } from '../parts.js';
import { publicScenarios } from '../../lab/http.js';
import { diffLines } from './incidents.js';

/** Renders the experiment lab page. */
export function renderLab(data: SiteData, catalog: LabCatalog): string {
  const scenarios = publicScenarios().scenarios;
  const defaultCandidate = catalog.candidates.find(c => c.id === catalog.defaultCandidate);

  const body = `<div class="lab-page">
    <div class="page-head">
      <h1>Experiment lab</h1>
      <p class="lede">Run the crash experiments yourself. Each delivery starts the worker in a new child process on this site&#39;s server, against a new receiver ledger. No account, key or model is involved.</p>
      <p>Omega&#39;s agents, Tirion, Gemini and SonarQube Cloud run in <a href="../live/">the live workflow</a>, on the operator&#39;s machine.</p>
    </div>

    <div class="lab-layout grid-2">
      <div class="lab-controls">
        <form class="lab" data-lab data-api="../api/lab/" data-fallback="https://deja-queue.vercel.app/lab/">
          <fieldset class="lab-scenarios">
            <legend>Scenario</legend>
            <div class="scenario-list">
              ${scenarios.map(s => {
                const checked = s.id === 'T03' ? ' checked' : '';
                const count = s.deliveries.length;
                const fault = s.deliveries.find(d => d.fault !== 'none')?.fault;
                let desc = count === 1 ? '1 delivery' : `${count} deliveries`;
                if (fault === 'post_commit') desc += ', the worker stops after the receiver commits';
                else if (fault === 'lost_reply') desc += ', the receiver commits but the reply is lost';
                else if (fault === 'pre_write') desc += ', the worker stops before it writes';
                else if (s.id === 'T06') desc += ', a second order between';
                else if (s.id === 'T07') desc += ', the retry changes the amount';
                
                return `<div class="scenario-option">
                  <input type="radio" name="scenario" value="${esc(s.id)}" id="lab-scenario-${esc(s.id)}"${checked}>
                  <label for="lab-scenario-${esc(s.id)}"><strong>${esc(s.title)}</strong> <span class="muted">${esc(desc)}</span></label>
                </div>`;
              }).join('')}
            </div>
          </fieldset>
          
          <div class="field">
            <label for="lab-seed">Seed</label>
            <input id="lab-seed" name="seed" type="number" min="1" max="999" step="1" value="1" aria-describedby="lab-seed-hint">
            <p class="field-hint" id="lab-seed-hint">Whole number from 1 to 999</p>
            <p class="field-error" id="lab-seed-error"></p>
          </div>
          
          <div class="field">
            <label for="lab-candidate">Candidate</label>
            <select id="lab-candidate" name="candidate">
              <optgroup label="Verified by the crew">
                ${catalog.candidates.filter(c => c.outcome === 'verified').map(c => `<option value="${esc(c.id)}"${c.id === catalog.defaultCandidate ? ' selected' : ''}>${esc(c.scenario + ', ' + c.runId + (c.pullRequest ? ', attempt ' + c.attempt + ', PR #' + c.pullRequest.number : ', attempt ' + c.attempt))}</option>`).join('')}
              </optgroup>
              <optgroup label="Rejected by the verifier">
                ${catalog.candidates.filter(c => c.outcome === 'rejected').map(c => `<option value="${esc(c.id)}">${esc(c.scenario + ', ' + c.runId + (c.pullRequest ? ', attempt ' + c.attempt + ', PR #' + c.pullRequest.number : ', attempt ' + c.attempt))}</option>`).join('')}
              </optgroup>
            </select>
          </div>
          
          <div class="lab-actions">
            <button type="button" class="btn btn-primary" data-lab-action="experiment">Run experiment</button>
            <button type="button" class="btn" data-lab-action="repair">Test repair</button>
            <button type="button" class="btn" data-lab-action="verify">Run verification</button>
            <button type="button" class="btn btn-ghost" data-lab-again disabled>Run again</button>
            <button type="button" class="btn btn-ghost" data-lab-reset>Reset</button>
            <button type="button" class="btn btn-ghost" data-lab-download disabled>Download JSON</button>
          </div>
        </form>
        
        <div class="lab-command-box" data-lab-command>
          ${cmd('npm run lab -- --action experiment --scenario T03 --seed 1')}
        </div>
      </div>
      <div class="lab-results-area">
        <section class="lab-results" id="lab-results" aria-live="polite" aria-busy="false" data-lab-results>
          <div class="empty"><p>No run has happened yet.</p></div>
        </section>

        <section class="lab-candidate" id="lab-candidate-details" aria-live="polite">
          <h2>Selected candidate</h2>
          ${defaultCandidate ? renderCandidateDetails(defaultCandidate) : ''}
        </section>

        <noscript>
          <div class="callout warn">
            <p>The lab needs its script to run experiments in the browser. Alternatively, <code>npm ci</code> then <code>npm run lab -- --action repair --scenario T03</code> runs the same lab locally.</p>
          </div>
        </noscript>
      </div>
    </div>
  </div>`;

  return page({ title: 'Experiment lab', description: 'Deterministic experiment lab for worker repairs.', depth: 1, section: 'lab', body, data, scripts: ['lab.js'] });
}

function renderCandidateDetails(c: LabCandidate): string {
  const diff = diffLines(c.diff);
  const outcomeText = c.outcome === 'verified' ? 'Verified by the crew' : 'Rejected by the verifier';
  return `<p class="meta">${esc(outcomeText)} ${badge(c.verdict)}</p>
    <dl class="lab-meta">
      <dt>Run</dt><dd><code>${esc(c.runId)}</code></dd>
      <dt>Case</dt><dd><code>${esc(c.caseId)}</code></dd>
      <dt>Attempt</dt><dd>${esc(c.attempt)}</dd>
      <dt>Original revision</dt><dd><code>${esc(c.baseRevision.slice(0, 8))}</code></dd>
      <dt>Candidate revision</dt><dd><code>${esc(c.candidateRevision.slice(0, 8))}</code></dd>
      ${c.tirionSessionId ? `<dt>Tirion session</dt><dd><code>${esc(c.tirionSessionId)}</code></dd>` : ''}
      <dt>Patch SHA-256</dt><dd><code>${esc(c.diffSha256)}</code></dd>
      <dt>Worker blob</dt><dd><code>${esc(c.worker.blob)}</code></dd>
    </dl>
    <div class="lab-candidate-links">
      <a href="../incidents/${esc(c.runId)}/${esc(c.caseId)}/">Incident receipt</a>
      <a href="../workflows/${esc(c.runId)}/${esc(c.caseId)}/">Workflow</a>
      ${c.pullRequest ? `<a href="${esc(c.pullRequest.url)}">Pull request #${c.pullRequest.number}</a>` : ''}
      ${c.analysis?.url ? `<a href="${esc(c.analysis.url)}">SonarQube Cloud ${badge(c.analysis.status)}</a>` : ''}
    </div>
    <div class="lab-review">
      <p><strong>Review note:</strong> ${esc(c.review)}</p>
    </div>
    <pre class="diff" tabindex="0"><code>${diff.map(l => `<span class="line ${l.kind}">${esc(l.text)}</span>`).join('\n')}</code></pre>`;
}
