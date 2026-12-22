/** Browser script for the experiment lab. */

const form = document.querySelector('[data-lab]');
const results = document.querySelector('[data-lab-results]');
const candidateDetails = document.getElementById('lab-candidate-details');
const commandBox = document.querySelector('[data-lab-command]');
const seedInput = document.getElementById('lab-seed');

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
  const tones = { PASS: 'ok', PASSED: 'ok', FAIL: 'bad', SUCCEEDED: 'ok', FAILED: 'bad', INCONCLUSIVE: 'wait', VERIFIED: 'ok', REJECTED: 'bad', READY_FOR_REVIEW: 'ok', BLOCKED: 'bad', AWAITING_ANALYSIS: 'wait', HELD: 'ok', REGRESSED: 'bad', NO_FAILURE_OBSERVED: 'none' };
  const tone = tones[s] || 'wait';
  return h('span', { className: `badge ${tone}` }, status);
}

/** Renders candidate provenance in the details section. */
function renderCandidateDetails(c) {
  candidateDetails.textContent = '';
  candidateDetails.appendChild(h('h2', {}, 'Selected candidate'));
  const meta = h('p', { className: 'meta' });
  meta.appendChild(document.createTextNode(c.outcome === 'verified' ? 'Verified by the crew ' : 'Rejected by the verifier '));
  meta.appendChild(drawBadge(c.verdict));
  candidateDetails.appendChild(meta);

  const dl = h('dl', { className: 'lab-meta' });
  const fields = [
    ['Run', c.runId], ['Case', c.caseId], ['Attempt', c.attempt],
    ['Original revision', c.baseRevision.slice(0, 8)], ['Candidate revision', c.candidateRevision.slice(0, 8)],
    ['Tirion session', c.tirionSessionId], ['Patch SHA-256', c.diffSha256], ['Worker blob', c.worker.blob]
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
    // The file header lines come first: "--- a/..." and "+++ b/..." are not removed or added lines.
    let kind = 'ctx';
    if (/^(diff |index |--- |\+\+\+ )/.test(line)) kind = 'meta';
    else if (line.startsWith('@@')) kind = 'hunk';
    else if (line.startsWith('+')) kind = 'add';
    else if (line.startsWith('-')) kind = 'del';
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
    }).catch(() => {
      // No clipboard access: select the command so that the visitor can copy it.
      const range = document.createRange();
      range.selectNodeContents(cmdDiv.querySelector('code'));
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      copyBtn.textContent = 'Press Ctrl+C';
      setTimeout(() => { copyBtn.textContent = 'Copy'; }, 3000);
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
    const comparison = h('div', { className: 'lab-visual-comparison' });
    for (const [label, result] of [['Original worker', sum.original], ['Repair candidate', sum.candidate]]) {
      const side = h('div', { className: `lab-visual-side ${result.verdict === 'PASS' ? 'ok' : result.verdict === 'FAIL' ? 'bad' : 'wait'}` });
      side.appendChild(h('span', { className: 'lab-visual-label' }, label));
      side.appendChild(h('strong', { className: 'lab-visual-number' }, String(result.invoices)));
      const marks = h('div', { className: 'invoice-stack', 'aria-hidden': 'true' });
      for (let index = 0; index < Math.min(result.invoices, 12); index++) marks.appendChild(h('span'));
      side.appendChild(marks);
      side.appendChild(h('span', { className: 'muted' }, result.invoices === 1 ? 'invoice in fresh ledger' : 'invoices in fresh ledger'));
      comparison.appendChild(side);
    }
    sumDiv.appendChild(comparison);
    sumDiv.appendChild(table(['Worker', 'Invoices', 'Verdict'], [
      ['Original', h('span', { 'data-lab-invoices': 'original' }, String(sum.original.invoices)), h('span', { 'data-lab-verdict': 'original' }, [drawBadge(sum.original.verdict)])],
      ['Candidate', h('span', { 'data-lab-invoices': 'candidate' }, String(sum.candidate.invoices)), h('span', { 'data-lab-verdict': 'candidate' }, [drawBadge(sum.candidate.verdict)])]
    ]));
    const invoiceLabel = sum.original.invoices === 1 ? 'invoice' : 'invoices';
    const candidateInvoiceLabel = sum.candidate.invoices === 1 ? 'invoice' : 'invoices';
    sumDiv.appendChild(h('p', {}, sum.fixed 
      ? `Fixed: the candidate leaves ${sum.candidate.invoices} ${candidateInvoiceLabel} where the original left ${sum.original.invoices} ${invoiceLabel}.` 
      : `Not fixed: the candidate leaves ${sum.candidate.invoices} ${candidateInvoiceLabel} where the original left ${sum.original.invoices} ${invoiceLabel}.`));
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

/** A seed is a whole number from 1 to 999, written as digits only ("12abc" and "1.5" are refused). */
function validSeed(value) {
  const seed = Number(value);
  return /^\d+$/.test(String(value).trim()) && Number.isInteger(seed) && seed >= 1 && seed <= 999;
}

/** Shows or clears the seed's error next to the field, and says whether the seed is valid. */
function checkSeed() {
  const ok = validSeed(seedInput.value);
  document.getElementById('lab-seed-error').textContent = ok ? '' : 'Use a whole number from 1 to 999.';
  seedInput.setAttribute('aria-describedby', ok ? 'lab-seed-hint' : 'lab-seed-hint lab-seed-error');
  return ok;
}

/** The request body for an action, from the form as it is now. */
function requestFor(action) {
  const body = { action, scenario: form.scenario.value, seed: Number(seedInput.value) };
  if (action !== 'experiment') body.candidate = form.candidate.value;
  if (action === 'verify') delete body.scenario;
  return body;
}

/** Runs an action with the form's current choices. */
function run(action) {
  if (!checkSeed()) return Promise.resolve();
  return send(requestFor(action));
}

/** Sends one request body to the lab and draws the answer. */
async function send(body) {
  lastRequest = body;
  updateCommand();

  results.textContent = '';
  results.setAttribute('aria-busy', 'true');
  const loading = h('div', { className: 'empty' });
  loading.appendChild(h('p', {}, `Running ${body.action}${body.scenario ? ' ' + body.scenario : ''}...`));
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
      let message;
      try {
        const err = await res.json();
        message = err.error?.message || `The lab answered with HTTP ${res.status}.`;
        if (res.status === 429) {
          const retry = res.headers.get('Retry-After');
          message += retry ? ` Try again in ${retry} seconds.` : '';
        }
      } catch {
        message = `The lab answered with HTTP ${res.status}.`;
      }
      throw new Error(message);
    }
    renderResult(await res.json());
  } catch (e) {
    results.textContent = '';
    const errDiv = h('div', { className: 'callout bad', 'data-lab-error': '' });
    // fetch rejects with a TypeError when no answer arrives at all; its wording differs by browser.
    const msg = e instanceof TypeError ? 'The lab could not be reached. Check your connection and try again.' : e.message;
    errDiv.appendChild(h('p', {}, msg));
    results.appendChild(errDiv);
  } finally {
    results.setAttribute('aria-busy', 'false');
    runButtons.forEach(b => b.disabled = false);
  }
}

