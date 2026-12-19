import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ReceiverLedger } from '../src/receiver/ledger.js';
import { RESERVATION_SCENARIOS, buildReservationScenario, runReservationScenario } from '../src/experiments/reservations.js';

// T14, supervisor-written acceptance tests: a second job, warehouse reservations, on the same worker
// harness, receiver and fault points as invoices. Ten units of stock; every reservation is three.
// A correct worker (tests/fixtures/idempotent-reservation-worker.ts) leaves seven units after one
// reservation or any retry of it, and four after two distinct reservations. The labelled faulty
// sample (src/worker/reservation-worker.ts) reserves again on every redelivery.

const dir = path.resolve('.private', `reservation-tests-${crypto.randomBytes(4).toString('hex')}`);
const FIXED = 'tests/fixtures/idempotent-reservation-worker.ts';
const FAULTY = 'src/worker/reservation-worker.ts';
const db = (name: string) => path.join(dir, `${name}.db`);

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('the reservation scenarios mirror the invoice matrix and are deterministic', () => {
  assert.deepStrictEqual([...RESERVATION_SCENARIOS], ['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07']);
  for (const id of RESERVATION_SCENARIOS) {
    const def = buildReservationScenario(id, 1);
    assert.strictEqual(def.id, id);
    assert.strictEqual(def.sku, 'SKU-1');
    assert.strictEqual(def.initialStock, 10);
    assert.deepStrictEqual(buildReservationScenario(id, 1), def, 'the same seed gives the same case');
    assert.notDeepStrictEqual(buildReservationScenario(id, 2).deliveries.map(d => d.operationId), def.deliveries.map(d => d.operationId));
  }
  assert.deepStrictEqual(buildReservationScenario('R03', 1).deliveries.map(d => d.fault), ['post_commit', 'none']);
  assert.deepStrictEqual(buildReservationScenario('R04', 1).deliveries.map(d => d.fault), ['lost_reply', 'none']);
  assert.deepStrictEqual(buildReservationScenario('R05', 1).deliveries.map(d => d.fault), ['pre_write', 'none']);
  assert.strictEqual(buildReservationScenario('R06', 1).expected.stock, 4);
  assert.deepStrictEqual(buildReservationScenario('R07', 1).deliveries.map(d => d.quantity), [3, 5]);
  assert.strictEqual(buildReservationScenario('R07', 1).expected.finalOutcome, 'conflict');
});

test('T14: one reservation leaves seven units, and so does every retry of it, on a correct worker', async () => {
  for (const id of ['R01', 'R02', 'R03', 'R04', 'R05'] as const) {
    const obs = await runReservationScenario(buildReservationScenario(id, 1), { workerPath: FIXED, dbPath: db(`fixed-${id}`) });
    assert.strictEqual(obs.verdict, 'PASS', `${id}: ${obs.reasons.join('; ')}`);
    assert.strictEqual(obs.stock, 7, id);
    assert.strictEqual(obs.reservations.length, 1, id);
    assert.ok(obs.deliveries.every(d => d.triggerConfirmed), `${id} confirmed every trigger`);
  }
});

test('T14: a distinct second reservation leaves four units, and a changed quantity is a conflict', async () => {
  const distinct = await runReservationScenario(buildReservationScenario('R06', 1), { workerPath: FIXED, dbPath: db('fixed-R06') });
  assert.strictEqual(distinct.verdict, 'PASS', distinct.reasons.join('; '));
  assert.strictEqual(distinct.stock, 4);
  assert.deepStrictEqual(distinct.reservations.map(r => r.operationId).sort(), ['res-A-1', 'res-B-1']);
  assert.deepStrictEqual(distinct.deliveries.map(d => d.stockAfter), [7, 4, 4]);

  const reuse = await runReservationScenario(buildReservationScenario('R07', 1), { workerPath: FIXED, dbPath: db('fixed-R07') });
  assert.strictEqual(reuse.verdict, 'PASS', reuse.reasons.join('; '));
  assert.deepStrictEqual(reuse.deliveries.map(d => d.outcome), ['completed', 'conflict']);
  assert.strictEqual(reuse.stock, 7);
  assert.strictEqual(reuse.reservations.length, 1);
});

test('T14: the labelled faulty reservation sample reserves again on a redelivery', async () => {
  const normal = await runReservationScenario(buildReservationScenario('R01', 1), { workerPath: FAULTY, dbPath: db('faulty-R01') });
  assert.strictEqual(normal.verdict, 'PASS', 'the normal path works');
  assert.strictEqual(normal.stock, 7);

  const duplicate = await runReservationScenario(buildReservationScenario('R02', 1), { workerPath: FAULTY, dbPath: db('faulty-R02') });
  assert.strictEqual(duplicate.verdict, 'FAIL');
  assert.strictEqual(duplicate.stock, 4, 'six units are gone for one order');
  assert.strictEqual(duplicate.reservations.length, 2);
  assert.ok(duplicate.reasons.includes('stock: expected 7, observed 4'), duplicate.reasons.join('; '));
  assert.ok(duplicate.reasons.includes('res-A-1: expected 1 reservation(s) of 3, observed 2'), duplicate.reasons.join('; '));

  const crash = await runReservationScenario(buildReservationScenario('R03', 1), { workerPath: FAULTY, dbPath: db('faulty-R03') });
  assert.strictEqual(crash.verdict, 'FAIL');
  assert.strictEqual(crash.deliveries[0].outcome, 'crashed_post_commit');
  assert.ok(crash.triggerEvents.includes('trigger_post_commit'));
  assert.strictEqual(crash.stock, 4);

  const beforeWrite = await runReservationScenario(buildReservationScenario('R05', 1), { workerPath: FAULTY, dbPath: db('faulty-R05') });
  assert.strictEqual(beforeWrite.verdict, 'PASS', 'a crash before the write leaves nothing to repeat');
  assert.strictEqual(beforeWrite.deliveries[0].outcome, 'crashed_pre_write');
  assert.strictEqual(beforeWrite.stock, 7);

  const reuse = await runReservationScenario(buildReservationScenario('R07', 1), { workerPath: FAULTY, dbPath: db('faulty-R07') });
  assert.strictEqual(reuse.verdict, 'FAIL', 'without a key the changed quantity is reserved silently');
  assert.strictEqual(reuse.stock, 2);
});

test('a reservation run never touches the invoice worker or its tables', async () => {
  const obs = await runReservationScenario(buildReservationScenario('R02', 1), { workerPath: FIXED, dbPath: db('separate') });
  assert.strictEqual(obs.workerPath, FIXED);
  const ledger = new ReceiverLedger(db('separate'));
  try {
    assert.strictEqual(ledger.getInvoiceCount(), 0);
    assert.strictEqual(ledger.getReservationCount(), 1);
  } finally {
    ledger.close();
  }
});
