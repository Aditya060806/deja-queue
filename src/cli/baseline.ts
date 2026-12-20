import fs from 'node:fs';
import path from 'node:path';
import { buildScenario, runScenario, evaluateScenario, ScenarioId } from '../experiments/scenarios.js';

async function main() {
  const args = process.argv.slice(2);
  let seed = 1;
  let workerPath: string | undefined;
  let outPath: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--seed' && i + 1 < args.length) {
      seed = Number.parseInt(args[++i], 10);
    } else if (arg === '--worker' && i + 1 < args.length) {
      workerPath = args[++i];
    } else if (arg === '--out' && i + 1 < args.length) {
      outPath = args[++i];
    }
  }

  const scenarioIds: ScenarioId[] = ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07'];
  const observations = [];
  let passCount = 0;
  let failCount = 0;
  let inconclusiveCount = 0;

  for (const id of scenarioIds) {
    const def = buildScenario(id, seed);
    const dbPath = `.private/baseline/${id.toLowerCase()}-${seed}.db`;
    const obs = await runScenario(def, { workerPath, dbPath });
    observations.push(obs);

    if (obs.verdict === 'PASS') passCount++;
    else if (obs.verdict === 'FAIL') failCount++;
    else if (obs.verdict === 'INCONCLUSIVE') inconclusiveCount++;

    const reasonStr = obs.reasons.length > 0 ? ` (${obs.reasons.join('; ')})` : '';
    console.log(`${obs.id} - ${def.title}: ${obs.verdict} (invoices: ${obs.invoices.length})${reasonStr}`);
  }

  console.log(`PASS ${passCount} FAIL ${failCount} INCONCLUSIVE ${inconclusiveCount}`);

  if (outPath) {
    const outDir = path.dirname(outPath);
    if (outDir && outDir !== '.' && !fs.existsSync(outDir)) {
      fs.mkdirSync(outDir, { recursive: true });
    }
    fs.writeFileSync(outPath, JSON.stringify(observations, null, 2), 'utf-8');
  }

  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(0);
});
