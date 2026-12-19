// Test fixture: a scripted model that plays the three Omega agents by name, with no key and no
// network, and records which agent each call came from.
import { functionModel } from '@future-agi/omega-core/testing';

export function scriptedCrew(scenario: string) {
  const calls: string[] = [];
  const provider = functionModel({
    id: 'scripted-crew',
    respond: (request: any) => {
      const name = String(request?.agent?.name ?? request?.agent?.id ?? '').toLowerCase();
      calls.push(name);
      if (name.includes('investigator')) {
        return JSON.stringify({ scenario, rationale: 'A retry after a committed invoice could repeat an effect that already happened.' });
      }
      if (name.includes('repairer')) {
        return 'The worker sends each commit request without an idempotency key, so a redelivered job creates a second invoice. Send the logical operation id as the key and keep every retry.';
      }
      if (name.includes('verifier')) {
        return 'The scripted verifier restates the decided verdict without changing it.';
      }
      return `unexpected agent ${name}`;
    }
  });
  return { provider, calls };
}
