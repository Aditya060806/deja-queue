import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';

// Supervisor-written acceptance test of the rehearsal mode a reviewer can use for the pull-the-plug
// test without a model, a key or Tirion: `npm run investigate -- --run ID --scenarios T06 --rehearsal`
// runs the real workflow, checkpoints, experiment and verification with scripted agents and the
// scripted Tirion from tests/fixtures. The test kills the command line controller during
// verification, as closing its terminal would, and resumes it with `npm run resume -- --run ID`.

const repoRoot = process.cwd();
const cli = path.resolve(repoRoot, 'src', 'cli', 'campaign.ts');

function killTree(pid: number): void {
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ }
    }
  } else {
    try { process.kill(-pid, 'SIGKILL'); } catch { process.kill(pid, 'SIGKILL'); }
  }
}

async function waitFor(check: () => boolean, timeoutMs: number, what: string): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await new Promise(r => setTimeout(r, 200));
  }
}

function isInside(child: string, parent: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

test('rehearsal: the command line controller is killed during verification and resumed without repeating work', { timeout: 20 * 60 * 1000 }, async (t) => {
  const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: repoRoot, encoding: 'utf8' }).trim();
  if (dirty !== '') {
    // The command line refuses a run from a checkout with tracked changes, by design.
    t.skip('the checkout has tracked changes, and the command line refuses to start a run from it');
    return;
  }
  const runId = `rehearsal-${crypto.randomBytes(4).toString('hex')}`;
  const testRoot = path.resolve(repoRoot, '.private', runId);
  const candidateRoot = path.join(testRoot, 'candidates');
  const runDir = path.resolve(repoRoot, '.private', 'runs', runId);
  const publicDir = path.resolve(repoRoot, 'runs', runId);
  const env = { ...process.env, DQ_CANDIDATE_ROOT: candidateRoot, GEMINI_API_KEY: '', GOOGLE_API_KEY: '', DQ_SONAR_PROJECT_KEY: '' };
  const events = (): any[] => {
    const file = path.join(runDir, 'events.jsonl');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
  };
  fs.mkdirSync(testRoot, { recursive: true });

  try {
    const first = spawn(process.execPath, ['--import', 'tsx', cli, 'investigate', '--run', runId, '--scenarios', 'T06', '--rehearsal'], {
      cwd: repoRoot, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32'
    });
    let firstOut = '';
    first.stdout.on('data', d => { firstOut += d; });
    first.stderr.on('data', d => { firstOut += d; });
    let firstExit: number | null | undefined;
    const firstExited = new Promise(resolve => first.once('exit', code => { firstExit = code; resolve(code); }));

    // The person running the test sees on the console when to pull the plug.
    await waitFor(() => firstExit !== undefined || /b01 verify started/.test(firstOut), 240_000, 'the console to print that verification started');
    assert.strictEqual(firstExit, undefined, `the controller stopped on its own: ${firstOut.slice(-1500)}`);
    assert.match(firstOut, /[Rr]ehearsal/, 'the controller says it is a rehearsal');
    assert.match(firstOut, /b01 repair finished/);
    killTree(first.pid!);
    await Promise.race([firstExited, new Promise((_, reject) => setTimeout(() => reject(new Error('the controller did not stop')), 15_000))]);
    assert.notStrictEqual(firstExit, 0);

    const started = events().find(e => e.kind === 'campaign.started');
    assert.ok(started && /rehearsal/i.test(started.note ?? ''), 'the run log marks the rehearsal');
    const caseDir = path.join(runDir, 'cases', 'T06-s1');
    const repairBefore = JSON.parse(fs.readFileSync(path.join(caseDir, 'repair-a1.json'), 'utf8'));
    assert.ok(!fs.existsSync(path.join(caseDir, 'verification-a1.json')), 'the kill landed during verification');
    const killedAtSeq = events().at(-1).seq;

    const resumed = spawn(process.execPath, ['--import', 'tsx', cli, 'resume', '--run', runId], { cwd: repoRoot, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    resumed.stdout.on('data', d => { out += d; });
    resumed.stderr.on('data', d => { out += d; });
    const code = await new Promise(resolve => resumed.once('exit', resolve));
    assert.strictEqual(code, 0, out.slice(-2000));
    assert.match(out, /batch b01 succeeded case T06-s1 verdict AWAITING_ANALYSIS/);
    assert.match(out, /owner reclaimed: previous controller pid \d+ had stopped/);
    assert.match(out, /b01 resumed: next verify/);
    assert.ok(!/b01 (investigate|experiment|plan_repair|repair) started/.test(out), 'the resume prints no finished step starting again');

    const after = events().filter(e => e.seq > killedAtSeq);
    assert.ok(after.some(e => e.kind === 'owner.reclaimed'), 'the dead controller lock was taken over');
    assert.ok(after.some(e => e.kind === 'batch.resumed'));
    const restarted = after.filter(e => e.kind === 'workflow.step.started').map(e => e.nodeId);
    for (const done of ['investigate', 'experiment', 'plan_repair', 'repair']) assert.ok(!restarted.includes(done), `${done} ran again`);
    assert.ok(restarted.includes('verify'));
    const repairAfter = JSON.parse(fs.readFileSync(path.join(caseDir, 'repair-a1.json'), 'utf8'));
    assert.strictEqual(repairAfter.candidateRevision, repairBefore.candidateRevision);
    assert.strictEqual(fs.readFileSync(path.join(caseDir, 'fake-calls.log'), 'utf8').trim().split('\n').length, 1, 'the scripted Tirion was asked once');
    assert.deepStrictEqual(fs.readdirSync(caseDir).filter(n => n.startsWith('receipt')), ['receipt.json']);
  } finally {
    const listed = execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: repoRoot, encoding: 'utf8' })
      .split(/\r?\n/).filter(l => l.startsWith('worktree ')).map(l => path.resolve(l.slice(9).trim()));
    for (const wt of listed) {
      if (isInside(wt, candidateRoot)) {
        try { execFileSync('git', ['worktree', 'remove', '--force', wt], { cwd: repoRoot, stdio: 'ignore' }); } catch { /* reported below */ }
      }
    }
    for (const dir of [testRoot, runDir, publicDir]) {
      if (path.basename(dir).includes(runId)) fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});
