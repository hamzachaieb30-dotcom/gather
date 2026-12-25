'use strict';

/* Local development / preview server.
   Serves the static site and the /api routes with the same handler Vercel uses.
   Without DATABASE_URL it uses a local PGlite database under .data/pglite (real Postgres).
   Usage: npm run dev   (PORT defaults to 3000) */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { loadEnv } = require('./load-env');

loadEnv();

const { handle } = require('../api/_server/app');
const { closeDb } = require('../api/_server/db');

const ROOT = path.join(__dirname, '..');
const PORT = parseInt(process.env.PORT || '3000', 10);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8'
};

/* files that must never be served as static assets, even locally */
const PRIVATE = /^\/(?:api\/_server|scripts|tests|node_modules|db|\.data|\.env|\.git|package(?:-lock)?\.json|vercel\.json)/i;

function sendText(res, status, text, headers) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (headers) Object.keys(headers).forEach(function (k) { res.setHeader(k, headers[k]); });
  res.end(text);
}

function resolveStatic(pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch (e) { return null; }
  if (rel.indexOf('\0') !== -1) return null;
  if (rel === '/' || rel === '') rel = '/index.html';
  /* pretty URLs: /custom-events -> /custom-events.html when that file exists */
  const candidates = [rel];
  if (!path.extname(rel)) candidates.push(rel.replace(/\/+$/, '') + '.html');
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (PRIVATE.test(c) || /(^|\/)\./.test(c) || c.indexOf('..') !== -1) continue;
    const file = path.normalize(path.join(ROOT, c));
    if (file !== ROOT && file.indexOf(ROOT + path.sep) !== 0) continue;
    let stat;
    try { stat = fs.statSync(file); } catch (e) { continue; }
    if (!stat.isFile()) continue;
    if (PRIVATE.test('/' + path.relative(ROOT, file).replace(/\\/g, '/'))) continue;
    return { file: file, stat: stat };
  }
  return null;
}

const server = http.createServer(function (req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.pathname === '/api' || url.pathname.indexOf('/api/') === 0) {
    Promise.resolve(handle(req, res)).catch(function (err) {
      console.error('[gather:dev] api handler crashed:', err);
      if (!res.headersSent) sendText(res, 500, 'Internal error');
      else { try { res.end(); } catch (e) { /* ignore */ } }
    });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
    return;
  }
  const hit = resolveStatic(url.pathname);
  if (!hit) {
    sendText(res, 404, 'Not found');
    return;
  }
  const ext = path.extname(hit.file).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const isHtml = ext === '.html';
  res.statusCode = 200;
  res.setHeader('Content-Type', type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cache-Control', isHtml ? 'no-cache' : 'public, max-age=300');
  if (isHtml) {
    /* The app only talks to its own origin; inline scripts are not used on the live site. */
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: https://images.pexels.com https://videos.pexels.com; media-src 'self' https://videos.pexels.com; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self'; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'");
  }
  res.setHeader('Content-Length', hit.stat.size);
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(hit.file).on('error', function () { try { res.destroy(); } catch (e) { /* ignore */ } }).pipe(res);
});

/* warm the database and report what is backing it */
(async function () {
  try {
    const db = require('../api/_server/db');
    const handleDb = await db.getDb();
    console.log('[gather:dev] database ready:', handleDb.kind + (handleDb.provider && handleDb.provider !== handleDb.kind ? ' (' + handleDb.provider + ')' : ''));
  } catch (err) {
    console.error('[gather:dev] database not ready:', err.message);
  }
  server.listen(PORT, function () {
    console.log('[gather:dev] GATHER running at http://localhost:' + PORT);
  });
})();

function shutdown() {
  server.close(function () {
    closeDb().finally(function () { process.exit(0); });
  });
  setTimeout(function () { process.exit(0); }, 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
