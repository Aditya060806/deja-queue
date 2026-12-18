import fs from 'node:fs';
import path from 'node:path';

const cdArgIdx = process.argv.indexOf('--cd');
const cd = (cdArgIdx !== -1 && process.argv[cdArgIdx + 1]) ? path.resolve(process.argv[cdArgIdx + 1]) : process.cwd();

// Read stdin
let stdin = '';
try {
  stdin = fs.readFileSync(0, 'utf8');
} catch {}

// Append one line to <cd>/fake-calls.log
const logLine = `call at ${new Date().toISOString()} stdin length=${stdin.length}\n`;
fs.appendFileSync(path.join(cd, 'fake-calls.log'), logLine, 'utf8');

// Write the names (not values) of its environment variables to <cd>/fake-env.txt
const envNames = Object.keys(process.env).sort().join('\n') + '\n';
fs.writeFileSync(path.join(cd, 'fake-env.txt'), envNames, 'utf8');

// Appends `// repaired by fake` to `<cd>/src/worker/child-worker.ts`
const workerPath = path.join(cd, 'src', 'worker', 'child-worker.ts');
if (fs.existsSync(workerPath)) {
  const content = fs.readFileSync(workerPath, 'utf8');
  fs.writeFileSync(workerPath, content + '\n// repaired by fake\n', 'utf8');
} else {
  fs.mkdirSync(path.dirname(workerPath), { recursive: true });
  fs.writeFileSync(workerPath, '// initial\n// repaired by fake\n', 'utf8');
}

// Write result file if --result-file argument is present
const resultFileArgIdx = process.argv.indexOf('--result-file');
if (resultFileArgIdx !== -1 && process.argv[resultFileArgIdx + 1]) {
  const resultFilePath = process.argv[resultFileArgIdx + 1];
  const resultData = {
    outcome: { status: 'completed' },
    session_id: 'sess_fake',
    final_text: 'Changed the worker.'
  };
  fs.mkdirSync(path.dirname(resultFilePath), { recursive: true });
  fs.writeFileSync(resultFilePath, JSON.stringify(resultData, null, 2), 'utf8');
}

console.log(JSON.stringify({ outcome: { status: 'completed' }, session_id: 'sess_fake', final_text: 'Changed the worker.' }));
