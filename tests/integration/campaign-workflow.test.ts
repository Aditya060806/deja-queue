import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { createCampaignContext, CampaignContext } from '../../src/workflows/campaign-tools.js';
import { campaignInput } from '../../src/workflows/campaign.js';
import { runBatch } from '../../src/workflows/campaign-runner.js';
import { scriptedCrew } from '../fixtures/scripted-crew.js';

// Automated test of the Omega campaign workflow with a scripted crew and the fake Tirion. No model
// is called and nothing here is a real repair. The last subtest kills the controller process during
// verification and resumes the same batch, as the pull-the-plug test does.

const repoRoot = process.cwd();
const privateRoot = path.resolve(repoRoot, '.private');
const fakeTirion = path.resolve(repoRoot, 'tests', 'fixtures', 'fake-tirion.mjs');
const runBatchFixture = path.resolve(repoRoot, 'tests', 'fixtures', 'run-batch.ts');

function fake(mode: string) {
  return { tirionCommand: process.execPath, tirionArgsPrefix: [fakeTirion, '--fake-mode', mode] };
}

function readJson(file: string): any {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function events(ctx: CampaignContext, which: 'private' | 'public' = 'private'): any[] {
  const file = path.join(which === 'private' ? ctx.runDir : ctx.publicDir, 'events.jsonl');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
}

function finishedNodes(ctx: CampaignContext, batchId: string): string[] {
  return events(ctx).filter(e => e.batchId === batchId && e.kind === 'workflow.step.finished').map(e => e.nodeId);
}

function listWorktrees(): string[] {
  return execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: repoRoot, encoding: 'utf8' })
    .split(/\r?\n/).filter(l => l.startsWith('worktree ')).map(l => path.resolve(l.slice(9).trim()));
}

function isInside(child: string, parent: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// Kills the controller and every process it started, as closing its terminal would. taskkill exits
// 128 when a short-lived worker in the tree ends between listing and killing; the caller still
// waits for the controller itself to exit.
function killTree(pid: number): void {
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ }
    }
  } else {
    process.kill(-pid, 'SIGKILL');
  }
}

async function waitFor(check: () => boolean, timeoutMs: number, what: string): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await new Promise(r => setTimeout(r, 200));
  }
}

