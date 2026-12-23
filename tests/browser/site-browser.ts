// The website in a real browser, supervisor-written. Builds the site (or uses --dir), serves it with
// the preview server that behaves like Vercel, and opens every kind of page in headless Edge or
// Chrome at phone, 200%-zoom and desktop widths. On each page it walks the Tab order, checks focus
// outlines, sideways scrolling, console errors and requests that leave the site, then operates
// every control: the campaign switch, the search and filters, the workflow tabs, the attempt tabs,
// the wrap and copy buttons and the demo player, and follows deep links and the 404 page.
//
//   node --import tsx tests/browser/site-browser.ts [--vercel DIR | --dir dist | --origin URL] [--out DIR] [--shots DIR]
//
// With no option it builds the Vercel output (site, lab function, routes and headers) into a
// temporary folder and serves it with scripts/serve-vercel.mjs, so the strict Content-Security-Policy
// and the lab's API behave as in production. --dir serves a static build (as on GitHub Pages, with no
// lab server). --origin checks a deployed site, such as https://deja-queue.vercel.app/, from a fresh
// browser profile, as a judge would. It also runs the experiment lab end to end: the duplicate on the
// original worker, the verified repair, the seven controls, a rejected repair, another scenario and
// seed, reset, run again and the JSON download.
//
// It is not part of npm test, because CI machines may not have a browser.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { buildVercelOutput } from '../../src/deploy/vercel.js';
import { createSiteServer } from '../../scripts/serve-site.mjs';
import { createVercelServer } from '../../scripts/serve-vercel.mjs';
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
      if (!url.startsWith(origin) && !url.startsWith('data:') && !url.startsWith('blob:')) problems.push(`request outside the site: ${url.slice(0, 100)}`);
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
  { name: 'the landing opens a full-screen setup and continues to the dashboard', run: async (cdp, origin) => {
    await open(cdp, origin);
    const state = () => evaluate<Json>(cdp, "({open: document.querySelector('.setup-dialog').open, step: document.querySelector('[data-setup-progress]').value, visible: document.querySelectorAll('[data-setup-panel]:not([hidden])').length, command: document.querySelector('[data-setup-panel]:not([hidden]) [data-setup-command]').textContent})");
    if ((await state()).open) return 'the welcome screen opened setup without a visitor action';
    await evaluate(cdp, "document.querySelector('[data-open-setup]').click()");
    const initial = await state();
    if (!initial.open || initial.step !== 1 || initial.visible !== 1) return `bad initial setup state: ${JSON.stringify(initial)}`;
    await key(cdp, 'Escape');
    await sleep(100);
    if ((await state()).open) return 'Escape did not close the setup guide';
    await open(cdp, `${origin}#setup`);
    if (!(await state()).open) return 'the direct setup link did not open the guide';
    await evaluate(cdp, "document.querySelector('[data-setup-select=\"3\"]').click()");
    await evaluate(cdp, "document.querySelector('[data-setup-panel]:not([hidden]) [data-setup-choice]:last-child').click()");
    const credentials = await state();
    if (credentials.step !== 4 || !credentials.command.includes('export GEMINI_API_KEY')) return 'the credential step did not select the macOS / Linux command';
    await evaluate(cdp, "document.querySelector('[data-setup-next]').click(); document.querySelector('[data-setup-panel]:not([hidden]) [data-setup-choice]:last-child').click()");
    const shift = await state();
    if (shift.step !== 5 || !shift.command.includes('npm run shift') || shift.command.includes('npm run investigate')) return 'the setup did not select the overnight command independently';
    await evaluate(cdp, "document.querySelector('[data-setup-next]').click(); document.querySelector('[data-setup-panel]:not([hidden]) [data-setup-choice]:last-child').click()");
    const report = await state();
    if (report.step !== 6 || !report.command.includes('npm run report')) return 'the report command was not available on the last step';
    await evaluate(cdp, "document.querySelector('[data-setup-back]').click(); document.querySelector('[data-setup-next]').click()");
    if ((await state()).step !== 6) return 'Back and Continue did not restore the final step';
    const loaded = cdp.once('Page.loadEventFired');
    await evaluate(cdp, "document.querySelector('[data-setup-next]').click()");
    await loaded;
    return await evaluate(cdp, 'location.pathname') === new URL(`${origin}dashboard/`).pathname ? null : 'the final setup action did not open the dashboard';
  } },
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
    await evaluate(cdp, "{ const s = document.getElementById('run-search'); s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true })); const k = document.getElementById('run-kind'); k.value = 'shift'; k.dispatchEvent(new Event('change', { bubbles: true })) }");
    const kinds = await evaluate<string[]>(cdp, "[...document.querySelectorAll('#run-list [data-row]')].filter(r => !r.hidden).map(r => r.dataset.kind)");
    return kinds.length && kinds.every(k => k === 'shift') ? null : `the kind filter showed ${kinds.join()}`;
  } },
  { name: 'the incident filters show only the chosen verdict', run: async (cdp, origin) => {
    await open(cdp, `${origin}incidents/`);
    await evaluate(cdp, "{ const v = document.getElementById('incident-verdict'); v.value = 'BLOCKED'; v.dispatchEvent(new Event('change', { bubbles: true })) }");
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
    const location = res.headers.get('location') ?? '';
    return res.status === 308 && new URL(location, origin).pathname === `${new URL(origin).pathname}dashboard/` ? null : `got ${res.status} ${location}`;
  } },
  { name: 'a morning report is styled and runs its script under the site\'s policy', run: async (cdp, origin) => {
    await open(cdp, `${origin}runs/night-20261219/report.html`);
    const r = await evaluate<Json>(cdp, "({ bg: getComputedStyle(document.body).backgroundColor, font: getComputedStyle(document.body).fontFamily, sheets: document.styleSheets.length, rules: [...document.styleSheets].reduce((n, s) => { try { return n + s.cssRules.length; } catch { return n; } }, 0) })");
    return r.rules > 20 && r.bg !== 'rgba(0, 0, 0, 0)' ? null : `the report looks unstyled: ${JSON.stringify(r)}`;
  } }
];

