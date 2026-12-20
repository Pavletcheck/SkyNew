/* SkyNew audio engine v2
 *
 * File-based SFX / music / ambience with lazy loading and a procedural
 * WebAudio fallback.  Everything is mixed through separate buses so the
 * in-game "sound" and "music" settings (and the preview page) can control
 * each layer independently.
 *
 *   Sky.Audio.play('coin')        - one-shot effect
 *   Sky.Audio.music('menu')       - crossfade to the menu loop
 *   Sky.Audio.ambient('day')      - crossfade to the day ambience
 *   Sky.Audio.setEnabled(false)   - sound off (SFX + ambience)
 *   Sky.Audio.setMusic(false)     - music off
 */
(function () {
  window.Sky = window.Sky || {};

  const BASE = 'assets/audio/';

  // Все обычные войска и герои: у каждого свой набор звуков шага, атаки и появления.
  const UNIT_IDS = [
    'knight', 'arbalest', 'velikan', 'skripun', 'gromoboy', 'dirizhablik', 'charoplet',
    'tselitel', 'sky_serpent', 'lancer', 'young_serpent', 'zemlekop', 'bes', 'kavaleriya',
    'vihrevaya', 'stone_guard', 'zaklinatelnitsa', 'flame_hound', 'valunshchik', 'frost_guard',
    'strazh', 'ohotnica', 'iskrozhrets', 'klinok', 'grozoderzhets'
  ];
  const UNIT_PARTS = {
    walk:   { gain: 0.68, min: 0.18, voices: 3, rate: 0.10, pan: 0.26 },
    attack: { gain: 1.20, min: 0.06, voices: 4, rate: 0.06, pan: 0.28 },
    spawn:  { gain: 1.15, min: 0.10, voices: 2, rate: 0.03, pan: 0.20 }
  };
  const UNIT_SFX_FAMILY = {
    knight: 'sword', lancer: 'sword', vihrevaya: 'sword', strazh: 'sword', klinok: 'sword',
    arbalest: 'bow', ohotnica: 'bow', skripun: 'spirit', bes: 'spirit',
    charoplet: 'staff', zaklinatelnitsa: 'staff', iskrozhrets: 'staff', grozoderzhets: 'staff',
    tselitel: 'heal', velikan: 'giant', gromoboy: 'boom', dirizhablik: 'horn',
    zemlekop: 'pick', kavaleriya: 'cavalry', flame_hound: 'beast',
    sky_serpent: 'dragon', young_serpent: 'dragon',
    stone_guard: 'golem', frost_guard: 'frost', valunshchik: 'golem'
  };

  // name: file base, gain trim, throttle (s), max voices, random pitch
  const MANIFEST = {
    // UI
    click:       { file: 'sfx/click',        gain: 1.05, min: 0.06,  voices: 2 },
    open:        { file: 'sfx/open',         gain: 1.00, min: 0.05,  voices: 2 },
    close:       { file: 'sfx/close',        gain: 0.95, min: 0.05,  voices: 2 },
    toggle:      { file: 'sfx/toggle',       gain: 0.95, min: 0.05,  voices: 2 },
    error:       { file: 'sfx/error',        gain: 1.00, min: 0.12,  voices: 1 },

    // economy
    coin:        { file: 'sfx/coin',         gain: 0.70, min: 0.04,  voices: 4, rate: 0.008 },
    ether:       { file: 'sfx/ether',       gain: 0.70, min: 0.05,  voices: 3, rate: 0.01 },
    gem:         { file: 'sfx/gem',          gain: 0.66, min: 0.08,  voices: 2 },
    full:        { file: 'sfx/full',         gain: 0.62, min: 0.20,  voices: 2 },

    // building
    place:       { file: 'sfx/place',        gain: 0.72, min: 0.05,  voices: 3, rate: 0.015 },
    build_start: { file: 'sfx/build_start',  gain: 0.66, min: 0.10,  voices: 2, rate: 0.01 },
    build_done:  { file: 'sfx/build_done',   gain: 0.72, min: 0.20,  voices: 2 },
    upgrade:     { file: 'sfx/upgrade',      gain: 0.70, min: 0.25,  voices: 2 },

    // battle
    deploy:      { file: 'sfx/deploy',       gain: 0.72, min: 0.06,  voices: 3, rate: 0.02 },
    yadrostrel:      { file: 'sfx/yadrostrel',       gain: 0.82, min: 0.05,  voices: 4, rate: 0.025, pan: 0.35 },
    arrow:       { file: 'sfx/arrow',        gain: 0.52, min: 0.04,  voices: 4, rate: 0.03,  pan: 0.30 },
    magic:       { file: 'sfx/magic',        gain: 0.66, min: 0.12,  voices: 3, rate: 0.015, pan: 0.20 },
    boom:        { file: 'sfx/boom',         gain: 0.90, min: 0.08,  voices: 3, rate: 0.02,  pan: 0.25 },
    hit:         { file: 'sfx/hit',          gain: 0.62, min: 0.035, voices: 5, rate: 0.03,  pan: 0.30 },
    wall_break:  { file: 'sfx/wall_break',   gain: 0.80, min: 0.12,  voices: 2, rate: 0.01 },
    lightning_rod:       { file: 'sfx/lightning_rod',        gain: 0.62, min: 0.08,  voices: 3, rate: 0.02,  pan: 0.25 },

    // войска: голоса/оружие (сгенерировано в Nota DAW через MCP)
    sword:       { file: 'sfx/sword',        gain: 1.15, min: 0.06,  voices: 4, rate: 0.05,  pan: 0.28 },
    bow:         { file: 'sfx/bow',          gain: 1.15, min: 0.05,  voices: 4, rate: 0.05,  pan: 0.26 },
    staff:       { file: 'sfx/staff',        gain: 1.10, min: 0.10,  voices: 3, rate: 0.03,  pan: 0.20 },
    heal:        { file: 'sfx/heal',         gain: 1.05, min: 0.18,  voices: 2, rate: 0.02,  pan: 0.00 },
    golem:       { file: 'sfx/golem',        gain: 1.20, min: 0.10,  voices: 3, rate: 0.04,  pan: 0.20 },
    dragon:      { file: 'sfx/dragon',       gain: 1.15, min: 0.14,  voices: 2, rate: 0.02,  pan: 0.18 },
    beast:       { file: 'sfx/beast',        gain: 1.20, min: 0.08,  voices: 3, rate: 0.05,  pan: 0.26 },
    cavalry:     { file: 'sfx/cavalry',      gain: 1.15, min: 0.08,  voices: 3, rate: 0.04,  pan: 0.24 },
    pick:        { file: 'sfx/pick',         gain: 1.15, min: 0.06,  voices: 4, rate: 0.05,  pan: 0.24 },
    horn:        { file: 'sfx/horn',         gain: 1.25, min: 0.30,  voices: 1, rate: 0.00,  pan: 0.00 },
    spirit:      { file: 'sfx/spirit',       gain: 1.05, min: 0.06,  voices: 3, rate: 0.06,  pan: 0.30 },
    frost:       { file: 'sfx/frost',        gain: 1.10, min: 0.12,  voices: 2, rate: 0.03,  pan: 0.20 },
    giant:       { file: 'sfx/giant',        gain: 1.20, min: 0.12,  voices: 2, rate: 0.03,  pan: 0.18 },

    // progress
    star:        { file: 'sfx/star',         gain: 0.68, min: 0.20,  voices: 2 },
    quest:       { file: 'sfx/quest',        gain: 0.70, min: 0.20,  voices: 2 },
    levelup:     { file: 'sfx/levelup',      gain: 0.75, min: 0.30,  voices: 1 },
    win:         { file: 'sfx/win',          gain: 0.80, min: 0.50,  voices: 1 },
    lose:        { file: 'sfx/lose',         gain: 0.72, min: 0.50,  voices: 1 }
  };

  // Звуки каждого юнита: u_<id>_walk / u_<id>_attack / u_<id>_spawn.
  UNIT_IDS.forEach(function (id) {
    Object.keys(UNIT_PARTS).forEach(function (part) {
      const key = 'u_' + id + '_' + part;
      const cfg = UNIT_PARTS[part];
      MANIFEST[key] = {
        file: 'sfx/' + key,
        gain: cfg.gain,
        min: cfg.min,
        voices: cfg.voices,
        rate: cfg.rate,
        pan: cfg.pan
      };
    });
  });

  const MUSIC = {
    music_menu:   { file: 'music/music_menu',   gain: 1.0 },
    music_battle: { file: 'music/music_battle', gain: 1.0 }
  };

  const AMBIENT = {
    ambient_day: { file: 'ambient/ambient_day', gain: 1.0 }
  };

  // old game names -> new files
  const ALIAS = {
    build: 'build_start',
    shoot: 'yadrostrel',
    explosion: 'boom',
    collect: 'coin'
  };

  // Small, scene-aware preload sets.  The full manifest is loaded lazily on
  // first use; this keeps the first gesture from downloading every SFX.
  const PRELOAD_CORE = [
    'click', 'open', 'close', 'toggle', 'error',
    'coin', 'place', 'build_start', 'quest', 'levelup', 'full'
  ];
  const PRELOAD_VILLAGE = ['build_done', 'upgrade', 'gem', 'ether'];
  // Базовые боевые звуки. Звуки юнитов подгружаются только для реально
  // доступных в этом бою войск/героев (см. battlePreloadList), чтобы на
  // слабых планшетах не декодировать 99 файлов разом.
  const PRELOAD_BATTLE = [
    'deploy', 'yadrostrel', 'arrow', 'magic', 'boom', 'hit',
    'wall_break', 'lightning_rod', 'star', 'win', 'lose', 'horn'
  ];

  function battlePreloadList() {
    const out = PRELOAD_BATTLE.slice();
    const ids = {};
    try {
      const g = Sky.State && Sky.State.game;
      if (g) {
        if (g.army && typeof g.army === 'object') {
          for (const id in g.army) {
            if ((g.army[id] | 0) > 0) ids[id] = 1;
          }
        }
        if (g.heroes && typeof g.heroes === 'object') {
          for (const id in g.heroes) {
            const h = g.heroes[id];
            if (!h || h.unlocked !== false) ids[id] = 1;
          }
        }
      }
    } catch (e) { /* ignore */ }
    for (const id in ids) {
      if (UNIT_IDS.indexOf(id) < 0) continue;
      out.push('u_' + id + '_walk', 'u_' + id + '_attack', 'u_' + id + '_spawn');
    }
    return out;
  }

  // Per-bus faders (100% user volume).  Music and ambience were lowered by
  // 50% (0.60 -> 0.30, 0.62 -> 0.31); SFX stayed at 0.90 on purpose.
  const BASE_GAIN = { sfx: 0.90, music: 0.30, ambient: 0.31 };
  // Customer request: the whole mix is 35% quieter.  The factor is applied
  // ONCE on the master bus, so every bus inherits it (no double attenuation).
  // The extra music/ambient reduction lives in BASE_GAIN, not here.
  const OUTPUT_TRIM = 0.65;
  const MASTER_BASE = 0.92;
  const DEFAULT_SFX = Object.keys(MANIFEST);

  const A = {
    ctx: null,
    master: null,
    comp: null,
    revSend: null,
    noise: null,
    enabled: true,
    musicOn: true,
    buffers: {},
    loading: {},
    failed: {},
    _vol: { sfx: 1, music: 1, ambient: 1 },
    _active: {},
    _last: {},
    _wantMusic: null,
    _wantAmbient: null,
    _musicKey: null,
    _musicSrc: null,
    _musicGain: null,
    _musicToken: 0,
    _ambientKey: null,
    _ambientSrc: null,
    _ambientGain: null,
    _ambientToken: 0,
    _sources: new Set(),
    _unlocked: false,
    _duckGain: null,
    _booms: [],
    _lastDuckAt: 0,
    _lastAnyAt: -99,
    _lastUiAt: -99,
    _lastWalkAt: -99,
    _live: 0
  };

  A.sfxNames = DEFAULT_SFX;
  A.musicNames = Object.keys(MUSIC);
  A.ambientNames = Object.keys(AMBIENT);
  A.outputTrim = OUTPUT_TRIM;
  A.masterBaseGain = MASTER_BASE;
  A.has = function (name) {
    const key = ALIAS[name] || name;
    return !!(MANIFEST[key] || MUSIC[key] || AMBIENT[key]);
  };
  A.battlePreloadList = battlePreloadList;
  // Слабый планшет/телефон: меньше одновременных голосов, панорамы и
  // реверберационных посылов, чтобы звук не запаздывал из-за нехватки CPU.
  A.isLowPower = function () {
    try {
      if (window.Sky && Sky.Quality && typeof Sky.Quality.level === 'function' &&
          Sky.Quality.level() === 'low') return true;
      const nav = window.navigator || {};
      const mem = Number(nav.deviceMemory);
      if (Number.isFinite(mem) && mem > 0 && mem <= 2) return true;
      const cores = Number(nav.hardwareConcurrency);
      if (Number.isFinite(cores) && cores > 0 && cores <= 2) return true;
    } catch (e) { /* ignore */ }
    return false;
  };

  /* ================= graph ================= */

  A.ensure = function () {
    if (A.ctx) {
      if (A.ctx.state === 'suspended') A.ctx.resume().catch(function () {});
      return A.ctx;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      const c = new AC({ latencyHint: 'interactive' });
      A.ctx = c;

      const master = c.createGain();
      master.gain.value = MASTER_BASE * OUTPUT_TRIM;
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 18;
      comp.ratio.value = 3.2;
      comp.attack.value = 0.004;
      comp.release.value = 0.25;
      master.connect(comp);
      comp.connect(c.destination);
      A.master = master;
      A.comp = comp;

      // Dedicated music-duck stage.  Keeping it separate from the music bus
      // means ducking never fights the user's volume/mute automation.
      const duck = c.createGain();
      duck.gain.value = 1;
      duck.connect(master);
      A._duckGain = duck;

      A.buses = {};
      ['sfx', 'music', 'ambient'].forEach(function (name) {
        const g = c.createGain();
        g.gain.value = BASE_GAIN[name] * A._vol[name];
        g.connect(name === 'music' ? duck : master);
        A.buses[name] = g;
      });

      // mono noise source for the fallback synth
      const len = Math.floor(c.sampleRate * 1.5);
      const buf = c.createBuffer(1, len, c.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      A.noise = buf;

      // shared reverb for the procedural fallback
      try {
        const irLen = Math.floor(c.sampleRate * 1.4);
        const ir = c.createBuffer(2, irLen, c.sampleRate);
        for (let ch = 0; ch < 2; ch++) {
          const data = ir.getChannelData(ch);
          let prev = 0;
          for (let i = 0; i < irLen; i++) {
            const t = i / c.sampleRate;
            const n = Math.random() * 2 - 1;
            prev += 0.35 * (n - prev); // gentle low-passed noise
            data[i] = prev * Math.exp(-t / 0.35) * (1 - Math.exp(-t / 0.01));
          }
        }
        const conv = c.createConvolver();
        conv.buffer = ir;
        const send = c.createGain();
        send.gain.value = 1;
        send.connect(conv);
        conv.connect(master);
        A.revSend = send;
      } catch (e) { A.revSend = null; }

      A.syncSettings(true);
      return c;
    } catch (e) {
      return null;
    }
  };

  /* ================= settings / buses ================= */

  A.syncSettings = function (force) {
    let changed = !!force;
    try {
      const st = Sky.State && Sky.State.game && Sky.State.game.settings;
      if (st) {
        const e = st.sound !== false;
        const m = st.music !== false;
        if (e !== A.enabled || m !== A.musicOn) changed = true;
        A.enabled = e;
        A.musicOn = m;
        const vols = { sfxVolume: 'sfx', musicVolume: 'music', ambientVolume: 'ambient' };
        Object.keys(vols).forEach(function (key) {
          const v = Number(st[key]);
          if (!isFinite(v)) return;
          const bus = vols[key];
          const nv = Math.max(0, Math.min(1, v));
          if (A._vol[bus] !== nv) { A._vol[bus] = nv; changed = true; }
        });
      }
    } catch (e) { /* ignore */ }
    if (changed) A._applyBuses(0.2);
  };

  A._applyBuses = function (fade) {
    if (!A.ctx || !A.buses) return;
    const now = A.ctx.currentTime;
    const targets = {
      sfx: A.enabled ? BASE_GAIN.sfx * A._vol.sfx : 0,
      ambient: A.enabled ? BASE_GAIN.ambient * A._vol.ambient : 0,
      music: A.musicOn ? BASE_GAIN.music * A._vol.music : 0
    };
    ['sfx', 'music', 'ambient'].forEach(function (name) {
      const g = A.buses[name];
      if (!g) return;
      // Never leave the music stage ducked while the music bus is muted.
      if (name === 'music' && targets.music === 0 && A._duckGain) {
        try {
          A._duckGain.gain.cancelScheduledValues(now);
          A._duckGain.gain.value = 1;
        } catch (e) { /* ignore */ }
      }
      try {
        // The SFX bus is often silent between effects; Chrome can freeze
        // automation on a silent node, so set its gain immediately. Music and
        // ambience have a continuous source and keep their smooth fades.
        if (name === 'sfx' || !(fade > 0)) {
          g.gain.cancelScheduledValues(now);
          g.gain.value = targets[name];
        } else {
          g.gain.cancelScheduledValues(now);
          const cur = g.gain.value;
          g.gain.setValueAtTime(cur, now);
          g.gain.linearRampToValueAtTime(targets[name], now + fade);
        }
      } catch (e) {
        g.gain.value = targets[name];
      }
    });
  };

  /* Temporary music ducking (big explosions, stingers).
   * ms     — total length, 200..4000 (default 1200)
   * amount — music multiplier at the deepest point, 0.1..1 (default 0.55).
   * Ducking lives on its own gain stage, so user volume/mute stays intact. */
  A.duck = function (ms, amount) {
    // Do not schedule a dip on a context that is still locked (first gesture).
    if (!A.ctx || !A._duckGain || !A.musicOn || A.ctx.state !== 'running') return;
    const dur = Math.max(0.2, Math.min(4, (Number(ms) || 1200) / 1000));
    let amt = Number(amount);
    if (!isFinite(amt)) amt = 0.55;
    amt = Math.max(0.1, Math.min(1, amt));
    if (amt >= 1) return;
    const now = A.ctx.currentTime;
    const g = A._duckGain.gain;
    try {
      if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(now);
      else g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(amt, now + 0.08);
      g.setValueAtTime(amt, now + Math.max(0.1, dur - 0.3));
      g.linearRampToValueAtTime(1, now + dur);
    } catch (e) {
      try { g.value = 1; } catch (err) { /* ignore */ }
    }
  };

  A.setEnabled = function (on) {
    A.enabled = !!on;
    A._applyBuses(0.25);
    if (A.enabled && A._wantAmbient && A.ctx) A._startAmbient(A._wantAmbient);
  };

  A.setMusic = function (on) {
    A.musicOn = !!on;
    A._applyBuses(0.35);
    if (A.musicOn && A._wantMusic && A.ctx) A._startMusic(A._wantMusic);
  };

  // volume 0..1 (100% = the new, quieter baseline)
  A.setBusVolume = function (bus, value) {
    if (!(bus in A._vol)) return 0;
    A._vol[bus] = Math.max(0, Math.min(1, Number(value) || 0));
    A._applyBuses(0);
    return A._vol[bus];
  };

  A.getBusVolume = function (bus) {
    return (bus in A._vol) ? A._vol[bus] : 0;
  };

  // Actual bus fader value (without the master stage), useful for diagnostics.
  A.getBusGain = function (bus) {
    const base = BASE_GAIN[bus];
    if (!base) return 0;
    const on = bus === 'music' ? A.musicOn : A.enabled;
    return on ? base * A._vol[bus] : 0;
  };

  A.getMasterGain = function () {
    return MASTER_BASE * OUTPUT_TRIM;
  };

  // Final linear coefficient at the destination: bus fader x master stage.
  // SFX at 100% is 0.65 of the pre-trim value; music/ambient are another
  // 50% lower on top of that (their BASE_GAIN was halved).
  A.getEffectiveGain = function (bus) {
    return A.getBusGain(bus) * A.getMasterGain();
  };

  /* ================= loading ================= */

  function decode(c, arrayBuffer) {
    return new Promise(function (resolve, reject) {
      let done = false;
      const ok = function (b) { if (!done) { done = true; resolve(b); } };
      const bad = function (e) { if (!done) { done = true; reject(e); } };
      try {
        const ret = c.decodeAudioData(arrayBuffer, ok, bad);
        if (ret && typeof ret.then === 'function') ret.then(ok, bad);
      } catch (e) { bad(e); }
    });
  }

  // Try .ogg, then .mp3, then .wav; a file that downloads but cannot be
  // decoded (e.g. Vorbis on older Safari) also falls through to the next one.
  function loadFile(c, base) {
    let oggOk = true;
    try {
      const probe = document.createElement('audio');
      oggOk = probe.canPlayType('audio/ogg; codecs="vorbis"') !== '';
    } catch (e) { oggOk = true; }
    const exts = oggOk ? ['.ogg', '.mp3', '.wav'] : ['.mp3', '.ogg', '.wav'];
    let i = 0;
    function next() {
      if (i >= exts.length) return Promise.reject(new Error('no audio file'));
      const url = BASE + base + exts[i++];
      return fetch(url).then(function (r) {
        if (!r.ok) throw new Error('http ' + r.status);
        return r.arrayBuffer();
      }).then(function (ab) {
        return decode(c, ab);
      }).catch(next);
    }
    return next();
  }

  A.load = function (key) {
    if (A.buffers[key]) return Promise.resolve(A.buffers[key]);
    if (A.loading[key]) return A.loading[key];
    if (A.failed[key]) return Promise.resolve(null);
    const entry = MANIFEST[key] || MUSIC[key] || AMBIENT[key];
    const c = A.ctx || A.ensure();
    if (!entry || !c) return Promise.resolve(null);
    const p = loadFile(c, entry.file)
      .then(function (buf) {
        A.buffers[key] = buf;
        A.loading[key] = null;
        return buf;
      })
      .catch(function () {
        A.failed[key] = true;
        A.loading[key] = null;
        return null;
      });
    A.loading[key] = p;
    return p;
  };

  A.preload = function (names) {
    const seen = {};
    const list = (names || DEFAULT_SFX).filter(function (n) {
      if (!n || seen[n]) return false;
      if (!(MANIFEST[n] || MUSIC[n] || AMBIENT[n])) return false;
      seen[n] = 1;
      return true;
    });
    let i = 0;
    const workers = [];
    const workerCount = A.isLowPower() ? 1 : 3;
    for (let w = 0; w < workerCount; w++) {
      workers.push((function loop() {
        if (i >= list.length) return Promise.resolve();
        const n = list[i++];
        return A.load(n).then(loop);
      })());
    }
    return Promise.all(workers);
  };

  /* ================= one-shots ================= */

  A.play = function (name) {
    if (!A.enabled) return;
    const c = A.ensure();
    if (!c || !A.enabled) return;

    const key = ALIAS[name] || name;
    const e = MANIFEST[key] || MANIFEST.click;
    const now = (window.performance && performance.now ? performance.now() : Date.now()) / 1000;
    const isUi = (key === 'click' || key === 'open' || key === 'close' || key === 'toggle' || key === 'error');
    const low = A.isLowPower();
    // Один тап = один UI-звук, даже если обработчик и делегированный клик
    // сработали почти одновременно.
    if (isUi && now - (A._lastUiAt || -99) < 0.07) return;
    if (e.min && now - (A._last[key] || 0) < e.min) return;
    if (e.voices && (A._active[key] || 0) >= e.voices) return;
    // Шаги/гул юнитов — фоновый слой: на слабом устройстве реже и без
    // переполнения шины SFX.
    if (/_walk$/.test(key)) {
      if (now - (A._lastWalkAt || -99) < (low ? 0.16 : 0.085)) return;
      if (A._live >= (low ? 4 : 8)) return;
    }
    if (A._live >= (low ? 10 : 28)) return;
    A._last[key] = now;
    if (isUi) A._lastUiAt = now;
    if (/_walk$/.test(key)) A._lastWalkAt = now;

    // Frequent explosions -> gently duck the music bed so the mix stays clear.
    if (key === 'boom') {
      const t = now * 1000;
      const booms = A._booms;
      while (booms.length && t - booms[0] > 250) booms.shift();
      booms.push(t);
      if (booms.length >= 2 && t - (A._lastDuckAt || 0) > 800) {
        A._lastDuckAt = t;
        A.duck(1400, 0.55);
      }
    }

    const buf = A.buffers[key];
    A._lastAnyAt = now;
    if (buf) {
      A._startBuffer(key, e, buf);
    } else {
      A._fallback(key);
      A.load(key);
    }
  };

  A._startBuffer = function (key, e, buf) {
    const c = A.ctx;
    if (!c) return;
    try {
      const src = c.createBufferSource();
      src.buffer = buf;
      if (e.rate) src.playbackRate.value = 1 + (Math.random() * 2 - 1) * e.rate;

      const g = c.createGain();
      g.gain.value = e.gain * (0.92 + Math.random() * 0.16);
      src.connect(g);

      let out = g;
      const pan = (e.pan && !A.isLowPower()) ? (Math.random() * 2 - 1) * e.pan : 0;
      if (pan && c.createStereoPanner) {
        const p = c.createStereoPanner();
        p.pan.value = pan;
        g.connect(p);
        out = p;
      }
      out.connect(A.buses.sfx);

      A._active[key] = (A._active[key] || 0) + 1;
      A._live++;
      A._sources.add(src);
      src.onended = function () {
        A._active[key] = Math.max(0, (A._active[key] || 1) - 1);
        A._live = Math.max(0, A._live - 1);
        A._sources.delete(src);
        try { out.disconnect(); } catch (err) { /* ignore */ }
        try { g.disconnect(); } catch (err) { /* ignore */ }
      };
      src.start();
    } catch (err) { /* ignore */ }
  };

  /* ================= music / ambience ================= */

  A.music = function (name) {
    const key = !name ? null
      : name === 'menu' ? 'music_menu'
      : name === 'battle' ? 'music_battle'
      : name;
    if (!key) { A._wantMusic = null; A._stopMusic(1.0); return; }
    if (!MUSIC[key]) return;
    A._wantMusic = key;
    if (!A.musicOn) { A._stopMusic(1.0); return; }
    A._startMusic(key);
  };

  A._startMusic = function (key) {
    A.ensure();
    if (!A.ctx || !A.musicOn) return;
    if (A._musicKey === key && A._musicSrc) return;
    // snap the bus to the saved setting in case it was silent while the
    // volume/mute changed (Chrome can freeze automation on a silent node)
    A._applyBuses(0);
    const oldKey = A._musicKey;
    A._musicKey = key;
    const token = ++A._musicToken;
    if (A._musicSrc) {
      A._fadeStop(A._musicSrc, A._musicGain, 1.2);
      // decoded music is ~25 MB per track; keep only the active loop
      if (oldKey && oldKey !== key) {
        setTimeout(function () {
          if (A._musicKey !== oldKey && A.buffers[oldKey]) delete A.buffers[oldKey];
        }, 1900);
      }
    }
    A._musicSrc = null;
    A._musicGain = null;

    A.load(key).then(function (buf) {
      if (!buf || token !== A._musicToken || A._wantMusic !== key || !A.musicOn) return;
      const c = A.ctx;
      const src = c.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = c.createGain();
      g.gain.value = 0;
      src.connect(g);
      g.connect(A.buses.music);
      src.start();
      const now = c.currentTime;
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(MUSIC[key].gain, now + 1.6);
      A._musicSrc = src;
      A._musicGain = g;
      src.onended = function () {
        if (A._musicSrc === src) { A._musicSrc = null; A._musicGain = null; }
      };
    }).catch(function () { /* stay silent */ });
  };

  A._stopMusic = function (fade) {
    const oldKey = A._musicKey;
    A._musicToken++;
    A._musicKey = null;
    if (A._musicSrc) A._fadeStop(A._musicSrc, A._musicGain, fade == null ? 1.2 : fade);
    A._musicSrc = null;
    A._musicGain = null;
    if (oldKey) {
      setTimeout(function () {
        if (A._musicKey !== oldKey && A.buffers[oldKey]) delete A.buffers[oldKey];
      }, (fade == null ? 1.2 : fade) * 1000 + 700);
    }
  };

  A.ambient = function (name) {
    const key = !name ? null
      : name === 'day' ? 'ambient_day'
      : name;
    if (!key) { A._wantAmbient = null; A._stopAmbient(1.4); return; }
    if (!AMBIENT[key]) return;
    A._wantAmbient = key;
    if (!A.enabled) return;
    A._startAmbient(key);
  };

  A._startAmbient = function (key) {
    A.ensure();
    if (!A.ctx || !A.enabled) return;
    if (A._ambientKey === key && A._ambientSrc) return;
    A._applyBuses(0);
    const oldKey = A._ambientKey;
    A._ambientKey = key;
    const token = ++A._ambientToken;
    if (A._ambientSrc) {
      A._fadeStop(A._ambientSrc, A._ambientGain, 1.6);
      if (oldKey && oldKey !== key) {
        setTimeout(function () {
          if (A._ambientKey !== oldKey && A.buffers[oldKey]) delete A.buffers[oldKey];
        }, 2400);
      }
    }
    A._ambientSrc = null;
    A._ambientGain = null;

    A.load(key).then(function (buf) {
      if (!buf || token !== A._ambientToken || A._wantAmbient !== key || !A.enabled) return;
      const c = A.ctx;
      const src = c.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = c.createGain();
      g.gain.value = 0;
      src.connect(g);
      g.connect(A.buses.ambient);
      src.start();
      const now = c.currentTime;
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(AMBIENT[key].gain, now + 2.0);
      A._ambientSrc = src;
      A._ambientGain = g;
      src.onended = function () {
        if (A._ambientSrc === src) { A._ambientSrc = null; A._ambientGain = null; }
      };
    }).catch(function () { /* stay silent */ });
  };

  A._stopAmbient = function (fade) {
    const oldKey = A._ambientKey;
    A._ambientToken++;
    A._ambientKey = null;
    if (A._ambientSrc) A._fadeStop(A._ambientSrc, A._ambientGain, fade == null ? 1.4 : fade);
    A._ambientSrc = null;
    A._ambientGain = null;
    if (oldKey) {
      setTimeout(function () {
        if (A._ambientKey !== oldKey && A.buffers[oldKey]) delete A.buffers[oldKey];
      }, (fade == null ? 1.4 : fade) * 1000 + 800);
    }
  };

  A._fadeStop = function (src, gain, secs) {
    if (!A.ctx || !src) return;
    const now = A.ctx.currentTime;
    try {
      const g = gain && gain.gain;
      if (g) {
        if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(now);
        else g.cancelScheduledValues(now);
        g.setValueAtTime(g.value, now);
        g.linearRampToValueAtTime(0.0001, now + secs);
      }
      src.stop(now + secs + 0.05);
    } catch (e) { /* ignore */ }
  };

  A.stopAll = function () {
    A._stopMusic(0.25);
    A._stopAmbient(0.25);
    try {
      A._sources.forEach(function (src) {
        try { src.stop(); } catch (e) { /* ignore */ }
      });
      A._sources.clear();
      Object.keys(A._active).forEach(function (k) { A._active[k] = 0; });
      A._live = 0;
    } catch (e) { /* ignore */ }
  };

  A.status = function () {
    return {
      loaded: Object.keys(A.buffers),
      failed: Object.keys(A.failed),
      music: A._musicKey,
      ambient: A._ambientKey,
      enabled: A.enabled,
      musicOn: A.musicOn
    };
  };

  /* Короткий зимний звон (2–3 ноты, оригинальный синтез) для праздничных
     дат: level up / победа / открытие двери-подарка. Уважает sound:false,
     громкость шины SFX и не создаёт AudioContext без пользовательского жеста;
     звучит тише музыки, не чаще раза в ~1.2 с. */
  A._lastChime = -1e9;
  function winterHolidayNow() {
    let now = Date.now();
    try {
      const Ev = Sky.Events;
      if (Ev && typeof Ev.hasConfig === 'function' && Ev.hasConfig()) {
        const st = typeof Ev.state === 'function' ? Ev.state() : null;
        if (st && st.enabled === false) return false;
        if (st && (st.phase === 'disabled' || st.phase === 'ended')) return false;
        if (st && typeof st.now === 'number' && isFinite(st.now)) now = st.now;
      }
    } catch (e) { /* ignore */ }
    return now >= Date.parse('2026-12-18T00:00:00+03:00') &&
      now <= Date.parse('2027-01-14T23:59:59.999+03:00');
  }
  A.winterChime = function () {
    if (!A.enabled) return false;
    const c = A.ctx;
    if (!c || c.state !== 'running') return false; // только после жеста/разблокировки
    if (A.buses && A.buses.sfx && A.getEffectiveGain && A.getEffectiveGain('sfx') <= 0) return false;
    if (!winterHolidayNow()) return false;
    const now = (window.performance && performance.now ? performance.now() : Date.now());
    if (now - (A._lastChime || 0) < 1200) return false;
    A._lastChime = now;
    // Тихий «ледяной» колокольчик: три ноты вверх + обертоны, без чужой мелодии.
    const notes = [
      { f: 1046.50, d: 0.00, dur: 0.55, g: 0.062 },
      { f: 1396.91, d: 0.11, dur: 0.60, g: 0.052 },
      { f: 1760.00, d: 0.22, dur: 0.78, g: 0.046 }
    ];
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      fbTone(n.f, n.dur, 'sine', n.g, null, n.d, 0.34);
      fbTone(n.f * 2.004, n.dur * 0.55, 'triangle', n.g * 0.22, null, n.d, 0.42);
    }
    return true;
  };

  /* ================= procedural fallback =================
   * Small, warm, layered synth voices.  They are only used until the
   * corresponding file is decoded (or when the files are unavailable).
   */

  function fbTone(freq, dur, type, gain, slideTo, delay, send) {
    const c = A.ctx;
    if (!c) return;
    const t = c.currentTime + (delay || 0);
    try {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(Math.max(20, freq), t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      const peak = Math.max(0.0003, gain);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + Math.min(0.012, dur * 0.25));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(A.buses.sfx);
      if (send && A.revSend && !A.isLowPower()) {
        const s = c.createGain();
        s.gain.value = send;
        g.connect(s);
        s.connect(A.revSend);
      }
      o.start(t);
      o.stop(t + dur + 0.03);
    } catch (e) { /* ignore */ }
  }

  function fbNoise(dur, gain, freq, type, delay, send, q) {
    const c = A.ctx;
    if (!c || !A.noise) return;
    const t = c.currentTime + (delay || 0);
    try {
      const src = c.createBufferSource();
      src.buffer = A.noise;
      src.loop = true;
      const f = c.createBiquadFilter();
      f.type = type || 'lowpass';
      f.frequency.value = Math.max(80, Math.min(freq || 900, c.sampleRate * 0.45));
      if (q) f.Q.value = q;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0003, gain), t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f);
      f.connect(g);
      g.connect(A.buses.sfx);
      if (send && A.revSend && !A.isLowPower()) {
        const s = c.createGain();
        s.gain.value = send;
        g.connect(s);
        s.connect(A.revSend);
      }
      src.start(t, Math.random() * 0.8);
      src.stop(t + dur + 0.02);
    } catch (e) { /* ignore */ }
  }

  function fbSeq(notes, step, type, gain, send) {
    notes.forEach(function (f, i) {
      fbTone(f, 0.22, type, gain, null, i * step, send);
    });
  }

  A._fallback = function (name) {
    if (!A.ctx) return;
    let n = ALIAS[name] || name;
    // Per-unit fallback: walk = soft step, spawn = short rising chord,
    // attack = shared synth of the unit's old sound family.
    const um = /^u_([a-z0-9_]+)_(walk|attack|spawn)$/.exec(n);
    if (um) {
      const part = um[2];
      if (part === 'walk') {
        fbNoise(0.05, 0.06, 1300, 'bandpass', 0, 0.04, 1.2);
        fbTone(170, 0.06, 'sine', 0.055, 115, 0, 0.04);
        return;
      }
      if (part === 'spawn') {
        fbSeq([392, 523, 659, 784], 0.055, 'triangle', 0.11, 0.24);
        return;
      }
      n = UNIT_SFX_FAMILY[um[1]] || 'hit';
    }
    switch (n) {
      case 'click':
        fbNoise(0.03, 0.10, 2000, 'bandpass', 0, 0.05, 1.8);
        fbTone(760, 0.06, 'triangle', 0.12, 640, 0, 0.05);
        break;
      case 'open':
        fbTone(360, 0.22, 'triangle', 0.13, 720, 0, 0.20);
        fbNoise(0.20, 0.06, 1600, 'bandpass', 0, 0.16, 0.8);
        break;
      case 'close':
        fbTone(620, 0.18, 'triangle', 0.13, 300, 0, 0.15);
        fbNoise(0.12, 0.06, 900, 'lowpass', 0, 0.10, 0.8);
        break;
      case 'toggle':
        fbTone(620, 0.07, 'sine', 0.13, 0, 0.00, 0.10);
        fbTone(930, 0.10, 'sine', 0.12, 0, 0.075, 0.10);
        break;
      case 'error':
        fbTone(392, 0.16, 'sine', 0.14, 360, 0.00, 0.20);
        fbTone(311, 0.18, 'sine', 0.12, 290, 0.14, 0.20);
        break;
      case 'coin':
        fbTone(1046, 0.10, 'triangle', 0.13, 0, 0.00, 0.16);
        fbTone(1568, 0.16, 'triangle', 0.11, 0, 0.055, 0.18);
        break;
      case 'ether':
        fbTone(900, 0.16, 'sine', 0.15, 280, 0, 0.22);
        fbTone(640, 0.10, 'sine', 0.10, 780, 0.10, 0.22);
        break;
      case 'gem':
        fbSeq([1318, 1760, 2637], 0.06, 'sine', 0.09, 0.28);
        fbNoise(0.30, 0.03, 7000, 'highpass', 0, 0.18, 0.7);
        break;
      case 'full':
        fbTone(150, 0.18, 'sine', 0.16, 70, 0, 0.12);
        fbNoise(0.08, 0.10, 1300, 'bandpass', 0.02, 0.08, 1.2);
        fbTone(880, 0.05, 'triangle', 0.06, 0, 0.18, 0.10);
        break;
      case 'place':
        fbTone(140, 0.16, 'sine', 0.16, 60, 0, 0.12);
        fbNoise(0.14, 0.10, 1200, 'lowpass', 0, 0.10, 0.7);
        break;
      case 'build_start':
        fbNoise(0.05, 0.12, 1500, 'bandpass', 0.00, 0.06, 1.2);
        fbNoise(0.05, 0.12, 1500, 'bandpass', 0.16, 0.06, 1.2);
        fbTone(190, 0.12, 'triangle', 0.10, 150, 0.16, 0.08);
        break;
      case 'build_done':
        fbSeq([523, 659, 784, 1046], 0.10, 'triangle', 0.10, 0.22);
        break;
      case 'upgrade':
        fbSeq([392, 523, 659, 784], 0.12, 'triangle', 0.09, 0.26);
        break;
      case 'deploy':
        fbNoise(0.18, 0.08, 1400, 'bandpass', 0, 0.16, 0.8);
        fbTone(300, 0.12, 'sine', 0.13, 560, 0, 0.10);
        break;
      case 'yadrostrel':
        fbTone(100, 0.28, 'sine', 0.22, 40, 0, 0.18);
        fbNoise(0.12, 0.20, 1600, 'lowpass', 0, 0.14, 0.7);
        break;
      case 'arrow':
        fbNoise(0.10, 0.10, 3000, 'bandpass', 0, 0.08, 1.4);
        fbTone(200, 0.06, 'triangle', 0.08, 140, 0, 0.06);
        break;
      case 'magic':
        fbTone(523, 0.55, 'sine', 0.09, 700, 0.00, 0.32);
        fbTone(784, 0.50, 'sine', 0.07, 1040, 0.08, 0.34);
        fbNoise(0.45, 0.04, 6500, 'highpass', 0.05, 0.20, 0.7);
        break;
      case 'boom':
        fbTone(80, 0.45, 'sine', 0.24, 34, 0, 0.20);
        fbNoise(0.38, 0.20, 700, 'lowpass', 0, 0.20, 0.6);
        fbNoise(0.08, 0.08, 2200, 'bandpass', 0, 0.10, 0.8);
        break;
      case 'hit':
        fbTone(180, 0.10, 'sine', 0.15, 110, 0, 0.06);
        fbNoise(0.06, 0.12, 1700, 'bandpass', 0, 0.06, 1.0);
        break;
      case 'wall_break':
        fbNoise(0.30, 0.16, 1800, 'lowpass', 0, 0.18, 0.7);
        fbTone(70, 0.30, 'sine', 0.18, 45, 0, 0.14);
        [0.08, 0.16, 0.25].forEach(function (d) {
          fbNoise(0.03, 0.07, 900 + Math.random() * 900, 'bandpass', d, 0.08, 1.5);
        });
        break;
      case 'lightning_rod':
        fbTone(220, 0.30, 'sawtooth', 0.07, 260, 0, 0.12);
        fbNoise(0.16, 0.09, 2400, 'bandpass', 0, 0.10, 1.2);
        break;
      case 'sword':
        fbNoise(0.11, 0.14, 2800, 'bandpass', 0, 0.10, 1.4);
        fbTone(1300, 0.10, 'triangle', 0.07, 760, 0, 0.12);
        break;
      case 'bow':
        fbNoise(0.09, 0.10, 2400, 'bandpass', 0, 0.08, 1.4);
        fbTone(210, 0.09, 'triangle', 0.10, 150, 0, 0.08);
        break;
      case 'staff':
        fbTone(784, 0.28, 'sine', 0.08, 1040, 0, 0.28);
        fbTone(1175, 0.34, 'sine', 0.06, 1568, 0.05, 0.30);
        break;
      case 'heal':
        fbSeq([784, 988, 1175, 1568], 0.09, 'sine', 0.08, 0.30);
        break;
      case 'golem':
      case 'giant':
        fbTone(72, 0.42, 'sine', 0.24, 32, 0, 0.18);
        fbNoise(0.20, 0.14, 600, 'lowpass', 0, 0.14, 0.6);
        break;
      case 'dragon':
      case 'beast':
        fbTone(90, 0.38, 'sawtooth', 0.08, 55, 0, 0.14);
        fbNoise(0.30, 0.10, 700, 'lowpass', 0, 0.14, 0.7);
        break;
      case 'cavalry':
        fbNoise(0.10, 0.12, 1100, 'lowpass', 0, 0.08, 0.8);
        fbTone(240, 0.12, 'sine', 0.10, 150, 0.10, 0.08);
        break;
      case 'pick':
        fbTone(1180, 0.08, 'triangle', 0.10, 820, 0, 0.14);
        fbNoise(0.04, 0.08, 3200, 'bandpass', 0, 0.08, 1.6);
        break;
      case 'horn':
        fbTone(233, 0.55, 'sawtooth', 0.06, 0, 0, 0.24);
        fbTone(349, 0.55, 'triangle', 0.07, 0, 0.04, 0.24);
        break;
      case 'spirit':
        fbSeq([1046, 1397, 880, 698], 0.07, 'triangle', 0.07, 0.22);
        break;
      case 'frost':
        fbSeq([1568, 1318, 1046, 880], 0.08, 'sine', 0.08, 0.30);
        break;
      case 'star':
        fbSeq([1046, 1318, 1568, 2093], 0.09, 'sine', 0.08, 0.30);
        break;
      case 'quest':
        fbSeq([659, 880, 1318], 0.10, 'triangle', 0.10, 0.24);
        break;
      case 'levelup':
        fbSeq([523, 659, 784, 1046, 1318], 0.10, 'triangle', 0.09, 0.28);
        break;
      case 'win':
        fbSeq([523, 659, 784, 1046, 1318, 1568], 0.11, 'triangle', 0.08, 0.26);
        break;
      case 'lose':
        fbSeq([392, 349, 311, 262], 0.16, 'sine', 0.10, 0.28);
        break;
      default:
        fbTone(520, 0.07, 'sine', 0.10, 0, 0, 0.08);
    }
  };

  /* ================= scene + unlock plumbing ================= */

  if (Sky.Bus && typeof Sky.Bus.on === 'function') {
    Sky.Bus.on('game:changed', function () {
      A.syncSettings();
    });
    Sky.Bus.on('scene:changed', function (name) {
      A.syncSettings();
      if (name === 'battle') {
        A.music('battle');
        A.ambient(null);
        A.preload(battlePreloadList());
      } else if (name === 'village') {
        A.music('menu');
        A.ambient('day');
        A.preload(PRELOAD_VILLAGE);
      }
    });
  }

  function unlock() {
    A.ensure();
    if (A.ctx && A.ctx.state === 'suspended') A.ctx.resume().catch(function () {});
    if (!A._unlocked) {
      A._unlocked = true;
      // warm only the common UI/economy effects; battle/music load per scene
      setTimeout(function () { A.preload(PRELOAD_CORE); }, 350);
    }
  }

  ['pointerdown', 'touchstart', 'keydown'].forEach(function (ev) {
    window.addEventListener(ev, unlock, { passive: true });
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', function () {
      if (!A.ctx) return;
      if (document.hidden) {
        // keep the graph silent while suspended
        A.ctx.suspend().catch(function () {});
      } else {
        A.ctx.resume().catch(function () {});
      }
    });
  }

  /* Явная остановка/возобновление звука для VKWebAppViewHide/Restore.
     visibilitychange уже обрабатывается ниже; это дополнение для ВК. */
  A.suspend = function () {
    if (A.ctx && A.ctx.state === 'running') A.ctx.suspend().catch(function () {});
  };

  A.resume = function () {
    if (A.ctx && A.ctx.state === 'suspended') A.ctx.resume().catch(function () {});
  };

  // Глобальный отклик на нажатие элементов управления (фаза перехвата):
  // запоминаем время ДО обработчиков кнопки, а сам клик играем в setTimeout(0),
  // только если обработчик не проиграл свой звук. Это исключает двойные и
  // тройные клики даже при подтормаживании таймеров на слабом устройстве.
  if (typeof document !== 'undefined') {
    const BTN_SEL = 'button, [role="button"], .btn, .tab, .hud-btn, a[href], input[type="checkbox"], input[type="radio"]';
    document.addEventListener('click', function (ev) {
      try {
        const t = ev.target;
        const el = t && t.closest ? t.closest(BTN_SEL) : null;
        if (!el) return;
        if (el.disabled || el.getAttribute('aria-disabled') === 'true') return;
        const custom = el.getAttribute('data-sfx');
        if (custom === 'none') return;
        const before = A._lastAnyAt || -99;
        const nowS = (window.performance && performance.now ? performance.now() : Date.now()) / 1000;
        if (nowS - before < 0.09) return;
        setTimeout(function () {
          if ((A._lastAnyAt || -99) <= before + 1e-6) A.play(custom || 'click');
        }, 0);
      } catch (e) { /* ignore */ }
    }, true);
  }

  window.Sky.Audio = A;
})();
