// Builds the public report preview for GitHub Pages: a copy of runs/ and one index page that explains
// the crew in seven steps and links every run's morning report. Nothing here is generated from a
// model: the seven steps are fixed text with links to real evidence, and the run list reads only each
// run's NOTE.md title and report.json headline. Usage: node scripts/build-pages.mjs <outDir>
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
    // GitHub Pages serves .jsonl as a download, so the log opens in GitHub's file view instead.
    e.hasLog ? `<a href="${REPO}/blob/main/runs/${encodeURIComponent(e.name)}/events.jsonl">Run log</a>` : '',
    `<a href="${REPO}/tree/main/runs/${encodeURIComponent(e.name)}">All files</a>`
  ].filter(Boolean).join(' · ');
  return `<li><h3><code>${esc(e.name)}</code></h3>${e.title ? `<p class="title">${esc(e.title)}</p>` : ''}${e.headline ? `<p class="headline">${esc(e.headline)}</p>` : ''}<p class="links">${links}</p></li>`;
}).join('\n');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Déjà Queue · One order. Two invoices.</title>
<style>
:root{--paper:#FAF8F2;--ink:#172321;--wait:#40526A;--rule:#d9d4c7}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:1040px;margin:0 auto;padding:24px 20px 48px}
header{border-bottom:2px solid var(--ink);padding-bottom:10px}
.brand{font-weight:800;letter-spacing:.18em;margin:0}
h1{font-size:32px;line-height:1.2;margin:24px 0 8px}
.lede{max-width:760px}
h2{font-size:14px;letter-spacing:.16em;text-transform:uppercase;margin:36px 0 10px;border-bottom:1px dotted var(--ink);padding-bottom:4px}
.how{max-width:820px;margin:12px 0;padding-left:1.6em}
.how li{padding:8px 0 8px 4px;border-bottom:1px solid var(--rule)}
.runs{list-style:none;padding:0;margin:16px 0}
.runs li{border-bottom:1px solid var(--rule);padding:14px 0}
h3{font-size:18px;margin:0}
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
<h1>One order. Two invoices.</h1>
<p class="lede">A worker crashes just after the payment service has created an invoice. The queue retries the job, the retry succeeds, and the customer has two invoices while every dashboard stays green. Déjà Queue is a night-shift crew that finds these retries, has them repaired, and proves each repair before a person reviews it.</p>
<h2>How it works, in 30 seconds</h2>
<ol class="how">
<li><strong>The problem.</strong> The sample invoice worker sends no idempotency key, so a job delivered again creates a second invoice. <a href="${REPO}#why-a-successful-retry-can-be-dangerous">Why a successful retry is dangerous</a></li>
<li><strong>Omega finds it.</strong> An investigator agent on Omega picks a crash experiment. The harness runs it twice on the original worker, records the receiver's ledger and freezes the case with its hash. <a href="runs/night-20261219/report.html#case-T03-s1">A frozen case: 2 invoices for one order</a></li>
<li><strong>Tirion repairs it.</strong> A repairer agent briefs Tirion, Sonar's coding agent, which edits only the worker, in an isolated checkout. Here it sends the order's operation id as the idempotency key. <a href="${REPO}/blob/main/runs/night-20261219/cases/T03-s1/candidate-a1.diff">Tirion's diff</a> · <a href="runs/tirion-sessions/sess_18f934eb43067192.html">Tirion's own record of a repair the crew asked for</a> · <a href="${REPO}/blob/main/runs/tirion-sessions/NOTE.md">how Tirion built the crew</a></li>
<li><strong>Independent code decides.</strong> Trusted code, not a model, replays the frozen case on both workers, runs seven control scenarios and the candidate's own tests, and checks that no protected file changed. It has rejected 10 wrong repairs. For T04 it blocked a key sent only on retries, and Tirion's one revision then passed. <a href="runs/night-20261219/report.html#case-T04-s1">The rejected attempt and its revision</a></li>
<li><strong>SonarQube confirms the exact revision.</strong> A verified candidate becomes a draft pull request. It is ready for review only when SonarQube Cloud's quality gate passes that exact commit, and all 14 did. Tirion also fixed the 39 findings of SonarQube Cloud's first analysis of main. <a href="${REPO}/pulls">The draft pull requests</a> · <a href="https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue">SonarQube Cloud</a></li>
<li><strong>It survives a pulled plug.</strong> Omega writes a checkpoint to disk after every step. Killed in the middle of verification, the crew resumes at that step: no finished step runs again, and Tirion is not asked twice. <a href="runs/drill-t03-20261220/report.html#recovery">A real drill</a> · <a href="${REPO}#the-pull-the-plug-test">Try it yourself, with no key</a></li>
<li><strong>It works the night alone.</strong> Seven hours unattended: 21 of 21 slots and 596 events from one controller, with no restart. Four repairs were verified, and 15 of 15 rechecks with new seeds held. A second seven-hour shift ran SonarQube inside the workflow, and when Google stopped accepting the model key it logged each failed slot and kept going. <a href="runs/night-20261219/report.html">The morning report</a> · <a href="${REPO}/blob/main/runs/night-20261219/events.jsonl">its log</a> · <a href="runs/shift-20261220/report.html">the second shift</a></li>
</ol>
<h2>Every run</h2>
<p>Each run below is a real run of the crew. Every report is generated from the run's saved files, which are linked beside it.</p>
<ul class="runs">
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
