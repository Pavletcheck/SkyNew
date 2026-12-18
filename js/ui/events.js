/* SkyNew — окно сезона «Зимний караван / Снежные маяки» (ny2026) и
 * сезонной косметики (Sky.Season): Снежные двери, трек «Снежные маяки»,
 * коллекция «Снежинки архипелага», «Небесная летопись 2026» и вкладка «Сезон».
 * Открывается отдельной кнопкой-ёлочкой в HUD. Одноразовое приветствие идёт
 * через общую очередь UI.enqueueNotice (id event-ny26-intro). Canvas-визуал
 * (снег, ёлка, фейерверки) — отдельная волна; здесь только хуки и body-классы.
 */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  function Ev() { return Sky.Events || null; }
  function st() { return Ev() ? Ev().state() : { enabled: false, phase: 'disabled', active: false }; }
  function game() { return Sky.State && Sky.State.game; }
  function icon(id) { return UI._icon ? UI._icon(id) : ''; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function fmt(n) {
    return (Sky.State && Sky.State.formatNumber)
      ? Sky.State.formatNumber(n || 0) : String(Math.floor(Number(n) || 0));
  }
  function safe(fn, dflt) { try { const r = fn(); return r == null ? dflt : r; } catch (e) { return dflt; } }
  function num(v, dflt) {
    const n = Number(v);
    return isFinite(n) ? n : (dflt == null ? 0 : dflt);
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function cosmeticSourceLabel(source) {
    if (source === 'season') return 'сезон';
    if (source === 'event') return 'событие';
    if (source === 'rating') return 'рейтинг';
    if (source === 'retention') return 'удержание';
    return '';
  }
  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name || 'click'); } catch (e) { /* ignore */ }
  }
  function toast(text, kind, ic) { if (UI.toast) UI.toast(text, kind, ic); }
  function track(name, props) {
    try {
      if (Sky.Track && typeof Sky.Track.event === 'function') Sky.Track.event(name, props || {});
    } catch (e) { /* ignore */ }
  }
  function fmtDate(ms) {
    const d = new Date(Number(ms) + 3 * 3600 * 1000);
    if (isNaN(d.getTime())) return '';
    const p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getUTCDate()) + '.' + p(d.getUTCMonth() + 1) + '.' + d.getUTCFullYear();
  }
  function fmtTime(ms) {
    const d = new Date(Number(ms) + 3 * 3600 * 1000);
    if (isNaN(d.getTime())) return '';
    const p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
  }

  function phaseLabel(phase) {
    if (phase === 'upcoming') return 'Скоро';
    if (phase === 'active') return 'Идёт';
    if (phase === 'catchup') return 'Догон';
    if (phase === 'ended') return 'Завершено';
    return 'Недоступно';
  }
  function rewardLine(r) {
    const parts = [];
    if (r.gems) parts.push('+' + r.gems + ' ' + icon('gem'));
    if (r.xp) parts.push('+' + r.xp + ' опыта');
    if (r.gold) parts.push('+' + fmt(r.gold) + ' золота');
    if (r.elixir) parts.push('+' + fmt(r.elixir) + ' эфира');
    if (r.dark) parts.push('+' + fmt(r.dark) + ' мрака');
    return parts.join(' ');
  }
  function rewardIcons(r) {
    const out = [];
    if (r && r.gems) out.push('<span class="ev-rw">' + icon('gem') + '+' + fmt(r.gems) + '</span>');
    if (r && r.xp) out.push('<span class="ev-rw">' + icon('star') + '+' + fmt(r.xp) + ' оп.</span>');
    if (r && r.gold) out.push('<span class="ev-rw">' + icon('gold') + '+' + fmt(r.gold) + '</span>');
    if (r && r.elixir) out.push('<span class="ev-rw">' + icon('elixir') + '+' + fmt(r.elixir) + '</span>');
    if (r && r.dark) out.push('<span class="ev-rw">' + icon('dark') + '+' + fmt(r.dark) + '</span>');
    return out.join('');
  }
  function cosmeticLabel(c) {
    if (!c) return '';
    const kind = c.kind === 'title' ? 'Титул' : (c.kind === 'frame' ? 'Рамка' : 'Метка');
    return '<span class="ev-cos">' + icon('medal') + '<span>' + kind + ': «' + esc(c.title) + '»</span></span>';
  }

  /* ================================================================
     Вкладки окна
     ================================================================ */

  let activeTab = 'doors';
  let modalEl = null;
  let bodyEl = null;
  let busBound = false;
  let refreshQueued = false;

  function normalizeTab(v) {
    const s = String(v == null ? '' : v);
    if (s === 'activities' || s === 'drifts' || s === 'boss' || s === 'metel') return 'activities';
    if (s === 'track' || s === 'beacons' || s === 'majaki') return 'track';
    if (s === 'snow' || s === 'collection' || s === 'snowflakes') return 'snow';
    if (s === 'yearbook' || s === 'letopis' || s === 'chronicle') return 'yearbook';
    if (s === 'season' || s === 'cosmetics' || s === 'cosmetic') return 'season';
    return 'doors';
  }

  function phaseLine(state) {
    if (state.phase === 'upcoming') {
      return 'Старт ' + fmtDate(state.startsAt) + ' в ' + fmtTime(state.startsAt) + ' МСК';
    }
    if (state.phase === 'active') {
      return 'Идёт до ' + fmtDate(state.endsAt) + ' ' + fmtTime(state.endsAt) + ' МСК';
    }
    if (state.phase === 'catchup') {
      return 'Догон наград до ' + fmtDate(state.catchupEndsAt) + ' ' + fmtTime(state.catchupEndsAt) + ' МСК';
    }
    if (state.phase === 'ended') {
      return 'Событие завершено. Открытая косметика осталась в профиле.';
    }
    return 'Событие сейчас недоступно';
  }

  function headerHTML(state) {
    const label = phaseLabel(state.phase);
    return '<div class="ev-head">' +
      '<div class="ev-head-main"><b>Снежные маяки</b><span>18.12.2026 — 14.01.2027 · догон до 18.01.2027</span></div>' +
      '<span class="ev-phase ev-phase-' + esc(state.phase) + '">' + esc(label) + '</span>' +
      '</div>' +
      '<div class="ev-subline">' + icon('clock') + '<span>' + esc(phaseLine(state)) + '</span></div>';
  }

  function tabsHTML(state) {
    const tabs = [
      { id: 'doors', label: 'Двери', icon: 'gift' },
      { id: 'activities', label: 'Активности', icon: 'swords' },
      { id: 'track', label: 'Маяки', icon: 'star' },
      { id: 'snow', label: 'Снежинки', icon: 'compass' },
      { id: 'yearbook', label: 'Летопись', icon: 'quest' },
      { id: 'season', label: 'Сезон', icon: 'medal' }
    ];
    return '<div class="ev-tabs" role="tablist" aria-label="Разделы события">' +
      tabs.map(function (t) {
        const on = activeTab === t.id;
        return '<button type="button" class="ev-tab' + (on ? ' on' : '') + '" role="tab"' +
          ' id="ev-tab-' + t.id + '" aria-controls="ev-panel"' +
          ' aria-selected="' + (on ? 'true' : 'false') + '"' +
          ' tabindex="' + (on ? '0' : '-1') + '"' +
          ' data-ev-tab="' + t.id + '"' +
          ' data-focus-key="ev-tab-' + t.id + '">' + icon(t.icon) + '<span>' + t.label + '</span></button>';
      }).join('') + '</div>';
  }

  function doorsHTML(state) {
    const list = Ev().doors();
    const openCount = list.filter(function (d) { return d.claimed; }).length;
    const availCount = list.filter(function (d) { return d.available && !d.claimed; }).length;
    const cells = list.map(function (d) {
      let cls = 'ev-door ev-door-' + d.status;
      if (d.cosmetic) cls += ' has-cos';
      let sub = '';
      if (d.status === 'claimed') sub = icon('check') + '<span>Открыто</span>';
      else if (d.status === 'today') sub = '<span class="ev-door-ready">Открыть</span>';
      else if (d.status === 'catchup') sub = '<span>Догон</span>';
      else if (d.status === 'future') sub = icon('lock') + '<span>Позже</span>';
      else sub = '<span>Закрыто</span>';
      const label = 'Дверь ' + d.n + ' · ' + fmtDate(Date.parse(d.dayKey + 'T00:00:00+03:00')) +
        (d.claimed ? ' · открыто' : (d.status === 'today' ? ' · можно открыть' :
          (d.status === 'catchup' ? ' · пропущено, доступно в догон' :
            (d.status === 'future' ? ' · откроется позже' : ' · недоступно'))));
      const dis = d.status === 'future' || d.status === 'ended' || d.status === 'claimed';
      return '<button type="button" class="' + cls + '" data-ev-action="door" data-n="' + d.n + '"' +
        ' data-focus-key="ev-door-' + d.n + '" aria-label="' + esc(label) + '"' +
        (dis ? ' aria-disabled="true"' : '') + '>' +
        '<span class="ev-door-day">' + d.n + '</span>' +
        '<span class="ev-door-sub">' + sub + '</span>' +
        '</button>';
    }).join('');
    return '<div class="ev-note">' + icon('gift') +
      '<span>25 бесплатных дверей с 18.12 по 11.01. Пропущенную дверь можно открыть в любой день до 18.01 — без штрафов. ' +
      'Открыто: <b>' + openCount + ' / 25</b>' + (availCount > 0 ? ' · Доступно: <b>' + availCount + '</b>' : '') + '.</span></div>' +
      '<div class="ev-door-grid" role="group" aria-label="Снежные двери">' + cells + '</div>' +
      '<div class="ev-tip">' + icon('star') + '<span>Награды фиксированные: алмазы, опыт, немного ресурсов и косметика. Будущие двери открываются по московскому времени.</span></div>';
  }

  function trackHTML(state) {
    const info = Ev().pointsInfo();
    const tiers = Ev().track();
    const pts = info.points;
    const max = 1100;
    const next = tiers.find(function (t) { return !t.reached; });
    const goal = next ? next.threshold : max;
    const pct = Math.max(0, Math.min(100, Math.round(pts / Math.max(1, goal) * 100)));
    const rows = tiers.map(function (t) {
      let side;
      if (t.claimed) {
        side = '<span class="ev-state got">' + icon('check') + 'Получено</span>';
      } else if (t.ready) {
        side = '<button type="button" class="btn btn-green ev-claim" data-ev-action="tier" data-tier="' + t.tier + '"' +
          ' data-focus-key="ev-tier-' + t.tier + '">' + icon('gift') + '<span>Забрать</span></button>';
      } else if (t.reached) {
        side = '<span class="ev-state">' + (state.active ? 'Готово' : 'Недоступно') + '</span>';
      } else {
        side = '<span class="ev-state lock">' + icon('lock') + 'Ещё ' + fmt(t.threshold - pts) + '</span>';
      }
      return '<div class="ev-tier' + (t.reached ? ' reached' : '') + (t.claimed ? ' got' : '') + (t.ready ? ' ready' : '') + '">' +
        '<span class="ev-tier-ico">' + icon('star') + '</span>' +
        '<div class="ev-tier-main">' +
          '<div class="ev-tier-top"><b>' + t.threshold + ' очков</b>' + rewardIcons(t.reward) + '</div>' +
          (t.cosmetic ? cosmeticLabel(t.cosmetic) : '') +
        '</div>' +
        '<div class="ev-tier-side">' + side + '</div>' +
        '</div>';
    }).join('');
    const b = info.breakdown || {};
    return '<div class="ev-note">' + icon('star') +
      '<span>Очки за активность во время события: бои, победы, новые звёзды Похода, улучшения зданий и дела Совета/Приказа. ' +
      'Трек бесплатный, награды детерминированные.</span></div>' +
      '<div class="ev-track-top"><div class="ev-points">' + icon('star') +
        '<b>' + fmt(pts) + '</b><span>/ ' + fmt(max) + ' очков</span></div>' +
        '<span class="ev-pill">' + tiers.filter(function (t) { return t.reached; }).length + ' / ' + tiers.length + ' тиров</span></div>' +
      '<div class="ev-bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="ev-break">' + icon('swords') + ' бои +' + fmt(b.battles || 0) +
        ' · победы +' + fmt(b.wins || 0) +
        ' · Поход +' + fmt(b.pveStars || 0) +
        ' · стройка +' + fmt(b.buildings || 0) +
        ' · дела +' + fmt(b.tasks || 0) +
        (b.extraPoints ? ' · резерв +' + fmt(b.extraPoints) : '') + '</div>' +
      '<div class="ev-list">' + rows + '</div>';
  }

  function snowHTML(state) {
    const snow = Ev().snow();
    const cards = snow.items.map(function (s) {
      let side;
      if (s.claimed) side = '<span class="ev-state got">' + icon('check') + 'Есть</span>';
      else if (s.ready) side = '<button type="button" class="btn btn-green ev-claim" data-ev-action="snow" data-id="' + esc(s.id) + '"' +
        ' data-focus-key="ev-snow-' + esc(s.id) + '">' + icon('gem') + '<span>Забрать</span></button>';
      else side = '<span class="ev-state lock">' + icon('lock') + (s.done ? 'Готово' : 'Условие') + '</span>';
      return '<div class="ev-snow' + (s.done ? ' done' : '') + (s.claimed ? ' got' : '') + '">' +
        '<span class="ev-snow-ico">' + icon(s.claimed ? 'star' : (s.done ? 'gift' : 'compass')) + '</span>' +
        '<div class="ev-snow-main"><b>' + esc(s.title) + '</b><span>' + esc(s.desc) + '</span>' +
          '<div class="ev-snow-rw">' + rewardIcons(s.reward) + '</div></div>' +
        '<div class="ev-snow-side">' + side + '</div>' +
        '</div>';
    }).join('');
    const all = snow.all;
    let allSide;
    if (all.claimed) allSide = '<span class="ev-state got">' + icon('check') + 'Получено</span>';
    else if (all.ready) allSide = '<button type="button" class="btn btn-green ev-claim" data-ev-action="snow-all"' +
      ' data-focus-key="ev-snow-all">' + icon('medal') + '<span>Забрать</span></button>';
    else allSide = '<span class="ev-state lock">' + icon('lock') + snow.claimedCount + ' / 6</span>';
    return '<div class="ev-note">' + icon('compass') +
      '<span>Шесть снежинок архипелага — не валюта, они не тратятся. Каждая даёт +1 алмаз и опыт, а все шесть — особую рамку.</span></div>' +
      '<div class="ev-snow-grid">' + cards + '</div>' +
      '<div class="ev-snow-all' + (all.claimed ? ' got' : '') + (all.ready ? ' ready' : '') + '">' +
        '<span class="ev-snow-ico">' + icon('medal') + '</span>' +
        '<div class="ev-snow-main"><b>' + esc(all.title) + '</b>' +
          '<span>' + (all.cosmetic ? 'Рамка «' + esc(all.cosmetic.title) + '»' : '') + '</span>' +
          '<div class="ev-snow-rw">' + rewardIcons(all.reward) + '</div></div>' +
        '<div class="ev-snow-side">' + allSide + '</div>' +
      '</div>';
  }

  function yearbookHTML(state) {
    const y = Ev().yearbook();
    if (!y) return '<div class="ev-note"><span>Летопись появится после загрузки сохранения.</span></div>';
    const cells = [];
    if (y.days > 0) cells.push(['clock', 'Дней с нами', y.days]);
    if (y.startDate) cells.push(['calendar', 'Начало пути', y.startDate]);
    cells.push(['home', 'Цитадель', y.citadel]);
    cells.push(['star', 'Уровень', y.level]);
    cells.push(['cup', 'Кубки', y.trophies + ' · ' + y.league]);
    cells.push(['swords', 'Бои', y.battles]);
    cells.push(['shield', 'Победы', y.wins]);
    cells.push(['compass', 'Звёзды Похода', y.pveStars]);
    cells.push(['gold', 'Добыча', fmt(y.loot)]);
    cells.push(['gold', 'Запасы', fmt((y.resources.gold || 0) + (y.resources.elixir || 0) + (y.resources.dark || 0))]);
    cells.push(['people', 'Обучено войск', fmt(y.troopsTrained)]);
    cells.push(['hammer', 'Зданий', y.buildings]);
    cells.push(['compass', 'Заросли', fmt(y.obstacles)]);
    cells.push(['medal', 'Достижений', y.achievements]);
    const grid = cells.map(function (c) {
      return '<div class="ev-yb-cell"><span>' + icon(c[0] === 'calendar' ? 'clock' : c[0]) + esc(c[1]) + '</span><b>' + esc(String(c[2])) + '</b></div>';
    }).join('');
    const claimed = y.claimed;
    const active = state.active;
    let claimBtn;
    if (claimed) claimBtn = '<span class="ev-state got">' + icon('check') + 'Получено</span>';
    else if (active) claimBtn = '<button type="button" class="btn btn-green ev-claim" data-ev-action="yearbook"' +
      ' data-focus-key="ev-yearbook-claim">' + icon('gift') + '<span>Забрать награду</span></button>';
    else claimBtn = '<span class="ev-state lock">' + icon('lock') + 'Недоступно</span>';
    const text = safe(function () { return Ev().yearbookText(); }, '');
    return '<div class="ev-note">' + icon('quest') +
      '<span>Персональная карточка из твоих реальных достижений на острове. Награда: ' + ((Ev().yearbook() && Ev().yearbook().reward && Ev().yearbook().reward.gems) || 5) + ' алмазов, опыт и метка «Летописец 2026» — один раз.</span></div>' +
      '<div class="ev-yb-card">' +
        '<div class="ev-yb-head">' + icon('medal') + '<b>Небесная летопись 2026</b>' +
          (y.shared ? '<span class="ev-pill">Поделился</span>' : '') + '</div>' +
        '<div class="ev-yb-grid">' + grid + '</div>' +
        '<div class="ev-yb-actions">' + claimBtn +
          '<button type="button" class="btn btn-dark ev-share" data-ev-action="yearbook-share"' +
            ' data-focus-key="ev-yearbook-share">' + icon('people') + '<span>Поделиться</span></button>' +
        '</div>' +
        '<div class="ev-yb-text" data-ev-share-text>' + esc(text) + '</div>' +
        (!y.shared ? '<div class="ev-yb-manual"><button type="button" class="ev-copy-done" data-ev-action="share-done"' +
          ' data-focus-key="ev-share-done">Я скопировал(а) текст</button></div>' : '') +
        '<div class="ev-yb-sharehint">' + icon('shield') +
          '<span>Текст копируется без внешних ссылок и чужих данных. В ВК используй копирование/шеринг приложения.</span></div>' +
      '</div>';
  }

  function defaultDriftInfo() {
    return {
      clearedToday: 0, perDay: 3, total: 0, nextMilestone: 10,
      pointsPerClear: 3, xpPerClear: 2, claimedMilestones: [],
      readyMilestones: [], canClearToday: false
    };
  }
  function defaultBossInfo() {
    return {
      stars: 0, best: 0, attempts: 0, claimed: false, ready: false, available: false,
      windowState: 'disabled', th: 1, reward: { gems: 5, xp: 30 },
      cosmetic: { kind: 'badge', id: 'badge_ny_metel', title: 'Покоритель Метели' }
    };
  }
  function bossStatusText(bs, state) {
    if (!state.enabled || state.phase === 'disabled') return 'Событие сейчас недоступно.';
    if (state.phase === 'ended') return 'Событие завершено.';
    if (bs.windowState === 'upcoming') return 'Откроется 18.12.2026 по МСК.';
    if (bs.windowState === 'catchup') {
      if (bs.ready) return 'Догон: забери награду за 3★.';
      if (bs.claimed) return 'Догон награды: всё получено.';
      return bs.stars >= 3 ? 'Догон: награда уже получена.' : 'Догон: босс уже закрыт.';
    }
    if (bs.ready) return 'Условие 3★ выполнено — награда ждёт получения.';
    if (bs.available) return bs.claimed ? 'Босс доступен для повторов (без алмазов).' : 'Босс доступен — сразись за 3★.';
    return 'Босс сейчас недоступен.';
  }
  function bossCardBodyHTML(bs) {
    const stars = Math.max(0, Math.min(3, bs.stars | 0));
    const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    return '<div class="ev-boss-stars" aria-label="Звёзды босса">' + esc(starStr) +
      ' <span>' + stars + '/3★ · Цитадель ' + (bs.th || 1) +
      ' · попыток: ' + (bs.attempts || 0) + (bs.best ? ' · лучший ' + bs.best + '%' : '') + '</span></div>' +
      '<div class="ev-act-note">Награда за первое 3★: ' + rewardIcons(bs.reward) +
      ' ' + cosmeticLabel(bs.cosmetic) + '. Повторы — без алмазов.</div>';
  }
  function activitiesHTML(state) {
    const ev = Ev();
    const dr = safe(function () { return ev.drifts ? ev.drifts() : null; }, null) || defaultDriftInfo();
    const bs = safe(function () { return ev.boss ? ev.boss() : null; }, null) || defaultBossInfo();
    const active = state.phase === 'active';
    const catchup = state.phase === 'catchup';
    const today = dr.clearedToday || 0;
    const perDay = dr.perDay || 3;
    const total = dr.total || 0;
    const next = dr.nextMilestone;
    const leftToNext = next ? Math.max(0, next - total) : 0;
    const milestoneInfo = next
      ? ('До следующего алмаза: ещё ' + leftToNext + ' (на ' + next + '-м сугробе).')
      : 'Все 3 алмаза за сугробы получены.';
    const claimedM = (dr.claimedMilestones || []).length;
    const readyM = (dr.readyMilestones || []).length;
    let driftBtn = '';
    if (active) {
      if (dr.canClearToday && today < perDay) {
        driftBtn = '<button type="button" class="btn btn-green ev-claim" data-ev-action="drift-go"' +
          ' data-focus-key="ev-drift-go">' + icon('compass') + '<span>Расчистить</span></button>';
      } else {
        driftBtn = '<span class="ev-state got">' + icon('check') + 'Сегодня всё</span>';
      }
    } else if (catchup) {
      driftBtn = '<span class="ev-state lock">' + icon('clock') + 'Догон</span>';
    } else {
      driftBtn = '<span class="ev-state lock">' + icon('lock') + 'Недоступно</span>';
    }
    const driftCard = '<div class="ev-act ev-act-drifts">' +
      '<div class="ev-act-head"><span class="ev-act-ico">' + icon('compass') + '</span>' +
        '<div class="ev-act-ttl"><b>Снежные сугробы</b>' +
          '<span>Сугробы сегодня: <b>' + today + '/' + perDay + '</b>, всего: <b>' + fmt(total) + '</b></span></div>' +
        driftBtn + '</div>' +
      '<div class="ev-act-note">Тапни сугроб в деревне — без бригады. За расчистку: +' +
        fmt(dr.pointsPerClear || 3) + ' к очкам Маяков и +' + fmt(dr.xpPerClear || 2) + ' опыта. ' +
        esc(milestoneInfo) + ' Алмазов за сугробы: ' + claimedM + '/3.' +
        (readyM > 0 ? ' Готово к получению: ' + readyM + '.' : '') + '</div>' +
      (catchup ? '<div class="ev-act-note">Догон: новые сугробы не появляются, но награды за 10/20/30-й сугроб можно забрать.</div>' : '') +
      '</div>';

    let bossBtns = '';
    if (bs.ready) {
      bossBtns += '<button type="button" class="btn btn-green ev-claim" data-ev-action="boss-claim"' +
        ' data-focus-key="ev-boss-claim">' + icon('gem') + '<span>Забрать награду</span></button>';
    }
    if (bs.available) {
      bossBtns += '<button type="button" class="btn btn-primary ev-claim" data-ev-action="boss-start"' +
        ' data-focus-key="ev-boss-start">' + icon('swords') + '<span>В бой</span></button>';
    }
    if (active || catchup) {
      bossBtns += '<button type="button" class="btn btn-dark ev-claim" data-ev-action="boss-map"' +
        ' data-focus-key="ev-boss-map">' + icon('compass') + '<span>На карту</span></button>';
    }
    const bossCard = '<div class="ev-act ev-act-boss' + (bs.ready ? ' ready' : '') + (bs.available ? ' open' : '') + '">' +
      '<div class="ev-act-head"><span class="ev-act-ico">' + icon('swords') + '</span>' +
        '<div class="ev-act-ttl"><b>Остров Метели</b>' +
          '<span>Временный босс Похода · 18.12.2026 — 14.01.2027</span></div></div>' +
      bossCardBodyHTML(bs) +
      '<div class="ev-act-note">' + esc(bossStatusText(bs, state)) +
        (bs.claimed ? ' Награда за первое 3★ уже получена.' : '') + '</div>' +
      (bossBtns ? '<div class="ev-act-actions">' + bossBtns + '</div>' : '') +
      '</div>';

    return '<div class="ev-act-wrap">' + driftCard + bossCard + '</div>' +
      '<div class="ev-tip">' + icon('shield') +
        '<span>Награды фиксированные, без покупок и случайности. Сугробы и босс не меняют 50 уровней Похода и испытание Цитадели. Ёлку у Цитадели можно переставить — нажми на неё в деревне.</span></div>';
  }

  function snowballInboxHTML() {
    const SB = Sky.Snowball;
    if (!SB || typeof SB.state !== 'function') return '';
    const s = safe(function () { return SB.state(); }, null);
    if (!s) return '';
    const items = Array.isArray(s.items) ? s.items : [];
    const gem = s.gem || {};
    const canClaim = gem.claimable === true && !!gem.key;
    if (!items.length && !canClaim) return '';
    const kindLabel = function (k) {
      return k === 'star' ? 'Снежная звезда' : (k === 'frost' ? 'Морозный привет' : 'Снежок');
    };
    const rows = items.map(function (it) {
      return '<div class="ev-snowball">' +
        '<span class="ev-snowball-ico">' + icon('gift') + '</span>' +
        '<div class="ev-snowball-main"><b>' + esc(kindLabel(it.kind)) + '</b>' +
          '<span>от ' + esc(it.from) + '</span></div>' +
        '<button type="button" class="btn btn-green ev-claim" data-ev-action="snowball-open"' +
          ' data-id="' + esc(it.id) + '" data-focus-key="ev-snowball-' + esc(it.id) + '">' +
          icon('gift') + '<span>Открыть</span></button>' +
        '</div>';
    }).join('');
    const gemHtml = canClaim
      ? '<button type="button" class="btn btn-primary ev-claim" data-ev-action="snowball-claim"' +
        ' data-focus-key="ev-snowball-gem">' + icon('gem') + '<span>Забрать +1 алмаз</span></button>'
      : (gem.claimed && gem.openedToday
        ? '<span class="ev-state got">' + icon('check') + 'Алмаз за снежок получен</span>' : '');
    return '<div class="ev-snow-inbox">' +
      '<div class="ev-snow-inbox-head">' + icon('gift') + '<b>Снежки от соперников</b>' +
        '<span>' + items.length + ' / ' + (s.limit || 10) + '</span></div>' +
      rows + gemHtml +
      '<div class="ev-tip">' + icon('shield') +
        '<span>Снежки — безопасный жест без текста и ссылок. Первый открытый за день даёт +1 алмаз, не больше одного в день.</span></div>' +
      '</div>';
  }

  /* Сводка события, перенесённая из карточки «Зимний караван» хаба «Награды». */
  function overviewHTML(state) {
    const ev = Ev();
    if (!ev || typeof ev.readySummary !== 'function') return '';
    const info = safe(function () { return ev.readySummary(); }, null);
    if (!info || !info.enabled) return '';
    const phase = (state && state.phase) || info.phase || 'active';
    if (phase === 'disabled') return '';
    const pill = phase === 'upcoming'
      ? '<span class="ev-pill">Скоро</span>'
      : (phase === 'ended' ? '<span class="ev-pill">Завершено</span>'
        : (info.ready > 0
          ? '<span class="ev-pill ev-pill-ready">Награды: ' + fmt(num(info.ready, 0)) + '</span>'
          : (phase === 'catchup' ? '<span class="ev-pill ev-pill-warn">Догон</span>'
            : '<span class="ev-pill">Идёт</span>')));
    const yb = info.yearbookClaimed ? 'Получено' : (info.shared ? 'Можно забрать' : 'Доступна');
    const driftsVal = fmt(num(info.driftsToday, 0)) + '/' + fmt(num(info.driftsPerDay, 3)) +
      ' · всего ' + fmt(num(info.driftsTotal, 0));
    const bossVal = info.bossClaimed ? 'Покорён'
      : (fmt(num(info.bossStars, 0)) + '/3★' + (info.bossAvailable ? ' · доступен' : ''));
    let snowLine = '';
    try {
      const unread = (Sky.Snowball && typeof Sky.Snowball.unread === 'function')
        ? Math.max(0, Number(Sky.Snowball.unread()) || 0) : 0;
      if (unread > 0) {
        snowLine = '<div class="ev-overview-stat"><span>Снежки от соперников</span><b>' +
          fmt(unread) + '</b></div>';
      }
    } catch (e) { snowLine = ''; }
    return '<section class="ev-overview" data-ev-sec="overview" aria-label="Сводка сезона">' +
      '<div class="ev-overview-head"><span class="ev-overview-ic">' + icon('gift') + '</span>' +
        '<div class="ev-overview-ttl"><b>Зимний караван</b>' +
          '<span>Снежные маяки · 18.12 — 14.01, догон до 18.01</span></div>' + pill + '</div>' +
      '<div class="ev-overview-stats">' +
        '<div class="ev-overview-stat"><span>Снежные двери</span><b>' + fmt(num(info.doorsClaimed, 0)) + ' / ' + fmt(num(info.doorsTotal, 25)) + '</b></div>' +
        '<div class="ev-overview-stat"><span>Снежные маяки</span><b>' + fmt(num(info.points, 0)) + ' очков · ' + fmt(num(info.tier, 0)) + '/' + fmt(num(info.tiersTotal, 9)) + '</b></div>' +
        '<div class="ev-overview-stat"><span>Снежинки</span><b>' + fmt(num(info.snowClaimed, 0)) + ' / ' + fmt(num(info.snowTotal, 6)) + '</b></div>' +
        '<div class="ev-overview-stat"><span>Летопись 2026</span><b>' + esc(yb) + '</b></div>' +
        '<div class="ev-overview-stat"><span>Сугробы</span><b>' + esc(driftsVal) + '</b></div>' +
        '<div class="ev-overview-stat"><span>Остров Метели</span><b>' + esc(bossVal) + '</b></div>' +
        snowLine +
      '</div></section>';
  }

  /* ================================================================
     Сезонная косметика (перенесено из вкладки «Награды» хаба)
     ================================================================ */
  function seasonNumber(Sn, g) {
    let v = Sn.number != null ? Sn.number
      : (Sn.season != null ? Sn.season
        : (Sn.currentSeason != null ? Sn.currentSeason
          : (Sn.current != null ? Sn.current : 1)));
    if (typeof v === 'function') v = safe(function () { return v.call(Sn, g); }, 1);
    if (typeof v === 'function') v = safe(function () { return v(g); }, 1);
    if (v && typeof v === 'object') v = v.number != null ? v.number : (v.id != null ? v.id : 1);
    return v == null ? 1 : v;
  }

  function seasonItems(Sn, meta) {
    if (!Sn) return [];
    let arr = null;
    if (meta && Array.isArray(meta.items)) arr = meta.items;
    else if (meta && Array.isArray(meta.track)) arr = meta.track;
    if (!arr) {
      arr = Sn.items;
      if (typeof arr === 'function') arr = safe(function () { return Sn.items(); }, []);
      if (!Array.isArray(arr) && Array.isArray(Sn.list)) arr = Sn.list;
    }
    if (!Array.isArray(arr)) return [];
    const out = [];
    arr.forEach(function (x) {
      if (!x || x.id == null) return;
      const id = String(x.id);
      const points = x.points != null ? x.points
        : (x.threshold != null ? x.threshold : (x.need != null ? x.need : x.goal));
      out.push({
        id: id,
        kind: x.kind ? String(x.kind) : 'title',
        title: String(x.title || x.name || id),
        desc: String(x.desc || x.description || ''),
        icon: x.icon ? String(x.icon) : 'star',
        need: points != null ? num(points, 0) : null,
        points: points != null ? num(points, 0) : null
      });
    });
    return out;
  }

  function seasonInfo() {
    const Sn = Sky.Season;
    if (!Sn || typeof Sn !== 'object') return null;
    const g = game() || {};
    const meta = (typeof Sn.seasonInfo === 'function')
      ? safe(function () { return Sn.seasonInfo(); }, null) : null;
    const items = seasonItems(Sn, meta);
    const unlocked = new Set();
    const addUnlocked = function (v) {
      if (v == null) return;
      if (typeof v === 'string' || typeof v === 'number') { unlocked.add(String(v)); return; }
      if (Array.isArray(v)) {
        v.forEach(function (x) {
          if (x == null) return;
          if (typeof x === 'object') { if (x.id != null) unlocked.add(String(x.id)); }
          else unlocked.add(String(x));
        });
        return;
      }
      if (typeof v === 'object') {
        if (typeof v.has === 'function') {
          items.forEach(function (it) {
            try { if (v.has(it.id)) unlocked.add(it.id); } catch (e) { /* ignore */ }
          });
          return;
        }
        for (const k in v) {
          if (!Object.prototype.hasOwnProperty.call(v, k) || !v[k]) continue;
          unlocked.add(typeof v[k] === 'string' ? v[k] : k);
        }
      }
    };
    if (typeof Sn.unlocked === 'function') {
      addUnlocked(safe(function () { return Sn.unlocked(g); }, null));
    }
    if (typeof Sn.isUnlocked === 'function') {
      items.forEach(function (it) {
        if (unlocked.has(it.id)) return;
        const ok = safe(function () { return Sn.isUnlocked(it.id, g); }, false) ||
          safe(function () { return Sn.isUnlocked(it, g); }, false);
        if (ok) unlocked.add(it.id);
      });
    }
    const Cos = Sky.Cosmetics;
    if (Cos && typeof Cos.unlocked === 'function') {
      const all = safe(function () { return Cos.unlocked(g); }, null);
      if (Array.isArray(all)) {
        all.forEach(function (x) {
          if (x == null) return;
          if (typeof x === 'object') { if (x.id != null) unlocked.add(String(x.id)); }
          else unlocked.add(String(x));
        });
      } else if (all && typeof all === 'object') {
        addUnlocked(all);
      }
    }

    let value = 0, goal = 0, pct = 0, hasTrack = false;
    let track = null;
    if (typeof Sn.progressFor === 'function') {
      value = Math.max(0, num(safe(function () { return Sn.progressFor(g); }, 0), 0));
      hasTrack = true;
    } else if (typeof Sn.trackFor === 'function') {
      track = safe(function () { return Sn.trackFor(g); }, null);
      hasTrack = track != null;
      if (typeof track === 'number') {
        value = Math.max(0, num(track, 0));
      } else if (track && typeof track === 'object') {
        value = Math.max(0, num(
          track.value != null ? track.value
            : (track.score != null ? track.score
              : (track.progress != null ? track.progress
                : (track.points != null ? track.points : track.count))), 0));
        goal = Math.max(0, num(
          track.goal != null ? track.goal
            : (track.max != null ? track.max
              : (track.target != null ? track.target : track.next)), 0));
        pct = track.pct != null ? clamp(num(track.pct, 0), 0, 100)
          : (goal > 0 ? clamp(Math.round(value / goal * 100), 0, 100)
            : (track.maxed ? 100 : 0));
      }
      let trackUnlocked = null;
      if (track && typeof track === 'object' && track.unlocked != null) trackUnlocked = track.unlocked;
      if (trackUnlocked != null) addUnlocked(trackUnlocked);
    }
    if (hasTrack && goal <= 0) {
      const thresholds = items.map(function (it) { return it.points; })
        .filter(function (n) { return n != null && n > 0; })
        .sort(function (a, b) { return a - b; });
      const maxPts = thresholds.length ? thresholds[thresholds.length - 1] : 0;
      const nextPts = thresholds.find(function (n) { return n > value; });
      goal = nextPts != null ? nextPts : maxPts;
      pct = goal > 0 ? clamp(Math.round(value / goal * 100), 0, 100)
        : (maxPts > 0 && value >= maxPts ? 100 : 0);
    }
    let sel = '';
    const CosSel = Sky.Cosmetics;
    if (CosSel && typeof CosSel.selected === 'function') {
      const csel = safe(function () { return CosSel.selected(g); }, null);
      if (csel && typeof csel.title === 'string') sel = csel.title;
    }
    if (!sel && typeof Sn.selectedTitle === 'function') {
      const t = safe(function () { return Sn.selectedTitle(g); }, null);
      if (typeof t === 'string') sel = t;
    } else if (!sel && g && g.cosmetics && typeof g.cosmetics === 'object' &&
               typeof g.cosmetics.title === 'string') {
      const it = items.find(function (x) { return x.id === g.cosmetics.title; });
      sel = (it && (!it.kind || it.kind === 'title')) ? g.cosmetics.title : '';
    }
    const seasonNum = (meta && meta.number != null && Sn.number == null && Sn.season == null)
      ? meta.number : seasonNumber(Sn, g);
    return {
      number: seasonNum,
      title: meta && meta.title ? String(meta.title) : '',
      items: items,
      unlocked: unlocked,
      track: track,
      value: value,
      goal: goal,
      pct: pct,
      selected: sel,
      hasTrack: hasTrack
    };
  }

  function seasonCardHTML() {
    const info = seasonInfo();
    if (!info) {
      return '<div class="ev-note">' + icon('star') +
        '<span>Косметические награды сезона появятся позже.</span></div>';
    }
    const g = game() || {};
    const selCos = (Sky.Cosmetics && typeof Sky.Cosmetics.selected === 'function')
      ? safe(function () { return Sky.Cosmetics.selected(g); }, null) : null;
    const list = info.items.length
      ? info.items.map(function (it) {
        const open = info.unlocked.has(it.id);
        const kind = it.kind || 'title';
        const active = selCos ? selCos[kind] === it.id : info.selected === it.id;
        const kindLabel = kind === 'badge' ? 'Метка' : (kind === 'frame' ? 'Рамка' : 'Титул');
        let side;
        if (active) {
          side = '<button type="button" class="btn btn-dark ev-season-btn" data-ev-action="season-select"' +
            ' data-id="' + esc(it.id) + '" data-kind="' + esc(kind) + '" data-focus-key="ev-season-' + esc(it.id) + '"' +
            ' aria-pressed="true" aria-label="' + esc('Снять: ' + it.title) + '">' +
            icon('check') + '<span>Снять</span></button>';
        } else if (open) {
          side = '<button type="button" class="btn btn-green ev-season-btn" data-ev-action="season-select"' +
            ' data-id="' + esc(it.id) + '" data-kind="' + esc(kind) + '" data-focus-key="ev-season-' + esc(it.id) + '"' +
            ' aria-pressed="false">' +
            icon('star') + '<span>' + kindLabel + '</span></button>';
        } else {
          side = '<span class="ev-state lock">' + icon('lock') + '<span>Закрыто</span></span>';
        }
        return '<div class="ev-season-item' + (open ? ' ready' : '') + (active ? ' got' : '') + '">' +
          '<span class="ev-season-ico">' + icon(it.icon || 'star') + '</span>' +
          '<div class="ev-season-main">' +
            '<div class="ev-season-name">' + esc(it.title) + '</div>' +
            (it.desc ? '<div class="ev-season-desc"><span>' + esc(it.desc) + '</span></div>' : '') +
          '</div>' +
          '<div class="ev-season-side">' + side + '</div>' +
          '</div>';
      }).join('')
      : '<div class="ev-note"><span>Косметические награды сезона появятся позже.</span></div>';
    let extraSelHTML = '';
    const Cos = Sky.Cosmetics;
    if (info.selected && !info.items.some(function (it) { return it.id === info.selected; }) &&
        Cos && typeof Cos.item === 'function') {
      const sit = safe(function () { return Cos.item(info.selected); }, null);
      if (sit && sit.kind === 'title') {
        const src = cosmeticSourceLabel(sit.source);
        extraSelHTML = '<div class="ev-season-item got" data-ev-season-extra="1">' +
          '<span class="ev-season-ico">' + icon('star') + '</span>' +
          '<div class="ev-season-main">' +
            '<div class="ev-season-name">' + esc(sit.title) + '</div>' +
            '<div class="ev-season-desc"><span>Выбранный титул' + (src ? ' · ' + esc(src) : '') + '</span></div>' +
          '</div>' +
          '<div class="ev-season-side">' +
            '<button type="button" class="btn btn-dark ev-season-btn" data-ev-action="season-select"' +
            ' data-id="' + esc(sit.id) + '" data-kind="title" data-focus-key="ev-season-' + esc(sit.id) + '"' +
            ' aria-pressed="true" aria-label="' + esc('Снять: ' + sit.title) + '">' +
            icon('check') + '<span>Снять</span></button>' +
          '</div></div>';
      }
    }
    const trackLine = info.hasTrack
      ? '<div class="ev-season-meta"><span>Активность: ' + fmt(info.value) +
          (info.goal > 0 ? ' / ' + fmt(info.goal) : '') + '</span>' +
          '<span>' + info.unlocked.size + ' / ' + info.items.length + ' открыто</span></div>' +
        '<div class="ev-bar"><i style="width:' + clamp(info.pct, 0, 100) + '%"></i></div>'
      : '<div class="ev-season-meta"><span>Открыто: ' + info.unlocked.size + ' / ' + info.items.length + '</span></div>';
    let activeItem = info.selected
      ? info.items.find(function (it) { return it.id === info.selected; }) : null;
    if (!activeItem && info.selected && Cos && typeof Cos.item === 'function') {
      activeItem = safe(function () { return Cos.item(info.selected); }, null);
    }
    return '<section class="ev-season" data-ev-sec="season">' +
      '<div class="ev-season-head">' + icon('star') + '<b>Сезон ' + esc(String(info.number)) + '</b>' +
        '<span>' + (info.title ? esc(info.title) : 'Бесплатная косметика') + '</span></div>' +
      '<div class="ev-note">' + icon('star') +
        '<span>Титул — только украшение, он не даёт преимуществ в бою.' +
        (activeItem ? ' Сейчас выбран: <b>' + esc(activeItem.title) + '</b>.' : '') + '</span></div>' +
      trackLine +
      '<div class="ev-season-list">' + extraSelHTML + list + '</div>' +
      '</section>';
  }

  function selectSeasonTitle(id, kindHint) {
    const info = seasonInfo();
    const g = game();
    if (!info || !g) { toast('Сезон пока недоступен', 'bad', '#i-star'); return; }
    const Sn = Sky.Season;
    const Cos = Sky.Cosmetics;
    let it = info.items.find(function (x) { return x.id === id; }) || null;
    if (!it && id && Cos && typeof Cos.item === 'function') {
      it = safe(function () { return Cos.item(id); }, null);
    }
    const kind = (it && it.kind) || kindHint || 'title';
    const kindLabel = kind === 'badge' ? 'Метка' : (kind === 'frame' ? 'Рамка' : 'Титул');
    const curSel = (Cos && typeof Cos.selected === 'function')
      ? safe(function () { return Cos.selected(g); }, { title: null, badge: null, frame: null })
      : { title: info.selected, badge: null, frame: null };
    const clear = !id || curSel[kind] === id;
    if (id && !clear) {
      let unlocked = info.unlocked.has(id);
      if (Cos && typeof Cos.unlocked === 'function') {
        const all = safe(function () { return Cos.unlocked(g); }, null);
        if (Array.isArray(all)) unlocked = all.indexOf(id) >= 0;
      }
      if (!unlocked) {
        toast('Этот предмет ещё не открыт', 'bad', '#i-lock');
        return;
      }
    }
    if (Cos && typeof Cos.select === 'function') {
      const r = safe(function () { return Sky.Cosmetics.select(g, kind, clear ? null : id); }, null);
      if (!r || r.ok === false) {
        const err = r && r.error;
        toast(err === 'locked' ? 'Этот предмет ещё не открыт'
          : (err === 'unknown' || err === 'bad_id' ? 'Такого предмета нет' : 'Не удалось выбрать предмет'),
          'bad', '#i-star');
        return;
      }
      try {
        if (Sky.Track && typeof Sky.Track.event === 'function') {
          Sky.Track.event('cosmetic_select', { kind: kind, id: clear ? '' : String(id || '').slice(0, 40), active: clear ? 0 : 1 });
        }
      } catch (e) { /* ignore */ }
      toast(clear ? (kindLabel + ' снят') : (kindLabel + ' выбран: ' + (it ? it.title : id)), 'good', '#i-star');
    } else if (kind === 'title' && Sn && typeof Sn.setTitle === 'function') {
      const r = safe(function () { return Sn.setTitle(g, clear ? null : id); }, null);
      if (!r || r.ok === false) {
        const err = r && r.error;
        toast(err === 'locked' ? 'Этот титул ещё не открыт'
          : (err === 'unknown' || err === 'bad_id' ? 'Такого титула нет' : 'Не удалось выбрать титул'),
          'bad', '#i-star');
        return;
      }
      toast(clear ? 'Титул снят' : ('Титул выбран: ' + (it ? it.title : id)), 'good', '#i-star');
    } else {
      if (!g.cosmetics || typeof g.cosmetics !== 'object' || Array.isArray(g.cosmetics)) {
        g.cosmetics = {};
      }
      if (clear) {
        if (g.cosmetics[kind]) {
          delete g.cosmetics[kind];
          toast(kindLabel + ' снят', 'good', '#i-star');
        }
      } else {
        g.cosmetics[kind] = id;
        toast(kindLabel + ' выбран: ' + (it ? it.title : id), 'good', '#i-star');
      }
    }
    sfx('click');
    try { if (Sky.State && typeof Sky.State.changed === 'function') Sky.State.changed(); } catch (e) { /* ignore */ }
    afterAction();
  }

  function contentHTML() {
    const state = st();
    if (activeTab === 'season') return seasonCardHTML();
    if (activeTab === 'activities') return snowballInboxHTML() + activitiesHTML(state);
    if (activeTab === 'track') return snowballInboxHTML() + trackHTML(state);
    if (activeTab === 'snow') return snowballInboxHTML() + snowHTML(state);
    if (activeTab === 'yearbook') return snowballInboxHTML() + yearbookHTML(state);
    return snowballInboxHTML() + doorsHTML(state);
  }

  function renderHTML() {
    const state = st();
    return headerHTML(state) + overviewHTML(state) + tabsHTML(state) +
      '<div class="ev-panel" role="tabpanel" id="ev-panel" aria-labelledby="ev-tab-' +
      activeTab + '" tabindex="0">' + contentHTML() + '</div>';
  }

  function refreshBody(resetScroll) {
    if (!modalEl || !modalEl.isConnected || !bodyEl) return;
    const prev = resetScroll ? 0 : (bodyEl.scrollTop || 0);
    let focusKey = null;
    try {
      const ae = document.activeElement;
      if (ae && modalEl.contains && modalEl.contains(ae) && ae.getAttribute) {
        focusKey = ae.getAttribute('data-focus-key');
      }
    } catch (e) { focusKey = null; }
    bodyEl.innerHTML = renderHTML();
    bodyEl.scrollTop = prev;
    if (focusKey) {
      try {
        const target = bodyEl.querySelector('[data-focus-key="' + focusKey + '"]');
        if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
      } catch (e) { /* ignore */ }
    }
  }

  function scheduleRefresh() {
    if (refreshQueued) return;
    if (!modalEl || !modalEl.isConnected) return;
    refreshQueued = true;
    const run = function () {
      refreshQueued = false;
      if (modalEl && modalEl.isConnected && bodyEl) refreshBody(false);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 30);
  }

  function bindBus() {
    if (busBound || !Sky.Bus || typeof Sky.Bus.on !== 'function') return;
    busBound = true;
    const onChange = function () {
      if (modalEl && modalEl.isConnected) scheduleRefresh();
    };
    ['game:changed', 'event:changed', 'economy:claim', 'economy:sync', 'snowball:changed'].forEach(function (name) {
      try { Sky.Bus.on(name, onChange); } catch (e) { /* ignore */ }
    });
    try {
      Sky.Bus.on('scene:changed', function () {
        if (modalEl && modalEl.isConnected && UI.closeModal) UI.closeModal();
      });
    } catch (e) { /* ignore */ }
    try {
      Sky.Bus.on('game:reset', function () {
        if (modalEl && modalEl.isConnected && UI.closeModal) UI.closeModal();
      });
    } catch (e) { /* ignore */ }
  }

  /* ================================================================
     Действия
     ================================================================ */

  function errText(r, dflt) {
    const code = String((r && (r.reason || r.code || r.error)) || '');
    if (code === 'door_future') return 'Эта дверь откроется позже';
    if (code === 'event_upcoming') return 'Событие ещё не началось';
    if (code === 'event_ended') return 'Событие завершено';
    if (code === 'event_disabled') return 'Событие сейчас недоступно';
    if (code === 'boss_upcoming') return 'Остров Метели откроется 18 декабря';
    if (code === 'boss_closed') return 'Остров Метели уже закрыт';
    if (code === 'boss_stars') return 'Нужно первое прохождение на 3★';
    if (code === 'drift_total') return 'Нужно расчистить больше сугробов';
    if (code === 'not_eligible' || code === 'points' || code === 'condition' || code === 'snowflakes') {
      return 'Условие ещё не выполнено';
    }
    if (code === 'offline') return 'Нет связи — попробуй ещё раз';
    if (r && typeof r.error === 'string' && /[А-Яа-яЁё]/.test(r.error)) return r.error;
    return dflt || 'Не получилось';
  }

  function afterAction() {
    if (UI.refresh) { try { UI.refresh(); } catch (e) { /* ignore */ } }
    if (UI._progressRefresh) { try { UI._progressRefresh(); } catch (e) { /* ignore */ } }
    refreshBody(false);
  }

  function claimDoor(n) {
    const list = safe(function () { return Ev().doors(); }, []) || [];
    const d = list.find(function (x) { return x.n === n; });
    if (d && d.claimed) { toast('Дверь уже открыта', 'good', '#i-check'); return; }
    if (d && d.status === 'future') { toast('Эта дверь откроется позже', 'bad', '#i-lock'); sfx('click'); return; }
    if (d && d.status === 'ended') { toast('Событие завершено', 'bad', '#i-lock'); return; }
    sfx('click');
    let p;
    try { p = Ev().claimDoor(n); } catch (e) { p = Promise.resolve({ ok: false, error: 'error' }); }
    Promise.resolve(p).then(function (r) {
      if (!r || !r.ok) {
        toast(errText(r, 'Не получилось открыть дверь'), 'bad', '#i-x');
        afterAction();
        return;
      }
      sfx('gem');
      const rw = r.reward || {};
      let msg = r.already ? 'Дверь уже была открыта' : 'Дверь ' + n + ' открыта: +' + (rw.gems || 0) + ' алмазов';
      if (!r.already && rw.xp) msg += ' · +' + rw.xp + ' опыта';
      toast(msg, 'gem', '#i-gift');
      afterAction();
    }, function () { toast('Не получилось открыть дверь', 'bad', '#i-x'); afterAction(); });
  }

  function claimTier(tier) {
    sfx('click');
    let p;
    try { p = Ev().claimTier(tier); } catch (e) { p = Promise.resolve({ ok: false, error: 'error' }); }
    Promise.resolve(p).then(function (r) {
      if (!r || !r.ok) { toast(errText(r, 'Не удалось забрать награду'), 'bad', '#i-x'); afterAction(); return; }
      sfx('gem');
      toast(r.already ? 'Награда уже получена' : 'Тир ' + tier + ' получен: +' + ((r.reward && r.reward.gems) || 0) + ' алмазов', 'gem', '#i-gift');
      afterAction();
    }, function () { toast('Не удалось забрать награду', 'bad', '#i-x'); afterAction(); });
  }

  function claimSnow(id, all) {
    sfx('click');
    let p;
    try { p = Ev().claimSnow(all ? 'all' : id); } catch (e) { p = Promise.resolve({ ok: false, error: 'error' }); }
    Promise.resolve(p).then(function (r) {
      if (!r || !r.ok) { toast(errText(r, 'Снежинка пока недоступна'), 'bad', '#i-lock'); afterAction(); return; }
      sfx('gem');
      toast(r.already ? 'Снежинка уже получена'
        : (all ? 'Собраны все снежинки архипелага!' : 'Снежинка получена: +1 алмаз'), 'gem', '#i-compass');
      afterAction();
    }, function () { toast('Снежинка пока недоступна', 'bad', '#i-lock'); afterAction(); });
  }

  function claimYearbook() {
    sfx('click');
    let p;
    try { p = Ev().claimYearbook(); } catch (e) { p = Promise.resolve({ ok: false, error: 'error' }); }
    Promise.resolve(p).then(function (r) {
      if (!r || !r.ok) { toast(errText(r, 'Награда пока недоступна'), 'bad', '#i-x'); afterAction(); return; }
      sfx('gem');
      const rw = r.reward || {};
      const gems = Math.max(0, Number(rw.gems) || 5);
      toast(r.already ? 'Награда уже получена' : ('Летопись 2026: +' + gems + ' алмазов и метка «Летописец 2026»'), 'gem', '#i-gift');
      afterAction();
    }, function () { toast('Награда пока недоступна', 'bad', '#i-x'); afterAction(); });
  }

  function startBossAction() {
    sfx('click');
    let r;
    try {
      const ev = Ev();
      r = (ev && typeof ev.startBoss === 'function') ? ev.startBoss() : { ok: false, error: 'unavailable' };
    } catch (e) { r = { ok: false, error: 'error' }; }
    if (!r || !r.ok) {
      if (r && r.error === 'army') {
        toast('Сначала обучи войска', 'bad', '#i-shield');
      } else if (r && r.error === 'boss_upcoming') {
        toast('Остров Метели откроется 18 декабря', 'bad', '#i-clock');
      } else if (r && r.error === 'boss_closed') {
        toast('Остров Метели уже закрыт', 'bad', '#i-lock');
      } else if (r && r.error === 'event_disabled') {
        toast('Событие сейчас недоступно', 'bad', '#i-lock');
      } else {
        toast(errText(r, 'Остров Метели сейчас недоступен'), 'bad', '#i-lock');
      }
      afterAction();
      return false;
    }
    return true;
  }

  function claimBossRewardAction() {
    sfx('click');
    let p;
    try {
      const ev = Ev();
      p = (ev && typeof ev.claimBossReward === 'function') ? ev.claimBossReward() : Promise.resolve({ ok: false, error: 'unavailable' });
    } catch (e) { p = Promise.resolve({ ok: false, error: 'error' }); }
    Promise.resolve(p).then(function (r) {
      if (!r || !r.ok) { toast(errText(r, 'Награда пока недоступна'), 'bad', '#i-x'); afterAction(); return; }
      sfx('gem');
      const rw = r.reward || {};
      const gems = Math.max(0, Number(rw.gems) || 5);
      toast(r.already ? 'Награда уже получена'
        : ('Остров Метели: +' + gems + ' алмазов, опыт и метка «Покоритель Метели»'), 'gem', '#i-gem');
      afterAction();
    }, function () { toast('Награда пока недоступна', 'bad', '#i-x'); afterAction(); });
  }

  function goDriftAction() {
    sfx('click');
    if (UI.closeModal) { try { UI.closeModal(); } catch (e) { /* ignore */ } }
    if (Sky.Scenes && typeof Sky.Scenes.go === 'function') {
      try { Sky.Scenes.go('village'); } catch (e) { /* ignore */ }
    }
    setTimeout(function () {
      toast('Сугробы ждут в деревне — нажми на сугроб', 'good', '#i-compass');
    }, 120);
  }

  function goBossMapAction() {
    sfx('click');
    if (UI.closeModal) { try { UI.closeModal(); } catch (e) { /* ignore */ } }
    if (Sky.Scenes && typeof Sky.Scenes.go === 'function') {
      try { Sky.Scenes.go('campaign'); } catch (e) { /* ignore */ }
    }
  }

  function openBossModal() {
    if (!UI.modal) return false;
    const ev = Ev();
    if (!ev || typeof ev.boss !== 'function') return false;
    const state = st();
    if (!state.enabled || state.phase === 'disabled') {
      toast('Событие сейчас недоступно', 'bad', '#i-lock');
      return false;
    }
    const bs = ev.boss();
    const body = '<div class="ev-boss-modal">' +
      '<div class="ev-act ev-act-boss' + (bs.ready ? ' ready' : '') + (bs.available ? ' open' : '') + '">' +
        '<div class="ev-act-head"><span class="ev-act-ico">' + icon('swords') + '</span>' +
          '<div class="ev-act-ttl"><b>Остров Метели</b>' +
            '<span>Временный босс Похода · 18.12.2026 — 14.01.2027</span></div></div>' +
        bossCardBodyHTML(bs) +
        '<div class="ev-act-note">' + esc(bossStatusText(bs, state)) + '</div>' +
      '</div>' +
      '<div class="ev-tip">' + icon('shield') +
        '<span>Сложность подбирается по твоей Цитадели. Звёзды босса хранятся отдельно и не меняют 50 уровней Похода, 150 звёзд и испытание Цитадели.</span></div>' +
      '</div>';
    const actions = [{ label: 'Закрыть', kind: 'dark' }];
    if (bs.ready) {
      actions.push({
        label: 'Забрать награду', kind: 'green', icon: '#i-gem',
        onClick: claimBossRewardAction
      });
    }
    if (bs.available) {
      const army = safe(function () {
        return !!(Sky.Pve && typeof Sky.Pve.armyReady === 'function' && Sky.Pve.armyReady());
      }, false);
      if (army) {
        actions.push({
          label: 'В бой!', kind: 'primary', icon: '#i-swords',
          onClick: function () { startBossAction(); }
        });
      } else {
        actions.push({
          label: 'В Тренировочный двор', kind: 'primary', icon: '#i-people',
          onClick: function () {
            if (Sky.Scenes && typeof Sky.Scenes.go === 'function') {
              try { Sky.Scenes.go('village'); } catch (e) { /* ignore */ }
            }
            setTimeout(function () {
              try {
                if (Sky.Village && typeof Sky.Village.openArmy === 'function') {
                  Sky.Village.openArmy({ title: 'Тренировочный двор', dark: false });
                }
              } catch (e) { /* ignore */ }
            }, 70);
          }
        });
      }
    }
    const panel = UI.modal({
      title: 'Остров Метели',
      icon: '#i-swords',
      bodyHTML: body,
      actions: actions,
      dismissible: true
    });
    try { if (panel) panel.classList.add('event-modal'); } catch (e) { /* ignore */ }
    return !!panel;
  }

  function openSnowball(id) {
    const SB = Sky.Snowball;
    if (!SB || typeof SB.open !== 'function') {
      toast('Снежки сейчас недоступны', 'bad', '#i-lock');
      return;
    }
    sfx('click');
    let p;
    try { p = SB.open(id); } catch (e) { p = Promise.resolve({ ok: false, error: 'error' }); }
    Promise.resolve(p).then(function (r) {
      if (!r || !r.ok) {
        toast((SB.errorText && SB.errorText(r && r.error)) || 'Не удалось открыть снежок', 'bad', '#i-x');
        afterAction();
        return;
      }
      if (r.gemReward && r.gemReward.gems > 0) {
        sfx('gem');
        toast('Снежок открыт! +' + r.gemReward.gems + ' алмаз за первый снежок дня', 'gem', '#i-gift');
      } else if (r.gemDisabled) {
        toast('Снежок открыт! Награда события сейчас недоступна', 'good', '#i-gift');
      } else {
        toast(r.already ? 'Снежок уже открыт' : 'Снежок открыт!', 'good', '#i-gift');
      }
      afterAction();
      try {
        if (SB.inbox) Promise.resolve(SB.inbox({ force: true })).then(function () { afterAction(); }, function () {});
      } catch (e) { /* ignore */ }
    }, function () {
      toast('Не удалось открыть снежок', 'bad', '#i-x');
      afterAction();
    });
  }

  function claimSnowballGem() {
    const SB = Sky.Snowball;
    if (!SB || typeof SB.claimGem !== 'function') {
      toast('Награда пока недоступна', 'bad', '#i-x');
      return;
    }
    sfx('click');
    let p;
    try { p = SB.claimGem(); } catch (e) { p = Promise.resolve({ ok: false, error: 'error' }); }
    Promise.resolve(p).then(function (r) {
      if (!r || !r.ok) {
        toast((SB.errorText && SB.errorText(r && r.error)) || 'Награда пока недоступна', 'bad', '#i-x');
      } else {
        sfx('gem');
        const gems = r.already ? 0 : Math.max(0, Number(r.reward && r.reward.gems) || 1);
        toast(r.already ? 'Алмаз за снежок уже получен' : ('+' + gems + ' алмаз за снежок!'), 'gem', '#i-gem');
      }
      afterAction();
    }, function () {
      toast('Нет связи — попробуй ещё раз', 'bad', '#i-x');
      afterAction();
    });
  }

  function finishShare(method) {
    const ok = safe(function () { return Ev().markShared(); }, false);
    track('event_yearbook_share', {
      method: method || 'copy',
      platform: (Sky.Platform && Sky.Platform.id) ? String(Sky.Platform.id).slice(0, 12) : 'web'
    });
    if (ok) toast('Летопись скопирована — снежинка «Летопись острова» станет доступна', 'good', '#i-check');
    else toast('Текст летописи готов к копированию', 'good', '#i-quest');
    afterAction();
  }

  function copyTextFallback(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      if (ta.select) ta.select();
      const ok = document.execCommand ? !!document.execCommand('copy') : false;
      if (ta.parentNode) ta.parentNode.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }
  function copyText(text) {
    if (!text) return Promise.resolve(false);
    try {
      if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        return navigator.clipboard.writeText(text).then(function () { return true; }, function () {
          return copyTextFallback(text);
        });
      }
    } catch (e) { /* fallback */ }
    return Promise.resolve(copyTextFallback(text));
  }

  function shareYearbook() {
    sfx('click');
    const text = safe(function () { return Ev().yearbookText(); }, '');
    const isVk = false;
    let p = copyText(text);
    Promise.resolve(p).then(function (ok) {
      if (ok) { finishShare(isVk ? 'vk' : 'copy'); return; }
      const node = bodyEl && bodyEl.querySelector ? bodyEl.querySelector('[data-ev-share-text]') : null;
      try {
        if (node && window.getSelection && document.createRange) {
          const range = document.createRange();
          range.selectNodeContents(node);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
        }
      } catch (e) { /* ignore */ }
      track('event_yearbook_share', { method: 'manual', platform: (Sky.Platform && Sky.Platform.id) || 'web' });
      toast('Текст выделен — скопируй его вручную', 'good', '#i-quest');
    });
  }

  function onBodyClick(ev) {
    const target = ev.target && ev.target.closest
      ? ev.target.closest('[data-ev-tab],[data-ev-action]') : null;
    if (!target) return;
    ev.preventDefault();
    ev.stopPropagation();
    const tab = target.getAttribute('data-ev-tab');
    if (tab != null) {
      const next = normalizeTab(tab);
      if (next === activeTab) return;
      sfx('click');
      activeTab = next;
      if (next === 'track') track('event_track_view', { phase: st().phase });
      if (next === 'yearbook') track('event_yearbook_open', { phase: st().phase });
      refreshBody(true);
      return;
    }
    const action = target.getAttribute('data-ev-action');
    if (!action) return;
    if (target.getAttribute('aria-disabled') === 'true') return;
    if (action === 'door') { claimDoor(Number(target.getAttribute('data-n'))); return; }
    if (action === 'tier') { claimTier(Number(target.getAttribute('data-tier'))); return; }
    if (action === 'snow') { claimSnow(target.getAttribute('data-id') || '', false); return; }
    if (action === 'snow-all') { claimSnow('', true); return; }
    if (action === 'yearbook') { claimYearbook(); return; }
    if (action === 'yearbook-share') { shareYearbook(); return; }
    if (action === 'share-done') { finishShare('manual'); return; }
    if (action === 'season-select') {
      selectSeasonTitle(target.getAttribute('data-id') || '', target.getAttribute('data-kind') || '');
      return;
    }
    if (action === 'drift-go') { goDriftAction(); return; }
    if (action === 'boss-start') { startBossAction(); return; }
    if (action === 'boss-claim') { claimBossRewardAction(); return; }
    if (action === 'boss-map') { goBossMapAction(); return; }
    if (action === 'snowball-open') { openSnowball(target.getAttribute('data-id') || ''); return; }
    if (action === 'snowball-claim') { claimSnowballGem(); return; }
  }

  const TAB_ORDER = ['doors', 'activities', 'track', 'snow', 'yearbook', 'season'];

  function switchTab(next, focus) {
    next = normalizeTab(next);
    if (next === activeTab) return;
    sfx('click');
    activeTab = next;
    if (next === 'track') track('event_track_view', { phase: st().phase });
    if (next === 'yearbook') track('event_yearbook_open', { phase: st().phase });
    refreshBody(true);
    if (focus && bodyEl) {
      try {
        const target = bodyEl.querySelector('[data-ev-tab="' + next + '"]');
        if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
      } catch (e) { /* ignore */ }
    }
  }

  function onBodyKeydown(ev) {
    if (!ev || !bodyEl) return;
    const t = ev.target && ev.target.closest
      ? ev.target.closest('[data-ev-tab]') : null;
    if (!t) return;
    const key = ev.key;
    if (key !== 'ArrowRight' && key !== 'ArrowLeft' && key !== 'Home' && key !== 'End') return;
    ev.preventDefault();
    ev.stopPropagation();
    const cur = normalizeTab(t.getAttribute('data-ev-tab') || activeTab);
    let idx = TAB_ORDER.indexOf(cur);
    if (idx < 0) idx = 0;
    if (key === 'ArrowRight') idx = (idx + 1) % TAB_ORDER.length;
    else if (key === 'ArrowLeft') idx = (idx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    else if (key === 'Home') idx = 0;
    else if (key === 'End') idx = TAB_ORDER.length - 1;
    switchTab(TAB_ORDER[idx], true);
  }

  function openEvent(view, opts) {
    if (!UI.modal) return false;
    const ev = Ev();
    if (!ev) return false;
    const state = st();
    let next = normalizeTab(view);
    const disabled = !state.enabled || state.phase === 'disabled';
    if (disabled) {
      /* Косметика сезона доступна и при выключенном событии (ёлочка ведёт на «Сезон»). */
      if (next === 'season' || (opts && opts.from === 'hud-tree')) next = 'season';
      else { toast('Событие сейчас недоступно', 'bad', '#i-lock'); return false; }
    } else {
      if (ev.ensureBaseline) { try { ev.ensureBaseline(); } catch (e) { /* ignore */ } }
      if (ev.syncDrifts) { try { ev.syncDrifts(); } catch (e) { /* ignore */ } }
    }
    const wasOpen = !!(modalEl && modalEl.isConnected && bodyEl);
    if (wasOpen) {
      activeTab = next;
      refreshBody(true);
      return true;
    }
    activeTab = next;
    const source = opts && opts.from ? String(opts.from).slice(0, 16) : '';
    track('event_open', { phase: state.phase, tab: activeTab, source: source });
    if (activeTab === 'track') track('event_track_view', { phase: state.phase });
    if (activeTab === 'yearbook') track('event_yearbook_open', { phase: state.phase });
    sfx('open');
    const panel = UI.modal({
      title: 'Зимний сезон',
      icon: '#i-tree',
      bodyHTML: renderHTML(),
      actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }],
      dismissible: true
    });
    if (!panel) return false;
    modalEl = panel;
    try { panel.classList.add('event-modal'); } catch (e) { /* ignore */ }
    bodyEl = panel.querySelector('.modal-body');
    if (bodyEl) {
      bodyEl.addEventListener('click', onBodyClick);
      bodyEl.addEventListener('keydown', onBodyKeydown);
    }
    bindBus();
    syncBodyClass();
    try {
      if (Sky.Snowball && typeof Sky.Snowball.refresh === 'function') {
        Promise.resolve(Sky.Snowball.refresh({ force: true })).then(function () { scheduleRefresh(); },
          function () { /* офлайн — тихо */ });
      }
    } catch (e) { /* снежки необязательны */ }
    return true;
  }

  /* ================================================================
     Приветствие события (через общую очередь уведомлений)
     ================================================================ */

  function introSeen() {
    const g = game();
    if (g && g.eventNy26 && g.eventNy26.intro === true) return true;
    const EvMod = Ev();
    const key = (EvMod && EvMod.LS_INTRO) || 'skyname_event_ny26_intro_v1';
    try {
      return !!(window.localStorage && window.localStorage.getItem(key) === '1');
    } catch (e) { return false; }
  }

  function markIntroSeen() {
    const EvMod = Ev();
    const key = (EvMod && EvMod.LS_INTRO) || 'skyname_event_ny26_intro_v1';
    try { window.localStorage.setItem(key, '1'); } catch (e) { /* ignore */ }
    const g = game();
    if (g) {
      try {
        if (EvMod && EvMod.ensureBaseline) EvMod.ensureBaseline(g);
        if (g.eventNy26 && typeof g.eventNy26 === 'object') {
          g.eventNy26.intro = true;
          if (Sky.State && typeof Sky.State.scheduleSave === 'function') Sky.State.scheduleSave();
        }
      } catch (e) { /* ignore */ }
    }
  }

  function introReady() {
    const EvMod = Ev();
    if (!EvMod) return false;
    const state = st();
    if (!state.enabled || (state.phase !== 'active' && state.phase !== 'catchup')) return false;
    const g = game();
    if (!g || (Number(g.tutorial) || 0) < 6) return false;
    if (!Sky.Scenes || Sky.Scenes.currentName !== 'village') return false;
    if (introSeen()) return false;
    if (!UI.modal) return false;
    return true;
  }

  function showIntro() {
    if (!introReady()) return false;
    markIntroSeen();
    return UI.modal({
      title: 'Зимний караван',
      icon: '#i-gift',
      bodyHTML: '<div class="ev-intro">' +
        '<div class="ev-intro-lead">' + icon('gift') + '<b>Снежные маяки уже ждут на острове!</b></div>' +
        '<p>С 18 декабря по 14 января идёт бесплатное событие: 25 «Снежных дверей», трек «Снежные маяки», ' +
        'коллекция «Снежинки архипелага» и «Небесная летопись 2026».</p>' +
        '<p>Пропущенные двери можно открыть в любой день до 18 января — без штрафов. ' +
        'Все награды фиксированные, без покупок и случайности.</p>' +
        '</div>',
      actions: [
        { label: 'Позже', kind: 'dark', icon: '#i-clock' },
        {
          label: 'Открыть событие', kind: 'primary', icon: '#i-gift',
          onClick: function () { try { openEvent('doors', { from: 'intro' }); } catch (e) { /* ignore */ } }
        }
      ],
      dismissible: true
    });
  }

  function maybeShowIntro() {
    if (!introReady()) return false;
    const node = typeof document !== 'undefined' ? document.getElementById('modal-root') : null;
    if (node && node.children && node.children.length > 0) {
      // Есть открытая модалка: не встаём поверх, попробуем позже (очередь
      // уведомлений тоже умеет ждать, но не хотим копить дубли).
      return false;
    }
    if (!UI.enqueueNotice) return false;
    return UI.enqueueNotice({
      id: 'event-ny26-intro',
      when: introReady,
      show: showIntro,
      priority: 0
    });
  }

  /* ================================================================
     Body-классы для будущего canvas-визуала и фоновая проверка intro
     ================================================================ */

  function syncBodyClass() {
    try {
      if (typeof document === 'undefined' || !document.body) return;
      const state = st();
      const active = !!(state.enabled && (state.phase === 'active' || state.phase === 'catchup'));
      document.body.classList.toggle('sky-event-active', active);
      document.body.classList.toggle('sky-event-catchup', !!(state.enabled && state.phase === 'catchup'));
    } catch (e) { /* ignore */ }
  }

  let introTimer = null;
  function stopIntroTimer() {
    if (!introTimer) return;
    try { if (typeof clearInterval === 'function') clearInterval(introTimer); } catch (e) { /* ignore */ }
    introTimer = null;
  }
  function bindIntro() {
    if (introTimer || typeof setInterval !== 'function') return;
    introTimer = setInterval(function () {
      syncBodyClass();
      let queued = false;
      try { queued = maybeShowIntro(); } catch (e) { queued = false; }
      let state = null;
      try { state = st(); } catch (e) { state = null; }
      if (queued || introSeen() || !state || !state.enabled ||
          state.phase === 'disabled' || state.phase === 'ended') {
        stopIntroTimer();
      }
    }, 2500);
    try { if (introTimer && typeof introTimer.unref === 'function') introTimer.unref(); } catch (e) { /* ignore */ }
  }

  if (Sky.Bus && typeof Sky.Bus.on === 'function') {
    try {
      Sky.Bus.on('event:changed', syncBodyClass);
      Sky.Bus.on('game:reset', syncBodyClass);
      Sky.Bus.on('scene:changed', function () { setTimeout(function () { try { maybeShowIntro(); } catch (e) { /* ignore */ } }, 1200); });
      Sky.Bus.on('tutorial:step', function (step) {
        if ((Number(step) || 0) >= 6) setTimeout(function () { try { maybeShowIntro(); } catch (e) { /* ignore */ } }, 900);
      });
      Sky.Bus.on('economy:claim', function () { setTimeout(function () { try { maybeShowIntro(); } catch (e) { /* ignore */ } }, 600); });
    } catch (e) { /* ignore */ }
  }
  if (typeof document !== 'undefined') {
    try {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { syncBodyClass(); bindIntro(); });
      } else {
        setTimeout(function () { syncBodyClass(); bindIntro(); }, 0);
      }
    } catch (e) { /* ignore */ }
  }

  UI.openEvent = openEvent;
  UI.openBossModal = openBossModal;
  UI._eventIsOpen = function () { return !!(modalEl && modalEl.isConnected); };
  UI._eventRefresh = function () { refreshBody(false); };
  UI._eventShareHooks = { copyText: copyText, finishShare: finishShare };
  Sky.EventsUI = {
    open: openEvent,
    maybeShowIntro: maybeShowIntro,
    introReady: introReady,
    showIntro: showIntro,
    syncBodyClass: syncBodyClass,
    normalizeTab: normalizeTab,
    openBossModal: openBossModal
  };
})();
