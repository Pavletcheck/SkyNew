#!/usr/bin/env node
/* SkyNew — устойчивость локального сейва к квотам localStorage.
 *
 * Проверяет:
 *  - обычное сохранение (localStorage) и статус;
 *  - ротацию skyname_save_backup_* (старые удаляются, свежие остаются);
 *  - максимальный аватар (200 КБ) и обычный сейв под квотой;
 *  - QuotaExceededError: освобождение старых бэкапов/архивов и повтор;
 *  - ротацию облачных конфликтных архивов (размер/количество);
 *  - fallback в IndexedDB и восстановление на старте (включая stale localStorage);
 *  - явный статус save:error/save:recovered + toast без спама, если не влезло никуда.
 *
 * Запуск: node tools/test_save_quota.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SAVE_KEY = 'skyname_save_v1';
const BACKUP_PREFIX = 'skyname_save_backup_';
const ARCHIVE_KEY = 'skyname_cloud_conflict_archive_v1';
const CONFLICT_KEY = 'skyname_cloud_conflict_v1';
const CONFLICT_PREV_KEY = 'skyname_cloud_conflict_prev_v1';

let pass = 0;
let fail = 0;
function ok(name, cond, info) {
  if (cond) { pass++; return true; }
  fail++;
  console.log('  FAIL: ' + name + (info === undefined ? '' : ' ' + JSON.stringify(info)));
  return false;
}

function makeStorage(opts) {
  const o = opts || {};
  const data = Object.assign({}, o.seed || {});
  let limit = o.limit == null ? Infinity : o.limit;
  function sizeOf(key, val) {
    let used = 0;
    for (const k in data) {
      if (!Object.prototype.hasOwnProperty.call(data, k) || k === key) continue;
      used += k.length + String(data[k]).length;
    }
    return used + key.length + String(val).length;
  }
  const storage = {
    data,
    getLimit() { return limit; },
    setLimit(v) { limit = v; },
    getItem(k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem(k, v) {
      k = String(k); v = String(v);
      if (sizeOf(k, v) > limit) {
        const e = new Error('QuotaExceededError');
        e.name = 'QuotaExceededError';
        e.code = 22;
        throw e;
      }
      data[k] = v;
    },
    removeItem(k) { delete data[k]; },
    get length() { return Object.keys(data).length; },
    key(i) { return Object.keys(data)[i] || null; }
  };
  return storage;
}

/* Минимальный в памяти IndexedDB с теми же событиями, что у браузера. */
function makeFakeIDB() {
  const dbs = Object.create(null);
  function opReq(value) {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
    req.result = value;
    setTimeout(function () {
      try { if (typeof req.onsuccess === 'function') req.onsuccess(); } catch (e) { /* ignore */ }
    }, 0);
    return req;
  }
  const factory = {
    open(name, version) {
      const req = { result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
      setTimeout(function () {
        let db = dbs[name];
        const isNew = !db;
        if (!db) {
          const stores = Object.create(null);
          db = {
            objectStoreNames: { contains(n) { return !!stores[n]; } },
            createObjectStore(n, opt) {
              stores[n] = { keyPath: (opt && opt.keyPath) || 'key', data: new Map() };
              return stores[n];
            },
            transaction(storeName) {
              const st = stores[storeName];
              if (!st) throw new Error('no_store');
              const tx = { error: null, oncomplete: null, onerror: null, onabort: null };
              tx.objectStore = function () {
                return {
                  put(rec) {
                    if (rec && rec.key != null) st.data.set(rec.key, rec);
                    return opReq(undefined);
                  },
                  get(key) { return opReq(st.data.get(key)); },
                  delete(key) { st.data.delete(key); return opReq(undefined); }
                };
              };
              setTimeout(function () {
                try { if (typeof tx.oncomplete === 'function') tx.oncomplete(); } catch (e) { /* ignore */ }
              }, 2);
              return tx;
            }
          };
          dbs[name] = db;
        }
        req.result = db;
        try {
          if (isNew && typeof req.onupgradeneeded === 'function') {
            req.onupgradeneeded({ target: { result: db } });
          }
        } catch (e) {
          req.error = e;
          if (typeof req.onerror === 'function') req.onerror();
          return;
        }
        if (typeof req.onsuccess === 'function') req.onsuccess();
      }, 0);
      return req;
    }
  };
  return factory;
}

const GAME_FILES = [
  'js/config.js', 'js/core/iso.js', 'js/core/bus.js', 'js/core/scenes.js',
  'js/core/save_schema.js', 'js/core/rewards.js',
  'js/data/buildings.js', 'js/data/traps.js', 'js/data/units.js', 'js/data/citadel.js',
  'js/data/spells.js', 'js/data/index.js', 'js/data/econ.js',
  'js/pve/levels.js',
  'js/core/state.js', 'js/core/cloud.js'
];

function loadEnv(opts) {
  const o = opts || {};
  const storage = o.storage || makeStorage(o.storageOpts || {});
  const timers = [];
  const toasts = [];
  const events = [];
  const ctx = {
    console,
    setTimeout(fn, ms) { timers.push({ fn, ms }); return timers.length; },
    clearTimeout() {},
    setInterval() { return 0; },
    clearInterval() {},
    performance: { now: () => Date.now() },
    localStorage: storage,
    indexedDB: o.indexedDB !== undefined ? o.indexedDB : makeFakeIDB(),
    document: {
      hidden: false,
      addEventListener() {},
      removeEventListener() {},
      getElementById() { return null; }
    },
    navigator: { onLine: true },
    addEventListener() {},
    removeEventListener() {}
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of GAME_FILES) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  const Sky = ctx.Sky;
  if (!Sky.UI) Sky.UI = {};
  Sky.UI.toast = function (text, kind) { toasts.push({ text, kind }); };
  if (Sky.Bus && typeof Sky.Bus.on === 'function') {
    Sky.Bus.on('save:error', function (e) { events.push({ type: 'error', e }); });
    Sky.Bus.on('save:recovered', function (e) { events.push({ type: 'recovered', e }); });
  }
  return { ctx, Sky, S: Sky.State, Cloud: Sky.Cloud, storage, toasts, events, timers };
}

function parseRaw(raw) {
  try { return JSON.parse(raw); } catch (e) { return null; }
}

function avatarData(prefix, bytes) {
  return 'data:image/jpeg;base64,' + (prefix || 'A').repeat(bytes);
}

async function main() {
  /* 1. Обычный сейв без проблем с квотой */
  {
    const env = loadEnv({ storageOpts: { limit: 5 * 1024 * 1024 } });
    env.S.newGame();
    env.S.game.obstacles = [];
    env.S.game.resources.gold = 12345;
    env.S.save();
    const st = env.S.saveStatus();
    ok('обычный сейв: ok/localStorage', st.ok && st.storage === 'localStorage' && !st.fallback, st);
    const saved = parseRaw(env.storage.getItem(SAVE_KEY));
    ok('обычный сейв: прогресс в localStorage', saved && saved.resources.gold === 12345);
    await new Promise((r) => setTimeout(r, 10));
    const fb = await env.Sky.SaveStore.getFallback(SAVE_KEY);
    ok('обычный сейв: fallback не создаётся', fb === null, fb);
  }

  /* 2. Ротация локальных бэкапов + миграция старых ключей */
  {
    const env = loadEnv({ storageOpts: { limit: 5 * 1024 * 1024, seed: {
      [BACKUP_PREFIX + '100']: 'legacy-old',
      [BACKUP_PREFIX + '200']: 'legacy-mid'
    } } });
    const made = [];
    for (let i = 0; i < 5; i++) {
      const key = env.S.backupSave('backup-' + i);
      made.push(key);
      ok('бэкап #' + i + ' создан', !!key);
    }
    const keys = env.Sky.SaveStore.keys().filter((k) => k.indexOf(BACKUP_PREFIX) === 0);
    ok('ротация: осталось не больше 3 бэкапов', keys.length === 3, keys);
    ok('ротация: старые легаси-ключи удалены',
      env.storage.getItem(BACKUP_PREFIX + '100') === null &&
      env.storage.getItem(BACKUP_PREFIX + '200') === null);
    const values = keys.map((k) => env.storage.getItem(k));
    ok('ротация: сохранены самые свежие бэкапы',
      values.indexOf('backup-4') >= 0 && values.indexOf('backup-3') >= 0 &&
      values.indexOf('backup-2') >= 0 && values.indexOf('backup-0') < 0,
      values);
  }

  /* 3. Максимальный аватар (200 КБ) сохраняется штатно */
  {
    const env = loadEnv({ storageOpts: { limit: 5 * 1024 * 1024 } });
    env.S.newGame();
    env.S.game.obstacles = [];
    // Максимально допустимый setAvatar — 200 КБ строки data URL.
    const av = avatarData('A', 200 * 1024 - 23);
    env.S.setAvatar(av);
    env.S.game.resources.gold = 4242;
    env.S.save();
    const raw = env.storage.getItem(SAVE_KEY) || '';
    const saved = parseRaw(raw);
    ok('аватар 200 КБ: сейв записан в localStorage', raw.length > 200 * 1024 && saved && saved.avatar === av,
      { len: raw.length });
    ok('аватар 200 КБ: статус ok', env.S.saveStatus().ok && env.S.saveStatus().storage === 'localStorage');
  }

  /* 4. QuotaExceededError: освобождаем старые бэкапы и пишем сейв */
  {
    const big = 'X'.repeat(90 * 1024);
    const rawLenGuess = 205 * 1024;
    const storage = makeStorage({
      limit: rawLenGuess + 30 * 1024,
      seed: {
        [BACKUP_PREFIX + '1000']: big,
        [BACKUP_PREFIX + '2000']: big,
        [BACKUP_PREFIX + '3000']: big,
        [ARCHIVE_KEY]: JSON.stringify([big])
      }
    });
    const env = loadEnv({ storageOpts: { limit: 0 }, storage });
    env.S.newGame();
    env.S.game.obstacles = [];
    env.S.setAvatar(avatarData('A', 190 * 1024));
    env.S.game.resources.gold = 777;
    const res = env.S.save();
    const st = env.S.saveStatus();
    ok('квота: сейв влез после освобождения старых копий',
      res.ok && st.ok && st.storage === 'localStorage', { res, st });
    const saved = parseRaw(env.storage.getItem(SAVE_KEY));
    ok('квота: прогресс сохранён в localStorage', saved && saved.resources.gold === 777);
    const backupsLeft = env.Sky.SaveStore.keys().filter((k) => k.indexOf(BACKUP_PREFIX) === 0);
    ok('квота: часть старых бэкапов удалена', backupsLeft.length < 3, backupsLeft);
    const archiveRaw = env.storage.getItem(ARCHIVE_KEY);
    ok('квота: архив не раздувает хранилище',
      !archiveRaw || archiveRaw.length <= (90 * 1024 + 32), archiveRaw ? archiveRaw.length : 0);
  }

  /* 5. Много конфликтных архивов с аватаром: ротация по количеству и размеру */
  {
    const env = loadEnv({ storageOpts: { limit: 5 * 1024 * 1024 } });
    const avatar = avatarData('B', 200 * 1024);
    const raws = [];
    for (let i = 0; i < 10; i++) {
      const raw = JSON.stringify({ v: 1, lastSeen: 100 + i, avatar, resources: { gold: i } });
      raws.push(raw);
      env.Cloud._backupConflict(raw);
    }
    const archRaw = env.storage.getItem(ARCHIVE_KEY) || '[]';
    const arch = JSON.parse(archRaw);
    ok('конфликтный архив: не больше 3 записей', Array.isArray(arch) && arch.length <= 3, arch.length);
    const totalChars = arch.reduce((s, x) => s + String(x).length, 0);
    ok('конфликтный архив: укладывается в лимит размера', totalChars <= 900 * 1024 + 16, totalChars);
    ok('конфликтный архив: самые свежие записи сохранены',
      arch.indexOf(raws[8]) >= 0 && arch.indexOf(raws[0]) < 0,
      { has8: arch.indexOf(raws[8]), has0: arch.indexOf(raws[0]) });
    ok('конфликтный сейв: текущий и предыдущий на месте',
      env.storage.getItem(CONFLICT_KEY) === raws[9] &&
      env.storage.getItem(CONFLICT_PREV_KEY) === raws[8]);
  }

  /* 6. Конфликтные архивы под жёсткой квотой не роняют сохранение */
  {
    const env = loadEnv({ storageOpts: { limit: 470 * 1024 } });
    const avatar = avatarData('C', 190 * 1024);
    let last = null;
    for (let i = 0; i < 6; i++) {
      last = JSON.stringify({ v: 1, lastSeen: 200 + i, avatar, resources: { gold: i } });
      env.Cloud._backupConflict(last);
    }
    ok('квота+конфликты: текущая локальная копия сохранена', env.storage.getItem(CONFLICT_KEY) === last);
    const archRaw = env.storage.getItem(ARCHIVE_KEY);
    ok('квота+конфликты: архив не превышает квоту',
      !archRaw || archRaw.length < 470 * 1024, archRaw ? archRaw.length : 0);
  }

  /* 7. Fallback в IndexedDB + восстановление на старте */
  {
    const idb = makeFakeIDB();
    const tiny = makeStorage({ limit: 40 * 1024 });
    const env = loadEnv({ storage: tiny, indexedDB: idb });
    env.S.newGame();
    env.S.game.obstacles = [];
    env.S.setAvatar(avatarData('D', 190 * 1024));
    env.S.game.resources.gold = 909;
    const res = env.S.save();
    ok('fallback: сразу статус indexeddb/pending',
      res.ok && res.storage === 'indexeddb' && env.S.saveStatus().storage === 'indexeddb',
      { res, st: env.S.saveStatus() });
    await env.S.flushLocalSave();
    const st = env.S.saveStatus();
    ok('fallback: IndexedDB запись завершена', st.ok && st.storage === 'indexeddb' && !st.pending, st);
    ok('fallback: localStorage не перезаписан', tiny.getItem(SAVE_KEY) === null);
    const rec = await env.Sky.SaveStore.getFallback(SAVE_KEY);
    ok('fallback: запись лежит в IndexedDB', !!rec && parseRaw(rec.raw).resources.gold === 909);

    // «Перезагрузка»: пустой localStorage, тот же IndexedDB, маленькая квота.
    const tiny2 = makeStorage({ limit: 40 * 1024 });
    const env2 = loadEnv({ storage: tiny2, indexedDB: idb });
    const picked = await env2.S.recoverLocalRaw(null);
    ok('восстановление: fallback поднят при пустом localStorage',
      picked === rec.raw && parseRaw(picked).resources.gold === 909);
    ok('восстановление: importSave принимает копию', env2.S.importSave(picked) === true &&
      env2.S.game.resources.gold === 909);
    await env2.S.flushLocalSave();
    const latestRec = await env2.Sky.SaveStore.getFallback(SAVE_KEY);
    ok('восстановление: актуальная копия обновлена в IndexedDB', !!latestRec &&
      parseRaw(latestRec.raw).resources.gold === 909);

    // Тот же IndexedDB, но уже нормальная квота: копируем в localStorage и чистим fallback.
    const big = makeStorage({ limit: 5 * 1024 * 1024 });
    const env3 = loadEnv({ storage: big, indexedDB: idb });
    const picked3 = await env3.S.recoverLocalRaw(null);
    ok('восстановление: при достаточной квоте копия возвращается в localStorage',
      picked3 === latestRec.raw && big.getItem(SAVE_KEY) === latestRec.raw &&
      parseRaw(picked3).resources.gold === 909,
      { stored: !!big.getItem(SAVE_KEY), equal: picked3 === latestRec.raw });
    await new Promise((r) => setTimeout(r, 20));
    const left = await env3.Sky.SaveStore.getFallback(SAVE_KEY);
    ok('восстановление: fallback очищен после успешной записи', left === null, left);

    // Свежий fallback важнее устаревшего localStorage.
    const idbStale = makeFakeIDB();
    const seedEnv = loadEnv({ indexedDB: idbStale });
    await seedEnv.Sky.SaveStore.putFallback(SAVE_KEY, latestRec.raw);
    const staleSave = JSON.parse(latestRec.raw);
    staleSave.lastSeen = 1000;
    staleSave.resources.gold = 1;
    const staleRaw = JSON.stringify(staleSave);
    const shareStorage = makeStorage({ limit: 5 * 1024 * 1024, seed: { [SAVE_KEY]: staleRaw } });
    const env4 = loadEnv({ storage: shareStorage, indexedDB: idbStale });
    const picked4 = await env4.S.recoverLocalRaw(staleRaw);
    ok('восстановление: более свежий fallback побеждает старый localStorage',
      picked4 === latestRec.raw && parseRaw(picked4).resources.gold === 909,
      { equal: picked4 === latestRec.raw, gold: parseRaw(picked4) && parseRaw(picked4).resources.gold });
  }

  /* 8. Ничего не влезло (нет IDB) → save:error/статус/toast без спама, затем восстановление */
  {
    const storage = makeStorage({ limit: 10 * 1024 });
    const env = loadEnv({ storage, indexedDB: null });
    env.S.newGame();
    env.S.game.obstacles = [];
    env.S.game.resources.gold = 555;
    env.S.setAvatar(avatarData('E', 50 * 1024));
    env.S.save();
    let st = env.S.saveStatus();
    ok('ошибка сохранения: статус failed и понятный текст',
      !st.ok && st.storage === 'none' && /Локальная копия не сохранена/.test(st.message), st);
    const errors1 = env.events.filter((x) => x.type === 'error');
    ok('ошибка сохранения: событие save:error один раз', errors1.length === 1, errors1.length);
    ok('ошибка сохранения: toast один раз и понятный',
      env.toasts.length === 1 && /Локальная копия не сохранена/.test(env.toasts[0].text), env.toasts);
    ok('ошибка сохранения: профиль/облако видит localState=failed',
      env.Cloud.status().localState === 'failed', env.Cloud.status());
    env.S.save();
    env.S.save();
    ok('ошибка сохранения: повторные сейвы не спамят toast/событием',
      env.toasts.length === 1 &&
      env.events.filter((x) => x.type === 'error').length === 1,
      { toasts: env.toasts.length, errors: env.events.length });

    // Место освободилось — следующий сейв снова проходит в localStorage.
    storage.setLimit(5 * 1024 * 1024);
    env.S.game.resources.gold = 556;
    env.S.save();
    st = env.S.saveStatus();
    ok('ошибка сохранения: после успеха статус снова ok', st.ok && st.storage === 'localStorage', st);
    ok('ошибка сохранения: событие save:recovered',
      env.events.filter((x) => x.type === 'recovered').length === 1,
      env.events.map((x) => x.type));
    ok('ошибка сохранения: прогресс записан', parseRaw(env.storage.getItem(SAVE_KEY)).resources.gold === 556);
  }

  console.log('');
  console.log('ВСЁ ОК: ' + pass + ' ок, ' + fail + ' ошибок');
  if (fail) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
