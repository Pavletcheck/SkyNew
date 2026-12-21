#!/usr/bin/env node
/* SkyNew — тесты серверных P0/P1 операций:
 *   - server/time.js (Москва UTC+3, день/ISO-неделя)
 *   - /health (запись DATA_DIR, диск, кэш), /time, /leaderboard, /payments/status
 *   - kill switch VK/Web (раздельно, возвраты продолжают работать)
 *   - серверные события аналитики (purchase/refund/charge/subscription*)
 *   - /economy/* монтаж (503 при отсутствии модуля / делегирование)
 *   - tools/metrics.js (JSON и человекочитаемый вывод)
 *   - статические проверки deploy-скриптов/юнитов/документации
 *
 * Запуск: node tools/test_server_ops.js
 */
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const {
  createPaymentsServer,
  normalizeConfig,
  notificationSignature,
  prodamusSignature,
  flattenForm
} = require('../server/payments.js');
const { serverNow, serverDayKey, serverWeekKey } = require('../server/time.js');
const analytics = require('../server/analytics.js');

const ROOT = path.join(__dirname, '..');
const APP_ID = '51234567';
const SECRET = 'ops-vk-secret-0123456789';
const WEB_SECRET = 'ops-web-secret-abcdef';
const SUB_ID = 'ops-sub-1';

let ok = 0;
let fail = 0;

function check(name, cond, info) {
  if (cond) {
    ok += 1;
    return;
  }
  fail += 1;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
}

function mkTmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix || 'skynew-ops-'));
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function close(server) {
  return new Promise((resolve) => {
    if (!server) return resolve();
    try { server.close(() => resolve()); } catch (e) { resolve(); }
  });
}

function request(port, method, pathname, body, headers) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null
      : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
    const req = http.request({
      host: '127.0.0.1',
      port: port,
      method: method,
      path: pathname,
      headers: Object.assign(data ? {
        'Content-Type': 'application/json',
        'Content-Length': data.length
      } : {}, headers || {})
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = raw ? JSON.parse(raw) : null; } catch (e) { json = null; }
        resolve({
          status: res.statusCode,
          headers: res.headers,
          raw: raw,
          json: json
        });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

const cleanupDirs = [];
const cleanupServers = [];

async function startServer(options, dataDir) {
  const dir = dataDir || mkTmp('skynew-ops-');
  if (!dataDir) cleanupDirs.push(dir);
  const server = createPaymentsServer(Object.assign({
    PORT: '0',
    HOST: '127.0.0.1',
    DATA_DIR: dir,
    ALLOWED_ORIGINS: '*',
    VK_APP_ID: APP_ID,
    VK_APP_SECRET: SECRET
  }, options || {}));
  await listen(server);
  cleanupServers.push(server);
  return { server, port: server.address().port, dataDir: dir };
}

function vkBody(params, secret) {
  const body = new URLSearchParams();
  for (const key of Object.keys(params)) body.set(key, String(params[key]));
  body.set('sig', notificationSignature(params, secret || SECRET));
  return body.toString();
}

function postVk(port, params, secret) {
  return request(port, 'POST', '/vk/payments', vkBody(params, secret), {
    'Content-Type': 'application/x-www-form-urlencoded'
  });
}

function vkChange(extra) {
  return Object.assign({
    app_id: APP_ID,
    site: 'VK',
    version: '5.132',
    notification_type: 'order_status_change',
    item: 'gems_80',
    item_price: 15
  }, extra || {});
}

function postWebhook(port, data, secret) {
  return request(port, 'POST', '/pay/prodamus/webhook', flattenForm(data), {
    'Content-Type': 'application/x-www-form-urlencoded',
    'Sign': prodamusSignature(data, secret || WEB_SECRET)
  });
}

function readAnalyticsEvents(dir) {
  const adir = path.join(dir, 'analytics');
  const out = [];
  let files = [];
  try { files = fs.readdirSync(adir).filter((f) => /\.jsonl$/.test(f)); } catch (e) { return out; }
  for (const file of files) {
    let raw = '';
    try { raw = fs.readFileSync(path.join(adir, file), 'utf8'); } catch (e) { continue; }
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try { out.push(JSON.parse(line)); } catch (e) { /* ignore */ }
    }
  }
  return out;
}

function startFormServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('https://pay.example.test/ops-form');
    });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      cleanupServers.push(server);
      resolve('http://127.0.0.1:' + server.address().port);
    });
  });
}

