import { ReportCase, ReportModel, TraceEvent } from './model.js';

// Renders the morning report as one static page. Every value passes through esc(); links go only to
// evidence files the receipt lists and to https pages on sonarcloud.io or github.com.

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
const esc = escapeHtml;

const STATUS: Record<string, { label: string; icon: string; tone: string }> = {
  READY_FOR_REVIEW: { label: 'Ready for review', icon: '✓', tone: 'ok' },
  AWAITING_ANALYSIS: { label: 'Awaiting analysis', icon: '◷', tone: 'wait' },
  PENDING: { label: 'Pending', icon: '◷', tone: 'wait' },
  INCONCLUSIVE: { label: 'Inconclusive', icon: '?', tone: 'wait' },
  BLOCKED: { label: 'Blocked', icon: '✗', tone: 'bad' },
  NO_FAILURE_OBSERVED: { label: 'No failure observed', icon: '–', tone: 'none' },
  PASS: { label: 'Pass', icon: '✓', tone: 'ok' },
  FAIL: { label: 'Fail', icon: '✗', tone: 'bad' },
  HELD: { label: 'Held', icon: '✓', tone: 'ok' },
  REGRESSED: { label: 'Regressed', icon: '✗', tone: 'bad' },
  SUCCEEDED: { label: 'Succeeded', icon: '✓', tone: 'ok' },
  FAILED: { label: 'Failed', icon: '✗', tone: 'bad' }
};

function badge(status: string | null | undefined): string {
  const s = STATUS[status ?? ''] ?? { label: status ? status.replace(/_/g, ' ').toLowerCase() : 'Unknown', icon: '·', tone: 'wait' };
  return `<span class="badge ${s.tone}"><span aria-hidden="true">${s.icon}</span> ${esc(s.label)}</span>`;
}

function unknown(value: unknown): string {
  return value === null || value === undefined || value === '' ? '<span class="unknown">Unknown</span>' : esc(value);
}

function short(rev: string | null | undefined, n = 8): string {
  return rev ? `<code title="${esc(rev)}">${esc(rev.slice(0, n))}</code>` : '<span class="unknown">Unknown</span>';
}

function externalLink(url: string | undefined, text: string): string {
  try {
    const u = new URL(url ?? '');
    if (u.protocol === 'https:' && (u.hostname === 'sonarcloud.io' || u.hostname === 'github.com')) {
      return `<a href="${esc(u.href)}" rel="noopener noreferrer">${esc(text)}</a>`;
    }
  } catch {
    // not a URL: shown as text below
  }
  return esc(text);
}

function evidenceLink(c: ReportCase, file: string, text: string = file): string {
  return c.evidence.includes(file) && /^[A-Za-z0-9._-]+$/.test(file)
    ? `<a href="cases/${encodeURIComponent(c.caseId)}/${encodeURIComponent(file)}">${esc(text)}</a>`
    : `<span class="missing" title="not in the exported evidence">${esc(text)}</span>`;
}

function utc(ts: string | null | undefined): string {
  if (!ts) return '<span class="unknown">Unknown</span>';
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? esc(ts) : `<time datetime="${esc(d.toISOString())}">${esc(d.toISOString().replace('T', ' ').slice(0, 16))} UTC</time>`;
}

function minutes(n: number | null): string {
  if (n === null) return '<span class="unknown">Unknown</span>';
  return n >= 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : `${n} min`;
}

function counts(model: ReportModel): string {
  const m = model.measures;
  const items: Array<[string, number, string]> = [
    ['READY_FOR_REVIEW', m.readyForReview, 'ready for review'],
    ['AWAITING_ANALYSIS', m.awaitingAnalysis, 'awaiting analysis'],
    ['BLOCKED', m.blocked, 'blocked'],
    ['INCONCLUSIVE', m.inconclusive, 'inconclusive'],
    ['NO_FAILURE_OBSERVED', m.noFailureObserved, 'no failure observed']
  ];
  return `<ul class="counts">${items.map(([v, n, label]) => `<li><a href="#all" data-filter="${v}" class="${STATUS[v].tone}"><span class="n">${n}</span> ${label}</a></li>`).join('')}</ul>`;
}

