/* SkyNew — ПвЕ-раскладки баз: осмысленный генератор 50 баз по 26 архетипам.
   ------------------------------------------------------------------
   Sky.PveLayouts.build(level) -> layout | null

   Стратегии, которые заложены в генератор (без копирования чужих баз):
   • Назначение базы (purpose/role): farm-база выносит Цитадель наружу или
     в пояс как приманку и прячет склады; war/trophy/hybrid держат Цитадель
     в центре; босс региона — самый плотный вариант (полные лимиты, узкие
     ворота, максимум секций и ловушек).
   • Компартменты, а не одно кольцо: внешнее/внутреннее кольцо + спицы
     (диагональные и осевые) с проходом в 1 клетку + перегородки ядра.
   • Ворота: 2–4 прореза в кольцах, от них резервируется коридор (здания
     туда не ставятся) — это воронка с ловушками. Внутренние ворота
     соосны внешним; боковые ворота без внутреннего прохода упираются в
     стену и работают как тупиковая воронка.
   • Зоны: ядро (Цитадель, склады, Касл, лаборатория, splash/ключевая
     оборона), пояс/средний слой (ПВО врозь, пушки/башни), снаружи
     (добыча, лагеря, казармы, хижины — буфер). Склады всегда внутри стен.
   • Симметрия: группы 4 (поворот 90°) и 2 (зеркало/противоположные точки)
     ставятся целиком; при симметрии 3 ПВО расставляются по углам через
     угловое расталкивание. Ловушки — в коридорах у ворот и в проходах
     перегородок, воздушные — рядом с ПВО.
   • Прогрессия: внутри Цитадели 5 уровней: доля лимитов 50→100 %,
     стены от ~74 % до 100 % лимита, ловушки 34→100 %, число ворот
     уменьшается. Пятый уровень — босс региона.
   ------------------------------------------------------------------ */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  const C = Sky.Config;
  const N = (C && C.GRID) || 44;
  const CX = N / 2;
  const CY = N / 2;
  const MARGIN = 2;
  const TAU = Math.PI * 2;
  const SHARE = [0.50, 0.625, 0.75, 0.875, 1.00];
  const TRAP_SHARE = [0.34, 0.50, 0.68, 0.84, 1.00];
  /* Целевое число стен по Цитадели и номеру уровня (1..5).
     Таблица подобрана так, чтобы:
       • значение не превышало maxWalls и было не меньше колец архетипа;
       • стены монотонно росли по всей кампании 1→50 (HP не падает);
       • внутри базы оставалось место под все здания, включая плотные
         боссовые раскладки TH8–TH10. */
  const WALL_TARGETS = {
    2: [24, 24, 24, 24, 25],
    3: [44, 45, 46, 47, 48],
    4: [68, 70, 72, 73, 75],
    5: [88, 89, 90, 91, 92],
    6: [112, 113, 114, 116, 118],
    7: [134, 136, 138, 140, 142],
    8: [152, 155, 158, 161, 164],
    9: [175, 179, 183, 187, 191],
    10: [195, 199, 203, 207, 211]
  };

  /* ---------- детерминированный ГПСЧ и утилиты ---------- */
  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function hashJit(x, y, type, seed) {
    let h = (Math.imul((x + 1) | 0, 374761393) ^
      Math.imul((y + 1) | 0, 668265263) ^
      Math.imul((String(type).length + 17) | 0, 2246822519) ^
      (seed >>> 0)) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
    h ^= h >>> 13;
    return (h >>> 0) / 4294967296;
  }

  function angDiff(a, b) {
    let d = Math.abs(a - b);
    if (d > Math.PI) d = TAU - d;
    return d;
  }

  /* ---------- данные зданий ---------- */
  function defOf(type) {
    return (Sky.Data && Sky.Data.buildings && Sky.Data.buildings[type]) || null;
  }

  function sizeOf(type) {
    const d = defOf(type);
    const s = (d && d.size) || [1, 1];
    return [Math.max(1, s[0] | 0), Math.max(1, s[1] | 0)];
  }

  function levelFor(type, th) {
    const d = defOf(type);
    if (!d || !d.levels || !d.levels.length) return 1;
    let best = 1;
    for (let i = 0; i < d.levels.length; i++) {
      const l = d.levels[i];
      if ((l.th || 1) <= th) best = Math.max(best, l.lvl || (i + 1));
    }
    return best;
  }

  function levelDataOf(type, lvl) {
    const d = defOf(type);
    if (!d || !d.levels || !d.levels.length) return null;
    const i = clamp((lvl | 0) - 1, 0, d.levels.length - 1);
    return d.levels[i] || null;
  }

  /* Зал героев в ПвЕ-базе обязателен с Цитадели 1 (герои патрулируют
     базу и участвуют в защите). После обновления данных unlockTH=1 и
     limits.heroes_hall=1 это правило возвращает ровно те же значения;
     нужно как страховка от устаревших лимитов/данных. */
  const PVE_FORCE_MIN = { heroes_hall: 1 };

  function pveUnlockTH(type, def) {
    const unlock = (def && def.unlockTH) || 1;
    if (Object.prototype.hasOwnProperty.call(PVE_FORCE_MIN, type)) {
      return Math.min(unlock, 1);
    }
    return unlock;
  }

  function pveLimitFor(type, limits) {
    const lim = (limits && limits[type]) | 0;
    if (Object.prototype.hasOwnProperty.call(PVE_FORCE_MIN, type)) {
      return Math.max(lim, PVE_FORCE_MIN[type]);
    }
    return lim;
  }

  function thDataFor(th) {
    const t = Sky.Data && Sky.Data.townHall;
    if (!t || !t.levels || !t.levels.length) return null;
    return t.levels[clamp(th - 1, 0, t.levels.length - 1)] || null;
  }

  function categoryOf(type) {
    const d = defOf(type);
    return (d && d.category) || 'other';
  }

  /* ---------- геометрия кольца ---------- */
  /* Квадрат/октагона с срезанными углами. Относительные координаты
     -r .. r-1 симметричны относительно центра (CX, CY). */
  function squareCells(r, cut) {
    const out = [];
    const top = -r, bot = r - 1;
    const k = Math.max(0, Math.min(cut | 0, Math.max(0, r - 2)));
    for (let y = top; y <= bot; y++) {
      let c = 0;
      if (y < top + k) c = k - (y - top);
      else if (y > bot - k) c = k - (bot - y);
      const x0 = top + c, x1 = bot - c;
      if (y === top || y === bot) {
        for (let x = x0; x <= x1; x++) out.push([x, y]);
      } else {
        out.push([x0, y]);
        if (x1 !== x0) out.push([x1, y]);
      }
    }
    return out;
  }

  function ringCellsAbs(r, cut, diamond) {
    const out = [];
    if (diamond) {
      for (let x = CX - r; x <= CX + r - 1; x++) {
        const dx = x + 0.5 - CX;
        const rem = r - Math.abs(dx);
        if (rem <= 0) continue;
        const y1 = Math.round(CY + rem - 0.5);
        const y2 = Math.round(CY - rem - 0.5);
        out.push([x, y1]);
        if (y2 !== y1) out.push([x, y2]);
      }
    } else {
      const rel = squareCells(r, cut);
      for (let i = 0; i < rel.length; i++) {
        out.push([CX + rel[i][0], CY + rel[i][1]]);
      }
    }
    return out;
  }

  function sideOf(x, y) {
    const dx = x + 0.5 - CX, dy = y + 0.5 - CY;
    if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'E' : 'W';
    return dy >= 0 ? 'S' : 'N';
  }

  function tangentOf(side, x, y) {
    if (side === 'N' || side === 'S') return x + 0.5 - CX;
    return y + 0.5 - CY;
  }

  function sideAngle(side) {
    if (side === 'N') return -Math.PI / 2;
    if (side === 'S') return Math.PI / 2;
    if (side === 'E') return 0;
    return Math.PI;
  }

  /* ================================================================
     Генератор одной базы
     ================================================================ */
  function generate(level, spec) {
    const th = clamp(level.th | 0, 1, (C && C.MAX_TH) || 10);
    const rawP = level.params | 0 || 1;
    const param = rawP > 5
      ? clamp(1 + Math.round((clamp(rawP, 1, 10) - 1) * 4 / 9), 1, 5)
      : clamp(rawP, 1, 5);
    const diff = rawP > 5 ? clamp(rawP, 1, 10) : 1 + Math.round((param - 1) * 9 / 4);
    const role = (level && level.role) || (Sky.PveLayoutData && Sky.PveLayoutData.roleFor
      ? Sky.PveLayoutData.roleFor(th, param) : (param === 5 ? 'boss' : spec.purpose || 'hybrid'));
    const seed = ((level.seed | 0) >>> 0) || 1234567;
    const rng = mulberry32(seed);
    const thData = thDataFor(th);
    const limits = (thData && thData.limits) || {};
    const wallLimit = Math.max(0, limits.wall | 0);
    const wallLevel = levelFor('wall', th);
    const sim = spec.symmetry || 1;

    /* ---------- план колец по Цитадели/архетипу ---------- */
    const geom = (spec.geometry === 'diamond' && th === 3) ? 'diamond' : 'square';
    const isDiamond = geom === 'diamond';
    let rO = 0, rI = 0, cutO = 0, cutI = 0;
    if (th === 1) {
      rO = 0; rI = 0;
    } else if (th === 2) {
      if (spec.id === 'th2_two_cell') { rO = 5; cutO = 3; rI = 0; }
      else { rO = 6; cutO = 4; rI = 0; }
    } else if (th === 3) {
      if (isDiamond) { rO = 11; cutO = 0; rI = 0; }
      else { rO = 8; cutO = 3; rI = 0; }
    } else if (th === 4) {
      if (spec.style === 'ring') { rO = 10; cutO = 4; rI = 3; cutI = 1; }
      else { rO = 10; cutO = 3; rI = 0; }
    } else if (th === 5) {
      rO = 11; cutO = 3; rI = 5; cutI = 3;
    } else if (th === 6) {
      rO = 12; cutO = 3; rI = 7; cutI = 3;
    } else if (th === 7) {
      rO = 14; cutO = 3; rI = 8; cutI = 3;
    } else if (th === 8) {
      rO = 15; cutO = 3; rI = 9; cutI = 3;
    } else if (th === 9) {
      rO = 16; cutO = 3; rI = spec.deadzone ? 9 : 10; cutI = 3;
    } else {
      rO = 16; cutO = 2; rI = 10; cutI = 3;
    }
    const hasWalls = wallLimit > 0 && th >= 2 && rO > 0;
    if (!hasWalls) { rO = 0; rI = 0; }

    const SIZE = N * N;
    const wallG = new Uint8Array(SIZE);
    const gateG = new Uint8Array(SIZE);
    const laneG = new Uint8Array(SIZE);
    const bldG = new Uint8Array(SIZE);
    const solid = new Int32Array((N + 1) * (N + 1));
    const buildings = [];
    const walls = [];
    const traps = [];
    const passageCells = [];
    const gateCellsAll = [];
    const gateInfo = Object.create(null);

    function idx(x, y) { return y * N + x; }
    function inField(x, y) { return x >= 0 && y >= 0 && x < N && y < N; }
    function inBounds(x, y, w, h) {
      return x >= MARGIN && y >= MARGIN && x + w <= N - MARGIN && y + h <= N - MARGIN;
    }
    function cellMetric(x, y) {
      const dx = x + 0.5 - CX, dy = y + 0.5 - CY;
      return isDiamond ? Math.abs(dx) + Math.abs(dy) : Math.max(Math.abs(dx), Math.abs(dy));
    }
    function interiorMax(r) { return isDiamond ? r - 1 : r - 1.5; }
    function rectRange(x, y, w, h) {
      let mn = 1e9, mx = -1e9;
      for (let yy = y; yy < y + h; yy++) {
        for (let xx = x; xx < x + w; xx++) {
          const d = cellMetric(xx, yy);
          if (d < mn) mn = d;
          if (d > mx) mx = d;
        }
      }
      return { min: mn, max: mx };
    }

    function rebuildSolid() {
      solid.fill(0);
      const S = N + 1;
      for (let y = 0; y < N; y++) {
        let row = 0;
        for (let x = 0; x < N; x++) {
          const k = y * N + x;
          if (wallG[k] || gateG[k] || laneG[k] || bldG[k]) row++;
          solid[(y + 1) * S + (x + 1)] = solid[y * S + (x + 1)] + row;
        }
      }
    }
    function rectSum(x, y, s) {
      const S = N + 1;
      const x2 = x + s, y2 = y + s;
      return solid[y2 * S + x2] - solid[y * S + x2] - solid[y2 * S + x] + solid[y * S + x];
    }
    function rectFree(x, y, s) {
      if (!inBounds(x, y, s, s)) return false;
      return rectSum(x, y, s) === 0;
    }

    /* ---------- кольца, ворота и проходы ---------- */
    let outerRingCells = [];
    let innerRingCells = [];
    let innerGateSides = [];
    if (hasWalls) {
      outerRingCells = ringCellsAbs(rO, cutO, isDiamond);
      if (rI > 0) innerRingCells = ringCellsAbs(rI, cutI, isDiamond);

      let gateW = spec.wideGate ? 3 : 2;
      if (th === 2) gateW = 2;
      if (isDiamond) gateW = 2;

      let gateCount = spec.gates || 2;
      if (th === 2 && spec.id === 'th2_two_cell') gateCount = 2;
      else if (th === 2) gateCount = 2;
      else if (sim === 4 && gateCount >= 3) {
        // 4-кратная симметрия: либо 4 открытых ворот (обучающий уровень),
        // либо 2 узких противоположных (сильный/боссовый).
        gateCount = param <= 2 ? 4 : 2;
      } else if (param <= 1) {
        gateCount = Math.min(4, gateCount + 1);
      }

      const baseSides = ['N', 'E', 'S', 'W'];
      const off = seed % 4;
      let sideOrder;
      if (sim === 4) sideOrder = ['N', 'S', 'E', 'W'];
      else if (sim === 2) sideOrder = ['E', 'W', 'N', 'S'];
      else sideOrder = [baseSides[off], baseSides[(off + 2) % 4],
        baseSides[(off + 1) % 4], baseSides[(off + 3) % 4]];
      const gateSides = sideOrder.slice(0, Math.min(4, gateCount));

      function pickGateCells(ringCells, side, width) {
        const list = [];
        for (let i = 0; i < ringCells.length; i++) {
          const c = ringCells[i];
          if (sideOf(c[0], c[1]) === side) list.push(c);
        }
        list.sort(function (a, b) {
          const ta = tangentOf(side, a[0], a[1]);
          const tb = tangentOf(side, b[0], b[1]);
          if (ta !== tb) return ta - tb;
          return a[0] - b[0] || a[1] - b[1];
        });
        if (list.length < width) return [];
        let bestI = 0, bestScore = 1e9;
        for (let i = 0; i + width <= list.length; i++) {
          let sc = 0;
          for (let k = 0; k < width; k++) sc += Math.abs(tangentOf(side, list[i + k][0], list[i + k][1]));
          if (sc < bestScore) { bestScore = sc; bestI = i; }
        }
        return list.slice(bestI, bestI + width);
      }

      const outerGateSet = Object.create(null);
      for (let si = 0; si < gateSides.length; si++) {
        const side = gateSides[si];
        const cells = pickGateCells(outerRingCells, side, gateW);
        if (cells.length < gateW) continue;
        gateInfo[side] = { side: side, cells: cells, width: gateW };
        for (let i = 0; i < cells.length; i++) {
          outerGateSet[cells[i][0] + ',' + cells[i][1]] = 1;
          gateCellsAll.push(cells[i]);
        }
      }

      const innerGateSet = Object.create(null);
      const activeOuterSides = Object.keys(gateInfo);
      if (rI > 0 && activeOuterSides.length) {
        let pair = null;
        const pairs = [['N', 'S'], ['E', 'W']];
        for (let i = 0; i < pairs.length; i++) {
          if (gateInfo[pairs[i][0]] && gateInfo[pairs[i][1]]) { pair = pairs[i]; break; }
        }
        innerGateSides = pair ? pair.slice() : activeOuterSides.slice(0, Math.min(2, activeOuterSides.length));
        for (let si = 0; si < innerGateSides.length; si++) {
          const side = innerGateSides[si];
          const cells = pickGateCells(innerRingCells, side, gateW);
          if (cells.length < gateW) continue;
          gateInfo['in_' + side] = { side: side, cells: cells, width: gateW };
          for (let i = 0; i < cells.length; i++) {
            innerGateSet[cells[i][0] + ',' + cells[i][1]] = 1;
            gateCellsAll.push(cells[i]);
          }
        }
      }

      // Сохраняем клетки ворот как прорези (блокируют здания, но не стены).
      for (let i = 0; i < gateCellsAll.length; i++) {
        const c = gateCellsAll[i];
        if (inField(c[0], c[1])) gateG[idx(c[0], c[1])] = 1;
      }

      // Стены колец (без ворот).
      function addWallCell(x, y) {
        if (!inField(x, y)) return false;
        const k = idx(x, y);
        if (wallG[k] || gateG[k]) return false;
        wallG[k] = 1;
        walls.push({ x: x, y: y, level: wallLevel });
        return true;
      }
      for (let i = 0; i < outerRingCells.length; i++) {
        const c = outerRingCells[i];
        if (outerGateSet[c[0] + ',' + c[1]]) continue;
        addWallCell(c[0], c[1]);
      }
      for (let i = 0; i < innerRingCells.length; i++) {
        const c = innerRingCells[i];
        if (innerGateSet[c[0] + ',' + c[1]]) continue;
        addWallCell(c[0], c[1]);
      }
    }

    /* ---------- Цитадель ---------- */
    const thSize = Math.max(sizeOf('citadel')[0], 4);
    let thx = CX - 2, thy = CY - 2;

    function areaClearOfWalls(x, y, s) {
      if (!inBounds(x, y, s, s)) return false;
      for (let yy = y; yy < y + s; yy++) {
        for (let xx = x; xx < x + s; xx++) {
          const k = idx(xx, yy);
          if (wallG[k] || gateG[k] || bldG[k]) return false;
        }
      }
      return true;
    }

    function chooseTH() {
      if (th === 1) return [CX - 2, CY - 2];
      if (th === 2 && spec.id === 'th2_two_cell') {
        return [CX - 2, CY];
      }
      if (spec.thOutside) {
        let best = null, bestScore = 1e9;
        const idealR = rO + 3.2;
        for (let y = MARGIN; y + 4 <= N - MARGIN; y++) {
          for (let x = MARGIN; x + 4 <= N - MARGIN; x++) {
            if (!areaClearOfWalls(x, y, 4)) continue;
            const r = rectRange(x, y, 4, 4);
            if (r.min < (isDiamond ? rO + 1 : rO + 0.5)) continue;
            const dx = x + 2 - CX, dy = y + 2 - CY;
            const rad = isDiamond ? Math.abs(dx) + Math.abs(dy) : Math.max(Math.abs(dx), Math.abs(dy));
            const ang = Math.atan2(dy, dx);
            let dDiag = Math.PI;
            const diag = [Math.PI / 4, 3 * Math.PI / 4, -Math.PI / 4, -3 * Math.PI / 4];
            for (let i = 0; i < diag.length; i++) dDiag = Math.min(dDiag, angDiff(ang, diag[i]));
            const score = Math.abs(rad - idealR) * 1.2 + dDiag * 1.5 +
              hashJit(x, y, 'th_out', seed) * 0.25;
            if (score < bestScore) { bestScore = score; best = [x, y]; }
          }
        }
        if (best) return best;
        return [MARGIN, MARGIN];
      }
      if (spec.thBand && rI > 0) {
        const gatedSides = ['N', 'E', 'S', 'W'].filter(function (s) { return !!gateInfo[s]; });
        const freeSides = ['N', 'E', 'S', 'W'].filter(function (s) { return !gateInfo[s]; });
        let targetAng;
        if (freeSides.length) {
          let side = freeSides[0];
          if (freeSides.length > 1) side = freeSides[(seed >> 3) % freeSides.length];
          targetAng = sideAngle(side);
        } else {
          const diag = [Math.PI / 4, -Math.PI / 4, 3 * Math.PI / 4, -3 * Math.PI / 4];
          targetAng = diag[seed % diag.length];
        }
        const maxD = interiorMax(rO);
        const minD = isDiamond ? rI + 1 : rI + 0.5;
        const idealR = (rI + rO) * 0.5;
        let best = null, bestScore = 1e9;
        for (let y = MARGIN; y + 4 <= N - MARGIN; y++) {
          for (let x = MARGIN; x + 4 <= N - MARGIN; x++) {
            if (!areaClearOfWalls(x, y, 4)) continue;
            const r = rectRange(x, y, 4, 4);
            if (r.min < minD - 0.001 || r.max > maxD + 0.001) continue;
            const dx = x + 2 - CX, dy = y + 2 - CY;
            const rad = isDiamond ? Math.abs(dx) + Math.abs(dy) : Math.max(Math.abs(dx), Math.abs(dy));
            const ang = Math.atan2(dy, dx);
            const score = angDiff(ang, targetAng) * 2.2 + Math.abs(rad - idealR) * 0.5 +
              hashJit(x, y, 'th_band', seed) * 0.2;
            if (score < bestScore) { bestScore = score; best = [x, y]; }
          }
        }
        if (best) return best;
      }
      return [CX - 2, CY - 2];
    }

    const thPos = chooseTH();
    thx = thPos[0]; thy = thPos[1];
    // Страховка: если центр занят (например, узкое кольцо), ищем ближайшую
    // свободную клетку внутри поля.
    if (!areaClearOfWalls(thx, thy, 4)) {
      let found = false;
      for (let rad = 0; rad < 12 && !found; rad++) {
        for (let dy = -rad; dy <= rad && !found; dy++) {
          for (let dx = -rad; dx <= rad && !found; dx++) {
            const x = thx + dx, y = thy + dy;
            if (areaClearOfWalls(x, y, 4)) { thx = x; thy = y; found = true; }
          }
        }
      }
    }
    const thObj = { type: 'citadel', level: levelFor('citadel', th), x: thx, y: thy };
    buildings.push(thObj);
    for (let yy = thy; yy < thy + 4; yy++) {
      for (let xx = thx; xx < thx + 4; xx++) bldG[idx(xx, yy)] = 1;
    }

    /* ---------- коридоры от ворот ---------- */
    if (hasWalls) {
      function markLaneCell(x, y) {
        if (!inField(x, y)) return false;
        const k = idx(x, y);
        if (wallG[k] || bldG[k]) return false;
        laneG[k] = 1;
        return true;
      }
      function corridorFrom(side, gateCells) {
        const inward = { N: [0, 1], S: [0, -1], E: [-1, 0], W: [1, 0] }[side];
        const xs = [], ys = [];
        for (let i = 0; i < gateCells.length; i++) {
          if (side === 'N' || side === 'S') xs.push(gateCells[i][0]);
          else ys.push(gateCells[i][1]);
          markLaneCell(gateCells[i][0], gateCells[i][1]);
        }
        // Широкие ворота (3 клетки) резервируют под коридор 2 клетки:
        // третий столбец остаётся для обороны у ворот, проход не сужается.
        const laneCells = gateCells.length > 2 ? gateCells.slice(0, 2) : gateCells;
        // Внешний подход — 2 клетки, чтобы внешние здания не загораживали ворота.
        for (let step = 1; step <= 2; step++) {
          let any = false;
          for (let i = 0; i < laneCells.length; i++) {
            let x, y;
            if (side === 'N' || side === 'S') {
              x = laneCells[i][0];
              y = laneCells[i][1] - inward[1] * step;
            } else {
              y = laneCells[i][1];
              x = laneCells[i][0] - inward[0] * step;
            }
            if (markLaneCell(x, y)) any = true;
          }
          if (!any) break;
        }
        // Внутренний коридор: для двойного кольца — через пояс до
        // внутренних ворот и ещё 2 клетки в ядро; для одного кольца —
        // короткая 3-клеточная воронка у ворот (не съедаем весь двор).
        const singleRingMax = th === 2 ? 1 : (th <= 4 ? 2 : 3);
        const coreStop = rI > 0 ? interiorMax(rI) - 0.5 : -1;
        for (let step = 1; step < N; step++) {
          if (rI <= 0 && step > singleRingMax) break;
          let stop = false;
          const cells = [];
          for (let i = 0; i < laneCells.length; i++) {
            let x, y;
            if (side === 'N' || side === 'S') {
              x = laneCells[i][0];
              y = laneCells[i][1] + inward[1] * step;
            } else {
              y = laneCells[i][1];
              x = laneCells[i][0] + inward[0] * step;
            }
            if (!inField(x, y)) { stop = true; break; }
            const cm = cellMetric(x, y);
            if (cm <= 2.5) { stop = true; break; }
            if (rI > 0 && cm < coreStop) { stop = true; break; }
            const k = idx(x, y);
            if (wallG[k] || bldG[k]) { stop = true; break; }
            cells.push([x, y]);
          }
          if (stop) break;
          for (let i = 0; i < cells.length; i++) laneG[idx(cells[i][0], cells[i][1])] = 1;
        }
      }
      const outerSides = Object.keys(gateInfo).filter(function (k) { return k.charAt(0) !== 'i'; });
      for (let i = 0; i < outerSides.length; i++) {
        const gi = gateInfo[outerSides[i]];
        corridorFrom(gi.side, gi.cells);
      }
      void innerGateSides;
    }

    /* ---------- перегородки и спицы ---------- */
    let dividerRuns = 0;
    let budget = 0;

    function canWallAt(x, y) {
      if (!inField(x, y)) return false;
      const k = idx(x, y);
      if (wallG[k] || gateG[k] || bldG[k] || laneG[k]) return false;
      return true;
    }

    function addSegment(cells, meta) {
      if (!cells || !cells.length || budget <= 0) return 0;
      const avail = [];
      for (let i = 0; i < cells.length; i++) {
        if (canWallAt(cells[i][0], cells[i][1])) avail.push(cells[i]);
      }
      if (!avail.length) return 0;
      let take = avail;
      let gapIdx = meta && meta.noGap ? -1 : Math.floor(avail.length / 2);
      let need = avail.length - (gapIdx >= 0 ? 1 : 0);
      if (need > budget) {
        if (budget < 2) return 0;
        take = avail.slice(0, budget);
        gapIdx = -1;
        need = take.length;
      }
      if (need <= 0 || take.length - (gapIdx >= 0 ? 1 : 0) <= 0) return 0;
      let added = 0;
      for (let i = 0; i < take.length; i++) {
        if (i === gapIdx) continue;
        const x = take[i][0], y = take[i][1];
        const k = idx(x, y);
        if (wallG[k] || gateG[k] || bldG[k] || laneG[k]) continue;
        wallG[k] = 1;
        walls.push({ x: x, y: y, level: wallLevel });
        added++;
      }
      if (!added) return 0;
      budget -= added;
      dividerRuns++;
      if (gapIdx >= 0 && take[gapIdx]) passageCells.push(take[gapIdx]);
      else if (gapIdx < 0 && take.length > 1 && budget >= 0) {
        // У обрезанного отрезка тоже оставляем намёк на проход: последняя
        // клетка у свободного конца не стена, а коридор (если там пусто).
        const end = take[take.length - 1];
        if (canWallAt(end[0], end[1])) passageCells.push([end[0], end[1]]);
      }
      return added;
    }

    function addDividers() {
      if (!hasWalls) return;
      const hardBudget = Math.max(0, wallLimit - walls.length);
      const wt = WALL_TARGETS[th];
      const targetWalls = wt ? Math.min(wallLimit, wt[param - 1]) : wallLimit;
      budget = clamp(targetWalls - walls.length, 0, hardBudget);
      if (budget <= 0) return;

      // Малая база TH2: короткие перегородки-«створки» у стен делят
      // двор на две камеры, не мешая двум складам внутри колец.
      if (th === 2 && spec.id === 'th2_two_cell') {
        const cells = [[CX - 4, CY - 2], [CX + 3, CY - 2]];
        addSegment(cells, { noGap: true });
        padWalls();
        return;
      }

      const occupiedByTH = function (x, y) {
        return x >= thx && x < thx + 4 && y >= thy && y < thy + 4;
      };
      void occupiedByTH;

      function innerCornerCell(cells, sx, sy) {
        let best = null, bestM = -1;
        for (let i = 0; i < cells.length; i++) {
          const c = cells[i];
          const dx = c[0] + 0.5 - CX, dy = c[1] + 0.5 - CY;
          if ((dx > 0 ? 1 : -1) !== sx || (dy > 0 ? 1 : -1) !== sy) continue;
          const m = Math.abs(dx) + Math.abs(dy);
          if (m > bestM || (m === bestM && (!best || c[0] < best[0] || (c[0] === best[0] && c[1] < best[1])))) {
            bestM = m; best = c;
          }
        }
        return best;
      }

      function stairPath(start, end) {
        let cx = start[0], cy = start[1];
        const cells = [];
        let phase = 0;
        let guard = 0;
        while ((cx !== end[0] || cy !== end[1]) && guard++ < 120) {
          if (phase === 0) {
            if (cx !== end[0]) cx += end[0] > cx ? 1 : -1;
            else cy += end[1] > cy ? 1 : -1;
          } else {
            if (cy !== end[1]) cy += end[1] > cy ? 1 : -1;
            else cx += end[0] > cx ? 1 : -1;
          }
          phase ^= 1;
          if (cx !== end[0] || cy !== end[1]) cells.push([cx, cy]);
        }
        return cells;
      }

      /* Диагональные спицы: от угла внутреннего кольца к углу внешнего. */
      function addDiagonalSpokes() {
        if (rI <= 0 || isDiamond) return;
        const all = [[1, -1], [1, 1], [-1, 1], [-1, -1]];
        let dirs = [];
        if (sim === 4) dirs = all.slice();
        else if (sim === 2) {
          dirs = param >= 3 ? all.slice() : [[1, -1], [-1, -1]];
        } else if (sim === 3) {
          const o = seed % 4;
          dirs = [all[o], all[(o + 1) % 4], all[(o + 2) % 4]];
        } else {
          const o = seed % 4;
          dirs = [all[o], all[(o + 2) % 4]];
          if (param >= 3) dirs.push(all[(o + 1) % 4]);
          if (param >= 5) dirs.push(all[(o + 3) % 4]);
        }
        for (let i = 0; i < dirs.length && budget > 0; i++) {
          const sx = dirs[i][0], sy = dirs[i][1];
          const a = innerCornerCell(innerRingCells, sx, sy);
          const b = innerCornerCell(outerRingCells, sx, sy);
          if (!a || !b) continue;
          const path = stairPath(a, b);
          if (path.length >= 2) addSegment(path);
        }
      }

      /* Осевые спицы на сторонах без ворот. */
      function addCardinalSpokes() {
        if (rI <= 0) return;
        const sides = ['N', 'E', 'S', 'W'].filter(function (s) {
          return !gateInfo[s] && !gateInfo['in_' + s];
        });
        for (let si = 0; si < sides.length && budget > 0; si++) {
          const side = sides[si];
          const cells = [];
          for (let k = rI + 1; k <= rO - 1; k++) {
            if (side === 'N') cells.push([CX - 1, CY - k]);
            else if (side === 'S') cells.push([CX - 1, CY + k - 1]);
            else if (side === 'E') cells.push([CX + k - 1, CY - 1]);
            else cells.push([CX - k, CY - 1]);
          }
          if (cells.length >= 1) addSegment(cells);
        }
      }

      /* Перегородки ядра: от внутреннего кольца к центральному двору. */
      function addCoreDividers() {
        if (rI < 6) return;
        const sides = ['N', 'E', 'S', 'W'].filter(function (s) {
          return !gateInfo['in_' + s];
        });
        for (let si = 0; si < sides.length && budget > 0; si++) {
          const side = sides[si];
          const cells = [];
          for (let k = rI - 1; k >= 4; k--) {
            if (side === 'N') cells.push([CX - 1, CY - k]);
            else if (side === 'S') cells.push([CX - 1, CY + k - 1]);
            else if (side === 'E') cells.push([CX + k - 1, CY - 1]);
            else cells.push([CX - k, CY - 1]);
          }
          if (cells.length >= 1) addSegment(cells);
        }
      }

      /* Одно кольцо (TH2–TH4): перегородки от внешнего кольца внутрь. */
      function addSingleRingDividers() {
        if (rI > 0) return;
        const startK = rO - 1;
        const sides = ['N', 'E', 'S', 'W'].filter(function (s) { return !gateInfo[s]; });
        for (let si = 0; si < sides.length && budget > 0; si++) {
          const side = sides[si];
          const cells = [];
          for (let k = startK; k >= 4; k--) {
            if (side === 'N') cells.push([CX - 1, CY - k]);
            else if (side === 'S') cells.push([CX - 1, CY + k - 1]);
            else if (side === 'E') cells.push([CX + k - 1, CY - 1]);
            else cells.push([CX - k, CY - 1]);
          }
          if (cells.length >= 1) addSegment(cells);
        }
        if (isDiamond) return;
        const corners = [[1, -1], [1, 1], [-1, 1], [-1, -1]];
        let dirs;
        if (sim === 4) dirs = corners.slice();
        else if (sim === 2) dirs = param >= 3 ? corners.slice() : [[1, -1], [-1, -1]];
        else if (sim === 3) {
          const o = seed % 4;
          dirs = [corners[o], corners[(o + 1) % 4], corners[(o + 2) % 4]];
        } else {
          const o = seed % 4;
          dirs = [corners[o], corners[(o + 2) % 4]];
          if (param >= 3) dirs.push(corners[(o + 1) % 4]);
        }
        for (let i = 0; i < dirs.length && budget > 0; i++) {
          const sx = dirs[i][0], sy = dirs[i][1];
          const a = innerCornerCell(outerRingCells, sx, sy);
          if (!a) continue;
          // Цель — клетка ближе к центру по той же диагонали.
          const tx = sx > 0 ? CX + 3 : CX - 4;
          const ty = sy > 0 ? CY + 3 : CY - 4;
          const path = stairPath(a, [tx, ty]);
          // Отбрасываем клетки у самой Цитадели (они всё равно заняты).
          const trimmed = path.filter(function (c) {
            return !(c[0] >= thx - 1 && c[0] <= thx + 4 && c[1] >= thy - 1 && c[1] <= thy + 4);
          });
          if (trimmed.length >= 2) addSegment(trimmed);
        }
      }

      /* Мёртвая зона (Вороны): спицы только в ядре и короткие рёбра у
         внешнего кольца, чтобы полоса оставалась пустой. */
      function addDeadzoneRim() {
        const corners = [[1, -1], [1, 1], [-1, 1], [-1, -1]];
        for (let i = 0; i < corners.length && budget > 0; i++) {
          const sx = corners[i][0], sy = corners[i][1];
          const a = innerCornerCell(outerRingCells, sx, sy);
          if (!a) continue;
          const cells = [];
          for (let k = 1; k <= 4; k++) {
            const x = a[0] - sx * k;
            const y = a[1] - sy * k;
            if (inField(x, y) && cellMetric(x, y) > interiorMax(rO) - 4.5) cells.push([x, y]);
          }
          if (cells.length >= 2) addSegment(cells);
        }
      }

      if (th === 2) {
        padWalls();
        return;
      }
      if (rI > 0) {
        if (spec.deadzone) {
          addCoreDividers();
          addDeadzoneRim();
          addCardinalSpokes();
        } else {
          addDiagonalSpokes();
          addCardinalSpokes();
          addCoreDividers();
        }
      } else {
        addSingleRingDividers();
      }
      padWalls();
    }

    /* Добираем остаток бюджета стен до целевого числа: утолщаем углы
       колец/стыки (структурные контрфорсы), сохраняя симметрию. Это не
       случайный мусор: клетки только вплотную к уже стоящим стенам и
       вне коридоров/ворот. */
    function padWalls() {
      if (budget <= 0 || rO <= 0) return;
      const corners = [
        [CX - rO + 1, CY - rO + 1], [CX + rO - 1, CY - rO + 1],
        [CX - rO + 1, CY + rO - 1], [CX + rO - 1, CY + rO - 1]
      ];
      let guard = 0;
      while (budget > 0 && guard++ < 240) {
        let best = null, bestScore = 1e9;
        for (let y = MARGIN; y < N - MARGIN; y++) {
          for (let x = MARGIN; x < N - MARGIN; x++) {
            if (!canWallAt(x, y)) continue;
            const k = idx(x, y);
            let touch = 0;
            if (x > 0 && wallG[k - 1]) touch++;
            if (x < N - 1 && wallG[k + 1]) touch++;
            if (y > 0 && wallG[k - N]) touch++;
            if (y < N - 1 && wallG[k + N]) touch++;
            if (!touch) continue;
            let cd = 99;
            for (let i = 0; i < corners.length; i++) {
              const c = corners[i];
              const d = Math.max(Math.abs(x - c[0]), Math.abs(y - c[1]));
              if (d < cd) cd = d;
            }
            const rad = cellMetric(x, y);
            if (th === 2 && rad <= interiorMax(rO) + 0.01) continue;
            const outsidePen = rad > interiorMax(rO) + 0.01 ? 0.6 : 0;
            const sc = cd * 0.9 - touch * 0.55 + outsidePen +
              hashJit(x, y, 'pad', seed) * 0.35;
            if (sc < bestScore) { bestScore = sc; best = [x, y]; }
          }
        }
        if (!best) break;
        let pts = [{ x: best[0], y: best[1] }];
        const useSym = sim === 4 ? 4 : sim === 2 ? 2 : 1;
        if (useSym > 1 && budget >= useSym) {
          const raw = groupPoints(best[0], best[1], 1, useSym, false);
          let ok = true;
          const seen = Object.create(null);
          for (let i = 0; i < raw.length; i++) {
            const p = raw[i];
            const key = p.x + ',' + p.y;
            if (seen[key] || !canWallAt(p.x, p.y) || !inBounds(p.x, p.y, 1, 1)) { ok = false; break; }
            seen[key] = 1;
          }
          if (ok) pts = raw;
        }
        for (let i = 0; i < pts.length; i++) {
          if (budget <= 0) break;
          const x = pts[i].x, y = pts[i].y;
          if (!canWallAt(x, y)) continue;
          const k = idx(x, y);
          wallG[k] = 1;
          walls.push({ x: x, y: y, level: wallLevel });
          budget--;
        }
      }
    }

    if (hasWalls) addDividers();
    rebuildSolid();
    const wallTargetFinal = (function () {
      if (!hasWalls) return 0;
      const wt = WALL_TARGETS[th];
      return wt ? Math.min(wallLimit, wt[param - 1]) : wallLimit;
    })();

    /* ---------- карта расстояний до стен ---------- */
    const wallDist = new Uint16Array(SIZE);
    (function buildWallDist() {
      wallDist.fill(999);
      const q = [];
      for (let i = 0; i < walls.length; i++) {
        const w = walls[i];
        const k = idx(w.x, w.y);
        if (wallDist[k] !== 0) { wallDist[k] = 0; q.push(k); }
      }
      let head = 0;
      while (head < q.length) {
        const cur = q[head++];
        const cx = cur % N, cy = (cur / N) | 0;
        const d = wallDist[cur] + 1;
        if (cx > 0 && wallDist[cur - 1] > d) { wallDist[cur - 1] = d; q.push(cur - 1); }
        if (cx < N - 1 && wallDist[cur + 1] > d) { wallDist[cur + 1] = d; q.push(cur + 1); }
        if (cy > 0 && wallDist[cur - N] > d) { wallDist[cur - N] = d; q.push(cur - N); }
        if (cy < N - 1 && wallDist[cur + N] > d) { wallDist[cur + N] = d; q.push(cur + N); }
      }
    })();

    /* ---------- зоны и размещение зданий ---------- */
    function zoneOk(zone, x, y, s) {
      if (th === 1) return true;
      if (!hasWalls) return true;
      const r = rectRange(x, y, s, s);
      if (zone === 'outside') {
        return r.min >= (isDiamond ? rO + 1 : rO + 0.5) - 0.001;
      }
      if (zone === 'inside') return r.max <= interiorMax(rO) + 0.001;
      if (zone === 'core') {
        if (rI > 0) return r.max <= interiorMax(rI) + 0.001;
        return r.max <= interiorMax(rO) + 0.001;
      }
      if (zone === 'mid' || zone === 'rim') {
        if (rI <= 0) return false;
        if (r.max > interiorMax(rO) + 0.001) return false;
        let minReq = isDiamond ? rI + 1 : rI + 0.5;
        if (spec.deadzone) minReq += 3.0;
        return r.min >= minReq - 0.001;
      }
      return true;
    }

    function allowedZone(x, y, s, zones) {
      for (let i = 0; i < zones.length; i++) {
        if (zoneOk(zones[i], x, y, s)) return zones[i];
      }
      return null;
    }

    function zonesFor(type) {
      const cat = categoryOf(type);
      if (th === 1) {
        if (cat === 'storage' || cat === 'defense' ||
            type === 'sky_fortress' || type === 'troop_workshop' || type === 'heroes_hall') {
          return ['core', 'outside'];
        }
        return ['outside'];
      }
      if (cat === 'storage') return ['core', 'mid'];
      if (type === 'sky_fortress' || type === 'troop_workshop' || type === 'heroes_hall') {
        return ['core', 'mid'];
      }
      if (cat === 'defense') {
        if (type === 'sky_shield') return ['mid', 'core'];
        if (type === 'lightning_rod' || type === 'windmill' ||
            type === 'yadrostrel' || type === 'arbalest_tower') return ['mid', 'core'];
        return ['core', 'mid'];
      }
      return ['outside'];
    }

    function idealRadiusFor(type, zone, s) {
      const cat = categoryOf(type);
      if (th === 1) {
        if (zone === 'outside') return spec.id === 'th1_open_yard' ? 9.5 : 6.0;
        if (cat === 'defense') return 2.9;
        return 3.3;
      }
      if (!hasWalls) return 3.5;
      if (zone === 'outside') return rO + s / 2 + (s >= 4 ? 0.8 : 1.0);
      if (rI > 0) {
        if (zone === 'core') {
          if (cat === 'storage') return Math.min(rI - 2.2, 3.0 + rI * 0.32);
          if (type === 'sky_fortress' || type === 'troop_workshop' || type === 'heroes_hall') {
            return Math.min(rI - 2.5, 2.4 + rI * 0.20);
          }
          return Math.min(rI - 1.8, 3.2 + rI * 0.42);
        }
        if (zone === 'mid' || zone === 'rim') {
          let base = (rI + rO) * 0.5;
          if (spec.deadzone) base = (rI + 3.5 + interiorMax(rO)) * 0.5;
          return base;
        }
      }
      if (cat === 'storage') return Math.max(3.3, rO * 0.43);
      if (type === 'sky_fortress' || type === 'troop_workshop' || type === 'heroes_hall') {
        return Math.max(3.4, rO * 0.40);
      }
      if (cat === 'defense') return Math.max(4.0, rO * 0.66);
      return Math.max(3.5, rO * 0.5);
    }

    const placedAngles = Object.create(null);
    const outsideAngles = [];

    function minWallDistRect(x, y, s) {
      let md = 99;
      for (let yy = y; yy < y + s; yy++) {
        for (let xx = x; xx < x + s; xx++) {
          const d = wallDist[idx(xx, yy)];
          if (d < md) md = d;
        }
      }
      return md;
    }

    function touchBuildingCells(x, y, s) {
      let n = 0;
      for (let k = x - 1; k <= x + s; k++) {
        if (k < 0 || k >= N) continue;
        if (y > 0 && bldG[(y - 1) * N + k]) n++;
        if (y + s < N && bldG[(y + s) * N + k]) n++;
      }
      for (let k = y; k < y + s; k++) {
        if (x > 0 && bldG[k * N + x - 1]) n++;
        if (x + s < N && bldG[k * N + x + s]) n++;
      }
      return n;
    }

    function scoreAt(type, x, y, s, zone, totalCount, dense) {
      const cx = x + s / 2 - CX, cy = y + s / 2 - CY;
      const rad = isDiamond ? Math.abs(cx) + Math.abs(cy) : Math.max(Math.abs(cx), Math.abs(cy));
      const ideal = idealRadiusFor(type, zone, s);
      let sc = Math.abs(rad - ideal) * 2.2;
      if (dense) return sc + hashJit(x, y, type, seed) * 0.06;
      const md = minWallDistRect(x, y, s);
      if (md <= 1) sc += 0.35;
      else if (md === 2) sc += 0.05;
      const touch = touchBuildingCells(x, y, s);
      if (touch) sc += Math.min(touch, 6) * 0.10;
      sc += hashJit(x, y, type, seed) * 0.18;
      const ang = Math.atan2(cy, cx);
      if (zone === 'outside') {
        for (let i = 0; i < outsideAngles.length; i++) {
          const d = angDiff(ang, outsideAngles[i]);
          const minSep = 0.165;
          if (d < minSep) sc += (minSep - d) * 32;
        }
      } else {
        const prev = placedAngles[type] || [];
        if (prev.length && totalCount > 1) {
          const sep = TAU / Math.max(2, Math.min(8, totalCount));
          const minSep = sep * 0.72;
          for (let i = 0; i < prev.length; i++) {
            const d = angDiff(ang, prev[i]);
            if (d < minSep) sc += (minSep - d) * 5.0;
          }
        }
        // ПВО и ветряные мельницы тянем к углам/диагоналям, чтобы две
        // установки не вставали рядом на одной грани.
        if (type === 'sky_shield' || type === 'windmill') {
          const diag = [Math.PI / 4, 3 * Math.PI / 4, -3 * Math.PI / 4, -Math.PI / 4];
          let dd = Math.PI;
          for (let i = 0; i < diag.length; i++) dd = Math.min(dd, angDiff(ang, diag[i]));
          sc += dd * 1.2;
        }
      }
      return sc;
    }

    function rot90(x, y, s) {
      const ox = x - CX, oy = y - CY;
      return { x: CX + oy, y: CY - ox - s };
    }
    function rot180(x, y, s) {
      return { x: 2 * CX - x - s, y: 2 * CY - y - s };
    }
    function mirrorV(x, y, s) {
      return { x: 2 * CX - x - s, y: y };
    }
    function groupPoints(x, y, s, k, opposite) {
      const pts = [{ x: x, y: y }];
      if (k === 4) {
        let p = { x: x, y: y };
        for (let i = 0; i < 3; i++) {
          p = rot90(p.x, p.y, s);
          pts.push({ x: p.x, y: p.y });
        }
      } else if (k === 2) {
        pts.push(opposite ? rot180(x, y, s) : mirrorV(x, y, s));
      }
      return pts;
    }

    function markBuilding(type, x, y) {
      const s = sizeOf(type)[0];
      buildings.push({ type: type, level: levelFor(type, th), x: x, y: y });
      for (let yy = y; yy < y + s; yy++) {
        for (let xx = x; xx < x + s; xx++) bldG[idx(xx, yy)] = 1;
      }
    }

    function tryPlaceGroup(type, k, zones, symUse, totalCount, dense) {
      const s = sizeOf(type)[0];
      const opposite = (symUse === 4) ||
        (spec.airSpread && type === 'sky_shield' && symUse === 2);
      const useSym = k > 1 ? symUse : 1;
      let best = null, bestScore = 1e9;
      for (let y = MARGIN; y + s <= N - MARGIN; y++) {
        for (let x = MARGIN; x + s <= N - MARGIN; x++) {
          if (!rectFree(x, y, s)) continue;
          const z0 = allowedZone(x, y, s, zones);
          if (!z0) continue;
          let pts;
          if (k === 1) {
            pts = [{ x: x, y: y, z: z0 }];
          } else {
            const raw = groupPoints(x, y, s, k, opposite);
            pts = [];
            let ok = true;
            for (let i = 0; i < raw.length; i++) {
              const p = raw[i];
              let dup = false;
              for (let j = 0; j < i; j++) {
                if (Math.abs(pts[j].x - p.x) < s && Math.abs(pts[j].y - p.y) < s) {
                  dup = true; break;
                }
              }
              if (dup || !rectFree(p.x, p.y, s)) { ok = false; break; }
              const pz = allowedZone(p.x, p.y, s, zones);
              if (!pz) { ok = false; break; }
              pts.push({ x: p.x, y: p.y, z: pz });
            }
            if (!ok) continue;
          }
          let sc = 0;
          for (let i = 0; i < pts.length; i++) {
            sc += scoreAt(type, pts[i].x, pts[i].y, s, pts[i].z, totalCount, dense);
          }
          // Небольшая поправка за симметрию: группы не должны «разъезжаться»
          // по разным зонам (ядро/пояс).
          if (pts.length > 1 && pts[0].z !== pts[pts.length - 1].z) sc += 1.2;
          if (sc < bestScore) { bestScore = sc; best = { pts: pts }; }
        }
      }
      if (!best) return false;
      for (let i = 0; i < best.pts.length; i++) {
        markBuilding(type, best.pts[i].x, best.pts[i].y);
      }
      rebuildSolid();
      for (let i = 0; i < best.pts.length; i++) {
        const p = best.pts[i];
        const ang = Math.atan2(p.y + s / 2 - CY, p.x + s / 2 - CX);
        if (p.z === 'outside') outsideAngles.push(ang);
        else (placedAngles[type] = placedAngles[type] || []).push(ang);
      }
      return true;
    }

    function placeType(type, count, zones, symUse, totalCount, dense) {
      if (count <= 0) return 0;
      const sizes = symUse >= 4 ? [4, 2, 1] : symUse === 2 ? [2, 1] : [1];
      let left = count, placed = 0, guard = 0;
      while (left > 0 && guard++ < 40) {
        let done = false;
        for (let i = 0; i < sizes.length; i++) {
          const k = sizes[i];
          if (left < k) continue;
          if (k > 1 && symUse === 2 && type === 'sky_shield' && spec.airSpread) {
            // пара ПВО — в противоположные углы
          }
          if (tryPlaceGroup(type, k, zones, symUse, totalCount, dense)) {
            left -= k; placed += k; done = true; break;
          }
        }
        if (!done) break;
      }
      return placed;
    }

    function countOf(lim) {
      if (!lim) return 0;
      return Math.max(1, Math.min(lim, Math.ceil(lim * SHARE[param - 1] - 1e-9)));
    }

    const BUILD_ORDER_PROTECTED_FIRST = [
      'sky_fortress', 'heroes_hall', 'troop_workshop',
      'gold_barn', 'ether_storage', 'mrak_storage',
      'sun_lighthouse', 'ballista', 'sky_shield', 'charodey_tower', 'rock_thrower',
      'bomb_thrower', 'lightning_rod', 'windmill', 'yadrostrel', 'arbalest_tower',
      'airship', 'gold_vein', 'cloud_catcher', 'deep_drill',
      'training_yard', 'lair',
      'spell_cauldron', 'dark_cauldron', 'masters_house'
    ];
    const BUILD_ORDER_TH2 = [
      'gold_barn', 'ether_storage', 'mrak_storage',
      'sky_fortress', 'heroes_hall', 'troop_workshop',
      'sun_lighthouse', 'ballista', 'sky_shield', 'charodey_tower', 'rock_thrower',
      'bomb_thrower', 'lightning_rod', 'windmill', 'yadrostrel', 'arbalest_tower',
      'airship', 'gold_vein', 'cloud_catcher', 'deep_drill',
      'training_yard', 'lair',
      'spell_cauldron', 'dark_cauldron', 'masters_house'
    ];
    const BUILD_ORDER = th === 2 ? BUILD_ORDER_TH2 : BUILD_ORDER_PROTECTED_FIRST;
    const missing = [];
    const placedCounts = Object.create(null);

    for (let oi = 0; oi < BUILD_ORDER.length; oi++) {
      const type = BUILD_ORDER[oi];
      const def = defOf(type);
      if (!def || pveUnlockTH(type, def) > th) continue;
      const lim = pveLimitFor(type, limits);
      if (!lim) continue;
      const total = countOf(lim);
      const zones = zonesFor(type);
      const cat = categoryOf(type);
      let symUse = sim === 4 ? 4 : sim === 2 ? 2 : 1;
      if (th === 1 || zones[0] === 'outside') symUse = 1;
      const sz = sizeOf(type);
      if (sz[0] !== sz[1]) symUse = 1;

      let placed = 0;
      // TH2: два склада ставим в заранее выбранные камеры, чтобы они
      // гарантированно поместились внутри единственного кольца.
      if (th === 2 && (type === 'gold_barn' || type === 'ether_storage') && total === 1) {
        const spots = spec.id === 'th2_two_cell'
          ? [[CX - 3, CY - 3], [CX, CY - 3]]
          : [[CX - 5, CY - 2], [CX + 2, CY - 2]];
        const sp = spots[type === 'gold_barn' ? 0 : 1];
        if (rectFree(sp[0], sp[1], 3) && allowedZone(sp[0], sp[1], 3, zones)) {
          markBuilding(type, sp[0], sp[1]);
          rebuildSolid();
          placed = 1;
        }
      }
      const denseFirst = th >= 3 && (cat === 'defense' || cat === 'storage' ||
        type === 'sky_fortress' || type === 'troop_workshop' || type === 'heroes_hall') &&
        type !== 'sky_shield' && type !== 'windmill';
      if (placed < total) placed += placeType(type, total - placed, [zones[0]], symUse, total, denseFirst);
      if (placed < total && zones[1]) {
        placed += placeType(type, total - placed, [zones[1]], 1, total, false);
      }
      if (placed < total) {
        const protectedType = cat === 'defense' || cat === 'storage' ||
          type === 'sky_fortress' || type === 'troop_workshop' || type === 'heroes_hall';
        if (protectedType && hasWalls) {
          // Сначала пробуем любую внутреннюю зону без симметрии, затем —
          // плотнее (вплотную), но всё ещё внутри стен.
          placed += placeType(type, total - placed, ['inside'], 1, total, true);
          if (placed < total) placed += placeType(type, total - placed, ['core'], 1, total, true);
          if (placed < total) placed += placeType(type, total - placed, ['mid'], 1, total, true);
          // Склады обязаны остаться внутри стен. Остальному «сердцу»
          // (замок/лаборатория/оборона) на тесных TH2–TH3 разрешаем
          // вынестись к стене только как крайний резерв.
          if (placed < total && cat !== 'storage') {
            placed += placeType(type, total - placed, ['outside'], 1, total, true);
          }
        } else if (!hasWalls) {
          placed += placeType(type, total - placed, ['core', 'outside'], 1, total, true);
        } else {
          placed += placeType(type, total - placed, ['outside'], 1, total, true);
        }
      }
      placedCounts[type] = placed;
      if (placed < total) missing.push(type + ':' + placed + '/' + total);
    }

    /* ---------- ловушки: коридоры, ворота, проходы, ПВО ---------- */
    function buildTraps() {
      if (th < 3) return;
      const trapDefs = [];
      const dataB = (Sky.Data && Sky.Data.buildings) || {};
      for (const id in dataB) {
        const d = dataB[id];
        if (!d || d.category !== 'trap') continue;
        if ((d.unlockTH || 1) > th) continue;
        if (!d.levels || !d.levels.length) continue;
        trapDefs.push(d);
      }
      if (!trapDefs.length) return;
      trapDefs.sort(function (a, b) {
        return (a.unlockTH || 1) - (b.unlockTH || 1) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      });
      const maxTraps = Math.max(0, limits.maxTraps | 0 || (thData && thData.maxTraps) | 0);
      if (!maxTraps) return;
      let trapCount = Math.round(maxTraps * TRAP_SHARE[param - 1]);
      if (trapCount < 1) trapCount = 1;
      trapCount = Math.min(trapCount, maxTraps);

      const used = new Uint8Array(SIZE);
      function cellFreeForTrap(x, y) {
        if (x < MARGIN || y < MARGIN || x >= N - MARGIN || y >= N - MARGIN) return false;
        const k = idx(x, y);
        return !wallG[k] && !bldG[k] && !used[k];
      }

      const gateSet = Object.create(null);
      for (let i = 0; i < gateCellsAll.length; i++) {
        gateSet[gateCellsAll[i][0] + ',' + gateCellsAll[i][1]] = 1;
      }
      const passageSet = Object.create(null);
      for (let i = 0; i < passageCells.length; i++) {
        passageSet[passageCells[i][0] + ',' + passageCells[i][1]] = 1;
      }
      const adBuildings = buildings.filter(function (b) { return b.type === 'sky_shield'; });
      const coreLimit = rI > 0 ? interiorMax(rI) : interiorMax(rO);
      const outerLimit = interiorMax(rO);

      const groundList = [];
      const airList = [];
      for (let y = MARGIN; y < N - MARGIN; y++) {
        for (let x = MARGIN; x < N - MARGIN; x++) {
          if (!cellFreeForTrap(x, y)) continue;
          const k = idx(x, y);
          const d = cellMetric(x, y);
          const isGate = !!gateSet[x + ',' + y];
          const isPassage = !!passageSet[x + ',' + y];
          const inCorridor = isGate || !!laneG[k] || isPassage;
          const inside = d <= interiorMax(rO) + 0.01 || isGate;
          if (inCorridor && inside) {
            let nearGate = 99;
            for (let gi = 0; gi < gateCellsAll.length; gi++) {
              const gc = gateCellsAll[gi];
              const md = Math.abs(gc[0] - x) + Math.abs(gc[1] - y);
              if (md < nearGate) nearGate = md;
            }
            let sc = nearGate * 0.65;
            if (isPassage) sc -= 1.2;
            if (isGate) sc -= 0.4;
            // ловушки не ставим вплотную к внешней стене, кроме самих ворот
            const wd = wallDist[k];
            if (wd <= 1 && !isGate && !isPassage) sc += 0.5;
            sc += hashJit(x, y, 'trap_g', seed) * 0.4;
            groundList.push({ x: x, y: y, sc: sc });
          }
          if (d <= outerLimit + 0.01 && adBuildings.length) {
            let adD = 99;
            for (let ai = 0; ai < adBuildings.length; ai++) {
              const a = adBuildings[ai];
              const md = Math.abs(a.x + 1.5 - x - 0.5) + Math.abs(a.y + 1.5 - y - 0.5);
              if (md < adD) adD = md;
            }
            let sc = Math.abs(adD - 2.2) * 1.1;
            const wdA = wallDist[k];
            if (wdA <= 1) sc += 0.8;
            if (inCorridor) sc -= 0.5;
            sc += hashJit(x, y, 'trap_a', seed) * 0.4;
            airList.push({ x: x, y: y, sc: sc });
          } else if (d <= coreLimit + 0.01) {
            let sc = Math.abs(d - coreLimit * 0.5) * 0.5;
            sc += hashJit(x, y, 'trap_a', seed) * 0.4;
            airList.push({ x: x, y: y, sc: sc });
          }
        }
      }
      groundList.sort(function (a, b) { return a.sc - b.sc || a.y - b.y || a.x - b.x; });
      airList.sort(function (a, b) { return a.sc - b.sc || a.y - b.y || a.x - b.x; });
      // Если коридоров мало (маленькая база) — добираем любые клетки внутри стен,
      // но подальше от самой стены.
      const fallbackList = [];
      for (let y = MARGIN; y < N - MARGIN; y++) {
        for (let x = MARGIN; x < N - MARGIN; x++) {
          if (!cellFreeForTrap(x, y)) continue;
          const k = idx(x, y);
          if (wallDist[k] < 2) continue;
          const d = cellMetric(x, y);
          if (d > interiorMax(rO) + 0.01) continue;
          fallbackList.push({ x: x, y: y, sc: hashJit(x, y, 'trap_f', seed) });
        }
      }
      fallbackList.sort(function (a, b) { return a.sc - b.sc; });

      const ptr = { gi: 0, ai: 0, fi: 0 };
      const trapStart = (seed >>> 4) % trapDefs.length;
      function pickFrom(list, key) {
        let i = ptr[key];
        while (i < list.length && !cellFreeForTrap(list[i].x, list[i].y)) i++;
        if (i >= list.length) { ptr[key] = i; return null; }
        ptr[key] = i + 1;
        return list[i];
      }
      for (let i = 0; i < trapCount; i++) {
        let def = trapDefs[(trapStart + i) % trapDefs.length];
        let wantAir = def.targets === 'air';
        let chosen = null;
        if (wantAir) {
          chosen = pickFrom(airList, 'ai');
          if (!chosen) { chosen = pickFrom(groundList, 'gi'); }
        } else {
          chosen = pickFrom(groundList, 'gi');
          if (!chosen) { chosen = pickFrom(airList, 'ai'); }
        }
        if (!chosen) {
          chosen = pickFrom(fallbackList, 'fi');
          if (!chosen) {
            // последний шанс — любая свободная клетка внутри поля
            for (let y2 = MARGIN; y2 < N - MARGIN && !chosen; y2++) {
              for (let x2 = MARGIN; x2 < N - MARGIN && !chosen; x2++) {
                if (cellFreeForTrap(x2, y2)) chosen = { x: x2, y: y2 };
              }
            }
          }
          if (!chosen) break;
        }
        used[idx(chosen.x, chosen.y)] = 1;
        traps.push({ type: def.id, x: chosen.x, y: chosen.y, level: levelFor(def.id, th) });
        void wantAir;
      }
    }
    buildTraps();

    /* ---------- защитные герои возле Зала героев ----------
       Доступные герои: все, у кого unlockTH <= TH; уровень =
       max(1, TH - unlockTH + 1). Точка спавна — свободная клетка рядом
       с Залом героев (не внутри зданий/стен/ловушек и не у края поля). */
    function buildHeroDefenders() {
      const hall = buildings.find(function (b) { return b.type === 'heroes_hall'; });
      if (!hall) return [];
      const hs = sizeOf('heroes_hall');
      const hw = hs[0], hh = hs[1];
      const hcx = hall.x + hw / 2, hcy = hall.y + hh / 2;
      const units = (Sky.Data && Sky.Data.units) || {};
      const order = ['strazh', 'ohotnica', 'iskrozhrets', 'klinok', 'grozoderzhets'];
      const list = [];
      const seenHero = Object.create(null);
      function addHero(id) {
        if (seenHero[id]) return;
        const d = units[id];
        if (!d || d.kind !== 'hero') return;
        const unlock = d.unlockTH || 1;
        if (unlock > th) return;
        seenHero[id] = 1;
        const maxLvl = (d.levels && d.levels.length) || 10;
        list.push({ id: id, level: clamp(Math.max(1, th - unlock + 1), 1, maxLvl) });
      }
      for (let i = 0; i < order.length; i++) addHero(order[i]);
      for (const id in units) addHero(id);
      if (!list.length) return [];

      const trapUsed = Object.create(null);
      for (let i = 0; i < traps.length; i++) {
        trapUsed[traps[i].x + ',' + traps[i].y] = 1;
      }
      const hallInside = hasWalls
        ? cellMetric(Math.floor(hcx), Math.floor(hcy)) <= interiorMax(rO) + 0.6
        : false;
      function cellOk(x, y) {
        if (x < MARGIN || y < MARGIN || x >= N - MARGIN || y >= N - MARGIN) return false;
        if (x >= hall.x && x < hall.x + hw && y >= hall.y && y < hall.y + hh) return false;
        if (wallG[idx(x, y)] || bldG[idx(x, y)]) return false;
        if (trapUsed[x + ',' + y]) return false;
        return true;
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
            // У Зала 3×3 соседние клетки по сторонам дают ~2.0–2.24 от центра.
            let sc = Math.abs(dc - 2.15) * 2.4;
            if (dc > 2.6) sc += (dc - 2.6) * 3.0;
            if (minOther < 2.6) sc += (2.6 - minOther) * 1.1;
            if (hasWalls && hallInside) {
              const d = cellMetric(x, y);
              if (d <= interiorMax(rO) + 0.01) sc -= 0.7;
              else sc += 0.9;
            }
            const ang = Math.atan2(y + 0.5 - hcy, x + 0.5 - hcx);
            const pref = hi * (TAU / Math.max(1, list.length));
            let da = Math.abs(ang - pref);
            if (da > Math.PI) da = TAU - da;
            sc += da * 0.12;
            sc += hashJit(x, y, 'hero' + hi, seed) * 0.18;
            if (sc < bestScore) { bestScore = sc; best = { x: x, y: y }; }
          }
        }
        if (!best) continue;
        taken[best.x + ',' + best.y] = 1;
        out.push({ id: list[hi].id, level: list[hi].level, x: best.x, y: best.y });
      }
      return out;
    }
    const heroDefenders = buildHeroDefenders();

    /* ---------- лут: 15–25 % ёмкости складов ---------- */
    const lootRng = mulberry32((seed ^ 0x9E3779B9) >>> 0);
    let capG = 0, capE = 0, capD = 0;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      const d = defOf(b.type);
      if (!d || d.category !== 'storage') continue;
      const ld = levelDataOf(b.type, b.level) || {};
      const cap = ld.capacity || 0;
      if (b.type === 'gold_barn') capG += cap;
      else if (b.type === 'ether_storage') capE += cap;
      else if (b.type === 'mrak_storage') capD += cap;
    }
    const thCap = (thData && thData.storageCap) || { gold: 0, elixir: 0, dark: 0 };
    capG = Math.max(capG, (thCap.gold || 0) * 0.5);
    capE = Math.max(capE, (thCap.elixir || 0) * 0.5);
    capD = Math.max(capD, (thCap.dark || 0) * 0.5);
    const shareLoot = clamp(0.15 + 0.055 * (param - 1) / 4 + lootRng() * 0.04, 0.15, 0.25);
    const econ = (Sky.Data.economy && Sky.Data.economy.costScale) || 1;
    const minLoot = th <= 2 ? 300 : 0;
    const loot = {
      gold: Math.max(minLoot, Math.round(capG * shareLoot * econ)),
      elixir: Math.max(minLoot, Math.round(capE * shareLoot * econ)),
      dark: Math.round(capD * shareLoot * econ)
    };

    const rings = rI > 0 ? [rI, rO] : (rO > 0 ? [rO] : []);
    const compartments = hasWalls ? ((rI > 0 ? 2 : 1) + dividerRuns) : 1;

    return {
      th: th,
      seed: level.seed,
      specId: spec.id,
      role: role,
      archetype: spec.name || '',
      buildings: buildings,
      walls: walls,
      traps: traps,
      heroes: heroDefenders,
      loot: loot,
      rings: rings,
      gates: Object.keys(gateInfo).filter(function (k) { return k.indexOf('in_') !== 0; }).map(function (k) {
        return { side: k, width: gateInfo[k].width };
      }),
      compartments: compartments,
      difficulty: diff,
      meta: {
        outerR: rO,
        innerR: rI,
        gateWidth: hasWalls ? (spec.wideGate ? 3 : (isDiamond || th === 2 ? 2 : 2)) : 0,
        dividerRuns: dividerRuns,
        wallBudgetTarget: wallTargetFinal,
        geometry: geom,
        deadzone: !!spec.deadzone,
        gateCells: gateCellsAll.map(function (c) { return { x: c[0], y: c[1] }; }),
        missing: missing
      }
    };
  }

  /* ================================================================
     Валидация и нормализация результата
     ================================================================ */
  function validate(raw) {
    if (!raw || !Array.isArray(raw.buildings)) return null;
    const th = clamp(raw.th | 0, 1, (C && C.MAX_TH) || 10);
    const occ = new Uint8Array(N * N);
    const out = [];

    for (let i = 0; i < raw.buildings.length; i++) {
      const b = raw.buildings[i];
      if (!b || !defOf(b.type)) return null;
      if (b.type === 'wall') continue;
      const s = sizeOf(b.type);
      const x = b.x | 0, y = b.y | 0;
      if (x < 0 || y < 0 || x + s[0] > N || y + s[1] > N) return null;
      for (let yy = y; yy < y + s[1]; yy++) {
        for (let xx = x; xx < x + s[0]; xx++) {
          if (occ[yy * N + xx]) return null;
          occ[yy * N + xx] = 1;
        }
      }
      out.push({
        type: b.type,
        level: clamp(b.level | 0 || 1, 1, levelFor(b.type, th)),
        x: x, y: y
      });
    }

    const wlvl = levelFor('wall', th);
    const wallOut = [];
    const wlist = Array.isArray(raw.walls) ? raw.walls : [];
    for (let i = 0; i < wlist.length; i++) {
      const w = wlist[i];
      if (!w) continue;
      const x = w.x | 0, y = w.y | 0;
      if (x < 0 || y < 0 || x >= N || y >= N) return null;
      if (occ[y * N + x]) return null;
      occ[y * N + x] = 1;
      wallOut.push({ x: x, y: y, level: clamp(w.level | 0 || wlvl, 1, wlvl) });
    }

    const trapOut = [];
    const tlist = Array.isArray(raw.traps) ? raw.traps : [];
    for (let i = 0; i < tlist.length; i++) {
      const t = tlist[i];
      if (!t || !defOf(t.type)) continue;
      const d = defOf(t.type);
      if (d.category !== 'trap') continue;
      const x = t.x | 0, y = t.y | 0;
      if (x < 0 || y < 0 || x >= N || y >= N) return null;
      if (occ[y * N + x]) return null;
      occ[y * N + x] = 1;
      trapOut.push({
        type: t.type, x: x, y: y,
        level: clamp(t.level | 0 || 1, 1, levelFor(t.type, th))
      });
    }

    const heroOut = [];
    const hlist = Array.isArray(raw.heroes) ? raw.heroes : [];
    const seenHero = Object.create(null);
    const unitTable = (Sky.Data && Sky.Data.units) || {};
    const hasHeroHall = out.some(function (b) {
      return b && (b.type === 'heroes_hall' || b.type === 'hero_hall');
    });
    if (hasHeroHall) {
      for (let i = 0; i < hlist.length; i++) {
        const h = hlist[i];
        if (!h || typeof h.id !== 'string' || seenHero[h.id]) continue;
        const def = unitTable[h.id];
        if (!def || def.kind !== 'hero') continue;
        if ((def.unlockTH || 1) > th) continue;
        if (typeof h.level !== 'number' || !Number.isInteger(h.level) || h.level < 1) continue;
        const maxLvl = Math.min((def.levels && def.levels.length) || 10, th);
        if (h.level > maxLvl) continue;
        const ld = def.levels && def.levels[h.level - 1];
        if (ld && (ld.th || 1) > th) continue;
        if (typeof h.x !== 'number' || typeof h.y !== 'number' ||
            !Number.isInteger(h.x) || !Number.isInteger(h.y)) continue;
        const hx = h.x, hy = h.y;
        // Защитники стоят в проходимых клетках не у края карты и не в зданиях.
        if (hx < 2 || hy < 2 || hx >= N - 2 || hy >= N - 2) continue;
        if (occ[hy * N + hx]) continue;
        occ[hy * N + hx] = 1;
        seenHero[h.id] = 1;
        heroOut.push({ id: h.id, level: h.level, x: hx, y: hy });
      }
    }

    const loot = raw.loot || {};
    return {
      th: th,
      seed: raw.seed,
      specId: raw.specId,
      role: raw.role || '',
      archetype: raw.archetype || '',
      buildings: out,
      walls: wallOut,
      traps: trapOut,
      heroes: heroOut,
      loot: {
        gold: Math.max(0, Math.round(loot.gold || 0)),
        elixir: Math.max(0, Math.round(loot.elixir || 0)),
        dark: Math.max(0, Math.round(loot.dark || 0))
      },
      rings: Array.isArray(raw.rings) ? raw.rings.filter(function (r) { return r > 0; }) : [],
      gates: Array.isArray(raw.gates) ? raw.gates.slice() : [],
      compartments: Math.max(0, raw.compartments | 0),
      difficulty: raw.difficulty | 0,
      meta: raw.meta || null
    };
  }

  /* Дополняем объекты до формата, который ждёт сцена боя. */
  function finalize(layout) {
    const th = layout.th;
    const tData = thDataFor(th);
    const all = [];
    const wallLevel = levelFor('wall', th);
    for (let i = 0; i < layout.buildings.length; i++) {
      const b = layout.buildings[i];
      const def = defOf(b.type);
      const s = sizeOf(b.type);
      const ld = levelDataOf(b.type, b.level) || {};
      const hp = Math.max(1, Math.round(ld.hp || (def && def.hp) || 200));
      all.push({
        type: b.type, level: b.level, x: b.x, y: b.y,
        w: s[0], h: s[1],
        hp: hp, maxHp: hp, def: def, ld: ld, wall: false
      });
    }

    const walls = [];
    for (let i = 0; i < layout.walls.length; i++) {
      const w = layout.walls[i];
      const def = defOf('wall');
      const ld = levelDataOf('wall', w.level) || {};
      const hp = Math.max(1, Math.round(ld.hp || (tData && tData.wallHp) || 200));
      const obj = {
        type: 'wall', level: w.level, x: w.x, y: w.y,
        w: 1, h: 1, hp: hp, maxHp: hp,
        def: def, ld: ld, wall: true
      };
      walls.push(obj);
      all.push(obj);
    }

    const traps = [];
    const tlist = Array.isArray(layout.traps) ? layout.traps : [];
    for (let i = 0; i < tlist.length; i++) {
      const t = tlist[i];
      const def = defOf(t.type);
      if (!def || def.category !== 'trap') continue;
      traps.push({ type: t.type, x: t.x, y: t.y, level: t.level });
    }

    return {
      th: th,
      seed: layout.seed,
      size: N,
      specId: layout.specId,
      role: layout.role || '',
      archetype: layout.archetype || '',
      buildings: all,
      walls: walls,
      traps: traps,
      heroes: (layout.heroes || []).map(function (h) {
        return { id: h.id, level: h.level, x: h.x, y: h.y };
      }),
      loot: layout.loot,
      rings: layout.rings,
      gates: layout.gates || [],
      compartments: layout.compartments,
      difficulty: layout.difficulty,
      wallLevel: wallLevel,
      meta: layout.meta || null
    };
  }

  /* ================================================================
     Реестр архетипов (совместимость с исходным интерфейсом)
     ================================================================ */
  function helpersFor(level) {
    const th = clamp((level && level.th) | 0 || 1, 1, (C && C.MAX_TH) || 10);
    const occ = new Uint8Array(N * N);
    function free(x, y, w, h) {
      if (x < 0 || y < 0 || x + w > N || y + h > N) return false;
      for (let yy = y; yy < y + h; yy++)
        for (let xx = x; xx < x + w; xx++) if (occ[yy * N + xx]) return false;
      return true;
    }
    return {
      N: N, TH: th, thData: thDataFor(th), rng: mulberry32((level && level.seed) || 1),
      defOf: defOf, sizeOf: sizeOf, levelFor: function (t) { return levelFor(t, th); },
      free: free,
      occupy: function (x, y, w, h) {
        for (let yy = y; yy < y + h; yy++)
          for (let xx = x; xx < x + w; xx++) if (inField(xx, yy)) occ[yy * N + xx] = 1;
      },
      canPlace: function (type, x, y) {
        const s = sizeOf(type); return free(x, y, s[0], s[1]);
      },
      place: function (type, x, y, lvl) {
        if (!defOf(type)) return null;
        const s = sizeOf(type);
        if (!free(x, y, s[0], s[1])) return null;
        for (let yy = y; yy < y + s[1]; yy++)
          for (let xx = x; xx < x + s[0]; xx++) occ[yy * N + xx] = 1;
        return { type: type, level: lvl || levelFor(type, th), x: x, y: y };
      },
      findSpot: function (type, x0, y0, x1, y1, tries) {
        const s = sizeOf(type);
        for (let i = 0; i < (tries || 60); i++) {
          const x = x0 + ((Math.random() * (x1 - x0 - s[0] + 1)) | 0);
          const y = y0 + ((Math.random() * (y1 - y0 - s[1] + 1)) | 0);
          if (free(x, y, s[0], s[1])) return { x: x, y: y };
        }
        return null;
      }
    };
  }

  const registry = Object.create(null);

  function specFor(level) {
    const D = Sky.PveLayoutData;
    if (!D) return null;
    const th = clamp((level && level.th) | 0 || 1, 1, (C && C.MAX_TH) || 10);
    const p = (level && level.params) | 0 || 1;
    return D.pick(th, p);
  }

  const PveLayouts = {
    register: function (archetypeId, buildFn) {
      if (!archetypeId || typeof buildFn !== 'function') return false;
      registry[String(archetypeId)] = buildFn;
      return true;
    },

    has: function (archetypeId) {
      return typeof registry[String(archetypeId)] === 'function';
    },

    list: function () { return Object.keys(registry); },

    build: function (level) {
      if (!level) return null;
      const fn = registry[String(level.archetypeId)];
      if (typeof fn === 'function') {
        try {
          const raw = fn(level, helpersFor(level));
          const clean = validate(raw);
          if (clean) return finalize(clean);
        } catch (e) {
          console.warn('[pve/layouts] архетип', level.archetypeId, 'упал:', e);
        }
      }
      const spec = specFor(level);
      if (!spec) return null;
      let raw = null;
      try {
        raw = generate(level, spec);
      } catch (e) {
        console.warn('[pve/layouts] генерация', spec.id, 'упала:', e);
        return null;
      }
      const clean = validate(raw);
      return clean ? finalize(clean) : null;
    },

    validate: validate,
    helpers: helpersFor,
    levelFor: levelFor,
    defOf: defOf,
    sizeOf: sizeOf,
    specFor: specFor
  };

  Sky.PveLayouts = PveLayouts;
})();
