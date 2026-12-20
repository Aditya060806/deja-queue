// T15 in a real browser, supervisor-written. Opens a saved morning report in headless Edge or
// Chrome through the DevTools protocol, with no dependency beyond Node: it walks the page with the
// Tab key at phone, 200%-zoom and desktop widths, operates every kind of control from the keyboard,
// records any network request, and with --shots saves two screenshots per width: the screen after
// the walk, and the whole page.
//
//   node --import tsx tests/browser/report-browser.ts --run night-20261219 [--out DIR] [--shots DIR]
//
// It is not part of npm test, because CI machines may not have a browser.
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

type Json = any;

const WIDTHS = [
  { name: 'phone', width: 360, height: 780, mobile: true },
  { name: 'zoom-200', width: 720, height: 900, mobile: false },
  { name: 'desktop', width: 1440, height: 900, mobile: false }
];

function browserPath(): string {
  const candidates = [
    process.env.DQ_BROWSER_PATH,
    path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    '/usr/bin/microsoft-edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter((p): p is string => Boolean(p));
  const found = candidates.find(p => path.isAbsolute(p) && fs.existsSync(p));
  if (!found) throw new Error('No Edge or Chrome found; set DQ_BROWSER_PATH to its absolute path');
  return found;
}

class Cdp {
  private nextId = 0;
  private pending = new Map<number, { resolve: (v: Json) => void; reject: (e: Error) => void }>();
  private listeners = new Set<(msg: Json) => void>();

  private constructor(private ws: WebSocket) {
    ws.addEventListener('message', event => {
      const msg = JSON.parse(String(event.data));
      const waiting = msg.id !== undefined ? this.pending.get(msg.id) : undefined;
      if (waiting) {
        this.pending.delete(msg.id);
        if (msg.error) waiting.reject(new Error(`${msg.error.message}`));
        else waiting.resolve(msg.result);
      } else {
        for (const listener of this.listeners) listener(msg);
      }
    });
  }

  static async connect(url: string): Promise<Cdp> {
    const ws = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener('open', () => resolve(), { once: true });
      ws.addEventListener('error', () => reject(new Error('could not connect to the browser')), { once: true });
    });
    return new Cdp(ws);
  }

  send(method: string, params: Json = {}): Promise<Json> {
    const id = ++this.nextId;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  on(listener: (msg: Json) => void): void {
    this.listeners.add(listener);
  }

  once(method: string, timeoutMs = 20_000): Promise<Json> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.listeners.delete(listener);
        reject(new Error(`timed out waiting for ${method}`));
      }, timeoutMs);
      const listener = (msg: Json) => {
        if (msg.method !== method) return;
        clearTimeout(timer);
        this.listeners.delete(listener);
        resolve(msg.params);
      };
      this.listeners.add(listener);
    });
  }

  close(): void {
    this.ws.close();
  }
}

async function startBrowser(): Promise<{ proc: ChildProcess; profile: string; port: number }> {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-browser-'));
  const proc = spawn(browserPath(), [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
    '--no-default-browser-check', '--disable-background-networking', '--disable-component-update',
    '--disable-sync', '--disable-extensions', '--no-pings', '--hide-scrollbars', 'about:blank'
  ], { stdio: 'ignore', windowsHide: true });
  const portFile = path.join(profile, 'DevToolsActivePort');
  const started = Date.now();
  while (!fs.existsSync(portFile) || fs.readFileSync(portFile, 'utf8').trim() === '') {
    if (Date.now() - started > 30_000) throw new Error('the browser did not open its DevTools port');
    await new Promise(r => setTimeout(r, 200));
  }
  const port = Number(fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0]);
  return { proc, profile, port };
}

async function key(cdp: Cdp, name: 'Tab' | 'Enter' | 'ArrowDown' | 'ArrowUp' | 'Space', shift = false): Promise<void> {
  const codes = { Tab: 9, Enter: 13, ArrowDown: 40, ArrowUp: 38, Space: 32 };
  const keyName = name === 'Space' ? ' ' : name;
  const base = { key: keyName, code: name, windowsVirtualKeyCode: codes[name], nativeVirtualKeyCode: codes[name], modifiers: shift ? 8 : 0 };
  const text = name === 'Enter' ? '\r' : name === 'Space' ? ' ' : undefined;
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...(text ? { text, unmodifiedText: text } : {}) });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  await new Promise(r => setTimeout(r, 40));
}

async function evaluate<T = Json>(cdp: Cdp, expression: string): Promise<T> {
  const res = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (res.exceptionDetails) throw new Error(`page script failed: ${res.exceptionDetails.text}`);
  return res.result.value as T;
}

// A description of the focused element, and whether a sighted keyboard user can see it.
const FOCUSED = `(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const r = el.getBoundingClientRect();
  const s = getComputedStyle(el);
  const label = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '').replace(/\\s+/g, ' ').trim().slice(0, 60);
  return {
    tag: el.tagName.toLowerCase(), id: el.id || null, label,
    path: (() => { const parts = []; let n = el; while (n && n !== document.body) { const p = n.parentElement; if (!p) break; parts.unshift([...p.children].indexOf(n)); n = p; } return parts.join('.'); })(),
    focusVisible: el.matches(':focus-visible'),
    outline: s.outlineStyle + ' ' + s.outlineWidth,
    inViewport: r.width > 0 && r.height > 0 && r.top >= -1 && r.bottom <= innerHeight + 1 && r.left >= -1 && r.right <= innerWidth + 1
  };
})()`;