// The night in numbers: what a reader needs in the first 30 seconds, each count over its total.
// Only a shift claims unattended time; a manual run shows its elapsed time.
function numbers(model: ReportModel): string {
  const m = model.measures;
  const t = model.timeline;
  const rejected = model.cases.reduce((n, c) => n + c.history.filter(h => h.verdict === 'BLOCKED').length, 0);
  const items: Array<[string, string]> = [
    ['Scenarios run', `${esc(m.scenariosRun)} of ${esc(m.scenariosPlanned)}`],
    ['Failures reproduced', esc(m.confirmedFailures)],
    ['Repairs verified', `${esc(m.repairsVerified)} of ${esc(m.repairsAttempted)}`],
    ['Attempts rejected', esc(rejected)],
    // The counts above already give the cases ready for review; a shift shows its slots instead.
    model.shift ? ['Slots succeeded', `${esc(model.shift.slots.succeeded)} of ${esc(model.shift.slots.total)}`] : ['Ready for review', esc(m.readyForReview)],
    ['Rechecks held', `${esc(m.rechecksHeld)} of ${esc(m.rechecks)}`],
    [model.shift ? 'Unattended' : 'Elapsed', minutes(t.elapsedMinutes)],
    ['Restarts', esc(t.resumes)]
  ];
  return `<dl class="numbers">${items.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
}

function analysisBadge(a: ReportCase['analysis']): string {
  if (a.status === 'passed') return badge('PASS');
  if (a.status === 'failed') return badge('FAIL');
  return badge(a.status === 'timeout' ? 'INCONCLUSIVE' : 'AWAITING_ANALYSIS');
}

// "2", or "2 (1 rejected)" when the verifier blocked some of the attempts.
function attemptsCell(c: ReportCase): string {
  if (c.attempts === 0) return 'No repair';
  const rejected = c.history.filter(h => h.verdict === 'BLOCKED').length;
  return rejected > 0 ? `${esc(c.attempts)} (${esc(rejected)} rejected)` : esc(c.attempts);
}

function sonarCell(c: ReportCase): string {
  if (c.pullRequest) return `${externalLink(c.pullRequest.url, `PR #${c.pullRequest.number}`)} ${analysisBadge(c.analysis)}`;
  if (c.analysis.status === 'passed' || c.analysis.status === 'failed') return analysisBadge(c.analysis);
  if (c.attempts === 0) return 'No candidate';
  if (c.verdict === 'BLOCKED') return 'Not analysed';
  return analysisBadge(c.analysis);
}

// What SonarQube Cloud concluded, as plain text for the receipt's steps.
function analysisText(c: ReportCase): string {
  const a = c.analysis;
  const rev = a.analyzedRevision ? ` for revision ${a.analyzedRevision.slice(0, 8)}` : '';
  if (a.status === 'passed') return `The quality gate passed${rev}.`;
  if (a.status === 'failed') return `The quality gate failed${rev}.`;
  if (a.status === 'timeout') return 'The analysis did not arrive in time, so the case is inconclusive.';
  if (c.verdict === 'BLOCKED') return 'Not analysed: the candidate was blocked before analysis.';
  return a.note ? `Not analysed yet: ${a.note}` : 'Not analysed yet.';
}

function attemptList(c: ReportCase): string {
  if (c.history.length === 0) return '';
  const items = c.history.map(h => {
    const session = h.tirionSessionId ? ` · Tirion <code>${esc(h.tirionSessionId)}</code>` : '';
    const diff = h.diff ? ` · ${evidenceLink(c, h.diff, 'diff')}` : '';
    const reasons = h.reasons.length > 0 ? `<ul>${h.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : '';
    return `<li><strong>Attempt ${esc(h.attempt)}</strong> ${badge(h.verdict)}${session} · candidate ${short(h.candidateRevision)}${diff}${reasons}</li>`;
  });
  return `<h4 class="attempts-head">Every repair attempt, oldest first</h4><ol class="attempts">${items.join('')}</ol>`;
}

