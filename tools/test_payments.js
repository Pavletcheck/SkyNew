#!/usr/bin/env node
/* SkyNew — тесты сервера платежей ВК (без внешних зависимостей).
 *
 * Запуск:
 *   node tools/test_payments.js
 *
 * Поднимает server/payments.js на свободном порту (listen(0)) с временным
 * DATA_DIR, прогоняет get_item, подписи, chargeable/refunded, идемпотентность,
 * возвраты, /vk/purchases и /health.
 */
'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createPaymentsServer, normalizeConfig, CATALOG, launchSignature, notificationSignature: serverNotificationSignature } = require('../server/payments.js');

const APP_ID = '51234567';
const SECRET = 'test-secret-key-0123456789';
const PUBLIC_URL = 'https://pay.example.test';

const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

/* ------------------------------------------------------------------ */
/* Подписи (независимая реализация по докам VK)                        */
/* ------------------------------------------------------------------ */

function notificationSignature(params, secret) {
  const keys = Object.keys(params).filter((key) => key !== 'sig').sort();
  return crypto.createHash('md5')
    .update(keys.map((key) => key + '=' + params[key]).join('') + secret, 'utf8')
    .digest('hex');
}

function signLaunchQuery(params, secret) {
  const keys = Object.keys(params).sort();
  const base = keys.map((key) => key + '=' + encodeURIComponent(params[key])).join('&');
  const sign = crypto.createHmac('sha256', secret)
    .update(base, 'utf8')
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return base + '&sign=' + sign;
}

/* ------------------------------------------------------------------ */
/* Окружение                                                           */
/* ------------------------------------------------------------------ */

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skyname-payments-'));
const config = {
  VK_APP_ID: APP_ID,
  VK_APP_SECRET: SECRET,
  PUBLIC_URL,
  PORT: '0',
  DATA_DIR: dataDir,
  ALLOWED_ORIGINS: '*'
};

let server = null;
let baseUrl = '';

function listen() {
  return new Promise((resolve, reject) => {
    server = createPaymentsServer(config);
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      baseUrl = 'http://127.0.0.1:' + address.port;
      resolve();
    });
  });
}

function close() {
  return new Promise((resolve) => {
    if (!server) return resolve();
    server.close(() => resolve());
    server = null;
  });
}

async function request(urlPath, options) {
  const res = await fetch(baseUrl + urlPath, options);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (err) { /* не JSON */ }
  return { status: res.status, headers: res.headers, text, json };
}

function paymentBody(params, options) {
  const opts = options || {};
  const body = new URLSearchParams();
  for (const key of Object.keys(params)) body.set(key, String(params[key]));
  body.set('sig', opts.badSig ? '0'.repeat(32) : notificationSignature(params, SECRET));
  return body.toString();
}

async function postPayment(params, options) {
  return request('/vk/payments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: paymentBody(params, options)
  });
}

function notifyBase(extra) {
  return Object.assign({
    app_id: APP_ID,
    site: 'VK',
    version: '5.132'
  }, extra);
}

function launchParams(overrides) {
  return Object.assign({
    vk_access_token_settings: '',
    vk_app_id: APP_ID,
    vk_are_notifications_enabled: '1',
    vk_is_app_user: '1',
    vk_language: 'ru',
    vk_platform: 'desktop_web',
    vk_user_id: '10001'
  }, overrides || {});
}

async function purchases(userId, overrides) {
  const query = signLaunchQuery(launchParams(Object.assign({ vk_user_id: String(userId) }, overrides || {})), SECRET);
  return request('/vk/purchases?' + query);
}

/* ------------------------------------------------------------------ */
/* Тесты                                                               */
/* ------------------------------------------------------------------ */

