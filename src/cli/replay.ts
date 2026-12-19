import { replayCase, ReplaySide } from '../workflows/replay.js';

const USAGE = 'usage: replay --run ID --case CASE [--attempt N] [--keep]';

function print(label: string, s: ReplaySide): void {
  console.log(`${label} worker: ${s.verdict}`);
  for (const inv of s.invoices) console.log(`  invoice ${inv.id}  ${inv.operationId}  ${inv.amount}`);
  for (const d of s.deliveries) console.log(`  delivery ${d.deliveryId} attempt ${d.attempt} fault ${d.fault} -> ${d.outcome}`);
}

async function main(argv: string[]): Promise<number> {
  let runId = '';
  let caseId = '';
  let attempt: number | undefined;
  let keep = false;
  for (let i = 0; i < argv.length; i++) {
    const value = argv[i + 1];
    if (argv[i] === '--run' && value !== undefined) runId = argv[++i];
    else if (argv[i] === '--case' && value !== undefined) caseId = argv[++i];
    else if (argv[i] === '--attempt' && value !== undefined) attempt = Number(argv[++i]);
    else if (argv[i] === '--keep') keep = true;
    else {
      console.error(USAGE);
      return 2;
    }
  }
  if (!runId || !caseId || (attempt !== undefined && !Number.isInteger(attempt))) {
    console.error(USAGE);
    return 2;
  }
  const r = await replayCase(process.cwd(), { runId, caseId, attempt }, { keep });
  console.log(`Case ${r.caseId} from run ${r.runId} on ${r.baseRevision} with the saved patch ${r.diffSha256.slice(0, 12)} (attempt ${r.attempt})`);
  print('Original', r.original);
  print('Patched', r.patched);
  if (r.reproduced && r.repaired) {
    console.log('Result: the original reproduces the failure and the saved patch repairs it.');
    return 0;
  }
  console.log(`Result: ${r.reproduced ? 'the original reproduces the failure' : 'the original did not reproduce the failure'}, and ${r.repaired ? 'the saved patch repairs it' : 'the saved patch does not repair it'}.`);
  return 1;
}

main(process.argv.slice(2)).then(
  code => { process.exitCode = code; },
  (err: Error) => { console.error(`error: ${err.message}`); process.exitCode = 1; }
);
