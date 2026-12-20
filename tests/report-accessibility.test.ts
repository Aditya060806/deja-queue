import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { renderReport } from '../src/report/render.js';
import { buildReportModel, ReportCase, ReportModel } from '../src/report/model.js';

// T15, supervisor-written: the morning report must open offline and stay usable by keyboard and at
// narrow width, with no leaked credentials. These are structural checks of the HTML the renderer
// writes, run on a page with every state and on every report saved under runs/. They do not replace
// a pass in a real browser with a keyboard at 360 px.

const RUNS = path.resolve('runs');

function textOf(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/&[a-z#0-9]+;/gi, 'x').trim();
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function count(text: string, re: RegExp): number {
  return (text.match(re) ?? []).length;
}

// Text from runs and models is escaped, so every "<" left in the page starts a real tag, and an
// attribute pattern inside "<[^>]*" can only match a real attribute.
function accessibilityProblems(html: string): string[] {
  const problems: string[] = [];
  const css = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
  const script = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n');
  const body = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace(/<style>[\s\S]*?<\/style>/g, '');

  // Offline: nothing is fetched, and the page script makes no request.
  if (/<link\b/.test(body)) problems.push('the page links an external resource');
  if (/<[^>]*\ssrc\s*=/.test(body)) problems.push('the page loads something by src');
  if (/@import|url\(/.test(css)) problems.push('the stylesheet loads a resource');
  if (/\bfetch\(|XMLHttpRequest|\bimport\(|WebSocket|EventSource|sendBeacon/.test(script)) problems.push('the page script makes a request');

  // Structure: a language and title, one h1, headings that never skip a level, one main landmark.
  if (!/<html lang="[a-z]{2}(-[A-Z]{2})?">/.test(html)) problems.push('no page language');
  if (!/<title>[^<]+<\/title>/.test(html)) problems.push('no page title');
  const levels = [...body.matchAll(/<h([1-6])\b/g)].map(m => Number(m[1]));
  if (levels.filter(l => l === 1).length !== 1) problems.push(`${levels.filter(l => l === 1).length} h1 headings`);
  if (levels[0] !== 1) problems.push('the first heading is not the h1');
  levels.forEach((l, i) => {
    if (i > 0 && l > levels[i - 1] + 1) problems.push(`an h${l} follows an h${levels[i - 1]}`);
  });
  if (count(body, /<main\b/g) !== 1) problems.push('not exactly one main landmark');

  // Narrow width and zoom: the viewport follows the device and allows zoom, there is a layout rule
  // for narrow screens, and every table scrolls inside its own box instead of widening the page.
  if (!/<meta name="viewport" content="width=device-width[^"]*">/.test(html)) problems.push('no responsive viewport');
  if (/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/.test(html)) problems.push('zoom is disabled');
  if (!/@media \(max-width:\s*\d+px\)/.test(css)) problems.push('no layout rule for narrow screens');
  const tables = count(body, /<table\b/g);
  const scrolling = count(body, /<div class="scroll"><table\b/g);
  if (tables !== scrolling) problems.push(`${tables - scrolling} table(s) can widen the page`);

  // Keyboard: native controls only, no positive tabindex, every details has a summary, and a visible
  // focus outline on every kind of focusable element, which no rule takes away.
  if (/<[^>]*\stabindex="[1-9]/.test(body)) problems.push('a positive tabindex changes the tab order');
  if (/<[^>]*\son[a-z]+=/.test(body)) problems.push('an inline event handler');
  if (/<[^>]*\srole="(button|link|checkbox|tab)"/.test(body)) problems.push('a scripted control instead of a native one');
  if (count(body, /<details\b/g) !== count(body, /<details\b[^>]*>\s*<summary\b/g)) problems.push('a details element without a summary');
  if (/outline:\s*(none|0)\b/.test(css)) problems.push('a rule hides the focus outline');
  const focusRule = css.match(/([^{}]*:focus-visible[^{}]*)\{([^}]*)\}/);
  if (!focusRule || !/outline:\s*[1-9]/.test(focusRule[2])) problems.push('no visible focus outline');
  const focusable: Array<[string, RegExp]> = [['a', /<a\s/], ['button', /<button\b/], ['select', /<select\b/], ['summary', /<summary\b/], ['code[tabindex]', /<code tabindex=/]];
  for (const [selector, used] of focusable) {
    if (used.test(body) && !(focusRule?.[1] ?? '').split(',').some(s => s.trim() === `${selector}:focus-visible`)) problems.push(`no focus outline for ${selector}`);
  }

  // Names: every link and button has text, every select has a label, ids are unique and every
  // reference to an id finds it.
  for (const m of body.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)) if (!textOf(m[1])) problems.push('a link without text');
  for (const m of body.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)) if (!textOf(m[1])) problems.push('a button without text');
  if (count(body, /<select\b/g) !== count(body, /<label\b[^>]*>(?:(?!<\/label>)[\s\S])*?<select\b/g)) problems.push('a select without a label');
  const ids = [...body.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  const duplicates = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  if (duplicates.length) problems.push(`duplicate ids: ${duplicates.join(', ')}`);
  const references = [
    ...[...body.matchAll(/aria-labelledby="([^"]+)"/g)].flatMap(m => m[1].split(/\s+/)),
    ...[...body.matchAll(/href="#([^"]+)"/g)].map(m => m[1]),
    ...[...body.matchAll(/data-copy="([^"]+)"/g)].map(m => m[1])
  ];
  for (const ref of references) if (!ids.includes(ref)) problems.push(`a reference to a missing id: ${ref}`);

  // Tables say what each header cell heads.
  if (count(body, /<th\b/g) !== count(body, /<th scope="(col|row)"/g)) problems.push('a table header without a scope');

  // Status is never shown by colour alone: every badge carries a word next to its symbol.
  if (count(body, /<span class="badge /g) !== count(body, /<span class="badge [a-z]+"><span aria-hidden="true">[^<]*<\/span> [^<\s][^<]*<\/span>/g)) problems.push('a badge without a word');

  // Text colours keep at least 4.5:1 contrast on every background the page uses.
  const vars = Object.fromEntries([...css.matchAll(/--([a-z]+):(#[0-9A-Fa-f]{6})/g)].map(m => [m[1], m[2]]));
  for (const fg of ['ink', 'ok', 'bad', 'wait']) {
    for (const bg of ['paper', 'soft', 'white']) {
      const background = bg === 'white' ? '#FFFFFF' : vars[bg];
      if (!vars[fg] || !background) {
        problems.push(`colour --${fg} or --${bg} is not defined`);
        continue;
      }
      const ratio = contrast(vars[fg], background);
      if (ratio < 4.5) problems.push(`--${fg} on --${bg} has contrast ${ratio.toFixed(2)}`);
    }
  }

  // No credentials or local paths.
  if (/AIza[0-9A-Za-z_-]{30,}|AQ\.[0-9A-Za-z_-]{40,}|gh[pousr]_[0-9A-Za-z]{30,}|github_pat_[0-9A-Za-z_]{30,}|sq[pua]_[0-9a-f]{30,}|PRIVATE KEY-----|Bearer [A-Za-z0-9._-]{20,}/.test(html)) problems.push('a credential-shaped string');
  if (/(?<![A-Za-z0-9])[A-Za-z]:(\\\\|\\|\/)[A-Za-z0-9._ -]|\/home\/[^/\s]+\/|\/Users\/[^/\s]+\/|AppData/.test(html)) problems.push('a local path');
  return problems;
}

function aCase(caseId: string, extra: Partial<ReportCase> = {}): ReportCase {
  return {
    caseId, scenario: caseId.slice(0, 3), title: `${caseId} title`, seed: 1, experimentStatus: 'BUG_CONFIRMED', verdict: 'AWAITING_ANALYSIS', reasons: [], nextAction: 'Wait for analysis.',
    attempts: 1, repairStatus: 'PROPOSED', tirionStatus: 'succeeded', tirionSessionId: 'sess_1', candidateRevision: 'c'.repeat(40), diffSha256: 'd'.repeat(64), originalRevision: 'a'.repeat(40),
    invoices: { original: 2, candidate: 1 }, controls: [{ id: 'T05', original: 'PASS', candidate: 'PASS' }, { id: 'T03', original: 'FAIL', candidate: 'PASS' }], analysis: { status: 'missing' },
    notes: { investigator: 'why', repairer: 'brief', verifier: 'summary' }, rechecks: [{ seed: 2, status: 'HELD', candidateFailures: 0, originalFailures: 5 }], evidence: ['case.json', 'receipt.json', 'candidate-a1.diff', 'candidate-a2.diff'],
    history: [{ attempt: 1, verdict: 'BLOCKED', reasons: ['control T02 failed'], repairStatus: 'PROPOSED', tirionSessionId: 'sess_0', candidateRevision: 'e'.repeat(40), diff: 'candidate-a1.diff' }, { attempt: 2, verdict: 'AWAITING_ANALYSIS', reasons: [], repairStatus: 'PROPOSED', tirionSessionId: 'sess_1', candidateRevision: 'c'.repeat(40), diff: 'candidate-a2.diff' }], pullRequest: { number: 7, url: 'https://github.com/o/r/pull/7' },
    ...extra
  };
}

// A page with every state the renderer knows: each verdict, a passed analysis with a link, a restart,
// a shift and a problem reading the run.
function everyState(): ReportModel {
  const cases = [
    aCase('T02-s1', { verdict: 'READY_FOR_REVIEW', analysis: { status: 'passed', url: 'https://sonarcloud.io/summary/new_code?id=p&pullRequest=7', analyzedRevision: 'c'.repeat(40) } }),
    aCase('T03-s1'),
    aCase('T04-s1', { verdict: 'BLOCKED', reasons: ['repair status REPAIR_FAILED'], nextAction: 'Read the Tirion transcript.', invoices: null, controls: null, attempts: 2 }),
    aCase('T05-s1', { verdict: 'NO_FAILURE_OBSERVED', experimentStatus: 'NO_FAILURE_OBSERVED', attempts: 0, invoices: null, controls: null, repairStatus: null }),
    aCase('T06-s1', { verdict: 'INCONCLUSIVE', experimentStatus: 'INCONCLUSIVE', attempts: 0, invoices: null, controls: null, repairStatus: null })
  ];
  const by = (v: string) => cases.filter(c => c.verdict === v).length;
  return {
    runId: 'every-state',
    generatedAt: '2026-12-20T00:30:00.000Z',
    shift: { createdAt: '2026-12-19T17:00:00.000Z', endsAt: '2026-12-20T00:00:00.000Z', hours: 7, slotMinutes: 20, status: 'finished', agentModel: 'google:m', tirionModel: 'm', revision: 'a'.repeat(40), slots: { total: 21, succeeded: 20, failed: 1, byKind: { investigate: 6, recheck: 15 } }, slotList: [{ index: 1, kind: 'investigate', batchId: 'b01', caseId: 'T03-s1', seed: null, status: 'succeeded', note: 'verdict AWAITING_ANALYSIS', startedAt: '2026-12-19T17:00:00.000Z', finishedAt: '2026-12-19T17:05:00.000Z' }, { index: 2, kind: 'recheck', batchId: 'b02', caseId: 'T03-s1', seed: 2, status: 'failed', note: 'boom', startedAt: '2026-12-19T17:20:00.000Z', finishedAt: null }] },
    timeline: { firstEventAt: '2026-12-19T17:00:00.000Z', lastEventAt: '2026-12-20T00:00:00.000Z', elapsedMinutes: 420, events: 3, workflowSteps: 1, waits: 1, waitMinutes: 10, resumes: 1, ownerReclaims: 1, failures: 1 },
    repeatedAfterRestart: [],
    repeatedCount: 0,
    trace: [
      { ts: '2026-12-19T17:00:00.000Z', seq: 1, pid: 1, kind: 'shift.started', batchId: null, caseId: null, status: null, note: 'ends later' },
      { ts: '2026-12-19T18:00:00.000Z', seq: 2, pid: 2, kind: 'owner.reclaimed', batchId: null, caseId: null, status: null, note: 'previous controller pid 1 had stopped' },
      { ts: '2026-12-19T18:00:01.000Z', seq: 3, pid: 2, kind: 'batch.resumed', batchId: 'b01', caseId: null, status: null, note: 'next verify' }
    ],
    cases,
    measures: { scenariosPlanned: 6, scenariosRun: 5, confirmedFailures: 3, repairsAttempted: 3, repairsVerified: 2, readyForReview: by('READY_FOR_REVIEW'), awaitingAnalysis: by('AWAITING_ANALYSIS'), blocked: by('BLOCKED'), inconclusive: by('INCONCLUSIVE'), noFailureObserved: by('NO_FAILURE_OBSERVED'), rechecks: 5, rechecksHeld: 5, rechecksRegressed: 0 },
    headline: 'Good morning. 5 of 6 scenarios ran. 3 produced a duplicate or a stuck job on the original worker. 2 of 3 Tirion repairs passed independent verification.',
    needsYou: cases.filter(c => c.verdict !== 'NO_FAILURE_OBSERVED').map(c => ({ caseId: c.caseId, title: c.title, verdict: c.verdict, nextAction: c.nextAction })),
    problems: ['cases/T07-s1/case.json could not be read']
  };
}

test('T15: a page with every state opens offline and works by keyboard and at narrow width', () => {
  assert.deepStrictEqual(accessibilityProblems(renderReport(everyState())), []);
});

test('T15: the checks notice what they are meant to notice', () => {
  const page = renderReport(everyState());
  const broken: Array<[string, string]> = [
    [page.replace('<html lang="en">', '<html>'), 'no page language'],
    [page.replace('</head>', '<link rel="stylesheet" href="https://cdn.example/x.css"></head>'), 'the page links an external resource'],
    [page.replace('<main>', '<main><img src="https://cdn.example/x.png" alt="">'), 'the page loads something by src'],
    [page.replace('<h2 id="h-needs">', '<h4 id="h-needs">').replace('Needs you</h2>', 'Needs you</h4>'), 'an h4 follows an h1'],
    [page.replace('<div class="scroll"><table', '<div><table'), '1 table(s) can widen the page'],
    [page.replace('outline:3px solid', 'outline:none;border:3px solid'), 'a rule hides the focus outline'],
    [page.replace('<nav aria-label="Report">', '<nav aria-label="Report"><a href="#nowhere">Lost</a>'), 'a reference to a missing id: nowhere'],
    [page.replace('--wait:#40526A', '--wait:#9AA4B0'), '--wait on --paper has contrast 2.'],
    [page.replace('<main>', '<main><button type="button" onclick="go()">Go</button>'), 'an inline event handler'],
    [page.replace('<main>', `<main><p>key AIza${'x'.repeat(35)}</p>`), 'a credential-shaped string'],
    [page.replace('<main>', `<main><p>key AQ.${'x'.repeat(50)}</p>`), 'a credential-shaped string'],
    [page.replace('<main>', '<main><p>D:\\work\\someone\\project</p>'), 'a local path']
  ];
  for (const [html, expected] of broken) {
    const problems = accessibilityProblems(html);
    assert.ok(problems.some(p => p.startsWith(expected)), `expected "${expected}" in ${JSON.stringify(problems)}`);
  }
});

const saved = fs.existsSync(RUNS) ? fs.readdirSync(RUNS).filter(name => fs.existsSync(path.join(RUNS, name, 'report.html'))).sort() : [];

test('T15: every report saved under runs/ passes the same checks', () => {
  assert.ok(saved.length > 0, 'at least one saved report');
  for (const run of saved) {
    assert.deepStrictEqual(accessibilityProblems(fs.readFileSync(path.join(RUNS, run, 'report.html'), 'utf8')), [], run);
  }
});

test('T15: the current renderer passes the checks on every saved run', () => {
  for (const run of saved) {
    const html = renderReport(buildReportModel(path.join(RUNS, run), '2026-12-20T00:30:00.000Z'));
    assert.deepStrictEqual(accessibilityProblems(html), [], run);
  }
});
