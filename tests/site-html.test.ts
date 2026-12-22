import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { esc, rel, page, badge, shortSha, formatUtc, formatDuration, formatInt, githubBlob, NAV, REPO, SONAR } from '../src/site/html.js';
import type { SiteData } from '../src/site/data.js';

// Supervisor-written acceptance tests for the website's shared HTML: escaping, links that work at
// any depth on any host, the application shell and the formatting every page uses.

const DATA = { generatedAt: '2026-12-21T12:00:00.000Z', revision: '0123456789abcdef0123456789abcdef01234567' } as SiteData;

test('the project links point at this repository and its SonarQube Cloud project', () => {
  assert.strictEqual(REPO, 'https://github.com/Aditya060806/deja-queue');
  assert.strictEqual(SONAR, 'https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue');
});

test('text and attributes are escaped', () => {
  assert.strictEqual(esc(`<a href="x">Tom & 'Jerry'</a>`), '&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;');
  assert.strictEqual(esc(null), '');
  assert.strictEqual(esc(undefined), '');
  assert.strictEqual(esc(12500), '12500');
});

test('links are relative to the page, so the site works under / and under /deja-queue/', () => {
  assert.strictEqual(rel(0, ''), './');
  assert.strictEqual(rel(0, 'dashboard/'), 'dashboard/');
  assert.strictEqual(rel(1, ''), '../');
  assert.strictEqual(rel(1, 'runs/night-20261219/report.html'), '../runs/night-20261219/report.html');
  assert.strictEqual(rel(3, 'assets/site.css'), '../../../assets/site.css');
});

