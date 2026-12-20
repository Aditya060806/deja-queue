import fs from 'node:fs';
import path from 'node:path';
import { createCampaignContext, INVESTIGABLE_SCENARIOS, writeJsonAtomic, readSavedJson } from '../workflows/campaign-tools.js';
import { appendEvent, withOwner, runBatch, nextBatchId, unfinishedBatch, BatchResult, CampaignRunDeps } from '../workflows/campaign-runner.js';
import { campaignInput } from '../workflows/campaign.js';
import { ScenarioId } from '../experiments/scenarios.js';
import { candidateRootProblem } from '../repair/candidate.js';
import { readShiftPlan, runShift } from '../workflows/shift.js';
import { git } from '../repair/git.js';
import { lastSeq, followEvents, rehearsalEnv } from './progress.js';

const USAGE = 'usage: investigate --run ID [--seed N] [--scenarios T03,T04] [--rehearsal] | resume --run ID';
const repoRoot = process.cwd();

class UsageError extends Error {}
class StopError extends Error {}

interface Options { command: 'investigate' | 'resume'; runId: string; seed: number; scenarios: ScenarioId[]; rehearsal: boolean }

function parseArgs(argv: string[]): Options {
  const [command, ...args] = argv;
  if (command !== 'investigate' && command !== 'resume') throw new UsageError(USAGE);
  let runId = '';
  let seed = 1;
  let scenarios: ScenarioId[] = [...INVESTIGABLE_SCENARIOS];
  let rehearsal = false;
  for (let i = 0; i < args.length; i++) {
    const value = args[i + 1];
    if (args[i] === '--run' && value !== undefined) runId = args[++i];
    else if (args[i] === '--seed' && value !== undefined && command === 'investigate') seed = Number(args[++i]);
    else if (args[i] === '--scenarios' && value !== undefined && command === 'investigate') scenarios = args[++i].split(',').map(s => s.trim()) as ScenarioId[];
    else if (args[i] === '--rehearsal' && command === 'investigate') rehearsal = true;
    else throw new UsageError(USAGE);
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(runId)) throw new UsageError(USAGE);
  if (!Number.isSafeInteger(seed) || seed <= 0) throw new UsageError(USAGE);
  if (scenarios.length === 0 || scenarios.some(s => !INVESTIGABLE_SCENARIOS.includes(s))) throw new UsageError(USAGE);
  return { command, runId, seed, scenarios, rehearsal };
}

// A rehearsal of the pull-the-plug test for a reviewer without a model key or Tirion: scripted
// agents and a scripted Tirion from tests/fixtures drive the real workflow, checkpoints, experiment
// and verification. A run remembers its mode in rehearsal.json, so resume continues it the same way.
const REHEARSAL_BANNER = 'Rehearsal: scripted agents and a scripted Tirion from tests/fixtures. No model is called and the repair is canned; the workflow, checkpoints, experiment and verification are real.';

async function rehearsalDeps(scenario: string): Promise<CampaignRunDeps> {
  const { scriptedCrew } = await import('../../tests/fixtures/scripted-crew.js');
  const crew = scriptedCrew(scenario);
  return {
    provider: crew.provider,
    model: crew.provider.id,
    tirionCommand: process.execPath,
    tirionArgsPrefix: [path.resolve(repoRoot, 'tests', 'fixtures', 'fake-tirion.mjs'), '--fake-mode', 'fix']
  };
}

