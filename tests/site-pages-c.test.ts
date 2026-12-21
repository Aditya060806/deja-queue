import test from 'node:test';
import assert from 'node:assert';
import { buildSiteData, SiteData, SiteCase } from '../src/site/data.js';
import { esc, REPO } from '../src/site/html.js';
import { renderIncidentsIndex, renderIncident, diffLines } from '../src/site/pages/incidents.js';

// Supervisor-written acceptance tests for the incident explorer: every reproduced failure, its
// frozen evidence, Tirion's patches, the independent checks and the SonarQube result, read from
// the case's own files.

const AT = '2026-12-21T12:00:00.000Z';
let cached: SiteData | null = null;
function data(): SiteData {
  cached ??= buildSiteData(process.cwd(), { generatedAt: AT, revision: 'd'.repeat(40) });
  return cached;
}
function kase(runId: string, caseId: string): SiteCase {
  const k = data().cases.find(c => c.runId === runId && c.caseId === caseId);
  assert.ok(k, `${runId} ${caseId}`);
  return k;
}
function metrics(html: string): Record<string, string> {
  return Object.fromEntries([...html.matchAll(/data-metric="([a-zA-Z]+)">([^<]*)</g)].map(m => [m[1], m[2]]));
}

test('the incident list holds every case, with filters by verdict and scenario', () => {
  const html = renderIncidentsIndex(data());
  assert.match(html, /<h1[^>]*>Incidents<\/h1>/);
  assert.match(html, /aria-current="page">Incidents</);
  assert.match(html, /<div class="filters" data-filter="incident-list"/);
  for (const key of ['search', 'verdict', 'scenario']) assert.match(html, new RegExp(`data-filter-key="${key}"`));
  const body = /<tbody id="incident-list">([\s\S]*?)<\/tbody>/.exec(html)?.[1] ?? '';
  const rows = [...body.matchAll(/<tr data-row data-verdict="([A-Z_]+)" data-scenario="(T\d\d)" data-search="([^"]*)"/g)];
  assert.strictEqual(rows.length, data().cases.length);
  assert.deepStrictEqual(rows.map(r => r[1]), data().cases.map(c => c.verdict));
  for (const c of data().cases) assert.ok(body.includes(`href="${c.runId}/${c.caseId}/"`), `links ${c.runId}/${c.caseId}`);
  assert.ok(body.includes('href="https://github.com/Aditya060806/deja-queue/pull/15"'), 'links the pull request');
  assert.match(html, new RegExp(`Showing ${data().cases.length} of ${data().cases.length}`));
  const verdicts = /<select[^>]*data-filter-key="verdict"[^>]*>([\s\S]*?)<\/select>/.exec(html)?.[1] ?? '';
  for (const v of ['READY_FOR_REVIEW', 'BLOCKED', 'NO_FAILURE_OBSERVED']) assert.ok(verdicts.includes(`value="${v}"`), `can filter ${v}`);
});

test('the incident list offers only the verdicts present, as plain labels, in a table that scrolls by itself', () => {
  const html = renderIncidentsIndex(data());
  const verdicts = /<select[^>]*data-filter-key="verdict"[^>]*>([\s\S]*?)<\/select>/.exec(html)?.[1] ?? '';
  const options = [...verdicts.matchAll(/<option value="([A-Z_]*)">([^<]*)<\/option>/g)].map(m => [m[1], m[2]]);
  const present = new Set(data().cases.map(c => c.verdict));
  assert.deepStrictEqual(options[0], ['', 'All verdicts']);
  assert.deepStrictEqual(options.slice(1).map(o => o[0]).sort(), [...present].sort());
  assert.ok(options.slice(1).every(o => !o[1].includes('<') && o[1].length > 3), 'labels are text');
  assert.ok(options.some(o => o[0] === 'READY_FOR_REVIEW' && o[1] === 'Ready for review'));
  assert.match(html, /<div class="table-wrap"><table>[\s\S]*<tbody id="incident-list">/);
  assert.match(html, /<label for="incident-search">Search<\/label>/);
});

