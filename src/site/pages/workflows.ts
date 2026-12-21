import { SiteData, SiteCase, SiteRun, StepRecord, BatchRecord } from '../data.js';
import { page, esc, formatUtc, shortSha, githubBlob, badge } from '../html.js';
import { WORKFLOW_NODES, type WorkflowNode } from '../parts.js';

export function defaultWorkflowCase(data: SiteData): SiteCase | null {
  return data.cases.find(c => (c.rejectedAttempts ?? 0) > 0 && c.verdict === 'READY_FOR_REVIEW' && c.batchId)
    || data.cases.find(c => c.runId === data.featured?.runId && c.caseId === data.featured?.caseId && c.batchId)
    || data.cases.find(c => c.batchId)
    || null;
}

// The case's own run and its investigation batch. Batch ids repeat across runs, so the run comes first.
function findBatchForCase(data: SiteData, kase: SiteCase): { run: SiteRun; batch: BatchRecord } | null {
  const run = data.runs.find(r => r.id === kase.runId);
  const batch = run?.batches.find(b => b.batchId === kase.batchId);
  return run && batch ? { run, batch } : null;
}

function nodeToneAndStatus(steps: StepRecord[]): { tone: string; status: string } {
  if (steps.length === 0) return { tone: 'none', status: 'not reached' };
  if (steps.some(s => s.failedAt)) return { tone: 'bad', status: 'failed' };
  if (steps.some(s => !s.finishedAt)) return { tone: 'wait', status: 'stopped' };
  return { tone: 'ok', status: 'done' };
}

function renderStepsTable(steps: StepRecord[]): string {
  if (steps.length === 0) return '<p class="muted">This batch did not reach this step.</p>';
  let rows = '';
  for (const s of steps) {
    const startsStr = s.starts.map(st => `${formatUtc(st.at, true)} by pid ${st.pid ?? 'unknown'}`).join('<br>');
    const finishedStr = s.finishedAt ? formatUtc(s.finishedAt, true) : '';
    const failedStr = s.failedAt ? formatUtc(s.failedAt, true) : '';
    rows += `<tr><td><code>${esc(s.nodeId)}</code></td><td>${startsStr}</td><td>${finishedStr}</td><td>${failedStr}</td></tr>`;
  }
  return `<div class="table-wrap"><table><thead><tr><th>Step</th><th>Started</th><th>Finished</th><th>Failed</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderSchedulerRecord(run: any, batch: BatchRecord, root: string): string {
  let slotHtml = '';
  if (run.kind === 'shift' && run.model?.shift?.slotList) {
    const slotIndex = run.model.shift.slotList.findIndex((s: any) => s.batchId === batch.batchId);
    if (slotIndex !== -1) {
      const slot = run.model.shift.slotList[slotIndex];
      slotHtml = `, slot ${slotIndex + 1} of ${run.model.shift.slotList.length}, started ${formatUtc(slot.startedAt, true)}`;
    }
  }
  const kindLabels: Record<string, string> = { shift: 'Shift', live: 'Live batch', drill: 'Drill', record: 'Record' };
  const kindLabel = kindLabels[run.kind] ?? run.kind;
  return `<dt>Run</dt><dd>${esc(kindLabel)} <a href="${root}runs/${esc(run.id)}/"><code>${esc(run.id)}</code></a>${slotHtml}.</dd>`;
}

function renderInvestigatorRecord(kase: SiteCase, root: string, runId: string): string {
  return `<dt>Chose</dt><dd><code>${esc(kase.scenario)}</code></dd><dt>Why</dt><dd>${esc(kase.notes.investigator ?? 'Unknown')}</dd>`;
}

function renderReproduceRecord(kase: SiteCase, root: string, runId: string): string {
  const orig = kase.regression?.original ?? kase.original;
  const n = orig?.deliveries.length ?? 0;
  const m = orig?.invoices.length ?? 0;
  let html = `<dt>Result</dt><dd>${esc(kase.experimentStatus ?? 'Unknown')}</dd><dt>Ledger</dt><dd>${n} deliveries, ${m} invoices for one order</dd>`;
  if (orig?.reasons && orig.reasons.length > 0) {
    html += `<dt>Failing check</dt><dd>${orig.reasons.map(r => esc(r)).join(', ')}</dd>`;
  }
  return html;
}

function renderFreezeRecord(kase: SiteCase, root: string, runId: string): string {
  const def = kase.definition as any;
  const deliveries = def?.deliveries ?? [];
  const delivStr = deliveries.length > 0
    ? deliveries.map((d: any) => `<code>${esc(d.deliveryId ?? d.id)}</code> (${esc(d.fault)})`).join(', ')
    : 'None';
  return `<dt>SHA-256</dt><dd><code>${esc(kase.caseSha256 ?? 'Unknown')}</code></dd><dt>Deliveries</dt><dd>${delivStr}</dd>`;
}

function renderRepairerRecord(kase: SiteCase): string {
  return `<dt>Brief</dt><dd>${esc(kase.notes.repairer ?? 'Unknown')}</dd>`;
}

function renderTirionRecord(kase: SiteCase): string {
  if (!kase.history || kase.history.length === 0) return '<dt>Attempt 1</dt><dd>Unknown</dd>';
  let html = '';
  for (const h of kase.history) {
    html += `<dt>Attempt ${h.attempt}</dt><dd>${esc(h.repairStatus)}, session <code>${esc(h.tirionSessionId ?? 'unknown')}</code>, candidate <code>${shortSha(h.candidateRevision)}</code></dd>`;
  }
  return html;
}

function renderVerifierRecord(run: any, kase: SiteCase): string {
  const reg = kase.regression;
  const origCount = reg?.original?.invoices.length ?? kase.original?.invoices.length ?? 0;
  const candCount = reg?.candidate?.invoices.length ?? 0;
  const controls = kase.controls ?? [];
  const passedControls = controls.filter(c => c.candidate === 'PASS').length;
  let html = `<dt>Invoices</dt><dd>${origCount} on the original, ${candCount} on the candidate</dd>`;
  const totalControls = controls.length;
  html += `<dt>Controls</dt><dd>${passedControls} of ${totalControls} pass on the candidate</dd>`;
  if (kase.history && kase.history.length > 0) {
    for (const h of kase.history) {
      html += `<dt>Attempt ${h.attempt}</dt><dd>${badge(h.verdict)}</dd>`;
    }
  }
  return html;
}

function renderSonarqubeRecord(kase: SiteCase): string {
  let html = '';
  if (kase.pullRequest) {
    html += `<dt>Pull request</dt><dd><a href="${esc(kase.pullRequest.url)}">#${kase.pullRequest.number}</a></dd>`;
  }
  const status = kase.analysis?.status ?? 'missing';
  const gate = (kase.analysis as any)?.gate;
  html += `<dt>Analysis</dt><dd>${esc(status)}${gate ? ', gate ' + esc(gate) : ''}</dd>`;
  if (kase.analysis?.analyzedRevision) {
    html += `<dt>Revision</dt><dd><code>${shortSha(kase.analysis.analyzedRevision)}</code></dd>`;
  }
  return html;
}

