import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildSiteData, SiteData, SiteRun } from '../src/site/data.js';
import { REPO } from '../src/site/html.js';
import { renderDashboard } from '../src/site/pages/dashboard.js';
import { renderRunsIndex, renderRun } from '../src/site/pages/runs.js';

// Supervisor-written acceptance tests for the command center and the run history. The numbers in
// each campaign panel are the run's own report model; nothing is typed into a template.

const AT = '2026-12-21T12:00:00.000Z';
let cached: SiteData | null = null;
function data(): SiteData {
  cached ??= buildSiteData(process.cwd(), { generatedAt: AT, revision: 'c'.repeat(40) });
  return cached;
}
function run(id: string): SiteRun {
  const r = data().runs.find(x => x.id === id);
  assert.ok(r, id);
  return r;
}
function panel(html: string, id: string): string {
  const start = html.indexOf(`data-switch-panel="${id}"`);
  assert.ok(start > 0, `a panel for ${id}`);
  const end = html.indexOf('data-switch-panel="', start + 20);
  return html.slice(start, end === -1 ? undefined : end);
}
function metrics(html: string): Record<string, string> {
  return Object.fromEntries([...html.matchAll(/data-metric="([a-zA-Z]+)">([^<]*)</g)].map(m => [m[1], m[2]]));
}
function tempData(build: (root: string) => void): SiteData {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-site-'));
  try {
    build(root);
    return buildSiteData(root, { generatedAt: AT, revision: null });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('the command center offers every shift, newest first, with one panel each', () => {
  const html = renderDashboard(data());
  assert.match(html, /<title>Command center · Déjà Queue<\/title>/);
  assert.match(html, /<h1[^>]*>Command center<\/h1>/);
  assert.match(html, /aria-current="page">Dashboard</);
  const select = /<select id="campaign" data-switch>([\s\S]*?)<\/select>/.exec(html)?.[1] ?? '';
  assert.ok(select, 'a campaign selector');
  assert.match(html, /<label for="campaign">Campaign<\/label>/);
  const options = [...select.matchAll(/<option value="([^"]+)"/g)].map(m => m[1]);
  assert.deepStrictEqual(options, data().runs.filter(r => r.kind === 'shift').map(r => r.id));
  for (const id of options) assert.ok(html.includes(`data-switch-panel="${id}"`));
});

function facts(html: string): Record<string, string> {
  return Object.fromEntries([...html.matchAll(/data-fact="([a-zA-Z]+)">([^<]*)</g)].map(m => [m[1], m[2]]));
}

test('a campaign panel leads with four numbers, then the facts behind them, its source and when it was published', () => {
  const html = renderDashboard(data());
  const night = panel(html, 'night-20261219');
  const kpis = /<ul class="kpis">([\s\S]*?)<\/ul>/.exec(night)?.[1] ?? '';
  assert.deepStrictEqual(metrics(kpis), { failuresReproduced: '5', repairsVerified: '4', needsYou: String(run('night-20261219').model?.needsYou.length), rechecks: '15 of 15' });
  assert.deepStrictEqual(metrics(night), metrics(kpis), 'only four headline numbers');
  assert.deepStrictEqual(facts(night), { duration: '7 h 0 min', slots: '21 of 21', experiments: '6', rejectedAttempts: '4', analysesPassed: '4' });
  const third = panel(html, 'shift-20261221');
  assert.deepStrictEqual(metrics(third), { failuresReproduced: '5', repairsVerified: '5', needsYou: String(run('shift-20261221').model?.needsYou.length), rechecks: '15 of 15' });
  assert.strictEqual(facts(third).rejectedAttempts, '0');
  assert.ok(night.includes('bc9dd2f'), 'the source revision');
  assert.ok(night.includes('2026-12-20'), 'the publication time');
  assert.ok(night.includes('href="../runs/night-20261219/report.html"'), 'the morning report');
  assert.ok(night.includes('href="../runs/night-20261219/"'), 'the run details');
  assert.ok(night.includes(`${REPO}/blob/main/runs/night-20261219/events.jsonl`), 'the run log');
  assert.ok(night.includes('href="../incidents/night-20261219/T07-s1/"'), 'what needs a person links to the incident');
  const marks = [...night.matchAll(/<li class="(ok|bad|wait|none)"[^>]*title="Slot (\d+)[^"]*"><a href="#slot-night-20261219-(\d+)"/g)];
  assert.strictEqual(marks.length, 21, 'one mark per slot, each a link to its row');
  assert.ok(marks.every(m => m[2] === m[3]), 'each mark links its own slot');
  for (const m of marks) assert.ok(night.includes(`id="slot-night-20261219-${m[2]}"`), `slot ${m[2]} has a row`);
  assert.match(night, /<p class="slots-axis"><time datetime="2026-12-19T11:46:18[^"]*">[\s\S]*<time datetime="2026-12-19T18:46:19[^"]*">/, 'the timeline is drawn between the shift\'s start and end');
  const queue = /<tbody id="queue-night-20261219">([\s\S]*?)<\/tbody>/.exec(night)?.[1] ?? '';
  assert.strictEqual([...queue.matchAll(/<tr data-row data-search="[^"]*"/g)].length, run('night-20261219').model?.needsYou.length, 'the review queue holds what needs a person');
  assert.match(night, /<div class="filters" data-filter="queue-night-20261219"[\s\S]*?data-filter-key="search"/, 'and can be searched');
  const second = facts(panel(html, 'shift-20261220'));
  assert.strictEqual(second.slots, '12 of 21');
  assert.strictEqual(second.rejectedAttempts, '4');
});

test('a campaign panel breaks down verdicts and agent activity, and lists recent events', () => {
  const night = panel(renderDashboard(data()), 'night-20261219');
  assert.match(night, /<svg class="bar"[^>]*role="img"[^>]*aria-label="[^"]*4 ready for review[^"]*"/);
  assert.match(night, /Ready for review: 4/);
  assert.match(night, /Blocked: 1/);
  assert.match(night, /No failure observed: 1/);
  const activity = /<table class="activity">([\s\S]*?)<\/table>/.exec(night)?.[1] ?? '';
  assert.ok(activity, 'an agent activity table');
  for (const step of ['investigate', 'plan_repair', 'repair', 'verify', 'analyze', 'explain', 'recheck']) assert.ok(activity.includes(`<code>${step}</code>`), `counts ${step}`);
  const recent = /<ol class="timeline recent">([\s\S]*?)<\/ol>/.exec(night)?.[1] ?? '';
  assert.strictEqual([...recent.matchAll(/<li/g)].length, 8, 'the eight latest events');
  assert.match(recent, /shift\.finished/);
});

test('with no campaign, the command center explains how to publish one', () => {
  const html = renderDashboard(tempData(() => undefined));
  assert.match(html, /No campaign has been published yet/);
  assert.match(html, /npm run shift -- --run/);
  assert.doesNotMatch(html, /data-switch-panel/);
});

test('a campaign with damaged files says so in its panel', () => {
  const d = tempData(root => {
    const dir = path.join(root, 'runs', 'shift-20261299');
    fs.mkdirSync(path.join(dir, 'cases', 'T03-s1'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'shift.json'), JSON.stringify({ createdAt: AT, endsAt: AT, hours: 7, slotMinutes: 20, status: 'finished', slots: [] }));
    fs.writeFileSync(path.join(dir, 'cases', 'T03-s1', 'receipt.json'), '{ damaged');
  });
  const p = panel(renderDashboard(d), 'shift-20261299');
  assert.match(p, /class="callout warn"/);
  assert.match(p, /cases\/T03-s1\/receipt\.json/);
});

test('the run history lists every run with filters that work on its rows', () => {
  const html = renderRunsIndex(data());
  assert.match(html, /<h1[^>]*>Run history<\/h1>/);
  assert.match(html, /aria-current="page">Runs</);
  assert.match(html, /<div class="filters" data-filter="run-list"/);
  assert.match(html, /<input[^>]*type="search"[^>]*data-filter-key="search"|<input[^>]*data-filter-key="search"[^>]*type="search"/);
  assert.match(html, /<select[^>]*data-filter-key="kind"/);
  assert.match(html, new RegExp(`data-filter-count="run-list"[^>]*>Showing ${data().runs.length} of ${data().runs.length}<`));
  assert.match(html, /data-filter-empty="run-list" hidden/);
  const body = /<tbody id="run-list">([\s\S]*?)<\/tbody>/.exec(html)?.[1] ?? '';
  const rows = [...body.matchAll(/<tr data-row data-kind="([a-z]+)" data-search="([^"]*)"/g)];
  assert.deepStrictEqual(rows.map(r => r[1]), data().runs.map(r => r.kind));
  for (const r of data().runs) {
    assert.ok(body.includes(`href="${r.id}/"`), `links ${r.id}`);
    if (r.hasReport) assert.ok(body.includes(`href="${r.id}/report.html"`), `links the report of ${r.id}`);
  }
  assert.ok(rows.every(r => r[2] === r[2].toLowerCase()), 'search text is lower case');
});

test('a run page has the run\'s facts, cases, batches, log and files', () => {
  const html = renderRun(data(), run('night-20261219'));
  assert.match(html, /<h1[^>]*>night-20261219<\/h1>/);
  assert.match(html, /aria-current="page">Runs</);
  assert.match(html, /href="\.\.\/\.\.\/assets\/site\.css"/, 'a run page lives two folders deep');
  for (const c of run('night-20261219').cases) {
    assert.ok(html.includes(`href="../../incidents/night-20261219/${c.caseId}/"`), `links incident ${c.caseId}`);
    assert.ok(html.includes(`href="../../workflows/night-20261219/${c.caseId}/"`), `links workflow ${c.caseId}`);
  }
  const batches = /<table class="batches">([\s\S]*?)<\/table>/.exec(html)?.[1] ?? '';
  assert.strictEqual([...batches.matchAll(/<tr data-batch=/g)].length, 21);
  assert.ok(html.includes('href="report.html"'), 'the morning report beside it');
  assert.ok(html.includes('href="cases/T04-s1/receipt.json"'), 'JSON evidence opens from the site');
  assert.ok(html.includes(`${REPO}/blob/main/runs/night-20261219/events.jsonl`), 'the log opens in GitHub\'s viewer');
  assert.ok(html.includes(`${REPO}/blob/main/runs/night-20261219/cases/T04-s1/candidate-a1.diff`), 'so do diffs');
  const drill = renderRun(data(), run('drill-t03-20261221'));
  assert.match(drill, /<tr data-batch="b01"[\s\S]*?<td class="num">1<\/td>/, 'the drill batch shows its resume');
  assert.match(drill, /class="callout info"[\s\S]*resumed/i, 'and says it was resumed after a restart');
  const record = renderRun(data(), run('tirion-sessions'));
  assert.match(record, /<h1[^>]*>tirion-sessions<\/h1>/);
  assert.ok(record.includes('href="sess_18f934eb43067192.html"'), 'a record folder lists its files');
});
