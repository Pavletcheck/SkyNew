#!/usr/bin/env node
/* SkyNew — тесты приёма платежей Prodamus (карты/СБП), без внешних зависимостей.
 *
 * Запуск:
 *   node tools/test_prodamus.js
 *
 * Поднимает server/payments.js на свободном порту с временным DATA_DIR и
 * фейковый Prodamus-form сервер, который возвращает ссылку и запоминает query.
 * Проверяет подпись, /pay/link, webhook, идемпотентность, подписку, test mode
 * и ответ 503 без конфига.
 */
'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const {
  createPaymentsServer,
  normalizeConfig,
  prodamusSignature,
  prodamusVerify,
  parseBracketForm,
  flattenForm
} = require('../server/payments.js');

const SECRET = 'prodamus-test-secret-0123456789';
const SUB_ID = 'sub-777';
const SYS = 'sys-123';
const PUBLIC_URL = 'https://pay.example.test';

const PLAYER1 = 'a'.repeat(32);
const PLAYER2 = 'b'.repeat(32);
const PLAYER3 = 'c'.repeat(32);

const TOKENS = {};
function tokenFor(player) {
  if (!TOKENS[player]) TOKENS[player] = crypto.randomBytes(32).toString('hex');
  return TOKENS[player];
}

const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

/* ------------------------------------------------------------------ */
/* Независимая реализация подписи Prodamus (по документации)           */
/* ------------------------------------------------------------------ */

function refSignature(data, secret) {
  const norm = (value) => {
    if (Array.isArray(value)) return value.map(norm);
    if (value !== null && typeof value === 'object') {
      const out = {};
      for (const key of Object.keys(value).sort()) out[key] = norm(value[key]);
      return out;
    }
    return value == null ? '' : String(value);
  };
  const json = JSON.stringify(norm(data)).replace(/\//g, '\\/');
  return crypto.createHmac('sha256', secret).update(json, 'utf8').digest('hex');
}

/* ------------------------------------------------------------------ */
/* Окружение                                                           */
/* ------------------------------------------------------------------ */

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skynew-prodamus-'));
const servers = {};

/* Фейковый Prodamus-form: запоминает query и отдаёт ссылку на оплату. */
const formRequests = [];
let formBase = '';

function startFormServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      formRequests.push(url.searchParams);
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('https://pay.example/abc');
    });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      formBase = 'http://127.0.0.1:' + server.address().port;
      servers.form = server;
      resolve();
    });
  });
}

function stopServer(entry) {
  return new Promise((resolve) => {
    if (!entry) return resolve();
    entry.close(() => resolve());
  });
}

async function startPayments(name, extra) {
  const server = createPaymentsServer(Object.assign({
    PORT: '0',
    DATA_DIR: path.join(dataDir, name),
    ALLOWED_ORIGINS: '*'
  }, extra));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  servers[name] = server;
  return {
    server,
    base: 'http://127.0.0.1:' + server.address().port
  };
}

function baseOf(name) {
  const server = servers[name];
  const address = server.address();
  return 'http://127.0.0.1:' + address.port;
}

async function requestJson(name, pathname, options) {
  const res = await fetch(baseOf(name) + pathname, options);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (err) { /* не JSON */ }
  return { status: res.status, text, json };
}

function postLink(name, player, sku) {
  return requestJson(name, '/pay/link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ player, sku })
  });
}

async function getPurchases(name, player) {
  return requestJson(name, '/pay/purchases', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ player: player, token: tokenFor(player) })
  });
}

function lastFormQuery() {
  return formRequests[formRequests.length - 1];
}

function webhookBody(data) {
  return flattenForm(data);
}

async function postWebhook(name, data, secret) {
  const body = webhookBody(data);
  const res = await fetch(baseOf(name) + '/pay/prodamus/webhook', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Sign': prodamusSignature(data, secret)
    },
    body
  });
  return { status: res.status, text: await res.text() };
}

/* ------------------------------------------------------------------ */
/* Тесты                                                               */
/* ------------------------------------------------------------------ */

