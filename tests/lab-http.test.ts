import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { spawnSync } from 'node:child_process';
import { loadCatalog, writeWorkers, LabCatalog, LabWorkerFiles } from '../src/lab/catalog.js';
import { createLabHandler, publicScenarios, publicCatalog, LabHandlerOptions } from '../src/lab/http.js';

// Supervisor-written acceptance tests for the lab's HTTP API, the one the website calls on Vercel:
// GET /api/lab/scenarios, GET /api/lab/candidates and POST /api/lab/execute. Every request is
// validated, bounded and answered as JSON that is never cached. The servers here listen on
// 127.0.0.1 only; nothing leaves the machine.

const ROOT = process.cwd();
const DRILL = 'drill-t03-20261221/T03-s1/a1';
let catalog: LabCatalog;
let workers: LabWorkerFiles;
let workerDir: string;
const roots: string[] = [];
const servers: http.Server[] = [];

test.before(() => {
  catalog = loadCatalog(ROOT);
  workerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-lab-http-workers-'));
  workers = writeWorkers(catalog, workerDir);
});
test.after(async () => {
  for (const s of servers) await new Promise(r => s.close(r));
  for (const dir of roots) {
    const until = Date.now() + 30000;
    while (fs.existsSync(dir) && fs.readdirSync(dir).length > 0 && Date.now() < until) await new Promise(r => setTimeout(r, 200));
    fs.rmSync(dir, { recursive: true, force: true });
  }
  fs.rmSync(workerDir, { recursive: true, force: true });
});

