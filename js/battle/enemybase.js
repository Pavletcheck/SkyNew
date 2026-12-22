/* SkyNew — генератор баз противника (процедурно, но правдоподобно) */
(function () {
  window.Sky = window.Sky || {};
  const C = Sky.Config;
  const N = C.GRID;
  const MID = N / 2; // 22 — центр поля

  /* Имена зданий в данных могут отличаться — ищем по нескольким вариантам */
  const ALIASES = {
    citadel: ['citadel', 'town_hall', 'th'],
    wall: ['wall', 'walls', 'wall_1'],
    yadrostrel: ['yadrostrel'],
    arbalest_tower: ['arbalest_tower', 'archertower', 'arbalest'],
    rock_thrower: ['rock_thrower'],
    sky_shield: ['sky_shield', 'airdefense', 'air_defence', 'airdef'],
    charodey_tower: ['charodey_tower', 'wizardtower', 'charoplet'],
    windmill: ['windmill', 'airsweeper'],
    lightning_rod: ['lightning_rod', 'lightning_rod'],
    bomb_thrower: ['bomb_thrower', 'bombtower'],
    ballista: ['ballista', 'x_bow', 'x-bow'],
    sun_lighthouse: ['sun_lighthouse', 'inferno'],
    eagle: ['eagle_artillery', 'eagle'],
    gold_vein: ['gold_vein', 'goldmine'],
    cloud_catcher: ['cloud_catcher', 'elixircollector', 'elixir_pump'],
    deep_drill: ['deep_drill', 'dark_elixir_drill', 'darkelixirdrill'],
    gold_barn: ['gold_barn', 'goldstorage'],
    ether_storage: ['ether_storage', 'elixirstorage'],
    mrak_storage: ['mrak_storage', 'dark_ether_storage'],
    airship: ['airship', 'armycamp'],
    training_yard: ['training_yard'],
    lair: ['lair'],
    spell_cauldron: ['spell_cauldron'],
    dark_cauldron: ['dark_cauldron'],
    troop_workshop: ['troop_workshop', 'lab'],
    sky_fortress: ['sky_fortress', 'clancastle'],
    masters_house: ['masters_house', 'builders_hut'],
    heroes_hall: ['heroes_hall', 'hero_hall']
  };

  /* Запасные количества, если в данных нет limits */
  const FALLBACK_COUNT = {
    yadrostrel: [1, 2, 2, 2, 3, 3, 5, 5, 5, 6],
    arbalest_tower: [0, 1, 1, 2, 3, 3, 4, 5, 6, 7],
    rock_thrower: [0, 0, 1, 1, 1, 2, 3, 4, 4, 4],
    sky_shield: [0, 0, 0, 1, 1, 2, 3, 3, 4, 4],
    charodey_tower: [0, 0, 0, 0, 1, 2, 2, 3, 4, 4],
    windmill: [0, 0, 0, 0, 0, 1, 1, 1, 2, 2],
    lightning_rod: [0, 0, 0, 0, 0, 0, 2, 3, 4, 4],
    bomb_thrower: [0, 0, 0, 0, 0, 0, 0, 1, 1, 2],
    ballista: [0, 0, 0, 0, 0, 0, 0, 0, 2, 3],
    sun_lighthouse: [0, 0, 0, 0, 0, 0, 0, 0, 0, 2],
    gold_vein: [1, 2, 3, 4, 5, 6, 6, 6, 7, 7],
    cloud_catcher: [1, 2, 3, 4, 5, 6, 6, 6, 7, 7],
    deep_drill: [0, 0, 0, 0, 0, 0, 1, 2, 3, 3],
    gold_barn: [1, 1, 2, 2, 2, 2, 2, 3, 4, 4],
    ether_storage: [1, 1, 2, 2, 2, 2, 2, 3, 4, 4],
    mrak_storage: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1],
    airship: [1, 1, 2, 2, 3, 3, 4, 4, 4, 4],
    training_yard: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    lair: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1],
    spell_cauldron: [0, 0, 0, 0, 1, 1, 1, 1, 1, 1],
    dark_cauldron: [0, 0, 0, 0, 0, 0, 0, 1, 1, 1],
    troop_workshop: [0, 0, 1, 1, 1, 1, 1, 1, 1, 1],
    sky_fortress: [0, 0, 0, 1, 1, 1, 1, 1, 1, 1],
    masters_house: [2, 2, 3, 3, 3, 3, 4, 4, 5, 5],
    /* Зал героев доступен с Цитадели 1 и нужен для прокачки героев. */
    heroes_hall: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1]
  };

  /* Радиус стены по TH (кольцо из 1×1 блоков) */
  const RING_R = [0, 5, 6, 7, 8, 9, 10, 10, 11, 11];

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function table() { return (Sky.Data && Sky.Data.buildings) || {}; }

  function defFor(fam) {
    const t = table();
    const list = ALIASES[fam] || [fam];
    for (let i = 0; i < list.length; i++) if (t[list[i]]) return t[list[i]];
    return null;
  }

  function defSize(def) {
    const s = (def && def.size) || [3, 3];
    return [Math.max(1, Math.min(6, s[0] | 0)), Math.max(1, Math.min(6, s[1] | 0))];
  }

  function levelFor(def, th) {
    if (!def || !def.levels || !def.levels.length) return 1;
    let best = 1;
    for (let i = 0; i < def.levels.length; i++) {
      const l = def.levels[i];
      if ((l.th || 1) <= th) best = Math.max(best, l.lvl || (i + 1));
    }
    return best;
  }

  function levelData(def, lvl) {
    if (!def || !def.levels || !def.levels.length) return null;
    return def.levels[Math.max(0, Math.min(def.levels.length - 1, lvl - 1))] || null;
  }

  function thDataFor(th) {
    const t = Sky.Data && Sky.Data.townHall;
    if (!t || !t.levels || !t.levels.length) return null;
    return t.levels[Math.max(0, Math.min(t.levels.length - 1, th - 1))] || null;
  }

  function generate(thArg, seedArg) {
    const th = Math.max(1, Math.min(C.MAX_TH || 10, Math.round(thArg || 1)));
    const seed = (seedArg == null ? (Math.random() * 0x7fffffff) : seedArg) >>> 0;
    const rng = mulberry32(seed);
    const thData = thDataFor(th);

    const occ = new Uint8Array(N * N);
    const reserved = new Uint8Array(N * N);
    const buildings = [];
    const walls = [];

    const idx = (x, y) => y * N + x;
    const inField = (x, y) => x >= 0 && y >= 0 && x < N && y < N;

    function blockedAt(x, y) {
      if (!inField(x, y)) return true;
      return occ[idx(x, y)] !== 0 || reserved[idx(x, y)] !== 0;
    }

    function rectFree(x, y, w, h, allowReserved) {
      if (x < 1 || y < 1 || x + w > N - 1 || y + h > N - 1) return false;
      for (let yy = y; yy < y + h; yy++) {
        for (let xx = x; xx < x + w; xx++) {
          if (occ[idx(xx, yy)]) return false;
          if (!allowReserved && reserved[idx(xx, yy)]) return false;
        }
      }
      return true;
    }

    function make(def, lvl, x, y, isWall) {
      const ld = levelData(def, lvl) || {};
      const [w, h] = defSize(def);
      let hp = ld.hp;
      if (!hp && isWall && thData && thData.wallHp) hp = thData.wallHp;
      if (!hp) hp = isWall ? 200 : 200 + th * 90;
      const b = {
        type: def.id || 'building',
        level: lvl,
        x, y,
        w, h,
        hp: Math.max(1, Math.round(hp)),
        maxHp: Math.max(1, Math.round(hp)),
        def,
        ld,
        wall: !!isWall
      };
      for (let yy = y; yy < y + h; yy++) {
        for (let xx = x; xx < x + w; xx++) {
          if (inField(xx, yy)) occ[idx(xx, yy)] = 1;
        }
      }
      buildings.push(b);
      if (isWall) walls.push(b);
      return b;
    }

    /* ---------- ратуша ---------- */
    const thDef = defFor('citadel');
    let thB = null;
    if (thDef) {
      const [tw, thh] = defSize(thDef);
      const tx = Math.floor((N - tw) / 2);
      const ty = Math.floor((N - thh) / 2);
      thB = make(thDef, levelFor(thDef, th), tx, ty, false);
    }

    /* ---------- стены: замкнутый контур с 2–3 воротами ---------- */
    const wallDef = defFor('wall');
    const maxWalls = (thData && thData.maxWalls) | 0;
    const useWalls = !!(wallDef && maxWalls > 0 && (wallDef.unlockTH || 1) <= th);
    const STYLE = Math.floor(rng() * 3); // 0 — классика, 1 — «черепаха», 2 — широкий периметр
    let ringOuter = useWalls ? RING_R[Math.min(9, th - 1)] : 0;
    if (useWalls) {
      if (STYLE === 1) ringOuter = Math.max(4, ringOuter - 1);
      else if (STYLE === 2) ringOuter = Math.min(13, ringOuter + 1);
    }
    const doDouble = useWalls && th >= 7 && ringOuter - 4 >= 4 && maxWalls >= 16 * ringOuter - 32;
    const ringInner = doDouble ? ringOuter - 4 : 0;
    const wallLevel = wallDef ? levelFor(wallDef, th) : 1;

    function ringCells(r) {
      const out = [];
      const x0 = MID - r, x1 = MID + r;
      const top = MID - r, bot = MID + r;
      for (let x = x0; x <= x1; x++) {
        out.push([x, top]);
        out.push([x, bot]);
      }
      for (let y = top + 1; y <= bot - 1; y++) {
        out.push([x0, y]);
        out.push([x1, y]);
      }
      return out;
    }

    function sideCell(side, t, r) {
      const lo = MID - r;
      const p = lo + 2 + Math.floor(t * (2 * r - 3));
      if (side === 0) return [p, lo];
      if (side === 1) return [MID + r, p];
      if (side === 2) return [p, MID + r];
      return [lo, p];
    }

    function sideNormal(side) {
      if (side === 0) return [0, -1];
      if (side === 1) return [1, 0];
      if (side === 2) return [0, 1];
      return [-1, 0];
    }

    function reserveCorridor(side, cell) {
      const nrm = sideNormal(side);
      const lat = [nrm[1], nrm[0]];
      for (let s = -3; s <= 3; s++) {
        for (let l = -1; l <= 1; l++) {
          const x = cell[0] + nrm[0] * s + lat[0] * l;
          const y = cell[1] + nrm[1] * s + lat[1] * l;
          if (inField(x, y)) reserved[idx(x, y)] = 1;
        }
      }
    }

    const rings = [];
    if (useWalls) {
      if (ringInner) rings.push({ r: ringInner, gates: 2 });
      rings.push({ r: ringOuter, gates: STYLE === 1 ? 2 : 3 });
    }

    for (let ri = 0; ri < rings.length; ri++) {
      const ring = rings[ri];
      const cells = ringCells(ring.r);
      const sides = [0, 1, 2, 3];
      for (let i = sides.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = sides[i]; sides[i] = sides[j]; sides[j] = tmp;
      }
      const gateCells = [];
      for (let g = 0; g < ring.gates && g < sides.length; g++) {
        const side = sides[g];
        const t = 0.28 + rng() * 0.44;
        for (let k = 0; k < 2; k++) {
          const c = sideCell(side, t + k * 0.04, ring.r);
          gateCells.push([c[0], c[1]]);
          reserveCorridor(side, c);
        }
      }
      const isGate = (x, y) => gateCells.some(c => c[0] === x && c[1] === y);
      for (let i = 0; i < cells.length; i++) {
        const x = cells[i][0], y = cells[i][1];
        if (isGate(x, y)) continue;
        if (x < 1 || y < 1 || x > N - 2 || y > N - 2) continue;
        if (occ[idx(x, y)]) continue;
        make(wallDef, wallLevel, x, y, true);
      }
    }

    /* ---------- регионы размещения ---------- */
    const coreHalf = ringInner ? ringInner - 1 : (ringOuter ? ringOuter - 1 : 7);
    const outerHalf = ringOuter ? ringOuter - 1 : 9;
    const coreL = MID - coreHalf, coreR = MID + coreHalf;

    function regionOk(x, y, w, h, region) {
      if (x < 1 || y < 1 || x + w > N - 1 || y + h > N - 1) return false;
      const x1 = x + w - 1, y1 = y + h - 1;
      if (region === 'core') {
        return x >= coreL && x1 <= coreR && y >= coreL && y1 <= coreR;
      }
      if (region === 'band') {
        if (!(x >= MID - outerHalf && x1 <= MID + outerHalf && y >= MID - outerHalf && y1 <= MID + outerHalf)) return false;
        // снаружи внутреннего кольца
        return x1 < coreL || x > coreR || y1 < coreL || y > coreR;
      }
      if (region === 'outside') {
        return x1 < MID - outerHalf - 1 || x > MID + outerHalf + 1 ||
               y1 < MID - outerHalf - 1 || y > MID + outerHalf + 1;
      }
      return true;
    }

    function sampleOutside(w, h) {
      if (outerHalf > 0 && rng() < 0.75) {
        const ang = rng() * Math.PI * 2;
        const rad = outerHalf + 2 + rng() * 6;
        return [
          Math.round(MID + Math.cos(ang) * rad - w / 2),
          Math.round(MID + Math.sin(ang) * rad - h / 2)
        ];
      }
      return [1 + Math.floor(rng() * (N - w - 2)), 1 + Math.floor(rng() * (N - h - 2))];
    }

    function findSpot(w, h, regions) {
      for (let ri = 0; ri < regions.length; ri++) {
        const region = regions[ri];
        for (let attempt = 0; attempt < 110; attempt++) {
          let x, y;
          if (region === 'outside') {
            const p = sampleOutside(w, h);
            x = p[0]; y = p[1];
          } else {
            const lo = region === 'core' ? coreL : MID - outerHalf;
            const hiX = region === 'core' ? coreR - w + 1 : MID + outerHalf - w + 1;
            const hiY = region === 'core' ? coreR - h + 1 : MID + outerHalf - h + 1;
            x = lo + Math.floor(rng() * Math.max(1, hiX - lo + 1));
            y = lo + Math.floor(rng() * Math.max(1, hiY - lo + 1));
          }
          if (!regionOk(x, y, w, h, region)) continue;
          if (!rectFree(x, y, w, h, false)) continue;
          return { x, y };
        }
      }
      // последний шанс — любое свободное место
      for (let attempt = 0; attempt < 220; attempt++) {
        const x = 1 + Math.floor(rng() * (N - w - 2));
        const y = 1 + Math.floor(rng() * (N - h - 2));
        if (rectFree(x, y, w, h, false)) return { x, y };
      }
      return null;
    }

    function countFor(fam, def) {
      let count = 0;
      let found = false;
      const limits = thData && thData.limits;
      if (limits) {
        const list = ALIASES[fam] || [fam];
        for (let i = 0; i < list.length; i++) {
          if (typeof limits[list[i]] === 'number') {
            count = Math.max(0, Math.min(12, limits[list[i]] | 0));
            found = true;
            break;
          }
        }
      }
      if (!found) {
        const arr = FALLBACK_COUNT[fam];
        count = arr ? Math.max(0, Math.min(12, arr[Math.min(9, th - 1)])) : 0;
      }
      // Зал героев есть на всех Цитаделях, включая TH1, даже если данные
      // ещё отдают старый лимит 0 — это страховка поверх новых limits.
      if (fam === 'heroes_hall') count = Math.max(1, count);
      return count;
    }

    function placeFamily(fam, regions) {
      const def = defFor(fam);
      if (!def) return 0;
      const unlockTH = fam === 'heroes_hall' ? 1 : (def.unlockTH || 1);
      if (unlockTH > th) return 0;
      if (!def.levels || !def.levels.length) return 0;
      const count = countFor(fam, def);
      const lvl = levelFor(def, th);
      const [w, h] = defSize(def);
      let placed = 0;
      for (let i = 0; i < count; i++) {
        const spot = findSpot(w, h, regions);
        if (!spot) break;
        make(def, lvl, spot.x, spot.y, false);
        placed++;
      }
      return placed;
    }

    /* ---------- оборона: прикрывает ратушу ---------- */
    const DEF_ORDER = [
      'sun_lighthouse', 'ballista', 'eagle', 'bomb_thrower', 'lightning_rod',
      'sky_shield', 'charodey_tower', 'rock_thrower', 'arbalest_tower', 'yadrostrel', 'windmill'
    ];
    const DEF_REGIONS = STYLE === 1 ? ['core', 'band'] : STYLE === 2 ? ['band', 'core', 'outside'] : ['core', 'band', 'outside'];
    const STORE_REGIONS = STYLE === 1 ? ['core', 'band'] : STYLE === 2 ? ['band', 'core', 'outside'] : ['band', 'core', 'outside'];
    for (let i = 0; i < DEF_ORDER.length; i++) placeFamily(DEF_ORDER[i], DEF_REGIONS);

    /* ---------- склады: внутри/в поясе, часть снаружи ---------- */
    placeFamily('mrak_storage', STORE_REGIONS);
    placeFamily('gold_barn', STORE_REGIONS);
    placeFamily('ether_storage', STORE_REGIONS);

    /* ---------- прочие здания ---------- */
    placeFamily('sky_fortress', ['core', 'band', 'outside']);
    placeFamily('troop_workshop', ['band', 'core', 'outside']);
    placeFamily('heroes_hall', ['core', 'band', 'outside']);

    /* ---------- добыча — снаружи стен ---------- */
    placeFamily('gold_vein', ['outside']);
    placeFamily('cloud_catcher', ['outside']);
    placeFamily('deep_drill', ['outside']);

    /* ---------- армия снаружи ---------- */
    placeFamily('airship', ['outside']);
    placeFamily('training_yard', ['outside']);
    placeFamily('lair', ['outside']);
    placeFamily('spell_cauldron', ['outside']);
    placeFamily('dark_cauldron', ['outside']);
    placeFamily('masters_house', ['outside']);

    /* ---------- ловушки: отдельный список, не мешают ходьбе ---------- */
    const trapDefs = [];
    for (const id in table()) {
      const d = table()[id];
      if (!d || d.category !== 'trap') continue;
      if ((d.unlockTH || 1) > th) continue;
      if (!d.levels || !d.levels.length) continue;
      trapDefs.push(d);
    }
    trapDefs.sort((a, b) => (a.unlockTH || 1) - (b.unlockTH || 1));
    const traps = [];
    const trapUsed = new Uint8Array(N * N);
    if (th >= 2 && trapDefs.length) {
      const wanted = Math.min(6, 2 + Math.floor((th - 2) / 2), (thData && thData.maxTraps) || 6);
      const defenders = buildings.filter(b => !b.wall && b.def && b.def.category === 'defense');
      const anchorMax = Math.max(4, (ringOuter || 8) - 1);
      // Случайный старт по кругу: все открытые типы ловушек (включая новые)
      // получают шанс, а не только самые ранние по TH.
      const trapStart = Math.floor(rng() * trapDefs.length);
      for (let i = 0; i < wanted; i++) {
        const def = trapDefs[(trapStart + i) % trapDefs.length];
        const lvl = levelFor(def, th);
        let placed = false;
        for (let attempt = 0; attempt < 90 && !placed; attempt++) {
          const anchor = defenders.length && rng() < 0.7
            ? defenders[Math.floor(rng() * defenders.length)]
            : thB;
          if (!anchor) break;
          const ax = anchor.x + (anchor.w || 1) / 2;
          const ay = anchor.y + (anchor.h || 1) / 2;
          const ang = rng() * Math.PI * 2;
          const rad = 1.5 + rng() * 3;
          const x = Math.round(ax + Math.cos(ang) * rad - 0.5);
          const y = Math.round(ay + Math.sin(ang) * rad - 0.5);
          if (x < 3 || y < 3 || x > N - 4 || y > N - 4) continue;
          if (Math.max(Math.abs(x + 0.5 - MID), Math.abs(y + 0.5 - MID)) > anchorMax + 2) continue;
          if (trapUsed[idx(x, y)]) continue;
          if (!rectFree(x, y, 1, 1, false)) continue;
          trapUsed[idx(x, y)] = 1;
          traps.push({ type: def.id, x, y, level: lvl });
          placed = true;
        }
      }
    }

    /* ---------- защитные герои возле Зала героев ----------
       Доступные герои: unlockTH <= TH; уровень = max(1, TH - unlockTH + 1).
       Позиции — свободные клетки рядом с Залом героев. */
    const heroes = [];
    (function buildHeroes() {
      const hall = buildings.find(function (b) {
        return !b.wall && (b.type === 'heroes_hall' || b.type === 'hero_hall');
      });
      if (!hall) return;
      const unitsTable = (Sky.Data && Sky.Data.units) || {};
      const order = ['strazh', 'ohotnica', 'iskrozhrets', 'klinok', 'grozoderzhets'];
      const list = [];
      const seen = Object.create(null);
      function addHero(id) {
        if (seen[id]) return;
        const d = unitsTable[id];
        if (!d || d.kind !== 'hero') return;
        const unlock = d.unlockTH || 1;
        if (unlock > th) return;
        seen[id] = 1;
        const maxLvl = (d.levels && d.levels.length) || 10;
        list.push({ id: id, level: Math.max(1, Math.min(maxLvl, th - unlock + 1)) });
      }
      for (let i = 0; i < order.length; i++) addHero(order[i]);
      for (const id in unitsTable) addHero(id);
      if (!list.length) return;

      const hw = hall.w || 3, hh = hall.h || 3;
      const hcx = hall.x + hw / 2, hcy = hall.y + hh / 2;
      function cellOk(x, y) {
        if (x < 2 || y < 2 || x >= N - 2 || y >= N - 2) return false;
        if (x >= hall.x && x < hall.x + hw && y >= hall.y && y < hall.y + hh) return false;
        const k = idx(x, y);
        if (occ[k] || trapUsed[k]) return false;
        return true;
      }
      const taken = Object.create(null);
      for (let hi = 0; hi < list.length; hi++) {
        let best = null, bestScore = 1e9;
        for (let y = hall.y - 5; y < hall.y + hh + 5; y++) {
          for (let x = hall.x - 5; x < hall.x + hw + 5; x++) {
            if (!cellOk(x, y) || taken[x + ',' + y]) continue;
            const dc = Math.hypot(x + 0.5 - hcx, y + 0.5 - hcy);
            if (dc > 4.6) continue;
            let minOther = 99;
            for (let k = 0; k < heroes.length; k++) {
              const dd = Math.hypot(heroes[k].x - x, heroes[k].y - y);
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
            // Детерминированный разброс без траты rng() — лут/кубки базы
            // остаются прежними для того же seed.
            const hv = (((x * 73856093) ^ (y * 19349663) ^ ((hi + 1) * 83492791)) >>> 0) % 1000;
            sc += (hv / 1000) * 0.18;
            if (sc < bestScore) { bestScore = sc; best = { x: x, y: y }; }
          }
        }
        if (!best) continue;
        taken[best.x + ',' + best.y] = 1;
        heroes.push({ id: list[hi].id, level: list[hi].level, x: best.x, y: best.y });
      }
    })();

    /* ---------- лут 15–25 % от складов ---------- */
    let capGold = 0, capElixir = 0, capDark = 0;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.wall || !b.def) continue;
      const cat = b.def.category;
      if (cat !== 'storage') continue;
      const cap = b.ld && b.ld.capacity;
      if (!cap) continue;
      if (b.type === 'gold_barn') capGold += cap;
      else if (b.type === 'ether_storage') capElixir += cap;
      else if (b.type === 'mrak_storage') capDark += cap;
    }
    const thCap = (thData && thData.storageCap) || { gold: 0, elixir: 0, dark: 0 };
    capGold = Math.max(capGold, (thCap.gold || 0) * 0.5);
    capElixir = Math.max(capElixir, (thCap.elixir || 0) * 0.5);
    capDark = Math.max(capDark, (thCap.dark || 0) * 0.5);

    const share = 0.15 + rng() * 0.1;
    const econ = (Sky.Data.economy && Sky.Data.economy.costScale) || 1;
    const minLoot = th <= 2 ? 300 : 0;
    const loot = {
      gold: Math.max(minLoot, Math.round(capGold * share * econ)),
      elixir: Math.max(minLoot, Math.round(capElixir * share * econ)),
      dark: Math.round(capDark * share * econ)
    };

    const trophyOffer = 20 + Math.floor(rng() * 16);

    return {
      th,
      seed,
      size: N,
      buildings,
      walls,
      traps,
      heroes,
      loot,
      trophyOffer,
      thBuilding: thB,
      rings: rings.map(r => r.r)
    };
  }

  // Короткая сводка для экрана разведки (без повторного обхода базы в UI).
  function summary(enemy) {
    const out = {
      th: 1,
      defenses: 0,
      walls: 0,
      traps: 0,
      buildings: 0,
      heroes: 0,
      loot: { gold: 0, elixir: 0, dark: 0 },
      trophyOffer: 0,
      rings: []
    };
    if (!enemy || typeof enemy !== 'object') return out;
    out.th = enemy.th || 1;
    out.trophyOffer = enemy.trophyOffer || 0;
    out.rings = Array.isArray(enemy.rings) ? enemy.rings.slice() : [];
    const loot = enemy.loot || {};
    out.loot = {
      gold: Math.max(0, Math.round(loot.gold || 0)),
      elixir: Math.max(0, Math.round(loot.elixir || 0)),
      dark: Math.max(0, Math.round(loot.dark || 0))
    };
    const list = Array.isArray(enemy.buildings) ? enemy.buildings : [];
    out.buildings = list.length;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (!b) continue;
      if (b.wall) out.walls++;
      else if (b.def && b.def.category === 'defense') out.defenses++;
    }
    // walls может быть отдельным массивом — не считаем дважды, но подстрахуемся.
    if (!out.walls && Array.isArray(enemy.walls)) out.walls = enemy.walls.length;
    out.traps = Array.isArray(enemy.traps) ? enemy.traps.length : 0;
    out.heroes = Array.isArray(enemy.heroes) ? enemy.heroes.length : 0;
    return out;
  }

  Sky.EnemyBase = Sky.EnemyBase || {};
  Sky.EnemyBase.generate = generate;
  Sky.EnemyBase.summary = summary;
  Sky.EnemyBase.levelFor = levelFor;
  Sky.EnemyBase.levelData = levelData;
})();
