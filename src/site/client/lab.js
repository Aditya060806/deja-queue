/** Browser script for the experiment lab. */

const form = document.querySelector('[data-lab]');
const results = document.querySelector('[data-lab-results]');
const candidateDetails = document.getElementById('lab-candidate-details');
const commandBox = document.querySelector('[data-lab-command]');
const seedInput = document.getElementById('lab-seed');
const seedHint = document.getElementById('lab-seed-hint');

const experimentBtn = form.querySelector('[data-lab-action="experiment"]');
const repairBtn = form.querySelector('[data-lab-action="repair"]');
const verifyBtn = form.querySelector('[data-lab-action="verify"]');
const againBtn = form.querySelector('[data-lab-again]');
const resetBtn = form.querySelector('[data-lab-reset]');
const downloadBtn = form.querySelector('[data-lab-download]');

const runButtons = form.querySelectorAll('button[data-lab-action]');

let candidates = [];
let lastResult = null;
let lastRequest = null;

/** Helper to create an element with attributes and content. */
function h(tag, attrs = {}, text) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('data-')) el.setAttribute(k, v);
    else el[k] = v;
  }
  if (text !== undefined) {
    if (Array.isArray(text)) {
      text.forEach(child => el.appendChild(child instanceof Node ? child : document.createTextNode(String(child))));
    } else {
      el.textContent = String(text);
    }
  }
  return el;
}