function slotBadge(status: string): string {
  if (status === 'succeeded') return badge('SUCCEEDED');
  if (status === 'failed') return badge('FAILED');
  return badge(status);
}

// The time of day in UTC, for a list whose date is stated once above it.
function clock(ts: string | null): string {
  if (!ts) return '<span class="unknown">Unknown</span>';
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? esc(ts) : `<time datetime="${esc(d.toISOString())}">${esc(d.toISOString().slice(11, 16))}</time>`;
}

// Each slot of a shift on one line: when it started, its work, its case, its result and its note.
function slotList(slots: NonNullable<ReportModel['shift']>['slotList']): string {
  if (slots.length === 0) return '';
  const items = slots.map(s => {
    const target = `${s.caseId ? `<code>${esc(s.caseId)}</code>` : ''}${s.seed === null ? '' : ` seed ${esc(s.seed)}`}`;
    return `<li><span class="t">${clock(s.startedAt)}</span><span class="k">${esc(s.kind)}</span><span class="c">${target}</span><span class="r">${slotBadge(s.status)}</span><span class="n">${s.note ? esc(s.note) : ''}</span></li>`;
  });
  return `<details open><summary>${esc(slots.length)} slots, times in UTC</summary><ol class="slots">${items.join('')}</ol></details>`;
}

function needsYou(model: ReportModel): string {
  if (model.needsYou.length === 0) return '<p>Nothing needs you this morning.</p>';
  return `<ul class="needs">${model.needsYou.map(n => `<li><a href="#case-${esc(n.caseId)}"><span class="case-title">${unknown(n.title)}</span></a> ${badge(n.verdict)}<span class="next">${unknown(n.nextAction)}</span></li>`).join('')}</ul>`;
}

function allExperiments(model: ReportModel): string {
  const verdicts = [...new Set(model.cases.map(c => c.verdict))];
  const rows = model.cases.map(c => `<tr data-verdict="${esc(c.verdict)}">
      <td><a href="#case-${esc(c.caseId)}"><code>${esc(c.caseId)}</code></a></td>
      <td>${unknown(c.title)}</td>
      <td>${badge(c.verdict)}</td>
      <td class="num">${c.invoices ? esc(c.invoices.original) : '<span class="unknown">Unknown</span>'}</td>
      <td class="num">${c.invoices ? esc(c.invoices.candidate) : '<span class="unknown">Unknown</span>'}</td>
      <td>${attemptsCell(c)}</td>
      <td>${sonarCell(c)}</td>
    </tr>`).join('');
  return `<label class="filter">Show <select id="verdict-filter"><option value="ALL">All statuses</option>${verdicts.map(v => `<option value="${esc(v)}">${esc(STATUS[v]?.label ?? v)}</option>`).join('')}</select></label>
  <p id="showing" aria-live="polite">Showing ${model.cases.length} of ${model.cases.length}</p>
  <div class="scroll"><table id="experiments">
    <thead><tr><th scope="col">Case</th><th scope="col">Scenario</th><th scope="col">Verdict</th><th scope="col" class="num">Invoices before</th><th scope="col" class="num">Invoices after</th><th scope="col">Attempts</th><th scope="col">SonarQube</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="7">No cases yet. Start one with <code>npm run investigate -- --run ID</code>.</td></tr>'}</tbody>
  </table></div>`;
}

