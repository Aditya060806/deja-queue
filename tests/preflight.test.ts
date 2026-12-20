import test from 'node:test';
import assert from 'node:assert';
import { runPreflight, printChecks, Runner } from '../src/cli/preflight.js';

// Supervisor-written tests of the preflight with a fake command runner and environment.

function fakeRun(opts: { dirty?: boolean; workerChanged?: boolean; authOk?: boolean } = {}): Runner {
  return (cmd, args) => {
    const line = [cmd, ...args].join(' ');
    if (cmd === 'gh') return { status: 1, stdout: '' };
    if (line === 'git --version') return { status: 0, stdout: 'git version 2.50.0\n' };
    if (line.startsWith('git status')) return { status: 0, stdout: opts.dirty ? ' M src/x.ts\n' : '' };
    if (line.startsWith('git diff --quiet')) return { status: opts.workerChanged ? 1 : 0, stdout: '' };
    if (args[0] === '--version') return { status: 0, stdout: 'tirion 0.5.0\n' };
    if (args[0] === 'auth') return { status: 0, stdout: `google-2               ${opts.authOk === false ? '- not configured' : '+ ok'}  stored (User)  SECRET_SOURCE_NAME\n` };
    return { status: 1, stdout: '' };
  };
}

async function capture(fn: () => void): Promise<string> {
  const lines: string[] = [];
  const original = console.log;
  console.log = (...args: unknown[]) => { lines.push(args.join(' ')); };
  try { fn(); } finally { console.log = original; }
  return lines.join('\n');
}

// No test reaches the network: the key check that fix B adds is left out here and tested in model-key-check.test.ts.
const base = { tirionPath: process.execPath, skipBaseline: true, skipKeyCheck: true };

test('a clean, configured machine passes and an unconfigured SonarQube project is only a warning', async () => {
  const checks = await runPreflight(process.cwd(), { ...base, run: fakeRun(), env: { GEMINI_API_KEY: 'value-not-for-print' } });
  const out = await capture(() => assert.strictEqual(printChecks(checks), process.cwd().match(/[^\x20-\x7E]/) && !process.env.DQ_CANDIDATE_ROOT ? false : true));
  assert.ok(out.includes('WARN sonarqube'));
  assert.ok(!out.includes('value-not-for-print'));
  assert.ok(checks.find(c => c.id === 'agent-key')!.detail.includes('GEMINI_API_KEY is set'));
});

test('a dirty tree, a changed sample, missing Tirion auth and a missing key fail with fixes', async () => {
  const checks = await runPreflight(process.cwd(), { ...base, run: fakeRun({ dirty: true, workerChanged: true, authOk: false }), env: { OTHER_TOKEN: 'secret-not-for-print' } });
  const failed = checks.filter(c => !c.ok).map(c => c.id);
  for (const id of ['clean-tree', 'faulty-sample', 'tirion-auth', 'agent-key']) assert.ok(failed.includes(id), id);
  assert.ok(checks.filter(c => !c.ok).every(c => c.fix && c.fix.length > 0));
  const out = await capture(() => assert.strictEqual(printChecks(checks), false));
  assert.ok(!out.includes('secret-not-for-print'));
  assert.ok(!out.includes('SECRET_SOURCE_NAME'), 'Tirion auth output is never echoed');
});

test('a missing Tirion executable fails without running it', async () => {
  const checks = await runPreflight(process.cwd(), { skipBaseline: true, skipKeyCheck: true, tirionPath: 'Z:/no/such/tirion.exe', run: fakeRun(), env: { GEMINI_API_KEY: 'x' } });
  assert.strictEqual(checks.find(c => c.id === 'tirion')!.ok, false);
  assert.strictEqual(checks.find(c => c.id === 'tirion-auth')!.ok, false);
});

test('publishing is checked only when it is turned on', async () => {
  const off = await runPreflight(process.cwd(), { ...base, run: fakeRun(), env: { GEMINI_API_KEY: 'x' } });
  assert.ok(!off.some(c => c.id === 'publishing'));
  const on = await runPreflight(process.cwd(), { ...base, run: fakeRun(), env: { GEMINI_API_KEY: 'x', DQ_PUBLISH_CANDIDATES: '1' } });
  const publishing = on.find(c => c.id === 'publishing')!;
  assert.strictEqual(publishing.required, false);
  assert.strictEqual(publishing.ok, false);
});
