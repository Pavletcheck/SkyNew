/* SkyNew — облачные сейвы.
 *
 * Сервер хранит полный прогресс и является источником истины. Клиент:
 *  - при старте забирает серверный сейв (если он новее локального);
 *  - отправляет изменения с ревизией (rev), при 409 — перечитывает сервер;
 *  - офлайн играет на локальном кэше и повторяет отправку;
 *  - для сайта использует playerId игры + отдельный токен сохранения;
 *  - для ВК — подписанные launch-параметры.
 *
 * API: Sky.Cloud.init(localRaw) -> Promise<{save, rev, credited, pushLocal}>
 *      Sky.Cloud.queue(raw)  — отложенная отправка
 *      Sky.Cloud.flush()     — отправить сейчас
 *      Sky.Cloud.resolveConflict()
 */
(function () {
  window.Sky = window.Sky || {};
  const Cloud = Sky.Cloud = Sky.Cloud || {};

  const ID_KEY = 'skyname_cloud_id_v1';
  const TOKEN_KEY = 'skyname_cloud_token_v1';
  const META_KEY = 'skyname_cloud_meta_v1';
  const CONFLICT_KEY = 'skyname_cloud_conflict_v1';
  const FORCE_SERVER_KEY = 'skyname_cloud_force_server_v1';
  const PUSH_DELAY = 12000;
  const RETRY_DELAY = 30000;
  const FETCH_TIMEOUT = 8000;

  Cloud.enabled = false;
  Cloud.mode = '';
  Cloud.playerKey = '';
  Cloud.webId = '';
  Cloud.rev = 0;
  Cloud.updatedAt = null;
  Cloud.save = null;
  Cloud.credited = 0;
  Cloud.pushLocal = false;
  Cloud.offline = false;
  Cloud.conflict = false;
  Cloud.localRaw = null;
  Cloud._timer = 0;
  Cloud._retry = 0;
  Cloud._dirty = null;
  Cloud._lastPushed = '';
  Cloud._lastPushAt = 0;
  Cloud._bound = false;
  Cloud._resolving = false;

  function isHex(value, len) {
    return typeof value === 'string' && value.length === len && /^[a-f0-9]+$/.test(value);
  }

  function randomHex(bytes) {
    const n = Math.max(1, Math.floor(bytes));
    try {
      const buf = new Uint8Array(n);
      (window.crypto || window.msCrypto).getRandomValues(buf);
      let out = '';
      for (let i = 0; i < buf.length; i++) out += (buf[i] < 16 ? '0' : '') + buf[i].toString(16);
      return out;
    } catch (e) {
      let out = '';
      for (let i = 0; i < n * 2; i++) out += Math.floor(Math.random() * 16).toString(16);
      return out;
    }
  }

  function readLS(key) {
    try { return localStorage.getItem(key) || ''; } catch (e) { return ''; }
  }

  function writeLS(key, value) {
    try { localStorage.setItem(key, String(value)); } catch (e) { /* ignore */ }
  }

  function removeLS(key) {
    try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
  }

  function parseSave(raw) {
    if (!raw) return null;
    try {
      const g = JSON.parse(raw);
      return g && typeof g === 'object' && !Array.isArray(g) ? g : null;
    } catch (e) {
      return null;
    }
  }

  function baseUrl() {
    const cfg = (Sky.Config && Sky.Config.PAYMENTS) || {};
    const url = cfg.url ? String(cfg.url).replace(/\/+$/, '') : '';
    return url || (window.location && window.location.origin ? window.location.origin : '');
  }

  function vkParams() {
    const out = {};
    try {
      const q = new URLSearchParams(window.location.search || '');
      q.forEach(function (value, key) {
        if (key === 'sign' || key === 'odr' || key.indexOf('vk_') === 0) out[key] = value;
      });
    } catch (e) { /* ignore */ }
    return out;
  }

  function metaRead() {
    try {
      const raw = readLS(META_KEY);
      if (!raw) return null;
      const m = JSON.parse(raw);
      return m && typeof m === 'object' ? m : null;
    } catch (e) { return null; }
  }

  function metaWrite(rev, updatedAt) {
    writeLS(META_KEY, JSON.stringify({
      playerKey: Cloud.playerKey,
      rev: rev,
      updated_at: updatedAt || null,
      syncedAt: Date.now()
    }));
  }

  function requestJson(path, options) {
    const opts = options || {};
    const url = baseUrl() + path;
    const init = {
      method: opts.method || 'GET',
      credentials: 'omit',
      cache: 'no-store',
      headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    };

    const run = function () {
      if (typeof AbortController === 'function') {
        const ctrl = new AbortController();
        init.signal = ctrl.signal;
        const t = setTimeout(function () { ctrl.abort(); }, FETCH_TIMEOUT);
        return fetch(url, init).then(function (res) {
          clearTimeout(t);
          return res;
        }, function (err) {
          clearTimeout(t);
          throw err;
        });
      }
      return fetch(url, init);
    };

    return run().then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (json) {
        return { status: res.status, json: json || {} };
      });
    });
  }

  /* playerId игры должен совпадать с тем, что уходит в платежи.
     Для старого сейва без playerId вписываем сгенерированный ID в сейв. */
  function resolveWebId(raw) {
    const g = parseSave(raw);
    let id = g && isHex(g.playerId, 32) ? g.playerId : '';
    if (!id) {
      const stored = readLS(ID_KEY);
      id = isHex(stored, 32) ? stored : randomHex(16);
      if (g) {
        g.playerId = id;
        try {
          raw = JSON.stringify(g);
          if (Sky.Config && Sky.Config.SAVE_KEY) writeLS(Sky.Config.SAVE_KEY, raw);
        } catch (e) { /* ignore */ }
      }
    }
    writeLS(ID_KEY, id);
    Cloud.webId = id;
    Cloud.localRaw = raw || null;
    return id;
  }

  function ensureToken() {
    let token = readLS(TOKEN_KEY);
    if (!isHex(token, 64)) {
      token = randomHex(32);
      writeLS(TOKEN_KEY, token);
    }
    return token;
  }

  Cloud.init = function (localRaw) {
    const vk = vkParams();
    Cloud.localRaw = localRaw || null;
    Cloud.save = null;
    Cloud.rev = 0;
    Cloud.credited = 0;
    Cloud.pushLocal = false;
    Cloud.offline = false;
    Cloud.conflict = false;

    if (vk.vk_user_id && vk.sign) {
      Cloud.mode = 'vk';
      Cloud.playerKey = 'vk:' + vk.vk_user_id;
      Cloud.enabled = true;
      return Cloud._pull().then(function (res) {
        Cloud._bind();
        return res;
      });
    }

    Cloud.mode = 'web';
    const id = resolveWebId(Cloud.localRaw);
    Cloud.playerKey = 'web:' + id;
    const token = ensureToken();
    Cloud.enabled = true;

    return requestJson('/save/register', {
      method: 'POST',
      body: { player: Cloud.playerKey, token: token }
    }).then(function (res) {
      if (res.status === 404 || res.status === 405) {
        Cloud.enabled = false;
        return Cloud._offlineResult();
      }
      if (!res.json || res.json.ok !== true) {
        Cloud.enabled = false;
        if (window.console) console.warn('[cloud] регистрация не удалась', res.status, res.json);
        return Cloud._offlineResult();
      }
      return Cloud._pull();
    }).catch(function () {
      Cloud.offline = true;
      return Cloud._offlineResult();
    }).then(function (res) {
      Cloud._bind();
      return res;
    });
  };

  Cloud._offlineResult = function () {
    const local = parseSave(Cloud.localRaw);
    return {
      save: local || null,
      rev: 0,
      credited: 0,
      pushLocal: false,
      offline: true
    };
  };

  Cloud._pull = function () {
    let path;
    if (Cloud.mode === 'vk') {
      const q = new URLSearchParams();
      const params = vkParams();
      for (const key in params) q.set(key, params[key]);
      path = '/save/get?' + q.toString();
    } else {
      path = '/save/get?player=' + encodeURIComponent(Cloud.playerKey) +
        '&token=' + encodeURIComponent(readLS(TOKEN_KEY));
    }

    return requestJson(path).then(function (res) {
      if (res.status === 404 || res.status === 405) {
        Cloud.enabled = false;
        return Cloud._offlineResult();
      }
      if (res.status !== 200 || !res.json || res.json.ok !== true) {
        Cloud.offline = true;
        return Cloud._offlineResult();
      }

      Cloud.offline = false;
      Cloud.rev = Number(res.json.rev) || 0;
      Cloud.updatedAt = res.json.updated_at || null;
      Cloud.credited = Math.max(0, Math.floor(Number(res.json.credited) || 0));

      const local = parseSave(Cloud.localRaw);
      const meta = metaRead();
      const serverSave = res.json.save && typeof res.json.save === 'object' ? res.json.save : null;
      const forceServer = readLS(FORCE_SERVER_KEY) === '1';

      if (!serverSave) {
        /* На сервере пусто — переносим локальный прогресс. */
        if (forceServer) removeLS(FORCE_SERVER_KEY);
        Cloud.save = local;
        Cloud.pushLocal = !!local;
        return {
          save: local,
          rev: 0,
          credited: 0,
          pushLocal: Cloud.pushLocal,
          offline: false
        };
      }

      /* После конфликта сервер обязан победить: иначе локальная копия
         снова затрёт чужой прогресс. */
      if (forceServer) {
        removeLS(FORCE_SERVER_KEY);
        Cloud.save = serverSave;
        metaWrite(Cloud.rev, Cloud.updatedAt);
        return {
          save: serverSave,
          rev: Cloud.rev,
          credited: Cloud.credited,
          pushLocal: false,
          offline: false
        };
      }

      /* Локальный прогресс, накопленный офлайн, не должен потеряться:
         если сервер не менялся с прошлой синхронизации, а локальный сейв
         новее — отправляем его. Иначе побеждает сервер. */
      const localNewer = !!(meta && meta.playerKey === Cloud.playerKey &&
        meta.rev === Cloud.rev && local &&
        Number(local.lastSeen) > (Number(meta.syncedAt) || 0) + 1500);

      if (localNewer) {
        Cloud.save = local;
        Cloud.pushLocal = true;
        return {
          save: local,
          rev: Cloud.rev,
          credited: 0,
          pushLocal: true,
          offline: false
        };
      }

      Cloud.save = serverSave;
      metaWrite(Cloud.rev, Cloud.updatedAt);
      return {
        save: serverSave,
        rev: Cloud.rev,
        credited: Cloud.credited,
        pushLocal: false,
        offline: false
      };
    }).catch(function () {
      Cloud.offline = true;
      return Cloud._offlineResult();
    });
  };

  Cloud.push = function (raw, options) {
    if (!Cloud.enabled) return Promise.resolve({ ok: false, reason: 'disabled' });
    const save = parseSave(raw);
    if (!save) return Promise.resolve({ ok: false, reason: 'bad_save' });

    const body = { rev: Cloud.rev, save: save };
    if (Cloud.mode === 'vk') {
      body.vk = vkParams();
    } else {
      body.player = Cloud.playerKey;
      body.token = readLS(TOKEN_KEY);
    }

    return requestJson('/save/put', { method: 'POST', body: body }).then(function (res) {
      if (res.status === 200 && res.json && res.json.ok === true) {
        Cloud.offline = false;
        Cloud.conflict = false;
        Cloud.rev = Number(res.json.rev) || Cloud.rev + 1;
        Cloud.updatedAt = res.json.updated_at || null;
        Cloud.credited = Math.max(0, Math.floor(Number(res.json.credited) || 0));
        Cloud._lastPushed = raw;
        Cloud._lastPushAt = Date.now();
        metaWrite(Cloud.rev, Cloud.updatedAt);
        if (Cloud.credited > 0) {
          /* Сервер вплавил покупки в присланный сейв. Чтобы клиент не
             затёр их следующей отправкой, сразу добавляем те же заказы
             в текущую игру. */
          const list = Array.isArray(res.json.orders) ? res.json.orders : [];
          if (Sky.State && Sky.State.game && list.length) {
            const g = Sky.State.game;
            if (!g.gemOrders || typeof g.gemOrders !== 'object') g.gemOrders = {};
            if (!g.resources || typeof g.resources !== 'object') g.resources = {};
            for (const item of list) {
              const id = item && item.order_id != null ? String(item.order_id) : '';
              if (!id || g.gemOrders[id] != null) continue;
              g.gemOrders[id] = Date.now();
              g.resources.gems = Math.max(0, Math.floor(Number(g.resources.gems) || 0)) +
                Math.max(0, Math.floor(Number(item.gems) || 0));
            }
            Cloud._lastPushed = '';
            if (Sky.State.changed) Sky.State.changed();
          }
          try { Sky.Bus.emit('cloud:credited', { gems: Cloud.credited }); } catch (e) { /* ignore */ }
        }
        return { ok: true, rev: Cloud.rev, credited: Cloud.credited };
      }

      if (res.status === 409) {
        Cloud.conflict = true;
        Cloud.rev = Number(res.json && res.json.rev) || Cloud.rev;
        writeLS(CONFLICT_KEY, raw);
        try { Sky.Bus.emit('cloud:conflict', { rev: Cloud.rev }); } catch (e) { /* ignore */ }
        return { ok: false, reason: 'conflict', rev: Cloud.rev };
      }

      if (res.status === 413) {
        Cloud.enabled = false;
        if (window.console) console.warn('[cloud] сейв больше лимита сервера');
        return { ok: false, reason: 'too_large' };
      }

      Cloud.offline = true;
      Cloud._scheduleRetry(raw);
      return { ok: false, reason: 'error', status: res.status };
    }).catch(function () {
      Cloud.offline = true;
      Cloud._scheduleRetry(raw);
      return { ok: false, reason: 'offline' };
    });
  };

  Cloud._scheduleRetry = function (raw) {
    if (Cloud._retry) return;
    const payload = raw || Cloud._dirty || Cloud.localRaw;
    if (!payload) return;
    Cloud._retry = setTimeout(function () {
      Cloud._retry = 0;
      if (Cloud.enabled && payload) Cloud.push(payload);
    }, RETRY_DELAY);
  };

  Cloud.queue = function (raw) {
    if (!Cloud.enabled || !raw) return;
    Cloud.localRaw = raw;
    if (!Cloud._timer) {
      const since = Cloud._lastPushAt ? Date.now() - Cloud._lastPushAt : PUSH_DELAY;
      const wait = Math.max(1000, PUSH_DELAY - since);
      Cloud._timer = setTimeout(function () {
        Cloud._timer = 0;
        Cloud.flush();
      }, wait);
    }
  };

  Cloud.flush = function () {
    if (Cloud._timer) {
      clearTimeout(Cloud._timer);
      Cloud._timer = 0;
    }
    if (!Cloud.enabled) return Promise.resolve({ ok: false });
    const raw = Cloud._dirty || Cloud.localRaw;
    Cloud._dirty = null;
    if (!raw) return Promise.resolve({ ok: false });
    if (raw === Cloud._lastPushed) return Promise.resolve({ ok: true, skipped: true });
    return Cloud.push(raw);
  };

  /* Конфликт: сервер новее. Сохраняем локальную копию в бэкап,
     помечаем «сервер главнее» и перезагружаемся. При старте загрузится
     серверный сейв, локальная копия останется в skyname_cloud_conflict_v1. */
  Cloud.resolveConflict = function () {
    if (Cloud._resolving) return;
    Cloud._resolving = true;
    const local = Cloud._dirty || Cloud.localRaw;
    if (local) writeLS(CONFLICT_KEY, local);
    writeLS(FORCE_SERVER_KEY, '1');
    if (Sky.UI && Sky.UI.toast) {
      Sky.UI.toast('Прогресс обновлён с другого устройства', 'bad', '#i-clock');
    }
    setTimeout(function () { window.location.reload(); }, 700);
  };

  Cloud._bind = function () {
    if (Cloud._bound) return;
    Cloud._bound = true;

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) Cloud.flush();
    });
    window.addEventListener('pagehide', function () {
      if (!Cloud.enabled) return;
      const raw = Cloud._dirty || Cloud.localRaw;
      if (!raw) return;
      try {
        if (navigator.sendBeacon) {
          const body = { rev: Cloud.rev, save: parseSave(raw) };
          if (Cloud.mode === 'vk') body.vk = vkParams();
          else { body.player = Cloud.playerKey; body.token = readLS(TOKEN_KEY); }
          navigator.sendBeacon(baseUrl() + '/save/put',
            new Blob([JSON.stringify(body)], { type: 'application/json' }));
          return;
        }
      } catch (e) { /* ignore */ }
      Cloud.flush();
    });
    window.addEventListener('online', function () {
      if (Cloud.enabled) Cloud.flush();
    });
  };

  /* Авторизация для серверных ПвП-маршрутов: те же данные, что уходят
     в /save/*. Возвращает null, если облако выключено/не авторизовано. */
  Cloud.authPayload = function () {
    if (!Cloud.enabled) return null;
    if (Cloud.mode === 'vk') {
      const vk = vkParams();
      if (!vk.vk_user_id || !vk.sign) return null;
      return { vk: vk };
    }
    if (!Cloud.playerKey || Cloud.playerKey.indexOf('web:') !== 0) return null;
    const token = readLS(TOKEN_KEY);
    if (!isHex(token, 64)) return null;
    return { player: Cloud.playerKey, token: token };
  };

  /* Удаление облачных данных по требованию игрока (правила ВК 1.1.10). */
  Cloud.deleteAll = function () {
    if (!Cloud.playerKey) return Promise.resolve({ ok: true, local: true });
    const body = Cloud.mode === 'vk'
      ? { vk: vkParams() }
      : { player: Cloud.playerKey, token: readLS(TOKEN_KEY) };
    return requestJson('/save/delete', { method: 'POST', body: body }).then(function (res) {
      if (res.status === 200 && res.json && res.json.ok === true) {
        removeLS(META_KEY);
        removeLS(CONFLICT_KEY);
        removeLS(FORCE_SERVER_KEY);
        removeLS(TOKEN_KEY);
        removeLS(ID_KEY);
        Cloud.save = null;
        Cloud.rev = 0;
        Cloud.enabled = false;
        return { ok: true };
      }
      return { ok: false, status: res.status, error: (res.json && res.json.error) || 'error' };
    }).catch(function () {
      return { ok: false, error: 'offline' };
    });
  };

  /* Ответ на cloud:conflict в main.js. */
  if (Sky.Bus && Sky.Bus.on) {
    Sky.Bus.on('cloud:conflict', function () {
      Cloud.resolveConflict();
    });
  }
})();
