import type { SiteData, SiteRun, SiteCase } from '../data.js';
import type { ReportModel } from '../../report/model.js';
import { page, esc, formatUtc, formatDuration, githubBlob, badge, SONAR } from '../html.js';

type Edition = { run: SiteRun; model: ReportModel; shift: NonNullable<ReportModel['shift']> };

function editionsOf(data: SiteData): Edition[] {
  return data.runs.flatMap(run => {
    const model = run.model;
    if (run.kind !== 'shift' || !model?.shift || (model.timeline.elapsedMinutes ?? 0) < 360) return [];
    return [{ run, model, shift: model.shift }];
  }).sort((a, b) => (a.model.timeline.firstEventAt ?? '').localeCompare(b.model.timeline.firstEventAt ?? ''));
}

function caseLink(run: SiteRun, incident: SiteCase): string {
  return `../incidents/${esc(run.id)}/${esc(incident.caseId)}/`;
}

function caseRows(edition: Edition): string {
  const { run } = edition;
  return run.cases.map(c => {
    const next = c.pullRequest ? `<a href="${esc(c.pullRequest.url)}">Draft PR #${esc(c.pullRequest.number)}</a>` : esc(c.nextAction ?? 'See receipt');
    const invoices = c.invoices ? `<span class="mr-invoice-numbers">${c.invoices.original} → ${c.invoices.candidate}</span>` : '—';
    return `<li><div><a href="${caseLink(run, c)}">${esc(c.title ?? c.caseId)}</a>${badge(c.verdict)}</div><div class="mr-case-result"><span>${invoices}</span><span>${next}</span></div></li>`;
  }).join('');
}

function editionArticle(edition: Edition): string {
  const { run, model, shift } = edition;
  const slots = shift.slotList.map(s => {
    const toneByStatus: Record<string, string> = { succeeded: 'ok', failed: 'bad' };
    const tone = toneByStatus[s.status] ?? 'wait';
    return `<li class="mr-slot ${tone}" title="${esc(`Slot ${s.index}: ${s.kind} · ${s.status}`)}"><span class="visually-hidden">${esc(s.kind)} ${esc(s.status)}</span></li>`;
  }).join('');
  const failed = shift.slots.failed;
  const rejected = run.cases.reduce((n, c) => n + c.rejectedAttempts, 0);
  const gatePassed = run.cases.filter(c => c.analysis.status === 'passed').length;
  const id = esc(run.id);
  return `<article class="mr-edition" id="${id}">
    <div class="mr-edition-head"><div><p class="mr-date">${esc(run.date ?? 'Date unavailable')}</p><h3>${failed ? 'The difficult night' : `${model.measures.readyForReview} repairs ready for review`}</h3></div><p class="mr-duration">${esc(formatDuration(model.timeline.elapsedMinutes))} on duty<br><small>${model.timeline.events} recorded events</small></p></div>
    <p class="mr-time">${esc(formatUtc(model.timeline.firstEventAt, true))} – ${esc(formatUtc(model.timeline.lastEventAt, true))}</p>
    <ol class="mr-slots" aria-label="${shift.slots.succeeded} successful, ${failed} failed, ${shift.slots.total} total scheduled slots">${slots}</ol>
    <div class="mr-slot-labels"><span>${shift.slots.succeeded}/${shift.slots.total} slots succeeded</span><span>${failed} failed</span></div>
    <dl class="mr-edition-metrics"><div><dt>Repairs verified</dt><dd>${model.measures.repairsVerified}/${model.measures.repairsAttempted}</dd></div><div><dt>Rechecks held</dt><dd>${model.measures.rechecksHeld}/${model.measures.rechecks}</dd></div><div><dt>Attempts rejected</dt><dd>${rejected}</dd></div><div><dt>Candidate gates passed</dt><dd>${gatePassed}</dd></div></dl>
    <details><summary>Every investigated case <span>${run.cases.length}</span></summary><ul class="mr-cases">${caseRows(edition)}</ul></details>
    <div class="mr-links"><a class="mr-button" href="../runs/${id}/report.html">Agent's original report</a><a href="${esc(githubBlob(`runs/${run.id}/events.jsonl`))}">Timestamped log</a><a href="${esc(githubBlob(`runs/${run.id}/NOTE.md`))}">Run notes</a></div>
  </article>`;
}

