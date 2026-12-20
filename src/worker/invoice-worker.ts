import child_process from 'node:child_process';
import path from 'node:path';
import { ReceiverLedger } from '../receiver/ledger.js';

export interface Job {
  id: string;
  operationId: string;
  amount: number;
  attempt: number;
  sku?: string;
  quantity?: number;
}

export type FaultType = 'none' | 'post_commit' | 'lost_reply' | 'pre_write';

export interface RunOptions {
  workerPath?: string;
  fault?: FaultType;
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
export function safeChildEnv(): NodeJS.ProcessEnv {
  const allowlist = ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'windir', 'ComSpec', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA'];
  const env: NodeJS.ProcessEnv = {};
  for (const key of allowlist) {
    if (process.env[key] !== undefined) {
      env[key] = process.env[key];
    }
  }
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('DQ_')) {
      env[key] = process.env[key];
    }
  }
  return env;
}

export async function runWorkerJob(
  job: Job,
  ledger: ReceiverLedger,
  faultyOrOptions?: boolean | RunOptions,
  onBarrier: () => void = () => {}
): Promise<void> {
  let workerPath = process.env.DQ_WORKER_PATH ? path.resolve(process.env.DQ_WORKER_PATH) : path.resolve('src/worker/child-worker.ts');
  let fault: FaultType = 'none';

  if (typeof faultyOrOptions === 'boolean') {
    fault = faultyOrOptions ? 'post_commit' : 'none';
  } else if (faultyOrOptions && typeof faultyOrOptions === 'object') {
    if (faultyOrOptions.workerPath) {
      workerPath = path.resolve(faultyOrOptions.workerPath);
    }
    if (faultyOrOptions.fault) {
      fault = faultyOrOptions.fault;
    } else {
      fault = 'none';
    }
  } else {
    fault = 'none';
  }

  return new Promise((resolve, reject) => {
    const child = child_process.fork(workerPath, [], {
      execArgv: ['--import', 'tsx'],
      serialization: 'json',
      env: safeChildEnv()
    });

    let settled = false;
    let barrierObserved = false;
    let killed = false;
    let exitReceived = false;
    let exitCode: number | null = null;
    let exitSignal: string | null = null;

    const timeoutMs = process.env.DQ_WORKER_TIMEOUT_MS ? Number.parseInt(process.env.DQ_WORKER_TIMEOUT_MS, 10) : 30000;
    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        try { child.kill(); } catch {}
        reject(new Error('WORKER_TIMEOUT'));
      }
    }, timeoutMs);

    const checkSettle = () => {
      if (settled || !exitReceived) return;
      settled = true;
      clearTimeout(timeout);

      if (fault === 'pre_write') {
        if (barrierObserved && killed) {
          reject(new Error('WORKER_CRASH_PRE_WRITE'));
        } else {
          reject(new Error(`Worker exited with code ${exitCode}` + (exitSignal ? ` signal ${exitSignal}` : '')));
        }
      } else if (fault === 'lost_reply') {
        if (barrierObserved && killed) {
          reject(new Error('WORKER_CRASH_LOST_REPLY'));
        } else {
          reject(new Error(`Worker exited with code ${exitCode}` + (exitSignal ? ` signal ${exitSignal}` : '')));
        }
      } else if (fault === 'post_commit') {
        if (barrierObserved && killed) {
          reject(new Error('WORKER_CRASH_POST_COMMIT'));
        } else {
          reject(new Error(`Worker exited with code ${exitCode}` + (exitSignal ? ` signal ${exitSignal}` : '')));
        }
      } else {
        if (exitCode === 0) {
          resolve();
        } else {
          reject(new Error(`Worker exited with code ${exitCode}`));
        }
      }
    };

    child.on('message', (msg: any) => {
      if (!msg) return;
      if (msg.type === 'COMMIT_REQUEST') {
        if (fault === 'pre_write') {
          // Do not touch ledger, record barrier event trigger_pre_write, kill worker
          barrierObserved = true;
          onBarrier();
          try {
            ledger.recordBarrier('trigger_pre_write');
          } catch {}
          killed = child.kill('SIGTERM');
          return;
        }

        const res = ledger.createInvoice({
          invoiceId: msg.invoiceId,
          operationId: msg.operationId,
          amount: msg.amount,
          idempotencyKey: msg.idempotencyKey
        });
        if (res.status === 'conflict') {
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            try { child.kill(); } catch {}
            reject(new Error('RECEIVER_CONFLICT'));
          }
          return;
        }

        if (fault === 'lost_reply') {
          barrierObserved = true;
          onBarrier();
          try {
            ledger.recordBarrier('trigger_lost_reply');
          } catch {}
          killed = child.kill('SIGTERM');
          return;
        }

        child.send({ type: 'COMMIT_RESPONSE', status: res.status, invoiceId: res.invoiceId });
      } else if (msg.type === 'RESERVE_REQUEST') {
        if (fault === 'pre_write') {
          barrierObserved = true;
          onBarrier();
          try {
            ledger.recordBarrier('trigger_pre_write');
          } catch {}
          killed = child.kill('SIGTERM');
          return;
        }

        const res = ledger.createReservation({
          reservationId: msg.reservationId,
          operationId: msg.operationId,
          sku: msg.sku,
          quantity: msg.quantity,
          idempotencyKey: msg.idempotencyKey
        });
        if (res.status === 'conflict') {
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            try { child.kill(); } catch {}
            reject(new Error('RECEIVER_CONFLICT'));
          }
          return;
        }
        if (res.status === 'insufficient') {
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            try { child.kill(); } catch {}
            reject(new Error('RECEIVER_INSUFFICIENT_STOCK'));
          }
          return;
        }

        if (fault === 'lost_reply') {
          barrierObserved = true;
          onBarrier();
          try {
            ledger.recordBarrier('trigger_lost_reply');
          } catch {}
          killed = child.kill('SIGTERM');
          return;
        }

        child.send({ type: 'RESERVE_RESPONSE', status: res.status, reservationId: res.reservationId });
      } else if (msg.type === 'BARRIER_REACHED') {
        barrierObserved = true;
        onBarrier();
        if (fault === 'post_commit') {
          try {
            ledger.recordBarrier('trigger_post_commit');
          } catch {}
          killed = child.kill('SIGTERM');
        } else if (fault === 'none') {
          child.send({ type: 'ACK_PERMISSION' });
        } else {
          if (!killed) {
            killed = child.kill('SIGTERM');
          }
        }
      } else if (msg.type === 'COMPLETED') {
        if (!settled && fault === 'none') {
          // Will resolve on exit or completion
        }
      }
    });

    child.on('exit', (code, signal) => {
      exitReceived = true;
      exitCode = code;
      exitSignal = signal;
      checkSettle();
    });

    // Send job to child
    child.send({ type: 'RUN_JOB', job });
  });
}
