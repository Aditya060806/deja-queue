// Builds the public report preview for GitHub Pages: a copy of runs/ and one index page that links
// every run's morning report. Nothing here is generated from a model; the index only reads each run's
// NOTE.md title and report.json headline. Usage: node scripts/build-pages.mjs <outDir>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = 'https://github.com/Aditya060806/deja-queue';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(process.argv[2] ?? '_site');
const runs = path.join(root, 'runs');

const esc = value => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function noteTitle(dir) {
  const file = path.join(dir, 'NOTE.md');
  if (!fs.existsSync(file)) return null;
  const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).find(l => l.startsWith('# '));
  return line ? line.slice(2).trim() : null;
}

// Runs, newest first by the date in their name, then by name.
const entries = fs.readdirSync(runs, { withFileTypes: true })
  .filter(e => e.isDirectory())
  .map(e => {
    const dir = path.join(runs, e.name);
    const report = readJson(path.join(dir, 'report.json'));
    const date = (e.name.match(/(20\d{6})/) ?? [])[1] ?? '';
    return { name: e.name, date, title: noteTitle(dir), headline: report?.headline ?? null, hasReport: fs.existsSync(path.join(dir, 'report.html')), hasLog: fs.existsSync(path.join(dir, 'events.jsonl')), hasNote: fs.existsSync(path.join(dir, 'NOTE.md')) };
  })
  .sort((a, b) => byCodeUnit(b.date, a.date) || byCodeUnit(a.name, b.name));

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.cpSync(runs, path.join(out, 'runs'), { recursive: true });
fs.writeFileSync(path.join(out, '.nojekyll'), '');

const rows = entries.map(e => {
  const links = [
    e.hasReport ? `<a href="runs/${encodeURIComponent(e.name)}/report.html">Morning report</a>` : '',
    e.hasNote ? `<a href="${REPO}/blob/main/runs/${encodeURIComponent(e.name)}/NOTE.md">What happened</a>` : '',
    e.hasLog ? `<a href="runs/${encodeURIComponent(e.name)}/events.jsonl">Run log</a>` : '',
    `<a href="${REPO}/tree/main/runs/${encodeURIComponent(e.name)}">All files</a>`
  ].filter(Boolean).join(' · ');
  return `<li><h2><code>${esc(e.name)}</code></h2>${e.title ? `<p class="title">${esc(e.title)}</p>` : ''}${e.headline ? `<p class="headline">${esc(e.headline)}</p>` : ''}<p class="links">${links}</p></li>`;
}).join('\n');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Déjà Queue · morning reports</title>
<style>
:root{--paper:#FAF8F2;--ink:#172321;--wait:#40526A;--rule:#d9d4c7}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:1040px;margin:0 auto;padding:24px 20px 48px}
header{border-bottom:2px solid var(--ink);padding-bottom:10px}
.brand{font-weight:800;letter-spacing:.18em;margin:0}
h1{font-size:32px;line-height:1.2;margin:24px 0 8px}
.lede{max-width:760px}
ul{list-style:none;padding:0;margin:24px 0}
li{border-bottom:1px solid var(--rule);padding:14px 0}
h2{font-size:18px;margin:0}
code{font:15px/1.4 ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere}
.title{margin:4px 0;font-weight:600}
.headline{margin:4px 0;color:var(--wait)}
.links{margin:6px 0 0}
a{color:var(--ink);text-underline-offset:3px}
a:focus-visible{outline:3px solid var(--wait);outline-offset:2px}
footer{margin-top:32px;border-top:2px solid var(--ink);padding-top:10px;font-size:14px}
</style>
</head>
<body>
<div class="wrap">
<header><p class="brand">DÉJÀ QUEUE</p></header>
<main>
<h1>Morning reports</h1>
<p class="lede">One order. Two invoices. Each run below is a real run of the crew. Omega agents reproduce a duplicate side effect after a crash and a retry, and Tirion proposes a repair. Independent code then verifies it, and SonarQube Cloud checks its exact revision. Every report is generated from the run's saved files, which are linked beside it.</p>
<p class="lede">Start with the seven-hour unattended shift: <a href="runs/night-20261219/report.html">its morning report</a>, <a href="runs/night-20261219/events.jsonl">its log</a>.</p>
<ul>
${rows}
</ul>
</main>
<footer><p>Source, evidence and instructions: <a href="${REPO}">${REPO.replace('https://', '')}</a>. Human approval is required before any merge.</p></footer>
</div>
</body>
</html>
`;
fs.writeFileSync(path.join(out, 'index.html'), html, 'utf8');
console.log(`built ${path.relative(process.cwd(), out) || '.'}: ${entries.length} runs, ${entries.filter(e => e.hasReport).length} reports`);