function shift(model: ReportModel): string {
  const t = model.timeline;
  const rows: Array<[string, string]> = [
    ['First recorded event', utc(t.firstEventAt)],
    ['Last recorded event', utc(t.lastEventAt)],
    ['Elapsed', minutes(t.elapsedMinutes)],
    ['Workflow steps finished', esc(t.workflowSteps)],
    ['Scheduled waits', `${esc(t.waits)} (${minutes(t.waitMinutes)})`],
    ['Resume events', esc(t.resumes)],
    ['Controller takeovers', esc(t.ownerReclaims)],
    ['Failures logged', esc(t.failures)],
    ['Completed steps repeated after a restart', esc(model.repeatedCount)]
  ];
  if (model.shift) {
    const s = model.shift;
    rows.unshift(
      ['Planned shift', `${utc(s.createdAt)} to ${utc(s.endsAt)} (${esc(s.hours)} h, a slot every ${esc(s.slotMinutes)} min)`],
      ['Revision', short(s.revision, 12)],
      ['Slots', `${esc(s.slots.total)}: ${esc(s.slots.succeeded)} succeeded, ${esc(s.slots.failed)} failed · ${Object.entries(s.slots.byKind).map(([k, n]) => `${esc(n)} ${esc(k)}`).join(', ') || 'none'}`],
      ['Models', `Omega agents ${esc(s.agentModel)} · Tirion ${esc(s.tirionModel)}`]
    );
  }
  const m = model.measures;
  rows.push(['Rechecks with new seeds', `${esc(m.rechecks)}: ${esc(m.rechecksHeld)} held, ${esc(m.rechecksRegressed)} regressed`]);
  return `${model.shift ? '' : '<p>No scheduled shift in this run.</p>'}<dl class="ledger-list">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
}

function receipt(model: ReportModel, c: ReportCase): string {
  const controls = (c.controls ?? []).map(k => `<tr><th scope="row">${esc(k.id)} control</th><td>${badge(k.original)}</td><td>${badge(k.candidate)}</td></tr>`).join('');
  const comparison = c.invoices
    ? `<div class="scroll"><table class="compare">
        <caption class="sr">Original and candidate worker on the same frozen input</caption>
        <thead><tr><th scope="col"><span class="sr">Check</span></th><th scope="col">Original</th><th scope="col">Candidate</th></tr></thead>
        <tbody><tr class="total"><th scope="row">Invoices for this order</th><td class="big">${esc(c.invoices.original)}</td><td class="big">${esc(c.invoices.candidate)}</td></tr>${controls}</tbody>
      </table></div>`
    : `<p class="unknown">${c.attempts > 0 ? 'The verifier ran no behaviour checks on this attempt.' : 'No repair was requested for this case.'}</p>`;
  const analysed = c.analysis.status === 'passed' || c.analysis.status === 'failed';
  let analysis = `${analysisBadge(c.analysis)}${c.analysis.note ? ` <span class="note">${esc(c.analysis.note)}</span>` : ''}`;
  if (analysed) analysis = `${analysisBadge(c.analysis)} ${externalLink(c.analysis.url, 'SonarQube Cloud analysis')}${c.analysis.analyzedRevision ? ` of ${short(c.analysis.analyzedRevision)}` : ''}`;
  else if (c.verdict === 'BLOCKED') analysis = 'Not analysed: the candidate was blocked before analysis.';
  const steps = [
    ['Investigator', c.notes.investigator, evidenceLink(c, 'case.json', 'frozen case')],
    ['Experiment', `${c.experimentStatus ?? 'Unknown'} on the original worker`, evidenceLink(c, 'experiment.json', 'ledger and deliveries')],
    ['Repairer', c.notes.repairer, evidenceLink(c, `repair-task-a${c.attempts || 1}.md`, 'task given to Tirion')],
    ['Tirion', c.attempts ? `${c.repairStatus ?? 'Unknown'} (Tirion ${c.tirionStatus ?? 'unknown'}), attempt ${c.attempts}` : null, evidenceLink(c, `candidate-a${c.attempts || 1}.diff`, 'diff')],
    ['Verifier', c.notes.verifier, evidenceLink(c, `verification-a${c.attempts || 1}.json`, 'verification')]
  ].filter(([, textValue], i) => i < 2 || c.attempts > 0 || textValue);
  if (c.attempts > 0) {
    let link = '';
    if (c.pullRequest) link = externalLink(c.pullRequest.url, `PR #${c.pullRequest.number}`);
    else if (c.analysis.url) link = externalLink(c.analysis.url, 'analysis');
    steps.push(['SonarQube Cloud', analysisText(c), link]);
  }
  const rechecks = c.rechecks.length
    ? `<p class="rechecks"><strong>Rechecks with new seeds:</strong> ${c.rechecks.map(r => `seed ${esc(r.seed)} ${badge(r.status)}`).join(' · ')}</p>`
    : '';
  const attempts = attemptList(c);
  const command = `npm run replay -- --run ${model.runId} --case ${c.caseId}`;
  return `<article class="receipt" id="case-${esc(c.caseId)}" aria-labelledby="title-${esc(c.caseId)}">
    <header class="receipt-head">
      <p class="case-id"><code>${esc(c.caseId)}</code></p>
      <h3 id="title-${esc(c.caseId)}">${unknown(c.title)}</h3>
      ${badge(c.verdict)}
    </header>
    <p class="sub">Scenario ${unknown(c.scenario)} · seed ${unknown(c.seed)} · original revision ${short(c.originalRevision)}${c.candidateRevision ? ` · candidate ${short(c.candidateRevision)}` : ''}</p>
    ${comparison}
    ${attempts}
    <ol class="steps">${steps.map(([who, what, link], i) => `<li><span class="step-n">${String(i + 1).padStart(2, '0')}</span><div><strong>${esc(who)}</strong><details><summary>${what ? esc(String(what).slice(0, 96)) + (String(what).length > 96 ? '…' : '') : 'Unknown'}</summary><p>${unknown(what)}</p></details></div><span class="step-link">${link}</span></li>`).join('')}</ol>
    ${rechecks}
    <dl class="facts">
      <div><dt>Analysis</dt><dd>${analysis}</dd></div>
      <div><dt>Tirion session</dt><dd>${c.tirionSessionId ? `<code>${esc(c.tirionSessionId)}</code>` : '<span class="unknown">Unknown</span>'}</dd></div>
      <div><dt>Diff hash</dt><dd>${c.diffSha256 ? `<code class="hash">${esc(c.diffSha256)}</code>` : '<span class="unknown">Unknown</span>'}</dd></div>
      ${c.reasons.length ? `<div><dt>Reasons</dt><dd><ul>${c.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul></dd></div>` : ''}
      <div class="next-action"><dt>Next action</dt><dd>${unknown(c.nextAction)}</dd></div>
    </dl>
    <div class="replay"><code tabindex="0" id="cmd-${esc(c.caseId)}">${esc(command)}</code><button type="button" data-copy="cmd-${esc(c.caseId)}">Copy</button></div>
    <p class="evidence">Evidence: ${c.evidence.map(f => evidenceLink(c, f)).join(' · ') || '<span class="unknown">none exported</span>'}</p>
  </article>`;
}

