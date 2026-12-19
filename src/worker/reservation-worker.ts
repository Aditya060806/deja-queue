// Labelled faulty sample: sends no idempotency key, so a redelivered job reserves stock again. Do not fix on main.
// The second job of the harness, warehouse reservations, speaks the same protocol as the invoice worker.
process.on('message', (msg: any) => {
  if (!msg) return;
  if (msg.type === 'RUN_JOB') {
    const job = msg.job;
    process.send?.({
      type: 'RESERVE_REQUEST',
      reservationId: `res_${job.id}`,
      operationId: job.operationId,
      sku: job.sku,
      quantity: job.quantity
    });
  } else if (msg.type === 'RESERVE_RESPONSE') {
    process.send?.({ type: 'BARRIER_REACHED' });
  } else if (msg.type === 'ACK_PERMISSION') {
    process.send?.({ type: 'COMPLETED' });
    setTimeout(() => process.exit(0), 50);
  }
});