function renderReceiptRecord(kase: SiteCase): string {
  return `<dt>Verdict</dt><dd>${badge(kase.verdict)}</dd><dt>Next action</dt><dd>${esc(kase.nextAction ?? 'Unknown')}</dd><dt>Verifier agent</dt><dd>${esc(kase.notes.verifier ?? 'Unknown')}</dd>`;
}

function evidenceFilesForNode(key: string, run: any, kase: SiteCase, root: string): string[] {
  const files: string[] = [];
  const F = `${root}runs/${run.id}/cases/${kase.caseId}/`;
  const hasFile = (f: string) => run.files.includes(`cases/${kase.caseId}/${f}`) || run.files.includes(f);

  switch (key) {
    case 'scheduler':
      if (run.files.includes(`runs/${run.id}/`) || run.files.some((f: string) => f.includes('events.jsonl'))) files.push(`${root}runs/${run.id}/`);
      files.push(githubBlob(`runs/${run.id}/events.jsonl`));
      break;
    case 'investigator':
      if (hasFile('agent-notes.json')) files.push(`<a href="${F}agent-notes.json">agent-notes.json</a>`);
      break;
    case 'reproduce':
      if (hasFile('experiment.json')) files.push(`<a href="${F}experiment.json">experiment.json</a>`);
      break;
    case 'freeze':
      if (hasFile('case.json')) files.push(`<a href="${F}case.json">case.json</a>`);
      break;
    case 'repairer':
      if (run.files.some((f: string) => f.includes('repair-task-a1.md'))) {
        files.push(`<a href="${githubBlob(`runs/${run.id}/repair-task-a1.md`)}">repair-task-a1.md</a>`);
      }
      break;
    case 'tirion':
      for (let n = 1; n <= Math.max(1, kase.attempts); n++) {
        if (hasFile(`repair-a${n}.json`)) {
          files.push(`<a href="${F}repair-a${n}.json">repair-a${n}.json</a>`);
        }
        if (run.files.some((f: string) => f.includes(`candidate-a${n}.diff`))) {
          files.push(`<a href="${githubBlob(`runs/${run.id}/cases/${kase.caseId}/candidate-a${n}.diff`)}">candidate-a${n}.diff</a>`);
        }
      }
      break;
    case 'verifier':
      for (let n = 1; n <= Math.max(1, kase.attempts); n++) {
        if (hasFile(`verification-a${n}.json`)) {
          files.push(`<a href="${F}verification-a${n}.json">verification-a${n}.json</a>`);
        }
      }
      break;
    case 'sonarqube':
      for (let n = 1; n <= Math.max(1, kase.attempts); n++) {
        if (hasFile(`analysis-a${n}.json`)) files.push(`<a href="${F}analysis-a${n}.json">analysis-a${n}.json</a>`);
        if (hasFile(`publish-a${n}.json`)) files.push(`<a href="${F}publish-a${n}.json">publish-a${n}.json</a>`);
      }
      break;
    case 'receipt':
      if (hasFile('receipt.json')) files.push(`<a href="${F}receipt.json">receipt.json</a>`);
      files.push(`<a href="${root}incidents/${run.id}/${kase.caseId}/">Incidents incident folder</a>`);
      if (run.hasReport) files.push(`<a href="${root}runs/${run.id}/report.html">Morning report</a>`);
      break;
  }
  return files;
}

