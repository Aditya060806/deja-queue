import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildSite } from '../src/site/build.js';
import type { SiteData } from '../src/site/data.js';

// Supervisor-written acceptance tests for the website build: every route exists, every link and
// asset resolves inside the build, nothing private leaks, and the manifest is what the pages show.

const AT = '2026-12-21T12:00:00.000Z';
const REV = '0123456789abcdef0123456789abcdef01234567';
let out = '';
let built: { pages: string[]; data: SiteData } | null = null;
function site(): { pages: string[]; data: SiteData } {
  if (!built) {
    out = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-dist-'));
    built = buildSite({ root: process.cwd(), out, generatedAt: AT, revision: REV });
  }
  return built;
}
function read(rel: string): string {
  return fs.readFileSync(path.join(out, rel), 'utf8');
}
function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}
function links(html: string): string[] {
  return [...html.matchAll(/\s(?:href|src)="([^"]+)"/g)].map(m => m[1].replaceAll('&amp;', '&'));
}
process.on('exit', () => {
  if (out) fs.rmSync(out, { recursive: true, force: true });
});

test('the build writes every route, asset and copied evidence file', () => {
  const { pages, data } = site();
  for (const rel of ['index.html', 'lab/index.html', 'live/index.html', 'dashboard/index.html', 'workflows/index.html', 'runs/index.html', 'incidents/index.html', 'recovery/index.html', 'demo/index.html', 'docs/index.html', '404.html', 'assets/site.css', 'assets/site.js', 'assets/player.js', 'assets/lab.js', 'data/site.json', '.nojekyll']) {
    assert.ok(fs.existsSync(path.join(out, rel)), `writes ${rel}`);
  }
  for (const run of data.runs) {
    assert.ok(fs.existsSync(path.join(out, 'runs', run.id, 'index.html')), `a page for run ${run.id}`);
    for (const file of run.files) assert.ok(fs.existsSync(path.join(out, 'runs', run.id, file)), `copies runs/${run.id}/${file}`);
  }
  for (const c of data.cases) {
    assert.ok(fs.existsSync(path.join(out, 'incidents', c.runId, c.caseId, 'index.html')), `an incident page for ${c.runId}/${c.caseId}`);
    if (c.batchId) assert.ok(fs.existsSync(path.join(out, 'workflows', c.runId, c.caseId, 'index.html')), `a workflow page for ${c.runId}/${c.caseId}`);
  }
  const written = walk(out).map(f => path.relative(out, f).replaceAll('\\', '/')).filter(f => f.endsWith('.html') && !/^runs\/[^/]+\/(?!index\.html$)/.test(f)).sort();
  assert.deepStrictEqual([...pages].sort(), written, 'pages lists every generated page and nothing else');
});

test('every page has one h1, its own title, the shell, and no inline style or script', () => {
  const titles = new Set<string>();
  for (const rel of site().pages) {
    const html = read(rel);
    assert.strictEqual([...html.matchAll(/<h1[\s>]/g)].length, 1, `${rel} has one h1`);
    const title = /<title>([^<]+)<\/title>/.exec(html)?.[1] ?? '';
    assert.ok(title.endsWith(' · Déjà Queue'), `${rel} has a title`);
    assert.ok(!titles.has(title), `${rel} has its own title (${title})`);
    titles.add(title);
    assert.match(html, /<main id="main" tabindex="-1">/, `${rel} has the shell`);
    assert.doesNotMatch(html, /\sstyle="|<style[\s>]|\son[a-z]+="|<script(?![^>]*\ssrc=)(?![^>]*type="application\/json")/, `${rel} has no inline style or script`);
  }
});

