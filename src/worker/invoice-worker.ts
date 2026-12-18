import { ReceiverLedger } from '../../src/receiver/ledger.js';
import crypto from 'node:crypto';

export interface Job {
  id: string;
  operationId: string;
  amount: number;
  attempt: number;
}

export class DisposableQueue {
  private queue: Job[] = [];

  public enqueue(job: Job) {
    this.queue.push(job);
  }

  public dequeue(): Job | undefined {
    return this.queue.shift();
  }
}

export async function runWorkerJob(
  job: Job,
  ledger: ReceiverLedger,
  faulty: boolean,
  onBarrier: () => void
) {
  // Simulate invoice creation & commit to ledger
  const invoiceId = `inv_${crypto.randomUUID()}`;
  const committed = ledger.commitInvoice(invoiceId, job.operationId, job.amount);

  if (committed) {
    ledger.recordBarrier('receiver_commit_success');
  }

  onBarrier();

  if (faulty) {
    // Faulty behavior: crash/terminate worker AFTER commit but BEFORE ACK / persistent state marker
    // Simulate abrupt stop by throwing or exiting child work context simulation
    throw new Error('WORKER_CRASH_POST_COMMIT');
  }

  ledger.recordBarrier('worker_ack_success');
}