function showNoServer() {
  results.textContent = '';
  const err = h('div', { className: 'empty' });
  const p = h('p', {}, 'The site has no lab server. ');
  p.appendChild(h('a', { href: form.dataset.fallback }, 'Use the Vercel-hosted lab instead.'));
  err.appendChild(p);
  results.appendChild(err);
  runButtons.forEach(b => b.disabled = true);
}

async function init() {
  const api = new URL(form.dataset.api, document.baseURI);
  const res = await fetch(new URL('candidates', api));
  if (!res.ok) throw new Error();
  const data = await res.json();
  candidates = data.candidates;

  const params = new URLSearchParams(location.search);
  const scenario = params.get('scenario');
  const seed = params.get('seed');
  const candidate = params.get('candidate');

  // form.scenario is a radio group, which has no options list: compare with the radios themselves.
  const radios = [...form.querySelectorAll('input[name="scenario"]')];
  if (scenario && radios.some(r => r.value === scenario)) form.scenario.value = scenario;
  if (seed && validSeed(seed)) form.seed.value = seed;
  if (candidate && [...form.candidate.options].some(o => o.value === candidate)) form.candidate.value = candidate;

  syncState();
}

init().catch(showNoServer);

form.addEventListener('change', syncState);
experimentBtn.addEventListener('click', () => run('experiment'));
repairBtn.addEventListener('click', () => run('repair'));
verifyBtn.addEventListener('click', () => run('verify'));
// Run again sends the last request body exactly as it was sent, even if the form changed since.
againBtn.addEventListener('click', () => (lastRequest ? send({ ...lastRequest }) : null));
seedInput.addEventListener('input', checkSeed);
seedInput.addEventListener('change', checkSeed);

resetBtn.addEventListener('click', () => {
  form.scenario.value = 'T03';
  form.seed.value = '1';
  checkSeed();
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