export function explorer(data: SiteData, kase: SiteCase, depth: number): string {
  const found = findBatchForCase(data, kase);
  const run = found?.run;
  const batch = found?.batch;
  const root = '../'.repeat(depth);

  const batchId = batch?.batchId ?? kase.batchId ?? 'unknown';
  const pids = batch ? [...new Set(batch.steps.flatMap(s => s.starts.map(st => st.pid).filter((p): p is number => p !== null)))].join(' then ') : 'unknown';
  const startedAt = batch?.startedAt ? formatUtc(batch.startedAt, true) : 'Unknown';
  const finishedAt = batch?.finishedAt ? formatUtc(batch.finishedAt, true) : 'Unknown';

  let html = `<section class="section" data-case="${esc(kase.runId)}/${esc(kase.caseId)}">`;
  html += `<h2>${esc(kase.caseId)} in ${esc(kase.runId)}</h2><p>${badge(kase.verdict)} ${esc(kase.title ?? '')}</p>`;
  html += `<dl class="meta"><dt>Batch</dt><dd><code>${esc(batchId)}</code></dd><dt>Started</dt><dd>${startedAt}</dd><dt>Finished</dt><dd>${finishedAt}</dd><dt>Controllers</dt><dd>pid ${esc(pids)}</dd></dl>`;

  if (kase.rejectedAttempts > 0) {
    const rejectedAttempts = kase.history.filter(h => h.verdict === 'BLOCKED').map(h => h.attempt);
    const retrySteps = batch?.steps.filter(s => s.nodeId.endsWith('_retry')).map(s => s.nodeId) ?? [];
    const stepsJoined = [...new Set(retrySteps)].map(nid => `<code>${esc(nid)}</code>`).join(', ');
    const stepsClause = stepsJoined ? ` (steps ${stepsJoined})` : '';
    const revised = retrySteps.includes('repair_retry') ? `, and Tirion revised it from the verifier's reasons${stepsClause}` : stepsClause;
    html += `<div class="callout info"><p>The verifier rejected attempt ${rejectedAttempts.join(' and ')}${revised}.</p></div>`;
  }
  if (batch && batch.resumes) {
    for (const resume of batch.resumes) {
      const interruptedNode = batch.steps.find(s => s.starts.some(st => st.at < resume.at) && (!s.finishedAt || s.finishedAt > resume.at) && (!s.failedAt || s.failedAt > resume.at));
      const nodeId = interruptedNode ? interruptedNode.nodeId : 'unknown step';
      const noteClean = resume.note ? resume.note.replace(/^next\s+/i, '') : 'resumed';
      const n = batch.repeatedSteps.length;
      html += `<div class="callout info"><p>The controller was stopped during <code>${esc(nodeId)}</code>. A new controller, pid ${resume.pid}, took over and resumed at <code>${esc(noteClean)}</code>. ${n} finished steps ran again.</p></div>`;
    }
  }
  if (batch && batch.steps.some(s => s.nodeId === 'explanation_unavailable' && s.starts.length > 0)) {
    html += `<div class="callout info"><p>The explanation agent could not answer, so the batch recorded that and kept its verdict.</p></div>`;
  }

  html += `<div class="explorer" data-tabs data-tabs-hash><ol class="flow" role="tablist" aria-label="The steps of this batch">`;
  for (let i = 0; i < WORKFLOW_NODES.length; i++) {
    const node = WORKFLOW_NODES[i];
    const nodeSteps = batch ? batch.steps.filter(s => node.steps.includes(s.nodeId)) : [];
    const { tone, status } = nodeToneAndStatus(nodeSteps);
    const selected = i === 0 ? 'true' : 'false';
    html += `<button type="button" class="node ${tone}" role="tab" id="tab-${node.key}" data-key="node-${node.key}" aria-controls="panel-${node.key}" aria-selected="${selected}">${esc(node.label)}<small>${esc(status)}</small></button>`;
  }
  html += `</ol>`;

  for (let i = 0; i < WORKFLOW_NODES.length; i++) {
    const node = WORKFLOW_NODES[i];
    const nodeSteps = batch ? batch.steps.filter(s => node.steps.includes(s.nodeId)) : [];
    html += `<div class="panel node-detail" role="tabpanel" id="panel-${node.key}" aria-labelledby="tab-${node.key}">`;
    html += `<h3>${esc(node.label)}</h3><p>${esc(node.role)}</p>`;
    html += `<h4>Recorded</h4><dl class="tools">`;

    if (node.key === 'scheduler' && run && batch) html += renderSchedulerRecord(run, batch, root);
    else if (node.key === 'investigator') html += renderInvestigatorRecord(kase, root, kase.runId);
    else if (node.key === 'reproduce') html += renderReproduceRecord(kase, root, kase.runId);
    else if (node.key === 'freeze') html += renderFreezeRecord(kase, root, kase.runId);
    else if (node.key === 'repairer') html += renderRepairerRecord(kase);
    else if (node.key === 'tirion') html += renderTirionRecord(kase);
    else if (node.key === 'verifier') html += renderVerifierRecord(run, kase);
    else if (node.key === 'sonarqube') html += renderSonarqubeRecord(kase);
    else if (node.key === 'receipt') html += renderReceiptRecord(kase);

    html += `</dl>`;

    html += `<h4>Omega steps</h4>`;
    html += renderStepsTable(nodeSteps);

    if (batch) {
      html += `<p class="muted">${batch.checkpoints} checkpoints were written in this batch.</p>`;
    }

    html += `<h4>Evidence</h4><ul>`;
    const evFiles = evidenceFilesForNode(node.key, run, kase, root);
    for (const ef of evFiles) {
      html += `<li>${ef}</li>`;
    }
    html += `</ul></div>`;
  }

  html += `</div></section>`;
  return html;
}

