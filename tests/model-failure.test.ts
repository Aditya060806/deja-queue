import test from 'node:test';
import assert from 'node:assert';
import { ModelProviderHttpError } from '@future-agi/omega-core';
import { classifyModelFailure, failureCode, failureSentence, kindFromCode, retryModelFailure, withFailureCodes } from '../src/workflows/model-failure.js';

// Supervisor-written acceptance tests for fix A, part 1. In the second seven-hour shift Google
// refused the model key, and every later recheck failed its slot at the agent's explanation,
// after its result was saved. The crew must tell a refused key from a rate limit and a network
// failure, never retry a refused key, and record which one stopped an explanation.

const network = () => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('getaddrinfo ENOTFOUND generativelanguage.googleapis.com'), { code: 'ENOTFOUND' }) });

test('a refused key, a rate limit, a network failure and a provider error are told apart', () => {
  assert.strictEqual(classifyModelFailure(new ModelProviderHttpError('Google refused the key (401).', 401)), 'authentication');
  assert.strictEqual(classifyModelFailure(new ModelProviderHttpError('permission denied', 403)), 'authentication');
  assert.strictEqual(classifyModelFailure(new ModelProviderHttpError('Model provider google failed: 400 API key not valid. Please pass a valid API key.', 400)), 'authentication', 'Google answers an invalid key with 400');
  assert.strictEqual(classifyModelFailure(new ModelProviderHttpError('Model provider google failed: 429 RESOURCE_EXHAUSTED', 429, 5000)), 'rate_limit');
  assert.strictEqual(classifyModelFailure(new ModelProviderHttpError('unavailable', 503)), 'provider');
  assert.strictEqual(classifyModelFailure(new ModelProviderHttpError('Model provider google failed: 400 bad request', 400)), 'provider');
  assert.strictEqual(classifyModelFailure(network()), 'network');
  assert.strictEqual(classifyModelFailure(new TypeError('fetch failed')), 'network');
  assert.strictEqual(classifyModelFailure(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })), 'network');
  assert.strictEqual(classifyModelFailure(Object.assign(new Error('read failed'), { code: 'UND_ERR_SOCKET' })), 'network');
  assert.strictEqual(classifyModelFailure(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })), 'network');
  assert.strictEqual(classifyModelFailure(new Error('The model returned no user-visible content during turn 1.')), 'unknown');
  assert.strictEqual(classifyModelFailure('not an error'), 'unknown');
  assert.strictEqual(classifyModelFailure(null), 'unknown');
  assert.strictEqual(classifyModelFailure(Object.assign(new Error('agent run failed'), { cause: new ModelProviderHttpError('refused', 401) })), 'authentication', 'a wrapped error is classified by its cause');
});

test('a refused key is never retried; rate limits, network and provider failures are', () => {
  assert.strictEqual(retryModelFailure(new ModelProviderHttpError('refused', 401)), false);
  assert.strictEqual(retryModelFailure(new ModelProviderHttpError('Model provider google failed: 400 API key not valid.', 400)), false);
  assert.strictEqual(retryModelFailure(new ModelProviderHttpError('limit', 429)), true);
  assert.strictEqual(retryModelFailure(network()), true);
  assert.strictEqual(retryModelFailure(new ModelProviderHttpError('boom', 503)), true);
  assert.strictEqual(retryModelFailure(new Error('something else')), true, 'other failures keep the earlier behaviour: retried');
});

test('each kind has a code and a plain sentence, and a code maps back to its kind', () => {
  for (const kind of ['authentication', 'rate_limit', 'network', 'provider', 'unknown'] as const) {
    assert.strictEqual(failureCode(kind), `model_${kind}`);
    assert.strictEqual(kindFromCode(failureCode(kind)), kind);
    const sentence = failureSentence(kind);
    assert.match(sentence, /^[A-Z][^]*\.$/);
    assert.ok(!/AIza|AQ\.|GEMINI_API_KEY=/.test(sentence));
  }
  assert.match(failureSentence('authentication'), /refused the key/);
  assert.match(failureSentence('rate_limit'), /limit/);
  assert.match(failureSentence('network'), /could not be reached/);
  assert.strictEqual(kindFromCode('ECONNRESET'), 'network', "Node's own network codes");
  assert.strictEqual(kindFromCode('ENOTFOUND'), 'network');
  assert.strictEqual(kindFromCode('UND_ERR_CONNECT_TIMEOUT'), 'network');
  assert.strictEqual(kindFromCode('something_else'), 'unknown');
  assert.strictEqual(kindFromCode(undefined), 'unknown');
});

test('a provider wrapped with failure codes marks each failure with its kind and changes nothing else', async () => {
  const calls: string[] = [];
  const inner: any = {
    id: 'm',
    supports: ['text'],
    extra: 42,
    async generate(req: any) { calls.push('generate'); if (req.fail) throw req.fail; return { ok: true }; },
    async *stream(req: any) { calls.push('stream'); yield { type: 'text', text: 'a' }; if (req.fail) throw req.fail; }
  };
  const wrapped: any = withFailureCodes(inner);
  assert.strictEqual(wrapped.id, 'm');
  assert.strictEqual(wrapped.extra, 42);
  assert.deepStrictEqual(await wrapped.generate({}), { ok: true });

  const refused = new ModelProviderHttpError('refused', 401);
  await assert.rejects(wrapped.generate({ fail: refused }), (err: any) => err === refused && err.code === 'model_authentication' && err.status === 401, 'the same error, with its status, now with a code');

  const chunks: unknown[] = [];
  await assert.rejects((async () => { for await (const c of wrapped.stream({ fail: network() })) chunks.push(c); })(), (err: any) => err.code === 'model_network');
  assert.strictEqual(chunks.length, 1, 'what streamed before the failure still arrives');

  const coded = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
  await assert.rejects(wrapped.generate({ fail: coded }), (err: any) => err === coded && err.code === 'ECONNRESET', 'an existing code is kept');
  assert.deepStrictEqual(calls, ['generate', 'generate', 'stream', 'generate']);

  const noStream: any = withFailureCodes({ id: 'n', supports: ['text'], async generate() { return { ok: 1 }; } } as any);
  assert.strictEqual(noStream.stream, undefined, 'a provider without stream still has none, so Omega uses generate');
});