function trace(model: ReportModel): string {
  const restart = model.repeatedAfterRestart.length
    ? `<p class="bad-text">Completed steps ran again after a restart: ${model.repeatedAfterRestart.map(r => `${esc(r.batchId)} (${r.nodeIds.map(esc).join(', ')})`).join('; ')}.</p>`
    : model.timeline.resumes > 0 ? '<p>No completed step ran again after a restart.</p>' : '<p>No restart happened in this run.</p>';
  const items = model.trace.filter(e => !['slot.started', 'batch.started', 'batch.finished'].includes(e.kind) || e.kind === 'batch.finished');
  const label = (e: TraceEvent) => {
    if (e.kind === 'owner.reclaimed') return 'Controller stopped earlier; this one took over';
    if (e.kind.endsWith('.resumed')) return 'Resumed';
    return e.kind.replace('.', ' ').replace(/_/g, ' ');
  };
  const rows = items.map(e => `<li class="${e.kind.endsWith('.resumed') || e.kind === 'owner.reclaimed' ? 'resumed' : e.kind.endsWith('failed') ? 'failed' : ''}">
      ${utc(e.ts)} <span class="ev">${esc(label(e))}</span>${e.batchId ? ` <code>${esc(e.batchId)}</code>` : ''}${e.caseId ? ` <code>${esc(e.caseId)}</code>` : ''}${e.status ? ` · ${esc(e.status)}` : ''}${e.pid !== null ? ` <span class="pid">pid ${esc(e.pid)}</span>` : ''}${e.note ? `<span class="note">${esc(e.note)}</span>` : ''}
    </li>`).join('');
  return `${restart}${rows ? `<details${items.length <= 40 ? ' open' : ''}><summary>${items.length} recorded events</summary><ol class="trace">${rows}</ol></details>` : ''}`;
}

