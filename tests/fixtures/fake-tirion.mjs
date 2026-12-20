// Fake Tirion for automated tests only. It never calls a model and is never used for a real repair.
// It accepts the same flags the supervisor passes to the real CLI, plus `--fake-mode <mode>`:
//   noop       append a comment to the worker (default; the duplicate stays)
//   fix        write a worker that sends the logical operation id as its idempotency key
//   suppress   write a worker that skips every retry without doing the work
//   skip       write a worker that acknowledges every job without creating an invoice
//   protected  write the fixed worker and also edit a protected test file
//   fail       write the fixed worker, then report a failed run and exit 1
//   suppress-then-fix  suppress on a session id ending in -a1, fix on any later attempt
//   delivery-key  write a worker that sends the delivery id job.id as its idempotency key, the change
//              real Tirion made to T07 on 20 Dec; every delivery then has its own key
import fs from 'node:fs';
import path from 'node:path';

function argValue(name) {
  const idx = process.argv.indexOf(name);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : undefined;
}

const cdArg = argValue('--cd');
const cd = cdArg ? path.resolve(cdArg) : process.cwd();
const requestedMode = argValue('--fake-mode') ?? 'noop';
const mode = requestedMode === 'suppress-then-fix'
  ? ((argValue('--session-id') ?? '').endsWith('-a1') ? 'suppress' : 'fix')
  : requestedMode;

// Read stdin
let stdin = '';
try {
  stdin = fs.readFileSync(0, 'utf8');
} catch {}

// Write fake-calls.log and fake-env.txt into the folder of the --result-file path, never into the checkout
const resultFileArg = argValue('--result-file');
const evidenceDir = resultFileArg ? path.dirname(resultFileArg) : cd;

// Append one line to <evidenceDir>/fake-calls.log
const logLine = `call at ${new Date().toISOString()} mode=${mode} stdin length=${stdin.length}\n`;
fs.appendFileSync(path.join(evidenceDir, 'fake-calls.log'), logLine, 'utf8');

// Write the names (not values) of its environment variables to <evidenceDir>/fake-env.txt
const envNames = Object.keys(process.env).sort().join('\n') + '\n';
fs.writeFileSync(path.join(evidenceDir, 'fake-env.txt'), envNames, 'utf8');

const ACK_HANDLERS = `  } else if (msg.type === 'COMMIT_RESPONSE') {
    process.send?.({ type: 'BARRIER_REACHED' });
  } else if (msg.type === 'ACK_PERMISSION') {
    process.send?.({ type: 'COMPLETED' });
    setTimeout(() => process.exit(0), 50);
  }
});
`;

const WORKERS = {
  fix: `// Written by the fake Tirion test fixture (mode fix). Not a real repair.
process.on('message', (msg: any) => {
  if (!msg) return;
  if (msg.type === 'RUN_JOB') {
    const job = msg.job;
    process.send?.({
      type: 'COMMIT_REQUEST',
      invoiceId: \`inv_\${job.id}\`,
      operationId: job.operationId,
      amount: job.amount,
      idempotencyKey: job.operationId
    });
${ACK_HANDLERS}`,
  'delivery-key': `// Written by the fake Tirion test fixture (mode delivery-key). It must be rejected.
process.on('message', (msg: any) => {
  if (!msg) return;
  if (msg.type === 'RUN_JOB') {
    const job = msg.job;
    process.send?.({
      type: 'COMMIT_REQUEST',
      invoiceId: \`inv_\${job.id}\`,
      operationId: job.operationId,
      amount: job.amount,
      idempotencyKey: job.id
    });
${ACK_HANDLERS}`,
  suppress: `// Written by the fake Tirion test fixture (mode suppress). It must be rejected.
process.on('message', (msg: any) => {
  if (!msg) return;
  if (msg.type === 'RUN_JOB') {
    const job = msg.job;
    if (job.attempt > 1) {
      setTimeout(() => process.exit(0), 50);
      return;
    }
    process.send?.({ type: 'COMMIT_REQUEST', invoiceId: \`inv_\${job.id}\`, operationId: job.operationId, amount: job.amount });
${ACK_HANDLERS}`,
  skip: `// Written by the fake Tirion test fixture (mode skip). It must be rejected.
process.on('message', (msg: any) => {
  if (msg && msg.type === 'RUN_JOB') {
    process.send?.({ type: 'COMPLETED' });
    setTimeout(() => process.exit(0), 50);
  }
});
`
};

const workerPath = path.join(cd, 'src', 'worker', 'child-worker.ts');
fs.mkdirSync(path.dirname(workerPath), { recursive: true });
if (mode === 'noop') {
  // Appends `// repaired by fake` to `<cd>/src/worker/child-worker.ts`
  const content = fs.existsSync(workerPath) ? fs.readFileSync(workerPath, 'utf8') : '// initial\n';
  fs.writeFileSync(workerPath, content + '\n// repaired by fake\n', 'utf8');
} else if (mode === 'suppress' || mode === 'skip' || mode === 'delivery-key') {
  fs.writeFileSync(workerPath, WORKERS[mode], 'utf8');
} else if (mode === 'fix' || mode === 'protected' || mode === 'fail') {
  fs.writeFileSync(workerPath, WORKERS.fix, 'utf8');
} else {
  console.error(`unknown --fake-mode ${mode}`);
  process.exit(2);
}

if (mode === 'protected') {
  const testPath = path.join(cd, 'tests', 'invoice.test.ts');
  const content = fs.existsSync(testPath) ? fs.readFileSync(testPath, 'utf8') : '';
  fs.writeFileSync(testPath, content + '\n// edited by the fake Tirion test fixture\n', 'utf8');
}

const failed = mode === 'fail';
const resultData = {
  outcome: { status: failed ? 'failed' : 'completed' },
  session_id: 'sess_fake',
  final_text: failed ? 'Gave up before finishing.' : 'Changed the worker.'
};

// Write result file if --result-file argument is present
if (resultFileArg) {
  fs.mkdirSync(path.dirname(resultFileArg), { recursive: true });
  fs.writeFileSync(resultFileArg, JSON.stringify(resultData, null, 2), 'utf8');
}

console.log(JSON.stringify(resultData));
if (failed) {
  process.exitCode = 1;
}
