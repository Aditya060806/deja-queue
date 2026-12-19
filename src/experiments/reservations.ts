import fs from 'node:fs';
import path from 'node:path';
import { ReceiverLedger } from '../receiver/ledger.js';
import { runWorkerJob, FaultType } from '../worker/invoice-worker.js';

// T14: a second job on the same harness, receiver and fault points as invoices. A warehouse holds
// ten units of SKU-1 and every reservation is three; the matrix mirrors T01–T07 with stock and
// reservations in place of invoices.

export const RESERVATION_SCENARIOS = ['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07'] as const;
export type ReservationScenarioId = typeof RESERVATION_SCENARIOS[number];

export interface ReservationDelivery {
  deliveryId: string;
  operationId: string;
  quantity: number;
  attempt: number;
  fault: FaultType;
}

export interface ReservationScenarioDefinition {
  id: ReservationScenarioId;
  title: string;
  seed: number;
  sku: string;
  initialStock: number;
  deliveries: ReservationDelivery[];
  expected: {
    reservations: Array<{ operationId: string; quantity: number }>;
    stock: number;
    finalOutcome: 'completed' | 'conflict';
  };
}

export interface ReservationDeliveryObservation {
  deliveryId: string;
  operationId: string;
  attempt: number;
  fault: FaultType;
  outcome: 'completed' | 'crashed_pre_write' | 'crashed_lost_reply' | 'crashed_post_commit' | 'conflict' | 'insufficient' | 'timeout' | 'error';
  errorMessage?: string;
  stockAfter: number;
  reservationCountAfter: number;
  triggerConfirmed: boolean;
}

export interface ReservationScenarioObservation {
  id: ReservationScenarioId;
  seed: number;
  workerPath: string;
  deliveries: ReservationDeliveryObservation[];
  triggerEvents: string[];
  reservations: Array<{ id: string; operationId: string; sku: string; quantity: number; createdAt: string }>;
  stock: number;
  verdict: 'PASS' | 'FAIL' | 'INCONCLUSIVE';
  reasons: string[];
}

export function buildReservationScenario(id: ReservationScenarioId, seed: number = 1): ReservationScenarioDefinition {
  const opA = `res-A-${seed}`;
  const opB = `res-B-${seed}`;

  const deliveries: ReservationDelivery[] = [];
  const addDelivery = (n: number, op: string, qty: number, fault: FaultType) => {
    deliveries.push({ deliveryId: `dlv-${id}-${n}-${seed}`, operationId: op, quantity: qty, attempt: n, fault });
  };

  switch (id) {
    case 'R01':
      addDelivery(1, opA, 3, 'none');
      return { id, title: 'R01 normal', seed, sku: 'SKU-1', initialStock: 10, deliveries, expected: { reservations: [{ operationId: opA, quantity: 3 }], stock: 7, finalOutcome: 'completed' } };
    case 'R02':
      addDelivery(1, opA, 3, 'none');
      addDelivery(2, opA, 3, 'none');
      return { id, title: 'R02 duplicate delivery', seed, sku: 'SKU-1', initialStock: 10, deliveries, expected: { reservations: [{ operationId: opA, quantity: 3 }], stock: 7, finalOutcome: 'completed' } };
    case 'R03':
      addDelivery(1, opA, 3, 'post_commit');
      addDelivery(2, opA, 3, 'none');
      return { id, title: 'R03 crash after commit', seed, sku: 'SKU-1', initialStock: 10, deliveries, expected: { reservations: [{ operationId: opA, quantity: 3 }], stock: 7, finalOutcome: 'completed' } };
    case 'R04':
      addDelivery(1, opA, 3, 'lost_reply');
      addDelivery(2, opA, 3, 'none');
      return { id, title: 'R04 lost reply', seed, sku: 'SKU-1', initialStock: 10, deliveries, expected: { reservations: [{ operationId: opA, quantity: 3 }], stock: 7, finalOutcome: 'completed' } };
    case 'R05':
      addDelivery(1, opA, 3, 'pre_write');
      addDelivery(2, opA, 3, 'none');
      return { id, title: 'R05 crash before write', seed, sku: 'SKU-1', initialStock: 10, deliveries, expected: { reservations: [{ operationId: opA, quantity: 3 }], stock: 7, finalOutcome: 'completed' } };
    case 'R06':
      addDelivery(1, opA, 3, 'none');
      addDelivery(2, opB, 3, 'none');
      addDelivery(3, opA, 3, 'none');
      return { id, title: 'R06 distinct reservations', seed, sku: 'SKU-1', initialStock: 10, deliveries, expected: { reservations: [{ operationId: opA, quantity: 3 }, { operationId: opB, quantity: 3 }], stock: 4, finalOutcome: 'completed' } };
    case 'R07':
      addDelivery(1, opA, 3, 'none');
      addDelivery(2, opA, 5, 'none');
      return { id, title: 'R07 key reuse', seed, sku: 'SKU-1', initialStock: 10, deliveries, expected: { reservations: [{ operationId: opA, quantity: 3 }], stock: 7, finalOutcome: 'conflict' } };
  }
}

