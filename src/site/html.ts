import type { SiteData } from './data.js';

export const REPO = 'https://github.com/Aditya060806/deja-queue';
export const SONAR = 'https://sonarcloud.io/summary/new_code?id=Aditya060806_deja-queue';

export type Section = 'home' | 'lab' | 'live' | 'dashboard' | 'workflows' | 'runs' | 'incidents' | 'recovery' | 'demo' | 'docs' | 'none';

export const NAV: ReadonlyArray<{ section: Section; label: string; path: string }> = [
  { section: 'lab', label: 'Lab', path: 'lab/' },
  { section: 'live', label: 'Live', path: 'live/' },
  { section: 'dashboard', label: 'Dashboard', path: 'dashboard/' },
  { section: 'workflows', label: 'Workflows', path: 'workflows/' },
  { section: 'runs', label: 'Runs', path: 'runs/' },
  { section: 'incidents', label: 'Incidents', path: 'incidents/' },
  { section: 'recovery', label: 'Recovery', path: 'recovery/' },
  { section: 'demo', label: 'Demo', path: 'demo/' },
  { section: 'docs', label: 'Docs', path: 'docs/' },
];

export function esc(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\'', '&#39;');
}

export function rel(depth: number, target: string): string {
  if (depth === 0) return target === '' ? './' : target;
  return '../'.repeat(depth) + target;
}

export interface PageOptions {
  title: string;
  description: string;
  depth: number;
  section: Section;
  body: string;
  data: Pick<SiteData, 'generatedAt' | 'revision'>;
  scripts?: string[];
  styles?: string[];
  base?: string;
}

export function page(o: PageOptions): string {
  const rel = (d: number, t: string) => o.base !== undefined ? o.base + t : (d === 0 ? t : '../'.repeat(d) + t);
  const P = o.base ?? (o.depth === 0 ? '' : rel(o.depth, ''));
  const nav = NAV.map(n => {
    const current = o.section !== 'none' && n.section === o.section ? ' aria-current="page"' : '';
    return `<li><a href="${P}${esc(n.path)}"${current}>${esc(n.label)}</a></li>`;
  }).join('\n');

  const scripts = (o.scripts ?? []).map(s => `<script type="module" src="${P}assets/${esc(s)}"></script>`).join('\n');
  const styles = (o.styles ?? []).map(s => `<link rel="stylesheet" href="${P}assets/${esc(s)}">`).join('\n');
  const revisionHtml = o.data.revision
    ? `, commit <a href="${esc(REPO)}/commit/${esc(o.data.revision)}"><code>${shortSha(o.data.revision)}</code></a>.`
    : '.';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'none'">
<title>${esc(o.title)} · Déjà Queue</title>
<meta name="description" content="${esc(o.description)}">
<link rel="icon" href="data:,">
<link rel="stylesheet" href="${P}assets/fonts.css">
<link rel="stylesheet" href="${P}assets/site.css">
${styles}
<script type="module" src="${P}assets/site.js"></script>
${scripts}
</head>
<body${o.section !== 'home' ? ' class="app"' : ''}>
<a class="skip" href="#main">Skip to content</a>
<header class="site-header">
<div class="wrap header-row">
<a class="brand" href="${P}"><span class="brand-mark" aria-hidden="true"></span>Déjà Queue</a>
<nav class="nav" aria-label="Main">
<ul>
${nav}
</ul>
</nav>
<a class="nav-repo" href="${REPO}">GitHub</a>
</div>
</header>
<main id="main" tabindex="-1">
${o.body}
</main>
<footer class="site-footer">
<div class="wrap footer-row">
<p>Built <time datetime="${o.data.generatedAt}">${formatUtc(o.data.generatedAt)}</time> from the published evidence in <a href="${P}runs/">runs/</a>${revisionHtml}</p>
<p><a href="${REPO}">Source on GitHub</a> <a href="${SONAR}">SonarQube Cloud</a> <a href="${P}data/site.json">Data manifest</a></p>
<p>Every repair is a draft until a person approves it.</p>
</div>
</footer>
</body>
</html>`;
}

export function badge(status: string | null | undefined): string {
  if (status === null || status === undefined) return '<span class="badge wait"><span aria-hidden="true">·</span> Unknown</span>';
  
  const s = status.toUpperCase();
  const STATUS: Record<string, { label: string; icon: string; tone: string }> = {
    READY_FOR_REVIEW: { label: 'Ready for review', icon: '✓', tone: 'ok' },
    BLOCKED: { label: 'Blocked', icon: '✗', tone: 'bad' },
    AWAITING_ANALYSIS: { label: 'Awaiting analysis', icon: '◷', tone: 'wait' },
    INCONCLUSIVE: { label: 'Inconclusive', icon: '?', tone: 'wait' },
    NO_FAILURE_OBSERVED: { label: 'No failure observed', icon: '–', tone: 'none' },
    HELD: { label: 'Held', icon: '✓', tone: 'ok' },
    FAILED: { label: 'Failed', icon: '✗', tone: 'bad' },
    SUCCEEDED: { label: 'Succeeded', icon: '✓', tone: 'ok' },
    PASS: { label: 'Pass', icon: '✓', tone: 'ok' },
    FAIL: { label: 'Fail', icon: '✗', tone: 'bad' },
    REGRESSED: { label: 'Regressed', icon: '✗', tone: 'bad' },
    PENDING: { label: 'Pending', icon: '◷', tone: 'wait' }
  };

  const item = STATUS[s] ?? { label: s.replace(/_/g, ' ').toLowerCase(), icon: '·', tone: 'wait' };
  return `<span class="badge ${item.tone}"><span aria-hidden="true">${item.icon}</span> ${esc(item.label)}</span>`;
}

export function shortSha(sha: string | null | undefined): string {
  return sha ? sha.substring(0, 7) : 'unknown';
}

export function formatUtc(iso: string | null | undefined, seconds?: boolean): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return 'Unknown';
  const d = new Date(iso);
  const date = d.toISOString().substring(0, 10);
  const time = seconds 
    ? d.toISOString().substring(11, 19)
    : d.toISOString().substring(11, 16);
  return `${date} ${time} UTC`;
}

export function formatDuration(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return 'Unknown';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

export function formatInt(n: number): string {
  return n.toLocaleString('en-US');
}

export function githubBlob(repoPath: string, line?: number): string {
  const base = `${REPO}/blob/main/${repoPath}`;
  return line ? `${base}#L${line}` : base;
}
