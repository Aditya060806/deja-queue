import test from 'node:test';
import assert from 'node:assert';
import { requestLogFacts } from '../src/verify/request-log.js';

// Supervisor-written. On 20 Dec a T07 candidate keyed every request by the delivery id, so each
// delivery of one operation carried a new key and the receiver created a second invoice. The
// receiver's own request log showed it, but the verifier's feedback only listed the failed checks.
// requestLogFacts turns that log into facts, per operation that reached the receiver more than once.

type Req = { seq: number; idempotencyKey: string | null; operationId: string; amount: number; status: string };

function obs(requests: Array<Omit<Req, 'seq'>>, deliveryIds: string[] = []) {
  return {
    requests: requests.map((r, i) => ({ seq: i + 1, receivedAt: '2026-12-20T00:00:00.000Z', ...r })),
    deliveries: deliveryIds.map(deliveryId => ({ deliveryId }))
  };
}

test('requests without a key are reported once per operation', () => {
  const facts = requestLogFacts(obs([
    { idempotencyKey: null, operationId: 'op-A-1', amount: 12500, status: 'created' },
    { idempotencyKey: null, operationId: 'op-A-1', amount: 99999, status: 'created' }
  ]));
  assert.deepStrictEqual(facts, [
    'The receiver got 2 requests for operation op-A-1 (amounts 12500, 99999), and none carried an idempotency key, so it could not recognise the repeat.'
  ]);
});

test('a key that changes with every delivery is reported, and so is a delivery id used as the key', () => {
  const facts = requestLogFacts(obs([
    { idempotencyKey: 'dlv-T07-1-1', operationId: 'op-A-1', amount: 12500, status: 'created' },
    { idempotencyKey: 'dlv-T07-2-1', operationId: 'op-A-1', amount: 99999, status: 'created' }
  ], ['dlv-T07-1-1', 'dlv-T07-2-1']));
  assert.deepStrictEqual(facts, [
    'The receiver got 2 requests for operation op-A-1 with 2 different idempotency keys (dlv-T07-1-1, dlv-T07-2-1), so it could not recognise the repeat.',
    'Each idempotency key of operation op-A-1 is a delivery id (dlv-T07-1-1, dlv-T07-2-1), which changes on every delivery.'
  ]);
});

test('a missing key next to a present one counts as a different key', () => {
  const facts = requestLogFacts(obs([
    { idempotencyKey: null, operationId: 'op-A-1', amount: 12500, status: 'created' },
    { idempotencyKey: 'idem_op-A-1', operationId: 'op-A-1', amount: 12500, status: 'created' }
  ], ['dlv-1', 'dlv-2']));
  assert.deepStrictEqual(facts, [
    'The receiver got 2 requests for operation op-A-1 with 2 different idempotency keys (none, idem_op-A-1), so it could not recognise the repeat.'
  ]);
});

test('one key on every request is reported with the statuses the receiver answered', () => {
  const facts = requestLogFacts(obs([
    { idempotencyKey: 'op-A-1', operationId: 'op-A-1', amount: 12500, status: 'created' },
    { idempotencyKey: 'op-A-1', operationId: 'op-A-1', amount: 99999, status: 'conflict' }
  ], ['dlv-1', 'dlv-2']));
  assert.deepStrictEqual(facts, [
    'The receiver got 2 requests for operation op-A-1 under one idempotency key (op-A-1) and answered created, conflict.'
  ]);
});

test('operations requested once say nothing, and several operations keep the order they first reached the receiver', () => {
  assert.deepStrictEqual(requestLogFacts(obs([{ idempotencyKey: null, operationId: 'op-A-1', amount: 1, status: 'created' }])), []);
  assert.deepStrictEqual(requestLogFacts(obs([])), []);
  const facts = requestLogFacts(obs([
    { idempotencyKey: null, operationId: 'op-B-1', amount: 5, status: 'created' },
    { idempotencyKey: null, operationId: 'op-A-1', amount: 5, status: 'created' },
    { idempotencyKey: null, operationId: 'op-A-1', amount: 5, status: 'created' },
    { idempotencyKey: null, operationId: 'op-B-1', amount: 5, status: 'created' }
  ]));
  assert.deepStrictEqual(facts.map(f => f.match(/operation (op-[AB]-1)/)![1]), ['op-B-1', 'op-A-1']);
});
