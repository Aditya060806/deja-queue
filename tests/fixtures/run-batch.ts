// Test fixture: runs one campaign batch with a scripted crew and the fake Tirion, so a test can kill
// this process in the middle of a stage and resume the batch elsewhere. Never calls a model.
//   node --import tsx tests/fixtures/run-batch.ts <runId> <batchId> <scenario> <fakeMode> <publicDir>
import path from 'node:path';
import { createCampaignContext } from '../../src/workflows/campaign-tools.js';
import { campaignInput } from '../../src/workflows/campaign.js';
import { runBatch } from '../../src/workflows/campaign-runner.js';
import { scriptedCrew } from './scripted-crew.js';

const [runId, batchId, scenario, fakeMode, publicDir] = process.argv.slice(2);
const repoRoot = process.cwd();
const ctx = { ...createCampaignContext(repoRoot, runId), publicDir: path.resolve(publicDir) };
const crew = scriptedCrew(scenario);
await runBatch(ctx, {
  batchId,
  input: campaignInput(ctx, { seed: 1, scenarios: [scenario as never] }),
  deps: {
    provider: crew.provider,
    model: crew.provider.id,
    tirionCommand: process.execPath,
    tirionArgsPrefix: [path.resolve(repoRoot, 'tests', 'fixtures', 'fake-tirion.mjs'), '--fake-mode', fakeMode]
  }
});
