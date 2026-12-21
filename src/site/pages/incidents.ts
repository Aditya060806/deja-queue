import type { SiteData, SiteCase } from '../data.js';
import { page, esc, badge, shortSha, formatUtc, formatInt, githubBlob } from '../html.js';
import { cmd } from '../parts.js';
import { byCodeUnit } from '../../verify/manifest.js';

export function diffLines(text: string): Array<{ kind: 'meta' | 'hunk' | 'add' | 'del' | 'ctx'; text: string }> {
  const lines = text.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines.map(line => {
    if (line.startsWith('diff ') || line.startsWith('index ') || line.startsWith('--- ') || line.startsWith('+++ ')) return { kind: 'meta', text: line };
    if (line.startsWith('@@')) return { kind: 'hunk', text: line };
    if (line.startsWith('+')) return { kind: 'add', text: line };
    if (line.startsWith('-')) return { kind: 'del', text: line };
    return { kind: 'ctx', text: line };
  });
}

export function renderIncidentsIndex(data: SiteData): string {
  const verdictsPresent = ['READY_FOR_REVIEW', 'AWAITING_ANALYSIS', 'BLOCKED', 'INCONCLUSIVE', 'NO_FAILURE_OBSERVED', 'PENDING']
    .filter(v => data.cases.some(c => c.verdict === v));
  const verdictLabels: Record<string, string> = {
    READY_FOR_REVIEW: 'Ready for review',
    AWAITING_ANALYSIS: 'Awaiting analysis',
    BLOCKED: 'Blocked',
    INCONCLUSIVE: 'Inconclusive',
    NO_FAILURE_OBSERVED: 'No failure observed',
    PENDING: 'Pending'
  };

  const body = data.cases.length === 0
    ? `<div class="page-head"><h1>Incidents</h1><p class="lede">Every crash experiment the crew ran: what broke on the original worker, what Tirion changed, and what the independent checks and SonarQube Cloud found.</p></div><div class="empty"><p>No incident has been published yet.</p>${cmd('npm run investigate -- --run my-run --scenarios T03')}</div>`
    : `<div class="page-head"><h1>Incidents</h1><p class="lede">Every crash experiment the crew ran: what broke on the original worker, what Tirion changed, and what the independent checks and SonarQube Cloud found.</p></div>
<div class="filters" data-filter="incident-list" role="search">
  <div class="field"><label for="incident-search">Search</label><input id="incident-search" type="search" data-filter-key="search" placeholder="Case, run or word" autocomplete="off"></div>
  <div class="field"><label for="incident-verdict">Verdict</label>
    <select id="incident-verdict" data-filter-key="verdict">
      <option value="">All verdicts</option>
      ${verdictsPresent.map(v => `<option value="${v}">${esc(verdictLabels[v] ?? v)}</option>`).join('')}
    </select>
  </div>
  <div class="field"><label for="incident-scenario">Scenario</label>
    <select id="incident-scenario" data-filter-key="scenario">
      <option value="">All scenarios</option>
      ${[...new Set(data.cases.map(c => c.scenario).filter(Boolean))].sort((a, b) => byCodeUnit(a!, b!)).map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}
    </select>
  </div>
  <p class="result-count" data-filter-count="incident-list" aria-live="polite">Showing ${data.cases.length} of ${data.cases.length}</p>
</div>
<div class="table-wrap"><table>
  <thead><tr><th>Case</th><th>Run</th><th>Verdict</th><th>Invoices</th><th>Attempts</th><th>Pull request</th></tr></thead>
  <tbody id="incident-list">
    ${data.cases.map(c => `<tr data-row data-verdict="${c.verdict}" data-scenario="${c.scenario}" data-search="${esc(c.caseId.toLowerCase() + ' ' + (c.title?.toLowerCase() ?? '') + ' ' + c.runId.toLowerCase() + ' ' + c.verdict.toLowerCase())}">
      <td><a href="${c.runId}/${c.caseId}/"><code>${c.caseId}</code></a><br><span class="muted">${esc(c.title ?? '')}</span></td>
      <td><a href="../runs/${c.runId}/"><code>${c.runId}</code></a></td>
      <td>${badge(c.verdict)}</td>
      <td>${c.regression ? `${c.regression.original?.invoices.length ?? 0} to ${c.regression.candidate?.invoices.length ?? 0}` : (c.original ? c.original.invoices.length : 'Unknown')}</td>
      <td>${c.attempts}${c.rejectedAttempts > 0 ? ` (${c.rejectedAttempts} rejected)` : ''}</td>
      <td>${c.pullRequest ? `<a href="${c.pullRequest.url}">#${c.pullRequest.number}</a>` : ''}</td>
    </tr>`).join('')}
  </tbody>
</table></div>
<p class="empty" data-filter-empty="incident-list" hidden>No incident matches. Clear the search or the filters.</p>`;

  return page({ title: 'Incidents', description: 'Every crash experiment the crew ran, with what broke, what Tirion changed and what the checks found.', depth: 1, section: 'incidents', body, data });
}

