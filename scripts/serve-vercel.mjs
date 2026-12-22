// Serves a Build Output API folder (.vercel/output) on this machine the way Vercel serves it: the
// routes in config.json in order (headers, redirects, rewrites), then the functions and static files,
// then the routes after the filesystem (the 404 page). For previews and the browser checks only.
//
//   node scripts/serve-vercel.mjs [.vercel/output]     (PORT sets the port, default 4174)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8',
  '.jsonl': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.diff': 'text/plain; charset=utf-8',
  '.sha256': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8', '.ico': 'image/x-icon'
};

const fill = (template, match) => template.replace(/\$(\d+)/g, (_m, i) => match[Number(i)] ?? '');

// Applies the routes of one phase; returns the new path, a redirect, or the path unchanged.
function applyPhase(routes, pathname, headers) {
  for (const route of routes) {
    if (route.handle || !route.src) continue;
    const match = new RegExp(route.src).exec(pathname);
    if (!match) continue;
    if (route.continue) {
      for (const [k, v] of Object.entries(route.headers ?? {})) headers[k.toLowerCase()] = fill(v, match);
      continue;
    }
    if (route.status && route.headers?.Location) return { redirect: { status: route.status, location: fill(route.headers.Location, match) } };
    if (route.dest) return { pathname: fill(route.dest, match), status: route.status, check: route.check };
    if (route.status) return { pathname, status: route.status };
  }
  return { pathname };
}

function staticFile(staticDir, pathname) {
  const file = path.resolve(staticDir, `.${pathname}`);
  if (!file.startsWith(staticDir + path.sep) && file !== staticDir) return null;
  const candidate = pathname.endsWith('/') ? path.join(file, 'index.html') : file;
  return fs.existsSync(candidate) && fs.statSync(candidate).isFile() ? candidate : null;
}

function sendFile(req, res, file, status, headers) {
  const type = headers['content-type'] ?? TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  res.writeHead(status, { ...headers, 'content-type': type });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

export function createVercelServer(outDir) {
  const root = path.resolve(outDir);
  const staticDir = path.join(root, 'static');
  const routes = JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8')).routes;
  const split = routes.findIndex(r => r.handle === 'filesystem');
  const before = split === -1 ? routes : routes.slice(0, split);
  const after = split === -1 ? [] : routes.slice(split + 1);
  const functions = new Map();
  const require = createRequire(import.meta.url);
  const functionFor = (pathname) => {
    const dir = path.join(root, 'functions', `${pathname.replace(/^\/+|\/+$/g, '')}.func`);
    if (!fs.existsSync(path.join(dir, '.vc-config.json'))) return null;
    if (!functions.has(dir)) functions.set(dir, require(path.join(dir, JSON.parse(fs.readFileSync(path.join(dir, '.vc-config.json'), 'utf8')).handler)));
    return functions.get(dir);
  };

  return http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    const headers = {};
    const first = applyPhase(before, pathname, headers);
    if (first.redirect) {
      res.writeHead(first.redirect.status, { ...headers, location: first.redirect.location }).end();
      return;
    }
    const fn = functionFor(first.pathname);
    if (fn) {
      for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
      void fn(req, res);
      return;
    }
    const file = staticFile(staticDir, first.pathname);
    if (file) return sendFile(req, res, file, first.status ?? 200, headers);
    const found = afterFilesystem(after, staticDir, first.pathname);
    if (found) return sendFile(req, res, found.file, found.status, headers);
    res.writeHead(404, { ...headers, 'content-type': 'text/plain; charset=utf-8' }).end('Not Found');
  });
}

// After a filesystem miss: a rewrite with `check` is used only when its file exists; any other route decides.
function afterFilesystem(routes, staticDir, pathname) {
  for (const route of routes) {
    if (route.handle || !route.src || !route.dest) continue;
    const match = new RegExp(route.src).exec(pathname);
    if (!match) continue;
    const file = staticFile(staticDir, fill(route.dest, match));
    if (file) return { file, status: route.status ?? 200 };
    if (!route.check) return null;
  }
  return null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] ?? '.vercel/output';
  const port = Number(process.env.PORT ?? 4174);
  createVercelServer(dir).listen(port, '127.0.0.1', () => console.log(`preview: http://127.0.0.1:${port}/`));
}
