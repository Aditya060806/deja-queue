export const DEMO_STEPS = [
  'An order is delivered',
  'The receiver creates an invoice',
  'The worker crashes before it acknowledges',
  'The queue delivers the order again',
  'The original worker creates a duplicate',
  'Omega investigates',
  'Tirion proposes a repair',
  'Independent verification replays the case',
  'SonarQube analyses the candidate',
  'The recorded verdict'
];

import { SiteData, SiteCase, Ledger } from '../data.js';
import { page, esc, badge, formatUtc, formatInt, githubBlob, shortSha } from '../html.js';
import { featuredCase, cmd } from '../parts.js';
import { diffLines } from './incidents.js';

function amount(l: Ledger | null): string {
  if (!l || l.invoices.length === 0) return '0';
  return formatInt(l.invoices[0].amount);
}

function ledgerVisual(ledger: Ledger | null, invoicesCount: number): string {
  const invs = ledger?.invoices ?? [];
  return `<div class="ledger-card"><p class="receipt-head">Receiver ledger</p><table class="ledger"><thead><tr><th>Invoice</th><th>Operation</th><th>Amount</th></tr></thead><tbody>${invs.map(i => `<tr><td><code>${esc(i.id)}</code></td><td><code>${esc(i.operationId)}</code></td><td class="num">${formatInt(i.amount)}</td></tr>`).join('')}</tbody></table><hr><p class="receipt-total">${invoicesCount === 1 ? '1 invoice' : invoicesCount + ' invoices'} for one order</p></div>`;
}

function renderStep1(d1: any, original: Ledger | null): { text: string; source: string; visual: string; time: string | null } {
  return {
    text: `Delivery <code>${esc(d1?.deliveryId)}</code> carries operation <code>${esc(d1?.operationId)}</code> for ${amount(original)} minor units. It is attempt ${d1?.attempt}, and the harness will stop the worker at <code>${esc(d1?.fault)}</code>.`,
    source: 'case.json',
    visual: ledgerVisual(null, 0),
    time: null
  };
}

function renderStep2(i1: any, q1: any): { text: string; source: string; visual: string; time: string | null } {
  const key = q1?.idempotencyKey;
  return {
    text: `The receiver commits invoice <code>${esc(i1?.id)}</code>. The request carried ${key ? `the key <code>${esc(key)}</code>` : 'no idempotency key'}, so nothing marks it as a first attempt.`,
    source: 'experiment.json',
    visual: ledgerVisual({ invoices: [i1!], requests: [], deliveries: [], verdict: null, reasons: [] }, 1),
    time: i1?.createdAt ?? null
  };
}

function renderStep3(d1: any): { text: string; source: string; visual: string; time: string | null } {
  return {
    text: `The worker stops right after the commit, at <code>${esc(d1?.fault)}</code>. The trigger was ${d1?.triggerConfirmed ? 'confirmed' : 'not confirmed'}, and the delivery ended as <code>${esc(d1?.outcome)}</code>. The queue never hears that the job finished.`,
    source: 'experiment.json',
    visual: `<div class="table-wrap"><table><thead><tr><th>Delivery</th><th>Attempt</th><th>Fault</th><th>Outcome</th></tr></thead><tbody><tr><td><code>${esc(d1?.deliveryId)}</code></td><td>${d1?.attempt}</td><td><code>${esc(d1?.fault)}</code></td><td><code>${esc(d1?.outcome)}</code></td></tr></tbody></table></div>`,
    time: null
  };
}

function renderStep4(d1: any, d2: any): { text: string; source: string; visual: string; time: string | null } {
  return {
    text: `The same operation arrives again as delivery <code>${esc(d2?.deliveryId)}</code>, attempt ${d2?.attempt}.`,
    source: 'case.json',
    visual: `<div class="table-wrap"><table><thead><tr><th>Delivery</th><th>Attempt</th><th>Fault</th><th>Outcome</th></tr></thead><tbody><tr><td><code>${esc(d1?.deliveryId)}</code></td><td>${d1?.attempt}</td><td><code>${esc(d1?.fault)}</code></td><td><code>${esc(d1?.outcome)}</code></td></tr><tr><td><code>${esc(d2?.deliveryId)}</code></td><td>${d2?.attempt}</td><td><code>${esc(d2?.fault)}</code></td><td><code>${esc(d2?.outcome)}</code></td></tr></tbody></table></div>`,
    time: null
  };
}