const CSS = `
:root{--paper:#FAF8F2;--ink:#172321;--ok:#146044;--bad:#97381F;--wait:#40526A;--rule:#d9d4c7;--soft:#efeadf}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:var(--ink);text-underline-offset:3px}
a:focus-visible,button:focus-visible,select:focus-visible,code[tabindex]:focus-visible,summary:focus-visible{outline:3px solid var(--wait);outline-offset:2px}
code{font:14px/1.4 ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere}
.wrap{max-width:1040px;margin:0 auto;padding:24px 20px 48px}
.masthead{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px 20px;border-bottom:2px solid var(--ink);padding-bottom:10px}
.brand{font-weight:800;letter-spacing:.18em}
.tag{letter-spacing:.14em;color:var(--wait)}
.masthead nav{margin-left:auto;display:flex;gap:16px}
.runline{margin:6px 0 0;color:var(--wait);font-size:14px;width:100%}
.headline{font-size:32px;line-height:1.2;margin:28px 0 8px;font-weight:700}
.lede{max-width:760px;margin:0 0 16px}
.counts{list-style:none;padding:0;margin:16px 0;display:flex;flex-wrap:wrap;gap:10px}
.counts a{display:inline-block;padding:6px 12px;border:1px solid var(--rule);border-radius:999px;text-decoration:none;background:#fff}
.counts .n{font-weight:800;margin-right:4px}
h2{font-size:14px;letter-spacing:.16em;text-transform:uppercase;margin:36px 0 10px;border-bottom:1px dotted var(--ink);padding-bottom:4px}
h3{font-size:22px;line-height:1.25;margin:2px 0 8px}
.badge{display:inline-block;white-space:nowrap;font-size:14px;font-weight:600;padding:1px 8px;border-radius:4px;border:1px solid currentColor}
.ok{color:var(--ok)}.bad{color:var(--bad)}.wait{color:var(--wait)}.none{color:var(--ink)}
.bad-text{color:var(--bad);font-weight:600}
.unknown,.missing{color:var(--wait);font-style:italic}
.needs{list-style:none;padding:0;margin:0}
.needs li{display:grid;grid-template-columns:1fr auto;gap:2px 12px;padding:10px 0;border-bottom:1px solid var(--rule)}
.needs .next{grid-column:1/-1;color:var(--wait);font-size:14px;overflow-wrap:anywhere}
.case-title{font-weight:600}
.scroll{overflow-x:auto}
table{width:100%;border-collapse:collapse}
th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--rule);vertical-align:top}
thead th{font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:var(--wait)}
.num{text-align:right}
.filter{display:inline-block;margin-right:12px}
select,button{font:inherit;padding:4px 8px;border:1px solid var(--ink);background:#fff;color:var(--ink);border-radius:4px}
.ledger-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:0 28px;margin:0}
.ledger-list div{display:flex;justify-content:space-between;gap:16px;border-bottom:1px dotted var(--rule);padding:6px 0}
.ledger-list dt{color:var(--wait)}.ledger-list dd{margin:0;text-align:right}
.numbers{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px 0;margin:16px 0 8px;padding:8px 0;border:1px solid var(--rule);border-radius:6px;background:#fff;box-shadow:0 1px 0 var(--rule)}
.numbers div{display:flex;flex-direction:column;gap:2px;padding:8px 18px}
.numbers dd{order:-1;margin:0;font-size:28px;line-height:1.15;font-weight:800}
.numbers dt{font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:var(--wait)}
.attempts-head{font-size:14px;letter-spacing:.06em;text-transform:uppercase;color:var(--wait);margin:14px 0 2px}
.attempts{list-style:none;padding:0;margin:0 0 14px;max-width:760px}
.attempts>li{padding:8px 0;border-bottom:1px solid var(--soft);font-size:14px;overflow-wrap:anywhere}
.attempts ul{margin:4px 0 0;padding-left:20px;color:var(--wait)}
.slots{list-style:none;padding:0;margin:8px 0;font-size:14px}
.slots li{display:grid;grid-template-columns:3.5em 7em 11em 9em minmax(0,1fr);gap:2px 12px;align-items:baseline;padding:4px 0;border-bottom:1px solid var(--soft)}
.slots .n{color:var(--wait);overflow-wrap:anywhere}
.receipt{background:#fff;border:1px solid var(--rule);border-radius:6px;padding:20px 22px;margin:20px 0;box-shadow:0 1px 0 var(--rule)}
.receipt-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 14px}
.receipt-head h3{flex:1 1 320px}
.case-id{margin:0;width:100%;color:var(--wait)}
.sub{color:var(--wait);font-size:14px;margin:0 0 12px}
.compare{max-width:560px;margin:8px 0 14px}
.compare td{text-align:center}
.compare .total th,.compare .total td{border-bottom:2px dotted var(--ink)}
.big{font-size:28px;font-weight:800}
.steps{list-style:none;padding:0;margin:10px 0}
.steps li{display:grid;grid-template-columns:34px 1fr auto;gap:10px;padding:8px 0;border-bottom:1px solid var(--soft);align-items:start}
.step-n{font:700 14px ui-monospace,Consolas,monospace;color:var(--wait);padding-top:2px}
.steps details summary{cursor:pointer;color:var(--ink)}
.steps details p{margin:6px 0 0;white-space:pre-wrap}
.step-link{font-size:14px}
.facts{margin:10px 0;display:grid;gap:6px}
.facts div{display:grid;grid-template-columns:150px 1fr;gap:12px}
.facts dt{color:var(--wait)}.facts dd{margin:0}
.facts ul{margin:0;padding-left:18px}
.next-action dd{font-weight:700}
.note{display:block;color:var(--wait);font-size:14px;overflow-wrap:anywhere}
.hash{font-size:12px}
.replay{display:flex;gap:8px;align-items:center;background:var(--soft);padding:8px 10px;border-radius:4px;margin:12px 0}
.replay code{flex:1}
.evidence{font-size:14px;color:var(--wait)}
.trace{list-style:none;padding:0 0 0 14px;border-left:2px solid var(--rule);margin:8px 0}
.trace li{padding:4px 0 4px 10px;font-size:14px}
.trace .resumed{border-left:4px solid var(--ok);margin-left:-17px;padding-left:23px;font-weight:600}
.trace .failed{color:var(--bad)}
.ev{font-weight:600}
.pid{color:var(--wait)}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
footer{margin-top:40px;border-top:2px solid var(--ink);padding-top:10px;font-size:14px}
@media (min-width:900px){.night{display:grid;grid-template-columns:1fr 1fr;gap:28px}.night h2,.night .slot-block{grid-column:1/-1}}
@media (max-width:720px){.headline{font-size:26px}.facts div{grid-template-columns:1fr}.steps li{grid-template-columns:30px 1fr}.step-link{grid-column:2}.masthead nav{margin-left:0}.numbers{grid-template-columns:repeat(2,minmax(0,1fr))}.numbers div{padding:8px 14px}.slots li{display:flex;flex-wrap:wrap;gap:2px 10px}}
@media print{.replay button,#verdict-filter{display:none}}
`;

