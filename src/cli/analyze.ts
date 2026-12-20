import fs from 'node:fs';
import path from 'node:path';
import { assertCaseId, createCampaignContext } from '../workflows/campaign-tools.js';
import { byCodeUnit } from '../verify/manifest.js';
import { runAnalysis } from '../workflows/analysis.js';
import { verifiedAttempt } from '../workflows/recheck.js';
import { withOwner } from '../workflows/campaign-runner.js';
import { sonarConfigFromEnv } from '../verify/sonar.js';

const USAGE = 'usage: analyze --run ID [--case CASE] [--root DIR] [--wait-minutes N]';

// Runs the analysis stage for the verified candidates of a saved run: each is published as a draft
// pull request and decided again on its exact SonarQube Cloud result. Needs DQ_SONAR_PROJECT_KEY and
// DQ_PUBLISH_CANDIDATES=1; without them every case stays AWAITING_ANALYSIS.
async function main(argv: string[]): Promise<number> {
  let runId = '';
  let caseId: string | undefined;
  let root = process.cwd();
  let waitMinutes = 15;
  for (let i = 0; i < argv.length; i++) {
    const value = argv[i + 1];
    if (argv[i] === '--run' && value !== undefined) runId = argv[++i];
    else if (argv[i] === '--case' && value !== undefined) caseId = argv[++i];
    else if (argv[i] === '--root' && value !== undefined) root = path.resolve(argv[++i]);
    else if (argv[i] === '--wait-minutes' && value !== undefined) waitMinutes = Number(argv[++i]);
    else {
      console.error(USAGE);
      return 2;
    }
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(runId) || !Number.isFinite(waitMinutes) || waitMinutes < 0 || waitMinutes > 120) {
    console.error(USAGE);
    return 2;
  }
  if (caseId) assertCaseId(caseId);
  if (!fs.existsSync(path.join(root, '.private', 'runs', runId, 'manifest.json'))) {
    console.error(`No run ${runId} in ${root}`);
    return 1;
  }
  if (!sonarConfigFromEnv()) console.log('DQ_SONAR_PROJECT_KEY is not set: cases will stay AWAITING_ANALYSIS.');

  const ctx = createCampaignContext(root, runId);
  const casesDir = path.join(ctx.runDir, 'cases');
  const ids = caseId ? [caseId] : fs.readdirSync(casesDir).filter(n => /^T0[2-7]-s[1-9][0-9]*$/.test(n)).sort(byCodeUnit);
  return withOwner(ctx, async () => {
    let analysed = 0;
    for (const id of ids) {
      const attempt = verifiedAttempt(path.join(casesDir, id));
      if (attempt === null) continue;
      const decision = await runAnalysis(ctx, { caseId: id, attempt }, { waitMs: waitMinutes * 60_000 });
      analysed++;
      const pr = decision.publish?.prUrl ? ` ${decision.publish.prUrl}` : '';
      console.log(`${id} attempt ${attempt}: ${decision.verdict} (analysis ${decision.analysis?.status ?? 'missing'})${pr}`);
      if (decision.analysis?.note) console.log(`  ${decision.analysis.note}`);
    }
    if (analysed === 0) console.log(`No verified candidate to analyse in ${runId}.`);
    return 0;
  });
}

main(process.argv.slice(2)).then(
  code => { process.exitCode = code; },
  (err: Error) => { console.error(`error: ${err.message}`); process.exitCode = 1; }
);