// The lab, driven as a visitor drives it. Each run waits for the server's fresh answer.
const RESULT = `(() => { const r = document.querySelector('[data-lab-result]'); const t = s => document.querySelector(s)?.textContent?.trim() ?? null;
  const rows = s => [...document.querySelectorAll(s)].map(tr => tr.cells[0]?.textContent?.trim());
  return { busy: document.querySelector('[data-lab-results]')?.getAttribute('aria-busy'), error: t('[data-lab-error]'), id: r?.dataset.executionId ?? null, action: r?.dataset.action ?? null,
    invOriginal: t('[data-lab-invoices="original"]'), invCandidate: t('[data-lab-invoices="candidate"]'), vOriginal: t('[data-lab-verdict="original"]'), vCandidate: t('[data-lab-verdict="candidate"]'), vVerification: t('[data-lab-verdict="verification"]'),
    record: t('[data-lab-record]'), controls: [...document.querySelectorAll('tr[data-lab-control]')].map(tr => tr.dataset.labControl + ' ' + tr.textContent.replace(/\\s+/g, ' ').trim()),
    ledger: rows('[data-lab-run="original"] table[data-lab-ledger] tbody tr'), candidateLedger: rows('[data-lab-run="candidate"] table[data-lab-ledger] tbody tr'), deliveries: rows('[data-lab-run="original"] table[data-lab-deliveries] tbody tr'),
    command: document.querySelector('[data-lab-command] [data-copy]')?.dataset.copy ?? null, again: document.querySelector('[data-lab-again]')?.disabled, download: document.querySelector('[data-lab-download]')?.disabled }; })()`;
