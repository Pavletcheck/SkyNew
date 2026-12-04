/* Кристаллы: магазин подарков, сундуков за рекламу и строители. */
(function () {
  window.Sky = window.Sky || {};
  const UI = (Sky.UI = Sky.UI || {});

  const HOUR = 3600 * 1000;
  const DAILY_COOLDOWN = 20 * HOUR;
  const SMALL_COOLDOWN = 1 * HOUR;
  const BIG_COOLDOWN = 4 * HOUR;

  function game() { return Sky.State && Sky.State.game; }
  function fmt(n) {
    return (Sky.State && Sky.State.formatNumber) ? Sky.State.formatNumber(n) : String(Math.floor(n || 0));
  }
  function icon(id) {
    id = String(id || '').replace(/^#+/, '');
    return '<svg aria-hidden="true"><use href="#' + id + '"/></svg>';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function toast(t, k, ic) { if (UI.toast) UI.toast(t, k, ic); }
  function sfx(n) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(n || 'click'); } catch (e) { /* без звука */ }
  }
  function hasAds() {
    try {
      return !!(Sky.Platform && Sky.Platform.canShowAd && Sky.Platform.canShowAd());
    } catch (e) { return false; }
  }
  function shop(g, create) {
    if (!g) return { adAt: { small: 0, big: 0 } };
    let s = g.gemShop;
    if ((!s || typeof s !== 'object') && create) {
      g.gemShop = s = { adAt: { small: 0, big: 0 } };
    }
    if (!s || typeof s !== 'object') return { adAt: { small: 0, big: 0 } };
    if (!s.adAt || typeof s.adAt !== 'object') {
      if (!create) return { adAt: { small: 0, big: 0 } };
      s.adAt = { small: 0, big: 0 };
    }
    return s;
  }

  function short(sec) {
    sec = Math.max(0, Math.ceil(sec));
    if (sec >= 3600) {
      const h = Math.floor(sec / 3600);
      const m = Math.floor((sec % 3600) / 60);
      return h + 'ч' + (m > 0 ? ' ' + m + 'м' : '');
    }
    const m = Math.floor(sec / 60);
    if (m > 0) return m + 'м';
    return sec + 'с';
  }
  function leftLabel(until) {
    return 'через ' + short(Math.max(0, (until - Date.now()) / 1000));
  }

  /* ---------- стили ---------- */
  UI._style('gems', [
    '.gs-balance{display:flex;align-items:center;justify-content:center;gap:12px;',
    '  padding:12px;margin:2px 0 12px;border-radius:18px;background:rgba(0,0,0,.22);}',
    '.gs-balance svg{width:54px;height:54px;}',
    '.gs-balance b{font-size:42px;line-height:1;color:#b8f7c4;}',
    '.gs-balance span{font-size:15px;color:var(--dim);font-weight:800;align-self:flex-end;margin-bottom:4px;}',
    '.gs-sec{font-size:15px;font-weight:900;color:#cdd8ee;margin:0 0 8px;display:flex;align-items:center;gap:6px;}',
    '.gs-sec svg{width:20px;height:20px;}',
    '.gs-cards{display:flex;flex-direction:column;gap:9px;margin:0 0 16px;}',
    '.gs-card{display:grid;grid-template-columns:52px minmax(0,1fr) auto;gap:10px;align-items:center;',
    '  padding:10px;border-radius:18px;background:rgba(0,0,0,.22);border:2px solid rgba(0,0,0,.3);}',
    '.gs-card.off{opacity:.72;}',
    '.gs-ico{width:52px;height:52px;border-radius:15px;display:flex;align-items:center;justify-content:center;',
    '  background:rgba(0,0,0,.25);flex:none;}',
    '.gs-ico svg{width:36px;height:36px;}',
    '.gs-ico.green{background:rgba(84,201,107,.18);}',
    '.gs-ico.gold{background:rgba(246,201,69,.18);}',
    '.gs-ico.purple{background:rgba(122,82,199,.22);}',
    '.gs-ico.blue{background:rgba(127,183,255,.18);}',
    '.gs-main{min-width:0;}',
    '.gs-name{font-size:17px;font-weight:900;line-height:1.15;}',
    '.gs-reward{display:flex;align-items:center;gap:5px;font-size:17px;font-weight:900;color:#b8f7c4;margin-top:2px;}',
    '.gs-reward svg{width:19px;height:19px;}',
    '.gs-reward b{font-size:19px;}',
    '.gs-sub{font-size:12.5px;color:var(--dim);line-height:1.2;margin-top:2px;}',
    '.gs-side{flex:none;}',
    '.gs-btn{min-height:56px;font-size:15px;padding:0 12px;border-radius:14px;max-width:150px;}',
    '.gs-btn:disabled{filter:grayscale(.55) brightness(.92);opacity:.7;box-shadow:none;cursor:default;}',
    '.gs-note{display:flex;align-items:center;gap:8px;background:rgba(0,0,0,.2);border-radius:14px;',
    '  padding:8px 10px;margin:0 0 14px;font-size:14px;line-height:1.25;color:#c9d6ee;}',
    '.gs-note svg{width:26px;height:26px;flex:none;}',
    '.gs-note b{color:#b8f7c4;}',
    '@media (max-width:430px){',
    '  .gs-card{grid-template-columns:46px minmax(0,1fr);}',
    '  .gs-ico{width:46px;height:46px;border-radius:13px;}',
    '  .gs-ico svg{width:31px;height:31px;}',
    '  .gs-side{grid-column:1 / -1;}',
    '  .gs-btn{width:100%;max-width:none;}',
    '  .gs-balance b{font-size:36px;}',
    '}'
  ].join('\n'));

  /* ---------- разметка ---------- */
  function buttonHTML(o) {
    const kind = o.kind || 'btn-green';
    let inner;
    if (o.until && o.until > Date.now()) {
      inner = '<span data-until="' + o.until + '">' + esc(leftLabel(o.until)) + '</span>';
    } else {
      inner = esc(o.label || 'Забрать');
    }
    if (o.icon) inner = icon(o.icon) + inner;
    return '<button type="button" class="btn gs-btn ' + kind + '"' +
      (o.act ? ' data-act="' + o.act + '"' : '') +
      (o.enabled ? '' : ' disabled') + '>' + inner + '</button>';
  }

  function cardHTML(o) {
    return [
      '<div class="gs-card' + (o.off ? ' off' : '') + '">',
      '  <div class="gs-ico ' + (o.tone || '') + '">' + icon(o.icon) + '</div>',
      '  <div class="gs-main">',
      '    <div class="gs-name">' + esc(o.name) + '</div>',
      '    <div class="gs-reward">' + o.reward + '</div>',
      (o.sub ? '    <div class="gs-sub">' + esc(o.sub) + '</div>' : ''),
      '  </div>',
      '  <div class="gs-side">' + o.btn + '</div>',
      '</div>'
    ].join('');
  }

  /* ---------- начисление ---------- */
  let busy = false;

  function rerender(panel) {
    if (panel && panel.isConnected) UI.openGems();
  }

  function watchAd(kind, reward, panel) {
    if (busy) return;
    if (!hasAds()) { toast('Реклама недоступна', 'bad'); return; }
    busy = true;

    const done = function (ok) {
      busy = false;
      const g = game();
      if (!ok) { toast('Реклама не загрузилась', 'bad'); rerender(panel); return; }
      if (!g) return;
      const S = Sky.State;
      if (kind === 'ad') {
        const r = S.claimAd();
        if (!r.ok) { toast(r.error || 'Не сейчас', 'bad'); rerender(panel); return; }
      } else {
        g.resources = g.resources || {};
        g.resources.gems = (g.resources.gems || 0) + reward;
        const s = shop(g, true);
        s.adAt[kind] = Date.now() + (kind === 'small' ? SMALL_COOLDOWN : BIG_COOLDOWN);
        if (S.changed) S.changed();
      }
      sfx(kind === 'ad' ? 'gem' : 'levelup');
      toast('+' + reward + ' кристаллов!', 'gem', '#i-gem');
      if (UI.refresh) { try { UI.refresh(); } catch (e) { /* ignore */ } }
      rerender(panel);
    };

    try {
      const p = (Sky.Platform && Sky.Platform.showAd)
        ? Sky.Platform.showAd('rewarded')
        : Promise.resolve(false);
      Promise.resolve(p).then(done).catch(function () { done(false); });
    } catch (e) { done(false); }
  }

  function startTimers(panel) {
    let deadline = Infinity;
    panel.querySelectorAll('[data-until]').forEach(function (el) {
      const until = Number(el.getAttribute('data-until')) || 0;
      if (until > Date.now()) deadline = Math.min(deadline, until);
    });
    if (!isFinite(deadline)) return;

    const iv = setInterval(function () {
      if (!panel.isConnected) { clearInterval(iv); return; }
      const now = Date.now();
      panel.querySelectorAll('[data-until]').forEach(function (el) {
        const until = Number(el.getAttribute('data-until')) || 0;
        el.textContent = until > now ? 'через ' + short((until - now) / 1000) : 'Готово';
      });
      if (now >= deadline) {
        clearInterval(iv);
        rerender(panel);
      }
    }, 10000);
  }

  /* ---------- экран ---------- */
  UI.openGems = function () {
    if (!UI.modal) return;
    const S = Sky.State;
    const g = game();
    if (!S || !g) return;

    const gems = S.amount ? S.amount('gems') : 0;
    const ads = hasAds();
    const now = Date.now();

    const total = g.builders || 0;
    const maxB = S.maxBuilders ? S.maxBuilders() : 4;
    let freeB = total;
    try { freeB = S.freeBuilders ? S.freeBuilders() : total; } catch (e) { freeB = total; }
    const th = S.thLevel ? S.thLevel() : 1;
    const thDef = Sky.Data && Sky.Data.buildings && Sky.Data.buildings.townhall;
    const thName = (thDef && thDef.name) || 'Цитадель';

    /* подарок дня */
    const dailyReady = S.dailyAvailable ? S.dailyAvailable() : false;
    const dailyUntil = dailyReady ? 0 : (g.lastDaily || 0) + DAILY_COOLDOWN;
    const dailyBtn = dailyReady
      ? buttonHTML({ label: 'Забрать', icon: '#i-gem', act: 'daily', enabled: true, kind: 'btn-green' })
      : buttonHTML({ until: dailyUntil, enabled: false, kind: 'btn-dark', icon: '#i-clock' });
    const dailyCard = cardHTML({
      icon: '#i-star', tone: 'green', name: 'Подарок дня',
      reward: icon('#i-gem') + '<b>+5</b>',
      sub: dailyReady ? 'Заходи каждый день' : 'Уже получен сегодня',
      btn: dailyBtn
    });

    /* реклама +5 (кулдаун claimAd — час) */
    const adReady = ads && (S.adAvailable ? S.adAvailable() : false);
    const adUntil = (g.lastAd || 0) + HOUR;
    let adBtn;
    if (!ads) adBtn = buttonHTML({ label: 'Недоступно', enabled: false, kind: 'btn-dark' });
    else if (adReady) adBtn = buttonHTML({ label: 'Смотреть', icon: '#i-gem', act: 'ad', enabled: true, kind: 'btn-primary' });
    else adBtn = buttonHTML({ until: adUntil, enabled: false, kind: 'btn-dark', icon: '#i-clock' });
    const adCard = cardHTML({
      icon: '#i-people', tone: 'blue', name: 'Реклама', off: !ads,
      reward: icon('#i-gem') + '<b>+5</b>',
      sub: ads ? 'Короткое видео' : 'Нет на этом устройстве',
      btn: adBtn
    });

    /* сундуки за рекламу */
    const st = shop(g, false);
    const smallUntil = st.adAt.small || 0;
    const bigUntil = st.adAt.big || 0;
    const smallReady = ads && now >= smallUntil;
    const bigReady = ads && now >= bigUntil;

    let smallBtn;
    if (!ads) smallBtn = buttonHTML({ label: 'Недоступно', enabled: false, kind: 'btn-dark' });
    else if (smallReady) smallBtn = buttonHTML({ label: 'Открыть', icon: '#i-gold', act: 'small', enabled: true, kind: 'btn-primary' });
    else smallBtn = buttonHTML({ until: smallUntil, enabled: false, kind: 'btn-dark', icon: '#i-clock' });

    let bigBtn;
    if (!ads) bigBtn = buttonHTML({ label: 'Недоступно', enabled: false, kind: 'btn-dark' });
    else if (bigReady) bigBtn = buttonHTML({ label: 'Открыть', icon: '#i-dark', act: 'big', enabled: true, kind: 'btn-primary' });
    else bigBtn = buttonHTML({ until: bigUntil, enabled: false, kind: 'btn-dark', icon: '#i-clock' });

    const smallCard = cardHTML({
      icon: '#i-gold', tone: 'gold', name: 'Сундук', off: !ads,
      reward: icon('#i-gem') + '<b>+12</b>',
      sub: ads ? 'Перезарядка 1 час' : 'Нет на этом устройстве',
      btn: smallBtn
    });
    const bigCard = cardHTML({
      icon: '#i-dark', tone: 'purple', name: 'Большой сундук', off: !ads,
      reward: icon('#i-gem') + '<b>+25</b>',
      sub: ads ? 'Перезарядка 4 часа' : 'Нет на этом устройстве',
      btn: bigBtn
    });

    /* строители */
    let builderBtn;
    let builderOff = false;
    if (total >= maxB) {
      builderBtn = buttonHTML({ label: 'Все наняты', icon: '#i-check', enabled: false, kind: 'btn-dark' });
      builderOff = true;
    } else {
      const gate = S.builderGateTH ? S.builderGateTH() : 5;
      if (th < gate) {
        builderBtn = buttonHTML({ label: thName + ' ' + gate, icon: '#i-lock', enabled: false, kind: 'btn-dark' });
        builderOff = true;
      } else {
        const price = S.builderPrice ? S.builderPrice() : 0;
        const afford = S.canAfford ? S.canAfford(price, 'gems') : false;
        builderBtn = buttonHTML({
          label: 'Нанять · ' + price, icon: '#i-gem', act: 'builder',
          enabled: afford, kind: afford ? 'btn-green' : 'btn-dark'
        });
      }
    }
    const builderCard = cardHTML({
      icon: '#i-hammer', tone: 'blue', name: 'Строители', off: builderOff,
      reward: '<b>' + total + ' / ' + maxB + '</b>',
      sub: 'Свободно: ' + freeB,
      btn: builderBtn
    });

    const body = [
      '<div class="gs-body">',
      '  <div class="gs-balance">' + icon('#i-gem') + '<b>' + fmt(gems) + '</b><span>кристаллов</span></div>',
      '  <div class="gs-sec">' + icon('#i-star') + '<span>Подарки</span></div>',
      '  <div class="gs-cards">' + dailyCard + adCard + smallCard + bigCard + '</div>',
      ads ? '' : '<div class="gs-note">' + icon('#i-gem') +
        '<span>Реклама работает в <b>Яндекс Играх</b> и <b>ВКонтакте</b>. Здесь подарки и достижения тоже дают кристаллы.</span></div>',
      '  <div class="gs-sec">' + icon('#i-hammer') + '<span>Строители</span></div>',
      '  <div class="gs-cards">' + builderCard + '</div>',
      '  <div class="gs-note">' + icon('#i-clock') +
        '<span>Ускорять стройку можно в карточке здания — 1 кристалл = 1 минута.</span></div>',
      '</div>'
    ].join('');

    const panel = UI.modal({
      title: 'Кристаллы',
      icon: '#i-gem',
      bodyHTML: body,
      actions: [
        {
          label: 'Достижения', kind: 'dark', icon: '#i-star',
          onClick: function () { if (Sky.openAchievements) Sky.openAchievements(); }
        },
        { label: 'Закрыть', kind: 'primary', icon: '#i-check' }
      ],
      dismissible: true
    });

    if (!panel) return;
    const root = panel.querySelector('.gs-body');
    if (root) {
      root.addEventListener('click', function (ev) {
        const t = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
        if (!t || t.disabled) return;
        ev.preventDefault();
        ev.stopPropagation();
        const act = t.getAttribute('data-act');
        if (act === 'daily') {
          const r = S.claimDaily();
          if (r.ok) { sfx('coin'); toast('+5 кристаллов!', 'gem', '#i-gem'); }
          else toast(r.error || 'Не сейчас', 'bad');
          rerender(panel);
        } else if (act === 'ad') {
          watchAd('ad', 5, panel);
        } else if (act === 'small') {
          watchAd('small', 12, panel);
        } else if (act === 'big') {
          watchAd('big', 25, panel);
        } else if (act === 'builder') {
          const r = S.buyBuilder();
          if (r.ok) {
            sfx('upgrade');
            toast('Новый строитель!', 'good', '#i-hammer');
            if (UI.refresh) { try { UI.refresh(); } catch (e) { /* ignore */ } }
          } else {
            toast(r.error || 'Не получилось', 'bad');
          }
          rerender(panel);
        }
      });
    }
    startTimers(panel);
  };
})();
