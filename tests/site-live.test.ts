import test from 'node:test';
import assert from 'node:assert';
import { buildSiteData, SiteData, SiteRun } from '../src/site/data.js';
import { REPO, SONAR } from '../src/site/html.js';
import { renderLive, liveRuns } from '../src/site/pages/live.js';

// Supervisor-written acceptance tests for the live workflow page: the API-powered crew (Omega's
// agents on Gemini, Tirion, the verifier and SonarQube Cloud) as it last ran, read from the
// published run logs, and exactly how to run it. The page never offers to start a live run.

const AT = '2026-12-22T00:00:00.000Z';
let cached: SiteData | null = null;
const data = () => (cached ??= buildSiteData(process.cwd(), { generatedAt: AT, revision: 'b'.repeat(40) }));

test('the live runs are the published runs made with the real agents, newest first', () => {
  const runs = liveRuns(data());
  const expected = data().runs.filter(r => ['shift', 'live', 'drill'].includes(r.kind) && r.model);
  assert.deepStrictEqual(runs.map(r => r.id).sort(), expected.map(r => r.id).sort());
  for (let i = 1; i < runs.length; i++) {
    assert.ok((runs[i - 1].model?.timeline.firstEventAt ?? '') >= (runs[i].model?.timeline.firstEventAt ?? ''), `${runs[i - 1].id} is not older than ${runs[i].id}`);
  }
  assert.strictEqual(runs[0].id, 'drill-t03-20261222b', 'the live validation of 22 December is the newest');
});

test('the page is the live section, says where the crew runs, and offers no button that starts it', () => {
  const html = renderLive(data());
  assert.match(html, /<title>Live workflow · Déjà Queue<\/title>/);
  assert.deepStrictEqual([...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map(m => m[1].trim()), ['Live workflow']);
  assert.match(html, /aria-current="page">Live</);
  assert.match(html, /operator's machine|operator&#39;s machine/i);
  for (const name of ['Omega', 'Tirion', 'Gemini', 'SonarQube Cloud']) assert.ok(html.includes(name), `names ${name}`);
  assert.doesNotMatch(html, /<form|<button[^>]*data-live|method="post"/i, 'nothing here starts a run');
  assert.ok(html.includes('href="../lab/"'), 'it points to the public lab for running something now');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>|<style|\sstyle=/i);
});

test('the latest live run is shown from its own log: window, controller, events, cases, pull requests and analyses', () => {
  const html = renderLive(data());
  const run = liveRuns(data())[0] as SiteRun;
  const latest = /<section[^>]*id="latest"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? '';
  assert.ok(latest.includes(run.id));
  assert.ok(latest.includes(String(run.model?.timeline.events)), 'its event count');
  const pids = [...new Set(run.batches.flatMap(b => b.steps.flatMap(s => s.starts.map(x => x.pid))).filter(p => p !== null))];
  for (const pid of pids) assert.ok(latest.includes(String(pid)), `controller pid ${pid}`);
  for (const c of run.cases) {
    assert.ok(latest.includes(`href="../incidents/${run.id}/${c.caseId}/"`), `links ${c.caseId}`);
    if (c.pullRequest) assert.ok(latest.includes(`href="${c.pullRequest.url}"`), `links PR #${c.pullRequest.number}`);
    if (c.analysis.status === 'passed' && c.analysis.analyzedRevision) assert.ok(latest.includes(c.analysis.analyzedRevision.slice(0, 8)), `the analysed revision of ${c.caseId}`);
  }
  assert.ok(latest.includes(`${REPO}/blob/main/runs/${run.id}/events.jsonl`), 'its log');
  assert.ok(latest.includes(`href="../runs/${run.id}/report.html"`), 'its morning report');
  const events = /<ol class="timeline events">([\s\S]*?)<\/ol>/.exec(latest)?.[1] ?? '';
  const items = [...events.matchAll(/<li[^>]*><time datetime="([^"]+)">/g)].map(m => m[1]);
  const trace = run.model?.trace ?? [];
  assert.deepStrictEqual(items, trace.slice(-12).reverse().map(e => e.ts), 'the twelve latest events of the log, newest first');
});

test('every live run is listed with its outcome, and the page says how to run the crew', () => {
  const html = renderLive(data());
  const list = /<tbody id="live-runs">([\s\S]*?)<\/tbody>/.exec(html)?.[1] ?? '';
  for (const r of liveRuns(data())) assert.ok(list.includes(`href="../runs/${r.id}/"`), `lists ${r.id}`);
  const howto = /<section[^>]*id="run-it"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? '';
  for (const text of ['GEMINI_API_KEY', 'DQ_CANDIDATE_ROOT', 'DQ_SONAR_PROJECT_KEY', 'DQ_PUBLISH_CANDIDATES', 'tirion auth set', 'npm run preflight', 'npm run investigate -- --run', 'npm run shift -- --run', 'npm run resume -- --run', 'npm run report -- --run']) {
    assert.ok(howto.includes(text), `the instructions name ${text}`);
  }
  assert.ok(html.includes(SONAR) || html.includes(SONAR.replaceAll('&', '&amp;')), 'the SonarQube Cloud project');
  assert.ok(html.includes(`${REPO}/blob/main/runs/tirion-sessions/NOTE.md`), "Tirion's session records");
});
