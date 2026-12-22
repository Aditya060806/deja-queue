// Supervisor-written: takes the README and submission screenshots from a deployed site, in a fresh
// headless Edge or Chrome profile with no account, extension or stored data, so every image is the
// browser's own rendering of the published pages. The lab image is taken after the site's server
// has just run T03 on the original worker and then the repair test, for this capture.
//
//   node --import tsx tests/browser/screenshots.ts --origin https://deja-queue.vercel.app/ --out docs/images
//
// It writes PNG files, and a JPEG for the page with a photograph, prints what each one shows, and stops at the first page that fails to
// render what the caption promises. It is not part of npm test, because it needs a browser and the
// network.
import fs from 'node:fs';
import path from 'node:path';
import { Cdp, Json, evaluate, firstPage, startBrowser, stopBrowser } from './cdp.js';

interface View { width: number; height: number; scale: number; mobile: boolean }
const DESKTOP: View = { width: 1440, height: 900, scale: 1, mobile: false };
const PHONE: View = { width: 390, height: 844, scale: 2, mobile: true };

interface Shot {
  file: string;
  route: string;
  view: View;
  // PNG keeps text sharp; a page with a photograph is smaller as a JPEG at the same size.
  format?: 'png' | 'jpeg';
  // Runs in the page before the capture: interacts, scrolls, and returns a short description of
  // what is on screen, or throws when the page does not show what the image is for.
  prepare?: (cdp: Cdp) => Promise<string>;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function open(cdp: Cdp, url: string, view: View): Promise<void> {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: view.width, height: view.height, deviceScaleFactor: view.scale, mobile: view.mobile });
  // Leave the page first: a navigation that only changes the hash fires no load event.
  const blank = cdp.once('Page.loadEventFired');
  await cdp.send('Page.navigate', { url: 'about:blank' });
  await blank;
  const loaded = cdp.once('Page.loadEventFired', 30_000);
  await cdp.send('Page.navigate', { url });
  await loaded;
  await evaluate(cdp, 'document.fonts.ready.then(() => true)');
  await sleep(800);
}

async function scrollTo(cdp: Cdp, selector: string, offset = 24): Promise<void> {
  const found = await evaluate<boolean>(cdp, `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false;
    window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + window.scrollY - ${offset})); return true; })()`);
  if (!found) throw new Error(`nothing matches ${selector}`);
  await sleep(400);
}

const text = (cdp: Cdp, selector: string) => evaluate<string>(cdp, `document.querySelector(${JSON.stringify(selector)})?.textContent?.replace(/\\s+/g, ' ').trim() ?? ''`);

// Clicks a lab button and waits until the server's fresh answer is drawn.
async function labRun(cdp: Cdp, selector: string): Promise<Json> {
  const before = await evaluate<string | null>(cdp, "document.querySelector('[data-lab-result]')?.dataset.executionId ?? null");
  await evaluate(cdp, `document.querySelector(${JSON.stringify(selector)}).click()`);
  const until = Date.now() + 90_000;
  while (Date.now() < until) {
    await sleep(250);
    const r = await evaluate<Json>(cdp, `(() => { const r = document.querySelector('[data-lab-result]'); const t = s => document.querySelector(s)?.textContent?.trim() ?? null;
      return { busy: document.querySelector('[data-lab-results]')?.getAttribute('aria-busy'), error: t('[data-lab-error]'), id: r?.dataset.executionId ?? null,
        original: t('[data-lab-invoices="original"]'), candidate: t('[data-lab-invoices="candidate"]') }; })()`);
    if (r.error) throw new Error(`the lab answered: ${r.error}`);
    if (r.busy === 'false' && r.id && r.id !== before) return r;
  }
  throw new Error(`${selector} did not finish within 90 s`);
}

