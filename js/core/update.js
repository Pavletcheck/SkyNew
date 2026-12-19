/* SkyNew — проверка обновлений при загрузке.
 *
 * Игроку не нужно нажимать Ctrl+F5: при старте сравниваем версию клиента
 * (query-параметр ?v= в адресе либо ?v= у собственного <script>) с версией
 * из version.json в корне сайта. Если они различаются — показываем
 * «Обновляем игру…» и перезагружаем страницу с новым ?v=.
 *
 * VK launch-параметры (vk_app_id, vk_user_id, sign, odr, ...) не теряются:
 * перезагрузка идёт через new URL(location.href), меняются только v и r.
 *
 * API:
 *   Sky.Update.check()  -> Promise<boolean>  true — начата перезагрузка
 *   Sky.Update.watch()  -> подписка на visibilitychange (не чаще раза в 5 мин)
 */
(function () {
  window.Sky = window.Sky || {};
  const Update = Sky.Update = Sky.Update || {};

  const REMOTE_URL = 'version.json';
  const FETCH_TIMEOUT = 2500;          // дольше не держим игрока перед стартом
  const WATCH_INTERVAL = 5 * 60 * 1000; // проверка при возврате на вкладку
  const TRY_KEY = 'sky_update_try';    // защита от цикла перезагрузок

  const MSG_UPDATING = 'Обновляем игру…';
  const MSG_FAILED = 'Не удалось обновиться, закройте и откройте игру';

  let busy = false;
  let lastWatch = 0;
  let pendingRemote = '';
  let battleHookBound = false;

  /* Локальная версия: сначала ?v= из адресной строки, затем из src
     нашего скрипта (и на всякий случай — любого скрипта с ?v=). */
  function localVersion() {
    // Сначала — фактически загруженный скрипт: после принудительной
    // перезагрузки в адресе уже может стоять новый ?v=, а index.html
    // ещё отдаётся старым (кэш/CDN). Ориентируемся на реальный билд.
    const srcs = [
      'script[src*="js/core/update.js"]',
      'script[src*="?v="]'
    ];
    for (let i = 0; i < srcs.length; i++) {
      let el = null;
      try { el = document.querySelector(srcs[i]); } catch (e) { el = null; }
      if (!el) continue;
      const src = el.getAttribute('src') || '';
      const q = src.indexOf('?');
      if (q < 0) continue;
      try {
        const v = new URLSearchParams(src.slice(q + 1)).get('v');
        if (v) return v;
      } catch (e) { /* ignore */ }
    }

    try {
      const v = new URL(location.href).searchParams.get('v');
      if (v) return v;
    } catch (e) { /* ignore */ }
    return '';
  }

  /* version.json с обходом кэша. null — 404, битый JSON, оффлайн, таймаут. */
  function fetchRemoteVersion() {
    return new Promise((resolve) => {
      if (typeof fetch !== 'function') { resolve(null); return; }
      let done = false;
      let timer = 0;
      const finish = (val) => {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        resolve(val);
      };
      timer = setTimeout(() => finish(null), FETCH_TIMEOUT);

      let req;
      try {
        req = fetch(REMOTE_URL + '?t=' + Date.now(), { cache: 'no-store' });
      } catch (e) { finish(null); return; }

      Promise.resolve(req).then((res) => {
        if (!res || !res.ok) { finish(null); return; }
        return res.json().then((data) => {
          const v = data && typeof data.version === 'string' ? data.version.trim() : '';
          finish(v || null);
        }).catch(() => finish(null));
      }).catch(() => finish(null));
    });
  }

  /* Оверлей загрузчика: показываем, что игра обновляется. */
  function showUpdating(text) {
    const status = document.getElementById('loader-status');
    if (status) status.textContent = text;

    const fill = document.getElementById('loader-fill');
    if (fill) fill.style.width = '100%';

    const loader = document.getElementById('loader');
    if (loader) {
      loader.classList.remove('hidden');
      loader.classList.add('is-updating');
    }

    const ui = document.getElementById('ui');
    if (ui) ui.classList.add('hidden');

    const play = document.getElementById('btn-play');
    if (play) {
      play.disabled = true;
      play.classList.add('hidden');
    }
  }

  function notifyFailed() {
    try {
      if (Sky.UI && Sky.UI.toast) {
        Sky.UI.toast(MSG_FAILED, 'bad');
        return;
      }
    } catch (e) { /* ignore */ }
    const status = document.getElementById('loader-status');
    if (status) status.textContent = MSG_FAILED;
    try { console.warn('[update] ' + MSG_FAILED); } catch (e) { /* ignore */ }
  }

  /* Перезагрузка на новую версию с сохранением всех текущих query-параметров. */
  function reloadWithVersion(remote) {
    showUpdating(MSG_UPDATING);
    try { sessionStorage.setItem(TRY_KEY, remote); } catch (e) { /* ignore */ }

    let target = '';
    try {
      const u = new URL(location.href);
      u.searchParams.set('v', remote);
      u.searchParams.set('r', String(Date.now()));
      target = u.toString();
    } catch (e) {
      // совсем старый браузер: хотя бы не теряем search целиком
      const search = location.search || '';
      const re = /([?&])v=[^&]*/;
      const next = re.test(search)
        ? search.replace(re, '$1v=' + encodeURIComponent(remote))
        : (search ? search + '&v=' + encodeURIComponent(remote) : '?v=' + encodeURIComponent(remote));
      target = location.pathname + next + '&r=' + Date.now();
    }

    // даём браузеру отрисовать надпись «Обновляем игру…»
    setTimeout(() => {
      try { location.replace(target); }
      catch (e) {
        try { location.href = target; } catch (e2) { /* ниже — страховка */ }
      }
    }, 60);

    /* Страховка для WebView/iOS: если переход почему-то не случился, не
       оставляем игрока навсегда на экране «Обновляем игру…». Снимаем оверлей
       и продолжаем обычный запуск (TRY_KEY уже не даст цикл перезагрузок). */
    setTimeout(() => {
      try {
        const loader = document.getElementById('loader');
        if (loader) loader.classList.remove('is-updating');
      } catch (e) { /* ignore */ }
      notifyFailed();
      try {
        if (window.Sky && typeof Sky.boot === 'function') {
          Promise.resolve(Sky.boot()).catch(function () { /* ignore */ });
        }
      } catch (e) { /* ignore */ }
    }, 6000);
  }

  function inBattle() {
    try { return !!(window.Sky && Sky.Scenes && Sky.Scenes.currentName === 'battle'); } catch (e) { return false; }
  }

  function schedulePendingReload(remote) {
    pendingRemote = remote;
    if (battleHookBound) return;
    battleHookBound = true;
    const tryLater = function () {
      if (!pendingRemote) return;
      if (inBattle()) return;
      const r = pendingRemote;
      pendingRemote = '';
      try {
        const p = Update.check();
        if (p && typeof p.then === 'function') p.catch(function () { /* тихо */ });
      } catch (e) { /* тихо */ }
    };
    try {
      if (Sky.Bus && typeof Sky.Bus.on === 'function') {
        Sky.Bus.on('scene:changed', function (name) {
          if (name !== 'battle') tryLater();
        });
      }
    } catch (e) { /* ignore */ }
    try {
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') tryLater();
      });
    } catch (e) { /* ignore */ }
  }

  /* Текущая версия клиента (из ?v= или script src) — для экрана загрузки/настроек. */
  Update.version = function () {
    return localVersion();
  };

  /* Проверка версии. true — перезагрузка начата, boot должен остановиться. */
  Update.check = async function () {
    if (busy) return false;
    busy = true;
    try {
      const local = localVersion();
      if (!local) return false; // версии нет ни в адресе, ни в script src — сравнивать нечего

      const remote = await fetchRemoteVersion();
      if (!remote || remote === local) return false;

      // Уже пробовали обновиться до этой версии, а она всё ещё не применилась:
      // не зацикливаемся на перезагрузках, играем как есть.
      let tried = '';
      try { tried = sessionStorage.getItem(TRY_KEY) || ''; } catch (e) { tried = ''; }
      if (tried && tried === remote) {
        notifyFailed();
        return false;
      }

      // Не подменяем страницу посреди активного боя: запомним версию и
      // перезагрузимся, как только игрок выйдет из боя/вернётся на вкладку.
      if (inBattle()) {
        schedulePendingReload(remote);
        return false;
      }

      // Скоординировать с service worker: если новый SW ждёт активации,
      // просим его skipWaiting до перезагрузки на новую версию.
      try {
        if (Sky.PWA && typeof Sky.PWA.applyUpdate === 'function') Sky.PWA.applyUpdate();
      } catch (e) { /* ignore */ }

      reloadWithVersion(remote);
      return true;
    } finally {
      busy = false;
    }
  };

  /* Проверка при возврате на вкладку — не чаще раза в 5 минут. */
  Update.watch = function () {
    if (Update._watching) return;
    Update._watching = true;
    lastWatch = Date.now(); // первая проверка — не раньше чем через 5 минут после старта
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastWatch < WATCH_INTERVAL) return;
      lastWatch = now;
      try {
        const p = Update.check();
        if (p && p.then) p.catch(function () { /* тихо */ });
      } catch (e) { /* тихо */ }
    });
  };
})();