const SCRIPT = `
(function(){
  var select=document.getElementById('verdict-filter');
  var rows=[].slice.call(document.querySelectorAll('#experiments tbody tr[data-verdict]'));
  var showing=document.getElementById('showing');
  function apply(v){var n=0;rows.forEach(function(r){var on=v==='ALL'||r.getAttribute('data-verdict')===v;r.hidden=!on;if(on)n++;});if(showing)showing.textContent='Showing '+n+' of '+rows.length;}
  if(select){select.addEventListener('change',function(){apply(select.value);});}
  [].forEach.call(document.querySelectorAll('[data-filter]'),function(a){a.addEventListener('click',function(){if(select){var v=a.getAttribute('data-filter');var has=[].some.call(select.options,function(o){return o.value===v;});select.value=has?v:'ALL';apply(select.value);}});});
  [].forEach.call(document.querySelectorAll('button[data-copy]'),function(b){b.addEventListener('click',function(){var el=document.getElementById(b.getAttribute('data-copy'));var t=el?el.textContent:'';function sel(){var r=document.createRange();r.selectNodeContents(el);var s=window.getSelection();s.removeAllRanges();s.addRange(r);el.focus();b.textContent='Selected';}if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(function(){b.textContent='Copied';},sel);}else{sel();}});});
})();
`;

