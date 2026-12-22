import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadCatalog, writeWorkers } from './catalog.js';
import { runLab, parseLabRequest, LabInputError, LabResult } from './engine.js';

const USAGE = 'usage: npm run lab -- --action <experiment|repair|verify> [--scenario T03] [--seed 1] [--candidate <run>/<case>/a<N>] [--json] [--out <file>]';

type CliValues = { action?: string; scenario?: string; seed?: string; candidate?: string; json?: boolean; out?: string };

function readOptions(argv: string[]): CliValues | null {
  try {
    return parseArgs({ args: argv, options: { action: { type: 'string' }, scenario: { type: 'string' }, seed: { type: 'string' }, candidate: { type: 'string' }, json: { type: 'boolean' }, out: { type: 'string' } } }).values;
  } catch {
    return null;
  }
}

// The same request the API receives: only the options given, and a seed that is a number only when it is digits.
function requestOf(values: CliValues): Record<string, unknown> {
  const body: Record<string, unknown> = { action: values.action };
  if (values.scenario !== undefined) body.scenario = values.scenario;
  if (values.seed !== undefined) body.seed = /^\d{1,4}$/.test(values.seed) ? Number(values.seed) : values.seed;
  if (values.candidate !== undefined) body.candidate = values.candidate;
  return body;
}

/** Main entry point for the lab CLI: validates like the API, runs one execution, and cleans up. */
async function main(argv: string[]): Promise<number> {
  const values = readOptions(argv);
  if (!values) {
    console.error(USAGE);
    return 2;
  }
  const catalog = loadCatalog(process.cwd());
  let request;
  try {
    request = parseLabRequest(requestOf(values), catalog);
  } catch (e) {
    if (e instanceof LabInputError) {
      console.error(`error ${e.code}: ${e.message}`);
      return 2;
    }
    throw e;
  }
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-lab-'));
  const workerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-lab-workers-'));
  try {
    const result = await runLab(request, { catalog, workers: writeWorkers(catalog, workerDir), tmpRoot });
    if (values.json) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    else printSummary(result);
    if (values.out) fs.writeFileSync(values.out, `${JSON.stringify(result, null, 2)}\n`);
    return 0;
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    fs.rmSync(workerDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

function printSummary(res: LabResult) {
  const { summary } = res;
  if (summary.kind === 'experiment') {
    console.log(`Experiment ${res.scenario} (seed ${res.seed}): ${summary.verdict}, ${summary.invoices} invoice${summary.invoices === 1 ? '' : 's'} (expected ${summary.expectedInvoices}).`);
  } else if (summary.kind === 'repair') {
    console.log(`Repair ${res.scenario} (seed ${res.seed}): original ${summary.original.invoices} invoice${summary.original.invoices === 1 ? '' : 's'} (${summary.original.verdict}), candidate ${summary.candidate.invoices} invoice${summary.candidate.invoices === 1 ? '' : 's'} (${summary.candidate.verdict}). Expected: ${summary.expectedInvoices}. Fixed: ${summary.fixed}.`);
  } else if (summary.kind === 'verify') {
    console.log(`Verification: ${summary.verdict}. Regression: original ${summary.regression.original}, candidate ${summary.regression.candidate}.`);
    for (const c of summary.controls) console.log(`  Control ${c.id}: original ${c.original}, candidate ${c.candidate}.`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, (e: Error) => { console.error(`error: ${e.message}`); process.exitCode = 1; });
}
