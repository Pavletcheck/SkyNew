/* Сцена деревни: база, строительство, сбор ресурсов */
(function () {
  window.Sky = window.Sky || {};
  const S = Sky.State;
  const Iso = Sky.Iso;
  const C = Sky.Config;

  function qAllows(kind) {
    try {
      if (Sky.Quality && typeof Sky.Quality.allows === 'function') return Sky.Quality.allows(kind);
    } catch (e) { /* ignore */ }
    return true;
  }
  function qReduced() {
    try {
      if (Sky.Quality && typeof Sky.Quality.reducedMotion === 'function') return Sky.Quality.reducedMotion();
    } catch (e) { /* ignore */ }
    return false;
  }

  // Здания с полностью статичным артом (без b.t, без ранговых вымпелов)
  // и только на 1 уровне: с 2 уровня арт рисует анимированный флаг ранга.
  const STATIC_BUILDING_MAX_LV = { yadrostrel: 1, rock_thrower: 1, masters_house: 1 };

  // Сколько фигурок войск держим на плацу (производительность).
  const PATROL_MAX = 28;

  // Типы, у которых в манифесте может быть точка smoke (труба/фабрика).
  const SMOKE_TYPES = {
    citadel: 1, troop_workshop: 1, spell_cauldron: 1,
    dark_cauldron: 1, lair: 1
  };

  // Ресурсные здания: у них больше нет значка уровня, полосы заполнения и
  // старого бейджа — добычу показываем отдельной collect-иконкой над зданием.
  const RESOURCE_LABEL_TYPES = {
    gold_vein: 1, cloud_catcher: 1, deep_drill: 1,
    gold_barn: 1, ether_storage: 1, mrak_storage: 1
  };

  // Добытчики и валюта, которую собирает иконка над ними.
  const COLLECT_TYPES = {
    gold_vein: 'gold',
    cloud_catcher: 'elixir',
    deep_drill: 'dark'
  };

  // Мировой bbox спрайта стены относительно центра основания (1×1).
  // Арт рисуется от центра и уходит вверх; запас покрывает тень, зубцы и флажок.
  const WALL_SPRITE = { x: -64, y: -112, w: 128, h: 144 };

  // Габариты процедурного декора (в мировых px при s=1) для кэш-спрайтов.
  const DECOR_BOX = {
    tree: { x: -74, y: -128, w: 148, h: 138 },
    bush: { x: -42, y: -50, w: 84, h: 57 },
    rock: { x: -46, y: -42, w: 92, h: 52 },
    ruin: { x: -56, y: -86, w: 112, h: 94 },
    flowers: { x: -40, y: -52, w: 80, h: 58 },
    grass: { x: -32, y: -34, w: 64, h: 40 }
  };
  function wallShapeFromMask(mask) {
    const n = (mask & 1) ? 1 : 0;
    const e = (mask & 2) ? 1 : 0;
    const s = (mask & 4) ? 1 : 0;
    const w = (mask & 8) ? 1 : 0;
    const c = n + e + s + w;
    if (c === 0) return 'single';
    if (c === 1) return 'end';
    if (c === 2) return (n && s) || (e && w) ? 'straight' : 'corner';
    if (c === 3) return 'tee';
    return 'cross';
  }

  function wallMaskAt(x, y) {
    const walls = (xx, yy) => {
      const b = S && S.at ? S.at(xx, yy) : null;
      return !!(b && b.type === 'wall');
    };
    return (
      (walls(x, y - 1) ? 1 : 0) |
      (walls(x + 1, y) ? 2 : 0) |
      (walls(x, y + 1) ? 4 : 0) |
      (walls(x - 1, y) ? 8 : 0)
    );
  }

  function wallShapeAt(x, y) {
    return wallShapeFromMask(wallMaskAt(x, y));
  }

  // Камера деревни: фитим базу, а не остров с конусом.
  const MIN_VILLAGE_ZOOM = 0.45;   // ручной зум не мельче
  const FIT_MAX_ZOOM = 0.8;        // «Вся база» не крупнее
  const FIT_MIN_ZOOM = 0.18;       // для огромной базы на узком экране
  const DESKTOP_SCENE_MAX = 960;   // макс. ширина базы на десктопе

  const V = {
    selected: null,
    placing: null,        // {type, x, y, valid}
    moving: null,         // {uid, x, y, valid}
    treeMoving: null,     // {x, y, valid} — перенос новогодней ёлки
    _nyTreeRect: null,
    pointerTile: { x: 22, y: 22 },
    blockPan: false,
    ground: null,
    groundScale: 0.8,
    decor: null,
    bob: 0,
    hint: null,
    _t: 0,
    _spriteKey: '',
    _sprites: null,
    minZoom: MIN_VILLAGE_ZOOM,
    _fitZoom: FIT_MAX_ZOOM,
    _obstacleWatch: null,
    _smoke: [],
    _smokeT: 0,
    patrol: [],

    /* ================= вход ================= */
    enter() {
      this.selected = null;
      this.placing = null;
      this.moving = null;
      this.treeMoving = null;
      this._nyTreeRect = null;
      this.buildDock();
      this.stripStumps();
      this.ensureProps();
      if (Sky.NyVillage && typeof Sky.NyVillage.onEnter === 'function') {
        try { Sky.NyVillage.onEnter(); } catch (e) { /* ignore */ }
      }
      this.ensureGround();
      this.fitIsland();
      this.preloadVisibleAssets();
      this.syncPatrol();
      this.ensureCollectButton();
      const vb = document.getElementById('view-buttons');
      if (vb) vb.classList.remove('hidden');
      if (!this._subscribed) {
        this._subscribed = true;
        Sky.Bus.on('game:changed', () => { this.buildDock(); this.syncPatrol(); });
        Sky.Bus.on('game:reset', () => {
          this.closeAll(); this.buildDock(); this.fitIsland();
          this.patrol = []; this._patrolSig = '';
        });
      }
      if (!this._obstacleSub) {
        this._obstacleSub = true;
        Sky.Bus.on('obstacle:done', (e) => this.onObstacleDone(e));
      }
      if (!this._spriteSub) {
        this._spriteSub = true;
        // Спрайт догрузился после старта — сбрасываем закэшированный арт.
        const reset = () => { this._spriteKey = ''; };
        Sky.Bus.on('assets:ready', reset);
        Sky.Bus.on('assets:item', reset);
      }
      if (!this._troopSub) {
        this._troopSub = true;
        Sky.Bus.on('troop:trained', (e) => this.onTroopTrained(e));
      }
      if (!this._lootSub) {
        this._lootSub = true;
        // L8: лут не должен исчезать молча, если склада нужного типа нет.
        Sky.Bus.on('loot:no-storage', (e) => {
          const cur = e && e.cur;
          const text = cur === 'dark' ? 'Нужен Склад мрака'
            : cur === 'elixir' ? 'Нужен склад эфира'
              : 'Нужен склад золота';
          toast(text, 'bad', cur === 'dark' ? 'i-dark' : 'i-gold');
        });
      }
      if (!S.game.tutorial || S.game.tutorial < 1) {
        S.game.tutorial = 1;
        S.changed();
        Sky.Bus.emit('tutorial:step', 1);
      }
      // L8: бой мог не найти склад для лута — напоминаем уже в деревне,
      // где тост не смоет смена сцены.
      if (S.game.lootNotice) {
        const notice = S.game.lootNotice;
        S.game.lootNotice = null;
        const cur = notice.cur;
        const text = cur === 'dark' ? 'Нужен Склад мрака'
          : cur === 'elixir' ? 'Нужен склад эфира'
            : 'Нужен склад золота';
        setTimeout(() => toast(text, 'bad', cur === 'dark' ? 'i-dark' : 'i-gold'), 500);
        S.scheduleSave();
      }
      if ((S.game.tutorial || 0) === 3 && S.game.stats && S.game.stats.attacks > 0) {
        this.advanceTutorial(4, 'Теперь построй Ядрострел', 'i-hammer');
      }
    },

    exit() {
      this.closeAll();
    },

    closeAll() {
      this.placing = null;
      this.moving = null;
      this.treeMoving = null;
      this._nyTreeRect = null;
      this.selected = null;
      this.blockPan = false;
      if (Sky.UI && Sky.UI.closeSheet) Sky.UI.closeSheet();
      const bar = document.getElementById('place-bar');
      if (bar) bar.remove();
    },

    /* ================= док ================= */
    buildDock() {
      if (Sky.Scenes && Sky.Scenes.currentName && Sky.Scenes.currentName !== 'village') return;
      const items = [
        { id: 'shop', label: 'Строить', icon: 'i-hammer', onClick: () => this.openShop() },
        { id: 'attack', label: 'В бой', icon: 'i-swords', big: true, onClick: () => this.attack() },
        { id: 'profile', label: 'Меню', icon: 'i-people', onClick: () => this.openProfile() }
      ];
      if (Sky.UI && Sky.UI.setDock) {
        const profileOpen = !!(Sky.UI._profileIsOpen && Sky.UI._profileIsOpen());
        Sky.UI.setDock(items);
        Sky.UI.setDockVisible(!profileOpen);
        if (Sky.UI.refresh) Sky.UI.refresh();
      } else {
        this.fallbackDock(items);
        this.fallbackHud();
      }
    },

    armyBadge() {
      const n = S.armyUsed();
      return n > 0 ? String(n) : '';
    },

    advanceTutorial(step, text, icon, kind) {
      if ((S.game.tutorial || 0) >= step) return;
      S.game.tutorial = step;
      S.scheduleSave();
      Sky.Bus.emit('tutorial:step', step);
      // Текст подсказки теперь живёт в оверлее (js/ui/tutorial.js).
      // Тост — только аварийный fallback, если оверлей не загрузился.
      if (text && !Sky.Tutorial) setTimeout(() => toast(text, kind || 'good', icon), 350);
    },

    openShop() {
      if (this.placing) return;
      this.selected = null;
      if (Sky.UI && Sky.UI.closeSheet) Sky.UI.closeSheet();
      Sky.Audio.play('open');
      if (Sky.UI && Sky.UI.openShop) {
        Sky.UI.openShop({
          onPick: (type) => this.startPlacement(type),
          onClose: () => {}
        });
      } else {
        toast('Магазин загружается…', 'bad');
      }
    },

    openArmy(opts) {
      this.selected = null;
      if (Sky.UI && Sky.UI.closeSheet) Sky.UI.closeSheet();
      Sky.Audio.play('open');
      if (Sky.UI && Sky.UI.openArmy) Sky.UI.openArmy(opts);
      else toast('Армия загружается…', 'bad');
    },

    openLab() {
      this.selected = null;
      if (Sky.UI && Sky.UI.closeSheet) Sky.UI.closeSheet();
      Sky.Audio.play('open');
      if (Sky.UI && Sky.UI.openLab) Sky.UI.openLab();
      else toast('Мастерская загружается…', 'bad');
    },

    openSettings() {
      this.selected = null;
      if (Sky.UI && Sky.UI.closeSheet) Sky.UI.closeSheet();
      Sky.Audio.play('open');
      if (Sky.UI && Sky.UI.openSettings) Sky.UI.openSettings();
      else toast('Настройки загружаются…', 'bad');
    },

    openProfile() {
      this.selected = null;
      if (Sky.UI && Sky.UI.closeSheet) Sky.UI.closeSheet();
      Sky.Audio.play('open');
      if (Sky.UI && Sky.UI.openProfile) Sky.UI.openProfile();
      else this.openSettings();
    },

    attack() {
      if (S.armyUsed() <= 0) {
        Sky.Audio.play('error');
        if (Sky.UI && Sky.UI.confirm) {
          Sky.UI.confirm({
            title: 'Нет войск',
            icon: 'i-shield',
            text: 'Сначала обучи войска в Тренировочном дворе.',
            yesLabel: 'В армию',
            noLabel: 'Позже',
            onYes: () => this.openArmy()
          });
        } else toast('Сначала обучи войска', 'bad');
        return;
      }
      Sky.Audio.play('click');
      // Обучение: первый бой — сразу первый уровень похода, без выбора режима.
      if ((S.game.tutorial || 0) === 3) {
        if (Sky.Pve && typeof Sky.Pve.start === 'function') {
          const r = Sky.Pve.start(1);
          if (r && r.ok) return;
        }
        if (Sky.AttackUI && Sky.AttackUI.open) {
          Sky.AttackUI.open();
        } else {
          Sky.Scenes.go('battle', { th: S.thLevel() });
        }
        return;
      }
      // Выбор режима: Арена (случайная база) или Поход (карта островов)
      if (Sky.AttackUI && Sky.AttackUI.open) {
        Sky.AttackUI.open();
      } else {
        Sky.Scenes.go('battle', { th: S.thLevel() });
      }
    },

    /* ================= база-остров ================= */
    ensureGround() {
      if (this.ground) return;
      const m = 3;                       // запас травы вокруг игрового поля
      const size = C.GRID + m * 2;       // 50
      const s = this.groundScale;
      const W = size * Iso.TW;
      const H = size * Iso.TH;
      const top = -m * Iso.TH;
      const coneH = 420;                 // «нос» острова
      const cacheH = (H - top) + coneH + 40;

      const cv = document.createElement('canvas');
      cv.width = Math.ceil(W * s);
      cv.height = Math.ceil(cacheH * s);
      const c = cv.getContext('2d');
      c.scale(s, s);
      c.translate(W / 2, -top);

      const L = Iso.project(-m, C.GRID + m);
      const B = Iso.project(C.GRID + m, C.GRID + m);
      const R = Iso.project(C.GRID + m, -m);
      const T = Iso.project(-m, -m);
      const tipY = B.y + coneH;

      /* ---- конус острова ---- */
      const tipW = Math.min(190, W * 0.14);
      c.beginPath();
      c.moveTo(L.x, L.y);
      c.lineTo(B.x, B.y);
      c.lineTo(R.x, R.y);
      c.quadraticCurveTo(R.x * 0.62, R.y + coneH * 0.56, tipW, tipY - 52);
      c.quadraticCurveTo(tipW * 0.5, tipY, 0, tipY + 14);
      c.quadraticCurveTo(-tipW * 0.5, tipY, -tipW, tipY - 52);
      c.quadraticCurveTo(L.x * 0.62, L.y + coneH * 0.56, L.x, L.y);
      c.closePath();

      const rock = c.createLinearGradient(0, B.y - 40, 0, tipY);
      rock.addColorStop(0, '#8a6547');
      rock.addColorStop(0.35, '#6d4c35');
      rock.addColorStop(0.75, '#4b3223');
      rock.addColorStop(1, '#2f1f14');
      c.fillStyle = rock;
      c.fill();

      c.save();
      c.clip();
      let seed = 31;
      const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
      for (let i = 0; i < 10; i++) {
        const y = B.y + 6 + i * 26;
        c.beginPath();
        c.moveTo(L.x, y - 40);
        c.quadraticCurveTo(0, y + 40, R.x, y - 40);
        c.strokeStyle = i % 2 ? 'rgba(30,17,9,.46)' : 'rgba(255,226,180,.17)';
        c.lineWidth = 10 + (i % 3) * 4;
        c.stroke();
      }
      for (let i = 0; i < 12; i++) {
        const x = (rnd() - 0.5) * 2400;
        const y = B.y + 30 + rnd() * coneH * 0.8;
        const r = 9 + rnd() * 22;
        c.beginPath();
        c.ellipse(x, y, r, r * 0.6, rnd() * 0.7, 0, Math.PI * 2);
        c.fillStyle = rnd() < 0.5 ? 'rgba(35,20,12,.25)' : 'rgba(210,180,140,.12)';
        c.fill();
      }

      // Объём конуса: затемнённые бока и свет по центру.
      let sideG = c.createLinearGradient(L.x, 0, 0, 0);
      sideG.addColorStop(0, 'rgba(18,10,5,0.34)');
      sideG.addColorStop(0.55, 'rgba(18,10,5,0.06)');
      sideG.addColorStop(1, 'rgba(18,10,5,0)');
      c.fillStyle = sideG;
      c.fillRect(L.x, B.y - 20, -L.x, coneH + 60);
      sideG = c.createLinearGradient(R.x, 0, 0, 0);
      sideG.addColorStop(0, 'rgba(18,10,5,0.42)');
      sideG.addColorStop(0.55, 'rgba(18,10,5,0.08)');
      sideG.addColorStop(1, 'rgba(18,10,5,0)');
      c.fillStyle = sideG;
      c.fillRect(0, B.y - 20, R.x, coneH + 60);

      // Слоистая скала: крупные полки с подсветкой верхней кромки.
      for (let i = 0; i < 5; i++) {
        const y = B.y + 52 + i * 62;
        const w = 520 - i * 58;
        const shelf = [
          [-w, y + 8], [-w * 0.55, y - 10], [-w * 0.2, y + 2],
          [w * 0.24, y - 12], [w * 0.6, y - 2], [w, y + 10],
          [w * 0.72, y + 34], [w * 0.18, y + 24], [-w * 0.3, y + 38]
        ];
        c.beginPath();
        c.moveTo(shelf[0][0], shelf[0][1]);
        for (let k = 1; k < shelf.length; k++) c.lineTo(shelf[k][0], shelf[k][1]);
        c.closePath();
        c.fillStyle = i % 2 ? 'rgba(28,16,9,0.17)' : 'rgba(58,36,21,0.20)';
        c.fill();
        c.beginPath();
        c.moveTo(-w * 0.55, y - 10);
        c.quadraticCurveTo(0, y - 20, w * 0.6, y - 2);
        c.strokeStyle = 'rgba(255,222,174,0.13)';
        c.lineWidth = 6;
        c.stroke();
      }
      // Вертикальные трещины.
      for (let i = 0; i < 9; i++) {
        let x = (rnd() - 0.5) * 900;
        let y = B.y + 40 + rnd() * 190;
        c.beginPath();
        c.moveTo(x, y);
        for (let k = 0; k < 3; k++) {
          x += (rnd() - 0.5) * 26;
          y += 22 + rnd() * 34;
          c.lineTo(x, y);
        }
        c.strokeStyle = 'rgba(24,14,8,0.28)';
        c.lineWidth = 2 + rnd() * 2;
        c.stroke();
      }

      // Выступающие скалы-валуны по бокам — силуэт края не плоский.
      for (let i = 0; i < 9; i++) {
        const side = i % 2 ? 1 : -1;
        const bx = side * (150 + rnd() * 520);
        const by = B.y + 80 + rnd() * 210;
        const bw = 26 + rnd() * 52;
        const bh = 20 + rnd() * 40;
        c.beginPath();
        c.moveTo(bx - bw, by + bh * 0.5);
        c.lineTo(bx - bw * 0.55, by - bh * 0.6);
        c.lineTo(bx + bw * 0.15, by - bh);
        c.lineTo(bx + bw * 0.8, by - bh * 0.3);
        c.lineTo(bx + bw, by + bh * 0.5);
        c.lineTo(bx, by + bh * 0.8);
        c.closePath();
        c.fillStyle = i % 3 ? 'rgba(72,46,28,0.55)' : 'rgba(48,30,18,0.55)';
        c.fill();
        c.beginPath();
        c.moveTo(bx - bw * 0.55, by - bh * 0.6);
        c.lineTo(bx + bw * 0.15, by - bh);
        c.lineTo(bx + bw * 0.2, by - bh * 0.25);
        c.strokeStyle = 'rgba(255,222,174,0.18)';
        c.lineWidth = 4;
        c.stroke();
      }

      // Водопад на передней скале.
      const wfK = 0.24;
      const wx = B.x + (R.x - B.x) * wfK;
      const wy = B.y + (R.y - B.y) * wfK + 4;
      c.save();
      c.beginPath();
      c.moveTo(wx - 19, wy);
      c.quadraticCurveTo(wx - 27, wy + 105, wx - 34, wy + 235);
      c.lineTo(wx + 28, wy + 235);
      c.quadraticCurveTo(wx + 24, wy + 104, wx + 19, wy);
      c.closePath();
      const wfg = c.createLinearGradient(0, wy, 0, wy + 240);
      wfg.addColorStop(0, 'rgba(198,242,252,0.96)');
      wfg.addColorStop(0.35, 'rgba(116,196,232,0.86)');
      wfg.addColorStop(0.8, 'rgba(74,148,198,0.62)');
      wfg.addColorStop(1, 'rgba(120,190,225,0.16)');
      c.fillStyle = wfg;
      c.fill();
      for (let i = 0; i < 6; i++) {
        const ox = wx - 13 + i * 5.2;
        c.beginPath();
        c.moveTo(ox, wy + 8);
        c.quadraticCurveTo(ox - 4, wy + 110, ox - 9 + i, wy + 205);
        c.strokeStyle = 'rgba(255,255,255,' + (0.42 - i * 0.045).toFixed(2) + ')';
        c.lineWidth = 1.6 + (i % 2);
        c.stroke();
      }
      c.beginPath();
      c.ellipse(wx, wy + 1, 20, 6, 0, 0, Math.PI * 2);
      c.fillStyle = 'rgba(240,252,255,0.92)';
      c.fill();
      // туман у подножия
      const mist = c.createRadialGradient(wx, wy + 230, 6, wx, wy + 230, 90);
      mist.addColorStop(0, 'rgba(255,255,255,0.48)');
      mist.addColorStop(0.5, 'rgba(235,248,255,0.22)');
      mist.addColorStop(1, 'rgba(235,248,255,0)');
      c.fillStyle = mist;
      c.fillRect(wx - 100, wy + 140, 200, 130);
      c.restore();

      // Мох по верхней кромке скалы.
      c.beginPath();
      c.moveTo(L.x + 10, L.y + 8);
      c.quadraticCurveTo(0, B.y - 20, R.x - 10, R.y + 8);
      c.strokeStyle = 'rgba(72,120,44,0.35)';
      c.lineWidth = 14;
      c.stroke();
      c.restore();

      // Рваные валуны по силуэту скалы — край не выглядит ровным конусом.
      for (let i = 0; i < 10; i++) {
        const side = i % 2 ? 1 : -1;
        const t = 0.1 + (i / 10) * 0.72;
        const u = 1 - t;
        const ex = side > 0
          ? u * u * R.x + 2 * u * t * (R.x * 0.62) + t * t * tipW
          : u * u * L.x + 2 * u * t * (L.x * 0.62) - t * t * tipW;
        const ey = side > 0
          ? u * u * R.y + 2 * u * t * (R.y + coneH * 0.56) + t * t * (tipY - 52)
          : u * u * L.y + 2 * u * t * (L.y + coneH * 0.56) + t * t * (tipY - 52);
        const rw = 16 + rnd() * 26;
        const rh = 12 + rnd() * 20;
        c.beginPath();
        c.moveTo(ex - rw, ey + rh * 0.4);
        c.lineTo(ex - rw * 0.4, ey - rh);
        c.lineTo(ex + rw * 0.5, ey - rh * 0.7);
        c.lineTo(ex + rw, ey + rh * 0.2);
        c.lineTo(ex + rw * 0.2, ey + rh * 0.8);
        c.closePath();
        c.fillStyle = i % 3 ? '#5a3d27' : '#4a3120';
        c.fill();
        c.strokeStyle = 'rgba(28,16,9,0.55)';
        c.lineWidth = 2;
        c.stroke();
        c.beginPath();
        c.moveTo(ex - rw * 0.4, ey - rh);
        c.lineTo(ex + rw * 0.5, ey - rh * 0.7);
        c.strokeStyle = 'rgba(255,222,174,0.20)';
        c.lineWidth = 3;
        c.stroke();
        // мох/лиана на выступе
        if (i % 3 === 0) {
          c.beginPath();
          c.moveTo(ex + rw * 0.3, ey);
          c.quadraticCurveTo(ex + rw * 0.7, ey + 14, ex + rw * 0.4, ey + 24);
          c.strokeStyle = '#4f8f3c';
          c.lineWidth = 2.6;
          c.stroke();
        }
      }


      c.beginPath();
      c.moveTo(T.x, T.y + 16);
      c.lineTo(R.x, R.y + 16);
      c.lineTo(B.x, B.y + 16);
      c.lineTo(L.x, L.y + 16);
      c.closePath();
      c.fillStyle = '#6b4a2e';
      c.fill();

      /* ---- трава ---- */
      c.beginPath();
      c.moveTo(T.x, T.y);
      c.lineTo(R.x, R.y);
      c.lineTo(B.x, B.y);
      c.lineTo(L.x, L.y);
      c.closePath();
      const grassGrad = c.createLinearGradient(T.x, T.y, B.x, B.y);
      grassGrad.addColorStop(0, '#79b957');
      grassGrad.addColorStop(0.45, '#70ae4e');
      grassGrad.addColorStop(1, '#65a246');
      c.fillStyle = grassGrad;
      c.fill();

      c.save();
      c.beginPath();
      c.moveTo(T.x, T.y);
      c.lineTo(R.x, R.y);
      c.lineTo(B.x, B.y);
      c.lineTo(L.x, L.y);
      c.closePath();
      c.clip();

      seed = 777;
      const TAU = Math.PI * 2;
      const cx = 0;
      const cy = (T.y + B.y) / 2;

      // «Стриженые» полосы газона: широкие диагональные ленты с мягким краем.
      c.save();
      c.globalAlpha = 0.72;
      for (let i = -m - 2; i < size + 2; i += 4) {
        const strip = [
          Iso.project(-m - 2, i), Iso.project(size - m, i),
          Iso.project(size - m, i + 2), Iso.project(-m - 2, i + 2)
        ];
        c.beginPath();
        c.moveTo(strip[0].x, strip[0].y);
        for (let k = 1; k < strip.length; k++) c.lineTo(strip[k].x, strip[k].y);
        c.closePath();
        c.fillStyle = ((i / 4) | 0) % 2 === 0
          ? 'rgba(216,242,164,0.15)'
          : 'rgba(34,82,26,0.13)';
        c.fill();
      }
      // Поперечные полосы реже — газон не выглядит линейкой.
      for (let i = -m - 4; i < size + 4; i += 9) {
        const strip = [
          Iso.project(i, -m - 2), Iso.project(i, size - m),
          Iso.project(i + 3, size - m), Iso.project(i + 3, -m - 2)
        ];
        c.beginPath();
        c.moveTo(strip[0].x, strip[0].y);
        for (let k = 1; k < strip.length; k++) c.lineTo(strip[k].x, strip[k].y);
        c.closePath();
        c.fillStyle = 'rgba(255,248,205,0.05)';
        c.fill();
      }
      c.restore();

      // Крупные мягкие пятна травы 4 оттенков — остров живой, не заливка.
      const patchCols = [
        [188, 231, 130, 0.30],   // светлая молодая трава
        [92, 168, 66, 0.26],     // сочная зелень
        [40, 98, 34, 0.28],      // тень/густая трава
        [212, 214, 122, 0.20]    // выгоревшая на солнце
      ];
      const spots = [];
      for (let i = 0; i < 34; i++) {
        const x = -m + rnd() * size;
        const y = -m + rnd() * size;
        const r = 90 + rnd() * 230;
        const col = patchCols[i % patchCols.length];
        spots.push({ x, y, r });
        const p = Iso.project(x, y);
        const rot = rnd() * TAU;
        const sx = 1 + rnd() * 0.8;
        const sy = 0.5 + rnd() * 0.4;
        c.save();
        c.translate(p.x, p.y);
        c.rotate(rot);
        c.scale(sx, sy);
        const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
        g.addColorStop(0, 'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',' + col[3] + ')');
        g.addColorStop(0.55, 'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',' + (col[3] * 0.45).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',0)');
        c.fillStyle = g;
        c.fillRect(-r, -r, r * 2, r * 2);
        c.restore();
      }

      // Мелкие кочки/кустики для неровности тона.
      for (let i = 0; i < 220; i++) {
        const x = -m + rnd() * size;
        const y = -m + rnd() * size;
        const p = Iso.project(x, y);
        c.fillStyle = i % 2 === 0 ? 'rgba(158,206,112,0.06)' : 'rgba(42,94,34,0.055)';
        c.beginPath();
        c.ellipse(p.x, p.y, 4 + rnd() * 10, 1.5 + rnd() * 3.6, 0, 0, TAU);
        c.fill();
      }

      // Мелкая трава: плотный повторяемый тайл + дополнительные травинки
      // у краёв и вокруг пятен, чтобы не было видно повторений.
      const shades = ['#4c8634', '#58963b', '#67a846', '#7ab954'];
      const tile = document.createElement('canvas');
      tile.width = 256;
      tile.height = 256;
      const tc = tile.getContext('2d');
      for (let i = 0; i < 1300; i++) {
        const x = rnd() * 256;
        const y = rnd() * 256;
        const len = 1.4 + rnd() * 2.4;
        const lean = (rnd() - 0.5) * 1.8;
        tc.strokeStyle = shades[(rnd() * shades.length) | 0];
        tc.globalAlpha = 0.20 + rnd() * 0.16;
        tc.lineWidth = 1.2 + rnd() * 0.6;
        for (let dx = -256; dx <= 256; dx += 256) {
          for (let dy = -256; dy <= 256; dy += 256) {
            tc.beginPath();
            tc.moveTo(x + dx, y + dy);
            tc.lineTo(x + dx + lean, y + dy - len);
            tc.stroke();
          }
        }
      }
      for (let i = 0; i < 260; i++) {
        const x = rnd() * 256;
        const y = rnd() * 256;
        const r = 0.8 + rnd() * 1.1;
        tc.fillStyle = i % 2 ? '#8cc35f' : '#3f7a2e';
        tc.globalAlpha = 0.22 + rnd() * 0.16;
        for (let dx = -256; dx <= 256; dx += 256) {
          for (let dy = -256; dy <= 256; dy += 256) {
            tc.beginPath();
            tc.arc(x + dx, y + dy, r, 0, TAU);
            tc.fill();
          }
        }
      }
      const grassPattern = c.createPattern(tile, 'repeat');
      if (grassPattern) {
        c.fillStyle = grassPattern;
        c.fillRect(-W / 2, T.y, W, B.y - T.y);
      }

      // Дополнительная плотность у краёв и пятен.
      for (let i = 0; i < 3200; i++) {
        let x, y;
        const mode = i % 10;
        if (mode < 3 && spots.length) {
          const sp = spots[(i / 10 | 0) % spots.length];
          const ang = rnd() * TAU;
          const rr = Math.sqrt(rnd()) * sp.r * 0.8;
          x = sp.x + Math.cos(ang) * rr / Iso.TW;
          y = sp.y + Math.sin(ang) * rr / Iso.TH;
        } else if (mode < 6) {
          const side = (rnd() * 4) | 0;
          const t = rnd() * size;
          const d = 1 + rnd() * 4.5;
          if (side === 0) { x = -m + t; y = -m + d; }
          else if (side === 1) { x = -m + t; y = C.GRID + m - d; }
          else if (side === 2) { x = -m + d; y = -m + t; }
          else { x = C.GRID + m - d; y = -m + t; }
        } else {
          x = -m + rnd() * size;
          y = -m + rnd() * size;
        }
        x = Math.max(-m + 0.05, Math.min(C.GRID + m - 0.05, x));
        y = Math.max(-m + 0.05, Math.min(C.GRID + m - 0.05, y));
        const p = Iso.project(x, y);
        const len = 1.5 + rnd() * 2.5;
        const lean = (rnd() - 0.5) * 1.8;
        c.strokeStyle = shades[(rnd() * shades.length) | 0];
        c.globalAlpha = 0.20 + rnd() * 0.16;
        c.lineWidth = 1.2 + rnd() * 0.6;
        c.beginPath();
        c.moveTo(p.x, p.y);
        c.lineTo(p.x + lean, p.y - len);
        c.stroke();
      }
      c.globalAlpha = 1;

      // Мелкие камни и цветы, вписанные в землю (не объекты — бесплатно по FPS).
      const cellFree = (x, y) => {
        const tx = Math.floor(x), ty = Math.floor(y);
        if (S.at && S.at(tx, ty)) return false;
        if (S.obstacleAt && S.obstacleAt(tx, ty)) return false;
        return true;
      };
      for (let i = 0; i < 90; i++) {
        const x = -m + 0.4 + rnd() * (size - 0.8);
        const y = -m + 0.4 + rnd() * (size - 0.8);
        if (!cellFree(x, y)) continue;
        const p = Iso.project(x, y);
        const r = 1.6 + rnd() * 3.6;
        c.fillStyle = 'rgba(74,88,72,0.16)';
        c.beginPath();
        c.ellipse(p.x + 1.2, p.y + 1.2, r * 1.1, r * 0.55, 0, 0, TAU);
        c.fill();
        c.fillStyle = i % 3 ? 'rgba(178,182,172,0.72)' : 'rgba(150,158,166,0.72)';
        c.beginPath();
        c.ellipse(p.x, p.y, r, r * 0.58, rnd() * 0.8, 0, TAU);
        c.fill();
        c.fillStyle = 'rgba(255,255,240,0.45)';
        c.beginPath();
        c.ellipse(p.x - r * 0.3, p.y - r * 0.2, r * 0.4, r * 0.22, 0, 0, TAU);
        c.fill();
      }

      const flowerCols = ['#ffd257', '#ffffff', '#ff8f8f', '#9fb9ff', '#d2a6ff'];
      for (let i = 0; i < 42; i++) {
        const x = -m + 0.4 + rnd() * (size - 0.8);
        const y = -m + 0.4 + rnd() * (size - 0.8);
        if (!cellFree(x, y)) continue;
        const p = Iso.project(x, y);
        const col = flowerCols[i % flowerCols.length];
        const n = 2 + ((rnd() * 3) | 0);
        for (let k = 0; k < n; k++) {
          const fx = p.x + (rnd() - 0.5) * 12;
          const fy = p.y + (rnd() - 0.5) * 7;
          c.strokeStyle = 'rgba(74,126,48,0.65)';
          c.lineWidth = 0.8;
          c.beginPath(); c.moveTo(fx, fy + 2.5); c.lineTo(fx, fy); c.stroke();
          c.fillStyle = col;
          for (let q = 0; q < 4; q++) {
            const qa = q * Math.PI / 2;
            c.beginPath();
            c.ellipse(fx + Math.cos(qa) * 1.5, fy + Math.sin(qa) * 1.1, 1.35, 0.95, qa, 0, TAU);
            c.fill();
          }
          c.fillStyle = '#f6c945';
          c.beginPath(); c.arc(fx, fy, 0.75, 0, TAU); c.fill();
        }
      }

      // Дорожки между зданиями убраны по замечанию заказчика.
      // Остаются только травяные пятна, цветы, камни и стриженые полосы.

      // Сетка клеток — тоньше и прозрачнее.
      c.strokeStyle = 'rgba(26,62,22,0.055)';
      c.lineWidth = 0.55;
      for (let i = 0; i <= C.GRID; i++) {
        const a = Iso.project(i, 0), b = Iso.project(i, C.GRID);
        c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
        const a2 = Iso.project(0, i), b2 = Iso.project(C.GRID, i);
        c.beginPath(); c.moveTo(a2.x, a2.y); c.lineTo(b2.x, b2.y); c.stroke();
      }

      // Граница игрового поля.
      c.beginPath();
      c.moveTo(Iso.project(0, 0).x, Iso.project(0, 0).y);
      c.lineTo(Iso.project(C.GRID, 0).x, Iso.project(C.GRID, 0).y);
      c.lineTo(Iso.project(C.GRID, C.GRID).x, Iso.project(C.GRID, C.GRID).y);
      c.lineTo(Iso.project(0, C.GRID).x, Iso.project(0, C.GRID).y);
      c.closePath();
      c.strokeStyle = 'rgba(30,70,25,0.18)';
      c.lineWidth = 3;
      c.stroke();

      // Виньетка у края острова — лёгкий объём.
      const vg = c.createRadialGradient(cx, cy, Math.min(W, H) * 0.18, cx, cy, Math.max(W, H) * 0.56);
      vg.addColorStop(0, 'rgba(20,48,16,0)');
      vg.addColorStop(0.7, 'rgba(20,48,16,0)');
      vg.addColorStop(1, 'rgba(20,48,16,0.16)');
      c.fillStyle = vg;
      c.fillRect(-W / 2, T.y, W, B.y - T.y);

      c.lineJoin = 'round';
      c.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const inset = 16 + i * 26;
        const k = 1 - inset / (W / 2);
        c.beginPath();
        c.moveTo(cx + (T.x - cx) * k, cy + (T.y - cy) * k);
        c.lineTo(cx + (R.x - cx) * k, cy + (R.y - cy) * k);
        c.lineTo(cx + (B.x - cx) * k, cy + (B.y - cy) * k);
        c.lineTo(cx + (L.x - cx) * k, cy + (L.y - cy) * k);
        c.closePath();
        c.strokeStyle = 'rgba(24,56,18,' + (0.035 + i * 0.012).toFixed(3) + ')';
        c.lineWidth = 90 - i * 20;
        c.stroke();
      }

      // Контровой свет по верхнему левому ребру и тень по правому.
      c.beginPath();
      c.moveTo(L.x, L.y);
      c.lineTo(T.x, T.y);
      c.lineTo(R.x, R.y);
      c.strokeStyle = 'rgba(255,246,194,0.28)';
      c.lineWidth = 4;
      c.stroke();
      c.beginPath();
      c.moveTo(T.x, T.y);
      c.lineTo(R.x, R.y);
      c.lineTo(B.x, B.y);
      c.strokeStyle = 'rgba(32,66,22,0.16)';
      c.lineWidth = 7;
      c.stroke();

      // Травинки-бахрома по кромке.
      for (let i = 0; i < 120; i++) {
        const side = i % 4;
        let x, y;
        if (side === 0) { const k = rnd(); x = L.x + (T.x - L.x) * k; y = L.y + (T.y - L.y) * k; }
        else if (side === 1) { const k = rnd(); x = T.x + (R.x - T.x) * k; y = T.y + (R.y - T.y) * k; }
        else if (side === 2) { const k = rnd(); x = R.x + (B.x - R.x) * k; y = R.y + (B.y - R.y) * k; }
        else { const k = rnd(); x = B.x + (L.x - B.x) * k; y = B.y + (L.y - B.y) * k; }
        const len = 2 + rnd() * 4;
        c.strokeStyle = side < 2 ? 'rgba(150,206,98,0.55)' : 'rgba(52,104,36,0.55)';
        c.lineWidth = 1.1;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + (rnd() - 0.5) * 2, y - len);
        c.stroke();
      }

      c.restore();

      // Свисающие лианы с листьями (чем ближе к зрителю, тем длиннее).
      const vineN = 13;
      for (let i = 0; i < vineN; i++) {
        const t = (i + 0.5) / vineN;
        let x, y;
        if (t < 0.5) {
          const k = t / 0.5;
          x = R.x + (B.x - R.x) * k; y = R.y + (B.y - R.y) * k;
        } else {
          const k = (t - 0.5) / 0.5;
          x = B.x + (L.x - B.x) * k; y = B.y + (L.y - B.y) * k;
        }
        const len = 26 + ((i * 37) % 54);
        const endX = x - 2 + Math.sin(i * 1.7) * 7;
        c.beginPath();
        c.moveTo(x, y + 5);
        c.quadraticCurveTo(x + 7, y + len * 0.6, endX, y + len);
        c.strokeStyle = 'rgba(30,60,24,0.45)';
        c.lineWidth = 5.5;
        c.stroke();
        c.strokeStyle = i % 3 ? '#4f8f3c' : '#5da346';
        c.lineWidth = 3.4;
        c.stroke();
        const leaves = 2 + (i % 3);
        for (let k = 0; k < leaves; k++) {
          const lt = 0.25 + 0.6 * (k / leaves);
          const u = 1 - lt;
          const lx = u * u * x + 2 * u * lt * (x + 7) + lt * lt * endX;
          const ly = u * u * (y + 5) + 2 * u * lt * (y + len * 0.6) + lt * lt * (y + len);
          c.fillStyle = k % 2 ? '#68b34d' : '#4c8f3a';
          c.beginPath();
          c.ellipse(lx + (k % 2 ? 4 : -4), ly, 4.6, 2.4, (k % 2 ? 0.5 : -0.5), 0, Math.PI * 2);
          c.fill();
        }
      }

      // Облака снизу: несколько пухлых клубов, скала уходит в облачный слой.
      for (let i = 0; i < 7; i++) {
        const cx0 = (rnd() - 0.5) * 1300;
        const cy0 = B.y + 60 + rnd() * 250;
        const size = 30 + rnd() * 46;
        for (let k = 0; k < 4; k++) {
          const px = cx0 + (k - 1.5) * size * 0.85 + (rnd() - 0.5) * 16;
          const py = cy0 + (rnd() - 0.5) * size * 0.42;
          const r = size * (0.55 + rnd() * 0.45);
          const g = c.createRadialGradient(px, py - r * 0.25, 0, px, py, r);
          g.addColorStop(0, 'rgba(255,255,255,0.40)');
          g.addColorStop(0.45, 'rgba(240,249,255,0.26)');
          g.addColorStop(1, 'rgba(226,242,255,0)');
          c.fillStyle = g;
          c.beginPath();
          c.arc(px, py, r, 0, Math.PI * 2);
          c.fill();
        }
      }

      this.groundRect = { x: -W / 2, y: top, w: W, h: cacheH };
      this.ground = cv;
      this.isleSize = size;
      this.cliffDepth = coneH;
      this.makeDecor();
      this.cloudSprite = this.makeCloudSprite();
      this.clouds = this.makeClouds();
      this.islets = [];
    },

    fitIsland(whole) {
      const avail = this.viewInsets();
      const sceneW = Iso.W >= 1000 ? Math.min(avail.w, DESKTOP_SCENE_MAX) : avail.w;
      const fit = C.FIT_ZOOM || { MAX: 1.2, MIN_MOBILE: 0.7, MIN_DESKTOP: 0.8, MOBILE_WIDTH: 700 };
      const b = whole ? this.screenBounds() : this.baseFitBounds();
      let z = this.zoomForBounds(b, avail, sceneW);

      // Стартовый вид: база + 2 клетки, но не мельче телефона/десктопа.
      const mobile = Iso.W < (fit.MOBILE_WIDTH || 700);
      const floor = mobile ? fit.MIN_MOBILE : fit.MIN_DESKTOP;
      const ceil = whole ? 0.95 : fit.MAX;
      z = Math.max(whole ? FIT_MIN_ZOOM : floor, Math.min(ceil, z));

      Iso.cam.zoom = z;
      const px = (b.x0 + b.x1) / 2;
      const py = ((b.cy0 != null ? b.cy0 : b.y0) + (b.cy1 != null ? b.cy1 : b.y1)) / 2;
      // центр базы ставим в центр доступной области (между HUD, доком и кнопками)
      const tx = avail.left + avail.w / 2;
      const ty = avail.top + avail.h / 2;
      const ox = px - (tx - Iso.W / 2) / z;
      const oy = py - (ty - Iso.H / 2) / z;
      Iso.cam.x = ox / Iso.TW + oy / Iso.TH;
      Iso.cam.y = -ox / Iso.TW + oy / Iso.TH;
      Iso.clamp();
      this._fitZoom = z;
      // ручной зум не мельче 0.45, но и не мельче уже показанной базы
      this.minZoom = Math.min(MIN_VILLAGE_ZOOM, z);
    },

    // bbox всех построек + 2 клетки запаса.
    baseFitBounds() {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const b of (S.game && S.game.buildings) || []) {
        const def = S.def(b.type);
        if (!def || !def.size) continue;
        if (b.x < x0) x0 = b.x;
        if (b.y < y0) y0 = b.y;
        if (b.x + def.size[0] > x1) x1 = b.x + def.size[0];
        if (b.y + def.size[1] > y1) y1 = b.y + def.size[1];
      }
      if (!isFinite(x0)) {
        const th = S.th();
        const td = S.def('citadel');
        const cx = th ? th.x + (td ? td.size[0] / 2 : 2) : C.GRID / 2;
        const cy = th ? th.y + (td ? td.size[1] / 2 : 2) : C.GRID / 2;
        x0 = cx - 4; y0 = cy - 4; x1 = cx + 4; y1 = cy + 4;
      }
      const pad = 2;
      // Запас сверху только под реальную высоту арта (~1.5 клетки),
      // а не 220px пустоты — иначе fit всегда упирается в нижний порог.
      return this.boundsFromTiles(x0 - pad, y0 - pad, x1 + pad, y1 + pad, 78);
    },

    preloadVisibleAssets() {
      const A = Sky.Assets;
      if (!A || !A.get || !A.has) return;
      for (const b of S.game.buildings) {
        if (!A.has(b.type)) continue;
        const def = S.def(b.type);
        if (!def || !this.onScreen(b, def)) continue;
        const level = b.level || 1;
        const mask = b.type === 'wall' ? wallMaskAt(b.x, b.y) : null;
        const shape = mask != null ? wallShapeFromMask(mask) : null;
        const angle = (b.type === 'sky_shield' || b.type === 'ballista' ||
          b.type === 'sun_lighthouse') ? 135 : 0;
        const finfo = this.resourceFill(b);
        const fill = finfo ? finfo.fill : null;
        A.get(b.type, level, angle, shape, mask, fill);
        if (A.hasSpin && A.hasSpin(b.type)) {
          // Просим первые кадры: getSpin поставит в очередь весь набор
          // spin-кадров для выбранного заполнения/угла.
          for (let f = 0; f < 4; f++) A.getSpin(b.type, level, fill, f, angle);
        }
        if (b.type === 'lightning_rod') A.get(b.type, level, 0, null, null, null, 'hidden');
      }
    },

    // Сколько места реально доступно между HUD и доком.
    viewInsets() {
      const W = Iso.W, H = Iso.H;
      let top = 96, bottom = 112;
      const hud = document.getElementById('hud');
      if (hud) {
        const r = hud.getBoundingClientRect();
        if (r.height > 20) top = Math.min(240, Math.max(64, r.bottom + 10));
      }
      const dock = document.getElementById('dock');
      if (dock) {
        const r = dock.getBoundingClientRect();
        if (r.height > 20) bottom = Math.min(200, Math.max(88, H - r.top + 10));
      }
      const right = W >= 900 ? 28 : 76;
      return {
        left: 14, right, top, bottom,
        w: Math.max(160, W - 14 - right),
        h: Math.max(220, H - top - bottom)
      };
    },

    // bbox построек в экранных (проекционных) координатах, без пустого ромба.
    screenBounds() {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const b of (S.game && S.game.buildings) || []) {
        const def = S.def(b.type);
        if (!def || !def.size) continue;
        const [w, h] = def.size;
        const pts = [
          Iso.project(b.x, b.y),
          Iso.project(b.x + w, b.y),
          Iso.project(b.x + w, b.y + h),
          Iso.project(b.x, b.y + h)
        ];
        for (const p of pts) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
      }
      if (!isFinite(minX)) {
        const th = S.th();
        const td = S.def('citadel');
        const cx = th ? th.x + (td ? td.size[0] / 2 : 2) : C.GRID / 2;
        const cy = th ? th.y + (td ? td.size[1] / 2 : 2) : C.GRID / 2;
        return this.boundsFromTiles(cx - 4, cy - 4, cx + 4, cy + 4);
      }
      // запас по бокам на флаги/выступы и сверху на высоту арта
      return { x0: minX - 16, y0: minY - 220, x1: maxX + 16, y1: maxY + 16, cy0: minY, cy1: maxY };
    },

    citadelScreenBounds() {
      const th = S.th();
      const td = S.def('citadel');
      if (!th || !td) return null;
      const cx = th.x + td.size[0] / 2;
      const cy = th.y + td.size[1] / 2;
      return this.boundsFromTiles(cx - 12, cy - 12, cx + 12, cy + 12);
    },

    boundsFromTiles(x0, y0, x1, y1, artPad) {
      const pts = [
        Iso.project(x0, y0), Iso.project(x1, y0),
        Iso.project(x1, y1), Iso.project(x0, y1)
      ];
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const top = artPad == null ? 220 : artPad;
      return { x0: minX - 16, y0: minY - top, x1: maxX + 16, y1: maxY + 16, cy0: minY, cy1: maxY };
    },

    zoomForBounds(b, avail, sceneW) {
      const pw = Math.max(1, b.x1 - b.x0);
      const ph = Math.max(1, b.y1 - b.y0);
      return Math.min(sceneW / pw, avail.h / ph);
    },

    /* ================= кэш спрайтов ================= */
    spriteCacheKey() {
      return (Iso.dpr || 1) + '|' + Iso.W + 'x' + Iso.H;
    },

    ensureSpriteCache() {
      const key = this.spriteCacheKey();
      if (this._sprites && this._spriteKey === key) return;
      this._spriteKey = key;
      this._sprites = { wall: Object.create(null), building: Object.create(null) };
    },

    // Разрешение спрайта под текущий зум: без даунскейла в 8 раз,
    // из-за которого арт на общем плане превращался в «шум».
    spriteScale() {
      const need = Math.max(0.125, (Iso.cam.zoom || 1) * (Iso.dpr || 1));
      const mips = [0.125, 0.25, 0.5, 1, 2, 4];
      let best = mips[0], bestDist = Infinity;
      for (let i = 0; i < mips.length; i++) {
        const d = Math.abs(Math.log(mips[i] / need));
        if (d < bestDist) { bestDist = d; best = mips[i]; }
      }
      return best;
    },

    // Спрайт стены по уровню и форме стыка (кэшируется на маску).
    wallSprite(level, shape, mask) {
      const lv = Math.max(1, Math.min(12, level || 1));
      const sh = shape || (mask != null ? wallShapeFromMask(mask) : 'single');
      const m = mask == null ? 0 : (mask & 15);
      const ss = this.spriteScale();
      const key = lv + '|' + m + '|' + ss;
      const cache = this._sprites.wall;
      if (cache[key]) return cache[key];
      const spr = this.makeSprite(WALL_SPRITE, ss, (ctx) => {
        if (Sky.Art && Sky.Art.drawBuilding) {
          Sky.Art.drawBuilding(ctx, { type: 'wall', level: lv, w: 1, h: 1, time: 1200, shape: sh, mask: m });
        }
      });
      cache[key] = spr;
      return spr;
    },

    // Спрайт только для зданий, у которых нет анимации (см. STATIC_BUILDING_MAX_LV).
    buildingSprite(type, level, def, angle) {
      const max = STATIC_BUILDING_MAX_LV[type];
      const lv = Math.max(1, level || 1);
      if (!max || lv > max || !def) return null;
      const ang = angle || 0;
      // Статичные 3D-здания кэшируем не мельче 2×: иначе при зуме ~1
      // получается двойной ресемпл 512px-спрайта и картинка «мылится».
      const ss = Math.max(2, this.spriteScale());
      const key = type + '|' + lv + '|' + ang + '|' + ss;
      const cache = this._sprites.building;
      if (cache[key]) return cache[key];
      const [w, h] = def.size;
      const big = !!(Sky.Assets && Sky.Assets.has && Sky.Assets.has(type));
      const bx = Math.ceil((w + h) * Iso.TW / 4) + (big ? 64 : 28);
      const box = big
        ? { x: -bx, y: -260, w: bx * 2, h: 260 + Math.ceil((w + h) * Iso.TH / 4) + 60 }
        : { x: -bx, y: -150, w: bx * 2, h: 150 + Math.ceil((w + h) * Iso.TH / 4) + 24 };
      const spr = this.makeSprite(box, ss, (ctx) => {
        if (Sky.Art && Sky.Art.drawBuilding) {
          Sky.Art.drawBuilding(ctx, { type, level: lv, w, h, time: 1200, angle: ang });
        }
      });
      cache[key] = spr;
      return spr;
    },

    makeSprite(box, ss, paint) {
      ss = Math.min(4, Math.max(0.125, ss || 1));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(box.w * ss));
      cv.height = Math.max(1, Math.round(box.h * ss));
      const c = cv.getContext('2d');
      c.setTransform(ss, 0, 0, ss, 0, 0);
      c.translate(-box.x, -box.y);
      try { paint(c); } catch (e) { console.error('[sprite]', e); }
      return { canvas: cv, x: box.x, y: box.y, w: box.w, h: box.h };
    },

    // Отсечение по экрану: арт уходит вверх, поэтому запас сверху больше.
    onScreen(b, def) {
      const [w, h] = def.size;
      const a = Iso.worldToScreen(b.x, b.y);
      const c = Iso.worldToScreen(b.x + w, b.y + h);
      const d = Iso.worldToScreen(b.x + w, b.y);
      const e = Iso.worldToScreen(b.x, b.y + h);
      const minX = Math.min(a.x, c.x, d.x, e.x);
      const maxX = Math.max(a.x, c.x, d.x, e.x);
      const minY = Math.min(a.y, c.y, d.y, e.y);
      const maxY = Math.max(a.y, c.y, d.y, e.y);
      const z = Iso.cam.zoom;
      const padX = 100 + 80 * z;
      const padTop = 100 + 240 * z;
      return !(maxX < -padX || minX > Iso.W + padX || maxY < -padTop || minY > Iso.H + 100);
    },

    makeCloudSprite() {
      const cv = document.createElement('canvas');
      cv.width = 256; cv.height = 140;
      const c = cv.getContext('2d');
      const puffs = [[70, 92, 44], [122, 74, 54], [178, 86, 40], [208, 100, 26], [46, 106, 26], [150, 112, 34]];
      c.fillStyle = '#ffffff';
      for (const [x, y, r] of puffs) {
        c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
      }
      c.globalCompositeOperation = 'source-atop';
      const g = c.createLinearGradient(0, 60, 0, 140);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(1, 'rgba(176,214,244,0.6)');
      c.fillStyle = g;
      c.fillRect(0, 0, 256, 140);
      return cv;
    },

    makeClouds() {
      let seed = 99;
      const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
      const list = [];
      for (let i = 0; i < 8; i++) {
        list.push({
          x: rnd(),
          y: 0.02 + rnd() * 0.85,
          s: 0.5 + rnd() * 0.9,
          a: 0.4 + rnd() * 0.4,
          sp: 0.4 + rnd() * 1.2,
          p: 0.35 + rnd() * 0.9
        });
      }
      return list;
    },

    makeDecor() {
      let seed = 20261130;
      const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
      const items = [];
      const m = 3;
      const G = C.GRID;

      const blocked = (x, y, pad) => {
        const p = pad == null ? 0.7 : pad;
        for (const b of S.game.buildings || []) {
          const def = S.def(b.type);
          if (!def || !def.size) continue;
          if (x > b.x - p && x < b.x + def.size[0] + p &&
              y > b.y - p && y < b.y + def.size[1] + p) return true;
        }
        for (const o of S.game.obstacles || []) {
          if (Math.abs(o.x + 0.5 - x) < 1.1 && Math.abs(o.y + 0.5 - y) < 1.1) return true;
        }
        return false;
      };

      const add = (kind, x, y, variant, s) => {
        // Декор — только вне игрового поля 44×44.
        if (x > 0 && x < G && y > 0 && y < G) return false;
        if (blocked(x, y, kind === 'tree' ? 1.3 : 0.8)) return false;
        if (x < -m + 0.2 || y < -m + 0.2 || x > G + m - 0.2 || y > G + m - 0.2) return false;
        items.push({
          kind, x: +x.toFixed(2), y: +y.toFixed(2),
          variant: variant == null ? (rnd() * 3) | 0 : variant,
          s: s == null ? 0.86 + rnd() * 0.42 : s,
          phase: rnd() * Math.PI * 2,
          seed: (seed % 9973)
        });
        return true;
      };

      // Края острова: плотная живая рамка из деревьев/кустов/камней.
      const ring = [
        { n: 9, fx: () => 0 + rnd() * G, fy: () => -m + 0.7 + rnd() * 1.5 },
        { n: 9, fx: () => 0 + rnd() * G, fy: () => G + 1.0 + rnd() * 1.5 },
        { n: 8, fx: () => -m + 0.7 + rnd() * 1.5, fy: () => 0 + rnd() * G },
        { n: 8, fx: () => G + 1.0 + rnd() * 1.5, fy: () => 0 + rnd() * G }
      ];
      for (const side of ring) {
        for (let i = 0; i < side.n; i++) {
          const x = side.fx(), y = side.fy();
          const r = rnd();
          if (r < 0.56) add('tree', x, y, (rnd() * 3) | 0, 0.92 + rnd() * 0.42);
          else if (r < 0.76) add('bush', x, y, (rnd() * 3) | 0, 0.85 + rnd() * 0.35);
          else if (r < 0.88) add('rock', x, y, (rnd() * 2) | 0, 0.8 + rnd() * 0.4);
          else if (r < 0.95) add('ruin', x, y, (rnd() * 2) | 0, 0.85 + rnd() * 0.3);
          else add('flowers', x, y, (rnd() * 3) | 0, 0.9 + rnd() * 0.35);
        }
      }

      // Внутри поля декор не ставим: там только убираемые препятствия.

      // Пара «смотровых» статуй у края — ориентиры, как в классике жанра.
      add('ruin', G * 0.5, -m + 1.1, 1, 1.15);
      add('ruin', G * 0.5, G + m - 1.2, 1, 1.15);

      this.decor = items;
      if (Sky.Art && Sky.Art.drawDecor) {
        for (const d of items) this.decorSprite(d);
      }
    },

    // Пропсы у зданий (ящики, бочки, факелы, «пеньки») полностью убраны:
    // остаются только декор и убираемые препятствия. Если старые пропсы
    // успели попасть в память — очищаем их.
    ensureProps() {
      this.props = [];
      this._propsKey = '';
    },

    decorVisible(d) {
      const p = Iso.worldToScreen(d.x, d.y);
      const pad = 60 + 140 * (Iso.cam.zoom || 1);
      return p.x > -pad && p.x < Iso.W + pad && p.y > -pad && p.y < Iso.H + pad;
    },

    // Декор рисуется один раз в спрайт, в кадре — только drawImage + поворот.
    decorSprite(d) {
      const SS = Math.min(2, Math.max(1.5, (Iso.dpr || 1) * 1.2));
      const b = DECOR_BOX[d.kind] || DECOR_BOX.grass;
      const s = d.s || 1;
      const key = SS + '|' + d.kind + '|' + d.variant + '|' + s.toFixed(2) + '|' + (d.seed || 0);
      if (d._spr && d._sprKey === key) return d._spr;
      const w = Math.max(4, Math.round(b.w * s));
      const h = Math.max(4, Math.round(b.h * s));
      const cv = document.createElement('canvas');
      cv.width = Math.ceil(w * SS);
      cv.height = Math.ceil(h * SS);
      const c = cv.getContext('2d');
      c.setTransform(SS, 0, 0, SS, -b.x * s * SS, -b.y * s * SS);
      if (Sky.Art && Sky.Art.drawDecor) {
        Sky.Art.drawDecor(c, {
          kind: d.kind, variant: d.variant, s, t: 0,
          seed: d.seed, phase: d.phase
        });
      }
      const spr = { canvas: cv, x: b.x * s, y: b.y * s, w, h };
      d._spr = spr;
      d._sprKey = key;
      return spr;
    },

    /* ================= цикл ================= */
    /* Свободна ли клетка для декоративной ёлки (не здание/препятствие). */
    canTreeAt(x, y) {
      if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
      if (x < 0 || y < 0 || x >= C.GRID || y >= C.GRID) return false;
      if (S.at(x, y)) return false;
      if (S.obstacleAt && S.obstacleAt(x, y)) return false;
      return true;
    },

    nyTreeSpot() {
      // Декоративная ёлка события: только чтение зданий/препятствий/поля
      // holidayTree, в g.buildings/сетку/сохранение ничего не добавляется.
      const g = S.game;
      if (!g) return null;
      let citadel = null;
      for (const b of g.buildings || []) {
        if (b && b.type === 'citadel') { citadel = b; break; }
      }
      if (!citadel) return null;
      const def = S.def('citadel');
      const size = def && def.size ? def.size : [4, 4];
      const w = size[0], h = size[1];
      const ht = g.holidayTree;
      const hasCustom = !!(ht && Number.isInteger(ht.x) && Number.isInteger(ht.y));
      const customKey = hasCustom ? ht.x + ',' + ht.y : 'default';
      const key = [citadel.uid || '', citadel.x, citadel.y, w, h,
        (g.buildings || []).length, (g.obstacles || []).length, customKey].join('|');
      const inGrid = (x, y) => x > 0.6 && y > 0.6 && x < C.GRID - 0.6 && y < C.GRID - 0.6;
      const free = (x, y) => {
        if (!inGrid(x, y)) return false;
        for (const b of g.buildings || []) {
          if (!b) continue;
          const bd = S.def(b.type);
          if (!bd || !bd.size) continue;
          if (x > b.x - 0.5 && x < b.x + bd.size[0] + 0.5 &&
              y > b.y - 0.5 && y < b.y + bd.size[1] + 0.5) return false;
        }
        for (const o of g.obstacles || []) {
          if (!o) continue;
          if (Math.abs(o.x + 0.5 - x) < 0.95 && Math.abs(o.y + 0.5 - y) < 0.95) return false;
        }
        return true;
      };
      const spotFree = (spot) => {
        if (!spot) return false;
        if (!free(spot.x, spot.y)) return false;
        if (spot.custom && !this.canTreeAt(Math.floor(spot.x), Math.floor(spot.y))) return false;
        return true;
      };
      if (this._nySpotKey === key && this._nySpot && spotFree(this._nySpot)) {
        return this._nySpot;
      }
      const bx = citadel.x, by = citadel.y;
      const cands = [
        [bx + w + 0.65, by + h * 0.62],
        [bx - 0.65, by + h * 0.62],
        [bx + w * 0.62, by + h + 0.65],
        [bx + w * 0.62, by - 0.65],
        [bx + w + 0.65, by - 0.65],
        [bx - 0.65, by + h + 0.65],
        [bx + w * 0.25, by + h + 0.65],
        [bx + w * 0.25, by - 0.65]
      ];
      let pick = null;
      let custom = false;
      if (hasCustom && this.canTreeAt(ht.x, ht.y)) {
        pick = [ht.x + 0.5, ht.y + 0.5];
        custom = true;
      }
      if (!pick) {
        for (const c of cands) {
          if (free(c[0], c[1])) { pick = c; break; }
        }
      }
      if (!pick) {
        // Ни один из угловых слотов у Цитадели не свободен — ищем
        // ближайшую свободную клетку, чтобы не вернуть занятую позицию.
        let best = null;
        let bestD = Infinity;
        for (let y = 0; y < C.GRID; y++) {
          for (let x = 0; x < C.GRID; x++) {
            if (!this.canTreeAt(x, y)) continue;
            const d = Math.abs(x + 0.5 - bx) + Math.abs(y + 0.5 - by);
            if (d < bestD) { bestD = d; best = [x + 0.5, y + 0.5]; }
          }
        }
        if (best) pick = best;
      }
      if (!pick) {
        for (const c of cands) { if (free(c[0], c[1])) { pick = c; break; } }
      }
      if (!pick) {
        pick = [Math.max(0.8, Math.min(C.GRID - 0.8, bx + w + 0.65)),
          Math.max(0.8, Math.min(C.GRID - 0.8, by + h * 0.62))];
      }
      this._nySpotKey = key;
      this._nySpot = {
        x: pick[0], y: pick[1],
        cx: bx + w / 2, cy: by + h / 2, w: w, h: h,
        custom: custom
      };
      return this._nySpot;
    },

    update(dt, now) {
      const motion = qAllows('motion') && !qReduced();
      this._t += dt;
      if (Sky.HolidayFX && typeof Sky.HolidayFX.update === 'function') {
        try { Sky.HolidayFX.update('village', dt, now, Iso.W, Iso.H); } catch (e) { /* ignore */ }
      }
      this.bob = motion ? Math.sin(this._t * 2.2) : 0;
      if (Sky.Art && Sky.Art.FX) {
        if (qAllows('particles')) Sky.Art.FX.update(dt);
        else if (typeof Sky.Art.FX.clear === 'function') Sky.Art.FX.clear();
      }
      if (qAllows('particles')) this.updateSmoke(dt);
      else if (this._smoke && this._smoke.length) this._smoke.length = 0;
      this.updatePatrol(dt);
      this._stumpT = (this._stumpT || 0) + dt;
      if (this._stumpT > 2) { this._stumpT = 0; this.stripStumps(); }
      if (this.placing || this.moving || this.treeMoving) this.blockPan = true;
      else this.blockPan = false;
    },

    drawClouds(ctx, now) {
      if (!this.cloudSprite) return;
      if (!qAllows('decor')) return;
      const t = now * 0.000009;
      const span = Iso.W + 520;
      const camDX = (Iso.cam.x - 22) * 12;
      const camDY = (Iso.cam.y - 22) * 7;
      for (const cl of this.clouds) {
        let f = (cl.x + t * cl.sp) % 1;
        if (f < 0) f += 1;
        const x = f * span - 260 - camDX * cl.p;
        const y = cl.y * Iso.H - camDY * cl.p;
        const w = 256 * cl.s;
        const h = 140 * cl.s;
        ctx.globalAlpha = cl.a;
        ctx.drawImage(this.cloudSprite, x, y, w, h);
      }
      ctx.globalAlpha = 1;
    },

    updateSmoke(dt) {
      if (!this._smoke) this._smoke = [];
      for (let i = this._smoke.length - 1; i >= 0; i--) {
        const p = this._smoke[i];
        p.life += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.life >= p.max) this._smoke.splice(i, 1);
      }
      this._smokeT -= dt;
      if (this._smokeT > 0) return;
      this._smokeT = 0.26 + Math.random() * 0.2;
      if (this._smoke.length >= 15) return;
      for (const b of S.game.buildings) {
        if (!SMOKE_TYPES[b.type]) continue;
        const def = S.def(b.type);
        if (!def || !this.onScreen(b, def)) continue;
        const pt = this.smokePoint(b, def);
        if (pt) this.spawnSmoke(pt);
      }
    },

    smokePoint(b, def) {
      const A = Sky.Assets;
      if (!A || typeof A.get !== 'function') return null;
      const rec = A.get(b.type, b.level || 1, 0);
      if (!rec || !rec.smoke) return null;
      const p = Iso.project(b.x + def.size[0] / 2, b.y + def.size[1] / 2);
      return { x: p.x + rec.smoke.x, y: p.y + rec.smoke.y };
    },

    spawnSmoke(pt) {
      if (this._smoke.length >= 15) return;
      this._smoke.push({
        x: pt.x + (Math.random() - 0.5) * 8,
        y: pt.y + (Math.random() - 0.5) * 3,
        vx: 2 + Math.random() * 5,
        vy: -8 - Math.random() * 5,
        r: 5 + Math.random() * 4,
        grow: 4 + Math.random() * 3,
        life: 0,
        max: 2.1 + Math.random() * 0.9
      });
    },

    drawSmoke(ctx) {
      if (!qAllows('particles')) return;
      const list = this._smoke;
      if (!list || !list.length) return;
      ctx.save();
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        const t = Math.min(1, p.life / p.max);
        const a = Math.sin(Math.PI * t) * 0.34;
        if (a <= 0.004) continue;
        const r = p.r + p.grow * p.life;
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        g.addColorStop(0, 'rgba(246,249,251,' + Math.min(0.50, a * 1.6).toFixed(3) + ')');
        g.addColorStop(0.55, 'rgba(220,226,232,' + a.toFixed(3) + ')');
        g.addColorStop(1, 'rgba(210,218,226,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    },

    _pathBlocked(x, y, campUid) {
      if (x < 0 || y < 0 || x >= C.GRID || y >= C.GRID) return true;
      const b = S.at(x, y);
      if (b) return !(campUid != null && b.uid === campUid);
      if (S.obstacleAt && S.obstacleAt(x, y)) return true;
      return false;
    },

    _openNear(x, y, campUid) {
      const N = C.GRID;
      const cx = Math.max(0, Math.min(N - 1, Math.floor(x)));
      const cy = Math.max(0, Math.min(N - 1, Math.floor(y)));
      if (!this._pathBlocked(cx, cy, campUid)) return { x: cx, y: cy };
      for (let r = 1; r <= 8; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const nx = cx + dx, ny = cy + dy;
            if (!this._pathBlocked(nx, ny, campUid)) return { x: nx, y: ny };
          }
        }
      }
      return { x: cx, y: cy };
    },

    _lineClear(a, b, campUid, avoidHome) {
      const dx = b.x - a.x, dy = b.y - a.y;
      const steps = Math.max(4, Math.ceil(Math.hypot(dx, dy) * 4));
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const x = Math.floor(a.x + dx * t);
        const y = Math.floor(a.y + dy * t);
        if (this._pathBlocked(x, y, campUid)) return false;
        if (avoidHome && this._heroAvoidCell(x, y, avoidHome)) return false;
      }
      return true;
    },

    _smoothPath(points, campUid, avoidHome) {
      if (!points || points.length <= 2) return points || [];
      const out = [points[0]];
      let i = 0;
      while (i < points.length - 1) {
        let j = points.length - 1;
        for (; j > i + 1; j--) {
          if (this._lineClear(points[i], points[j], campUid, avoidHome)) break;
        }
        out.push(points[j]);
        i = j;
      }
      return out;
    },

    // Клетки слишком близко к Залу героев: патрульный маршрут героя их огибает,
    // чтобы не срезать через Зал и не упираться в его стены.
    _heroAvoidCell(gx, gy, avoidHome) {
      if (!avoidHome) return false;
      return Math.hypot(gx + 0.5 - avoidHome.cx, gy + 0.5 - avoidHome.cy) < avoidHome.minR - 0.15;
    },

    findPatrolPath(sx, sy, gx, gy, camp, avoidHome) {
      const N = C.GRID, total = N * N;
      const campUid = camp ? camp.uid : null;
      const start = this._openNear(sx, sy, campUid);
      const goal = this._openNear(gx, gy, campUid);
      const sIdx = start.y * N + start.x;
      const gIdx = goal.y * N + goal.x;
      if (sIdx === gIdx) return [{ x: start.x + 0.5, y: start.y + 0.5 }];

      const gScore = new Float32Array(total);
      const fScore = new Float32Array(total);
      gScore.fill(Infinity);
      fScore.fill(Infinity);
      const came = new Int32Array(total);
      came.fill(-1);
      const closed = new Uint8Array(total);
      const open = [sIdx];
      gScore[sIdx] = 0;
      const heur = (idx) => {
        const x = idx % N, y = (idx / N) | 0;
        const dx = Math.abs(x - goal.x), dy = Math.abs(y - goal.y);
        return Math.max(dx, dy) + 0.414 * Math.min(dx, dy);
      };
      fScore[sIdx] = heur(sIdx);
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

      while (open.length) {
        let bi = 0;
        for (let i = 1; i < open.length; i++) {
          if (fScore[open[i]] < fScore[open[bi]]) bi = i;
        }
        const cur = open[bi];
        open.splice(bi, 1);
        if (cur === gIdx) {
          const pts = [];
          for (let c = cur; c !== -1; c = came[c]) {
            pts.push({ x: (c % N) + 0.5, y: ((c / N) | 0) + 0.5 });
          }
          pts.reverse();
          return this._smoothPath(pts, campUid, avoidHome);
        }
        closed[cur] = 1;
        const cx = cur % N, cy = (cur / N) | 0;
        for (let d = 0; d < dirs.length; d++) {
          const dx = dirs[d][0], dy = dirs[d][1];
          const nx = cx + dx, ny = cy + dy;
          if (this._pathBlocked(nx, ny, campUid)) continue;
          if (avoidHome && this._heroAvoidCell(nx, ny, avoidHome)) continue;
          if (dx && dy && (this._pathBlocked(cx + dx, cy, campUid) ||
              this._pathBlocked(cx, cy + dy, campUid) ||
              (avoidHome && (this._heroAvoidCell(cx + dx, cy, avoidHome) ||
                this._heroAvoidCell(cx, cy + dy, avoidHome))))) continue;
          const ni = ny * N + nx;
          if (closed[ni]) continue;
          const ng = gScore[cur] + (dx && dy ? 1.414 : 1);
          if (ng < gScore[ni]) {
            came[ni] = cur;
            gScore[ni] = ng;
            fScore[ni] = ng + heur(ni);
            if (open.indexOf(ni) < 0) open.push(ni);
          }
        }
      }

      // Путь не найден — короткий обход по краю поля.
      const edge = { x: start.x < N / 2 ? 0.5 : N - 0.5, y: start.y + 0.5 };
      return [
        { x: start.x + 0.5, y: start.y + 0.5 },
        edge,
        { x: goal.x + 0.5, y: goal.y + 0.5 }
      ];
    },

    onTroopTrained(e) {
      if (!e || !e.id) return;
      if (Sky.Scenes && Sky.Scenes.currentName !== 'village') return;
      // Не «докидываем» юнитов по одному — пересобираем патруль по составу
      // game.army. Повторные события не создают дублей (см. syncPatrol).
      this.syncPatrol();
      // Шаг «5 рыцарей» завершается по реальному составу армии (см. js/ui/tutorial.js).
      if ((S.game.tutorial || 0) === 2 && ((S.game.army && S.game.army.knight) || 0) >= 5) {
        this.advanceTutorial(3, 'Теперь можно в бой!', 'i-swords');
      }
    },

    /* ================= патруль по составу армии ================= */
    // Все нанятые войска (по одной фигурке на юнита, не больше PATROL_MAX)
    // и купленные герои.
    patrolRoster() {
      const g = S.game;
      const roster = [];
      if (!g) return roster;
      // Герои занимают место в патруле в первую очередь (открытые, по порядку).
      const heroes = g.heroes || {};
      const state = Sky.State;
      const heroIds = (state && typeof state.heroIds === 'function')
        ? state.heroIds()
        : (S.heroIds ? S.heroIds() : ['strazh', 'ohotnica', 'iskrozhrets', 'klinok', 'grozoderzhets']);
      for (let i = 0; i < heroIds.length; i++) {
        const id = heroIds[i];
        if (roster.length >= PATROL_MAX) break;
        const hl = state && state.heroLevel ? state.heroLevel(id)
          : (S.heroLevel ? S.heroLevel(id) : ((heroes[id] && heroes[id].level) || 0));
        if (!hl || !Sky.Data.units[id]) continue;
        // Восстанавливающийся или улучшающийся герой не гуляет в патруле.
        if (state && typeof state.heroIsRecovering === 'function' && state.heroIsRecovering(id)) continue;
        if (state && typeof state.heroIsUpgrading === 'function' && state.heroIsUpgrading(id)) continue;
        roster.push({ id, level: Math.max(1, hl), hero: true });
      }
      const army = g.army || {};
      const ids = Object.keys(army).sort();
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        const count = Math.max(0, army[id] | 0);
        if (!count || !Sky.Data.units[id]) continue;
        const level = S.unitLevel ? S.unitLevel(id) : 1;
        const room = PATROL_MAX - roster.length;
        const n = Math.min(count, Math.max(0, room));
        for (let k = 0; k < n; k++) roster.push({ id, level, hero: false });
      }
      return roster;
    },

    // Лагерь/алтарь, вокруг которого гуляют войска.
    patrolAnchor(type) {
      let best = null;
      for (const b of (S.game && S.game.buildings) || []) {
        if (b.type !== type || b.level <= 0) continue;
        if (!best || b.level > best.level) best = b;
      }
      return best;
    },

    // Кольцо прямо на плацу: эллипс внутри площадки дирижабля,
    // вокруг мачты. Никакого выхода на траву и A* по базе.
    platformRoute(anchor) {
      if (!anchor) return [];
      const def = S.def(anchor.type);
      const [w, h] = (def && def.size) || [4, 4];
      const cx = anchor.x + w / 2, cy = anchor.y + h / 2;
      // 0.55 клетки от края футпринта — по краю серой площадки.
      const rx = Math.max(0.85, w / 2 - 0.55);
      const ry = Math.max(0.85, h / 2 - 0.55);
      const pts = [];
      const N = 36;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2 + 0.14;
        pts.push({
          x: Math.max(0.6, Math.min(C.GRID - 0.6, cx + Math.cos(a) * rx)),
          y: Math.max(0.6, Math.min(C.GRID - 0.6, cy + Math.sin(a) * ry))
        });
      }
      return this.densifyRoute(pts);
    },

    // Запасной маршрут — «променад» перед фасадом площадки.
    frontLane(anchor) {
      const def = S.def(anchor.type);
      const [w, h] = (def && def.size) || [4, 4];
      const y = Math.min(C.GRID - 0.8, anchor.y + h + 1.15);
      const x0 = Math.max(0.8, anchor.x - 1.4);
      const x1 = Math.min(C.GRID - 0.8, anchor.x + w + 1.4);
      const pts = [];
      for (let i = 0; i <= 6; i++) {
        const tx = x0 + (x1 - x0) * i / 6;
        if (this._pathBlocked(Math.floor(tx), Math.floor(y), null)) continue;
        pts.push({ x: tx, y });
      }
      return pts;
    },

    // Соединяем точки кольца честным путём в обход зданий (camp = null,
    // чтобы маршрут не проходил сквозь саму площадку).
    loopRoute(points) {
      if (!points || points.length < 2) return [];
      const out = [];
      const push = (p) => {
        const last = out[out.length - 1];
        if (last && Math.hypot(last.x - p.x, last.y - p.y) < 0.08) return;
        out.push({ x: p.x, y: p.y });
      };
      for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length];
        const seg = this.findPatrolPath(a.x, a.y, b.x, b.y, null);
        for (let j = 0; j < seg.length; j++) push(seg[j]);
      }
      if (out.length > 2) {
        const f = out[0], l = out[out.length - 1];
        if (Math.hypot(f.x - l.x, f.y - l.y) < 0.1) out.pop();
      }
      return this.densifyRoute(out);
    },

    // Ровные шаги ~0.4 клетки: иначе 24 юнита «слипаются» на редких
    // точках сглаженного A*-маршрута.
    densifyRoute(route) {
      if (!route || route.length < 2) return route || [];
      const out = [];
      for (let i = 0; i < route.length; i++) {
        const a = route[i], b = route[(i + 1) % route.length];
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        const steps = Math.max(1, Math.ceil(d / 0.4));
        for (let s = 0; s < steps; s++) {
          out.push({ x: a.x + (b.x - a.x) * s / steps, y: a.y + (b.y - a.y) * s / steps });
        }
      }
      return out;
    },

    // Пересобрать патруль строго по game.army + game.heroes.
    patrolAnchors(type) {
      const out = [];
      for (const b of S.game.buildings || []) {
        if (b.type === type && b.level > 0) out.push(b);
      }
      return out;
    },

    // Домашняя зона героя вокруг Зала героев: кольцо заметно шире
    // футпринта Зала (раньше герои ходили по прямоугольнику 3×3 и упирались
    // в сам Зал). Радиус ~5 клеток от центра Зала, но не ближе ~2.9 клетки,
    // чтобы маршрут всегда огибал Зал и соседние постройки.
    heroPatrolHome(anchor) {
      const def = anchor && S.def ? S.def(anchor.type) : null;
      const size = (def && def.size) || [3, 3];
      const w = Math.max(2, size[0] || 3), h = Math.max(2, size[1] || 3);
      const cx = anchor.x + w / 2, cy = anchor.y + h / 2;
      const minR = Math.max(2.7, Math.max(w, h) / 2 + 1.4);
      const maxR = Math.max(minR + 1.8, 5.2);
      return { cx: cx, cy: cy, minR: minR, maxR: maxR, x: anchor.x, y: anchor.y, w: w, h: h };
    },

    // Свободная точка (центр клетки) в кольце вокруг Зала. Случайные пробы
    // плюс детерминированный обход свободных клеток, если вокруг плотно.
    heroPatrolPoint(home, angleHint) {
      if (!home) return null;
      const N = C.GRID;
      const cx = home.cx, cy = home.cy;
      const baseA = (angleHint != null && isFinite(angleHint)) ? angleHint : Math.random() * Math.PI * 2;
      const tryCell = (gx, gy) => {
        if (gx < 1 || gy < 1 || gx >= N - 1 || gy >= N - 1) return null;
        if (this._pathBlocked(gx, gy, null)) return null;
        const px = gx + 0.5, py = gy + 0.5;
        const d = Math.hypot(px - cx, py - cy);
        if (d < home.minR || d > home.maxR) return null;
        return { x: px, y: py };
      };
      for (let k = 0; k < 28; k++) {
        const a = baseA + (k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.41);
        const r = home.minR + Math.random() * (home.maxR - home.minR);
        const gx = Math.floor(cx + Math.cos(a) * r);
        const gy = Math.floor(cy + Math.sin(a) * r);
        const p = tryCell(gx, gy);
        if (p) return p;
      }
      const cand = [];
      const x0 = Math.max(1, Math.floor(cx - home.maxR - 1));
      const x1 = Math.min(N - 2, Math.ceil(cx + home.maxR + 1));
      const y0 = Math.max(1, Math.floor(cy - home.maxR - 1));
      const y1 = Math.min(N - 2, Math.ceil(cy + home.maxR + 1));
      for (let gy = y0; gy <= y1; gy++) {
        for (let gx = x0; gx <= x1; gx++) {
          const p = tryCell(gx, gy);
          if (p) cand.push(p);
        }
      }
      if (!cand.length) return null;
      return cand[Math.floor(Math.random() * cand.length)];
    },

    _updateHeroPatrol(u, dt, speed) {
      if (!u.target) {
        let found = null;
        for (let tries = 0; tries < 8 && !found; tries++) {
          const p = u.home
            ? this.heroPatrolPoint(u.home)
            : this.patrolPoint(u.camp);
          if (!p) continue;
          if (Math.hypot(p.x - u.x, p.y - u.y) < 1.0) continue;
          const seg = this.findPatrolPath(u.x, u.y, p.x, p.y, null, u.home);
          if (!seg || !seg.length) continue;
          const last = seg[seg.length - 1];
          if (Math.hypot(last.x - p.x, last.y - p.y) > 0.65) continue;
          found = { p: p, seg: seg };
        }
        if (!found) { u.wait = 0.5 + Math.random() * 0.8; return; }
        u.target = found.p;
        u.path = found.seg;
        if (u.path.length && Math.hypot(u.path[0].x - u.x, u.path[0].y - u.y) < 0.35) {
          u.path.shift();
        }
        u.pathI = 0;
        u.stuckT = 0;
        u.lastX = u.x; u.lastY = u.y;
      }
      let tx = u.target.x, ty = u.target.y;
      if (u.path && u.path.length) {
        while (u.pathI < u.path.length &&
               Math.hypot(u.path[u.pathI].x - u.x, u.path[u.pathI].y - u.y) < 0.2) {
          u.pathI++;
        }
        if (u.pathI < u.path.length) {
          tx = u.path[u.pathI].x;
          ty = u.path[u.pathI].y;
        }
      }
      const dx = tx - u.x, dy = ty - u.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.08) {
        if (u.path && u.pathI < u.path.length - 1) { u.pathI++; return; }
        u.x = u.target.x; u.y = u.target.y;
        u.target = null; u.path = null; u.pathI = 0;
        u.wait = 0.9 + Math.random() * 3.2;
        return;
      }
      u.dir = Math.atan2(dy, dx);
      const step = Math.min(d, speed * dt);
      u.x += dx / d * step;
      u.y += dy / d * step;
      // Защита от застревания: если почти не сдвинулись — перевыбираем
      // маршрут/точку и при необходимости выталкиваем в свободную клетку.
      const moved = Math.hypot(u.x - u.lastX, u.y - u.lastY);
      if (dt > 0.001 && moved < speed * dt * 0.35) {
        u.stuckT = (u.stuckT || 0) + dt;
      } else {
        u.stuckT = 0;
        u.lastX = u.x; u.lastY = u.y;
      }
      if (u.stuckT > 1.15) {
        u.stuckT = 0;
        u.target = null;
        u.path = null;
        u.pathI = 0;
        if (this._pathBlocked(Math.floor(u.x), Math.floor(u.y), null)) {
          const op = this._openNear(u.x, u.y, null);
          u.x = op.x + 0.5; u.y = op.y + 0.5;
        }
        u.wait = 0.25 + Math.random() * 0.45;
      }
    },

    syncPatrol(force) {
      if (Sky.Scenes && Sky.Scenes.currentName && Sky.Scenes.currentName !== 'village') return;
      if (!S.game) return;
      const roster = this.patrolRoster();
      const camps = this.patrolAnchors('airship');
      const hasHero = roster.some((r) => r.hero);
      const altar = hasHero ? this.patrolAnchor('heroes_hall') : null;
      const heroHome = altar ? this.heroPatrolHome(altar) : null;
      const sig = roster.map((r) => r.id + ':' + r.level).join('|') +
        '|' + camps.map((c) => c.uid + ':' + c.x + ':' + c.y + ':' + c.level).join(',') +
        '|' + (altar ? altar.uid + ':' + altar.x + ':' + altar.y : '-');
      if (!force && sig === this._patrolSig) return;
      this._patrolSig = sig;
      const campBoxes = [];
      for (const camp of camps) campBoxes.push(this.campBox(camp));
      if (!roster.length || (!campBoxes.length && !heroHome)) { this.patrol = []; return; }

      // Сохраняем уже гуляющих юнитов: при найме новых бойцов/героев
      // существующие фигурки остаются на своих местах, а не телепортируются
      // в случайную точку (раньше патруль пересобирался целиком).
      const oldList = (this.patrol || []).slice();
      const usedOld = new Uint8Array(oldList.length);
      const takeOld = (r) => {
        for (let i = 0; i < oldList.length; i++) {
          if (usedOld[i]) continue;
          const e = oldList[i];
          if (!e || e.id !== r.id || !!e.hero !== !!r.hero) continue;
          usedOld[i] = 1;
          return e;
        }
        return null;
      };
      const sameBox = (a, b) => {
        if (!a || !b) return !a && !b;
        return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
      };
      const sameHome = (a, b) => {
        if (!a || !b) return !a && !b;
        return a.cx === b.cx && a.cy === b.cy && a.minR === b.minR && a.maxR === b.maxR;
      };

      const list = [];
      const spawn = (r, box, idx, home) => {
        const old = takeOld(r);
        if (old) {
          old.level = r.level || 1;
          const boxChanged = !sameBox(old.camp, box);
          const homeChanged = !sameHome(old.home, home);
          old.camp = box || old.camp;
          old.home = home || null;
          if (boxChanged || homeChanged) {
            old.target = null;
            old.path = null;
            old.pathI = 0;
            old.stuckT = 0;
            if (this._pathBlocked(Math.floor(old.x), Math.floor(old.y), null)) {
              const pt = home
                ? (this.heroPatrolPoint(home, idx * 1.7) || null)
                : this.patrolPoint(box || old.camp);
              if (pt && isFinite(pt.x) && isFinite(pt.y)) {
                old.x = pt.x; old.y = pt.y;
                old.dir = Math.random() * Math.PI * 2;
                old.lastX = old.x; old.lastY = old.y;
              }
            }
          }
          list.push(old);
          return;
        }
        const pt = home
          ? (this.heroPatrolPoint(home, idx * 1.7) || {
              x: Math.max(0.6, Math.min(C.GRID - 0.6, home.cx + home.minR)),
              y: Math.max(0.6, Math.min(C.GRID - 0.6, home.cy))
            })
          : this.patrolPoint(box);
        const entry = {
          id: r.id,
          level: r.level || 1,
          hero: !!r.hero,
          x: pt.x,
          y: pt.y,
          dir: Math.random() * Math.PI * 2,
          target: null,
          camp: box,
          home: home || null,
          path: null,
          pathI: 0,
          stuckT: 0,
          lastX: pt.x,
          lastY: pt.y,
          wait: 0.2 + Math.random() * 1.2,
          patrolT: 0,
          seed: idx * 1.71 + Math.random() * 2
        };
        list.push(entry);
        if (Sky.Assets && Sky.Assets.unitFrame) {
          Sky.Assets.unitFrame(r.id, r.level || 1, 'walk', 0, 0);
          Sky.Assets.unitFrame(r.id, r.level || 1, 'idle', 0, 0);
        }
      };

      // Войска делим по всем плацам по кругу — все площадки заполняются
      // одновременно, а не только первая.
      const army = roster.filter((r) => !r.hero);
      if (campBoxes.length) {
        for (let i = 0; i < army.length; i++) spawn(army[i], campBoxes[i % campBoxes.length], i, null);
      }
      const heroes = roster.filter((r) => r.hero);
      const heroBox = altar ? this.campBox(altar) : (campBoxes[0] || null);
      for (let i = 0; i < heroes.length; i++) spawn(heroes[i], heroBox, i, heroHome);
      this.patrol = list;
    },

    // Прямоугольник плаца в мировых координатах.
    campBox(anchor) {
      const def = S.def(anchor.type);
      const [w, h] = (def && def.size) || [4, 4];
      return { x: anchor.x, y: anchor.y, w, h };
    },

    // Случайная точка на плацу, без мачты по центру.
    patrolPoint(box) {
      const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
      for (let k = 0; k < 14; k++) {
        const x = box.x + 0.55 + Math.random() * (box.w - 1.1);
        const y = box.y + 0.55 + Math.random() * (box.h - 1.1);
        if (Math.hypot(x - cx, y - cy) < 0.85) continue;
        return { x, y };
      }
      return { x: cx + 0.9, y: cy + 0.9 };
    },

    nearestBuilding(from, type) {
      let best = null, bd = Infinity;
      const fx = from ? from.x : 22, fy = from ? from.y : 22;
      for (const b of S.game.buildings) {
        if (b.type !== type || b.level <= 0) continue;
        const def = S.def(b.type);
        const s = (def && def.size) || [1, 1];
        const d = Math.hypot(b.x + s[0] / 2 - fx, b.y + s[1] / 2 - fy);
        if (d < bd) { bd = d; best = b; }
      }
      return best;
    },

    updatePatrol(dt) {
      if (!this.patrol || !this.patrol.length) return;
      const speed = 0.5; // ленивая прогулка по плацу; в бою скорость своя
      for (const u of this.patrol) {
        u.seed += dt * 0.4;
        if (u.wait > 0) { u.wait -= dt; continue; }
        if (u.hero) { this._updateHeroPatrol(u, dt, speed); continue; }
        // Свободная прогулка: каждый сам выбирает точку на плацу.
        if (!u.target) {
          u.target = this.patrolPoint(u.camp);
          u.dir = Math.atan2(u.target.y - u.y, u.target.x - u.x);
        }
        const dx = u.target.x - u.x, dy = u.target.y - u.y;
        const d = Math.hypot(dx, dy);
        if (d < 0.06) {
          u.x = u.target.x; u.y = u.target.y;
          u.target = null;
          u.wait = 0.9 + Math.random() * 3.2;
          continue;
        }
        u.dir = Math.atan2(dy, dx);
        const step = Math.min(d, speed * dt);
        u.x += dx / d * step;
        u.y += dy / d * step;
      }
    },

    drawPatrolUnit(ctx, u, now) {
      const p = Iso.project(u.x, u.y);
      const moving = u.wait <= 0 && !!u.target;
      const anim = moving ? 'walk' : 'idle';
      const dirDeg = (u.dir * 180 / Math.PI + 360) % 360;
      const A = Sky.Assets;
      const meta = A && A.unitAnimMeta ? A.unitAnimMeta(u.id, u.level || 1, anim) : null;
      const fps = (meta && meta.fps) || (moving ? 10 : 4);
      const count = (meta && meta.count) || (moving ? 6 : 2);
      const frame = Math.floor(now / 1000 * fps + u.seed) % count;
      const rec = A && A.unitFrame
        ? A.unitFrame(u.id, u.level || 1, anim,
            A.unitDirIndex(u.id, dirDeg), frame)
        : null;
      const bob = (qAllows('motion') && !qReduced()) ? Math.sin(now * 0.004 + u.seed) * 1.2 : 0;
      const heroScale = u.hero ? 1.5 : 1;
      if (rec) {
        const sh = rec.w * 0.15 * heroScale;
        ctx.save();
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, sh, sh * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.save();
        ctx.translate(p.x, p.y + bob);
        if (heroScale !== 1) ctx.scale(heroScale, heroScale);
        ctx.drawImage(rec.img, -rec.ax, -rec.ay, rec.w, rec.h);
        ctx.restore();
        return;
      }
      if (Sky.Art && typeof Sky.Art.drawUnit === 'function') {
        ctx.save();
        ctx.translate(p.x, p.y + bob);
        Sky.Art.drawUnit(ctx, {
          type: u.id, time: now, anim, flip: Math.cos(u.dir) < 0,
          scale: 0.78 * heroScale, team: 'none'
        });
        ctx.restore();
      }
    },

    draw(ctx, now) {
      // небо и солнце — статичный фон, кэшируем (раньше градиенты
      // создавались и пересоздавались на каждом кадре)
      const skyW = Iso.W, skyH = Iso.H;
      const skyKey = skyW + 'x' + skyH;
      if (!this._sky || this._skyKey !== skyKey) {
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(skyW));
        cv.height = Math.max(1, Math.round(skyH));
        const sc = cv.getContext('2d');
        const g = sc.createLinearGradient(0, 0, 0, skyH);
        g.addColorStop(0, '#3d86cd');
        g.addColorStop(0.45, '#79bceb');
        g.addColorStop(1, '#cfeaff');
        sc.fillStyle = g;
        sc.fillRect(0, 0, skyW, skyH);

        const sunX = skyW * 0.82, sunY = skyH * 0.12;
        const sun = sc.createRadialGradient(sunX, sunY, 10, sunX, sunY, 190);
        sun.addColorStop(0, 'rgba(255,248,198,.95)');
        sun.addColorStop(0.25, 'rgba(255,240,170,.55)');
        sun.addColorStop(1, 'rgba(255,240,170,0)');
        sc.fillStyle = sun;
        sc.beginPath();
        sc.arc(sunX, sunY, 190, 0, Math.PI * 2);
        sc.fill();
        this._sky = cv;
        this._skyKey = skyKey;
      }
      ctx.drawImage(this._sky, 0, 0, skyW, skyH);

      this.drawClouds(ctx, now);
      this.drawBirds(ctx, now);

      Iso.begin(ctx);

      if (!this.ground) { Iso.end(ctx); return; }
      const gr = this.groundRect;
      ctx.drawImage(this.ground, gr.x, gr.y, gr.w, gr.h);

      // травяной след под 3D-зданиями (под спрайтами, над землёй)
      if (Sky.Art && Sky.Art.drawGrassTrail && Sky.Assets && Sky.Assets.has) {
        for (const b of S.game.buildings) {
          if (!Sky.Assets.has(b.type)) continue;
          const def = S.def(b.type);
          if (!def) continue;
          if (!this.onScreen(b, def)) continue;
          const [w, h] = def.size;
          const p = Iso.project(b.x + w / 2, b.y + h / 2);
          ctx.save();
          ctx.translate(p.x, p.y);
          Sky.Art.drawGrassTrail(ctx, w, h, {
            wall: b.type === 'wall',
            seed: b.x * 37 + b.y * 61 + b.type.length * 7
          });
          ctx.restore();
        }
      }

      // подсветка клеток при размещении
      // (рисуется поверх зданий, чтобы её было видно)

      // здания + препятствия + декор, сортировка по глубине
      this.ensureSpriteCache();
      this._fillCache = null;
      this._nyTreeRect = null;
      const list = [];
      for (const b of S.game.buildings) {
        const def = S.def(b.type);
        if (!def) continue;
        if (!this.onScreen(b, def)) continue;
        // Глубина по основанию футпринта — это точка, к которой привязан
        // спрайт (центр основания). Раньше airship вручную сдвигали на
        // -0.5 назад, из-за чего дирижабль прятался за Цитаделью, хотя
        // площадка стоит перед ней. Сортировка по переднему углу ломает
        // юнитов, стоящих перед широкими зданиями, поэтому используем якорь.
        const depth = b.x + def.size[0] / 2 + b.y + def.size[1] / 2;
        // Плац и дирижабль рисуем раздельно: площадка под юнитами,
        // корпус дирижабля — над ними. Иначе юниты уходят под плац.
        if (b.type === 'airship') {
          list.push({ b, def, depth: b.x + b.y - 0.8, campLayer: 'base' });
          list.push({ b, def, depth: b.x + def.size[0] + b.y + def.size[1] + 0.7, campLayer: 'ship' });
        } else {
          list.push({ b, def, depth });
        }
      }
      for (const o of S.game.obstacles || []) {
        if (o.kind === 'stump') continue; // пни в деревне не показываем
        if (!this.obstacleOnScreen(o)) continue;
        list.push({ o, depth: o.x + 0.5 + o.y + 0.5 });
      }
      for (const u of this.patrol || []) {
        list.push({ u, depth: u.x + u.y });
      }
      if (Sky.Art && Sky.Art.drawDecor) {
        for (const d of this.decor || []) {
          if (!this.decorVisible(d)) continue;
          list.push({ d, depth: d.x + d.y + 0.62 });
        }
      }
      let nySpot = null;
      if (Sky.HolidayFX && typeof Sky.HolidayFX.decorAllowed === 'function' &&
          Sky.HolidayFX.decorAllowed()) {
        nySpot = this.nyTreeSpot();
        if (nySpot && !this.treeMoving) list.push({ ny: nySpot, depth: nySpot.x + nySpot.y + 0.55 });
      }
      if (Sky.NyVillage && typeof Sky.NyVillage.driftsForVillage === 'function') {
        try {
          const drs = Sky.NyVillage.driftsForVillage();
          for (let i = 0; i < drs.length; i++) {
            const dr = drs[i];
            if (!dr || dr.cleared) continue;
            list.push({ dr: dr, depth: dr.x + 0.5 + dr.y + 0.5 + 0.02 });
          }
        } catch (e) { /* ignore */ }
      }
      let ghostItem = null;
      if (this.placing) {
        const def = S.def(this.placing.type);
        ghostItem = { type: this.placing.type, level: 1, def, x: this.placing.x, y: this.placing.y };
      }
      if (this.moving) {
        const b = S.byUid(this.moving.uid);
        if (b) {
          const def = S.def(b.type);
          ghostItem = { type: b.type, level: b.level, def, x: this.moving.x, y: this.moving.y };
        }
      }
      list.sort((a, z) => a.depth - z.depth);

      for (const it of list) {
        if (it.o) this.drawObstacle(ctx, it.o, now);
        else if (it.dr) {
          if (Sky.NyVillage && typeof Sky.NyVillage.drawDrift === 'function') {
            Sky.NyVillage.drawDrift(ctx, it.dr, now);
          }
        }
        else if (it.campLayer) this.drawCampLayer(ctx, it.b, it.def, it.campLayer);
        else if (it.b) this.drawBuilding(ctx, it.b, it.def);
        else if (it.ny) {
          const p = Iso.project(it.ny.x, it.ny.y);
          if (Sky.HolidayFX && typeof Sky.HolidayFX.drawTree === 'function') {
            Sky.HolidayFX.drawTree(ctx, p.x, p.y, now);
          }
          // Экранный прямоугольник ёлки для тапа (переставить ёлку).
          try {
            const sp = Iso.worldToScreen(it.ny.x, it.ny.y);
            const z = (Iso.cam && Iso.cam.zoom) || 1;
            this._nyTreeRect = {
              x: sp.x - 54 * z, y: sp.y - 160 * z,
              w: 108 * z, h: 174 * z
            };
          } catch (e) { this._nyTreeRect = null; }
        } else if (it.d) {
          const d = it.d;
          const p = Iso.project(d.x, d.y);
          const spr = this.decorSprite(d);
          const amp = d.kind === 'flowers' ? 0.035 : d.kind === 'grass' ? 0.03 : d.kind === 'tree' ? 0.022 : 0.016;
          const swayOn = qAllows('motion') && !qReduced();
          const sway = swayOn
            ? (Math.sin(now * 0.0013 + d.phase) * amp + Math.sin(now * 0.0027 + d.phase * 1.9) * amp * 0.4)
            : 0;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(sway);
          ctx.drawImage(spr.canvas, spr.x, spr.y, spr.w, spr.h);
          if (Sky.HolidayFX && typeof Sky.HolidayFX.snowCapTree === 'function') {
            Sky.HolidayFX.snowCapTree(ctx, d.kind, d.variant, d.s);
          }
          ctx.restore();
        } else if (it.u) {
          this.drawPatrolUnit(ctx, it.u, now);
        }
      }

      if (this.treeMoving && Sky.HolidayFX && typeof Sky.HolidayFX.drawTree === 'function') {
        const tm = this.treeMoving;
        const tx = Math.max(0, Math.min(C.GRID - 1, Math.floor(tm.x)));
        const ty = Math.max(0, Math.min(C.GRID - 1, Math.floor(tm.y)));
        Iso.tile(ctx, tx, ty, tm.valid ? 'rgba(120,255,140,0.35)' : 'rgba(255,90,70,0.4)', 0.04);
        const p = Iso.project(tx + 0.5, ty + 0.5);
        ctx.save();
        ctx.globalAlpha = 0.72;
        Sky.HolidayFX.drawTree(ctx, p.x, p.y, now);
        ctx.restore();
      }

      if (nySpot && Sky.HolidayFX && typeof Sky.HolidayFX.drawGarland === 'function') {
        const cp = Iso.project(nySpot.cx, nySpot.cy);
        const corners = Iso.corners(nySpot.w, nySpot.h);
        ctx.save();
        ctx.translate(cp.x, cp.y);
        Sky.HolidayFX.drawGarland(ctx, corners, now);
        ctx.restore();
      }

      this.drawButterflies(ctx, now);

      if (ghostItem) {
        if (this.placing || this.moving) this.drawPlacementOverlay(ctx);
        const p = Iso.project(ghostItem.x + ghostItem.def.size[0] / 2, ghostItem.y + ghostItem.def.size[1] / 2);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.globalAlpha = 0.75;
        this.drawBuildingArt(ctx, ghostItem.type, ghostItem.level || 1, ghostItem.def, null,
          ghostItem.type === 'sky_shield' || ghostItem.type === 'ballista' || ghostItem.type === 'sun_lighthouse' ? 135 : 0,
          ghostItem.type === 'wall' ? 'single' : null,
          ghostItem.type === 'wall' ? 0 : null);
        ctx.restore();
      }

      this.drawSmoke(ctx);

      if (Sky.Art && Sky.Art.FX && qAllows('particles')) Sky.Art.FX.draw(ctx);

      Iso.end(ctx);

      // единый тёплый свет, контактная виньетка и дымка у краёв
      this.drawAtmosphere(ctx, now);
      if (Sky.HolidayFX && typeof Sky.HolidayFX.drawSnow === 'function') {
        try { Sky.HolidayFX.drawSnow(ctx, 'village', now, Iso.W, Iso.H); } catch (e) { /* ignore */ }
      }

      this.drawArmyPlaques(ctx);

      // экранные бейджи, collect-иконки добытчиков и шкалы ресурсов
      this.drawResourceBars(ctx);
      this.drawBadges(ctx, now);
      this.drawCollectIcons(ctx, now);
      this.drawObstacleTimers(ctx);
      this.drawCollectAll(ctx);
      if (Sky.HolidayFX && typeof Sky.HolidayFX.drawFx === 'function') {
        try { Sky.HolidayFX.drawFx(ctx, 'village', now, Iso.W, Iso.H); } catch (e) { /* ignore */ }
      }
    },

    drawArmyPlaques(ctx) {
      this._plaqueRects = [];
      if (!S.game) return;
      const used = S.armyUsed();
      const cap = Math.max(0, S.armyCap());
      const training = S.trainingUsed ? S.trainingUsed() : 0;
      const free = Math.max(0, cap - used - training);
      const ins = this.viewInsets();
      const left = ins.left + 4, right = Iso.W - ins.right - 4;
      const top = ins.top + 2, bottom = Iso.H - ins.bottom - 2;

      // «Полный» — над каждым дирижаблем, по центру его спрайта.
      if (cap > 0 && Math.min(used + training, cap) >= cap) {
        for (const camp of this.patrolAnchors('airship')) {
          const cdef = S.def(camp.type);
          if (!cdef) continue;
          this.drawSpritePlaque(ctx, {
            type: 'airship', level: camp.level || 1, angle: 0, def: cdef,
            bx: camp.x, by: camp.y, label: 'Полный',
            fill: 'rgba(54,38,30,.9)', border: 'rgba(255,178,110,.8)', color: '#ffe2b8',
            left, right, top, bottom
          });
        }
      }

      const canPlaque = !this.uiBusy() && !this.placing && !this.moving;

      // «Нанять» над Тренировочным двором и Логовом — только когда в армии
      // есть свободное место.
      if (canPlaque && free > 0) {
        ['training_yard', 'lair'].forEach((type) => {
          const b = this.bestBuilding(type);
          const bdef = b ? S.def(b.type) : null;
          if (!b || !bdef) return;
          this.drawSpritePlaque(ctx, {
            type: b.type, level: b.level || 1, angle: 0, def: bdef,
            bx: b.x, by: b.y, label: 'Нанять',
            fill: 'rgba(20,34,52,.88)', border: 'rgba(122,226,255,.7)', color: '#f4f8ff',
            left, right, top, bottom
          });
        });
      }

      // «Исследовать» над Мастерской, если она не занята.
      if (canPlaque) {
        const lab = this.bestBuilding('troop_workshop');
        const ldef = lab ? S.def(lab.type) : null;
        const job = S.game.research && S.game.research.job;
        if (lab && ldef && !job) {
          this.drawSpritePlaque(ctx, {
            type: lab.type, level: lab.level || 1, angle: 0, def: ldef,
            bx: lab.x, by: lab.y, label: 'Исследовать',
            fill: 'rgba(30,40,66,.9)', border: 'rgba(255,207,87,.78)', color: '#ffe9a8',
            left, right, top, bottom
          });
        }
      }

      // «Варить» над Котлами, если есть свободное место и очередь не полна.
      if (canPlaque) {
        ['spell_cauldron', 'dark_cauldron'].forEach((type) => {
          if (!this.spellFactoryHasRoom(type)) return;
          const b = this.bestBuilding(type);
          const bdef = b ? S.def(b.type) : null;
          if (!b || !bdef) return;
          this.drawSpritePlaque(ctx, {
            type: b.type, level: b.level || 1, angle: 0, def: bdef,
            bx: b.x, by: b.y, label: 'Варить',
            fill: 'rgba(42,28,66,.9)', border: 'rgba(188,154,255,.8)', color: '#eadfff',
            left, right, top, bottom
          });
        });
      }
    },

    // Лучшее построенное здание типа (или выбранное игроком).
    bestBuilding(type) {
      if (!S.game) return null;
      const sel = this.selected != null && S.byUid ? S.byUid(this.selected) : null;
      if (sel && sel.type === type && sel.level > 0) return sel;
      let best = null;
      for (const b of S.game.buildings || []) {
        if (b.type !== type || b.level <= 0) continue;
        if (!best || b.level > best.level) best = b;
      }
      return best;
    },

    // Казарма для метки «Нанять»: выбранная игроком, иначе лучшая по уровню.
    hireBarracks() {
      return this.bestBuilding('training_yard');
    },

    // Есть ли у Котла свободное место под заклинания и очередь.
    spellFactoryHasRoom(type) {
      if (!S.game) return false;
      const dark = type === 'dark_cauldron';
      const lvl = dark ? S.darkSpellFactoryLevel() : S.spellFactoryLevel();
      if (!(lvl > 0)) return false;
      if (((S.game.spellQueue || []).length) >= 2) return false;
      const cap = dark ? S.darkSpellCap() : S.spellCap();
      const cur = dark ? 'dark' : 'elixir';
      const used = S.spellUsedTotal ? S.spellUsedTotal(cur) : 0;
      return cap > used;
    },

    // Метка над верхушкой спрайта здания. Спрайт берём из записи Assets
    // (ax/ay/w/h), поэтому при панораме и зуме метка едет вместе со зданием.
    drawSpritePlaque(ctx, o) {
      const zoom = Iso.cam.zoom || 1;
      const p = Iso.worldToScreen(o.bx + o.def.size[0] / 2, o.by + o.def.size[1] / 2);
      if (p.x < -120 || p.x > Iso.W + 120 || p.y < -120 || p.y > Iso.H + 120) return;
      const rec = this.spriteRec(o.type, o.level, o.angle || 0);
      // без записи спрайта (например, ещё грузится) метку не рисуем
      if (!rec) return;

      // Верхушка видимой части спрайта: contentTop отсекает прозрачные
      // поля кадра, поэтому плашка висит над крышей, а не над пустотой.
      const spriteTop = p.y - (rec.ay - (rec.contentTop || 0)) * zoom;
      const cx = p.x + (rec.w * 0.5 - rec.ax) * zoom;
      // Плашка всегда одного размера и висит на фиксированном отступе от
      // верхушки здания — не «дышит» при зуме и не отлипает при панораме.
      const fs = 12;
      const gap = 2;
      ctx.save();
      ctx.font = '700 ' + fs + "px -apple-system, 'Segoe UI', sans-serif";
      const tw = ctx.measureText(o.label).width;
      const w = Math.ceil(tw + 16);
      const h = Math.ceil(fs + 9);
      const x = cx - w / 2;
      const y = spriteTop - gap - h;

      const rr = h / 2;
      ctx.shadowColor = 'rgba(0,0,0,.35)';
      ctx.shadowBlur = 5;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = o.fill;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, w, h, rr);
      else ctx.rect(x, y, w, h);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.strokeStyle = o.border;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = o.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(o.label, x + w / 2, y + h / 2 + 0.5);
      ctx.restore();
      this._plaqueRects.push({
        x, y, w, h, label: o.label,
        type: o.type, level: o.level, bx: o.bx, by: o.by,
        kind: o.label === 'Нанять' ? 'train' : 'army'
      });
    },

    // Запись спрайта здания из Assets: тот же кадр, что рисуется в мире.
    spriteRec(type, level, angle) {
      const A = Sky.Assets;
      if (!A) return null;
      const lvl = level || 1;
      let rec = null;
      if (A.hasSpin && A.hasSpin(type) && A.getSpin) {
        const fr = Math.floor(performance.now() / 1000 * 9);
        rec = A.getSpin(type, lvl, null, fr, angle || 0);
      }
      if (!rec && A.get) rec = A.get(type, lvl, angle || 0);
      return rec || null;
    },

    // Прямоугольники «Заданий»/«Бурь» — метки не должны их перекрывать.
    uiSideRects() {
      const out = [];
      for (const sel of ['.sky-quests', '.sky-defense-fab']) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        out.push({ x: r.left - 4, y: r.top - 4, w: r.width + 8, h: r.height + 8 });
      }
      return out;
    },

    drawAtmosphere(ctx, now) {
      const W = Iso.W, H = Iso.H;
      const key = W + 'x' + H;
      if (!this._atmo || this._atmoKey !== key) {
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(W));
        cv.height = Math.max(1, Math.round(H));
        const a = cv.getContext('2d');
        // Тёплый свет с верхнего левого края — общее направление для всего арта.
        const warm = a.createRadialGradient(W * 0.2, H * 0.06, 20, W * 0.2, H * 0.06, Math.max(W, H) * 0.9);
        warm.addColorStop(0, 'rgba(255,236,176,0.13)');
        warm.addColorStop(0.45, 'rgba(255,228,160,0.045)');
        warm.addColorStop(1, 'rgba(255,228,160,0)');
        a.fillStyle = warm;
        a.fillRect(0, 0, W, H);

        // Прохладная тень в правом нижнем углу — объём.
        const cool = a.createLinearGradient(W, H, W * 0.35, H * 0.25);
        cool.addColorStop(0, 'rgba(36,74,112,0.10)');
        cool.addColorStop(0.6, 'rgba(36,74,112,0.025)');
        cool.addColorStop(1, 'rgba(36,74,112,0)');
        a.fillStyle = cool;
        a.fillRect(0, 0, W, H);

        // Дымка у нижней кромки — остров парит в облаках.
        const haze = a.createLinearGradient(0, H * 0.72, 0, H);
        haze.addColorStop(0, 'rgba(226,244,255,0)');
        haze.addColorStop(1, 'rgba(226,244,255,0.10)');
        a.fillStyle = haze;
        a.fillRect(0, H * 0.72, W, H * 0.28);

        // Мягкая виньетка по краям, интерфейс остаётся читаемым.
        const vig = a.createRadialGradient(W / 2, H * 0.46, Math.min(W, H) * 0.36,
          W / 2, H * 0.46, Math.max(W, H) * 0.78);
        vig.addColorStop(0, 'rgba(16,34,22,0)');
        vig.addColorStop(0.7, 'rgba(16,34,22,0.035)');
        vig.addColorStop(1, 'rgba(12,28,18,0.17)');
        a.fillStyle = vig;
        a.fillRect(0, 0, W, H);
        this._atmo = cv;
        this._atmoKey = key;
      }
      ctx.drawImage(this._atmo, 0, 0, W, H);
    },

    drawBirds(ctx, now) {
      if (!Sky.Art || !Sky.Art.drawBird) return;
      if (!qAllows('decor')) return;
      if (!this._birds) {
        let seed = 505;
        const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
        this._birds = [];
        for (let i = 0; i < 3; i++) {
          this._birds.push({
            y: 0.08 + rnd() * 0.28,
            amp: 8 + rnd() * 16,
            sp: 0.018 + rnd() * 0.02,
            off: rnd(),
            s: 0.65 + rnd() * 0.5,
            flap: rnd() * 6
          });
        }
      }
      const t = now * 0.001;
      const span = Iso.W + 280;
      for (const b of this._birds) {
        let f = (b.off + t * b.sp) % 1;
        if (f < 0) f += 1;
        const x = f * span - 140;
        const y = b.y * Iso.H + Math.sin(t * 1.3 + b.flap) * b.amp;
        Sky.Art.drawBird(ctx, x, y, b.s, t * 7 + b.flap);
      }
    },

    drawButterflies(ctx, now) {
      if (!Sky.Art || !Sky.Art.drawButterfly) return;
      if (!qAllows('decor')) return;
      if (!this._flies) {
        this._flies = (this.decor || [])
          .filter(d => d.kind === 'flowers')
          .slice(0, 3)
          .map((d, i) => ({ x: d.x, y: d.y, seed: 1.3 + i * 2.7, col: ['#ffd257', '#ff9ec7', '#9fd8ff'][i % 3] }));
      }
      if (!this._flies.length) return;
      const t = now * 0.001;
      for (const f of this._flies) {
        const p = Iso.project(f.x, f.y);
        const x = p.x + Math.sin(t * 1.1 + f.seed) * 18;
        const y = p.y - 24 + Math.cos(t * 1.6 + f.seed * 2) * 9;
        Sky.Art.drawButterfly(ctx, x, y, 0.9, now, f.seed, f.col);
      }
    },

    drawBuildingArt(ctx, type, level, def, fill, angle, shape, mask, spinFrame) {
      if (def && def.category === 'trap' && Sky.Art && typeof Sky.Art.drawTrap === 'function') {
        Sky.Art.drawTrap(ctx, type, level, { time: performance.now() });
        return;
      }
      if (Sky.Art && Sky.Art.drawBuilding) {
        const o = {
          type, level, w: def.size[0], h: def.size[1],
          time: performance.now()
        };
        if (fill != null) o.fill = fill;
        if (angle != null) o.angle = angle;
        if (shape != null) o.shape = shape;
        if (mask != null) o.mask = mask;
        if (spinFrame != null) o.spinFrame = spinFrame;
        Sky.Art.drawBuilding(ctx, o);
      } else {
        // запасная отрисовка
        const [w, h] = def.size;
        Iso.groundShadow(ctx, w, h, 0.22);
        const pal = {
          top: def.color || '#c9a06a',
          left: shade(def.color || '#c9a06a', -0.25),
          right: shade(def.color || '#c9a06a', -0.45),
          stroke: 'rgba(0,0,0,.35)'
        };
        Iso.box(ctx, w * 0.86, h * 0.86, 22 + Math.min(w, h) * 12, pal);
      }
    },

    // Дирижабль и плац — один 3D-кадр. Режем его на две части:
    // нижняя (площадка) уходит под юнитов, верхняя (корпус) — над ними.
    drawCampLayer(ctx, b, def, layer) {
      const [w, h] = def.size;
      const p = Iso.project(b.x + w / 2, b.y + h / 2);
      const lvl = b.level || 1;
      const A = Sky.Assets;
      let rec = null;
      if (A) {
        const spin = A.hasSpin && A.hasSpin('airship');
        const fr = spin ? Math.floor(performance.now() / 1000 * 9) : null;
        rec = spin && A.getSpin ? A.getSpin('airship', lvl, null, fr, 0)
          : (A.get ? A.get('airship', lvl, 0) : null);
      }
      if (!rec || !rec.img) {
        // Нет спрайта — рисуем один раз процедурный/полный арт.
        if (layer === 'base') {
          ctx.save();
          ctx.translate(p.x, p.y);
          this.drawBuildingArt(ctx, 'airship', lvl, def, null, 0, null, null, null);
          ctx.restore();
        }
        return;
      }
      const img = rec.img;
      const nw = img.naturalWidth || img.width;
      const nh = img.naturalHeight || img.height;
      if (!nw || !nh) return;
      const split = Math.round(nh * 0.47);
      ctx.save();
      ctx.translate(p.x, p.y);
      if (layer === 'base') {
        const sh = Math.max(1, nh - split);
        ctx.drawImage(img, 0, split, nw, sh,
          -rec.ax, -rec.ay + rec.h * (split / nh), rec.w, rec.h * (sh / nh));
      } else {
        const sh = Math.max(1, split);
        ctx.drawImage(img, 0, 0, nw, sh,
          -rec.ax, -rec.ay, rec.w, rec.h * (sh / nh));
      }
      ctx.restore();
    },

    drawBuilding(ctx, b, def) {
      const [w, h] = def.size;
      const p = Iso.project(b.x + w / 2, b.y + h / 2);
      // Ловушки рисуем своим процедурным артом: владелец видит их всегда.
      if (def.category === 'trap' && Sky.Art && typeof Sky.Art.drawTrap === 'function') {
        ctx.save();
        ctx.translate(p.x, p.y);
        Sky.Art.drawTrap(ctx, b.type, b.level || 1, {
          time: performance.now(),
          selected: this.selected === b.uid
        });
        ctx.restore();
        return;
      }
      ctx.save();
      ctx.translate(p.x, p.y);

      if (this.selected === b.uid) {
        const pulse = 0.5 + 0.5 * Math.sin(this._t * 4);
        ctx.save();
        ctx.globalAlpha = 0.45 + 0.25 * pulse;
        ctx.fillStyle = '#ffe28a';
        Iso.diamond(ctx, w + 0.15, h + 0.15);
        ctx.fill();
        ctx.restore();
      }

      const building = S.isUnderConstruction(b);
      if (building) ctx.globalAlpha = 0.6;
      const finfo = this.resourceFill(b);
      const mask = b.type === 'wall' ? wallMaskAt(b.x, b.y) : null;
      const shape = mask != null ? wallShapeFromMask(mask) : null;
      const angle = (b.type === 'sky_shield' || b.type === 'ballista' || b.type === 'sun_lighthouse') ? 135 : 0;
      const spin = !!(Sky.Assets && Sky.Assets.hasSpin && Sky.Assets.hasSpin(b.type));
      const spinFrame = spin ? Math.floor(performance.now() / 1000 * 9) : null;
      const sprite = spin ? null : (b.type === 'wall'
        ? this.wallSprite(b.level || 1, shape, mask)
        : this.buildingSprite(b.type, b.level || 1, def, angle));
      if (sprite) {
        ctx.drawImage(sprite.canvas, sprite.x, sprite.y, sprite.w, sprite.h);
      } else {
        this.drawBuildingArt(ctx, b.type, b.level || 1, def, finfo ? finfo.fill : null, angle, shape, mask, spinFrame);
      }
      ctx.globalAlpha = 1;

      if (building || S.isUpgrading(b)) {
        this.drawScaffold(ctx, b, def);
      }

      ctx.restore();
    },

    drawScaffold(ctx, b, def) {
      if (!Sky.Art || typeof Sky.Art.drawScaffold !== 'function') return;
      const progress = (b.upEnd && b.upTime) ? S.progress(b) : 0.5;
      Sky.Art.drawScaffold(ctx, {
        w: def.size[0],
        h: def.size[1],
        progress: progress,
        time: performance.now()
      });
    },

    // Пни в деревне не нужны: убираем их из состояния, чтобы они не
    // перекрывали клетки и не всплывали в таймерах уборки. Остальные
    // виды препятствий (куст/камень/грибы/цветы) не трогаем.
    stripStumps() {
      const arr = S.game && S.game.obstacles;
      if (!arr || !arr.length) return;
      let removed = 0;
      for (let i = arr.length - 1; i >= 0; i--) {
        const o = arr[i];
        if (o && o.kind === 'stump' && !o.end) { arr.splice(i, 1); removed++; }
      }
      if (removed) {
        this._propsKey = '';
        if (S.scheduleSave) S.scheduleSave();
      }
    },

    obstacleOnScreen(o) {
      if (o.kind === 'stump') return false;
      const scr = Iso.worldToScreen(o.x + 0.5, o.y + 0.5);
      return scr.x >= -80 && scr.x <= Iso.W + 80 && scr.y >= -80 && scr.y <= Iso.H + 80;
    },

    drawObstacle(ctx, o, now) {
      const removing = !!(o.end && o.end > S.now());
      const p = Iso.project(o.x + 0.5, o.y + 0.5);
      ctx.save();
      ctx.translate(p.x, p.y);
      if (removing) {
        ctx.globalAlpha = 0.75;
        ctx.rotate(Math.sin((now || 0) * 0.009 + (o.uid || 0)) * 0.02);
        if (!this._obstacleWatch) this._obstacleWatch = Object.create(null);
        this._obstacleWatch[o.uid] = { uid: o.uid, kind: o.kind, x: o.x, y: o.y, end: o.end };
      }
      if (Sky.Art && typeof Sky.Art.drawObstacle === 'function') {
        Sky.Art.drawObstacle(ctx, o.kind, now);
      } else {
        this.drawFallbackObstacle(ctx, o.kind);
      }
      ctx.restore();
    },

    drawFallbackObstacle(ctx, kind) {
      ctx.lineJoin = 'round';
      ctx.fillStyle = 'rgba(25,40,22,0.2)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 17, 6.5, 0, 0, Math.PI * 2);
      ctx.fill();
      if (kind === 'rock') {
        ctx.fillStyle = '#9aa0a8';
        ctx.strokeStyle = '#2b2338';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-16, 0); ctx.lineTo(-13, -16); ctx.lineTo(2, -21);
        ctx.lineTo(15, -10); ctx.lineTo(14, 1); ctx.closePath();
        ctx.fill(); ctx.stroke();
      } else {
        ctx.fillStyle = '#5fae4a';
        ctx.strokeStyle = '#2b2338';
        ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.arc(-7, -12, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#7cc45c';
        ctx.beginPath(); ctx.arc(5, -14, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, -20, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    },

    onObstacleDone(e) {
      const w = this._obstacleWatch;
      if (!w || !e) return;
      let pick = null;
      for (const uid in w) {
        const it = w[uid];
        if (it.kind !== e.kind) continue;
        if (!pick || (it.end || 0) < (pick.end || 0)) pick = it;
      }
      const now = S.now();
      if (!pick) {
        for (const uid in w) if ((w[uid].end || 0) < now) delete w[uid];
        return;
      }
      delete w[pick.uid];
      if (Sky.Art && Sky.Art.FX) {
        const p = Iso.project(pick.x + 0.5, pick.y + 0.5);
        Sky.Art.FX.explosion(p.x, p.y - 6, 22, '#8dff9e');
        Sky.Art.FX.text(p.x, p.y - 22, '+' + ((e && e.gems) || 1), '#5fd6ff');
      }
    },

    drawObstacleTimers(ctx) {
      const now = S.now();
      for (const o of S.game.obstacles || []) {
        if (o.kind === 'stump') continue;
        if (!o.end || o.end <= now) continue;
        const scr = Iso.worldToScreen(o.x + 0.5, o.y + 0.5);
        if (scr.x < -60 || scr.x > Iso.W + 60 || scr.y < -60 || scr.y > Iso.H + 60) continue;
        const total = Math.max(1, (S.obstacleSeconds(o.kind) || 6) * 1000);
        const progress = Math.max(0, Math.min(1, 1 - (o.end - now) / total));
        const lift = 20 + 26 * (Iso.cam.zoom || 1);
        drawObstacleTimer(ctx, scr.x, scr.y - lift, S.formatTime((o.end - now) / 1000), progress);
      }
    },

    resourceFill(b) {
      if (!b) return null;
      const collectors = { gold_vein: 'gold', cloud_catcher: 'elixir', deep_drill: 'dark' };
      const stores = { gold_barn: 'gold', ether_storage: 'elixir', mrak_storage: 'dark' };
      const colRes = collectors[b.type];
      if (colRes) {
        const info = S.collectorInfo(b);
        if (!info) return null;
        const cap = info.cap || 0;
        const fill = cap > 0 ? Math.min(1, Math.max(0, info.amount / cap)) : 0;
        return { fill, resource: colRes, kind: 'collector' };
      }
      const storeRes = stores[b.type];
      if (storeRes) {
        let cache = this._fillCache;
        if (!cache) cache = this._fillCache = Object.create(null);
        let fill = cache[storeRes];
        if (fill == null) {
          const cap = S.capacity(storeRes);
          fill = cap > 0 ? Math.min(1, Math.max(0, S.amount(storeRes) / cap)) : 0;
          cache[storeRes] = fill;
        }
        return { fill, resource: storeRes, kind: 'storage' };
      }
      return null;
    },

    drawResourceBars(ctx) {
      const zoom = Iso.cam.zoom || 1;
      for (const b of S.game.buildings) {
        // у ресурсных зданий полосы заполнения убраны — вместо них collect-иконка
        if (RESOURCE_LABEL_TYPES[b.type]) continue;
        const finfo = this.resourceFill(b);
        if (!finfo) continue;
        const def = S.def(b.type);
        if (!def) continue;
        const [w, h] = def.size;
        // нижняя (передняя) вершина основания
        const bottom = Iso.worldToScreen(b.x + w, b.y + h);
        if (bottom.x < -60 || bottom.x > Iso.W + 60 || bottom.y < -40 || bottom.y > Iso.H + 70) continue;
        drawResourceBar(ctx, bottom.x, bottom.y + 3, finfo.fill, finfo.resource, zoom);
      }
    },

    drawLevels(ctx) {
      for (const b of S.game.buildings) {
        if (!b.level || b.type === 'wall') continue;
        // у ресурсных зданий уровень не показываем
        if (RESOURCE_LABEL_TYPES[b.type]) continue;
        // у строящегося/улучшаемого уже есть молоток и таймер — не дублируем кружок
        if (S.isUnderConstruction(b) || S.isUpgrading(b)) continue;
        const def = S.def(b.type);
        if (!def) continue;
        const [w, h] = def.size;
        const scr = Iso.worldToScreen(b.x + w * 0.12, b.y + h * 0.96);
        if (scr.x < -40 || scr.x > Iso.W + 40 || scr.y < -40 || scr.y > Iso.H + 40) continue;
        drawLevelChip(ctx, scr.x, scr.y, b.level);
      }
    },

    drawBadges(ctx, now) {
      // на общем плане не рисуем сбор/стрелки, но таймеры стройки оставляем
      const far = (Iso.cam.zoom || 1) < 0.5;
      const list = [];
      for (const b of S.game.buildings) {
        if (b.type === 'wall') continue;
        const def = S.def(b.type);
        if (!def) continue;
        const busy = S.isUpgrading(b) || S.isUnderConstruction(b);
        if (far && !busy) continue;
        const collector = this.isCollectorType(b.type);
        // у здания не может быть ни таймера, ни сбора, ни апгрейда — бейдж не нужен
        if (!busy && !collector && b.level >= this.maxLevel(b.type)) continue;
        const [w, h] = def.size;
        const scr = Iso.worldToScreen(b.x + w / 2, b.y + h / 2);
        if (scr.x < -80 || scr.x > Iso.W + 80 || scr.y < -100 || scr.y > Iso.H + 100) continue;
        const top = scr.y - (26 + (w + h) * 7) * Math.min(1.2, Iso.cam.zoom + 0.25);
        list.push({ b, def, x: scr.x, y: top });
      }
      for (const it of list) {
        const { b, def, x, y } = it;
        if (S.isUpgrading(b)) {
          const t = (b.upEnd - S.now()) / 1000;
          drawBadge(ctx, x, y - 16 * this.bob, 'i-hammer', '#ffcf57', true, 0.85);
          drawTimer(ctx, x, y + 2, Sky.State.formatTime(t), 1 - S.progress(b));
        } else if (S.isUnderConstruction(b)) {
          drawBadge(ctx, x, y, 'i-hammer', '#ffcf57', true, 0.85);
          if (b.upEnd) drawTimer(ctx, x, y + 2, Sky.State.formatTime((b.upEnd - S.now()) / 1000), S.progress(b));
        }
        /* Зелёные стрелки улучшения и значки уровня над зданиями убраны:
           над постройками остаются только таймеры стройки/улучшения и
           иконки сбора ресурсов. */
      }
    },

    // Иконки сбора над добытчиками: монета / капля эфира / капля мрака.
    // Рисуются в экранных координатах (после Iso.end), покачиваются.
    drawCollectIcons(ctx, now) {
      const rects = this._collectIcons = [];
      if (!S.game) return;
      if (this.uiBusy() || this.placing || this.moving) return;
      const zoom = Iso.cam.zoom || 1;
      const size = 28;
      for (const b of S.game.buildings) {
        const cur = COLLECT_TYPES[b.type];
        if (!cur) continue;
        if (!b.level || b.level <= 0) continue;
        const def = S.def(b.type);
        if (!def) continue;
        const info = S.collectorInfo(b);
        if (!info || info.amount <= 0) continue;
        const [w, h] = def.size;
        const scr = Iso.worldToScreen(b.x + w / 2, b.y + h / 2);
        // при улучшении над зданием уже висит молоток с таймером — иконку
        // поднимаем выше, чтобы они не накладывались
        const extra = S.isUpgrading(b) ? 26 : 0;
        const lift = extra + (30 + (w + h) * 7) * Math.max(0.7, Math.min(1.25, zoom + 0.25));
        const bob = Math.sin(now * 0.0032 + (b.uid || 0) * 1.7) * 3;
        const x = scr.x, y = scr.y - lift + bob;
        if (x < -40 || x > Iso.W + 40 || y < -40 || y > Iso.H + 40) continue;
        drawCollectIcon(ctx, x, y, size, cur);
        const r = size / 2 + 7;
        rects.push({ x: x - r, y: y - r, w: r * 2, h: r * 2, uid: b.uid });
      }
    },

    // Сбор с добытчика: звук по валюте, всплывающая цифра, обучение.
    // Возвращает реально начисленное количество (0 — если склад полон).
    collectBuilding(b) {
      if (!b) return 0;
      const info = S.collectorInfo(b);
      if (!info || info.amount <= 0) return 0;
      const added = S.collect(b.uid);
      if (added <= 0) return 0;
      const currency = info.currency || 'gold';
      const sound = currency === 'gold' ? 'coin' : currency === 'dark' ? 'gem' : 'ether';
      Sky.Audio.play(added < info.amount ? 'full' : sound);
      const def = S.def(b.type);
      if (def && Sky.Art && Sky.Art.FX) {
        const p = Iso.project(b.x + def.size[0] / 2, b.y + def.size[1] / 2);
        Sky.Art.FX.text(p.x, p.y - 26, '+' + Sky.State.formatNumber(added),
          currency === 'gold' ? '#ffe28a' : currency === 'dark' ? '#d9b8ff' : '#9FE6FF');
      }
      // Шаг 1 обучения закрывает state по собранному золоту (≥50) — в том
      // числе через «Собрать всё». Сбор эфира/мрака шаг не двигает (M1).
      if ((S.game.tutorial || 0) === 1 && (S.game.tutorialGold || 0) >= 50) {
        this.advanceTutorial(2, 'Теперь натренируй 5 рыцарей', 'i-shield');
      }
      return added;
    },

    /* ================= сбор всего ================= */
    ensureCollectButton() {
      if (!document.getElementById('view-buttons')) {
        const wrap = document.createElement('div');
        wrap.id = 'view-buttons';
        wrap.innerHTML = [
          '<button type="button" class="btn btn-primary btn-icon" data-view="in" aria-label="Приблизить"><svg><use href="#i-plus"/></svg></button>',
          '<button type="button" class="btn btn-primary btn-icon" data-view="out" aria-label="Отдалить"><svg><use href="#i-minus"/></svg></button>',
          '<button type="button" class="btn btn-primary btn-icon" data-view="fit" aria-label="Вся база"><svg><use href="#i-home"/></svg></button>'
        ].join('');
        document.getElementById('scene-ui').appendChild(wrap);
        wrap.addEventListener('click', (e) => {
          const b = e.target.closest('[data-view]');
          if (!b) return;
          Sky.Audio.play('click');
          const v = b.dataset.view;
          if (v === 'fit') { this.fitIsland(true); return; }
          const factor = v === 'in' ? 1.3 : 1 / 1.3;
          const z = Math.max(this.minZoom || MIN_VILLAGE_ZOOM, Iso.cam.zoom * factor);
          Iso.setZoom(z, Iso.W / 2, Iso.H / 2);
        });
      }
      if (document.getElementById('collect-all')) return;
      const btn = document.createElement('button');
      btn.id = 'collect-all';
      btn.className = 'btn btn-green collect-all hidden';
      btn.innerHTML = '<svg><use href="#i-gold"/></svg><span class="ca-num">+0</span>';
      btn.onclick = () => {
        // Снимок коллекторов до сбора: после collectAll() здания обнулены,
        // поэтому список и «ожидаемое» начисление запоминаем заранее.
        const collectors = [];
        const room = {
          gold: Math.max(0, S.capacity('gold') - S.amount('gold')),
          elixir: Math.max(0, S.capacity('elixir') - S.amount('elixir')),
          dark: Math.max(0, S.capacity('dark') - S.amount('dark'))
        };
        for (const b of S.game.buildings) {
          if (b.type === 'wall' || !this.isCollectorType(b.type)) continue;
          const info = S.collectorInfo(b);
          if (!info || info.amount <= 0) continue;
          // Сколько реально влезет именно в этот склад (как gain в collectAll).
          const cur = info.currency || 'gold';
          const add = Math.min(info.amount, Math.max(0, room[cur] || 0));
          room[cur] = Math.max(0, (room[cur] || 0) - add);
          collectors.push({ b, currency: cur, add });
        }

        const got = S.collectAll();
        const total = (got.gold || 0) + (got.elixir || 0) + (got.dark || 0);
        if (total > 0) {
          Sky.Audio.play('coin');
          if (Sky.Art && Sky.Art.FX) {
            // Отдельная цифра над каждым зданием: видно, что собрано со всех,
            // а не только с одного.
            for (const c of collectors) {
              if (c.add <= 0) continue;
              const def = S.def(c.b.type);
              if (!def) continue;
              const p = Iso.project(c.b.x + def.size[0] / 2, c.b.y + def.size[1] / 2);
              Sky.Art.FX.text(p.x, p.y - 32,
                '+' + S.formatNumber(c.add),
                c.currency === 'gold' ? '#ffe28a' : c.currency === 'dark' ? '#d9b8ff' : '#9FE6FF');
            }
            const p = Iso.project(22, 22);
            Sky.Art.FX.text(p.x, p.y - 30, '+' + S.formatNumber(total), '#ffe28a');
          }
        }
      };
      document.getElementById('scene-ui').appendChild(btn);
    },

    uiBusy() {
      return !!document.querySelector('.modal-bg, .shop, .sky-sheet, .sheet, .sky-army');
    },

    drawCollectAll(ctx) {
      const busy = this.uiBusy();
      const vb = document.getElementById('view-buttons');
      if (vb) vb.classList.toggle('hidden', busy);

      // L1: сумма на кнопке — только то, что реально влезет в склады.
      const preview = S.collectAllPreview
        ? S.collectAllPreview()
        : { total: 0, pendingTotal: 0, overflow: false };
      const total = preview.total;
      const pending = preview.pendingTotal;
      const el = document.getElementById('collect-all');
      if (!el) return;
      const show = pending > 0 && !this.placing && !this.moving && !busy;
      if (el._shown !== show) {
        el._shown = show;
        el.classList.toggle('hidden', !show);
      }
      if (el._total !== total || el._pending !== pending) {
        el._total = total;
        el._pending = pending;
        const label = el.querySelector('.ca-num');
        if (label) {
          // Склады полны: кнопка не показывает «+0» молча.
          label.textContent = total > 0
            ? '+' + Sky.State.formatNumber(total)
            : 'Полно';
        }
        el.classList.toggle('full', pending > 0 && total <= 0);
      }
    },

    maxLevel(type) {
      const th = S.thLevel();
      let c = this._maxLvCache;
      if (!c || c.th !== th) {
        c = this._maxLvCache = { th, map: Object.create(null) };
      }
      let v = c.map[type];
      if (v == null) v = c.map[type] = S.maxLevelFor(type);
      return v;
    },

    isCollectorType(type) {
      let set = this._collectorTypes;
      if (!set) {
        set = this._collectorTypes = Object.create(null);
        const all = (Sky.Data && Sky.Data.buildings) || {};
        for (const k in all) {
          const d = all[k];
          if (d && d.levels && d.levels.some(l => l && l.production)) set[k] = 1;
        }
      }
      return !!set[type];
    },

    canUpgrade(b) {
      if (!b || b.level <= 0 || S.isUpgrading(b)) return false;
      const next = b.level + 1;
      if (next > this.maxLevel(b.type)) return false;
      const ld = S.levelDef(b.type, next);
      if (!ld) return false;
      return S.canAfford(ld.cost || 0, ld.currency || 'gold') && (b.type === 'wall' || S.freeBuilders() > 0);
    },

    /* ================= подсветка размещения ================= */
    drawPlacementOverlay(ctx) {
      const st = this.placing || this.moving;
      const type = this.placing ? this.placing.type : S.byUid(this.moving.uid).type;
      const def = S.def(type);
      if (!def) return;
      const [w, h] = def.size;
      const ok = st.valid;

      for (let y = st.y; y < st.y + h; y++) {
        for (let x = st.x; x < st.x + w; x++) {
          if (x < 0 || y < 0 || x >= C.GRID || y >= C.GRID) continue;
          Iso.tile(ctx, x, y, ok ? 'rgba(120,255,140,0.35)' : 'rgba(255,90,70,0.4)', 0.04);
        }
      }
      const p = Iso.project(st.x + w / 2, st.y + h / 2);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.strokeStyle = ok ? '#8dff9e' : '#ff7a66';
      ctx.lineWidth = 3;
      Iso.diamond(ctx, w, h);
      ctx.stroke();
      ctx.restore();
    },

    /* ================= ввод ================= */
    onPointer(ev) {
      if (ev.type === 'hover' || ev.type === 'drag' || ev.type === 'dragstart') {
        if (this.placing || this.moving) {
          this.updateGhost(ev);
          if (ev.type === 'drag' && this.placing && this.placing.type === 'wall') this.dragWall(ev);
        } else if (this.treeMoving) {
          this.updateTreeTarget(ev);
        }
        return;
      }
      if (ev.type === 'tap' || ev.type === 'up') {
        if (ev.type === 'up' && ev.dragged) return;
        // тап по иконке сбора — собираем и НЕ открываем карточку здания
        if (this._collectIcons && this._collectIcons.length) {
          for (let i = 0; i < this._collectIcons.length; i++) {
            const r = this._collectIcons[i];
            if (ev.x >= r.x && ev.x <= r.x + r.w && ev.y >= r.y && ev.y <= r.y + r.h) {
              this.collectBuilding(S.byUid(r.uid));
              this._collectIcons.splice(i, 1);
              return;
            }
          }
        }
        if (this._plaqueRects) {
          for (const r of this._plaqueRects) {
            if (ev.x >= r.x && ev.x <= r.x + r.w && ev.y >= r.y && ev.y <= r.y + r.h) {
              if (r.label === 'Нанять') {
                this.openArmy({ title: 'Тренировочный двор', dark: false });
              } else {
                this.openArmy();
              }
              return;
            }
          }
        }
        if (this.treeMoving) return this.tryTreeMove(ev);
        if (!this.placing && !this.moving && this.treeHitAt(ev.x, ev.y)) {
          this.startTreeMove();
          return;
        }
        if (this.placing) return this.tryPlace(ev);
        if (this.moving) return this.tryMove(ev);
        this.pickAt(ev.tile.x, ev.tile.y);
      }
    },

    updateGhost(ev) {
      const st = this.placing || this.moving;
      if (!st) return;
      const type = this.placing ? this.placing.type : S.byUid(this.moving.uid).type;
      const def = S.def(type);
      if (!def) return;
      const [w, h] = def.size;
      let x = ev.tile.x - Math.floor((w - 1) / 2);
      let y = ev.tile.y - Math.floor((h - 1) / 2);
      x = Math.max(0, Math.min(C.GRID - w, x));
      y = Math.max(0, Math.min(C.GRID - h, y));
      st.x = x; st.y = y;
      st.valid = S.canPlace(type, x, y, this.moving ? this.moving.uid : null);
      this.updatePlaceBar();
    },

    treeHitAt(px, py) {
      if (this.placing || this.moving) return false;
      const r = this._nyTreeRect;
      if (!r) return false;
      return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
    },

    updateTreeTarget(ev) {
      if (!this.treeMoving || !ev || !ev.tile) return;
      const tx = Math.max(0, Math.min(C.GRID - 1, Math.floor(ev.tile.x)));
      const ty = Math.max(0, Math.min(C.GRID - 1, Math.floor(ev.tile.y)));
      this.treeMoving.x = tx;
      this.treeMoving.y = ty;
      this.treeMoving.valid = this.canTreeAt(tx, ty);
    },

    startTreeMove() {
      if (this.placing || this.moving || this.treeMoving) return false;
      if (Sky.HolidayFX && typeof Sky.HolidayFX.decorAllowed === 'function' &&
          !Sky.HolidayFX.decorAllowed()) return false;
      const spot = this.nyTreeSpot();
      if (!spot) return false;
      if (Sky.UI && Sky.UI.closeSheet) {
        try { Sky.UI.closeSheet(); } catch (e) { /* ignore */ }
      }
      const tx = Math.max(0, Math.min(C.GRID - 1, Math.floor(spot.x)));
      const ty = Math.max(0, Math.min(C.GRID - 1, Math.floor(spot.y)));
      this.selected = null;
      this.treeMoving = { x: tx, y: ty, valid: this.canTreeAt(tx, ty) };
      this.blockPan = true;
      this.showPlaceBar('tree');
      Sky.Audio.play('click');
      toast('Выбери место для ёлки', 'good', 'i-move');
      return true;
    },

    tryTreeMove(ev) {
      if (!this.treeMoving) return;
      this.updateTreeTarget(ev);
      const tm = this.treeMoving;
      if (!this.canTreeAt(tm.x, tm.y)) {
        Sky.Audio.play('error');
        toast('Здесь нельзя поставить ёлку', 'bad');
        return;
      }
      let res;
      try {
        res = (S.setHolidayTree && S.setHolidayTree(tm.x, tm.y)) || { ok: false, error: 'Не получилось' };
      } catch (e) { res = { ok: false, error: 'Не получилось' }; }
      if (!res || !res.ok) {
        Sky.Audio.play('error');
        toast((res && res.error) || 'Не получилось', 'bad');
        return;
      }
      this._nySpotKey = null;
      this._nySpot = null;
      Sky.Audio.play('place');
      toast('Ёлка переставлена', 'good', 'i-check');
      this.endTreeMove();
    },

    endTreeMove() {
      this.treeMoving = null;
      this.blockPan = false;
      const bar = document.getElementById('place-bar');
      if (bar) bar.remove();
      this.selected = null;
    },

    dragWall(ev) {
      const tx = ev.tile.x, ty = ev.tile.y;
      if (tx < 0 || ty < 0 || tx >= C.GRID || ty >= C.GRID) return;
      const last = this._lastWall;
      if (last && last.x === tx && last.y === ty) return;
      this._lastWall = { x: tx, y: ty, at: S.now() };
      const c = S.buildCost('wall');
      if (S.countOf('wall') >= S.limitOf('wall')) return;
      if (!S.canAfford(c.cost, c.currency)) return;
      if (!S.canPlace('wall', tx, ty)) return;
      const r = S.place('wall', tx, ty);
      if (r.ok) {
        Sky.Audio.play('place');
        this.updatePlaceBar();
      }
    },

    tryPlace(ev) {
      const st = this.placing;
      if (!st) return;
      this.updateGhost(ev);
      // тап по полю ставит здание; стены можно ставить подряд
      this.placeCurrent(true);
    },

    // Подтверждение «Готово»: ставим призрак в текущей позиции.
    // При ошибке режим не закрываем — игрок может поправить место.
    confirmPlacement() {
      if (!this.placing) return false;
      return this.placeCurrent(false);
    },

    placeCurrent(keepWallSeries) {
      const st = this.placing;
      if (!st) return false;
      const def = S.def(st.type);
      if (!def) { this.endPlacement(); return false; }

      if (!S.canPlace(st.type, st.x, st.y)) {
        Sky.Audio.play('error');
        toast('Здесь нельзя строить', 'bad');
        return false;
      }
      // В обучении Ядрострел не оплачиваем и ставим сразу готовым.
      const freeCannon = (S.game.tutorial || 0) === 4 && st.type === 'yadrostrel';
      const cost = S.buildCost(st.type);
      if (!freeCannon && cost && !S.canAfford(cost.cost, cost.currency)) {
        Sky.Audio.play('error');
        toast('Не хватает ' + S.currencyName(cost.currency || 'gold'), 'bad');
        return false;
      }
      const res = S.place(st.type, st.x, st.y, freeCannon);
      if (!res.ok) {
        Sky.Audio.play('error');
        toast(res.error || 'Не получилось', 'bad');
        return false;
      }

      Sky.Audio.play('place');
      const [w, h] = def.size;
      if (Sky.Art && Sky.Art.FX) {
        const p = Iso.project(st.x + w / 2, st.y + h / 2);
        Sky.Art.FX.explosion(p.x, p.y - 10, 26, '#ffe6a0');
      }
      if (freeCannon) this.advanceTutorial(5, 'Теперь улучши Цитадель', 'i-home');

      // «Готово» завершает и серию стен; тап по полю продолжает её
      if (st.type !== 'wall' || !keepWallSeries) {
        this.endPlacement();
      } else {
        st.valid = S.canPlace(st.type, st.x, st.y);
        this.updatePlaceBar();
      }
      return true;
    },

    // Первый свободный участок рядом с центром камеры, затем рядом с Цитаделью.
    findFreeSpot(type) {
      const def = S.def(type);
      if (!def) return null;
      const [w, h] = def.size;
      const offX = Math.floor((w - 1) / 2);
      const offY = Math.floor((h - 1) / 2);
      const centers = [];
      centers.push({ x: Math.round(Iso.cam.x || C.GRID / 2), y: Math.round(Iso.cam.y || C.GRID / 2) });
      const th = S.th();
      if (th) {
        const td = S.def('citadel');
        const ts = td ? td.size : [4, 4];
        centers.push({ x: Math.round(th.x + ts[0] / 2), y: Math.round(th.y + ts[1] / 2) });
      }

      for (const c of centers) {
        for (let r = 0; r <= C.GRID; r++) {
          for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
              if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
              const x = c.x + dx - offX;
              const y = c.y + dy - offY;
              if (x < 0 || y < 0 || x + w > C.GRID || y + h > C.GRID) continue;
              if (S.canPlace(type, x, y)) return { x, y };
            }
          }
        }
      }
      return null;
    },

    tryMove(ev) {
      const st = this.moving;
      if (!st) return;
      this.updateGhost(ev);
      if (!st.valid) { Sky.Audio.play('error'); toast('Здесь нельзя ставить', 'bad'); return; }
      const res = S.move(st.uid, st.x, st.y);
      if (res.ok) {
        Sky.Audio.play('place');
        this.endMove();
      } else {
        Sky.Audio.play('error');
        toast(res.error || 'Не получилось', 'bad');
      }
    },

    pickAt(x, y) {
      if (Sky.NyVillage && typeof Sky.NyVillage.tryClearAt === 'function') {
        try { if (Sky.NyVillage.tryClearAt(x, y)) return; } catch (e) { /* ignore */ }
      }
      let o = S.obstacleAt ? S.obstacleAt(x, y) : null;
      if (o && o.kind === 'stump') { this.stripStumps(); o = null; }
      if (o) {
        this.selected = null;
        Sky.Audio.play('click');
        this.openObstacle(o);
        return;
      }
      const b = S.at(x, y);
      if (!b) {
        if (this.selected != null) {
          this.selected = null;
          if (Sky.UI && Sky.UI.closeSheet) Sky.UI.closeSheet();
        }
        return;
      }

      // тап по источнику с накопленным ресурсом — сразу собрать
      const info = S.collectorInfo(b);
      if (info && info.amount > 0) {
        const added = this.collectBuilding(b);
        if (added > 0) return;
      }

      this.selected = b.uid;
      Sky.Audio.play('click');
      this.openBuilding(b);
    },

    openBuilding(b) {
      if (Sky.UI && Sky.UI.buildingSheet) {
        Sky.UI.buildingSheet(b, {
          onClose: () => { this.selected = null; },
          onTrain: b.type === 'training_yard'
            ? () => { this.selected = null; Sky.UI.openArmy({ title: 'Тренировочный двор', dark: false }); }
            : b.type === 'lair'
            ? () => { this.selected = null; Sky.UI.openArmy({ title: 'Логово', dark: true }); }
            : undefined,
          onLab: b.type === 'troop_workshop'
            ? () => { this.selected = null; this.openLab(); }
            : undefined,
          onBrew: (b.type === 'spell_cauldron' || b.type === 'dark_cauldron')
            ? () => {
              this.selected = null;
              if (Sky.UI && typeof Sky.UI.openSpells === 'function') {
                Sky.UI.openSpells({ dark: b.type === 'dark_cauldron' });
              }
            }
            : undefined,
          onMove: () => { Sky.UI.closeSheet(); this.startMove(b); },
          onSell: () => {
            Sky.UI.closeSheet();
            const res = S.sell(b.uid);
            if (res.ok) { Sky.Audio.play('coin'); this.selected = null; }
            else toast(res.error || 'Нельзя продать', 'bad');
          }
        });
      } else {
        this.miniSheet(b);
      }
    },

    openObstacle(o) {
      if (!o) return;
      if (Sky.UI && typeof Sky.UI.obstacleSheet === 'function') {
        Sky.UI.obstacleSheet(o, { onClose: () => {} });
      } else {
        this.miniObstacleSheet(o);
      }
    },

    miniObstacleSheet(o) {
      const names = { bush: 'Куст', rock: 'Камень', stump: 'Пень', mushroom: 'Грибы', flower: 'Цветы' };
      const secs = (S.obstacleSeconds && S.obstacleSeconds(o.kind)) || 6;
      const free = S.freeBuilders ? S.freeBuilders() : 1;
      const wrap = document.createElement('div');
      wrap.className = 'panel sheet sky-sheet';
      const can = free > 0 && !(o.end && o.end > S.now());
      wrap.innerHTML = '<div class="sheet-head"><div class="sheet-title-wrap">' +
        '<div class="sheet-title">' + (names[o.kind] || 'Препятствие') + '</div>' +
        '<div class="sheet-sub">Награда: +1 алмаз</div></div>' +
        '<button type="button" class="sky-close" data-close aria-label="Закрыть">✕</button></div>' +
        '<div class="sheet-actions"><div class="sheet-main">' +
        (can
          ? '<button class="btn btn-green" data-remove>Убрать · ' + secs + 'с</button>'
          : '<button class="btn" disabled>' + (free > 0 ? 'Убирается…' : 'Все бригады заняты') + '</button>') +
        '</div></div>';
      document.getElementById('scene-ui').appendChild(wrap);
      const close = () => wrap.remove();
      wrap.querySelector('[data-close]').onclick = close;
      const btn = wrap.querySelector('[data-remove]');
      if (btn) {
        btn.onclick = () => {
          const r = S.removeObstacle(o.uid);
          if (!r || !r.ok) { Sky.Audio.play('error'); toast((r && r.error) || 'Не получилось', 'bad'); return; }
          Sky.Audio.play('click');
          close();
        };
      }
      wrap.addEventListener('pointerdown', e => e.stopPropagation());
    },

    /* ================= размещение ================= */
    startPlacement(type) {
      const def = S.def(type);
      if (!def) return;
      const isTrap = def.category === 'trap';
      const instant = type === 'wall' || type === 'masters_house' || isTrap;
      // В обучении Ядрострел бесплатен и ставится даже при исчерпанном лимите TH1.
      const freeCannon = (S.game.tutorial || 0) === 4 && type === 'yadrostrel';
      if (!S.unlocked(type)) { toast('Сначала улучши Цитадель', 'bad'); return; }
      if (isTrap) {
        if (S.trapCount() >= S.trapLimit()) { toast('Все ловушки расставлены', 'bad'); return; }
      } else if (!freeCannon && S.countOf(type) >= S.limitOf(type)) {
        toast('Больше нельзя построить', 'bad');
        return;
      }
      if (!instant && S.freeBuilders() <= 0) { toast('Нет свободных бригад', 'bad'); return; }
      const spot = this.findFreeSpot(type);
      this.placing = { type, x: spot ? spot.x : 20, y: spot ? spot.y : 20, valid: false };
      this.placing.valid = S.canPlace(type, this.placing.x, this.placing.y);
      this.selected = null;
      this.blockPan = true;
      this.showPlaceBar();
      toast(spot ? (isTrap ? 'Выбери место для ловушки' : 'Выбери место для здания') : 'Нет свободного места — подвинь призрак', spot ? 'good' : 'bad', isTrap ? 'i-bomb' : 'i-hammer');
      this.updatePlaceBar();
    },

    endPlacement() {
      this.placing = null;
      this.blockPan = false;
      const bar = document.getElementById('place-bar');
      if (bar) bar.remove();
    },

    startMove(b) {
      this.moving = { uid: b.uid, x: b.x, y: b.y, valid: true };
      this.selected = b.uid;
      this.blockPan = true;
      this.showPlaceBar(true);
      toast('Перенеси здание', 'good', 'i-move');
    },

    endMove() {
      this.moving = null;
      this.blockPan = false;
      const bar = document.getElementById('place-bar');
      if (bar) bar.remove();
      this.selected = null;
    },

    showPlaceBar(isMove) {
      const isTree = isMove === 'tree';
      const moving = isMove === true || isTree;
      let bar = document.getElementById('place-bar');
      if (bar) bar.remove();
      bar = document.createElement('div');
      bar.id = 'place-bar';
      bar.className = 'panel place-bar';
      bar.innerHTML = isTree
        ? '<div class="cost" id="pb-cost">Выбери место для ёлки</div><button class="btn btn-sm" id="pb-cancel"><svg><use href="#i-x"/></svg>Отмена</button>'
        : (moving
          ? '<button class="btn btn-sm" id="pb-cancel"><svg><use href="#i-x"/></svg>Отмена</button>'
          : '<div class="cost" id="pb-cost"></div><button class="btn btn-sm btn-green" id="pb-ok"><svg><use href="#i-check"/></svg>Готово</button><button class="btn btn-sm btn-red" id="pb-cancel"><svg><use href="#i-x"/></svg></button>');
      document.getElementById('scene-ui').appendChild(bar);
      const cancel = bar.querySelector('#pb-cancel');
      if (cancel) cancel.onclick = () => {
        Sky.Audio.play('click');
        if (isTree) this.endTreeMove();
        else if (moving) this.endMove();
        else this.endPlacement();
      };
      const ok = bar.querySelector('#pb-ok');
      if (ok) ok.onclick = () => this.confirmPlacement();
      this.updatePlaceBar();
    },

    updatePlaceBar() {
      const costEl = document.getElementById('pb-cost');
      if (!costEl || !this.placing) return;
      // Ядрострел в обучении бесплатен — не пугаем ценой 250 золота.
      if ((S.game.tutorial || 0) === 4 && this.placing.type === 'yadrostrel') {
        costEl.textContent = 'Бесплатно';
        costEl.style.color = '#9fe6a0';
        return;
      }
      const c = S.buildCost(this.placing.type);
      if (!c) return;
      costEl.innerHTML = '<svg><use href="#' + (c.currency === 'gold' ? 'i-gold' : c.currency === 'elixir' ? 'i-elixir' : c.currency === 'dark' ? 'i-dark' : 'i-gem') + '"/></svg>' + Sky.State.formatNumber(c.cost);
      costEl.style.color = S.canAfford(c.cost, c.currency) ? '#ffe9a8' : '#ff9a88';
    },

    /* ================= мини-UI на случай отсутствия модуля ================= */
    fallbackHud() {
      const hud = document.getElementById('hud');
      if (!hud || hud.dataset.fb) return;
      hud.dataset.fb = '1';
      hud.innerHTML = '<div class="res-row">' +
        ['gold', 'elixir', 'gem'].map(k => '<div class="pill ' + k + '"><svg><use href="#i-' + k + '"/></svg><span data-r="' + k + '">0</span></div>').join('') +
        '</div>';
      const upd = () => {
        for (const k of ['gold', 'elixir', 'gem']) {
          const el = hud.querySelector('[data-r="' + k + '"]');
          if (el) el.textContent = Sky.State.formatNumber(S.amount(k === 'gem' ? 'gems' : k));
        }
      };
      upd();
      if (!this._fbHudSub) {
        this._fbHudSub = true;
        Sky.Bus.on('game:changed', upd);
        Sky.Bus.on('tick', upd);
      }
    },

    fallbackDock(items) {
      const dock = document.getElementById('dock');
      if (!dock) return;
      dock.innerHTML = '';
      for (const it of items) {
        const btn = document.createElement('button');
        btn.className = 'dock-btn' + (it.big ? ' big' : '');
        btn.innerHTML = '<svg><use href="#' + it.icon + '"/></svg><span>' + it.label + '</span>';
        btn.onclick = it.onClick;
        dock.appendChild(btn);
      }
    },

    miniSheet(b) {
      const def = S.def(b.type);
      const lvl = b.level || 0;
      let actions = '';
      const info = S.collectorInfo(b);
      if (info && info.amount > 0) actions += '<button class="btn btn-green" data-act="collect">Собрать +' + Sky.State.formatNumber(info.amount) + '</button>';
      if (lvl > 0 && lvl < S.maxLevelFor(b.type)) {
        const next = S.levelDef(b.type, lvl + 1);
        actions += '<button class="btn btn-primary" data-act="up">Улучшить · ' + Sky.State.formatNumber(next.cost) + '</button>';
      }
      const wrap = document.createElement('div');
      wrap.className = 'panel sheet';
      wrap.innerHTML = '<div class="sheet-head"><div class="sheet-art"><canvas width="136" height="136"></canvas></div>' +
        '<div><div class="sheet-title">' + def.name + '</div><div class="sheet-sub">Уровень ' + (lvl || '—') + '</div></div></div>' +
        '<div class="sheet-actions">' + actions + '</div>';
      document.getElementById('scene-ui').appendChild(wrap);
      const cv = wrap.querySelector('canvas');
      if (Sky.Art && Sky.Art.buildingThumb) Sky.Art.buildingThumb(cv, b.type, lvl || 1);
      wrap.addEventListener('click', (e) => {
        const a = e.target.closest('[data-act]');
        if (!a) return;
        if (a.dataset.act === 'collect') {
          const added = S.collect(b.uid);
          Sky.Audio.play(added < info.amount ? 'full' : 'coin');
        }
        if (a.dataset.act === 'up') { const r = S.upgrade(b.uid); if (!r.ok) toast(r.error, 'bad'); }
        wrap.remove();
        this.selected = null;
      });
      wrap.addEventListener('pointerdown', e => e.stopPropagation());
    }
  };

  /* ================= вспомогательная графика ================= */
  function shade(hex, amt) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.max(0, Math.min(255, Math.round(r * (1 + amt))));
    g = Math.max(0, Math.min(255, Math.round(g * (1 + amt))));
    b = Math.max(0, Math.min(255, Math.round(b * (1 + amt))));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  function drawTree(ctx, s) {
    ctx.save();
    ctx.scale(s, s);
    ctx.fillStyle = 'rgba(0,0,0,.18)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 20, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#8a5a33';
    ctx.strokeStyle = '#42280f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-5, 0); ctx.lineTo(-4, -26); ctx.lineTo(4, -26); ctx.lineTo(5, 0);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#4f9a3c';
    ctx.beginPath();
    ctx.arc(0, -38, 20, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#5fb049';
    ctx.beginPath();
    ctx.arc(-6, -44, 14, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  function drawRock(ctx, s) {
    ctx.save();
    ctx.scale(s, s);
    ctx.fillStyle = 'rgba(0,0,0,.16)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 18, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#a8a8a8';
    ctx.strokeStyle = '#4a4a4a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-14, 0); ctx.lineTo(-8, -16); ctx.lineTo(6, -19); ctx.lineTo(15, -4); ctx.lineTo(8, 0);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  // Иконка сбора над добытчиком: монета (золото) или капля (эфир/мрак).
  // Тёмный контур + мягкая тень, чтобы читалась на траве и на арте здания.
  function drawCollectIcon(ctx, x, y, size, currency) {
    const col = currency === 'gold' ? '#f6c945' : currency === 'dark' ? '#8c3fc0' : '#3FB8FF';
    const dark = '#241a2e';
    const s = size / 28;
    ctx.save();
    ctx.translate(x, y);

    ctx.shadowColor = 'rgba(0,0,0,.42)';
    ctx.shadowBlur = 7 * s;
    ctx.shadowOffsetY = 2 * s;

    if (currency === 'gold') {
      const r = 11 * s;
      const g = ctx.createRadialGradient(-r * 0.32, -r * 0.36, r * 0.15, 0, 0, r);
      g.addColorStop(0, '#ffeaa4');
      g.addColorStop(0.55, col);
      g.addColorStop(1, '#c98f14');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.lineWidth = 2.2 * s;
      ctx.strokeStyle = dark;
      ctx.stroke();
      ctx.lineWidth = 1.2 * s;
      ctx.strokeStyle = 'rgba(122,78,0,.55)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.78)';
      ctx.beginPath();
      ctx.arc(-r * 0.32, -r * 0.38, r * 0.18, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const r = 10.5 * s;
      const g = ctx.createLinearGradient(0, -r * 1.55, 0, r * 1.35);
      g.addColorStop(0, currency === 'dark' ? '#c07ae8' : '#9fe0ff');
      g.addColorStop(0.5, col);
      g.addColorStop(1, currency === 'dark' ? '#5a1f80' : '#1b7fc4');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.55);
      ctx.bezierCurveTo(r * 0.55, -r * 0.6, r, -r * 0.1, r, r * 0.35);
      ctx.arc(0, r * 0.35, r, 0, Math.PI, false);
      ctx.bezierCurveTo(-r, -r * 0.1, -r * 0.55, -r * 0.6, 0, -r * 1.55);
      ctx.closePath();
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.lineWidth = 2.2 * s;
      ctx.strokeStyle = dark;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.6)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.34, -r * 0.1, r * 0.2, r * 0.36, -0.42, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawBadge(ctx, x, y, icon, color, pulse, mul) {
    const bs = Math.max(0.72, Math.min(1.0, Iso.cam.zoom + 0.2)) * (mul || 1);
    const r = 12 * bs;
    ctx.save();
    ctx.translate(x, y);
    if (pulse) {
      const s = 1 + 0.06 * Math.sin(performance.now() / 220);
      ctx.scale(s, s);
    }
    ctx.fillStyle = 'rgba(20,29,47,.92)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4 * bs;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    // символ
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(bs, bs);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2.4;
    if (icon === 'i-hammer') {
      ctx.rotate(-0.4);
      ctx.fillRect(-6, -8, 12, 6);
      ctx.fillRect(-2, -8, 4, 15);
    } else if (icon === 'i-gold') {
      ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.stroke();
    } else if (icon === 'i-up') {
      ctx.beginPath();
      ctx.moveTo(0, -8); ctx.lineTo(7, 0); ctx.lineTo(3, 0);
      ctx.lineTo(3, 8); ctx.lineTo(-3, 8); ctx.lineTo(-3, 0); ctx.lineTo(-7, 0);
      ctx.closePath(); ctx.fill();
    } else if (icon === 'i-elixir' || icon === 'i-dark') {
      ctx.beginPath();
      ctx.moveTo(0, -9);
      ctx.bezierCurveTo(-6, -2, -7, 2, -6, 4);
      ctx.arc(0, 4, 6, Math.PI, 0);
      ctx.bezierCurveTo(7, 2, 6, -2, 0, -9);
      ctx.fill();
    }
    ctx.restore();
  }

  // Шкала заполнения ресурсного здания: 5 сегментов (по 20%) или 5 точек на малом зуме.
  function drawResourceBar(ctx, cx, y, fill, res, zoom) {
    const palette = {
      gold: { f: '#ffcf57', d: '#b57d12' },
      elixir: { f: C.COLORS.elixir, d: shade(C.COLORS.elixir, -0.45) },
      dark: { f: '#a98bff', d: '#4f3a8a' }
    };
    const col = palette[res] || palette.gold;
    const n = Math.max(0, Math.min(5, Math.round((fill || 0) * 5)));
    const small = (zoom || 1) < 0.5;

    ctx.save();
    if (small) {
      // только 5 точек
      const gap = 6, r = 2.4;
      const sx = cx - (4 * gap) / 2;
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.arc(sx + i * gap, y, r, 0, Math.PI * 2);
        ctx.fillStyle = i < n ? col.f : 'rgba(15,23,41,.7)';
        ctx.fill();
        ctx.strokeStyle = i < n ? col.d : 'rgba(255,255,255,.35)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    const barW = 40, barH = 8, segW = 7, gap = 1;
    const sx = cx - barW / 2;
    ctx.fillStyle = 'rgba(15,23,41,.82)';
    roundRect(ctx, sx - 1, y - 1, barW + 2, barH + 2, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.45)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const units = Math.max(0, Math.min(5, (fill || 0) * 5));
    const full = Math.floor(units + 1e-6);
    const rest = units - full;
    for (let i = 0; i < 5; i++) {
      const x = sx + i * (segW + gap);
      ctx.fillStyle = 'rgba(255,255,255,.14)';
      roundRect(ctx, x, y, segW, barH, 1.5);
      ctx.fill();
      if (i < full) {
        ctx.fillStyle = col.f;
        roundRect(ctx, x, y, segW, barH, 1.5);
        ctx.fill();
      } else if (i === full && rest > 0.02) {
        ctx.fillStyle = col.f;
        roundRect(ctx, x, y, Math.max(1, segW * rest), barH, 1.5);
        ctx.fill();
      }
    }

    // иконка ресурса слева, если помещается
    if ((zoom || 1) >= 0.6) drawResourceIcon(ctx, sx - 9, y + barH / 2, res, col);
    ctx.restore();
  }

  function drawResourceIcon(ctx, x, y, res, col) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = col.f;
    ctx.strokeStyle = col.d;
    ctx.lineWidth = 1.2;
    if (res === 'gold') {
      ctx.beginPath();
      ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      ctx.beginPath();
      ctx.arc(-1.2, -1.2, 1.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(0, -5);
      ctx.bezierCurveTo(-4, -1, -4.5, 1.5, -3.5, 3);
      ctx.arc(0, 3, 3.5, Math.PI, 0);
      ctx.bezierCurveTo(4.5, 1.5, 4, -1, 0, -5);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // Маленький кружок уровня у нижнего левого края основания.
  function drawLevelChip(ctx, x, y, lvl) {
    const s = Math.max(0.88, Math.min(1.12, (Iso.cam.zoom || 1) * 0.35 + 0.68));
    const r = 8 * s;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(18,26,44,.92)';
    ctx.strokeStyle = Iso.levelColor(lvl);
    ctx.lineWidth = 2.2 * s;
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
  }

  function drawTimer(ctx, x, y, text, progress) {
    const bs = Math.max(0.78, Math.min(1.0, Iso.cam.zoom + 0.2));
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(bs, bs);
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 12;
    ctx.fillStyle = 'rgba(20,29,47,.92)';
    roundRect(ctx, -w / 2, 8, w, 18, 9);
    ctx.fill();
    ctx.fillStyle = '#ffe9a8';
    ctx.fillText(text, 0, 17.5);
    // прогресс
    ctx.fillStyle = 'rgba(255,255,255,.15)';
    roundRect(ctx, -w / 2 + 3, 22, w - 6, 4, 2);
    ctx.fill();
    ctx.fillStyle = '#54c96b';
    roundRect(ctx, -w / 2 + 3, 22, (w - 6) * Math.max(0, Math.min(1, progress)), 4, 2);
    ctx.fill();
    ctx.restore();
  }

  // Таймер+прогресс убираемого препятствия — компактно над ним.
  function drawObstacleTimer(ctx, x, y, text, progress) {
    const bs = Math.max(0.76, Math.min(1.0, Iso.cam.zoom + 0.2));
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(bs, bs);
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 12;
    ctx.fillStyle = 'rgba(20,29,47,.92)';
    roundRect(ctx, -w / 2, -18, w, 16, 8);
    ctx.fill();
    ctx.fillStyle = '#ffe9a8';
    ctx.fillText(text, 0, -9.5);
    ctx.fillStyle = 'rgba(255,255,255,.16)';
    roundRect(ctx, -w / 2 + 3, -1, w - 6, 3, 1.5);
    ctx.fill();
    ctx.fillStyle = '#54c96b';
    roundRect(ctx, -w / 2 + 3, -1, (w - 6) * Math.max(0, Math.min(1, progress)), 3, 1.5);
    ctx.fill();
    ctx.restore();
  }

  function roundRect(ctx, x, y, w, h, r) {    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function toast(text, kind, icon) {
    if (Sky.UI && Sky.UI.toast) Sky.UI.toast(text, kind, icon);
    else console.log('[toast]', text);
  }

  Sky.Village = V;
  Sky.Scenes.register('village', V);
})();
