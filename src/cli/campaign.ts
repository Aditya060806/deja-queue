import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createCampaignContext, INVESTIGABLE_SCENARIOS } from '../workflows/campaign-tools.js';
import { appendEvent, withOwner, runBatch, nextBatchId, unfinishedBatch, BatchResult } from '../workflows/campaign-runner.js';
import { campaignInput } from '../workflows/campaign.js';
import { ScenarioId } from '../experiments/scenarios.js';
import { candidateRootProblem } from '../repair/candidate.js';
import { readShiftPlan, runShift } from '../workflows/shift.js';

const USAGE = 'usage: investigate --run ID [--seed N] [--scenarios T03,T04] | resume --run ID';
const repoRoot = process.cwd();

class UsageError extends Error {}
class StopError extends Error {}

interface Options { command: 'investigate' | 'resume'; runId: string; seed: number; scenarios: ScenarioId[] }

function parseArgs(argv: string[]): Options {
  const [command, ...args] = argv;
  if (command !== 'investigate' && command !== 'resume') throw new UsageError(USAGE);
  let runId = '';
  let seed = 1;
  let scenarios: ScenarioId[] = [...INVESTIGABLE_SCENARIOS];
  for (let i = 0; i < args.length; i++) {
    const value = args[i + 1];
    if (args[i] === '--run' && value !== undefined) runId = args[++i];
    else if (args[i] === '--seed' && value !== undefined && command === 'investigate') seed = Number(args[++i]);
    else if (args[i] === '--scenarios' && value !== undefined && command === 'investigate') scenarios = args[++i].split(',').map(s => s.trim()) as ScenarioId[];
    else throw new UsageError(USAGE);
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(runId)) throw new UsageError(USAGE);
  if (!Number.isSafeInteger(seed) || seed <= 0) throw new UsageError(USAGE);
  if (scenarios.length === 0 || scenarios.some(s => !INVESTIGABLE_SCENARIOS.includes(s))) throw new UsageError(USAGE);
  return { command, runId, seed, scenarios };
}

async function main(): Promise<number> {
  const options = parseArgs(process.argv.slice(2));
  const manifestPath = path.join(repoRoot, '.private', 'runs', options.runId, 'manifest.json');
  const existed = fs.existsSync(manifestPath);

  if (options.command === 'resume' && !existed) throw new StopError(`No run ${options.runId}`);
  const rootProblem = candidateRootProblem(repoRoot);
  if (rootProblem) throw new StopError(rootProblem);
  if (options.command === 'investigate' && !existed) {
    const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: repoRoot, encoding: 'utf8' });
    if (dirty.trim() !== '') throw new StopError('Commit or stash tracked changes before starting a run');
  }

  const ctx = createCampaignContext(repoRoot, options.runId);
  const result: BatchResult | null = await withOwner(ctx, async (): Promise<BatchResult | null> => {
    if (options.command === 'resume') {
      appendEvent(ctx, { kind: 'campaign.resumed' });
      const plan = readShiftPlan(ctx);
      if (plan?.status === 'running') {
        // A shift owns its batches: continuing it resumes the interrupted batch first.
        const finished = await runShift(ctx);
        console.log(`run ${options.runId} shift ${finished.status} slots ${finished.slots.length} ends ${finished.endsAt}`);
        return null;
      }
      const open = unfinishedBatch(ctx);
      if (!open) throw new StopError(`Nothing to resume for ${options.runId}`);
      return runBatch(ctx, { batchId: open });
    }
    appendEvent(ctx, { kind: existed ? 'campaign.continued' : 'campaign.started', note: `base ${ctx.baseRevision}` });
    const open = unfinishedBatch(ctx);
    if (open) throw new StopError(`Batch ${open} is unfinished; run resume first`);
    return runBatch(ctx, { batchId: nextBatchId(ctx), input: campaignInput(ctx, { seed: options.seed, scenarios: options.scenarios }) });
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
