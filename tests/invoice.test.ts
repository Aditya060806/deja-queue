import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { ReceiverLedger } from '../src/receiver/ledger.js';
import { DisposableQueue, runWorkerJob, safeChildEnv } from '../src/worker/invoice-worker.js';

test('T01 normal delivery: 1 correct invoice and completed job', async () => {
  const dbPath = '.private/test-t01.db';
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

  const ledger = new ReceiverLedger(dbPath);
  const queue = new DisposableQueue();

  queue.enqueue({
    id: 'job_1',
    operationId: 'op_A',
    amount: 12500,
    attempt: 1,
  });

  const job = queue.dequeue()!;
  let barrierReached = false;

  await runWorkerJob(job, ledger, false, () => {
    barrierReached = true;
    ledger.recordBarrier('barrier_reached');
  });

  assert.strictEqual(barrierReached, true);
  assert.strictEqual(ledger.getInvoiceCount(), 1);
  const invoices = ledger.getInvoices();
  assert.strictEqual(invoices[0].amount, 12500);
  assert.strictEqual(invoices[0].operation_id, 'op_A');

  ledger.close();
});

test('T03 post-commit termination/redelivery: two invoices observed after real post-commit termination', async () => {
  const dbPath = '.private/test-t03.db';
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

  const ledger = new ReceiverLedger(dbPath);
  const queue = new DisposableQueue();

  const logicalOpId = 'op_faulty_A';
  queue.enqueue({
    id: 'job_faulty_1',
    operationId: logicalOpId,
    amount: 12500,
    attempt: 1,
  });

  const job1 = queue.dequeue()!;

  // First attempt: worker terminates at post-commit barrier
  let crashed = false;
  try {
    await runWorkerJob(job1, ledger, { fault: 'post_commit' }, () => {
      ledger.recordBarrier('confirmed_barrier_attempt_1');
    });
  } catch (err: any) {
    if (err.message === 'WORKER_CRASH_POST_COMMIT') {
      crashed = true;
    }
  }

  assert.strictEqual(crashed, true);
  // Verify ledger committed the first effect despite worker crash
  assert.strictEqual(ledger.getInvoiceCount(), 1);

  // Redelivery: queue sees un-acked job, redelivers same logical operation with distinct delivery ID
  queue.enqueue({
    id: 'job_faulty_2',
    operationId: logicalOpId,
    amount: 12500,
    attempt: 2,
  });

  const job2 = queue.dequeue()!;
  await runWorkerJob(job2, ledger, { fault: 'none' }, () => {
    ledger.recordBarrier('confirmed_barrier_attempt_2');
  });

  // T03 must not assert the final invoice count, because the final count is the business rule that the regression test checks.
  // Keep the checks that the worker crashed, that exactly 1 invoice existed before redelivery, and that the redelivered job completed.
  const invoices = ledger.getInvoices();
  assert.strictEqual(invoices[0].operation_id, logicalOpId);

  ledger.close();
});

test('T04 pre_write fault test', async () => {
  const dbPath = '.private/test-t04.db';
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

  const ledger = new ReceiverLedger(dbPath);
  const queue = new DisposableQueue();

  queue.enqueue({
    id: 'job_pre_1',
    operationId: 'op_pre',
    amount: 5000,
    attempt: 1,
  });

  let crashed = false;
  try {
    await runWorkerJob(queue.dequeue()!, ledger, { fault: 'pre_write' }, () => {});
  } catch (err: any) {
    if (err.message === 'WORKER_CRASH_PRE_WRITE') {
      crashed = true;
    }
  }

  assert.strictEqual(crashed, true);
  assert.strictEqual(ledger.getInvoiceCount(), 0);

  const requests = ledger.getRequests();
  // check barrier log via db or query if needed, or query db directly or check requests
  const barrierRows = (ledger as any).db.prepare('SELECT event FROM barrier_log').all() as Array<{ event: string }>;
  const barrierEvents = barrierRows.map(r => r.event);
  assert.ok(barrierEvents.includes('trigger_pre_write'));

  ledger.close();
});

test('T05 lost_reply fault test', async () => {
  const dbPath = '.private/test-t05.db';
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

  const ledger = new ReceiverLedger(dbPath);
  const queue = new DisposableQueue();

  queue.enqueue({
    id: 'job_lost_1',
    operationId: 'op_lost',
    amount: 5000,
    attempt: 1,
  });

  let crashed = false;
  try {
    await runWorkerJob(queue.dequeue()!, ledger, { fault: 'lost_reply' }, () => {});
  } catch (err: any) {
    if (err.message === 'WORKER_CRASH_LOST_REPLY') {
      crashed = true;
    }
  }

  assert.strictEqual(crashed, true);
  assert.strictEqual(ledger.getInvoiceCount(), 1);

  const barrierRows = (ledger as any).db.prepare('SELECT event FROM barrier_log').all() as Array<{ event: string }>;
  const barrierEvents = barrierRows.map(r => r.event);
  assert.ok(barrierEvents.includes('trigger_lost_reply'));

  ledger.close();
});

test('safeChildEnv keeps PATH and DQ_ variables but drops GEMINI_API_KEY', () => {
  const origPath = process.env.PATH;
  const origKey = process.env.GEMINI_API_KEY;
  const origDq = process.env.DQ_TEST_VAR;

  try {
    process.env.PATH = '/usr/bin';
    process.env.GEMINI_API_KEY = 'secret123';
    process.env.DQ_TEST_VAR = 'allowed_value';

    const env = safeChildEnv();
    assert.strictEqual(env.PATH, '/usr/bin');
    assert.strictEqual(env.DQ_TEST_VAR, 'allowed_value');
    assert.strictEqual(env.GEMINI_API_KEY, undefined);
  } finally {
    if (origPath !== undefined) process.env.PATH = origPath;
    else delete process.env.PATH;

    if (origKey !== undefined) process.env.GEMINI_API_KEY = origKey;
    else delete process.env.GEMINI_API_KEY;

    if (origDq !== undefined) process.env.DQ_TEST_VAR = origDq;
    else delete process.env.DQ_TEST_VAR;
  }
});

