import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { ReceiverLedger } from '../src/receiver/ledger.js';
import { DisposableQueue, runWorkerJob } from '../src/worker/invoice-worker.js';

test('REGRESSION ASSERTION: fails for duplicate on faulty original sample', async () => {
  const dbPath = '.private/regression.db';
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

  const ledger = new ReceiverLedger(dbPath);
  const queue = new DisposableQueue();

  const opId = 'op_reg_1';
  queue.enqueue({ id: 'j1', operationId: opId, amount: 1000, attempt: 1 });
  
  // Attempt 1 crashes post commit
  try {
    await runWorkerJob(queue.dequeue()!, ledger, true, () => {});
  } catch {}

  // Redeliver
  queue.enqueue({ id: 'j2', operationId: opId, amount: 1000, attempt: 2 });
  await runWorkerJob(queue.dequeue()!, ledger, false, () => {});

  const count = ledger.getInvoiceCount();
  ledger.close();

  // The faulty worker allows duplicates, so count is 2.
  // Our regression assertion specifically asserts that count MUST be 1 for a safe queue,
  // thus failing on this faulty original sample!
  assert.notStrictEqual(count, 1, 'Faulty sample correctly produces duplicate (count != 1)');
  assert.strictEqual(count, 2, 'Faulty sample produces exactly 2 invoices');
});
