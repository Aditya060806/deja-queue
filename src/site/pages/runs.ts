import type { SiteData, SiteRun } from '../data.js';
import { page, esc, formatDuration, formatUtc, shortSha, githubBlob, badge, formatInt } from '../html.js';
import { metric, cmd } from '../parts.js';

function kindLabel(kind: string): string {
  switch (kind) {
    case 'shift': return 'Shift';
    case 'live': return 'Live batch';
    case 'drill': return 'Drill';
    case 'record': return 'Record';
    default: return kind;
  }
}

function toneForStatus(status: string | null | undefined): string {
  if (!status) return 'wait';
  const s = status.toUpperCase();
  if (['READY_FOR_REVIEW', 'PASS', 'HELD', 'SUCCEEDED'].includes(s)) return 'ok';
  if (['BLOCKED', 'FAIL', 'REGRESSED', 'FAILED'].includes(s)) return 'bad';
  if (['NO_FAILURE_OBSERVED'].includes(s)) return 'none';
  return 'wait';
}

function searchString(run: SiteRun): string {
  const parts = [
    run.id,
    run.title ?? '',
    kindLabel(run.kind),
    ...run.cases.map(c => c.caseId),
    ...run.cases.map(c => c.scenario ?? '')
  ];
  return parts.join(' ').toLowerCase();
}

export function renderRunsIndex(data: SiteData): string {
  const runs = data.runs;
  let rows = '';
  for (const r of runs) {
    const kLabel = kindLabel(r.kind);
    const dateStr = r.date ?? 'Unknown';
    const revLink = r.revision ? `<a href="${esc('https://github.com/Aditya060806/deja-queue')}/commit/${esc(r.revision)}"><code>${shortSha(r.revision)}</code></a>` : 'Unknown';
    const durationStr = r.model ? formatDuration(r.model.timeline.elapsedMinutes) : '';
    const slotsStr = r.kind === 'shift' && r.model?.shift ? `${r.model.shift.slots.succeeded} of ${r.model.shift.slots.total}` : (r.model ? `${r.model.shift?.slots.total ?? ''}` : '');
    const casesCount = r.cases.length > 0 ? String(r.cases.length) : '';
    const verifiedCount = r.model ? String(r.model.measures.repairsVerified) : '';
    
    let rechecksStr = '';
    if (r.cases.length > 0) {
      const totalRechecks = r.cases.reduce((acc, c) => acc + (c.rechecks?.length ?? 0), 0);
      const rechecksHeld = r.cases.reduce((acc, c) => acc + (c.rechecks?.filter(rc => rc.status === 'held').length ?? 0), 0);
      if (totalRechecks > 0) {
        rechecksStr = `${rechecksHeld} of ${totalRechecks}`;
      }
    }

    let evidence = '';
    if (r.hasReport) {
      evidence += `<a href="${esc(r.id)}/report.html">Report</a>`;
    }
    if (r.hasLog) {
      if (evidence) evidence += ' ';
      evidence += `<a href="${esc(githubBlob(`runs/${r.id}/events.jsonl`))}">Log</a>`;
    }

    rows += `<tr data-row data-kind="${esc(r.kind)}" data-search="${esc(searchString(r))}">` +
      `<td><a href="${esc(r.id)}/"><code>${esc(r.id)}</code></a><br><span class="muted">${esc(r.title ?? '')}</span></td>` +
      `<td>${esc(kLabel)}</td>` +
      `<td>${esc(dateStr)}</td>` +
      `<td>${revLink}</td>` +
      `<td class="num">${esc(durationStr)}</td>` +
      `<td class="num">${esc(slotsStr)}</td>` +
      `<td class="num">${esc(casesCount)}</td>` +
      `<td class="num">${esc(verifiedCount)}</td>` +
      `<td class="num">${esc(rechecksStr)}</td>` +
      `<td>${evidence}</td>` +
      `</tr>`;
  }

  const n = runs.length;
  const body = `<div class="page-head"><h1>Run history</h1><p class="lede">Every published run of the crew: the unattended shifts, live batches, recovery drills and records. Select a run for its log, cases and files.</p></div>` +
    (n === 0 
      ? `<div class="empty"><p>No run has been published yet.</p>${cmd('npm run investigate -- --run my-run --scenarios T03')}</div>`
      : `<div class="filters" data-filter="run-list" role="search"><div class="field"><label for="run-search">Search</label><input id="run-search" type="search" data-filter-key="search" placeholder="Run, scenario or word" autocomplete="off"></div><div class="field"><label for="run-kind">Kind</label><select id="run-kind" data-filter-key="kind"><option value="">All kinds</option><option value="shift">Shifts</option><option value="live">Live batches</option><option value="drill">Drills</option><option value="record">Records</option></select></div><p class="result-count" data-filter-count="run-list" aria-live="polite">Showing ${n} of ${n}</p></div>` +
        `<div class="table-wrap"><table><thead><tr><th>Run</th><th>Kind</th><th>Date</th><th>Revision</th><th class="num">Duration</th><th class="num">Slots</th><th class="num">Cases</th><th class="num">Verified</th><th class="num">Rechecks held</th><th>Evidence</th></tr></thead><tbody id="run-list">${rows}</tbody></table></div><p class="empty" data-filter-empty="run-list" hidden>No run matches. Clear the search or choose all kinds.</p>`);

  return page({
    title: 'Run history',
    description: 'Every published run of the crew, with its log, report and cases.',
    depth: 1,
    section: 'runs',
    body,
    data
  });
}