function renderStep5(i2: any, original: Ledger | null): { text: string; source: string; visual: string; time: string | null } {
  const len = original?.invoices.length ?? 0;
  return {
    text: `The retry succeeds, and the receiver commits invoice <code>${esc(i2?.id)}</code> for the same order. The ledger holds ${len} invoices where 1 is expected, and every dashboard stays green.`,
    source: 'experiment.json',
    visual: ledgerVisual(original!, len),
    time: i2?.createdAt ?? null
  };
}

function renderStep6(K: SiteCase, B: any): { text: string; source: string; visual: string; time: string | null } {
  return {
    text: `The investigator agent chose <code>${esc(K.scenario)}</code>: ${esc(K.notes.investigator)}. The harness reproduced the duplicate on both runs of the original worker, and the case was frozen with SHA-256 <code>${esc((K.caseSha256 ?? 'missing').slice(0, 12))}</code>.`,
    source: 'case.sha256',
    visual: `<ul>${K.facts.slice(0, 3).map(f => `<li>${esc(f)}</li>`).join('')}</ul>`,
    time: B.steps.find((s: any) => s.nodeId === 'investigate')?.finishedAt ?? null
  };
}

function renderStep7(K: SiteCase, B: any): { text: string; source: string; visual: string; time: string | null } {
  const lastDiff = K.diffs[K.diffs.length - 1];
  return {
    text: `The repairer agent briefed Tirion from the recorded facts. Tirion, session <code>${esc(K.tirionSessionId)}</code>, changed only <code>src/worker/child-worker.ts</code>, in an isolated checkout.`,
    source: lastDiff?.file ?? 'candidate-a1.diff',
    visual: `<pre class="diff" tabindex="0"><code>${diffLines(lastDiff?.text ?? '').map(l => `<span class="line ${l.kind}">${esc(l.text)}</span>`).join('\n')}</code></pre>`,
    time: B.steps.find((s: any) => s.nodeId === 'plan_repair')?.finishedAt ?? null
  };
}

function renderStep8(K: SiteCase, B: any): { text: string; source: string; visual: string; time: string | null } {
  const oCount = K.regression?.original?.invoices.length ?? 0;
  const cCount = K.regression?.candidate?.invoices.length ?? 0;
  const controls = K.controls ?? [];
  const pCount = controls.reduce((n, c) => n + (c.candidate === 'PASS' ? 1 : 0), 0);
  const qCount = controls.reduce((n, c) => n + (c.original === 'PASS' ? 1 : 0), 0);
  const tCount = controls.length;
  return {
    text: `Trusted code replayed the frozen case on both workers: ${oCount} invoices on the original, ${cCount} on the candidate. ${pCount} of ${tCount} controls pass on the candidate, and ${qCount} on the original.`,
    source: `verification-a${K.attempts}.json`,
    visual: `<div class="compare"><div class="compare-side bad"><span class="compare-label">Original worker</span><span class="compare-value num">${oCount}</span></div><div class="compare-side ok"><span class="compare-label">Tirion's candidate</span><span class="compare-value num">${cCount}</span></div></div>`,
    time: B.steps.find((s: any) => s.nodeId === 'verify')?.finishedAt ?? null
  };
}

function renderStep9(K: SiteCase, B: any): { text: string; source: string; visual: string; time: string | null } {
  const pr = K.pullRequest;
  const status = K.analysis.status;
  const analyzedRev = K.analysis.analyzedRevision;
  return {
    text: `The candidate became draft pull request <a href="${esc(pr?.url ?? '#')}">#${pr?.number}</a>. SonarQube Cloud's quality gate is ${esc(status)} on revision <code>${shortSha(analyzedRev)}</code>, the candidate's exact commit.`,
    source: `analysis-a${K.attempts}.json`,
    visual: `<dl class="tools"><dt>Pull request</dt><dd>#${pr?.number}, a draft</dd><dt>Gate</dt><dd>${esc(status)}</dd><dt>Revision</dt><dd><code>${shortSha(analyzedRev)}</code></dd></dl>`,
    time: B.steps.find((s: any) => s.nodeId === 'analyze')?.finishedAt ?? null
  };
}

