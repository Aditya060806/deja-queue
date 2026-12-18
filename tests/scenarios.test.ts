import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { buildScenario, evaluateScenario, runScenario } from '../src/experiments/scenarios.js';
import { ReceiverLedger } from '../src/receiver/ledger.js';

test('buildScenario is deterministic and different seeds give different operation ids', () => {
  const def1 = buildScenario('T01', 1);
  const def2 = buildScenario('T01', 1);
  const def3 = buildScenario('T01', 2);

  assert.deepStrictEqual(def1, def2);
  assert.notStrictEqual(def1.deliveries[0].operationId, def3.deliveries[0].operationId);
});

test('evaluateScenario with hand-made data', () => {
  const def = buildScenario('T01', 1);

  // Duplicate invoice is FAIL with reason text
  const eval1 = evaluateScenario(
    def,
    [{ deliveryId: 'd1', operationId: def.deliveries[0].operationId, attempt: 1, fault: 'none', outcome: 'completed', invoiceCountAfter: 2, triggerConfirmed: true }],
    [
      { operationId: def.deliveries[0].operationId, amount: 12500 },
      { operationId: def.deliveries[0].operationId, amount: 12500 }
    ]
  );
  assert.strictEqual(eval1.verdict, 'FAIL');
  assert.ok(eval1.reasons.some(r => r.includes('expected 1 invoice')));

  // T07 with conflict as final outcome is PASS
  const def07 = buildScenario('T07', 1);
  const eval07 = evaluateScenario(
    def07,
    [
      { deliveryId: 'd1', operationId: def07.deliveries[0].operationId, attempt: 1, fault: 'none', outcome: 'completed', invoiceCountAfter: 1, triggerConfirmed: true },
      { deliveryId: 'd2', operationId: def07.deliveries[0].operationId, attempt: 2, fault: 'none', outcome: 'conflict', invoiceCountAfter: 1, triggerConfirmed: true }
    ],
    [
      { operationId: def07.deliveries[0].operationId, amount: 12500 }
    ]
  );
  assert.strictEqual(eval07.verdict, 'PASS');

  // Unexpected invoice is FAIL
  const evalUnexpected = evaluateScenario(
    def,
    [{ deliveryId: 'd1', operationId: def.deliveries[0].operationId, attempt: 1, fault: 'none', outcome: 'completed', invoiceCountAfter: 2, triggerConfirmed: true }],
    [
      { operationId: def.deliveries[0].operationId, amount: 12500 },
      { operationId: 'op-unexpected', amount: 12500 }
    ]
  );
  assert.strictEqual(evalUnexpected.verdict, 'FAIL');
});

test('A real T01 run with default worker is PASS', async () => {
  const def = buildScenario('T01', 1);
  const obs = await runScenario(def, { dbPath: '.private/test-scen-t01.db' });
  assert.strictEqual(obs.verdict, 'PASS');
});

test('A real T05 run ends its first delivery with crashed_pre_write and records trigger_pre_write event', async () => {
  const def = buildScenario('T05', 1);
  const obs = await runScenario(def, { dbPath: '.private/test-scen-t05.db' });
  assert.strictEqual(obs.deliveries[0].outcome, 'crashed_pre_write');
  assert.ok(obs.triggerEvents.includes('trigger_pre_write'));
});

test('evaluateScenario with fault delivery and unconfirmed trigger is INCONCLUSIVE', () => {
  const def = buildScenario('T05', 1);
  const evalRes = evaluateScenario(
    def,
    [
      { deliveryId: def.deliveries[0].deliveryId, operationId: def.deliveries[0].operationId, attempt: 1, fault: 'pre_write', outcome: 'crashed_pre_write', invoiceCountAfter: 0, triggerConfirmed: false },
      { deliveryId: def.deliveries[1].deliveryId, operationId: def.deliveries[1].operationId, attempt: 2, fault: 'none', outcome: 'completed', invoiceCountAfter: 1, triggerConfirmed: true }
    ],
    [{ operationId: def.deliveries[0].operationId, amount: 12500 }]
  );
  assert.strictEqual(evalRes.verdict, 'INCONCLUSIVE');
  assert.ok(evalRes.reasons.some(r => r.includes('trigger pre_write not confirmed')));
});

test('evaluateScenario with timeout outcome is INCONCLUSIVE', () => {
  const def = buildScenario('T01', 1);
  const evalRes = evaluateScenario(
    def,
    [
      { deliveryId: def.deliveries[0].deliveryId, operationId: def.deliveries[0].operationId, attempt: 1, fault: 'none', outcome: 'timeout', invoiceCountAfter: 0, triggerConfirmed: true }
    ],
    []
  );
  assert.strictEqual(evalRes.verdict, 'INCONCLUSIVE');
  assert.ok(evalRes.reasons.some(r => r.includes('harness timeout, result not trusted')));
});
