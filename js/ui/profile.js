/* SkyNew — профиль игрока: уровень, награды, настройки и сброс */
(function () {
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;
  const C = Sky.Config || {};

  const PLATFORM_NAME = { yandex: 'Яндекс Игры', vk: 'ВКонтакте', local: 'Локально' };

  function icon(id) { return UI._icon ? UI._icon(id) : ''; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function fmt(n) {
    return (Sky.State && Sky.State.formatNumber)
      ? Sky.State.formatNumber(n) : String(Math.floor(n || 0));
  }
  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name || 'click'); } catch (e) { /* без звука */ }
  }
  function thName() {
    const d = Sky.Data && Sky.Data.buildings && Sky.Data.buildings.townhall;
    return (d && d.name) || 'Цитадель';
  }

  function leagueInfo(trophies) {
    if (Sky.Leagues) return Sky.Leagues.progress(trophies);
    return {
      league: { name: 'Зелёные луга', color: '#7bd389' },
      next: { name: 'Ветряные скалы', min: 400 },
      trophies: trophies || 0, left: Math.max(0, 400 - (trophies || 0)),
      pct: 0, max: false
    };
  }

  function shieldText(ms) {
    if (Sky.Pvp && typeof Sky.Pvp.formatLeft === 'function') return Sky.Pvp.formatLeft(ms);
    const sec = Math.max(0, Math.ceil((ms || 0) / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return h > 0 ? h + 'ч ' + m + 'м' : m + 'м';
  }

  function shieldLeft() {
    return (Sky.State && Sky.State.shieldLeft) ? Sky.State.shieldLeft() : 0;
  }

  function leagueBlock(trophies) {
    const prog = leagueInfo(trophies);
    const sub = prog.max
      ? 'Высшая лига — выше только звёзды'
      : 'До «' + prog.next.name + '»: ' + fmt(prog.left) + ' кубков';
    return [
      '<div class="prof-league" style="--lg:' + (prog.league.color || '#7bd389') + '">',
      '  <div class="prof-league-top"><span class="prof-league-dot"></span>',
      '    <b>' + esc(prog.league.name) + '</b><span>' + fmt(prog.trophies) + ' ★</span></div>',
      '  <span class="prof-league-bar"><i style="width:' + prog.pct + '%"></i></span>',
      '  <div class="prof-league-sub">' + esc(sub) + '</div>',
      '</div>'
    ].join('');
  }

  function shieldBlock(ms) {
    if (!(ms > 0)) return '';
    return [
      '<div class="prof-shield">' + icon('shield'),
      '<div><b>Щит предков</b><br>Бури не придут ещё ',
      '<span data-shield-left>' + shieldText(ms) + '</span></div></div>'
    ].join('');
  }
  UI._style('profile', [
    '.sky-profile{position:absolute;left:0;right:0;bottom:0;top:calc(64px + var(--safe-t));',
    '  z-index:37;display:flex;flex-direction:column;padding:0;border-radius:24px 24px 0 0;overflow:hidden;}',
    '@media (max-width:520px){.sky-profile{top:calc(166px + var(--safe-t));}}',
    '.prof-head{flex:none;display:flex;align-items:center;gap:8px;padding:10px 12px 8px;',
    '  border-bottom:2px solid rgba(0,0,0,.25);}',
    '.prof-title{flex:1;min-width:0;font-size:23px;font-weight:900;white-space:nowrap;overflow:hidden;',
    '  text-overflow:ellipsis;}',
    '.prof-head .sky-close{width:56px;height:56px;min-width:56px;}',
    '.prof-body{flex:1;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;',
    '  padding:12px 12px calc(18px + var(--safe-b));}',
    '.prof-body > *{max-width:760px;margin-left:auto;margin-right:auto;}',

    '.prof-hero{display:grid;grid-template-columns:88px minmax(0,1fr);gap:12px;align-items:center;',
    '  background:linear-gradient(180deg,rgba(255,207,87,.13),rgba(0,0,0,.2));',
    '  border:2px solid rgba(255,255,255,.08);border-radius:20px;padding:12px;margin-bottom:10px;}',
    '.prof-avatar{position:relative;width:88px;height:88px;border-radius:50%;flex:none;',
    '  display:flex;align-items:center;justify-content:center;',
    '  background:radial-gradient(circle at 35% 28%,#7fb7ff,#3f5f9e 62%,#2b3a5b);',
    '  border:3px solid #0f1729;box-shadow:0 4px 0 rgba(0,0,0,.3);}',
    '.prof-avatar > svg{width:56px;height:56px;}',
    '.prof-lvl{position:absolute;right:-4px;bottom:-4px;min-width:34px;height:28px;padding:0 7px;',
    '  border-radius:999px;background:linear-gradient(180deg,#ffe28a,#e9a51b);color:#3a2a00;',
    '  border:2px solid #0f1729;font-size:13px;font-weight:900;display:flex;align-items:center;',
    '  justify-content:center;white-space:nowrap;}',
    '.prof-id{min-width:0;}',
    '.prof-name{font-size:25px;font-weight:900;line-height:1.1;overflow:hidden;text-overflow:ellipsis;',
    '  white-space:nowrap;}',
    '.prof-xp-line{display:flex;align-items:center;justify-content:space-between;gap:8px;',
    '  font-size:13px;color:var(--dim);font-weight:800;margin-top:6px;line-height:1.1;}',
    '.prof-xp-line b{color:var(--text);font-size:14px;flex:none;}',
    '.prof-xp-line span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.prof-xp-bar{display:block;height:14px;border-radius:999px;background:rgba(0,0,0,.4);',
    '  border:2px solid rgba(0,0,0,.35);overflow:hidden;margin-top:5px;}',
    '.prof-xp-bar i{display:block;height:100%;border-radius:999px;',
    '  background:linear-gradient(90deg,#ffe28a,#e9a51b);transition:width .25s ease;}',

    '.prof-league{background:rgba(0,0,0,.2);border:2px solid rgba(255,255,255,.08);',
    '  border-left:5px solid var(--lg,#7bd389);border-radius:16px;padding:9px 11px;margin-bottom:10px;}',
    '.prof-league-top{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:900;line-height:1.1;}',
    '.prof-league-dot{width:12px;height:12px;border-radius:50%;flex:none;background:var(--lg,#7bd389);',
    '  box-shadow:0 0 0 3px rgba(255,255,255,.07);}',
    '.prof-league-top b{flex:1;min-width:0;color:var(--lg,#7bd389);white-space:nowrap;overflow:hidden;',
    '  text-overflow:ellipsis;}',
    '.prof-league-top span{font-size:14px;color:#ffe9a8;flex:none;}',
    '.prof-league-bar{display:block;height:11px;border-radius:999px;background:rgba(0,0,0,.42);',
    '  border:2px solid rgba(0,0,0,.35);overflow:hidden;margin:6px 0 4px;}',
    '.prof-league-bar i{display:block;height:100%;border-radius:999px;',
    '  background:linear-gradient(90deg,#9ef0aa,#54c96b);}',
    '.prof-league-sub{font-size:12px;color:var(--dim);line-height:1.2;}',
    '.prof-shield{display:flex;align-items:center;gap:9px;background:rgba(127,183,255,.14);',
    '  border:2px solid rgba(127,183,255,.4);border-radius:14px;padding:8px 10px;margin-bottom:10px;',
    '  font-size:14px;line-height:1.2;color:#dcecff;}',
    '.prof-shield svg{width:30px;height:30px;flex:none;}',
    '.prof-shield b{color:#bfe0ff;}',

    '.prof-chips{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:10px;}',
    '.prof-chip{display:flex;align-items:center;gap:7px;min-width:0;background:rgba(0,0,0,.22);',
    '  border-radius:14px;padding:8px 10px;font-size:13px;color:var(--dim);line-height:1.1;}',
    '.prof-chip svg{width:26px;height:26px;flex:none;}',
    '.prof-chip span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.prof-chip b{font-size:19px;color:#ffe9a8;flex:none;}',

    '.prof-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:12px;}',
    '.prof-stat{display:flex;align-items:center;gap:8px;min-width:0;background:rgba(0,0,0,.22);',
    '  border-radius:14px;padding:9px 10px;}',
    '.prof-stat svg{width:28px;height:28px;flex:none;}',
    '.prof-stat-txt{min-width:0;line-height:1.1;}',
    '.prof-stat-txt span{display:block;font-size:12px;color:var(--dim);font-weight:800;}',
    '.prof-stat-txt b{display:block;font-size:19px;margin-top:2px;white-space:nowrap;',
    '  overflow:hidden;text-overflow:ellipsis;}',

    '.prof-sec{display:flex;align-items:center;gap:7px;margin-top:10px;margin-bottom:7px;font-size:14px;',
    '  font-weight:900;color:#cdd8ee;letter-spacing:.3px;}',
    '.prof-sec svg{width:20px;height:20px;}',
    '.prof-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;}',
    '.prof-action{min-height:64px;padding:4px 8px;font-size:15px;line-height:1.1;gap:6px;white-space:normal;}',
    '.prof-action svg{width:26px;height:26px;flex:none;}',
    '.prof-action span{min-width:0;overflow-wrap:anywhere;}',
    '.prof-reset{background:rgba(229,83,61,.16);color:#ffb3a8;border-color:rgba(0,0,0,.5);',
    '  box-shadow:none;min-height:60px;margin:12px auto 0;width:100%;}',
    '.prof-meta{text-align:center;color:var(--dim);font-size:13px;margin-top:12px;margin-bottom:2px;line-height:1.3;}',
    '.prof-note{display:flex;align-items:center;gap:9px;background:rgba(0,0,0,.2);',
    '  border-radius:14px;padding:9px 10px;margin:0 0 10px;font-size:14px;line-height:1.3;color:#c9d6ee;}',
    '.prof-note svg{width:28px;height:28px;flex:none;}',

    '@media (max-width:390px){',
    '  .prof-title{font-size:20px;}',
    '  .prof-hero{grid-template-columns:76px minmax(0,1fr);gap:10px;padding:10px;}',
    '  .prof-avatar{width:76px;height:76px;}',
    '  .prof-avatar > svg{width:48px;height:48px;}',
    '  .prof-name{font-size:21px;}',
    '  .prof-action{font-size:14px;min-height:62px;}',
    '  .prof-action svg{width:23px;height:23px;}',
    '}',
    '@media (max-width:340px){',
    '  .prof-actions{grid-template-columns:1fr;}',
    '}'
  ].join('\n'));

  function model() {
    const S = Sky.State;
    const g = S && S.game;
    if (!g) return null;
    const xi = (S.xpInfo && S.xpInfo()) || { level: 1, pct: 0, into: 0, need: 100, max: false, xp: 0 };
    const st = g.stats || {};
    return {
      name: g.name || 'Вождь',
      level: xi.level,
      xp: xi,
      citadel: S.thLevel ? S.thLevel() : 1,
      citadelName: thName(),
      trophies: g.trophies || 0,
      league: leagueInfo(g.trophies || 0),
      shield: shieldLeft(),
      stats: {
        attacks: st.attacks || 0,
        wins: st.wins || 0,
        stars: st.stars || 0,
        loot: (st.lootGold || 0) + (st.lootElixir || 0)
      }
    };
  }

  function statHTML(ic, label, value) {
    return '<div class="prof-stat">' + icon(ic) +
      '<div class="prof-stat-txt"><span>' + label + '</span><b>' + value + '</b></div></div>';
  }

  function render() {
    if (!el) return;
    const m = model();
    if (!m) { closeProfile(true); return; }
    const xi = m.xp;
    const xpLine = xi.max
      ? 'Максимальный уровень'
      : 'До ур. ' + (m.level + 1) + ': ' + fmt(Math.max(0, xi.need - xi.into)) + ' XP';
    const pid = (Sky.Platform && Sky.Platform.id) || 'local';
    const pname = PLATFORM_NAME[pid] || pid;
    const ver = (C.VERSION != null ? C.VERSION : 1);

    el.innerHTML = [
      '<div class="prof-head">',
      '  <div class="prof-title">Профиль</div>',
      '  <button type="button" class="sky-close" data-close aria-label="Закрыть">' + icon('x') + '</button>',
      '</div>',
      '<div class="prof-body">',
      '  <div class="prof-hero">',
      '    <div class="prof-avatar">' + icon('people') + '<span class="prof-lvl">Ур. ' + m.level + '</span></div>',
      '    <div class="prof-id">',
      '      <div class="prof-name">' + esc(m.name) + '</div>',
      '      <div class="prof-xp-line"><b>' + fmt(xi.xp || 0) + ' XP</b><span>' + xpLine + '</span></div>',
      '      <span class="prof-xp-bar"><i style="width:' + (xi.pct || 0) + '%"></i></span>',
      '    </div>',
      '  </div>',
      leagueBlock(m.trophies),
      shieldBlock(m.shield),
      '  <div class="prof-chips">',
      '    <div class="prof-chip">' + icon('home') + '<span>' + esc(m.citadelName) + '</span><b>' + m.citadel + '</b></div>',
      '    <div class="prof-chip">' + icon('star') + '<span>Кубки</span><b>' + fmt(m.trophies) + '</b></div>',
      '  </div>',
      '  <div class="prof-stats">',
      statHTML('swords', 'Бои', fmt(m.stats.attacks)),
      statHTML('shield', 'Победы', fmt(m.stats.wins)),
      statHTML('star', 'Звёзды', fmt(m.stats.stars)),
      statHTML('gold', 'Лут', fmt(m.stats.loot)),
      '  </div>',
      '  <div class="prof-sec">' + icon('star') + '<span>Награды и дела</span></div>',
      '  <div class="prof-actions">',
      '    <button type="button" class="btn btn-green prof-action" data-act="ach">' + icon('star') + '<span>Достижения</span></button>',
      '    <button type="button" class="btn btn-dark prof-action" data-act="defense">' + icon('shield') + '<span>Журнал бурь</span></button>',
      '    <button type="button" class="btn btn-green prof-action" data-act="battles">' + icon('swords') + '<span>Журнал боёв</span></button>',
      '    <button type="button" class="btn btn-dark prof-action" data-act="settings">' + icon('gear') + '<span>Настройки</span></button>',
      '    <button type="button" class="btn btn-dark prof-action" data-act="how">' + icon('check') + '<span>Как играть</span></button>',
      '  </div>',
      '  <button type="button" class="btn btn-dark prof-reset" data-act="reset">' + icon('trash') + '<span>Сбросить прогресс</span></button>',
      '  <div class="prof-meta">Версия ' + esc(ver) + ' · ' + esc(pname) + '</div>',
      '</div>'
    ].join('');

    const closeBtn = el.querySelector('[data-close]');
    if (closeBtn) closeBtn.addEventListener('click', function () { closeProfile(); });
    startShieldTimer();

    el.querySelectorAll('[data-act]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const act = btn.getAttribute('data-act');
        if (act === 'ach') {
          sfx('click');
          if (Sky.openAchievements) Sky.openAchievements();
          else UI.toast('Достижения загружаются…', 'bad', '#i-star');
          return;
        }
        if (act === 'battles') {
          sfx('click');
          if (Sky.Pvp && typeof Sky.Pvp.openJournal === 'function') {
            try { closeProfile(true); Sky.Pvp.openJournal(); return; } catch (e) { /* заглушка */ }
          }
          UI.toast('Журнал боёв загружается…', 'bad', '#i-swords');
          return;
        }
        if (act === 'defense') {
          sfx('click');
          if (typeof UI.openDefense === 'function') {
            try { closeProfile(true); UI.openDefense(); return; } catch (e) { /* показываем заглушку */ }
          }
          UI.modal({
            title: 'Журнал бурь',
            icon: '#i-shield',
            bodyHTML: '<div class="prof-note">' + icon('shield') +
              '<span>Пока тихо. Здесь появятся отчёты о защите острова.</span></div>' +
              '<div class="prof-note">' + icon('clock') +
              '<span>Загляни позже — совет острова следит за порядком.</span></div>',
            actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }],
            dismissible: true
          });
          return;
        }
        if (act === 'settings') {
          sfx('click');
          if (UI.openSettings) UI.openSettings();
          else UI.toast('Настройки загружаются…', 'bad', '#i-gear');
          return;
        }
        if (act === 'how') {
          sfx('click');
          if (UI.openHowTo) UI.openHowTo();
          else UI.toast('Подсказки загружаются…', 'bad', '#i-star');
          return;
        }
        if (act === 'reset') {
          sfx('click');
          UI.confirm({
            title: 'Начать заново?',
            text: 'Весь прогресс пропадёт. Это нельзя отменить.',
            icon: '#i-trash',
            yesLabel: 'Сбросить',
            noLabel: 'Отмена',
            kind: 'red',
            onYes: function () {
              Sky.State.reset();
              UI.toast('Новая игра!', 'good', '#i-star');
              closeProfile(true);
            }
          });
        }
      });
    });
  }

  let el = null;
  let shieldTimer = null;
  let hadDock = false;
  let dockWasHidden = false;

  function startShieldTimer() {
    if (shieldTimer) { clearInterval(shieldTimer); shieldTimer = null; }
    if (!el || !el.querySelector('[data-shield-left]')) return;
    shieldTimer = setInterval(function () {
      if (!el || !el.parentNode) {
        clearInterval(shieldTimer);
        shieldTimer = null;
        return;
      }
      const node = el.querySelector('[data-shield-left]');
      if (!node) {
        clearInterval(shieldTimer);
        shieldTimer = null;
        return;
      }
      const left = shieldLeft();
      if (left <= 0) {
        node.textContent = 'истёк';
        clearInterval(shieldTimer);
        shieldTimer = null;
        return;
      }
      node.textContent = shieldText(left);
    }, 1000);
  }

  function sceneUI() {
    return document.getElementById('scene-ui') || document.getElementById('ui') || document.body;
  }

  function openProfile() {
    const S = Sky.State;
    if (!S || !S.game) {
      if (UI.toast) UI.toast('Профиль загружается…', 'bad', '#i-people');
      return;
    }
    if (el && el.parentNode) {
      render();
      return;
    }
    if (UI.closeShop) UI.closeShop(true);
    if (UI.closeSheet) UI.closeSheet(true);
    if (UI.closeArmy) UI.closeArmy();

    hadDock = !!document.getElementById('dock');
    dockWasHidden = hadDock ? document.getElementById('dock').classList.contains('hidden') : true;
    if (UI.setDockVisible) UI.setDockVisible(false);

    el = document.createElement('div');
    el.className = 'sky-profile panel';
    sceneUI().appendChild(el);
    document.body.classList.add('sky-profile-open');
    render();
    sfx('open');
  }

  function closeProfile(silent) {
    if (!el) return;
    if (shieldTimer) { clearInterval(shieldTimer); shieldTimer = null; }
    if (el.parentNode) el.parentNode.removeChild(el);
    el = null;
    document.body.classList.remove('sky-profile-open');
    const sc = Sky.Scenes && Sky.Scenes.currentName;
    if (hadDock && UI.setDockVisible && (!sc || sc === 'village')) {
      UI.setDockVisible(!dockWasHidden);
    }
    hadDock = false;
    if (!silent) sfx('click');
  }

  UI.openProfile = openProfile;
  UI.closeProfile = closeProfile;
  UI._profileIsOpen = function () { return !!el; };
  UI._profileModel = model;

  if (Sky.Bus && Sky.Bus.on) {
    Sky.Bus.on('game:changed', function () { if (el) render(); });
    Sky.Bus.on('scene:changed', function () { closeProfile(true); });
    Sky.Bus.on('game:reset', function () { closeProfile(true); });
  }

  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape' && ev.key !== 'Esc') return;
    if (!el) return;
    // если сверху открыта модалка — сначала закрываем её (это делает panels.js)
    if (document.querySelector('#modal-root .modal-bg')) return;
    ev.preventDefault();
    closeProfile();
  });
})();
