import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { spawnSync } from 'node:child_process';
import { candidateRootProblem } from '../repair/candidate.js';
import { gitExecutable } from '../repair/git.js';
import { tirionExecutable } from '../repair/tirion-worker.js';
import { agentModel } from '../workflows/agents.js';
import { sonarConfigFromEnv } from '../verify/sonar.js';
import { checkModelKey } from './model-key-check.js';
import { buildScenario, runScenario } from '../experiments/scenarios.js';

export type Runner = (cmd: string, args: string[], cwd?: string) => { status: number | null; stdout: string };
export interface Check { id: string; ok: boolean; required: boolean; detail: string; fix?: string }
export interface PreflightDeps {
  run?: Runner;
  env?: NodeJS.ProcessEnv;
  tirionPath?: string;
  skipBaseline?: boolean;
  fetchImpl?: typeof fetch;
  skipKeyCheck?: boolean;
}

// Commands run without a shell, so paths with spaces stay one argument and nothing is interpreted.
// git runs from the absolute path src/repair/git.ts resolves; when none is found, the git check
// fails with its fix instead of the preflight crashing.
const defaultRun: Runner = (cmd, args, cwd) => {
  let file = cmd;
  if (cmd === 'git') {
    try {
      file = gitExecutable();
    } catch {
      return { status: null, stdout: '' };
    }
  }
  const res = spawnSync(file, args, { cwd, encoding: 'utf8', timeout: 60_000, windowsHide: true });
  return { status: res.error ? null : res.status, stdout: res.stdout ?? '' };
};

function check(id: string, ok: boolean, required: boolean, detail: string, fix: string): Check {
  return ok ? { id, ok, required, detail } : { id, ok, required, detail, fix };
}

