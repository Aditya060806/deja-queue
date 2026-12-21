// The website in a real browser, supervisor-written. Builds the site (or uses --dir), serves it with
// the preview server that behaves like Vercel, and opens every kind of page in headless Edge or
// Chrome at phone, 200%-zoom and desktop widths. On each page it walks the Tab order, checks focus
// outlines, sideways scrolling, console errors and requests that leave the site, then operates
// every control: the campaign switch, the search and filters, the workflow tabs, the attempt tabs,
// the wrap and copy buttons and the demo player, and follows deep links and the 404 page.
//
//   node --import tsx tests/browser/site-browser.ts [--dir dist] [--out DIR] [--shots DIR]
//
// It is not part of npm test, because CI machines may not have a browser.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { buildSite } from '../../src/site/build.js';
import { createSiteServer } from '../../scripts/serve-site.mjs';
import { Cdp, EXPECTED, FOCUSED, Json, WIDTHS, evaluate, firstPage, key, startBrowser, stopBrowser, typeText } from './cdp.js';

interface PageResult { route: string; view: string; focusable: number; reachedByTab: number; tabStops: number; problems: string[] }

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function open(cdp: Cdp, url: string): Promise<void> {
  // A navigation that only changes the hash fires no load event, so leave the page first.
  const here = await evaluate<string>(cdp, 'location.href');
  if (here.split('#')[0] === url.split('#')[0] && url.includes('#')) {
    const blank = cdp.once('Page.loadEventFired');
    await cdp.send('Page.navigate', { url: 'about:blank' });
    await blank;
  }
  const loaded = cdp.once('Page.loadEventFired');
  await cdp.send('Page.navigate', { url });
  await loaded;
  await sleep(150);
}

// Console errors, uncaught exceptions and requests that leave the site, while a page is open.
function watch(cdp: Cdp, origin: string): { problems: string[]; stop: () => void } {
  const problems: string[] = [];
  const stop = cdp.on(msg => {
    if (msg.method === 'Runtime.exceptionThrown') problems.push(`exception: ${msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text}`);
    if (msg.method === 'Runtime.consoleAPICalled' && (msg.params.type === 'error' || msg.params.type === 'warning')) problems.push(`console ${msg.params.type}: ${msg.params.args?.map((a: Json) => a.value ?? a.description).join(' ')}`);
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') problems.push(`browser error: ${msg.params.entry.text} ${msg.params.entry.url ?? ''}`);
    if (msg.method === 'Network.requestWillBeSent') {
      const url = String(msg.params.request.url);
      if (!url.startsWith(origin) && !url.startsWith('data:')) problems.push(`request outside the site: ${url.slice(0, 100)}`);
    }
    if (msg.method === 'Network.responseReceived' && msg.params.response.status >= 400 && !String(msg.params.response.url).includes('/no-such-page/')) problems.push(`HTTP ${msg.params.response.status} for ${msg.params.response.url}`);
  });
  return { problems, stop };
}

async function tabWalk(cdp: Cdp): Promise<{ focusable: number; reached: number; stops: number; problems: string[] }> {
  const problems: string[] = [];
  const expected = await evaluate<string[]>(cdp, EXPECTED);
  const visited: Json[] = [];
  // The page was just loaded, so the walk starts where a reader starts: before the skip link.
  // Chrome also stops on regions that scroll sideways, such as a long command, so allow extra stops.
  for (let i = 0; i < expected.length * 2 + 10; i++) {
    await key(cdp, 'Tab');
    const focused = await evaluate(cdp, FOCUSED);
    if (!focused) break;
    if (visited.length > 0 && focused.path === visited[0].path) break;
    visited.push(focused);
  }
  const order = visited.map(v => v.path);
  const missing = expected.filter(p => !order.includes(p));
  if (missing.length) problems.push(`${missing.length} focusable element(s) never reached by Tab`);
  for (const v of visited) {
    if (!v.focusVisible) problems.push(`no visible focus on ${v.tag} "${v.label}"`);
    if (!/^(solid|dotted|dashed|double|auto) [2-9]/.test(v.outline) && !v.outline.startsWith('auto')) problems.push(`thin or no outline on ${v.tag} "${v.label}": ${v.outline}`);
    if (!v.inViewport) problems.push(`${v.tag} "${v.label}" is outside the viewport when focused`);
  }
  return { focusable: expected.length, reached: expected.length - missing.length, stops: visited.length, problems };
}

