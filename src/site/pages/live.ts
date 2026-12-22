import { SiteData, SiteRun, SiteCase } from '../data.js';
import { page, esc, githubBlob, badge, formatUtc, formatDuration, formatInt, SONAR } from '../html.js';
import { cmd } from '../parts.js';

function eventTone(status: string | null | undefined): string {
  if (!status) return 'wait';
  const s = status.toUpperCase();
  if (['READY_FOR_REVIEW', 'PASS', 'HELD', 'SUCCEEDED'].includes(s)) return 'ok';
  if (['BLOCKED', 'FAIL', 'REGRESSED', 'FAILED'].includes(s)) return 'bad';
  if (s === 'NO_FAILURE_OBSERVED') return 'none';
  return 'wait';
}

export function liveRuns(data: SiteData): SiteRun[] {
  return data.runs
    .filter(r => ['shift', 'live', 'drill'].includes(r.kind) && r.model)
    .sort((a, b) => (b.model!.timeline.firstEventAt ?? '').localeCompare(a.model!.timeline.firstEventAt ?? ''));
}

function renderLatestRun(latest: SiteRun): string {
  const pids = [...new Set(latest.batches.flatMap(b => b.steps.flatMap(s => s.starts.map(x => x.pid))).filter(p => p !== null))];
  const events = latest.model?.trace.slice(-12).reverse() ?? [];

  return `<section class="section" id="latest">
      <h2>Latest run</h2>
      <p><code>${esc(latest.id)}</code>, ${esc(latest.kind)}</p>
      <dl class="facts">
        <dt>Window</dt><dd>${formatUtc(latest.model?.timeline.firstEventAt)} – ${formatUtc(latest.model?.timeline.lastEventAt)}</dd>
        <dt>Duration</dt><dd>${formatDuration(latest.model?.timeline.elapsedMinutes)}</dd>
        <dt>Events</dt><dd>${formatInt(latest.model?.timeline.events ?? 0)}</dd>
        <dt>Controller</dt><dd>${pids.join(', ') || 'None'}</dd>
        ${latest.kind === 'shift' ? `<dt>Slots</dt><dd>${latest.model?.shift?.slots.succeeded ?? 0} of ${latest.model?.shift?.slots.total ?? 0} succeeded</dd>` : ''}
      </dl>

      <div class="table-wrap"><table><thead><tr><th>Case</th><th>Verdict</th><th>Attempts</th><th>Tirion session</th><th>Pull request</th><th>SonarQube Cloud</th></tr></thead><tbody>
        ${latest.cases.map(c => {
          let analysis = '-';
          if (c.analysis.status === 'passed' && c.analysis.analyzedRevision) {
             analysis = `passed at <code>${esc(c.analysis.analyzedRevision.slice(0, 8))}</code>`;
          } else if (c.analysis.status && c.analysis.status !== 'missing') {
             analysis = esc(c.analysis.status);
          }
          return `<tr>
            <td><a href="../incidents/${esc(latest.id)}/${esc(c.caseId)}/">${esc(c.caseId)}</a></td>
            <td>${badge(c.verdict)}</td>
            <td>${c.attempts}</td>
            <td>${c.tirionSessionId ? `<code>${esc(c.tirionSessionId)}</code>` : '-'}</td>
            <td>${c.pullRequest ? `<a href="${esc(c.pullRequest.url)}">#${esc(c.pullRequest.number)}</a>` : '-'}</td>
            <td>${analysis}</td>
          </tr>`;
        }).join('')}
      </tbody></table></div>

      <p><a href="${githubBlob(`runs/${latest.id}/events.jsonl`)}">Events log</a>, <a href="../runs/${esc(latest.id)}/report.html">Morning report</a>, <a href="../runs/${esc(latest.id)}/">Run page</a></p>
      <ol class="timeline events">
        ${events.map(e => {
          const parts = [
            e.kind ? `<code>${esc(e.kind)}</code>` : '',
            e.batchId ? `batch ${esc(e.batchId)}` : '',
            e.caseId ? `case ${esc(e.caseId)}` : '',
            e.status ? `status: ${esc(e.status)}` : '',
            e.note ? `note: ${esc(e.note)}` : ''
          ].filter(Boolean).join(', ');
          return `<li class="${eventTone(e.status)}"><time datetime="${esc(e.ts)}">${formatUtc(e.ts, true)}</time> ${parts}</li>`;
        }).join('')}
      </ol>
    </section>`;
}

