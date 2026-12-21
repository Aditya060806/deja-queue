import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jsonl': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.diff': 'text/plain; charset=utf-8',
  '.sha256': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
};

const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'";

function sendNotFound(res, method) {
  res.statusCode = 404;
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Security-Policy', CSP);
  if (method === 'HEAD') {
    res.end();
    return;
  }
  res.end('Not Found');
}

export function createSiteServer(dir) {
  const absDir = path.resolve(dir);

  return http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.statusCode = 405;
      res.setHeader('Allow', 'GET, HEAD');
      res.end('Method Not Allowed');
      return;
    }

    const rawUrl = req.url ?? '/';
    const parsedUrl = new URL(rawUrl, 'http://localhost');
    let pathname = parsedUrl.pathname;

    let decoded;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      res.statusCode = 400;
      res.end('Bad Request');
      return;
    }

    let targetPath = path.resolve(absDir, '.' + decoded);
    if (!targetPath.startsWith(absDir + path.sep) && targetPath !== absDir) {
      sendNotFound(res, req.method);
      return;
    }

    let stats;
    try {
      stats = fs.statSync(targetPath);
    } catch {
      stats = null;
    }

    if (!stats) {
      const notFoundPath = path.join(absDir, '404.html');
      if (fs.existsSync(notFoundPath)) {
        res.statusCode = 404;
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Content-Security-Policy', CSP);
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        res.end(fs.readFileSync(notFoundPath));
        return;
      }
      sendNotFound(res, req.method);
      return;
    }

    if (stats.isDirectory()) {
      if (!pathname.endsWith('/')) {
        res.statusCode = 308;
        res.setHeader('Location', pathname + '/' + parsedUrl.search);
        res.end();
        return;
      }
      targetPath = path.join(targetPath, 'index.html');
      try {
        stats = fs.statSync(targetPath);
      } catch {
        stats = null;
      }
      if (!stats || !stats.isFile()) {
        const notFoundPath = path.join(absDir, '404.html');
        if (fs.existsSync(notFoundPath)) {
          res.statusCode = 404;
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Content-Security-Policy', CSP);
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          res.end(fs.readFileSync(notFoundPath));
          return;
        }
        sendNotFound(res, req.method);
        return;
      }
    }

    const ext = path.extname(targetPath).toLowerCase();
    const contentType = CONTENT_TYPES[ext] ?? 'application/octet-stream';

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', contentType);
    if (ext === '.html') {
      res.setHeader('Content-Security-Policy', CSP);
    }

    res.statusCode = 200;
    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    try {
      const stream = fs.createReadStream(targetPath);
      stream.pipe(res);
    } catch {
      sendNotFound(res, req.method);
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let dir = 'dist';
  let port = 4173;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--port') {
      port = parseInt(args[++i], 10);
    } else if (!arg.startsWith('-')) {
      dir = arg;
    }
  }

  const server = createSiteServer(dir);
  server.listen(port, '127.0.0.1', () => {
    console.log(`preview: open localhost:${port}/`);
  });
}
