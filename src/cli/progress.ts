// Console progress for the investigate, resume and shift commands: one short line for each step,
// takeover, resume, slot and wait in the run's events.jsonl, so a person running the pull-the-plug
// test sees when verification starts. Also the environment a rehearsal runs with.
import fs from 'node:fs';

export function describeEvent(event: unknown): string | null {
  if (typeof event !== 'object' || event === null || !('kind' in event) || typeof event.kind !== 'string' || !('ts' in event) || typeof event.ts !== 'string') {
    return null;
  }

  const { kind, ts } = event;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  const time = d.toISOString().slice(11, 19);

  const e = event as Record<string, string>;
  const parts: string[] = [];

  switch (kind) {
    case 'workflow.step.started':
      parts.push(time, e.batchId, e.nodeId, 'started');
      break;
    case 'workflow.step.finished':
      parts.push(time, e.batchId, e.nodeId, 'finished');
      break;
    case 'workflow.step.failed':
      parts.push(time, e.batchId, e.nodeId, 'failed');
      break;
    case 'owner.reclaimed':
      parts.push(time, 'owner reclaimed:', e.note);
      break;
    case 'batch.resumed':
      parts.push(time, e.batchId, 'resumed:', e.note);
      break;
    case 'batch.finished':
      parts.push(time, e.batchId, 'finished:', e.caseId, e.status);
      break;
    case 'slot.started':
      parts.push(time, 'slot', e.batchId, 'started:', e.status);
      break;
    case 'slot.finished':
      parts.push(time, 'slot', e.batchId, e.status + ':', e.caseId, e.note);
      break;
    case 'shift.waiting':
      parts.push(time, 'waiting', e.note);
      break;
    default:
      return null;
  }
  // A missing field, such as the case of an analysis slot, is left out.
  return parts.filter(p => typeof p === 'string' && p !== '').join(' ');
}

export function lastSeq(file: string): number {
  if (!fs.existsSync(file)) return 0;
  const content = fs.readFileSync(file, 'utf8');
  const lines = content.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (line) {
      try {
        const ev = JSON.parse(line);
        if (typeof ev.seq === 'number') return ev.seq;
      } catch {
        // A torn last line: the line before it is the last complete one.
      }
    }
  }
  return 0;
}

export function followEvents(file: string, print: (line: string) => void, opts: { fromSeq?: number; intervalMs?: number } = {}): () => void {
  const fromSeq = opts.fromSeq ?? 0;
  let lastReadSeq = fromSeq;
  let offset = 0;

  const readNew = () => {
    if (!fs.existsSync(file)) return;
    const size = fs.statSync(file).size;
    if (size < offset) offset = 0;
    if (size === offset) return;

    const buffer = Buffer.alloc(size - offset);
    const fd = fs.openSync(file, 'r');
    let bytesRead = 0;
    try {
      bytesRead = fs.readSync(fd, buffer, 0, buffer.length, offset);
    } finally {
      fs.closeSync(fd);
    }

    const lastNewline = buffer.subarray(0, bytesRead).lastIndexOf(0x0A);
    if (lastNewline === -1) return;

    const chunk = buffer.subarray(0, lastNewline + 1).toString('utf8');
    offset += lastNewline + 1;

    for (const line of chunk.split('\n')) {
      if (!line.trim()) continue;
      try {
        const ev = JSON.parse(line);
        if (ev.seq > lastReadSeq) {
          const desc = describeEvent(ev);
          if (desc) print(desc);
          lastReadSeq = ev.seq;
        }
      } catch {
        // A line that does not parse is skipped.
      }
    }
  };

  // Printing progress must never stop the run it reports on.
  const read = () => {
    try {
      readNew();
    } catch {
      // The next read tries again.
    }
  };

  const timer = setInterval(read, opts.intervalMs ?? 500);
  timer.unref();

  return () => {
    clearInterval(timer);
    read();
  };
}

export function rehearsalEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const next = { ...env };
  const drop = ['DQ_PUBLISH_CANDIDATES', 'DQ_SONAR_PROJECT_KEY', 'DQ_SONAR_HOST', 'SONAR_TOKEN'];
  for (const key of Object.keys(next)) {
    if (drop.includes(key.toUpperCase())) delete next[key];
  }
  return next;
}
