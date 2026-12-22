import test from 'node:test';
import assert from 'node:assert';
import { buildSiteData, SiteData } from '../src/site/data.js';
import { renderDocs } from '../src/site/pages/docs.js';

// Supervisor-written acceptance test for the documentation of the experiment lab and its API, added
// on 22 December. The limits it states must be the ones src/lab/http.ts enforces.

const AT = '2026-12-22T00:00:00.000Z';
let cached: SiteData | null = null;
const data = () => (cached ??= buildSiteData(process.cwd(), { generatedAt: AT, revision: 'a'.repeat(40) }));
const visible = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');

test('the documentation explains the two modes: the public lab and the live workflow', () => {
  const html = renderDocs(data());
  for (const id of ['modes', 'lab', 'api']) {
    assert.match(html, new RegExp(`<section id="${id}"`), `section ${id}`);
    assert.match(html, new RegExp(`<a href="#${id}">`), `the table of contents links #${id}`);
  }
  const modes = /<section id="modes"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? '';
  for (const text of ['Public lab', 'Live workflow', 'no key', 'Gemini', 'Tirion', 'SonarQube Cloud']) assert.ok(visible(modes).includes(text), `modes: ${text}`);
  assert.ok(modes.includes('href="../lab/"') && modes.includes('href="../live/"'));
});

test('the API section names each endpoint, a request, the answer and the limits the server enforces', () => {
  const text = visible(/<section id="api"[^>]*>([\s\S]*?)<\/section>/.exec(renderDocs(data()))?.[1] ?? '');
  for (const s of ['GET /api/lab/scenarios', 'GET /api/lab/candidates', 'POST /api/lab/execute', '{"action": "repair", "scenario": "T03", "seed": 1}', 'deja-queue/lab-result@1', 'executionId', 'summary']) assert.ok(text.includes(s), `names ${s}`);
  for (const s of ['20 executions a minute', '2 at a time', '4 waiting', '2048 bytes', '20 seconds', 'Retry-After']) assert.ok(text.includes(s), `states ${s}`);
  for (const code of ['invalid_scenario', 'invalid_seed', 'unknown_candidate', 'rate_limited', 'busy', 'timeout']) assert.ok(text.includes(code), `lists the error ${code}`);
});

test('the lab section says what runs, what is reviewed and how to run it locally', () => {
  const html = /<section id="lab"[^>]*>([\s\S]*?)<\/section>/.exec(renderDocs(data()))?.[1] ?? '';
  const text = visible(html);
  for (const s of ['runScenario', 'child process', 'approved-workers.json', 'SHA-256', 'npm run lab -- --action repair --scenario T03', 'npm run build:vercel', 'npm run preview:vercel']) assert.ok(text.includes(s), `says ${s}`);
  assert.ok(html.includes('runs/lab-review-20261221/NOTE.md'), 'links the review record');
});