async function checkPage(cdp: Cdp, origin: string, route: string, view: (typeof WIDTHS)[number]): Promise<PageResult> {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: view.width, height: view.height, deviceScaleFactor: 1, mobile: view.mobile });
  const watcher = watch(cdp, origin);
  await open(cdp, origin + route);
  const problems = [...watcher.problems];
  // Measured against the device width: on a phone the browser widens its layout to fit content.
  const overflow = await evaluate<number>(cdp, `Math.max(document.documentElement.scrollWidth, innerWidth) - ${view.width}`);
  if (overflow > 1) problems.push(`the page is ${overflow}px wider than the viewport`);
  const styled = await evaluate<string>(cdp, "getComputedStyle(document.body).backgroundColor");
  if (styled === 'rgba(0, 0, 0, 0)' || styled === 'rgb(255, 255, 255)') problems.push(`the stylesheet did not load (body background ${styled})`);
  const h1 = await evaluate<number>(cdp, "document.querySelectorAll('h1').length");
  if (h1 !== 1) problems.push(`${h1} h1 elements`);
  const walk = await tabWalk(cdp);
  problems.push(...walk.problems, ...watcher.problems.slice(problems.length));
  watcher.stop();
  return { route, view: `${view.name} ${view.width}x${view.height}`, focusable: walk.focusable, reachedByTab: walk.reached, tabStops: walk.stops, problems: [...new Set(problems)] };
}

type Check = { name: string; run: (cdp: Cdp, origin: string) => Promise<string | null> };