async function main() {
  /* ================================================================ */
  /* 1. server/time.js                                                */
  /* ================================================================ */
  {
    const now = serverNow();
    check('time: serverNow() — текущее время', typeof now === 'number' &&
      Math.abs(now - Date.now()) < 5000, now);
    check('time: serverDayKey по Москве UTC+3 (полночь)',
      serverDayKey(Date.parse('2026-12-16T21:00:00Z')) === '2026-12-17' &&
      serverDayKey(Date.parse('2026-12-16T20:59:59Z')) === '2026-12-16');
    check('time: serverWeekKey ISO-неделя по Москве',
      serverWeekKey(Date.parse('2026-12-17T10:00:00Z')) === '2026-W51' &&
      serverWeekKey(Date.parse('2026-12-21T00:00:00+03:00')) === '2026-W52' &&
      /^\d{4}-W\d{2}$/.test(serverWeekKey(now)));
  }

  /* ================================================================ */
  /* 2. normalizeConfig: kill switch, MIN_FREE_MB, ANALYTICS_DISABLED */
  /* ================================================================ */
  {
    const norm = normalizeConfig({
      KILL_VK_PAYMENTS: '1',
      KILL_WEB_PAYMENTS: 'true',
      MIN_FREE_MB: '123',
      ANALYTICS_DISABLED: '1'
    });
    check('config: kill switch VK/Web, MIN_FREE_MB, ANALYTICS_DISABLED',
      norm.killVkPayments === true && norm.killWebPayments === true &&
        norm.minFreeMb === 123 && norm.analyticsEnabled === false,
      { killVk: norm.killVkPayments, killWeb: norm.killWebPayments,
        minFreeMb: norm.minFreeMb, analyticsEnabled: norm.analyticsEnabled });
    const def = normalizeConfig({});
    check('config: значения по умолчанию (платежи включены, 64 МБ, аналитика включена)',
      def.killVkPayments === false && def.killWebPayments === false &&
        def.minFreeMb === 64 && def.analyticsEnabled === true);
    const clanCfg = normalizeConfig({ CLANS_DISABLED: '1', CLAN_WAR_DISABLED: 'true' });
    const clanDef = normalizeConfig({});
    check('config: CLANS_DISABLED / CLAN_WAR_DISABLED (kill switch кланов)',
      clanCfg.clansDisabled === true && clanCfg.clanWarDisabled === true &&
        clanDef.clansDisabled === false && clanDef.clanWarDisabled === false,
      { on: [clanCfg.clansDisabled, clanCfg.clanWarDisabled],
        off: [clanDef.clansDisabled, clanDef.clanWarDisabled] });
  }

  const formBase = await startFormServer();

  /* ================================================================ */
  /* 3. /health: ok, disk_low, data_dir_unwritable, кэш              */
  /* ================================================================ */
  {
    const srv = await startServer({ MIN_FREE_MB: '0' });
    const okRes = await request(srv.port, 'GET', '/health');
    check('/health: нормальный DATA_DIR и MIN_FREE_MB=0 -> 200 {ok:true}',
      okRes.status === 200 && okRes.json && okRes.json.ok === true &&
        Object.keys(okRes.json).length === 1,
      { status: okRes.status, json: okRes.json });

    const low = await startServer({ MIN_FREE_MB: '999999999999' });
    const lowRes = await request(low.port, 'GET', '/health');
    check('/health: MIN_FREE_MB больше свободного места -> 503 disk_low',
      lowRes.status === 503 && lowRes.json && lowRes.json.ok === false &&
        lowRes.json.error === 'disk_low' &&
        typeof lowRes.json.freeMb === 'number' &&
        lowRes.json.minFreeMb === 999999999999,
      { status: lowRes.status, json: lowRes.json });

    const bad = await startServer({});
    const blocker = path.join(bad.dataDir, '..', path.basename(bad.dataDir) + '-blocker');
    fs.writeFileSync(blocker, 'not a directory');
    cleanupDirs.push(blocker);
    bad.server.config.dataDir = blocker;
    const badRes = await request(bad.port, 'GET', '/health');
    check('/health: DATA_DIR не пишется -> 503 data_dir_unwritable',
      badRes.status === 503 && badRes.json && badRes.json.ok === false &&
        badRes.json.error === 'data_dir_unwritable',
      { status: badRes.status, json: badRes.json });

    /* Кэш результата: после успешного ответа смена dataDir в течение 5 с
       не должна менять ответ (не спамим проверками диска). */
    bad.server.config.dataDir = bad.dataDir;
    const cachedRes = await request(bad.port, 'GET', '/health');
    check('/health: результат кэшируется (~5 c)', cachedRes.status === 503 &&
      cachedRes.json && cachedRes.json.error === 'data_dir_unwritable',
      { status: cachedRes.status, json: cachedRes.json });
  }

  /* ================================================================ */
  /* 4. /time, /leaderboard, /economy/*, /payments/status            */
  /* ================================================================ */
  {
    const srv = await startServer({});
    const timeRes = await request(srv.port, 'GET', '/time');
    check('/time: 200 {ok, now, dayKey, weekKey} и no-store',
      timeRes.status === 200 && timeRes.json && timeRes.json.ok === true &&
        typeof timeRes.json.now === 'number' &&
        Math.abs(timeRes.json.now - Date.now()) < 5000 &&
        timeRes.json.dayKey === serverDayKey(timeRes.json.now) &&
        timeRes.json.weekKey === serverWeekKey(timeRes.json.now) &&
        String(timeRes.headers['cache-control'] || '').indexOf('no-store') >= 0,
      timeRes.json);

    const cloudDir = path.join(srv.dataDir, 'cloud');
    for (let i = 1; i <= 55; i++) {
      const playerId = crypto.createHash('sha256').update('lb-player-' + i).digest('hex').slice(0, 32);
      const record = {
        version: 1,
        player: 'web:' + playerId,
        rev: 1,
        updated_at: new Date().toISOString(),
        delivered: {},
        revoked: {},
        save: {
          v: 1,
          name: i === 1 ? 'X'.repeat(50) : 'Игрок' + i,
          buildings: [{ uid: 1, type: 'citadel', x: 20, y: 20, level: 1 + (i % 10) }],
          nextUid: 2,
          resources: { gold: 100, elixir: 50, dark: 10, gems: 5 },
          trophies: i === 1 ? 5000 : 1000 - i,
          xp: i
        }
      };
      fs.writeFileSync(path.join(cloudDir, 'lb-' + i + '.json'), JSON.stringify(record));
    }
    /* Битое/неразумное сохранение не должно попасть в лидерборд. */
    fs.writeFileSync(path.join(cloudDir, 'lb-invalid.json'), JSON.stringify({
      version: 1, player: 'web:' + 'f'.repeat(32), rev: 1, delivered: {}, revoked: {},
      save: {
        v: 1, name: 'Читер',
        buildings: [{ uid: 1, type: 'citadel', x: 1, y: 1, level: 1 }],
        nextUid: 2, resources: { gold: 0, elixir: 0, dark: 0, gems: 0 },
        trophies: -5, xp: 0
      }
    }));
    const lbRes = await request(srv.port, 'GET', '/leaderboard');
    const players = lbRes.json && lbRes.json.players;
    check('/leaderboard: 200 top-50, публичные поля, no-store',
      lbRes.status === 200 && lbRes.json && lbRes.json.ok === true &&
        typeof lbRes.json.updatedAt === 'string' &&
        !Number.isNaN(Date.parse(lbRes.json.updatedAt)) &&
        Array.isArray(players) && players.length === 50 &&
        String(lbRes.headers['cache-control'] || '').indexOf('no-store') >= 0,
      { status: lbRes.status, count: players && players.length });
    check('/leaderboard: сортировка, имена <=32, лиги, без player/token/ключей',
      !!players && players[0].rank === 1 && players[0].name === 'X'.repeat(32) &&
        players[0].name.length === 32 && players[0].trophies === 5000 &&
        players[0].league === 'Легенды небес' &&
        players[49].rank === 50 && players[49].name === 'Игрок50' &&
        players[49].trophies === 950 &&
        players.every((p) => Object.keys(p).sort().join(',') ===
          'cosmetics,league,name,rank,th,trophies,xp') &&
        lbRes.raw.indexOf('"player"') < 0 && lbRes.raw.indexOf('web:') < 0 &&
        lbRes.raw.indexOf('Читер') < 0 && lbRes.raw.indexOf('tokens') < 0,
      players && { first: players[0], last: players[49] });

    /* /economy/*: если server/economy.js уже есть — делегируем, иначе 503. */
    let economyPresent = false;
    try {
      const econ = require('../server/economy.js');
      economyPresent = !!(econ && typeof econ.handleEconomyRequest === 'function');
    } catch (e) { economyPresent = false; }
    const econRes = await request(srv.port, 'GET', '/economy/nonexistent-ops-check');
    if (economyPresent) {
      check('/economy/*: модуль есть — маршрут делегирован (не 503 not_available)',
        !(econRes.status === 503 && econRes.json && econRes.json.error === 'not_available'),
        { status: econRes.status, json: econRes.json });
    } else {
      check('/economy/*: без server/economy.js -> 503 not_available',
        econRes.status === 503 && econRes.json && econRes.json.ok === false &&
          econRes.json.error === 'not_available',
        { status: econRes.status, json: econRes.json });
    }
  }

  /* ================================================================ */
  /* 5. Kill switch VK и Web раздельно                               */
  /* ================================================================ */
  {
    /* VK kill: новые chargeable не начисляются, refunded работает, web — жив. */
    const vkKill = await startServer({
      KILL_VK_PAYMENTS: '1',
      PUBLIC_URL: 'https://pay.example.test',
      PRODAMUS_FORM_URL: formBase,
      PRODAMUS_SECRET: WEB_SECRET,
      PRODAMUS_SUBSCRIPTION_ID: SUB_ID
    });
    const st1 = await request(vkKill.port, 'GET', '/payments/status');
    check('/payments/status (VK kill): vk=false, web=true, no-store',
      st1.status === 200 && st1.json && st1.json.ok === true &&
        st1.json.vk === false && st1.json.web === true &&
        String(st1.headers['cache-control'] || '').indexOf('no-store') >= 0,
      st1.json);

    const blockedVk = await postVk(vkKill.port, vkChange({
      status: 'chargeable', user_id: '601', receiver_id: '601', order_id: '710001'
    }));
    check('VK kill: chargeable -> 200 с error-полем, заказ не создан',
      blockedVk.status === 200 && blockedVk.json && blockedVk.json.error &&
        typeof blockedVk.json.error.error_code === 'number' &&
        blockedVk.json.response === undefined &&
        vkKill.server.store.orders.orders['710001'] === undefined &&
        vkKill.server.store.getBalance('601') === 0,
      blockedVk.json);

    /* Уже существующий заказ (создан до kill) возвращается штатно. */
    const seeded = vkKill.server.store.charge({
      order_id: '710002', user_id: '602', item: 'gems_80',
      notification_type: 'order_status_change'
    });
    check('VK kill: сид существующего заказа начислен', !!seeded.order &&
      vkKill.server.store.getBalance('602') === 80);
    const refundVk = await postVk(vkKill.port, vkChange({
      status: 'refunded', user_id: '602', receiver_id: '602', order_id: '710002'
    }));
    check('VK kill: refunded по-прежнему обрабатывается и откатывает баланс',
      refundVk.status === 200 && refundVk.json && refundVk.json.response &&
        refundVk.json.response.order_id === 710002 &&
        vkKill.server.store.getBalance('602') === 0 &&
        vkKill.server.store.orders.orders['710002'].status === 'refunded',
      refundVk.json);

    const linkUnderVkKill = await request(vkKill.port, 'POST', '/pay/link',
      { player: '1'.repeat(32), sku: 'gems_80' });
    check('VK kill не блокирует web: /pay/link -> 200',
      linkUnderVkKill.status === 200 && linkUnderVkKill.json &&
        linkUnderVkKill.json.ok === true && /^https?:\/\//.test(linkUnderVkKill.json.url || ''),
      linkUnderVkKill.json);

    /* Web kill: /pay/link -> 503 payments_disabled; webhook/refund и VK живы. */
    const webKill = await startServer({
      KILL_WEB_PAYMENTS: '1',
      PUBLIC_URL: 'https://pay.example.test',
      PRODAMUS_FORM_URL: formBase,
      PRODAMUS_SECRET: WEB_SECRET,
      PRODAMUS_SUBSCRIPTION_ID: SUB_ID
    });
    const st2 = await request(webKill.port, 'GET', '/payments/status');
    check('/payments/status (Web kill): vk=true, web=false',
      st2.status === 200 && st2.json && st2.json.ok === true &&
        st2.json.vk === true && st2.json.web === false, st2.json);

    const blockedLink = await request(webKill.port, 'POST', '/pay/link',
      { player: '2'.repeat(32), sku: 'gems_80' });
    check('Web kill: /pay/link -> 503 payments_disabled',
      blockedLink.status === 503 && blockedLink.json && blockedLink.json.ok === false &&
        blockedLink.json.error === 'payments_disabled', blockedLink.json);

    const webPlayer = '3'.repeat(32);
    const webToken = crypto.randomBytes(32).toString('hex');
    const reg = await request(webKill.port, 'POST', '/save/register',
      { player: 'web:' + webPlayer, token: webToken });
    check('Web kill: регистрация web-игрока', reg.status === 200 && reg.json.ok === true);
    webKill.server.store.webPending('web-kill-1', {
      player: webPlayer, sku: 'gems_80', kind: 'gems', created_at: new Date().toISOString()
    });
    const whSuccess = await postWebhook(webKill.port, {
      order_id: 'kill-web-order-1',
      order_num: 'web-kill-1',
      payment_status: 'success',
      _param_player: webPlayer
    });
    check('Web kill: webhook успешного уже созданного платежа принимается',
      whSuccess.status === 200 && whSuccess.raw.trim() === 'success' &&
        webKill.server.store.web.orders['kill-web-order-1'] &&
        webKill.server.store.web.orders['kill-web-order-1'].status === 'chargeable',
      { status: whSuccess.status, raw: whSuccess.raw });
    const whRefund = await postWebhook(webKill.port, {
      order_id: 'kill-web-order-1',
      order_num: 'web-kill-1',
      payment_status: 'refunded',
      _param_player: webPlayer
    });
    check('Web kill: refunded webhook принимается и помечает заказ refunded',
      whRefund.status === 200 && whRefund.raw.trim() === 'success' &&
        webKill.server.store.web.orders['kill-web-order-1'].status === 'refunded',
      { status: whRefund.status, raw: whRefund.raw });
    const purchases = await request(webKill.port, 'GET',
      '/pay/purchases?player=' + webPlayer + '&token=' + webToken);
    check('Web kill: /pay/purchases работает',
      purchases.status === 200 && purchases.json && purchases.json.ok === true &&
        purchases.json.orders.some((o) => o.order_id === 'kill-web-order-1' &&
          o.status === 'refunded'),
      purchases.json);

    const vkUnderWebKill = await postVk(webKill.port, vkChange({
      status: 'chargeable', user_id: '603', receiver_id: '603', order_id: '710010'
    }));
    check('Web kill не блокирует VK: chargeable начисляет 80 алмазов',
      vkUnderWebKill.status === 200 && vkUnderWebKill.json.response &&
        vkUnderWebKill.json.response.order_id === 710010 &&
        webKill.server.store.getBalance('603') === 80,
      vkUnderWebKill.json);
  }

  /* ================================================================ */
  /* 6. Серверные события аналитики                                  */
  /* ================================================================ */
  {
    const anSrv = await startServer({
      PUBLIC_URL: 'https://pay.example.test',
      PRODAMUS_FORM_URL: formBase,
      PRODAMUS_SECRET: WEB_SECRET,
      PRODAMUS_SUBSCRIPTION_ID: SUB_ID
    });
    const vkCharge = await postVk(anSrv.port, vkChange({
      status: 'chargeable', user_id: '701', receiver_id: '701', order_id: '720001'
    }));
    const vkRefund = await postVk(anSrv.port, vkChange({
      status: 'refunded', user_id: '701', receiver_id: '701', order_id: '720001'
    }));
    check('analytics: VK chargeable/refunded 200', vkCharge.status === 200 &&
      vkRefund.status === 200);

    const player = '4'.repeat(32);
    const token = crypto.randomBytes(32).toString('hex');
    await request(anSrv.port, 'POST', '/save/register', { player: 'web:' + player, token });
    anSrv.server.store.webPending('web-an-1', {
      player, sku: 'gems_80', kind: 'gems', created_at: new Date().toISOString()
    });
    const webOk = await postWebhook(anSrv.port, {
      order_id: 'an-order-1',
      order_num: 'web-an-1',
      payment_status: 'success',
      _param_player: player
    });
    const webRef = await postWebhook(anSrv.port, {
      order_id: 'an-order-1',
      order_num: 'web-an-1',
      payment_status: 'refunded',
      _param_player: player
    });
    check('analytics: Prodamus webhook success/refund 200',
      webOk.raw.trim() === 'success' && webRef.raw.trim() === 'success',
      { ok: webOk.raw, ref: webRef.raw });

    /* Подписка: первое списание + деактивация. */
    anSrv.server.store.webPending('web-an-sub', {
      player, sku: 'sub_sky', kind: 'subscription', created_at: new Date().toISOString()
    });
    const subPay = await postWebhook(anSrv.port, {
      order_id: 'an-sub-order-1',
      order_num: 'web-an-sub',
      payment_status: 'success',
      _param_player: player,
      subscription: { id: SUB_ID, payment_num: '1', date_next_payment: '2027-01-12' }
    });
    const subStop = await postWebhook(anSrv.port, {
      order_id: 'an-sub-order-2',
      order_num: 'web-an-sub-2',
      payment_status: 'success',
      _param_player: player,
      subscription: { id: SUB_ID, action_code: 'deactivation' }
    });
    check('analytics: подписка активирована/выключена (200 success)',
      subPay.raw.trim() === 'success' && subStop.raw.trim() === 'success');
    const cancelRes = await request(anSrv.port, 'POST', '/pay/subscription/cancel',
      { player, token });
    check('analytics: /pay/subscription/cancel 200',
      cancelRes.status === 200 && cancelRes.json && cancelRes.json.ok === true);

    const events = readAnalyticsEvents(anSrv.dataDir).filter((e) => e.cid === 'server');
    const names = events.map((e) => e.name);
    check('analytics: purchase/refund/charge в дневном JSONL (cid=server, sid=server)',
      names.includes('purchase') && names.includes('refund') && names.includes('charge') &&
        events.every((e) => e.sid === 'server'),
      { names: names });
    const vkPurchase = events.find((e) => e.name === 'purchase' && e.props.channel === 'vk');
    const vkRefundEv = events.find((e) => e.name === 'refund' && e.props.channel === 'vk' &&
      e.props.sku === 'gems_80');
    const webChargeEv = events.find((e) => e.name === 'charge' && e.props.channel === 'web' &&
      e.props.sku === 'gems_80');
    check('analytics: поля событий (sku/gems/channel/currency, без секретов)',
      !!vkPurchase && vkPurchase.props.sku === 'gems_80' && vkPurchase.props.gems === 80 &&
        vkPurchase.props.currency === 'votes' &&
        !!vkRefundEv && vkRefundEv.props.gems === 80 &&
        !!webChargeEv && webChargeEv.props.gems === 80 &&
        webChargeEv.props.currency === 'rub' &&
        names.includes('subscription_activate') && names.includes('subscription_cancel'));
    const rawAnalytics = events.map((e) => JSON.stringify(e)).join('\n');
    check('analytics: секреты и ключ игрока не попали в файл',
      rawAnalytics.indexOf(SECRET) < 0 && rawAnalytics.indexOf(WEB_SECRET) < 0 &&
        rawAnalytics.indexOf(player) < 0);

    /* ANALYTICS_DISABLED=1: платежи работают, событий нет. */
    const disSrv = await startServer({ ANALYTICS_DISABLED: '1' });
    const disCharge = await postVk(disSrv.port, vkChange({
      status: 'chargeable', user_id: '702', receiver_id: '702', order_id: '720101'
    }));
    const disRefund = await postVk(disSrv.port, vkChange({
      status: 'refunded', user_id: '702', receiver_id: '702', order_id: '720101'
    }));
    check('analytics disabled: chargeable/refunded работают, файлы не создаются',
      disCharge.status === 200 && disCharge.json.response &&
        disRefund.status === 200 && disRefund.json.response &&
        !fs.existsSync(path.join(disSrv.dataDir, 'analytics')),
      { charge: disCharge.json, refund: disRefund.json });

    /* Недоступный каталог аналитики (analytics — файл): платёж не падает. */
    const brokenDir = mkTmp('skynew-ops-broken-');
    cleanupDirs.push(brokenDir);
    fs.writeFileSync(path.join(brokenDir, 'analytics'), 'blocker');
    const brokenSrv = await startServer({}, brokenDir);
    const brokenCharge = await postVk(brokenSrv.port, vkChange({
      status: 'chargeable', user_id: '703', receiver_id: '703', order_id: '720102'
    }));
    check('analytics недоступна: платёж всё равно начисляется (warning, не 500)',
      brokenCharge.status === 200 && brokenCharge.json.response &&
        brokenCharge.json.response.order_id === 720102 &&
        brokenSrv.server.store.getBalance('703') === 80 &&
        fs.statSync(path.join(brokenDir, 'analytics')).isFile(),
      brokenCharge.json);

    /* appendServerEvent напрямую: неизвестное имя отклоняется, ошибка не бросает. */
    check('analytics: appendServerEvent отклоняет неизвестное имя',
      analytics.appendServerEvent({ dataDir: mkTmp() }, 'not_allowed_name', {}) === false);
  }

  /* ================================================================ */
  /* 7. tools/metrics.js                                             */
  /* ================================================================ */
  {
    const mdir = mkTmp('skynew-ops-metrics-');
    cleanupDirs.push(mdir);
    fs.mkdirSync(path.join(mdir, 'analytics'), { recursive: true });
    fs.mkdirSync(path.join(mdir, 'cloud'), { recursive: true });
    const lines = [
      { ts: 1765900000000, name: 'session_start', cid: 'a'.repeat(32), sid: '1'.repeat(16), props: {} },
      { ts: 1765900001000, name: 'purchase', cid: 'server', sid: 'server', props: { channel: 'vk', gems: 80 } },
      { ts: 1765900002000, name: 'purchase', cid: 'server', sid: 'server', props: { channel: 'vk', gems: 80 } },
      { ts: 1765900003000, name: 'refund', cid: 'server', sid: 'server', props: { channel: 'web', gems: 80 } }
    ];
    fs.writeFileSync(path.join(mdir, 'analytics', '2026-12-17.jsonl'),
      lines.map((l) => JSON.stringify(l)).join('\n') + '\n{broken json\n');
    fs.writeFileSync(path.join(mdir, 'orders.json'), JSON.stringify({
      version: 1, seq: 2, orders: {
        '9001': { order_id: 9001, user_id: 1, item: 'gems_80', gems: 80, price: 15, status: 'chargeable' },
        '9002': { order_id: 9002, user_id: 2, item: 'gems_240', gems: 240, price: 39, status: 'refunded' }
      }
    }));
    fs.writeFileSync(path.join(mdir, 'web.json'), JSON.stringify({
      version: 1,
      orders: {
        'w1': { order_id: 'w1', player: 'p', item: 'gems_80', gems: 80, status: 'chargeable' },
        'w2': { order_id: 'w2', player: 'p', item: 'sub_sky', gems: 300, status: 'refunded' }
      },
      pending: {},
      subscriptions: { p: { active: true, plan: 'sub_sky' } }
    }));
    fs.writeFileSync(path.join(mdir, 'players.json'), JSON.stringify({
      version: 1, players: { '1': { vk_user_id: 1, balance: 80 } }
    }));
    fs.writeFileSync(path.join(mdir, 'cloud', 'save1.json'), JSON.stringify({
      version: 1, player: 'web:' + 'b'.repeat(32), rev: 1, delivered: {}, revoked: {},
      save: {
        v: 1, name: 'Игрок',
        buildings: [{ uid: 1, type: 'citadel', x: 1, y: 1, level: 1 }],
        nextUid: 2, resources: { gold: 0, elixir: 0, dark: 0, gems: 0 },
        trophies: 10, xp: 0
      }
    }));
    fs.writeFileSync(path.join(mdir, 'cloud', 'bad.json'), '{not json');

    const run = spawnSync(process.execPath,
      [path.join(__dirname, 'metrics.js'), '--dir', mdir, '--json'],
      { encoding: 'utf8' });
    let data = null;
    try { data = JSON.parse(run.stdout); } catch (e) { data = null; }
    check('metrics --json: exit 0, корректный JSON и агрегаты',
      run.status === 0 && !!data &&
        data.analytics.events === 4 && data.analytics.malformed === 1 &&
        data.analytics.byName.purchase === 2 && data.analytics.byName.refund === 1 &&
        data.analytics.activeClients === 1 &&
        data.vk.orders === 2 && data.vk.chargeable === 1 && data.vk.refunded === 1 &&
        data.vk.votesChargeable === 15 && data.vk.votesRefunded === 39 &&
        data.web.chargeable === 1 && data.web.refunded === 1 &&
        data.web.rubChargeable === 99 && data.web.rubRefunded === 249 &&
        data.web.subscriptionsActive === 1 &&
        data.cloud.valid === 1 && data.cloud.saves === 1 && data.cloud.malformed === 1 &&
        data.players.vk === 1,
      { status: run.status, stderr: run.stderr, data: data });

    const human = spawnSync(process.execPath,
      [path.join(__dirname, 'metrics.js'), '--dir', mdir], { encoding: 'utf8' });
    check('metrics (текст): читаемая сводка, без ключей/секретов',
      human.status === 0 && /Аналитика/.test(human.stdout) &&
        /VK \(голоса\)/.test(human.stdout) && /Prodamus/.test(human.stdout) &&
        human.stdout.indexOf('web:') < 0 && human.stdout.indexOf('secret') < 0,
      { status: human.status, out: human.stdout.slice(0, 500) });

    const missing = spawnSync(process.execPath,
      [path.join(__dirname, 'metrics.js'), '--dir', path.join(mdir, 'no-such-dir'), '--json'],
      { encoding: 'utf8' });
    check('metrics: отсутствующий каталог не роняет CLI',
      missing.status === 0 && JSON.parse(missing.stdout).analytics.events === 0);
  }

  /* /metrics: запросы /clan/* агрегируются в /clan/* (без player-ключей) */
  {
    const srv = await startServer({ MIN_FREE_MB: '0' });
    const clList = await request(srv.port, 'GET', '/clan/list?q=test');
    const clUnauth = await request(srv.port, 'POST', '/clan/state', {});
    await new Promise((r) => setTimeout(r, 20));
    const met = await request(srv.port, 'GET', '/metrics');
    const byEp = (met.json && met.json.requests && met.json.requests.byEndpoint) || {};
    const epClan = byEp['/clan/*'];
    const epList = byEp['/clan/list'];
    check('/metrics: запросы /clan/* и /clan/list учитываются в byEndpoint (без ключей)',
      clList.status === 200 && clList.json && clList.json.ok === true &&
        clUnauth.status === 403 &&
        met.status === 200 && met.json && met.json.ok === true &&
        !!epClan && epClan.total >= 1 && epClan.byStatus && epClan.byStatus['403'] >= 1 &&
        !!epList && epList.total >= 1 &&
        met.raw.indexOf('web:') < 0,
      { list: clList.status, unauth: clUnauth.status, metrics: met.status,
        epClan: epClan, epList: epList });
  }

  /* ================================================================ */
  /* 8. Статические проверки deploy/                               */
  /* ================================================================ */
  {
    const deploy = path.join(ROOT, 'server', 'deploy');
    const files = [
      'install.sh', 'backup.sh', 'restore_check.sh', 'healthcheck.sh',
      'Caddyfile', 'skynew-pay.service',
      'skynew-backup.service', 'skynew-backup.timer',
      'skynew-healthcheck.service', 'skynew-healthcheck.timer', 'README.md'
    ];
    check('deploy: все файлы на месте', files.every((f) => fs.existsSync(path.join(deploy, f))),
      files.filter((f) => !fs.existsSync(path.join(deploy, f))));
    check('ops: server/time.js, tools/metrics.js, server/README.md на месте',
      fs.existsSync(path.join(ROOT, 'server', 'time.js')) &&
      fs.existsSync(path.join(ROOT, 'tools', 'metrics.js')) &&
      fs.existsSync(path.join(ROOT, 'server', 'README.md')));

    const install = fs.readFileSync(path.join(deploy, 'install.sh'), 'utf8');
    check('install.sh: копирует все server/*.js (glob) со staging+rollback',
      /\$SRC_DIR"?\/\*\.js/.test(install) ||
        install.indexOf('"$SRC_DIR"/*.js') >= 0,
      'нет glob по server/*.js');
    check('install.sh: обязательные модули/будущий economy.js учтены',
      ['payments.js', 'cloud.js', 'pvp.js', 'analytics.js', 'time.js', 'economy.js']
        .every((name) => install.indexOf(name) >= 0));
    check('install.sh: staging .new-, бэкап .bak-, откат и установка ops-скриптов',
      install.indexOf('.new-$$') >= 0 && install.indexOf('.bak-') >= 0 &&
        install.indexOf('skynew-backup.sh') >= 0 &&
        install.indexOf('skynew-restore-check.sh') >= 0 &&
        install.indexOf('skynew-healthcheck.sh') >= 0 &&
        install.indexOf('enable --now skynew-healthcheck.timer') >= 0 &&
        install.indexOf('enable --now skynew-backup.timer') >= 0 &&
        install.indexOf('set -euo pipefail') >= 0);

    const backup = fs.readFileSync(path.join(deploy, 'backup.sh'), 'utf8');
    check('backup.sh: tar.gz, chmod 600, sha256, ротация, BACKUP_REMOTE, exit 1',
      backup.indexOf('set -euo pipefail') >= 0 &&
        backup.indexOf('tar -czf') >= 0 && backup.indexOf('chmod 600') >= 0 &&
        backup.indexOf('sha256sum') >= 0 && backup.indexOf('BACKUP_KEEP_DAYS') >= 0 &&
        backup.indexOf('BACKUP_REMOTE') >= 0 && backup.indexOf('rsync') >= 0 &&
        backup.indexOf('exit 1') >= 0 && backup.indexOf('/var/lib/skynew-pay') >= 0);

    const restore = fs.readFileSync(path.join(deploy, 'restore_check.sh'), 'utf8');
    check('restore_check.sh: --archive, sha256, распаковка в temp, JSON (node/python3), сводка',
      restore.indexOf('set -euo pipefail') >= 0 &&
        restore.indexOf('--archive') >= 0 && restore.indexOf('sha256sum -c') >= 0 &&
        restore.indexOf('mktemp -d') >= 0 && restore.indexOf('trap cleanup EXIT') >= 0 &&
        restore.indexOf('JSON.parse') >= 0 && restore.indexOf('python3') >= 0 &&
        restore.indexOf('orders.json') >= 0 && restore.indexOf('players.json') >= 0 &&
        restore.indexOf('web.json') >= 0 && restore.indexOf('cloud') >= 0 &&
        /rm -rf[^\n]*\/var\/lib\/skynew-pay/.test(restore) === false);

    const health = fs.readFileSync(path.join(deploy, 'healthcheck.sh'), 'utf8');
    check('healthcheck.sh: curl -fsS --max-time 5 /health, ALERT_WEBHOOK_URL JSON text, exit 1',
      health.indexOf('set -euo pipefail') >= 0 &&
        health.indexOf('curl -fsS --max-time') >= 0 &&
        health.indexOf('http://127.0.0.1:8787/health') >= 0 &&
        health.indexOf('ALERT_WEBHOOK_URL') >= 0 &&
        health.indexOf('\\"text\\"') >= 0 && health.indexOf('exit 1') >= 0);

    const bTimer = fs.readFileSync(path.join(deploy, 'skynew-backup.timer'), 'utf8');
    const hTimer = fs.readFileSync(path.join(deploy, 'skynew-healthcheck.timer'), 'utf8');
    const bSvc = fs.readFileSync(path.join(deploy, 'skynew-backup.service'), 'utf8');
    const hSvc = fs.readFileSync(path.join(deploy, 'skynew-healthcheck.service'), 'utf8');
    check('timers: backup 04:30 Persistent, healthcheck каждые 5 минут Persistent',
      bTimer.indexOf('04:30:00') >= 0 && bTimer.indexOf('Persistent=true') >= 0 &&
        hTimer.indexOf('*:0/5') >= 0 && hTimer.indexOf('Persistent=true') >= 0 &&
        bTimer.indexOf('skynew-backup.service') >= 0 &&
        hTimer.indexOf('skynew-healthcheck.service') >= 0 &&
        bSvc.indexOf('/usr/local/sbin/skynew-backup.sh') >= 0 &&
        hSvc.indexOf('/usr/local/sbin/skynew-healthcheck.sh') >= 0);

    const caddy = fs.readFileSync(path.join(deploy, 'Caddyfile'), 'utf8');
    const paymentsSrc = fs.readFileSync(path.join(ROOT, 'server', 'payments.js'), 'utf8');
    check('Caddyfile: проксирует /time /leaderboard /leaderboard/* /pvp/* /clan/* /payments/* /economy/*',
      caddy.indexOf('/time') >= 0 && caddy.indexOf('/leaderboard') >= 0 &&
        caddy.indexOf('/leaderboard/*') >= 0 && caddy.indexOf('/pvp/*') >= 0 &&
        caddy.indexOf('/clan/*') >= 0 && caddy.indexOf('/payments/*') >= 0 &&
        caddy.indexOf('/economy/*') >= 0);
    check('payments.js: /clan/* в нормализации метрик и роутинге кланов',
      paymentsSrc.indexOf("'/clan/*'") >= 0 &&
        paymentsSrc.indexOf("'/clan/'") >= 0 &&
        paymentsSrc.indexOf("require('./clans.js')") >= 0);
    check('Caddyfile: sw.js/manifest no-cache, PWA-файлы кешируются',
      /@sw path \/sw\.js/.test(caddy) && /header @sw Cache-Control "no-cache"/.test(caddy) &&
        /@manifest path \/manifest\.webmanifest/.test(caddy) &&
        /header @manifest Cache-Control "no-cache"/.test(caddy) &&
        /@pwafiles path \/assets\/pwa\/\*/.test(caddy));
    check('Caddyfile: лог редактирует query (format filter -> request>uri query: token/sign/sig)',
      /format filter\s*\{/.test(caddy) && /wrap json/.test(caddy) &&
        /request>uri query\s*\{/.test(caddy) &&
        /delete token/.test(caddy) && /delete sign/.test(caddy) &&
        /delete sig/.test(caddy) && /delete signature/.test(caddy));

    const deployDoc = fs.readFileSync(path.join(deploy, 'README.md'), 'utf8');
    const serverDoc = fs.readFileSync(path.join(ROOT, 'server', 'README.md'), 'utf8');
    const docText = deployDoc + '\n' + serverDoc;
    check('README: задокументированы backup/offsite, таймеры, kill switch, /time, /leaderboard, /payments/status, /health',
      ['BACKUP_REMOTE', 'skynew-backup.timer', 'skynew-healthcheck.timer',
        'KILL_VK_PAYMENTS', 'KILL_WEB_PAYMENTS', '/time', '/leaderboard',
        '/payments/status', 'disk_low', 'data_dir_unwritable'].every((k) =>
        docText.indexOf(k) >= 0));
    check('clans: clans.js устанавливается (glob server/*.js), описан в доках; бэкапы/restore проверяют clans/**',
      install.indexOf('"$SRC_DIR"/*.js') >= 0 &&
        docText.indexOf('clans.js') >= 0 && docText.indexOf('DATA_DIR/clans') >= 0 &&
        docText.indexOf('/clan/') >= 0 &&
        docText.indexOf('CLANS_DISABLED') >= 0 && docText.indexOf('CLAN_WAR_DISABLED') >= 0 &&
        backup.indexOf('clans/') >= 0 && restore.indexOf('clans') >= 0);
  }

  /* ================================================================ */
  /* Итог / очистка                                                   */
  /* ================================================================ */
  for (const s of cleanupServers) await close(s);
  for (const d of cleanupDirs) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }

  console.log('итого: ' + ok + ' ok, ' + fail + ' fail');
  if (fail > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  for (const s of cleanupServers) { try { s.close(); } catch (e) { /* ignore */ } }
  process.exit(1);
});
