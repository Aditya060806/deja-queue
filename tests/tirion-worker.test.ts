import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { buildTirionArgs, runTirionRepair } from '../src/repair/tirion-worker.js';
import { composeRepairTask, RECEIVER_CONTRACT, REPAIR_RULES, WORKER_JOB } from '../src/repair/repair-task.js';

// Supervisor-written: on 19 Dec the repairer misread T07 and told Tirion to make the invoice id unique
// per attempt, against the receiver contract and the rules in the same brief, and Tirion followed
// the notes. The brief now reads as plain sentences and ranks the contract and rules above the notes.
test('the repair brief reads plainly and ranks the contract and rules above the repairer notes', () => {
  const text = composeRepairTask({ caseId: 'T07-s1', title: 'T07 key reuse', seed: 1, facts: ['fact'], failingChecks: ['check'], repairerNotes: 'make the invoice id unique per attempt' });
  assert.ok(text.startsWith('Edit only: src/worker/child-worker.ts\nDo not run commands, create files, or edit tests, the receiver or the harness.\n'));
  assert.ok(!text.includes('character files'));
  assert.match(RECEIVER_CONTRACT, /idempotencyKey/);
  assert.match(RECEIVER_CONTRACT, /conflict/);
  assert.match(REPAIR_RULES, /job\.id/);
  for (const sentence of [RECEIVER_CONTRACT, REPAIR_RULES]) assert.match(sentence, /^[A-Z].*\.$/s, 'a plain sentence, capitalised and ending in a full stop');
  const contract = text.indexOf(`Receiver contract: ${RECEIVER_CONTRACT}`);
  const rules = text.indexOf(`Rules: ${REPAIR_RULES}`);
  const precedence = text.indexOf('If the repairer notes disagree with the receiver contract or the rules, follow the contract and the rules.');
  const notes = text.indexOf('Repairer notes:\nmake the invoice id unique per attempt');
  assert.ok(contract > 0 && rules > contract && precedence > rules && notes > precedence, JSON.stringify({ contract, rules, precedence, notes }));
});

// Supervisor-written: on 20 Dec, once told to name the key's value, the repairer named
// job.idempotencyKey, a field the job does not have, and Tirion used it in four attempts. The brief
// now lists the job's fields as the harness sends them.
test('the repair brief lists the fields of the job the worker receives', () => {
  const text = composeRepairTask({ caseId: 'T03-s1', title: 't', seed: 1, facts: ['fact'], failingChecks: ['check'], repairerNotes: 'notes' });
  for (const field of ['id', 'operationId', 'amount', 'attempt']) assert.match(WORKER_JOB, new RegExp(`\\b${field}\\b`));
  assert.match(WORKER_JOB, /delivery id/);
  assert.match(WORKER_JOB, /same on every retry/);
  assert.match(WORKER_JOB, /no other field/i);
  assert.match(WORKER_JOB, /^[A-Z].*\.$/s);
  const rules = text.indexOf(`Rules: ${REPAIR_RULES}`);
  const job = text.indexOf(`Job fields: ${WORKER_JOB}`);
  const precedence = text.indexOf('If the repairer notes disagree with the receiver contract or the rules, follow the contract and the rules.');
  assert.ok(rules > 0 && job > rules && precedence > job, JSON.stringify({ rules, job, precedence }));
});

test('buildTirionArgs includes required flags', () => {
  const args = buildTirionArgs({ requestId: 'req-123', worktreePath: '/some/path' }, '/some/result.json');
  assert.ok(args.includes('--deny-tool'));
  assert.ok(args.includes('shell'));
  assert.ok(args.includes('--prompt'));
  assert.ok(args.includes('-'));
  assert.ok(args.includes('--in-process'));
  assert.ok(args.includes('--session-id'));
  assert.ok(args.includes('dq-req-123'));
  assert.ok(args.includes('--cd'));
  assert.ok(args.includes('/some/path'));
});

test('composeRepairTask includes allowed path, facts and feedback items', () => {
  const taskText = composeRepairTask({
    caseId: 'T04',
    title: 'pre_write fault test',
    seed: 42,
    facts: ['fact one', 'fact two'],
    failingChecks: ['check one'],
    repairerNotes: 'fix the child worker',
    feedback: ['feedback item A', 'feedback item B']
  });

  assert.ok(taskText.includes('Edit only: src/worker/child-worker.ts'));
  assert.ok(taskText.includes('fact one'));
  assert.ok(taskText.includes('fact two'));
  assert.ok(taskText.includes('check one'));
  assert.ok(taskText.includes('fix the child worker'));
  assert.ok(taskText.includes('Your previous attempt failed verification:'));
  assert.ok(taskText.includes('feedback item A'));
  assert.ok(taskText.includes('feedback item B'));
});

