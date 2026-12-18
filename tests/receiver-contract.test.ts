import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { ReceiverLedger } from '../src/receiver/ledger.js';

test('receiver contract: keyless twice gives 2 invoices', async () => {
  const dbPath = '.private/test-contract-1.db';
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

  const ledger = new ReceiverLedger(dbPath);

  ledger.createInvoice({ invoiceId: 'inv_1', operationId: 'op_1', amount: 100 });
  ledger.createInvoice({ invoiceId: 'inv_2', operationId: 'op_1', amount: 100 });

  assert.strictEqual(ledger.getInvoiceCount(), 2);
  ledger.close();
});

test('receiver contract: same key and payload twice gives 1 invoice and then replayed', async () => {
  const dbPath = '.private/test-contract-2.db';
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

  const ledger = new ReceiverLedger(dbPath);

  ledger.createInvoice({ invoiceId: 'inv_1', operationId: 'op_1', amount: 100, idempotencyKey: 'key_abc' });
  ledger.createInvoice({ invoiceId: 'inv_2', operationId: 'op_1', amount: 100, idempotencyKey: 'key_abc' });

  assert.strictEqual(ledger.getInvoiceCount(), 1);
  const requests = ledger.getRequests();
  assert.strictEqual(requests.length, 2);
  assert.strictEqual(requests[0].status, 'created');
  assert.strictEqual(requests[1].status, 'replayed');
  ledger.close();
});

test('receiver contract: same key with different amount gives conflict and still 1 invoice', async () => {
  const dbPath = '.private/test-contract-3.db';
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

  const ledger = new ReceiverLedger(dbPath);

  ledger.createInvoice({ invoiceId: 'inv_1', operationId: 'op_1', amount: 100, idempotencyKey: 'key_abc' });
  
  const res = ledger.createInvoice({ invoiceId: 'inv_2', operationId: 'op_2', amount: 200, idempotencyKey: 'key_abc' });
  assert.strictEqual(res.status, 'conflict');

  assert.strictEqual(ledger.getInvoiceCount(), 1);
  const requests = ledger.getRequests();
  assert.strictEqual(requests.length, 2);
  assert.strictEqual(requests[1].status, 'conflict');
  ledger.close();
});

test('receiver contract: ledger reopened from the same file still replays the key', async () => {
  const dbPath = '.private/test-contract-4.db';
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

  let ledger = new ReceiverLedger(dbPath);

  ledger.createInvoice({ invoiceId: 'inv_1', operationId: 'op_1', amount: 100, idempotencyKey: 'key_persist' });
  assert.strictEqual(ledger.getInvoiceCount(), 1);
  ledger.close();

  // Reopen
  ledger = new ReceiverLedger(dbPath);
  ledger.createInvoice({ invoiceId: 'inv_2', operationId: 'op_1', amount: 100, idempotencyKey: 'key_persist' });

  assert.strictEqual(ledger.getInvoiceCount(), 1);
  const requests = ledger.getRequests();
  assert.strictEqual(requests[requests.length - 1].status, 'replayed');
  ledger.close();
});