async function labRun(cdp: Cdp, trigger: string): Promise<Json> {
  const before = (await evaluate<Json>(cdp, RESULT)).id;
  await evaluate(cdp, `document.querySelector('${trigger}').click()`);
  // The results section says it is busy while the server runs, whatever the outcome.
  let sawBusy = (await evaluate<Json>(cdp, RESULT)).busy === 'true';
  const until = Date.now() + 90000;
  while (Date.now() < until) {
    await sleep(100);
    const r = await evaluate<Json>(cdp, RESULT);
    if (r.busy === 'true') sawBusy = true;
    if (r.busy === 'false' && (r.error || (r.id && r.id !== before))) return { ...r, sawBusy };
  }
  throw new Error(`${trigger} did not finish within 90 s`);
}
const seedState = `(() => { const s = document.getElementById('lab-seed'); return { described: s.getAttribute('aria-describedby'), error: document.getElementById('lab-seed-error')?.textContent?.trim() ?? null }; })()`;
const setSeed = (value: string) => `{ const s = document.getElementById('lab-seed'); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })) }`;
const choose = (cdp: Cdp, js: string) => evaluate(cdp, js);
const LAB_CHECKS: Check[] = [
  { name: 'on a laptop screen the lab shows the scenarios and the first run button without scrolling', run: async (cdp, origin) => {
    await open(cdp, `${origin}lab/`);
    const r = await evaluate<Json>(cdp, "({ button: document.querySelector('[data-lab-action=\"experiment\"]').getBoundingClientRect().bottom, t03: document.getElementById('lab-scenario-T03').getBoundingClientRect().bottom, height: innerHeight, width: innerWidth })");
    return r.button <= r.height && r.t03 <= r.height ? null : `at ${r.width}x${r.height} the first run button ends at ${Math.round(r.button)} px and T03 at ${Math.round(r.t03)} px`;
  } },
  { name: 'the lab reproduces two invoices for one order on the original worker', run: async (cdp, origin) => {
    await open(cdp, `${origin}lab/`);
    const start = await evaluate<Json>(cdp, "({ scenario: document.querySelector('input[name=scenario]:checked')?.value, seed: document.getElementById('lab-seed').value })");
    if (start.scenario !== 'T03' || start.seed !== '1') return `the defaults are ${JSON.stringify(start)}`;
    const r = await labRun(cdp, '[data-lab-action="experiment"]');
    if (r.error) return `error: ${r.error}`;
    if (r.action !== 'experiment' || r.invOriginal !== '2' || r.vOriginal !== 'FAIL') return `got ${JSON.stringify(r)}`;
    if (r.ledger.join() !== 'inv_dlv-T03-1-1,inv_dlv-T03-2-1' || r.deliveries.join() !== 'dlv-T03-1-1,dlv-T03-2-1') return `ledger ${r.ledger.join()} deliveries ${r.deliveries.join()}`;
    return r.again === false && r.download === false ? null : 'run again and download stay disabled after a run';
  } },
  { name: 'the verified repair leaves one invoice, in a new execution', run: async cdp => {
    const first = (await evaluate<Json>(cdp, RESULT)).id;
    const r = await labRun(cdp, '[data-lab-action="repair"]');
    if (r.error) return `error: ${r.error}`;
    if (r.id === first) return 'the execution id did not change';
    if (r.invOriginal !== '2' || r.invCandidate !== '1' || r.vCandidate !== 'PASS') return `got ${JSON.stringify(r)}`;
    if (!r.sawBusy) return 'the results section never said it was busy';
    if (r.candidateLedger.join() !== 'inv_dlv-T03-1-1') return `candidate ledger ${r.candidateLedger.join()}`;
    const summary = await evaluate<string>(cdp, "document.querySelector('[data-lab-result]').textContent.replace(/\\s+/g, ' ')");
    if (!/Fixed: the candidate leaves 1 invoice where the original left 2 invoices/.test(summary)) return `the summary reads: ${summary.slice(0, 300)}`;
    return /^npm run lab -- --action repair --scenario T03 --seed 1 --candidate \S+$/.test(r.command ?? '') ? null : `the command reads ${r.command}`;
  } },
  { name: 'verification runs the frozen case and the seven controls and matches the record', run: async cdp => {
    const r = await labRun(cdp, '[data-lab-action="verify"]');
    if (r.error) return `error: ${r.error}`;
    if (r.vVerification !== 'PASS' || r.controls.length !== 7) return `got ${JSON.stringify(r)}`;
    return /match/i.test(r.record ?? '') && !/not match|differ/i.test(r.record ?? '') ? null : `the record line reads ${r.record}`;
  } },
  { name: 'a rejected repair fails verification again, for the same reasons', run: async cdp => {
    await choose(cdp, "{ const s = document.getElementById('lab-candidate'); s.value = 'night-20261219/T04-s1/a1'; s.dispatchEvent(new Event('change', { bubbles: true })) }");
    const details = await evaluate<string>(cdp, "document.getElementById('lab-candidate-details').textContent");
    if (!details.includes('11d83af3')) return 'the details did not follow the selection';
    if (!details.includes('Rejected by the verifier')) return 'the details do not say the verifier rejected it';
    // File headers are part of the patch's frame, not removed or added lines.
    const lines = await evaluate<Json>(cdp, "[...document.querySelectorAll('#lab-candidate-details pre.diff .line')].map(l => [l.className, l.textContent])");
    const frame = lines.filter(([, t]: string[]) => /^(diff |index |--- |\+\+\+ )/.test(t));
    if (!frame.length || frame.some(([c]: string[]) => !/\bmeta\b/.test(c))) return `patch header lines are classed ${JSON.stringify(frame)}`;
    const r = await labRun(cdp, '[data-lab-action="verify"]');
    if (r.error) return `error: ${r.error}`;
    const failed = r.controls.filter((c: string) => /FAIL/.test(c)).map((c: string) => c.split(' ')[0]);
    return r.vVerification === 'FAIL' && ['T02', 'T03', 'T04', 'T06', 'T07'].every(id => failed.includes(id)) ? null : `got ${r.vVerification} with failing ${failed.join()}`;
  } },
  { name: 'another scenario and seed run with their own ids, and the address keeps them', run: async cdp => {
    await choose(cdp, "{ document.getElementById('lab-scenario-T06').click(); const s = document.getElementById('lab-seed'); s.value = '42'; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })) }");
    const r = await labRun(cdp, '[data-lab-action="experiment"]');
    if (r.error) return `error: ${r.error}`;
    if (r.invOriginal !== '3' || !r.deliveries.length || !r.deliveries.every((d: string) => d.endsWith('-42'))) return `got ${JSON.stringify(r)}`;
    const search = await evaluate<string>(cdp, 'location.search');
    if (!search.includes('scenario=T06') || !search.includes('seed=42')) return `the address reads ${search}`;
    return r.command === 'npm run lab -- --action experiment --scenario T06 --seed 42' ? null : `the command reads ${r.command}`;
  } },
  { name: 'a seed that is not a whole number from 1 to 999 is refused before anything is sent', run: async cdp => {
    const before = (await evaluate<Json>(cdp, RESULT)).id;
    for (const bad of ['1000', '1.5', '0']) {
      await choose(cdp, `${setSeed(bad)}; document.querySelector('[data-lab-action="experiment"]').click()`);
      await sleep(500);
      const r = await evaluate<Json>(cdp, `({ id: (${RESULT}).id, seed: ${seedState} })`);
      if (r.id !== before) return `seed ${bad} was sent`;
      if (r.seed.described !== 'lab-seed-hint lab-seed-error' || r.seed.error !== 'Use a whole number from 1 to 999.') return `seed ${bad}: ${JSON.stringify(r.seed)}`;
    }
    await choose(cdp, setSeed('42'));
    await sleep(200);
    const ok = await evaluate<Json>(cdp, seedState);
    return ok.described === 'lab-seed-hint' && !ok.error ? null : `a valid seed leaves ${JSON.stringify(ok)}`;
  } },
  { name: 'reset restores the defaults, and run again repeats the last request even after the form changed', run: async cdp => {
    await choose(cdp, setSeed('1.5'));
    await evaluate(cdp, "document.querySelector('[data-lab-reset]').click()");
    await sleep(300);
    const reset = await evaluate<Json>(cdp, `({ scenario: document.querySelector('input[name=scenario]:checked')?.value, seed: document.getElementById('lab-seed').value, result: !!document.querySelector('[data-lab-result]'), again: document.querySelector('[data-lab-again]').disabled, download: document.querySelector('[data-lab-download]').disabled, seedState: ${seedState} })`);
    if (reset.scenario !== 'T03' || reset.seed !== '1' || reset.result || !reset.again || !reset.download) return `after reset: ${JSON.stringify(reset)}`;
    if (reset.seedState.described !== 'lab-seed-hint' || reset.seedState.error) return `reset left the seed error: ${JSON.stringify(reset.seedState)}`;
    const a = await labRun(cdp, '[data-lab-action="experiment"]');
    await choose(cdp, `document.getElementById('lab-scenario-T05').click(); ${setSeed('9')}`);
    const b = await labRun(cdp, '[data-lab-again]');
    if (!a.id || !b.id || a.id === b.id) return `run again gave ${JSON.stringify({ a: a.id, b: b.id })}`;
    return b.invOriginal === '2' && b.deliveries.join() === 'dlv-T03-1-1,dlv-T03-2-1' ? null : `run again did not repeat T03 seed 1: ${JSON.stringify({ inv: b.invOriginal, deliveries: b.deliveries })}`;
  } },
  { name: 'the result downloads as the JSON the server returned', run: async cdp => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-download-'));
    try {
      await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
      const id = (await evaluate<Json>(cdp, RESULT)).id;
      await evaluate(cdp, "document.querySelector('[data-lab-download]').click()");
      const until = Date.now() + 15000;
      while (Date.now() < until && !fs.readdirSync(dir).some(f => f.endsWith('.json'))) await sleep(200);
      const file = fs.readdirSync(dir).find(f => f.endsWith('.json'));
      if (!file) return 'no file was downloaded';
      const saved = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      return file === `deja-queue-lab-${id}.json` && saved.executionId === id && saved.schema === 'deja-queue/lab-result@1' ? null : `downloaded ${file} with ${saved.executionId}`;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } },
  { name: 'the address chooses the scenario, seed and candidate only when they are valid', run: async (cdp, origin) => {
    const state = "({ scenario: document.querySelector('input[name=scenario]:checked')?.value, seed: document.getElementById('lab-seed').value, candidate: document.getElementById('lab-candidate').value })";
    await open(cdp, `${origin}lab/?scenario=T05&seed=12&candidate=${encodeURIComponent('night-20261219/T04-s1/a1')}`);
    await sleep(500);
    const good = await evaluate<Json>(cdp, state);
    if (good.scenario !== 'T05' || good.seed !== '12' || good.candidate !== 'night-20261219/T04-s1/a1') return `a valid address gave ${JSON.stringify(good)}`;
    await open(cdp, `${origin}lab/?scenario=T99&seed=12abc&candidate=nope`);
    await sleep(500);
    const bad = await evaluate<Json>(cdp, state);
    const fallback = await evaluate<string>(cdp, "document.querySelector('#lab-candidate option[selected]')?.value ?? ''");
    return bad.scenario === 'T03' && bad.seed === '1' && bad.candidate === fallback ? null : `an invalid address gave ${JSON.stringify(bad)}`;
  } }
];
const STATIC_LAB_CHECK: Check = { name: 'without a lab server the lab says where to run it, and runs nothing', run: async (cdp, origin) => {
  await open(cdp, `${origin}lab/`);
  await sleep(800);
  const r = await evaluate<Json>(cdp, "({ disabled: [...document.querySelectorAll('[data-lab-action]')].map(b => b.disabled), link: !!document.querySelector('[data-lab-results] a[href=\"https://deja-queue.vercel.app/lab/\"]') })");
  return r.disabled.length === 3 && r.disabled.every(Boolean) && r.link ? null : `got ${JSON.stringify(r)}`;
} };

