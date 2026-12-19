// Test fixture: a correct reservation worker. It is the labelled faulty sample
// (src/worker/reservation-worker.ts) with one change: every reserve request carries the logical
// operation id as the receiver's idempotency key, so a redelivered job cannot reserve twice.
process.on('message', (msg: any) => {
  if (!msg) return;
  if (msg.type === 'RUN_JOB') {
    const job = msg.job;
    process.send?.({
      type: 'RESERVE_REQUEST',
      reservationId: `res_${job.id}`,
      operationId: job.operationId,
      sku: job.sku,
      quantity: job.quantity,
      idempotencyKey: job.operationId
    });
  } else if (msg.type === 'RESERVE_RESPONSE') {
    process.send?.({ type: 'BARRIER_REACHED' });
  } else if (msg.type === 'ACK_PERMISSION') {
    process.send?.({ type: 'COMPLETED' });
    setTimeout(() => process.exit(0), 50);
  }
});