export function renderIncident(data: SiteData, kase: SiteCase): string {
  const root = '../../../';
  const oCount = kase.regression?.original?.invoices.length ?? kase.original?.invoices.length ?? 0;
  const cCount = kase.regression?.candidate?.invoices.length;

  let lede = `${kase.verdict}.`;
  if (kase.verdict === 'READY_FOR_REVIEW' || kase.verdict === 'AWAITING_ANALYSIS') lede = `On the original worker this experiment left ${oCount} invoices for one order; on Tirion's candidate it leaves ${cCount}.`;
  else if (kase.verdict === 'NO_FAILURE_OBSERVED') lede = 'No failure observed: the original worker handled this experiment correctly, so no repair was requested.';
  else if (kase.verdict === 'BLOCKED' && !kase.candidateRevision) lede = "Blocked: Tirion's repair produced no candidate to check.";
  else if (kase.verdict === 'BLOCKED') lede = 'Blocked: the candidate failed independent verification.';

  const body = `<div class="page-head"><p class="muted"><a href="../../">Incidents</a> / <a href="${root}runs/${kase.runId}/"><code>${kase.runId}</code></a> / <code>${kase.caseId}</code></p><h1>${esc(kase.title ?? kase.caseId)}</h1><p>${badge(kase.verdict)}</p><p class="lede">${lede}</p></div>
${kase.reasons.length ? `<div class="callout warn"><p>Why:</p><ul>${kase.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul></div>` : ''}
${kase.nextAction ? `<p><strong>Next action:</strong> ${esc(kase.nextAction)}</p>` : ''}
<section class="section" id="compare"><h2>Original and repaired</h2><div class="compare">
<div class="compare-side bad"><span class="compare-label">Original worker</span><span class="compare-value num" data-metric="originalInvoices">${oCount}</span><span class="compare-note">invoices for one order</span></div>
${cCount !== undefined ? `<div class="compare-side ok"><span class="compare-label">Tirion's candidate</span><span class="compare-value num" data-metric="candidateInvoices">${cCount}</span><span class="compare-note">invoices for one order</span></div>` : ''}
</div>
<div class="grid-2">
${kase.regression?.original ? `<h3>Original worker</h3><div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Operation</th><th>Amount</th><th>Created</th></tr></thead><tbody>${kase.regression.original.invoices.map(i => `<tr><td><code>${i.id}</code></td><td><code>${i.operationId}</code></td><td class="num">${formatInt(i.amount)}</td><td>${formatUtc(i.createdAt, true)}</td></tr>`).join('')}</tbody></table></div>` : ''}
${kase.regression?.candidate ? `<h3>Tirion's candidate</h3><div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Operation</th><th>Amount</th><th>Created</th></tr></thead><tbody>${kase.regression.candidate.invoices.map(i => `<tr><td><code>${i.id}</code></td><td><code>${i.operationId}</code></td><td class="num">${formatInt(i.amount)}</td><td>${formatUtc(i.createdAt, true)}</td></tr>`).join('')}</tbody></table></div>` : ''}
</div></section>
${kase.original?.deliveries.length ? `<section class="section" id="trigger"><h2>Trigger</h2><div class="table-wrap"><table><thead><tr><th>Delivery</th><th>Operation</th><th>Attempt</th><th>Fault</th><th>Outcome</th><th>Invoices after</th><th>Trigger</th></tr></thead><tbody>${kase.original.deliveries.map(d => `<tr><td><code>${d.deliveryId}</code></td><td><code>${d.operationId}</code></td><td>${d.attempt}</td><td><code>${d.fault}</code></td><td><code>${d.outcome}</code></td><td>${d.invoiceCountAfter}</td><td>${d.triggerConfirmed ? 'confirmed' : 'not confirmed'}</td></tr>`).join('')}</tbody></table></div><ul>${kase.facts.map(f => `<li>${esc(f)}</li>`).join('')}</ul></section>` : ''}
<section class="section" id="frozen"><h2>Frozen evidence</h2><p>The case was frozen before any repair, with SHA-256 <code>${kase.caseSha256}</code>.</p><pre class="json" tabindex="0"><code>${esc(JSON.stringify(kase.definition, null, 2))}</code></pre><p><a href="${root}runs/${kase.runId}/cases/${kase.caseId}/case.json">case.json</a> · <a href="${kase.caseSha256 ? githubBlob(`runs/${kase.runId}/cases/${kase.caseId}/case.sha256`) : '#'}">case.sha256</a> · <a href="${root}runs/${kase.runId}/cases/${kase.caseId}/experiment.json">experiment.json</a></p></section>
<section class="section" id="patch"><h2>Tirion's patch</h2>
${kase.diffs.length === 0 ? `<p class="muted">No candidate: ${kase.attempts > 0 ? "Tirion's repair failed before it changed the worker" : 'no repair was requested'}.</p>` : kase.diffs.length === 1 ? renderDiff(kase, kase.diffs[0]) : `<div data-tabs><div role="tablist" aria-label="Attempts">${kase.diffs.map((d, i) => `<button type="button" class="btn btn-ghost" role="tab" id="tab-attempt-${d.attempt}" data-key="attempt-${d.attempt}" aria-controls="panel-attempt-${d.attempt}" aria-selected="${i === kase.diffs.length - 1}">Attempt ${d.attempt}</button>`).join('')}</div>${kase.diffs.map((d, i) => `<div role="tabpanel" id="panel-attempt-${d.attempt}" aria-labelledby="tab-attempt-${d.attempt}">${renderDiff(kase, d)}</div>`).join('')}</div>`}
${kase.tirionSessionId ? `<p class="muted">Tirion session <code>${kase.tirionSessionId}</code>, candidate revision <code>${shortSha(kase.candidateRevision)}</code>, diff SHA-256 <code>${kase.diffSha256}</code>.</p>` : ''}
</section>
${kase.history.length > 0 ? `<section class="section" id="attempts"><h2>Every repair attempt</h2><ol class="attempts">${kase.history.map(h => `<li><strong>Attempt ${h.attempt}</strong> ${badge(h.verdict)} <span class="muted">repair ${h.repairStatus}${h.tirionSessionId ? `, Tirion session ${h.tirionSessionId}` : ''}</span>${h.reasons.length ? `<ul>${h.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}</li>`).join('')}</ol>${kase.rejectedAttempts > 0 ? `<p>${kase.rejectedAttempts} rejected${kase.history.length > kase.rejectedAttempts ? ', then revised from the verifier\'s reasons.' : '.'}</p>` : ''}</section>` : ''}
${kase.controls ? `<section class="section" id="controls"><h2>Independent controls</h2><p>${kase.controls.length} control scenarios ran on both workers, from the same frozen input.</p><div class="table-wrap"><table class="controls"><thead><tr><th>Control</th><th>Original worker</th><th>Tirion's candidate</th></tr></thead><tbody>${kase.controls.map(c => `<tr data-control="${c.id}"><td><code>${c.id}</code></td><td>${badge(c.original)}</td><td>${badge(c.candidate)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
<section class="section" id="analysis"><h2>SonarQube Cloud</h2>
${kase.analysis.status === 'passed' || kase.analysis.status === 'failed' ? `<p>${badge(kase.analysis.status === 'passed' ? 'PASS' : 'FAIL')} Quality gate ${kase.analysis.status === 'passed' ? 'OK' : 'failed'} on revision <code>${shortSha(kase.analysis.analyzedRevision)}</code>, which ${kase.analysis.analyzedRevision === kase.candidateRevision ? 'matches the candidate' : `does not match the candidate <code>${shortSha(kase.candidateRevision)}</code>`}.</p><p><a href="${esc(kase.analysis.url ?? '')}">The analysis</a>${kase.pullRequest ? ` · <a href="${esc(kase.pullRequest.url)}">Draft pull request #${kase.pullRequest.number}</a>` : ''}</p>` : kase.analysis.status === 'missing' && kase.verdict === 'BLOCKED' ? `<p class="muted">Not analysed: the candidate was blocked before analysis.</p>` : `<p>${badge('AWAITING_ANALYSIS')} ${esc(kase.analysis.note ?? 'No analysis for this revision yet.')}</p>`}
</section>
<section class="section" id="notes"><h2>What the agents said</h2><dl class="tools">
${kase.notes.investigator ? `<dt>Investigator</dt><dd>${esc(kase.notes.investigator)}</dd>` : ''}
${kase.notes.repairer ? `<dt>Repairer</dt><dd>${esc(kase.notes.repairer)}</dd>` : ''}
${kase.notes.verifier ? `<dt>Verifier</dt><dd>${esc(kase.notes.verifier)}</dd>` : ''}
</dl><p class="muted">The agents explain; trusted code decides the verdict.</p></section>
${kase.rechecks.length > 0 ? `<section class="section" id="rechecks"><h2>Rechecks</h2><div class="table-wrap"><table><thead><tr><th>Seed</th><th>Result</th><th>Original failures</th><th>Candidate failures</th></tr></thead><tbody>${kase.rechecks.map(r => `<tr><td>${r.seed}</td><td>${badge(r.status)}</td><td>${r.originalFailures ?? '-'}</td><td>${r.candidateFailures ?? '-'}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
<section class="section" id="receipt"><h2>Receipt and replay</h2><p><a class="btn btn-primary" href="${root}runs/${kase.runId}/cases/${kase.caseId}/receipt.json">Open receipt.json</a> <a class="btn btn-ghost" href="${root}workflows/${kase.runId}/${kase.caseId}/">See it in the workflow</a>${data.runs.find(r => r.id === kase.runId)?.hasReport ? ` <a class="btn btn-ghost" href="${root}runs/${kase.runId}/report.html">Morning report</a>` : ''}</p><p>Rebuild this case from its files, with no model:</p>${cmd(`npm run replay -- --run ${kase.runId} --case ${kase.caseId}`)}</section>`;

  return page({ title: `${kase.caseId} in ${kase.runId}`, description: `${kase.title ?? kase.caseId}: ${badgeLabel(kase.verdict)}.`, depth: 3, section: 'incidents', body, data });
}

function badgeLabel(status: string | null | undefined): string {
  if (!status) return 'unknown';
  const s = status.toUpperCase();
  const MAP: Record<string, string> = {
    READY_FOR_REVIEW: 'Ready for review',
    BLOCKED: 'Blocked',
    AWAITING_ANALYSIS: 'Awaiting analysis',
    INCONCLUSIVE: 'Inconclusive',
    NO_FAILURE_OBSERVED: 'No failure observed',
    PENDING: 'Pending',
    PASS: 'Pass',
    FAIL: 'Fail'
  };
  return MAP[s] ?? s.replace(/_/g, ' ').toLowerCase();
}

function renderDiff(kase: SiteCase, diff: { attempt: number; file: string; text: string }): string {
  const lines = diffLines(diff.text);
  const fileUrl = githubBlob(`runs/${kase.runId}/cases/${kase.caseId}/${diff.file}`);
  return `<div class="diff-tools"><button type="button" class="btn btn-ghost" data-wrap-target="diff-a${diff.attempt}" aria-pressed="false">Wrap lines</button><button type="button" class="btn btn-ghost" data-copy="${esc(diff.text)}">Copy patch</button><a class="btn btn-ghost" href="${esc(fileUrl)}">Open the file</a></div>
<pre class="diff" id="diff-a${diff.attempt}" tabindex="0"><code>${lines.map(l => `<span class="line ${l.kind}">${esc(l.text)}</span>`).join('\n')}</code></pre>`;
}
