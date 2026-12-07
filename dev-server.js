'use strict';
// Local dev server (not used on Vercel): serves public/ and routes /api/*
// to the same handlers Vercel runs, applying the vercel.json rewrites.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const handlers = {
  '/api/health': require('./api/health'),
  '/api/auth-verify': require('./api/auth-verify'),
  '/api/agreements': require('./api/agreements'),
  '/api/agreement': require('./api/agreement'),
  '/api/agreement-confirm': require('./api/agreement-confirm'),
  '/api/payments-approve': require('./api/payments-approve'),
  '/api/payments-complete': require('./api/payments-complete'),
  '/api/payments-cancel': require('./api/payments-cancel'),
  '/api/preview-pay': require('./api/preview-pay'),
  '/api/verify': require('./api/verify'),
};

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

function rewrite(url) {
  let m = url.pathname.match(/^\/api\/agreements\/([^/]+)\/confirm$/);
  if (m) { url.searchParams.set('id', decodeURIComponent(m[1])); return '/api/agreement-confirm'; }
  m = url.pathname.match(/^\/api\/agreements\/([^/]+)$/);
  if (m) { url.searchParams.set('id', decodeURIComponent(m[1])); return '/api/agreement'; }
  m = url.pathname.match(/^\/api\/verify\/([^/]+)$/);
  if (m) { url.searchParams.set('id', decodeURIComponent(m[1])); return '/api/verify'; }
  return url.pathname;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const route = rewrite(url);
  if (handlers[route]) {
    req.url = route + (url.search || '');
    try { await handlers[route](req, res); }
    catch (e) { res.statusCode = 500; res.end(JSON.stringify({ error: e.message })); }
    return;
  }
  let file = url.pathname === '/' ? '/index.html' : url.pathname;
  if (!path.extname(file)) file += '.html';
  const fp = path.join(__dirname, 'public', file);
  if (!fp.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(fp)) {
    res.statusCode = 404; res.end('not found'); return;
  }
  res.setHeader('Content-Type', MIME[path.extname(fp)] || 'text/plain');
  res.end(fs.readFileSync(fp));
});

const port = process.env.PORT || 3314;
server.listen(port, () => console.log('ProofNote dev server on http://localhost:' + port));
