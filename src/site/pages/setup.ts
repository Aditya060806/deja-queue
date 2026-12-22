import { esc } from '../html.js';

interface SetupStage {
  label: string;
  heading: string;
  description: string;
  command: string;
  choices?: Array<{ label: string; command: string }>;
  hint?: string;
}

const stages: SetupStage[] = [
  {
    label: 'Prerequisites',
    heading: 'Check your tools',
    description: 'Install Node.js 24, Git and Tirion. The experiment lab and offline tests need only Node.js, npm and Git. Tirion is required for the live agent workflow.',
    command: 'node --version\nnpm --version\ngit --version\ntirion --version',
    hint: 'Node.js 24 is required for the SQLite receiver. Tirion installation instructions are linked in the documentation.'
  },
  {
    label: 'Installation',
    heading: 'Get the project',
    description: 'Clone the public repository into a folder with an ASCII path, then install its locked dependencies.',
    command: 'git clone https://github.com/Aditya060806/deja-queue\ncd deja-queue\nnpm ci'
  },
  {
    label: 'Offline experiment',
    heading: 'See the failure and the fix',
    description: 'Run the same harness that powers our public experiment lab. The original worker creates two invoices after the retry. The verified repair creates one.',
    command: 'npm run lab -- --action repair --scenario T03',
    hint: 'This step runs without an account or model key. The local lab also supports all seven scenarios.'
  },
  {
    label: 'Live credentials',
    heading: 'Connect the coding agents',
    description: 'For the live workflow, create a free Gemini API key in Google AI Studio. Configure your Tirion Google provider profile and set the same credential for the Omega agents in your own terminal.',
    command: "tirion auth set google-2\n$env:GEMINI_API_KEY = '<your Gemini API key>'\n$env:DQ_CANDIDATE_ROOT = '<ASCII-only absolute folder>'\nnpm run preflight",
    choices: [{ label: 'PowerShell', command: "tirion auth set google-2\n$env:GEMINI_API_KEY = '<your Gemini API key>'\n$env:DQ_CANDIDATE_ROOT = '<ASCII-only absolute folder>'\nnpm run preflight" }, { label: 'macOS / Linux', command: "tirion auth set google-2\nexport GEMINI_API_KEY='<your Gemini API key>'\nexport DQ_CANDIDATE_ROOT='<ASCII-only absolute folder>'\nnpm run preflight" }],
    hint: 'Replace the placeholders locally. If your Tirion provider profile has a different name, configure that name with DQ_TIRION_PROFILE. The website never asks for your key.'
  },
  {
    label: 'Investigation',
    heading: 'Let the crew investigate',
    description: 'Start one investigation, or run a seven-hour unattended campaign. Omega coordinates the experiment, Tirion repairs an isolated worker and the verifier checks the effects.',
    command: 'npm run investigate -- --run my-run --scenarios T03',
    choices: [{ label: 'Single investigation', command: 'npm run investigate -- --run my-run --scenarios T03' }, { label: 'Seven-hour shift', command: 'npm run shift -- --run my-night --hours 7' }],
    hint: 'For draft PR publication and exact-revision quality gates, configure your own SonarQube project and GitHub CLI as described in the documentation.'
  },
  {
    label: 'Recovery and report',
    heading: 'Resume and review the evidence',
    description: 'If you interrupt a running batch during verification, resume with its original run ID. Completed work stays preserved. Generate a morning report when the run ends.',
    command: 'npm run resume -- --run my-run',
    choices: [{ label: 'Resume interrupted run', command: 'npm run resume -- --run my-run' }, { label: 'Generate morning report', command: 'npm run report -- --run my-run' }],
    hint: 'Replace my-run with the ID you used. Open the generated report.html in that run folder. A repair remains a draft until a person reviews it.'
  }
];

function panel(stage: SetupStage, index: number): string {
  const num = index + 1;
  const choices = stage.choices ? `<div class="setup-platform" role="group" aria-label="Choose a command">${stage.choices.map((choice, i) => `<button type="button" data-setup-choice="${esc(choice.command)}" aria-pressed="${i === 0}">${esc(choice.label)}</button>`).join('')}</div>` : '';
  return `<section class="setup-step" id="setup-step-${num}" aria-labelledby="setup-heading-${num}" data-setup-panel="${index}"${index === 0 ? '' : ' hidden'}>
    <h3 id="setup-heading-${num}" tabindex="-1">${esc(stage.heading)}</h3>
    <p>${esc(stage.description)}</p>
    ${choices}
    <div class="setup-terminal"><div class="terminal-label"><span>Terminal</span><button type="button" class="setup-copy" data-setup-copy>Copy command</button></div><pre><code data-setup-command>${esc(stage.command)}</code></pre></div>
    ${stage.hint ? `<p class="setup-hint">${esc(stage.hint)}</p>` : ''}
  </section>`;
}

export function setupSection(): string {
  return `<dialog class="setup-dialog" id="setup" aria-labelledby="setup-title">
    <div class="setup-screen">
    <header class="setup-topbar"><div class="setup-brand">Déjà Queue <span>Setup guide</span></div><button type="button" class="setup-close" data-close-setup>Close guide <span aria-hidden="true">×</span></button></header>
    <div class="setup-intro"><h2 id="setup-title">Set up your first investigation.</h2><p>Follow the guide at your own pace. You can explore the published evidence at any time.</p></div>
    <div class="setup-workspace" data-setup>
      <aside class="setup-sidebar" aria-label="Setup steps"><progress max="${stages.length}" value="1" data-setup-progress aria-label="Setup progress"></progress><p class="setup-progress-text" data-setup-progress-text>1 of ${stages.length} steps</p><ol class="setup-list">${stages.map((stage, i) => `<li><button type="button" data-setup-select="${i}"${i === 0 ? ' aria-current="step"' : ''}><span class="setup-index">${String(i + 1).padStart(2, '0')}</span><span>${esc(stage.label)}</span></button></li>`).join('')}</ol></aside>
      <div class="setup-content">${stages.map((stage, index) => panel(stage, index)).join('')}
        <div class="setup-controls"><button class="btn btn-ghost" type="button" data-setup-back disabled>Back</button><button class="btn btn-primary" type="button" data-setup-next>Continue</button><a href="docs/" class="setup-docs">Read full documentation</a><p class="visually-hidden" data-setup-announcement aria-live="polite"></p></div>
      </div>
    </div>
    <footer class="setup-footer"><a href="lab/">Try the no-key experiment lab</a><a href="dashboard/">Skip to dashboard</a></footer>
    </div>
  </dialog>
  <noscript><p class="setup-fallback">Open the <a href="docs/">setup documentation</a> for every command.</p></noscript>`;
}
