/* SkyNew — «Журнал бурь»: асинхронная оборона без реального боя.
 * Плавающей кнопки больше нет: вход в журнал — хаб «Прогресс → Бои → Защита»
 * и прежние Sky.Defense.open / UI.openDefense. */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  // Тестовый интервал можно переопределить: Sky.Defense.INTERVAL_MS = 60_000
  Sky.Defense = Sky.Defense || {};
  if (!(Sky.Defense.INTERVAL_MS > 0)) {
    Sky.Defense.INTERVAL_MS = (Sky.Config && Sky.Config.DEFENSE_INTERVAL_MS > 0)
      ? Sky.Config.DEFENSE_INTERVAL_MS : 8 * 3600 * 1000;
  }

  function icon(id) { return UI._icon ? UI._icon(id) : ''; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function fmt(n) {
    return (Sky.State && Sky.State.formatNumber) ? Sky.State.formatNumber(n || 0) : String(Math.floor(n || 0));
  }
  function state() { return Sky.State; }
  function game() { return Sky.State && Sky.State.game; }
  function onVillage() {
    return !!(Sky.Scenes && Sky.Scenes.currentName === 'village');
  }
  function panelOpen() {
    return !!document.querySelector('#modal-root .modal-bg') ||
      !!document.querySelector('#scene-ui .shop') ||
      !!document.querySelector('#scene-ui .sky-army') ||
      !!document.querySelector('#scene-ui .sheet');
  }
  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name || 'click'); } catch (e) { /* без звука */ }
  }
  function toast(text, kind, ic) {
    if (UI.toast) UI.toast(text, kind, ic);
  }

  const RES = {
    gold: { name: 'золота', icon: 'gold' },
    elixir: { name: 'эфира', icon: 'elixir' },
    dark: { name: 'мрака', icon: 'dark' }
  };

  /* ---------- стили ---------- */
  UI._style('defense', [
    '.df-top{display:flex;align-items:center;gap:8px;background:rgba(0,0,0,.22);border-radius:16px;',
    '  padding:10px 12px;margin:0 0 10px;font-size:14px;color:#cdd8ee;line-height:1.2;}',
    '.df-top svg{width:30px;height:30px;flex:none;}',
    '.df-top b{color:#ffe9a8;font-size:18px;}',
    '.df-top .df-rating{margin-left:auto;text-align:right;white-space:nowrap;}',
    '.df-shield{display:flex;align-items:center;gap:9px;background:rgba(127,183,255,.14);',
    '  border:2px solid rgba(127,183,255,.4);border-radius:16px;padding:9px 11px;margin:0 0 10px;',
    '  font-size:14px;line-height:1.2;color:#dcecff;}',
    '.df-shield svg{width:32px;height:32px;flex:none;}',
    '.df-shield b{color:#bfe0ff;}',
    '.df-note{text-align:center;font-size:14px;color:var(--dim);margin:0 0 10px;line-height:1.3;}',
    '.df-list{display:flex;flex-direction:column;gap:8px;}',
    '.df-card{display:flex;align-items:center;gap:10px;padding:10px;border-radius:16px;',
    '  background:rgba(0,0,0,.22);border:2px solid transparent;}',
    '.df-card.good{background:rgba(84,201,107,.13);border-color:rgba(84,201,107,.35);}',
    '.df-card.bad{border-color:rgba(229,83,61,.35);}',
    '.df-ico{width:48px;height:48px;flex:none;border-radius:14px;display:flex;align-items:center;',
    '  justify-content:center;background:rgba(0,0,0,.24);}',
    '.df-ico svg{width:30px;height:30px;}',
    '.df-main{flex:1;min-width:0;}',
    '.df-title{font-size:17px;font-weight:900;line-height:1.1;display:flex;align-items:center;gap:7px;flex-wrap:wrap;}',
    '.df-stars{font-size:18px;letter-spacing:1px;color:#ffd257;font-weight:900;line-height:1;}',
    '.df-card.bad .df-stars{color:#ff9a88;}',
    '.df-sub{font-size:13.5px;color:#c9d6ee;margin-top:4px;line-height:1.25;}',
    '.df-sub .df-loss{color:#ffb3a8;font-weight:800;}',
    '.df-sub .df-safe{color:#b8f7c4;font-weight:800;}',
    '.df-empty{text-align:center;padding:22px 10px;color:var(--dim);font-size:15px;line-height:1.35;}',
    '.df-empty svg{width:54px;height:54px;display:block;margin:0 auto 8px;opacity:.8;}',
    '.df-revenge{min-height:40px;margin-top:7px;padding:0 11px;font-size:13px;border-radius:12px;}',
    '.df-revenge svg{width:18px;height:18px;}',
    '.df-btns{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px;}',
    '.df-btns .btn{min-height:40px;padding:0 10px;font-size:13px;border-radius:12px;}',
    '.df-btns .btn svg{width:18px;height:18px;}',
    '.df-snow-inbox{display:flex;flex-direction:column;gap:6px;padding:8px 9px;border-radius:14px;',
    '  margin:0 0 10px;background:linear-gradient(135deg,rgba(95,214,255,.12),rgba(255,255,255,.04));',
    '  border:2px solid rgba(95,214,255,.32);}',
    '.df-snow-inbox-head{display:flex;align-items:center;gap:6px;font-size:13px;color:#dff4ff;}',
    '.df-snow-inbox-head svg{width:18px;height:18px;flex:none;}',
    '.df-snow-inbox-head b{flex:1;min-width:0;}',
    '.df-snow-inbox-head span{font-size:11px;color:var(--dim);font-weight:800;}',
    '.df-snow-item{display:flex;align-items:center;gap:7px;padding:6px 7px;border-radius:11px;background:rgba(0,0,0,.2);}',
    '.df-snow-item-main{flex:1;min-width:0;line-height:1.2;}',
    '.df-snow-item-main b{display:block;font-size:13px;color:#fff;}',
    '.df-snow-item-main span{display:block;font-size:11px;color:var(--dim);}',
    '.df-snow-item .btn{min-height:36px;padding:0 9px;font-size:12px;}',
    '.df-quiet{border-color:rgba(203,182,255,.45);background:rgba(122,82,199,.16);color:#e6ddff;}',
    '@media (max-width:430px){.df-title{font-size:16px;}.df-ico{width:44px;height:44px;}}'
  ].join('\n'));

  function refreshHud() {
    if (UI.refresh) { try { UI.refresh(); } catch (e) { /* ignore */ } }
  }

  /* ---------- журнал ---------- */
  function lossText(loss) {
    const parts = [];
    if (!loss) return '';
    for (const cur of ['gold', 'elixir', 'dark']) {
      const v = Math.max(0, Math.floor(loss[cur] || 0));
      if (v > 0) parts.push('−' + fmt(v) + ' ' + RES[cur].name);
    }
    return parts.join(' · ');
  }

  function starsText(n) {
    n = Math.max(0, Math.min(3, Math.floor(n || 0)));
    return '★'.repeat(n) + '☆'.repeat(3 - n);
  }

  function statusText(r) {
    if (r.stars <= 0) return 'Отбита!';
    if (r.stars === 1) return 'Почти отбита';
    if (r.stars === 2) return 'Прорыв';
    return 'Разгром';
  }

  function cardHTML(r) {
    const good = !!r.repelled;
    const loss = lossText(r.loss);
    const sub = loss
      ? '<span class="df-loss">' + esc(loss) + '</span>'
      : '<span class="df-safe">Без потерь</span>';
    const age = Date.now() - Number(r.at || 0);
    const canRevenge = !!(r.attackerToken && r.real && age >= 0 && age < 24 * 3600 * 1000 && !r.revengeUsed);
    const canSnow = !!(r.attackerToken && r.real && age >= 0 && age < 7 * 24 * 3600 * 1000);
    const btns = [];
    if (canRevenge) {
      btns.push('<button type="button" class="btn btn-primary df-revenge" data-revenge="' +
        esc(r.id) + '">' + icon('swords') + '<span>Ответить</span></button>');
    }
    if (canSnow) {
      btns.push('<button type="button" class="btn btn-dark df-snow" data-snow="' +
        esc(r.attackerToken) + '" data-snow-source="defense">' +
        icon('gift') + '<span>Снежок</span></button>');
    }
    return [
      '<div class="df-card ' + (good ? 'good' : 'bad') + '">',
      '  <div class="df-ico">' + icon(good ? 'shield' : 'x') + '</div>',
      '  <div class="df-main">',
      '    <div class="df-title"><span>Буря №' + Math.max(1, r.id || 1) + '</span>',
      '      <span class="df-stars">' + starsText(r.stars) + '</span></div>',
      '    <div class="df-sub">' + esc(statusText(r)) + ' · ' + sub + '</div>',
      btns.length ? '    <div class="df-btns">' + btns.join('') + '</div>' : '',
      '  </div>',
      '</div>'
    ].join('');
  }

  function quietBanner() {
    const q = (Sky.State && Sky.State.quietStatus) ? Sky.State.quietStatus() : { active: false };
    if (!q.active) return '';
    const left = (Sky.Pvp && Sky.Pvp.formatLeft) ? Sky.Pvp.formatLeft(q.left)
      : Math.ceil(q.left / 60000) + 'м';
    return '<div class="df-shield df-quiet">' + icon('clock') +
      '<div><b>Тихий час</b><br>Входящих бурь нет ещё ' + esc(left) + '</div></div>';
  }

  function windLine() {
    const w = (Sky.State && Sky.State.wind) ? Sky.State.wind() : null;
    if (!w) return '';
    return '<div class="df-note">Ветер: <b style="color:#bfe0ff">' + esc(w.name) +
      '</b> · ' + esc(w.text) + '</div>';
  }

  function shieldBanner() {
    const left = (Sky.State && Sky.State.shieldLeft) ? Sky.State.shieldLeft() : 0;
    if (!(left > 0)) return '';
    const text = (Sky.Pvp && Sky.Pvp.formatLeft) ? Sky.Pvp.formatLeft(left)
      : Math.ceil(left / 60000) + 'м';
    return '<div class="df-shield">' + icon('shield') +
      '<div><b>Щит предков</b><br>Бури не придут ещё ' + esc(text) + '</div></div>';
  }

  function snowInboxHTML() {
    const SB = Sky.Snowball;
    if (!SB || typeof SB.state !== 'function') return '';
    const s = SB.state();
    if (!s) return '';
    const items = Array.isArray(s.items) ? s.items : [];
    const gem = s.gem || {};
    const canClaim = gem.claimable === true && !!gem.key;
    if (!items.length && !canClaim) return '';
    const kindLabel = function (k) {
      return k === 'star' ? 'Снежная звезда' : (k === 'frost' ? 'Морозный привет' : 'Снежок');
    };
    const rows = items.map(function (it) {
      return '<div class="df-snow-item"><div class="df-snow-item-main"><b>' +
        esc(kindLabel(it.kind)) + '</b><span>от ' + esc(it.from) + '</span></div>' +
        '<button type="button" class="btn btn-green" data-snow-open="' + esc(it.id) + '">' +
        icon('gift') + '<span>Открыть</span></button></div>';
    }).join('');
    const gemHtml = canClaim
      ? '<button type="button" class="btn btn-primary" data-snow-claim="1">' +
        icon('gem') + '<span>Забрать +1 алмаз</span></button>' : '';
    return '<div class="df-snow-inbox"><div class="df-snow-inbox-head">' + icon('gift') +
      '<b>Снежки от соперников</b><span>' + items.length + ' / ' + (s.limit || 10) + '</span></div>' +
      rows + gemHtml + '</div>';
  }

  function journalBody(g) {
    const unlocked = !(Sky.State && Sky.State.defenseUnlocked) || Sky.State.defenseUnlocked();
    // В журнале только реальные бури: старые фейковые записи игнорируем.
    const list = (Array.isArray(g.defenseLog) ? g.defenseLog : [])
      .filter(function (e) { return e && e.real === true; });
    const summary = Sky.State.defenseSummary ? Sky.State.defenseSummary() : { rating: 0, defenses: 0, walls: 0, traps: 0 };
    const top = [
      snowInboxHTML(),
      shieldBanner(),
      quietBanner(),
      '<div class="df-top">' + icon('shield') +
      '<div>Оборона <b>' + fmt(summary.rating) + '</b><br>' +
      'пушки ' + summary.defenses + ' · стены ' + summary.walls +
      (summary.traps > 0 ? ' · ловушки ' + summary.traps : '') + '</div>' +
      '<div class="df-rating">Звёзд<br><b>' + fmt(g.defenseStars || 0) + '</b></div></div>',
      windLine()
    ].join('');

    if (!unlocked) {
      return top + '<div class="df-empty">' + icon('lock') +
        'Бури откроются на Цитадели 2.<br>Пока журнал пуст.</div>';
    }

    if (!list.length) {
      return top + '<div class="df-empty">' + icon('shield') +
        'Пока тихо.<br>Реальных нападений ещё не было.</div>';
    }

    const cards = list.slice(0, 5).map(cardHTML).join('');
    return top +
      '<div class="df-note">Ты отбил <b style="color:#b8f7c4">' + fmt(g.raidsRepelled || 0) + '</b> бурь. Кубки не отнимаются.</div>' +
      '<div class="df-list">' + cards + '</div>' +
      (list.length > 5 ? '<div class="df-note">Показаны 5 последних бурь.</div>' : '');
  }

  function openFortify() {
    if (UI.closeModal) UI.closeModal();
    if (Sky.Village && typeof Sky.Village.openShop === 'function') {
      Sky.Village.openShop();
    } else if (UI.openShop) {
      UI.openShop({});
    } else {
      toast('Магазин загружается…', 'bad');
    }
  }

  function openJournal() {
    const g = game();
    if (!g || !UI.modal) return;
    if (Sky.State.markRaidsSeen) Sky.State.markRaidsSeen();
    sfx('open');
    const panel = UI.modal({
      title: 'Журнал бурь',
      icon: '#i-shield',
      bodyHTML: journalBody(g),
      actions: [
        { label: 'Укрепить', kind: 'primary', icon: '#i-hammer', onClick: openFortify },
        { label: 'Понятно', kind: 'dark', icon: '#i-check' }
      ],
      dismissible: true
    });
    if (panel) {
      const body = panel.querySelector('.modal-body');
      const rerender = function () {
        if (body && body.isConnected !== false) body.innerHTML = journalBody(game() || g);
      };
      if (body) {
        body.addEventListener('click', function (ev) {
          const t = ev.target && ev.target.closest ? ev.target : null;
          if (!t) return;
          const revenge = t.closest('[data-revenge]');
          if (revenge) {
            ev.preventDefault();
            ev.stopPropagation();
            const id = Math.floor(Number(revenge.getAttribute('data-revenge')) || 0);
            const entry = (g.defenseLog || []).find(function (e) { return e && Number(e.id) === id; });
            if (!entry) return;
            if (!Sky.Pvp || typeof Sky.Pvp.startRevenge !== 'function') {
              toast('Ответные бури загружаются…', 'bad', '#i-swords');
              return;
            }
            sfx('click');
            Sky.Pvp.startRevenge(entry);
            return;
          }
          const snowBtn = t.closest('[data-snow]');
          if (snowBtn) {
            ev.preventDefault();
            ev.stopPropagation();
            const token = snowBtn.getAttribute('data-snow') || '';
            const SB = Sky.Snowball;
            if (!SB || typeof SB.send !== 'function') {
              toast('Снежки сейчас недоступны', 'bad', '#i-lock');
              return;
            }
            sfx('click');
            Promise.resolve(SB.send(token, 'snow', { source: 'defense' })).then(function (r) {
              if (r && r.ok) {
                sfx('gem');
                toast(r.duplicate ? 'Снежок этому сопернику уже отправлен сегодня'
                  : 'Снежок отправлен!', 'good', '#i-gift');
                snowBtn.disabled = true;
                try { snowBtn.setAttribute('aria-disabled', 'true'); } catch (e) { /* ignore */ }
              } else {
                toast((SB.errorText && SB.errorText(r && r.error)) || 'Не удалось отправить снежок', 'bad', '#i-x');
              }
            }, function () {
              toast('Нет связи — снежок не отправлен', 'bad', '#i-x');
            });
            return;
          }
          const openBtn = t.closest('[data-snow-open]');
          if (openBtn) {
            ev.preventDefault();
            ev.stopPropagation();
            const SB = Sky.Snowball;
            if (!SB || typeof SB.open !== 'function') return;
            sfx('click');
            Promise.resolve(SB.open(openBtn.getAttribute('data-snow-open') || '')).then(function (r) {
              if (!r || !r.ok) {
                toast((SB.errorText && SB.errorText(r && r.error)) || 'Не удалось открыть снежок', 'bad', '#i-x');
              } else if (r.gemReward && r.gemReward.gems > 0) {
                sfx('gem');
                toast('Снежок открыт! +' + r.gemReward.gems + ' алмаз за первый снежок дня', 'gem', '#i-gift');
              } else if (r.gemDisabled) {
                toast('Снежок открыт! Награда события сейчас недоступна', 'good', '#i-gift');
              } else {
                toast(r.already ? 'Снежок уже открыт' : 'Снежок открыт!', 'good', '#i-gift');
              }
              try {
                if (SB.inbox) Promise.resolve(SB.inbox({ force: true })).then(rerender, function () {});
              } catch (e) { rerender(); }
              rerender();
            });
            return;
          }
          const claimBtn = t.closest('[data-snow-claim]');
          if (claimBtn) {
            ev.preventDefault();
            ev.stopPropagation();
            const SB = Sky.Snowball;
            if (!SB || typeof SB.claimGem !== 'function') return;
            sfx('click');
            Promise.resolve(SB.claimGem()).then(function (r) {
              if (r && r.ok) {
                sfx('gem');
                toast(r.already ? 'Алмаз за снежок уже получен' : '+1 алмаз за снежок!', 'gem', '#i-gem');
              } else {
                toast((SB.errorText && SB.errorText(r && r.error)) || 'Награда пока недоступна', 'bad', '#i-x');
              }
              rerender();
            });
            return;
          }
        });
      }
      try {
        if (Sky.Snowball && typeof Sky.Snowball.refresh === 'function') {
          Promise.resolve(Sky.Snowball.refresh({ force: true })).then(function () { if (body) rerender(); }, function () {});
        }
      } catch (e) { /* ignore */ }
    }
    refreshHud();
    if (UI._progressRefresh) { try { UI._progressRefresh(); } catch (e) { /* ignore */ } }
  }

  /* ---------- вход в деревню ---------- */
  let autoT = null;
  function onVillageEnter() {
    if (!onVillage() || !game()) return;
    // Автобурь больше нет: на входе только показываем уже реальные отчёты.
    const n = (Sky.State && Sky.State.unseenRaids) ? Sky.State.unseenRaids() : 0;
    if (n > 0) {
      if (panelOpen()) return;
      clearTimeout(autoT);
      autoT = setTimeout(function () {
        if (!onVillage() || panelOpen()) return;
        openJournal();
      }, 650);
    }
  }

  function init() {
    refreshHud();
    if (Sky.Bus && Sky.Bus.on) {
      Sky.Bus.on('scene:changed', function () {
        refreshHud();
        if (onVillage()) onVillageEnter();
      });
      Sky.Bus.on('game:changed', refreshHud);
      Sky.Bus.on('game:reset', function () {
        clearTimeout(autoT);
        refreshHud();
        if (onVillage()) onVillageEnter();
      });
    }
    if (onVillage()) onVillageEnter();
  }

  UI.openDefense = openJournal;
  Sky.Defense.open = openJournal;
  Sky.Defense.unseen = function () {
    return (Sky.State && Sky.State.unseenRaids) ? Sky.State.unseenRaids() : 0;
  };
  Sky.Defense.isUnlocked = function () {
    return !(Sky.State && Sky.State.defenseUnlocked) || !!Sky.State.defenseUnlocked();
  };
  // В игре авто-бурь нет: check() только смотрит состояние, если не передан
  // force (ручной вызов для отладки/тестов).
  Sky.Defense.check = function (opts) {
    const o = Object.assign({ now: Date.now() }, opts || {});
    return Sky.State.checkRaids(o);
  };
  Sky.Defense.refresh = function () {
    refreshHud();
    if (UI._progressRefresh) { try { UI._progressRefresh(); } catch (e) { /* ignore */ } }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
