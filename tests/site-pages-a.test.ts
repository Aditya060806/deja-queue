import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildSiteData, SiteData } from '../src/site/data.js';
import { REPO, SONAR, formatInt, formatDuration } from '../src/site/html.js';
import { WORKFLOW_NODES, featuredCase, qualifyingRun } from '../src/site/parts.js';
import { renderLanding } from '../src/site/pages/landing.js';
import { renderDocs } from '../src/site/pages/docs.js';
import { renderNotFound } from '../src/site/pages/notfound.js';

// Supervisor-written acceptance tests for the landing page, the documentation and the not-found
// page. Every number on them is read from the manifest; none is typed into a template.

const AT = '2026-12-21T12:00:00.000Z';
let cached: SiteData | null = null;
function data(): SiteData {
  cached ??= buildSiteData(process.cwd(), { generatedAt: AT, revision: 'b'.repeat(40) });
  return cached;
}
function emptyData(): SiteData {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-site-'));
  try {
    return buildSiteData(root, { generatedAt: AT, revision: null });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
function metrics(html: string): Record<string, string> {
  return Object.fromEntries([...html.matchAll(/data-metric="([a-zA-Z]+)">([^<]*)</g)].map(m => [m[1], m[2]]));
}
function visibleText(html: string): string {
  return html.replaceAll(/<script[\s\S]*?<\/script>/g, ' ').replaceAll(/<[^>]+>/g, ' ').replaceAll(/\s+/g, ' ');
}

test('the nine workflow nodes are the crew in order, each with its Omega steps', () => {
  assert.deepStrictEqual(WORKFLOW_NODES.map(n => n.key), ['scheduler', 'investigator', 'reproduce', 'freeze', 'repairer', 'tirion', 'verifier', 'sonarqube', 'receipt']);
  for (const n of WORKFLOW_NODES) {
    assert.ok(n.label && n.role.length > 30, `${n.key} has a label and a role`);
    assert.ok(n.steps.length > 0, `${n.key} names its Omega steps`);
  }
  const steps = WORKFLOW_NODES.flatMap(n => n.steps);
  for (const id of ['input', 'investigate', 'experiment', 'plan_repair', 'repair', 'repair_retry', 'verify', 'verify_retry', 'analyze', 'analyze_retry', 'latest', 'explain', 'record_explanation', 'explanation_unavailable', 'report', 'final']) {
    assert.ok(steps.includes(id), `the campaign step ${id} belongs to a node`);
  }
});

test('the landing page leads with the problem, a real ledger and three working actions', () => {
  const html = renderLanding(data());
  assert.match(html, /<title>One order\. Two invoices\. · Déjà Queue<\/title>/);
  assert.deepStrictEqual([...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map(m => m[1].trim()), ['One order. Two invoices.']);
  assert.match(html, /<a class="btn btn-primary" href="#setup" data-open-setup>Begin setup<\/a>/);
  assert.match(html, /<a class="setup-link" href="lab\/">Run an experiment without setup<\/a>/);
  assert.match(html, /<a class="btn btn-ghost" href="dashboard\/">Explore dashboard<\/a>/);
  const lede = /<p class="lede">([\s\S]*?)<\/p>/.exec(html)?.[1] ?? '';
  assert.strictEqual(visibleText(lede).trim(), 'Déjà Queue discovers dangerous retries, repairs the underlying worker and independently verifies the fix while you sleep.', 'the line the participant asked for');
  const words = visibleText(lede).trim().split(' ').filter(Boolean).length;
  assert.ok(words > 8 && words <= 22, `the hero's supporting line is short (${words} words)`);
  const kase = featuredCase(data());
  assert.ok(kase);
  const receipt = /<figure class="ledger-card hero-compare"[\s\S]*?<\/figure>/.exec(html)?.[0] ?? '';
  assert.ok(receipt, 'the hero compares two ledgers');
  const before = kase.regression?.original?.invoices ?? [];
  const after = kase.regression?.candidate?.invoices ?? [];
  assert.deepStrictEqual([before.length, after.length], [2, 1], 'the recorded verification: 2 invoices on the original, 1 on the repair');
  for (const inv of before) assert.ok(receipt.includes(inv.id), `the hero lists ${inv.id}`);
  const sides = [...receipt.matchAll(/<section class="ledger-side ([a-z]+)"[^>]*>([\s\S]*?)<\/section>/g)];
  assert.deepStrictEqual(sides.map(s => s[1]), ['bad', 'ok'], 'the original first, then the repair');
  assert.match(sides[0][2], /Original worker[\s\S]*data-count="original">2</);
  assert.match(sides[1][2], /Tirion&#39;s repair[\s\S]*data-count="candidate">1</);
  assert.strictEqual([...sides[1][2].matchAll(/<tr><td><code>/g)].length, 1, 'one row on the repaired side');
  assert.ok(receipt.includes(`incidents/${kase.runId}/${kase.caseId}/`), 'the receipt links to its incident');
  assert.ok(receipt.includes('href="lab/"'), 'and to the lab, to run it again');
  assert.ok(receipt.includes('<td class="num">12,500</td>'), 'amounts are grouped');
  assert.match(html, /<a href="https:\/\/github\.com\/Aditya060806\/deja-queue">Source on GitHub<\/a>/);
  assert.strictEqual(qualifyingRun(data())?.id, 'night-20261219', 'the qualifying run is the first long shift');
  assert.ok(html.includes(`${REPO}/blob/main/runs/night-20261219/events.jsonl`), 'the landing page links the qualifying log');
  for (const d of kase.original?.deliveries ?? []) assert.ok(html.includes(d.deliveryId), `the problem section names ${d.deliveryId}`);
});

test('the landing page leads with four numbers and lists the rest, all from the manifest totals', () => {
  const t = data().totals;
  const html = renderLanding(data());
  assert.deepStrictEqual(metrics(html), {
    unattendedMinutes: formatDuration(t.unattendedMinutes),
    failuresReproduced: formatInt(t.failuresReproduced),
    repairsVerified: formatInt(t.repairsVerified),
    pullRequests: formatInt(t.pullRequests)
  });
  const facts = Object.fromEntries([...html.matchAll(/data-fact="([a-zA-Z]+)">([^<]*)</g)].map(m => [m[1], m[2]]));
  assert.deepStrictEqual(facts, {
    longShifts: formatInt(t.longShifts),
    experiments: formatInt(t.experiments),
    rejectedAttempts: formatInt(t.rejectedAttempts),
    rechecks: `${formatInt(t.rechecksHeld)} of ${formatInt(t.rechecks)}`,
    drills: formatInt(t.drills)
  });
});

test('the landing page has an interactive overview of the crew and links to the evidence', () => {
  const html = renderLanding(data());
  assert.match(html, /data-tabs/);
  const keys = [...html.matchAll(/<button[^>]*role="tab"[^>]*>/g)].map(m => /data-key="([a-z]+)"/.exec(m[0])?.[1]);
  assert.deepStrictEqual(keys, WORKFLOW_NODES.map(n => n.key));
  for (const n of WORKFLOW_NODES) assert.ok(html.includes(n.role.replaceAll("'", '&#39;')), `the overview explains ${n.key}`);
  assert.strictEqual([...html.matchAll(/role="tabpanel"/g)].length, WORKFLOW_NODES.length);
  for (const href of ['workflows/', 'runs/', 'docs/', 'incidents/', 'recovery/']) assert.ok(html.includes(`href="${href}`), `links ${href}`);
  assert.ok(html.includes(`href="${REPO}"`));
  assert.ok(html.includes(SONAR.replaceAll('&', '&amp;')));
  assert.doesNotMatch(visibleText(html), /\u2014/, 'no em dash');
});

test('with nothing published, the landing page says so instead of showing numbers', () => {
  const html = renderLanding(emptyData());
  assert.match(html, /No run has been published yet/);
  assert.deepStrictEqual(metrics(html), {});
  assert.match(html, /npm run shift -- --run/);
});

test('the documentation covers every topic a judge needs, with the commands that work', () => {
  const html = renderDocs(data());
  assert.deepStrictEqual([...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].length, 1);
  const ids = ['architecture', 'stack', 'setup', 'commands', 'replay', 'recovery', 'evidence', 'limitations', 'disclosure', 'deployment'];
  for (const id of ids) {
    assert.match(html, new RegExp(`<section id="${id}"`), `section ${id}`);
    assert.match(html, new RegExp(`<a href="#${id}">`), `the table of contents links #${id}`);
  }
  for (const command of ['npm ci', 'npm run reproduce', 'npm run replay -- --run', 'npm run investigate -- --run plug --scenarios T06 --rehearsal', 'npm run resume -- --run plug', 'npm run preflight', 'npm run shift -- --run', 'npm run build:site', 'npm run preview:site']) {
    assert.ok(html.includes(command), `shows ${command}`);
  }
  for (const name of ['Tirion', 'Omega', 'SonarQube Cloud', 'Gemini', 'Claude', 'Kiro', 'ChatGPT', 'Codex']) assert.ok(html.includes(name), `discloses ${name}`);
  for (const file of ['receipt.json', 'case.json', 'case.sha256', 'experiment.json', 'candidate-a1.diff', 'verification-a1.json', 'analysis-a1.json', 'events.jsonl']) assert.ok(html.includes(file), `describes ${file}`);
  assert.ok(html.includes('Vercel') && html.includes('GitHub Pages'));
  assert.match(html, /aria-current="page">Docs</);
  assert.doesNotMatch(visibleText(html), /\u2014/, 'no em dash');
});

test('the not-found page works at any address', () => {
  const html = renderNotFound(data(), '/deja-queue/');
  assert.match(html, /<h1[^>]*>Page not found<\/h1>/);
  assert.match(html, /href="\/deja-queue\/dashboard\/"/);
  assert.match(html, /href="\/deja-queue\/assets\/site\.css"/);
  assert.doesNotMatch(html, /href="\.\.?\//, 'no relative links, which would break at an unknown address');
});
