/* Платформа: Яндекс Игры / ВК / локально */
(function () {
  window.Sky = window.Sky || {};

  const P = {
    id: 'local',
    sdk: null,
    player: null,
    _saveQueued: null,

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
          return this.id;
        } catch (e) {
          console.warn('[platform] VK Bridge не инициализировался', e);
        }
      }

      this.id = 'local';
      return this.id;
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
      if (!window.vkBridge && /(^|\.)vk\.(com|ru)$/.test(host)) {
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
      if (this.id === 'yandex' && this.sdk && this.sdk.features && this.sdk.features.LoadingAPI) {
        try { this.sdk.features.LoadingAPI.ready(); } catch (e) { /* ignore */ }
      }
      if (this.id === 'vk') {
        try { window.vkBridge.send('VKWebAppShowNativeAds', {}); } catch (e) { /* ignore */ }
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
                  onClose: () => finish(true),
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

    platformName() {
      return { yandex: 'Яндекс Игры', vk: 'ВКонтакте', local: 'Локально' }[this.id] || this.id;
    }
  };

  Sky.Platform = P;
})();
