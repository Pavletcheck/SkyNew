#!/usr/bin/env node
/* SkyNew — тесты наблюдаемости /metrics:
 * защита (токен/loopback/forwarded), валидные числа, отсутствие PII/секретов,
 * рост счётчиков по статусам/эндпоинтам (5xx/409/429), задержки, event-loop
 * lag, размеры сейвов/аналитики, свежесть бэкапа, uptime/память, а также
 * статическая проверка Caddyfile на блокировку публичного /metrics.
 *
 * Запуск: node tools/test_metrics_obs.js
 */
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { createPaymentsServer, normalizeConfig } = require('../server/payments.js');

const ROOT = path.join(__dirname, '..');
const APP_ID = '51234567';
const SECRET = 'metrics-test-secret';
const METRICS_TOKEN = 'metrics-secret-token-123';

let ok = 0;
let fail = 0;
function check(name, cond, info) {
  if (cond) { ok += 1; return; }
  fail += 1;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}
function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-metrics-')); }
function close(server) { return new Promise((resolve) => { try { server.close(() => resolve()); } catch (e) { resolve(); } }); }
function request(port, method, pathname, body, headers) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
    const req = http.request({
      host: '127.0.0.1', port, method, path: pathname,
      headers: Object.assign(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}, headers || {})
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = raw ? JSON.parse(raw) : null; } catch (e) { json = null; }
        resolve({ status: res.statusCode, headers: res.headers, json, raw });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return server.address().port;
}
function makeSave(name, rev) {
  return {
    v: 1, name: name, nextUid: 2,
    buildings: [{ uid: 1, type: 'citadel', x: 20, y: 20, level: 2 }],
    resources: { gold: 100, elixir: 100, dark: 0, gems: 10 },
    trophies: 100, xp: 10
  };
}
function isNum(v) { return typeof v === 'number' && Number.isFinite(v) && v >= 0; }

