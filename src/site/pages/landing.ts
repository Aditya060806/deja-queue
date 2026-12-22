import { SiteData, LedgerInvoice } from '../data.js';
import { page, esc, githubBlob, REPO, SONAR, formatInt, formatDuration, formatUtc } from '../html.js';
import { WORKFLOW_NODES, metric, cmd, featuredCase, caseLedger, latestShift, qualifyingRun } from '../parts.js';
import { setupSection } from './setup.js';

export function heroSection(data: SiteData): string {
  const K = featuredCase(data);
  const reg = K?.regression;

  let body = `<section class="hero grid-2 landing-hero">
  <img class="hero-art" src="assets/midnight-archive.jpg" alt="" fetchpriority="high" width="1672" height="941">
  <div class="hero-copy">
    <h1>One order. Two invoices.</h1>
    <p class="lede">Déjà Queue discovers dangerous retries, repairs the underlying worker and independently verifies the fix while you sleep.</p>
    <div class="page-actions welcome-actions"><a class="btn btn-primary" href="#setup" data-open-setup>Begin setup</a> <a class="btn btn-ghost" href="dashboard/">Explore dashboard</a></div>
    <a class="setup-link" href="lab/">Run an experiment without setup</a>
  </div>`;

  if (K && reg?.original && reg?.candidate) {
    const oInvs = reg.original.invoices;
    const cInvs = reg.candidate.invoices;
    const renderTable = (invs: LedgerInvoice[]) => `<table class="ledger"><thead><tr><th>Invoice</th><th>Operation</th><th>Amount</th></tr></thead><tbody>${invs.map(i => `<tr><td><code>${esc(i.id)}</code></td><td><code>${esc(i.operationId)}</code></td><td class="num">${esc(formatInt(i.amount))}</td></tr>`).join('')}</tbody></table>`;
    const renderStack = (invs: LedgerInvoice[]) => `<div class="invoice-stack" aria-hidden="true">${invs.map(() => '<span></span>').join('')}</div>`;

    body += `<figure class="ledger-card hero-compare">
  <section class="ledger-side bad">
    <h2>Original worker</h2>
    <p><span data-count="original">${oInvs.length}</span> ${oInvs.length === 1 ? 'invoice' : 'invoices'}</p>
    ${renderStack(oInvs)}
    ${renderTable(oInvs)}
  </section>
  <section class="ledger-side ok">
    <h2>Tirion&#39;s repair</h2>
    <p><span data-count="candidate">${cInvs.length}</span> ${cInvs.length === 1 ? 'invoice' : 'invoices'}</p>
    ${renderStack(cInvs)}
    ${renderTable(cInvs)}
  </section>
  <figcaption>Recorded in <a href="runs/${esc(K.runId)}/">${esc(K.runId)}</a>, case ${esc(K.caseId)}. <a href="incidents/${esc(K.runId)}/${esc(K.caseId)}/">Open the receipt</a> · <a href="lab/">Run it yourself</a></figcaption>
</figure>`;
  } else {
    body += `<div class="empty"><p>No run has been published yet.</p>${cmd('npm run shift -- --run my-night --hours 7')}</div>`;
  }
  body += `</section>`;
  return body;
}

export function problemSection(data: SiteData): string {
  const K = featuredCase(data);
  const L = K ? caseLedger(K) : null;
  const D1 = K?.original?.deliveries?.[0];
  const D2 = K?.original?.deliveries?.[1];
  const I1 = L?.invoices?.[0];
  const I2 = L?.invoices?.[1];

  return `<section class="section" id="problem">
  <h2>A successful retry can be the bug</h2>
  ${(K && I1 && D1 && I2 && D2) ? `<ol class="timeline">
    <li class="ok"><strong>Commit</strong> The receiver commits invoice <code>${esc(I1.id)}</code> for delivery <code>${esc(D1.deliveryId)}</code>.</li>
    <li class="bad"><strong>Crash</strong> The worker stops before it acknowledges the job, and the run log records <code>${esc(D1.outcome)}</code>.</li>
    <li class="bad"><strong>Redeliver</strong> The queue delivers the same order again as <code>${esc(D2.deliveryId)}</code>. The retry succeeds, and invoice <code>${esc(I2.id)}</code> is a duplicate. Every dashboard stays green.</li>
  </ol>` : ''}
  <p>Payment APIs accept idempotency keys for exactly this case, but the worker has to send one. The sample worker in this repository is deliberately faulty, and it does not.</p>
</section>`;
}

export function crewSection(): string {
  return `<section class="section" id="crew">
  <h2>One crew, nine steps</h2>
  <p>Select a step to see who does it. The <a href="workflows/">workflow explorer</a> shows the same steps with the inputs, outputs and times of a recorded run.</p>
  <div class="crew" data-tabs>
    <ol class="flow" role="tablist" aria-label="The crew&#39;s steps">
      ${WORKFLOW_NODES.map((n, i) => `<li><button type="button" class="node" role="tab" id="tab-${esc(n.key)}" data-key="${esc(n.key)}" aria-controls="panel-${esc(n.key)}" aria-selected="${i === 0}">${esc(n.label)}</button></li>`).join('')}
    </ol>
    ${WORKFLOW_NODES.map(n => `<div class="panel" role="tabpanel" id="panel-${esc(n.key)}" aria-labelledby="tab-${esc(n.key)}"><h3>${esc(n.label)}</h3><p>${esc(n.role)}</p><p class="muted">Omega steps: <code>${esc(n.steps.join(', '))}</code></p></div>`).join('')}
  </div>
</section>`;
}

