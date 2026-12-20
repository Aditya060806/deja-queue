import test from 'node:test';
import assert from 'node:assert';
import { checkModelKey } from '../src/cli/model-key-check.js';
import { runPreflight, printChecks, Runner } from '../src/cli/preflight.js';

// Supervisor-written acceptance tests for fix B. On 20 December preflight passed with a key Google
// had already refused, because it only checked that GEMINI_API_KEY was set. Preflight now asks
// Google once, with a time limit, and says what is wrong without printing the key. No test here
// touches the network: every request goes to a fake fetch.

// A fake key in Google's newer format, assembled at run time so the source holds nothing that a
// secret scanner would take for a real key.
const KEY = ['AQ', 'test-key-value-that-must-never-be-printed-0123456789abcdef'].join('.');
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const googleError = (code: number, status: string, message: string, reason?: string) => ({ error: { code, message, status, ...(reason ? { details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason }] } : {}) } });

function fakeFetch(answer: (url: string, init: RequestInit) => Promise<Response> | Response) {
  const seen: Array<{ url: string; init: RequestInit }> = [];
  const fn = (async (input: any, init: any = {}) => { const url = String(input); seen.push({ url, init }); return answer(url, init); }) as typeof fetch;
  return { fn, seen };
}

const env = { GEMINI_API_KEY: KEY };
const model = 'google:gemini-3.5-flash-lite';

test('a working key passes after one bounded request that sends the key only in a header', async () => {
  const f = fakeFetch(() => json(200, { name: 'models/gemini-3.5-flash-lite' }));
  const r = await checkModelKey({ env, model, fetchImpl: f.fn, timeoutMs: 1000 });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.kind, 'ok');
  assert.match(r.detail, /gemini-3\.5-flash-lite/);
  assert.strictEqual(f.seen.length, 1);
  assert.strictEqual(f.seen[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite');
  assert.ok(!f.seen[0].url.includes(KEY), 'never in the URL');
  assert.strictEqual(new Headers(f.seen[0].init.headers).get('x-goog-api-key'), KEY);
  assert.ok(f.seen[0].init.signal, 'the request can be cut off');
});

test('a refused key fails with Google\'s reason and a fix, for each way Google refuses one', async () => {
  for (const answer of [
    json(401, googleError(401, 'UNAUTHENTICATED', 'The bound service account is deleted or disabled. The service account bound to the API key must be active.')),
    json(403, googleError(403, 'PERMISSION_DENIED', 'Method doesn\'t allow unregistered callers.')),
    json(400, googleError(400, 'INVALID_ARGUMENT', 'API key not valid. Please pass a valid API key.', 'API_KEY_INVALID'))
  ]) {
    const r = await checkModelKey({ env, model, fetchImpl: fakeFetch(() => answer.clone()).fn, timeoutMs: 1000 });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.kind, 'authentication', r.detail);
    assert.match(r.detail, /^Google refused the key \((401|403|400)/);
    assert.match(r.fix ?? '', /Google AI Studio/);
    assert.match(r.fix ?? '', /GEMINI_API_KEY/);
  }
  const r = await checkModelKey({ env, model, fetchImpl: fakeFetch(() => json(401, googleError(401, 'UNAUTHENTICATED', 'The bound service account is deleted or disabled.'))).fn });
  assert.match(r.detail, /UNAUTHENTICATED: The bound service account is deleted or disabled/);
});

test('a rate limit, a missing model, a provider error and an unreachable network are told apart', async () => {
  const limited = await checkModelKey({ env, model, fetchImpl: fakeFetch(() => json(429, googleError(429, 'RESOURCE_EXHAUSTED', 'Quota exceeded for metric generate_content_free_tier_requests.'))).fn });
  assert.deepStrictEqual([limited.ok, limited.kind], [false, 'rate_limit']);
  assert.match(limited.fix ?? '', /quota/i);

  const missing = await checkModelKey({ env, model, fetchImpl: fakeFetch(() => json(404, googleError(404, 'NOT_FOUND', 'models/gemini-3.5-flash-lite is not found.'))).fn });
  assert.deepStrictEqual([missing.ok, missing.kind], [false, 'model']);
  assert.match(missing.fix ?? '', /DQ_AGENT_MODEL/);

  const broken = await checkModelKey({ env, model, fetchImpl: fakeFetch(() => new Response('upstream error', { status: 503 })).fn });
  assert.deepStrictEqual([broken.ok, broken.kind], [false, 'provider']);

  const offline = await checkModelKey({ env, model, fetchImpl: fakeFetch(() => { throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('getaddrinfo ENOTFOUND generativelanguage.googleapis.com'), { code: 'ENOTFOUND' }) }); }).fn });
  assert.deepStrictEqual([offline.ok, offline.kind], [false, 'network']);
  assert.match(offline.detail, /ENOTFOUND/);
  assert.match(offline.fix ?? '', /network/i);
});