test('an incident page links its files where they are, and every table scrolls inside itself', () => {
  for (const k of data().cases) {
    const html = renderIncident(data(), k);
    assert.doesNotMatch(html, /CASE_ID|REPLACE|>undefined<|="undefined"|>null<|="null"/, `${k.runId}/${k.caseId} has no placeholder text`);
    const tables = [...html.matchAll(/<table[\s>]/g)].length;
    const wrapped = [...html.matchAll(/<div class="table-wrap"><table[\s>]/g)].length;
    assert.strictEqual(wrapped, tables, `${k.runId}/${k.caseId}: every table is in a table-wrap`);
    for (const m of html.matchAll(/href="(https:\/\/github\.com\/Aditya060806\/deja-queue\/blob\/main\/[^"]+)"/g)) {
      assert.match(m[1], new RegExp(`/blob/main/runs/${k.runId}/`), `${m[1]} points into the run's folder`);
    }
  }
  const t03 = renderIncident(data(), kase('drill-t03-20261221', 'T03-s1'));
  assert.ok(t03.includes(`${REPO}/blob/main/runs/drill-t03-20261221/cases/T03-s1/case.sha256`));
  assert.ok(t03.includes(`${REPO}/blob/main/runs/drill-t03-20261221/cases/T03-s1/candidate-a1.diff`));
  assert.match(t03, /Quality gate OK on revision/);
  const gateFailed = renderIncident(data(), { ...kase('drill-t03-20261221', 'T03-s1'), analysis: { ...kase('drill-t03-20261221', 'T03-s1').analysis, status: 'failed' } });
  assert.match(gateFailed, /Quality gate failed on revision/, 'a failed gate is never shown as OK');
  const t04 = renderIncident(data(), kase('night-20261219', 'T04-s1'));
  assert.match(t04, /id="tab-attempt-1"[^>]*>Attempt 1<\/button>/);
  const blocked = kase('t03-live-20261219', 'T03-s1');
  const why = /<div class="callout warn"><p>Why:<\/p><ul>([\s\S]*?)<\/ul><\/div>/.exec(renderIncident(data(), blocked))?.[1] ?? '';
  assert.deepStrictEqual([...why.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(m => m[1]), blocked.reasons.map(r => esc(r)), 'the callout gives the receipt\'s reasons');
});

test('a diff becomes one marked line per line, escaped', () => {
  const lines = diffLines('diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n context\n-old <a>\n+new "b"\n');
  assert.deepStrictEqual(lines.map(l => l.kind), ['meta', 'meta', 'meta', 'hunk', 'ctx', 'del', 'add']);
  assert.strictEqual(lines[5].text, '-old <a>');
});

