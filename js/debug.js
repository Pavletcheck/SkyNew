/* Локальная отладочная панель. В релизную сборку не входит (tools/build_release.js
   исключает файл), подключается только вручную при разработке. */
(function () {
  if (!/[?&]debug=1/.test(location.search)) return;

  const HASH = (window.Sky && Sky.Config && Sky.Config.DEBUG_PASSWORD_HASH) || '';

  function sha256Hex(text) {
    if (!window.crypto || !window.crypto.subtle || !window.TextEncoder) {
      return Promise.reject(new Error('crypto unavailable'));
    }
    return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)))
      .then(function (buf) {
        const bytes = new Uint8Array(buf);
        let out = '';
        for (let i = 0; i < bytes.length; i++) {
          out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
        }
        return out;
      });
  }

  async function allowed() {
    if (!HASH) return false;
    try {
      if (sessionStorage.getItem('sky_debug_ok') === '1') return true;
    } catch (e) { /* ignore */ }
    const pw = window.prompt('Пароль для режима разработчика:');
    if (pw == null) return false;
    try {
      const hash = await sha256Hex(pw);
      if (hash !== HASH) {
        window.alert('Неверный пароль');
        return false;
      }
      try { sessionStorage.setItem('sky_debug_ok', '1'); } catch (e) { /* ignore */ }
      return true;
    } catch (e) {
      window.alert('Не удалось проверить пароль');
      return false;
    }
  }

  function ready() {
    if (!window.Sky || !Sky.State || !Sky.State.game) return setTimeout(ready, 300);

    const btn = document.createElement('button');
    btn.textContent = 'DEV';
    btn.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:999;width:42px;height:32px;border-radius:8px;background:#111a2e;color:#9fb4ff;border:2px solid #33456f;font:bold 12px sans-serif;opacity:.75';
    document.body.appendChild(btn);

    const panel = document.createElement('div');
    panel.style.cssText = 'position:fixed;left:6px;bottom:44px;z-index:999;display:none;flex-direction:column;gap:4px;padding:8px;background:#111a2ee6;border:2px solid #33456f;border-radius:10px;font:bold 12px sans-serif;color:#dbe6ff';
    document.body.appendChild(panel);

    const add = (label, fn) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.style.cssText = 'padding:6px 10px;border-radius:6px;border:1px solid #3c5183;background:#22304d;color:#dbe6ff;font:bold 12px sans-serif;text-align:left;cursor:pointer';
      b.onclick = fn;
      panel.appendChild(b);
    };

    btn.onclick = () => { panel.style.display = panel.style.display === 'flex' ? 'none' : 'flex'; };

    add('Золото +50к', () => { Sky.State.game.resources.gold += 50000; Sky.State.changed(); });
    add('Эфир +50к', () => { Sky.State.game.resources.elixir += 50000; Sky.State.changed(); });
    add('Мрак +10к', () => { Sky.State.game.resources.dark += 10000; Sky.State.changed(); });
    add('Алмазы +100', () => { Sky.State.game.resources.gems += 100; Sky.State.changed(); });
    add('Заполнить склады', () => {
      const S = Sky.State;
      for (const c of ['gold', 'elixir', 'dark']) S.game.resources[c] = S.capacity(c);
      S.changed();
    });
    add('Цитадель +1', () => {
      const t = Sky.State.th();
      if (t) { t.level = Math.min(10, t.level + 1); t.upTo = null; t.upEnd = null; Sky.State.changed(); }
    });
    add('Достроить всё', () => {
      for (const b of Sky.State.game.buildings) {
        if (b.upEnd) { b.level = b.upTo; b.upTo = null; b.upEnd = null; }
      }
      Sky.State.changed();
    });
    add('Обучить армию', () => {
      const S = Sky.State;
      const roster = ['knight', 'arbalest', 'velikan', 'charoplet', 'sky_serpent'];
      for (const id of roster) {
        const u = Sky.Data.units[id];
        if (!u || (u.unlockTH || 1) > S.thLevel()) continue;
        const n = Math.floor(S.armyCap() / Math.max(1, u.housing));
        S.game.army[id] = (S.game.army[id] || 0) + Math.max(1, n);
      }
      S.changed();
    });
    add('Пройти всё ПвЕ', () => {
      if (!Sky.Pve) { console.warn('[debug] Sky.Pve не загружен'); return; }
      const pve = Sky.Pve.state();
      const total = (Sky.PveData && Sky.PveData.total) || 50;
      for (let i = 1; i <= total; i++) pve.stars[i] = 3;
      const t = Sky.State.th();
      if (t) { t.level = 10; t.upTo = null; t.upEnd = null; }
      Sky.State.changed();
      Sky.Pve.refresh();
      if (Sky.UI && Sky.UI.toast) Sky.UI.toast('Все ' + total + ' уровней ПвЕ пройдены', 'good', '#i-star');
    });
    add('Сброс', () => { if (confirm('Сбросить прогресс?')) Sky.State.reset(); });
    const stat = (text) => {
      const el = document.createElement('div');
      el.style.cssText = 'padding:2px 4px;font:bold 12px monospace;color:#9fb4ff;white-space:pre';
      el.textContent = text;
      panel.appendChild(el);
      return el;
    };
    const fpsEl = stat('FPS: —');
    const memEl = stat('Память: —');
    const loadEl = stat('Спрайты: —');

    // показ fps + памяти/загрузки раз в секунду (без влияния на кадры)
    setInterval(() => {
      if (Sky.fps) fpsEl.textContent = 'FPS: ' + Sky.fps;
      const A = Sky.Assets;
      if (A) {
        const n = typeof A.imageCount === 'function' ? A.imageCount() : (A.loaded || 0);
        const pend = typeof A.pendingCount === 'function' ? A.pendingCount() : 0;
        loadEl.textContent = 'Спрайты: ' + n + '/' + (A.total || 0) + (pend ? ' +' + pend : '') +
          (A.ready ? '' : ' · манифест…');
      }
      const m = window.performance && performance.memory;
      if (m && m.usedJSHeapSize) {
        const mb = (v) => (v / 1048576).toFixed(1);
        memEl.textContent = 'Память: ' + mb(m.usedJSHeapSize) + ' / ' + mb(m.jsHeapSizeLimit) + ' МБ';
      } else {
        memEl.textContent = 'Память: н/д';
      }
    }, 1000);
  }

  async function start() {
    if (!(await allowed())) return;
    ready();
  }

  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start);
})();