// Every kind of page, as published: a route that the build does not have yet is left out.
async function routesOf(origin: string, data: Json): Promise<string[]> {
  const featured = data.featured ? `${data.featured.runId}/${data.featured.caseId}/` : '';
  const routes = ['', 'lab/', 'live/', 'dashboard/', 'morning-report/', 'workflows/', 'runs/', 'incidents/', 'recovery/', 'demo/', 'docs/', 'runs/night-20261219/', 'incidents/night-20261219/T04-s1/'];
  if (featured) routes.push(`incidents/${featured}`, `workflows/${featured}`);
  const found: string[] = [];
  for (const route of routes) if ((await fetch(origin + route)).status === 200) found.push(route);
  return found;
}

// Where the pages come from: a deployed origin, a static folder, or a Vercel output served locally.
async function target(arg: (name: string) => string | undefined): Promise<{ origin: string; mode: 'remote' | 'static' | 'vercel'; server: Server | null; temp: string }> {
  const remote = arg('--origin');
  if (remote) return { origin: remote.endsWith('/') ? remote : `${remote}/`, mode: 'remote', server: null, temp: '' };
  const dir = arg('--dir');
  let temp = '';
  let vercel = arg('--vercel') ? path.resolve(String(arg('--vercel'))) : '';
  if (!dir && !vercel) {
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-vercel-'));
    vercel = temp;
    buildVercelOutput({ root: process.cwd(), out: vercel });
  }
  const server = dir ? createSiteServer(path.resolve(dir)) : createVercelServer(vercel);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, mode: dir ? 'static' : 'vercel', server, temp };
}

