import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ReceiverLedger } from '../src/receiver/ledger.js';

// T14, supervisor-written: the receiver side of the second job, warehouse reservations. It keeps
// stock per SKU and the same idempotency-key contract as invoices: a repeated key replays, a
// changed request with the same key is a conflict, and only a created reservation takes stock.

const dir = path.resolve('.private', `reservation-receiver-${crypto.randomBytes(4).toString('hex')}`);
const db = (name: string) => path.join(dir, `${name}.db`);

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('receiver: keyless requests each reserve; a repeated key replays; a changed quantity conflicts', () => {
  const ledger = new ReceiverLedger(db('contract'));
  try {
    ledger.setStock('SKU-1', 10);
    assert.strictEqual(ledger.getStock('SKU-1'), 10);
    assert.strictEqual(ledger.getStock('SKU-2'), null);

    assert.strictEqual(ledger.createReservation({ reservationId: 'res_1', operationId: 'op_1', sku: 'SKU-1', quantity: 3 }).status, 'created');
    assert.strictEqual(ledger.createReservation({ reservationId: 'res_2', operationId: 'op_1', sku: 'SKU-1', quantity: 3 }).status, 'created');
    assert.strictEqual(ledger.getStock('SKU-1'), 4, 'two keyless requests reserve twice');

    const first = ledger.createReservation({ reservationId: 'res_3', operationId: 'op_2', sku: 'SKU-1', quantity: 3, idempotencyKey: 'op_2' });
    const again = ledger.createReservation({ reservationId: 'res_4', operationId: 'op_2', sku: 'SKU-1', quantity: 3, idempotencyKey: 'op_2' });
    assert.deepStrictEqual([first.status, again.status], ['created', 'replayed']);
    assert.strictEqual(again.reservationId, 'res_3', 'a replay returns the original reservation');
    assert.strictEqual(ledger.getStock('SKU-1'), 1);

    const changed = ledger.createReservation({ reservationId: 'res_5', operationId: 'op_2', sku: 'SKU-1', quantity: 5, idempotencyKey: 'op_2' });
    assert.strictEqual(changed.status, 'conflict');
    assert.strictEqual(ledger.getStock('SKU-1'), 1, 'a conflict changes nothing');

    const short = ledger.createReservation({ reservationId: 'res_6', operationId: 'op_3', sku: 'SKU-1', quantity: 3, idempotencyKey: 'op_3' });
    assert.strictEqual(short.status, 'insufficient');
    assert.strictEqual(ledger.getStock('SKU-1'), 1, 'a request larger than the stock changes nothing');

    assert.deepStrictEqual(ledger.getReservations().map(r => [r.id, r.operation_id, r.sku, r.quantity]), [
      ['res_1', 'op_1', 'SKU-1', 3],
      ['res_2', 'op_1', 'SKU-1', 3],
      ['res_3', 'op_2', 'SKU-1', 3]
    ]);
    assert.strictEqual(ledger.getReservationCount(), 3);
    assert.strictEqual(ledger.getInvoiceCount(), 0, 'reservations are not invoices');
  } finally {
    ledger.close();
  }
});

test('receiver: a reopened ledger still replays a reservation key', () => {
  const file = db('reopen');
  const first = new ReceiverLedger(file);
  first.setStock('SKU-1', 10);
  first.createReservation({ reservationId: 'res_1', operationId: 'op_1', sku: 'SKU-1', quantity: 3, idempotencyKey: 'op_1' });
  first.close();
  const second = new ReceiverLedger(file);
  try {
    assert.strictEqual(second.createReservation({ reservationId: 'res_2', operationId: 'op_1', sku: 'SKU-1', quantity: 3, idempotencyKey: 'op_1' }).status, 'replayed');
    assert.strictEqual(second.getStock('SKU-1'), 7);
    assert.strictEqual(second.getReservationCount(), 1);
  } finally {
    second.close();
  }
});

test('receiver: invoices keep working beside reservations', () => {
  const ledger = new ReceiverLedger(db('both'));
  try {
    ledger.setStock('SKU-1', 10);
    ledger.createReservation({ reservationId: 'res_1', operationId: 'op_1', sku: 'SKU-1', quantity: 3, idempotencyKey: 'op_1' });
    assert.strictEqual(ledger.createInvoice({ invoiceId: 'inv_1', operationId: 'op_1', amount: 100, idempotencyKey: 'op_1' }).status, 'created', 'the key spaces are separate');
    assert.strictEqual(ledger.getInvoiceCount(), 1);
    assert.strictEqual(ledger.getReservationCount(), 1);
  } finally {
    ledger.close();
  }
});
