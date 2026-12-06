/* SkyNew — ПвЕ-раскладки баз: генератор 50 стратегических баз по 26 архетипам.
   ------------------------------------------------------------------
   Sky.PveLayouts.build(level) -> layout | null
     {
       th: 1..10,
       buildings: [{ type, level, x, y, w, h, hp, maxHp, def, ld, wall }],
       walls:     [{ x, y, level, hp, def, ... }],
       loot:      { gold, elixir, dark },
       rings:     [rInner, rOuter],   // радиусы колец (для ИИ и подсветки)
       compartments, specId
     }
   `buildings` содержит и стены (как Sky.EnemyBase), чтобы сцена боя
   обрабатывала их тем же кодом; `walls` — тот же массив объектов.

   АЛГОРИТМ
   1. Радиусы колец и сами стены зависят только от TH и limits[maxWalls],
      поэтому база всегда влезает в бюджет стен. Внешнее кольцо — визитная
      карточка, внутреннее (с TH4) — цитадель.
   2. Ворота вырезаются в готовом контуре (2–3 штуки по 2 клетки), от них
      наружу/внутрь резервируется коридор, в котором не ставятся здания.
   3. Перегородки-«спицы» делят пояс и ядро на камеры; в каждой спице
      оставлен проход в 1 клетку — это и есть фаннелинг.
   4. Здания ставятся по зонам (ядро / пояс / внешний слой) в порядке
      ценности: цитадель → казна → оборона → добыча. Место выбирается
      детерминированным перебором со счётом: близость к идеальному
      радиусу, расстояние до стены, разброс по углам, симметрия.
   5. Симметрия 4/2/3 реализована группповой постановкой: нашли точку —
      отразили/повернули и поставили всю группу. Поэтому базы читаются
      как настоящие макеты обороны, а не как случайный мусор.
   6. Уровень сложности (level.params 1..5 внутри Цитадели) управляет
      долей лимитов, числом спиц и числом стен: от «простой» до
      «максимально плотной». Внутри генератора шкала растягивается до
      1..10, поэтому финальный уровень региона так же плотен, как
      прежний десятый.
   7. Лут — 15–25 % от фактической ёмкости складов × Sky.Data.economy.costScale.
   ------------------------------------------------------------------ */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  const C = Sky.Config;
  const N = (C && C.GRID) || 44;
  const CX = (N / 2) | 0;
  const CY = CX;
  const MARGIN = 2;
  const TAU = Math.PI * 2;

  /* ---------- детерминированный ГПСЧ ---------- */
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

  function thDataFor(th) {
    const t = Sky.Data && Sky.Data.townHall;
    if (!t || !t.levels || !t.levels.length) return null;
    return t.levels[clamp(th - 1, 0, t.levels.length - 1)] || null;
  }

  /* ---------- геометрия колец ----------
     Кольцо радиуса r — рамка 2r×2r: клетки с координатами
     x = CX-r .. CX+r-1 и y = CY-r .. CY+r-1 по периметру.
     cut — срезанные углы (октагон), как у аккуратных баз:
     экономит стены и красиво читается. */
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

  function diamondCells(r) {
    const out = [];
    for (let x = -r; x <= r; x++) {
      const k = r - Math.abs(x);
      out.push([x, -k]);
      if (k > 0) out.push([x, k]);
    }
    return out;
  }

  function sideOfCell(x, y) {
    const dx = x - CX, dy = y - CY;
    if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'E' : 'W';
    return dy >= 0 ? 'S' : 'N';
  }

  /* ---------- радиальные лимиты по Цитадели ---------- */
  /* Внешний радиус: 17–29 клеток в поперечнике. */
  const OUT_R = [0, 6, 8, 9, 10, 11, 12, 13, 15, 16];

  /* ================================================================
     Генератор одной базы
     ================================================================ */
  function generate(level, spec) {
    const th = clamp(level.th | 0, 1, (C && C.MAX_TH) || 10);
    // params теперь 1..5 (номер уровня внутри Цитадели). Растягиваем
    // шкалу до прежних 1..10: 1, 3, 6, 8, 10 — прогрессия сохраняется,
    // а старые данные с params 6..10 продолжают работать как раньше.
    const rawParam = level.params | 0 || 1;
    const param = rawParam > 5
      ? clamp(rawParam, 1, 10)
      : 1 + Math.round((clamp(rawParam, 1, 5) - 1) * 9 / 4);
    const rng = mulberry32(((level.seed | 0) >>> 0) || 1234567);
    const thData = thDataFor(th);
    const limits = (thData && thData.limits) || {};
    const wallLimit = Math.max(0, limits.wall | 0);
    const wallLevel = levelFor('wall', th);

    // «Ромб» строим как октагон: на сетке 1×1 чистый ромб даёт стены,
    // касающиеся только углами, и в превью читается как пунктир.
    const geom = 'square';
    const hasWalls = wallLimit > 0 && th >= 2;
    let rO = hasWalls ? OUT_R[th - 1] : 6;
    if (th === 2) rO = 5;
    const rI = (hasWalls && th >= 5) ? rO - 5 : 0;
    const cut = spec.geometry === 'diamond' ? 2
      : (th <= 2 ? 1 : th === 3 || th === 4 ? 2 : 1);
    // «Ядро» для одной рамки — весь двор; с TH5 — только внутреннее кольцо.
    // У «Ворон» ядро расширено на 2 клетки, а остаток пояса остаётся
    // мёртвой зоной — это и есть узнаваемый силуэт th9_crows.
    const coreR = rI ? rI : rO;
    // «Мёртвая зона» (th9_crows): ядро меньше, между ним и внешним кольцом
    // остаётся пустая полоса, а оборона вынесена на внешний край пояса.
    const dead = !!spec.deadzone && rI > 0;
    const coreLimit = dead ? Math.max(4, rI - 2) : coreR;

    const occ = new Uint8Array(N * N);   // стены + здания
    const lane = new Uint8Array(N * N);  // коридоры от ворот (здания нельзя)
    const gate = new Uint8Array(N * N);  // клетки ворот

    const buildings = [];
    const walls = [];
    const solid = new Int32Array((N + 1) * (N + 1)); // префиксные суммы occ

    function inBounds(x, y, w, h) {
      return x >= MARGIN && y >= MARGIN && x + w <= N - MARGIN && y + h <= N - MARGIN;
    }

    function rebuildSolid() {
      solid.fill(0);
      const S = N + 1;
      for (let y = 0; y < N; y++) {
        let row = 0;
        for (let x = 0; x < N; x++) {
          row += occ[y * N + x] ? 1 : 0;
          solid[(y + 1) * S + (x + 1)] = solid[y * S + (x + 1)] + row;
        }
      }
    }

    function rectSum(x, y, s) {
      const S = N + 1;
      const x2 = x + s, y2 = y + s;
      return solid[y2 * S + x2] - solid[y * S + x2] - solid[y2 * S + x] + solid[y * S + x];
    }

    function laneFree(x, y, s) {
      for (let yy = y; yy < y + s; yy++) {
        for (let xx = x; xx < x + s; xx++) {
          if (lane[yy * N + xx]) return false;
        }
      }
      return true;
    }

    function freeSolid(x, y, s) {
      if (!inBounds(x, y, s, s)) return false;
      return rectSum(x, y, s) === 0;
    }

    function free(x, y, s) {
      return freeSolid(x, y, s) && laneFree(x, y, s);
    }

    /* ---------- стены ---------- */
    function ringOrdered(r) {
      const rel = geom === 'diamond' ? diamondCells(r) : squareCells(r, cut);
      rel.sort(function (a, b) {
        return Math.atan2(a[1] + 0.5, a[0] + 0.5) - Math.atan2(b[1] + 0.5, b[0] + 0.5);
      });
      const out = [];
      for (let i = 0; i < rel.length; i++) {
        const x = CX + rel[i][0], y = CY + rel[i][1];
        if (x >= 0 && y >= 0 && x < N && y < N) out.push([x, y]);
      }
      return out;
    }

    function reserveLane(gx, gy, len) {
      const dx = gx - CX, dy = gy - CY;
      let nx = 0, ny = 0;
      if (Math.abs(dx) >= Math.abs(dy)) nx = dx >= 0 ? 1 : -1;
      else ny = dy >= 0 ? 1 : -1;
      for (let s = 1; s <= len; s++) {
        const x = gx + nx * s, y = gy + ny * s;
        if (x >= 0 && y >= 0 && x < N && y < N) lane[y * N + x] = 1;
      }
    }

    function addRing(r, gateCount, gateWidth, laneLen, avoidDiag) {
      if (!r) return;
      const cells = ringOrdered(r);
      if (!cells.length) return;
      const sides = ['N', 'E', 'S', 'W'];
      for (let i = sides.length - 1; i > 0; i--) {
        const j = (rng() * (i + 1)) | 0;
        const t = sides[i]; sides[i] = sides[j]; sides[j] = t;
      }
      const skip = new Uint8Array(cells.length);
      let opened = 0;
      for (let si = 0; si < sides.length && opened < gateCount; si++) {
        const side = sides[si];
        const idx = [];
        for (let i = 0; i < cells.length; i++) {
          if (sideOfCell(cells[i][0], cells[i][1]) !== side) continue;
          // Ворота не ставим на диагоналях: там проходят спицы-перегородки,
          // иначе ширина стен «плавает» от seed к seed.
          const dx = Math.abs(cells[i][0] - CX), dy = Math.abs(cells[i][1] - CY);
          if (avoidDiag && Math.abs(dx - dy) <= 1) continue;
          idx.push(i);
        }
        if (idx.length < gateWidth + 1) continue;
        const gw = Math.min(gateWidth, idx.length - 1);
        const t = 0.26 + rng() * 0.46;
        const pos = Math.min(idx.length - gw, Math.floor(t * (idx.length - gw)));
        for (let k = 0; k < gw; k++) {
          const ci = idx[pos + k];
          skip[ci] = 1;
          const gx = cells[ci][0], gy = cells[ci][1];
          gate[gy * N + gx] = 1;
          if (laneLen) reserveLane(gx, gy, laneLen);
        }
        opened++;
      }
      for (let i = 0; i < cells.length; i++) {
        if (skip[i]) continue;
        const x = cells[i][0], y = cells[i][1];
        if (!inBounds(x, y, 1, 1)) continue;
        if (occ[y * N + x]) continue;
        occ[y * N + x] = 1;
        walls.push({ x: x, y: y, level: wallLevel });
      }
    }

    const gateWidth = (spec.wideGate ? 3 : 2) + (th === 2 ? 1 : 0);
    // Чем выше уровень внутри Цитадели, тем меньше ворот (и тем больше стен):
    // учебные базы открытые, финальные — с двумя узкими проходами.
    let outerGates = param >= 8 ? 2 : 3;
    if (spec.gates && th >= 4) outerGates = Math.min(outerGates, spec.gates);
    if (th === 2) outerGates = 3;
    if (hasWalls) {
      addRing(rO, outerGates, gateWidth, 5);
      if (rI) addRing(rI, 2, 2, 0, false);
      rebuildSolid();
    }

    /* Целевое число стен: зависит только от Цитадели и номера уровня,
       поэтому суммарное HP гарантированно растёт от уровня к уровню. */
    const prevWalls = th >= 2
      ? ((Sky.Data.townHall.levels[th - 2] || {}).maxWalls | 0) : 0;
    const wallTarget = !hasWalls ? 0 : Math.min(wallLimit, Math.max(prevWalls,
      Math.round(wallLimit * (0.80 + 0.0222 * (param - 1))), walls.length + 4));

    /* ---------- цитадель ---------- */
    function placeTownHall() {
      const s = 4;
      if (spec.thOutside) {
        // Приманка: снаружи у стены, ближе к углу.
        let best = null, bestScore = 1e9;
        for (let y = MARGIN; y + s <= N - MARGIN; y++) {
          for (let x = MARGIN; x + s <= N - MARGIN; x++) {
            const dx = x + 2 - CX, dy = y + 2 - CY;
            const rad = Math.max(Math.abs(dx), Math.abs(dy));
            if (rad < rO) continue;
            if (!freeSolid(x, y, s)) continue;
            const ang = Math.abs(Math.atan2(dy, dx));
            const score = Math.abs(rad - (rO + 1.6)) * 1.2 +
              Math.min(Math.abs(ang - Math.PI / 4), Math.abs(ang - 3 * Math.PI / 4)) * 2.2;
            if (score < bestScore) { bestScore = score; best = [x, y]; }
          }
        }
        if (best) return place('townhall', best[0], best[1], true);
        return null;
      }
      if (spec.thBand && rI) {
        // Цитадель-буфер в среднем слое (ДЭ-крепость, асимметричный анти-3).
        const ideal = (rI + rO) * 0.5;
        let best = null, bestScore = 1e9;
        for (let y = MARGIN; y + s <= N - MARGIN; y++) {
          for (let x = MARGIN; x + s <= N - MARGIN; x++) {
            const dx = x + 2 - CX, dy = y + 2 - CY;
            const rad = Math.max(Math.abs(dx), Math.abs(dy));
            if (rad <= rI || rad >= rO) continue;
            if (!freeSolid(x, y, s)) continue;
            const ang = Math.atan2(dy, dx);
            const score = Math.abs(rad - ideal) * 2 + rng() * 1.4 -
              Math.cos(ang * 2) * 0.8;
            if (score < bestScore) { bestScore = score; best = [x, y]; }
          }
        }
        if (best) return place('townhall', best[0], best[1], true);
      }
      // Ядро. Уровень 1 — цитадель ближе к краю, уровень 10 — в центре.
      const bias = Math.round((1 - (param - 1) / 9) * 3);
      const allowed = geom === 'diamond' ? 0 : Math.max(0, coreR - 3);
      const off = hasWalls ? Math.min(bias, allowed) : 0;
      const dirs = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
      const d = dirs[(rng() * dirs.length) | 0];
      const ox = d[0] * off, oy = d[1] * off;
      const x = CX - 2 + ox, y = CY - 2 + oy;
      if (freeSolid(x, y, s)) return place('townhall', x, y, true);
      if (freeSolid(CX - 2, CY - 2, s)) return place('townhall', CX - 2, CY - 2, true);
      return null;
    }

    /* ---------- размещение ---------- */
    function place(type, x, y, ignoreLane) {
      const s = sizeOf(type)[0];
      if (ignoreLane ? !freeSolid(x, y, s) : !free(x, y, s)) return null;
      for (let yy = y; yy < y + s; yy++) {
        for (let xx = x; xx < x + s; xx++) occ[yy * N + xx] = 1;
      }
      rebuildSolid();
      const b = { type: type, level: levelFor(type, th), x: x, y: y };
      buildings.push(b);
      return b;
    }

    const placedAngles = Object.create(null);
    const plannedCount = Object.create(null);

    function extent(x, y, s) {
      let mn = 1e9, mx = -1e9;
      for (let yy = y; yy < y + s; yy++) {
        for (let xx = x; xx < x + s; xx++) {
          const dx = xx - CX, dy = yy - CY;
          const d = geom === 'diamond'
            ? Math.abs(dx) + Math.abs(dy)
            : Math.max(Math.abs(dx), Math.abs(dy));
          if (d < mn) mn = d;
          if (d > mx) mx = d;
        }
      }
      return [mn, mx];
    }

    function zoneOk(zone, x, y, s) {
      const e = extent(x, y, s);
      if (zone === 'core') return e[1] <= coreLimit - 1;
      if (zone === 'mid') return e[1] <= rO - 1 && e[0] >= (rI || coreR);
      if (zone === 'outside') return e[0] >= rO;
      if (zone === 'rim') return e[1] <= rO - 1 && e[0] >= rI + 2;
      if (zone === 'inside') return e[1] <= rO - 1;
      return true;
    }

    function categoryOf(type) {
      const d = defOf(type);
      return (d && d.category) || 'other';
    }

    function idealFor(type, zone) {
      const cat = categoryOf(type);
      if (zone === 'outside') return rO + 2.8;
      if (zone === 'inside') zone = rI ? 'mid' : 'core';
      if (zone === 'rim') zone = 'mid';      if (!rI) {
        // Одна рамка: ядро = весь двор.
        if (cat === 'defense') return Math.max(3.2, rO - 3.0);
        if (type === 'clan_castle' || cat === 'storage') return 2.8;
        return 3.4;
      }
      if (zone === 'core') {
        const r = dead ? coreLimit : rI;
        if (cat === 'defense') return Math.max(3.2, r * 0.85);
        return Math.max(3.2, r * 0.65);
      }
      // Пояс: казна жмётся к ядру, оборона — к внешней стене.
      if (cat === 'defense') return rO - 2.0;
      return rI + 1.6;
    }

    // Карта расстояний до ближайшей стены (для «оборона у стены»).
    const wallDist = new Uint16Array(N * N);
    function buildWallDist() {
      wallDist.fill(999);
      const q = [];
      for (let i = 0; i < walls.length; i++) {
        const w = walls[i];
        const k = w.y * N + w.x;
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
    }
    buildWallDist();

    const candCache = Object.create(null);

    function sortedCandidates(type, zones, dense) {
      const key = type + '|' + zones.join(',') + (dense ? '|d' : '');
      if (candCache[key]) return candCache[key];
      const s = sizeOf(type)[0];
      const out = [];
      const sep = TAU / Math.max(3, Math.min(10, (plannedCount[type] || 3)));
      const prev = placedAngles[type] || [];
      let cntZone = 0, cntRect = 0, cntLane = 0;
      for (let y = MARGIN; y + s <= N - MARGIN; y++) {
        for (let x = MARGIN; x + s <= N - MARGIN; x++) {
          let zone = null;
          for (let zi = 0; zi < zones.length; zi++) {
            if (zoneOk(zones[zi], x, y, s)) { zone = zones[zi]; break; }
          }
          if (!zone) continue;
          cntZone++;
          if (rectSum(x, y, s) !== 0) continue;
          cntRect++;
          if (!laneFree(x, y, s)) { cntLane++; continue; }

          const bx = x + s / 2, by = y + s / 2;
          const dx = bx - CX, dy = by - CY;
          const rad = geom === 'diamond'
            ? Math.abs(dx) + Math.abs(dy)
            : Math.max(Math.abs(dx), Math.abs(dy));
          let sc = Math.abs(rad - idealFor(type, zone)) * 2.2;

          const wd = wallDist[(y + (s >> 1)) * N + (x + (s >> 1))];
          const wantW = zone === 'outside' ? 4 : 2;
          sc += Math.abs(wd - wantW) * 0.55;

          const ang = Math.atan2(dy, dx);
          for (let p = 0; p < prev.length; p++) {
            let dif = Math.abs(ang - prev[p]);
            if (dif > Math.PI) dif = TAU - dif;
            if (dif < sep) sc += (sep - dif) * 5.0;
          }
          sc += rng() * 0.9;

          // Аккуратная сетка: чётные координаты читаются как ряды зданий,
          // между соседями остаётся проход в 1 клетку. В «плотном» режиме
          // (когда места мало) сетку отключаем — важнее влезть.
          if (!dense) {
            sc += (x & 1) ? 1.1 : 0;
            sc += (y & 1) ? 1.1 : 0;
            let touch = 0;
            for (let k = x - 1; k <= x + s; k++) {
              if (k < 0 || k >= N) continue;
              if (y > 0 && occ[(y - 1) * N + k]) touch++;
              if (y + s < N && occ[(y + s) * N + k]) touch++;
            }
            for (let k = y; k < y + s; k++) {
              if (x > 0 && occ[k * N + x - 1]) touch++;
              if (x + s < N && occ[k * N + x + s]) touch++;
            }
            sc += touch * 0.35;
          }
          out.push({ x: x, y: y, score: sc });
        }
      }
      out.sort(function (a, b) { return a.score - b.score; });
      candCache[key] = out;
      return out;
    }

    function rot90(x, y, s) {
      const ox = x - CX, oy = y - CY;
      return { x: CX + oy, y: CY - ox - s };
    }
    function mirrorV(x, y, s) {
      const ox = x - CX;
      return { x: CX - ox - s, y: y };
    }
    function rot120(x, y, s) {
      const cx = x + s / 2 - CX, cy = y + s / 2 - CY;
      const a = TAU / 3;
      const nx = cx * Math.cos(a) - cy * Math.sin(a);
      const ny = cx * Math.sin(a) + cy * Math.cos(a);
      return { x: Math.round(CX + nx - s / 2), y: Math.round(CY + ny - s / 2) };
    }

    function groupPoints(x, y, s, k) {
      const pts = [{ x: x, y: y }];
      if (k === 4) {
        let p = { x: x, y: y };
        for (let i = 0; i < 3; i++) { p = rot90(p.x, p.y, s); pts.push({ x: p.x, y: p.y }); }
      } else if (k === 2) {
        const p = mirrorV(x, y, s);
        pts.push(p);
      } else if (k === 3) {
        const p1 = rot120(x, y, s);
        const p2 = rot120(p1.x, p1.y, s);
        pts.push(p1, p2);
      }
      return pts;
    }

    let slotCounter = 0;
    function nextSlotAngle() {
      // Каждое следующее здание тянется к своей «доле» круга — база
      // получается равномерной, как обводка обороны.
      const a = slotCounter * (TAU / 12) + 0.26;
      slotCounter++;
      return a;
    }

    function tryGroup(type, k, zones, relaxed) {
      const s = sizeOf(type)[0];
      const list = sortedCandidates(type, zones, relaxed);
      const guard = relaxed ? list.length : Math.min(list.length, 500);
      const target = relaxed ? null : nextSlotAngle();
      let best = null, bestScore = 1e9;
      for (let i = 0; i < guard; i++) {
        const c = list[i];
        if (c.score >= bestScore) break;
        if (!free(c.x, c.y, s)) continue;
        const pts = groupPoints(c.x, c.y, s, k);
        let ok = true;
        for (let j = 0; j < pts.length; j++) {
          const p = pts[j];
          let inZone = false;
          for (let zi = 0; zi < zones.length; zi++) {
            if (zoneOk(zones[zi], p.x, p.y, s)) { inZone = true; break; }
          }
          if (!inZone || !free(p.x, p.y, s)) { ok = false; break; }
        }
        if (!ok) continue;
        let d = 0;
        if (target !== null) {
          d = Math.abs(Math.atan2(c.y + s / 2 - CY, c.x + s / 2 - CX) - target);
          if (d > Math.PI) d = TAU - d;
        }
        const sc = c.score + d * 2.4;
        if (sc < bestScore) { bestScore = sc; best = c; }
      }
      if (!best) return false;
      const pts = groupPoints(best.x, best.y, s, k);
      for (let j = 0; j < pts.length; j++) place(type, pts[j].x, pts[j].y);
      const ang = Math.atan2(pts[0].y + s / 2 - CY, pts[0].x + s / 2 - CX);
      (placedAngles[type] = placedAngles[type] || []).push(ang);
      return true;
    }

    function placeType(type, count, zones, sym, relaxed) {
      if (count <= 0) return 0;
      const s = sizeOf(type)[0];
      if (s !== sizeOf(type)[1]) sym = 1; // неквадратные не зеркалим
      if (relaxed) sym = 1;
      const sizes = sym >= 4 ? [4, 2, 1] : sym === 3 ? [3, 1] : sym >= 2 ? [2, 1] : [1];
      let placed = 0;
      let left = count;
      let guard = 0;
      while (left > 0 && guard++ < 30) {
        let done = false;
        for (let i = 0; i < sizes.length; i++) {
          const k = sizes[i];
          if (left < k) continue;
          if (tryGroup(type, k, zones, relaxed)) { left -= k; placed += k; done = true; break; }
        }
        if (!done) break;
      }
      return placed;
    }

    /* ---------- перегородки ---------- */
    function spokeCells(dx, dy, t0, t1) {
      const out = [];
      for (let t = t0; t <= t1; t++) {
        const x = CX + dx * t, y = CY + dy * t;
        if (x < MARGIN || y < MARGIN || x >= N - MARGIN || y >= N - MARGIN) continue;
        out.push([x, y]);
      }
      return out;
    }

    function addSpoke(dx, dy, t0, t1) {
      const cells = spokeCells(dx, dy, t0, t1);
      if (cells.length < 3) return 0;
      if (walls.length + cells.length - 1 > wallTarget) return 0;
      const gap = 1 + ((rng() * (cells.length - 2)) | 0);
      let added = 0;
      for (let i = 0; i < cells.length; i++) {
        if (i === gap) continue; // проход в 1 клетку = фаннелинг
        const x = cells[i][0], y = cells[i][1];
        const k = y * N + x;
        if (occ[k] || gate[k] || lane[k]) continue;
        occ[k] = 1;
        walls.push({ x: x, y: y, level: wallLevel });
        added++;
      }
      if (added) rebuildSolid();
      return added;
    }

    function addDividers() {
      const diag = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
      const card = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      let want = param <= 2 ? 4 : param <= 5 ? 6 : 8;
      want = Math.min(want, Math.max(0, (spec.compartments || 8) - 1));
      function run(dirList, t0, t1) {
        for (let i = 0; i < dirList.length && want > 0; i++) {
          if (addSpoke(dirList[i][0], dirList[i][1], t0, t1) > 0) want--;
        }
      }
      if (rI) {
        // Пояс: спицы от внутреннего кольца к внешнему.
        run(diag, rI + 1, rO - 2);
        if (want > 0) run(card, rI + 1, rO - 2);
        // Ядро: короткие спицы от кольца к цитадели.
        if (rI >= 5) run(diag, 2, rI - 2);
      } else if (hasWalls) {
        run(diag, 3, rO - 2);
        if (want > 0) run(card, 3, rO - 2);
      }
    }

    /* Если перегородок не хватило до целевого числа стен — «утолщаем»
       углы внешнего кольца. Это декоративные, но честные стены: они
       дают HP и читаются как укреплённые углы. */
    function padWallsTo(target) {
      if (walls.length >= target) return;
      const cands = [];
      for (let y = MARGIN; y < N - MARGIN; y++) {
        for (let x = MARGIN; x < N - MARGIN; x++) {
          const k = y * N + x;
          if (occ[k] || lane[k]) continue;
          const dx = x - CX, dy = y - CY;
          const d = geom === 'diamond' ? Math.abs(dx) + Math.abs(dy)
            : Math.max(Math.abs(dx), Math.abs(dy));
          if (d < rO) continue;
          const near = (x > 0 && occ[k - 1]) || (x < N - 1 && occ[k + 1]) ||
            (y > 0 && occ[k - N]) || (y < N - 1 && occ[k + N]);
          if (!near) continue;
          const c1 = Math.hypot(x - (CX - rO), y - (CY - rO));
          const c2 = Math.hypot(x - (CX + rO), y - (CY - rO));
          const c3 = Math.hypot(x - (CX - rO), y - (CY + rO));
          const c4 = Math.hypot(x - (CX + rO), y - (CY + rO));
          cands.push({ x: x, y: y, s: Math.min(c1, c2, c3, c4) });
        }
      }
      cands.sort(function (a, b) { return a.s - b.s; });
      for (let i = 0; i < cands.length && walls.length < target; i++) {
        const c = cands[i];
        const k = c.y * N + c.x;
        if (occ[k] || lane[k]) continue;
        occ[k] = 1;
        walls.push({ x: c.x, y: c.y, level: wallLevel });
      }
      rebuildSolid();
    }

    /* ---------- сборка ---------- */
    rebuildSolid();
    const thPlaced = placeTownHall();
    if (!thPlaced) return null;
    if (hasWalls) { addDividers(); padWallsTo(wallTarget); }
    // Страховка: контур не должен превышать лимит Цитадели. Режем добавки
    // (падинг и спицы идут в конце массива), сам контур остаётся целым.
    while (walls.length > wallLimit) {
      const w = walls.pop();
      if (w) occ[w.y * N + w.x] = 0;
    }
    rebuildSolid();

    const share = 0.55 + 0.05 * (param - 1); // 0.55 … 1.0
    function countOf(type) {
      const lim = limits[type] | 0;
      if (!lim) return 0;
      return Math.max(1, Math.min(lim, Math.ceil(lim * share)));
    }

    const ORDER = [
      'clan_castle', 'dark_storage', 'gold_storage', 'elixir_storage',
      'laboratory', 'hero_altar',
      'inferno_tower', 'xbow', 'air_defense', 'bomb_tower', 'hidden_tesla',
      'air_sweeper', 'wizard_tower', 'mortar', 'archer_tower', 'cannon',
      'gold_mine', 'elixir_collector', 'dark_drill',
      'army_camp', 'barracks', 'dark_barracks',
      'spell_factory', 'dark_spell_factory', 'builder_hut'
    ];

    for (let i = 0; i < ORDER.length; i++) {
      const type = ORDER[i];
      const def = defOf(type);
      if (!def || (def.unlockTH || 1) > th) continue;
      const count = countOf(type);
      if (!count) continue;
      plannedCount[type] = count;

      const cat = categoryOf(type);
      let zones;
      if (type === 'townhall') continue;
      if (cat === 'defense' || cat === 'storage' ||
          type === 'clan_castle' || type === 'laboratory' || type === 'hero_altar') {
        zones = rI ? ['core', 'mid'] : ['core'];
        if (spec.deadzone) zones = rI ? ['core', 'rim'] : ['core'];
      } else {
        zones = ['outside'];
      }
      // Казна и «сердце» базы — сначала в цитадель, потом в пояс.
      // Рядовые пушки — наоборот: сначала в пояс, остатки в ядро.
      if (cat === 'defense' && type !== 'inferno_tower' && type !== 'xbow' &&
          type !== 'hidden_tesla' && type !== 'bomb_tower' && rI) {
        zones = spec.deadzone ? ['rim', 'core'] : ['mid', 'core'];
      }
      // ПВО-схемы: разносим по углам пояса.
      if (type === 'air_defense' && spec.airSpread && rI) zones = ['mid'];

      let sym = spec.symmetry || 1;
      if (zones[0] === 'outside') sym = 1;
      if (type === 'air_defense' && spec.airSpread) sym = spec.symmetry === 3 ? 3 : 4;

      // Строгая приоритетность зон: сначала первая, остаток — во вторую.
      let placed = placeType(type, count, [zones[0]], sym);
      if (placed < count && zones.length > 1) {
        placed += placeType(type, count - placed, [zones[1]], 1, false);
      }

      // Добор: если что-то не влезло по «идеальным» зонам — ставим в любое
      // свободное место внутри стен (или снаружи для добычи), но без симметрии.
      let got = 0;
      for (let bi = 0; bi < buildings.length; bi++) if (buildings[bi].type === type) got++;
      if (got < count) {
        const extraZones = zones[0] === 'outside'
          ? ['outside']
          : (th <= 3 ? ['inside', 'mid', 'core', 'outside'] : ['inside', 'mid', 'core']);
        placeType(type, count - got, extraZones, 1, true);
      }

      // Если казна не влезла в ядро — доложить в пояс.
      if ((cat === 'storage' || type === 'clan_castle') && rI) {
        let left = count;
        for (let bi = 0; bi < buildings.length; bi++) if (buildings[bi].type === type) left--;
        if (left > 0) placeType(type, left, ['mid'], Math.max(1, sym));
      }
    }

    /* ---------- проверка полноты ключевых зданий ---------- */
    let hasTH = false;
    for (let i = 0; i < buildings.length; i++) if (buildings[i].type === 'townhall') hasTH = true;
    if (!hasTH) return null;

    /* ---------- лут: 15–25 % ёмкости складов ---------- */
    const lootRng = mulberry32((((level.seed | 0) >>> 0) ^ 0x9E3779B9) >>> 0);
    let capG = 0, capE = 0, capD = 0;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      const d = defOf(b.type);
      if (!d || d.category !== 'storage') continue;
      const ld = levelDataOf(b.type, b.level) || {};
      const cap = ld.capacity || 0;
      if (b.type === 'gold_storage') capG += cap;
      else if (b.type === 'elixir_storage') capE += cap;
      else if (b.type === 'dark_storage') capD += cap;
    }
    const thCap = (thData && thData.storageCap) || { gold: 0, elixir: 0, dark: 0 };
    capG = Math.max(capG, (thCap.gold || 0) * 0.5);
    capE = Math.max(capE, (thCap.elixir || 0) * 0.5);
    capD = Math.max(capD, (thCap.dark || 0) * 0.5);

    const shareLoot = clamp(0.15 + 0.055 * (param - 1) / 9 + lootRng() * 0.04, 0.15, 0.25);
    const econ = (Sky.Data.economy && Sky.Data.economy.costScale) || 1;
    const minLoot = th <= 2 ? 300 : 0;
    const loot = {
      gold: Math.max(minLoot, Math.round(capG * shareLoot * econ)),
      elixir: Math.max(minLoot, Math.round(capE * shareLoot * econ)),
      dark: Math.round(capD * shareLoot * econ)
    };

    return {
      th: th,
      seed: level.seed,
      specId: spec.id,
      buildings: buildings,
      walls: walls,
      loot: loot,
      rings: rI ? [rI, rO] : (rO ? [rO] : []),
      compartments: (spec.compartments || 4),
      difficulty: param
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
      if (b.type === 'wall') continue; // стены идут отдельным списком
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
    const list = Array.isArray(raw.walls) ? raw.walls : [];
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      if (!w) continue;
      const x = w.x | 0, y = w.y | 0;
      if (x < 0 || y < 0 || x >= N || y >= N) return null;
      if (occ[y * N + x]) return null;
      occ[y * N + x] = 1;
      wallOut.push({ x: x, y: y, level: clamp(w.level | 0 || wlvl, 1, wlvl) });
    }

    const loot = raw.loot || {};
    return {
      th: th,
      seed: raw.seed,
      specId: raw.specId,
      buildings: out,
      walls: wallOut,
      loot: {
        gold: Math.max(0, Math.round(loot.gold || 0)),
        elixir: Math.max(0, Math.round(loot.elixir || 0)),
        dark: Math.max(0, Math.round(loot.dark || 0))
      },
      rings: Array.isArray(raw.rings) ? raw.rings.filter(function (r) { return r > 0; }) : [],
      compartments: Math.max(0, raw.compartments | 0),
      difficulty: raw.difficulty | 0
    };
  }

  /* Дополняем объекты до формата, который ждёт сцена боя
     (def, ld, hp, w, h) — иначе battle.js пропустит здание. */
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
      const obj = {
        type: b.type, level: b.level, x: b.x, y: b.y,
        w: s[0], h: s[1],
        hp: hp, maxHp: hp, def: def, ld: ld, wall: false
      };
      all.push(obj);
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

    /* ---------- ловушки: 1–4 по Цитадели, отдельно от зданий ---------- */
    const traps = [];
    if (th >= 2) {
      const trapDefs = [];
      for (const id in (Sky.Data && Sky.Data.buildings) || {}) {
        const d = defOf(id);
        if (!d || d.category !== 'trap') continue;
        if ((d.unlockTH || 1) > th) continue;
        if (!d.levels || !d.levels.length) continue;
        trapDefs.push(d);
      }
      trapDefs.sort(function (a, b) { return (a.unlockTH || 1) - (b.unlockTH || 1); });
      if (trapDefs.length) {
        const occ = new Uint8Array(N * N);
        for (let i = 0; i < all.length; i++) {
          const b = all[i];
          for (let yy = b.y; yy < b.y + b.h; yy++) {
            for (let xx = b.x; xx < b.x + b.w; xx++) {
              if (xx >= 0 && yy >= 0 && xx < N && yy < N) occ[yy * N + xx] = 1;
            }
          }
        }
        const rng = mulberry32((((layout.seed | 0) >>> 0) ^ 0x51ED270B) >>> 0);
        const trapStart = Math.floor(rng() * trapDefs.length);
        const anchors = all.filter(function (b) {
          return !b.wall && b.def && (b.def.category === 'defense' || b.type === 'townhall');
        });
        const wanted = Math.min(4, 1 + Math.floor((th - 1) / 3));
        const used = new Uint8Array(N * N);
        for (let i = 0; i < wanted; i++) {
          const def = trapDefs[(trapStart + i) % trapDefs.length];
          const lvl = levelFor(def.id, th);
          let placed = false;
          for (let attempt = 0; attempt < 80 && !placed; attempt++) {
            const anchor = anchors.length ? anchors[Math.floor(rng() * anchors.length)] : null;
            if (!anchor) break;
            const ang = rng() * TAU;
            const rad = 1.2 + rng() * 2.8;
            const x = Math.round(anchor.x + anchor.w / 2 + Math.cos(ang) * rad - 0.5);
            const y = Math.round(anchor.y + anchor.h / 2 + Math.sin(ang) * rad - 0.5);
            if (x < 2 || y < 2 || x > N - 3 || y > N - 3) continue;
            if (used[y * N + x] || occ[y * N + x]) continue;
            if (Math.max(Math.abs(x + 0.5 - CX), Math.abs(y + 0.5 - CY)) > 13) continue;
            used[y * N + x] = 1;
            traps.push({ type: def.id, x: x, y: y, level: lvl });
            placed = true;
          }
        }
      }
    }

    return {
      th: th,
      seed: layout.seed,
      size: N,
      specId: layout.specId,
      buildings: all,      // как в EnemyBase: здания и стены вместе
      walls: walls,
      traps: traps,
      loot: layout.loot,
      rings: layout.rings,
      compartments: layout.compartments,
      difficulty: layout.difficulty,
      wallLevel: wallLevel
    };
  }

  /* ================================================================
     Реестр архетипов (совместимость с исходным интерфейсом)
     ================================================================ */
  function helpersFor(level) {
    const th = clamp((level && level.th) | 0 || 1, 1, (C && C.MAX_TH) || 10);
    const occ = new Uint8Array(N * N);
    function inField(x, y) { return x >= 0 && y >= 0 && x < N && y < N; }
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
    // pick сам ограничивает номер уровня пятью (по 5 на Цитадель).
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
      // 1) Пользовательский архетип, если зарегистрирован под archetypeId.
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
      // 2) Встроенный генератор по 26 архетипам исследования.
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
