import test from 'node:test';
import assert from 'node:assert';
import { buildSiteData, SiteData, SiteCase, SiteRun } from '../src/site/data.js';
import { WORKFLOW_NODES } from '../src/site/parts.js';
import { renderWorkflowsIndex, renderWorkflow, defaultWorkflowCase } from '../src/site/pages/workflows.js';
import { renderRecovery } from '../src/site/pages/recovery.js';
import { badge, esc } from '../src/site/html.js';
import fs from 'node:fs';
import path from 'node:path';

// Supervisor-written acceptance tests for the workflow explorer and the recovery explorer. Every
// time, pid and status comes from the run log of a real batch.

const AT = '2026-12-21T12:00:00.000Z';
let cached: SiteData | null = null;
function data(): SiteData {
  cached ??= buildSiteData(process.cwd(), { generatedAt: AT, revision: 'e'.repeat(40) });
  return cached;
}
function kase(runId: string, caseId: string): SiteCase {
  const k = data().cases.find(c => c.runId === runId && c.caseId === caseId);
  assert.ok(k, `${runId} ${caseId}`);
  return k;
}
function panelOf(html: string, key: string): string {
  const start = html.indexOf(`id="panel-${key}"`);
  assert.ok(start > 0, `a panel for ${key}`);
  const end = html.indexOf('role="tabpanel"', start + 10);
  return html.slice(start, end === -1 ? undefined : end);
}
function metrics(html: string): Record<string, string> {
  return Object.fromEntries([...html.matchAll(/data-metric="([a-zA-Z]+)">([^<]*)</g)].map(m => [m[1], m[2]]));
}

test('the workflow explorer opens on a recorded batch with a rejected attempt, and lists every other one', () => {
  const k = defaultWorkflowCase(data());
  assert.ok(k);
  const expected = data().cases.find(c => c.rejectedAttempts > 0 && c.verdict === 'READY_FOR_REVIEW' && c.batchId);
  assert.strictEqual(`${k.runId}/${k.caseId}`, `${expected?.runId}/${expected?.caseId}`);
  const html = renderWorkflowsIndex(data());
  assert.match(html, /<h1[^>]*>Workflow explorer<\/h1>/);
  assert.match(html, /aria-current="page">Workflows</);
  assert.ok(html.includes(`data-case="${k.runId}/${k.caseId}"`), 'the explorer shows the default case');
  for (const c of data().cases.filter(x => x.batchId)) assert.ok(html.includes(`href="${c.runId}/${c.caseId}/"`), `lists ${c.runId}/${c.caseId}`);
});

test('each of the nine nodes is a tab with a recorded status, and its panel holds the step\'s facts', () => {
  const k = kase('drill-t03-20261221', 'T03-s1');
  const html = renderWorkflow(data(), k);
  assert.match(html, /href="\.\.\/\.\.\/\.\.\/assets\/site\.css"/, 'a workflow page lives three folders deep');
  assert.match(html, /<div class="explorer" data-tabs data-tabs-hash/);
  const tabs = [...html.matchAll(/<button type="button" class="node ([a-z]+)" role="tab" id="tab-([a-z]+)" data-key="node-([a-z]+)" aria-controls="panel-([a-z]+)"/g)];
  assert.deepStrictEqual(tabs.map(t => t[2]), WORKFLOW_NODES.map(n => n.key));
  assert.ok(tabs.every(t => t[1] === 'ok'), 'every node of this batch finished');
  assert.ok(panelOf(html, 'tirion').includes('sess_2e66be3b25b0c744'), 'Tirion\'s session');
  assert.ok(panelOf(html, 'tirion').includes('href="../../../runs/drill-t03-20261221/cases/T03-s1/repair-a1.json"'));
  const verifier = panelOf(html, 'verifier');
  assert.match(verifier, /37008[\s\S]*37132/, 'verify started under the old controller, then the new one');
  assert.match(verifier, /7 of 7/, 'controls passed on the candidate');
  assert.ok(panelOf(html, 'sonarqube').includes('href="https://github.com/Aditya060806/deja-queue/pull/15"'));
  assert.ok(panelOf(html, 'freeze').includes(k.caseSha256 ?? 'missing'));
  assert.ok(panelOf(html, 'investigator').includes('T03'));
  assert.ok(panelOf(html, 'receipt').includes('Ready for review'));
  assert.match(html, /class="callout info"[\s\S]*?37132[\s\S]*?verify/, 'the restart is called out');
});

