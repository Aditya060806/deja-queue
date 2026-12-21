import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildSiteData, SiteData } from '../src/site/data.js';
import { featuredCase } from '../src/site/parts.js';
import { renderDemo, DEMO_STEPS } from '../src/site/pages/demo.js';

// Supervisor-written acceptance tests for the recorded demo: a playback of one real case, step by
// step, labelled as a recording, with every value read from that case's files.

const AT = '2026-12-21T12:00:00.000Z';
let cached: SiteData | null = null;
function data(): SiteData {
  cached ??= buildSiteData(process.cwd(), { generatedAt: AT, revision: 'f'.repeat(40) });
  return cached;
}
function step(html: string, n: number): string {
  const start = html.indexOf(`data-step="${n}"`);
  assert.ok(start > 0, `step ${n}`);
  const end = html.indexOf('data-step="', start + 12);
  return html.slice(start, end === -1 ? html.indexOf('</ol>', start) : end);
}

test('the ten steps tell the recorded story in order', () => {
  assert.deepStrictEqual(DEMO_STEPS, [
    'An order is delivered',
    'The receiver creates an invoice',
    'The worker crashes before it acknowledges',
    'The queue delivers the order again',
    'The original worker creates a duplicate',
    'Omega investigates',
    'Tirion proposes a repair',
    'Independent verification replays the case',
    'SonarQube analyses the candidate',
    'The recorded verdict'
  ]);
});

test('the demo is labelled as a playback of a named recorded run, with working controls', () => {
  const k = featuredCase(data());
  assert.ok(k);
  const html = renderDemo(data());
  assert.match(html, /<title>Recorded demo · Déjà Queue<\/title>/);
  assert.match(html, /aria-current="page">Demo</);
  assert.match(html, /<script type="module" src="\.\.\/assets\/player\.js"><\/script>/);
  assert.match(html, /class="callout info"[\s\S]*?Playback of a recorded run[\s\S]*?No agent runs in your browser/);
  assert.ok(html.includes(`href="../runs/${k.runId}/"`), 'names the run');
  assert.match(html, /<section class="player" data-player aria-label="[^"]+">/);
  for (const control of ['data-player-prev', 'data-player-play', 'data-player-next']) assert.match(html, new RegExp(`<button type="button" class="btn[^"]*" ${control}`));
  assert.match(html, /<p class="player-status" data-player-status aria-live="polite">Step 1 of 10: An order is delivered<\/p>/);
  const rail = [...html.matchAll(/<button type="button" data-player-goto="(\d+)" aria-label="Step \d+: [^"]+"( aria-current="step")?>\d+<\/button>/g)];
  assert.deepStrictEqual(rail.map(r => r[1]), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
  assert.deepStrictEqual(rail.map(r => Boolean(r[2])), [true, false, false, false, false, false, false, false, false, false]);
  assert.strictEqual([...html.matchAll(/<li data-step="\d+" id="step-\d+">/g)].length, 10);
});

test('each step shows the recorded values and names its source file', () => {
  const k = featuredCase(data());
  assert.ok(k?.original);
  const html = renderDemo(data());
  const [d1, d2] = k.original.deliveries;
  const [i1, i2] = k.original.invoices;
  assert.ok(step(html, 1).includes(d1.deliveryId) && step(html, 1).includes(d1.operationId));
  assert.ok(step(html, 2).includes(i1.id));
  assert.match(step(html, 2), /no idempotency key/);
  assert.ok(step(html, 3).includes(d1.fault) && step(html, 3).includes(String(d1.outcome)));
  assert.ok(step(html, 4).includes(d2.deliveryId));
  assert.ok(step(html, 5).includes(i2.id));
  assert.match(step(html, 5), /2 invoices/);
  assert.ok(step(html, 6).includes(k.scenario ?? 'missing'));
  assert.ok(step(html, 6).includes((k.caseSha256 ?? 'missing').slice(0, 12)));
  assert.match(step(html, 7), /<pre class="diff"/);
  assert.ok(step(html, 7).includes(k.tirionSessionId ?? 'missing'));
  assert.match(step(html, 8), /2 invoices on the original, 1 on the candidate/);
  assert.match(step(html, 8), /7 of 7 controls pass on the candidate/);
  assert.ok(step(html, 9).includes(`href="${k.pullRequest?.url}"`));
  assert.ok(step(html, 9).includes((k.candidateRevision ?? 'missing').slice(0, 7)));
  assert.match(step(html, 10), /Ready for review/);
  assert.ok(step(html, 10).includes(`href="../incidents/${k.runId}/${k.caseId}/"`));
  for (let n = 1; n <= 10; n++) assert.match(step(html, n), /Source: <a href="[^"]+">[^<]+<\/a>/, `step ${n} names its source`);
});

test('the demo ends with the commands that reproduce the case locally', () => {
  const k = featuredCase(data());
  const html = renderDemo(data());
  assert.ok(html.includes('npm run reproduce'));
  assert.ok(html.includes(`npm run replay -- --run ${k?.runId} --case ${k?.caseId}`));
});

test('with no recorded case, the demo says so', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-site-'));
  try {
    const html = renderDemo(buildSiteData(root, { generatedAt: AT, revision: null }));
    assert.match(html, /No recorded case to play yet/);
    assert.doesNotMatch(html, /data-player /);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the player script exists, is valid, and builds no HTML from strings', () => {
  const js = fs.readFileSync(path.resolve('src/site/client/player.js'), 'utf8');
  assert.doesNotThrow(() => new Function(js));
  for (const hook of ['data-player', 'data-player-prev', 'data-player-next', 'data-player-play', 'data-player-goto', 'data-player-status', 'data-step', 'aria-current', 'replaceState', 'ArrowRight', 'ArrowLeft']) {
    assert.ok(js.includes(hook), `player.js handles ${hook}`);
  }
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/);
});