test('подпись Prodamus: детерминирована, сортирует ключи, экранирует "/"', () => {
  const data = {
    urlReturn: 'https://pay.example.test/',
    order_id: 'web-1',
    products: [{ sku: 'gems_80', price: '99', name: '80 алмазов', quantity: '1' }]
  };

  const a = prodamusSignature(data, SECRET);
  const b = prodamusSignature({
    products: [{ sku: 'gems_80', price: '99', name: '80 алмазов', quantity: '1' }],
    order_id: 'web-1',
    urlReturn: 'https://pay.example.test/'
  }, SECRET);

  assert.equal(a, b, 'порядок ключей не должен влиять');
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, refSignature(data, SECRET), 'совпадает с независимой реализацией');
  assert.equal(prodamusVerify(data, a, SECRET), true);
  assert.equal(prodamusVerify(data, 'f'.repeat(64), SECRET), false);

  /* '/' внутри JSON должен стать '\/' — иначе подпись другая. */
  const plain = crypto.createHmac('sha256', SECRET)
    .update(JSON.stringify({ order_id: 'web-1', urlReturn: 'https://pay.example.test/' }), 'utf8')
    .digest('hex');
  const escaped = prodamusSignature({ order_id: 'web-1', urlReturn: 'https://pay.example.test/' }, SECRET);
  assert.notEqual(escaped, plain);

  /* Массивы сохраняют порядок. */
  assert.notEqual(
    prodamusSignature({ list: ['a', 'b'] }, SECRET),
    prodamusSignature({ list: ['b', 'a'] }, SECRET)
  );
});

test('parseBracketForm <-> flattenForm: вложенность, массивы, пустые значения', () => {
  const parsed = parseBracketForm(
    'order_num=web-1&products[0][sku]=gems_80&products[0][price]=99' +
    '&subscription[id]=sub-1&subscription[payment_num]=2&empty='
  );
  assert.deepEqual(parsed, {
    order_num: 'web-1',
    products: [{ sku: 'gems_80', price: '99' }],
    subscription: { id: 'sub-1', payment_num: '2' },
    empty: ''
  });

  assert.deepEqual(parseBracketForm('a[]=1&a[]=2'), { a: ['1', '2'] });

  const flat = flattenForm(parsed);
  assert.ok(flat.includes('products%5B0%5D%5Bsku%5D=gems_80'), 'bracket-ключи в query: ' + flat);
  assert.deepEqual(parseBracketForm(flat), parsed);
});

test('normalizeConfig: URL без хвостового слэша, флаг test mode', () => {
  const config = normalizeConfig({
    PRODAMUS_FORM_URL: 'https://skynew.payform.ru///',
    PRODAMUS_SECRET: ' secret ',
    PRODAMUS_SYS: SYS,
    PRODAMUS_SUBSCRIPTION_ID: SUB_ID,
    PRODAMUS_TEST_MODE: '1'
  });
  assert.equal(config.prodamusFormUrl, 'https://skynew.payform.ru');
  assert.equal(config.prodamusSecret, 'secret');
  assert.equal(config.prodamusSys, SYS);
  assert.equal(config.prodamusSubscriptionId, SUB_ID);
  assert.equal(config.prodamusTestMode, true);
  assert.equal(normalizeConfig({ PRODAMUS_TEST_MODE: '0' }).prodamusTestMode, false);
});

test('/pay/link: набор -> ссылка, подпись и параметры в query', async () => {
  const res = await postLink('main', PLAYER1, 'gems_80');
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.url, 'https://pay.example/abc');

  const q = lastFormQuery();
  assert.equal(q.get('do'), 'link');
  assert.equal(q.get('_param_player'), PLAYER1);
  assert.equal(q.get('customer_extra'), PLAYER1);
  assert.equal(q.get('products[0][sku]'), 'gems_80');
  assert.equal(q.get('products[0][price]'), '99');
  assert.equal(q.get('products[0][quantity]'), '1');
  assert.equal(q.get('currency'), 'rub');
  assert.equal(q.get('sys'), SYS);
  assert.equal(q.get('urlNotification'), PUBLIC_URL + '/pay/prodamus/webhook');
  assert.equal(q.get('urlSuccess'), PUBLIC_URL + '/?paid=1');
  assert.match(String(q.get('order_id')), /^web-[0-9a-z]+-[0-9a-f]{6}$/);
  assert.match(String(q.get('signature')), /^[0-9a-f]{64}$/);

  /* Подпись ссылки проверяется тем же алгоритмом, что и webhook. */
  const parsed = parseBracketForm(q.toString());
  const signature = parsed.signature;
  delete parsed.signature;
  assert.equal(prodamusVerify(parsed, signature, SECRET), true);

  const firstOrder = q.get('order_id');
  const again = await postLink('main', PLAYER1, 'gems_80');
  assert.equal(again.status, 200);
  assert.notEqual(lastFormQuery().get('order_id'), firstOrder, 'order_id должен быть новым');
});

test('/pay/link: подписка передаёт subscription, а не products', async () => {
  const res = await postLink('main', PLAYER2, 'sub_sky');
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);

  const q = lastFormQuery();
  assert.equal(q.get('subscription'), SUB_ID);
  assert.equal(q.get('products[0][sku]'), null);
  assert.equal(q.get('currency'), null);
  assert.equal(q.get('_param_player'), PLAYER2);
});