// Each interaction returns null when it worked, or what went wrong.
const CHECKS: Check[] = [
  { name: 'the campaign switch shows one campaign and keeps it in the address', run: async (cdp, origin) => {
    await open(cdp, `${origin}dashboard/`);
    const ids = await evaluate<string[]>(cdp, "[...document.querySelectorAll('[data-switch-panel]')].map(p => p.dataset.switchPanel)");
    if (ids.length < 2) return `only ${ids.length} campaign panel(s)`;
    const shown = await evaluate<string[]>(cdp, "[...document.querySelectorAll('[data-switch-panel]')].filter(p => !p.hidden).map(p => p.dataset.switchPanel)");
    if (shown.join() !== ids[0]) return `at start the visible panels are ${shown.join()}`;
    await evaluate(cdp, "document.getElementById('campaign').focus()");
    await key(cdp, 'ArrowDown');
    const after = await evaluate<Json>(cdp, "({ shown: [...document.querySelectorAll('[data-switch-panel]')].filter(p => !p.hidden).map(p => p.dataset.switchPanel), hash: location.hash })");
    if (after.shown.join() !== ids[1] || after.hash !== `#${ids[1]}`) return `after ArrowDown: ${JSON.stringify(after)}`;
    await open(cdp, `${origin}dashboard/#${ids[1]}`);
    const deep = await evaluate<string[]>(cdp, "[...document.querySelectorAll('[data-switch-panel]')].filter(p => !p.hidden).map(p => p.dataset.switchPanel)");
    return deep.join() === ids[1] ? null : `the deep link showed ${deep.join()}`;
  } },
  { name: 'the run search and kind filter narrow the history', run: async (cdp, origin) => {
    await open(cdp, `${origin}runs/`);
    const total = await evaluate<number>(cdp, "document.querySelectorAll('#run-list [data-row]').length");
    await evaluate(cdp, "document.getElementById('run-search').focus()");
    await typeText(cdp, 'drill');
    const drills = await evaluate<Json>(cdp, "({ shown: [...document.querySelectorAll('#run-list [data-row]')].filter(r => !r.hidden).map(r => r.dataset.search.split(' ')[0]), count: document.querySelector('[data-filter-count=\"run-list\"]').textContent })");
    if (!drills.shown.length || !drills.shown.every((s: string) => s.includes('drill'))) return `searching "drill" showed ${drills.shown.join()}`;
    if (drills.count !== `Showing ${drills.shown.length} of ${total}`) return `the count reads "${drills.count}"`;
    await typeText(cdp, 'zzzz');
    const empty = await evaluate<boolean>(cdp, "!document.querySelector('[data-filter-empty=\"run-list\"]').hidden");
    if (!empty) return 'a search with no match did not show the empty state';
    await evaluate(cdp, "const s = document.getElementById('run-search'); s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true })); const k = document.getElementById('run-kind'); k.value = 'shift'; k.dispatchEvent(new Event('change', { bubbles: true }))");
    const kinds = await evaluate<string[]>(cdp, "[...document.querySelectorAll('#run-list [data-row]')].filter(r => !r.hidden).map(r => r.dataset.kind)");
    return kinds.length && kinds.every(k => k === 'shift') ? null : `the kind filter showed ${kinds.join()}`;
  } },
  { name: 'the incident filters show only the chosen verdict', run: async (cdp, origin) => {
    await open(cdp, `${origin}incidents/`);
    await evaluate(cdp, "const v = document.getElementById('incident-verdict'); v.value = 'BLOCKED'; v.dispatchEvent(new Event('change', { bubbles: true }))");
    const shown = await evaluate<string[]>(cdp, "[...document.querySelectorAll('#incident-list [data-row]')].filter(r => !r.hidden).map(r => r.dataset.verdict)");
    return shown.length && shown.every(v => v === 'BLOCKED') ? null : `the verdict filter showed ${shown.join()}`;
  } },
  { name: 'the workflow tabs follow clicks, arrow keys and the address', run: async (cdp, origin) => {
    await open(cdp, `${origin}workflows/`);
    const link = await evaluate<string>(cdp, "document.querySelector('section h3 + ul a[href]')?.getAttribute('href') ?? ''");
    if (!link) return 'no recorded batch to open';
    await open(cdp, `${origin}workflows/${link}#node-tirion`);
    const first = await evaluate<Json>(cdp, "({ selected: document.querySelector('[role=tab][aria-selected=true]')?.id, visible: [...document.querySelectorAll('[role=tabpanel]')].filter(p => !p.hidden).map(p => p.id) })");
    if (first.selected !== 'tab-tirion' || first.visible.join() !== 'panel-tirion') return `the deep link selected ${JSON.stringify(first)}`;
    await evaluate(cdp, "document.getElementById('tab-tirion').focus()");
    await key(cdp, 'ArrowRight');
    const next = await evaluate<Json>(cdp, "({ selected: document.querySelector('[role=tab][aria-selected=true]')?.id, focused: document.activeElement?.id, hash: location.hash })");
    if (next.selected !== 'tab-verifier' || next.focused !== 'tab-verifier' || next.hash !== '#node-verifier') return `after ArrowRight: ${JSON.stringify(next)}`;
    await evaluate(cdp, "document.getElementById('tab-scheduler').click()");
    const clicked = await evaluate<string[]>(cdp, "[...document.querySelectorAll('[role=tabpanel]')].filter(p => !p.hidden).map(p => p.id)");
    return clicked.join() === 'panel-scheduler' ? null : `a click showed ${clicked.join()}`;
  } },
  { name: 'an incident with two attempts switches patches, wraps lines and copies', run: async (cdp, origin) => {
    await open(cdp, `${origin}incidents/night-20261219/T04-s1/`);
    await evaluate(cdp, "document.getElementById('tab-attempt-1').click()");
    const shown = await evaluate<string[]>(cdp, "[...document.querySelectorAll('[role=tabpanel]')].filter(p => !p.hidden).map(p => p.id)");
    if (shown.join() !== 'panel-attempt-1') return `the attempt tab showed ${shown.join()}`;
    await evaluate(cdp, "document.querySelector('[data-wrap-target=\"diff-a1\"]').focus()");
    await key(cdp, 'Enter');
    const wrapped = await evaluate<Json>(cdp, "({ wrap: document.getElementById('diff-a1').classList.contains('wrap'), pressed: document.querySelector('[data-wrap-target=\"diff-a1\"]').getAttribute('aria-pressed') })");
    if (!wrapped.wrap || wrapped.pressed !== 'true') return `wrap: ${JSON.stringify(wrapped)}`;
    await evaluate(cdp, "document.querySelector('#panel-attempt-1 [data-copy]').focus()");
    await key(cdp, 'Enter');
    await sleep(300);
    const label = await evaluate<string>(cdp, "document.querySelector('#panel-attempt-1 [data-copy]').textContent");
    return label === 'Copied' || label === 'Press Ctrl+C' ? null : `the copy button reads "${label}"`;
  } },
  { name: 'the demo player steps, plays, pauses and follows the address', run: async (cdp, origin) => {
    await open(cdp, `${origin}demo/`);
    const state = () => evaluate<Json>(cdp, "({ visible: [...document.querySelectorAll('[data-step]')].filter(s => !s.hidden).map(s => s.dataset.step), status: document.querySelector('[data-player-status]').textContent, current: document.querySelector('[data-player-goto][aria-current=step]')?.dataset.playerGoto, hash: location.hash, prev: document.querySelector('[data-player-prev]').disabled, next: document.querySelector('[data-player-next]').disabled })");
    let s = await state();
    if (s.visible.join() !== '1' || !s.prev || !s.status.startsWith('Step 1 of 10')) return `at start: ${JSON.stringify(s)}`;
    await evaluate(cdp, "document.querySelector('[data-player-next]').click()");
    s = await state();
    if (s.visible.join() !== '2' || s.current !== '2' || s.hash !== '#step-2') return `after Next: ${JSON.stringify(s)}`;
    await evaluate(cdp, "document.querySelector('[data-player-goto=\"7\"]').click()");
    s = await state();
    if (s.visible.join() !== '7' || !s.status.startsWith('Step 7 of 10')) return `after the rail: ${JSON.stringify(s)}`;
    await evaluate(cdp, "document.querySelector('[data-player-play]').click()");
    await sleep(4600);
    s = await state();
    const playing = await evaluate<string>(cdp, "document.querySelector('[data-player-play]').getAttribute('aria-pressed')");
    if (s.visible.join() !== '8' || playing !== 'true') return `while playing: ${JSON.stringify(s)} pressed ${playing}`;
    await evaluate(cdp, "document.querySelector('[data-player-play]').click()");
    await evaluate(cdp, "document.querySelector('[data-player-goto=\"8\"]').focus()");
    await key(cdp, 'End');
    s = await state();
    if (s.visible.join() !== '10' || !s.next) return `after End: ${JSON.stringify(s)}`;
    await key(cdp, 'ArrowLeft');
    s = await state();
    if (s.visible.join() !== '9') return `after ArrowLeft: ${JSON.stringify(s)}`;
    await open(cdp, `${origin}demo/#step-5`);
    s = await state();
    return s.visible.join() === '5' ? null : `the deep link showed ${JSON.stringify(s)}`;
  } },
  { name: 'an unknown address gets the not-found page with the site\'s styles', run: async (cdp, origin) => {
    await open(cdp, `${origin}no-such-page/`);
    const page = await evaluate<Json>(cdp, "({ h1: document.querySelector('h1')?.textContent, bg: getComputedStyle(document.body).backgroundColor })");
    return page.h1 === 'Page not found' && page.bg !== 'rgba(0, 0, 0, 0)' ? null : `got ${JSON.stringify(page)}`;
  } },
  { name: 'an address without its trailing slash is redirected to it', run: async (_cdp, origin) => {
    const res = await fetch(`${origin}dashboard`, { redirect: 'manual' });
    return res.status === 308 && res.headers.get('location') === '/dashboard/' ? null : `got ${res.status} ${res.headers.get('location')}`;
  } }
];

