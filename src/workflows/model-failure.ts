/**
 * Model failure classification, codes, sentences, and provider wrapping for Omega agent crew.
 * Tells a refused key, a rate limit, a network failure and a provider error apart,
 * so agent steps never retry a refused key and the crew can record why an agent could not answer.
 */
import type { ModelProvider } from '@future-agi/omega-core';

export type ModelFailureKind = 'authentication' | 'rate_limit' | 'network' | 'provider' | 'unknown';

const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
  'EPIPE',
  'EHOSTUNREACH',
  'ENETUNREACH'
]);

export function kindFromCode(code: unknown): ModelFailureKind {
  if (typeof code === 'string') {
    if (code.startsWith('model_')) {
      const sub = code.slice(6) as ModelFailureKind;
      if (['authentication', 'rate_limit', 'network', 'provider', 'unknown'].includes(sub)) {
        return sub;
      }
    }
    if (NETWORK_CODES.has(code) || code.startsWith('UND_ERR_')) {
      return 'network';
    }
  }
  return 'unknown';
}

export function classifyModelFailure(error: unknown): ModelFailureKind {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current != null && typeof current === 'object'; depth++) {
    const errObj = current as any;
    const status = errObj.status;
    if (typeof status === 'number') {
      if (status === 401 || status === 403) {
        return 'authentication';
      }
      if (status === 400) {
        const msg = typeof errObj.message === 'string' ? errObj.message : '';
        if (/api key/i.test(msg) || msg.includes('API_KEY_INVALID')) {
          return 'authentication';
        }
        return 'provider';
      }
      if (status === 429) {
        return 'rate_limit';
      }
      return 'provider';
    }

    const code = errObj.code;
    if (typeof code === 'string') {
      const kind = kindFromCode(code);
      if (kind !== 'unknown') {
        return kind;
      }
    }

    const name = errObj.name;
    if (name === 'TimeoutError') {
      return 'network';
    }

    if (errObj instanceof TypeError && errObj.message === 'fetch failed') {
      return 'network';
    }

    current = errObj.cause;
  }
  return 'unknown';
}

export function retryModelFailure(error: unknown): boolean {
  const kind = classifyModelFailure(error);
  return kind !== 'authentication';
}

export function failureCode(kind: ModelFailureKind): string {
  return `model_${kind}`;
}

// Takes a plain string, because a workflow passes the kind through a step's arguments.
export function failureSentence(kind: string): string {
  switch (kind) {
    case 'authentication':
      return 'The model provider refused the key, so no explanation could be written.';
    case 'rate_limit':
      return "The model provider's rate limit was reached, so no explanation could be written.";
    case 'network':
      return 'The model provider could not be reached, so no explanation could be written.';
    case 'provider':
      return 'The model provider returned an error, so no explanation could be written.';
    default:
      return 'The explanation could not be written.';
  }
}

export function withFailureCodes<T extends ModelProvider>(provider: T): T {
  return new Proxy(provider, {
    get(target, prop, receiver) {
      if (prop === 'stream') {
        const stream = target.stream;
        if (typeof stream !== 'function') {
          return undefined;
        }
        return async function* (request: Parameters<typeof stream>[0]) {
          try {
            yield* stream.call(target, request);
          } catch (error: unknown) {
            markError(error);
            throw error;
          }
        };
      }
      if (prop === 'generate') {
        return async (request: Parameters<T['generate']>[0]) => {
          try {
            return await target.generate(request);
          } catch (error: unknown) {
            markError(error);
            throw error;
          }
        };
      }
      const value: unknown = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  }) as T;
}

function markError(error: unknown) {
  if (error != null && typeof error === 'object') {
    const errObj = error as Record<string, unknown>;
    if (typeof errObj.code !== 'string') {
      try {
        const kind = classifyModelFailure(error);
        Object.defineProperty(error, 'code', {
          value: failureCode(kind),
          configurable: true,
          writable: true,
          enumerable: true
        });
      } catch {
        // Ignore failure to set property
      }
    }
  }
}