test('GET /health -> {ok:true}', async () => {
  const res = await request('/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, { ok: true });
});

test('OPTIONS отвечает 204 и CORS-заголовками', async () => {
  const res = await request('/vk/payments', {
    method: 'OPTIONS',
    headers: { Origin: 'https://game.example.test' }
  });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.match(String(res.headers.get('access-control-allow-methods')), /POST/);
});

test('sign параметров запуска совпадает с эталоном из доков VK', () => {
  /* URL и sign из официального JS-примера:
     https://dev.vk.com/ru/development/launch/launch-params-sign */
  const url = 'https://example.com/?vk_user_id=494075&vk_app_id=6736218&vk_is_app_user=1' +
    '&vk_are_notifications_enabled=1&vk_language=ru&vk_access_token_settings=' +
    '&vk_platform=android&sign=htQFduJpLxz7ribXRZpDFUH-XEUhC9rBPTJkjUFEkRA';
  const result = launchSignature(new URL(url).searchParams, 'wvl68m4dR1UpLrVRli');
  assert.equal(result.ok, true);
  assert.equal(result.sign, 'htQFduJpLxz7ribXRZpDFUH-XEUhC9rBPTJkjUFEkRA');
});

test('sig уведомления: эталонный MD5 без разделителей', () => {
  const params = { app_id: '1', item: 'gems 80+', notification_type: 'get_item' };
  assert.equal(
    serverNotificationSignature(params, 's3cret'),
    '8e2b6b40cbddf46a728a03e2965c8ea9'
  );
});

test('createPaymentsServer принимает уже нормализованный конфиг (регрессия)', async () => {
  /* Баг: start() нормализовал env, а createPaymentsServer() нормализовал
     результат ещё раз — appSecret/appId становились пустыми. */
  const normalized = normalizeConfig({
    VK_APP_ID: '123',
    VK_APP_SECRET: 'secret',
    PUBLIC_URL: 'https://norm.example.test/',
    DATA_DIR: path.join(dataDir, 'normalized'),
    ALLOWED_ORIGINS: 'https://game.example.test'
  });

  assert.equal(normalized.appSecret, 'secret');
  assert.equal(normalized.appId, '123');

  const srv = createPaymentsServer(normalized);
  try {
    assert.equal(srv.config.appSecret, 'secret');
    assert.equal(srv.config.appId, '123');
    assert.equal(srv.config.allowedOrigins, 'https://game.example.test');
    assert.equal(srv.config.publicUrl, 'https://norm.example.test');

    await new Promise((resolve, reject) => {
      srv.once('error', reject);
      srv.listen(0, '127.0.0.1', resolve);
    });
    const port = srv.address().port;

    /* Реальный запрос должен пройти проверку подписи, а не получить 500
       «отсутствует VK_APP_SECRET». */
    const params = {
      app_id: '123',
      item: 'gems_80',
      notification_type: 'get_item',
      order_id: '1',
      receiver_id: '42',
      user_id: '42',
      version: '5.132',
      site: 'VK'
    };
    const body = new URLSearchParams(params);
    body.set('sig', notificationSignature(params, 'secret'));

    const res = await fetch('http://127.0.0.1:' + port + '/vk/payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.response.price, 15);
    assert.equal(json.response.photo_url, 'https://norm.example.test/static/gem.png');
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
});

test('get_item: все 4 набора, цены в голосах, title <= 48', async () => {
  for (const item of Object.values(CATALOG)) {
    const res = await postPayment(notifyBase({
      notification_type: 'get_item',
      item: item.id,
      user_id: 10001,
      receiver_id: 10001,
      order_id: 500000
    }));

    assert.equal(res.status, 200);
    assert.ok(res.json && res.json.response, 'ожидался response для ' + item.id);
    const r = res.json.response;
    assert.equal(r.item_id, item.id);
    assert.equal(r.price, item.price);
    assert.equal(r.discount, 0);
    assert.equal(r.expiration, 3600);
    assert.equal(r.photo_url, PUBLIC_URL + '/static/gem.png');
    assert.equal(typeof r.title, 'string');
    assert.ok(r.title.length > 0 && r.title.length <= 48, 'title <= 48: ' + r.title);
  }

  assert.equal(CATALOG.gems_80.price, 15);
  assert.equal(CATALOG.gems_240.price, 39);
  assert.equal(CATALOG.gems_600.price, 89);
  assert.equal(CATALOG.gems_1500.price, 199);
});

test('get_item_test и неизвестный товар -> error 20', async () => {
  const ok = await postPayment(notifyBase({
    notification_type: 'get_item_test',
    item: 'gems_600',
    user_id: 10001,
    receiver_id: 10001,
    order_id: 500001
  }));
  assert.equal(ok.status, 200);
  assert.equal(ok.json.response.price, 89);

  const bad = await postPayment(notifyBase({
    notification_type: 'get_item',
    item: 'gems_999999',
    user_id: 10001,
    receiver_id: 10001,
    order_id: 500002
  }));
  assert.equal(bad.status, 200);
  assert.equal(bad.json.error.error_code, 20);
  assert.equal(bad.json.response, undefined);
});

test('подпись: значения с пробелом и плюсом декодируются по-PHP', async () => {
  const res = await postPayment(notifyBase({
    notification_type: 'get_item',
    item: '80 алмазов + подарок',
    user_id: 10001,
    receiver_id: 10001,
    order_id: 500003
  }));
  /* Подпись верна -> дошли до каталога, товара нет -> 20 (а не 403). */
  assert.equal(res.status, 200);
  assert.equal(res.json.error.error_code, 20);
});

test('неверная подпись -> 403, error_code 10', async () => {
  const res = await postPayment(notifyBase({
    notification_type: 'get_item',
    item: 'gems_80',
    user_id: 10001,
    receiver_id: 10001,
    order_id: 500004
  }), { badSig: true });

  assert.equal(res.status, 403);
  assert.equal(res.json.error.error_code, 10);
});

test('неизвестный notification_type -> 400', async () => {
  const res = await postPayment(notifyBase({
    notification_type: 'something_else',
    item: 'gems_80',
    user_id: 10001,
    receiver_id: 10001,
    order_id: 500005
  }));
  assert.equal(res.status, 400);
  assert.equal(res.json.error.error_code, 11);
});

test('chargeable начисляет алмазы один раз', async () => {
  const payload = notifyBase({
    notification_type: 'order_status_change',
    status: 'chargeable',
    item: 'gems_80',
    item_price: 15,
    user_id: 10001,
    receiver_id: 10001,
    order_id: 900001,
    date: '1700000000'
  });

  const first = await postPayment(payload);
  assert.equal(first.status, 200);
  assert.equal(first.json.response.order_id, 900001);
  assert.ok(Number.isInteger(first.json.response.app_order_id) && first.json.response.app_order_id > 0);

  const after = await purchases(10001);
  assert.equal(after.status, 200);
  assert.equal(after.json.balance, 80);
  assert.equal(after.json.orders.length, 1);
  assert.deepEqual(after.json.orders[0], {
    order_id: 900001,
    item: 'gems_80',
    gems: 80,
    status: 'chargeable',
    created_at: after.json.orders[0].created_at
  });
});

test('повторный chargeable идемпотентен (тот же app_order_id, баланс не растёт)', async () => {
  const payload = notifyBase({
    notification_type: 'order_status_change',
    status: 'chargeable',
    item: 'gems_80',
    item_price: 15,
    user_id: 10001,
    receiver_id: 10001,
    order_id: 900001,
    date: '1700000000'
  });

  const before = await purchases(10001);
  const second = await postPayment(payload);
  assert.equal(second.status, 200);
  assert.equal(second.json.response.app_order_id, 1);

  const after = await purchases(10001);
  assert.equal(after.json.balance, before.json.balance);
  assert.equal(after.json.balance, 80);
  assert.equal(after.json.orders.length, 1);
});

test('refunded откатывает баланс и не уходит в минус', async () => {
  const payload = notifyBase({
    notification_type: 'order_status_change',
    status: 'refunded',
    item: 'gems_80',
    user_id: 10001,
    receiver_id: 10001,
    order_id: 900001
  });

  const first = await postPayment(payload);
  assert.equal(first.status, 200);
  assert.equal(first.json.response.order_id, 900001);
  assert.equal(first.json.response.app_order_id, 1);

  const after = await purchases(10001);
  assert.equal(after.json.balance, 0);
  assert.equal(after.json.orders[0].status, 'refunded');

  /* Повторный возврат не должен уводить баланс в минус. */
  const second = await postPayment(payload);
  assert.equal(second.status, 200);
  assert.equal(second.json.response.app_order_id, 1);

  const final = await purchases(10001);
  assert.equal(final.json.balance, 0);
});

test('refunded по неизвестному заказу: успех, баланс не меняется', async () => {
  const res = await postPayment(notifyBase({
    notification_type: 'order_status_change',
    status: 'refunded',
    item: 'gems_80',
    user_id: 10001,
    receiver_id: 10001,
    order_id: 999999
  }));
  assert.equal(res.status, 200);
  assert.equal(res.json.response.order_id, 999999);
  assert.ok(Number.isInteger(res.json.response.app_order_id) && res.json.response.app_order_id > 0);

  const after = await purchases(10001);
  assert.equal(after.json.balance, 0);
});

test('chargeable с неизвестным item -> error 20, без начисления', async () => {
  const res = await postPayment(notifyBase({
    notification_type: 'order_status_change',
    status: 'chargeable',
    item: 'gems_hacked',
    user_id: 10002,
    receiver_id: 10002,
    order_id: 900010
  }));
  assert.equal(res.status, 200);
  assert.equal(res.json.error.error_code, 20);

  const after = await purchases(10002);
  assert.equal(after.json.balance, 0);
  assert.equal(after.json.orders.length, 0);
});

test('/vk/purchases: верный sign отдаёт заказы и баланс', async () => {
  const res = await purchases(10001);
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.balance, 0);
  assert.equal(res.json.orders.length, 1);
});

test('/vk/purchases: неверный sign -> 403', async () => {
  const query = signLaunchQuery(launchParams({ vk_user_id: '10001' }), SECRET)
    .replace(/sign=[^&]+$/, 'sign=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  const res = await request('/vk/purchases?' + query);
  assert.equal(res.status, 403);
  assert.equal(res.json.ok, false);
  assert.equal(res.json.error, 'invalid_sign');
});

test('/vk/purchases: чужой vk_app_id -> 403', async () => {
  const res = await purchases(10001, { vk_app_id: '11111111' });
  assert.equal(res.status, 403);
  assert.equal(res.json.error, 'invalid_app');
});

test('/vk/purchases: подмена vk_user_id ломает sign', async () => {
  const query = signLaunchQuery(launchParams({ vk_user_id: '10001' }), SECRET)
    .replace('vk_user_id=10001', 'vk_user_id=10002');
  const res = await request('/vk/purchases?' + query);
  assert.equal(res.status, 403);
});

test('балансы пользователей изолированы', async () => {
  const res = await postPayment(notifyBase({
    notification_type: 'order_status_change',
    status: 'chargeable',
    item: 'gems_240',
    user_id: 10003,
    receiver_id: 10003,
    order_id: 900003
  }));
  assert.equal(res.status, 200);

  const third = await purchases(10003);
  assert.equal(third.json.balance, 240);

  const first = await purchases(10001);
  assert.equal(first.json.balance, 0);
});

test('GET /static/gem.png отдаёт PNG', async () => {
  const res = await fetch(baseUrl + '/static/gem.png');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  const bytes = Buffer.from(await res.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
});

test('POST /pay/subscription/cancel: без токена 403, владелец отменяет', async () => {
  const player = crypto.randomBytes(16).toString('hex');
  const token = crypto.randomBytes(32).toString('hex');
  const reg = await request('/save/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ player: 'web:' + player, token })
  });
  assert.equal(reg.status, 200);
  server.store.webSetSubscription(player, { active: true, next_payment: '2027-01-12' });

  const denied = await request('/pay/subscription/cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ player })
  });
  assert.equal(denied.status, 403);
  assert.equal(denied.json.error, 'unauthorized');

  const ok = await request('/pay/subscription/cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ player, token })
  });
  assert.equal(ok.status, 200);
  const data = ok.json;
  assert.equal(data.ok, true);
  assert.equal(data.subscription.active, false);
  assert.equal(server.store.webSubscription(player).active, false);
});

test('данные переживают перезапуск сервера', async () => {
  await close();
  await listen();

  const res = await purchases(10003);
  assert.equal(res.status, 200);
  assert.equal(res.json.balance, 240);
  assert.equal(res.json.orders.length, 1);
  assert.equal(res.json.orders[0].status, 'chargeable');
});

/* ------------------------------------------------------------------ */
/* Мини-раннер                                                         */
/* ------------------------------------------------------------------ */

async function main() {
  let passed = 0;
  const failed = [];

  try {
    await listen();

    for (const t of tests) {
      try {
        await t.fn();
        passed++;
        console.log('ok ' + passed + ' - ' + t.name);
      } catch (err) {
        failed.push({ name: t.name, err });
        console.error('not ok - ' + t.name);
        console.error('  ' + String(err && err.stack ? err.stack : err).replace(/\n/g, '\n  '));
      }
    }
  } finally {
    await close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }

  console.log('');
  console.log('итого: ' + passed + ' ok, ' + failed.length + ' fail');
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