function routesOf(dir: string): string[] {
  const data = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'site.json'), 'utf8'));
  const featured = data.featured ? `${data.featured.runId}/${data.featured.caseId}/` : '';
  const routes = ['', 'dashboard/', 'workflows/', 'runs/', 'incidents/', 'recovery/', 'demo/', 'docs/', 'runs/night-20261219/', 'incidents/night-20261219/T04-s1/'];
  if (featured) routes.push(`incidents/${featured}`, `workflows/${featured}`);
  return routes;
}

async function main(argv: string[]): Promise<number> {
  const arg = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  let dir = arg('--dir') ? path.resolve(String(arg('--dir'))) : '';
  let temp = '';
  if (!dir) {
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-site-'));
    dir = temp;
    buildSite({ root: process.cwd(), out: dir });
  }
  const server = createSiteServer(dir);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const browser = await startBrowser();
  try {
    const { cdp, version } = await firstPage(browser);
    for (const domain of ['Page', 'Network', 'Runtime', 'Log']) await cdp.send(`${domain}.enable`);
    const results: PageResult[] = [];
    for (const route of routesOf(dir)) {
      for (const view of WIDTHS) results.push(await checkPage(cdp, origin, route, view));
    }
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    const interactions: Array<{ name: string; problem: string | null }> = [];
    for (const check of CHECKS) {
      const watcher = watch(cdp, origin);
      let problem: string | null;
      try {
        problem = await check.run(cdp, origin);
      } catch (err) {
        problem = `failed: ${(err as Error).message}`;
      }
      watcher.stop();
      const noise = watcher.problems.filter(p => !p.includes('/no-such-page/'));
      interactions.push({ name: check.name, problem: problem ?? (noise.length ? noise.join('; ') : null) });
    }
    const shots = arg('--shots');
    if (shots) {
      fs.mkdirSync(path.resolve(shots), { recursive: true });
      for (const [route, width] of [['', 1440], ['dashboard/', 1440], ['demo/', 1440], ['', 360]] as const) {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
        await open(cdp, origin + route);
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.resolve(shots, `site-${route.replaceAll('/', '') || 'home'}-${width}.png`), Buffer.from(shot.data, 'base64'));
      }
    }
    cdp.close();
    const passed = results.every(r => r.problems.length === 0) && interactions.every(i => i.problem === null);
    for (const r of results) console.log(`${r.route || '/'} ${r.view}: ${r.reachedByTab} of ${r.focusable} focusable reached by Tab in ${r.tabStops} stops; ${r.problems.length ? r.problems.join('; ') : 'no problems'}`);
    for (const i of interactions) console.log(`${i.problem ? 'FAIL' : 'ok  '} ${i.name}${i.problem ? `: ${i.problem}` : ''}`);
    const out = arg('--out');
    if (out) {
      fs.mkdirSync(path.resolve(out), { recursive: true });
      fs.writeFileSync(path.resolve(out, 'site-browser.json'), `${JSON.stringify({ browser: version, checkedAt: new Date().toISOString(), results, interactions, passed }, null, 2)}\n`);
    }
    console.log(passed ? `PASS ${version}` : `FAIL ${version}`);
    return passed ? 0 : 1;
  } finally {
    await stopBrowser(browser);
    await new Promise(r => server.close(r));
    if (temp) fs.rmSync(temp, { recursive: true, force: true });
  }
}

main(process.argv.slice(2)).then(code => { process.exitCode = code; }, err => { console.error(`error: ${(err as Error).message}`); process.exitCode = 1; });
