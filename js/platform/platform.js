/* Платформа: Яндекс Игры / ВК / standalone-сайт (Prodamus) */
(function () {
  window.Sky = window.Sky || {};

  /* 32 hex-символа: идентификатор игрока для веб-платежей.
     Криптостойкий источник, если доступен; иначе Math.random. */
  function newPlayerId() {
    try {
      const c = window.crypto || window.msCrypto;
      if (c && typeof c.getRandomValues === 'function') {
        const bytes = new Uint8Array(16);
        c.getRandomValues(bytes);
        let out = '';
        for (let i = 0; i < bytes.length; i++) {
          out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
        }
        return out;
      }
    } catch (e) { /* fallback ниже */ }
    let out = '';
    for (let i = 0; i < 32; i++) {
      out += '0123456789abcdef'[Math.floor(Math.random() * 16)];
    }
    return out;
  }

  function telegramWebApp() {
    try { return (window.Telegram && window.Telegram.WebApp) || null; }
    catch (e) { return null; }
  }

  const TG_SESSION_KEY = 'skyname_tg_init_v1';
  function tgSessionInit() {
    try { return String(sessionStorage.getItem(TG_SESSION_KEY) || ''); }
    catch (e) { return ''; }
  }
  function tgSessionSave(raw) {
    try { if (raw) sessionStorage.setItem(TG_SESSION_KEY, String(raw)); }
    catch (e) { /* ignore */ }
  }

  function telegramLaunchContext() {
    try {
      const hash = String((window.location && window.location.hash) || '');
      const search = String((window.location && window.location.search) || '');
      if (/(?:^|[#&?])(tgWebAppData|tgWebAppPlatform|tgWebAppVersion|tgWebAppStartParam)=/.test(hash)) return true;
      if (/(?:^|[?&])(tgWebAppData|tgWebAppPlatform|tgWebAppVersion|tgWebAppStartParam)=/.test(search)) return true;
    } catch (e) { /* ignore */ }
    try {
      const tg = telegramWebApp();
      if (tg && typeof tg.initData === 'string' && tg.initData) return true;
    } catch (e) { /* ignore */ }
    /* Перезагрузка внутри Telegram WebView (например, после подтягивания
       облачного сейва) может потерять hash — initData держим в sessionStorage
       этой вкладки/WebView. */
    if (tgSessionInit()) return true;
    return false;
  }

  function telegramLaunchParams() {
    const out = {};
    try {
      const hash = String((window.location && window.location.hash) || '').replace(/^#/, '');
      const search = String((window.location && window.location.search) || '').replace(/^\?/, '');
      [search, hash].forEach(function (src) {
        if (!src) return;
        let sp;
        try { sp = new URLSearchParams(src); } catch (e) { return; }
        sp.forEach(function (value, key) {
          if (key.indexOf('tgWebApp') === 0 && out[key] == null) out[key] = value;
        });
      });
    } catch (e) { /* ignore */ }
    return out;
  }

  function telegramRawInitDataFromUrl() {
    const params = telegramLaunchParams();
    const value = params.tgWebAppData;
    if (typeof value === 'string' && value.trim()) return value.trim();
    return tgSessionInit().trim();
  }

  function parseTelegramUserId(raw) {
    try {
      const sp = new URLSearchParams(String(raw || ''));
      const user = JSON.parse(sp.get('user') || '{}');
      const id = user && user.id != null ? String(user.id) : '';
      return /^\d{1,20}$/.test(id) ? id : '';
    } catch (e) { return ''; }
  }

  /* Минимальная замена официального telegram-web-app.js: на сети, где
     telegram.org недоступен, игра всё равно получает initData из launch-hash
     и может открыть Mini App. Если Telegram-клиент предоставляет
     TelegramWebviewProxy, базовые команды (ready/expand/цвета/свайпы)
     отправляются ему. */
  function createTelegramFallback() {
    const params = telegramLaunchParams();
    const raw = telegramRawInitDataFromUrl();
    let unsafe = {};
    try {
      const sp = new URLSearchParams(raw || '');
      if (sp.get('user')) unsafe = { user: JSON.parse(sp.get('user') || '{}') };
    } catch (e) { unsafe = {}; }
    const handlers = {};
    function postEvent(name, data) {
      try {
        const proxy = window.TelegramWebviewProxy;
        if (proxy && typeof proxy.postEvent === 'function') {
          proxy.postEvent(name, JSON.stringify(data == null ? {} : data));
        }
      } catch (e) { /* ignore */ }
    }
    function emit(name, data) {
      const list = handlers[name] || [];
      for (let i = 0; i < list.length; i++) {
        try { list[i](data); } catch (e) { /* ignore */ }
      }
    }
    function viewportHeight() {
      try {
        const vv = window.visualViewport;
        const h = (vv && vv.height > 0) ? vv.height : window.innerHeight;
        return Number(h) > 0 ? Math.round(Number(h)) : 0;
      } catch (e) { return 0; }
    }
    const webApp = {
      initData: raw,
      initDataUnsafe: unsafe,
      platform: params.tgWebAppPlatform || '',
      version: params.tgWebAppVersion || '',
      colorScheme: 'dark',
      themeParams: {},
      isExpanded: true,
      viewportHeight: viewportHeight(),
      viewportStableHeight: viewportHeight(),
      safeAreaInset: { top: 0, bottom: 0, left: 0, right: 0 },
      contentSafeAreaInset: { top: 0, bottom: 0, left: 0, right: 0 },
      ready: function () { postEvent('web_app_ready'); },
      expand: function () { this.isExpanded = true; postEvent('web_app_expand'); },
      close: function () {
        postEvent('web_app_close');
        try { if (typeof window.close === 'function') window.close(); } catch (e) { /* ignore */ }
      },
      disableVerticalSwipes: function () {
        postEvent('web_app_setup_swipe_behavior', { allow_vertical_swipe: false });
      },
      enableVerticalSwipes: function () {
        postEvent('web_app_setup_swipe_behavior', { allow_vertical_swipe: true });
      },
      enableClosingConfirmation: function () {
        postEvent('web_app_setup_closing_behavior', { need_confirmation: true });
      },
      disableClosingConfirmation: function () {
        postEvent('web_app_setup_closing_behavior', { need_confirmation: false });
      },
      setHeaderColor: function (color) { postEvent('web_app_set_header_color', { color: color }); },
      setBackgroundColor: function (color) { postEvent('web_app_set_background_color', { color: color }); },
      onEvent: function (name, fn) {
        if (typeof fn !== 'function') return;
        (handlers[name] = handlers[name] || []).push(fn);
      },
      offEvent: function (name, fn) {
        const list = handlers[name] || [];
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
      BackButton: {
        isVisible: false,
        show: function () { this.isVisible = true; postEvent('web_app_setup_back_button', { is_visible: true }); },
        hide: function () { this.isVisible = false; postEvent('web_app_setup_back_button', { is_visible: false }); },
        onClick: function (fn) { webApp.onEvent('backButtonClicked', fn); },
        offClick: function (fn) { webApp.offEvent('backButtonClicked', fn); }
      }
    };
    try {
      const sync = function () {
        const h = viewportHeight();
        if (h > 0) {
          webApp.viewportHeight = h;
          webApp.viewportStableHeight = h;
        }
        emit('viewportChanged', { isStateStable: true });
      };
      if (window && typeof window.addEventListener === 'function') {
        window.addEventListener('resize', sync);
        setTimeout(sync, 60);
      }
      if (window && window.visualViewport && typeof window.visualViewport.addEventListener === 'function') {
        window.visualViewport.addEventListener('resize', sync);
      }
      if (window && typeof window.addEventListener === 'function') {
        window.addEventListener('keydown', function (ev) {
          if (ev && (ev.key === 'Escape' || ev.key === 'Esc')) emit('backButtonClicked', {});
        });
      }
    } catch (e) { /* ignore */ }
    return webApp;
  }

  const P = {
    id: 'local',
    sdk: null,
    player: null,
    launchParams: null,
    authError: '',
    _vkBound: false,
    _tgBound: false,
    tg: null,
    tgInitData: '',
    tgUserId: '',
    _saveQueued: null,
    /* Подписка «Небесный пропуск» с сервера (web). null — не загружена. */
    webSubscription: null,

    /* Покупки включаются только после запуска сервера: в ВК — get_item /
       order_status_change и модерация VK, на сайте — Prodamus (ссылка и
       webhook). Источник истины — Sky.Config.PAYMENTS, читается динамически;
       paymentsEnabled можно переопределить вручную (для отладки/тестов). */
    _paymentsOverride: null,

    get paymentsEnabled() {
      if (this._paymentsOverride != null) return this._paymentsOverride === true;
      const cfg = (Sky.Config && Sky.Config.PAYMENTS) || {};
      return cfg.enabled === true;
    },

    set paymentsEnabled(v) {
      this._paymentsOverride = (v == null) ? null : (v === true);
    },

    get paymentsUrl() {
      const cfg = (Sky.Config && Sky.Config.PAYMENTS) || {};
      return String(cfg.url || '').replace(/\/+$/, '');
    },

    /* Раздельные флаги: голоса ВК и карта/СБП на сайте включаются независимо.
       enabled — общий выключатель, vk/web — конкретный способ оплаты. */
    get vkPaymentsEnabled() {
      const cfg = (Sky.Config && Sky.Config.PAYMENTS) || {};
      return this.paymentsEnabled === true && cfg.vk !== false;
    },

    get webPaymentsEnabled() {
      const cfg = (Sky.Config && Sky.Config.PAYMENTS) || {};
      return this.paymentsEnabled === true && cfg.web === true;
    },

    /* Стабильный id игрока для веб-платежей. Хранится в сейве; старым
       сохранениям и облачному сейву без поля выдаём новый и сохраняем. */
    playerId() {
      const S = Sky.State;
      const g = S && S.game;
      if (!g) return '';
      let id = g.playerId;
      if (typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id)) {
        id = newPlayerId();
        g.playerId = id;
        try {
          if (typeof S.changed === 'function') S.changed();
          else if (typeof S.scheduleSave === 'function') S.scheduleSave();
        } catch (e) { /* ignore */ }
      }
      return id;
    },

    async init() {
      await this.loadSdk();

      // Telegram Mini Apps
      if (telegramLaunchContext() || telegramWebApp()) {
        const tg = telegramWebApp() || createTelegramFallback();
        if (!window.Telegram) window.Telegram = { WebApp: tg };
        else if (!window.Telegram.WebApp) window.Telegram.WebApp = tg;
        this.id = 'telegram';
        this.tg = tg;
        this.tgInitData = (tg && typeof tg.initData === 'string' && tg.initData)
          ? tg.initData
          : telegramRawInitDataFromUrl();
        if (this.tgInitData) tgSessionSave(this.tgInitData);
        this.tgUserId = parseTelegramUserId(this.tgInitData);
        if (tg) {
          try { if (typeof tg.ready === 'function') tg.ready(); } catch (e) { /* ignore */ }
          try { if (typeof tg.expand === 'function') tg.expand(); } catch (e) { /* ignore */ }
          try { if (typeof tg.disableVerticalSwipes === 'function') tg.disableVerticalSwipes(); } catch (e) { /* ignore */ }
          try { if (typeof tg.setHeaderColor === 'function') tg.setHeaderColor('#1e2942'); } catch (e) { /* ignore */ }
          try { if (typeof tg.setBackgroundColor === 'function') tg.setBackgroundColor('#1e2942'); } catch (e) { /* ignore */ }
          this._bindTelegramEvents(tg);
          this._syncTelegramViewport(tg);
        }
        this.applyPlatformMode();
        if (this.tgInitData) {
          /* Проверка /tg/auth идёт в фоне и не держит загрузку: при нестабильной
             сети/переключении VPN запрос может зависнуть, а initData всё равно
             проверит сам сервер на /save/get и /save/put. */
          this.tgVerifyPromise = this.verifyLaunch().catch(function () { return null; });
        } else {
          await this.verifyLaunch();
        }
        return this.id;
      }

      // Яндекс Игры
      if (window.YaGames) {
        try {
          this.sdk = await window.YaGames.init();
          this.id = 'yandex';
          try {
            const player = await this.sdk.getPlayer({ scopes: false });
            this.player = player;
          } catch (e) { /* гость */ }
          this.applyPlatformMode();
          return this.id;
        } catch (e) {
          console.warn('[platform] Яндекс SDK не инициализировался', e);
        }
      }

      // ВК
      if (window.vkBridge) {
        try {
          /* В обычном браузере VKWebAppInit может никогда не ответить.
             Не позволяем загрузке зависнуть (правила ВК 2.2.2). */
          await Promise.race([
            window.vkBridge.send('VKWebAppInit', {}),
            new Promise(function (_, reject) {
              setTimeout(function () { reject(new Error('VKWebAppInit timeout')); }, 3500);
            })
          ]);
          this.id = 'vk';
          this._parseLaunch();
          this._bindVkEvents();
          this.applyPlatformMode();
          await this.verifyLaunch();
          return this.id;
        } catch (e) {
          console.warn('[platform] VK Bridge не инициализировался', e);
        }
      }

      this.id = 'local';
      /* Если страница открыта с VK-параметрами, но bridge не поднялся,
         всё равно считаем это VK-контекстом: нельзя показывать оплату
         картой внутри ВК (правила 5.2.5). */
      this.applyPlatformMode();
      if (this._vkContext()) await this.verifyLaunch();
      return this.id;
    },

    /* Публичный признак VK-контекста: используется UI и оплатой. */
    isVkContext() {
      return this._vkContext();
    },

    isTelegramContext() {
      return this._tgContext();
    },

    _tgContext() {
      return telegramLaunchContext();
    },

    /* Скрываем в ВК всё, что относится к standalone-сайту: юридические
       ссылки и оплату картой. Класс на body читает CSS. */
    applyPlatformMode() {
      try {
        document.body.classList.toggle('vk-mode', this._vkContext());
        document.body.classList.toggle('tg-mode', this.isTelegramContext());
      } catch (e) { /* ignore */ }
    },

    _syncTelegramViewport(tg) {
      try {
        const root = document.documentElement;
        if (!root || !root.style) return;
        const vh = Number(tg && (tg.viewportHeight || tg.viewportStableHeight || 0));
        if (Number.isFinite(vh) && vh > 0) {
          root.style.setProperty('--vvh', Math.round(vh) + 'px');
        }
        const sa = (tg && tg.safeAreaInset) || {};
        const ca = (tg && tg.contentSafeAreaInset) || {};
        const top = Math.max(0, Number(sa.top) || 0) + Math.max(0, Number(ca.top) || 0);
        const bottom = Math.max(0, Number(sa.bottom) || 0) + Math.max(0, Number(ca.bottom) || 0);
        if (top > 0) root.style.setProperty('--safe-t', Math.round(top) + 'px');
        else if (typeof root.style.removeProperty === 'function') root.style.removeProperty('--safe-t');
        if (bottom > 0) root.style.setProperty('--safe-b', Math.round(bottom) + 'px');
        else if (typeof root.style.removeProperty === 'function') root.style.removeProperty('--safe-b');
      } catch (e) { /* ignore */ }
    },

    _bindTelegramEvents(tg) {
      if (this._tgBound || !tg || typeof tg.onEvent !== 'function') return;
      this._tgBound = true;
      const self = this;
      try {
        tg.onEvent('viewportChanged', function () { self._syncTelegramViewport(tg); });
        tg.onEvent('deactivated', function () {
          try { if (Sky.Audio && typeof Sky.Audio.suspend === 'function') Sky.Audio.suspend(); } catch (e) { /* ignore */ }
        });
        tg.onEvent('activated', function () {
          try { if (Sky.Audio && typeof Sky.Audio.resume === 'function') Sky.Audio.resume(); } catch (e) { /* ignore */ }
        });
        tg.onEvent('backButtonClicked', function () {
          try {
            if (Sky.UI && typeof Sky.UI._onPlatformBack === 'function' && Sky.UI._onPlatformBack()) return;
          } catch (e) { /* ignore */ }
        });
      } catch (e) { /* ignore */ }
    },

    /* Проверка подписи launch-параметров на сервере (правила 1.2.2).
       invalid_sign/bad_app/missing_sign — блокируем запуск;
       offline/no_server — играем офлайн, но без платежей. */
    async verifyLaunch() {
      if (telegramLaunchContext() || this.id === 'telegram') return this.verifyTelegramLaunch();
      if (!this._vkContext()) return { ok: true, mode: 'local' };
      const params = this.launchParams || this._parseLaunch();
      if (!params.sign || !params.vk_user_id) {
        this.authError = 'missing_sign';
        return { ok: false, error: 'missing_sign' };
      }
      const base = this.paymentsUrl || (window.location && window.location.origin) || '';
      const q = new URLSearchParams();
      for (const key in params) {
        if (params[key] == null) continue;
        q.set(key, String(params[key]));
      }
      try {
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 5000);
        let res;
        try {
          res = await fetch(base + '/vk/auth?' + q.toString(), {
            credentials: 'omit',
            signal: ctrl ? ctrl.signal : undefined
          });
        } finally {
          clearTimeout(timer);
        }
        const data = await res.json().catch(function () { return {}; });
        if (res.ok && data && data.ok === true) {
          this.authError = '';
          return { ok: true, user_id: data.user_id };
        }
        if (res.status === 404 || res.status === 405) {
          this.authError = 'no_server';
          return { ok: false, error: 'no_server' };
        }
        /* Блокируем только явный отказ в авторизации (403) и битый запрос
           (400). 5xx/503 — это сбой сервера: играем офлайн без платежей,
           чтобы один упавший VPS не делал игру недоступной. */
        if (res.status === 403 || res.status === 400) {
          this.authError = 'invalid_sign';
          return { ok: false, error: 'invalid_sign' };
        }
        this.authError = 'offline';
        return { ok: false, error: 'offline' };
      } catch (e) {
        this.authError = 'offline';
        return { ok: false, error: 'offline' };
      }
    },

    /* Проверка initData на сервере (для понятной ошибки на старте).
       Облако/экономика/PvP сами проверяют initData на каждом запросе. */
    async verifyTelegramLaunch() {
      const raw = this.tgInitData || (function () {
        try {
          const tg = telegramWebApp();
          if (tg && typeof tg.initData === 'string' && tg.initData) return tg.initData;
        } catch (e) { /* ignore */ }
        return telegramRawInitDataFromUrl();
      })();
      if (!raw) {
        this.authError = 'missing_init';
        return { ok: false, error: 'missing_init' };
      }
      const base = this.paymentsUrl || (window.location && window.location.origin) || '';
      try {
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 3500);
        let res;
        try {
          res = await fetch(base + '/tg/auth', {
            method: 'POST',
            credentials: 'omit',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ initData: raw }),
            signal: ctrl ? ctrl.signal : undefined
          });
        } finally {
          clearTimeout(timer);
        }
        const data = await res.json().catch(function () { return {}; });
        if (res.ok && data && data.ok === true) {
          this.authError = '';
          if (data.user_id != null) this.tgUserId = String(data.user_id);
          return { ok: true, user_id: data.user_id };
        }
        if (res.status === 404 || res.status === 405) {
          this.authError = 'no_server';
          return { ok: false, error: 'no_server' };
        }
        if (res.status === 403 || res.status === 400) {
          this.authError = 'invalid_init';
          return { ok: false, error: 'invalid_init' };
        }
        this.authError = 'offline';
        return { ok: false, error: 'offline' };
      } catch (e) {
        this.authError = 'offline';
        return { ok: false, error: 'offline' };
      }
    },

    /* VK: звук не должен играть после сворачивания приложения (2.2.5). */
    _bindVkEvents() {
      if (this._vkBound || !window.vkBridge || typeof window.vkBridge.subscribe !== 'function') return;
      this._vkBound = true;
      try {
        window.vkBridge.subscribe(function (ev) {
          const type = ev && ev.detail && ev.detail.type;
          if (type === 'VKWebAppViewHide') {
            if (Sky.Audio && Sky.Audio.suspend) Sky.Audio.suspend();
          } else if (type === 'VKWebAppViewRestore') {
            if (Sky.Audio && Sky.Audio.resume) Sky.Audio.resume();
          }
        });
      } catch (e) { /* ignore */ }
    },

    /* Launch-параметры VK: серверу нужны ВСЕ vk_*-поля для проверки подписи (sig). */
    _parseLaunch() {
      const out = {};
      try {
        const q = new URLSearchParams(window.location.search || '');
        q.forEach(function (value, key) {
          if (key === 'sign' || key === 'odr' || key.indexOf('vk_') === 0) out[key] = value;
        });
      } catch (e) { /* ignore */ }
      this.launchParams = out;
      return out;
    },

    /* Внутри VK Mini App игра открывается в iframe на нашем домене
       (pavletcheck.github.io), поэтому hostname никогда не равен vk.com.
       Контекст VK определяем ещё и по launch-параметрам. */
    _vkContext() {
      const host = location.hostname || '';
      if (/(^|\.)vk\.(com|ru)$/.test(host)) return true;
      try {
        const q = new URLSearchParams(location.search || '');
        return q.has('vk_app_id') || q.has('vk_user_id') || q.has('vk_platform');
      } catch (e) { return false; }
    },

    loadSdk() {
      const host = location.hostname || '';
      const add = (src) => new Promise(resolve => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = () => resolve(true);
        s.onerror = () => resolve(false);
        document.head.appendChild(s);
        setTimeout(() => resolve(false), 6000);
      });
      if (telegramLaunchContext() && !telegramWebApp()) {
        // Официальный telegram-web-app.js не грузим с внешнего домена:
        // в сетях с блокировкой telegram.org это ломало запуск Mini App.
        // Минимальный fallback создаётся ниже из launch-hash.
        return Promise.resolve(false);
      }
      if (!window.YaGames && /(^|\.)yandex\.(ru|com|net)$/.test(host)) {
        return add('https://yandex.ru/games/sdk/v2');
      }
      // Вне VK bridge не грузим: не нужен лишний запрос и warning в консоли.
      if (!window.vkBridge && this._vkContext()) {
        return add('https://unpkg.com/@vkontakte/vk-bridge/dist/browser.min.js');
      }
      return Promise.resolve(false);
    },

    async save(raw) {
      if (this.id === 'yandex' && this.player && this.player.setData) {
        clearTimeout(this._saveQueued);
        this._saveQueued = setTimeout(() => {
          try { this.player.setData({ save: raw }).catch(() => {}); } catch (e) { /* ignore */ }
        }, 1200);
      } else if (this.id === 'vk') {
        try {
          localStorage.setItem('skyname_vk_save', raw);
        } catch (e) { /* ignore */ }
      }
    },

    async load() {
      try {
        if (this.id === 'yandex' && this.player && this.player.getData) {
          const data = await this.player.getData(['save']);
          return (data && data.save) || null;
        }
        if (this.id === 'vk') {
          return localStorage.getItem('skyname_vk_save');
        }
      } catch (e) { /* ignore */ }
      return null;
    },

    gameReady() {
      // Только Яндекс: сигнал «игра загрузилась». На VK никаких вызовов —
      // реклама не должна показываться автоматически без действия игрока.
      if (this.id === 'yandex' && this.sdk && this.sdk.features && this.sdk.features.LoadingAPI) {
        try { this.sdk.features.LoadingAPI.ready(); } catch (e) { /* ignore */ }
      }
    },

    async showAd(kind) {
      kind = kind || 'rewarded';
      try {
        if (this.id === 'yandex' && this.sdk && this.sdk.adv) {
          return await new Promise(resolve => {
            let done = false;
            const finish = (v) => { if (!done) { done = true; resolve(v); } };
            try {
              this.sdk.adv.showRewardedVideo({
                callbacks: {
                  onRewarded: () => finish(true),
                  onClose: () => finish(false),
                  onError: () => finish(false)
                }
              });
            } catch (e) { finish(false); }
          });
        }
        if (this.id === 'vk') {
          const res = await window.vkBridge.send('VKWebAppShowNativeAds', { ad_format: 'reward' });
          return !!(res && res.result);
        }
      } catch (e) { /* ignore */ }
      return false;
    },

    canShowAd() {
      return this.id === 'yandex' || this.id === 'vk';
    },

    /* Покупки за голоса доступны только в VK, только с сервером и только
       при включённых VK-платежах (Sky.Config.PAYMENTS.enabled + vk). */
    canPurchase() {
      return this.id === 'vk' && this.vkPaymentsEnabled === true &&
        !!this.paymentsUrl && !!window.vkBridge;
    },

    /* Веб-оплата: standalone-сайт (не VK/Яндекс), включённая карта/СБП
       (Sky.Config.PAYMENTS.web === true), адрес API и playerId. */
    canWebPay() {
      return this.webPaymentsEnabled === true && !!this.paymentsUrl &&
        this.id === 'local' && !this._vkContext() && !this._tgContext() && !!this.playerId();
    },

    /* vk — покупки за голоса; web — карта/СБП через Prodamus; null — нельзя. */
    purchaseMode() {
      if (this.canPurchase()) return 'vk';
      if (this.canWebPay()) return 'web';
      return null;
    },

    /* ready/web — можно платить; soon — VK, но сервер/модерация ещё не готовы;
       unavailable — платформа не поддерживает покупки. */
    purchaseState() {
      if (this.canPurchase()) return 'ready';
      if (this.canWebPay()) return 'web';
      if (this.id === 'vk') return 'soon';
      return 'unavailable';
    },

    /* Заказы с сервера: сервер проверяет подпись launch-параметров (sign,
       vk_app_id) и отдаёт список покупок. Клиент по нему только начисляет
       chargeable-заказы, которых ещё нет в сейве.
       null — платформа/сервер недоступны; ошибки не шумят в консоль. */
    async syncPurchases() {
      // VK: прежний контракт, ничего не меняем.
      if (this.id === 'vk') {
        if (!this.paymentsUrl || !window.vkBridge) return null;
        let params = this.launchParams;
        if (!params) params = this._parseLaunch();
        params = params || {};

        const q = new URLSearchParams();
        for (const key in params) {
          if (params[key] == null) continue;
          q.set(key, String(params[key]));
        }
        const url = this.paymentsUrl + '/vk/purchases?' + q.toString();

        try {
          const res = await fetch(url, { credentials: 'omit' });
          if (!res || !res.ok) return null;
          return await res.json();
        } catch (e) {
          if (Sky.Config && Sky.Config.DEBUG) console.warn('[platform] syncPurchases', e);
          return null;
        }
      }

      // Web: заказы и подписка по playerId. Только для владельца:
      // сервер требует token из облачной пары (иначе 403).
      if (this.canWebPay()) {
        const C = Sky.Cloud;
        const auth = (C && typeof C.authPayload === 'function') ? C.authPayload() : null;
        const player = auth && auth.player ? String(auth.player).replace(/^web:/, '') : '';
        if (!player || !auth.token) return null;
        try {
          const res = await fetch(this.paymentsUrl + '/pay/purchases', {
            method: 'POST',
            credentials: 'omit',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ player: player, token: auth.token })
          });
          if (!res || !res.ok) return null;
          const data = await res.json();
          if (!data || data.ok !== true) return null;
          this.webSubscription = data.subscription || null;
          return data;
        } catch (e) {
          if (Sky.Config && Sky.Config.DEBUG) console.warn('[platform] syncPurchases', e);
          return null;
        }
      }
      return null;
    },

    /* Состояние подписки «Небесный пропуск»: active / inactive / unknown. */
    subscriptionState() {
      const s = this.webSubscription;
      if (!s || typeof s !== 'object') return 'unknown';
      return s.active ? 'active' : 'inactive';
    },

    /* Отмена автопродления подписки SkyNew на сайте. Требует токен
       владельца: сервер принимает только player + token из облака. */
    async cancelSubscription() {
      if (!this.canWebPay()) return { ok: false, reason: 'unavailable' };
      const C = Sky.Cloud;
      const auth = (C && typeof C.authPayload === 'function') ? C.authPayload() : null;
      const player = auth && auth.player ? String(auth.player).replace(/^web:/, '') : '';
      if (!player || !auth.token) return { ok: false, reason: 'unavailable' };

      let res;
      try {
        res = await fetch(this.paymentsUrl + '/pay/subscription/cancel', {
          method: 'POST',
          credentials: 'omit',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ player: player, token: auth.token })
        });
      } catch (e) {
        if (Sky.Config && Sky.Config.DEBUG) console.warn('[platform] cancelSubscription', e);
        return { ok: false, reason: 'offline' };
      }
      if (!res || !res.ok) return { ok: false, reason: 'failed' };

      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (!data || data.ok !== true) return { ok: false, reason: 'failed' };
      this.webSubscription = data.subscription || { active: false, plan: 'sub_sky' };
      return { ok: true, subscription: this.webSubscription };
    },

    /* ---------- реальные ПвП-нападения ---------- */

    pvpBaseUrl() {
      return this.paymentsUrl || (window.location && window.location.origin) || '';
    },

    async _pvpFetch(url, body) {
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 6000);
      try {
        const init = {
          method: body ? 'POST' : 'GET',
          credentials: 'omit',
          cache: 'no-store',
          signal: ctrl ? ctrl.signal : undefined
        };
        if (body) {
          init.headers = { 'Content-Type': 'application/json' };
          init.body = JSON.stringify(body);
        }
        const res = await fetch(url, init);
        let data = null;
        try { data = await res.json(); } catch (e) { data = null; }
        return { status: res.status, data: data };
      } finally {
        clearTimeout(timer);
      }
    },

    /* Чужая база из облака. null — нет соперника/сети/авторизации; ошибки
       тихие, вызывающий код сам решает про AI-фолбэк.
       POST: auth в теле, ответ — только публичная база + opaque
       opponentToken (внутренний playerKey не раскрывается). */
    async pvpOpponent() {
      const C = Sky.Cloud;
      const auth = (C && typeof C.authPayload === 'function') ? C.authPayload() : null;
      if (!auth) return null;
      const base = this.pvpBaseUrl();
      if (!base) return null;

      let body;
      if (auth.player) {
        body = { player: auth.player, token: auth.token };
      } else if (auth.vk) {
        body = { vk: auth.vk };
      } else if (auth.tg) {
        body = { tg: auth.tg };
      } else {
        return null;
      }

      try {
        const res = await this._pvpFetch(base + '/pvp/opponent', body);
        if (!res || !res.data || res.data.ok !== true) return null;
        const op = res.data.opponent;
        return op && typeof op === 'object' ? op : null;
      } catch (e) {
        if (Sky.Config && Sky.Config.DEBUG) console.warn('[platform] pvpOpponent', e);
        return null;
      }
    },

    /* Ответная буря: база обидчика по токену из журнала защиты.
       Сервер сам проверяет, что запись есть в журнале и не старше 24 ч. */
    async pvpTarget(token) {
      if (!token) return null;
      const C = Sky.Cloud;
      const auth = (C && typeof C.authPayload === 'function') ? C.authPayload() : null;
      if (!auth) return null;
      const base = this.pvpBaseUrl();
      if (!base) return null;
      const body = { revengeToken: String(token) };
      if (auth.player) {
        body.player = auth.player;
        body.token = auth.token;
      } else if (auth.vk) {
        body.vk = auth.vk;
      } else if (auth.tg) {
        body.tg = auth.tg;
      } else {
        return null;
      }
      try {
        const res = await this._pvpFetch(base + '/pvp/target', body);
        if (!res || !res.data || res.data.ok !== true) return null;
        return res.data;
      } catch (e) {
        if (Sky.Config && Sky.Config.DEBUG) console.warn('[platform] pvpTarget', e);
        return null;
      }
    },


    /* Отчёт защитнику. Возвращает ответ сервера, чтобы вызывающий код
       сверил фактически списанный лут (loss) с локальным:
         { ok, duplicate, loss:{gold,elixir,dark}, error, status }.
       null — авторизация/сеть недоступны. */
    async reportPvpResult(payload) {
      if (!payload || !payload.attackId) return null;
      const token = payload.opponentToken || payload.opponent;
      if (!token) return null;
      const C = Sky.Cloud;
      const auth = (C && typeof C.authPayload === 'function') ? C.authPayload() : null;
      if (!auth) return null;
      const base = this.pvpBaseUrl();
      if (!base) return null;

      const body = {
        opponentToken: String(token),
        attackId: String(payload.attackId),
        stars: Math.max(0, Math.min(3, Math.floor(Number(payload.stars) || 0))),
        loot: {
          gold: Math.max(0, Math.floor(Number(payload.loot && payload.loot.gold) || 0)),
          elixir: Math.max(0, Math.floor(Number(payload.loot && payload.loot.elixir) || 0)),
          dark: Math.max(0, Math.floor(Number(payload.loot && payload.loot.dark) || 0))
        },
        attackerName: String(payload.attackerName || 'Игрок').slice(0, 32)
      };
      if (payload.revengeId) body.revengeId = Math.max(1, Math.floor(Number(payload.revengeId) || 0));
      if (payload.lootBonus) body.lootBonus = Math.max(1, Math.min(1.05, Number(payload.lootBonus) || 1));
      if (auth.player) {
        body.player = auth.player;
        body.token = auth.token;
      } else if (auth.vk) {
        body.vk = auth.vk;
      } else if (auth.tg) {
        body.tg = auth.tg;
      } else {
        return null;
      }

      try {
        const res = await this._pvpFetch(base + '/pvp/result', body);
        const data = (res && res.data) || {};
        return {
          ok: data.ok === true,
          duplicate: data.duplicate === true,
          loss: data.loss && typeof data.loss === 'object' ? data.loss : null,
          trophies: typeof data.trophies === 'number' && isFinite(data.trophies) ? data.trophies : undefined,
          error: data.error || null,
          status: res ? res.status : 0
        };
      } catch (e) {
        if (Sky.Config && Sky.Config.DEBUG) console.warn('[platform] reportPvpResult', e);
        return null;
      }
    },

    /* Создаёт платёжную ссылку Prodamus и уводит браузер на оплату.
       Возвращает {ok:true} или {ok:false, reason}. Алмазы начисляет
       сервер после webhook; клиент только ждёт возврата на /?paid=1. */
    async createWebPayment(sku) {
      if (!this.canWebPay()) return { ok: false, reason: 'unavailable' };
      if (sku == null || sku === '') return { ok: false, reason: 'error' };
      const player = this.playerId();
      if (!player) return { ok: false, reason: 'unavailable' };

      let res;
      try {
        res = await fetch(this.paymentsUrl + '/pay/link', {
          method: 'POST',
          credentials: 'omit',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ player: player, sku: String(sku) })
        });
      } catch (e) {
        if (Sky.Config && Sky.Config.DEBUG) console.warn('[platform] createWebPayment', e);
        return { ok: false, reason: 'offline' };
      }
      if (!res || !res.ok) return { ok: false, reason: 'failed' };

      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (!data || data.ok !== true || typeof data.url !== 'string' || !data.url) {
        return { ok: false, reason: 'error' };
      }
      try { window.location.href = data.url; } catch (e) { /* навигация недоступна */ }
      return { ok: true, url: data.url };
    },

    /* Показывает окно оплаты VK. Алмазы НЕ начисляет: выдачу делает сервер
       по заказам со статусом chargeable (syncPurchases + applyGemOrders). */
    async buyItem(itemId) {
      if (!this.canPurchase()) return { ok: false, reason: 'unavailable' };
      if (itemId == null || itemId === '') return { ok: false, reason: 'error' };

      try {
        const res = await window.vkBridge.send('VKWebAppShowOrderBox', {
          type: 'item',
          item: String(itemId).slice(0, 64)
        });
        if (res && res.success) return { ok: true, orderId: res.order_id };
        return { ok: false, reason: 'failed' };
      } catch (err) {
        const d = (err && (err.error_data || err.data)) || {};
        let code = Number(
          (err && err.error_code != null) ? err.error_code
            : (d.error_code != null ? d.error_code : 0)
        );
        if (!isFinite(code)) code = 0;
        if (code === 4) return { ok: false, reason: 'cancel' };
        if (code === 3) return { ok: false, reason: 'offline' };
        if (code === 9) return { ok: false, reason: 'background' };
        if (code === 6) return { ok: false, reason: 'unsupported' };
        return { ok: false, reason: 'error' };
      }
    },

    platformName() {
      return {
        yandex: 'Яндекс Игры', vk: 'ВКонтакте',
        telegram: 'Telegram', local: 'Локально'
      }[this.id] || this.id;
    }
  };

  Sky.Platform = P;
})();
