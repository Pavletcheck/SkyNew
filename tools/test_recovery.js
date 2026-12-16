#!/usr/bin/env node
/* SkyNew — тесты кода восстановления аккаунта (js/core/cloud.js).
 *
 * Запуск:
 *   node tools/test_recovery.js
 *
 * Грузим клиент в vm с минимальными localStorage/fetch/DOM-шимами.
 * Главные кейсы:
 *  - импорт проверяет player/token через /save/verify до изменения
 *    localStorage; ошибка/офлайн/чужой токен не трогают сейв и креды;
 *  - валидный код сохраняет текущий сейв в бэкап, ставит новые креды и
 *    планирует reload; после reload импортированный игрок не перебивается
 *    старым сейвом.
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
const BACKUP_KEY = 'skyname_cloud_backup_before_import_v1';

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

function response(status, json) {
  return {
    ok: status >= 200 && status < 300,
    status: status,
    json: () => Promise.resolve(json || {})
  };
}

/* options.verify:
 *   undefined           -> /save/verify отвечает 200 {ok:true}
 *   {status, json}      -> заданный ответ
 *   function(body)      -> вычислить ответ
 *   'offline'           -> fetch отклоняется (нет сети)
 */
function loadCloud(storage, options) {
  const opts = options || {};
  const requests = [];
  const timers = [];
  const location = {
    origin: 'https://skynew.space',
    href: 'https://skynew.space/',
    reloaded: 0,
    reload() { this.reloaded += 1; }
  };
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
    location: location,
    navigator: { onLine: true },
    addEventListener() {},
    removeEventListener() {},
    setTimeout(fn) { timers.push(fn); return timers.length; },
    clearTimeout() {},
    fetch(url, init) {
      const urlStr = String(url);
      let body = null;
      try { body = init && init.body ? JSON.parse(init.body) : null; } catch (e) { body = null; }
      requests.push({ url: urlStr, method: (init && init.method) || 'GET', body: body });
      if (urlStr.indexOf('/save/verify') >= 0) {
        if (opts.verify === 'offline') return Promise.reject(new Error('network down'));
        if (typeof opts.verify === 'function') {
          const v = opts.verify(body);
          return Promise.resolve(response(v.status, v.json));
        }
        if (opts.verify && typeof opts.verify === 'object') {
          return Promise.resolve(response(opts.verify.status, opts.verify.json));
        }
        return Promise.resolve(response(200, { ok: true }));
      }
      const json = urlStr.indexOf('/save/get') >= 0
        ? { ok: true, rev: 0, save: null }
        : { ok: true, rev: 0 };
      return Promise.resolve(response(200, json));
    }
  };
  win.window = win;
  vm.createContext(win);
  for (const file of ['js/config.js', 'js/core/cloud.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), win, { filename: file });
  }
  return {
    win: win, Sky: win.Sky, Cloud: win.Sky.Cloud,
    requests: requests, timers: timers, location: location
  };
}

