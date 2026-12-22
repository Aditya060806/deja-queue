// Supervisor-written helpers shared by the real-browser checks: start headless Edge or Chrome,
// talk to it over the DevTools protocol with Node's own WebSocket, press keys and read the page.
// No dependency beyond Node.
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type Json = any;

export const WIDTHS = [
  { name: 'phone', width: 360, height: 780, mobile: true },
  { name: 'zoom-200', width: 720, height: 900, mobile: false },
  { name: 'desktop', width: 1440, height: 900, mobile: false }
];

export function browserPath(): string {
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

export class Cdp {
  private nextId = 0;
  private readonly pending = new Map<number, { resolve: (v: Json) => void; reject: (e: Error) => void }>();
  private readonly listeners = new Set<(msg: Json) => void>();

  private constructor(private readonly ws: WebSocket) {
    ws.addEventListener('message', event => {
      const msg = JSON.parse(String(event.data));
      const waiting = msg.id === undefined ? undefined : this.pending.get(msg.id);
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

  on(listener: (msg: Json) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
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

export interface Browser { proc: ChildProcess; profile: string; port: number }

export async function startBrowser(): Promise<Browser> {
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

export async function stopBrowser(browser: Browser): Promise<void> {
  const exited = new Promise(r => browser.proc.once('exit', r));
  browser.proc.kill();
  await Promise.race([exited, new Promise(r => setTimeout(r, 2000))]);
  try {
    fs.rmSync(browser.profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  } catch (err) {
    // The browser can hold its profile a little after it exits. A leftover temporary folder does
    // not change the result of the check.
    console.error(`warning: the temporary browser profile could not be removed (${(err as NodeJS.ErrnoException).code}); delete it later`);
  }
}

export async function firstPage(browser: Browser): Promise<{ cdp: Cdp; version: string }> {
  const devtools = new URL(`http://127.0.0.1:${browser.port}/`);
  const version = await (await fetch(new URL('json/version', devtools))).json();
  const pages = await (await fetch(new URL('json/list', devtools))).json();
  const page = pages.find((t: Json) => t.type === 'page');
  return { cdp: await Cdp.connect(page.webSocketDebuggerUrl), version: String(version.Browser) };
}

export type KeyName = 'Tab' | 'Enter' | 'Escape' | 'ArrowDown' | 'ArrowUp' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End' | 'Space';
const CODES: Record<KeyName, number> = { Tab: 9, Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Home: 36, End: 35, Space: 32 };

export async function key(cdp: Cdp, name: KeyName, shift = false): Promise<void> {
  const keyName = name === 'Space' ? ' ' : name;
  const base = { key: keyName, code: name, windowsVirtualKeyCode: CODES[name], nativeVirtualKeyCode: CODES[name], modifiers: shift ? 8 : 0 };
  let text: string | undefined;
  if (name === 'Enter') text = '\r';
  else if (name === 'Space') text = ' ';
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...(text ? { text, unmodifiedText: text } : {}) });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  await new Promise(r => setTimeout(r, 40));
}

export async function typeText(cdp: Cdp, text: string): Promise<void> {
  await cdp.send('Input.insertText', { text });
  await new Promise(r => setTimeout(r, 60));
}

export async function evaluate<T = Json>(cdp: Cdp, expression: string): Promise<T> {
  const res = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (res.exceptionDetails) throw new Error(`page script failed: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description ?? ''}`);
  return res.result.value as T;
}

// A description of the focused element, and whether a sighted keyboard user can see it.
export const FOCUSED = `(() => {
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
    // A focusable scroll region taller than the screen below the sticky header, or wider than the
    // screen, cannot fit in it: it must cross the screen with its left edge on it (browsers centre a
    // focused element, so a region taller than the screen starts above it). Anything smaller must be
    // wholly on screen.
    inViewport: r.width > 0 && r.height > 0 && (r.height > innerHeight - 160 || r.width > innerWidth
      ? r.top < innerHeight && r.bottom > 0 && r.left >= -1 && r.left < innerWidth
      : r.top >= -1 && r.bottom <= innerHeight + 2 && r.left >= -1 && r.right <= innerWidth + 2)
  };
})()`;

// Every element the Tab key should reach, in document order. Content of a closed details element
// or a hidden panel is not rendered, so it is not expected.
export const EXPECTED = `[...document.querySelectorAll('a[href], button, select, summary, input, textarea, [tabindex]')]
  .filter(el => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length > 0)
  // A radio group is one Tab stop, its checked button; the arrow keys move inside the group.
  .filter(el => !(el.type === 'radio' && !el.checked && el.form && [...el.form.elements].some(o => o.type === 'radio' && o.name === el.name && o.checked)))
  .map(el => { const parts = []; let n = el; while (n && n !== document.body) { const p = n.parentElement; if (!p) break; parts.unshift([...p.children].indexOf(n)); n = p; } return parts.join('.'); })`;
