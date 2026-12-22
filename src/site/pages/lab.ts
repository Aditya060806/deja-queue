import { SiteData } from '../data.js';
import { LabCatalog } from '../../lab/catalog.js';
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
      <p class="lede">Every run happens on this site&#39;s server, now: every delivery starts the worker in a new child process against a new receiver ledger, with no account, no key and no model.</p>
    </div>
    
    <div class="grid-2">
      <section class="card">
        <h3>Public lab</h3>
        <p>This page: the deterministic harness, reviewed workers only.</p>
      </section>
      <section class="card">
        <h3>Live workflow</h3>
        <p>Omega agents, Tirion, Gemini and SonarQube Cloud on the operator&#39;s machine; <a href="../dashboard/">published campaigns</a>.</p>
      </section>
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
                const faults = s.deliveries.map(d => d.fault).filter(f => f !== 'none');
                const faultDesc = faults.length > 0 ? `${faults.join(', ')} fault` : 'no fault';
                const desc = `${count} delivery${count === 1 ? '' : 'ies'}, ${faultDesc}`;
                return `<div class="scenario-option">
                  <input type="radio" name="scenario" value="${esc(s.id)}" id="lab-scenario-${esc(s.id)}"${checked}>
                  <label for="lab-scenario-${esc(s.id)}"><strong>${esc(s.title)}</strong><br><span class="muted">${esc(desc)}</span></label>
                </div>`;
              }).join('')}
            </div>
          </fieldset>
          
          <div class="field">
            <label for="lab-seed">Seed</label>
            <input id="lab-seed" name="seed" type="number" min="1" max="999" step="1" value="1">
            <p class="field-hint" id="lab-seed-hint">Whole number from 1 to 999</p>
          </div>
          
          <div class="field">
            <label for="lab-candidate">Candidate</label>
            <select id="lab-candidate" name="candidate">
              <optgroup label="Verified by the crew">
                ${catalog.candidates.filter(c => c.outcome === 'verified').map(c => `<option value="${esc(c.id)}"${c.id === catalog.defaultCandidate ? ' selected' : ''}>${esc(c.scenario + ' ' + c.runId + (c.pullRequest ? ' #' + c.pullRequest.number : ''))}</option>`).join('')}
              </optgroup>
              <optgroup label="Rejected by the verifier">
                ${catalog.candidates.filter(c => c.outcome === 'rejected').map(c => `<option value="${esc(c.id)}">${esc(c.scenario + ' ' + c.runId + (c.pullRequest ? ' #' + c.pullRequest.number : ''))}</option>`).join('')}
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

        <section class="lab-candidate panel" id="lab-candidate-details" aria-live="polite">
          ${defaultCandidate ? renderCandidateDetails(defaultCandidate) : ''}
        </section>
      </div>

      <div class="lab-results-area">
        <section class="lab-results" id="lab-results" aria-live="polite" aria-busy="false" data-lab-results>
          <div class="empty"><p>No run has happened yet.</p></div>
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

function renderCandidateDetails(c: any): string {
  const diff = diffLines(c.diff);
  return `<h3>Candidate provenance</h3>
    <div class="meta">
      <dd>${badge(c.outcome)}</dd>
      <dd>${badge(c.verdict)}</dd>
    </div>
    <dl class="lab-meta">
      <dt>Run</dt><dd><code>${esc(c.runId)}</code></dd>
      <dt>Case</dt><dd><code>${esc(c.caseId)}</code></dd>
      <dt>Attempt</dt><dd>${c.attempt}</dd>
      <dt>Base</dt><dd><code>${esc(c.baseRevision.slice(0, 8))}</code></dd>
      <dt>Candidate</dt><dd><code>${esc(c.candidateRevision.slice(0, 8))}</code></dd>
      ${c.tirionSessionId ? `<dt>Tirion</dt><dd><code>${esc(c.tirionSessionId)}</code></dd>` : ''}
      <dt>SHA-256</dt><dd><code>${esc(c.diffSha256)}</code></dd>
      <dt>Blob</dt><dd><code>${esc(c.worker.blob)}</code></dd>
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
