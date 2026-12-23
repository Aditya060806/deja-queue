import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { buildSiteData } from './data.js';
import { renderLab } from './pages/lab.js';
import { loadCatalog } from '../lab/catalog.js';
import { renderLive } from './pages/live.js';
import { renderLanding } from './pages/landing.js';
import { renderDashboard } from './pages/dashboard.js';
import { renderMorningReport } from './pages/morning.js';
import { renderWorkflowsIndex } from './pages/workflows.js';
import { renderRunsIndex, renderRun } from './pages/runs.js';
import { renderIncidentsIndex, renderIncident } from './pages/incidents.js';
import { renderRecovery } from './pages/recovery.js';
import { renderDemo } from './pages/demo.js';
import { renderDocs } from './pages/docs.js';
import { renderNotFound } from './pages/notfound.js';
import { renderWorkflow } from './pages/workflows.js';
import { byCodeUnit } from '../verify/manifest.js';

export interface BuildOptions {
  root: string;
  out: string;
  base?: string;
  generatedAt?: string;
  revision?: string | null;
}

const ID_REGEX = /^[A-Za-z0-9_-]+$/;

export function buildSite(options: BuildOptions): { pages: string[]; data: ReturnType<typeof buildSiteData> } {
  const root = path.resolve(options.root);
  const out = path.resolve(options.out);
  const base = options.base ?? '/';

  const data = buildSiteData(root, {
    generatedAt: options.generatedAt,
    ...('revision' in options ? { revision: options.revision } : {})
  });

  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });

  const runsDir = path.join(root, 'runs');
  if (fs.existsSync(runsDir)) {
    fs.cpSync(runsDir, path.join(out, 'runs'), { recursive: true });
  }

  const assetsDir = path.join(out, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  const thisDir = path.dirname(fileURLToPath(import.meta.url));
  
  const assetFiles = [
    path.join(thisDir, 'styles', 'site.css'),
    path.join(thisDir, 'styles', 'fonts.css'),
    path.join(thisDir, 'styles', 'landing.css'),
    path.join(thisDir, 'styles', 'morning.css'),
    path.join(thisDir, 'client', 'site.js'),
    path.join(thisDir, 'client', 'setup.js'),
    path.join(thisDir, 'client', 'charts.js'),
    path.join(thisDir, 'client', 'player.js'),
    path.join(thisDir, 'client', 'lab.js'),
    path.join(thisDir, 'media', 'midnight-archive.jpg')
  ];
  for (const f of assetFiles) {
    if (fs.existsSync(f)) {
      fs.copyFileSync(f, path.join(assetsDir, path.basename(f)));
    }
  }

  const require = createRequire(import.meta.url);
  const chartPackage = path.dirname(require.resolve('echarts/package.json'));
  const fontPackage = path.dirname(require.resolve('@fontsource-variable/geist/package.json'));
  fs.copyFileSync(path.join(chartPackage, 'dist', 'echarts.common.min.js'), path.join(assetsDir, 'echarts.min.js'));
  fs.copyFileSync(path.join(fontPackage, 'files', 'geist-latin-wght-normal.woff2'), path.join(assetsDir, 'geist-latin-wght-normal.woff2'));
  for (const [source, name] of [[chartPackage, 'echarts'], [fontPackage, 'geist']]) {
    for (const file of ['LICENSE', 'NOTICE', 'OFL.txt']) {
      const license = path.join(source, file);
      if (fs.existsSync(license)) fs.copyFileSync(license, path.join(assetsDir, `${name}-${file}.txt`));
    }
  }

  fs.writeFileSync(path.join(out, '.nojekyll'), '');

  const pagesSet = new Set<string>();
  const addPage = (relPath: string, html: string) => {
    const full = path.join(out, relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, html, 'utf8');
    pagesSet.add(relPath.replaceAll('\\', '/'));
  };

  addPage('index.html', renderLanding(data));
  addPage('live/index.html', renderLive(data));
  addPage('lab/index.html', renderLab(data, loadCatalog(root)));
  addPage('dashboard/index.html', renderDashboard(data));
  addPage('morning-report/index.html', renderMorningReport(data));
  addPage('workflows/index.html', renderWorkflowsIndex(data));
  addPage('runs/index.html', renderRunsIndex(data));
  addPage('incidents/index.html', renderIncidentsIndex(data));
  addPage('recovery/index.html', renderRecovery(data));
  addPage('demo/index.html', renderDemo(data));
  addPage('docs/index.html', renderDocs(data));
  addPage('404.html', renderNotFound(data, base));

  for (const run of data.runs) {
    if (!ID_REGEX.test(run.id)) continue;
    addPage(`runs/${run.id}/index.html`, renderRun(data, run));
  }

  for (const c of data.cases) {
    if (!ID_REGEX.test(c.runId) || !ID_REGEX.test(c.caseId)) continue;
    addPage(`incidents/${c.runId}/${c.caseId}/index.html`, renderIncident(data, c));
    if (c.batchId && ID_REGEX.test(c.batchId)) {
      addPage(`workflows/${c.runId}/${c.caseId}/index.html`, renderWorkflow(data, c));
    }
  }

  const dataDir = path.join(out, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'site.json'), JSON.stringify(data, null, 2) + '\n', 'utf8');

  return { pages: [...pagesSet].sort(byCodeUnit), data };
}

function run() {
  const args = process.argv.slice(2);
  let root = process.cwd();
  let out = 'dist';
  let base = '/';
  let allowProblems = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--root') {
      root = args[++i];
    } else if (arg === '--out') {
      out = args[++i];
    } else if (arg === '--base') {
      base = args[++i];
    } else if (arg === '--allow-problems') {
      allowProblems = true;
    } else {
      console.error('usage: build.ts [--root DIR] [--out DIR] [--base PATH] [--allow-problems]');
      process.exitCode = 2;
      return;
    }
  }

  const result = buildSite({ root, out, base });
  const relOut = path.relative(process.cwd(), out) || '.';
  console.log(`site ${relOut}: ${result.pages.length} pages, ${result.data.runs.length} runs, ${result.data.cases.length} cases`);

  if (result.data.problems.length > 0) {
    for (const prob of result.data.problems) {
      console.error(`problem: ${prob}`);
    }
    if (!allowProblems) {
      console.error('refusing to publish evidence with problems; fix the files or pass --allow-problems');
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run();
}
