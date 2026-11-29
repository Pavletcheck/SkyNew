/* Отладочная панель — только при ?debug=1 */
(function () {
  if (!/[?&]debug=1/.test(location.search)) return;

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
    add('Эликсир +50к', () => { Sky.State.game.resources.elixir += 50000; Sky.State.changed(); });
    add('Т. эликсир +10к', () => { Sky.State.game.resources.dark += 10000; Sky.State.changed(); });
    add('Гемы +100', () => { Sky.State.game.resources.gems += 100; Sky.State.changed(); });
    add('Заполнить склады', () => {
      const S = Sky.State;
      for (const c of ['gold', 'elixir', 'dark']) S.game.resources[c] = S.capacity(c);
      S.changed();
    });
    add('TH +1', () => {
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
      const roster = ['knight', 'archer', 'giant', 'wizard', 'dragon'];
      for (const id of roster) {
        const u = Sky.Data.units[id];
        if (!u || (u.unlockTH || 1) > S.thLevel()) continue;
        const n = Math.floor(S.armyCap() / Math.max(1, u.housing));
        S.game.army[id] = (S.game.army[id] || 0) + Math.max(1, n);
      }
      S.changed();
    });
    add('Пройти 10 уровней ПвЕ', () => {
      if (!Sky.Pve) { console.warn('[debug] Sky.Pve не загружен'); return; }
      const pve = Sky.Pve.state();
      for (let i = 1; i <= 10; i++) pve.stars[i] = 3;
      // для проверки разблокировки региона 2 нужна Цитадель 2
      const t = Sky.State.th();
      if (t && (t.level || 1) < 2) { t.level = 2; t.upTo = null; t.upEnd = null; }
      Sky.State.changed();
      Sky.Pve.refresh();
      if (Sky.UI && Sky.UI.toast) Sky.UI.toast('Уровни 1–10 пройдены', 'good', '#i-star');
    });
    add('Сброс', () => { if (confirm('Сбросить прогресс?')) Sky.State.reset(); });
    add('FPS: —', () => {});

    // показ fps
    const fps = panel.lastChild;
    setInterval(() => { if (Sky.fps) fps.textContent = 'FPS: ' + Sky.fps; }, 1000);
  }

  if (document.readyState === 'complete') ready();
  else window.addEventListener('load', ready);
})();
