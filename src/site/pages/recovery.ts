import { SiteData, SiteRun, SiteCase, BatchRecord } from '../data.js';
import { page, esc, formatUtc, formatInt, shortSha, githubBlob, badge } from '../html.js';
import { metric, cmd } from '../parts.js';

export function renderRecovery(data: SiteData): string {
  const resumedRuns = data.runs.filter(r => r.batches.some(b => b.resumes && b.resumes.length > 0));

  let metricsHtml = '';
  if (resumedRuns.length === 0) {
    metricsHtml = `<div class="empty"><p>No drill has been published yet.</p></div>`;
  } else {
    const totalDrills = resumedRuns.length;
    const totalRepeatedSteps = resumedRuns.reduce((acc, r) => acc + r.batches.reduce((bAcc, b) => bAcc + (b.repeatedSteps?.length ?? 0), 0), 0);
    
    let tirionRepeated = 0;
    for (const r of resumedRuns) {
      for (const b of r.batches) {
        if (!b.resumes || b.resumes.length === 0) continue;
        const maxResumeSeq = Math.max(...b.resumes.map(res => res.seq));
        for (const s of b.steps) {
          if (s.nodeId === 'repair' || s.nodeId === 'repair_retry') {
            if (s.starts.some(st => st.seq > maxResumeSeq)) {
              tirionRepeated++;
            }
          }
        }
      }
    }

    metricsHtml = `<ul class="metrics">` +
      metric('drills', formatInt(totalDrills), 'drills with the real agents') +
      metric('repeatedSteps', formatInt(totalRepeatedSteps), 'finished steps repeated after a restart') +
      metric('tirionRepeated', formatInt(tirionRepeated), 'Tirion calls repeated after a restart') +
      `</ul>`;
  }

  let drillsHtml = '';
  for (const run of resumedRuns) {
    const batch = run.batches.find(b => b.resumes && b.resumes.length > 0);
    if (!batch) continue;
    const resume = batch.resumes[0];

    const latestReclaim = run.reclaims
      .filter(r => r.seq < resume.seq)
      .sort((a, b) => b.seq - a.seq)[0];

    const caseId = batch.caseId ?? run.cases[0]?.caseId ?? '';
    const rev = run.revision ? shortSha(run.revision) : 'unknown';

    const resumeTime = Date.parse(resume.at);
    const finishedBefore = batch.steps
      .filter(s => s.finishedAt && Date.parse(s.finishedAt) < resumeTime)
      .sort((a, b) => Date.parse(a.finishedAt!) - Date.parse(b.finishedAt!));
    const lastFinished = finishedBefore[finishedBefore.length - 1];

    const interrupted = batch.steps.find(s => {
      const firstStart = s.starts[0];
      const lastFinish = s.finishedAt;
      return firstStart && Date.parse(firstStart.at) < resumeTime && (!lastFinish || Date.parse(lastFinish) > resumeTime);
    });

    let timelineItems = '';

    if (lastFinished && lastFinished.finishedAt) {
      timelineItems += `<li class="ok"><time datetime="${esc(lastFinished.finishedAt)}">${formatUtc(lastFinished.finishedAt, true)}</time> Last finished step before the stop: <code>${esc(lastFinished.nodeId)}</code>.</li>`;
    }

    if (interrupted) {
      const firstStart = interrupted.starts.find(st => Date.parse(st.at) < resumeTime) || interrupted.starts[0];
      const stopPid = firstStart?.pid ?? 'unknown';
      const killed = run.kind === 'drill' ? '; the drill killed its whole process tree' : '';
      const msg = `Controller pid ${stopPid} stopped during <code>${esc(interrupted.nodeId)}</code>${killed}.`;
      timelineItems += `<li class="bad"><time datetime="${esc(firstStart?.at)}">${formatUtc(firstStart?.at, true)}</time> ${msg}</li>`;
    }

    if (latestReclaim) {
      timelineItems += `<li class="lamp"><time datetime="${esc(latestReclaim.at)}">${formatUtc(latestReclaim.at, true)}</time> Lock taken over: ${latestReclaim.note ? esc(latestReclaim.note) : 'previous controller stopped'}. <a href="${githubBlob(`runs/${run.id}/events.jsonl`, latestReclaim.line)}">log line ${latestReclaim.line}</a></li>`;
    }

    let resumeLink = '';
    if (resume.line !== null) {
      resumeLink = ` <a href="${githubBlob(`runs/${run.id}/events.jsonl`, resume.line)}">log line ${resume.line}</a>`;
    }
    
    let resumeNote = '';
    if (resume.note) {
      resumeNote = `: ${esc(resume.note)}`;
    }
    
    timelineItems += `<li class="ok"><time datetime="${esc(resume.at)}">${formatUtc(resume.at, true)}</time> Resumed by pid ${resume.pid}${resumeNote}.${resumeLink}</li>`;

    if (interrupted && interrupted.finishedAt) {
      timelineItems += `<li class="ok"><time datetime="${esc(interrupted.finishedAt)}">${formatUtc(interrupted.finishedAt, true)}</time> <code>${esc(interrupted.nodeId)}</code> finished under the new controller.</li>`;
    }

    if (batch.finishedAt && batch.status) {
      let receiptTone = 'lamp';
      if (batch.status === 'READY_FOR_REVIEW') receiptTone = 'ok';
      else if (batch.status === 'BLOCKED' || batch.status === 'INCONCLUSIVE') receiptTone = 'bad';
      timelineItems += `<li class="${receiptTone}"><time datetime="${esc(batch.finishedAt)}">${formatUtc(batch.finishedAt, true)}</time> Receipt written: ${badge(batch.status)}.</li>`;
    }

    let tirionAfterCount = 0;
    for (const s of batch.steps) {
      if (s.nodeId === 'repair' || s.nodeId === 'repair_retry') {
        if (s.starts.some(st => st.seq > resume.seq)) {
          tirionAfterCount++;
        }
      }
    }
    const repeatedTone = batch.repeatedSteps.length === 0 ? 'ok' : 'bad';
    if (batch.finishedAt) {
      timelineItems += `<li class="${repeatedTone}"><time datetime="${esc(batch.finishedAt)}">${formatUtc(batch.finishedAt, true)}</time> Finished steps repeated: ${batch.repeatedSteps.length}. Tirion calls after the restart: ${tirionAfterCount}.</li>`;
    }

    const hasMorningReport = run.hasReport;
    const hasWorkflow = caseId;
    const hasNote = run.files.includes('NOTE.md') || run.hasNote;
    let actionsHtml = `<p class="page-actions">`;
    if (hasMorningReport) actionsHtml += `<a class="btn btn-ghost" href="../runs/${esc(run.id)}/report.html">Morning report</a> `;
    if (hasWorkflow && caseId) actionsHtml += `<a class="btn btn-ghost" href="../workflows/${esc(run.id)}/${esc(caseId)}/">Workflow</a> `;
    if (hasNote) actionsHtml += `<a class="btn btn-ghost" href="${githubBlob(`runs/${run.id}/NOTE.md`)}">What happened</a>`;
    actionsHtml += `</p>`;

    drillsHtml += `<section class="section drill" id="${esc(run.id)}"><h2>${esc(run.title || run.id)}</h2><dl class="meta"><dt>Run</dt><dd><code>${esc(run.id)}</code></dd><dt>Revision</dt><dd><code>${esc(rev)}</code></dd><dt>Case</dt><dd><a href="../incidents/${esc(run.id)}/${esc(caseId)}/"><code>${esc(caseId)}</code></a></dd></dl><ol class="timeline">${timelineItems}</ol>${actionsHtml}</section>`;
  }

  const trySection = `<section class="section" id="try"><h2>Pull the plug yourself</h2><p>The rehearsal runs the real workflow, checkpoints and verification with scripted agents and a scripted Tirion, so it needs no key. Close the terminal when it prints <code>b01 verify started</code>, then resume.</p>${cmd('npm run investigate -- --run plug --scenarios T06 --rehearsal')}${cmd('npm run resume -- --run plug')}</section>`;

  const body = `<div class="page-head"><h1>Recovery explorer</h1><p class="lede">Each drill stopped the controller in the middle of a job and started a new one. These are the steps the run log recorded, before and after.</p></div>${metricsHtml}${drillsHtml}${trySection}`;

  return page({ title: 'Recovery explorer', description: 'Pull-the-plug drills: a controller stopped mid-job, and a new one carried on without repeating finished work.', depth: 1, section: 'recovery', body, data });
}