test('every internal link and asset resolves to a file of the build', () => {
  const missing: string[] = [];
  for (const rel of site().pages) {
    const html = read(rel);
    const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
    for (const link of links(html)) {
      if (/^(https:|mailto:|data:)/.test(link)) continue;
      assert.doesNotMatch(link, /^http:/, `${rel} links over plain http: ${link}`);
      if (link.startsWith('#')) {
        if (link.length > 1 && !ids.has(link.slice(1)) && !/^#(step|node|attempt)-/.test(link)) missing.push(`${rel} -> ${link}`);
        continue;
      }
      if (rel === '404.html') {
        assert.ok(link.startsWith('/'), `404.html links from the site root: ${link}`);
        continue;
      }
      const target = decodeURIComponent(link.split('#')[0].split('?')[0]);
      let file = path.resolve(path.dirname(path.join(out, rel)), target);
      if (target.endsWith('/') || target === '') file = path.join(file, 'index.html');
      if (!fs.existsSync(file)) missing.push(`${rel} -> ${link}`);
    }
  }
  assert.deepStrictEqual(missing, []);
});

test('external links go only to the project\'s own places', () => {
  const allowed = /^https:\/\/(github\.com\/Aditya060806(\/deja-queue)?([/#?]|$)|sonarcloud\.io\/|www\.wemakedevs\.org\/|tirioncode\.com\/|github\.com\/future-agi\/omega)/;
  for (const rel of site().pages) {
    for (const link of links(read(rel))) {
      if (link.startsWith('https:')) assert.match(link, allowed, `${rel} links ${link}`);
    }
  }
});

test('nothing in the build holds a key, a local path or a personal name', () => {
  const secret = /AIza[0-9A-Za-z_-]{30,}|AQ\.[0-9A-Za-z_-]{40,}|gh[pousr]_[0-9A-Za-z]{30,}|sq[pua]_[0-9a-f]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/;
  const local = /(?<![A-Za-z0-9])[A-Za-z]:(\\\\|\\|\/)[A-Za-z0-9._ -]|\/home\/[^/\s"]+\/|\/Users\/[^/\s"]+\/|AppData/;
  // This machine's own folders, in both slash directions, read at test time rather than written here.
  const folders = [os.homedir(), process.cwd(), process.env.DQ_CANDIDATE_ROOT ?? ''].filter(p => p.length > 3);
  const machine = [...new Set(folders.flatMap(p => [p, p.replaceAll('\\', '/')]))].map(s => s.toLowerCase());
  const hits: string[] = [];
  site();
  for (const file of walk(out)) {
    const text = fs.readFileSync(file, 'utf8');
    const m = secret.exec(text) ?? local.exec(text);
    if (m) hits.push(`${path.relative(out, file)}: ${m[0]}`);
    const lower = text.toLowerCase();
    for (const name of machine) if (lower.includes(name)) hits.push(`${path.relative(out, file)}: a local name`);
  }
  assert.deepStrictEqual(hits, []);
});

test('the published manifest is the data the pages were built from', () => {
  const { data } = site();
  const manifest = JSON.parse(read('data/site.json'));
  assert.deepStrictEqual(manifest, JSON.parse(JSON.stringify(data)));
  assert.strictEqual(manifest.generatedAt, AT);
  assert.strictEqual(manifest.revision, REV);
  assert.match(read('index.html'), new RegExp(`data-fact="rejectedAttempts">${data.totals.rejectedAttempts}<`));
});

test('the Morning Edition includes every qualifying shift and genuine slot verdict', () => {
  const { data } = site();
  const html = read('morning-report/index.html');
  const qualifying = data.runs.filter(run => run.kind === 'shift' && run.model?.shift && (run.model.timeline.elapsedMinutes ?? 0) >= 360);
  const slots = qualifying.flatMap(run => run.model!.shift!.slotList);
  assert.equal([...html.matchAll(/class="mr-edition"/g)].length, qualifying.length);
  assert.equal([...html.matchAll(/class="mr-slot /g)].length, slots.length);
  assert.equal([...html.matchAll(/class="mr-slot bad"/g)].length, slots.filter(slot => slot.status === 'failed').length);
  for (const run of qualifying) assert.ok(html.includes(`../runs/${run.id}/report.html`));
});

test('the not-found page can use the address the site is served from', () => {
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-dist-'));
  try {
    buildSite({ root: process.cwd(), out: other, generatedAt: AT, revision: REV, base: '/deja-queue/' });
    const html = fs.readFileSync(path.join(other, '404.html'), 'utf8');
    assert.match(html, /href="\/deja-queue\/assets\/site\.css"/);
    assert.match(fs.readFileSync(path.join(other, 'dashboard', 'index.html'), 'utf8'), /href="\.\.\/assets\/site\.css"/, 'other pages stay relative');
  } finally {
    fs.rmSync(other, { recursive: true, force: true });
  }
});

test('the command line refuses to publish evidence with problems', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-site-'));
  const dest = path.join(root, 'dist');
  try {
    fs.mkdirSync(path.join(root, 'runs', 'broken-20261221', 'cases', 'T03-s1'), { recursive: true });
    fs.writeFileSync(path.join(root, 'runs', 'broken-20261221', 'cases', 'T03-s1', 'receipt.json'), '{ damaged');
    const res = spawnSync(process.execPath, ['--import', 'tsx', 'src/site/build.ts', '--root', root, '--out', dest], { encoding: 'utf8' });
    assert.strictEqual(res.status, 1, res.stdout + res.stderr);
    assert.match(res.stderr, /runs\/broken-20261221\/cases\/T03-s1\/receipt\.json/);
    const ok = spawnSync(process.execPath, ['--import', 'tsx', 'src/site/build.ts', '--root', root, '--out', dest, '--allow-problems'], { encoding: 'utf8' });
    assert.strictEqual(ok.status, 0, ok.stdout + ok.stderr);
    assert.ok(fs.existsSync(path.join(dest, 'index.html')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Vercel and GitHub Pages serve the same site; Vercel adds the lab\'s API', () => {
  // Since 22 December Vercel builds with the Build Output API (src/deploy/vercel.ts): the same
  // site in static/, the lab function, and the routes and headers in config.json, which
  // tests/lab-vercel.test.ts checks. vercel.json only names the commands.
  const vercel = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));
  assert.deepStrictEqual(vercel, { $schema: 'https://openapi.vercel.sh/vercel.json', framework: null, installCommand: 'npm ci', buildCommand: 'npm run build:vercel' });
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.strictEqual(pkg.scripts['build:vercel'], 'node --import tsx src/deploy/vercel.ts --out .vercel/output');
  assert.strictEqual(pkg.scripts['preview:vercel'], 'node scripts/serve-vercel.mjs .vercel/output');
  assert.strictEqual(pkg.scripts['build:site'], 'node --import tsx src/site/build.ts --out dist');
  assert.strictEqual(pkg.scripts['preview:site'], 'node scripts/serve-site.mjs dist');
  assert.strictEqual(pkg.engines?.node, '24.x');
  const pages = fs.readFileSync('.github/workflows/pages.yml', 'utf8');
  assert.match(pages, /npm ci/);
  assert.match(pages, /npm run build:site -- --base \/deja-queue\//);
  assert.match(pages, /path: dist/);
  assert.match(pages, /'src\/site\/\*\*'/);
});