const SHOTS: Shot[] = [
  { file: 'landing.jpg', route: '', view: DESKTOP, format: 'jpeg', prepare: async cdp => {
    const counts = await evaluate<string>(cdp, "[...document.querySelectorAll('[data-count]')].map(e => e.dataset.count + '=' + e.textContent).join(', ')");
    if (counts !== 'original=2, candidate=1') throw new Error(`the hero shows ${counts}`);
    if (await text(cdp, '[data-open-setup]') !== 'Begin setup') throw new Error('the welcome page is missing its setup action');
    return `the landing page: ${counts}`;
  } },
  { file: 'setup-guide.png', route: '#setup', view: DESKTOP, prepare: async cdp => {
    const state = await evaluate<Json>(cdp, "({ open: document.querySelector('#setup')?.open, progress: document.querySelector('[data-setup-progress]')?.value, total: document.querySelector('[data-setup-progress]')?.max, next: document.querySelector('[data-setup-next]')?.textContent })");
    if (!state.open || state.progress !== 1 || state.total !== 6 || state.next !== 'Continue') throw new Error(`the setup opens with ${JSON.stringify(state)}`);
    return 'the full-screen setup guide at step 1 of 6, with local tool-check commands';
  } },
  { file: 'dashboard.png', route: 'dashboard/#shift-20261221', view: DESKTOP, prepare: async cdp => {
    const chosen = await evaluate<string>(cdp, "document.getElementById('campaign')?.value ?? ''");
    if (chosen !== 'shift-20261221') throw new Error(`the campaign switch shows ${chosen}`);
    await sleep(1200);
    return `the command center on ${chosen}: ${await text(cdp, '[data-switch-panel="shift-20261221"] h2')}`;
  } },
  { file: 'workflow-explorer.png', route: 'workflows/shift-20261221/T03-s1/#node-tirion', view: DESKTOP, prepare: async cdp => {
    const selected = await evaluate<string>(cdp, "document.querySelector('[role=tab][aria-selected=true]')?.textContent?.trim() ?? ''");
    if (!/Tirion/.test(selected)) throw new Error(`the selected step is ${selected}`);
    return `the workflow explorer with the step "${selected}" selected`;
  } },
  { file: 'lab-before.png', route: 'lab/', view: DESKTOP, prepare: async cdp => {
    const state = await evaluate<string>(cdp, "document.querySelector('input[name=scenario]:checked')?.value + ' seed ' + document.getElementById('lab-seed').value");
    if (state !== 'T03 seed 1') throw new Error(`the lab starts on ${state}`);
    return `the lab before any run: ${state}, candidate ${await evaluate<string>(cdp, "document.getElementById('lab-candidate').selectedOptions[0].textContent")}`;
  } },
  { file: 'lab-repair-result.png', route: 'lab/', view: DESKTOP, prepare: async cdp => {
    const experiment = await labRun(cdp, '[data-lab-action="experiment"]');
    if (experiment.original !== '2') throw new Error(`the experiment left ${experiment.original} invoices`);
    const repair = await labRun(cdp, '[data-lab-action="repair"]');
    if (repair.original !== '2' || repair.candidate !== '1') throw new Error(`the repair test left ${repair.original} and ${repair.candidate}`);
    await scrollTo(cdp, '[data-lab-result]');
    return `the lab after a fresh run: experiment ${experiment.id} left ${experiment.original} invoices; repair test ${repair.id} left ${repair.original} on the original and ${repair.candidate} on the candidate`;
  } },
  { file: 'incident-receipt.png', route: 'incidents/shift-20261221/T03-s1/', view: DESKTOP, prepare: async cdp => {
    const heading = await evaluate<string>(cdp, "[...document.querySelectorAll('h2')].find(h => /Independent controls/.test(h.textContent))?.id || ''");
    await evaluate(cdp, "[...document.querySelectorAll('h2')].find(h => /Independent controls/.test(h.textContent)).setAttribute('data-shot', '')");
    await scrollTo(cdp, '[data-shot]');
    const sonar = await evaluate<boolean>(cdp, "(() => { const h = [...document.querySelectorAll('h2')].find(h => /SonarQube Cloud/.test(h.textContent)); return !!h && h.getBoundingClientRect().top < innerHeight - 120; })()");
    if (!sonar) throw new Error('the SonarQube Cloud section is not on screen with the controls');
    return `the incident receipt of shift-20261221 T03-s1: the independent controls and SonarQube Cloud${heading ? ` (#${heading})` : ''}`;
  } },
  { file: 'recovery-explorer.png', route: 'recovery/', view: DESKTOP, prepare: async cdp => `the recovery explorer: ${await text(cdp, 'main h2')}` },
  { file: 'morning-report.png', route: 'runs/night-20261219/report.html', view: DESKTOP, prepare: async cdp => {
    const headline = await text(cdp, 'h1');
    if (!/Good morning/.test(headline)) throw new Error(`the report opens with ${headline}`);
    return `the morning report of night-20261219: ${headline}`;
  } },
  { file: 'tirion-session.png', route: 'runs/tirion-sessions/sess_bbfbd3085cfbf0ca.html', view: DESKTOP, prepare: async cdp => {
    const title = await evaluate<string>(cdp, 'document.title');
    if (!/sess_bbfbd3085cfbf0ca/.test(title)) throw new Error(`the session record is titled ${title}`);
    return `Tirion's own record of the session that wrote the lab page: ${title}`;
  } },
  { file: 'dashboard-mobile.png', route: 'dashboard/', view: PHONE, prepare: async cdp => {
    const width = await evaluate<number>(cdp, 'document.documentElement.scrollWidth');
    if (width > PHONE.width + 1) throw new Error(`the page is ${width}px wide on a ${PHONE.width}px phone`);
    return `the command center on a ${PHONE.width}x${PHONE.height} phone`;
  } }
];

async function main(argv: string[]): Promise<number> {
  const arg = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const origin = arg('--origin');
  const out = arg('--out');
  if (!origin || !out) {
    console.error('usage: screenshots --origin URL --out DIR');
    return 2;
  }
  const base = origin.endsWith('/') ? origin : `${origin}/`;
  fs.mkdirSync(path.resolve(out), { recursive: true });
  const browser = await startBrowser();
  try {
    const { cdp, version } = await firstPage(browser);
    for (const domain of ['Page', 'Runtime']) await cdp.send(`${domain}.enable`);
    // Charts and transitions settle at once, so each image shows the final state.
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: 'dark' }] });
    console.log(`${version}, fresh profile, ${base}`);
    for (const shot of SHOTS) {
      await open(cdp, base + shot.route, shot.view);
      const what = shot.prepare ? await shot.prepare(cdp) : shot.route;
      const format = shot.format ?? 'png';
      const image = await cdp.send('Page.captureScreenshot', { format, ...(format === 'jpeg' ? { quality: 88 } : {}), captureBeyondViewport: false });
      const file = path.resolve(out, shot.file);
      fs.writeFileSync(file, Buffer.from(image.data, 'base64'));
      console.log(`${shot.file} (${shot.view.width}x${shot.view.height} at ${shot.view.scale}x, ${Math.round(fs.statSync(file).size / 1024)} KB): ${what}`);
    }
    return 0;
  } catch (err) {
    console.error(`FAIL ${(err as Error).message}`);
    return 1;
  } finally {
    await stopBrowser(browser);
  }
}

process.exitCode = await main(process.argv.slice(2));