test('runTirionRepair with fake-tirion: success, reuse, indeterminate, env isolation', async () => {
  const rand = Math.random().toString(36).substring(2, 8);
  const tmpDir = path.resolve('.private', `tmp-tirion-test-${rand}`);
  const worktreePath = path.join(tmpDir, 'worktree');
  const evidenceDir = path.join(tmpDir, 'evidence');
  const storePath = path.join(evidenceDir, 'subagent-sessions.json');
  const fakePath = path.resolve('tests/fixtures/fake-tirion.mjs');

  fs.mkdirSync(worktreePath, { recursive: true });
  fs.mkdirSync(evidenceDir, { recursive: true });
  fs.mkdirSync(path.join(worktreePath, 'src', 'worker'), { recursive: true });
  fs.writeFileSync(path.join(worktreePath, 'src', 'worker', 'child-worker.ts'), '// initial worker\n', 'utf8');

  const requestId = 'reqABC_123';
  const task = composeRepairTask({
    caseId: 'T04',
    title: 'test fake',
    seed: 123,
    facts: ['fact A'],
    failingChecks: ['check A'],
    repairerNotes: 'notes'
  });

  // 1. First run is succeeded, writes receipt and changed the worker file
  const outcome1 = await runTirionRepair(
    {
      requestId,
      worktreePath,
      task,
      evidenceDir,
      storePath
    },
    {
      command: process.execPath,
      argsPrefix: [fakePath]
    }
  );

  assert.strictEqual(outcome1.status, 'succeeded');
  assert.strictEqual(fs.existsSync(outcome1.receiptPath), true);
  const workerContent = fs.readFileSync(path.join(worktreePath, 'src', 'worker', 'child-worker.ts'), 'utf8');
  assert.ok(workerContent.includes('repaired by fake'));

  // 2. Second call with the same requestId is reused and fake-calls.log still has one line
  const callsLogPath = path.join(evidenceDir, 'fake-calls.log');
  const callsBefore = fs.readFileSync(callsLogPath, 'utf8').trim().split('\n').length;

  const outcome2 = await runTirionRepair(
    {
      requestId,
      worktreePath,
      task,
      evidenceDir,
      storePath
    },
    {
      command: process.execPath,
      argsPrefix: [fakePath]
    }
  );

  assert.strictEqual(outcome2.status, 'reused');
  assert.strictEqual(outcome2.previousStatus, 'succeeded');
  const callsAfter = fs.readFileSync(callsLogPath, 'utf8').trim().split('\n').length;
  assert.strictEqual(callsAfter, callsBefore);

  // 3. A saved indeterminate receipt is returned as it is, without calling the fake
  const indRequestId = 'reqIndeterminate';
  const indReceiptPath = path.join(evidenceDir, `repair-${indRequestId}.json`);
  fs.writeFileSync(
    indReceiptPath,
    JSON.stringify({
      requestId: indRequestId,
      status: 'indeterminate',
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      receiptPath: indReceiptPath
    }),
    'utf8'
  );

  const callsCountBeforeInd = fs.readFileSync(callsLogPath, 'utf8').trim().split('\n').length;
  const outcomeInd = await runTirionRepair(
    {
      requestId: indRequestId,
      worktreePath,
      task,
      evidenceDir,
      storePath
    },
    {
      command: process.execPath,
      argsPrefix: [fakePath]
    }
  );

  assert.strictEqual(outcomeInd.status, 'indeterminate');
  const callsCountAfterInd = fs.readFileSync(callsLogPath, 'utf8').trim().split('\n').length;
  assert.strictEqual(callsCountAfterInd, callsCountBeforeInd);

  // 3b. A receipt left at started (the controller died during the call) with no finished session and
  // no result file is settled as indeterminate and saved, without calling the fake again.
  const startedRequestId = 'reqStartedNoSession';
  const startedReceiptPath = path.join(evidenceDir, `repair-${startedRequestId}.json`);
  fs.writeFileSync(
    startedReceiptPath,
    JSON.stringify({ requestId: startedRequestId, status: 'started', startedAt: new Date().toISOString(), receiptPath: startedReceiptPath }),
    'utf8'
  );
  const outcomeStarted = await runTirionRepair(
    { requestId: startedRequestId, worktreePath, task, evidenceDir, storePath },
    { command: process.execPath, argsPrefix: [fakePath] }
  );
  assert.strictEqual(outcomeStarted.status, 'indeterminate');
  assert.strictEqual(JSON.parse(fs.readFileSync(startedReceiptPath, 'utf8')).status, 'indeterminate');
  assert.strictEqual(fs.readFileSync(callsLogPath, 'utf8').trim().split('\n').length, callsCountBeforeInd);

  // 4. With process.env.GEMINI_API_KEY set to not-a-real-key during the call, fake-env.txt does not list GEMINI_API_KEY. Restore variable afterwards.
  const oldApiKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'not-a-real-key';
  try {
    const envRequestId = 'reqEnvTest';
    const outcomeEnv = await runTirionRepair(
      {
        requestId: envRequestId,
        worktreePath,
        task,
        evidenceDir,
        storePath
      },
      {
        command: process.execPath,
        argsPrefix: [fakePath]
      }
    );
    assert.strictEqual(outcomeEnv.status, 'succeeded');
    const envTxt = fs.readFileSync(path.join(evidenceDir, 'fake-env.txt'), 'utf8');
    assert.strictEqual(envTxt.includes('GEMINI_API_KEY'), false);
  } finally {
    if (oldApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = oldApiKey;
    }
  }

  // Cleanup tmp dir
  if (fs.existsSync(tmpDir)) {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
});
