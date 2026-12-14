#!/usr/bin/env node
/* SkyNew — тесты кода восстановления аккаунта (js/core/cloud.js).
 *
 * Запуск:
 *   node tools/test_recovery.js
 *
 * Грузим клиент в vm с минимальными localStorage/fetch/DOM-шимами.
 * Главный кейс: импорт кода на устройстве, где уже есть локальный сейв
 * другого игрока, не должен возвращаться к старому playerId после reload.
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SAVE_KEY = 'skyname_save_v1';
const ID_KEY = 'skyname_cloud_id_v1';
const TOKEN_KEY = 'skyname_cloud_token_v1';
const META_KEY = 'skyname_cloud_meta_v1';

let passed = 0;
const failed = [];
const queued = [];

function test(name, fn) {
  queued.push({ name: name, fn: fn });
}

function runTest(item) {
  try {
    const result = item.fn();
    if (result && typeof result.then === 'function') {
      return result.then(
        () => { passed++; console.log('ok ' + passed + ' - ' + item.name); },
        (err) => fail(item.name, err)
      );
    }
    passed++;
    console.log('ok ' + passed + ' - ' + item.name);
  } catch (err) {
    fail(item.name, err);
  }
}

function fail(name, err) {
  failed.push({ name: name, err: err });
  console.error('not ok - ' + name);
  console.error('  ' + String(err && err.stack ? err.stack : err).replace(/\n/g, '\n  '));
}

function makeStorage(seed) {
  const data = Object.assign({}, seed || {});
  return {
    data: data,
    getItem: (k) => (Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; }
  };
}

function hex(bytes) {
  return require('node:crypto').randomBytes(bytes).toString('hex');
}

function recoveryCode(player, token) {
  const payload = JSON.stringify({ v: 1, player: 'web:' + player, token: token, at: Date.now() });
  return 'SKYNEW1.' + Buffer.from(payload, 'utf8').toString('base64url');
}

function loadCloud(storage) {
  const requests = [];
  const timers = [];
  const win = {
    console: console,
    document: {
      visibilityState: 'visible',
      addEventListener() {},
      removeEventListener() {}
    },
    atob: (s) => Buffer.from(String(s), 'base64').toString('binary'),
    btoa: (s) => Buffer.from(String(s), 'binary').toString('base64'),
    unescape: global.unescape,
    escape: global.escape,
    localStorage: storage,
    crypto: require('node:crypto').webcrypto,
    location: { origin: 'https://skynew.space', href: 'https://skynew.space/', reload() {} },
    navigator: { onLine: true },
    addEventListener() {},
    removeEventListener() {},
    setTimeout(fn) { timers.push(fn); return timers.length; },
    clearTimeout() {},
    fetch(url, init) {
      let body = null;
      try { body = init && init.body ? JSON.parse(init.body) : null; } catch (e) { body = null; }
      requests.push({ url: String(url), method: (init && init.method) || 'GET', body: body });
      const json = String(url).indexOf('/save/get') >= 0
        ? { ok: true, rev: 0, save: null }
        : { ok: true, rev: 0 };
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(json)
      });
    }
  };
  win.window = win;
  vm.createContext(win);
  for (const file of ['js/config.js', 'js/core/cloud.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), win, { filename: file });
  }
  return { win: win, Sky: win.Sky, Cloud: win.Sky.Cloud, requests: requests, timers: timers };
}

/* ------------------------------------------------------------------ */

test('exportRecovery выдаёт код вида SKYNEW1 и player', () => {
  const id = hex(16);
  const token = hex(32);
  const storage = makeStorage({
    [ID_KEY]: id,
    [TOKEN_KEY]: token,
    [SAVE_KEY]: JSON.stringify({ playerId: id, lastSeen: Date.now() })
  });
  const { Cloud } = loadCloud(storage);
  return Cloud.init(storage.getItem(SAVE_KEY)).then(() => {
    const out = Cloud.exportRecovery();
    assert.equal(out.ok, true);
    assert.ok(out.code.indexOf('SKYNEW1.') === 0);
    assert.equal(out.player, 'web:' + id);
  });
});

test('importRecovery на устройстве с чужим сейвом чистит сейв и ставит новые креды', () => {
  const oldId = hex(16);
  const oldToken = hex(32);
  const newId = hex(16);
  const newToken = hex(32);
  const save = JSON.stringify({ playerId: oldId, lastSeen: Date.now() });
  const storage = makeStorage({
    [ID_KEY]: oldId,
    [TOKEN_KEY]: oldToken,
    [META_KEY]: JSON.stringify({ playerKey: 'web:' + oldId, rev: 5, syncedAt: Date.now() }),
    [SAVE_KEY]: save
  });
  const { Cloud } = loadCloud(storage);

  const out = Cloud.importRecovery(recoveryCode(newId, newToken));
  assert.equal(out.ok, true);
  assert.equal(storage.getItem(SAVE_KEY), null, 'локальный сейв должен быть удалён');
  assert.equal(storage.getItem(ID_KEY), newId);
  assert.equal(storage.getItem(TOKEN_KEY), newToken);
  assert.equal(storage.getItem(META_KEY), null);
  assert.equal(Cloud.playerKey, 'web:' + newId);
});

test('после reload импортированный игрок не перебивается старым сейвом', () => {
  const oldId = hex(16);
  const oldToken = hex(32);
  const newId = hex(16);
  const newToken = hex(32);
  const storage = makeStorage({
    [ID_KEY]: oldId,
    [TOKEN_KEY]: oldToken,
    [SAVE_KEY]: JSON.stringify({ playerId: oldId, lastSeen: Date.now() })
  });
  const first = loadCloud(storage);
  assert.equal(first.Cloud.importRecovery(recoveryCode(newId, newToken)).ok, true);

  /* Перезагрузка: новый vm с тем же localStorage, сейва уже нет. */
  const second = loadCloud(storage);
  return second.Cloud.init(storage.getItem(SAVE_KEY)).then(() => {
    assert.equal(second.Cloud.playerKey, 'web:' + newId);
    assert.equal(second.Cloud.webId, newId);
    const reg = second.requests.find((r) => r.url.indexOf('/save/register') >= 0);
    assert.ok(reg, 'должен быть запрос регистрации');
    assert.equal(reg.body.player, 'web:' + newId);
    assert.equal(reg.body.token, newToken);
  });
});

test('importRecovery отвергает битый код и не трогает креды', () => {
  const id = hex(16);
  const token = hex(32);
  const storage = makeStorage({ [ID_KEY]: id, [TOKEN_KEY]: token });
  const { Cloud } = loadCloud(storage);
  const out = Cloud.importRecovery('SKYNEW1.не-то');
  assert.equal(out.ok, false);
  assert.equal(storage.getItem(ID_KEY), id);
  assert.equal(storage.getItem(TOKEN_KEY), token);
});

/* ------------------------------------------------------------------ */

Promise.resolve().then(async () => {
  for (const item of queued) await runTest(item);
  console.log('');
  console.log('итого: ' + passed + ' ok, ' + failed.length + ' fail');
  if (failed.length) process.exitCode = 1;
});