test('a verified incident shows the duplicate, the patch, the checks and the exact-revision analysis', () => {
  const k = kase('drill-t03-20261221', 'T03-s1');
  const html = renderIncident(data(), k);
  assert.match(html, /<h1[^>]*>T03 crash after commit<\/h1>/);
  assert.match(html, /aria-current="page">Incidents</);
  assert.match(html, /href="\.\.\/\.\.\/\.\.\/assets\/site\.css"/, 'an incident page lives three folders deep');
  assert.ok(html.includes('<span class="badge ok"><span aria-hidden="true">✓</span> Ready for review</span>'));
  assert.deepStrictEqual(metrics(html), { originalInvoices: '2', candidateInvoices: '1' });
  for (const id of ['inv_dlv-T03-1-1', 'inv_dlv-T03-2-1', 'dlv-T03-1-1', 'dlv-T03-2-1', 'post_commit', 'crashed_post_commit']) assert.ok(html.includes(id), `shows ${id}`);
  assert.ok(html.includes(k.caseSha256 ?? 'missing'), 'the frozen hash');
  assert.match(html, /<pre class="json"[^>]*>[\s\S]*&quot;fault&quot;: &quot;post_commit&quot;/, 'the frozen definition, escaped');
  assert.match(html, /<pre class="diff" id="diff-a1"[^>]*>[\s\S]*<span class="line add">\+\s+idempotencyKey: job\.operationId<\/span>/);
  assert.match(html, /<button type="button" class="btn btn-ghost" data-wrap-target="diff-a1" aria-pressed="false">Wrap lines<\/button>/);
  assert.ok(html.includes(`data-copy="${esc(k.diffs[0].text)}"`), 'the patch can be copied');
  const controls = /<table class="controls">([\s\S]*?)<\/table>/.exec(html)?.[1] ?? '';
  assert.strictEqual([...controls.matchAll(/<tr data-control="T0\d">/g)].length, 7);
  assert.ok(html.includes('href="https://github.com/Aditya060806/deja-queue/pull/15"'));
  assert.match(html, /99fd044[\s\S]*matches the candidate/i, 'the analysed revision is checked against the candidate');
  assert.ok(html.includes('href="../../../runs/drill-t03-20261221/cases/T03-s1/receipt.json"'));
  assert.ok(html.includes('href="../../../workflows/drill-t03-20261221/T03-s1/"'));
  assert.ok(html.includes('npm run replay -- --run drill-t03-20261221 --case T03-s1'));
  assert.ok(html.includes(esc(k.notes.repairer ?? 'missing').slice(0, 60)), 'the repairer\'s brief');
  assert.ok(html.includes(esc(k.nextAction ?? 'missing')));
});

test('a revised incident shows every attempt, the rejected one first, each with its own patch', () => {
  const k = kase('night-20261219', 'T04-s1');
  const html = renderIncident(data(), k);
  assert.match(html, /data-tabs/);
  assert.match(html, /role="tab"[^>]*id="tab-attempt-1"|id="tab-attempt-1"[^>]*role="tab"/);
  assert.match(html, /role="tab"[^>]*id="tab-attempt-2"|id="tab-attempt-2"[^>]*role="tab"/);
  assert.ok(html.includes('id="diff-a1"') && html.includes('id="diff-a2"'));
  const attempts = /<ol class="attempts">([\s\S]*?)<\/ol>/.exec(html)?.[1] ?? '';
  assert.match(attempts, /Attempt 1[\s\S]*Blocked[\s\S]*Attempt 2[\s\S]*Ready for review/);
  for (const reason of k.history[0].reasons) assert.ok(attempts.includes(esc(reason)), `gives the reason: ${reason}`);
  assert.match(html, /1 rejected/);
});

test('an incident counts its controls and its rejections from the case, never from fixed words', () => {
  const k = kase('night-20261219', 'T04-s1');
  assert.ok(k.controls && k.controls.length > 6, 'the recorded case has its controls');
  const six = renderIncident(data(), { ...k, controls: k.controls.slice(0, 6) });
  assert.match(six, /\b6 control scenarios ran on both workers/);
  assert.doesNotMatch(six, /[Ss]even control/);
  assert.match(renderIncident(data(), k), /1 rejected, then revised/);
  const both = renderIncident(data(), { ...k, rejectedAttempts: 2, history: k.history.map(h => ({ ...h, verdict: 'BLOCKED' })) });
  assert.match(both, /2 rejected/);
  assert.doesNotMatch(both, /then revised/, 'no revision is claimed when every attempt was rejected');
});

test('cases without a repair, or whose repair failed, still read clearly', () => {
  const t05 = renderIncident(data(), kase('night-20261219', 'T05-s1'));
  assert.match(t05, /No failure observed/);
  assert.match(t05, /no repair was requested/i);
  assert.doesNotMatch(t05, /<pre class="diff"/);
  assert.deepStrictEqual(Object.keys(metrics(t05)), ['originalInvoices']);
  const failed = kase('t03-live-20261219', 'T03-s1');
  const html = renderIncident(data(), failed);
  assert.match(html, /Blocked/);
  for (const reason of failed.reasons) assert.ok(html.includes(esc(reason)), `gives the reason: ${reason}`);
  assert.match(html, /no candidate/i);
});