async function serve(options: Partial<LabHandlerOptions> = {}): Promise<{ url: string; tmpRoot: string }> {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-lab-http-runs-'));
  roots.push(tmpRoot);
  // The deployed lab gives a run 20 seconds; on a slow runner a verification can take longer, so the
  // tests allow two minutes unless they set a deadline themselves.
  const handler = createLabHandler({ catalog, workers, tmpRoot, deadlineMs: 120_000, ...options });
  const server = http.createServer((req, res) => { void handler(req, res); });
  servers.push(server);
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, tmpRoot };
}
const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${url}/api/lab/execute`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

function plainJson(res: Response) {
  assert.match(res.headers.get('content-type') ?? '', /^application\/json; charset=utf-8$/);
  assert.strictEqual(res.headers.get('cache-control'), 'no-store');
  assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
}
async function errorOf(res: Response, status: number, code: string) {
  assert.strictEqual(res.status, status, `${code}: status ${res.status}`);
  plainJson(res);
  const text = await res.text();
  const body = JSON.parse(text);
  assert.strictEqual(body.error?.code, code);
  assert.ok(typeof body.error.message === 'string' && body.error.message.length > 0);
  assert.doesNotMatch(text, /\n\s+at |[A-Za-z]:\\\\|\/home\/|\/Users\/|\/var\/task|\/tmp\//, 'no stack trace and no local path');
  return body;
}

test('the scenarios and candidates are published as JSON, with or without a trailing slash', async () => {
  const { url } = await serve();
  for (const p of ['/api/lab/scenarios', '/api/lab/scenarios/']) {
    const res = await fetch(url + p);
    assert.strictEqual(res.status, 200);
    plainJson(res);
    const body = await res.json();
    assert.deepStrictEqual(body, JSON.parse(JSON.stringify(publicScenarios())));
  }
  const s = publicScenarios();
  assert.strictEqual(s.schema, 'deja-queue/lab-scenarios@1');
  assert.strictEqual(s.defaultScenario, 'T03');
  assert.deepStrictEqual(s.seed, { min: 1, max: 999, default: 1 });
  assert.deepStrictEqual(s.scenarios.map(x => x.id), ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07']);
  assert.strictEqual(s.scenarios[2].title, 'T03 crash after commit');
  assert.strictEqual(s.scenarios[2].deliveries[0].fault, 'post_commit');
  assert.strictEqual(s.scenarios[5].expected.invoices.length, 2);

  const res = await fetch(`${url}/api/lab/candidates/`);
  assert.strictEqual(res.status, 200);
  plainJson(res);
  const c = await res.json();
  assert.deepStrictEqual(c, JSON.parse(JSON.stringify(publicCatalog(catalog))));
  assert.strictEqual(c.schema, 'deja-queue/lab-candidates@1');
  assert.strictEqual(c.defaultCandidate, catalog.defaultCandidate);
  assert.strictEqual(c.original.blob, catalog.original.blob);
  assert.strictEqual(c.candidates.length, catalog.candidates.length);
  assert.ok(c.candidates.some((x: { id: string }) => x.id === DRILL));
});

test('an execution returns a fresh result: two invoices on the original worker, one on the verified repair', async () => {
  const { url } = await serve();
  const res = await post(url, { action: 'repair', scenario: 'T03', seed: 21, candidate: DRILL });
  assert.strictEqual(res.status, 200);
  plainJson(res);
  const r = await res.json();
  assert.strictEqual(r.schema, 'deja-queue/lab-result@1');
  assert.deepStrictEqual(r.summary, { kind: 'repair', original: { verdict: 'FAIL', invoices: 2 }, candidate: { verdict: 'PASS', invoices: 1 }, expectedInvoices: 1, fixed: true });
  assert.deepStrictEqual(r.runs.find((x: { key: string }) => x.key === 'original').observation.invoices.map((i: { id: string }) => i.id), ['inv_dlv-T03-1-21', 'inv_dlv-T03-2-21']);
  const again = await (await post(url, { action: 'repair', scenario: 'T03', seed: 21, candidate: DRILL })).json();
  assert.notStrictEqual(again.executionId, r.executionId, 'every run is a new execution');
  assert.deepStrictEqual(again.summary, r.summary);
});

test('bad requests get a precise error, never a stack trace', async () => {
  const { url } = await serve();
  await errorOf(await post(url, '{"action":', {}), 400, 'invalid_json');
  await errorOf(await post(url, { action: 'experiment', scenario: 'T09' }), 400, 'invalid_scenario');
  await errorOf(await post(url, { action: 'experiment', seed: 0 }), 400, 'invalid_seed');
  await errorOf(await post(url, { action: 'experiment', code: 'process.exit()' }), 400, 'unknown_field');
  await errorOf(await post(url, { action: 'repair', candidate: 'night-20261219/T04-s1/a7' }), 404, 'unknown_candidate');
  await errorOf(await fetch(`${url}/api/lab/execute`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{"action":"experiment"}' }), 415, 'unsupported_media_type');
  await errorOf(await post(url, JSON.stringify({ action: 'experiment', pad: 'x'.repeat(5000) })), 413, 'body_too_large');
  const get = await fetch(`${url}/api/lab/execute`);
  await errorOf(get, 405, 'method_not_allowed');
  assert.strictEqual(get.headers.get('allow'), 'POST');
  const put = await fetch(`${url}/api/lab/scenarios`, { method: 'PUT' });
  await errorOf(put, 405, 'method_not_allowed');
  assert.strictEqual(put.headers.get('allow'), 'GET');
  await errorOf(await fetch(`${url}/api/lab/`), 404, 'not_found');
  await errorOf(await fetch(`${url}/api/lab/run`), 404, 'not_found');
});

test('when the lab is busy, a request waits in a short queue or is turned away with Retry-After', async () => {
  const strict = await serve({ maxConcurrent: 1, maxQueued: 0 });
  const slow = post(strict.url, { action: 'verify', candidate: DRILL });
  await new Promise(r => setTimeout(r, 150));
  const turnedAway = await post(strict.url, { action: 'experiment' });
  const body = await errorOf(turnedAway, 429, 'busy');
  assert.ok(Number(turnedAway.headers.get('retry-after')) > 0, 'says when to retry');
  assert.ok(body);
  assert.strictEqual((await slow).status, 200);

  const queued = await serve({ maxConcurrent: 1, maxQueued: 1, queueTimeoutMs: 60000 });
  const [a, b] = await Promise.all([post(queued.url, { action: 'experiment', seed: 31 }), post(queued.url, { action: 'experiment', seed: 32 })]);
  assert.deepStrictEqual([a.status, b.status], [200, 200], 'the second request waited for the first');
});

test('each client gets a bounded number of executions a minute', async () => {
  const { url } = await serve({ ratePerMinute: 2 });
  const me = { 'x-forwarded-for': '203.0.113.7, 10.0.0.1' };
  assert.strictEqual((await post(url, { action: 'experiment', scenario: 'T01' }, me)).status, 200);
  assert.strictEqual((await fetch(`${url}/api/lab/scenarios`, { headers: me })).status, 200, 'reading the catalog is not an execution');
  assert.strictEqual((await post(url, { action: 'experiment', scenario: 'T01' }, me)).status, 200);
  const limited = await post(url, { action: 'experiment', scenario: 'T01' }, me);
  await errorOf(limited, 429, 'rate_limited');
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  assert.strictEqual((await post(url, { action: 'experiment', scenario: 'T01' }, { 'x-forwarded-for': '198.51.100.4' })).status, 200, 'another client is not limited');
});

test('an execution past its deadline answers 504 and the lab keeps serving', async () => {
  const { url } = await serve({ deadlineMs: 1 });
  await errorOf(await post(url, { action: 'verify', candidate: DRILL }), 504, 'timeout');
  assert.strictEqual((await fetch(`${url}/api/lab/scenarios`)).status, 200);
});

test('the command-line lab gives the same result as the API, with no key', () => {
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, Path: process.env.Path, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP, HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  const ok = spawnSync(process.execPath, ['--import', 'tsx', 'src/lab/cli.ts', '--action', 'repair', '--scenario', 'T03', '--seed', '4', '--candidate', DRILL, '--json'], { cwd: ROOT, env, encoding: 'utf8', timeout: 120000 });
  assert.strictEqual(ok.status, 0, ok.stderr);
  const r = JSON.parse(ok.stdout);
  assert.deepStrictEqual(r.summary, { kind: 'repair', original: { verdict: 'FAIL', invoices: 2 }, candidate: { verdict: 'PASS', invoices: 1 }, expectedInvoices: 1, fixed: true });
  assert.ok(r.runs[0].observation.deliveries.every((d: { deliveryId: string }) => d.deliveryId.endsWith('-4')));

  const human = spawnSync(process.execPath, ['--import', 'tsx', 'src/lab/cli.ts', '--action', 'experiment', '--scenario', 'T03', '--seed', '4'], { cwd: ROOT, env, encoding: 'utf8', timeout: 120000 });
  assert.strictEqual(human.status, 0, human.stderr);
  assert.match(human.stdout, /T03/);
  assert.match(human.stdout, /2 invoices/);

  const bad = spawnSync(process.execPath, ['--import', 'tsx', 'src/lab/cli.ts', '--action', 'experiment', '--scenario', 'T09'], { cwd: ROOT, env, encoding: 'utf8', timeout: 60000 });
  assert.strictEqual(bad.status, 2);
  assert.match(bad.stderr, /invalid_scenario|scenario/i);
});
