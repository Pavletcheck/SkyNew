/* SkyNew — загрузчик 3D-спрайтов из Blender (assets3d/manifest.json) */
(function () {
  'use strict';
  window.Sky = window.Sky || {};

  const DEFAULT_URL = 'assets3d/manifest.json';
  const TEST_URL = 'assets3d/_test/manifest.json';
  const META_KEYS = {
    project: 1, generated_by: 1, version: 1, tile: 1, camera: 1, style: 1
  };

  function num(v, def) {
    const n = Number(v);
    return isFinite(n) ? n : def;
  }

  function gameTileW() {
    const iso = window.Sky && Sky.Iso;
    return (iso && num(iso.TW, 64)) || 64;
  }

  function popcount(n) {
    n = n | 0;
    let c = 0;
    while (n) { n &= n - 1; c++; }
    return c;
  }

  /* 1=N(-y), 2=E(+x), 4=S(+y), 8=W(-x) */
  const JOIN_BIT = { '-y': 1, '+x': 2, '+y': 4, '-x': 8 };
  const SHAPE_MASK = {
    single: 0, end: 2, straight: 10,
    corner: 6, tee: 7, cross: 15
  };

  function maskFromJoins(joins) {
    if (!Array.isArray(joins)) return null;
    let mask = 0;
    for (let i = 0; i < joins.length; i++) {
      const b = JOIN_BIT[String(joins[i]).trim()];
      if (b) mask |= b;
    }
    return mask;
  }

  function classifyMask(mask) {
    const c = popcount(mask);
    if (c === 0) return 'single';
    if (c === 1) return 'end';
    if (c === 2) return (mask === 5 || mask === 10) ? 'straight' : 'corner';
    if (c === 3) return 'tee';
    return 'cross';
  }

  function axisOfMask(mask) {
    const x = (mask & 2) | (mask & 8);
    const y = (mask & 1) | (mask & 4);
    if (x && !y) return 'x';
    if (y && !x) return 'y';
    return null;
  }

  function parseAngleKey(key) {
    const m = String(key).match(/(\d+)/);
    return m ? num(m[1], 0) : null;
  }

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function parseFillValue(v) {
    const n = num(v, NaN);
    if (!isFinite(n)) return null;
    return clamp01(n > 1 ? n / 100 : n);
  }

  function parseFillKey(key) {
    const m = String(key).match(/(\d+(?:[.,]\d+)?)/);
    if (!m) return null;
    return parseFillValue(String(m[1]).replace(',', '.'));
  }

  /* Склад: файлы fill000..fill100 (или fills) -> ближайшее заполнение. */
  function buildFillEntries(src, assumeFill) {
    const entries = [];
    if (!src) return entries;
    const list = Array.isArray(src)
      ? src.map((f, i) => [String(i), f])
      : Object.keys(src).map((k) => [k, src[k]]);
    for (let i = 0; i < list.length; i++) {
      const key = list[i][0];
      const f = list[i][1];
      let path = null;
      let fillVal = null;
      let spin = null;
      if (typeof f === 'string') path = f;
      else if (f && typeof f === 'object') {
        path = f.path || null;
        const raw = f.fill != null ? f.fill : (f.value != null ? f.value : f.amount);
        if (raw != null) fillVal = parseFillValue(raw);
        if (Array.isArray(f.spin) && f.spin.length) spin = f.spin.slice();
      }
      if (!path) continue;
      const looksFill = assumeFill || /fill/i.test(key) || fillVal != null;
      if (!looksFill) continue;
      if (fillVal == null) fillVal = parseFillKey(key);
      if (fillVal == null) continue;
      entries.push({ path, fill: fillVal, spin });
    }
    entries.sort((a, b) => a.fill - b.fill);
    return entries;
  }

  /* Пути в манифесте бывают и от корня сайта (assets3d/...), и рядом
     с манифестом (cannon/...). Пробуем оба варианта без лишних ошибок. */
  function resolveCandidates(path, manifestAbs) {
    const p = String(path);
    const out = [];
    if (/^(?:https?:)?\/\//i.test(p) || /^data:/i.test(p) || p.charAt(0) === '/' || /^assets3d\//i.test(p)) {
      try { out.push(new URL(p, window.location.href).href); } catch (e) { out.push(p); }
      return out;
    }
    try { out.push(new URL(p, window.location.href).href); } catch (e) { /* ignore */ }
    try {
      const alt = new URL(p, manifestAbs).href;
      if (out.indexOf(alt) < 0) out.push(alt);
    } catch (e) { /* ignore */ }
    return out;
  }

  function loadImageCandidates(urls) {
    return new Promise((resolve) => {
      let i = 0;
      const next = () => {
        if (i >= urls.length) return resolve(null);
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => resolve(img);
        img.onerror = () => next();
        img.src = urls[i++];
      };
      next();
    });
  }

  function collectPaths(manifest) {
    const paths = [];
    const seen = Object.create(null);
    const add = (p) => {
      if (typeof p !== 'string' || !p || seen[p]) return;
      seen[p] = 1;
      paths.push(p);
    };
    for (const type in manifest) {
      if (META_KEYS[type]) continue;
      const t = manifest[type];
      if (!t || typeof t !== 'object' || !t.levels) continue;
      for (const key in t.levels) {
        const L = t.levels[key];
        if (!L) continue;
        if (L.files) {
          for (const fk in L.files) {
            const f = L.files[fk];
            if (!f) continue;
            if (f.path) add(f.path);
            if (Array.isArray(f.spin)) {
              for (let i = 0; i < f.spin.length; i++) add(f.spin[i]);
            }
          }
        }
        if (L.frames) {
          for (const fk in L.frames) {
            const f = L.frames[fk];
            if (f && Array.isArray(f.frames)) {
              for (let i = 0; i < f.frames.length; i++) add(f.frames[i]);
            }
          }
        }
        if (L.fills) {
          const src = L.fills;
          if (Array.isArray(src)) {
            for (let i = 0; i < src.length; i++) {
              const f = src[i];
              if (typeof f === 'string') add(f);
              else if (f) {
                if (f.path) add(f.path);
                if (Array.isArray(f.spin)) for (let k = 0; k < f.spin.length; k++) add(f.spin[k]);
              }
            }
          } else {
            for (const fk in src) {
              const f = src[fk];
              if (typeof f === 'string') add(f);
              else if (f) {
                if (f.path) add(f.path);
                if (Array.isArray(f.spin)) for (let k = 0; k < f.spin.length; k++) add(f.spin[k]);
              }
            }
          }
        }
      }
    }
    if (manifest.units && typeof manifest.units === 'object') {
      for (const id in manifest.units) {
        const u = manifest.units[id];
        if (!u || !u.tiers) continue;
        for (const tk in u.tiers) {
          const T = u.tiers[tk];
          if (!T || !T.anims) continue;
          for (const ak in T.anims) {
            const A = T.anims[ak];
            if (A && Array.isArray(A.frames)) {
              for (let i = 0; i < A.frames.length; i++) add(A.frames[i]);
            }
          }
        }
      }
    }
    return paths;
  }

  function nearestAngle(items, angle) {
    if (!items || !items.length) return null;
    if (angle == null) return items[0];
    const a = ((num(angle, 0) % 360) + 360) % 360;
    let best = items[0], bd = Infinity;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      let d = Math.abs(it.angle - a);
      if (d > 180) d = 360 - d;
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }

  function pickWallEntry(entries, mask, shapeName) {
    if (!entries || !entries.length) return null;
    if (mask == null) {
      if (shapeName) {
        for (let i = 0; i < entries.length; i++) {
          if (entries[i].form === shapeName || entries[i].category === shapeName) return entries[i];
        }
      }
      return entries[0];
    }
    // Полный набор 16 форм (или любая точная форма с joins) — берём как есть.
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].joinsMask != null && entries[i].joinsMask === mask) return entries[i];
    }
    const want = classifyMask(mask);
    let cand = entries.filter((e) => e.category === want);
    if (!cand.length) cand = entries.slice();
    const reqAxis = axisOfMask(mask);
    let best = cand[0], bs = Infinity;
    for (let i = 0; i < cand.length; i++) {
      const e = cand[i];
      let score = e.joinsMask == null ? 5 : popcount(e.joinsMask ^ mask);
      if ((want === 'end' || want === 'straight') && reqAxis && e.axis && e.axis !== reqAxis) {
        score += 0.25;
      }
      if (score < bs) { bs = score; best = e; }
    }
    return best;
  }

  const Assets = {
    ready: false,
    loading: false,
    error: null,
    url: null,
    manifest: null,
    tile: null,
    camera: null,
    frameCount: 0,
    loaded: 0,
    total: 0,
    _types: Object.create(null),
    _units: Object.create(null),
    _cache: new Map(),
    _images: Object.create(null),
    _failed: Object.create(null),
    _queue: [],
    _queued: Object.create(null),
    _active: 0,
    _maxConcurrent: 6,
    _done: 0,
    _gen: 0,
    _manifestAbs: null,
    _loadToken: 0,
    _total: 0,

    /* Загружаем только манифест (индекс). Картинки — лениво, по get(). */
    load(url) {
      const self = this;
      url = url || DEFAULT_URL;
      const token = ++this._loadToken;
      this._gen = token;
      this.loading = true;
      this.ready = false;
      this.error = null;
      this.url = url;
      this._cache.clear();
      this._types = Object.create(null);
      this._units = Object.create(null);
      this._images = Object.create(null);
      this._failed = Object.create(null);
      this._queue = [];
      this._queued = Object.create(null);
      this._active = 0;
      this._done = 0;
      this.loaded = 0;
      this.total = 0;
      this._total = 0;

      let abs;
      try {
        abs = new URL(url, window.location.href).href;
      } catch (e) {
        return this._finish(token, 0, 0, e);
      }

      return fetch(abs, { cache: 'no-store' })
        .then((res) => {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then((manifest) => {
          if (token !== self._loadToken) return self;
          if (!manifest || typeof manifest !== 'object') throw new Error('bad manifest');

          const files = collectPaths(manifest);
          self.manifest = manifest;
          self.tile = manifest.tile || null;
          self.camera = manifest.camera || null;
          self._manifestAbs = abs;
          self._types = self._buildTypes(manifest);
          self._units = self._buildUnits(manifest);
          self.frameCount = self._count();
          self.total = files.length;
          self._total = files.length;
          self._emitProgress(0, files.length);
          return self._finish(token, self.frameCount, files.length, null);
        })
        .catch((err) => {
          // 404 / нет доступа / битый JSON — тихий откат на процедурный арт.
          if (token !== self._loadToken) return self;
          self._types = Object.create(null);
          self.frameCount = 0;
          return self._finish(token, 0, 0, err);
        });
    },

    /* Поставить ровно один файл в очередь (дедуп + лимит параллельных). */
    _enqueue(path) {
      if (!path || this._images[path] || this._failed[path] || this._queued[path]) return;
      this._queued[path] = 1;
      this._queue.push({ path, gen: this._gen });
      this._pump();
    },

    _pump() {
      const self = this;
      while (this._active < this._maxConcurrent && this._queue.length) {
        const item = this._queue.shift();
        const path = item.path;
        const gen = item.gen;
        if (this._images[path] || this._failed[path]) continue;
        this._active++;
        loadImageCandidates(resolveCandidates(path, this._manifestAbs)).then((img) => {
          if (gen !== self._gen) return; // манифест перезагрузили — старый ответ игнорируем
          self._active--;
          self._done++;
          delete self._queued[path];
          if (img) {
            self._images[path] = img;
            self.loaded++;
            self._cache.clear();
            if (window.Sky && Sky.Bus) {
              Sky.Bus.emit('assets:item', { key: path, img });
            }
          } else {
            self._failed[path] = 1;
          }
          self._emitProgress(self._done, self.total);
          self._pump();
        });
      }
    },

    _buildTypes(manifest) {
      const types = Object.create(null);
      const tw = gameTileW();

      for (const type in manifest) {
        if (META_KEYS[type]) continue;
        const t = manifest[type];
        if (!t || typeof t !== 'object' || !t.levels || typeof t.levels !== 'object') continue;

        const outLevels = Object.create(null);
        for (const key in t.levels) {
          const L = t.levels[key];
          if (!L) continue;
          const level = Math.max(1, parseInt(key, 10) || 1);
          const cell = Math.max(1, num(L.cell, 256));
          const ppt = Math.max(1, num(L.px_per_tile, (manifest.tile && manifest.tile.w) || tw));
          const scale = tw / ppt;
          const rawAnchor = Array.isArray(L.anchor) ? L.anchor : [cell / 2, cell];
          const ax = num(rawAnchor[0], cell / 2);
          const ay = num(rawAnchor[1], cell);
          const base = {
            level,
            cell,
            px_per_tile: ppt,
            scale,
            w: cell * scale,
            h: cell * scale,
            anchor: { x: ax * scale, y: ay * scale },
            rawAnchor: { x: ax, y: ay }
          };

          /* Склад: набор кадров заполнения (0/25/50/75/100%). */
          const fillsAvailable = L.fills && (Array.isArray(L.fills) ? L.fills.length : Object.keys(L.fills).length);
          const fillEntries = buildFillEntries(fillsAvailable ? L.fills : L.files, !!fillsAvailable);
          if (fillEntries.length) {
            outLevels[level] = Object.assign({ mode: 'fill', entries: fillEntries }, base);
            continue;
          }

          /* Вспышка: каждый угол -> массив кадров. */
          if (L.frames) {
            const entries = [];
            for (const fk in L.frames) {
              const f = L.frames[fk];
              if (!f || !Array.isArray(f.frames) || !f.frames.length) continue;
              entries.push({
                angle: num(f.angle, parseAngleKey(fk) || 0),
                frames: f.frames.slice(),
                count: f.frames.length
              });
            }
            if (entries.length) {
              entries.sort((a, b) => a.angle - b.angle);
              outLevels[level] = Object.assign({ mode: 'fire', entries }, base);
            }
            continue;
          }

          if (!L.files) continue;
          const fileKeys = Object.keys(L.files);
          const hasJoins = fileKeys.some((fk) => L.files[fk] && Array.isArray(L.files[fk].joins));

          if (hasJoins || type === 'wall') {
            const entries = [];
            const usedPaths = Object.create(null);
            for (let i = 0; i < fileKeys.length; i++) {
              const fk = fileKeys[i];
              const f = L.files[fk];
              if (!f || !f.path || usedPaths[f.path]) continue;
              usedPaths[f.path] = 1;
              const joinsMask = maskFromJoins(f.joins);
              const mask = joinsMask != null ? joinsMask : (SHAPE_MASK[fk] != null ? SHAPE_MASK[fk] : null);
              const category = mask != null ? classifyMask(mask) : 'other';
              entries.push({
                path: f.path,
                form: fk,
                joinsMask: mask,
                category,
                axis: mask != null ? axisOfMask(mask) : null
              });
            }
            if (entries.length) outLevels[level] = Object.assign({ mode: 'wall', entries }, base);
            continue;
          }

          /* Вращающиеся здания (пушка): 16 углов. */
          const entries = [];
          for (let i = 0; i < fileKeys.length; i++) {
            const fk = fileKeys[i];
            const f = L.files[fk];
            if (!f || !f.path) continue;
            const angle = f.angle != null ? num(f.angle, 0) : (parseAngleKey(fk) || 0);
            let muzzle = null;
            if (Array.isArray(f.muzzle) && f.muzzle.length >= 2) {
              muzzle = {
                x: (num(f.muzzle[0], ax) - ax) * scale,
                y: (num(f.muzzle[1], ay) - ay) * scale
              };
            }
            let smoke = null;
            if (Array.isArray(f.smoke) && f.smoke.length >= 2) {
              smoke = {
                x: (num(f.smoke[0], ax) - ax) * scale,
                y: (num(f.smoke[1], ay) - ay) * scale
              };
            }
            let beam = null;
            if (Array.isArray(f.beam) && f.beam.length >= 2) {
              beam = {
                x: (num(f.beam[0], ax) - ax) * scale,
                y: (num(f.beam[1], ay) - ay) * scale
              };
            }
            entries.push({
              path: f.path,
              angle: ((angle % 360) + 360) % 360,
              muzzle,
              smoke,
              beam,
              state: f.state || (/hidden/i.test(fk) ? 'hidden' : 'main'),
              spin: Array.isArray(f.spin) && f.spin.length ? f.spin.slice() : null
            });
          }
          if (entries.length) {
            entries.sort((a, b) => a.angle - b.angle);
            outLevels[level] = Object.assign({ mode: 'angle', entries }, base);
          }
        }

        if (Object.keys(outLevels).length) {
          let spin = false;
          for (const lv in outLevels) {
            const L = outLevels[lv];
            if (L.mode !== 'fill' && L.mode !== 'angle') continue;
            for (let i = 0; i < L.entries.length; i++) {
              if (L.entries[i].spin && L.entries[i].spin.length > 1) { spin = true; break; }
            }
            if (spin) break;
          }
          types[type] = {
            footprint: t.footprint || null,
            angles: t.angles || null,
            forms: t.forms || null,
            spin,
            levels: outLevels
          };
        }
      }
      return types;
    },

    _buildUnits(manifest) {
      const out = Object.create(null);
      if (!manifest || !manifest.units || typeof manifest.units !== 'object') return out;
      const tw = gameTileW();
      for (const id in manifest.units) {
        const U = manifest.units[id];
        if (!U || !U.tiers) continue;
        const dirs = Array.isArray(U.dirs) && U.dirs.length
          ? U.dirs.slice()
          : [0, 45, 90, 135, 180, 225, 270, 315];
        const tiers = Object.create(null);
        const order = Object.keys(U.tiers);
        for (let ti = 0; ti < order.length; ti++) {
          const tk = order[ti];
          const T = U.tiers[tk];
          if (!T) continue;
          const cell = Math.max(1, num(T.cell, num(U.cell, 160)));
          const ppt = Math.max(1, num(T.px_per_tile, num(U.px_per_tile, 116.04)));
          const scale = tw / ppt;
          const rawAnchor = Array.isArray(T.anchor) ? T.anchor
            : (Array.isArray(U.anchor) ? U.anchor : [cell / 2, cell]);
          const ax = num(rawAnchor[0], cell / 2);
          const ay = num(rawAnchor[1], cell);
          const anims = Object.create(null);
          for (const ak in (T.anims || {})) {
            const A = T.anims[ak];
            if (!A || !Array.isArray(A.frames) || !A.frames.length) continue;
            anims[ak] = {
              count: Math.max(1, num(A.count, 1)),
              fps: num(A.fps, 8),
              loop: !!A.loop,
              dir: A.dir || '',
              frames: A.frames.slice()
            };
          }
          if (!Object.keys(anims).length) continue;
          tiers[tk] = {
            key: tk,
            levels: Array.isArray(T.levels) ? T.levels : null,
            cell,
            px_per_tile: ppt,
            scale,
            w: cell * scale,
            h: cell * scale,
            anchor: { x: ax * scale, y: ay * scale },
            anims
          };
        }
        if (!Object.keys(tiers).length) continue;
        out[id] = {
          id,
          dirs,
          levelTiers: Array.isArray(U.levelTiers) ? U.levelTiers : [],
          tierOrder: order,
          tiers
        };
      }
      return out;
    },

    _pickUnitTier(u, level) {
      if (!u || !u.tiers) return null;
      const lv = Math.max(1, Math.round(num(level, 1)));
      const ranges = u.levelTiers || [];
      for (let i = 0; i < ranges.length; i++) {
        const r = ranges[i];
        if (Array.isArray(r) && lv >= r[0] && lv <= r[1]) {
          const key = u.tierOrder[i] || String(i + 1);
          if (u.tiers[key]) return u.tiers[key];
        }
      }
      for (const k in u.tiers) {
        const L = u.tiers[k].levels;
        if (Array.isArray(L) && lv >= L[0] && lv <= L[1]) return u.tiers[k];
      }
      let best = null, bd = Infinity;
      for (const k in u.tiers) {
        const L = u.tiers[k].levels;
        const mid = Array.isArray(L) ? (L[0] + L[1]) / 2 : num(k, 1);
        const d = Math.abs(mid - lv);
        if (d < bd) { bd = d; best = u.tiers[k]; }
      }
      return best;
    },

    _count() {
      let n = 0;
      for (const type in this._types) {
        const levels = this._types[type].levels;
        for (const lv in levels) {
          const L = levels[lv];
          if (L.mode === 'fire') {
            for (let i = 0; i < L.entries.length; i++) n += L.entries[i].count;
          } else {
            n += L.entries.length;
          }
        }
      }
      return n;
    },

    _pickLevel(levels, level) {
      if (!levels) return null;
      const lv = Math.max(1, Math.round(num(level, 1)));
      if (levels[lv]) return levels[lv];
      let best = null, bd = Infinity;
      for (const k in levels) {
        const d = Math.abs((parseInt(k, 10) || 1) - lv);
        if (d < bd) { bd = d; best = levels[k]; }
      }
      return best;
    },

    _finish(token, count, total, error) {
      if (token !== this._loadToken) return this;
      this.loading = false;
      this.ready = true;
      this.error = error || null;
      this._cache.clear();
      if (window.Sky && Sky.Bus) {
        Sky.Bus.emit('assets:ready', {
          url: this.url,
          count: count,
          total: total,
          error: error ? String(error.message || error) : null
        });
      }
      return this;
    },

    _emitProgress(done, total) {
      if (window.Sky && Sky.Bus) Sky.Bus.emit('assets:progress', { done, total, loaded: this.loaded });
    },

    /* Сколько картинок реально лежит в памяти (для ?debug=1). */
    imageCount() {
      return Object.keys(this._images).length;
    },

    pendingCount() {
      return this._queue.length + this._active;
    },

    has(type) {
      return !!this._types[type];
    },

    hasSpin(type) {
      return !!(this._types[type] && this._types[type].spin);
    },

    hasUnit(id) {
      return !!this._units[id];
    },

    unitDirIndex(id, angleDeg) {
      const u = this._units[id];
      if (!u || !u.dirs.length) return 0;
      const a = ((num(angleDeg, 0) % 360) + 360) % 360;
      let best = 0, bd = Infinity;
      for (let i = 0; i < u.dirs.length; i++) {
        let d = Math.abs(u.dirs[i] - a);
        if (d > 180) d = 360 - d;
        if (d < bd) { bd = d; best = i; }
      }
      return best;
    },

    /* Кадр юнита: тир по уровню, ближайшее направление, ленивая загрузка. */
    unitFrame(id, level, anim, dirIndex, frameIndex) {
      const u = this._units[id];
      if (!u) return null;
      const tier = this._pickUnitTier(u, level);
      if (!tier) return null;
      const A = tier.anims[anim] || tier.anims.idle || tier.anims.walk;
      if (!A || !A.frames.length) return null;
      const dirs = u.dirs.length || 1;
      let di = Math.round(num(dirIndex, 0));
      di = ((di % dirs) + dirs) % dirs;
      const count = Math.max(1, A.count || 1);
      let fi = Math.round(num(frameIndex, 0));
      if (A.loop) fi = ((fi % count) + count) % count;
      else fi = Math.max(0, Math.min(count - 1, fi));
      const path = A.frames[di * count + fi];
      if (!path) return null;
      const key = id + '|' + tier.key + '|' + anim + '|' + di + '|' + fi;
      if (this._cache.has(key)) return this._cache.get(key);
      const img = this._images[path];
      if (!img) { this._enqueue(path); return null; }
      const rec = {
        img,
        path,
        ax: tier.anchor.x,
        ay: tier.anchor.y,
        w: tier.w,
        h: tier.h,
        scale: tier.scale,
        dir: u.dirs[di],
        dirIndex: di,
        frame: fi,
        count,
        fps: A.fps,
        loop: A.loop,
        level: level
      };
      this._cache.set(key, rec);
      return rec;
    },

    _pickFillEntry(L, fill) {
      if (!L || !L.entries || !L.entries.length) return null;
      const want = fill == null ? 0.5 : clamp01(num(fill, 0.5));
      let e = L.entries[0], bd = Infinity;
      for (let i = 0; i < L.entries.length; i++) {
        const d = Math.abs(L.entries[i].fill - want);
        if (d < bd) { bd = d; e = L.entries[i]; }
      }
      return e;
    },

    /*
     * Кадр здания.
     * type  — 'cannon', 'wall', ...
     * level — уровень (если нет — ближайший доступный)
     * angle — градусы для вращающихся (0 = +X), выбирается ближайший
     * shape — 'single'|'end'|'straight'|'corner'|'tee'|'cross'
     * mask  — биты соседей стены: 1=N(-y), 2=E(+x), 4=S(+y), 8=W(-x)
     * -> { img, ax, ay, w, h, scale, angle, shape, mask, joins, muzzle } | null
     */
    get(type, level, angle, shape, mask, fill, state) {
      const t = this._types[type];
      if (!t) return null;
      const L = this._pickLevel(t.levels, level);
      if (!L || L.mode === 'fire') return null;

      const m = mask == null ? null : (mask & 15);
      const f = fill == null ? null : clamp01(num(fill, 0));
      const st = state || 'main';
      const aKey = angle == null ? '' : Math.round(((num(angle, 0) % 360) + 360) % 360);
      const fKey = f == null ? '' : Math.round(f * 100);
      const key = type + '|' + L.level + '|' + aKey + '|' + (m != null ? m : (shape || '')) + '|' + fKey + '|' + st;
      if (this._cache.has(key)) return this._cache.get(key);

      let rec = null;
      if (L.mode === 'angle') {
        let entries = L.entries;
        const byState = entries.filter((e) => (e.state || 'main') === st);
        if (byState.length) entries = byState;
        const e = nearestAngle(entries, angle);
        if (!e) return null;
        const img = this._images[e.path];
        if (!img) { this._enqueue(e.path); return null; }
        rec = {
          img,
          path: e.path,
          ax: L.anchor.x,
          ay: L.anchor.y,
          w: L.w,
          h: L.h,
          scale: L.scale,
          level: L.level,
          cell: L.cell,
          px_per_tile: L.px_per_tile,
          angle: e.angle,
          muzzle: e.muzzle || null,
          smoke: e.smoke || null,
          beam: e.beam || null,
          state: e.state || 'main'
        };
      } else if (L.mode === 'wall') {
        const e = pickWallEntry(L.entries, m, shape);
        if (!e) return null;
        const img = this._images[e.path];
        if (!img) { this._enqueue(e.path); return null; }
        rec = {
          img,
          path: e.path,
          ax: L.anchor.x,
          ay: L.anchor.y,
          w: L.w,
          h: L.h,
          scale: L.scale,
          level: L.level,
          cell: L.cell,
          px_per_tile: L.px_per_tile,
          shape: m != null ? classifyMask(m) : e.form,
          form: e.form,
          mask: m,
          joins: e.joinsMask
        };
      } else if (L.mode === 'fill') {
        const e = this._pickFillEntry(L, f);
        if (!e) return null;
        const img = this._images[e.path];
        if (!img) { this._enqueue(e.path); return null; }
        rec = {
          img,
          path: e.path,
          ax: L.anchor.x,
          ay: L.anchor.y,
          w: L.w,
          h: L.h,
          scale: L.scale,
          level: L.level,
          cell: L.cell,
          px_per_tile: L.px_per_tile,
          fill: e.fill,
          shape: 'fill'
        };
      }

      if (!rec) return null;
      this._cache.set(key, rec);
      return rec;
    },

    /* Вращающийся кадр (ротор/пропеллер).
       fill — заполнение 0..1, frameIndex — номер кадра spin,
       angle — угол для вращающихся зданий (если есть). */
    getSpin(type, level, fill, frameIndex, angle) {
      const t = this._types[type];
      if (!t) return null;
      const L = this._pickLevel(t.levels, level);
      if (!L) return null;

      let e = null;
      let extra = null;
      if (L.mode === 'fill') {
        e = this._pickFillEntry(L, fill);
        if (e) extra = { fill: e.fill, shape: 'fill' };
      } else if (L.mode === 'angle') {
        e = nearestAngle(L.entries, angle);
        if (e) extra = { angle: e.angle, muzzle: e.muzzle || null, smoke: e.smoke || null, beam: e.beam || null };
      }
      if (!e) return null;

      const frames = e.spin && e.spin.length ? e.spin : [e.path];
      const count = frames.length;
      let idx = Math.round(num(frameIndex, 0));
      idx = ((idx % count) + count) % count;
      const path = frames[idx];
      const sel = L.mode === 'fill'
        ? 'f' + Math.round(clamp01(num(e.fill, 0)) * 100)
        : 'a' + Math.round(e.angle || 0);
      const key = type + '|' + L.level + '|spin|' + sel + '|' + idx;
      if (this._cache.has(key)) return this._cache.get(key);

      const img = this._images[path];
      if (!img) {
        // Кадров мало — подтягиваем весь набор для этого состояния.
        for (let i = 0; i < frames.length; i++) this._enqueue(frames[i]);
        return null;
      }
      const rec = Object.assign({
        img,
        path,
        ax: L.anchor.x,
        ay: L.anchor.y,
        w: L.w,
        h: L.h,
        scale: L.scale,
        level: L.level,
        cell: L.cell,
        px_per_tile: L.px_per_tile,
        spinFrame: idx,
        spinCount: count
      }, extra);
      this._cache.set(key, rec);
      return rec;
    },

    /* Кадр вспышки выстрела: level, angle (ближайший), frame 0..count-1. */
    getFire(level, angle, frame) {
      const t = this._types.fire || this._types.fireball || this._types.muzzle;
      if (!t) return null;
      const L = this._pickLevel(t.levels, level);
      if (!L || L.mode !== 'fire') return null;
      const e = nearestAngle(L.entries, angle);
      if (!e || !e.frames.length) return null;
      let idx = Math.round(num(frame, 0));
      if (idx < 0) idx = 0;
      if (idx >= e.frames.length) idx = e.frames.length - 1;
      const path = e.frames[idx];
      const img = this._images[path];
      if (!img) {
        // Вспышка короткая — тянем все её кадры для этого угла сразу.
        for (let i = 0; i < e.frames.length; i++) this._enqueue(e.frames[i]);
        return null;
      }
      return {
        img,
        ax: L.anchor.x,
        ay: L.anchor.y,
        w: L.w,
        h: L.h,
        scale: L.scale,
        level: L.level,
        angle: e.angle,
        frame: idx,
        count: e.frames.length
      };
    },

    /* Для совместимости: маска по имени формы. */
    shapeMask(shape) {
      return SHAPE_MASK[shape] != null ? SHAPE_MASK[shape] : null;
    }
  };

  Sky.Assets = Assets;

  /* Самозапуск: не блокирует игру, при отсутствии манифеста — тихий откат. */
  function autostart() {
    let url = DEFAULT_URL;
    try {
      const q = new URLSearchParams(window.location.search || '');
      if (q.get('spriteTest') === '1') url = TEST_URL;
      if (q.get('assets')) url = q.get('assets');
    } catch (e) { /* ignore */ }
    Assets.load(url);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autostart);
  } else {
    autostart();
  }
})();
