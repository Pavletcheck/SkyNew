/* Платформа: Яндекс Игры / ВК / локально */
(function () {
  window.Sky = window.Sky || {};

  const P = {
    id: 'local',
    sdk: null,
    player: null,
    launchParams: null,
    _saveQueued: null,

    /* Покупки включаются только после сервера (get_item / order_status_change)
       и модерации VK. До этого окно оплаты всё равно не работает.
       Источник истины — Sky.Config.PAYMENTS, читается динамически;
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

    async init() {
      await this.loadSdk();

      // Яндекс Игры
      if (window.YaGames) {
        try {
          this.sdk = await window.YaGames.init();
          this.id = 'yandex';
          try {
            const player = await this.sdk.getPlayer({ scopes: false });
            this.player = player;
          } catch (e) { /* гость */ }
          return this.id;
        } catch (e) {
          console.warn('[platform] Яндекс SDK не инициализировался', e);
        }
      }

      // ВК
      if (window.vkBridge) {
        try {
          await window.vkBridge.send('VKWebAppInit', {});
          this.id = 'vk';
          this._parseLaunch();
          return this.id;
        } catch (e) {
          console.warn('[platform] VK Bridge не инициализировался', e);
        }
      }

      this.id = 'local';
      return this.id;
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
       при включённых платежах (Sky.Config.PAYMENTS.enabled). */
    canPurchase() {
      return this.id === 'vk' && this.paymentsEnabled === true &&
        !!this.paymentsUrl && !!window.vkBridge;
    },

    /* ready — можно платить; soon — VK, но сервер/модерация ещё не готовы;
       unavailable — платформа не поддерживает покупки. */
    purchaseState() {
      if (this.canPurchase()) return 'ready';
      if (this.id === 'vk') return 'soon';
      return 'unavailable';
    },

    /* Заказы с сервера: сервер проверяет подпись launch-параметров (sign,
       vk_app_id) и отдаёт список покупок. Клиент по нему только начисляет
       chargeable-заказы, которых ещё нет в сейве.
       null — не VK / нет сервера / оффлайн; ошибки не шумят в консоль. */
    async syncPurchases() {
      if (this.id !== 'vk' || !this.paymentsUrl || !window.vkBridge) return null;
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
      return { yandex: 'Яндекс Игры', vk: 'ВКонтакте', local: 'Локально' }[this.id] || this.id;
    }
  };

  Sky.Platform = P;
})();