// Every element the Tab key should reach, in document order. Content of a closed details element
// is not rendered, so it is not expected.
const EXPECTED = `[...document.querySelectorAll('a[href], button, select, summary, input, textarea, [tabindex]')]
  .filter(el => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length > 0)
  .map(el => { const parts = []; let n = el; while (n && n !== document.body) { const p = n.parentElement; if (!p) break; parts.unshift([...p.children].indexOf(n)); n = p; } return parts.join('.'); })`;

async function checkWidth(cdp: Cdp, url: string, view: (typeof WIDTHS)[number], shotPath: string | null) {
  const requests: string[] = [];
  cdp.on(msg => {
    if (msg.method === 'Network.requestWillBeSent' && !String(msg.params.request.url).startsWith('file:')) requests.push(String(msg.params.request.url).slice(0, 80));
  });
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: view.width, height: view.height, deviceScaleFactor: 1, mobile: view.mobile });
  const loaded = cdp.once('Page.loadEventFired');
  await cdp.send('Page.navigate', { url });
  await loaded;

  const problems: string[] = [];
  const overflow = await evaluate<number>(cdp, 'document.documentElement.scrollWidth - innerWidth');
  if (overflow > 1) problems.push(`the page is ${overflow}px wider than the viewport`);

  const expected = await evaluate<string[]>(cdp, EXPECTED);
  const visited: Json[] = [];
  for (let i = 0; i < expected.length + 3; i++) {
    await key(cdp, 'Tab');
    const focused = await evaluate(cdp, FOCUSED);
    if (!focused) break;
    if (visited.length > 0 && focused.path === visited[0].path) break;
    visited.push(focused);
  }
  const order = visited.map(v => v.path);
  const missing = expected.filter(p => !order.includes(p));
  if (missing.length) problems.push(`${missing.length} focusable element(s) never reached by Tab`);
  if (order.join() !== expected.slice(0, order.length).join()) problems.push('the Tab order is not the document order');
  for (const v of visited) {
    if (!v.focusVisible) problems.push(`no visible focus on ${v.tag} "${v.label}"`);
    if (!/^(solid|dotted|dashed|double|auto) [2-9]/.test(v.outline) && !/^auto/.test(v.outline)) problems.push(`thin or no outline on ${v.tag} "${v.label}": ${v.outline}`);
    if (!v.inViewport) problems.push(`${v.tag} "${v.label}" is outside the viewport when focused`);
  }
  // Shift+Tab walks back to the previous control.
  await key(cdp, 'Tab', true);
  const back = await evaluate(cdp, FOCUSED);
  if (visited.length > 1 && back?.path !== visited.at(-1)?.path && back?.path !== visited.at(-2)?.path) problems.push('Shift+Tab did not move focus back');

  // Operate each kind of control from the keyboard.
  const actions: Record<string, string> = {};
  const hasFilter = await evaluate<boolean>(cdp, "!!document.getElementById('verdict-filter')");
  if (hasFilter) {
    await evaluate(cdp, "document.getElementById('verdict-filter').focus()");
    const before = await evaluate<string>(cdp, "document.getElementById('showing').textContent");
    await key(cdp, 'ArrowDown');
    // The arrow must change the filter, and the page must show exactly the rows with that status.
    // When every case has one status, filtering by it rightly shows them all.
    const after = await evaluate<{ value: string; showing: string; expected: string }>(cdp, `(() => {
      const s = document.getElementById('verdict-filter');
      const rows = [...document.querySelectorAll('#experiments tbody tr[data-verdict]')];
      const shown = rows.filter(r => !r.hidden);
      const right = shown.every(r => r.getAttribute('data-verdict') === s.value) && shown.length === rows.filter(r => r.getAttribute('data-verdict') === s.value).length;
      return { value: s.value, showing: document.getElementById('showing').textContent, expected: right ? 'Showing ' + shown.length + ' of ' + rows.length : 'rows do not match the filter' };
    })()`);
    await key(cdp, 'ArrowUp');
    const restored = await evaluate<string>(cdp, "document.getElementById('showing').textContent");
    actions.filter = `${before} -> ${after.showing} | ${after.value} -> ${restored}`;
    if (after.value === 'ALL' || after.showing !== after.expected || restored !== before) problems.push(`the status filter did not respond to the arrow keys: ${actions.filter}`);
  }
  const summaryToggled = await evaluate<boolean | null>(cdp, `(() => { const s = document.querySelector('details > summary'); if (!s) return null; s.focus(); return s.parentElement.open; })()`);
  if (summaryToggled !== null) {
    await key(cdp, 'Enter');
    const now = await evaluate<boolean>(cdp, "document.querySelector('details > summary').parentElement.open");
    actions.details = `open ${summaryToggled} -> ${now}`;
    if (now === summaryToggled) problems.push('Enter on a summary did not toggle its details');
    await key(cdp, 'Enter');
  }
  const copy = await evaluate<string | null>(cdp, `(() => { const b = document.querySelector('button[data-copy]'); if (!b) return null; b.focus(); return b.textContent; })()`);
  if (copy !== null) {
    await key(cdp, 'Enter');
    await new Promise(r => setTimeout(r, 200));
    const label = await evaluate<string>(cdp, "document.querySelector('button[data-copy]').textContent");
    actions.copy = `${copy} -> ${label}`;
    if (label === copy) problems.push('Enter on the Copy button did nothing');
  }
  const jump = await evaluate<string | null>(cdp, `(() => { const a = document.querySelector('nav a[href^="#"]'); if (!a) return null; scrollTo(0, 0); a.focus(); return a.getAttribute('href'); })()`);
  if (jump) {
    await key(cdp, 'Enter');
    await new Promise(r => setTimeout(r, 200));
    const landed = await evaluate<Json>(cdp, `(() => { const t = document.querySelector(${JSON.stringify(jump)}); const r = t.getBoundingClientRect(); return { hash: location.hash, top: Math.round(r.top) }; })()`);
    actions.jump = `${jump} -> hash ${landed.hash}, target top ${landed.top}px`;
    if (landed.hash !== jump || landed.top > view.height / 2 || landed.top < -view.height) problems.push(`the ${jump} link did not bring its section into view`);
  }
  if (requests.length) problems.push(`the page made ${requests.length} network request(s): ${requests.join(', ')}`);

  if (shotPath) {
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(shotPath), { recursive: true });
    fs.writeFileSync(shotPath, Buffer.from(shot.data, 'base64'));
    // The whole page as well, for reviewing the layout below the first screen.
    const metrics = await cdp.send('Page.getLayoutMetrics');
    const size = metrics.cssContentSize ?? metrics.contentSize;
    const whole = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 } });
    fs.writeFileSync(shotPath.replace(/\.png$/, '-page.png'), Buffer.from(whole.data, 'base64'));
  }
  return { view: `${view.name} ${view.width}x${view.height}`, focusable: expected.length, reachedByTab: visited.length, tabOrder: visited.map(v => `${v.tag}:${v.label}`), actions, networkRequests: requests.length, problems };
}

