import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

// Supervisor-written acceptance test for the website's stylesheet: the tokens and components every
// page relies on, focus that is always visible, reduced motion, narrow screens, and no external
// resources or pure black and white. Since 22 December it also holds the design rules: a neutral
// dark palette with one amber accent, no light "paper" surfaces, no coloured side borders, no
// eyebrow labels, no italics, no decorative motion or glow, and monospace only for code and ids.

const css = () => fs.readFileSync(path.resolve('src/site/styles/site.css'), 'utf8');
const block = (text: string, selector: string) => {
  const i = text.indexOf(`${selector} {`);
  assert.ok(i >= 0, `a rule for ${selector}`);
  return text.slice(i, text.indexOf('}', i));
};
const token = (text: string, name: string) => new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(text)?.[1] ?? '';
function luminance(hex: string): number {
  const c = [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('the stylesheet defines the tokens and the components the pages use', () => {
  const text = css();
  for (const t of ['--night-0', '--night-1', '--night-2', '--line', '--line-strong', '--text', '--text-2', '--text-3', '--lamp', '--lamp-ink', '--ok', '--bad', '--wait', '--none', '--radius', '--sans', '--mono']) {
    assert.ok(text.includes(`${t}:`), `defines ${t}`);
  }
  for (const selector of ['.skip', '.site-header', '.header-row', '.brand', '.brand-mark', '.nav', '.nav-repo', '.wrap', '.section', '.grid-2', '.page-head', '.lede', '.meta', '.page-actions', '.btn', '.btn-primary', '.btn-ghost', '.badge.ok', '.badge.bad', '.badge.wait', '.badge.none', '.metrics', '.metric', '.metric-value', '.metric-label', '.panel', '.ledger-card', '.ledger', '.table-wrap', '.filters', '.field', '.result-count', '.callout', '.callout.warn', '.callout.info', '.empty', '.timeline', '.flow', '.node', '.slots', '.legend', '.diff', '.line.add', '.line.del', '.cmd', 'pre.json', '.visually-hidden', '.site-footer', '[hidden]', '.hero', '.hero-compare', '.receipt-head', '.receipt-total', '.tools', '.toc', '.docs', 'svg.bar', '.compare', '.compare-side', '.compare-value', '.diff-tools', '.attempts', '.node-detail', '.player', '.player-controls', '.player-status', '.rail', '.player-steps', '.step-visual', '.lab', '.lab-results', '.lab-candidate']) {
    assert.ok(text.includes(selector), `styles ${selector}`);
  }
});

test('the palette is a neutral dark one with readable text and one accent', () => {
  const text = css();
  for (const t of ['--night-0', '--night-1', '--night-2']) {
    const hex = token(text, t);
    assert.ok(hex, `${t} is a hex colour`);
    assert.ok(luminance(hex) < 0.03, `${t} ${hex} is dark`);
    const [r, g, b] = [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16));
    assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 12, `${t} ${hex} is a neutral grey, not a tinted one`);
  }
  for (const t of ['--text', '--text-2', '--text-3', '--ok', '--bad', '--wait', '--none', '--lamp']) {
    for (const bg of ['--night-0', '--night-1', '--night-2']) {
      assert.ok(contrast(token(text, t), token(text, bg)) >= 4.5, `${t} on ${bg} reads at 4.5:1 or more`);
    }
  }
  assert.ok(contrast(token(text, '--lamp-ink'), token(text, '--lamp')) >= 4.5, 'text on the accent');
});

test('no light paper surfaces, coloured side borders, eyebrows, italics, glows or decorative motion', () => {
  const text = css();
  assert.doesNotMatch(text, /--paper|\.paper\b|cream|beige/i, 'no paper surfaces');
  for (const m of text.matchAll(/background(?:-color)?:\s*(#[0-9a-fA-F]{6})/g)) {
    assert.ok(luminance(m[1]) < 0.05 || m[1].toLowerCase() === token(text, '--lamp').toLowerCase(), `background ${m[1]} is dark or the accent`);
  }
  assert.doesNotMatch(text, /border-left(?:-color|-width)?\s*:\s*(?!none|0\b|0;)/, 'no side accents');
  assert.doesNotMatch(text, /border-inline-start(?:-color|-width)?\s*:\s*(?!none|0\b)/, 'not under another name either');
  assert.doesNotMatch(text, /text-transform:\s*uppercase/, 'no eyebrow labels');
  assert.doesNotMatch(text, /font-style:\s*italic/);
  // A value of none after any spacing is allowed: the reduced-motion rule turns animation off.
  assert.doesNotMatch(text, /@keyframes|animation(?:-name)?:(?!\s*none\b)/, 'no animation');
  assert.doesNotMatch(text, /filter:\s*blur|backdrop-filter|text-shadow/, 'no blur or glow');
  for (const m of text.matchAll(/box-shadow:\s*([^;]+);/g)) assert.doesNotMatch(m[1], /\b(?:[2-9]\d|\d{3,})px/, `no large shadow: ${m[1]}`);
  assert.doesNotMatch(text, /Instrument Serif|font-family:[^;]*serif(?!-)/i);
});

test('monospace is kept for code, ids and hashes; numbers are tabular sans', () => {
  const text = css();
  for (const selector of ['.metric-value', '.compare-value', 'h1', '.lede', '.btn']) {
    assert.doesNotMatch(block(text, selector), /font-family:\s*var\(--mono\)/, `${selector} is not monospace`);
  }
  assert.match(block(text, '.metric-value'), /font-variant-numeric:\s*tabular-nums/);
  for (const selector of ['code', '.diff', '.cmd']) assert.ok(text.includes(selector), `${selector} keeps monospace`);
});

test('focus is always visible, motion can be turned off, and narrow screens stack', () => {
  const text = css();
  assert.match(text, /:focus-visible\s*{[^}]*outline:[^}]*var\(--lamp\)/);
  assert.match(text, /@media \(prefers-reduced-motion: reduce\)/);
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
  assert.doesNotMatch(text, /linear-gradient|radial-gradient|conic-gradient/, 'no gradients');
  const open = (text.match(/{/g) ?? []).length;
  const close = (text.match(/}/g) ?? []).length;
  assert.strictEqual(open, close, 'braces balance');
});