test('webhook: успех начисляет алмазы, повтор идемпотентен', async () => {
  /* Для набора берём order_id из последней ссылки gems_80 (плеер 1). */
  const link = await postLink('main', PLAYER1, 'gems_80');
  assert.equal(link.status, 200);
  const orderId = lastFormQuery().get('order_id');

  const payload = {
    order_id: orderId,
    order_num: orderId,
    payment_status: 'success',
    _param_player: PLAYER1,
    customer_extra: PLAYER1
  };

  const first = await postWebhook('main', payload, SECRET);
  assert.equal(first.status, 200);
  assert.equal(first.text.trim(), 'success');

  let purchases = await getPurchases('main', PLAYER1);
  assert.equal(purchases.status, 200);
  const own = purchases.json.orders.filter((o) => o.order_id === orderId);
  assert.equal(own.length, 1);
  assert.equal(own[0].item, 'gems_80');
  assert.equal(own[0].gems, 80);
  assert.equal(own[0].status, 'chargeable');

  const second = await postWebhook('main', payload, SECRET);
  assert.equal(second.status, 200);

  purchases = await getPurchases('main', PLAYER1);
  const after = purchases.json.orders.filter((o) => o.order_id === orderId);
  assert.equal(after.length, 1, 'повторный webhook не должен создавать второй заказ');
  assert.equal(after[0].gems, 80);
});

test('webhook: неверная подпись -> 400', async () => {
  const link = await postLink('main', PLAYER1, 'gems_240');
  assert.equal(link.status, 200);
  const orderId = lastFormQuery().get('order_id');

  const payload = {
    order_id: orderId,
    order_num: orderId,
    payment_status: 'success',
    _param_player: PLAYER1
  };

  const res = await postWebhook('main', payload, SECRET + 'wrong');
  assert.equal(res.status, 400);
});

test('webhook: order_canceled -> 200 без начисления', async () => {
  const link = await postLink('main', PLAYER1, 'gems_600');
  assert.equal(link.status, 200);
  const orderId = lastFormQuery().get('order_id');

  const before = await getPurchases('main', PLAYER1);

  const res = await postWebhook('main', {
    order_id: orderId,
    order_num: orderId,
    payment_status: 'order_canceled',
    _param_player: PLAYER1
  }, SECRET);
  assert.equal(res.status, 200);
  assert.equal(res.text.trim(), 'success');

  const after = await getPurchases('main', PLAYER1);
  assert.equal(after.json.orders.length, before.json.orders.length);
});

test('/pay/purchases: заказ chargeable, subscription null', async () => {
  const res = await getPurchases('main', PLAYER1);
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.subscription, null);
  assert.ok(res.json.orders.length >= 1);

  const gems = res.json.orders.find((o) => o.item === 'gems_80');
  assert.ok(gems);
  assert.deepEqual(Object.keys(gems).sort(), ['created_at', 'gems', 'item', 'order_id', 'status']);
  assert.equal(gems.gems, 80);
  assert.equal(gems.status, 'chargeable');

  const bad = await getPurchases('main', 'not-hex');
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error, 'invalid_player');
});

test('подписка: первое списание 300, продление 200', async () => {
  const link = await postLink('main', PLAYER2, 'sub_sky');
  assert.equal(link.status, 200);
  const orderId = lastFormQuery().get('order_id');

  const first = await postWebhook('main', {
    order_id: orderId,
    order_num: orderId,
    payment_status: 'success',
    _param_player: PLAYER2,
    subscription: {
      id: SUB_ID,
      payment_num: '1',
      date_next_payment: '2027-01-12'
    }
  }, SECRET);
  assert.equal(first.status, 200);
  assert.equal(first.text.trim(), 'success');

  let purchases = await getPurchases('main', PLAYER2);
  assert.equal(purchases.status, 200);
  assert.equal(purchases.json.subscription.active, true);
  assert.equal(purchases.json.subscription.plan, 'sub_sky');
  assert.equal(purchases.json.subscription.next_payment, '2027-01-12');
  assert.equal(purchases.json.subscription.payment_num, 1);
  assert.equal(purchases.json.orders[0].gems, 300);
  assert.equal(purchases.json.orders[0].item, 'sub_sky');

  const renewal = await postWebhook('main', {
    order_id: 'web-renew-1',
    order_num: 'web-renew-1',
    payment_status: 'success',
    _param_player: PLAYER2,
    subscription: {
      id: SUB_ID,
      payment_num: '2',
      date_next_payment: '2027-02-12'
    }
  }, SECRET);
  assert.equal(renewal.status, 200);

  purchases = await getPurchases('main', PLAYER2);
  const total = purchases.json.orders.reduce((sum, order) => sum + order.gems, 0);
  assert.equal(total, 500, '300 + 200');
  assert.equal(purchases.json.orders.length, 2);
  assert.equal(purchases.json.subscription.payment_num, 2);
  assert.equal(purchases.json.subscription.next_payment, '2027-02-12');
});

