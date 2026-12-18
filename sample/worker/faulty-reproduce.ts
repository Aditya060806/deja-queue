import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { ReceiverLedger } from '../../src/receiver/ledger.js';
import { DisposableQueue, runWorkerJob } from '../../src/worker/invoice-worker.js';

test('REGRESSION REPRODUCTION: prints count and fails with assertion count != 1 on faulty behavior', async () => {
  const dbPath = '.private/regression.db';
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

  const ledger = new ReceiverLedger(dbPath);
  const queue = new DisposableQueue();

  const opId = 'op_reg_1';
  queue.enqueue({ id: 'j1', operationId: opId, amount: 1000, attempt: 1 });
  
  const workerPath = process.env.DQ_WORKER_PATH;
  try {
    await runWorkerJob(
      queue.dequeue()!,
      ledger,
      workerPath ? { workerPath, fault: 'post_commit' } : true,
      () => {}
    );
  } catch {}

  queue.enqueue({ id: 'j2', operationId: opId, amount: 1000, attempt: 2 });
  await runWorkerJob(
    queue.dequeue()!,
    ledger,
    workerPath ? { workerPath, fault: 'none' } : false,
    () => {}
  );

  const count = ledger.getInvoiceCount();
  console.log(`Reproduction invoice count: ${count}`);
  ledger.close();

  assert.strictEqual(count, 1, `Expected invoice count to be 1, but got ${count} (duplicate detected)`);
});