export function renderReport(model: ReportModel): string {
  const runLog = model.timeline.events > 0 ? '<a href="events.jsonl">Run log</a>' : '';
  const headline = model.headline;
  const split = headline.indexOf('. ', headline.startsWith('Good morning. One order had a twin.') ? 'Good morning. One order had a twin'.length : 'Good morning'.length);
  const first = split > 0 ? headline.slice(0, split + 1) : headline;
  const rest = split > 0 ? headline.slice(split + 2) : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Déjà Queue · ${esc(model.runId)}</title>
<style>${CSS}</style>
</head>
<body>
<div class="wrap">
<header class="masthead">
  <span class="brand">DÉJÀ QUEUE</span><span class="tag">NIGHT SHIFT</span>
  <nav aria-label="Report"><a href="#all">All experiments</a><a href="#recovery">Recovery</a>${runLog}</nav>
  <p class="runline">Run <code>${esc(model.runId)}</code> · ${model.shift ? `shift ${esc(model.shift.status)}` : 'Manual run'} · Generated ${utc(model.generatedAt)}</p>
</header>
<main>
<section aria-labelledby="h-handover">
  <h1 id="h-handover" class="headline">${esc(first)}</h1>
  ${rest ? `<p class="lede">${esc(rest)}</p>` : ''}
  ${counts(model)}
  ${numbers(model)}
</section>
<section aria-labelledby="h-needs"><h2 id="h-needs">Needs you</h2>${needsYou(model)}</section>
<section id="all" aria-labelledby="h-all"><h2 id="h-all">All experiments</h2>${allExperiments(model)}</section>
<section class="night" aria-labelledby="h-shift"><h2 id="h-shift">The shift</h2><div>${shift(model)}</div><div id="recovery"><h3>Recovery</h3>${trace(model)}</div>${model.shift?.slotList.length ? `<div class="slot-block">${slotList(model.shift.slotList)}</div>` : ''}</section>
<section aria-labelledby="h-receipts"><h2 id="h-receipts">Incident receipts</h2>${model.cases.map(c => receipt(model, c)).join('') || '<p>No receipts yet.</p>'}</section>
${model.problems.length ? `<section aria-labelledby="h-problems"><h2 id="h-problems">Problems reading the run</h2><ul>${model.problems.map(p => `<li>${esc(p)}</li>`).join('')}</ul></section>` : ''}
</main>
<footer><p>Human approval is required before any merge. This report was generated from saved run files.</p></footer>
</div>
<script>${SCRIPT}</script>
</body>
</html>
`;
}
