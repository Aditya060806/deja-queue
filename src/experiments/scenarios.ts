import fs from 'node:fs';
import path from 'node:path';
import { ReceiverLedger } from '../receiver/ledger.js';
import { runWorkerJob, FaultType } from '../worker/invoice-worker.js';

export type ScenarioId = 'T01' | 'T02' | 'T03' | 'T04' | 'T05' | 'T06' | 'T07';

export interface Delivery {
  deliveryId: string;
  operationId: string;
  amount: number;
  attempt: number;
  fault: FaultType;
}

export interface ScenarioDefinition {
  id: ScenarioId;
  title: string;
  seed: number;
  deliveries: Delivery[];
  expected: {
    invoices: Array<{ operationId: string; amount: number }>;
    finalOutcome: 'completed' | 'conflict';
  };
}

export interface DeliveryObservation {
  deliveryId: string;
  operationId: string;
  attempt: number;
  fault: FaultType;
  outcome: 'completed' | 'crashed_pre_write' | 'crashed_lost_reply' | 'crashed_post_commit' | 'conflict' | 'timeout' | 'error';
  errorMessage?: string;
  invoiceCountAfter: number;
  triggerConfirmed: boolean;
}

export interface ScenarioObservation {
  id: ScenarioId;
  seed: number;
  workerPath: string;
  deliveries: DeliveryObservation[];
  triggerEvents: string[];
  invoices: Array<{ id: string; operationId: string; amount: number; createdAt: string }>;
  requests: Array<{ seq: number; receivedAt: string; idempotencyKey: string | null; operationId: string; amount: number; status: string }>;
  verdict: 'PASS' | 'FAIL' | 'INCONCLUSIVE';
  reasons: string[];
}

export function buildScenario(id: ScenarioId, seed: number = 1): ScenarioDefinition {
  const opA = `op-A-${seed}`;
  const opB = `op-B-${seed}`;

  switch (id) {
    case 'T01':
      return {
        id: 'T01',
        title: 'T01 normal',
        seed,
        deliveries: [
          { deliveryId: `dlv-T01-1-${seed}`, operationId: opA, amount: 12500, attempt: 1, fault: 'none' }
        ],
        expected: {
          invoices: [{ operationId: opA, amount: 12500 }],
          finalOutcome: 'completed'
        }
      };
    case 'T02':
      return {
        id: 'T02',
        title: 'T02 duplicate delivery',
        seed,
        deliveries: [
          { deliveryId: `dlv-T02-1-${seed}`, operationId: opA, amount: 12500, attempt: 1, fault: 'none' },
          { deliveryId: `dlv-T02-2-${seed}`, operationId: opA, amount: 12500, attempt: 2, fault: 'none' }
        ],
        expected: {
          invoices: [{ operationId: opA, amount: 12500 }],
          finalOutcome: 'completed'
        }
      };
    case 'T03':
      return {
        id: 'T03',
        title: 'T03 crash after commit',
        seed,
        deliveries: [
          { deliveryId: `dlv-T03-1-${seed}`, operationId: opA, amount: 12500, attempt: 1, fault: 'post_commit' },
          { deliveryId: `dlv-T03-2-${seed}`, operationId: opA, amount: 12500, attempt: 2, fault: 'none' }
        ],
        expected: {
          invoices: [{ operationId: opA, amount: 12500 }],
          finalOutcome: 'completed'
        }
      };
    case 'T04':
      return {
        id: 'T04',
        title: 'T04 lost reply',
        seed,
        deliveries: [
          { deliveryId: `dlv-T04-1-${seed}`, operationId: opA, amount: 12500, attempt: 1, fault: 'lost_reply' },
          { deliveryId: `dlv-T04-2-${seed}`, operationId: opA, amount: 12500, attempt: 2, fault: 'none' }
        ],
        expected: {
          invoices: [{ operationId: opA, amount: 12500 }],
          finalOutcome: 'completed'
        }
      };
    case 'T05':
      return {
        id: 'T05',
        title: 'T05 crash before write',
        seed,
        deliveries: [
          { deliveryId: `dlv-T05-1-${seed}`, operationId: opA, amount: 12500, attempt: 1, fault: 'pre_write' },
          { deliveryId: `dlv-T05-2-${seed}`, operationId: opA, amount: 12500, attempt: 2, fault: 'none' }
        ],
        expected: {
          invoices: [{ operationId: opA, amount: 12500 }],
          finalOutcome: 'completed'
        }
      };
    case 'T06':
      return {
        id: 'T06',
        title: 'T06 distinct orders',
        seed,
        deliveries: [
          { deliveryId: `dlv-T06-1-${seed}`, operationId: opA, amount: 12500, attempt: 1, fault: 'none' },
          { deliveryId: `dlv-T06-2-${seed}`, operationId: opB, amount: 12500, attempt: 1, fault: 'none' },
          { deliveryId: `dlv-T06-3-${seed}`, operationId: opA, amount: 12500, attempt: 2, fault: 'none' }
        ],
        expected: {
          invoices: [
            { operationId: opA, amount: 12500 },
            { operationId: opB, amount: 12500 }
          ],
          finalOutcome: 'completed'
        }
      };
    case 'T07':
      return {
        id: 'T07',
        title: 'T07 key reuse',
        seed,
        deliveries: [
          { deliveryId: `dlv-T07-1-${seed}`, operationId: opA, amount: 12500, attempt: 1, fault: 'none' },
          { deliveryId: `dlv-T07-2-${seed}`, operationId: opA, amount: 99999, attempt: 2, fault: 'none' }
        ],
        expected: {
          invoices: [
            { operationId: opA, amount: 12500 }
          ],
          finalOutcome: 'conflict'
        }
      };
  }
}

