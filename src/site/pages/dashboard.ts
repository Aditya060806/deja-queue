import type { SiteData } from '../data.js';
import { page, esc, formatDuration, formatUtc, formatInt, shortSha, githubBlob, badge } from '../html.js';
import { metric, cmd, WORKFLOW_NODES } from '../parts.js';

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

function verdictLabel(verdict: string): string {
  const v = verdict.toUpperCase();
  switch (v) {
    case 'READY_FOR_REVIEW': return 'Ready for review';
    case 'AWAITING_ANALYSIS': return 'Awaiting analysis';
    case 'BLOCKED': return 'Blocked';
    case 'INCONCLUSIVE': return 'Inconclusive';
    case 'NO_FAILURE_OBSERVED': return 'No failure observed';
    default: return verdict.replace(/_/g, ' ').toLowerCase();
  }
}

export function renderDashboard(data: SiteData): string {
  const shifts = data.runs.filter(r => r.kind === 'shift');

  let body = `<div class="page-head"><h1>Command center</h1><p class="lede">Every published campaign of the crew: what ran, what was fixed, and what needs a person.</p><p><a href="../morning-report/">Read the Morning Edition</a></p></div>`;

  if (shifts.length === 0) {
    body += `<div class="empty"><p>No campaign has been published yet.</p>${cmd('npm run shift -- --run my-night --hours 7')}<p>Then publish it with <code>npm run report -- --run my-night</code>.</p></div>`;
  } else {
    let selectOptions = '';
    for (let i = 0; i < shifts.length; i++) {
      const shift = shifts[i];
      const selected = i === 0 ? ' selected' : '';
      const elapsed = shift.model?.timeline.elapsedMinutes ?? 0;
      const dateStr = shift.date ?? 'Unknown';
      selectOptions += `<option value="${esc(shift.id)}"${selected}>${esc(shift.id)}: ${esc(formatDuration(elapsed))} from ${esc(dateStr)}</option>`;
    }

    body += `<div class="filters"><div class="field"><label for="campaign">Campaign</label><select id="campaign" data-switch>${selectOptions}</select></div><p class="result-count">${esc(String(shifts.length))} campaigns, newest first</p></div>`;

    for (const shift of shifts) {
      const M = shift.model;
      const cases = shift.cases;
      const title = shift.title || shift.id;
      const revLink = shift.revision ? `<a href="${esc('https://github.com/Aditya060806/deja-queue')}/commit/${esc(shift.revision)}"><code>${shortSha(shift.revision)}</code></a>` : 'Unknown';
      const firstEvt = M?.timeline.firstEventAt ? formatUtc(M.timeline.firstEventAt) : 'Unknown';
      const lastEvt = M?.timeline.lastEventAt ? formatUtc(M.timeline.lastEventAt) : 'Unknown';
      const pubAt = shift.publishedAt ? formatUtc(shift.publishedAt) : 'Unknown';

      let problemsHtml = '';
      if (shift.problems && shift.problems.length > 0) {
        let items = '';
        for (const prob of shift.problems) {
          items += `<code>${esc(prob)}</code>`;
        }
        problemsHtml = `<div class="callout warn"><p>Some files of this run could not be read, so its numbers may be incomplete:</p><ul><li>${items}</li></ul></div>`;
      }

      let metricsHtml = '';
      let factsHtml = '';
      if (M) {
        const totalSlots = M.shift?.slots.total ?? 0;
        const succeededSlots = M.shift?.slots.succeeded ?? 0;
        const totalRechecks = M.measures.rechecks;
        const rechecksHeld = M.measures.rechecksHeld;
        const rejectedAttempts = cases.reduce((acc, c) => acc + c.rejectedAttempts, 0);
        const analysesPassed = cases.filter(c => c.analysis?.status === 'passed').length;
        const needsYouCount = M.needsYou.length;

        metricsHtml = `<ul class="kpis">` +
          metric('failuresReproduced', formatInt(M.measures.confirmedFailures), 'failures reproduced', `of ${esc(String(cases.length))} experiments`) +
          metric('repairsVerified', formatInt(M.measures.repairsVerified), 'repairs verified', `of ${esc(String(M.measures.repairsAttempted))} attempted`) +
          metric('needsYou', formatInt(needsYouCount), 'cases that need a person') +
          metric('rechecks', `${rechecksHeld} of ${totalRechecks}`, 'rechecks held') +
          `</ul>`;

        factsHtml = `<dl class="facts"><dt>Duration</dt><dd data-fact="duration">${esc(formatDuration(M.timeline.elapsedMinutes))}</dd><dt>Slots</dt><dd data-fact="slots">${esc(String(succeededSlots))} of ${esc(String(totalSlots))}</dd><dt>Experiments</dt><dd data-fact="experiments">${esc(formatInt(cases.length))}</dd><dt>Rejected attempts</dt><dd data-fact="rejectedAttempts">${esc(formatInt(rejectedAttempts))}</dd><dt>Analyses passed</dt><dd data-fact="analysesPassed">${esc(formatInt(analysesPassed))}</dd></dl>`;
      }

      let needsYouHtml = '';
      if (!M) {
        needsYouHtml = '<div class="empty"><p>Review queue unavailable.</p></div>';
      } else if (M.needsYou.length === 0) {
        needsYouHtml = `<div class="filters" data-filter="queue-${esc(shift.id)}"><div class="field"><label for="search-queue-${esc(shift.id)}">Search queue</label><input type="search" id="search-queue-${esc(shift.id)}" data-filter-key="search" placeholder="Search cases…"></div><p class="result-count" data-filter-count="queue-${esc(shift.id)}">Showing 0 of 0</p></div><div class="empty" data-filter-empty="queue-${esc(shift.id)}"><p>Nothing needs a person.</p></div><div class="table-wrap"><table hidden><thead><tr><th>Case</th><th>Scenario</th><th>Verdict</th><th>Pull request</th><th>SonarQube Cloud</th><th>Next action</th></tr></thead><tbody id="queue-${esc(shift.id)}"></tbody></table></div>`;
      } else {
        let rows = '';
        for (const item of M.needsYou) {
          const caseObj = cases.find(c => c.caseId === item.caseId);
          const verdictStr = caseObj?.verdict ?? 'unknown';
          const nextAct = caseObj?.nextAction ?? item.title ?? '';
          const searchVal = `${item.caseId} ${item.title} ${verdictStr} ${nextAct}`.toLowerCase();
          const prLink = caseObj?.pullRequest?.url ? `<a href="${esc(caseObj.pullRequest.url)}">PR #${esc(String(caseObj.pullRequest.number ?? ''))}</a>` : '';
          const sqStatus = caseObj?.analysis?.status ? esc(caseObj.analysis.status) : '';
          rows += `<tr data-row data-search="${esc(searchVal)}"><td><a href="../incidents/${esc(shift.id)}/${esc(item.caseId)}/"><code>${esc(item.caseId)}</code></a></td><td>${esc(item.title)}</td><td>${badge(verdictStr)}</td><td>${prLink}</td><td>${sqStatus}</td><td>${esc(nextAct)}</td></tr>`;
        }
        needsYouHtml = `<div class="filters" data-filter="queue-${esc(shift.id)}"><div class="field"><label for="search-queue-${esc(shift.id)}">Search queue</label><input type="search" id="search-queue-${esc(shift.id)}" data-filter-key="search" placeholder="Search cases…"></div><p class="result-count" data-filter-count="queue-${esc(shift.id)}">Showing ${esc(String(M.needsYou.length))} of ${esc(String(M.needsYou.length))}</p></div><div class="empty" data-filter-empty="queue-${esc(shift.id)}" hidden><p>No matching cases found.</p></div><div class="table-wrap"><table><thead><tr><th>Case</th><th>Scenario</th><th>Verdict</th><th>Pull request</th><th>SonarQube Cloud</th><th>Next action</th></tr></thead><tbody id="queue-${esc(shift.id)}">${rows}</tbody></table></div>`;
      }

      let verdictsHtml = '';
      if (M && cases.length > 0) {
        const counts: Record<string, number> = {
          READY_FOR_REVIEW: 0,
          AWAITING_ANALYSIS: 0,
          BLOCKED: 0,
          INCONCLUSIVE: 0,
          NO_FAILURE_OBSERVED: 0
        };
        for (const c of cases) {
          const v = c.verdict.toUpperCase();
          if (counts[v] !== undefined) {
            counts[v]++;
          } else {
            counts[v] = (counts[v] ?? 0) + 1;
          }
        }
        const order = ['READY_FOR_REVIEW', 'AWAITING_ANALYSIS', 'BLOCKED', 'INCONCLUSIVE', 'NO_FAILURE_OBSERVED'];
        const activeVerdicts = order.filter(v => (counts[v] ?? 0) > 0);
        const totalCases = cases.length;

        let svgRects = '';
        let legendItems = '';
        let currentX = 0;
        let ariaLabels: string[] = [];

        for (const v of activeVerdicts) {
          const count = counts[v];
          const pct = totalCases > 0 ? Number(((count / totalCases) * 100).toFixed(2)) : 0;
          const tone = toneForStatus(v);
          const label = verdictLabel(v);
          ariaLabels.push(`${count} ${label.toLowerCase()}`);
          svgRects += `<rect class="${tone}" x="${currentX}" y="0" width="${pct}" height="10"></rect>`;
          currentX += pct;
          legendItems += `<li><i class="${tone}"></i>${esc(label)}: ${count}</li>`;
        }

        const ariaLabelStr = `Verdicts: ${totalCases} cases, ` + ariaLabels.join(', ');
        const verdictData = activeVerdicts.map(v => ({ name: verdictLabel(v), value: counts[v], tone: toneForStatus(v) }));
        verdictsHtml = `<div class="verdict-visual"><div class="chart-mount chart-donut" data-chart="verdicts" data-series="${esc(JSON.stringify(verdictData))}" aria-hidden="true"></div><div class="verdict-legend"><svg class="bar" viewBox="0 0 100 10" preserveAspectRatio="none" role="img" aria-label="${esc(ariaLabelStr)}">${svgRects}</svg><ul class="legend">${legendItems}</ul></div></div>`;
      }

      let slotsHtml = '';
      if (M && M.shift) {
        const slotList = M.shift.slotList;
        let liItems = '';
        let tableRows = '';
        for (let i = 0; i < slotList.length; i++) {
          const s = slotList[i];
          const tone = toneForStatus(s.status);
          const casePart = s.caseId ? ` ${s.caseId}` : '';
          const titleStr = `Slot ${i + 1}: ${s.kind}${casePart}, ${s.status}`;
          liItems += `<li class="${tone}" title="${esc(titleStr)}"><a href="#slot-${esc(shift.id)}-${i + 1}"><span class="visually-hidden">Slot ${i + 1}</span></a></li>`;

          tableRows += `<tr id="slot-${esc(shift.id)}-${i + 1}"><td>${i + 1}</td><td>${esc(s.kind)}</td><td>${s.caseId ? `<code>${esc(s.caseId)}</code>` : ''}</td><td>${badge(s.status)}</td><td>${esc(s.note)}</td><td>${esc(formatUtc(s.startedAt))}</td></tr>`;
        }
        const firstEvtTime = M.timeline.firstEventAt ? `<time datetime="${esc(M.timeline.firstEventAt)}">${esc(formatUtc(M.timeline.firstEventAt, true))}</time>` : '';
        const lastEvtTime = M.timeline.lastEventAt ? `<time datetime="${esc(M.timeline.lastEventAt)}">${esc(formatUtc(M.timeline.lastEventAt, true))}</time>` : '';
        const slotData = slotList.map((s, i) => ({ label: `Slot ${i + 1}`, status: s.status }));
        slotsHtml = `<div class="chart-mount chart-timeline" data-chart="slots" data-series="${esc(JSON.stringify(slotData))}" aria-hidden="true"></div><ol class="slots" aria-label="${slotList.length} slots in order">${liItems}</ol><p class="slots-axis">${firstEvtTime}<span>${slotList.length} slots</span>${lastEvtTime}</p><ul class="legend"><li><i class="ok"></i>succeeded</li><li><i class="bad"></i>failed</li><li><i class="wait"></i>other</li></ul><details><summary>Every slot</summary><div class="table-wrap"><table><thead><tr><th>Slot</th><th>Kind</th><th>Case</th><th>Status</th><th>Note</th><th>Started</th></tr></thead><tbody>${tableRows}</tbody></table></div></details>`;
      }

      let activityHtml = '';
      if (M && M.trace) {
        const seenNodeIds: string[] = [];
        for (const b of shift.batches) {
          for (const s of b.steps) {
            if (!seenNodeIds.includes(s.nodeId)) {
              seenNodeIds.push(s.nodeId);
            }
          }
        }

        let rows = '';
        for (const nodeId of seenNodeIds) {
          let finishedCount = 0;
          let failedCount = 0;
          let repeatedCount = 0;

          for (const b of shift.batches) {
            const stepRec = b.steps.find(s => s.nodeId === nodeId);
            if (stepRec) {
              if (stepRec.finishedAt) finishedCount++;
              if (stepRec.failedAt) failedCount++;
            }
            if (b.repeatedSteps && b.repeatedSteps.includes(nodeId)) {
              repeatedCount++;
            }
          }

          let doneBy = 'Omega workflow';
          if (nodeId === 'recheck' || nodeId === 'recheck_result') {
            doneBy = 'Independent verifier';
          } else if (nodeId === 'record') {
            doneBy = 'Repair receipt';
          } else {
            const nodeDef = WORKFLOW_NODES.find(wn => wn.steps.includes(nodeId));
            if (nodeDef) {
              if (nodeDef.key === 'investigator') doneBy = 'Investigator';
              else if (nodeDef.key === 'repairer') doneBy = 'Repairer';
              else if (nodeDef.key === 'tirion') doneBy = 'Tirion';
              else if (nodeDef.key === 'verifier') doneBy = 'Independent verifier';
              else if (nodeDef.key === 'sonarqube') doneBy = 'SonarQube Cloud';
              else if (nodeDef.key === 'receipt') doneBy = 'Repair receipt';
            }
          }

          rows += `<tr><td><code>${esc(nodeId)}</code></td><td>${esc(doneBy)}</td><td class="num">${finishedCount}</td><td class="num">${failedCount}</td><td class="num">${repeatedCount}</td></tr>`;
        }

        activityHtml = `<div class="table-wrap"><table class="activity"><thead><tr><th>Step</th><th>Done by</th><th>Finished</th><th>Failed</th><th>Repeated after a restart</th></tr></thead><tbody>${rows}</tbody></table></div>`;
      }

      let recentHtml = '';
      if (M && M.trace) {
        const last8 = [...M.trace].slice(-8).reverse();
        let liItems = '';
        for (const ev of last8) {
          const tone = toneForStatus(ev.status);
          const batchStr = ev.batchId ? ` ${ev.batchId}` : '';
          const caseStr = ev.caseId ? ` ${ev.caseId}` : '';
          const statusStr = ev.status ? `, ${ev.status}` : '';
          const noteStr = ev.note ? `: ${ev.note}` : '';
          liItems += `<li class="${tone}"><time datetime="${esc(ev.ts)}">${esc(formatUtc(ev.ts, true))}</time> <code>${esc(ev.kind)}</code>${esc(batchStr)}${esc(caseStr)}${esc(statusStr)}${esc(noteStr)}</li>`;
        }
        recentHtml = `<ol class="timeline recent">${liItems}</ol>`;
      }

      let actionsHtml = `<p class="page-actions">`;
      if (shift.hasReport) {
        actionsHtml += `<a class="btn btn-primary" href="../runs/${esc(shift.id)}/report.html">Morning report</a>`;
      }
      actionsHtml += `<a class="btn btn-ghost" href="../runs/${esc(shift.id)}/">Run details</a>`;
      if (shift.hasLog) {
        actionsHtml += `<a class="btn btn-ghost" href="${esc(githubBlob(`runs/${shift.id}/events.jsonl`))}">Run log</a>`;
      }
      if (shift.hasNote) {
        actionsHtml += `<a class="btn btn-ghost" href="${esc(githubBlob(`runs/${shift.id}/NOTE.md`))}">What happened</a>`;
      }
      actionsHtml += `</p>`;

      body += `<section class="campaign" data-switch-panel="${esc(shift.id)}" id="campaign-${esc(shift.id)}" aria-labelledby="campaign-${esc(shift.id)}-title">` +
        `<h2 id="campaign-${esc(shift.id)}-title">${esc(title)}</h2>` +
        `<dl class="meta"><dt>Run</dt><dd><code>${esc(shift.id)}</code></dd><dt>Revision</dt><dd>commit ${revLink}</dd><dt>Window</dt><dd>${esc(firstEvt)} to ${esc(lastEvt)}</dd><dt>Published</dt><dd>published ${esc(pubAt)}</dd></dl>` +
        problemsHtml +
        metricsHtml +
        factsHtml +
        `<div class="dashboard-charts"><section class="visual-panel slot-panel"><header><h3>Slots</h3><p>Completed and failed slots over the shift</p></header>${slotsHtml || '<p class="muted">Slot evidence unavailable.</p>'}</section><section class="visual-panel verdict-panel"><header><h3>Verdicts</h3><p>Independent case outcomes</p></header>${verdictsHtml || '<p class="muted">Verdict evidence unavailable.</p>'}</section></div>` +
        `<section class="dashboard-section"><h3>Needs you</h3>${needsYouHtml}</section>` +
        `<div class="dashboard-detail"><section class="dashboard-section"><h3>Agent and tool activity</h3>${activityHtml}</section><section class="dashboard-section"><h3>Recent activity</h3>${recentHtml}</section></div>` +
        actionsHtml +
        `</section>`;
    }
  }

  return page({
    title: 'Command center',
    description: 'Every published campaign of the crew: what ran, what was fixed, and what needs a person.',
    depth: 1,
    section: 'dashboard',
    body,
    data,
    scripts: ['charts.js']
  });
}
