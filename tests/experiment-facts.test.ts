import test from 'node:test';
import assert from 'node:assert';
import { experimentFacts } from '../src/workflows/campaign-tools.js';
import { buildScenario } from '../src/experiments/scenarios.js';

// Supervisor-written: an experiment runs a case twice, and the facts the repairer and Tirion read
// listed every delivery once per run with nothing to say which run it came from. A delivery that
// both runs observed alike is now one fact; runs that disagree are named.

const def = buildScenario('T03', 1);

function observation(finalCounts: [number, number]): any {
  return {
    id: 'T03', seed: 1, workerPath: 'src/worker/child-worker.ts', triggerEvents: ['trigger_post_commit'], requests: [], verdict: 'FAIL', reasons: [],
    deliveries: def.deliveries.map((d, i) => ({
      deliveryId: d.deliveryId, operationId: d.operationId, attempt: d.attempt, fault: d.fault,
      outcome: i === 0 ? 'crashed_post_commit' : 'completed', invoiceCountAfter: finalCounts[i], triggerConfirmed: true
    })),
    invoices: Array.from({ length: finalCounts[1] }, (_, i) => ({ id: `inv_${i}`, operationId: 'op-A-1', amount: 12500, createdAt: '2026-12-19T00:00:00.000Z' }))
  };
}

test('a delivery both runs observed alike is one fact, said once', () => {
  const facts = experimentFacts(def, [observation([1, 2]), observation([1, 2])]);
  assert.deepStrictEqual(facts, [...new Set(facts)], 'no fact repeats');
  assert.deepStrictEqual(facts, [
    'Operation op-A-1 had 2 delivery(ies) with amounts 12500, 12500.',
    'Delivery dlv-T03-1-1 (operation op-A-1, attempt 1, fault post_commit) ended with outcome crashed_post_commit and invoiceCountAfter 1 in both runs.',
    'Delivery dlv-T03-2-1 (operation op-A-1, attempt 2, fault none) ended with outcome completed and invoiceCountAfter 2 in both runs.',
    'For operation op-A-1, the ledger ended with 2 invoice(s).',
    'Trigger post_commit for delivery dlv-T03-1-1 was confirmed in 2 of 2 runs.'
  ]);
});

test('runs that disagree about a delivery are named', () => {
  const facts = experimentFacts(def, [observation([1, 2]), observation([1, 1])]);
  assert.ok(facts.includes('Delivery dlv-T03-1-1 (operation op-A-1, attempt 1, fault post_commit) ended with outcome crashed_post_commit and invoiceCountAfter 1 in both runs.'), JSON.stringify(facts));
  assert.ok(facts.includes('Run 1: delivery dlv-T03-2-1 (operation op-A-1, attempt 2, fault none) ended with outcome completed and invoiceCountAfter 2.'), JSON.stringify(facts));
  assert.ok(facts.includes('Run 2: delivery dlv-T03-2-1 (operation op-A-1, attempt 2, fault none) ended with outcome completed and invoiceCountAfter 1.'), JSON.stringify(facts));
});

test('a single run states each delivery without naming runs', () => {
  const facts = experimentFacts(def, [observation([1, 2])]);
  assert.ok(facts.includes('Delivery dlv-T03-1-1 (operation op-A-1, attempt 1, fault post_commit) ended with outcome crashed_post_commit and invoiceCountAfter 1.'), JSON.stringify(facts));
  assert.ok(facts.includes('Trigger post_commit for delivery dlv-T03-1-1 was confirmed in 1 of 1 runs.'), JSON.stringify(facts));
  assert.ok(!facts.some(f => f.includes('both runs') || f.startsWith('Run ')), JSON.stringify(facts));
});

test("the receiver's request log of the last run is stated after the ledger counts", () => {
  const last = observation([1, 2]);
  last.requests = [
    { seq: 1, receivedAt: '2026-12-20T00:00:00.000Z', idempotencyKey: null, operationId: 'op-A-1', amount: 12500, status: 'created' },
    { seq: 2, receivedAt: '2026-12-20T00:00:01.000Z', idempotencyKey: null, operationId: 'op-A-1', amount: 12500, status: 'created' }
  ];
  const facts = experimentFacts(def, [observation([1, 2]), last]);
  const ledger = facts.indexOf('For operation op-A-1, the ledger ended with 2 invoice(s).');
  const receiver = facts.indexOf('The receiver got 2 requests for operation op-A-1 (amounts 12500, 12500), and none carried an idempotency key, so it could not recognise the repeat.');
  const trigger = facts.indexOf('Trigger post_commit for delivery dlv-T03-1-1 was confirmed in 2 of 2 runs.');
  assert.ok(ledger >= 0 && receiver === ledger + 1 && trigger === receiver + 1, JSON.stringify(facts));
});

test('a case without a fault says so', () => {
  const t02 = buildScenario('T02', 1);
  const obs: any = {
    id: 'T02', seed: 1, workerPath: 'w', triggerEvents: [], requests: [], verdict: 'FAIL', reasons: [],
    deliveries: t02.deliveries.map((d, i) => ({ deliveryId: d.deliveryId, operationId: d.operationId, attempt: d.attempt, fault: d.fault, outcome: 'completed', invoiceCountAfter: i + 1, triggerConfirmed: true })),
    invoices: []
  };
  assert.strictEqual(experimentFacts(t02, [obs, obs]).at(-1), 'No fault was injected in this case.');
});