/** Helper to draw a table from rows. */
function table(headers, rows, attrs = {}) {
  const wrap = h('div', { className: 'table-wrap' });
  const t = h('table', attrs);
  const thead = h('thead');
  const trh = h('tr');
  headers.forEach(text => trh.appendChild(h('th', {}, text)));
  thead.appendChild(trh);
  t.appendChild(thead);
  const tbody = h('tbody');
  rows.forEach(row => {
    const tr = h('tr');
    row.forEach(val => {
      const td = h('td');
      if (val instanceof Node) td.appendChild(val);
      else td.textContent = String(val ?? '');
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  t.appendChild(tbody);
  wrap.appendChild(t);
  return wrap;
}

/** Renders a badge. */
function drawBadge(status) {
  const s = String(status || '').toUpperCase();
  const tones = { PASS: 'ok', FAIL: 'bad', SUCCEEDED: 'ok', FAILED: 'bad', INCONCLUSIVE: 'wait', VERIFIED: 'ok', REJECTED: 'bad' };
  const tone = tones[s] || 'wait';
  return h('span', { className: `badge ${tone}` }, status);
}

/** Renders candidate provenance in the details section. */
function renderCandidateDetails(c) {
  candidateDetails.textContent = '';
  candidateDetails.appendChild(h('h3', {}, 'Candidate provenance'));
  const meta = h('div', { className: 'meta' });
  meta.appendChild(drawBadge(c.outcome));
  meta.appendChild(drawBadge(c.verdict));
  candidateDetails.appendChild(meta);

  const dl = h('dl', { className: 'lab-meta' });
  const fields = [
    ['Run', c.runId], ['Case', c.caseId], ['Attempt', c.attempt],
    ['Base', c.baseRevision.slice(0, 8)], ['Candidate', c.candidateRevision.slice(0, 8)],
    ['Tirion', c.tirionSessionId], ['SHA-256', c.diffSha256], ['Blob', c.worker.blob]
  ];
  fields.forEach(([label, val]) => {
    if (val) {
      dl.appendChild(h('dt', {}, label));
      const dd = h('dd');
      dd.appendChild(h('code', {}, String(val)));
      dl.appendChild(dd);
    }
  });
  candidateDetails.appendChild(dl);

  const links = h('div', { className: 'lab-candidate-links' });
  const a = (href, text) => {
    const el = h('a', { href }, text);
    links.appendChild(el);
    links.appendChild(document.createTextNode(' '));
  };
  a(`../incidents/${c.runId}/${c.caseId}/`, 'Incident receipt');
  a(`../workflows/${c.runId}/${c.caseId}/`, 'Workflow');
  if (c.pullRequest) a(c.pullRequest.url, `Pull request #${c.pullRequest.number}`);
  if (c.analysis?.url) {
    const sq = h('a', { href: c.analysis.url }, 'SonarQube Cloud ');
    sq.appendChild(drawBadge(c.analysis.status));
    links.appendChild(sq);
  }
  candidateDetails.appendChild(links);

  const review = h('div', { className: 'lab-review' });
  const p = h('p');
  p.appendChild(h('strong', {}, 'Review note: '));
  p.appendChild(document.createTextNode(c.review));
  review.appendChild(p);
  candidateDetails.appendChild(review);

  const pre = h('pre', { className: 'diff', tabIndex: 0 });
  const code = h('code');
  c.diff.split('\n').forEach((line) => {
    let kind = 'ctx';
    if (line.startsWith('+')) kind = 'add';
    else if (line.startsWith('-')) kind = 'del';
    else if (line.startsWith('@@')) kind = 'hunk';
    else if (line.startsWith('diff ') || line.startsWith('index ') || line.startsWith('--- ') || line.startsWith('+++ ')) kind = 'meta';
    code.appendChild(h('span', { className: `line ${kind}` }, line + '\n'));
  });
  pre.appendChild(code);
  candidateDetails.appendChild(pre);
}

/** Updates the command box. */
function updateCommand() {
  const action = lastRequest?.action || 'experiment';
  const scenario = form.scenario.value;
  const seed = form.seed.value;
  const candidate = form.candidate.value;
  let command = `npm run lab -- --action ${action} --scenario ${scenario} --seed ${seed}`;
  if (action !== 'experiment') command += ` --candidate ${candidate}`;
  if (action === 'verify') command = `npm run lab -- --action verify --seed ${seed} --candidate ${candidate}`;

  commandBox.textContent = '';
  const cmdDiv = h('div', { className: 'cmd' });
  cmdDiv.appendChild(h('code', {}, command));
  const copyBtn = h('button', { type: 'button', className: 'btn btn-ghost', 'data-copy': command }, 'Copy');
  copyBtn.addEventListener('click', () => {
    navigator.clipboard.writeText(command).then(() => {
      const old = copyBtn.textContent;
      copyBtn.textContent = 'Copied';
      setTimeout(() => copyBtn.textContent = old, 2000);
    });
  });
  cmdDiv.appendChild(copyBtn);
  commandBox.appendChild(cmdDiv);
}

/** Syncs state to the URL. */
function syncState() {
  const url = new URL(location.href);
  url.searchParams.set('scenario', form.scenario.value);
  url.searchParams.set('seed', form.seed.value);
  url.searchParams.set('candidate', form.candidate.value);
  history.replaceState(null, '', url.href);
  updateCommand();
  const c = candidates.find(x => x.id === form.candidate.value);
  if (c) renderCandidateDetails(c);
}

/** Renders a single run. */
function renderRun(run) {
  const section = h('section', { 'data-lab-run': run.key });
  section.appendChild(h('h4', {}, `Run: ${run.key} (${run.worker} worker)`));
  
  section.appendChild(h('p', { className: 'muted' }, `Scenario ${run.scenario}, seed ${run.seed}, duration ${run.durationMs}ms`));

  section.appendChild(h('h5', {}, 'Deliveries'));
  section.appendChild(table(['Delivery', 'Op', 'Amt', 'Att', 'Fault', 'Outcome', 'Invoices', 'Trig'], run.observation.deliveries.map((d) => [
    h('code', {}, d.deliveryId), h('code', {}, d.operationId), d.amount, d.attempt, h('code', {}, d.fault), h('code', {}, d.outcome), d.invoiceCountAfter, d.triggerConfirmed ? '✓' : '✗'
  ]), { 'data-lab-deliveries': '' }));

  section.appendChild(h('h5', {}, 'Receiver requests'));
  section.appendChild(table(['Seq', 'Time', 'Key', 'Op', 'Amt', 'Status'], run.observation.requests.map((r) => [
    r.seq, r.receivedAt.split('T')[1].slice(0, 8), h('code', {}, r.idempotencyKey || 'none'), h('code', {}, r.operationId), r.amount, r.status
  ]), { 'data-lab-requests': '' }));

  section.appendChild(h('h5', {}, 'Ledger invoices'));
  section.appendChild(table(['Id', 'Op', 'Amt', 'Time'], run.observation.invoices.map((i) => [
    h('code', {}, i.id), h('code', {}, i.operationId), i.amount, i.createdAt.split('T')[1].slice(0, 8)
  ]), { 'data-lab-ledger': '' }));

  const v = h('div', { className: 'callout' });
  const p = h('p', {}, 'Verdict: ');
  p.appendChild(drawBadge(run.observation.verdict));
  v.appendChild(p);
  if (run.observation.reasons.length) {
    const ul = h('ul');
    run.observation.reasons.forEach((r) => ul.appendChild(h('li', {}, r)));
    v.appendChild(ul);
  }
  section.appendChild(v);
  return section;
}

/** Renders the full result. */
function renderResult(res) {
  results.textContent = '';
  const root = h('div', { 'data-lab-result': '', 'data-execution-id': res.executionId, 'data-action': res.action });
  
  const head = h('div', { className: 'page-head' });
  head.appendChild(h('h2', {}, `Result: ${res.action}`));
  const meta = h('p', { className: 'muted' });
  meta.textContent = `${res.action} run on ${res.scenario} with seed ${res.seed}. Execution ${res.executionId} at ${res.startedAt}, duration ${res.durationMs}ms. Node ${res.engine.node} on ${res.engine.platform}, ${res.engine.childProcesses} child processes. This is a fresh run on the server.`;
  head.appendChild(meta);
  root.appendChild(head);

  const sum = res.summary;
  const sumDiv = h('div', { className: 'lab-summary section' });
  sumDiv.appendChild(h('h3', {}, 'Summary'));
  
  if (sum.kind === 'experiment') {
    const p = h('p');
    p.textContent = `Invoices: `;
    p.appendChild(h('span', { 'data-lab-invoices': 'original' }, String(sum.invoices)));
    p.appendChild(document.createTextNode(` (expected ${sum.expectedInvoices}). Verdict: `));
    const v = drawBadge(sum.verdict);
    v.setAttribute('data-lab-verdict', 'original');
    p.appendChild(v);
    sumDiv.appendChild(p);
  } else if (sum.kind === 'repair') {
    sumDiv.appendChild(table(['Worker', 'Invoices', 'Verdict'], [
      ['Original', h('span', { 'data-lab-invoices': 'original' }, String(sum.original.invoices)), h('span', { 'data-lab-verdict': 'original' }, [drawBadge(sum.original.verdict)])],
      ['Candidate', h('span', { 'data-lab-invoices': 'candidate' }, String(sum.candidate.invoices)), h('span', { 'data-lab-verdict': 'candidate' }, [drawBadge(sum.candidate.verdict)])]
    ]));
    sumDiv.appendChild(h('p', {}, sum.fixed ? '✓ The repair is fixed.' : '✗ The repair is not fixed.'));
  } else if (sum.kind === 'verify') {
    const p = h('p');
    p.textContent = 'Verification verdict: ';
    const v = drawBadge(sum.verdict);
    v.setAttribute('data-lab-verdict', 'verification');
    p.appendChild(v);
    sumDiv.appendChild(p);
    
    sumDiv.appendChild(h('h4', {}, 'Controls'));
    const controlRows = sum.controls.map((c) => {
      const tr = h('tr', { 'data-lab-control': c.id });
      [c.id, c.original, c.candidate, c.candidateReasons.join(', ')].forEach((val, i) => {
        const td = h('td');
        if (i === 1 || i === 2) td.appendChild(drawBadge(val));
        else td.textContent = val;
        tr.appendChild(td);
      });
      return tr;
    });
    const ct = h('table');
    const cth = h('thead');
    const ctrh = h('tr');
    ['Scenario', 'Original', 'Candidate', 'Reasons'].forEach(t => ctrh.appendChild(h('th', {}, t)));
    cth.appendChild(ctrh);
    ct.appendChild(cth);
    const ctb = h('tbody');
    controlRows.forEach(row => ctb.appendChild(row));
    ct.appendChild(ctb);
    const wrap = h('div', { className: 'table-wrap' });
    wrap.appendChild(ct);
    sumDiv.appendChild(wrap);

    if (sum.matchesRecord !== null) {
      sumDiv.appendChild(h('p', { 'data-lab-record': '' }, sum.matchesRecord ? '✓ Matches the recorded verification.' : '✗ Does not match the recorded verification.'));
    }
  }
  root.appendChild(sumDiv);

  const runsDiv = h('div', { className: 'lab-runs-list section' });
  runsDiv.appendChild(h('h3', {}, 'Individual runs'));
  res.runs.forEach((run) => {
    if (res.action === 'verify' && run.key.startsWith('control:')) {
      const det = h('details');
      const s = h('summary', {}, `Control: ${run.key}`);
      det.appendChild(s);
      det.appendChild(renderRun(run));
      runsDiv.appendChild(det);
    } else {
      runsDiv.appendChild(renderRun(run));
    }
  });
  root.appendChild(runsDiv);

  results.appendChild(root);
  lastResult = res;
  downloadBtn.disabled = false;
  againBtn.disabled = false;
}

/** Executes a run. */
async function run(action) {
  const seed = parseInt(seedInput.value, 10);
  if (isNaN(seed) || seed < 1 || seed > 999) {
    seedInput.setAttribute('aria-describedby', 'lab-seed-hint');
    seedHint.classList.add('bad');
    return;
  }
  seedHint.classList.remove('bad');

  const scenario = form.scenario.value;
  const candidate = form.candidate.value;
  const body = { action, scenario, seed };
  if (action !== 'experiment') body.candidate = candidate;
  if (action === 'verify') delete body.scenario;

  lastRequest = body;
  updateCommand();

  results.textContent = '';
  const loading = h('div', { className: 'empty' });
  loading.setAttribute('aria-busy', 'true');
  loading.appendChild(h('p', {}, `Running ${action}${body.scenario ? ' ' + body.scenario : ''}...`));
  results.appendChild(loading);

  runButtons.forEach(b => b.disabled = true);
  againBtn.disabled = true;

  try {
    const res = await fetch(new URL('execute', new URL(form.dataset.api, document.baseURI)), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const err = await res.json();
      throw { message: err.error?.message || 'Server error', code: err.error?.code || res.status, status: res.status, retryAfter: res.headers.get('Retry-After') };
    }
    renderResult(await res.json());
  } catch (e) {
    results.textContent = '';
    const errDiv = h('div', { className: 'callout bad', 'data-lab-error': '' });
    errDiv.appendChild(h('p', {}, e.message || 'The server could not be reached.'));
    if (e.code) errDiv.appendChild(h('p', { className: 'muted' }, `Error code: ${e.code}`));
    if (e.status === 429 || e.status >= 500) {
      const retryBtn = h('button', { type: 'button', className: 'btn' }, 'Try again');
      retryBtn.addEventListener('click', () => run(action));
      errDiv.appendChild(retryBtn);
    }
    results.appendChild(errDiv);
  } finally {
    runButtons.forEach(b => b.disabled = false);
  }
}

// Init
(async () => {
  const api = new URL(form.dataset.api, document.baseURI);
  try {
    const res = await fetch(new URL('candidates', api));
    if (!res.ok) throw new Error();
    const data = await res.json();
    candidates = data.candidates;

    const params = new URLSearchParams(location.search);
    if (params.has('scenario')) form.scenario.value = params.get('scenario');
    if (params.has('seed')) form.seed.value = params.get('seed');
    if (params.has('candidate')) form.candidate.value = params.get('candidate');

    syncState();
  } catch (e) {
    results.textContent = '';
    const err = h('div', { className: 'empty' });
    const p = h('p', {}, 'The site has no lab server. ');
    p.appendChild(h('a', { href: form.dataset.fallback }, 'Use the Vercel-hosted lab instead.'));
    err.appendChild(p);
    results.appendChild(err);
    runButtons.forEach(b => b.disabled = true);
  }
})();

form.addEventListener('change', syncState);
experimentBtn.addEventListener('click', () => run('experiment'));
repairBtn.addEventListener('click', () => run('repair'));
verifyBtn.addEventListener('click', () => run('verify'));
againBtn.addEventListener('click', () => run(lastRequest.action));

resetBtn.addEventListener('click', () => {
  form.scenario.value = 'T03';
  form.seed.value = '1';
  const t03 = candidates.find(c => c.outcome === 'verified' && c.scenario === 'T03');
  if (t03) form.candidate.value = t03.id;
  
  results.textContent = '';
  results.appendChild(h('div', { className: 'empty' }, [h('p', {}, 'No run has happened yet.')]));
  lastResult = null;
  lastRequest = null;
  downloadBtn.disabled = true;
  againBtn.disabled = true;
  syncState();
});

downloadBtn.addEventListener('click', () => {
  if (!lastResult) return;
  const blob = new Blob([JSON.stringify(lastResult, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: `deja-queue-lab-${lastResult.executionId}.json` });
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
});
