// Child worker script for IPC handling
process.on('message', async (msg: any) => {
  if (!msg || msg.type !== 'RUN_JOB') return;
  const job = msg.job;

  // Simulate work and send commit request to parent ledger
  const invoiceId = `inv_${job.operationId}`;
  const idempotencyKey = job.operationId;
  
  if (process.send) {
    process.send({
      type: 'COMMIT_REQUEST',
      invoiceId,
      operationId: job.operationId,
      amount: job.amount,
      idempotencyKey
    });
  }
});

// Listen for commit response from parent
process.on('message', (msg: any) => {
  if (!msg) return;
  if (msg.type === 'COMMIT_RESPONSE') {
    // Reached barrier
    if (process.send) {
      process.send({ type: 'BARRIER_REACHED' });
    }
  } else if (msg.type === 'ACK_PERMISSION') {
    if (process.send) {
      process.send({ type: 'COMPLETED' });
    }
    setTimeout(() => process.exit(0), 50);
  }
});