function runPendingReloadTimers(env) {
  const fns = env.timers.slice();
  env.timers.length = 0;
  for (const fn of fns) {
    try { fn(); } catch (e) { /* ignore */ }
  }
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

test('валидный importRecovery: бэкап сейва, новые креды, reload запланирован', () => {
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
  const env = loadCloud(storage);
  return env.Cloud.importRecovery(recoveryCode(newId, newToken)).then((out) => {
    assert.equal(out.ok, true);
    assert.equal(out.player, 'web:' + newId);
    assert.equal(storage.getItem(SAVE_KEY), null, 'локальный сейв перенесён в бэкап');
    assert.equal(storage.getItem(ID_KEY), newId);
    assert.equal(storage.getItem(TOKEN_KEY), newToken);
    assert.equal(storage.getItem(META_KEY), null);
    assert.equal(env.Cloud.playerKey, 'web:' + newId);

    const backupRaw = storage.getItem(BACKUP_KEY);
    assert.ok(backupRaw, 'бэкап должен быть создан');
    const backup = JSON.parse(backupRaw);
    assert.equal(backup.save, save);
    assert.equal(backup.player, oldId);
    assert.equal(backup.token, oldToken);
    assert.equal(env.Cloud.hasImportBackup(), true);

    const verify = env.requests.find((r) => r.url.indexOf('/save/verify') >= 0);
    assert.ok(verify, 'должен быть запрос /save/verify');
    assert.equal(verify.method, 'POST');
    assert.equal(verify.body.player, 'web:' + newId);
    assert.equal(verify.body.token, newToken);

    /* reload отложенный: до выполнения таймеров не перезагружено */
    assert.equal(env.location.reloaded, 0);
    runPendingReloadTimers(env);
    assert.equal(env.location.reloaded, 1, 'reload запланирован');
  });
});

test('чужой токен (403): сейв и ключи не изменены, reload не запланирован', () => {
  const oldId = hex(16);
  const oldToken = hex(32);
  const newId = hex(16);
  const newToken = hex(32);
  const save = JSON.stringify({ playerId: oldId, lastSeen: Date.now() });
  const meta = JSON.stringify({ playerKey: 'web:' + oldId, rev: 5, syncedAt: Date.now() });
  const storage = makeStorage({
    [ID_KEY]: oldId,
    [TOKEN_KEY]: oldToken,
    [META_KEY]: meta,
    [SAVE_KEY]: save
  });
  const env = loadCloud(storage, {
    verify: { status: 403, json: { ok: false, error: 'token_mismatch' } }
  });
  return env.Cloud.importRecovery(recoveryCode(newId, newToken)).then((out) => {
    assert.equal(out.ok, false);
    assert.equal(out.error, 'unauthorized');
    assert.equal(storage.getItem(SAVE_KEY), save);
    assert.equal(storage.getItem(ID_KEY), oldId);
    assert.equal(storage.getItem(TOKEN_KEY), oldToken);
    assert.equal(storage.getItem(META_KEY), meta);
    assert.equal(storage.getItem(BACKUP_KEY), null);
    assert.equal(env.Cloud.playerKey, '');
    runPendingReloadTimers(env);
    assert.equal(env.location.reloaded, 0, 'reload не должен планироваться');
  });
});

test('несуществующий игрок (валидный формат, 404): отказ без изменений', () => {
  const oldId = hex(16);
  const oldToken = hex(32);
  const newId = hex(16);
  const newToken = hex(32);
  const save = JSON.stringify({ playerId: oldId, lastSeen: Date.now() });
  const storage = makeStorage({
    [ID_KEY]: oldId,
    [TOKEN_KEY]: oldToken,
    [SAVE_KEY]: save
  });
  const env = loadCloud(storage, {
    verify: { status: 404, json: { ok: false, error: 'not_registered' } }
  });
  return env.Cloud.importRecovery(recoveryCode(newId, newToken)).then((out) => {
    assert.equal(out.ok, false);
    assert.equal(out.error, 'unauthorized');
    assert.equal(storage.getItem(SAVE_KEY), save);
    assert.equal(storage.getItem(ID_KEY), oldId);
    assert.equal(storage.getItem(TOKEN_KEY), oldToken);
    assert.equal(storage.getItem(BACKUP_KEY), null);
    runPendingReloadTimers(env);
    assert.equal(env.location.reloaded, 0);
  });
});

test('офлайн: ошибка offline, локальные ключи и сейв не тронуты', () => {
  const oldId = hex(16);
  const oldToken = hex(32);
  const newId = hex(16);
  const newToken = hex(32);
  const save = JSON.stringify({ playerId: oldId, lastSeen: Date.now() });
  const storage = makeStorage({
    [ID_KEY]: oldId,
    [TOKEN_KEY]: oldToken,
    [SAVE_KEY]: save
  });
  const env = loadCloud(storage, { verify: 'offline' });
  return env.Cloud.importRecovery(recoveryCode(newId, newToken)).then((out) => {
    assert.equal(out.ok, false);
    assert.equal(out.error, 'offline');
    assert.equal(storage.getItem(SAVE_KEY), save);
    assert.equal(storage.getItem(ID_KEY), oldId);
    assert.equal(storage.getItem(TOKEN_KEY), oldToken);
    assert.equal(storage.getItem(BACKUP_KEY), null);
    runPendingReloadTimers(env);
    assert.equal(env.location.reloaded, 0);
  });
});

test('ошибка сервера (500): ошибка server, без изменений', () => {
  const oldId = hex(16);
  const oldToken = hex(32);
  const newId = hex(16);
  const newToken = hex(32);
  const save = JSON.stringify({ playerId: oldId, lastSeen: Date.now() });
  const storage = makeStorage({
    [ID_KEY]: oldId,
    [TOKEN_KEY]: oldToken,
    [SAVE_KEY]: save
  });
  const env = loadCloud(storage, {
    verify: { status: 500, json: { ok: false, error: 'error' } }
  });
  return env.Cloud.importRecovery(recoveryCode(newId, newToken)).then((out) => {
    assert.equal(out.ok, false);
    assert.equal(out.error, 'server');
    assert.equal(storage.getItem(SAVE_KEY), save);
    assert.equal(storage.getItem(ID_KEY), oldId);
    assert.equal(storage.getItem(TOKEN_KEY), oldToken);
    assert.equal(storage.getItem(BACKUP_KEY), null);
    runPendingReloadTimers(env);
    assert.equal(env.location.reloaded, 0);
  });
});

test('после reload импортированный игрок не перебивается старым сейвом', async () => {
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
  const out = await first.Cloud.importRecovery(recoveryCode(newId, newToken));
  assert.equal(out.ok, true);

  /* Перезагрузка: новый vm с тем же localStorage, сейва уже нет. */
  const second = loadCloud(storage);
  await second.Cloud.init(storage.getItem(SAVE_KEY));
  assert.equal(second.Cloud.playerKey, 'web:' + newId);
  assert.equal(second.Cloud.webId, newId);
  const reg = second.requests.find((r) => r.url.indexOf('/save/register') >= 0);
  assert.ok(reg, 'должен быть запрос регистрации');
  assert.equal(reg.body.player, 'web:' + newId);
  assert.equal(reg.body.token, newToken);
});

test('importRecovery отвергает битый код и не трогает креды', async () => {
  const id = hex(16);
  const token = hex(32);
  const save = JSON.stringify({ playerId: id, lastSeen: Date.now() });
  const storage = makeStorage({ [ID_KEY]: id, [TOKEN_KEY]: token, [SAVE_KEY]: save });
  const env = loadCloud(storage);
  const out = await env.Cloud.importRecovery('SKYNEW1.не-то');
  assert.equal(out.ok, false);
  assert.equal(out.error, 'bad_format');
  assert.equal(storage.getItem(ID_KEY), id);
  assert.equal(storage.getItem(TOKEN_KEY), token);
  assert.equal(storage.getItem(SAVE_KEY), save);
  assert.equal(env.requests.length, 0, 'битый код не должен ходить на сервер');
  assert.equal(env.timers.length, 0);
});

test('restoreImportBackup возвращает сохранённый сейв и креды', async () => {
  const oldId = hex(16);
  const oldToken = hex(32);
  const newId = hex(16);
  const newToken = hex(32);
  const save = JSON.stringify({ playerId: oldId, lastSeen: Date.now() });
  const storage = makeStorage({ [ID_KEY]: oldId, [TOKEN_KEY]: oldToken, [SAVE_KEY]: save });
  const env = loadCloud(storage);
  const out = await env.Cloud.importRecovery(recoveryCode(newId, newToken));
  assert.equal(out.ok, true);
  assert.equal(env.Cloud.hasImportBackup(), true);
  env.timers.length = 0; // reload после импорта «ещё не случился»

  const restored = env.Cloud.restoreImportBackup();
  assert.equal(restored.ok, true);
  assert.equal(storage.getItem(SAVE_KEY), save);
  assert.equal(storage.getItem(ID_KEY), oldId);
  assert.equal(storage.getItem(TOKEN_KEY), oldToken);
  assert.equal(storage.getItem(BACKUP_KEY), null);
  runPendingReloadTimers(env);
  assert.equal(env.location.reloaded, 1);
});

/* ------------------------------------------------------------------ */

Promise.resolve().then(async () => {
  for (const item of queued) await runTest(item);
  console.log('');
  console.log('итого: ' + passed + ' ok, ' + failed.length + ' fail');
  if (failed.length) process.exitCode = 1;
});
