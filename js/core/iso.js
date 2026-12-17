/* Изометрия: камера, проекция, примитивы для арта */
(function () {
  window.Sky = window.Sky || {};
  const C = Sky.Config;

  const Iso = {
    TW: C.TILE_W,
    TH: C.TILE_H,
    canvas: null,
    ctx: null,
    W: 0,
    H: 0,
    dpr: 1,
    cam: { x: 22, y: 22, zoom: 0.9 },
    _ox: 0,
    _oy: 0,

    /* ---------- инициализация ---------- */
    init(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.resize();
      window.addEventListener('resize', () => this.resize());
    },

    resize() {
      if (!this.canvas) return;
      const dpr = this.pickDpr();
      const w = window.innerWidth;
      const h = window.innerHeight;
      const cw = Math.round(w * dpr);
      const ch = Math.round(h * dpr);
      this.dpr = dpr;
      this.W = w;
      this.H = h;
      if (this.canvas.width !== cw) this.canvas.width = cw;
      if (this.canvas.height !== ch) this.canvas.height = ch;
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
    },

    pickDpr() {
      try {
        if (Sky.Quality && typeof Sky.Quality.dpr === 'function') {
          const d = Number(Sky.Quality.dpr());
          if (isFinite(d) && d > 0) return d;
        }
      } catch (e) { /* fallback */ }
      return Math.min(window.devicePixelRatio || 1, 2);
    },

    /* ---------- проекция ---------- */
    project(wx, wy) {
      return {
        x: (wx - wy) * this.TW / 2,
        y: (wx + wy) * this.TH / 2
      };
    },

    worldToScreen(wx, wy) {
      const p = this.project(wx, wy);
      return {
        x: (p.x - this._ox) * this.cam.zoom + this.W / 2,
        y: (p.y - this._oy) * this.cam.zoom + this.H / 2
      };
    },

    screenToWorld(sx, sy) {
      const z = this.cam.zoom || 1;
      const px = (sx - this.W / 2) / z + this._ox;
      const py = (sy - this.H / 2) / z + this._oy;
      return {
        x: px / this.TW + py / this.TH,
        y: -px / this.TW + py / this.TH
      };
    },

    screenToTile(sx, sy) {
      const w = this.screenToWorld(sx, sy);
      return { x: Math.floor(w.x), y: Math.floor(w.y) };
    },

    /* Пересчитать экранное смещение камеры (после изменения cam) */
    applyCamera() {
      const p = this.project(this.cam.x, this.cam.y);
      this._ox = p.x;
      this._oy = p.y;
    },

    begin(ctx) {
      this.applyCamera();
      ctx.save();
      ctx.translate(this.W / 2, this.H / 2);
      ctx.scale(this.cam.zoom, this.cam.zoom);
      ctx.translate(-this._ox, -this._oy);
    },

    end(ctx) {
      ctx.restore();
    },

    setZoom(z, anchorX, anchorY) {
      const before = anchorX == null ? null : this.screenToWorld(anchorX, anchorY);
      this.cam.zoom = Math.max(C.MIN_ZOOM, Math.min(C.MAX_ZOOM, z));
      if (before) {
        const after = this.screenToWorld(anchorX, anchorY);
        this.cam.x += before.x - after.x;
        this.cam.y += before.y - after.y;
      }
      this.clamp();
    },

    panByScreen(dx, dy) {
      const z = this.cam.zoom || 1;
      // экранное смещение -> мировое
      const wx = (dx / z) / this.TW + (dy / z) / this.TH;
      const wy = -(dx / z) / this.TW + (dy / z) / this.TH;
      this.cam.x -= wx;
      this.cam.y -= wy;
      this.clamp();
    },

    clamp() {
      // Не даём камере уйти в пустой фон: центр камеры остаётся у острова,
      // максимум — небольшой запас за краем для удобной панорамы.
      const m = 2.5;
      this.cam.x = Math.max(-m, Math.min(C.GRID + m, this.cam.x));
      this.cam.y = Math.max(-m, Math.min(C.GRID + m, this.cam.y));
    },

    centerOn(x, y, zoom) {
      this.cam.x = x;
      this.cam.y = y;
      if (zoom) this.cam.zoom = Math.max(C.MIN_ZOOM, Math.min(C.MAX_ZOOM, zoom));
      this.clamp();
    },

    /* Подобрать зум, чтобы база влезла в экран */
    fitGrid(margin) {
      const m = margin || 2;
      const size = (C.GRID + m * 2) * this.TW / 2; // половина диагонали по X
      const zx = this.W / (size * 2);
      const zy = this.H / (((C.GRID + m * 2) * this.TH / 2) * 2);
      const z = Math.min(zx, zy) * 0.98;
      this.cam.zoom = Math.max(C.MIN_ZOOM, Math.min(1.2, z));
      this.cam.x = C.GRID / 2;
      this.cam.y = C.GRID / 2;
    },

    /* ---------- геометрия ---------- */
    /* Ромб-след здания w×h с центром в (0,0) */
    diamond(ctx, w, h) {
      const TW = this.TW, TH = this.TH;
      ctx.beginPath();
      ctx.moveTo((h - w) * TW / 4, -(w + h) * TH / 4);
      ctx.lineTo((w + h) * TW / 4, (w - h) * TH / 4);
      ctx.lineTo((w - h) * TW / 4, (w + h) * TH / 4);
      ctx.lineTo(-(w + h) * TW / 4, (h - w) * TH / 4);
      ctx.closePath();
    },

    /* Точки ромба (относительно центра) */
    corners(w, h) {
      const TW = this.TW, TH = this.TH;
      return {
        top: { x: (h - w) * TW / 4, y: -(w + h) * TH / 4 },
        right: { x: (w + h) * TW / 4, y: (w - h) * TH / 4 },
        bottom: { x: (w - h) * TW / 4, y: (w + h) * TH / 4 },
        left: { x: -(w + h) * TW / 4, y: (h - w) * TH / 4 }
      };
    },

    groundShadow(ctx, w, h, alpha) {
      ctx.save();
      ctx.globalAlpha = alpha == null ? 0.22 : alpha;
      ctx.fillStyle = '#000';
      this.diamond(ctx, w, h);
      ctx.fill();
      ctx.restore();
    },

    /* Изометрический параллелепипед: основание w×h, высота height (px).
       Возвращает верхнюю грань для дальнейшей отрисовки. */
    box(ctx, w, h, height, palette) {
      const p = palette || {};
      const c = this.corners(w, h);
      const hh = height;
      const top = { x: c.top.x, y: c.top.y - hh };
      const right = { x: c.right.x, y: c.right.y - hh };
      const bottom = { x: c.bottom.x, y: c.bottom.y - hh };
      const left = { x: c.left.x, y: c.left.y - hh };

      // левая грань
      ctx.beginPath();
      ctx.moveTo(c.left.x, c.left.y);
      ctx.lineTo(c.bottom.x, c.bottom.y);
      ctx.lineTo(bottom.x, bottom.y);
      ctx.lineTo(left.x, left.y);
      ctx.closePath();
      ctx.fillStyle = p.left || '#9a9a9a';
      ctx.fill();

      // правая грань
      ctx.beginPath();
      ctx.moveTo(c.bottom.x, c.bottom.y);
      ctx.lineTo(c.right.x, c.right.y);
      ctx.lineTo(right.x, right.y);
      ctx.lineTo(bottom.x, bottom.y);
      ctx.closePath();
      ctx.fillStyle = p.right || '#7d7d7d';
      ctx.fill();

      // верх
      ctx.beginPath();
      ctx.moveTo(top.x, top.y);
      ctx.lineTo(right.x, right.y);
      ctx.lineTo(bottom.x, bottom.y);
      ctx.lineTo(left.x, left.y);
      ctx.closePath();
      ctx.fillStyle = p.top || '#bcbcbc';
      ctx.fill();
      if (p.stroke) {
        ctx.strokeStyle = p.stroke;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      return { top, right, bottom, left, corners: c };
    },

    /* Плоский ромб на высоте y (для площадок, крыш, теней) */
    flat(ctx, w, h, elev, color) {
      const c = this.corners(w, h);
      ctx.beginPath();
      ctx.moveTo(c.top.x, c.top.y - elev);
      ctx.lineTo(c.right.x, c.right.y - elev);
      ctx.lineTo(c.bottom.x, c.bottom.y - elev);
      ctx.lineTo(c.left.x, c.left.y - elev);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    },

    /* Тонкая «плитка» поверхности клетки */
    tile(ctx, x, y, color, inset) {
      const s = inset || 0;
      const pts = [
        this.project(x + s, y + s),
        this.project(x + 1 - s, y + s),
        this.project(x + 1 - s, y + 1 - s),
        this.project(x + s, y + 1 - s)
      ];
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    },

    /* Цвет уровня: понятная детям градация */
    levelColor(lvl) {
      if (lvl >= 11) return '#ff8a5c';
      if (lvl >= 9) return '#ffcf57';
      if (lvl >= 7) return '#b18cff';
      if (lvl >= 5) return '#5aa9e6';
      if (lvl >= 3) return '#54c96b';
      return '#9aa6bd';
    },

    /* Кружок с номером уровня (в экранных координатах) */
    levelChip(ctx, x, y, lvl, scale) {
      const s = scale || 1;
      const r = 9 * s;
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = 'rgba(18,26,44,.92)';
      ctx.strokeStyle = this.levelColor(lvl);
      ctx.lineWidth = 2.6 * s;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold ' + Math.round(11 * s) + 'px -apple-system, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(lvl), 0, 0.6 * s);
      ctx.restore();
    },

    /* fallback эллипс-тень для юнитов */
    blob(ctx, w, h, alpha) {
      ctx.save();
      ctx.globalAlpha = alpha == null ? 0.25 : alpha;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.ellipse(0, 0, w * 14, h * 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };

  Iso.applyCamera();
  Sky.Iso = Iso;
  try {
    if (Sky.Quality && typeof Sky.Quality.onChange === 'function') {
      Sky.Quality.onChange(function () {
        if (!Iso.canvas) return;
        const d = Iso.pickDpr();
        if (Math.abs(d - (Iso.dpr || 0)) > 0.001) Iso.resize();
      });
    }
  } catch (e) { /* ignore */ }
})();
