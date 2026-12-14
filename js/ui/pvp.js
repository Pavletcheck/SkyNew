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
    { id: 'meadows', name: 'Зелёные луга', min: 0, color: '#7bd389' },
    { id: 'cliffs', name: 'Ветряные скалы', min: 400, color: '#8fc7e8' },
    { id: 'storms', name: 'Грозовые острова', min: 1000, color: '#a78bfa' },
    { id: 'sky', name: 'Небесная лига', min: 1800, color: '#ffd257' },
    { id: 'legend', name: 'Легенды небес', min: 3000, color: '#ff9a88' }
  ];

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
      trophyOffer: match.trophyOffer || sum.trophyOffer || enemy.trophyOffer || 20,
      oppTrophies: match.trophies,
      league: leagueAt(match.trophies)
    };
  }

  /* ================================================================
     Реальные соперники из облака
     ================================================================ */
  const REAL_LOOT_SHARE = (Sky.Config && Sky.Config.LOOT_PERCENT > 0)
    ? Sky.Config.LOOT_PERCENT : 0.2;

  /* Текущий бой: только для реального соперника, чтобы отчёт ушёл ровно
     один раз и только за настоящую базу. Для AI здесь null. */
  let activeBattle = null;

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
      if (b.type === 'townhall') {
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

    return {
      th: thLevel,
      seed: (Math.random() * 0x7fffffff) >>> 0,
      size: N,
      buildings: buildings,
      walls: walls,
      traps: traps,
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
        name: String(op.name || 'Игрок')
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
      trophyOffer: enemy.trophyOffer,
      oppTrophies: oppTrophies,
      league: leagueAt(oppTrophies),
      opponent: enemy.owner,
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
    entry = entry || currentEntry || candidate();
    currentEntry = entry;
    const real = !!(entry.real && entry.opponent && entry.enemy);
    /* Тихий час: своя атака снимает ночную тишину до конца окна. */
    try {
      if (Sky.State && Sky.State.breakQuiet && Sky.State.breakQuiet()) {
        toast('Тихий час прерван — база снова открыта для бурь', 'bad', '#i-shield');
      }
    } catch (e) { /* ignore */ }
    const params = {
      th: entry.th,
      seed: entry.seed,
      match: real ? null : entry.match
    };
    activeBattle = null;
    if (real) {
      params.enemy = entry.enemy;
      const opponentToken = String(entry.opponent.token || entry.opponent.key || '');
      activeBattle = {
        opponentToken: opponentToken,
        name: String(entry.opponent.name || 'Игрок'),
        attackId: newAttackId(),
        revengeId: entry.revengeId || 0,
        reported: false
      };
      params.pvp = {
        opponentToken: activeBattle.opponentToken,
        name: activeBattle.name,
        attackId: activeBattle.attackId
      };
    }
    if (Sky.Battle && typeof Sky.Battle.start === 'function') Sky.Battle.start(params);
    else if (Sky.Scenes && Sky.Scenes.go) Sky.Scenes.go('battle', params);
    // Новая серия прокруток после реального боя.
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

  /* Сервер — источник истины по луту. Если он списал меньше, чем игрок
     получил локально (или отказал из-за щита), лишнее списываем обратно:
     начислять больше реально отнятого нельзя. */
  function reconcileLoot(payload, response) {
    const g = game();
    if (!g || !response) return;
    /* duplicate — этот attackId уже был учтён предыдущим отчётом. */
    if (response.ok && response.duplicate) return;

    const local = (payload && payload.loot) || {};
    const allowed = response.ok ? response.loss : { gold: 0, elixir: 0, dark: 0 };
    const extra = { gold: 0, elixir: 0, dark: 0 };
    for (let i = 0; i < CURRENCIES.length; i++) {
      const cur = CURRENCIES[i];
      const got = Math.max(0, Math.round(Number(local[cur]) || 0));
      const serverLoss = Math.max(0, Math.round(Number(allowed && allowed[cur]) || 0));
      extra[cur] = Math.max(0, got - serverLoss);
    }
    const taken = takeBackResources(extra);
    if (taken.gold || taken.elixir || taken.dark) {
      const entry = Array.isArray(g.attackLog) ? g.attackLog[0] : null;
      if (entry && entry.loot) {
        for (let i = 0; i < CURRENCIES.length; i++) {
          const cur = CURRENCIES[i];
          entry.loot[cur] = Math.max(0, Math.round(Number(entry.loot[cur]) || 0) - taken[cur]);
        }
        try { if (Sky.State && Sky.State.changed) Sky.State.changed(); } catch (e) { /* ignore */ }
      }
    }
    if (!response.ok) {
      if (response.error === 'shielded') {
        toast('База под щитом — лут не начислен', 'bad', '#i-shield');
      } else if (response.error === 'not_found') {
        toast('База уже недоступна — лут не начислен', 'bad', '#i-shield');
      }
    }
  }

  /* Бой завершён (вызывает js/battle/battle.js ровно один раз).
     Отчёт защитнику уходит только за реальную облачную базу. */
  function onBattleFinished(res) {
    const b = activeBattle;
    if (!b || b.reported) return false;
    if (!b.opponentToken || !b.attackId) return false;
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
    if (!P || typeof P.reportPvpResult !== 'function') return false;
    try {
      const pending = P.reportPvpResult(payload);
      if (pending && typeof pending.then === 'function') {
        pending.then(function (response) {
          try { reconcileLoot(payload, response); } catch (e) { /* ignore */ }
        }, function () { /* тихо: офлайн, лут уже применён локально */ });
      }
      return true;
    } catch (e) {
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
    let data = null;
    try { data = await P.pvpTarget(record.attackerToken); } catch (e) { data = null; }
    if (!data || !data.opponent) {
      toast('Ответная буря недоступна: база уже сменилась', 'bad', '#i-shield');
      return null;
    }
    let entry = null;
    try {
      entry = opponentEntry({ opponent: data.opponent, opponentToken: data.opponentToken });
    } catch (e) { entry = null; }
    if (!entry) {
      toast('Не удалось загрузить базу обидчика', 'bad', '#i-x');
      return null;
    }
    entry.revengeId = Math.max(1, Math.floor(Number(data.revengeId) || 0));
    entry.revenge = true;
    /* Ответная буря даёт половину обычного лута. */
    for (let i = 0; i < CURRENCIES.length; i++) {
      const cur = CURRENCIES[i];
      if (entry.enemy && entry.enemy.loot) {
        entry.enemy.loot[cur] = Math.max(0, Math.floor((Number(entry.enemy.loot[cur]) || 0) * 0.5));
      }
      if (entry.loot) {
        entry.loot[cur] = Math.max(0, Math.floor((Number(entry.loot[cur]) || 0) * 0.5));
      }
    }
    try { if (UI.closeModal) UI.closeModal(); } catch (e) { /* ignore */ }
    /* Локально помечаем запись, чтобы кнопка не предлагала ответ второй раз. */
    try {
      record.revengeUsed = true;
      if (Sky.State && Sky.State.changed) Sky.State.changed();
    } catch (e) { /* ignore */ }
    return start(entry);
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
      '.recon-ui{position:fixed;inset:0;z-index:70;pointer-events:none;display:flex;flex-direction:column;',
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
      '.recon-note{font-size:11px;color:var(--dim);line-height:1.3;margin:6px 0 7px;}',
      '.recon-facts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;margin-bottom:8px;}',
      '.recon-fact{display:flex;flex-direction:column;align-items:center;text-align:center;gap:2px;',
      '  padding:5px 3px;border-radius:11px;background:rgba(0,0,0,.2);min-width:0;}',
      '.recon-fact svg{width:19px;height:19px;}',
      '.recon-fact span{font-size:10px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;}',
      '.recon-fact b{font-size:11.5px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;}',
      '.recon-actions{display:grid;grid-template-columns:1.2fr 1fr;gap:7px;}',
      '.recon-actions .btn{min-height:54px;font-size:16px;white-space:nowrap;}',
      '.recon-actions .btn svg{width:22px;height:22px;}',
      '.recon-splash{position:fixed;inset:0;z-index:90;display:flex;align-items:center;justify-content:center;',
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
      '  background:rgba(0,0,0,.2);color:#cdd8ee;font:inherit;font-size:14px;font-weight:800;cursor:pointer;}',
      '.pvp-journal-link svg{width:22px;height:22px;}',

      '.pvp-jhead{display:flex;align-items:center;gap:8px;padding:9px 11px;border-radius:14px;',
      '  background:rgba(0,0,0,.22);margin-bottom:9px;font-size:13px;color:var(--dim);line-height:1.2;}',
      '.pvp-jhead svg{width:28px;height:28px;flex:none;}',
      '.pvp-jhead b{color:var(--text);font-size:17px;display:block;}',
      '.pvp-jhead .pvp-jcups{margin-left:auto;text-align:right;white-space:nowrap;color:#ffe9a8;font-weight:900;font-size:16px;}',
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
      '.pvp-empty{text-align:center;color:var(--dim);font-size:14px;line-height:1.35;padding:20px 8px;}',
      '.pvp-empty svg{width:50px;height:50px;display:block;margin:0 auto 8px;opacity:.8;}',
      '@media (max-width:390px){',
      '  .pvp-loot{grid-template-columns:repeat(2,minmax(0,1fr));}',
      '  .pvp-btns .btn{font-size:14px;}',
      '}'
    ].join('\n'));
  }

  /* ================================================================
     Мини-схема базы для разведки
     ================================================================ */
  function drawBase(canvas, enemy) {
    if (!canvas || !canvas.getContext || !enemy) return;
    const N = enemy.size || (Sky.Config && Sky.Config.GRID) || 44;
    const cell = Math.max(5, Math.floor(360 / N));
    const px = N * cell;
    canvas.width = px;
    canvas.height = px;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#1e2c45';
    ctx.fillRect(0, 0, px, px);
    ctx.strokeStyle = 'rgba(255,255,255,.045)';
    ctx.lineWidth = 1;
    for (let i = 1; i < N; i += 4) {
      ctx.beginPath();
      ctx.moveTo(i * cell + 0.5, 0);
      ctx.lineTo(i * cell + 0.5, px);
      ctx.moveTo(0, i * cell + 0.5);
      ctx.lineTo(px, i * cell + 0.5);
      ctx.stroke();
    }

    const list = Array.isArray(enemy.buildings) ? enemy.buildings : [];
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (!b) continue;
      const w = Math.max(1, b.w || 1);
      const h = Math.max(1, b.h || 1);
      const x = (b.x || 0) * cell;
      const y = (b.y || 0) * cell;
      if (b.wall) {
        ctx.fillStyle = '#93a2b8';
        ctx.fillRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
        continue;
      }
      const isTH = b.type === 'townhall';
      const isDef = b.def && b.def.category === 'defense';
      const isStore = b.def && b.def.category === 'storage';
      ctx.fillStyle = isTH ? '#f6c945' : ((b.def && b.def.color) || '#8fb3e0');
      ctx.fillRect(x + 1, y + 1, Math.max(2, w * cell - 2), Math.max(2, h * cell - 2));
      if (isTH) {
        ctx.strokeStyle = '#fff3c4';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, Math.max(2, w * cell - 2), Math.max(2, h * cell - 2));
      } else if (isDef) {
        ctx.fillStyle = 'rgba(229,83,61,.85)';
        ctx.fillRect(x + w * cell - 4, y + 1, 3, 3);
      } else if (isStore) {
        ctx.fillStyle = 'rgba(84,201,107,.9)';
        ctx.fillRect(x + 2, y + 2, 3, 3);
      }
    }

    const traps = Array.isArray(enemy.traps) ? enemy.traps : [];
    ctx.fillStyle = 'rgba(255,120,90,.9)';
    for (let i = 0; i < traps.length; i++) {
      const t = traps[i];
      if (!t) continue;
      ctx.fillRect((t.x || 0) * cell + cell / 2 - 1.5, (t.y || 0) * cell + cell / 2 - 1.5, 3, 3);
    }
  }

  /* ================================================================
     Экран разведки
     ================================================================ */
  const RES = {
    gold: { name: 'золото', icon: 'gold' },
    elixir: { name: 'эфир', icon: 'elixir' },
    dark: { name: 'мрак', icon: 'dark' }
  };

  function lootHTML(loot, wind) {
    const parts = [];
    for (const cur of ['gold', 'elixir', 'dark']) {
      parts.push(
        '<div class="pvp-fact">' + icon(RES[cur].icon) +
        '<div><span>' + RES[cur].name + '</span><b>' + fmt((loot && loot[cur]) || 0) + '</b></div></div>'
      );
    }
    const bonus = wind && wind.loot > 1
      ? ' Ветер даёт +' + Math.round((wind.loot - 1) * 100) + '% к добыче.'
      : '';
    return [
      '<div class="pvp-loot-head">' +
        icon('gem') + '<span>Можно захватить</span></div>',
      '<div class="pvp-loot">' + parts.join('') + '</div>',
      '<div class="pvp-loot-note">Склады противника: берём не больше 20% каждого ресурса.' +
        bonus + '</div>'
    ].join('');
  }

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

  function playerProgressHTML() {
    if (!Sky.Leagues) return '';
    const prog = Sky.Leagues.progress(playerTrophies());
    const nextLine = prog.max
      ? 'Высшая лига — выше только звёзды'
      : 'До «' + esc(prog.next.name) + '»: <b>' + fmt(prog.left) + '</b> кубков';
    return [
      '<div class="pvp-progress">',
      '  <div>Твоя лига: <b>' + esc(prog.league.name) + '</b> · ' + fmt(prog.trophies) + ' кубков</div>',
      '  <span class="bar"><i style="width:' + prog.pct + '%"></i></span>',
      '  <div>' + nextLine + '</div>',
      '</div>'
    ].join('');
  }

  function reconHTML(entry) {
    const lg = entry.league || leagueAt(entry.oppTrophies);
    const color = lg.color || '#7bd389';
    const title = entry.opponent ? 'База «' + esc(entry.opponent.name) + '»' : esc(lg.name);
    const subtitle = (entry.opponent ? 'Реальная база' : 'Лига соперника') +
      ' · ≈ ' + fmt(entry.oppTrophies) + ' кубков';
    const wind = (Sky.State && Sky.State.wind) ? Sky.State.wind() : null;
    const stats = [
      ['home', 'Цитадель', 'TH ' + entry.th],
      ['star', 'Кубки соперника', '≈ ' + fmt(entry.oppTrophies)],
      ['shield', 'Оборона и стены', entry.defenses + ' обороны · ' + entry.walls + ' стен'],
      ['bomb', 'Ловушки', String(entry.traps)],
      ['move', 'Ветер', wind ? (wind.name + ' · ' + wind.text) : 'штиль']
    ].map(function (row) {
      return '<div class="pvp-fact">' + icon(row[0]) +
        '<div><span>' + row[1] + '</span><b>' + row[2] + '</b></div></div>';
    }).join('');

    const legend = [
      ['gold', 'Цитадель'],
      ['x', 'Оборона'],
      ['shield', 'Склады'],
      ['move', 'Стены и ловушки']
    ].map(function (row) {
      return '<span class="pvp-legend-item">' + icon(row[0]) + '<small>' + row[1] + '</small></span>';
    }).join('');

    return [
      '<div class="pvp-league-strip" style="--lg:' + color + '">',
      '  <span class="pvp-lg-ico">' + icon('shield') + '</span>',
      '  <span class="pvp-league-main"><b>' + title + '</b>',
      '    <span>' + subtitle + '</span></span>',
      '  <span class="pvp-offer">+' + fmt(entry.trophyOffer) + '<small>за победу</small></span>',
      '</div>',
      '<div class="pvp-map-wrap">',
      '  <canvas class="pvp-map" data-pvp-map aria-label="Схема базы соперника"></canvas>',
      '  <div class="pvp-map-tag">Схема базы</div>',
      '</div>',
      '<div class="pvp-legend">' + legend + '</div>',
      '<div class="pvp-facts">' + stats + '</div>',
      lootHTML(entry.loot, wind),
      playerProgressHTML(),
      '<div class="pvp-hint">Прокруток осталось: ' + rotationLeft() + ' из ' + ROTATE_LIMIT + '</div>',
      '<div class="pvp-btns">',
      '  <button type="button" class="btn btn-green pvp-attack" data-pvp-act="attack">' +
        icon('swords') + '<span>Атаковать</span></button>',
      '  <button type="button" class="btn btn-primary" data-pvp-act="next">' +
        icon('move') + '<span>Следующая</span></button>',
      '  <button type="button" class="btn btn-dark" data-pvp-act="back">' +
        icon('x') + '<span>Выход</span></button>',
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

  function removeReconOverlay() {
    const old = document.getElementById('recon-ui');
    if (old && old.parentNode) old.parentNode.removeChild(old);
  }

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
    return [
      ['gold', 'Золото', loot.gold || 0],
      ['elixir', 'Эфир', loot.elixir || 0],
      ['dark', 'Мрак', loot.dark || 0]
    ];
  }

  function reconOverlayBody(entry) {
    const lg = entry.league || leagueAt(entry.oppTrophies);
    const title = entry.opponent ? 'База «' + esc(entry.opponent.name) + '»' : esc(lg.name);
    const subtitle = (entry.opponent ? 'Реальная база' : 'Лига соперника') +
      ' · ≈ ' + fmt(entry.oppTrophies) + ' кубков';
    const wind = (Sky.State && Sky.State.wind) ? Sky.State.wind() : null;
    const loot = reconLootText(entry).map(function (r) {
      return '<div class="recon-loot-card">' + icon(r[0]) +
        '<span>' + r[1] + '</span><b>' + fmt(r[2]) + '</b></div>';
    }).join('');
    const facts = [
      ['home', 'Цитадель', 'TH ' + entry.th],
      ['shield', 'Оборона', entry.defenses + ' · стен ' + entry.walls],
      ['bomb', 'Ловушки', String(entry.traps)],
      ['move', 'Ветер', wind ? (wind.name + ' · ' + wind.text) : 'штиль']
    ].map(function (row) {
      return '<div class="recon-fact">' + icon(row[0]) +
        '<span>' + row[1] + '</span><b>' + row[2] + '</b></div>';
    }).join('');
    const bonus = wind && wind.loot > 1
      ? ' + ветер +' + Math.round((wind.loot - 1) * 100) + '%'
      : '';
    return [
      '<div class="recon-top">',
      '  <button type="button" class="recon-back" data-recon-act="exit">' + icon('x') + '<span>Выход</span></button>',
      '  <div class="recon-title"><b>' + title + '</b><span>' + subtitle + '</span></div>',
      '  <div class="recon-offer">+' + fmt(entry.trophyOffer) + '<small>кубков</small></div>',
      '</div>',
      '<div class="recon-bottom">',
      '  <div class="recon-loot-head">' + icon('gem') + '<span>Можно захватить</span></div>',
      '  <div class="recon-loot">' + loot + '</div>',
      '  <div class="recon-note">Берём до 20% каждого ресурса' + bonus + ' · потяни карту, чтобы осмотреть базу</div>',
      '  <div class="recon-facts">' + facts + '</div>',
      '  <div class="recon-actions">',
      '    <button type="button" class="btn btn-green recon-attack" data-recon-act="attack">' +
        icon('swords') + '<span>Атаковать</span></button>',
      '    <button type="button" class="btn btn-primary" data-recon-act="next">' +
        icon('move') + '<span>Следующая</span></button>',
      '  </div>',
      '</div>'
    ].join('');
  }

  let reconEntry = null;
  let reconBusy = false;

  function renderReconOverlay(entry) {
    removeReconOverlay();
    const el = document.createElement('div');
    el.id = 'recon-ui';
    el.className = 'recon-ui';
    el.innerHTML = reconOverlayBody(entry);
    el.addEventListener('click', function (ev) {
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-recon-act]') : null;
      if (!btn) return;
      ev.preventDefault();
      ev.stopPropagation();
      const act = btn.getAttribute('data-recon-act');
      if (act === 'exit') {
        sfx('click');
        removeReconOverlay();
        if (Sky.Scenes && Sky.Scenes.go) Sky.Scenes.go('village');
        return;
      }
      if (act === 'attack') {
        if (reconBusy || !reconEntry) return;
        sfx('click');
        removeReconOverlay();
        start(reconEntry);
        return;
      }
      if (act === 'next') {
        if (reconBusy) return;
        reconBusy = true;
        const splash = showFullSplash('Дирижабль летит к следующей базе…');
        const started = Date.now();
        (async function () {
          let res = null;
          try { res = await nextAsync({ th: playerTH(), trophies: playerTrophies() }); }
          catch (e) { res = null; }
          const rest = RECON_SPLASH_MS - (Date.now() - started);
          if (rest > 0) await delay(rest);
          reconBusy = false;
          hideFullSplash(splash);
          if (!res || !res.ok) {
            sfx('error');
            toast('Позже — новые базы появятся чуть позже', 'bad', '#i-clock');
            return;
          }
          sfx('click');
          openReconScene(res.entry);
        })();
      }
    });
    document.body.appendChild(el);
  }

  function openReconScene(entry) {
    reconEntry = entry;
    currentEntry = entry;
    if (Sky.Battle && typeof Sky.Battle.start === 'function') {
      Sky.Battle.start(reconParamsFor(entry));
      renderReconOverlay(entry);
    } else {
      /* Совсем старый клиент без сцены боя — сразу в бой. */
      start(entry);
    }
  }

  async function openReconInner(opts) {
    opts = opts || {};
    let entry = opts.entry || null;
    if (!entry) {
      const splash = showFullSplash('Дирижабль летит к базе…');
      const started = Date.now();
      try { entry = await fetchOpponentEntry(); } catch (e) { entry = null; }
      if (!entry) entry = candidate(opts);
      const rest = RECON_SPLASH_MS - (Date.now() - started);
      if (rest > 0) await delay(rest);
      hideFullSplash(splash);
    }
    if (!entry) return null;
    openReconScene(entry);
    return document.getElementById('recon-ui');
  }

  /* Разведка не должна ронять игру: при любой неожиданной ошибке —
     обычный AI-бой без отчёта. */
  async function openRecon(opts) {
    try {
      return await openReconInner(opts);
    } catch (e) {
      console.warn('[pvp] разведка', e);
      try {
        start((opts && opts.entry) || candidate(opts));
      } catch (e2) { /* ignore */ }
      return null;
    }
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
        (trophies > 0 ? '+' : '') + trophies + '</span> кубков');
    }
    return parts.length ? parts.join(' · ') : 'без лута';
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
    const type = row.type === 'pve' ? 'pve' : 'pvp';
    const stars = Math.max(0, Math.min(3, Math.floor(row.stars || 0)));
    const bad = stars === 0;
    return [
      '<div class="pvp-battle ' + type + (bad ? ' loss' : '') + '">',
      '  <span class="pvp-b-ico">' + icon(type === 'pve' ? 'home' : 'swords') + '</span>',
      '  <span class="pvp-b-main">',
      '    <div class="pvp-b-title">' +
        '<span class="pvp-b-type ' + type + '">' + (type === 'pve' ? 'ПвЕ' : 'ПвП') + '</span>' +
        '<span class="pvp-b-stars' + (bad ? ' bad' : '') + '">' + starsText(stars) + '</span>' +
        '<span style="color:var(--dim);font-weight:800">' + Math.round(row.percent || 0) + '%</span>' +
      '</div>',
      '    <div class="pvp-b-sub">' + lootLine(row.loot, row.trophies) + '</div>',
      '  </span>',
      '  <span class="pvp-b-date">' + whenText(row.at) + '</span>',
      '</div>'
    ].join('');
  }

  function journalHeadHTML() {
    const prog = Sky.Leagues ? Sky.Leagues.progress(playerTrophies()) : null;
    const lg = prog ? prog.league : null;
    const color = (lg && lg.color) || '#7bd389';
    const head = [
      '<div class="pvp-jhead" style="border-left:5px solid ' + color + '">' + icon('star'),
      '<div><b>' + esc(lg ? lg.name : 'Кубки') + '</b>' +
        (prog && !prog.max
          ? 'до «' + esc(prog.next.name) + '»: ' + fmt(prog.left) + ' кубков'
          : 'высшая лига') + '</div>',
      '<div class="pvp-jcups">' + fmt(playerTrophies()) + '<br><small style="font-size:11px;color:var(--dim)">кубков</small></div>',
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
    if (!list.length) {
      return journalHeadHTML() +
        '<div class="pvp-empty">' + icon('swords') +
        'Пока нет боёв.<br>Сходи в разведку — итоги появятся здесь.</div>';
    }
    return journalHeadHTML() +
      '<div class="pvp-jlist">' + list.map(battleRowHTML).join('') + '</div>';
  }

  function openJournal() {
    if (!UI.modal) return null;
    if (!game()) {
      toast('Журнал загружается…', 'bad', '#i-swords');
      return null;
    }
    sfx('open');
    return UI.modal({
      title: 'Журнал боёв',
      icon: '#i-swords',
      bodyHTML: journalHTML(),
      actions: [{ label: 'Понятно', kind: 'primary', icon: '#i-check' }],
      dismissible: true
    });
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
    formatLeft: formatLeft,
    shieldLeft: shieldLeft,
    current: function () { return currentEntry; },
    _drawBase: drawBase
  };
})();