// Everything a campaign needs, checked before any experiment or model call. Values of environment
// variables and command output are never printed beyond what each check names.
export async function runPreflight(repoRoot: string, deps: PreflightDeps = {}): Promise<Check[]> {
  const run = deps.run ?? defaultRun;
  const env = deps.env ?? process.env;
  const checks: Check[] = [];

  const [major, minor] = process.versions.node.split('.').map(Number);
  let sqlite = true;
  try {
    await import('node:sqlite');
  } catch {
    sqlite = false;
  }
  checks.push(check('node', (major > 22 || (major === 22 && minor >= 18)) && sqlite, true, `Node.js ${process.versions.node}${sqlite ? '' : ' without node:sqlite'}`, 'Install Node.js 24.'));

  const gitVersion = run('git', ['--version'], repoRoot);
  checks.push(check('git', gitVersion.status === 0, true, gitVersion.status === 0 ? gitVersion.stdout.trim() : 'git did not run', 'Install git, or set DQ_GIT_PATH to the absolute path of git.'));

  const dirty = run('git', ['status', '--porcelain', '--untracked-files=no'], repoRoot);
  const clean = dirty.status === 0 && dirty.stdout.trim() === '';
  checks.push(check('clean-tree', clean, true, clean ? 'no tracked changes' : 'tracked files have uncommitted changes', 'Commit or stash tracked changes; a run pins the current HEAD.'));

  const sample = run('git', ['diff', '--quiet', 'HEAD', '--', 'src/worker/child-worker.ts'], repoRoot);
  checks.push(check('faulty-sample', sample.status === 0, true, sample.status === 0 ? 'src/worker/child-worker.ts matches HEAD' : 'the labelled faulty sample was changed', 'Restore src/worker/child-worker.ts; repairs happen only in candidate checkouts.'));

  const rootProblem = candidateRootProblem(repoRoot);
  checks.push(check('candidate-root', rootProblem === null, true, rootProblem === null ? 'candidate folder path is ASCII' : 'candidate folder path has non-ASCII characters', rootProblem ?? ''));

  const tirion = deps.tirionPath ?? tirionExecutable();
  const tirionVersion = fs.existsSync(tirion) ? run(tirion, ['--version'], repoRoot) : { status: null, stdout: '' };
  const tirionOk = tirionVersion.status === 0;
  checks.push(check('tirion', tirionOk, true, tirionOk ? tirionVersion.stdout.trim().split(/\r?\n/)[0] : 'Tirion was not found', 'Install Tirion or set DQ_TIRION_PATH.'));

  const profile = env.DQ_TIRION_PROFILE ?? 'google-2';
  const auth = tirionOk ? run(tirion, ['auth', 'status'], repoRoot) : { status: null, stdout: '' };
  const authOk = auth.stdout.split(/\r?\n/).some(line => line.trim().startsWith(`${profile} `) && /\bok\b/.test(line));
  checks.push(check('tirion-auth', authOk, true, `${profile} ${authOk ? 'ok' : 'not configured'}`, `Run tirion auth set ${profile}.`));

  const provider = agentModel(env.DQ_AGENT_MODEL).split(':')[0];
  const keyName = ['GEMINI_API_KEY', 'GOOGLE_API_KEY'].find(name => Boolean(env[name]));
  const keyOk = provider !== 'google' || keyName !== undefined;
  checks.push(check('agent-key', keyOk, true, provider === 'google' ? (keyName ? `${keyName} is set` : 'no Gemini key variable is set') : `agents use ${provider}`, 'Set GEMINI_API_KEY for the Omega agents.'));

  if (provider === 'google' && !deps.skipKeyCheck && keyOk) {
    const keyCheck = await checkModelKey({ env, model: agentModel(env.DQ_AGENT_MODEL), fetchImpl: deps.fetchImpl });
    checks.push(check('agent-key-works', keyCheck.ok, true, keyCheck.detail, keyCheck.fix ?? ''));
  }

  if (!deps.skipBaseline) {
    let baselineOk = false;
    let detail = 'T01 did not run';
    try {
      const obs = await runScenario(buildScenario('T01', 1), { dbPath: path.join(repoRoot, '.private', 'preflight', `t01-${Date.now()}.db`) });
      baselineOk = obs.verdict === 'PASS' && obs.invoices.length === 1;
      detail = `T01 ${obs.verdict} with ${obs.invoices.length} invoice(s)`;
    } catch (err) {
      detail = `T01 failed to run: ${(err as Error).message}`;
    }
    checks.push(check('baseline', baselineOk, true, detail, 'The normal path is broken; fix the environment before any experiment.'));
  }

  let sonar: ReturnType<typeof sonarConfigFromEnv> = null;
  try {
    sonar = sonarConfigFromEnv(env);
  } catch {
    sonar = null;
  }
  checks.push(check('sonarqube', sonar !== null, false, sonar ? `project ${sonar.projectKey}` : 'not configured: candidates will stay AWAITING_ANALYSIS', 'Set DQ_SONAR_PROJECT_KEY to the SonarQube Cloud project key.'));

  if (env.DQ_PUBLISH_CANDIDATES === '1') {
    const gh = run('gh', ['auth', 'status'], repoRoot);
    checks.push(check('publishing', gh.status === 0, false, gh.status === 0 ? 'gh is signed in' : 'gh is not signed in', 'Run gh auth login, or unset DQ_PUBLISH_CANDIDATES.'));
  }
  return checks;
}

export function printChecks(checks: Check[]): boolean {
  for (const c of checks) {
    console.log(`${c.ok ? 'PASS' : c.required ? 'FAIL' : 'WARN'} ${c.id}: ${c.detail}`);
    if (!c.ok && c.fix) console.log(`  fix: ${c.fix}`);
  }
  return checks.every(c => c.ok || !c.required);
}

if (process.argv[1] && path.resolve(process.argv[1]) === url.fileURLToPath(import.meta.url)) {
  runPreflight(process.cwd()).then(
    checks => { process.exitCode = printChecks(checks) ? 0 : 1; },
    err => { console.error(`error: ${(err as Error).message}`); process.exitCode = 1; }
  );
}