async function main() {
  /* ================= 1. Статическая проверка Caddyfile ================= */
  {
    const caddy = fs.readFileSync(path.join(ROOT, 'server', 'deploy', 'Caddyfile'), 'utf8');
    const idx = caddy.indexOf('/metrics');
    check('Caddyfile: /metrics заблокирован (404) и не входит в API-прокси',
      idx >= 0 && /respond\s+404/.test(caddy) &&
        !/@api[^\n]*\/metrics/.test(caddy) &&
        /@api[^\n]*\/health/.test(caddy),
      { idx });
    check('Caddyfile: /health остаётся проксируемым', /@api[^\n]*\/health/.test(caddy));
  }

  /* ================= 2. Конфиг: METRICS_TOKEN/BACKUP_DIR ================= */
  {
    const cfg = normalizeConfig({ METRICS_TOKEN: 'abc', BACKUP_DIR: 'relative/backups' });
    check('normalizeConfig: METRICS_TOKEN и BACKUP_DIR',
      cfg.metricsToken === 'abc' && path.isAbsolute(cfg.backupDir) &&
        cfg.backupDir.endsWith(path.join('relative', 'backups')));
  }

  /* ================= 3. /metrics с токеном ================= */
  const dataDir = tmpDir();
  const backupDir = tmpDir();
  const now = Date.now();
  const backupFile = path.join(backupDir, 'skynew-pay-20261218-043000.tar.gz');
  fs.writeFileSync(backupFile, 'backup-bytes');
  const backupTime = new Date(now - 60 * 1000);
  fs.utimesSync(backupFile, backupTime, backupTime);

  /* Создаём немного данных: сейв, аналитика, файлы Store. */
  fs.mkdirSync(path.join(dataDir, 'analytics'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'analytics', '2026-12-18.jsonl'),
    JSON.stringify({ ts: Date.now(), name: 'session_start', props: {} }) + '\n');
  fs.writeFileSync(path.join(dataDir, 'orders.json'), '{"version":1,"seq":0,"orders":{}}\n');
  fs.writeFileSync(path.join(dataDir, 'players.json'), '{"version":1,"players":{}}\n');

  const server = createPaymentsServer({
    PORT: '0', HOST: '127.0.0.1', DATA_DIR: dataDir,
    ALLOWED_ORIGINS: '*', VK_APP_ID: APP_ID, VK_APP_SECRET: SECRET,
    METRICS_TOKEN: METRICS_TOKEN, BACKUP_DIR: backupDir
  });
  const port = await listen(server);

  const noToken = await request(port, 'GET', '/metrics');
  check('/metrics: без токена -> 403', noToken.status === 403 && noToken.json &&
    noToken.json.ok === false, { status: noToken.status, json: noToken.json });
  const badToken = await request(port, 'GET', '/metrics', null, { 'X-Metrics-Token': 'wrong' });
  check('/metrics: неверный токен -> 403', badToken.status === 403, badToken.status);
  const forwarded = await request(port, 'GET', '/metrics', null, {
    'X-Metrics-Token': METRICS_TOKEN, 'X-Forwarded-For': '203.0.113.9', 'X-Real-IP': '203.0.113.9'
  });
  check('/metrics: с токеном (даже через proxy-заголовки) -> 200', forwarded.status === 200);
  const post = await request(port, 'POST', '/metrics', {}, { 'X-Metrics-Token': METRICS_TOKEN });
  check('/metrics: POST -> 405', post.status === 405);

  /* Регистрируем игрока и делаем запросы разных статусов. */
  const webPlayer = 'web:' + crypto.randomBytes(16).toString('hex');
  const webToken = crypto.randomBytes(32).toString('hex');
  await request(port, 'POST', '/save/register', { player: webPlayer, token: webToken });
  await request(port, 'POST', '/save/put', {
    player: webPlayer, token: webToken, rev: 0, save: makeSave('СекретноеИмя', 0)
  });
  const conflict = await request(port, 'POST', '/save/put', {
    player: webPlayer, token: webToken, rev: 0, save: makeSave('СекретноеИмя', 0)
  });
  check('подготовка: 409 conflict', conflict.status === 409);
  /* 500 через ошибку? /health 503 disk_low при MIN_FREE_MB большом — отдельный сервер;
     здесь проверим 5xx через /metrics на втором сервере. */
  /* 429: rate limit /time = 120/мин; шлём 121 запрос — многовато, но быстро.
     Вместо этого /pay/link limit 15 — 16 запросов. */
  let got429 = false;
  for (let i = 0; i < 18; i++) {
    const r = await request(port, 'POST', '/pay/link', { player: 'a'.repeat(32), sku: 'gems_80' });
    if (r.status === 429) { got429 = true; break; }
  }
  check('подготовка: 429 rate_limited получен', got429);

  await request(port, 'GET', '/health');
  await request(port, 'GET', '/time');
  await request(port, 'POST', '/save/name-check', {
    player: webPlayer, token: webToken, name: 'Другое'
  });

  const mRes = await request(port, 'GET', '/metrics', null, {
    Authorization: 'Bearer ' + METRICS_TOKEN
  });
  check('/metrics: 200 JSON, no-store', mRes.status === 200 && mRes.json && mRes.json.ok === true &&
    String(mRes.headers['cache-control'] || '').indexOf('no-store') >= 0, mRes.status);
  const m = mRes.json || {};
  check('/metrics: базовые поля uptime/memory/eventLoopLag',
    isNum(m.uptimeSeconds) && isNum(m.processUptimeSeconds) &&
      m.memory && isNum(m.memory.rssBytes) && isNum(m.memory.heapUsedBytes) &&
      m.eventLoopLagMs && isNum(m.eventLoopLagMs.last) && isNum(m.eventLoopLagMs.max) &&
      isNum(m.eventLoopLagMs.p95));
  check('/metrics: счётчики запросов растут (byStatus/byEndpoint, 403/409/429/5xx)',
    m.requests && m.requests.total >= 5 &&
      m.requests.byStatus['403'] >= 2 &&
      m.requests.byStatus['409'] >= 1 &&
      m.requests.byStatus['429'] >= 1 &&
      m.requests.byStatus['503'] >= 1 &&
      m.requests.errors5xx >= 1 &&
      m.requests.conflict409 >= 1 &&
      m.requests.rateLimited429 >= 1 &&
      m.requests.byEndpoint['/save/put'] &&
      m.requests.byEndpoint['/save/put'].total >= 2 &&
      m.requests.byEndpoint['/metrics'] &&
      !Object.keys(m.requests.byEndpoint).some((k) => /web:|vk:/.test(k)),
    m.requests);
  check('/metrics: гистограмма/перцентили задержек',
    m.latencyMs && m.latencyMs.count === m.requests.total &&
      isNum(m.latencyMs.avgMs) && isNum(m.latencyMs.p50Ms) && isNum(m.latencyMs.p95Ms) &&
      isNum(m.latencyMs.p99Ms) && Array.isArray(m.latencyMs.buckets) &&
      m.latencyMs.buckets.length > 0 &&
      m.latencyMs.buckets[m.latencyMs.buckets.length - 1].count === m.latencyMs.count,
    m.latencyMs);
  check('/metrics: облако/аналитика/данные',
    m.cloud && m.cloud.saves === 1 && m.cloud.bytes > 0 &&
      m.analytics && m.analytics.files === 1 && m.analytics.bytes > 0 &&
      m.data && m.data.files >= 2 && m.data.bytes > 0,
    { cloud: m.cloud, analytics: m.analytics, data: m.data });
  check('/metrics: свежесть бэкапа (lastBackupAt/backupAgeSeconds)',
    m.backup && m.backup.available === true &&
      typeof m.backup.lastBackupAt === 'string' && !Number.isNaN(Date.parse(m.backup.lastBackupAt)) &&
      isNum(m.backup.ageSeconds) && m.backup.ageSeconds >= 55 && m.backup.ageSeconds <= 180 &&
      m.lastBackupAt === m.backup.lastBackupAt &&
      isNum(m.backupAgeSeconds),
    m.backup);

  const rawMetrics = mRes.raw;
  check('/metrics: без PII/секретов/query (имя игрока, токен, player id, секрет)',
    rawMetrics.indexOf('СекретноеИмя') < 0 &&
      rawMetrics.indexOf(webPlayer) < 0 &&
      rawMetrics.indexOf(webPlayer.slice(4)) < 0 &&
      rawMetrics.indexOf(webToken) < 0 &&
      rawMetrics.indexOf(METRICS_TOKEN) < 0 &&
      rawMetrics.indexOf(SECRET) < 0 &&
      rawMetrics.indexOf('?') < 0,
    { len: rawMetrics.length });

  /* Счётчики растут после дополнительного запроса. */
  const beforeTotal = m.requests.total;
  await request(port, 'GET', '/time');
  const m2 = (await request(port, 'GET', '/metrics', null, { 'X-Metrics-Token': METRICS_TOKEN })).json;
  check('/metrics: total и /time растут',
    m2.requests.total >= beforeTotal + 2 &&
      m2.requests.byEndpoint['/time'].total >= 2);

  await close(server);
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  try { fs.rmSync(backupDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }

  /* ================= 4. Без токена: только прямой loopback; 5xx счётчик ================= */
  const dataDir2 = tmpDir();
  const srv2 = createPaymentsServer({
    PORT: '0', HOST: '127.0.0.1', DATA_DIR: dataDir2,
    ALLOWED_ORIGINS: '*', VK_APP_ID: APP_ID, VK_APP_SECRET: SECRET,
    MIN_FREE_MB: '999999999999', BACKUP_DIR: path.join(dataDir2, 'no-backups')
  });
  const port2 = await listen(srv2);
  const local = await request(port2, 'GET', '/metrics');
  check('/metrics без токена: прямой loopback -> 200',
    local.status === 200 && local.json && local.json.ok === true, local.status);
  const proxied = await request(port2, 'GET', '/metrics', null, { 'X-Forwarded-For': '198.51.100.1' });
  check('/metrics без токена: с proxy-заголовком -> 403',
    proxied.status === 403, proxied.status);
  const health503 = await request(port2, 'GET', '/health');
  check('подготовка: 503 disk_low', health503.status === 503);
  const m3 = (await request(port2, 'GET', '/metrics')).json;
  check('/metrics: 5xx счётчик и byStatus["503"]',
    m3.requests.errors5xx >= 1 && m3.requests.byStatus['503'] >= 1,
    m3.requests);
  check('/metrics: недоступный каталог бэкапов -> backup.available=false',
    m3.backup && m3.backup.available === false && m3.lastBackupAt === null);
  await close(srv2);
  try { fs.rmSync(dataDir2, { recursive: true, force: true }); } catch (e) { /* ignore */ }

  console.log('test_metrics_obs: ' + ok + ' ok, ' + fail + ' fail');
  if (fail > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