async function main(argv: string[]): Promise<number> {
  const arg = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const { origin, mode, server, temp } = await target(arg);
  const data = await (await fetch(`${origin}data/site.json`)).json();
  const browser = await startBrowser();
  try {
    const { cdp, version } = await firstPage(browser);
    for (const domain of ['Page', 'Network', 'Runtime', 'Log']) await cdp.send(`${domain}.enable`);
    const results: PageResult[] = [];
    for (const route of await routesOf(origin, data)) {
      for (const view of WIDTHS) results.push(await checkPage(cdp, origin, route, view));
    }
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    const interactions: Array<{ name: string; problem: string | null }> = [];
    const checks = [...CHECKS, ...(mode === 'static' ? [STATIC_LAB_CHECK] : LAB_CHECKS)];
    for (const check of checks) {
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
      for (const [route, width] of [['', 1440], ['lab/', 1440], ['dashboard/', 1440], ['demo/', 1440], ['', 360], ['lab/', 360], ['lab/', 820]] as const) {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
        await open(cdp, origin + route);
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.resolve(shots, `site-${mode}-${route.replaceAll('/', '') || 'home'}-${width}.png`), Buffer.from(shot.data, 'base64'));
      }
    }
    cdp.close();
    const passed = results.every(r => r.problems.length === 0) && interactions.every(i => i.problem === null);
    for (const r of results) console.log(`${r.route || '/'} ${r.view}: ${r.reachedByTab} of ${r.focusable} focusable reached by Tab in ${r.tabStops} stops; ${r.problems.length ? r.problems.join('; ') : 'no problems'}`);
    for (const i of interactions) console.log(`${i.problem ? 'FAIL' : 'ok  '} ${i.name}${i.problem ? `: ${i.problem}` : ''}`);
    const out = arg('--out');
    if (out) {
      fs.mkdirSync(path.resolve(out), { recursive: true });
      fs.writeFileSync(path.resolve(out, `site-browser-${mode}.json`), `${JSON.stringify({ browser: version, mode, origin: mode === 'remote' ? origin : 'local', checkedAt: new Date().toISOString(), results, interactions, passed }, null, 2)}\n`);
    }
    console.log(passed ? `PASS ${version} (${mode})` : `FAIL ${version} (${mode})`);
    return passed ? 0 : 1;
  } finally {
    await stopBrowser(browser);
    if (server) await new Promise(r => server.close(r));
    if (temp) fs.rmSync(temp, { recursive: true, force: true });
  }
}

main(process.argv.slice(2)).then(code => { process.exitCode = code; }, err => { console.error(`error: ${(err as Error).message}`); process.exitCode = 1; });