test('Omega campaign workflow with a scripted crew and fake Tirion (automated test, not a real repair)', { timeout: 40 * 60 * 1000 }, async (t) => {
  const runId = `wtest-${crypto.randomBytes(4).toString('hex')}`;
  const testRoot = path.join(privateRoot, runId);
  const candidateRoot = path.join(testRoot, 'candidates');
  const savedCandidateRoot = process.env.DQ_CANDIDATE_ROOT;
  process.env.DQ_CANDIDATE_ROOT = candidateRoot;
  delete process.env.DQ_SONAR_PROJECT_KEY;
  let failure: unknown;

  try {
    const ctx: CampaignContext = { ...createCampaignContext(repoRoot, runId), publicDir: path.join(testRoot, 'public') };
    const caseDir = (caseId: string) => path.join(ctx.runDir, 'cases', caseId);

    await t.test('a confirmed T03 failure goes from the investigator through Tirion to an independent verdict', async () => {
      const crew = scriptedCrew('T03');
      const result: any = await runBatch(ctx, { batchId: 'b01', input: campaignInput(ctx, { seed: 1, scenarios: ['T03'] }), deps: { provider: crew.provider, model: crew.provider.id, ...fake('fix') } });
      assert.strictEqual(result.status, 'succeeded', JSON.stringify(result));
      assert.strictEqual(result.caseId, 'T03-s1');
      assert.strictEqual(result.verdict, 'AWAITING_ANALYSIS');
      assert.deepStrictEqual(crew.calls.map(c => c.replace(/[^a-z]/g, '')), ['investigator', 'repairer', 'verifier']);

      const receipt = readJson(path.join(caseDir('T03-s1'), 'receipt.json'));
      assert.strictEqual(receipt.verdict, 'AWAITING_ANALYSIS');
      assert.deepStrictEqual(receipt.comparison.caseInvoiceCount, { original: 2, candidate: 1 });
      assert.ok(receipt.agentNotes.investigator.rationale.length > 0);
      assert.match(receipt.agentNotes.repairer.notes, /idempotency key/);
      assert.ok(receipt.agentNotes.verifier.summary.length > 0);
      assert.ok(fs.readFileSync(path.join(caseDir('T03-s1'), 'repair-task-a1.md'), 'utf8').includes('Send the logical operation id as the key'));

      assert.deepStrictEqual(finishedNodes(ctx, 'b01'), ['input', 'investigate', 'experiment', 'plan_repair', 'repair', 'verify', 'analyze', 'latest', 'explain', 'record_explanation', 'report', 'final']);
      assert.ok(fs.existsSync(path.join(ctx.runDir, 'batches', 'b01', 'checkpoint.json')));
      const allowed = new Set(['ts', 'seq', 'runId', 'pid', 'kind', 'batchId', 'nodeId', 'status', 'caseId', 'note']);
      const pub = events(ctx, 'public');
      assert.ok(pub.length > 10);
      assert.ok(pub.every(e => Object.keys(e).every(k => allowed.has(k))));
      assert.deepStrictEqual(pub.map(e => e.seq), pub.map((_, i) => i + 1));
    });

    await t.test('a retry-suppressing first attempt is blocked and Tirion gets one revision with the feedback', async () => {
      const crew = scriptedCrew('T04');
      const result: any = await runBatch(ctx, { batchId: 'b02', input: campaignInput(ctx, { seed: 1, scenarios: ['T04'] }), deps: { provider: crew.provider, model: crew.provider.id, ...fake('suppress-then-fix') } });
      assert.strictEqual(result.verdict, 'AWAITING_ANALYSIS', JSON.stringify(result));
      const v1 = readJson(path.join(caseDir('T04-s1'), 'verification-a1.json'));
      assert.strictEqual(v1.verdict, 'BLOCKED');
      assert.strictEqual(v1.retry, true);
      const task2 = fs.readFileSync(path.join(caseDir('T04-s1'), 'repair-task-a2.md'), 'utf8');
      assert.ok(task2.includes('Your previous attempt failed verification:'));
      assert.ok(task2.includes('control T05 failed'));
      assert.strictEqual(readJson(path.join(caseDir('T04-s1'), 'receipt.json')).attempts, 2);
      const nodes = finishedNodes(ctx, 'b02');
      for (const node of ['repair_retry', 'verify_retry', 'analyze_retry']) assert.ok(nodes.includes(node), node);
    });

    await t.test('a case with no failure goes straight to its receipt and never reaches Tirion', async () => {
      const crew = scriptedCrew('T05');
      const result: any = await runBatch(ctx, { batchId: 'b03', input: campaignInput(ctx, { seed: 1, scenarios: ['T05'] }), deps: { provider: crew.provider, model: crew.provider.id, ...fake('fix') } });
      assert.strictEqual(result.verdict, 'NO_FAILURE_OBSERVED');
      assert.deepStrictEqual(crew.calls.map(c => c.replace(/[^a-z]/g, '')), ['investigator']);
      assert.ok(!fs.existsSync(path.join(caseDir('T05-s1'), 'repair-a1.json')));
      assert.ok(!finishedNodes(ctx, 'b03').includes('repair'));
    });

    await t.test('a controller killed during verification resumes without repeating completed stages', async () => {
      const stderrFile = path.join(testRoot, 'controller-stderr.log');
      const child = spawn(process.execPath, ['--import', 'tsx', runBatchFixture, runId, 'b04', 'T06', 'fix', ctx.publicDir], {
        cwd: repoRoot,
        env: { ...process.env, DQ_CANDIDATE_ROOT: candidateRoot },
        stdio: ['ignore', 'ignore', fs.openSync(stderrFile, 'w')],
        windowsHide: true
      });
      let exitCode: number | null | undefined;
      const exited = new Promise(resolve => child.once('exit', code => { exitCode = code; resolve(code); }));
      const controllerLog = () => (fs.existsSync(stderrFile) ? fs.readFileSync(stderrFile, 'utf8').slice(-2000) : '');
      await waitFor(() => exitCode !== undefined || events(ctx).some(e => e.batchId === 'b04' && e.kind === 'workflow.step.started' && e.nodeId === 'verify'), 180_000, 'verification to start');
      assert.strictEqual(exitCode, undefined, `the controller exited on its own before the kill: ${controllerLog()}`);
      killTree(child.pid!);
      await Promise.race([exited, new Promise((_, reject) => setTimeout(() => reject(new Error('the controller did not stop')), 15_000))]);
      assert.notStrictEqual(exitCode, 0, 'the controller must have been killed, not finished');

      const repairBefore = readJson(path.join(caseDir('T06-s1'), 'repair-a1.json'));
      const callsBefore = fs.readFileSync(path.join(caseDir('T06-s1'), 'fake-calls.log'), 'utf8').trim().split('\n').length;
      assert.strictEqual(callsBefore, 1);
      assert.ok(!fs.existsSync(path.join(caseDir('T06-s1'), 'verification-a1.json')), 'the kill should land during verification');
      const saved = readJson(path.join(ctx.runDir, 'batches', 'b04', 'checkpoint.json'));
      assert.ok(saved.checkpoint.nextNodeIds.includes('verify'), JSON.stringify(saved.checkpoint.nextNodeIds));
      const killedAtSeq = events(ctx).at(-1).seq;

      const crew = scriptedCrew('T06');
      const result: any = await runBatch(ctx, { batchId: 'b04', deps: { provider: crew.provider, model: crew.provider.id, ...fake('fix') } });
      assert.strictEqual(result.status, 'succeeded', JSON.stringify(result));
      assert.strictEqual(result.verdict, 'AWAITING_ANALYSIS');

      const repairAfter = readJson(path.join(caseDir('T06-s1'), 'repair-a1.json'));
      assert.strictEqual(repairAfter.candidateRevision, repairBefore.candidateRevision);
      assert.strictEqual(repairAfter.diffSha256, repairBefore.diffSha256);
      assert.strictEqual(fs.readFileSync(path.join(caseDir('T06-s1'), 'fake-calls.log'), 'utf8').trim().split('\n').length, 1, 'Tirion must not be asked twice');
      assert.deepStrictEqual(crew.calls.map(c => c.replace(/[^a-z]/g, '')), ['verifier'], 'only the unfinished agent step runs after the resume');

      const after = events(ctx).filter(e => e.batchId === 'b04' && e.seq > killedAtSeq);
      assert.strictEqual(after[0].kind, 'batch.resumed');
      const restarted = after.filter(e => e.kind === 'workflow.step.started').map(e => e.nodeId);
      for (const done of ['investigate', 'experiment', 'plan_repair', 'repair']) assert.ok(!restarted.includes(done), `${done} ran again`);
      assert.ok(restarted.includes('verify'));
      assert.deepStrictEqual(fs.readdirSync(caseDir('T06-s1')).filter(n => n.startsWith('receipt')), ['receipt.json']);
      assert.deepStrictEqual(fs.readdirSync(path.join(ctx.publicDir, 'cases', 'T06-s1')).filter(n => n.startsWith('receipt')), ['receipt.json']);
    });
  } catch (err) {
    failure = err;
  } finally {
    if (savedCandidateRoot === undefined) delete process.env.DQ_CANDIDATE_ROOT;
    else process.env.DQ_CANDIDATE_ROOT = savedCandidateRoot;
  }

  const problems: string[] = [];
  for (const wt of listWorktrees()) {
    if (!isInside(wt, candidateRoot) || !path.basename(wt).startsWith(`${runId}-`)) continue;
    try {
      execFileSync('git', ['worktree', 'remove', '--force', wt], { cwd: repoRoot, stdio: 'ignore' });
    } catch {
      problems.push(`could not remove test worktree ${wt}`);
    }
  }
  for (const dir of [testRoot, path.join(privateRoot, 'runs', runId)]) {
    if (isInside(dir, privateRoot) && path.basename(dir).includes(runId)) fs.rmSync(dir, { recursive: true, force: true });
  }
  if (failure) throw failure;
  assert.deepStrictEqual(problems, []);
});