async function main(argv: string[]): Promise<number> {
  const arg = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const runId = arg('--run');
  if (!runId || !/^[A-Za-z0-9_-]{1,64}$/.test(runId)) {
    console.error('usage: report-browser --run ID [--out DIR] [--shots DIR]');
    return 2;
  }
  const report = path.resolve('runs', runId, 'report.html');
  if (!fs.existsSync(report)) {
    console.error(`No report at runs/${runId}/report.html; run npm run report first`);
    return 1;
  }
  const { proc, profile, port } = await startBrowser();
  try {
    const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const page = pages.find((t: Json) => t.type === 'page');
    const cdp = await Cdp.connect(page.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const shots = arg('--shots');
    const results = [];
    for (const view of WIDTHS) {
      results.push(await checkWidth(cdp, pathToFileURL(report).href, view, shots ? path.resolve(shots, `report-${runId}-${view.width}.png`) : null));
    }
    cdp.close();
    const summary = {
      check: 'T15 in a real browser: keyboard, narrow widths, offline',
      report: `runs/${runId}/report.html`,
      browser: String(version.Browser),
      checkedAt: new Date().toISOString(),
      offline: 'the browser was set offline before the page loaded',
      results,
      passed: results.every(r => r.problems.length === 0)
    };
    const out = arg('--out');
    if (out) {
      fs.mkdirSync(path.resolve(out), { recursive: true });
      fs.writeFileSync(path.resolve(out, `report-browser-${runId}.json`), `${JSON.stringify(summary, null, 2)}\n`);
    }
    for (const r of results) {
      console.log(`${r.view}: ${r.reachedByTab} of ${r.focusable} focusable elements reached by Tab; ${r.networkRequests} network requests; ${r.problems.length ? r.problems.join('; ') : 'no problems'}`);
      for (const [name, what] of Object.entries(r.actions)) console.log(`  ${name}: ${what}`);
    }
    console.log(summary.passed ? `PASS ${summary.browser}` : `FAIL ${summary.browser}`);
    return summary.passed ? 0 : 1;
  } finally {
    const exited = new Promise(r => proc.once('exit', r));
    proc.kill();
    await Promise.race([exited, new Promise(r => setTimeout(r, 2000))]);
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    } catch (err) {
      // The browser can hold its profile a little after it exits. A leftover temporary folder does
      // not change the result of the check.
      console.error(`warning: the temporary browser profile could not be removed (${(err as NodeJS.ErrnoException).code}); delete it later`);
    }
  }
}

main(process.argv.slice(2)).then(code => { process.exitCode = code; }, err => { console.error(`error: ${(err as Error).message}`); process.exitCode = 1; });