test('a request that never answers is cut off at the time limit', async () => {
  const hang = fakeFetch((_url, init) => new Promise<Response>((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })));
  }));
  const started = Date.now();
  const r = await checkModelKey({ env, model, fetchImpl: hang.fn, timeoutMs: 50 });
  assert.ok(Date.now() - started < 2000, 'bounded');
  assert.deepStrictEqual([r.ok, r.kind], [false, 'network']);
  assert.match(r.detail, /did not answer within/);
});

test('the key is never printed, even when Google echoes it back', async () => {
  const echo = fakeFetch(() => json(400, googleError(400, 'INVALID_ARGUMENT', `API key not valid: ${KEY}`, 'API_KEY_INVALID')));
  const r = await checkModelKey({ env, model, fetchImpl: echo.fn });
  assert.strictEqual(r.kind, 'authentication');
  for (const text of [r.detail, r.fix ?? '']) {
    assert.ok(!text.includes(KEY), text);
    assert.ok(!/AQ\.[0-9A-Za-z_-]{20,}/.test(text), text);
  }
  assert.ok(r.detail.length <= 220, 'a short line');
});

test('no key, or agents on another provider, means no request', async () => {
  const f = fakeFetch(() => json(200, {}));
  const none = await checkModelKey({ env: {}, model, fetchImpl: f.fn });
  assert.deepStrictEqual([none.ok, none.kind], [false, 'no_key']);
  const other = await checkModelKey({ env, model: 'openai:gpt-test', fetchImpl: f.fn });
  assert.strictEqual(other.ok, true);
  assert.match(other.detail, /not checked/);
  assert.strictEqual(f.seen.length, 0);
});

// The preflight itself: the new check is required, and its output never holds the key.
const run: Runner = (cmd, args) => {
  const line = [cmd, ...args].join(' ');
  if (line === 'git --version') return { status: 0, stdout: 'git version 2.50.0\n' };
  if (line.startsWith('git status')) return { status: 0, stdout: '' };
  if (line.startsWith('git diff --quiet')) return { status: 0, stdout: '' };
  if (args[0] === '--version') return { status: 0, stdout: 'tirion 0.5.0\n' };
  if (args[0] === 'auth') return { status: 0, stdout: 'google-2               + ok  stored (User)\n' };
  return { status: 1, stdout: '' };
};

test('preflight fails on a refused key with the fix, and passes the same check with a working key', async () => {
  const refused = await runPreflight(process.cwd(), { run, env, tirionPath: process.execPath, skipBaseline: true, fetchImpl: fakeFetch(() => json(401, googleError(401, 'UNAUTHENTICATED', 'The bound service account is deleted or disabled.'))).fn });
  const check = refused.find(c => c.id === 'agent-key-works')!;
  assert.ok(check, 'a check named agent-key-works');
  assert.strictEqual(check.required, true);
  assert.strictEqual(check.ok, false);
  const lines: string[] = [];
  const original = console.log;
  console.log = (...a: unknown[]) => { lines.push(a.join(' ')); };
  try { assert.strictEqual(printChecks(refused), false); } finally { console.log = original; }
  assert.ok(lines.some(l => l.startsWith('FAIL agent-key-works: Google refused the key')));
  assert.ok(!lines.join('\n').includes(KEY));

  const working = await runPreflight(process.cwd(), { run, env, tirionPath: process.execPath, skipBaseline: true, fetchImpl: fakeFetch(() => json(200, {})).fn });
  assert.strictEqual(working.find(c => c.id === 'agent-key-works')!.ok, true);
  const skipped = await runPreflight(process.cwd(), { run, env, tirionPath: process.execPath, skipBaseline: true, skipKeyCheck: true });
  assert.ok(!skipped.some(c => c.id === 'agent-key-works'), 'a test or an offline check can leave it out');
});
