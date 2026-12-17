#!/usr/bin/env node
/* Тесты облачных сейвов: ревизии, токен сайта, подпись ВК, выдача покупок. */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const { CloudStore, handleCloudRequest, launchSignature } = require('../server/cloud.js');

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

function hex(bytes) {
  return crypto.randomBytes(bytes).toString('hex');
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function makeSave(gems) {
  return {
    v: 1,
    nextUid: 2,
    buildings: [
      { uid: 1, type: 'townhall', x: 20, y: 20, level: 1, upTo: null, upEnd: null }
    ],
    resources: { gems: gems == null ? 100 : gems, gold: 1000, elixir: 0, dark: 0 },
    gemOrders: {}
  };
}

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-cloud-'));
}

function listen(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

function request(port, method, pathname, body, headers) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
    const req = http.request({
      host: '127.0.0.1', port, method, path: pathname,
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
        resolve({ status: res.statusCode, json, raw });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function main() {
  /* ---------- хранилище и покупки ---------- */
  const dir = tmpDir();
  const player = 'web:' + hex(16);
  const token = hex(32);
  const orders = [];
  const pending = {
    list: function (playerKey) {
      return playerKey === player ? orders : [];
    }
  };
  const cloud = new CloudStore({ dir, pending });

  check('регистрация сайта', cloud.register(player, token).ok);
  check('повторная регистрация тем же токеном', cloud.register(player, token).ok);
  check('чужой токен отклонён', cloud.register(player, hex(32)).error === 'token_mismatch');
  check('неизвестный игрок не авторизуется', cloud.authWeb('web:' + hex(16), token).error === 'not_registered');

  check('пустой сейв', cloud.get(player).save === null && cloud.get(player).rev === 0);

  const first = cloud.put(player, 0, makeSave(100));
  check('первый put', first.ok && first.rev === 1 && first.credited === 0, first);
  check('конфликт старой ревизии', cloud.put(player, 0, makeSave(100)).error === 'conflict');
  check('битая ревизия', cloud.put(player, -1, makeSave(100)).error === 'bad_rev');
  check('не объект сейва', cloud.put(player, 1, []).error === 'save_must_be_object');
  check('нет зданий', cloud.put(player, 1, { v: 'x', resources: {} }).error === 'save_missing_buildings');

  orders.push({ order_id: 'o1', gems: 80, status: 'chargeable' });
  orders.push({ order_id: 'o2', gems: 20, status: 'refunded' });
  const withGems = cloud.get(player);
  check('покупка начислена сервером', withGems.save.resources.gems === 180 && withGems.credited === 80, {
    gems: withGems.save.resources.gems, credited: withGems.credited
  });
  check('ревизия выросла после начисления', withGems.rev === 2, withGems.rev);
  check('id заказа в gemOrders', withGems.save.gemOrders.o1 != null);
  const again = cloud.get(player);
  check('повторно не начислено', again.save.resources.gems === 180 && again.credited === 0);
  check('возвратный заказ не начислен', again.save.gemOrders.o2 == null);

  /* Клиент присылает сейв без gemOrders — серверный журнал не даёт начислить снова. */
  const stripped = withGems.save;
  stripped.gemOrders = {};
  const strippedPut = cloud.put(player, again.rev, stripped);
  check('put без gemOrders не дублирует покупку',
    strippedPut.ok && strippedPut.credited === 0 && strippedPut.rev === 3, strippedPut);
  const after = cloud.get(player);
  check('баланс не вырос', after.save.resources.gems === 180, after.save.resources.gems);

  const wrong = cloud.put(player, 2, makeSave(100));
  check('конфликт после ревизии', wrong.error === 'conflict' && wrong.rev === 3, wrong);

  /* ---------- лимит размера ---------- */
  const big = makeSave(100);
  big.padding = 'x'.repeat(600 * 1024);
  check('слишком большой сейв', cloud.put(player, 3, big).error === 'save_too_large');

  /* ---------- перезапуск ---------- */
  const restarted = new CloudStore({ dir, pending });
  check('сейв пережил перезапуск', restarted.get(player).save.resources.gems === 180);

  /* ---------- подпись ВК ---------- */
  const secret = 'test-vk-secret';
  const vkParams = { vk_app_id: '54902168', vk_user_id: '777', vk_platform: 'web' };
  const signed = Object.assign({}, vkParams, { sign: launchSignature(vkParams, secret) });
  const vkStore = new CloudStore({ dir: tmpDir(), pending });
  check('VK подпись принята', vkStore.authVk(signed, '54902168', secret).ok);
  check('VK чужая подпись отклонена', vkStore.authVk(Object.assign({}, signed, { sign: 'bad' }), '54902168', secret).error === 'bad_sign');
  check('VK чужой app_id отклонён', vkStore.authVk(signed, '1', secret).error === 'bad_app');

  /* ---------- HTTP-маршруты ---------- */
  const httpDir = tmpDir();
  const httpPlayer = 'web:' + hex(16);
  const httpToken = hex(32);
  const httpOrders = [{ order_id: 'http-1', gems: 40, status: 'chargeable' }];
  const httpCloud = new CloudStore({
    dir: httpDir,
    pending: { list: (key) => key === httpPlayer ? httpOrders : [] }
  });
  const config = { appId: '54902168', appSecret: secret };

  const server = await listen((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    handleCloudRequest(req, res, url, config, httpCloud, {}).then((handled) => {
      if (!handled) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end('{"ok":false,"error":"not_found"}');
      }
    }).catch((err) => {
      res.writeHead(err && err.statusCode ? err.statusCode : 500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'error' }));
    });
  });
  const port = server.address().port;

  const reg = await request(port, 'POST', '/save/register', { player: httpPlayer, token: httpToken });
  check('HTTP register', reg.status === 200 && reg.json.ok === true, reg);

  const getEmpty = await request(port, 'GET',
    '/save/get?player=' + encodeURIComponent(httpPlayer) + '&token=' + httpToken);
  check('HTTP get пустой', getEmpty.status === 200 && getEmpty.json.save === null, getEmpty.json);

  const save1 = makeSave(100);
  const put1 = await request(port, 'POST', '/save/put',
    { player: httpPlayer, token: httpToken, rev: 0, save: save1 });
  check('HTTP put с покупкой', put1.status === 200 && put1.json.ok && put1.json.credited === 40, put1.json);

  const get1 = await request(port, 'GET',
    '/save/get?player=' + encodeURIComponent(httpPlayer) + '&token=' + httpToken);
  check('HTTP get с балансом', get1.status === 200 && get1.json.save.resources.gems === 140, get1.json);

  const conflict = await request(port, 'POST', '/save/put',
    { player: httpPlayer, token: httpToken, rev: 0, save: makeSave(100) });
  check('HTTP 409', conflict.status === 409 && conflict.json.error === 'conflict', conflict);

  const badToken = await request(port, 'GET',
    '/save/get?player=' + encodeURIComponent(httpPlayer) + '&token=' + hex(32));
  check('HTTP чужой токен', badToken.status === 403 && badToken.json.error === 'token_mismatch', badToken);

  /* ---------- /save/verify: проверка кода восстановления ---------- */
  const verifyOk = await request(port, 'POST', '/save/verify',
    { player: httpPlayer, token: httpToken });
  check('HTTP verify ok', verifyOk.status === 200 && verifyOk.json.ok === true &&
    Object.keys(verifyOk.json).length === 1, verifyOk);

  const verifyBadToken = await request(port, 'POST', '/save/verify',
    { player: httpPlayer, token: hex(32) });
  check('HTTP verify чужой токен -> 403',
    verifyBadToken.status === 403 && verifyBadToken.json.ok === false &&
    verifyBadToken.json.error === 'token_mismatch', verifyBadToken);

  const missingPlayer = 'web:' + hex(16);
  const verifyMissing = await request(port, 'POST', '/save/verify',
    { player: missingPlayer, token: hex(32) });
  check('HTTP verify неизвестный игрок -> 404',
    verifyMissing.status === 404 && verifyMissing.json.ok === false &&
    verifyMissing.json.error === 'not_registered', verifyMissing);
  check('verify не создаёт аккаунт',
    httpCloud.tokens.players[missingPlayer] === undefined);

  const verifyBadFormat = await request(port, 'POST', '/save/verify',
    { player: 'not-a-player', token: 'zzz' });
  check('HTTP verify неверный формат -> 400',
    verifyBadFormat.status === 400 && verifyBadFormat.json.ok === false &&
    verifyBadFormat.json.error === 'bad_player', verifyBadFormat);

  const verifyBadTokenFormat = await request(port, 'POST', '/save/verify',
    { player: httpPlayer, token: 'zzz' });
  check('HTTP verify неверный формат токена -> 400',
    verifyBadTokenFormat.status === 400 && verifyBadTokenFormat.json.error === 'bad_token',
    verifyBadTokenFormat);

  const verifyGet = await request(port, 'GET', '/save/verify');
  check('HTTP verify GET -> 405', verifyGet.status === 405, verifyGet);

  const verifyNoPlayer = await request(port, 'POST', '/save/verify',
    { token: httpToken });
  check('HTTP verify без player -> 400', verifyNoPlayer.status === 400, verifyNoPlayer);

  const vkPath = '/save/get?vk_app_id=54902168&vk_user_id=777&vk_platform=web&sign=' +
    encodeURIComponent(launchSignature(vkParams, secret));
  const vkGet = await request(port, 'GET', vkPath);
  check('HTTP VK get', vkGet.status === 200 && vkGet.json.ok === true, vkGet.json);

  const vkPutSave = makeSave(100);
  const vkPut = await request(port, 'POST', '/save/put', Object.assign({
    rev: 0, save: vkPutSave
  }, signed));
  check('HTTP VK put', vkPut.status === 200 && vkPut.json.rev === 1, vkPut.json);

  const badVk = await request(port, 'GET',
    '/save/get?vk_app_id=54902168&vk_user_id=777&sign=bad');
  check('HTTP VK плохая подпись', badVk.status === 403 && badVk.json.error === 'bad_sign', badVk);

  await close(server);

  /* ---------- сквозной тест: webhook Prodamus → облачный сейв ---------- */
  const { createPaymentsServer, prodamusSignature, flattenForm } = require('../server/payments.js');
  const payDir = tmpDir();
  const gamePlayer = hex(16);
  const saveToken = hex(32);
  const cloudPlayer = 'web:' + gamePlayer;
  const prodamusSecret = 'prodamus-test-secret';
  const payServer = createPaymentsServer({
    PORT: 0,
    HOST: '127.0.0.1',
    DATA_DIR: payDir,
    PUBLIC_URL: 'https://skynew.space',
    ALLOWED_ORIGINS: '*',
    PRODAMUS_FORM_URL: 'https://skynew.payform.ru/',
    PRODAMUS_SECRET: prodamusSecret,
    VK_APP_ID: '54902168',
    VK_APP_SECRET: secret
  });
  await new Promise((resolve) => payServer.listen(0, '127.0.0.1', resolve));
  const payPort = payServer.address().port;

  const payReg = await request(payPort, 'POST', '/save/register', {
    player: cloudPlayer, token: saveToken
  });
  check('payments: регистрация облачного игрока', payReg.status === 200 && payReg.json.ok, payReg.json);

  const orderNum = 'web-test-1';
  payServer.store.webPending(orderNum, { player: gamePlayer, sku: 'gems_80', kind: 'gems' });

  const webhookData = {
    date: '2026-12-13T10:00:00+03:00',
    order_id: 'prodamus-order-1',
    order_num: orderNum,
    domain: 'skynew.payform.ru',
    sum: '99.00',
    currency: 'rub',
    customer_phone: '',
    customer_email: 'player@example.com',
    customer_extra: gamePlayer,
    _param_player: gamePlayer,
    payment_type: 'Пластиковая карта',
    commission: '3.5',
    commission_sum: '3.5',
    attempt: '1',
    products: [{ name: '80 алмазов', price: '99.00', quantity: '1', sku: 'gems_80', sum: '99.00' }],
    payment_status: 'success',
    payment_status_description: 'Успешная оплата',
    payment_init: 'manual'
  };
  const webhookSign = prodamusSignature(webhookData, prodamusSecret);
  const webhookBody = new URLSearchParams(flattenForm(webhookData)).toString();
  const webhookRes = await request(payPort, 'POST', '/pay/prodamus/webhook', webhookBody, {
    'Content-Type': 'application/x-www-form-urlencoded',
    'Sign': webhookSign
  });
  check('payments: webhook принят', webhookRes.status === 200 && webhookRes.raw === 'success', {
    status: webhookRes.status, raw: webhookRes.raw
  });

  const purchases = await request(payPort, 'GET',
    '/pay/purchases?player=' + gamePlayer + '&token=' + saveToken);
  check('payments: заказ виден', purchases.json && purchases.json.ok &&
    purchases.json.orders.length === 1 && purchases.json.orders[0].gems === 80, purchases.json);

  const purchasesNoToken = await request(payPort, 'GET', '/pay/purchases?player=' + gamePlayer);
  check('payments: /pay/purchases без токена -> 403',
    purchasesNoToken.status === 403 && purchasesNoToken.json.ok === false, purchasesNoToken.json);

  const purchasesBadToken = await request(payPort, 'POST', '/pay/purchases', {
    player: gamePlayer, token: hex(32)
  });
  check('payments: /pay/purchases с чужим токеном -> 403',
    purchasesBadToken.status === 403, purchasesBadToken.json);

  const saveWithPurchase = makeSave(100);
  const putPaid = await request(payPort, 'POST', '/save/put', {
    player: cloudPlayer, token: saveToken, rev: 0, save: saveWithPurchase
  });
  check('payments: покупка вплавлена в сейв',
    putPaid.status === 200 && putPaid.json.credited === 80, putPaid.json);

  const getPaid = await request(payPort, 'GET',
    '/save/get?player=' + encodeURIComponent(cloudPlayer) + '&token=' + saveToken);
  check('payments: сейв с покупкой', getPaid.status === 200 &&
    getPaid.json.save.resources.gems === 180 && getPaid.json.save.gemOrders['prodamus-order-1'] != null,
    getPaid.json);

  const getAgain = await request(payPort, 'GET',
    '/save/get?player=' + encodeURIComponent(cloudPlayer) + '&token=' + saveToken);
  check('payments: повторно не начислено',
    getAgain.json.save.resources.gems === 180 && getAgain.json.credited === 0, getAgain.json);

  /* VK launch auth (правила 1.2.2). */
  const vkAuthParams = { vk_app_id: '54902168', vk_user_id: '777', vk_platform: 'web' };
  const vkAuthQuery = new URLSearchParams(vkAuthParams);
  vkAuthQuery.set('sign', launchSignature(vkAuthParams, secret));
  const vkAuthOk = await request(payPort, 'GET', '/vk/auth?' + vkAuthQuery.toString());
  check('VK auth: подпись принята', vkAuthOk.status === 200 && vkAuthOk.json.ok === true, vkAuthOk.json);
  const vkAuthBad = await request(payPort, 'GET',
    '/vk/auth?vk_app_id=54902168&vk_user_id=777&sign=bad');
  check('VK auth: плохая подпись отклонена',
    vkAuthBad.status === 403 && vkAuthBad.json.error === 'invalid_sign', vkAuthBad.json);

  /* Проверка мусорных значений сейва (правила 1.2.3). */
  const badSave = JSON.parse(JSON.stringify(getAgain.json.save));
  badSave.resources.gems = -5;
  const badPut = await request(payPort, 'POST', '/save/put', {
    player: cloudPlayer, token: saveToken, rev: getAgain.json.rev, save: badSave
  });
  check('save: отрицательные алмазы отклонены',
    badPut.status === 400 && badPut.json.error === 'save_bad_resources', badPut.json);

  /* Удаление данных по требованию (правила 1.1.10). */
  const del = await request(payPort, 'POST', '/save/delete', {
    player: cloudPlayer, token: saveToken
  });
  check('delete: данные удалены', del.status === 200 && del.json.ok === true, del.json);
  const afterDelete = await request(payPort, 'GET',
    '/save/get?player=' + encodeURIComponent(cloudPlayer) + '&token=' + saveToken);
  check('delete: сейв и токен недоступны', afterDelete.status === 403 &&
    afterDelete.json.error === 'not_registered', afterDelete.json);
  /* После удаления токен недействителен, поэтому /pay/purchases вернёт 403.
     Обезличивание проверяем через Store напрямую (auth не ослабляем). */
  const purchasesAfter = await request(payPort, 'GET',
    '/pay/purchases?player=' + gamePlayer + '&token=' + saveToken);
  check('delete: purchases после удаления недоступны',
    purchasesAfter.status === 403, purchasesAfter.json);
  check('delete: покупки обезличены', payServer.store.webListOrders(gamePlayer).length === 0,
    payServer.store.webListOrders(gamePlayer));

  await close(payServer);
  try { fs.rmSync(payDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }

  /* ---------- итог ---------- */
  console.log('итого: ' + ok + ' ok, ' + fail + ' fail');
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  try { fs.rmSync(httpDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  if (fail > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