export function renderMorningReport(data: SiteData): string {
  const editions = editionsOf(data);
  const totalMinutes = editions.reduce((n, e) => n + (e.model.timeline.elapsedMinutes ?? 0), 0);
  const verified = editions.reduce((n, e) => n + e.model.measures.repairsVerified, 0);
  const rechecks = editions.reduce((n, e) => n + e.model.measures.rechecks, 0);
  const held = editions.reduce((n, e) => n + e.model.measures.rechecksHeld, 0);
  const failedSlots = editions.reduce((n, e) => n + e.shift.slots.failed, 0);
  const totalSlots = editions.reduce((n, e) => n + e.shift.slots.total, 0);
  const latest = editions.at(-1);
  const incident = latest?.run.cases.find(c => c.scenario === 'T03' && c.invoices && c.verdict === 'READY_FOR_REVIEW');
  const example = latest && incident?.invoices ? `<a class="mr-receipt" href="${caseLink(latest.run, incident)}"><span>Crash after commit</span><div class="mr-ledgers"><div><small>Original worker</small><strong>${incident.invoices.original}</strong><span>invoices</span></div><div><small>Tirion's repair</small><strong>${incident.invoices.candidate}</strong><span>invoice</span></div></div><span>Inspect the actual repair receipt ↗</span></a>` : '';
  const badNight = editions.find(e => e.run.id === 'shift-20261220');
  const happyNight = editions.find(e => e.run.id === 'shift-20261221');
  const blocked = badNight?.run.cases.filter(c => c.verdict === 'BLOCKED') ?? [];
  const followup = happyNight ? `<h3>What changed by the next shift</h3><p>The repair brief had been clarified. ${happyNight.model.measures.repairsVerified}/${happyNight.model.measures.repairsAttempted} repairs passed and ${happyNight.shift.slots.succeeded}/${happyNight.shift.slots.total} slots succeeded. <a href="#${esc(happyNight.run.id)}">Review the next shift</a>.</p>` : '';
  const honest = badNight ? `<section class="mr-section mr-honesty" id="what-went-wrong"><div class="mr-column"><h2>The morning we needed to be honest.</h2><p>On 20 December, the repair brief supplied a job field that did not exist. The verifier rejected every attempted fix for two incidents. Later, eight model calls were refused by Google and one failed on the network. All nine failed slots retained their underlying stability results.</p><p>All ${badNight.model.measures.rechecksHeld} of ${badNight.model.measures.rechecks} rechecks held. The errors were recorded in the report and the schedule continued to its planned end.</p><a href="${esc(githubBlob('runs/shift-20261220/NOTE.md'))}">Read the complete incident notes</a></div><div class="mr-column"><h3>What still needed a person</h3><ul class="mr-blocked">${blocked.map(c => `<li><a href="${caseLink(badNight.run, c)}">${esc(c.title ?? c.caseId)}</a>${badge(c.verdict)}<p>${esc(c.nextAction ?? 'Inspect the verification evidence')}</p></li>`).join('')}</ul>${followup}</div></section>` : '';
  const body = `<article class="mr-paper">
    <div class="mr-masthead"><a href="../">Déjà Queue</a><span>The Morning Edition</span><span>Night Shift · Evidence digest</span></div>
    <header class="mr-cover"><div class="mr-cover-copy"><h1>Good morning.<br>One order had a twin.</h1><p>The crew spent the night hunting dangerous retries. Here are the repairs you can trust, the experiments that failed, and the evidence waiting for your review.</p><div class="mr-links"><a class="mr-button" href="#night-ledger">Read the shift reports</a><a href="../lab/">Run an experiment yourself</a></div></div>${example}</header>
    <dl class="mr-headlines"><div><dt>Recorded unattended time</dt><dd>${esc(formatDuration(totalMinutes))}</dd><small>Across ${editions.length} qualifying shifts</small></div><div><dt>Repairs verified</dt><dd>${verified}</dd><small>Drafts for human review</small></div><div><dt>Stability checks</dt><dd>${held}<span>/${rechecks}</span></dd><small>Across these shifts</small></div><div><dt>Slots with failures</dt><dd class="mr-fail">${failedSlots}<span>/${totalSlots}</span></dd><small>Recorded in the original logs</small></div></dl>
    ${honest}
    <section class="mr-section" id="night-ledger"><div class="mr-section-header"><h2>Every night, on the record.</h2><p>Each block represents one scheduled slot in the exported shift. Expand a shift to inspect its cases or open the original report for every attempt and checkpoint.</p><div class="mr-key"><span class="ok">Succeeded</span><span class="bad">Failed</span><span class="wait">Other</span></div></div>${editions.length ? editions.map(editionArticle).join('') : '<p>No qualifying shift has been published yet.</p>'}</section>
    <section class="mr-section mr-footer"><div><h2>Trust the receipts.</h2><p>The digest is assembled from the published run artifacts. Repairs still require human approval. Anyone can reproduce a saved experiment in the public lab.</p></div><div class="mr-links"><a class="mr-button" href="../lab/">Open the experiment lab</a><a href="../dashboard/">Command center</a><a href="../data/site.json">Evidence manifest</a><a href="${SONAR}">SonarQube Cloud</a></div></section>
  </article>`;
  return page({ title: 'The Morning Edition', description: 'The unattended shifts, blocked repairs and verified evidence from Déjà Queue.', depth: 1, section: 'home', body, data, styles: ['morning.css'] });
}