async function main(): Promise<number> {
  const options = parseArgs(process.argv.slice(2));
  const runDir = path.join(repoRoot, '.private', 'runs', options.runId);
  const manifestPath = path.join(runDir, 'manifest.json');
  const rehearsalPath = path.join(runDir, 'rehearsal.json');
  const existed = fs.existsSync(manifestPath);
  const saved: { scenario: ScenarioId } | null = existed && fs.existsSync(rehearsalPath) ? readSavedJson(rehearsalPath) : null;

  if (options.command === 'resume' && !existed) throw new StopError(`No run ${options.runId}`);
  if (options.command === 'investigate' && existed && options.rehearsal !== (saved !== null)) {
    throw new StopError(saved ? `Run ${options.runId} is a rehearsal; add --rehearsal` : `Run ${options.runId} is a live run; leave out --rehearsal`);
  }
  const rehearsal = options.command === 'resume' ? saved !== null : options.rehearsal;
  const scenario: ScenarioId = saved?.scenario ?? options.scenarios[0];
  if (rehearsal) {
    console.log(REHEARSAL_BANNER);
    const kept = rehearsalEnv(process.env);
    for (const key of Object.keys(process.env)) if (!(key in kept)) delete process.env[key];
  }

  // The scripted Tirion reads no paths, so only a live run needs an ASCII candidate folder.
  const rootProblem = rehearsal ? null : candidateRootProblem(repoRoot);
  if (rootProblem) throw new StopError(rootProblem);
  if (options.command === 'investigate' && !existed) {
    const dirty = git(['status', '--porcelain', '--untracked-files=no'], { cwd: repoRoot, encoding: 'utf8' });
    if (dirty.trim() !== '') throw new StopError('Commit or stash tracked changes before starting a run');
  }

  const ctx = createCampaignContext(repoRoot, options.runId);
  const deps: CampaignRunDeps = rehearsal ? await rehearsalDeps(scenario) : {};
  const fromSeq = lastSeq(path.join(ctx.runDir, 'events.jsonl'));
  const result: BatchResult | null = await withOwner(ctx, async (): Promise<BatchResult | null> => {
    const stopFollow = followEvents(path.join(ctx.runDir, 'events.jsonl'), line => console.log(line), { fromSeq });
    try {
      if (options.command === 'resume') {
        appendEvent(ctx, { kind: 'campaign.resumed' });
        const plan = readShiftPlan(ctx);
        if (plan?.status === 'running') {
          // A shift owns its batches: continuing it resumes the interrupted batch first.
          const finished = await runShift(ctx, deps);
          console.log(`run ${options.runId} shift ${finished.status} slots ${finished.slots.length} ends ${finished.endsAt}`);
          return null;
        }
        const open = unfinishedBatch(ctx);
        if (!open) throw new StopError(`Nothing to resume for ${options.runId}`);
        // Awaited, so the finally below stops the printer after the batch, not as it starts.
        return await runBatch(ctx, { batchId: open, deps });
      }
      if (rehearsal && !saved) writeJsonAtomic(rehearsalPath, { scenario, fakeMode: 'fix', createdAt: new Date().toISOString() });
      if (!rehearsal && !existed && fs.existsSync(rehearsalPath)) fs.unlinkSync(rehearsalPath);
      appendEvent(ctx, { kind: existed ? 'campaign.continued' : 'campaign.started', note: `${rehearsal ? 'rehearsal with scripted agents and Tirion; ' : ''}base ${ctx.baseRevision}` });
      const open = unfinishedBatch(ctx);
      if (open) throw new StopError(`Batch ${open} is unfinished; run resume first`);
      const scenarios = rehearsal ? [scenario] : options.scenarios;
      return await runBatch(ctx, { batchId: nextBatchId(ctx), input: campaignInput(ctx, { seed: options.seed, scenarios }), deps });
    } finally {
      stopFollow();
    }
  });

  if (!result) return 0;
  console.log(`run ${options.runId} batch ${result.batchId} ${result.status} case ${result.caseId} verdict ${result.verdict}`);
  return result.status === 'succeeded' ? 0 : 1;
}
main().then(
  code => { process.exitCode = code; },
  (err: Error) => {
    console.error(err instanceof UsageError || err instanceof StopError ? err.message : `error: ${err.message}`);
    process.exitCode = err instanceof UsageError ? 2 : 1;
  }
);