test('every page has the same shell: language, security policy, title, skip link, navigation, main and footer', () => {
  const html = page({ title: 'Incidents', description: 'Every reproduced failure.', depth: 1, section: 'incidents', body: '<h1>Incidents</h1>', data: DATA });
  assert.match(html, /^<!doctype html>\n<html lang="en">/);
  assert.match(html, /<meta charset="utf-8">/);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="[^"]*default-src 'self'[^"]*script-src 'self'[^"]*style-src 'self'[^"]*">/);
  assert.doesNotMatch(html, /frame-ancestors/, 'browsers ignore frame-ancestors in a meta tag and log an error');
  assert.match(html, /<title>Incidents · Déjà Queue<\/title>/);
  assert.match(html, /<meta name="description" content="Every reproduced failure.">/);
  assert.match(html, /<link rel="icon" href="data:,">/, 'no favicon request that would 404');
  assert.match(html, /<link rel="stylesheet" href="\.\.\/assets\/site\.css">/);
  assert.match(html, /<script type="module" src="\.\.\/assets\/site\.js"><\/script>/);
  assert.match(html, /<body class="app">/, 'a product page uses the workspace layout');
  assert.match(html, /<a class="skip" href="#main">Skip to content<\/a>/);
  assert.match(html, /<main id="main" tabindex="-1">\s*<h1>Incidents<\/h1>\s*<\/main>/);
  assert.match(html, /<a class="brand" href="\.\.\/">/);
  const nav = /<nav class="nav" aria-label="Main">([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? '';
  const links = [...nav.matchAll(/<a href="([^"]+)"( aria-current="page")?>([^<]+)<\/a>/g)].map(m => ({ href: m[1], current: Boolean(m[2]), label: m[3] }));
  assert.deepStrictEqual(links.map(l => l.label), NAV.map(n => n.label));
  assert.deepStrictEqual(links.map(l => l.href), NAV.map(n => `../${n.path}`));
  assert.deepStrictEqual(links.filter(l => l.current).map(l => l.label), ['Incidents']);
  assert.match(html, /<footer class="site-footer">[\s\S]*2026-12-21 12:00 UTC[\s\S]*0123456[\s\S]*<\/footer>/);
  assert.match(html, new RegExp(`href="${REPO.replaceAll('.', '\\.')}"`));
  assert.ok(html.includes(`href="${esc(SONAR)}"`));
  assert.match(html, /href="\.\.\/data\/site\.json"/);
  assert.doesNotMatch(html, /style="|<style|onclick=|javascript:/, 'no inline styles or scripts, so the policy can stay strict');
  assert.doesNotMatch(html, /\u2014/, 'no em dash in the shell');
});

test('the navigation lists the nine sections in order, the lab and the live workflow first, and the home page marks none of them', () => {
  assert.deepStrictEqual(NAV.map(n => n.path), ['lab/', 'live/', 'dashboard/', 'workflows/', 'runs/', 'incidents/', 'recovery/', 'demo/', 'docs/']);
  const home = page({ title: 'One order. Two invoices.', description: 'd', depth: 0, section: 'home', body: '<h1>x</h1>', data: DATA });
  assert.doesNotMatch(home, /aria-current/);
  assert.match(home, /<body>/, 'the home page keeps the site layout');
  assert.doesNotMatch(home, /class="app"/);
  assert.match(home, /<link rel="stylesheet" href="assets\/site\.css">/);
  assert.match(home, /<title>One order. Two invoices. · Déjà Queue<\/title>/);
  const extra = page({ title: 'Demo', description: 'd', depth: 1, section: 'demo', body: '<h1>x</h1>', data: DATA, scripts: ['player.js'] });
  assert.match(extra, /<script type="module" src="\.\.\/assets\/player\.js"><\/script>/);
});

test('a page served at an unknown address can use an absolute base', () => {
  const html = page({ title: 'Not found', description: 'd', depth: 0, section: 'none', body: '<h1>x</h1>', data: DATA, base: '/deja-queue/' });
  assert.match(html, /<link rel="stylesheet" href="\/deja-queue\/assets\/site\.css">/);
  assert.match(html, /<a href="\/deja-queue\/dashboard\/">Dashboard<\/a>/);
  assert.match(html, /<a class="brand" href="\/deja-queue\/">/);
});

test('a build without a revision says so plainly', () => {
  const html = page({ title: 'x', description: 'd', depth: 0, section: 'home', body: '<h1>x</h1>', data: { ...DATA, revision: null } });
  assert.match(html, /<footer class="site-footer">[\s\S]*2026-12-21 12:00 UTC[\s\S]*<\/footer>/);
  assert.doesNotMatch(html, /null|undefined/);
});

test('verdict badges use the morning report\'s labels, icons and tones', () => {
  assert.strictEqual(badge('READY_FOR_REVIEW'), '<span class="badge ok"><span aria-hidden="true">✓</span> Ready for review</span>');
  assert.strictEqual(badge('BLOCKED'), '<span class="badge bad"><span aria-hidden="true">✗</span> Blocked</span>');
  assert.strictEqual(badge('AWAITING_ANALYSIS'), '<span class="badge wait"><span aria-hidden="true">◷</span> Awaiting analysis</span>');
  assert.strictEqual(badge('INCONCLUSIVE'), '<span class="badge wait"><span aria-hidden="true">?</span> Inconclusive</span>');
  assert.strictEqual(badge('NO_FAILURE_OBSERVED'), '<span class="badge none"><span aria-hidden="true">–</span> No failure observed</span>');
  assert.strictEqual(badge('HELD'), '<span class="badge ok"><span aria-hidden="true">✓</span> Held</span>');
  assert.strictEqual(badge('failed'), '<span class="badge bad"><span aria-hidden="true">✗</span> Failed</span>');
  assert.strictEqual(badge('succeeded'), '<span class="badge ok"><span aria-hidden="true">✓</span> Succeeded</span>');
  assert.strictEqual(badge(null), '<span class="badge wait"><span aria-hidden="true">·</span> Unknown</span>');
  assert.strictEqual(badge('<x>'), '<span class="badge wait"><span aria-hidden="true">·</span> &lt;x&gt;</span>');
});

test('numbers, times, durations, revisions and evidence links are formatted one way everywhere', () => {
  assert.strictEqual(shortSha('791a650b4fcf0726c48f7e1ad229c6ada571a8c8'), '791a650');
  assert.strictEqual(shortSha(null), 'unknown');
  assert.strictEqual(formatUtc('2026-12-21T08:22:15.545Z'), '2026-12-21 08:22 UTC');
  assert.strictEqual(formatUtc('2026-12-21T08:22:15.545Z', true), '2026-12-21 08:22:15 UTC');
  assert.strictEqual(formatUtc(null), 'Unknown');
  assert.strictEqual(formatUtc('not a time'), 'Unknown');
  assert.strictEqual(formatDuration(420), '7 h 0 min');
  assert.strictEqual(formatDuration(3), '3 min');
  assert.strictEqual(formatDuration(0), '0 min');
  assert.strictEqual(formatDuration(null), 'Unknown');
  assert.strictEqual(formatInt(12500), '12,500');
  assert.strictEqual(formatInt(7), '7');
  assert.strictEqual(githubBlob('runs/night-20261219/events.jsonl'), `${REPO}/blob/main/runs/night-20261219/events.jsonl`);
  assert.strictEqual(githubBlob('runs/drill-t03-20261221/events.jsonl', 19), `${REPO}/blob/main/runs/drill-t03-20261221/events.jsonl#L19`);
});

test('the stylesheet and the browser script exist and hold what every page relies on', () => {
  const css = fs.readFileSync(path.resolve('src/site/styles/site.css'), 'utf8');
  for (const token of ['--night-0', '--night-1', '--line', '--text', '--text-2', '--lamp', '--ok', '--bad', '--wait']) assert.ok(css.includes(`${token}:`), `defines ${token}`);
  for (const selector of ['.skip', '.site-header', '.nav', '.brand', '.wrap', '.page-head', '.btn', '.btn-primary', '.badge.ok', '.badge.bad', '.badge.wait', '.badge.none', '.metrics', '.metric', '.panel', '.ledger-card', '.table-wrap', '.filters', '.callout', '.empty', '.timeline', '.flow', '.diff', '.cmd', '.site-footer', '[hidden]']) {
    assert.ok(css.includes(selector), `styles ${selector}`);
  }
  assert.match(css, /:focus-visible\s*{[^}]*outline:[^}]*var\(--lamp\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@media \(max-width: 720px\)/);
  assert.match(css, /color-scheme:\s*dark/);
  assert.doesNotMatch(css, /@import|url\(\s*["']?https?:/, 'no external fonts or images');
  assert.doesNotMatch(css, /#000000|#000\b|#fff\b|#ffffff/i, 'no pure black or white');
  const js = fs.readFileSync(path.resolve('src/site/client/site.js'), 'utf8');
  assert.doesNotThrow(() => new Function(js), 'site.js is valid script syntax');
  for (const hook of ['data-copy', 'data-filter', 'data-tabs', 'data-switch', 'data-wrap-target']) assert.ok(js.includes(hook), `site.js handles ${hook}`);
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/, 'the script builds no HTML from strings');
});
