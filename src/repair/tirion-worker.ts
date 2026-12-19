import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  SubagentSupervisor,
  FileSubagentSessionStore,
  LocalSandbox,
  CommandSubagentRunner,
  createShellSubagentProfile
} from '@future-agi/omega-core';

export type TirionRepairStatus = 'succeeded' | 'failed' | 'timed_out' | 'cancelled' | 'reused' | 'indeterminate' | 'started';

export interface TirionRepairOutcome {
  requestId: string;
  status: TirionRepairStatus;
  previousStatus?: string;
  subagentSessionId?: string;
  tirionSessionId?: string;
  exitCode?: number;
  finalText?: string;
  startedAt?: string;
  finishedAt?: string;
  receiptPath: string;
}

export function ensureStoreKey(keyFile: string): string {
  if (process.env.OMEGA_STORE_KEY) {
    return process.env.OMEGA_STORE_KEY;
  }
  if (fs.existsSync(keyFile)) {
    const key = fs.readFileSync(keyFile, 'utf8').trim();
    if (key) {
      process.env.OMEGA_STORE_KEY = key;
      return key;
    }
  }
  const key = crypto.randomBytes(32).toString('base64');
  fs.mkdirSync(path.dirname(keyFile), { recursive: true });
  fs.writeFileSync(keyFile, key, { encoding: 'utf8', mode: 0o600 });
  process.env.OMEGA_STORE_KEY = key;
  return key;
}

export function tirionExecutable(): string {
  if (process.env.DQ_TIRION_PATH) {
    return process.env.DQ_TIRION_PATH;
  }
  const localAppData = process.env.LOCALAPPDATA ?? path.join(process.env.USERPROFILE ?? '', 'AppData', 'Local');
  return path.join(localAppData, 'Programs', 'tirion', 'tirion.exe');
}

export function buildTirionArgs(
  req: { requestId: string; worktreePath: string; maxModelRequests?: number; timeoutMs?: number },
  resultFile: string
): string[] {
  const profile = process.env.DQ_TIRION_PROFILE ?? 'google-2';
  const model = process.env.DQ_TIRION_MODEL ?? 'gemini-3.5-flash-lite';
  const maxModelReqs = req.maxModelRequests ?? 25;

  return [
    '--prompt',
    '-',
    '--in-process',
    `--session-id`,
    `dq-${req.requestId}`,
    '--mode',
    'build',
    '--access',
    'workspace',
    '--build-provider-profile',
    profile,
    '--build-base-model',
    model,
    '--no-subagents',
    '--no-memory-auto-save',
    '--max-model-requests',
    String(maxModelReqs),
    '--timeout',
    String(Math.max(1, Math.round((req.timeoutMs ?? 1_200_000) / 1000) - 60)),
    '--deny-tool',
    'shell',
    '--prompt-permission-mode',
    'fail-on-ask',
    '--format',
    'result-json',
    '--result-file',
    resultFile,
    '--cd',
    req.worktreePath
  ];
}