test('a revised batch shows its retry branch, and a batch that never reached a node says so', () => {
  const t04 = renderWorkflow(data(), kase('night-20261219', 'T04-s1'));
  assert.match(t04, /class="callout[^"]*"[\s\S]*?rejected[\s\S]*?revis/i);
  assert.ok(panelOf(t04, 'tirion').includes('<code>repair_retry</code>'));
  assert.ok(panelOf(t04, 'verifier').includes('<code>verify_retry</code>'));
  const t05 = renderWorkflow(data(), kase('night-20261219', 'T05-s1'));
  const tirionTab = /<button type="button" class="node ([a-z]+)" role="tab" id="tab-tirion"[^>]*>[\s\S]*?<\/button>/.exec(t05);
  assert.strictEqual(tirionTab?.[1], 'none');
  assert.match(tirionTab?.[0] ?? '', /not reached/);
});

test('the recovery explorer walks every resumed batch from the last saved step to the receipt', () => {
  const html = renderRecovery(data());
  assert.match(html, /<h1[^>]*>Recovery explorer<\/h1>/);
  assert.match(html, /aria-current="page">Recovery</);
  const resumed = data().runs.filter(r => r.batches.some(b => b.resumes.length > 0));
  assert.deepStrictEqual([...html.matchAll(/<section class="section drill" id="([^"]+)"/g)].map(m => m[1]), resumed.map(r => r.id));
  assert.deepStrictEqual(metrics(html), { drills: String(resumed.length), repeatedSteps: '0', tirionRepeated: '0' });
  const start = html.indexOf('id="drill-t03-20261221"');
  const drill = html.slice(start, html.indexOf('<section class="section drill"', start + 10) === -1 ? undefined : html.indexOf('<section class="section drill"', start + 10));
  for (const text of ['repair', '37008', 'verify', '37132', 'previous controller pid 37008 had stopped', 'next verify']) assert.ok(drill.includes(text), `the drill shows ${text}`);
  assert.ok(drill.includes('events.jsonl#L19'), 'the lock takeover links its line of the log');
  assert.ok(drill.includes('events.jsonl#L21'), 'so does the resume');
  assert.ok(drill.includes('href="../incidents/drill-t03-20261221/T03-s1/"'));
  assert.ok(drill.includes('href="../runs/drill-t03-20261221/report.html"'));
  assert.ok(html.includes('npm run investigate -- --run plug --scenarios T06 --rehearsal'));
  assert.ok(html.includes('npm run resume -- --run plug'));
});
function drillSection(html: string, runId: string): string {
  const start = html.indexOf(`<section class="section drill" id="${runId}"`);
  assert.ok(start >= 0, `a section for ${runId}`);
  const next = html.indexOf('<section class="section', start + 10);
  return html.slice(start, next === -1 ? undefined : next);
}
test('every drill shows its own takeover, resume and receipt, each linked to its own line of the log', () => {
  const html = renderRecovery(data());
  const resumed = data().runs.filter(r => r.batches.some(b => b.resumes.length > 0));
  assert.ok(resumed.length >= 3, 'the three published drills');
  const takeovers = new Map<string, string>();
  for (const run of resumed) {
    const lines = fs.readFileSync(path.join(process.cwd(), 'runs', run.id, 'events.jsonl'), 'utf8').split('\n');
    const find = (kind: string) => {
      const i = lines.findIndex(l => l.includes(`"kind":"${kind}"`));
      assert.ok(i >= 0, `${run.id} logs ${kind}`);
      return { line: i + 1, event: JSON.parse(lines[i]) };
    };
    const takeover = find('owner.reclaimed');
    const resume = find('batch.resumed');
    const receipt = find('batch.finished');
    takeovers.set(run.id, takeover.event.note);
    const s = drillSection(html, run.id);
    assert.ok(s.includes(esc(takeover.event.note)), `${run.id}: ${takeover.event.note}`);
    assert.ok(s.includes(`events.jsonl#L${takeover.line}"`), `${run.id}: the takeover links line ${takeover.line}`);
    assert.ok(s.includes(`pid ${resume.event.pid}`), `${run.id}: resumed by pid ${resume.event.pid}`);
    assert.ok(s.includes(esc(resume.event.note)), `${run.id}: ${resume.event.note}`);
    assert.ok(s.includes(`events.jsonl#L${resume.line}"`), `${run.id}: the resume links line ${resume.line}`);
    assert.ok(s.includes(receipt.event.status) || s.includes(badge(receipt.event.status)), `${run.id}: the receipt said ${receipt.event.status}`);
  }
  for (const run of resumed) {
    for (const [other, note] of takeovers) {
      if (other !== run.id) assert.ok(!drillSection(html, run.id).includes(note), `${run.id} does not show ${other}'s takeover`);
    }
  }
});
test('a drill reads every fact from its own events, with no fallback to another drill\'s values', () => {
  const d = data();
  const run = d.runs.find(r => r.id === 'drill-t03-20261221');
  assert.ok(run);
  const variant = (change: (r: SiteRun) => SiteRun): SiteData => ({ ...d, runs: d.runs.map(r => r !== run ? r : change(r)) });
  const moved = variant(r => ({ ...r, batches: r.batches.map(b => ({ ...b, resumes: b.resumes.map(x => ({ ...x, line: 77, note: 'next somewhere' })) })) }));
  const s = drillSection(renderRecovery(moved), run.id);
  assert.ok(s.includes('events.jsonl#L77"'), 'the resume links the line its own event was read from');
  assert.ok(s.includes('next somewhere'), 'the resume gives its own note');
  const silent = variant(r => ({ ...r, batches: r.batches.map(b => ({ ...b, resumes: b.resumes.map(x => ({ ...x, note: null })) })) }));
  assert.ok(!drillSection(renderRecovery(silent), run.id).includes('next verify'), 'a resume without a note is not given one');
  const notDrill = drillSection(renderRecovery(variant(r => ({ ...r, kind: 'shift' }))), run.id);
  assert.ok(!notDrill.includes('the drill killed'), 'only a drill is said to have been killed');
  assert.match(notDrill, /stopped during <code>verify<\/code>\.<\/li>/, 'the sentence still ends cleanly');
  const t04 = drillSection(renderRecovery(d), 'drill-t04-20261219');
  assert.match(t04, /<li class="lamp"><time[^>]*>[^<]*<\/time> Receipt written:/, 'a receipt awaiting analysis is not marked as a failure');
  assert.match(drillSection(renderRecovery(d), run.id), /<li class="ok"><time[^>]*>[^<]*<\/time> Receipt written:/);
});
test('the revision callout names the rejected attempt and only the retry steps the batch ran', () => {
  const k = kase('night-20261219', 'T04-s1');
  const callout = (html: string) => {
    const start = html.indexOf('<div class="callout info"><p>The verifier rejected');
    assert.ok(start >= 0, 'a revision callout');
    return html.slice(start, html.indexOf('</div>', start));
  };
  const rejected = k.history.filter(h => h.verdict === 'BLOCKED').map(h => h.attempt);
  assert.deepStrictEqual(rejected, [1]);
  const recorded = callout(renderWorkflow(data(), k));
  assert.match(recorded, /attempt 1\b/);
  for (const step of ['repair_retry', 'verify_retry', 'analyze_retry']) assert.ok(recorded.includes(`<code>${step}</code>`), `names ${step}`);
  const d = data();
  const run = d.runs.find(r => r.id === k.runId);
  const batch = run?.batches.find(b => b.batchId === k.batchId);
  assert.ok(run && batch);
  const trimmed: SiteData = { ...d, runs: d.runs.map(r => r !== run ? r : { ...r, batches: r.batches.map(b => b !== batch ? b : { ...b, steps: b.steps.filter(s => s.nodeId !== 'analyze_retry') }) }) };
  const partial = callout(renderWorkflow(trimmed, k));
  assert.ok(partial.includes('<code>repair_retry</code>'));
  assert.ok(!partial.includes('analyze_retry'), 'a step the batch never ran is not named');
});
