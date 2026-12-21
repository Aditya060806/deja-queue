import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

// Supervisor-written acceptance test for the website's stylesheet: the tokens and components every
// page relies on, focus that is always visible, reduced motion, narrow screens, and no external
// resources or pure black and white.

const css = () => fs.readFileSync(path.resolve('src/site/styles/site.css'), 'utf8');

test('the stylesheet defines the tokens and the components the pages use', () => {
  const text = css();
  for (const token of ['--night-0', '--night-1', '--night-2', '--line', '--line-strong', '--text', '--text-2', '--text-3', '--lamp', '--lamp-ink', '--paper', '--paper-ink', '--ok', '--bad', '--wait', '--none', '--radius', '--sans', '--mono']) {
    assert.ok(text.includes(`${token}:`), `defines ${token}`);
  }
  for (const selector of ['.skip', '.site-header', '.header-row', '.brand', '.brand-mark', '.nav', '.nav-repo', '.wrap', '.section', '.grid-2', '.page-head', '.lede', '.meta', '.page-actions', '.btn', '.btn-primary', '.btn-ghost', '.badge.ok', '.badge.bad', '.badge.wait', '.badge.none', '.metrics', '.metric', '.metric-value', '.metric-label', '.panel', '.paper', '.ledger', '.table-wrap', '.filters', '.field', '.result-count', '.callout', '.callout.warn', '.callout.info', '.empty', '.timeline', '.flow', '.node', '.slots', '.legend', '.diff', '.line.add', '.line.del', '.cmd', 'pre.json', '.visually-hidden', '.site-footer', '[hidden]', '.hero', '.hero-receipt', '.receipt-head', '.receipt-total', '.tools', '.toc', '.docs', 'svg.bar', '.compare', '.compare-side', '.compare-value', '.diff-tools', '.attempts', '.node-detail', '.player', '.player-controls', '.player-status', '.rail', '.player-steps', '.step-visual']) {
    assert.ok(text.includes(selector), `styles ${selector}`);
  }
});

test('focus is always visible, motion can be turned off, and narrow screens stack', () => {
  const text = css();
  assert.match(text, /:focus-visible\s*{[^}]*outline:[^}]*var\(--lamp\)/);
  assert.match(text, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(text, /@media \(prefers-reduced-motion: no-preference\)/);
  assert.match(text, /@media \(max-width: 720px\)/);
  assert.match(text, /color-scheme:\s*dark/);
  assert.match(text, /\.rail button\[aria-current="step"\]/);
  assert.match(text, /\.nav a\[aria-current="page"\]/);
  assert.match(text, /\.node\[aria-selected="true"\]/);
});

test('the stylesheet loads nothing from outside and uses no pure black or white', () => {
  const text = css();
  assert.doesNotMatch(text, /@import|url\(/, 'no external fonts or images');
  assert.doesNotMatch(text, /#000000|#000\b|#fff\b|#ffffff/i);
  assert.doesNotMatch(text, /linear-gradient|radial-gradient/, 'no gradients');
  const open = (text.match(/{/g) ?? []).length;
  const close = (text.match(/}/g) ?? []).length;
  assert.strictEqual(open, close, 'braces balance');
});
