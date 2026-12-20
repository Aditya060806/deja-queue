// Facts from the receiver's own request log, for the repairer and for Tirion's revision brief: for
// every operation the receiver saw more than once, whether the requests carried an idempotency key,
// and whether it stayed the same. A key that changes on every delivery, such as the delivery id,
// lets the receiver create a second effect as surely as no key at all.
export function requestLogFacts(observation: { 
  requests: Array<{ idempotencyKey: string | null; operationId: string; amount: number; status: string }>; 
  deliveries?: Array<{ deliveryId: string }> 
}): string[] {
  const opMap = new Map<string, typeof observation.requests>();
  const opOrder: string[] = [];

  for (const req of observation.requests) {
    if (!opMap.has(req.operationId)) {
      opMap.set(req.operationId, []);
      opOrder.push(req.operationId);
    }
    opMap.get(req.operationId)!.push(req);
  }

  const facts: string[] = [];
  const deliveryIds = new Set((observation.deliveries || []).map(d => d.deliveryId));

  for (const opId of opOrder) {
    const reqs = opMap.get(opId)!;
    if (reqs.length < 2) continue;

    const n = reqs.length;
    const keys = reqs.map(r => r.idempotencyKey === null ? 'none' : r.idempotencyKey);
    const uniqueKeys = Array.from(new Set(keys));
    const amounts = reqs.map(r => r.amount).join(', ');

    if (uniqueKeys.length === 1 && uniqueKeys[0] === 'none') {
      facts.push(`The receiver got ${n} requests for operation ${opId} (amounts ${amounts}), and none carried an idempotency key, so it could not recognise the repeat.`);
    } else if (uniqueKeys.length > 1) {
      facts.push(`The receiver got ${n} requests for operation ${opId} with ${uniqueKeys.length} different idempotency keys (${uniqueKeys.join(', ')}), so it could not recognise the repeat.`);
      
      const allNonNone = keys.every(k => k !== 'none');
      if (allNonNone && keys.every(k => deliveryIds.has(k))) {
        facts.push(`Each idempotency key of operation ${opId} is a delivery id (${uniqueKeys.join(', ')}), which changes on every delivery.`);
      }
    } else {
      const statuses = reqs.map(r => r.status).join(', ');
      facts.push(`The receiver got ${n} requests for operation ${opId} under one idempotency key (${uniqueKeys[0]}) and answered ${statuses}.`);
    }
  }

  return facts;
}