export function renderWorkflowsIndex(data: SiteData): string {
  const defaultCase = defaultWorkflowCase(data);
  let explorerHtml = defaultCase ? explorer(data, defaultCase, 1) : `<div class="empty"><p>No batch has been published yet.</p></div>`;

  let runsHtml = '';
  const runsWithCases = data.runs.filter(r => r.cases.some(c => c.batchId));
  for (const run of runsWithCases) {
    runsHtml += `<h3><a href="../runs/${esc(run.id)}/"><code>${esc(run.id)}</code></a></h3><ul>`;
    for (const c of run.cases.filter(x => x.batchId)) {
      runsHtml += `<li><a href="${esc(run.id)}/${esc(c.caseId)}/"><code>${esc(c.caseId)}</code></a> ${badge(c.verdict)} ${esc(c.title ?? '')}</li>`;
    }
    runsHtml += `</ul>`;
  }

  const body = `<div class="page-head"><h1>Workflow explorer</h1><p class="lede">Each batch is one Omega workflow. Select a step to see who did it, what it recorded, when it ran and under which controller.</p></div>${explorerHtml}<section class="section"><h2>Every recorded batch</h2>${runsHtml}</section>`;

  return page({ title: 'Workflow explorer', description: 'The steps of a recorded batch, from the scheduler to the receipt, with their inputs, outputs and times.', depth: 1, section: 'workflows', body, data });
}

export function renderWorkflow(data: SiteData, kase: SiteCase): string {
  const body = `<div class="page-head"><p class="muted"><a href="../../">Workflow explorer</a> / <code>${esc(kase.runId)}</code> / <code>${esc(kase.caseId)}</code></p><h1>Workflow of ${esc(kase.caseId)}</h1><p class="lede">${esc(kase.title ?? '')}, in run ${esc(kase.runId)}.</p></div>${explorer(data, kase, 3)}`;

  return page({ title: `Workflow of ${kase.caseId} in ${kase.runId}`, description: `Workflow of ${kase.caseId} in run ${kase.runId}`, depth: 3, section: 'workflows', body, data });
}
