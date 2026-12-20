import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createCampaignContext } from '../workflows/campaign-tools.js';
import { buildReportModel, exportRunEvidence, localPathsIn } from '../report/model.js';
import { renderReport } from '../report/render.js';

const USAGE = 'usage: report --run ID [--root DIR]';

function writeAtomic(file: string, text: string): void {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}

// Refreshes a run's public evidence and writes runs/<run>/report.json and report.html. --root names
// the checkout the run was made in, for a shift run from a dedicated checkout.
function main(argv: string[]): number {
  let runId = '';
  let root = process.cwd();
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--run' && argv[i + 1] !== undefined) runId = argv[++i];
    else if (argv[i] === '--root' && argv[i + 1] !== undefined) root = path.resolve(argv[++i]);
    else {
      console.error(USAGE);
      return 2;
    }
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(runId)) {
    console.error(USAGE);
    return 2;
  }
  const privateRun = path.join(root, '.private', 'runs', runId);
  if (fs.existsSync(path.join(privateRun, 'manifest.json'))) {
    exportRunEvidence(createCampaignContext(root, runId));
  } else if (!fs.existsSync(path.join(root, 'runs', runId))) {
    console.error(`No run ${runId} in ${root}`);
    return 1;
  }
  const publicDir = path.join(root, 'runs', runId);
  const model = buildReportModel(publicDir);
  writeAtomic(path.join(publicDir, 'report.json'), `${JSON.stringify(model, null, 2)}\n`);
  writeAtomic(path.join(publicDir, 'report.html'), renderReport(model));
  console.log(`report ${path.relative(process.cwd(), path.join(publicDir, 'report.html')).replace(/\\/g, '/')}`);
  console.log(model.headline);
  if (model.problems.length) console.log(`${model.problems.length} file(s) could not be read; see the report.`);
  const hits = localPathsIn(publicDir);
  for (const hit of hits) {
    console.error(`warning: ${hit.file} holds a local path near "${hit.match}"`);
  }
  return hits.length > 0 ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
