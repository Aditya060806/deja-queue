import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createCampaignContext, runExperiment, runRepair, runVerify, writeCaseReceipt } from '../../src/workflows/campaign-tools.js';

// Automated integration test of the campaign stages. Every candidate here is written by
// tests/fixtures/fake-tirion.mjs. No model is called, and nothing here is a real Tirion repair.

const repoRoot = process.cwd();
const privateRoot = path.resolve(repoRoot, '.private');
const fakeTirion = path.resolve(repoRoot, 'tests', 'fixtures', 'fake-tirion.mjs');
const CONTROL_IDS = ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07'];
// The original faulty worker's results for T01-T07 (runs/milestone-2b/baseline-original.json).
const ORIGINAL_CONTROL_VERDICTS = ['PASS', 'FAIL', 'FAIL', 'FAIL', 'PASS', 'FAIL', 'FAIL'];

function samePath(a: string, b: string): boolean {
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

function isInside(child: string, parent: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function git(args: string[], cwd: string = repoRoot): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

function listWorktrees(): string[] {
  return git(['worktree', 'list', '--porcelain'])
    .split(/\r?\n/)
    .filter(line => line.startsWith('worktree '))
    .map(line => path.resolve(line.slice('worktree '.length).trim()));
}

function sha256File(file: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function fake(mode: string) {
  return { tirionCommand: process.execPath, tirionArgsPrefix: [fakeTirion, '--fake-mode', mode] };
}

function hasReason(record: any, text: string): boolean {
  return Array.isArray(record?.reasons) && record.reasons.some((r: string) => r.includes(text));
}

function invoicesFor(observation: any, operationId: string): number {
  return observation.invoices.filter((inv: any) => inv.operationId === operationId).length;
}

// Removes only what this test created: registered worktrees inside its own candidate root whose
// folder name starts with its run id, then its own folders under .private/. Every other worktree,
// candidate and evidence folder is left alone. Returns what could not be cleaned.
function cleanupOwnArtifacts(candidateRoot: string, runId: string, ownDirs: string[]): string[] {
  const problems: string[] = [];
  for (const wt of listWorktrees()) {
    if (!isInside(wt, candidateRoot) || !path.basename(wt).startsWith(`${runId}-`)) continue;
    try {
      execFileSync('git', ['worktree', 'remove', '--force', wt], { cwd: repoRoot, stdio: 'ignore' });
    } catch {
      problems.push(`could not remove test worktree ${wt}`);
    }
  }
  for (const dir of ownDirs) {
    const resolved = path.resolve(dir);
    if (!isInside(resolved, privateRoot) || !path.basename(resolved).includes(runId)) {
      problems.push(`refused to delete ${resolved}`);
      continue;
    }
    fs.rmSync(resolved, { recursive: true, force: true });
  }
  return problems;
}

test('campaign stages against fake Tirion candidates (automated test, not a real repair)', { timeout: 30 * 60 * 1000 }, async (t) => {
  const runId = `itest-${crypto.randomBytes(4).toString('hex')}`;
  const testRoot = path.join(privateRoot, runId);
  const candidateRoot = path.join(testRoot, 'candidates');
  const worktreesBefore = listWorktrees();
  const savedCandidateRoot = process.env.DQ_CANDIDATE_ROOT;
  process.env.DQ_CANDIDATE_ROOT = candidateRoot;
  let setupError: unknown;

  try {
    const ctx = { ...createCampaignContext(repoRoot, runId), publicDir: path.join(testRoot, 'public', runId) };
    const caseDir = (caseId: string) => path.join(ctx.runDir, 'cases', caseId);
    const candidatePath = (caseId: string, attempt: number) => path.join(candidateRoot, `${runId}-${caseId}-a${attempt}`);
    let repairT03: any;

    await t.test('T03 fails twice on the original worker and its case is frozen', async () => {
      const exp: any = await runExperiment(ctx, 'T03', 1);
      assert.strictEqual(exp.status, 'BUG_CONFIRMED');
      assert.strictEqual(exp.observations.length, 2);

      const caseBytes = fs.readFileSync(path.join(caseDir('T03-s1'), 'case.json'));
      const expectedSha256 = crypto.createHash('sha256').update(caseBytes).digest('hex');
      assert.strictEqual(fs.readFileSync(path.join(caseDir('T03-s1'), 'case.sha256'), 'utf8').trim(), expectedSha256);
      assert.strictEqual(exp.caseSha256, expectedSha256);

      assert.ok(!exp.facts.includes('Every configured trigger was confirmed.'), 'trigger facts must come from observations');
      assert.ok(exp.facts.includes('Trigger post_commit for delivery dlv-T03-1-1 was confirmed in 2 of 2 runs.'), JSON.stringify(exp.facts));

      // A completed stage returns exactly what it saved.
      assert.deepStrictEqual(await runExperiment(ctx, 'T03', 1), exp);

      const expPath = path.join(caseDir('T03-s1'), 'experiment.json');
      const saved = fs.readFileSync(expPath);
      fs.writeFileSync(expPath, 'not json {{{', 'utf8');
      await assert.rejects(() => runExperiment(ctx, 'T03', 1), /Damaged saved file/);
      fs.writeFileSync(expPath, saved);
    });

    await t.test('a passing case never creates a repair request', async () => {
      const exp: any = await runExperiment(ctx, 'T05', 1);
      assert.strictEqual(exp.status, 'NO_FAILURE_OBSERVED');
      const repair: any = await runRepair(ctx, { caseId: 'T05-s1', notes: 'none', attempt: 1 }, fake('fix'));
      assert.strictEqual(repair.skipped, true);
      assert.strictEqual(fs.existsSync(candidatePath('T05-s1', 1)), false);
    });

    await t.test('T03 fake fix is proposed, committed on the pinned base and saved with its diff', async () => {
      repairT03 = await runRepair(ctx, { caseId: 'T03-s1', notes: 'use the logical operation id as the key', attempt: 1 }, fake('fix'));
      assert.strictEqual(repairT03.status, 'PROPOSED');
      assert.strictEqual(repairT03.tirion.status, 'succeeded');
      assert.strictEqual(repairT03.baseRevision, ctx.baseRevision);
      assert.match(repairT03.candidateRevision, /^[0-9a-f]{40}$/);
      assert.notStrictEqual(repairT03.candidateRevision, ctx.baseRevision);
      assert.deepStrictEqual(repairT03.changedPaths, ['src/worker/child-worker.ts']);

      const wt = candidatePath('T03-s1', 1);
      assert.ok(samePath(repairT03.candidateWorktree, wt));
      assert.strictEqual(git(['rev-parse', 'HEAD'], wt), repairT03.candidateRevision);
      assert.strictEqual(git(['rev-parse', 'HEAD^'], wt), ctx.baseRevision);
      assert.strictEqual(sha256File(path.join(caseDir('T03-s1'), 'candidate-a1.diff')), repairT03.diffSha256);

      const again = await runRepair(ctx, { caseId: 'T03-s1', notes: 'use the logical operation id as the key', attempt: 1 }, fake('fix'));
      assert.deepStrictEqual(again, repairT03);
      const calls = fs.readFileSync(path.join(caseDir('T03-s1'), 'fake-calls.log'), 'utf8').trim().split('\n');
      assert.strictEqual(calls.length, 1);
    });

    await t.test('T03 candidate passes every check and waits for analysis', async () => {
      const v: any = await runVerify(ctx, { caseId: 'T03-s1', attempt: 1 });
      assert.strictEqual(v.verdict, 'AWAITING_ANALYSIS', JSON.stringify(v.reasons));
      assert.ok(hasReason(v, 'analysis is pending or missing'));
      assert.strictEqual(v.retry, false);

      const f = v.facts;
      assert.strictEqual(f.repairStatus, 'PROPOSED');
      assert.strictEqual(f.candidateRevision, repairT03.candidateRevision);
      assert.strictEqual(f.regressionOnOriginal, 'FAIL');
      assert.strictEqual(f.regressionOnCandidate, 'PASS');
      assert.deepStrictEqual(f.controls.map((c: any) => c.id), CONTROL_IDS);
      assert.ok(f.controls.every((c: any) => c.verdict === 'PASS'), JSON.stringify(f.controls));
      assert.strictEqual(f.suiteExitCode, 0);
      assert.strictEqual(f.verificationFilesIntact, true);
      assert.deepStrictEqual(f.evidenceProblems, []);
      assert.strictEqual(f.analysis.status, 'missing');

      assert.strictEqual(invoicesFor(v.regression.original, 'op-A-1'), 2);
      assert.strictEqual(invoicesFor(v.regression.candidate, 'op-A-1'), 1);
      assert.ok(v.regression.candidate.deliveries.every((d: any) => d.triggerConfirmed));
      assert.deepStrictEqual(v.controls.map((o: any) => o.id), CONTROL_IDS);
      assert.deepStrictEqual(v.originalControls.map((o: any) => o.verdict), ORIGINAL_CONTROL_VERDICTS);
      assert.strictEqual(v.suite.typecheck.exitCode, 0);
      assert.strictEqual(v.suite.tests.exitCode, 0);
      assert.strictEqual(v.suite.reproduce.exitCode, 0);

      assert.deepStrictEqual(await runVerify(ctx, { caseId: 'T03-s1', attempt: 1 }), v);
    });

    await t.test('T03 receipt holds the real before and after facts, with a sanitized public copy', async () => {
      const r: any = await writeCaseReceipt(ctx, 'T03-s1');
      assert.strictEqual(r.runId, runId);
      assert.strictEqual(r.caseId, 'T03-s1');
      assert.strictEqual(r.scenario, 'T03');
      assert.strictEqual(r.experimentStatus, 'BUG_CONFIRMED');
      assert.strictEqual(r.verdict, 'AWAITING_ANALYSIS');
      assert.strictEqual(r.attempts, 1);
      assert.strictEqual(r.humanApprovalRequired, true);
      assert.deepStrictEqual(r.comparison.caseInvoiceCount, { original: 2, candidate: 1 });
      assert.deepStrictEqual(r.comparison.controls.map((c: any) => c.id), CONTROL_IDS);
      assert.deepStrictEqual(r.comparison.controls.map((c: any) => c.original), ORIGINAL_CONTROL_VERDICTS);
      assert.ok(r.comparison.controls.every((c: any) => c.candidate === 'PASS'));
      assert.strictEqual(r.latest.candidateRevision, repairT03.candidateRevision);
      assert.strictEqual(r.latest.diffSha256, repairT03.diffSha256);
      assert.strictEqual(r.analysis.status, 'missing');

      const pubCase = path.join(ctx.publicDir, 'cases', 'T03-s1');
      for (const name of ['receipt.json', 'case.json', 'case.sha256', 'experiment.json', 'repair-a1.json', 'candidate-a1.diff', 'verification-a1.json']) {
        assert.ok(fs.existsSync(path.join(pubCase, name)), `public copy is missing ${name}`);
      }

      await writeCaseReceipt(ctx, 'T03-s1');
      assert.deepStrictEqual(fs.readdirSync(pubCase).filter(n => n.startsWith('receipt')), ['receipt.json']);
      assert.deepStrictEqual(fs.readdirSync(caseDir('T03-s1')).filter(n => n.startsWith('receipt')), ['receipt.json']);

      const spellings = (p: string) => [p, p.replace(/\\/g, '/'), JSON.stringify(p).slice(1, -1)];
      const forbidden = [...spellings(repoRoot), ...spellings(os.homedir())].map(s => s.toLowerCase());
      for (const name of fs.readdirSync(pubCase)) {
        const text = fs.readFileSync(path.join(pubCase, name), 'utf8').toLowerCase();
        for (const bad of forbidden) {
          assert.ok(!text.includes(bad), `public ${name} contains a private path`);
        }
      }
    });

    await t.test('a duplicate-only change is blocked, a revision passes, and a third attempt is refused', async () => {
      const exp: any = await runExperiment(ctx, 'T02', 1);
      assert.strictEqual(exp.status, 'BUG_CONFIRMED');
      assert.ok(exp.facts.includes('No fault was injected in this case.'), JSON.stringify(exp.facts));

      const r1: any = await runRepair(ctx, { caseId: 'T02-s1', notes: 'stop the duplicate', attempt: 1 }, fake('noop'));
      assert.strictEqual(r1.status, 'PROPOSED');
      const v1: any = await runVerify(ctx, { caseId: 'T02-s1', attempt: 1 });
      assert.strictEqual(v1.verdict, 'BLOCKED');
      assert.strictEqual(v1.retry, true);
      assert.strictEqual(v1.facts.regressionOnCandidate, 'FAIL');
      assert.ok(hasReason(v1, 'regression on candidate failed'));
      assert.ok(Array.isArray(v1.feedback) && v1.feedback.length > 0);
      assert.ok(v1.feedback.includes('regression: The receiver got 2 requests for operation op-A-1 (amounts 12500, 12500), and none carried an idempotency key, so it could not recognise the repeat.'), JSON.stringify(v1.feedback));

      const r2: any = await runRepair(ctx, { caseId: 'T02-s1', notes: 'stop the duplicate', attempt: 2, feedback: v1.feedback }, fake('fix'));
      assert.strictEqual(r2.status, 'PROPOSED');
      assert.ok(fs.readFileSync(path.join(caseDir('T02-s1'), 'repair-task-a2.md'), 'utf8').includes('Your previous attempt failed verification:'));
      const v2: any = await runVerify(ctx, { caseId: 'T02-s1', attempt: 2 });
      assert.strictEqual(v2.verdict, 'AWAITING_ANALYSIS', JSON.stringify(v2.reasons));

      await assert.rejects(async () => runRepair(ctx, { caseId: 'T02-s1', notes: 'again', attempt: 3 }, fake('fix')), /at most 2 repair attempts/);
    });

    // The change real Tirion made to T07 on 20 Dec, twice: the delivery id as the key.
    await t.test('a candidate keyed by the delivery id is blocked, and the feedback says why', async () => {
      const exp: any = await runExperiment(ctx, 'T07', 2);
      assert.strictEqual(exp.status, 'BUG_CONFIRMED');
      assert.ok(exp.facts.includes('The receiver got 2 requests for operation op-A-2 (amounts 12500, 99999), and none carried an idempotency key, so it could not recognise the repeat.'), JSON.stringify(exp.facts));
      await runRepair(ctx, { caseId: 'T07-s2', notes: 'n', attempt: 1 }, fake('delivery-key'));
      const v1: any = await runVerify(ctx, { caseId: 'T07-s2', attempt: 1 });
      assert.strictEqual(v1.verdict, 'BLOCKED');
      assert.strictEqual(v1.retry, true);
      assert.ok(v1.feedback.includes('regression: The receiver got 2 requests for operation op-A-2 with 2 different idempotency keys (dlv-T07-1-2, dlv-T07-2-2), so it could not recognise the repeat.'), JSON.stringify(v1.feedback));
      assert.ok(v1.feedback.includes('regression: Each idempotency key of operation op-A-2 is a delivery id (dlv-T07-1-2, dlv-T07-2-2), which changes on every delivery.'), JSON.stringify(v1.feedback));
    });

    await t.test('a candidate that suppresses retries is blocked, and an edit to a protected test is rejected', async () => {
      assert.strictEqual((await runExperiment(ctx, 'T04', 1)).status, 'BUG_CONFIRMED');

      await runRepair(ctx, { caseId: 'T04-s1', notes: 'n', attempt: 1 }, fake('suppress'));
      const v1: any = await runVerify(ctx, { caseId: 'T04-s1', attempt: 1 });
      assert.strictEqual(v1.verdict, 'BLOCKED');
      assert.strictEqual(v1.facts.controls.find((c: any) => c.id === 'T05').verdict, 'FAIL');
      assert.ok(hasReason(v1, 'control T05 failed'));
      assert.strictEqual(v1.retry, true);

      const r2: any = await runRepair(ctx, { caseId: 'T04-s1', notes: 'n', attempt: 2, feedback: v1.feedback }, fake('protected'));
      assert.strictEqual(r2.status, 'REJECTED');
      assert.strictEqual(r2.candidateRevision, null);
      assert.ok(r2.pathCheck.rejected.some((rej: any) => rej.path === 'tests/invoice.test.ts' && rej.reason === 'protected'));
      assert.strictEqual(git(['rev-parse', 'HEAD'], candidatePath('T04-s1', 2)), ctx.baseRevision);

      const v2: any = await runVerify(ctx, { caseId: 'T04-s1', attempt: 2 });
      assert.strictEqual(v2.verdict, 'BLOCKED');
      assert.ok(hasReason(v2, 'prohibited edit: tests/invoice.test.ts (protected)'));
      assert.strictEqual(v2.suite, null);
      assert.strictEqual(v2.facts.controls.length, 0);
      assert.strictEqual(v2.retry, false);
    });

    await t.test('a candidate that skips the work is blocked, and a changed case definition stops verification', async () => {
      assert.strictEqual((await runExperiment(ctx, 'T06', 1)).status, 'BUG_CONFIRMED');

      await runRepair(ctx, { caseId: 'T06-s1', notes: 'n', attempt: 1 }, fake('skip'));
      const v1: any = await runVerify(ctx, { caseId: 'T06-s1', attempt: 1 });
      assert.strictEqual(v1.verdict, 'BLOCKED');
      assert.strictEqual(v1.facts.controls.find((c: any) => c.id === 'T01').verdict, 'FAIL');
      assert.notStrictEqual(v1.suite.tests.exitCode, 0);
      assert.strictEqual(v1.retry, true);

      const caseJsonPath = path.join(caseDir('T06-s1'), 'case.json');
      const def = JSON.parse(fs.readFileSync(caseJsonPath, 'utf8'));
      def.deliveries[0].amount = 1;
      fs.writeFileSync(caseJsonPath, JSON.stringify(def, null, 2), 'utf8');

      const r2: any = await runRepair(ctx, { caseId: 'T06-s1', notes: 'n', attempt: 2, feedback: v1.feedback }, fake('fix'));
      assert.strictEqual(r2.status, 'PROPOSED');
      const v2: any = await runVerify(ctx, { caseId: 'T06-s1', attempt: 2 });
      assert.strictEqual(v2.verdict, 'BLOCKED');
      assert.ok(hasReason(v2, 'case definition changed'), JSON.stringify(v2.reasons));
      assert.strictEqual(v2.suite, null);
    });

    await t.test('a foreign folder at a candidate path is refused, and a failed Tirion run is not a proposal', async () => {
      assert.strictEqual((await runExperiment(ctx, 'T07', 1)).status, 'BUG_CONFIRMED');

      const junk = candidatePath('T07-s1', 1);
      fs.mkdirSync(junk, { recursive: true });
      fs.writeFileSync(path.join(junk, '.git'), 'gitdir: ../../nowhere\n', 'utf8');
      await assert.rejects(async () => runRepair(ctx, { caseId: 'T07-s1', notes: 'n', attempt: 1 }, fake('fail')), /Refusing to reuse candidate/);
      fs.rmSync(junk, { recursive: true, force: true });

      const r1: any = await runRepair(ctx, { caseId: 'T07-s1', notes: 'n', attempt: 1 }, fake('fail'));
      assert.strictEqual(r1.status, 'REPAIR_FAILED');
      assert.strictEqual(r1.tirion.status, 'failed');
      assert.strictEqual(r1.candidateRevision, null);
      assert.strictEqual(git(['rev-parse', 'HEAD'], candidatePath('T07-s1', 1)), ctx.baseRevision);

      const v1: any = await runVerify(ctx, { caseId: 'T07-s1', attempt: 1 });
      assert.strictEqual(v1.verdict, 'BLOCKED');
      assert.ok(hasReason(v1, 'repair status REPAIR_FAILED'), JSON.stringify(v1.reasons));
      assert.strictEqual(v1.suite, null);
      assert.strictEqual(v1.retry, false);
    });

    await t.test('a saved repair is not reused after its candidate checkout changed', async () => {
      const workerFile = path.join(candidatePath('T03-s1', 1), 'src', 'worker', 'child-worker.ts');
      fs.appendFileSync(workerFile, '\n// changed after the repair was saved\n', 'utf8');
      await assert.rejects(async () => runRepair(ctx, { caseId: 'T03-s1', notes: 'use the logical operation id as the key', attempt: 1 }, fake('fix')), /Evidence changed/);
    });

    await t.test('ids, seeds and attempts are validated before any file is used', async () => {
      await assert.rejects(async () => runExperiment(ctx, 'T99' as any, 1), /Invalid scenario/);
      await assert.rejects(async () => runExperiment(ctx, 'T03', 0), /Invalid seed/);
      await assert.rejects(async () => runRepair(ctx, { caseId: 'T03-s1/../..', notes: '', attempt: 1 }, fake('fix')), /Invalid caseId/);
      await assert.rejects(async () => runVerify(ctx, { caseId: '../../outside', attempt: 1 }), /Invalid caseId/);
      await assert.rejects(async () => writeCaseReceipt(ctx, '..\\outside'), /Invalid caseId/);
      await assert.rejects(async () => runRepair(ctx, { caseId: 'T03-s1', notes: '', attempt: 0 }, fake('fix')), /Invalid attempt/);
    });
  } catch (err) {
    setupError = err;
  } finally {
    if (savedCandidateRoot === undefined) {
      delete process.env.DQ_CANDIDATE_ROOT;
    } else {
      process.env.DQ_CANDIDATE_ROOT = savedCandidateRoot;
    }
  }

  const problems = cleanupOwnArtifacts(candidateRoot, runId, [testRoot, path.join(privateRoot, 'runs', runId)]);
  const worktreesAfter = listWorktrees();
  for (const wt of worktreesBefore) {
    if (!worktreesAfter.some(after => samePath(after, wt))) problems.push(`pre-existing worktree disappeared: ${wt}`);
  }
  for (const wt of worktreesAfter) {
    if (isInside(wt, candidateRoot)) problems.push(`test worktree left behind: ${wt}`);
  }
  if (setupError) throw setupError;
  assert.deepStrictEqual(problems, []);
});
