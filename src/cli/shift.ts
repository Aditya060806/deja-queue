import fs from 'node:fs';
import path from 'node:path';
import { createCampaignContext, INVESTIGABLE_SCENARIOS } from '../workflows/campaign-tools.js';
import { ScenarioId } from '../experiments/scenarios.js';
import { withOwner } from '../workflows/campaign-runner.js';
import { candidateRootProblem } from '../repair/candidate.js';
import { createShiftPlan, readShiftPlan, runShift } from '../workflows/shift.js';
import { git } from '../repair/git.js';
import { lastSeq, followEvents } from './progress.js';

const USAGE = 'usage: shift --run ID --hours H [--slot-minutes M] [--scenarios T03,T04]';
const repoRoot = process.cwd();

class UsageError extends Error {}
class StopError extends Error {}

function parseArgs(argv: string[]): { runId: string; hours: number; slotMinutes: number; scenarios?: ScenarioId[] } {
  let runId = '';
  let hours = Number.NaN;
  let slotMinutes = 20;
  let scenarios: ScenarioId[] | undefined;
  for (let i = 0; i < argv.length; i++) {
    const value = argv[i + 1];
    if (argv[i] === '--run' && value !== undefined) runId = argv[++i];
    else if (argv[i] === '--hours' && value !== undefined) hours = Number(argv[++i]);
    else if (argv[i] === '--slot-minutes' && value !== undefined) slotMinutes = Number(argv[++i]);
    else if (argv[i] === '--scenarios' && value !== undefined) scenarios = argv[++i].split(',').map(s => s.trim()) as ScenarioId[];
    else throw new UsageError(USAGE);
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(runId) || !Number.isFinite(hours) || !Number.isFinite(slotMinutes)) throw new UsageError(USAGE);
  if (scenarios && (scenarios.length === 0 || scenarios.some(s => !INVESTIGABLE_SCENARIOS.includes(s)))) throw new UsageError(USAGE);
  return { runId, hours, slotMinutes, scenarios };
}

async function main(): Promise<number> {
  const options = parseArgs(process.argv.slice(2));
  const rootProblem = candidateRootProblem(repoRoot);
  if (rootProblem) throw new StopError(rootProblem);
  const existed = fs.existsSync(path.join(repoRoot, '.private', 'runs', options.runId, 'manifest.json'));
  if (!existed) {
    const dirty = git(['status', '--porcelain', '--untracked-files=no'], { cwd: repoRoot, encoding: 'utf8' });
    if (dirty.trim() !== '') throw new StopError('Commit or stash tracked changes before starting a run');
  }

  const ctx = createCampaignContext(repoRoot, options.runId);
  const fromSeq = lastSeq(path.join(ctx.runDir, 'events.jsonl'));
  const plan = await withOwner(ctx, async () => {
    const stopFollow = followEvents(path.join(ctx.runDir, 'events.jsonl'), line => console.log(line), { fromSeq });
    try {
      const saved = readShiftPlan(ctx);
      if (saved?.status === 'finished') throw new StopError(`The shift of run ${options.runId} already finished`);
      if (!saved) createShiftPlan(ctx, { hours: options.hours, slotMinutes: options.slotMinutes, scenarios: options.scenarios });
      // Awaited, so the finally below stops the printer after the shift, not as it starts.
      return await runShift(ctx);
    } finally {
      stopFollow();
    }
  });
  const failed = plan.slots.filter(s => s.status === 'failed').length;
  console.log(`run ${options.runId} shift ${plan.status} slots ${plan.slots.length} (${failed} failed) ends ${plan.endsAt}`);
  return 0;
}

main().then(
  code => { process.exitCode = code; },
  (err: Error) => {
    console.error(err instanceof UsageError || err instanceof StopError ? err.message : `error: ${err.message}`);
    process.exitCode = err instanceof UsageError ? 2 : 1;
  }
);