export async function runReservationScenario(
  def: ReservationScenarioDefinition,
  options: { workerPath?: string; dbPath: string }
): Promise<ReservationScenarioObservation> {
  const dbPath = options.dbPath;
  if (fs.existsSync(dbPath)) {
    try { fs.unlinkSync(dbPath); } catch {}
  }

  const ledger = new ReceiverLedger(dbPath);
  ledger.setStock(def.sku, def.initialStock);

  try {
    const deliveryObservations: ReservationDeliveryObservation[] = [];
    let workerPathUsed = options.workerPath || 'src/worker/reservation-worker.ts';
    workerPathUsed = path.relative(process.cwd(), path.resolve(workerPathUsed)).split(path.sep).join('/');

    for (const delivery of def.deliveries) {
      let outcome: ReservationDeliveryObservation['outcome'] = 'completed';
      let errorMessage: string | undefined;

      const barriersBefore = ledger.getBarriers().length;

      try {
        await runWorkerJob(
          {
            id: delivery.deliveryId,
            operationId: delivery.operationId,
            amount: 0,
            attempt: delivery.attempt,
            sku: def.sku,
            quantity: delivery.quantity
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
        if (msg === 'WORKER_CRASH_PRE_WRITE') outcome = 'crashed_pre_write';
        else if (msg === 'WORKER_CRASH_LOST_REPLY') outcome = 'crashed_lost_reply';
        else if (msg === 'WORKER_CRASH_POST_COMMIT') outcome = 'crashed_post_commit';
        else if (msg === 'RECEIVER_CONFLICT') outcome = 'conflict';
        else if (msg === 'RECEIVER_INSUFFICIENT_STOCK') outcome = 'insufficient';
        else if (msg === 'WORKER_TIMEOUT') outcome = 'timeout';
        else outcome = 'error';
      }

      const barriers = ledger.getBarriers();
      const deliveryBarriers = barriers.slice(barriersBefore);
      const triggerConfirmed = delivery.fault === 'none'
        ? true
        : deliveryBarriers.some(b => b.event === `trigger_${delivery.fault}`);

      deliveryObservations.push({
        deliveryId: delivery.deliveryId,
        operationId: delivery.operationId,
        attempt: delivery.attempt,
        fault: delivery.fault,
        outcome,
        errorMessage,
        stockAfter: ledger.getStock(def.sku) ?? 0,
        reservationCountAfter: ledger.getReservationCount(),
        triggerConfirmed
      });
    }

    const rawBarriers = ledger.getBarriers();
    const rawReservations = ledger.getReservations();

    const observation: ReservationScenarioObservation = {
      id: def.id,
      seed: def.seed,
      workerPath: workerPathUsed,
      deliveries: deliveryObservations,
      triggerEvents: rawBarriers.map(b => b.event),
      reservations: rawReservations.map(r => ({ id: r.id, operationId: r.operation_id, sku: r.sku, quantity: r.quantity, createdAt: r.created_at })),
      stock: ledger.getStock(def.sku) ?? 0,
      verdict: 'PASS',
      reasons: []
    };

    const evalResult = evaluateReservationScenario(def, deliveryObservations, observation.reservations, observation.stock);
    observation.verdict = evalResult.verdict;
    observation.reasons = evalResult.reasons;

    return observation;
  } finally {
    ledger.close();
  }
}

// The verdict for one reservation case, by the rules evaluateScenario applies to invoices: the same
// delivery checks, then every expected reservation exactly once by operation and quantity, nothing
// extra, and the final stock.
export function evaluateReservationScenario(
  def: ReservationScenarioDefinition,
  deliveries: ReservationDeliveryObservation[],
  reservations: Array<{ operationId: string; quantity: number }>,
  finalStock: number
): { verdict: 'PASS' | 'FAIL' | 'INCONCLUSIVE'; reasons: string[] } {
  const reasons: string[] = [];
  let inconclusive = false;
  let fail = false;
  const crashOutcome: Record<string, string> = { pre_write: 'crashed_pre_write', lost_reply: 'crashed_lost_reply', post_commit: 'crashed_post_commit' };

  def.deliveries.forEach((expected, i) => {
    const obs = deliveries[i];
    if (!obs) {
      fail = true;
      reasons.push(`Delivery ${expected.deliveryId}: missing observation`);
    } else if (obs.outcome === 'timeout') {
      inconclusive = true;
      reasons.push(`Delivery ${expected.deliveryId}: harness timeout, result not trusted`);
    } else if (expected.fault !== 'none' && !obs.triggerConfirmed) {
      inconclusive = true;
      reasons.push(`Delivery ${expected.deliveryId}: trigger ${expected.fault} not confirmed`);
    } else if (expected.fault !== 'none') {
      if (obs.outcome !== crashOutcome[expected.fault]) {
        inconclusive = true;
        reasons.push(`Delivery ${expected.deliveryId}: expected ${crashOutcome[expected.fault]}, observed ${obs.outcome}`);
      }
    } else if (i === def.deliveries.length - 1 && def.expected.finalOutcome === 'conflict') {
      if (obs.outcome !== 'conflict') {
        fail = true;
        reasons.push(`Delivery ${expected.deliveryId}: expected conflict outcome, observed ${obs.outcome}`);
      }
    } else if (obs.outcome !== 'completed') {
      fail = true;
      reasons.push(`Delivery ${expected.deliveryId}: expected completed, observed ${obs.outcome} (stuck job)`);
    }
  });

  const tally = (items: Array<{ operationId: string; quantity: number }>) => {
    const counts = new Map<string, { operationId: string; quantity: number; count: number }>();
    for (const item of items) {
      const key = `${item.operationId}:${item.quantity}`;
      const entry = counts.get(key) ?? { operationId: item.operationId, quantity: item.quantity, count: 0 };
      entry.count++;
      counts.set(key, entry);
    }
    return counts;
  };
  const actual = tally(reservations);
  for (const [key, want] of tally(def.expected.reservations)) {
    const observed = actual.get(key)?.count ?? 0;
    if (observed !== want.count) {
      fail = true;
      reasons.push(`${want.operationId}: expected ${want.count} reservation(s) of ${want.quantity}, observed ${observed}`);
    }
    actual.delete(key);
  }
  for (const extra of actual.values()) {
    fail = true;
    reasons.push(`${extra.operationId}: unexpected reservation of ${extra.quantity} (count ${extra.count})`);
  }
  if (finalStock !== def.expected.stock) {
    fail = true;
    reasons.push(`stock: expected ${def.expected.stock}, observed ${finalStock}`);
  }

  if (inconclusive) return { verdict: 'INCONCLUSIVE', reasons };
  if (fail) return { verdict: 'FAIL', reasons };
  return { verdict: 'PASS', reasons: [] };
}