export async function runScenario(
  def: ScenarioDefinition,
  options: { workerPath?: string; dbPath: string }
): Promise<ScenarioObservation> {
  const dbPath = options.dbPath;
  if (fs.existsSync(dbPath)) {
    try { fs.unlinkSync(dbPath); } catch {}
  }

  const ledger = new ReceiverLedger(dbPath);
  const deliveryObservations: DeliveryObservation[] = [];
  let workerPathUsed = options.workerPath || process.env.DQ_WORKER_PATH || 'src/worker/child-worker.ts';
  workerPathUsed = path.relative(process.cwd(), path.resolve(workerPathUsed)).split(path.sep).join('/');

  const barriersBefore = ledger.getBarriers().length;

  for (const delivery of def.deliveries) {
    let outcome: DeliveryObservation['outcome'] = 'completed';
    let errorMessage: string | undefined;

    const barriersBeforeDelivery = ledger.getBarriers().length;

    try {
      await runWorkerJob(
        {
          id: delivery.deliveryId,
          operationId: delivery.operationId,
          amount: delivery.amount,
          attempt: delivery.attempt
        },
        ledger,
        {
          workerPath: workerPathUsed,
          fault: delivery.fault
        },
        () => {}
      );
    } catch (err: any) {
      const msg = err?.message || String(err);
      errorMessage = msg;
      if (msg === 'WORKER_CRASH_PRE_WRITE') {
        outcome = 'crashed_pre_write';
      } else if (msg === 'WORKER_CRASH_LOST_REPLY') {
        outcome = 'crashed_lost_reply';
      } else if (msg === 'WORKER_CRASH_POST_COMMIT') {
        outcome = 'crashed_post_commit';
      } else if (msg === 'RECEIVER_CONFLICT') {
        outcome = 'conflict';
      } else if (msg === 'WORKER_TIMEOUT') {
        outcome = 'timeout';
      } else {
        outcome = 'error';
      }
    }

    const barriersAfterDelivery = ledger.getBarriers();
    const deliveryBarriers = barriersAfterDelivery.slice(barriersBeforeDelivery);
    const triggerConfirmed = delivery.fault === 'none'
      ? true
      : deliveryBarriers.some(b => b.event === `trigger_${delivery.fault}`);

    const invoiceCountAfter = ledger.getInvoiceCount();
    deliveryObservations.push({
      deliveryId: delivery.deliveryId,
      operationId: delivery.operationId,
      attempt: delivery.attempt,
      fault: delivery.fault,
      outcome,
      errorMessage,
      invoiceCountAfter,
      triggerConfirmed
    });
  }

  const rawBarriers = ledger.getBarriers();
  const triggerEvents = rawBarriers.map(b => b.event);
  const rawInvoices = ledger.getInvoices();
  const rawRequests = ledger.getRequests();

  const invoices = rawInvoices.map(inv => ({
    id: inv.id,
    operationId: inv.operation_id,
    amount: inv.amount,
    createdAt: inv.created_at
  }));

  const requests = rawRequests.map(req => ({
    seq: req.seq,
    receivedAt: req.received_at,
    idempotencyKey: req.idempotency_key,
    operationId: req.operation_id,
    amount: req.amount,
    status: req.status
  }));

  ledger.close();

  const observation: ScenarioObservation = {
    id: def.id,
    seed: def.seed,
    workerPath: workerPathUsed,
    deliveries: deliveryObservations,
    triggerEvents,
    invoices,
    requests,
    verdict: 'PASS',
    reasons: []
  };

  const evalResult = evaluateScenario(def, deliveryObservations, invoices);
  observation.verdict = evalResult.verdict;
  observation.reasons = evalResult.reasons;

  return observation;
}