export async function runTirionRepair(
  req: {
    requestId: string;
    worktreePath: string;
    task: string;
    evidenceDir: string;
    storePath: string;
    maxModelRequests?: number;
    timeoutMs?: number;
  },
  opts?: {
    command?: string;
    argsPrefix?: string[];
  }
): Promise<TirionRepairOutcome> {
  if (!/^[A-Za-z0-9_-]+$/.test(req.requestId)) {
    throw new Error(`Invalid requestId: ${req.requestId}`);
  }

  fs.mkdirSync(req.evidenceDir, { recursive: true });
  fs.mkdirSync(path.dirname(req.storePath), { recursive: true });

  const receiptPath = path.join(req.evidenceDir, `repair-${req.requestId}.json`);
  const resultFile = path.join(req.evidenceDir, `tirion-${req.requestId}.result.json`);

  ensureStoreKey(path.join(path.dirname(req.storePath), 'omega-store.key'));

  // 1. If receipt has a finished status, return it as reused without starting anything.
  if (fs.existsSync(receiptPath)) {
    let existingReceipt: any;
    try {
      existingReceipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    } catch (err) {
      throw new Error(`Damaged receipt at ${receiptPath}: ${(err as Error).message}`);
    }
    const finishedStatuses = ['succeeded', 'failed', 'timed_out', 'cancelled', 'reused', 'indeterminate'];
    if (existingReceipt && finishedStatuses.includes(existingReceipt.status)) {
      if (existingReceipt.status === 'indeterminate') {
        return existingReceipt;
      }
      return {
        ...existingReceipt,
        previousStatus: existingReceipt.status,
        status: 'reused',
        receiptPath
      };
    }
    if (existingReceipt && existingReceipt.status === 'started') {
      // Check store for a session whose metadata.requestId matches
      const store = new FileSubagentSessionStore(req.storePath);
      const sessions = await store.list();
      const matched = sessions.find(s => s.metadata && s.metadata.requestId === req.requestId);

      if (matched && matched.status && ['succeeded', 'failed', 'timed_out', 'cancelled'].includes(matched.status)) {
        const finishedAt = matched.endedAt ?? new Date().toISOString();
        const validStatuses: TirionRepairStatus[] = ['succeeded', 'failed', 'timed_out', 'cancelled'];
        const finalStatus = validStatuses.includes(matched.status as TirionRepairStatus) ? (matched.status as TirionRepairStatus) : 'failed';
        const outcome: TirionRepairOutcome = {
          requestId: req.requestId,
          status: finalStatus,
          subagentSessionId: matched.id,
          tirionSessionId: matched.result?.metadata?.tirionSessionId as string | undefined,
          exitCode: matched.result?.exitCode,
          finalText: matched.result?.stdout ?? matched.error,
          startedAt: matched.startedAt ?? existingReceipt.startedAt,
          finishedAt,
          receiptPath
        };
        writeReceiptAtomic(receiptPath, outcome);
        return outcome;
      }

      // Otherwise, if the Tirion result file exists and parses, settle from it.
      if (fs.existsSync(resultFile)) {
        try {
          const resJson = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
          const finishedAt = new Date().toISOString();
          const status = resJson.outcome?.status === 'completed' || resJson.outcome?.status === 'succeeded' || resJson.outcome?.status === 'success' ? 'succeeded' : 'failed';
          const outcome: TirionRepairOutcome = {
            requestId: req.requestId,
            status,
            tirionSessionId: resJson.session_id,
            finalText: resJson.final_text ?? resJson.outcome?.summary,
            startedAt: existingReceipt.startedAt,
            finishedAt,
            receiptPath
          };
          writeReceiptAtomic(receiptPath, outcome);
          return outcome;
        } catch {}
      }

      // Otherwise write status indeterminate and return it.
      const indeterminateOutcome: TirionRepairOutcome = {
        requestId: req.requestId,
        status: 'indeterminate',
        startedAt: existingReceipt.startedAt,
        finishedAt: new Date().toISOString(),
        receiptPath
      };
      writeReceiptAtomic(receiptPath, indeterminateOutcome);
      return indeterminateOutcome;
    }
  }

  // Otherwise write a started receipt
  const startedAt = new Date().toISOString();
  const startedReceipt: TirionRepairOutcome = {
    requestId: req.requestId,
    status: 'started',
    startedAt,
    receiptPath
  };
  writeReceiptAtomic(receiptPath, startedReceipt);

  const store = new FileSubagentSessionStore(req.storePath);
  const supervisor = new SubagentSupervisor({ store });

  try {
    const cmd = opts?.command ?? tirionExecutable();
    const argsPrefix = opts?.argsPrefix ?? [];
    const tirionArgs = buildTirionArgs({ requestId: req.requestId, worktreePath: req.worktreePath, maxModelRequests: req.maxModelRequests }, resultFile);

    const profile = createShellSubagentProfile({
      id: `tirion-${req.requestId}`,
      name: 'Tirion Build Subagent',
      command: cmd,
      args: [...argsPrefix, ...tirionArgs],
      timeoutMs: req.timeoutMs ?? 1_200_000,
      env: {
        TIRION_HOME: path.join(process.env.LOCALAPPDATA ?? path.join(process.env.USERPROFILE ?? '', 'AppData', 'Local'), 'Tirion'),
        LOCALAPPDATA: process.env.LOCALAPPDATA ?? '',
        APPDATA: process.env.APPDATA ?? '',
        USERPROFILE: process.env.USERPROFILE ?? '',
        SystemRoot: process.env.SystemRoot ?? '',
        windir: process.env.windir ?? '',
        ComSpec: process.env.ComSpec ?? '',
        PATHEXT: process.env.PATHEXT ?? '',
      }
    });

    const sandbox = new LocalSandbox({ mode: 'local', root: req.worktreePath, inheritEnv: false });

    const sessionRecord = await supervisor.start({
      task: req.task,
      profile,
      sandbox,
      stdin: req.task,
      timeoutMs: req.timeoutMs ?? 1_200_000,
      metadata: { requestId: req.requestId }
    });

    const waited = await supervisor.wait(sessionRecord.id);

    let finalText = waited.result?.stdout ?? '';
    let tirionSessionId: string | undefined = waited.result?.metadata?.sessionId as string | undefined;

    if (fs.existsSync(resultFile)) {
      try {
        const resJson = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
        if (resJson.final_text) finalText = resJson.final_text;
        if (resJson.session_id) tirionSessionId = resJson.session_id;
      } catch {}
    }

    const subStatus = waited.status;
    let finalStatus: TirionRepairStatus = 'failed';
    if (subStatus === 'succeeded') {
      finalStatus = 'succeeded';
    } else if (subStatus === 'timed_out') {
      finalStatus = 'timed_out';
    } else if (subStatus === 'cancelled') {
      finalStatus = 'cancelled';
    } else if (subStatus === 'failed') {
      // check if resultFile indicates success / completed
      let resCompleted = false;
      if (fs.existsSync(resultFile)) {
        try {
          const resJson = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
          if (resJson.outcome?.status === 'completed' || resJson.outcome?.status === 'succeeded' || resJson.outcome?.status === 'success') {
            resCompleted = true;
          }
        } catch {}
      }
      finalStatus = resCompleted ? 'succeeded' : 'failed';
    } else {
      finalStatus = ['succeeded', 'failed', 'timed_out', 'cancelled', 'reused', 'indeterminate'].includes(subStatus) ? subStatus as TirionRepairStatus : 'failed';
    }

    const finishedAt = new Date().toISOString();
    const finalOutcome: TirionRepairOutcome = {
      requestId: req.requestId,
      status: finalStatus,
      subagentSessionId: waited.id,
      tirionSessionId,
      exitCode: waited.result?.exitCode,
      finalText,
      startedAt,
      finishedAt,
      receiptPath
    };

    writeReceiptAtomic(receiptPath, finalOutcome);
    return finalOutcome;
  } finally {
    supervisor.dispose();
  }
}

function writeReceiptAtomic(receiptPath: string, outcome: TirionRepairOutcome) {
  const tmpPath = `${receiptPath}.${Math.random().toString(36).substring(2, 8)}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(outcome, null, 2), 'utf8');
  fs.renameSync(tmpPath, receiptPath);
}