export function renderRun(data: SiteData, run: SiteRun): string {
  const M = run.model;
  const title = run.title ?? kindLabel(run.kind);
  const revLink = run.revision ? `<a href="${esc('https://github.com/Aditya060806/deja-queue')}/commit/${esc(run.revision)}"><code>${shortSha(run.revision)}</code></a>` : 'Unknown';
  const firstEvt = M?.timeline.firstEventAt ? formatUtc(M.timeline.firstEventAt) : 'Unknown';
  const lastEvt = M?.timeline.lastEventAt ? formatUtc(M.timeline.lastEventAt) : 'Unknown';
  const pubAt = run.publishedAt ? formatUtc(run.publishedAt) : 'Unknown';
  const eventsCount = M?.timeline.events ?? run.batches.reduce((acc, b) => acc + b.steps.length, 0);

  let problemsHtml = '';
  if (run.problems && run.problems.length > 0) {
    let items = '';
    for (const prob of run.problems) {
      items += `<code>${esc(prob)}</code>`;
    }
    problemsHtml = `<div class="callout warn"><p>Some files of this run could not be read, so its numbers may be incomplete:</p><ul><li>${items}</li></ul></div>`;
  }

  let resumesCount = 0;
  let repeatedStepsCount = 0;
  for (const b of run.batches) {
    resumesCount += b.resumes.length;
    repeatedStepsCount += b.repeatedSteps.length;
  }
  let resumesHtml = '';
  if (resumesCount > 0) {
    resumesHtml = `<div class="callout info"><p>This run was resumed after a restart: ${resumesCount} resume(s), ${repeatedStepsCount} finished step(s) repeated. <a href="../../recovery/">See the recovery explorer</a>.</p></div>`;
  }

  let metricsHtml = '';
  if (M) {
    const totalRechecks = run.cases.reduce((acc, c) => acc + (c.rechecks?.length ?? 0), 0);
    const rechecksHeld = run.cases.reduce((acc, c) => acc + (c.rechecks?.filter(rc => rc.status === 'held').length ?? 0), 0);
    const rejectedAttempts = run.cases.reduce((acc, c) => acc + c.rejectedAttempts, 0);

    metricsHtml = `<ul class="metrics">` +
      metric('experiments', formatInt(run.cases.length), 'experiments') +
      metric('failuresReproduced', formatInt(M.measures.confirmedFailures), 'failures reproduced') +
      metric('repairsVerified', formatInt(M.measures.repairsVerified), 'repairs verified') +
      metric('rejectedAttempts', formatInt(rejectedAttempts), 'wrong repairs rejected') +
      metric('rechecks', `${rechecksHeld} of ${totalRechecks}`, 'rechecks held') +
      metric('duration', formatDuration(M.timeline.elapsedMinutes), 'from first to last event') +
      `</ul>`;
  }

  let casesHtml = '';
  if (run.cases.length > 0) {
    let rows = '';
    for (const c of run.cases) {
      const invoicesStr = c.invoices ? `${c.invoices.original} to ${c.invoices.candidate}` : 'Unknown';
      let attemptsStr = String(c.attempts);
      if (c.rejectedAttempts > 0) {
        attemptsStr += ` (${c.rejectedAttempts} rejected)`;
      }
      const prStr = c.pullRequest ? `<a href="${esc(c.pullRequest.url)}">#${c.pullRequest.number}</a>` : '';
      rows += `<tr>` +
        `<td><a href="../../incidents/${esc(run.id)}/${esc(c.caseId)}/"><code>${esc(c.caseId)}</code></a></td>` +
        `<td>${esc(c.title)}</td>` +
        `<td>${badge(c.verdict)}</td>` +
        `<td>${esc(invoicesStr)}</td>` +
        `<td>${esc(attemptsStr)}</td>` +
        `<td>${prStr}</td>` +
        `<td><a href="../../workflows/${esc(run.id)}/${esc(c.caseId)}/">Workflow</a></td>` +
        `</tr>`;
    }
    casesHtml = `<h2>Cases</h2><div class="table-wrap"><table><thead><tr><th>Case</th><th>Scenario</th><th>Verdict</th><th>Invoices</th><th>Attempts</th><th>Pull request</th><th>Explore</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  let batchesHtml = '';
  if (run.batches.length > 0) {
    let rows = '';
    for (const b of run.batches) {
      const kindOrCampaign = b.slotKind ?? (run.kind === 'shift' ? 'campaign' : kindLabel(run.kind));
      const statusBadge = b.status ? badge(b.status) : 'Unfinished';
      rows += `<tr data-batch="${esc(b.batchId)}">` +
        `<td><code>${esc(b.batchId)}</code></td>` +
        `<td>${b.caseId ? `<code>${esc(b.caseId)}</code>` : ''}</td>` +
        `<td>${esc(kindOrCampaign)}</td>` +
        `<td>${statusBadge}</td>` +
        `<td class="num">${b.steps.length}</td>` +
        `<td class="num">${b.checkpoints}</td>` +
        `<td class="num">${b.resumes.length}</td>` +
        `<td>${esc(formatUtc(b.startedAt))}</td>` +
        `<td>${esc(formatUtc(b.finishedAt))}</td>` +
        `</tr>`;
    }
    batchesHtml = `<h2>Batches</h2><div class="table-wrap"><table class="batches"><thead><tr><th>Batch</th><th>Case</th><th>Kind</th><th>Status</th><th>Steps</th><th>Checkpoints</th><th>Resumes</th><th>Started</th><th>Finished</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  let logSummaryHtml = '';
  if (M && M.trace && M.trace.length > 0) {
    let liItems = '';
    for (const ev of M.trace as any[]) {
      const tone = toneForStatus(ev.status);
      const batchStr = ev.batchId ? ` ${ev.batchId}` : '';
      const caseStr = ev.caseId ? ` ${ev.caseId}` : '';
      const statusStr = ev.status ? `, ${ev.status}` : '';
      const noteStr = ev.note ? `: ${ev.note}` : '';
      liItems += `<li class="${tone}"><time datetime="${esc(ev.ts)}">${esc(formatUtc(ev.ts, true))}</time> <code>${esc(ev.kind)}</code>${esc(batchStr)}${esc(caseStr)}${esc(statusStr)}${esc(noteStr)}</li>`;
    }
    logSummaryHtml = `<details><summary>Run log summary: ${M.trace.length} events</summary><ol class="timeline">${liItems}</ol></details>`;
  }

  let filesHtml = '';
  if (run.files.length > 0) {
    let liItems = '';
    for (const f of run.files) {
      const isLocal = f.endsWith('.json') || f.endsWith('.html') || f.endsWith('.md');
      const link = isLocal ? f : githubBlob(`runs/${run.id}/${f}`);
      liItems += `<li><a href="${esc(link)}">${esc(f)}</a></li>`;
    }
    filesHtml = `<h2>Files</h2><ul class="files">${liItems}</ul>`;
  }

  let actionsHtml = `<p class="page-actions">`;
  if (run.hasReport) {
    actionsHtml += `<a class="btn btn-primary" href="report.html">Morning report</a>`;
  }
  if (run.hasLog) {
    actionsHtml += `<a class="btn btn-ghost" href="${esc(githubBlob(`runs/${run.id}/events.jsonl`))}">Run log</a>`;
  }
  if (run.hasNote) {
    actionsHtml += `<a class="btn btn-ghost" href="${esc(githubBlob(`runs/${run.id}/NOTE.md`))}">What happened</a>`;
  }
  actionsHtml += `<a class="btn btn-ghost" href="${esc('https://github.com/Aditya060806/deja-queue')}/tree/main/runs/${esc(run.id)}">All files</a>`;
  actionsHtml += `</p>`;

  const body = `<div class="page-head"><h1>${esc(run.id)}</h1><p class="lede">${esc(title)}</p><dl class="meta"><dt>Kind</dt><dd>${esc(kindLabel(run.kind))}</dd><dt>Revision</dt><dd>commit ${revLink}</dd><dt>Window</dt><dd>${esc(firstEvt)} to ${esc(lastEvt)}</dd><dt>Events</dt><dd>${esc(String(eventsCount))}</dd><dt>Published</dt><dd>published ${esc(pubAt)}</dd></dl>${actionsHtml}</div>` +
    problemsHtml +
    resumesHtml +
    metricsHtml +
    casesHtml +
    batchesHtml +
    logSummaryHtml +
    filesHtml;

  return page({
    title: run.id,
    description: run.title ?? 'A published run of the crew.',
    depth: 2,
    section: 'runs',
    body,
    data
  });
}
