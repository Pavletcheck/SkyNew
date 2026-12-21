#!/usr/bin/env node
/* SkyNew — локальный стенд: статика из dist + API на том же origin.
 *
 * Запуск (из корня проекта):
 *   node tools/build_release.js --out dist
 *   node tools/dev_server.js
 *   открыть http://127.0.0.1:8091/
 *
 * Зачем: js/config.js на localhost отправляет /save, /pvp, /pay и /e
 * на текущий origin. Этот сервер проксирует их в server/payments.js,
 * поэтому локальная игра не пишет в боевую базу и не трогает прод.
 *
 * Данные лежат в server/data-local (в .gitignore), платежи выключены
 * в клиенте для localhost.
 */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createPaymentsServer } = require('../server/payments.js');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const LOCAL_DATA = path.join(ROOT, 'server', 'data-local');
const STATIC_PORT = Number(process.env.DEV_PORT || 8091);
const API_PORT = Number(process.env.API_PORT || 8787);
const HOST = '127.0.0.1';

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('Нет dist/index.html. Сначала соберите релиз:');
  console.error('  node tools/build_release.js --out dist --allow-large');
  process.exit(1);
}

fs.mkdirSync(LOCAL_DATA, { recursive: true });

const api = createPaymentsServer({
  PORT: String(API_PORT),
  HOST: HOST,
  DATA_DIR: LOCAL_DATA,
  PUBLIC_URL: 'http://' + HOST + ':' + STATIC_PORT,
  ALLOWED_ORIGINS: '*',
  VK_APP_ID: process.env.VK_APP_ID || '',
  VK_APP_SECRET: process.env.VK_APP_SECRET || '',
  PRODAMUS_SECRET: process.env.PRODAMUS_SECRET || '',
  PRODAMUS_FORM_URL: process.env.PRODAMUS_FORM_URL || ''
});

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

const API_PREFIXES = ['/vk/', '/tg/', '/pay/', '/save/', '/pvp/', '/clan/', '/economy/', '/static/'];
const API_EXACT = ['/e', '/health', '/time', '/leaderboard', '/leaderboard/me', '/payments/status'];

function isApi(urlPath) {
  if (API_EXACT.indexOf(urlPath) >= 0) return true;
  for (const p of API_PREFIXES) if (urlPath.indexOf(p) === 0) return true;
  return false;
}

function proxyApi(req, res) {
  const headers = Object.assign({}, req.headers, {
    host: HOST + ':' + API_PORT,
    'x-real-ip': HOST
  });
  const up = http.request({
    host: HOST,
    port: API_PORT,
    method: req.method,
    path: req.url,
    headers: headers
  }, (upRes) => {
    res.writeHead(upRes.statusCode || 502, upRes.headers);
    upRes.pipe(res);
  });
  up.on('error', (err) => {
    if (res.headersSent) return;
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'api_offline', detail: String(err && err.message || err) }));
  });
  req.pipe(up);
}

function safeJoin(root, urlPath) {
  let p = decodeURIComponent(urlPath.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const full = path.normalize(path.join(root, p));
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  return full;
}

function serveStatic(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('method not allowed');
    return;
  }
  const file = safeJoin(DIST, req.url.split('?')[0]);
  if (!file) {
    res.writeHead(403);
    res.end('forbidden');
    return;
  }
  fs.stat(file, (err, st) => {
    if (!err && st.isFile()) return sendFile(file, st, res);
    /* SPA-fallback: неизвестный путь отдаёт index.html. */
    const index = path.join(DIST, 'index.html');
    fs.stat(index, (e2, st2) => {
      if (e2) {
        res.writeHead(404);
        res.end('not found');
        return;
      }
      sendFile(index, st2, res);
    });
  });
}

function sendFile(file, st, res) {
  const ext = path.extname(file).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const baseName = path.basename(file);
  const noCache = ext === '.html' || baseName === 'version.json' ||
    baseName === 'sw.js' || ext === '.webmanifest';
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': st.size,
    'Cache-Control': noCache ? 'no-cache' : 'public, max-age=60',
    'X-Robots-Tag': 'noindex'
  });
  fs.createReadStream(file).pipe(res);
}

const web = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (isApi(urlPath)) {
    proxyApi(req, res);
    return;
  }
  serveStatic(req, res);
});

api.once('error', (err) => {
  console.error('API не запустился:', err && err.message || err);
  process.exit(1);
});
api.listen(API_PORT, HOST, () => {
  web.listen(STATIC_PORT, HOST, () => {
    console.log('');
    console.log('  SkyNew локально: http://' + HOST + ':' + STATIC_PORT + '/');
    console.log('  API:            http://' + HOST + ':' + API_PORT + '/health');
    console.log('  Данные:         ' + LOCAL_DATA);
    console.log('  VK/Prodamus:    выключены (локальный режим)');
    console.log('');
    console.log('  Ctrl+C — остановить.');
  });
});

function shutdown() {
  try { api.close(); } catch (e) { /* ignore */ }
  try { web.close(); } catch (e) { /* ignore */ }
  setTimeout(() => process.exit(0), 300).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
