// Preflight asks Google once, with a time limit, whether the agents' key works, and says what is wrong without printing the key.

export interface ModelKeyCheckOptions {
  env?: NodeJS.ProcessEnv;
  model: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface ModelKeyCheckResult {
  ok: boolean;
  kind: 'ok' | 'authentication' | 'rate_limit' | 'network' | 'model' | 'provider' | 'no_key';
  detail: string;
  fix?: string;
}

export async function checkModelKey({
  env = process.env,
  model,
  fetchImpl = fetch,
  timeoutMs = 10_000,
}: ModelKeyCheckOptions): Promise<ModelKeyCheckResult> {
  const [provider, modelId = ''] = model.split(':');
  if (provider !== 'google') {
    return {
      ok: true,
      kind: 'ok',
      detail: `agents use ${provider}; API key not checked`,
    };
  }

  const apiKey = env.GEMINI_API_KEY || env.GOOGLE_API_KEY;
  if (!apiKey) {
    return {
      ok: false,
      kind: 'no_key',
      detail: 'no Gemini API key variable is set',
      fix: 'Set GEMINI_API_KEY or GOOGLE_API_KEY in the environment.',
    };
  }

  const sanitize = (text: string): string => {
    let sanitized = text;
    if (apiKey) {
      sanitized = sanitized.split(apiKey).join('[REDACTED]');
    }
    sanitized = sanitized.replace(/AIza[0-9A-Za-z_-]{20,}|AQ\.[0-9A-Za-z_-]{20,}/g, '[REDACTED]');
    sanitized = sanitized.replace(/\s+/g, ' ').trim();
    if (sanitized.length > 200) {
      sanitized = sanitized.slice(0, 200);
    }
    return sanitized;
  };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}`;

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        'x-goog-api-key': apiKey,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err: unknown) {
    const errorObj = err as { name?: string; code?: string; cause?: { code?: string } };
    const errName = errorObj?.name;
    const errCode = errorObj?.cause?.code ?? errorObj?.code;
    const isTimeout = errName === 'TimeoutError' || errName === 'AbortError';
    if (isTimeout) {
      const secs = Math.round(timeoutMs / 1000);
      return {
        ok: false,
        kind: 'network',
        detail: sanitize(`Google did not answer within ${secs} s`),
      };
    }
    const causeStr = errCode ?? errName ?? 'unknown';
    return {
      ok: false,
      kind: 'network',
      detail: sanitize(`Google could not be reached (${causeStr})`),
      fix: 'Check the network connection or proxy, then run npm run preflight again.',
    };
  }

  let text = '';
  try {
    text = await response.text();
  } catch {
    text = '';
  }

  let errorBody: unknown = null;
  try {
    errorBody = text ? JSON.parse(text) : null;
  } catch {
    // ignore non-json
  }

  if (response.status === 200) {
    return {
      ok: true,
      kind: 'ok',
      detail: sanitize(`Google accepted the key; ${modelId} is available`),
    };
  }

  const errObj = (errorBody && typeof errorBody === 'object' && 'error' in errorBody) ? (errorBody as { error?: any }).error : undefined;
  const errStatus = errObj?.status ?? response.status;
  const errMessage = errObj?.message ?? text ?? `HTTP ${response.status}`;
  const details = errObj?.details;
  const reason = Array.isArray(details) ? details.find((d: any) => d?.reason)?.reason : undefined;

  const isAuthError =
    response.status === 401 ||
    response.status === 403 ||
    (response.status === 400 && (reason === 'API_KEY_INVALID' || /api key/i.test(errMessage)));

  if (isAuthError) {
    return {
      ok: false,
      kind: 'authentication',
      detail: sanitize(`Google refused the key (${response.status} ${errStatus}: ${errMessage})`),
      fix: 'Create a new key in Google AI Studio, set it as GEMINI_API_KEY, and run npm run preflight again.',
    };
  }

  if (response.status === 429) {
    return {
      ok: false,
      kind: 'rate_limit',
      detail: sanitize(`Google rate limited the request (${response.status} ${errStatus}: ${errMessage})`),
      fix: 'Wait for the free-tier quota to reset, then run npm run preflight again.',
    };
  }

  if (response.status === 404) {
    return {
      ok: false,
      kind: 'model',
      detail: sanitize(`Google model not found (${response.status} ${errStatus}: ${errMessage})`),
      fix: 'Set DQ_AGENT_MODEL to a model the key can use, such as google:gemini-3.5-flash-lite.',
    };
  }

  return {
    ok: false,
    kind: 'provider',
    detail: sanitize(`Google provider error (${response.status} ${errStatus}: ${errMessage})`),
  };
}