test('подписка: деактивация -> active:false', async () => {
  const res = await postWebhook('main', {
    order_id: 'web-deact-1',
    order_num: 'web-deact-1',
    payment_status: 'success',
    _param_player: PLAYER2,
    subscription: { id: SUB_ID, action_code: 'deactivation' }
  }, SECRET);
  assert.equal(res.status, 200);

  const purchases = await getPurchases('main', PLAYER2);
  assert.equal(purchases.json.subscription.active, false);
  assert.equal(purchases.json.orders.length, 2, 'деактивация не начисляет алмазы');
});

test('PRODAMUS_TEST_MODE=1: демо-подпись принимается, заказ помечен test', async () => {
  await startPayments('testmode', {
    PUBLIC_URL,
    PRODAMUS_FORM_URL: formBase + '/',
    PRODAMUS_SECRET: SECRET,
    PRODAMUS_SYS: SYS,
    PRODAMUS_TEST_MODE: '1'
  });
  {
    const reg = await fetch(baseOf('testmode') + '/save/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ player: 'web:' + PLAYER3, token: tokenFor(PLAYER3) })
    });
    assert.equal(reg.status, 200);
  }

  const link = await postLink('testmode', PLAYER3, 'gems_240');
  assert.equal(link.status, 200);
  const orderId = lastFormQuery().get('order_id');

  const payload = {
    order_id: orderId,
    order_num: orderId,
    payment_status: 'success',
    _param_player: PLAYER3
  };

  const res = await postWebhook('testmode', payload, SECRET + 'demo');
  assert.equal(res.status, 200);
  assert.equal(res.text.trim(), 'success');

  const purchases = await getPurchases('testmode', PLAYER3);
  assert.equal(purchases.status, 200);
  assert.equal(purchases.json.orders.length, 1);
  assert.equal(purchases.json.orders[0].gems, 240);

  const stored = Object.values(servers.testmode.store.web.orders);
  const order = stored.find((o) => o.order_id === orderId);
  assert.ok(order, 'заказ сохранён в web.json');
  assert.equal(order.test, true);

  /* Испорченная демо-подпись по-прежнему отклоняется. */
  const bad = await postWebhook('testmode', {
    order_id: 'web-bad-1',
    order_num: 'web-bad-1',
    payment_status: 'success',
    _param_player: PLAYER3
  }, SECRET + 'demo2');
  assert.equal(bad.status, 400);
});

test('без PRODAMUS_SECRET /pay/link -> 503 not_configured', async () => {
  await startPayments('noconfig', {
    PUBLIC_URL,
    PRODAMUS_FORM_URL: formBase
  });

  const res = await postLink('noconfig', PLAYER1, 'gems_80');
  assert.equal(res.status, 503);
  assert.equal(res.json.ok, false);
  assert.equal(res.json.error, 'not_configured');
});

test('/pay/link: неверный player/sku -> 400', async () => {
  const badPlayer = await postLink('main', 'xyz', 'gems_80');
  assert.equal(badPlayer.status, 400);
  assert.equal(badPlayer.json.error, 'invalid_player');

  const badSku = await postLink('main', PLAYER1, 'gems_hacked');
  assert.equal(badSku.status, 400);
  assert.equal(badSku.json.error, 'unknown_sku');
});

/* ------------------------------------------------------------------ */
/* Мини-раннер                                                         */
/* ------------------------------------------------------------------ */

async function main() {
  let passed = 0;
  const failed = [];

  try {
    await startFormServer();
    await startPayments('main', {
      PUBLIC_URL,
      PRODAMUS_FORM_URL: formBase + '/',
      PRODAMUS_SECRET: SECRET,
      PRODAMUS_SYS: SYS,
      PRODAMUS_SUBSCRIPTION_ID: SUB_ID
    });

    /* /pay/purchases требует токен владельца: регистрируем тестовых игроков. */
    for (const player of [PLAYER1, PLAYER2, PLAYER3]) {
      const reg = await fetch(baseOf('main') + '/save/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ player: 'web:' + player, token: tokenFor(player) })
      });
      if (!reg.ok) throw new Error('register ' + player + ' -> ' + reg.status);
    }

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
    for (const name of Object.keys(servers)) {
      await stopServer(servers[name]);
    }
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
