/* SkyNew — ПвП-обвязка: лиги, разведка базы, «Следующая», щит и журнал боёв */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  /* ================================================================
     Лиги: только кубки, никаких новых валют.
     ================================================================ */
  const LEAGUES = [
    { id: 'meadows', name: 'Лига Бриза', min: 0, color: '#7bd389' },
    { id: 'cliffs', name: 'Лига Ветров', min: 400, color: '#8fc7e8' },
    { id: 'storms', name: 'Лига Гроз', min: 1000, color: '#a78bfa' },
    { id: 'sky', name: 'Небесная лига', min: 1800, color: '#ffd257' },
    { id: 'legend', name: 'Легенды небес', min: 3000, color: '#ff9a88' }
  ];

  /* Кубки ПвП: единая формула для разведки, боя, результата и журнала.
     2–3★: +N, 1★: +N/2 (вниз), поражение: −8, итог не ниже 0. */
  const TROPHY_LOSS = 8;

  function cupsWord(n) {
    const v = Math.abs(Math.round(Number(n) || 0));
    if (v % 10 === 1 && v % 100 !== 11) return 'кубок';
    if (v % 10 >= 2 && v % 10 <= 4 && (v % 100 < 10 || v % 100 >= 20)) return 'кубка';
    return 'кубков';
  }

  function normalizeOffer(n) {
    const v = Math.round(Number(n));
    if (!isFinite(v) || v <= 0) return 20;
    return Math.min(200, v);
  }

  function trophyDelta(stars, offer) {
    const n = normalizeOffer(offer);
    const s = clamp(Math.floor(Number(stars) || 0), 0, 3);
    if (s >= 2) return n;
    if (s === 1) return Math.max(1, Math.floor(n / 2));
    return -TROPHY_LOSS;
  }

  function leagueNextLine(prog) {
    if (!prog) return '';
    if (prog.max) return 'Высшая лига — выше только звёзды';
    return 'До лиги «' + prog.next.name + '» — ещё ' + fmt(prog.left) + ' ' + cupsWord(prog.left);
  }

  function trophyNum(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.round(n));
  }

  function leagueIndex(trophies) {
    const t = trophyNum(trophies);
    let idx = 0;
    for (let i = 0; i < LEAGUES.length; i++) {
      if (t >= LEAGUES[i].min) idx = i;
    }
    return idx;
  }

  function leagueAt(trophies) {
    return LEAGUES[leagueIndex(trophies)];
  }

  function leagueNext(trophies) {
    const i = leagueIndex(trophies);
    return i + 1 < LEAGUES.length ? LEAGUES[i + 1] : null;
  }

  function leagueProgress(trophies) {
    const t = trophyNum(trophies);
    const i = leagueIndex(t);
    const cur = LEAGUES[i];
    const nxt = i + 1 < LEAGUES.length ? LEAGUES[i + 1] : null;
    if (!nxt) {
      return {
        index: i, league: cur, next: null, trophies: t,
        min: cur.min, nextAt: null, into: t - cur.min, need: 0, left: 0,
        pct: 100, max: true
      };
    }
    const span = Math.max(1, nxt.min - cur.min);
    const into = Math.max(0, Math.min(span, t - cur.min));
    return {
      index: i, league: cur, next: nxt, trophies: t,
      min: cur.min, nextAt: nxt.min, into: into, need: span,
      left: Math.max(0, nxt.min - t),
      pct: Math.max(0, Math.min(100, Math.round(into / span * 100))),
      max: false
    };
  }

  Sky.Leagues = {
    list: LEAGUES,
    count: LEAGUES.length,
    index: leagueIndex,
    current: leagueAt,
    next: leagueNext,
    progress: leagueProgress,
    name: function (trophies) { return leagueAt(trophies).name; }
  };

  /* ================================================================
     Утилиты
     ================================================================ */
  function icon(id) { return UI._icon ? UI._icon(id) : ''; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function fmt(n) {
    if (Sky.State && Sky.State.formatNumber) return Sky.State.formatNumber(n || 0);
    return String(Math.round(n || 0));
  }
  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name || 'click'); } catch (e) { /* без звука */ }
  }
  function toast(text, kind, ic) {
    if (UI.toast) UI.toast(text, kind, ic);
  }
  function game() { return Sky.State && Sky.State.game; }
  function maxTH() { return (Sky.Config && Sky.Config.MAX_TH) || 10; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function offerOf(entry) {
    if (!entry) return 20;
    if (entry.trophyOffer != null) return normalizeOffer(entry.trophyOffer);
    if (entry.match && entry.match.trophyOffer != null) return normalizeOffer(entry.match.trophyOffer);
    if (entry.enemy && entry.enemy.trophyOffer != null) return normalizeOffer(entry.enemy.trophyOffer);
    return 20;
  }

  function playerTH() {
    try {
      if (Sky.State && Sky.State.thLevel) return clamp(Sky.State.thLevel(), 1, maxTH());
    } catch (e) { /* ниже */ }
    return 1;
  }
  function playerTrophies() {
    const g = game();
    return Math.max(0, Math.round((g && g.trophies) || 0));
  }

  // «3ч 05м» / «12м» — компактный таймер.
  function formatLeft(ms) {
    const sec = Math.max(0, Math.ceil((ms || 0) / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return h + 'ч ' + (m > 0 ? m + 'м' : '');
    if (m > 0) return m + 'м ' + s + 'с';
    return s + 'с';
  }

  function shieldLeft() {
    return (Sky.State && Sky.State.shieldLeft) ? Sky.State.shieldLeft() : 0;
  }

  /* ================================================================
     Подбор базы: один и тот же генератор, что и в бою.
     ================================================================ */
  function candidate(opts) {
    opts = opts || {};
    const th = clamp(Math.round(opts.th != null ? opts.th : playerTH()), 1, maxTH());
    const trophies = Math.max(0, Math.round(opts.trophies != null ? opts.trophies : playerTrophies()));
    const seed = opts.seed != null
      ? (opts.seed >>> 0)
      : ((Math.random() * 0x7fffffff) >>> 0);

    let match;
    if (Sky.Match && typeof Sky.Match.pick === 'function') {
      match = Sky.Match.pick({ th: th, trophies: trophies, seed: seed });
    } else {
      match = {
        pvp: true, th: th, seed: seed, trophies: trophies, band: 0,
        lootScale: 1, difficulty: 1, trophyOffer: 20
      };
    }

    let enemy = null;
    try {
      if (Sky.EnemyBase && typeof Sky.EnemyBase.generate === 'function') {
        enemy = Sky.EnemyBase.generate(match.th, match.seed);
      }
    } catch (e) { /* запасная база ниже */ }
    if (!enemy) {
      enemy = {
        th: match.th, seed: match.seed, size: (Sky.Config && Sky.Config.GRID) || 44,
        buildings: [], walls: [], traps: [],
        loot: { gold: 0, elixir: 0, dark: 0 }, trophyOffer: 20
      };
    }
    // Тот же хук, что в бою: иначе лут в разведке отличался бы от реального.
    if (Sky.Match && typeof Sky.Match.apply === 'function') {
      try { Sky.Match.apply(enemy, match); } catch (e) { /* ignore */ }
    }

    const sum = (Sky.EnemyBase && typeof Sky.EnemyBase.summary === 'function')
      ? Sky.EnemyBase.summary(enemy)
      : {
        th: match.th, defenses: 0, walls: Array.isArray(enemy.walls) ? enemy.walls.length : 0,
        traps: Array.isArray(enemy.traps) ? enemy.traps.length : 0,
        buildings: enemy.buildings.length, loot: enemy.loot, trophyOffer: enemy.trophyOffer
      };

    return {
      match: match,
      enemy: enemy,
      th: match.th,
      seed: match.seed,
      loot: sum.loot,
      defenses: sum.defenses,
      walls: sum.walls,
      traps: sum.traps,
      buildings: sum.buildings,
      trophyOffer: normalizeOffer(match.trophyOffer || sum.trophyOffer || enemy.trophyOffer || 20),
      oppTrophies: match.trophies,
      league: leagueAt(match.trophies)
    };
  }

  /* ================================================================
     Реальные соперники из облака
     ================================================================ */
  const REAL_LOOT_SHARE = (Sky.Config && Sky.Config.LOOT_PERCENT > 0)
    ? Sky.Config.LOOT_PERCENT : 0.2;

  /* Текущий бой (реальный или AI): хранит единый offer и применённую
     дельту кубков. Отчёт защитнику уходит только для real-боя. */
  let activeBattle = null;
  let resultHookInstalled = false;

  /* Хук над Sky.State.applyBattleResult: подставляет правдивую дельту по
     offer из activeBattle ДО начисления и записывает фактическую дельту
     (с учётом «не ниже 0») в результат, лог и activeBattle. Не трогает
     ПвЕ и вызовы вне ПвП-боя. */
  function ensureResultHook() {
    const S = Sky.State;
    if (!S || typeof S.applyBattleResult !== 'function' || resultHookInstalled) return;
    if (S.__pvpTrophyHook) { resultHookInstalled = true; return; }
    resultHookInstalled = true;
    const orig = S.applyBattleResult;
    S.applyBattleResult = function (res, opts) {
      const b = activeBattle;
      if (!b || b.resultApplied || b.recon || !res || res.pvp === false) {
        return orig.apply(this, arguments);
      }
      const g0 = game();
      if (!g0) return orig.apply(this, arguments);
      const stars = clamp(Math.floor(Number(res.stars) || 0), 0, 3);
      const before = Math.max(0, Math.round(Number(g0.trophies) || 0));
      const intended = trophyDelta(stars, b.offer);
      res.trophies = intended;
      res.pvpOffer = b.offer;
      const out = orig.apply(this, arguments);
      const g1 = game();
      const after = Math.max(0, Math.round(Number(g1 && g1.trophies) || 0));
      const actual = after - before;
      res.trophies = actual;
      res.appliedTrophies = actual;
      res.intendedTrophies = intended;
      b.resultApplied = true;
      b.actualTrophies = actual;
      b.intendedTrophies = intended;
      b.trophiesBefore = before;
      b.trophiesAfter = after;
      if (g1 && Array.isArray(g1.attackLog)) {
        const entry = g1.attackLog[0] || null;
        if (entry) {
          entry.trophies = actual;
          if (b.opponentToken) entry.opponentToken = String(b.opponentToken);
          b.logEntry = entry;
          try { if (Sky.State && typeof Sky.State.scheduleSave === 'function') Sky.State.scheduleSave(); } catch (e) { /* ignore */ }
        }
      }
      if (out && typeof out === 'object') out.trophies = actual;
      return out;
    };
    try {
      Object.defineProperty(S, '__pvpTrophyHook', {
        value: true, configurable: true, enumerable: false
      });
    } catch (e) { /* ignore */ }
  }

  function newAttackId() {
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
    } catch (e) { /* ниже */ }
    let out = '';
    for (let i = 0; i < 32; i++) out += '0123456789abcdef'[Math.floor(Math.random() * 16)];
    return out;
  }

  function thWallHp(th) {
    const levels = Sky.Data && Sky.Data.townHall && Sky.Data.townHall.levels;
    if (!Array.isArray(levels) || !levels.length) return 0;
    const ld = levels[clamp(Math.round(th || 1), 1, levels.length) - 1];
    return Math.max(0, Math.round(Number(ld && ld.wallHp) || 0));
  }

  /* Сейв защитника ({buildings:[{type,x,y,level}], resources, th}) →
     формат Sky.EnemyBase/Battle: buildings/walls/traps с def, ld и hp из
     Sky.Data.buildings[type].levels[level-1]. Стены попадают и в buildings
     (мини-схема), и в walls (бой) — как в EnemyBase.generate.
     null, если Цитадели нет или база пустая. */
  function publicCosmetics(raw) {
    try {
      if (Sky.Cosmetics && typeof Sky.Cosmetics.fromPublic === 'function') {
        return Sky.Cosmetics.fromPublic(raw);
      }
    } catch (e) { /* ignore */ }
    return {};
  }

  /* Защитники реальной базы: открытые герои (level > 0) из сейва соперника
     с реальными уровнями. Позиции вычисляются рядом с его Залом героев;
     без Зала героев или без открытых героев защитников нет. */
  function defendersFromOpponent(op, buildings, traps) {
    const unitTable = (Sky.Data && Sky.Data.units) || {};
    const order = ['strazh', 'ohotnica', 'iskrozhrets', 'klinok', 'grozoderzhets'];
    const raw = op && (op.heroes || (op.save && op.save.heroes));
    const oppTh = clamp(Math.round(Number(op && op.th) || 1), 1, maxTH());
    const list = [];
    const seen = Object.create(null);
    function addHero(id, rawLevel, src) {
      if (typeof id !== 'string' || seen[id]) return;
      const def = unitTable[id];
      if (!def || def.kind !== 'hero') return;
      if (src && typeof src === 'object') {
        if (src.upgrading === true) return;
        const recoverAt = Number(src.recoverUntil != null ? src.recoverUntil : src.restUntil);
        if (isFinite(recoverAt) && recoverAt > Date.now()) return;
      }
      const unlock = Math.max(1, def.unlockTH || 1);
      if (unlock > oppTh) return;
      const lvl = Math.round(Number(rawLevel));
      if (!isFinite(lvl) || lvl <= 0) return;
      const maxLvl = Math.min(((def.levels && def.levels.length) || 10), oppTh);
      if (maxLvl <= 0) return;
      if (def.levels && def.levels[lvl - 1] && (def.levels[lvl - 1].th || 1) > oppTh) return;
      seen[id] = 1;
      list.push({ id: id, level: clamp(lvl, 1, maxLvl) });
    }
    if (Array.isArray(raw)) {
      for (let i = 0; i < raw.length; i++) {
        const h = raw[i];
        if (!h) continue;
        if (typeof h === 'string') addHero(h, 1);
        else if (typeof h === 'object') addHero(h.id, h.level);
      }
    } else if (raw && typeof raw === 'object') {
      for (const id in raw) {
        const h = raw[id];
        if (h && typeof h === 'object') addHero(id, h.level, h);
        else addHero(id, h);
      }
    }
    if (!list.length) return [];
    list.sort(function (a, b) {
      const ia = order.indexOf(a.id), ib = order.indexOf(b.id);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    const hall = buildings.find(function (b) {
      return !b.wall && (b.type === 'heroes_hall' || b.type === 'hero_hall');
    });
    if (!hall) return [];

    const N = (Sky.Config && Sky.Config.GRID) || 44;
    const blocked = new Uint8Array(N * N);
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      const bw = b.w || 1, bh = b.h || 1;
      for (let yy = b.y; yy < b.y + bh; yy++) {
        for (let xx = b.x; xx < b.x + bw; xx++) {
          if (xx >= 0 && yy >= 0 && xx < N && yy < N) blocked[yy * N + xx] = 1;
        }
      }
    }
    const tlist = Array.isArray(traps) ? traps : [];
    for (let i = 0; i < tlist.length; i++) {
      const t = tlist[i];
      if (t && t.x >= 0 && t.y >= 0 && t.x < N && t.y < N) blocked[t.y * N + t.x] = 1;
    }
    const hw = hall.w || 3, hh = hall.h || 3;
    const hcx = hall.x + hw / 2, hcy = hall.y + hh / 2;
    function cellOk(x, y) {
      if (x < 2 || y < 2 || x >= N - 2 || y >= N - 2) return false;
      if (x >= hall.x && x < hall.x + hw && y >= hall.y && y < hall.y + hh) return false;
      return !blocked[y * N + x];
    }
    const taken = Object.create(null);
    const out = [];
    for (let hi = 0; hi < list.length; hi++) {
      let best = null, bestScore = 1e9;
      for (let y = hall.y - 5; y < hall.y + hh + 5; y++) {
        for (let x = hall.x - 5; x < hall.x + hw + 5; x++) {
          if (!cellOk(x, y) || taken[x + ',' + y]) continue;
          const dc = Math.hypot(x + 0.5 - hcx, y + 0.5 - hcy);
          if (dc > 4.6) continue;
          let minOther = 99;
          for (let k = 0; k < out.length; k++) {
            const dd = Math.hypot(out[k].x - x, out[k].y - y);
            if (dd < minOther) minOther = dd;
          }
          let sc = Math.abs(dc - 2.15) * 2.4;
          if (dc > 2.6) sc += (dc - 2.6) * 3.0;
          if (minOther < 2.6) sc += (2.6 - minOther) * 1.1;
          const ang = Math.atan2(y + 0.5 - hcy, x + 0.5 - hcx);
          const pref = hi * (Math.PI * 2 / Math.max(1, list.length));
          let da = Math.abs(ang - pref);
          if (da > Math.PI) da = Math.PI * 2 - da;
          sc += da * 0.12;
          // Детерминированный «разброс» без Math.random: соседние клетки
          // получают разный вес, чтобы защитники не слипались в одну точку.
          sc += ((Math.abs(x * 73856093 ^ y * 19349663 ^ (hi + 1) * 83492791) % 1000) / 1000) * 0.18;
          if (sc < bestScore) { bestScore = sc; best = { x: x, y: y }; }
        }
      }
      if (!best) continue;
      taken[best.x + ',' + best.y] = 1;
      out.push({ id: list[hi].id, level: list[hi].level, x: best.x, y: best.y });
    }
    return out;
  }

  /* Подкрепления из Небесной крепости соперника: только обычные войска
     (kind === 'troop'), count 1..100, суммарный housing не больше 20.
     Неизвестные/не troop-юниты отбрасываются, лишние места обрезаются. */
  function clanTroopsFromOpponent(op) {
    const raw = op && op.clanTroops;
    if (!Array.isArray(raw) || !raw.length) return [];
    const unitTable = (Sky.Data && Sky.Data.units) || {};
    const MAX_HOUSING = 20;
    const out = [];
    let usedHousing = 0;
    for (let i = 0; i < raw.length; i++) {
      const e = raw[i];
      if (!e || typeof e !== 'object' || typeof e.id !== 'string') continue;
      const def = unitTable[e.id];
      if (!def || def.kind !== 'troop') continue;
      const rawCount = Math.floor(Number(e.count));
      if (!isFinite(rawCount) || rawCount < 1) continue;
      const levels = Array.isArray(def.levels) ? def.levels : [];
      const maxLevel = Math.max(1, levels.length);
      const level = clamp(Math.round(Number(e.level) || 1), 1, maxLevel);
      const housing = Math.max(1, Math.floor(Number(def.housing) || 1));
      const room = Math.max(0, MAX_HOUSING - usedHousing);
      const fits = Math.floor(room / housing);
      if (fits <= 0) continue;
      const count = Math.min(clamp(rawCount, 1, 100), fits);
      if (count <= 0) continue;
      usedHousing += count * housing;
      out.push({ id: def.id || e.id, count: count, level: level });
    }
    return out;
  }

  function enemyFromOpponent(op) {
    if (!op || typeof op !== 'object' || !Array.isArray(op.buildings)) return null;
    const table = (Sky.Data && Sky.Data.buildings) || {};
    const N = (Sky.Config && Sky.Config.GRID) || 44;
    const oppTH = clamp(Math.round(Number(op.th) || 1), 1, maxTH());
    const wallFallbackHp = thWallHp(oppTH) || 200;

    const buildings = [];
    const walls = [];
    const traps = [];
    let thLevel = 1;
    let thBuilding = null;

    for (let i = 0; i < op.buildings.length; i++) {
      const src = op.buildings[i];
      if (!src || typeof src.type !== 'string') continue;
      const def = table[src.type];
      if (!def) continue;

      const x = Math.round(Number(src.x));
      const y = Math.round(Number(src.y));
      if (!isFinite(x) || !isFinite(y) || x < 0 || y < 0 || x >= N || y >= N) continue;

      const isTrap = def.category === 'trap';
      const isWall = !isTrap && (def.category === 'wall' || src.type === 'wall');
      const size = (!isWall && !isTrap && def.size) ? def.size : [1, 1];
      const w = clamp(Math.round(Number(size[0]) || 1), 1, 6);
      const h = clamp(Math.round(Number(size[1]) || 1), 1, 6);
      const px = Math.min(x, N - w);
      const py = Math.min(y, N - h);

      const levels = Array.isArray(def.levels) ? def.levels : [];
      const level = clamp(Math.round(Number(src.level) || 1), 1, Math.max(1, levels.length));
      const ld = levels[level - 1] || {};
      let hp = Math.round(Number(ld.hp) || 0);
      if (!hp && isWall) hp = wallFallbackHp;
      if (!hp) hp = 200 + oppTH * 90;
      hp = Math.max(1, hp);

      if (isTrap) {
        traps.push({
          type: def.id || src.type, x: px, y: py, level: level,
          def: def, ld: ld, hp: hp, maxHp: hp
        });
        continue;
      }

      const b = {
        type: def.id || src.type,
        level: level,
        x: px, y: py, w: w, h: h,
        hp: hp, maxHp: hp,
        def: def, ld: ld,
        wall: isWall,
        destroyed: false
      };
      buildings.push(b);
      if (isWall) walls.push(b);
      if (b.type === 'citadel') {
        thLevel = Math.max(thLevel, level);
        thBuilding = b;
      }
    }

    if (!thBuilding || !buildings.length) return null;

    const res = (op.resources && typeof op.resources === 'object') ? op.resources : {};
    const loot = {};
    for (const cur of ['gold', 'elixir', 'dark']) {
      loot[cur] = Math.max(0, Math.round((Number(res[cur]) || 0) * REAL_LOOT_SHARE));
    }

    const heroes = defendersFromOpponent(op, buildings, traps);
    const clanTroops = clanTroopsFromOpponent(op);

    return {
      th: thLevel,
      seed: (Math.random() * 0x7fffffff) >>> 0,
      size: N,
      buildings: buildings,
      walls: walls,
      traps: traps,
      heroes: heroes,
      clanTroops: clanTroops,
      loot: loot,
      trophyOffer: 20,
      thBuilding: thBuilding,
      rings: [],
      real: true,
      owner: {
        /* Opaque-токен соперника: внутренний playerKey сервер не отдаёт.
           Старый key оставляем только как совместимость с прежними ответами. */
        token: String(op.token || ''),
        key: String(op.key || ''),
        name: String(op.name || 'Игрок'),
        cosmetics: publicCosmetics(op.cosmetics)
      }
    };
  }

  function opponentEntry(op) {
    const enemy = enemyFromOpponent(op);
    if (!enemy) return null;
    const oppTrophies = trophyNum(op.trophies);
    const match = {
      pvp: true,
      th: enemy.th,
      seed: enemy.seed,
      trophies: oppTrophies,
      band: 0,
      lootScale: 1,
      difficulty: 1,
      trophyOffer: enemy.trophyOffer,
      real: true
    };
    const sum = (Sky.EnemyBase && typeof Sky.EnemyBase.summary === 'function')
      ? Sky.EnemyBase.summary(enemy)
      : {
        th: enemy.th, defenses: 0, walls: enemy.walls.length,
        traps: enemy.traps.length, buildings: enemy.buildings.length,
        loot: enemy.loot, trophyOffer: enemy.trophyOffer
      };
    return {
      match: match,
      enemy: enemy,
      th: enemy.th,
      seed: enemy.seed,
      loot: sum.loot,
      defenses: sum.defenses,
      walls: sum.walls,
      traps: sum.traps,
      buildings: sum.buildings,
      heroes: sum.heroes || (enemy.heroes ? enemy.heroes.length : 0),
      trophyOffer: normalizeOffer(enemy.trophyOffer),
      oppTrophies: oppTrophies,
      league: leagueAt(oppTrophies),
      opponent: enemy.owner,
      cosmetics: enemy.owner.cosmetics || {},
      real: true
    };
  }

  /* Запрос чужой базы. Любая ошибка/пусто → null (вызывающий даст AI). */
  async function fetchOpponentEntry() {
    const P = Sky.Platform;
    if (!P || typeof P.pvpOpponent !== 'function') return null;
    let op = null;
    try { op = await P.pvpOpponent(); } catch (e) { return null; }
    if (!op) return null;
    try { return opponentEntry(op); } catch (e) { return null; }
  }

  /* ---------- «Следующая»: лимит прокруток и новый seed ---------- */

  const ROTATE_LIMIT = 20;
  const ROTATE_WINDOW_MS = 5 * 60 * 1000;
  let rot = { n: 0, at: 0 };
  let currentEntry = null;

  function resetRotation(now) {
    rot = { n: 0, at: (typeof now === 'number' ? now : Date.now()) };
    return rot;
  }

  function rotationLeft() {
    return Math.max(0, ROTATE_LIMIT - rot.n);
  }

  function aiEntryForSeq(opts, seq, now) {
    // Каждый следующий вариант — новый seed, поэтому база и лут другие,
    // а TH/кубки по-прежнему проходят через Sky.Match.pick.
    const seed = opts.seed != null
      ? ((opts.seed >>> 0) + Math.imul(seq, 0x85EBCA6B)) >>> 0
      : ((now ^ Math.imul(seq, 0x9E3779B1)) >>> 0);
    return candidate({ th: opts.th, trophies: opts.trophies, seed: seed });
  }

  function rotationReady(now) {
    if (!rot.at || now - rot.at > ROTATE_WINDOW_MS || now < rot.at) resetRotation(now);
    return rot.n < ROTATE_LIMIT;
  }

  function rotationLimit(now) {
    return {
      ok: false, reason: 'limit', left: 0, entry: null,
      resetIn: Math.max(0, ROTATE_WINDOW_MS - (now - rot.at))
    };
  }

  /* Синхронный AI-вариант: сохранён для внешних вызовов (без сети). */
  function next(opts) {
    opts = opts || {};
    const now = (typeof opts.now === 'number' && isFinite(opts.now)) ? opts.now : Date.now();
    if (!rotationReady(now)) return rotationLimit(now);
    rot.n += 1;
    const seq = rot.n;
    return { ok: true, entry: aiEntryForSeq(opts, seq, now), left: rotationLeft(), n: seq };
  }

  /* «Следующая»: сначала пробуем реальную базу из облака, при неудаче —
     прежний AI-генератор. Лимит прокруток общий. */
  async function nextAsync(opts) {
    opts = opts || {};
    const now = (typeof opts.now === 'number' && isFinite(opts.now)) ? opts.now : Date.now();
    if (!rotationReady(now)) return rotationLimit(now);
    rot.n += 1;
    const seq = rot.n;
    let entry = null;
    if (!opts.noReal) entry = await fetchOpponentEntry();
    const real = !!entry;
    if (!entry) entry = aiEntryForSeq(opts, seq, now);
    return { ok: true, entry: entry, left: rotationLeft(), n: seq, real: real };
  }

  function start(entry) {
    ensureResultHook();
    entry = entry || currentEntry || candidate();
    currentEntry = entry;
    const warInfo = (entry && entry.clanWar && typeof entry.clanWar === 'object') ? entry.clanWar : null;
    /* Бой с зеркалом войны кланов: база уже заморожена, лута/кубков нет,
       отчёт уходит не в /pvp/result, а в Sky.Clan.onBattleFinished. */
    if (warInfo) {
      activeBattle = null;
      /* Военный бой не должен оставлять currentEntry на зеркале войны:
         следующий Sky.Pvp.start() без аргумента не переиграет старую войну. */
      currentEntry = null;
      const warParams = {
        th: entry.th,
        seed: entry.seed,
        clanWar: true,
        match: {
          pvp: false, th: entry.th, seed: entry.seed, trophies: 0,
          band: 0, lootScale: 1, difficulty: 1, trophyOffer: 0,
          real: true, clanWar: true
        },
        trophyOffer: 0,
        pvpOffer: 0,
        enemy: entry.enemy,
        war: {
          mirrorId: String(warInfo.mirrorId || ''),
          matchId: String(warInfo.matchId || ''),
          seasonId: String(warInfo.seasonId || ''),
          ticketId: String(warInfo.ticketId || ''),
          defenderName: String(warInfo.defenderName || (entry.opponent && entry.opponent.name) || 'Игрок')
        }
      };
      if (Sky.Battle && typeof Sky.Battle.start === 'function') Sky.Battle.start(warParams);
      else if (Sky.Scenes && Sky.Scenes.go) Sky.Scenes.go('battle', warParams);
      resetRotation();
      return warParams;
    }
    const real = !!(entry.real && entry.opponent && entry.enemy);
    const offer = offerOf(entry);
    entry.trophyOffer = offer;
    if (entry.match) entry.match.trophyOffer = offer;
    if (entry.enemy) entry.enemy.trophyOffer = offer;
    /* Тихий час: своя атака снимает ночную тишину до конца окна. */
    try {
      if (Sky.State && Sky.State.breakQuiet && Sky.State.breakQuiet()) {
        toast('Тихий час прерван — база снова открыта для бурь', 'bad', '#i-shield');
      }
    } catch (e) { /* ignore */ }
    const matchBase = real
      ? {
        pvp: true, th: entry.th, seed: entry.seed, trophies: entry.oppTrophies || 0,
        band: 0, lootScale: 1, difficulty: 1, trophyOffer: offer, real: true
      }
      : Object.assign({}, entry.match || {}, { trophyOffer: offer });
    const params = {
      th: entry.th,
      seed: entry.seed,
      match: matchBase,
      trophyOffer: offer,
      pvpOffer: offer
    };
    activeBattle = {
      offer: offer,
      real: real,
      reported: false,
      resultApplied: false,
      actualTrophies: 0,
      intendedTrophies: 0,
      trophiesBefore: null,
      logEntry: null,
      opponentToken: '',
      name: '',
      attackId: '',
      revengeId: entry.revengeId || 0
    };
    if (real) {
      params.enemy = entry.enemy;
      const opponentToken = String(entry.opponent.token || entry.opponent.key || '');
      activeBattle.opponentToken = opponentToken;
      activeBattle.name = String(entry.opponent.name || 'Игрок');
      activeBattle.attackId = newAttackId();
      params.pvp = {
        opponentToken: activeBattle.opponentToken,
        name: activeBattle.name,
        attackId: activeBattle.attackId
      };
    }
    if (Sky.Battle && typeof Sky.Battle.start === 'function') Sky.Battle.start(params);
    else if (Sky.Scenes && Sky.Scenes.go) Sky.Scenes.go('battle', params);
    // Новая серия прокруток после боя.
    resetRotation();
    return params;
  }

  const CURRENCIES = ['gold', 'elixir', 'dark'];

  /* Списывает с локальных ресурсов не больше, чем есть. */
  function takeBackResources(want) {
    const g = game();
    const taken = { gold: 0, elixir: 0, dark: 0 };
    if (!g || !g.resources) return taken;
    for (let i = 0; i < CURRENCIES.length; i++) {
      const cur = CURRENCIES[i];
      const have = Math.max(0, Math.floor(Number(g.resources[cur]) || 0));
      const take = Math.min(have, Math.max(0, Math.round(Number(want[cur]) || 0)));
      if (take > 0) {
        g.resources[cur] = have - take;
        taken[cur] = take;
      }
    }
    if (taken.gold || taken.elixir || taken.dark) {
      try { if (Sky.State && Sky.State.changed) Sky.State.changed(); } catch (e) { /* ignore */ }
    }
    return taken;
  }

  /* ================================================================
     Неотправленные отчёты о нападениях (офлайн / сеть пропала).
     Храним последние 10 payload'ов в localStorage; повторная отправка
     безопасна: сервер идемпотентен по attackId. Отправляем при
     следующем удобном случае (старт/смена сцены/следующий отчёт).
     ================================================================ */
  const OUTBOX_KEY = 'sky.pvp.outbox.v1';
  const OUTBOX_MAX = 10;
  const OUTBOX_RETRY_MS = 30000;
  let outboxBusy = false;

  function pvpStorage() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
      if (typeof localStorage !== 'undefined') return localStorage;
    } catch (e) { /* хранилище недоступно */ }
    return null;
  }
  function outboxRead() {
    const store = pvpStorage();
    if (!store) return [];
    try {
      const raw = store.getItem(OUTBOX_KEY);
      const list = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list)) return [];
      return list.filter(function (it) {
        return it && typeof it === 'object' && it.attackId && it.opponentToken;
      });
    } catch (e) { return []; }
  }
  function outboxWrite(list) {
    const store = pvpStorage();
    if (!store) return false;
    try {
      if (!list || !list.length) store.removeItem(OUTBOX_KEY);
      else store.setItem(OUTBOX_KEY, JSON.stringify(list.slice(-OUTBOX_MAX)));
      return true;
    } catch (e) { return false; }
  }
  function normalizeOutboxPayload(payload) {
    if (!payload || !payload.attackId || !payload.opponentToken) return null;
    const loot = payload.loot && typeof payload.loot === 'object' ? payload.loot : {};
    const copy = {
      opponentToken: String(payload.opponentToken),
      attackId: String(payload.attackId),
      stars: clamp(Math.floor(Number(payload.stars) || 0), 0, 3),
      loot: {
        gold: Math.max(0, Math.round(Number(loot.gold) || 0)),
        elixir: Math.max(0, Math.round(Number(loot.elixir) || 0)),
        dark: Math.max(0, Math.round(Number(loot.dark) || 0))
      },
      attackerName: String(payload.attackerName || 'Игрок').slice(0, 32),
      at: Number(payload.at) > 0 ? Math.round(Number(payload.at)) : Date.now()
    };
    if (payload.revengeId) {
      const rid = Math.max(1, Math.floor(Number(payload.revengeId) || 0));
      if (rid > 0) copy.revengeId = rid;
    }
    if (payload.lootBonus) {
      const bonus = Number(payload.lootBonus);
      if (isFinite(bonus) && bonus > 1) copy.lootBonus = Math.min(1.05, bonus);
    }
    return copy;
  }
  function outboxPush(payload) {
    const copy = normalizeOutboxPayload(payload);
    if (!copy) return false;
    const list = outboxRead().filter(function (it) { return it.attackId !== copy.attackId; });
    list.push(copy);
    return outboxWrite(list.slice(-OUTBOX_MAX));
  }
  function pvpAuthReady() {
    try {
      const C = Sky.Cloud;
      return !!(C && typeof C.authPayload === 'function' && C.authPayload());
    } catch (e) { return false; }
  }
  function outboxDrop(attackId) {
    const list = outboxRead();
    const next = list.filter(function (it) { return it.attackId !== attackId; });
    if (next.length !== list.length) outboxWrite(next);
  }
  /* Проигрывает очередь по одному отчёту (single-flight busy). Ответ
     сервера (даже окончательный отказ вроде shielded) — убираем запись;
     null/исключение сети — оставляем до следующей попытки. */
  function flushOutbox() {
    if (outboxBusy) return false;
    const P = Sky.Platform;
    if (!P || typeof P.reportPvpResult !== 'function' || !pvpAuthReady()) return false;
    const list = outboxRead();
    if (!list.length) return false;
    const item = list[0];
    outboxBusy = true;
    let settled = false;
    const done = function (response) {
      if (settled) return;
      settled = true;
      outboxBusy = false;
      if (response && typeof response === 'object') {
        outboxDrop(item.attackId);
        /* Продолжить со следующей записью очереди, не блокируя поток. */
        try {
          if (typeof setTimeout === 'function') setTimeout(flushOutbox, 0);
        } catch (e) { /* ignore */ }
      }
    };
    try {
      const pending = P.reportPvpResult(item);
      if (pending && typeof pending.then === 'function') {
        pending.then(done, function () {
          if (settled) return;
          settled = true;
          outboxBusy = false;
        });
      } else {
        done(pending);
      }
    } catch (e) {
      if (!settled) {
        settled = true;
        outboxBusy = false;
      }
    }
    return true;
  }

  /* Сервер — источник истины по луту и кубкам. Если он списал меньше,
     чем игрок получил локально, лишнее списываем обратно; при отказе
     (щит/база удалена) откатываем и лут, и применённые кубки. При
     успешном ответе с числовым trophies приводим локальные кубки к
     before + response.trophies. */
  function reconcileLoot(payload, response, battle) {
    const g = game();
    if (!g || !response) return;
    /* duplicate — этот attackId уже был учтён предыдущим отчётом. */
    if (response.ok && response.duplicate) return;

    const entry = (battle && battle.logEntry) ||
      (Array.isArray(g.attackLog) ? g.attackLog[0] : null);
    const local = (entry && entry.loot) || (payload && payload.loot) || {};
    const allowed = response.ok ? (response.loss || {}) : { gold: 0, elixir: 0, dark: 0 };
    const extra = { gold: 0, elixir: 0, dark: 0 };
    for (let i = 0; i < CURRENCIES.length; i++) {
      const cur = CURRENCIES[i];
      const got = Math.max(0, Math.round(Number(local[cur]) || 0));
      const serverLoss = Math.max(0, Math.round(Number(allowed && allowed[cur]) || 0));
      extra[cur] = Math.max(0, got - serverLoss);
    }
    const taken = takeBackResources(extra);
    if (taken.gold || taken.elixir || taken.dark) {
      if (entry && entry.loot) {
        for (let i = 0; i < CURRENCIES.length; i++) {
          const cur = CURRENCIES[i];
          entry.loot[cur] = Math.max(0, Math.round(Number(entry.loot[cur]) || 0) - taken[cur]);
        }
      }
      try { if (Sky.State && Sky.State.changed) Sky.State.changed(); } catch (e) { /* ignore */ }
    }

    if (!response.ok) {
      const applied = (battle && typeof battle.actualTrophies === 'number')
        ? battle.actualTrophies
        : Number(entry && entry.trophies) || 0;
      if (applied) {
        const cur = Math.max(0, Math.round(Number(g.trophies) || 0));
        g.trophies = Math.max(0, cur - applied);
        if (entry) entry.trophies = 0;
        try { if (Sky.State && Sky.State.changed) Sky.State.changed(); } catch (e) { /* ignore */ }
      }
      if (entry) {
        entry.reverted = true;
        entry.serverError = response.error || 'error';
      }
      if (battle) {
        battle.actualTrophies = 0;
        battle.reverted = true;
      }
      if (activeBattle === battle && battle) {
        activeBattle.actualTrophies = 0;
        activeBattle.reverted = true;
      }
      try { if (Sky.State && Sky.State.changed) Sky.State.changed(); } catch (e) { /* ignore */ }
      if (response.error === 'shielded') {
        toast('База под щитом — лут и кубки возвращены', 'bad', '#i-shield');
      } else if (response.error === 'not_found') {
        toast('База уже недоступна — лут и кубки возвращены', 'bad', '#i-shield');
      }
      return;
    }

    /* Успешный ответ: сверяем кубки с серверной дельтой. */
    if (typeof response.trophies === 'number' && isFinite(response.trophies)) {
      const serverDelta = Math.round(response.trophies);
      const cur = Math.max(0, Math.round(Number(g.trophies) || 0));
      let before = (battle && typeof battle.trophiesBefore === 'number' && isFinite(battle.trophiesBefore))
        ? Math.max(0, Math.round(battle.trophiesBefore))
        : null;
      if (before === null) {
        const applied = (battle && typeof battle.actualTrophies === 'number' && isFinite(battle.actualTrophies))
          ? battle.actualTrophies
          : (Number(entry && entry.trophies) || 0);
        before = Math.max(0, cur - applied);
      }
      const target = Math.max(0, before + serverDelta);
      const actual = target - before;
      if (target !== cur) {
        g.trophies = target;
        try { if (Sky.State && Sky.State.changed) Sky.State.changed(); } catch (e) { /* ignore */ }
      }
      if (entry) entry.trophies = actual;
      if (battle) {
        battle.trophiesBefore = before;
        battle.actualTrophies = actual;
        battle.serverTrophies = serverDelta;
      }
      if (activeBattle === battle && battle) {
        activeBattle.trophiesBefore = before;
        activeBattle.actualTrophies = actual;
        activeBattle.serverTrophies = serverDelta;
      }
    }
  }

  /* Бой завершён (вызывает js/battle/battle.js ровно один раз).
     Отчёт защитнику уходит только за реальную облачную базу. */
  function onBattleFinished(res) {
    const b = activeBattle;
    if (!b) return false;
    const clear = function () { if (activeBattle === b) activeBattle = null; };
    if (!b.real || !b.opponentToken || !b.attackId) {
      clear();
      return false;
    }
    if (b.reported) {
      clear();
      return false;
    }
    b.reported = true;

    const loot = (res && res.loot) || {};
    const payload = {
      opponentToken: b.opponentToken,
      attackId: b.attackId,
      stars: clamp(Math.floor(Number(res && res.stars) || 0), 0, 3),
      loot: {
        gold: Math.max(0, Math.round(Number(loot.gold) || 0)),
        elixir: Math.max(0, Math.round(Number(loot.elixir) || 0)),
        dark: Math.max(0, Math.round(Number(loot.dark) || 0))
      },
      attackerName: (game() && game().name) || 'Игрок'
    };
    if (b.revengeId) payload.revengeId = b.revengeId;
    const windLoot = (Sky.State && Sky.State.windLootMult) ? Sky.State.windLootMult() : 1;
    if (windLoot !== 1) payload.lootBonus = windLoot;

    const P = Sky.Platform;
    if (!P || typeof P.reportPvpResult !== 'function') {
      clear();
      return false;
    }
    const queueIfOffline = function () {
      if (pvpAuthReady()) outboxPush(payload);
    };
    try {
      const pending = P.reportPvpResult(payload);
      if (pending && typeof pending.then === 'function') {
        pending.then(function (response) {
          if (!response) queueIfOffline();
          else {
            try { reconcileLoot(payload, response, b); } catch (e) { /* ignore */ }
            flushOutbox();
          }
        }, function () {
          /* тихо: офлайн — отчёт ждёт в очереди, лут уже применён локально */
          queueIfOffline();
        });
        clear();
        return true;
      }
      if (!pending) queueIfOffline();
      else {
        try { reconcileLoot(payload, pending, b); } catch (e) { /* ignore */ }
      }
      clear();
      return !!pending;
    } catch (e) {
      queueIfOffline();
      clear();
      return false;
    }
  }

  /* Ответная буря из журнала защиты: получаем базу обидчика по токену,
     режем лут вдвое и сразу начинаем бой. Сервер проверит 24 ч и кулдаун. */
  async function startRevenge(record) {
    if (!record || !record.attackerToken) {
      toast('Для этой бури нет ответного адреса', 'bad', '#i-x');
      return null;
    }
    const P = Sky.Platform;
    if (!P || typeof P.pvpTarget !== 'function') {
      toast('Ответная буря недоступна без сети', 'bad', '#i-shield');
      return null;
    }
    const snap = sceneSnapshot();
    let data = null;
    try { data = await P.pvpTarget(record.attackerToken); } catch (e) { data = null; }
    if (!sceneUnchanged(snap)) return null;
    if (!data || data.ok === false || !data.opponent || typeof data.opponent !== 'object') {
      toast('Ответная буря недоступна: база уже сменилась', 'bad', '#i-shield');
      return null;
    }
    let entry = null;
    try {
      /* opponentEntry() ждёт публичный объект соперника (buildings/th/resources),
         а не обёртку. Токен обычно уже внутри data.opponent.token; на случай
         старого ответа без него подставляем data.opponentToken. */
      const op = Object.assign({}, data.opponent);
      if (!op.token && data.opponentToken) op.token = String(data.opponentToken);
      entry = opponentEntry(op);
    } catch (e) { entry = null; }
    if (!entry) {
      toast('Не удалось загрузить базу обидчика', 'bad', '#i-x');
      return null;
    }
    entry.revengeId = Math.max(1, Math.floor(Number(data.revengeId) || 0));
    entry.revenge = true;
    /* Ответная буря даёт половину обычного лута. Если entry.loot ссылается
       на entry.enemy.loot (фолбэк без EnemyBase.summary), половиним один раз. */
    const halveLoot = function (loot) {
      if (!loot || typeof loot !== 'object') return;
      for (let i = 0; i < CURRENCIES.length; i++) {
        const cur = CURRENCIES[i];
        loot[cur] = Math.max(0, Math.floor((Number(loot[cur]) || 0) * 0.5));
      }
    };
    const enemyLoot = entry.enemy && entry.enemy.loot;
    halveLoot(enemyLoot);
    if (entry.loot && entry.loot !== enemyLoot) halveLoot(entry.loot);
    try { if (UI.closeModal) UI.closeModal(); } catch (e) { /* ignore */ }
    const started = start(entry);
    if (!started) return null;
    /* Локально помечаем запись только после реального старта боя:
       ошибка/отмена не должны сжигать попытку ответной бури. */
    try {
      record.revengeUsed = true;
      if (Sky.State && Sky.State.changed) Sky.State.changed();
    } catch (e) { /* ignore */ }
    return started;
  }

  /* ================================================================
     Стили
     ================================================================ */
  if (typeof UI._style === 'function') {
    UI._style('pvp', [
      '.pvp-wrap{display:flex;flex-direction:column;gap:10px;}',
      '.pvp-league-strip{display:flex;align-items:center;gap:9px;padding:9px 11px;border-radius:16px;',
      '  background:linear-gradient(180deg,rgba(255,255,255,.08),rgba(0,0,0,.22));',
      '  border:2px solid rgba(255,255,255,.1);border-left:5px solid var(--lg,#7bd389);}',
      '.pvp-league-strip .pvp-lg-ico{width:38px;height:38px;flex:none;display:flex;align-items:center;',
      '  justify-content:center;border-radius:50%;background:rgba(0,0,0,.28);}',
      '.pvp-league-strip .pvp-lg-ico svg{width:24px;height:24px;}',
      '.pvp-league-main{flex:1;min-width:0;line-height:1.15;}',
      '.pvp-league-main b{font-size:16px;color:var(--lg,#7bd389);display:block;white-space:nowrap;',
      '  overflow:hidden;text-overflow:ellipsis;}',
      '.pvp-league-main span{font-size:12.5px;color:var(--dim);}',
      '.pvp-offer{flex:none;text-align:right;font-size:17px;font-weight:900;color:#ffe9a8;line-height:1.05;}',
      '.pvp-offer small{display:block;font-size:11px;color:var(--dim);font-weight:700;}',
      '.pvp-offer svg,.recon-offer svg{width:19px;height:19px;vertical-align:-3px;margin-right:2px;}',
      '.recon-offer{display:flex;flex-direction:column;align-items:flex-end;}',
      '.recon-offer .recon-offer-val{display:inline-flex;align-items:center;gap:2px;white-space:nowrap;}',
      '.pvp-map-wrap{position:relative;max-width:360px;margin:0 auto;}',
      '.pvp-map{display:block;width:100%;max-width:360px;margin:0 auto;border-radius:16px;',
      '  border:2px solid rgba(0,0,0,.45);background:#1c2740;box-shadow:0 3px 0 rgba(0,0,0,.28);}',
      '.pvp-map-tag{position:absolute;left:9px;top:9px;padding:3px 8px;border-radius:999px;',
      '  background:rgba(8,15,28,.72);color:#cfe0ff;font-size:11px;font-weight:800;pointer-events:none;}',
      '.pvp-legend{display:flex;flex-wrap:wrap;justify-content:center;gap:5px 11px;margin:-3px 0 2px;',
      '  font-size:11px;color:var(--dim);}',
      '.pvp-legend-item{display:inline-flex;align-items:center;gap:4px;}',
      '.pvp-legend-item svg{width:15px;height:15px;}',
      '.pvp-loot-head{display:flex;align-items:center;gap:7px;font-size:14px;font-weight:900;',
      '  color:#b8f7c4;margin-top:2px;}',
      '.pvp-loot-head svg{width:20px;height:20px;}',
      '.pvp-loot-note{font-size:11.5px;color:var(--dim);text-align:center;line-height:1.25;margin-top:-3px;}',
      '.pvp-splash{position:relative;height:390px;border-radius:18px;overflow:hidden;',
      '  background:linear-gradient(180deg,#21395f 0%,#3e6f9f 55%,#7ea9bc 100%);',
      '  border:2px solid rgba(0,0,0,.35);box-shadow:inset 0 0 40px rgba(0,0,0,.25);}',
      '.pvp-sky-cloud{position:absolute;background:rgba(235,245,255,.5);border-radius:999px;',
      '  filter:blur(1px);animation:pvp-cloud-drift 3.2s linear infinite;}',
      '.pvp-sky-cloud.c1{left:10%;top:18%;width:90px;height:28px;}',
      '.pvp-sky-cloud.c2{left:55%;top:30%;width:120px;height:34px;animation-duration:4.4s;animation-delay:-1.2s;}',
      '.pvp-sky-cloud.c3{left:25%;top:66%;width:70px;height:22px;animation-duration:2.7s;animation-delay:-.7s;}',
      '.pvp-airship{position:absolute;top:34%;left:-220px;width:190px;height:auto;',
      '  filter:drop-shadow(0 8px 8px rgba(0,0,0,.28));animation:pvp-airship-fly 2.6s linear infinite;}',
      '.pvp-splash-txt{position:absolute;left:12px;right:12px;bottom:18px;text-align:center;',
      '  font-size:16px;font-weight:900;color:#f3f8ff;text-shadow:0 2px 6px rgba(0,0,0,.55);}',
      '@keyframes pvp-airship-fly{0%{left:-35%;transform:translateY(0) rotate(-2deg);}',
      '  50%{transform:translateY(-14px) rotate(1.5deg);}',
      '  100%{left:105%;transform:translateY(0) rotate(-2deg);}}',
      '@keyframes pvp-cloud-drift{0%{transform:translateX(0);opacity:.65;}',
      '  50%{transform:translateX(-18px);opacity:.85;}100%{transform:translateX(0);opacity:.65;}}',

      /* --- полноэкранная разведка --- */
      '.recon-ui{position:fixed;inset:0;z-index:55;pointer-events:none;display:flex;flex-direction:column;',
      '  justify-content:space-between;padding:calc(10px + env(safe-area-inset-top,0px)) 10px',
      '  calc(10px + env(safe-area-inset-bottom,0px));box-sizing:border-box;}',
      '.recon-ui > *{pointer-events:auto;}',
      '.recon-top{display:flex;align-items:center;gap:8px;width:100%;max-width:620px;margin:0 auto;',
      '  padding:7px 10px;border-radius:18px;border:2px solid rgba(255,255,255,.12);',
      '  background:linear-gradient(180deg,rgba(26,38,62,.94),rgba(14,22,39,.92));',
      '  box-shadow:0 4px 0 rgba(0,0,0,.32);box-sizing:border-box;}',
      '.recon-back{display:inline-flex;align-items:center;gap:5px;min-height:44px;padding:0 10px;',
      '  border:0;border-radius:13px;background:rgba(0,0,0,.28);color:#dce8ff;font:inherit;',
      '  font-size:13px;font-weight:900;cursor:pointer;}',
      '.recon-back svg{width:18px;height:18px;}',
      '.recon-title{flex:1;min-width:0;line-height:1.15;}',
      '.recon-title b{display:block;font-size:15px;color:#fff;white-space:nowrap;overflow:hidden;',
      '  text-overflow:ellipsis;}',
      '.recon-title span{display:block;font-size:11.5px;color:var(--dim);margin-top:1px;white-space:nowrap;',
      '  overflow:hidden;text-overflow:ellipsis;}',
      '.recon-title span svg{width:15px;height:15px;vertical-align:-2px;margin:0 1px;}',
      '.recon-offer{flex:none;text-align:right;font-size:16px;font-weight:900;color:#ffe9a8;line-height:1.05;}',
      '.recon-offer small{display:block;font-size:10px;color:var(--dim);font-weight:700;}',
      '.recon-bottom{width:100%;max-width:620px;margin:0 auto;padding:10px;border-radius:18px;',
      '  border:2px solid rgba(255,255,255,.12);background:linear-gradient(180deg,rgba(25,37,61,.96),rgba(12,19,34,.94));',
      '  box-shadow:0 5px 0 rgba(0,0,0,.32);box-sizing:border-box;}',
      '.recon-loot-head{display:flex;align-items:center;gap:7px;font-size:14px;font-weight:900;',
      '  color:#b8f7c4;margin:0 0 6px;}',
      '.recon-loot-head svg{width:20px;height:20px;}',
      '.recon-loot{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;}',
      '.recon-loot-card{display:flex;align-items:center;gap:6px;padding:7px 8px;border-radius:13px;',
      '  background:rgba(0,0,0,.24);min-width:0;}',
      '.recon-loot-card svg{width:22px;height:22px;flex:none;}',
      '.recon-loot-card span{font-size:11px;color:var(--dim);line-height:1.1;}',
      '.recon-loot-card b{display:block;font-size:15px;color:#fff;line-height:1.1;margin-top:1px;}',
      '.recon-note{font-size:11.5px;color:#c9d6ee;line-height:1.3;margin:6px 0 7px;}',
      '.recon-wind-tag{display:inline-block;margin-left:6px;padding:1px 6px;border-radius:999px;',
      '  background:rgba(127,183,255,.22);color:#dcecff;font-size:11px;font-weight:800;}',
      '.recon-trophy-note{font-size:11.5px;color:#ffe9a8;line-height:1.3;margin:0 0 8px;text-align:center;',
      '  background:rgba(255,207,87,.1);border-radius:10px;padding:5px 7px;}',
      '.recon-trophy-note b{color:#fff;font-weight:900;}',
      '.recon-facts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;margin-bottom:8px;}',
      '.recon-fact{display:flex;flex-direction:column;align-items:center;text-align:center;gap:2px;',
      '  padding:5px 3px;border-radius:11px;background:rgba(0,0,0,.2);min-width:0;}',
      '.recon-fact svg{width:19px;height:19px;}',
      '.recon-fact span{font-size:10px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;}',
      '.recon-fact b{font-size:11.5px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;}',
      '.recon-actions{display:grid;grid-template-columns:1.2fr 1fr;gap:7px;}',
      '.recon-actions .btn{min-height:54px;font-size:16px;white-space:nowrap;}',
      '.recon-actions .btn svg{width:22px;height:22px;}',
      '.recon-next-btn{flex-direction:column;gap:1px;line-height:1.05;padding:5px 8px;}',
      '.recon-next-btn .recon-next-row{display:inline-flex;align-items:center;gap:6px;}',
      '.recon-next-left{display:block;font-size:12px;font-weight:800;opacity:.92;}',
      '.recon-next-btn:disabled{opacity:.62;filter:grayscale(.25);cursor:not-allowed;}',
      '.recon-splash{position:fixed;inset:0;z-index:56;display:flex;align-items:center;justify-content:center;',
      '  padding:16px;box-sizing:border-box;background:rgba(7,13,24,.86);}',
      '.recon-splash .pvp-splash{width:min(520px,92vw);height:min(460px,70vh);}',
      '@media (max-width:520px){.recon-facts{grid-template-columns:repeat(2,minmax(0,1fr));}',
      '  .recon-actions .btn{font-size:14px;}}',
      '.pvp-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;}',
      '.pvp-fact{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:13px;',
      '  background:rgba(0,0,0,.22);font-size:12.5px;color:var(--dim);line-height:1.1;min-width:0;}',
      '.pvp-fact svg{width:24px;height:24px;flex:none;}',
      '.pvp-fact div{min-width:0;}',
      '.pvp-fact span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.pvp-fact b{display:block;font-size:17px;color:var(--text);margin-top:2px;}',
      '.pvp-loot{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;}',
      '.pvp-loot .pvp-fact{justify-content:center;text-align:center;flex-direction:column;gap:3px;padding:7px 4px;}',
      '.pvp-loot .pvp-fact b{font-size:15px;}',
      '.pvp-progress{background:rgba(0,0,0,.2);border-radius:13px;padding:8px 10px;font-size:12.5px;',
      '  color:var(--dim);line-height:1.25;}',
      '.pvp-progress b{color:var(--text);}',
      '.pvp-progress .bar{display:block;height:12px;border-radius:999px;background:rgba(0,0,0,.42);',
      '  border:2px solid rgba(0,0,0,.35);overflow:hidden;margin:5px 0 3px;}',
      '.pvp-progress .bar i{display:block;height:100%;border-radius:999px;',
      '  background:linear-gradient(90deg,#9ef0aa,#54c96b);}',
      '.pvp-hint{text-align:center;font-size:12px;color:var(--dim);}',
      '.pvp-shield-row{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:13px;',
      '  background:rgba(127,183,255,.14);border:2px solid rgba(127,183,255,.4);font-size:13px;',
      '  line-height:1.2;color:#dcecff;}',
      '.pvp-shield-row svg{width:26px;height:26px;flex:none;}',
      '.pvp-shield-row b{color:#bfe0ff;}',
      '.pvp-btns{display:grid;grid-template-columns:1fr 1fr;gap:8px;}',
      '.pvp-btns .pvp-attack{grid-column:1 / -1;min-height:56px;font-size:19px;}',
      '.pvp-btns .btn{min-height:50px;white-space:normal;}',
      '.pvp-btns .btn svg{width:24px;height:24px;}',
      '.pvp-journal-link{display:flex;align-items:center;justify-content:center;gap:7px;width:100%;',
      '  margin-top:10px;padding:9px;border-radius:13px;border:2px solid rgba(255,255,255,.1);',
      '  background:rgba(0,0,0,.2);color:#cdd8ee;font:inherit;font-size:15px;font-weight:800;cursor:pointer;',
      '  min-height:52px;}',
      '.pvp-journal-link svg{width:22px;height:22px;}',
      '.recon-snow-row{display:flex;justify-content:center;margin-top:6px;}',
      '.recon-snow{min-height:40px;padding:0 12px;font-size:13px;border-radius:12px;}',
      '.recon-snow svg{width:18px;height:18px;}',
      '.pvp-snow-btn{min-height:32px;padding:0 8px;border-radius:10px;border:2px solid rgba(95,214,255,.35);',
      '  background:rgba(95,214,255,.12);color:#dff4ff;font:inherit;font-size:11.5px;font-weight:800;',
      '  cursor:pointer;display:inline-flex;align-items:center;gap:3px;white-space:nowrap;}',
      '.pvp-snow-btn svg{width:15px;height:15px;}',
      '.pvp-snow-btn:disabled{opacity:.55;cursor:default;}',
      '.pvp-snow-inbox{display:flex;flex-direction:column;gap:6px;padding:8px 9px;border-radius:13px;',
      '  margin:0 0 8px;background:linear-gradient(135deg,rgba(95,214,255,.12),rgba(255,255,255,.04));',
      '  border:2px solid rgba(95,214,255,.32);}',
      '.pvp-snow-inbox-head{display:flex;align-items:center;gap:6px;font-size:13px;color:#dff4ff;}',
      '.pvp-snow-inbox-head svg{width:18px;height:18px;flex:none;}',
      '.pvp-snow-inbox-head b{flex:1;}',
      '.pvp-snow-inbox-head span{font-size:11px;color:var(--dim);font-weight:800;}',
      '.pvp-snow-item{display:flex;align-items:center;gap:7px;padding:6px 7px;border-radius:11px;background:rgba(0,0,0,.2);}',
      '.pvp-snow-item-main{flex:1;min-width:0;line-height:1.2;}',
      '.pvp-snow-item-main b{display:block;font-size:13px;color:#fff;}',
      '.pvp-snow-item-main span{display:block;font-size:11px;color:var(--dim);}',
      '.pvp-snow-item .btn{min-height:36px;padding:0 9px;font-size:12px;}',

      '.pvp-jhead{display:flex;align-items:center;gap:8px;padding:9px 11px;border-radius:14px;',
      '  background:rgba(0,0,0,.22);margin-bottom:9px;font-size:13px;color:var(--dim);line-height:1.2;}',
      '.pvp-jhead svg{width:28px;height:28px;flex:none;}',
      '.pvp-jhead b{color:var(--text);font-size:17px;display:block;}',
      '.pvp-jhead .pvp-jcups{margin-left:auto;text-align:right;white-space:nowrap;color:#ffe9a8;font-weight:900;font-size:16px;line-height:1.05;}',
      '.pvp-jhead .pvp-jcups svg{width:18px;height:18px;vertical-align:-3px;margin-right:2px;}',
      '.pvp-jhead .pvp-jcups small{display:block;font-size:11px;color:var(--dim);font-weight:700;}',
      '.pvp-jlist{display:flex;flex-direction:column;gap:7px;}',
      '.pvp-battle{display:flex;align-items:center;gap:9px;padding:8px 10px;border-radius:14px;',
      '  background:rgba(0,0,0,.2);border-left:4px solid #54c96b;}',
      '.pvp-battle.pve{border-left-color:#7fb7ff;}',
      '.pvp-battle.loss{border-left-color:#e5533d;}',
      '.pvp-b-ico{width:38px;height:38px;flex:none;display:flex;align-items:center;justify-content:center;',
      '  border-radius:12px;background:rgba(0,0,0,.25);}',
      '.pvp-b-ico svg{width:24px;height:24px;}',
      '.pvp-b-main{flex:1;min-width:0;line-height:1.2;}',
      '.pvp-b-title{font-size:14.5px;font-weight:900;display:flex;align-items:center;gap:7px;flex-wrap:wrap;}',
      '.pvp-b-name{font-size:13.5px;font-weight:900;color:#f2f7ff;}',
      '.pvp-b-sub svg{width:15px;height:15px;vertical-align:-2px;margin-right:2px;}',
      '.pvp-b-type{font-size:11px;font-weight:800;padding:2px 6px;border-radius:999px;',
      '  background:rgba(84,201,107,.2);color:#b8f7c4;}',
      '.pvp-b-type.pve{background:rgba(127,183,255,.18);color:#cfe6ff;}',
      '.pvp-b-stars{color:#ffd257;letter-spacing:1px;font-size:15px;}',
      '.pvp-b-stars.bad{color:#ff9a88;}',
      '.pvp-b-sub{font-size:12px;color:#c9d6ee;margin-top:3px;white-space:nowrap;overflow:hidden;',
      '  text-overflow:ellipsis;}',
      '.pvp-b-sub .plus{color:#b8f7c4;font-weight:800;}',
      '.pvp-b-sub .minus{color:#ffb3a8;font-weight:800;}',
      '.pvp-b-date{flex:none;font-size:11px;color:var(--dim);text-align:right;line-height:1.2;}',
      '.pvp-empty{text-align:center;color:var(--dim);font-size:14.5px;line-height:1.35;padding:20px 8px;}',
      '#toast-root{z-index:130;}',
      '.pvp-empty svg{width:50px;height:50px;display:block;margin:0 auto 8px;opacity:.8;}',
      '@media (max-width:390px){',
      '  .pvp-loot{grid-template-columns:repeat(2,minmax(0,1fr));}',
      '  .pvp-btns .btn{font-size:14px;}',
      '}'
    ].join('\n'));
  }

  /* ================================================================
     Экран разведки
     ================================================================ */
  const RES = {
    gold: { name: 'золото', icon: 'gold' },
    elixir: { name: 'эфир', icon: 'elixir' },
    dark: { name: 'мрак', icon: 'dark' }
  };

  function airshipSplashHTML(text) {
    return [
      '<div class="pvp-splash" role="status" aria-live="polite">',
      '  <div class="pvp-sky-cloud c1"></div>',
      '  <div class="pvp-sky-cloud c2"></div>',
      '  <div class="pvp-sky-cloud c3"></div>',
      '  <svg class="pvp-airship" viewBox="0 0 180 110" aria-hidden="true">',
      '    <path d="M36 58c0-20 20-34 54-34s54 14 54 34c0 14-12 24-30 28H66c-18-4-30-14-30-28z" fill="#e9dcc0" stroke="#3b2b1e" stroke-width="3"/>',
      '    <path d="M64 26c-10 10-14 22-14 32 0 12 5 22 14 28" fill="none" stroke="#c45b3b" stroke-width="4" opacity=".8"/>',
      '    <path d="M118 26c10 10 14 22 14 32 0 12-5 22-14 28" fill="none" stroke="#c45b3b" stroke-width="4" opacity=".8"/>',
      '    <path d="M60 86h60l8 14H52z" fill="#8a5a2b" stroke="#3b2b1e" stroke-width="3" stroke-linejoin="round"/>',
      '    <rect x="70" y="72" width="16" height="14" rx="2" fill="#5b3a1e"/>',
      '    <path d="M128 90l20 7-20 7" fill="none" stroke="#dfe7f5" stroke-width="4" stroke-linecap="round"/>',
      '    <path d="M30 42l-18 6 18 6" fill="none" stroke="#3b2b1e" stroke-width="3" stroke-linecap="round"/>',
      '    <path d="M52 96l-8 11M108 96l8 11" stroke="#3b2b1e" stroke-width="3" stroke-linecap="round"/>',
      '  </svg>',
      '  <div class="pvp-splash-txt">' + esc(text || 'Дирижабль летит к базе…') + '</div>',
      '</div>'
    ].join('');
  }

  function delay(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  /* ================================================================
     Полноценная разведка: реальная база на движке боя + HUD-панель
     ================================================================ */
  const RECON_SPLASH_MS = 3500;

  function showFullSplash(text) {
    if (Sky.Airship && typeof Sky.Airship.show === 'function') {
      try { return Sky.Airship.show(text); } catch (e) { /* fallback ниже */ }
    }
    const el = document.createElement('div');
    el.className = 'recon-splash';
    el.innerHTML = airshipSplashHTML(text);
    document.body.appendChild(el);
    return {
      hide: function () { if (el.parentNode) el.parentNode.removeChild(el); },
      update: function (t) {
        const n = el.querySelector('.pvp-splash-txt');
        if (n) n.textContent = t;
      }
    };
  }

  function hideFullSplash(handle) {
    if (!handle) return;
    try {
      if (typeof handle.hide === 'function') handle.hide();
      else if (typeof Sky.Airship !== 'undefined' && Sky.Airship && typeof Sky.Airship.hide === 'function') Sky.Airship.hide();
    } catch (e) { /* ignore */ }
  }

  function reconParamsFor(entry) {
    const real = !!(entry.real && entry.opponent && entry.enemy);
    const params = {
      recon: true,
      th: entry.th,
      seed: entry.seed
    };
    if (real) params.enemy = entry.enemy;
    else params.match = entry.match;
    return params;
  }

  function reconLootText(entry) {
    const loot = entry.loot || {};
    const wind = (Sky.State && typeof Sky.State.wind === 'function') ? Sky.State.wind() : null;
    const mult = wind && Number(wind.loot) > 1 ? Number(wind.loot) : 1;
    const rows = ['gold', 'elixir', 'dark'].map(function (cur) {
      const base = Math.max(0, Math.round(Number(loot[cur]) || 0));
      return {
        cur: cur,
        name: cur === 'gold' ? 'Золото' : cur === 'elixir' ? 'Эфир' : 'Мрак',
        base: base,
        total: Math.max(0, Math.round(base * mult))
      };
    });
    return {
      rows: rows,
      wind: wind,
      mult: mult,
      pct: Math.max(0, Math.round((mult - 1) * 100))
    };
  }

  function trophyFormulaHTML(offer) {
    const n = normalizeOffer(offer);
    const one = trophyDelta(1, n);
    return '2–3★ <b>+' + n + '</b> · 1★ <b>+' + one + '</b> · поражение <b>−' +
      TROPHY_LOSS + '</b> · не ниже 0';
  }

  function reconRotationInfo(now) {
    const at = (typeof now === 'number' && isFinite(now)) ? now : Date.now();
    if (!rotationReady(at)) {
      const lim = rotationLimit(at);
      return { left: 0, limit: true, resetIn: lim.resetIn || 0 };
    }
    return { left: rotationLeft(), limit: false, resetIn: 0 };
  }

  function reconOverlayBody(entry, rotationInfo) {
    const offer = offerOf(entry);
    const lg = entry.league || leagueAt(entry.oppTrophies);
    const title = entry.opponent
      ? 'База «' + esc(entry.opponent.name) + '»'
      : esc(lg.name);
    const subtitle = (entry.opponent ? 'База игрока' : 'Соперник из лиги') +
      ' · ' + icon('cup') + ' ≈ ' + fmt(entry.oppTrophies) + ' ' + cupsWord(entry.oppTrophies);
    const opCos = (entry && entry.cosmetics) ||
      (entry && entry.opponent && entry.opponent.cosmetics) || {};
    const opCosHtml = ['title', 'badge', 'frame'].map(function (k) {
      const it = opCos && opCos[k];
      return (it && it.title) ? '<span>' + esc(String(it.title).slice(0, 40)) + '</span>' : '';
    }).join('');
    const windData = reconLootText(entry);
    const wind = windData.wind;
    const loot = windData.rows.map(function (r) {
      return '<div class="recon-loot-card">' + icon(r.cur) +
        '<span>' + r.name + '</span><b>' + fmt(r.total) + '</b></div>';
    }).join('');
    const facts = [
      ['home', 'Цитадель', 'Ур. ' + entry.th],
      ['shield', 'Оборона', entry.defenses + ' · стен ' + entry.walls],
      ['bomb', 'Ловушки', String(entry.traps)],
      ['move', 'Ветер', wind ? (wind.name + ' · ' + wind.text) : 'штиль']
    ].map(function (row) {
      return '<div class="recon-fact">' + icon(row[0]) +
        '<span>' + row[1] + '</span><b>' + row[2] + '</b></div>';
    }).join('');
    const windTag = windData.mult > 1
      ? '<span class="recon-wind-tag">ветер +' + windData.pct + '% учтён</span>'
      : '';
    const bonusNote = windData.mult > 1
      ? ' · ветер +' + windData.pct + '% уже в цифрах'
      : '';
    const info = rotationInfo || reconRotationInfo();
    const left = info.limit ? 0 : info.left;
    const nextLabel = info.limit
      ? 'через ' + formatLeft(info.resetIn)
      : 'осталось ' + left + '/' + ROTATE_LIMIT;
    const nextAria = info.limit
      ? 'Следующая недоступна: лимит прокруток, через ' + formatLeft(info.resetIn)
      : 'Следующая: осталось ' + left + '/' + ROTATE_LIMIT;
    const nextDisabled = info.limit ? ' disabled aria-disabled="true"' : '';
    return [
      '<div class="recon-top">',
      '  <button type="button" class="recon-back" data-recon-act="exit">' + icon('x') + '<span>Выход</span></button>',
      '  <div class="recon-title"><b>' + title + '</b><span>' + subtitle + '</span>' +
        (opCosHtml ? '<div class="recon-cosmetics">' + opCosHtml + '</div>' : '') + '</div>',
      '  <div class="recon-offer"><span class="recon-offer-val">' + icon('cup') + '+' + fmt(offer) +
        '</span><small>кубков за победу</small></div>',
      '</div>',
      '<div class="recon-bottom">',
      '  <div class="recon-loot-head">' + icon('gem') + '<span>Можно захватить</span>' + windTag + '</div>',
      '  <div class="recon-loot">' + loot + '</div>',
      '  <div class="recon-note">Берём до 20% каждого ресурса' + bonusNote +
        ' · потяни карту, чтобы осмотреть базу</div>',
      '  <div class="recon-facts">' + facts + '</div>',
      '  <div class="recon-trophy-note">Кубки: ' + trophyFormulaHTML(offer) + '</div>',
      '  <div class="recon-actions">',
      '    <button type="button" class="btn btn-green recon-attack" data-recon-act="attack">' +
        icon('swords') + '<span>Атаковать</span></button>',
      '    <button type="button" class="btn btn-primary recon-next-btn" data-recon-act="next"' +
        nextDisabled + ' aria-label="' + esc(nextAria) + '">' +
        '<span class="recon-next-row">' + icon('move') + '<span>Следующая</span></span>' +
        '<small class="recon-next-left" data-recon-next-left>' + esc(nextLabel) + '</small></button>',
      '  </div>',
      (entry.opponent && entry.opponent.token
        ? '  <div class="recon-snow-row"><button type="button" class="btn btn-dark recon-snow"' +
          ' data-recon-act="snow">' + icon('gift') + '<span>Снежок</span></button></div>'
        : ''),
      '</div>'
    ].join('');
  }

  let reconEntry = null;
  let reconBusy = false;
  let reconTimer = null;
  let reconFlight = null;
  let reconSceneToken = 0;
  let reconSplash = null;

  function sceneSnapshot() {
    return {
      name: (Sky.Scenes && Sky.Scenes.currentName) || null,
      token: reconSceneToken
    };
  }

  function sceneUnchanged(snap) {
    if (!snap) return true;
    if (snap.token !== reconSceneToken) return false;
    const cur = (Sky.Scenes && Sky.Scenes.currentName) || null;
    return cur === snap.name;
  }

  function stopReconTimer() {
    if (reconTimer) {
      try { clearInterval(reconTimer); } catch (e) { /* ignore */ }
      reconTimer = null;
    }
  }

  function removeReconOverlay() {
    stopReconTimer();
    const old = document.getElementById('recon-ui');
    if (old && old.parentNode) old.parentNode.removeChild(old);
  }

  function hideSplashTracked(handle) {
    if (!handle) return;
    if (handle.__reconHidden) return;
    try { handle.__reconHidden = true; } catch (e) { /* ignore */ }
    if (reconSplash === handle) reconSplash = null;
    hideFullSplash(handle);
  }

  function clearReconSplash() {
    const handle = reconSplash;
    reconSplash = null;
    if (handle) hideSplashTracked(handle);
  }

  function onReconSceneChanged(name) {
    reconSceneToken += 1;
    removeReconOverlay();
    clearReconSplash();
    reconBusy = false;
    reconFlight = null;
    if (name !== 'battle') {
      reconEntry = null;
      if (activeBattle) activeBattle = null;
    }
  }

  if (Sky.Bus && typeof Sky.Bus.on === 'function') {
    Sky.Bus.on('scene:changed', onReconSceneChanged);
  }

  function updateReconNextButton(root) {
    if (!root || !document.body) { stopReconTimer(); return; }
    if (typeof document.body.contains === 'function' && !document.body.contains(root)) {
      stopReconTimer();
      return;
    }
    const btn = root.querySelector ? root.querySelector('[data-recon-act="next"]') : null;
    const label = root.querySelector ? root.querySelector('[data-recon-next-left]') : null;
    if (!btn) return;
    const info = reconRotationInfo();
    if (info.limit) {
      const text = formatLeft(info.resetIn);
      btn.disabled = true;
      try { btn.setAttribute('aria-disabled', 'true'); } catch (e) { /* ignore */ }
      try {
        btn.setAttribute('aria-label', 'Следующая недоступна: лимит прокруток, через ' + text);
      } catch (e) { /* ignore */ }
      if (label) label.textContent = 'через ' + text;
    } else {
      const text = 'осталось ' + info.left + '/' + ROTATE_LIMIT;
      btn.disabled = false;
      try { btn.removeAttribute('aria-disabled'); } catch (e) { /* ignore */ }
      try { btn.setAttribute('aria-label', 'Следующая: ' + text); } catch (e) { /* ignore */ }
      if (label) label.textContent = text;
    }
  }

  function renderReconOverlay(entry) {
    removeReconOverlay();
    const el = document.createElement('div');
    el.id = 'recon-ui';
    el.className = 'recon-ui';
    el.innerHTML = reconOverlayBody(entry, reconRotationInfo());
    el.addEventListener('click', function (ev) {
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-recon-act]') : null;
      if (!btn) return;
      ev.preventDefault();
      ev.stopPropagation();
      const act = btn.getAttribute('data-recon-act');
      if (act === 'exit') {
        sfx('click');
        removeReconOverlay();
        clearReconSplash();
        reconEntry = null;
        activeBattle = null;
        if (Sky.Scenes && Sky.Scenes.go) Sky.Scenes.go('village');
        return;
      }
      if (act === 'attack') {
        if (reconBusy || !reconEntry) return;
        sfx('click');
        const entryToFight = reconEntry;
        removeReconOverlay();
        start(entryToFight);
        return;
      }
      if (act === 'snow') {
        const SB = Sky.Snowball;
        const ent = reconEntry;
        const token = ent && ent.opponent && ent.opponent.token ? String(ent.opponent.token) : '';
        if (!SB || typeof SB.send !== 'function' || !token) {
          toast('Снежки сейчас недоступны', 'bad', '#i-lock');
          return;
        }
        sfx('click');
        btn.disabled = true;
        try { btn.setAttribute('aria-disabled', 'true'); } catch (e) { /* ignore */ }
        Promise.resolve(SB.send(token, 'snow', { source: 'recon' })).then(function (r) {
          if (r && r.ok) {
            sfx('gem');
            toast(r.duplicate ? 'Снежок этому сопернику уже отправлен сегодня'
              : 'Снежок отправлен!', 'good', '#i-gift');
          } else {
            btn.disabled = false;
            try { btn.removeAttribute('aria-disabled'); } catch (e) { /* ignore */ }
            toast((SB.errorText && SB.errorText(r && r.error)) || 'Не удалось отправить снежок', 'bad', '#i-x');
          }
        }, function () {
          btn.disabled = false;
          toast('Нет связи — снежок не отправлен', 'bad', '#i-x');
        });
        return;
      }
      if (act === 'next') {
        if (reconBusy) return;
        const info = reconRotationInfo();
        if (info.limit) {
          sfx('error');
          updateReconNextButton(el);
          toast('Лимит прокруток — новые базы через ' + formatLeft(info.resetIn), 'bad', '#i-clock');
          return;
        }
        reconBusy = true;
        const snap = sceneSnapshot();
        const splash = showFullSplash('Дирижабль летит к следующей базе…');
        reconSplash = splash;
        const started = Date.now();
        (async function () {
          let res = null;
          try { res = await nextAsync({ th: playerTH(), trophies: playerTrophies() }); }
          catch (e) { res = null; }
          const rest = RECON_SPLASH_MS - (Date.now() - started);
          if (rest > 0) await delay(rest);
          hideSplashTracked(splash);
          const sameOverlay = document.getElementById('recon-ui') === el;
          if (!sceneUnchanged(snap) || !sameOverlay) {
            reconBusy = false;
            return;
          }
          reconBusy = false;
          if (!res || !res.ok) {
            sfx('error');
            if (res && res.reason === 'limit') {
              toast('Лимит прокруток — новые базы через ' +
                formatLeft(res.resetIn || 0), 'bad', '#i-clock');
              updateReconNextButton(el);
            } else {
              toast('Новые базы появятся чуть позже', 'bad', '#i-clock');
            }
            return;
          }
          sfx('click');
          openReconScene(res.entry);
        })();
      }
    });
    document.body.appendChild(el);
    stopReconTimer();
    reconTimer = setInterval(function () { updateReconNextButton(el); }, 1000);
  }

  function openReconScene(entry) {
    reconEntry = entry;
    currentEntry = entry;
    if (Sky.Battle && typeof Sky.Battle.start === 'function') {
      activeBattle = null;
      Sky.Battle.start(reconParamsFor(entry));
      renderReconOverlay(entry);
    } else {
      /* Совсем старый клиент без сцены боя — сразу в бой. */
      start(entry);
    }
  }

  async function openReconInner(opts, snap) {
    opts = opts || {};
    let entry = opts.entry || null;
    let splash = null;
    try {
      if (entry) {
        if (!sceneUnchanged(snap)) return null;
      } else {
        splash = showFullSplash('Дирижабль летит к базе…');
        reconSplash = splash;
        const started = Date.now();
        try { entry = await fetchOpponentEntry(); } catch (e) { entry = null; }
        if (!entry) entry = candidate(opts);
        const rest = RECON_SPLASH_MS - (Date.now() - started);
        if (rest > 0) await delay(rest);
        if (!sceneUnchanged(snap)) return null;
        hideSplashTracked(splash);
        splash = null;
      }
      if (!entry) return null;
      if (!sceneUnchanged(snap)) return null;
      openReconScene(entry);
      return document.getElementById('recon-ui');
    } finally {
      if (splash) hideSplashTracked(splash);
    }
  }

  /* Разведка не должна ронять игру: при любой неожиданной ошибке —
     обычный AI-бой без отчёта. Single-flight: повторный вызов во время
     ожидания возвращает тот же promise и не открывает вторую разведку. */
  function openRecon(opts) {
    if (reconFlight) return reconFlight;
    const snap = sceneSnapshot();
    const task = (async function () {
      try {
        return await openReconInner(opts, snap);
      } catch (e) {
        console.warn('[pvp] разведка', e);
        if (sceneUnchanged(snap)) {
          try {
            start((opts && opts.entry) || candidate(opts));
          } catch (e2) { /* ignore */ }
        }
        return null;
      }
    })();
    reconFlight = task;
    const clear = function () { if (reconFlight === task) reconFlight = null; };
    task.then(clear, clear);
    return task;
  }

  /* ================================================================
     Журнал боёв (итоги, без реплеев)
     ================================================================ */
  function starsText(n) {
    n = Math.max(0, Math.min(3, Math.floor(n || 0)));
    return '★'.repeat(n) + '☆'.repeat(3 - n);
  }

  function lootLine(loot, trophies) {
    const parts = [];
    if (loot) {
      for (const cur of ['gold', 'elixir', 'dark']) {
        const v = Math.max(0, Math.round(loot[cur] || 0));
        if (v > 0) parts.push('<span class="plus">+' + fmt(v) + '</span> ' + RES[cur].name);
      }
    }
    if (trophies) {
      parts.push('<span class="' + (trophies > 0 ? 'plus' : 'minus') + '">' +
        icon('cup') + (trophies > 0 ? '+' : '') + trophies + '</span> кубков');
    }
    return parts.length ? parts.join(' · ') : 'без лута';
  }

  function pveFlagSvg() {
    return [
      '<svg viewBox="0 0 48 48" aria-hidden="true">',
      '<path d="M13 5v39" stroke="#20304d" stroke-width="7" stroke-linecap="round"/>',
      '<path d="M16 7h24l-6.5 9.5L40 26H16z" fill="#54c96b" stroke="#1d6b30" stroke-width="3" stroke-linejoin="round"/>',
      '<path d="M19 10h15" stroke="#c9ffd5" stroke-width="2.4" stroke-linecap="round" opacity=".85"/>',
      '</svg>'
    ].join('');
  }

  function pveLevelLabel(id) {
    const n = Number(id);
    if (!isFinite(n)) return '';
    const rid = Math.round(n);
    try {
      let lv = null;
      if (Sky.PveData && Sky.PveData.levels) lv = Sky.PveData.levels[rid] || null;
      if (!lv && Sky.Pve && Sky.Pve.levels) lv = Sky.Pve.levels[rid] || null;
      if (!lv && Sky.PveData && Array.isArray(Sky.PveData.list)) {
        for (let i = 0; i < Sky.PveData.list.length; i++) {
          if (Sky.PveData.list[i] && Sky.PveData.list[i].id === rid) { lv = Sky.PveData.list[i]; break; }
        }
      }
      if (lv) {
        const parts = [];
        if (lv.regionName) parts.push(lv.regionName);
        if (lv.name) parts.push(lv.name);
        else parts.push('Уровень ' + rid);
        return parts.join(' · ');
      }
    } catch (e) { /* fallback ниже */ }
    return 'Уровень ' + rid;
  }

  function rowTitle(row, type) {
    if (type === 'pve') {
      if (row && row.levelName) return String(row.levelName);
      if (row && row.pveId != null) {
        const label = pveLevelLabel(row.pveId);
        if (label) return label;
      }
      return 'Поход';
    }
    if (row && row.opponentName) return 'База «' + String(row.opponentName) + '»';
    return 'Бой на арене';
  }

  function whenText(at) {
    if (!at) return '';
    try {
      const d = new Date(at);
      const now = new Date();
      const sameDay = d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      if (sameDay) return 'сегодня<br>' + hh + ':' + mm;
      const dd = String(d.getDate()).padStart(2, '0');
      const mo = String(d.getMonth() + 1).padStart(2, '0');
      return dd + '.' + mo + '<br>' + hh + ':' + mm;
    } catch (e) { return ''; }
  }

  function battleRowHTML(row) {
    const type = row && row.type === 'pve' ? 'pve' : 'pvp';
    const stars = Math.max(0, Math.min(3, Math.floor((row && row.stars) || 0)));
    const bad = stars === 0;
    const name = rowTitle(row, type);
    const age = Date.now() - Number((row && row.at) || 0);
    const snowToken = (type === 'pvp' && row && row.opponentToken &&
      age >= 0 && age < 7 * 24 * 3600 * 1000) ? String(row.opponentToken) : '';
    const snowBtn = snowToken
      ? '<button type="button" class="pvp-snow-btn" data-pvp-snow="' + esc(snowToken) +
        '" data-pvp-snow-source="journal">' + icon('gift') + '<span>Снежок</span></button>'
      : '';
    return [
      '<div class="pvp-battle ' + type + (bad ? ' loss' : '') + '">',
      '  <span class="pvp-b-ico">' + (type === 'pve' ? pveFlagSvg() : icon('swords')) + '</span>',
      '  <span class="pvp-b-main">',
      '    <div class="pvp-b-title">' +
        '<span class="pvp-b-type ' + type + '">' + (type === 'pve' ? 'Поход' : 'Арена') + '</span>' +
        (name ? '<span class="pvp-b-name">' + esc(name) + '</span>' : '') +
        '<span class="pvp-b-stars' + (bad ? ' bad' : '') + '">' + starsText(stars) + '</span>' +
        '<span style="color:var(--dim);font-weight:800">' + Math.round((row && row.percent) || 0) + '%</span>' +
      '</div>',
      '    <div class="pvp-b-sub">' + lootLine(row && row.loot, row && row.trophies) + '</div>',
      snowBtn ? '    <div class="pvp-b-snow">' + snowBtn + '</div>' : '',
      '  </span>',
      '  <span class="pvp-b-date">' + whenText(row && row.at) + '</span>',
      '</div>'
    ].join('');
  }

  function journalSnowInboxHTML() {
    const SB = Sky.Snowball;
    if (!SB || typeof SB.state !== 'function') return '';
    const st = SB.state();
    if (!st) return '';
    const items = Array.isArray(st.items) ? st.items : [];
    const gem = st.gem || {};
    const canClaim = gem.claimable === true && !!gem.key;
    if (!items.length && !canClaim) return '';
    const kindLabel = function (k) {
      return k === 'star' ? 'Снежная звезда' : (k === 'frost' ? 'Морозный привет' : 'Снежок');
    };
    const rows = items.map(function (it) {
      return '<div class="pvp-snow-item"><div class="pvp-snow-item-main"><b>' +
        esc(kindLabel(it.kind)) + '</b><span>от ' + esc(it.from) + '</span></div>' +
        '<button type="button" class="btn btn-green" data-pvp-snow-open="' + esc(it.id) + '">' +
        icon('gift') + '<span>Открыть</span></button></div>';
    }).join('');
    const gemHtml = canClaim
      ? '<button type="button" class="btn btn-primary" data-pvp-snow-claim="1">' +
        icon('gem') + '<span>Забрать +1 алмаз</span></button>' : '';
    return '<div class="pvp-snow-inbox"><div class="pvp-snow-inbox-head">' + icon('gift') +
      '<b>Снежки от соперников</b><span>' + items.length + ' / ' + (st.limit || 10) + '</span></div>' +
      rows + gemHtml + '</div>';
  }

  function journalHeadHTML() {
    const prog = Sky.Leagues ? Sky.Leagues.progress(playerTrophies()) : null;
    const lg = prog ? prog.league : null;
    const color = (lg && lg.color) || '#7bd389';
    const sub = prog
      ? (prog.max
        ? 'Высшая лига'
        : 'До лиги «' + esc(prog.next.name) + '» — ещё ' +
          fmt(prog.left) + ' ' + cupsWord(prog.left))
      : 'Кубки за победы на арене';
    const head = [
      '<div class="pvp-jhead" style="border-left:5px solid ' + color + '">' + icon('cup'),
      '<div><b>' + esc(lg ? lg.name : 'Кубки') + '</b>' + sub + '</div>',
      '<div class="pvp-jcups">' + icon('cup') + fmt(playerTrophies()) +
        '<small>кубков</small></div>',
      '</div>'
    ].join('');
    const shield = shieldLeft();
    if (shield > 0) {
      return head +
        '<div class="pvp-shield-row" style="margin-bottom:9px">' + icon('shield') +
        '<div><b>Щит предков</b><br>Бури не придут ещё ' + formatLeft(shield) + '</div></div>';
    }
    return head;
  }

  function journalHTML() {
    const g = game();
    const list = g && Array.isArray(g.attackLog) ? g.attackLog : [];
    const inbox = journalSnowInboxHTML();
    if (!list.length) {
      return journalHeadHTML() + inbox +
        '<div class="pvp-empty">' + icon('swords') +
        'Сыграй бой — итоги появятся здесь</div>';
    }
    return journalHeadHTML() + inbox +
      '<div class="pvp-jlist">' + list.map(battleRowHTML).join('') + '</div>';
  }

  function onJournalClick(ev, body) {
    const t = ev.target && ev.target.closest ? ev.target : null;
    if (!t) return;
    const rerender = function () {
      if (body && body.isConnected !== false) body.innerHTML = journalHTML();
    };
    const snowBtn = t.closest('[data-pvp-snow]');
    if (snowBtn) {
      ev.preventDefault();
      ev.stopPropagation();
      const SB = Sky.Snowball;
      if (!SB || typeof SB.send !== 'function') {
        toast('Снежки сейчас недоступны', 'bad', '#i-lock');
        return;
      }
      sfx('click');
      Promise.resolve(SB.send(snowBtn.getAttribute('data-pvp-snow') || '', 'snow',
        { source: 'journal' })).then(function (r) {
        if (r && r.ok) {
          sfx('gem');
          toast(r.duplicate ? 'Снежок этому сопернику уже отправлен сегодня'
            : 'Снежок отправлен!', 'good', '#i-gift');
          snowBtn.disabled = true;
          try { snowBtn.setAttribute('aria-disabled', 'true'); } catch (e) { /* ignore */ }
        } else {
          toast((SB.errorText && SB.errorText(r && r.error)) || 'Не удалось отправить снежок', 'bad', '#i-x');
        }
      }, function () { toast('Нет связи — снежок не отправлен', 'bad', '#i-x'); });
      return;
    }
    const openBtn = t.closest('[data-pvp-snow-open]');
    if (openBtn) {
      ev.preventDefault();
      ev.stopPropagation();
      const SB = Sky.Snowball;
      if (!SB || typeof SB.open !== 'function') return;
      sfx('click');
      Promise.resolve(SB.open(openBtn.getAttribute('data-pvp-snow-open') || '')).then(function (r) {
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
    const claimBtn = t.closest('[data-pvp-snow-claim]');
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
    }
  }

  function openJournal() {
    if (!UI.modal) return null;
    if (!game()) {
      toast('Журнал загружается…', 'bad', '#i-swords');
      return null;
    }
    sfx('open');
    const panel = UI.modal({
      title: 'Журнал боёв',
      icon: '#i-swords',
      bodyHTML: journalHTML(),
      actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }],
      dismissible: true
    });
    if (panel) {
      try {
        const body = panel.querySelector('.modal-body');
        if (body) {
          body.addEventListener('click', function (ev) {
            onJournalClick(ev, body);
          });
          if (Sky.Snowball && typeof Sky.Snowball.refresh === 'function') {
            Promise.resolve(Sky.Snowball.refresh({ force: true })).then(function () {
              if (body.isConnected !== false) body.innerHTML = journalHTML();
            }, function () { /* офлайн — тихо */ });
          }
        }
      } catch (e) { /* ignore */ }
    }
    return panel;
  }

  /* ================================================================
     Экспорт
     ================================================================ */
  Sky.Pvp = {
    ROTATE_LIMIT: ROTATE_LIMIT,
    ROTATE_WINDOW_MS: ROTATE_WINDOW_MS,
    candidate: candidate,
    next: next,
    nextAsync: nextAsync,
    start: start,
    startRevenge: startRevenge,
    onBattleFinished: onBattleFinished,
    opponentEntry: opponentEntry,
    _enemyFromOpponent: enemyFromOpponent,
    openRecon: openRecon,
    openJournal: openJournal,
    resetRotation: resetRotation,
    rotationLeft: rotationLeft,
    rotationInfo: reconRotationInfo,
    formatLeft: formatLeft,
    shieldLeft: shieldLeft,
    trophyDelta: trophyDelta,
    trophyLoss: TROPHY_LOSS,
    normalOffer: normalizeOffer,
    offerOf: offerOf,
    current: function () { return currentEntry; },
    _reconOverlayBody: reconOverlayBody,
    _reconLootText: reconLootText,
    _battleRowHTML: battleRowHTML,
    _journalHTML: journalHTML,
    _activeBattle: function () { return activeBattle; },
    _outboxRead: outboxRead,
    _outboxWrite: outboxWrite,
    _outboxPush: outboxPush,
    _outboxDrop: outboxDrop,
    _outboxFlush: flushOutbox,
    _outboxBusy: function () { return outboxBusy; },
    _outboxMax: OUTBOX_MAX,
    _reconcileLoot: reconcileLoot
  };

  function outboxFlushSafe() {
    try { flushOutbox(); } catch (e) { /* ignore */ }
  }
  if (Sky.Bus && typeof Sky.Bus.on === 'function') {
    Sky.Bus.on('scene:changed', function () {
      try { if (typeof setTimeout === 'function') setTimeout(flushOutbox, 0); } catch (e) { /* ignore */ }
    });
  }
  /* Повтор отложенных отчётов: при возврате сети/фокуса/видимости и по
     таймеру. Все обработчики безопасны в среде без DOM (тесты/vm). */
  try {
    if (typeof window !== 'undefined' && window && typeof window.addEventListener === 'function') {
      window.addEventListener('online', outboxFlushSafe);
      window.addEventListener('focus', outboxFlushSafe);
    }
  } catch (e) { /* ignore */ }
  try {
    if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', function () {
        try { if (!document.hidden) outboxFlushSafe(); } catch (e) { /* ignore */ }
      });
    }
  } catch (e) { /* ignore */ }
  try {
    if (typeof setInterval === 'function') setInterval(outboxFlushSafe, OUTBOX_RETRY_MS);
  } catch (e) { /* ignore */ }
  try { if (typeof setTimeout === 'function') setTimeout(flushOutbox, 0); } catch (e) { /* ignore */ }
  ensureResultHook();
})();
