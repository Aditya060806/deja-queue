// Builds the Vercel deployment with the Build Output API (https://vercel.com/docs/build-output-api):
// static/ is the website, functions/api/lab/execute.func is the experiment lab's API, and config.json
// holds the routes and headers. Vercel deploys the folder as it is when the build command writes it.
//
//   node --import tsx src/deploy/vercel.ts [--out .vercel/output] [--allow-problems]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildSite } from '../site/build.js';
import { loadCatalog, writeWorkers, LabCatalog } from '../lab/catalog.js';
import { publicScenarios, publicCatalog } from '../lab/http.js';
import { byCodeUnit } from '../verify/manifest.js';

export interface VercelOutputOptions { root: string; out: string; generatedAt?: string; revision?: string | null; allowProblems?: boolean }
interface Route { src?: string; dest?: string; headers?: Record<string, string>; status?: number; continue?: boolean; check?: boolean; handle?: string }

/** The site's policy: scripts, styles and requests from this origin only. */
export const BASE_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'";
const FUNCTION = path.join('functions', 'api', 'lab', 'execute.func');
const SECURITY = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' };

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
const hash = (text: string) => `'sha256-${crypto.createHash('sha256').update(text.replace(/\r\n?/g, '\n'), 'utf8').digest('base64')}'`;

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}

// The inline <script> (without src) and <style> elements of a page, exactly as published.
function inlineCode(html: string): { scripts: string[]; styles: string[] } {
  return {
    scripts: [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]),
    styles: [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1])
  };
}

// A published evidence page keeps its own inline code; the policy admits exactly that code by hash.
function evidencePolicy(html: string): string {
  const { scripts, styles } = inlineCode(html);
  const add = (directive: string, items: string[]) => items.length ? `${directive} ${[...new Set(items.map(hash))].join(' ')}` : directive;
  return BASE_CSP.replace("script-src 'self'", add("script-src 'self'", scripts)).replace("style-src 'self'", add("style-src 'self'", styles));
}

// The HTML files under static/runs/ that are published evidence (copied from runs/), not site pages.
function evidencePages(root: string, staticDir: string): string[] {
  const runsDir = path.join(staticDir, 'runs');
  if (!fs.existsSync(runsDir)) return [];
  return walk(runsDir)
    .filter(f => f.endsWith('.html'))
    .map(f => '/' + path.relative(staticDir, f).split(path.sep).join('/'))
    .filter(p => fs.existsSync(path.join(root, p.slice(1))))
    .sort(byCodeUnit);
}

/** The routes: headers first, then the API rewrites and trailing-slash redirects, then the files and the 404 page. */
export function routesFor(staticDir: string, evidence: string[]): Route[] {
  const excluded = evidence.map(p => escapeRegex(p.slice(1))).join('|');
  const routes: Route[] = [
    { src: excluded ? `^/(?!(?:${excluded})$).*$` : '^/.*$', headers: { 'Content-Security-Policy': BASE_CSP, ...SECURITY }, continue: true },
    ...evidence.map(p => ({ src: `^${escapeRegex(p)}$`, headers: { 'Content-Security-Policy': evidencePolicy(fs.readFileSync(path.join(staticDir, p.slice(1)), 'utf8')), ...SECURITY }, continue: true })),
    { src: '^/runs/.*\\.(?:jsonl|md|diff|sha256|log)$', headers: { 'Content-Type': 'text/plain; charset=utf-8' }, continue: true },
    { src: '^/api/lab/execute/?$', dest: '/api/lab/execute', check: true },
    { src: '^/api/lab/(scenarios|candidates)/?$', dest: '/api/lab/$1.json', check: true },
    { src: '^/(?!api/)((?:[^/]+/)*[^/.]+)$', status: 308, headers: { Location: '/$1/' } },
    { handle: 'filesystem' },
    { src: '^/(.+)/$', dest: '/$1/index.html', check: true },
    { src: '^/.*$', status: 404, dest: '/404.html' }
  ];
  return routes;
}

// A 16x16 icon in the site's accent colour, as an ICO file holding a PNG. The published morning
// reports have no icon link, so a browser asks for /favicon.ico; this keeps that request from failing.
export function favicon(): Buffer {
  const size = 16;
  const rows = Array.from({ length: size }, (_r, y) => {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x++) {
      const corner = (x === 0 || x === size - 1) && (y === 0 || y === size - 1);
      const inner = x >= 5 && x <= 10 && y >= 5 && y <= 10;
      const [r, g, b, a] = corner ? [0, 0, 0, 0] : inner ? [12, 14, 17, 255] : [242, 181, 68, 255];
      row.set([r, g, b, a], 1 + x * 4);
    }
    return row;
  });
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(1, 4);
  head.set([size, size, 0, 0], 6);
  head.writeUInt16LE(1, 10);
  head.writeUInt16LE(32, 12);
  head.writeUInt32LE(png.length, 14);
  head.writeUInt32LE(22, 18);
  return Buffer.concat([head, png]);
}

// Where Node would find a package from `from`: the nearest node_modules folder up the tree. A candidate
// checkout has none of its own; its packages are linked beside it.
function findPackage(from: string, name: string): string | null {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate;
    if (path.dirname(dir) === dir) return null;
  }
}

// tsx and every package it needs at run time, as installed for this platform, by folder.
function packageClosure(from: string, name: string, found: Map<string, string> = new Map()): Map<string, string> {
  const dir = found.has(name) ? null : findPackage(from, name);
  if (!dir) return found;
  found.set(name, dir);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as { dependencies?: Record<string, string>; optionalDependencies?: Record<string, string> };
  for (const dep of [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.optionalDependencies ?? {})]) packageClosure(dir, dep, found);
  return found;
}