export function resultsSection(data: SiteData): string {
  let body = `<section class="section" id="results">
  <h2>What the recorded runs show</h2>`;
  if (data.totals.runs === 0) {
    body += `<div class="empty"><p>No run has been published yet.</p>${cmd('npm run shift -- --run my-night --hours 7')}</div>`;
  } else {
    const T = data.totals;
    body += `<ul class="metrics">
      ${metric('unattendedMinutes', formatDuration(T.unattendedMinutes), 'unattended, in seven-hour shifts')}
      ${metric('failuresReproduced', formatInt(T.failuresReproduced), 'failures reproduced')}
      ${metric('repairsVerified', formatInt(T.repairsVerified), 'Tirion repairs verified')}
      ${metric('pullRequests', formatInt(T.pullRequests), 'draft pull requests, none merged')}
    </ul>
    <dl class="facts">
      <dt>Seven-hour shifts</dt><dd data-fact="longShifts">${formatInt(T.longShifts)}</dd>
      <dt>Crash experiments</dt><dd data-fact="experiments">${formatInt(T.experiments)}</dd>
      <dt>Wrong repairs rejected</dt><dd data-fact="rejectedAttempts">${formatInt(T.rejectedAttempts)}</dd>
      <dt>Rechecks held</dt><dd data-fact="rechecks">${formatInt(T.rechecksHeld)} of ${formatInt(T.rechecks)}</dd>
      <dt>Pull-the-plug drills</dt><dd data-fact="drills">${formatInt(T.drills)}</dd>
    </dl>
    <p class="muted">Counted from ${formatInt(T.runs)} published runs in the <a href="runs/">run history</a>. Built ${formatUtc(data.generatedAt)}.</p>`;
  }
  body += `</section>`;
  return body;
}

export function toolsSection(data: SiteData): string {
  return `<section class="section grid-2" id="tools">
  <div>
    <h2>Built with Tirion, run on Omega, checked by SonarQube</h2>
    <p class="lede">Omega keeps the work going. Tirion writes every repair and most of this repository's code. Nothing is ready for review until independent checks and SonarQube Cloud pass the exact commit.</p>
  </div>
  <dl class="tools">
    <dt>Tirion</dt><dd>Wrote most of the application code in supervised headless sessions; the supervisor wrote the tests and made small fixes, each named in its commit. At runtime Tirion repairs the worker: ${data.totals.repairsVerified} of the ${data.totals.repairsAttempted} cases it was asked to repair ended verified. <a href="${githubBlob('runs/tirion-sessions/NOTE.md')}">Tirion&#39;s own session records</a></dd>
    <dt>Omega</dt><dd>Runs three agents with separate roles in a checkpointed workflow, with a tool journal and a controller lock. ${data.totals.drills} drills resumed with ${data.totals.repeatedAfterRestart} finished steps repeated. <a href="recovery/">Recovery evidence</a></dd>
    <dt>SonarQube Cloud</dt><dd>Analyses every verified candidate as a draft pull request: ${data.totals.analysesPassed} passed at their exact revisions. Main has its own quality gate. <a href="${esc(SONAR)}">The SonarQube Cloud project</a></dd>
  </dl>
</section>`;
}

export function evidenceSection(data: SiteData): string {
  const LS = latestShift(data);
  const QR = qualifyingRun(data);
  let body = `<section class="section" id="evidence">
  <h2>Check it yourself</h2>
  <p>The crew runs on a local machine; this site only shows what it published. These commands need no key or model.</p>
  ${cmd('npm ci')}
  ${cmd('npm run reproduce')}
  ${cmd('npm run investigate -- --run plug --scenarios T06 --rehearsal')}
  <p><a href="${esc(REPO)}">Source on GitHub</a> · <a href="docs/">Documentation</a> · <a href="incidents/">Every incident</a>`;
  
  if (LS) body += ` · <a href="runs/${esc(LS.id)}/report.html">The latest morning report</a>`;
  if (QR) body += ` · <a href="${esc(githubBlob('runs/' + QR.id + '/events.jsonl'))}">The qualifying run&#39;s log</a>`;
  body += `</p></section>`;
  return body;
}

export function renderLanding(data: SiteData): string {
  const body = [
    heroSection(data),
    setupSection(),
    problemSection(data),
    crewSection(),
    resultsSection(data),
    toolsSection(data),
    evidenceSection(data)
  ].join('');

  return page({ title: 'One order. Two invoices.', description: 'Déjà Queue discovers dangerous retries, repairs the underlying worker and independently verifies the fix while you sleep.', depth: 0, section: 'home', body, data, scripts: ['setup.js'], styles: ['landing.css'] });
}
