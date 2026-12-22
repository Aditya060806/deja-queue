import { IncomingMessage, ServerResponse } from 'node:http';
import { LabCatalog, LabWorkerFiles } from './catalog.js';
import { runLab, parseLabRequest, LabInputError, LabTimeoutError, LabRequest } from './engine.js';
import { buildScenario, ScenarioId } from '../experiments/scenarios.js';

const SCENARIO_IDS: readonly ScenarioId[] = ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07'];

/** Returns the public lab scenarios. */
export function publicScenarios() {
  const scenarios = SCENARIO_IDS.map(id => {
    const s = buildScenario(id, 1);
    return { id, title: s.title, deliveries: s.deliveries, expected: s.expected };
  });
  return { schema: 'deja-queue/lab-scenarios@1', defaultScenario: 'T03', seed: { min: 1, max: 999, default: 1 }, scenarios };
}

/** Returns the public lab catalog. */
export function publicCatalog(catalog: LabCatalog) {
  const { defaultCandidate, original, candidates, unreviewed } = catalog;
  return { schema: 'deja-queue/lab-candidates@1', defaultCandidate, original, candidates, unreviewed };
}

/** Options for the lab handler. */
export interface LabHandlerOptions {
  catalog: LabCatalog;
  workers: LabWorkerFiles;
  tmpRoot: string;
  maxConcurrent?: number;
  maxQueued?: number;
  queueTimeoutMs?: number;
  ratePerMinute?: number;
  deadlineMs?: number;
  bodyLimitBytes?: number;
}

const HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const ROUTES: Record<string, string> = { '/api/lab/scenarios': 'GET', '/api/lab/candidates': 'GET', '/api/lab/execute': 'POST' };

// An error the handler answers with its own status, code and message.
class Answer extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly headers: Record<string, string> = {}) {
    super(message);
  }
}

function send(res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}): void {
  if (res.headersSent) return;
  res.writeHead(status, { ...HEADERS, ...extra });
  res.end(JSON.stringify(body));
}

function sendAnswer(res: ServerResponse, a: Answer): void {
  send(res, a.status, { error: { code: a.code, message: a.message } }, a.headers);
}

function clientOf(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  const real = req.headers['x-real-ip'];
  return first || (Array.isArray(real) ? real[0] : real) || req.socket.remoteAddress || 'unknown';
}

// A per-client window of the last minute's executions, pruned when it grows.
function rateLimiter(perMinute: number) {
  const seen = new Map<string, number[]>();
  return (client: string): void => {
    const now = Date.now();
    const recent = (seen.get(client) ?? []).filter(t => now - t < 60000);
    if (recent.length >= perMinute) {
      const wait = Math.max(1, Math.ceil((60000 - (now - recent[0])) / 1000));
      throw new Answer(429, 'rate_limited', 'Too many runs from this address; wait a moment.', { 'Retry-After': String(wait) });
    }
    recent.push(now);
    seen.set(client, recent);
    if (seen.size > 1000) {
      for (const [key, times] of seen) if (times.every(t => now - t >= 60000)) seen.delete(key);
    }
  };
}

// Reads the whole body, keeping at most `limit` bytes, so an oversized request is drained, not cut off.
async function readBody(req: IncomingMessage, limit: number): Promise<string> {
  const kept: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size <= limit) kept.push(buf);
  }
  if (size > limit) throw new Answer(413, 'body_too_large', `The request body is larger than ${limit} bytes.`);
  return Buffer.concat(kept).toString('utf8');
}

function parseRequest(text: string, catalog: LabCatalog): LabRequest {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    throw new Answer(400, 'invalid_json', 'The body is not valid JSON.');
  }
  try {
    return parseLabRequest(input, catalog);
  } catch (e) {
    if (e instanceof LabInputError) throw new Answer(e.status, e.code, e.message);
    throw e;
  }
}

// At most `max` executions at once; the rest wait in a short queue, or are turned away.
function gate(max: number, maxQueued: number, waitMs: number) {
  let active = 0;
  const waiting: Array<() => void> = [];
  const busy = () => new Answer(429, 'busy', 'The lab is busy; try again in a few seconds.', { 'Retry-After': '5' });
  const acquire = async (): Promise<void> => {
    if (active < max) { active++; return; }
    if (waiting.length >= maxQueued) throw busy();
    await new Promise<void>((resolve, reject) => {
      const go = () => { clearTimeout(timer); active++; resolve(); };
      const timer = setTimeout(() => { waiting.splice(waiting.indexOf(go), 1); reject(busy()); }, waitMs);
      waiting.push(go);
    });
  };
  const release = (): void => {
    active--;
    waiting.shift()?.();
  };
  return { acquire, release };
}

/** Creates a lab HTTP handler. */
export function createLabHandler(options: LabHandlerOptions) {
  const { catalog, workers, tmpRoot, maxConcurrent = 2, maxQueued = 4, queueTimeoutMs = 10000, ratePerMinute = 20, deadlineMs = 20000, bodyLimitBytes = 2048 } = options;
  const limit = rateLimiter(ratePerMinute);
  const slots = gate(maxConcurrent, maxQueued, queueTimeoutMs);

  async function execute(req: IncomingMessage, res: ServerResponse): Promise<void> {
    limit(clientOf(req));
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
      throw new Answer(415, 'unsupported_media_type', 'Send the request as application/json.');
    }
    const request = parseRequest(await readBody(req, bodyLimitBytes), catalog);
    await slots.acquire();
    try {
      send(res, 200, await runLab(request, { catalog, workers, tmpRoot, deadlineMs }));
    } catch (e) {
      if (e instanceof LabTimeoutError) throw new Answer(504, 'timeout', e.message);
      throw e;
    } finally {
      slots.release();
    }
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const pathname = new URL(req.url ?? '/', 'https://lab.invalid').pathname.replace(/(.)\/$/, '$1');
    const method = ROUTES[pathname];
    if (!method) throw new Answer(404, 'not_found', 'There is no such lab endpoint.');
    if (req.method !== method) throw new Answer(405, 'method_not_allowed', `This endpoint answers ${method} only.`, { Allow: method });
    if (pathname === '/api/lab/scenarios') return send(res, 200, publicScenarios());
    if (pathname === '/api/lab/candidates') return send(res, 200, publicCatalog(catalog));
    return execute(req, res);
  }

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      await route(req, res);
    } catch (e) {
      if (e instanceof Answer) return sendAnswer(res, e);
      console.error(`lab: ${(e as Error).message}`);
      send(res, 500, { error: { code: 'internal_error', message: 'The lab could not finish this run.' } });
    }
  };
}