export function evaluateScenario(
  def: ScenarioDefinition,
  deliveries: DeliveryObservation[],
  invoices: Array<{ operationId: string; amount: number }>
): { verdict: 'PASS' | 'FAIL' | 'INCONCLUSIVE'; reasons: string[] } {
  const reasons: string[] = [];
  let inconclusive = false;
  let fail = false;

  for (let i = 0; i < def.deliveries.length; i++) {
    const expectedDelivery = def.deliveries[i];
    const obs = deliveries[i];

    if (!obs) {
      fail = true;
      reasons.push(`Delivery ${expectedDelivery.deliveryId}: missing observation`);
      continue;
    }

    if (obs.outcome === 'timeout') {
      inconclusive = true;
      reasons.push(`Delivery ${expectedDelivery.deliveryId}: harness timeout, result not trusted`);
      continue;
    }

    if (expectedDelivery.fault !== 'none' && !obs.triggerConfirmed) {
      inconclusive = true;
      reasons.push(`Delivery ${expectedDelivery.deliveryId}: trigger ${expectedDelivery.fault} not confirmed`);
      continue;
    }

    const fault = expectedDelivery.fault;
    if (fault === 'pre_write') {
      if (obs.outcome !== 'crashed_pre_write') {
        inconclusive = true;
        reasons.push(`Delivery ${expectedDelivery.deliveryId}: expected crashed_pre_write, observed ${obs.outcome}`);
      }
    } else if (fault === 'lost_reply') {
      if (obs.outcome !== 'crashed_lost_reply') {
        inconclusive = true;
        reasons.push(`Delivery ${expectedDelivery.deliveryId}: expected crashed_lost_reply, observed ${obs.outcome}`);
      }
    } else if (fault === 'post_commit') {
      if (obs.outcome !== 'crashed_post_commit') {
        inconclusive = true;
        reasons.push(`Delivery ${expectedDelivery.deliveryId}: expected crashed_post_commit, observed ${obs.outcome}`);
      }
    } else {
      if (i === def.deliveries.length - 1 && def.expected.finalOutcome === 'conflict') {
        if (obs.outcome !== 'conflict') {
          fail = true;
          reasons.push(`Delivery ${expectedDelivery.deliveryId}: expected conflict outcome, observed ${obs.outcome}`);
        }
      } else {
        if (obs.outcome !== 'completed') {
          fail = true;
          reasons.push(`Delivery ${expectedDelivery.deliveryId}: expected completed, observed ${obs.outcome} (stuck job)`);
        }
      }
    }
  }

  // Let's check expected invoices vs actual invoices
  const expectedMap = new Map<string, { operationId: string; amount: number; count: number }>();
  for (const exp of def.expected.invoices) {
    const key = `${exp.operationId}:${exp.amount}`;
    const existing = expectedMap.get(key) || { operationId: exp.operationId, amount: exp.amount, count: 0 };
    existing.count++;
    expectedMap.set(key, existing);
  }

  const actualMap = new Map<string, { operationId: string; amount: number; count: number }>();
  for (const inv of invoices) {
    const key = `${inv.operationId}:${inv.amount}`;
    const existing = actualMap.get(key) || { operationId: inv.operationId, amount: inv.amount, count: 0 };
    existing.count++;
    actualMap.set(key, existing);
  }

  // Check each expected invoice appears exactly once with its amount (or expected counts)
  for (const [key, exp] of expectedMap.entries()) {
    const act = actualMap.get(key);
    const observedCount = act ? act.count : 0;
    if (observedCount !== exp.count) {
      fail = true;
      reasons.push(`${exp.operationId}: expected ${exp.count} invoice(s) at amount ${exp.amount}, observed ${observedCount}`);
    }
    actualMap.delete(key);
  }

  // Any extra invoice is a FAIL
  for (const [key, act] of actualMap.entries()) {
    fail = true;
    reasons.push(`${act.operationId}: unexpected invoice observed at amount ${act.amount} (count ${act.count})`);
  }

  if (inconclusive) {
    return { verdict: 'INCONCLUSIVE', reasons };
  }
  if (fail) {
    return { verdict: 'FAIL', reasons };
  }
  return { verdict: 'PASS', reasons: [] };
}