function renderRunsTable(runs: SiteRun[]): string {
  return `<section class="section" id="runs">
      <h2>Runs</h2>
      <div class="table-wrap"><table><thead><tr><th>Run</th><th>Kind</th><th>Start (UTC)</th><th>Duration</th><th>Cases</th><th>Verified repairs</th><th>Morning report</th></tr></thead>
      <tbody id="live-runs">
        ${runs.map(r => `<tr>
          <td><a href="../runs/${esc(r.id)}/">${esc(r.id)}</a></td>
          <td>${esc(r.kind)}</td>
          <td>${formatUtc(r.model?.timeline.firstEventAt)}</td>
          <td>${formatDuration(r.model?.timeline.elapsedMinutes)}</td>
          <td>${r.cases.length}</td>
          <td>${r.model?.measures.repairsVerified ?? 0}</td>
          <td>${r.hasReport ? `<a href="../runs/${esc(r.id)}/report.html">Report</a>` : '-'}</td>
        </tr>`).join('')}
      </tbody>
      </table></div>
    </section>`;
}

function renderRunIt(): string {
  return `<section class="section" id="run-it">
      <h2>How to run the crew</h2>
      <p>Set these in the shell, never in a file in the repository:</p>
      <dl>
        <dt>GEMINI_API_KEY</dt><dd>The Omega agents' Gemini key.</dd>
        <dt>DQ_CANDIDATE_ROOT</dt><dd>An ASCII folder outside the repository for Tirion's candidate checkouts.</dd>
        <dt>DQ_SONAR_PROJECT_KEY</dt><dd>The SonarQube Cloud project to read analyses from.</dd>
        <dt>DQ_PUBLISH_CANDIDATES=1</dt><dd>To push each verified candidate as a draft pull request.</dd>
      </dl>
      ${cmd('npm ci')}
      ${cmd('tirion auth set google-2')}
      ${cmd('npm run preflight')}
      ${cmd('npm run investigate -- --run my-run --scenarios T03')}
      ${cmd('npm run shift -- --run my-night --hours 7')}
      ${cmd('npm run resume -- --run my-night')}
      <p>After a stop or a pulled plug, this continues the same run at the step after its last checkpoint.</p>
      ${cmd('npm run report -- --run my-night')}
    </section>`;
}

export function renderLive(data: SiteData): string {
  const runs = liveRuns(data);
  const body = `
    <div class="page-head">
      <h1>Live workflow</h1>
      <p class="lede">The crew itself: three Omega agents on Gemini, Tirion writing each repair, the independent verifier and SonarQube Cloud. It runs on the operator's machine with the operator's keys, and this page shows what its runs published.</p>
      <p>Nothing on this site starts a live run, because that would spend the operator's keys and model quota. The <a href="../lab/">experiment lab</a> runs the same harness for anyone, now.</p>
    </div>
    ${runs[0] ? renderLatestRun(runs[0]) : ''}
    ${renderRunsTable(runs)}
    ${renderRunIt()}
    <section class="section" id="evidence">
      <h2>Evidence</h2>
      <ul>
        <li><a href="${SONAR}">SonarQube Cloud project</a></li>
        <li><a href="${githubBlob('runs/tirion-sessions/NOTE.md')}">Tirion's own session records</a></li>
        <li><a href="../recovery/">Recovery drills</a></li>
        <li><a href="${githubBlob('runs/night-20261219/events.jsonl')}">The qualifying seven-hour log</a></li>
      </ul>
    </section>
  `;

  return page({ title: 'Live workflow', description: "The live crew's published runs, and how to run it.", depth: 1, section: 'live', body, data });
}

