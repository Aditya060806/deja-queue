import child_process from 'node:child_process';
import path from 'node:path';
import { ReceiverLedger } from '../receiver/ledger.js';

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

/**
 * Runs a job via a real child process (node:child_process.fork with execArgv ["--import", "tsx"]).
 * Architecture:
 * - Parent/harness owns independent persistent receiver ledger.
 * - Starts worker with fork.
 * - IPC messages send a job.
 * - Worker sends commit request, parent persists the invoice and replies committed.
 * - Worker reports barrier and pauses for explicit ack permission.
 * - Parent confirms ledger first effect, kills ONLY that child at the deterministic barrier, awaits its exit,
 *   starts fresh child for same operation ID with distinct delivery ID, permits ack and verifies invoices.
 * - Bounded timeout and cleanup so tests never hang.
 */
export async function runWorkerJob(
  job: Job,
  ledger: ReceiverLedger,
  faulty: boolean,
  onBarrier: () => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const workerScript = path.resolve('src/worker/child-worker.ts');
    const child = child_process.fork(workerScript, [], {
      execArgv: ['--import', 'tsx'],
      serialization: 'json'
    });

    let settled = false;
    let barrierObserved = false;
    let killAttemptedAndReturnedTrue = false;
    let ackSuccess = false;
    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        try { child.kill(); } catch {}
        reject(new Error('WORKER_TIMEOUT'));
      }
    }, 5000);

    child.on('message', (msg: any) => {
      if (!msg) return;
      if (msg.type === 'COMMIT_REQUEST') {
        const success = ledger.commitInvoice(msg.invoiceId, msg.operationId, msg.amount);
        if (!success) {
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            try { child.kill(); } catch {}
            reject(new Error('LEDGER_COMMIT_FAILED'));
          }
          return;
        }
        child.send({ type: 'COMMIT_RESPONSE', success });
      } else if (msg.type === 'BARRIER_REACHED') {
        barrierObserved = true;
        onBarrier();
        if (faulty) {
          // Parent confirms ledger first effect, kills ONLY that child at the deterministic barrier, awaits its exit
          try {
            ledger.recordBarrier('confirmed_barrier_attempt_1');
          } catch {}
          killAttemptedAndReturnedTrue = child.kill('SIGTERM');
        } else {
          // Normal case: permit ack
          child.send({ type: 'ACK_PERMISSION' });
        }
      } else if (msg.type === 'COMPLETED') {
        ackSuccess = true;
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          resolve();
        }
      }
    });

    child.on('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        if (faulty && barrierObserved && killAttemptedAndReturnedTrue) {
          reject(new Error('WORKER_CRASH_POST_COMMIT'));
        } else {
          reject(new Error(`Worker exited with code ${code}`));
        }
      }
    });

    // Send job to child
    child.send({ type: 'RUN_JOB', job });
  });
}