function compileLab(root: string, appDir: string): void {
  const typescript = findPackage(root, 'typescript');
  if (!typescript) throw new Error('compiling the lab failed: typescript is not installed; run npm ci');
  const tsc = path.join(typescript, 'bin', 'tsc');
  const res = spawnSync(process.execPath, [tsc, '-p', path.join(root, 'tsconfig.lab.json'), '--outDir', appDir], { cwd: root, encoding: 'utf8', windowsHide: true });
  if (res.status !== 0) throw new Error(`compiling the lab failed:\n${res.stdout ?? ''}${res.stderr ?? ''}`);
}

// The function's entry point. It loads the compiled lab once and passes every request to it.
const ENTRY = `'use strict';
// The experiment lab's API on Vercel, written by src/deploy/vercel.ts.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
// The harness starts each worker with \`node --import tsx\`, which resolves tsx from the working
// directory and the folders above it, as Node does. On Vercel that is this folder already;
// anywhere tsx cannot be found that way, move here.
function tsxReachable(dir) {
  for (let d = dir; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, 'node_modules', 'tsx'))) return true;
    if (path.dirname(d) === d) return false;
  }
}
if (!tsxReachable(process.cwd())) process.chdir(__dirname);
let ready = null;
function load() {
  ready = ready || (async () => {
    const { createLabHandler } = await import('./app/src/lab/http.js');
    const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'catalog.json'), 'utf8'));
    const byBlob = {};
    for (const name of fs.readdirSync(path.join(__dirname, 'workers'))) byBlob[name.replace(/\\.ts$/, '')] = path.join(__dirname, 'workers', name);
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-lab-'));
    return createLabHandler({ catalog, workers: { original: byBlob[catalog.original.blob], byBlob }, tmpRoot });
  })();
  return ready;
}
module.exports = async (req, res) => {
  try {
    const handler = await load();
    await handler(req, res);
  } catch (err) {
    ready = null;
    console.error('lab: ' + (err && err.message));
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify({ error: { code: 'internal_error', message: 'The lab could not start.' } }));
    }
  }
};
`;

function writeFunction(root: string, funcDir: string, catalog: LabCatalog): void {
  fs.mkdirSync(funcDir, { recursive: true });
  compileLab(root, path.join(funcDir, 'app'));
  fs.writeFileSync(path.join(funcDir, 'package.json'), '{ "type": "module" }\n');
  writeWorkers(catalog, path.join(funcDir, 'workers'));
  fs.writeFileSync(path.join(funcDir, 'catalog.json'), JSON.stringify(catalog));
  const packages = packageClosure(root, 'tsx');
  if (!packages.has('tsx')) throw new Error('the lab function needs tsx; run npm ci');
  for (const [name, dir] of packages) {
    fs.cpSync(dir, path.join(funcDir, 'node_modules', name), { recursive: true, dereference: true });
  }
  const config = { runtime: 'nodejs24.x', handler: 'index.cjs', launcherType: 'Nodejs', maxDuration: 30, environment: { DQ_WORKER_TIMEOUT_MS: '8000' } };
  fs.writeFileSync(path.join(funcDir, '.vc-config.json'), `${JSON.stringify(config, null, 2)}\n`);
  fs.writeFileSync(path.join(funcDir, 'index.cjs'), ENTRY);
}

/** Writes the whole Build Output folder; refuses evidence with problems unless told otherwise. */
export function buildVercelOutput(options: VercelOutputOptions): { pages: string[]; functionDir: string; workers: number } {
  const root = path.resolve(options.root);
  const out = path.resolve(options.out);
  fs.rmSync(out, { recursive: true, force: true });
  const staticDir = path.join(out, 'static');
  const site = buildSite({ root, out: staticDir, generatedAt: options.generatedAt, ...('revision' in options ? { revision: options.revision } : {}) });
  const catalog = loadCatalog(root);
  const problems = [...site.data.problems, ...catalog.problems];
  if (problems.length && !options.allowProblems) throw new Error(`refusing to publish evidence with problems:\n${problems.join('\n')}`);
  const apiDir = path.join(staticDir, 'api', 'lab');
  fs.mkdirSync(apiDir, { recursive: true });
  fs.writeFileSync(path.join(apiDir, 'scenarios.json'), `${JSON.stringify(publicScenarios())}\n`);
  fs.writeFileSync(path.join(apiDir, 'candidates.json'), `${JSON.stringify(publicCatalog(catalog))}\n`);
  fs.writeFileSync(path.join(staticDir, 'favicon.ico'), favicon());
  const functionDir = path.join(out, FUNCTION);
  writeFunction(root, functionDir, catalog);
  fs.writeFileSync(path.join(out, 'config.json'), `${JSON.stringify({ version: 3, routes: routesFor(staticDir, evidencePages(root, staticDir)) }, null, 2)}\n`);
  return { pages: site.pages, functionDir, workers: fs.readdirSync(path.join(functionDir, 'workers')).length };
}

function main(argv: string[]): number {
  let out = '.vercel/output';
  let allowProblems = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && argv[i + 1]) out = argv[++i];
    else if (argv[i] === '--allow-problems') allowProblems = true;
    else {
      console.error('usage: node --import tsx src/deploy/vercel.ts [--out DIR] [--allow-problems]');
      return 2;
    }
  }
  try {
    const result = buildVercelOutput({ root: process.cwd(), out, allowProblems });
    console.log(`vercel output: ${result.pages.length} pages, function api/lab/execute with ${result.workers} workers`);
    return 0;
  } catch (err) {
    console.error((err as Error).message);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