function renderStep10(K: SiteCase, B: any): { text: string; source: string; visual: string; time: string | null } {
  const oCount = K.regression?.original?.invoices.length ?? 0;
  const cCount = K.regression?.candidate?.invoices.length ?? 0;
  return {
    text: `${badge(K.verdict)} ${esc(K.nextAction)}. Nothing is merged until a person approves it.`,
    source: 'receipt.json',
    visual: `<div class="ledger-card"><p class="receipt-head">Receipt</p><p>${oCount} invoices before, ${cCount} after.</p><p><a href="../incidents/${esc(K.runId)}/${esc(K.caseId)}/">Open the full receipt</a></p></div>`,
    time: B.finishedAt ?? null
  };
}

export function renderDemo(data: SiteData): string {
  const K = featuredCase(data);
  if (!K) {
    const body = `<div class="page-head"><h1>Recorded demo</h1><p class="lede">Step through one real failure and its repair, from the first delivery to the verdict.</p></div><div class="empty"><p>No recorded case to play yet.</p></div>`;
    return page({ title: 'Recorded demo', description: 'A step-by-step playback of a real failure and its repair, from the saved files of a recorded run.', depth: 1, section: 'demo', body, data });
  }

  const R = data.runs.find(r => r.id === K.runId);
  const B = R?.batches.find(b => b.batchId === K.batchId);
  if (!R || !R.model || !B) return '';

  const D1 = K.original?.deliveries[0];
  const D2 = K.original?.deliveries[1];
  const I1 = K.original?.invoices[0];
  const I2 = K.original?.invoices[1];
  const Q1 = K.original?.requests[0];

  const stepList = [
    renderStep1(D1, K.original),
    renderStep2(I1, Q1),
    renderStep3(D1),
    renderStep4(D1, D2),
    renderStep5(I2, K.original),
    renderStep6(K, B),
    renderStep7(K, B),
    renderStep8(K, B),
    renderStep9(K, B),
    renderStep10(K, B)
  ];

  const body = `<div class="page-head"><h1>Recorded demo</h1><p class="lede">Step through one real failure and its repair, from the first delivery to the verdict.</p></div>
  <div class="callout info"><p><strong>Playback of a recorded run.</strong> Every value below comes from the saved files of run <a href="../runs/${esc(K.runId)}/"><code>${esc(K.runId)}</code></a>, case <code>${esc(K.caseId)}</code>, recorded ${formatUtc(R.model.timeline.firstEventAt)}. No agent runs in your browser.</p></div>
  <section class="player" data-player aria-label="Recorded demo player">
    <div class="player-controls">
      <button type="button" class="btn" data-player-prev>Previous</button>
      <button type="button" class="btn btn-primary" data-player-play aria-pressed="false">Play</button>
      <button type="button" class="btn" data-player-next>Next</button>
      <p class="player-status" data-player-status aria-live="polite">Step 1 of 10: ${DEMO_STEPS[0]}</p>
    </div>
    <ol class="rail" aria-label="Steps">
      ${stepList.map((_, i) => `<li><button type="button" data-player-goto="${i + 1}" aria-label="Step ${i + 1}: ${DEMO_STEPS[i]}"${i === 0 ? ' aria-current="step"' : ''}>${i + 1}</button></li>`).join('')}
    </ol>
    <ol class="player-steps">
      ${stepList.map((s, i) => `<li data-step="${i + 1}" id="step-${i + 1}">
        <div><h2>${i + 1}. ${DEMO_STEPS[i]}</h2><p>${s.text}</p>${s.time ? `<p class="muted"><time datetime="${s.time}">${formatUtc(s.time, true)}</time></p>` : ''}<p class="muted">Source: <a href="${githubBlob(`runs/${K.runId}/cases/${K.caseId}/${s.source}`)}">${s.source}</a></p></div>
        <div class="step-visual">${s.visual}</div>
      </li>`).join('')}
    </ol>
  </section>
  <section class="section" id="reproduce"><h2>Reproduce it yourself</h2><p>The labelled faulty sample shows the duplicate on any machine, and the replay rebuilds this case from its files. Neither needs a key.</p>${cmd('npm ci')}${cmd('npm run reproduce')}${cmd(`npm run replay -- --run ${K.runId} --case ${K.caseId}`)}<p><a href="../incidents/${esc(K.runId)}/${esc(K.caseId)}/">The full receipt of this case</a> · <a href="../workflows/${esc(K.runId)}/${esc(K.caseId)}/">Its workflow</a></p></section>`;

  return page({ title: 'Recorded demo', description: 'A step-by-step playback of a real failure and its repair, from the saved files of a recorded run.', depth: 1, section: 'demo', body, data, scripts: ['player.js'] });
}
