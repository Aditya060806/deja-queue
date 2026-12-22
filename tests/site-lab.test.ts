import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { buildSiteData, SiteData } from '../src/site/data.js';
import { esc } from '../src/site/html.js';
import { loadCatalog, LabCatalog } from '../src/lab/catalog.js';
import { publicScenarios } from '../src/lab/http.js';
import { renderLab } from '../src/site/pages/lab.js';

// Supervisor-written acceptance tests for the experiment lab page. The page is static HTML that
// works without its script: every control is a labelled form element, the default choices are the
// ones a judge needs (T03, seed 1, the newest verified T03 repair), and the selected candidate's
// provenance is on the page before anything runs. Running is done by assets/lab.js through the API.

const AT = '2026-12-22T00:00:00.000Z';
let cached: { data: SiteData; catalog: LabCatalog; html: string } | null = null;
function page() {
  if (!cached) {
    const data = buildSiteData(process.cwd(), { generatedAt: AT, revision: 'a'.repeat(40) });
    const catalog = loadCatalog(process.cwd());
    cached = { data, catalog, html: renderLab(data, catalog) };
  }
  return cached;
}
const attrs = (tag: string) => Object.fromEntries([...tag.matchAll(/([a-z-]+)(?:="([^"]*)")?/g)].slice(1).map(m => [m[1], m[2] ?? '']));

test('the lab is a section of the site with its own heading, and says what it runs and what it does not', () => {
  const { html } = page();
  assert.match(html, /<title>Experiment lab · Déjà Queue<\/title>/);
  assert.deepStrictEqual([...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map(m => m[1].trim()), ['Experiment lab']);
  assert.match(html, /aria-current="page">Lab</);
  assert.match(html, /href="\.\.\/assets\/site\.css"/, 'the lab lives one folder deep');
  assert.match(html, /<script type="module" src="\.\.\/assets\/lab\.js"><\/script>/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>|<style|\sstyle=|\son[a-z]+=/i, 'no inline code');
  assert.match(html, /child process/i, 'it says how each delivery runs');
  assert.match(html, /no (account|key)/i);
  assert.ok(html.includes('href="../live/"'), 'it links the live workflow');
  assert.match(html, /<noscript>[\s\S]*npm run lab[\s\S]*<\/noscript>/, 'without a script it gives the local command');
});

test('every scenario is a labelled choice, and T03 is chosen', () => {
  const { html } = page();
  const radios = [...html.matchAll(/<input[^>]*type="radio"[^>]*>/g)].map(m => attrs(m[0]));
  assert.deepStrictEqual(radios.map(r => r.value), ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07']);
  assert.ok(radios.every(r => r.name === 'scenario'));
  assert.deepStrictEqual(radios.filter(r => 'checked' in r).map(r => r.value), ['T03']);
  for (const s of publicScenarios().scenarios) {
    const r = radios.find(x => x.value === s.id)!;
    assert.ok(r.id, `${s.id} has an id`);
    const label = new RegExp(`<label[^>]*for="${r.id}"[^>]*>[\\s\\S]*?${esc(s.title)}[\\s\\S]*?</label>`);
    assert.match(html, label, `${s.id} is labelled with its title`);
  }
  assert.match(html, /<fieldset[^>]*>\s*<legend>Scenario<\/legend>/);
});

test('the seed is a bounded number, and the candidate list holds every reviewed candidate', () => {
  const { html, catalog } = page();
  const seed = attrs(/<input[^>]*id="lab-seed"[^>]*>/.exec(html)?.[0] ?? '<input>');
  assert.deepStrictEqual({ type: seed.type, min: seed.min, max: seed.max, step: seed.step, value: seed.value }, { type: 'number', min: '1', max: '999', step: '1', value: '1' });
  assert.match(html, /<label[^>]*for="lab-seed"/);
  assert.match(html, /<label[^>]*for="lab-candidate"/);
  const select = /<select[^>]*id="lab-candidate"[^>]*>([\s\S]*?)<\/select>/.exec(html)?.[1] ?? '';
  const groups = [...select.matchAll(/<optgroup label="([^"]+)">([\s\S]*?)<\/optgroup>/g)];
  assert.deepStrictEqual(groups.map(g => g[1]), ['Verified by the crew', 'Rejected by the verifier']);
  const options = (g: RegExpMatchArray) => [...g[2].matchAll(/<option value="([^"]+)"( selected)?>([^<]+)<\/option>/g)];
  assert.deepStrictEqual(options(groups[0]).map(o => o[1]), catalog.candidates.filter(c => c.outcome === 'verified').map(c => c.id));
  assert.deepStrictEqual(options(groups[1]).map(o => o[1]), catalog.candidates.filter(c => c.outcome === 'rejected').map(c => c.id));
  const selected = [...groups.flatMap(options)].filter(o => o[2]);
  assert.deepStrictEqual(selected.map(o => o[1]), [catalog.defaultCandidate]);
  for (const o of groups.flatMap(options)) {
    const c = catalog.candidates.find(x => x.id === o[1])!;
    const name = `${c.scenario}, ${c.runId}, attempt ${c.attempt}${c.pullRequest ? `, PR #${c.pullRequest.number}` : ''}`;
    assert.strictEqual(o[3], esc(name), `${c.id} is named by scenario, run, attempt and pull request`);
  }
});

test('the actions are buttons for each kind of run, plus reset, run again, download and a copyable command', () => {
  const { html } = page();
  assert.match(html, /<form[^>]*class="lab"[^>]*data-lab[^>]*data-api="\.\.\/api\/lab\/"/);
  for (const [action, label] of [['experiment', 'Run experiment'], ['repair', 'Test repair'], ['verify', 'Run verification']]) {
    assert.match(html, new RegExp(`<button type="button"[^>]*data-lab-action="${action}"[^>]*>${label}</button>`), label);
  }
  assert.match(html, /<button type="button"[^>]*data-lab-again[^>]*disabled[^>]*>Run again<\/button>/);
  assert.match(html, /<button type="button"[^>]*data-lab-reset[^>]*>Reset<\/button>/);
  assert.match(html, /<button type="button"[^>]*data-lab-download[^>]*disabled[^>]*>Download JSON<\/button>/);
  assert.match(html, /data-lab-command[\s\S]*npm run lab -- --action experiment --scenario T03 --seed 1/);
  assert.match(html, /<section[^>]*id="lab-results"[^>]*aria-live="polite"/);
});

test('the selected candidate shows its provenance before anything runs', () => {
  const { html, catalog } = page();
  const c = catalog.candidates.find(x => x.id === catalog.defaultCandidate)!;
  const details = /<section[^>]*id="lab-candidate-details"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? '';
  for (const text of [c.runId, c.caseId, c.candidateRevision.slice(0, 8), c.baseRevision.slice(0, 8), c.diffSha256, c.worker.blob]) {
    assert.ok(details.includes(text), `the details name ${text}`);
  }
  if (c.tirionSessionId) assert.ok(details.includes(c.tirionSessionId));
  assert.match(details, /<pre class="diff"[\s\S]*<span class="line add">/);
  assert.ok(details.includes(`href="../incidents/${c.runId}/${c.caseId}/"`), 'its receipt');
  assert.ok(details.includes(`href="../workflows/${c.runId}/${c.caseId}/"`), 'its workflow');
  if (c.pullRequest) assert.ok(details.includes(`href="${c.pullRequest.url}"`));
  if (c.analysis?.url) assert.ok(details.includes(`href="${esc(c.analysis.url)}"`), 'its SonarQube analysis');
  assert.ok(details.includes(esc(c.review)), 'the supervisor\'s review note');
});

// The page and script after review: what a judge reads first, plain words for each scenario, valid
// markup, and a script whose every failure says what happened.
const source = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const textOf = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#39;|&#x27;|&apos;/g, "'").replace(/&quot;/g, '"')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

test('the lab opens with what it runs, and one sentence on the live workflow', () => {
  const { html } = page();
  const head = /<h1[^>]*>Experiment lab<\/h1>([\s\S]*?)<form/.exec(html)?.[1] ?? '';
  const text = textOf(head);
  assert.ok(text.startsWith("Run the crash experiments yourself. Each delivery starts the worker in a new child process on this site's server, against a new receiver ledger. No account, key or model is involved."), text);
  assert.match(head, /<a href="\.\.\/live\/">the live workflow<\/a>/);
  for (const name of ['Omega', 'Tirion', 'Gemini', 'SonarQube Cloud']) assert.ok(text.includes(name), `the sentence names ${name}`);
  assert.doesNotMatch(html, /<h3>(Public lab|Live workflow)<\/h3>/, 'the two blocks are gone');
});

test('each scenario says in plain words what its deliveries do', () => {
  const { html } = page();
  const fieldset = /<fieldset[^>]*>\s*<legend>Scenario<\/legend>([\s\S]*?)<\/fieldset>/.exec(html)?.[1] ?? '';
  const label = (id: string) => textOf(new RegExp(`<label[^>]*for="lab-scenario-${id}"[^>]*>([\\s\\S]*?)</label>`).exec(fieldset)?.[1] ?? '');
  const expected: Record<string, string[]> = {
    T01: ['1 delivery'],
    T02: ['2 deliveries'],
    T03: ['2 deliveries', 'the worker stops after the receiver commits'],
    T04: ['2 deliveries', 'the receiver commits but the reply is lost'],
    T05: ['2 deliveries', 'the worker stops before it writes'],
    T06: ['3 deliveries', 'a second order between'],
    T07: ['2 deliveries', 'the retry changes the amount']
  };
  for (const [id, phrases] of Object.entries(expected)) {
    for (const p of phrases) assert.ok(label(id).includes(p), `${id}: "${label(id)}" says "${p}"`);
  }
  assert.ok(!label('T01').includes('deliveries'), label('T01'));
  assert.doesNotMatch(fieldset, /deliveryies|post_commit|lost_reply|pre_write|\bfault\b/, 'no code words or misspellings');
});

test('the selected candidate is described after the results, in valid markup, with its outcome', () => {
  const { html, catalog } = page();
  const c = catalog.candidates.find(x => x.id === catalog.defaultCandidate)!;
  assert.match(html, /<section class="lab-candidate[^"]*" id="lab-candidate-details" aria-live="polite">\s*<h2>Selected candidate<\/h2>/);
  assert.ok(html.indexOf('id="lab-candidate-details"') > html.indexOf('id="lab-results"'), 'the details come after the results');
  const details = /<section[^>]*id="lab-candidate-details"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? '';
  assert.doesNotMatch(details.replace(/<dl[\s\S]*?<\/dl>/g, ''), /<d[dt][\s>]/, 'every dt and dd is inside a dl');
  assert.ok(textOf(details).includes(c.outcome === 'verified' ? 'Verified by the crew' : 'Rejected by the verifier'), textOf(details).slice(0, 200));
  assert.doesNotMatch(source('src/site/pages/lab.ts'), /:\s*any\b|\bas any\b/, 'the page code has no any');
});

test('the seed has a place for its error, and the script checks it without parseInt or isNaN', () => {
  const { html } = page();
  const seed = attrs(/<input[^>]*id="lab-seed"[^>]*>/.exec(html)?.[0] ?? '<input>');
  assert.strictEqual(seed['aria-describedby'], 'lab-seed-hint');
  assert.match(html, /<(p|span|div)[^>]*id="lab-seed-error"[^>]*>\s*<\/\1>/, 'an empty error line by the field');
  const js = source('src/site/client/lab.js');
  assert.doesNotMatch(js, /\bparseInt\(|\bisNaN\(/);
  assert.match(js, /Number\.isInteger\(/);
  assert.ok(js.includes('Use a whole number from 1 to 999.'));
  assert.ok(js.includes('lab-seed-hint lab-seed-error'));
});

test('every promise in the script is awaited or handles its rejection, and each failure says what happened', () => {
  const js = source('src/site/client/lab.js');
  assert.match(js, /async function init\(\)/);
  assert.match(js, /function showNoServer\(/);
  assert.match(js, /init\(\)\.catch\(showNoServer\)/);
  const copies = [...js.matchAll(/clipboard\.writeText\(/g)];
  assert.ok(copies.length > 0);
  for (const m of copies) assert.match(js.slice(m.index, m.index + 500), /\.catch\(/, 'the copy button handles a refused clipboard');
  for (const text of ['Press Ctrl+C', 'The lab answered with HTTP ', 'The lab could not be reached. Check your connection and try again.', 'Retry-After', 'aria-busy', 'Fixed: the candidate leaves', 'Not fixed: the candidate leaves']) {
    assert.ok(js.includes(text), `the script says "${text}"`);
  }
  assert.ok(!js.includes('The repair is fixed'), 'the old summary is gone');
});
