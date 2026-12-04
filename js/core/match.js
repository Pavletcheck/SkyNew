/* SkyNew — подбор противника для ПвП по Цитадели и кубкам */
(function () {
  'use strict';
  window.Sky = window.Sky || {};

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function maxTH() {
    return (Sky.Config && Sky.Config.MAX_TH) || 10;
  }

  // Случайная база в полосе TH ±1. Кубки расширяют коридор, если рядом «пусто».
  // Возвращает параметры для Sky.Battle.start: { th, seed, match }.
  function pick(opts) {
    opts = opts || {};
    const playerTH = clamp(Math.round(opts.th || 1), 1, maxTH());
    const trophies = Math.max(0, Math.round(opts.trophies || 0));
    const bands = [150, 300, 600, 1200];
    const baseSeed = opts.seed != null ? (opts.seed >>> 0) : ((Math.random() * 0x7fffffff) >>> 0);
    let fallback = null;

    for (let bi = 0; bi < bands.length; bi++) {
      const band = bands[bi];
      for (let attempt = 0; attempt < 8; attempt++) {
        const seed = (baseSeed + bi * 0x9E3779B1 + attempt * 0x85EBCA6B) >>> 0;
        const rng = mulberry32(seed);

        // TH ±1; при высоких кубках чуть чаще попадается ровесник/на уровень выше.
        let offset = Math.floor(rng() * 3) - 1;
        if (trophies >= 250 && offset < 0) offset = 0;
        if (trophies < 60 && offset > 0) offset = 0;
        const th = clamp(playerTH + offset, 1, maxTH());

        const oppTrophies = Math.max(0, Math.round(trophies + (rng() * 2 - 1) * band));
        const lootScale = clamp(0.9 + th * 0.01 + oppTrophies / 6000, 0.9, 1.3);
        const difficulty = clamp(0.94 + th * 0.006 + oppTrophies / 7000, 0.95, 1.15);

        const match = {
          pvp: true,
          th,
          seed,
          trophies: oppTrophies,
          band,
          lootScale: Math.round(lootScale * 1000) / 1000,
          difficulty: Math.round(difficulty * 1000) / 1000,
          trophyOffer: 20 + Math.floor(rng() * 16)
        };

        if (!fallback) fallback = match;

        // Проверяем, что генератор выдал живую базу, а не пустышку.
        if (!Sky.EnemyBase || typeof Sky.EnemyBase.generate !== 'function') return match;
        let enemy = null;
        try { enemy = Sky.EnemyBase.generate(th, seed); } catch (e) { enemy = null; }
        if (!enemy || !Array.isArray(enemy.buildings)) continue;

        const defenses = enemy.buildings.filter(function (b) {
          return b && b.def && b.def.category === 'defense';
        }).length;
        const thB = enemy.thBuilding;
        const hasTH = !!(thB && thB.type === 'townhall');
        if (enemy.buildings.length < 5 || !hasTH || defenses < 1) continue;
        // TH1 без стен — нормально; выше TH2 пустая база без обороны не предлагается.
        if (th > 2 && defenses < 2) continue;
        return match;
      }
    }
    return fallback || {
      pvp: true, th: playerTH, seed: baseSeed, trophies,
      band: 0, lootScale: 1, difficulty: 1, trophyOffer: 20
    };
  }

  // Масштабирует лут и (слегка) прочность обороны под кубки/Цитадель.
  function apply(enemy, match) {
    if (!enemy || !match) return enemy;
    const lootScale = clamp(match.lootScale || 1, 0.8, 1.35);
    const loot = enemy.loot || (enemy.loot = { gold: 0, elixir: 0, dark: 0 });
    for (const cur of ['gold', 'elixir', 'dark']) {
      const v = Math.max(0, Math.round((loot[cur] || 0) * lootScale));
      loot[cur] = v;
    }
    const diff = clamp(match.difficulty || 1, 0.9, 1.2);
    if (Math.abs(diff - 1) > 0.001 && Array.isArray(enemy.buildings)) {
      for (const b of enemy.buildings) {
        if (!b || !b.def || b.def.category !== 'defense') continue;
        const hp = Math.max(1, Math.round((b.maxHp || b.hp || 1) * diff));
        b.hp = hp;
        b.maxHp = hp;
      }
    }
    if (match.trophyOffer) enemy.trophyOffer = match.trophyOffer;
    enemy.match = match;
    return enemy;
  }

  function start(opts) {
    opts = opts || {};
    let th = opts.th;
    let trophies = opts.trophies;
    try {
      if (th == null && Sky.State && Sky.State.thLevel) th = Sky.State.thLevel();
      if (trophies == null && Sky.State && Sky.State.game) trophies = Sky.State.game.trophies || 0;
    } catch (e) { /* запасные значения ниже */ }
    const match = pick({ th: th || 1, trophies: trophies || 0 });
    const params = { th: match.th, seed: match.seed, match: match };
    if (Sky.Battle && typeof Sky.Battle.start === 'function') {
      Sky.Battle.start(params);
    } else if (Sky.Scenes && Sky.Scenes.go) {
      Sky.Scenes.go('battle', params);
    }
    return match;
  }

  Sky.Match = Sky.Match || {};
  Sky.Match.pick = pick;
  Sky.Match.apply = apply;
  Sky.Match.start = start;
})();
