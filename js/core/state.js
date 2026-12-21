/* Состояние игры, экономика, сохранение */
(function () {
  window.Sky = window.Sky || {};
  const C = Sky.Config;

  /* ================= локальное хранилище: квоты и резерв =================
     localStorage ограничен (~5 МБ). Сейв с аватаром, бэкапы и конфликтные
     архивы могут упереться в квоту, поэтому:
       - старые бэкапы/архивы ротируются (свежие важнее);
       - при QuotaExceededError освобождаем место и повторяем запись;
       - если всё равно не влезает — пишем в IndexedDB (асинхронно), а на
         старте поднимаем оттуда более свежую копию;
       - если не удалось никуда — явный статус save:error для UI.
     Модуль самодостаточен (state.js подключается в тестах без доп. файлов). */
  const SAVE_BACKUP_PREFIX = 'skyname_save_backup_';
  const BACKUP_INDEX_KEY = 'skyname_local_backup_index_v1';
  const CLOUD_CONFLICT_ARCHIVE_KEY = 'skyname_cloud_conflict_archive_v1';
  const CLOUD_CONFLICT_PREV_KEY = 'skyname_cloud_conflict_prev_v1';
  const CLOUD_IMPORT_PREV_KEY = 'skyname_cloud_backup_before_import_prev_v1';
  const MAX_SAVE_BACKUPS = 3;
  const IDB_NAME = 'skyname_local_fallback_v1';
  const IDB_STORE = 'saves';

  let lastBackupTs = 0;

  function storageObj() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
      if (typeof window !== 'undefined' && window && window.localStorage) return window.localStorage;
    } catch (e) { /* private mode / SecurityError */ }
    return null;
  }

  function isQuotaError(e) {
    if (!e) return false;
    try {
      const name = String(e.name || '');
      const msg = String(e.message || '');
      if (/quota/i.test(name) || /quota/i.test(msg)) return true;
      const code = Number(e.code || e.number || 0);
      if (code === 22 || code === 1014 || code === 1013) return true;
    } catch (err) { /* ignore */ }
    return false;
  }

  function lsRead(key) {
    try {
      const s = storageObj();
      if (!s) return '';
      const v = s.getItem(key);
      return v == null ? '' : String(v);
    } catch (e) { return ''; }
  }

  function lsRemove(key) {
    try {
      const s = storageObj();
      if (s && typeof s.removeItem === 'function') s.removeItem(key);
    } catch (e) { /* ignore */ }
  }

  function readBackupIndex() {
    const raw = lsRead(BACKUP_INDEX_KEY);
    if (!raw) return [];
    try {
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr.filter(function (k) { return typeof k === 'string' && k; }) : [];
    } catch (e) { return []; }
  }

  function writeBackupIndex(keys) {
    try {
      const s = storageObj();
      if (!s) return;
      const list = (keys || []).filter(function (k, i, a) { return k && a.indexOf(k) === i; });
      if (list.length) s.setItem(BACKUP_INDEX_KEY, JSON.stringify(list));
      else s.removeItem(BACKUP_INDEX_KEY);
    } catch (e) { /* индекс — лишь подсказка для ротации */ }
  }

  function lsAllKeys() {
    const out = [];
    const seen = {};
    const add = function (k) {
      if (typeof k !== 'string' || !k || seen[k]) return;
      seen[k] = 1;
      out.push(k);
    };
    const s = storageObj();
    if (s) {
      try {
        if (typeof s.length === 'number' && typeof s.key === 'function') {
          for (let i = 0; i < s.length; i++) add(s.key(i));
        }
      } catch (e) { /* ignore */ }
    }
    try {
      readBackupIndex().forEach(function (k) {
        if (!s) { add(k); return; }
        try { if (s.getItem(k) != null) add(k); } catch (e) { add(k); }
      });
    } catch (e) { /* ignore */ }
    return out;
  }

  function backupSortDesc(a, b) {
    const ta = Number(a.slice(SAVE_BACKUP_PREFIX.length)) || 0;
    const tb = Number(b.slice(SAVE_BACKUP_PREFIX.length)) || 0;
    if (tb !== ta) return tb - ta;
    return a < b ? 1 : (a > b ? -1 : 0);
  }

  function backupKeysDesc() {
    return lsAllKeys().filter(function (k) {
      return k.indexOf(SAVE_BACKUP_PREFIX) === 0;
    }).sort(backupSortDesc);
  }

  function syncBackupIndex() {
    try { writeBackupIndex(backupKeysDesc()); } catch (e) { /* ignore */ }
  }

  /* Удаляем самый старый бэкап (кроме keepKey), чтобы освободить место. */
  function dropOldestBackup(keepKey) {
    const list = backupKeysDesc().filter(function (k) { return k !== keepKey; });
    if (!list.length) return false;
    lsRemove(list[list.length - 1]);
    syncBackupIndex();
    return true;
  }

  /* Сжимаем конфликтный архив на одну самую старую запись. */
  function shrinkConflictArchive(keepKey) {
    if (keepKey === CLOUD_CONFLICT_ARCHIVE_KEY) return false;
    const raw = lsRead(CLOUD_CONFLICT_ARCHIVE_KEY);
    if (!raw) return false;
    try {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr) && arr.length > 1) {
        arr.shift();
        try {
          const s = storageObj();
          if (s) {
            s.setItem(CLOUD_CONFLICT_ARCHIVE_KEY, JSON.stringify(arr));
            return true;
          }
        } catch (e) { /* не влезло — уберём целиком ниже */ }
      }
    } catch (e) { /* битый архив — удалим */ }
    lsRemove(CLOUD_CONFLICT_ARCHIVE_KEY);
    return true;
  }

  /* Один шаг освобождения места. Никогда не трогает keepKey и чужие
     рабочие ключи (креды облака, согласие 12+, настройки PWA). */
  function freeOneSlot(keepKey) {
    if (dropOldestBackup(keepKey)) return true;
    if (shrinkConflictArchive(keepKey)) return true;
    const candidates = [
      CLOUD_CONFLICT_PREV_KEY, CLOUD_IMPORT_PREV_KEY, CLOUD_CONFLICT_ARCHIVE_KEY,
      BACKUP_INDEX_KEY
    ];
    for (let i = 0; i < candidates.length; i++) {
      const k = candidates[i];
      if (k === keepKey) continue;
      if (lsRead(k)) { lsRemove(k); return true; }
    }
    return false;
  }

  /* Квота-safe запись. Возвращает { ok, pruned, error, quota }. */
  function lsSetSafe(key, value) {
    const s = storageObj();
    if (!s) return { ok: false, pruned: false, error: 'no_storage', quota: false };
    value = String(value);
    const trySet = function () {
      try { s.setItem(key, value); return null; }
      catch (e) { return e; }
    };
    let err = trySet();
    if (!err) return { ok: true, pruned: false, error: null, quota: false };
    if (!isQuotaError(err)) {
      return { ok: false, pruned: false, error: err, quota: false };
    }
    let pruned = false;
    for (let i = 0; i < 64 && err; i++) {
      if (!freeOneSlot(key)) break;
      pruned = true;
      err = trySet();
    }
    if (!err) return { ok: true, pruned: pruned, error: null, quota: false };
    return { ok: false, pruned: pruned, error: err, quota: isQuotaError(err) };
  }

  /* Ротация локальных бэкапов: оставляем только самые свежие. */
  function pruneBackups(keepKey, max) {
    const limit = Math.max(1, Math.floor(Number(max) || MAX_SAVE_BACKUPS));
    const all = backupKeysDesc();
    const keep = [];
    if (keepKey && keepKey.indexOf(SAVE_BACKUP_PREFIX) === 0 && all.indexOf(keepKey) >= 0) {
      keep.push(keepKey);
    }
    for (let i = 0; i < all.length && keep.length < limit; i++) {
      if (all[i] !== keepKey) keep.push(all[i]);
    }
    for (let i = 0; i < all.length; i++) {
      if (keep.indexOf(all[i]) < 0) lsRemove(all[i]);
    }
    writeBackupIndex(keep);
    return keep;
  }

  /* ---------- IndexedDB fallback ---------- */
  let idbCache = null;
  function idbFactory() {
    try {
      if (typeof indexedDB !== 'undefined' && indexedDB) return indexedDB;
      if (typeof window !== 'undefined' && window && window.indexedDB) return window.indexedDB;
    } catch (e) { /* ignore */ }
    return null;
  }

  function idbAvailable() {
    const f = idbFactory();
    return !!(f && typeof f.open === 'function');
  }

  function idbOpen() {
    if (idbCache) return idbCache;
    const factory = idbFactory();
    if (!factory || typeof factory.open !== 'function') {
      return Promise.reject(new Error('no_indexeddb'));
    }
    idbCache = new Promise(function (resolve, reject) {
      let req;
      try { req = factory.open(IDB_NAME, 1); }
      catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        try {
          const db = req.result;
          if (db && !db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE, { keyPath: 'key' });
          }
        } catch (e) { /* ignore */ }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('idb_open_failed')); };
    }).catch(function (err) { idbCache = null; throw err; });
    return idbCache;
  }

  function idbTx(mode, exec) {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        let tx;
        try { tx = db.transaction(IDB_STORE, mode); }
        catch (e) { reject(e); return; }
        let req = null;
        try {
          const store = tx.objectStore(IDB_STORE);
          req = exec(store);
        } catch (e) { reject(e); return; }
        let result;
        let done = false;
        const ok = function () { if (done) return; done = true; resolve(result); };
        const bad = function (e) { if (done) return; done = true; reject(e || new Error('idb_tx_failed')); };
        if (req) {
          req.onsuccess = function () { result = req.result; };
          req.onerror = function () { bad(req.error); };
        }
        tx.oncomplete = ok;
        tx.onerror = function () { bad(tx.error); };
        tx.onabort = function () { bad(tx.error || new Error('idb_abort')); };
      });
    }).catch(function (err) { idbCache = null; throw err; });
  }

  function idbPut(key, raw) {
    const rec = { key: String(key), raw: String(raw), at: Date.now() };
    return idbTx('readwrite', function (store) { return store.put(rec); })
      .then(function () { return rec; });
  }

  function idbGet(key) {
    return idbTx('readonly', function (store) { return store.get(String(key)); })
      .then(function (rec) {
        if (!rec || typeof rec !== 'object' || typeof rec.raw !== 'string') return null;
        return rec;
      });
  }

  function idbRemove(key) {
    return idbTx('readwrite', function (store) { return store.delete(String(key)); })
      .then(function () { return true; }, function () { return false; });
  }

  const SaveStore = {
    SAVE_BACKUP_PREFIX: SAVE_BACKUP_PREFIX,
    MAX_SAVE_BACKUPS: MAX_SAVE_BACKUPS,
    CONFLICT_ARCHIVE_KEY: CLOUD_CONFLICT_ARCHIVE_KEY,
    isQuotaError: isQuotaError,
    keys: lsAllKeys,
    get: lsRead,
    remove: lsRemove,
    setLocal: lsSetSafe,
    pruneBackups: pruneBackups,
    backupKeys: backupKeysDesc,
    nextBackupTimestamp: function () {
      const now = Date.now();
      lastBackupTs = now > lastBackupTs ? now : lastBackupTs + 1;
      return lastBackupTs;
    },
    idbAvailable: idbAvailable,
    putFallback: idbPut,
    getFallback: idbGet,
    removeFallback: idbRemove
  };
  Sky.SaveStore = Sky.SaveStore || SaveStore;

  function syncQualitySetting(v) {
    try {
      if (Sky.Quality && typeof Sky.Quality.setSetting === 'function') Sky.Quality.setSetting(v);
    } catch (e) { /* модуль качества необязателен */ }
  }

  /* Онлайн-экономика: серверные claim-начисления доступны только когда
     Sky.Economy загружен, облако авторизовано и мы не в офлайн-паузе.
     В тестах/офлайне всегда false → работает прежний синхронный код. */
  function economyOnline() {
    try {
      const E = Sky.Economy;
      return !!(E && typeof E.ready === 'function' && typeof E.tryClaim === 'function' && E.ready());
    } catch (e) { return false; }
  }

  function economyErrorText(res) {
    try {
      const E = Sky.Economy;
      if (E && typeof E.errorText === 'function') return E.errorText(res && res.error);
    } catch (e) { /* ignore */ }
    const code = res && res.error;
    if (code === 'not_eligible') return 'Награда ещё не готова';
    if (code === 'offline' || code === 'server_error') return 'Нет связи с сервером';
    return 'Не удалось получить награду';
  }

  function scheduleEconomySave() {
    try { if (Sky.State && typeof Sky.State.scheduleSave === 'function') Sky.State.scheduleSave(); } catch (e) { /* ignore */ }
  }

  // препятствия: время уборки и респавн
  const OBSTACLE_SECONDS = { bush: 6, flower: 6, mushroom: 8, rock: 12, stump: 15 };
  const OBSTACLE_KINDS = Object.keys(OBSTACLE_SECONDS);
  const OBSTACLE_MAX = 30;
  const OBSTACLE_PERIOD = 8 * 3600 * 1000;

  // «Журнал бурь»: только реальные нападения.
  // Автогенерации фейковых бурь нет: отчёты добавляет recordDefense()
  // (или checkRaids({force:true}) в тестах).
  const DEFENSE_PERIOD = 8 * 3600 * 1000;
  const DEFENSE_LOG_MAX = 20;
  // Бури открываются со 2-й Цитадели.
  const DEFENSE_UNLOCK_TH = 2;
  // журнал боёв: только итоги, без реплеев
  const ATTACK_LOG_MAX = 30;
  const SHIELD_HOURS = 4;
  /* Удержание: ежедневный приз входа (недельный цикл 7 дней), возврат,
     первая неделя. Заморозки нет: пропуск дня сбрасывает цикл на день 1. */
  const RET_DAY_MS = 24 * 3600 * 1000;
  const RET_MSK_OFFSET_MS = 3 * 3600 * 1000;
  const RET_RETURN_MIN_MS = 3 * RET_DAY_MS;
  const RET_RETURN_COOLDOWN_MS = 30 * RET_DAY_MS;
  const RET_RETURN_META_WINDOW_MS = 7 * RET_DAY_MS;
  const RET_RETURN_SHIELD_HOURS = 4;
  const RET_DAILY_PRIZE_DAYS = [
    { day: 1, gems: 1, goldPct: 5, elixirPct: 5 },
    { day: 2, gems: 1, goldPct: 6, elixirPct: 6 },
    { day: 3, gems: 2, goldPct: 8, elixirPct: 8 },
    { day: 4, gems: 3, goldPct: 10, elixirPct: 10 },
    { day: 5, gems: 4, goldPct: 11, elixirPct: 11 },
    { day: 6, gems: 7, goldPct: 13, elixirPct: 13 },
    { day: 7, gems: 10, goldPct: 15, elixirPct: 15 }
  ];

  function retEconomyNow() {
    try {
      if (Sky.Economy && typeof Sky.Economy.now === 'function') {
        const n = Number(Sky.Economy.now());
        if (Number.isFinite(n)) return n;
      }
    } catch (e) { /* fallback */ }
    return Date.now();
  }
  const RET_RETURN_REWARD = { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 15 };
  const RET_RETURN_COSMETIC = { kind: 'badge', id: 'badge_returner', title: 'Возвращенец' };
  const RET_RETURN_QUESTS = [
    { id: 'collect', title: 'Собери 300 ресурсов', desc: 'Собирай золото и эфир из жил и коллекторов',
      stat: 'collected', goal: 300, reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 7 } },
    { id: 'train', title: 'Обучи 3 войска', desc: 'Тренируй войска в Тренировочном дворе',
      stat: 'troopsTrained', goal: 3, reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 7 } },
    { id: 'win', title: 'Победи в 1 бою', desc: 'Получи хотя бы одну звезду в бою',
      stat: 'wins', goal: 1, reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 10 } }
  ];
  const RET_ONBOARD_STEPS = [
    { n: 1, id: 'collect', title: 'Собери 200 ресурсов', desc: 'Собирай золото и эфир из жил и коллекторов',
      icon: 'gold', stat: 'collected', goal: 200, reward: { gems: 2, xp: 5 } },
    { n: 2, id: 'train', title: 'Обучи 3 войск', desc: 'Тренируй войска в Тренировочном дворе',
      icon: 'shield', stat: 'troopsTrained', goal: 3, reward: { gems: 2, xp: 5 } },
    { n: 3, id: 'battle', title: 'Проведи 1 бой', desc: 'Начни бой на Арене или в Походе',
      icon: 'swords', stat: 'attacks', goal: 1, reward: { gems: 2, xp: 7 } },
    { n: 4, id: 'build', title: 'Улучши здание или Цитадель', desc: 'Подними уровень любого здания',
      icon: 'hammer', stat: 'buildLevels', goal: 1, reward: { gems: 2, xp: 7 } },
    { n: 5, id: 'win', title: 'Победи в 1 бою', desc: 'Получи хотя бы одну звезду в бою',
      icon: 'swords', stat: 'wins', goal: 1, reward: { gems: 2, xp: 7 } },
    { n: 6, id: 'task', title: 'Выполни дело Совета или Приказ', desc: 'Забери награду за дело Совета или Приказ дня',
      icon: 'quest', stat: 'tasks', goal: 1, reward: { gems: 2, xp: 10 } },
    { n: 7, id: 'battle2', title: 'Проведи ещё 2 боя', desc: 'Закрепи первый шаг двумя боями',
      icon: 'swords', stat: 'attacks', goal: 2, reward: { gems: 2, xp: 12 } }
  ];

  function retMskDayKey(ms) {
    const n = Number.isFinite(Number(ms)) ? Number(ms) : Date.now();
    return new Date(n + RET_MSK_OFFSET_MS).toISOString().slice(0, 10);
  }
  function retDayMs(dayKey) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dayKey || ''))) return NaN;
    const t = Date.parse(String(dayKey) + 'T00:00:00+03:00');
    if (!Number.isFinite(t)) return NaN;
    return retMskDayKey(t) === String(dayKey) ? t : NaN;
  }
  function retDiffDays(a, b) {
    const ta = retDayMs(a), tb = retDayMs(b);
    if (!Number.isFinite(ta) || !Number.isFinite(tb)) return NaN;
    return Math.round((tb - ta) / RET_DAY_MS);
  }
  function retCleanReward(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const out = {};
    for (const k of ['gems', 'gold', 'elixir', 'dark', 'xp']) {
      const n = Number(src[k]);
      out[k] = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    }
    return out;
  }
  function retCopyReward(reward) {
    const out = retCleanReward(reward);
    return out;
  }
  const DEFENSE_WEIGHT = {
    yadrostrel: 10, arbalest_tower: 11, rock_thrower: 12, sky_shield: 12,
    charodey_tower: 14, windmill: 10, lightning_rod: 14,
    bomb_thrower: 14, ballista: 16, sun_lighthouse: 18, eagle: 20
  };

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* 32 hex-символа — постоянный id игрока для веб-платежей (Prodamus). */
  function newPlayerId() {
    try {
      const c = typeof crypto !== 'undefined' ? crypto : null;
      if (c && typeof c.getRandomValues === 'function') {
        const bytes = new Uint8Array(16);
        c.getRandomValues(bytes);
        let out = '';
        for (let i = 0; i < bytes.length; i++) {
          out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
        }
        return out;
      }
    } catch (e) { /* fallback ниже */ }
    let out = '';
    for (let i = 0; i < 32; i++) {
      out += '0123456789abcdef'[Math.floor(Math.random() * 16)];
    }
    return out;
  }

  const S = {
    game: null,
    _saveTimer: null,
    _lastTick: 0,
    _dirty: false,
    _localSave: {
      ok: true, storage: 'localStorage', fallback: false, pending: false,
      error: '', message: '', at: 0
    },
    _saveErrorNotified: false,
    _hadFallback: false,
    _fallbackSeq: 0,
    _localSavePromise: null,
    _fallbackChain: null,

    /* ================= жизненный цикл ================= */
    init(preloadRaw) {
      /* preloadRaw — серверный сейв, уже полученный при старте.
         Он имеет приоритет над локальным кэшем. */
      this._preloadRaw = typeof preloadRaw === 'string' ? preloadRaw : null;
      this.load();
      setInterval(() => this.tick(), 1000);
      setInterval(() => this.metaTick(), 15000);
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this._dirty) this.save();
      });
      if (typeof window !== 'undefined' && window && typeof window.addEventListener === 'function') {
        window.addEventListener('pagehide', () => {
          if (this._dirty) this.save();
        });
      }
      try {
        if (Sky.Economy && typeof Sky.Economy.init === 'function') Sky.Economy.init();
      } catch (e) { /* экономика необязательна */ }
    },

    newGame() {
      const now = Date.now();
      const defaultName = (Sky.Names && typeof Sky.Names.randomPlayerName === 'function')
        ? Sky.Names.randomPlayerName()
        : ((Sky.SaveSchema && typeof Sky.SaveSchema.defaultPlayerName === 'function')
          ? Sky.SaveSchema.defaultPlayerName()
          : 'Игрок' + (1000000000 + Math.floor(Math.random() * 9000000000)));
      const g = {
        v: C.VERSION,
        name: defaultName,
        // id игрока для веб-платежей: генерируется один раз и живёт в сейве
        playerId: newPlayerId(),
        avatar: '',
        nameSet: true,
        nameEdits: 0,
        namePromptDone: false,
        createdAt: now,
        lastSeen: now,
        nextUid: 1,
        resources: { gold: 1000, elixir: 1000, dark: 0, gems: 100 },
        xp: 0,
        xpAwards: {},
        builders: 2,
        lastDaily: 0,
        lastAd: 0,
        adDay: '',
        adCount: 0,
        obstacles: [],
        lastObstacle: now,
        buildings: [],
        army: {},
        training: [],
        heroes: {},
        spells: {},
        spellQueue: [],
        research: { levels: {}, spells: { levels: {}, migrated: true }, job: null },
        trophies: 0,
        attackLog: [],
        shieldUntil: 0,
        // журнал бурь (асинхронная оборона)
        defenseLog: [],
        lastRaid: now,
        defenseStars: 0,
        raidsRepelled: 0,
        raidSeq: 0,
        raidPending: false,
        stats: {
          attacks: 0, wins: 0, stars: 0, lootGold: 0, lootElixir: 0,
          collected: 0, spellsUsed: 0, troopsTrained: 0, obstacles: 0,
          defenses: 0, buildersBought: 0
        },
        achievements: {},
        // купленные заказы ВК: order_id → время начисления (анти-дубль)
        gemOrders: {},
        presets: [null, null, null],
        daily: null,
        dailyOrder: null,
        rewardLedger: {},
        dailyPrize: { v: 1, lastDay: '', day: 0 },
        giftStreak: { v: 1, lastDay: '', day: 0, freezeAvailable: true },
        returnGift: {
          v: 1, active: false, day: '', lastClaimAt: 0, serverActiveAt: 0,
          base: { collected: 0, troopsTrained: 0, wins: 0 }
        },
        settings: { sound: true, music: true, quality: 'auto', sfxVolume: 0.55, musicVolume: 0.30, ambientVolume: 0.15 },
        // Новый игрок сразу начинает с шага 1: обучение не «включается»
        // задним числом и не зависит от того, успела ли сцена деревни.
        tutorial: 1,
        // Сколько золота собрано именно на шаге 1 (шаг закрывается на 50).
        tutorialGold: 0,
        // Окно паузы тренировки, пока улучшается казарма/Логово.
        trainingPause: null,
        // Лут, отложенный до подтверждения сервером (PvP).
        pendingBattleLoot: null,
        // Последний лут, который некуда было положить (нет склада).
        lootNotice: null
      };
      this.game = g;
      syncQualitySetting(g.settings && g.settings.quality);
      this.ensureDaily(true);

      const start = [
        ['citadel', 20, 20, 1],
        ['gold_vein', 17, 17, 1],
        ['cloud_catcher', 24, 24, 1],
        ['training_yard', 17, 24, 1],
        ['airship', 20, 24, 1],
        ['masters_house', 24, 21, 1],
        ['masters_house', 17, 21, 1],
        // Склады — единственный источник ёмкости: без них на старте было бы 0.
        ['gold_barn', 17, 27, 1],
        ['ether_storage', 24, 27, 1]
      ];
      for (const [type, x, y, lvl] of start) {
        if (!Sky.Data.buildings[type]) continue;
        g.buildings.push({
          uid: g.nextUid++,
          type, x, y, level: lvl,
          upTo: null, upEnd: null,
          lastCollect: now, stored: 0
        });
      }
      // Обучение: первая золотая жила уже копит 50 золота — первый сбор
      // сразу завершает шаг «Собери 50 золота».
      const startMine = g.buildings.find(b => b.type === 'gold_vein');
      if (startMine) startMine.stored = 50;
      this.migrateHeroes();
      this.syncHeroUnlocks();
      this.syncBuilders();
      // стартовые заросли: 14–16 препятствий на свободных клетках
      const nObs = 14 + Math.floor(Math.random() * 3);
      for (let i = 0; i < nObs; i++) {
        if (!this.spawnObstacle()) break;
      }
      this.changed();
      return g;
    },

    // сейв считается валидным только целиком: без частичных загрузок
    validateSave(g) {
      if (Sky.SaveSchema && typeof Sky.SaveSchema.validate === 'function') {
        try { return !!Sky.SaveSchema.validate(g); } catch (e) { return false; }
      }
      if (!g || typeof g !== 'object') return false;
      if (!Array.isArray(g.buildings) || g.buildings.length === 0) return false;
      const r = g.resources;
      if (!r || typeof r !== 'object') return false;
      for (const k of ['gold', 'elixir', 'dark', 'gems']) {
        if (typeof r[k] !== 'number' || !Number.isFinite(r[k])) return false;
      }
      if (typeof g.nextUid !== 'number' || !Number.isFinite(g.nextUid) || g.nextUid < 1) return false;
      let maxUid = 0;
      for (const b of g.buildings) {
        if (!b || typeof b !== 'object' || typeof b.type !== 'string') return false;
        if (typeof b.uid !== 'number' || !Number.isFinite(b.uid)) return false;
        if (typeof b.level !== 'number' || !Number.isFinite(b.level)) return false;
        if (typeof b.x !== 'number' || !Number.isFinite(b.x) ||
            typeof b.y !== 'number' || !Number.isFinite(b.y)) return false;
        if (b.uid > maxUid) maxUid = b.uid;
      }
      if (g.nextUid <= maxUid) return false;
      if (g.obstacles != null) {
        if (!Array.isArray(g.obstacles)) return false;
        for (const o of g.obstacles) {
          if (!o || typeof o !== 'object') return false;
          if (typeof o.uid !== 'number' || !Number.isFinite(o.uid) || typeof o.kind !== 'string') return false;
          if (typeof o.x !== 'number' || !Number.isFinite(o.x) ||
              typeof o.y !== 'number' || !Number.isFinite(o.y)) return false;
        }
      }
      if (g.lastObstacle != null &&
          (typeof g.lastObstacle !== 'number' || !Number.isFinite(g.lastObstacle))) return false;
      const th = g.buildings.find(b => b.type === 'citadel');
      if (!th || !(th.level >= 1)) return false;
      return true;
    },

    backupSave(raw) {
      if (raw == null) return null;
      const key = SAVE_BACKUP_PREFIX + SaveStore.nextBackupTimestamp();
      const res = lsSetSafe(key, raw);
      if (!res.ok) return null; // best-effort: приватный режим / переполнение
      pruneBackups(key, MAX_SAVE_BACKUPS);
      return key;
    },

    /* ---------- статус локальной сохранности для UI/облака ---------- */
    saveStatus() {
      const s = this._localSave || {};
      return {
        ok: s.ok !== false,
        storage: s.storage || 'localStorage',
        fallback: !!s.fallback,
        pending: !!s.pending,
        error: s.error || '',
        message: s.message || '',
        at: s.at || 0
      };
    },

    _saveErrorMessage() {
      let cloudEnabled = false;
      let mode = '';
      try {
        if (Sky.Cloud) {
          cloudEnabled = !!Sky.Cloud.enabled;
          mode = Sky.Cloud.mode || '';
        }
      } catch (e) { /* ignore */ }
      if (cloudEnabled) {
        return 'Локальная копия не сохранена — прогресс уходит в облако';
      }
      if (mode === 'web') {
        return 'Локальная копия не сохранена. Сохраните код восстановления в профиле.';
      }
      return 'Локальная копия не сохранена. Сохраните код восстановления в профиле — прогресс в облаке.';
    },

    _notifySaveStatusChange() {
      try {
        if (Sky.Cloud && typeof Sky.Cloud._emitStatus === 'function') Sky.Cloud._emitStatus(true);
      } catch (e) { /* ignore */ }
    },

    _setLocalSaveState(next) {
      const prev = this._localSave || {};
      const merged = Object.assign({
        ok: true, storage: 'localStorage', fallback: false, pending: false,
        error: '', message: '', at: Date.now()
      }, prev, next || {});
      merged.at = Date.now();
      this._localSave = merged;
      const changed = prev.ok !== merged.ok || prev.storage !== merged.storage ||
        prev.fallback !== merged.fallback || prev.pending !== merged.pending ||
        prev.error !== merged.error;
      if (changed) {
        try {
          if (Sky.Bus && typeof Sky.Bus.emit === 'function') {
            Sky.Bus.emit('save:status', this.saveStatus());
          }
        } catch (e) { /* ignore */ }
        this._notifySaveStatusChange();
      }
      return merged;
    },

    _markLocalOk(storage, pruned) {
      const prev = this._localSave || {};
      const wasError = prev.ok === false;
      if (storage === 'localStorage' && this._hadFallback) {
        this._hadFallback = false;
        try { SaveStore.removeFallback(C.SAVE_KEY).catch(function () {}); } catch (e) { /* ignore */ }
      }
      const merged = this._setLocalSaveState({
        ok: true, storage: storage || 'localStorage',
        fallback: storage === 'indexeddb', pending: false, error: '', message: ''
      });
      if (pruned) merged.pruned = true;
      if (wasError) {
        this._saveErrorNotified = false;
        try {
          if (Sky.Bus && typeof Sky.Bus.emit === 'function') {
            Sky.Bus.emit('save:recovered', this.saveStatus());
          }
        } catch (e) { /* ignore */ }
      }
      return merged;
    },

    _markLocalFailed(err) {
      const reason = (err && (err.name || err.message)) ? String(err.name || err.message) : String(err || 'quota');
      const message = this._saveErrorMessage();
      this._setLocalSaveState({
        ok: false, storage: 'none', fallback: false, pending: false,
        error: reason, message: message
      });
      if (!this._saveErrorNotified) {
        this._saveErrorNotified = true;
        const payload = {
          reason: reason,
          message: message,
          storage: this._localSave.storage,
          cloud: !!(Sky.Cloud && Sky.Cloud.enabled),
          at: this._localSave.at
        };
        try {
          if (Sky.Bus && typeof Sky.Bus.emit === 'function') {
            Sky.Bus.emit('save:error', payload);
          }
        } catch (e) { /* ignore */ }
        try {
          if (Sky.UI && typeof Sky.UI.toast === 'function') Sky.UI.toast(message, 'bad', '#i-x');
        } catch (e) { /* ignore */ }
      }
      return this._localSave;
    },

    _startFallbackSave(raw, origResult) {
      const seq = ++this._fallbackSeq;
      const wasError = !!(this._localSave && this._localSave.ok === false);
      if (!idbAvailable()) {
        const err = (origResult && origResult.error) || new Error('quota_exceeded');
        this._markLocalFailed(err);
        this._localSavePromise = Promise.resolve(this.saveStatus());
        return { ok: false, storage: 'none', fallback: false, error: err };
      }
      this._hadFallback = true;
      this._setLocalSaveState({
        ok: true, storage: 'indexeddb', fallback: true, pending: true,
        error: '', message: ''
      });
      const store = SaveStore;
      const run = function () { return store.putFallback(C.SAVE_KEY, raw); };
      const chain = (this._fallbackChain || Promise.resolve()).catch(function () {}).then(run);
      this._fallbackChain = chain.catch(function () {});
      this._localSavePromise = chain.then(function () {
        if (seq !== S._fallbackSeq) return S.saveStatus();
        S._markLocalOk('indexeddb', false);
        if (wasError) {
          S._saveErrorNotified = false;
          try {
            if (Sky.Bus && typeof Sky.Bus.emit === 'function') Sky.Bus.emit('save:recovered', S.saveStatus());
          } catch (e) { /* ignore */ }
        }
        return S.saveStatus();
      }, function (err) {
        if (seq !== S._fallbackSeq) return S.saveStatus();
        S._markLocalFailed(err);
        return S.saveStatus();
      });
      return { ok: true, storage: 'indexeddb', fallback: true, pending: true };
    },

    flushLocalSave() {
      if (this._localSavePromise && typeof this._localSavePromise.then === 'function') {
        return this._localSavePromise.then(() => this.saveStatus(), () => this.saveStatus());
      }
      return Promise.resolve(this.saveStatus());
    },

    _writeLocal(raw) {
      const res = lsSetSafe(C.SAVE_KEY, raw);
      if (res.ok) {
        this._fallbackSeq++;
        this._markLocalOk('localStorage', res.pruned);
        return { ok: true, storage: 'localStorage', pruned: !!res.pruned };
      }
      return this._startFallbackSave(raw, res);
    },

    /* На старте: поднять асинхронную копию из IndexedDB, если она свежее
       localStorage. Возвращает актуальный raw для облака/State.init. */
    recoverLocalRaw(localRaw) {
      if (!idbAvailable()) return Promise.resolve(localRaw);
      return SaveStore.getFallback(C.SAVE_KEY).catch(function () { return null; }).then((rec) => {
        if (!rec || typeof rec.raw !== 'string' || !rec.raw) return localRaw;
        this._hadFallback = true;
        const fbPending = this._parseSaveObject(rec.raw);
        const fbValid = !!(fbPending && this._validSaveObject(fbPending));
        if (!fbValid) return localRaw;
        const locPending = localRaw ? this._parseSaveObject(localRaw) : null;
        const locValid = !!(locPending && this._validSaveObject(locPending));
        let useFb = !localRaw || !locValid;
        if (!useFb) {
          const fbSeen = Number(fbPending.lastSeen) || Number(rec.at) || 0;
          const locSeen = Number(locPending.lastSeen) || 0;
          if (fbSeen >= locSeen) useFb = true;
        }
        if (!useFb) {
          this._hadFallback = false;
          try { SaveStore.removeFallback(C.SAVE_KEY).catch(function () {}); } catch (e) { /* ignore */ }
          return localRaw;
        }
        const copied = lsSetSafe(C.SAVE_KEY, rec.raw);
        if (copied.ok) {
          this._hadFallback = false;
          try { SaveStore.removeFallback(C.SAVE_KEY).catch(function () {}); } catch (e) { /* ignore */ }
          this._markLocalOk('localStorage', copied.pruned);
        } else {
          this._setLocalSaveState({
            ok: true, storage: 'indexeddb', fallback: true, pending: false,
            error: '', message: ''
          });
        }
        return rec.raw;
      });
    },

    // Версия формата сейва. Сервер хранит v как есть и принимает и число,
    // и строку, поэтому сравнение приводим к числу (L2).
    versionOk(v) {
      if (v == null) return false;
      const n = Number(v);
      const cur = Number(C.VERSION);
      if (isFinite(n) && isFinite(cur)) return n === cur;
      return String(v) === String(C.VERSION);
    },

    /* Нормализация прогресса ПвЕ. Мутирует переданный объект (если это
       обычный объект) и возвращает его; массивы/мусор заменяет на {}. */
    normalizePve(raw) {
      const p = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
      if (Sky.SaveSchema && typeof Sky.SaveSchema.normalizePve === 'function') {
        const out = Sky.SaveSchema.normalizePve(p);
        if (out === p) return p;
        // Сохраняем исторический контракт: мутируем переданный объект.
        for (const k in p) {
          if (Object.prototype.hasOwnProperty.call(p, k) && !Object.prototype.hasOwnProperty.call(out, k)) {
            delete p[k];
          }
        }
        for (const k in out) {
          if (Object.prototype.hasOwnProperty.call(out, k)) p[k] = out[k];
        }
        return p;
      }
      const clampInt = function (v, a, b, dflt) {
        const n = Number(v);
        if (!isFinite(n)) return dflt;
        return Math.max(a, Math.min(b, Math.round(n)));
      };
      function normMap(src, max, lo, hi) {
        const out = {};
        if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
        for (const k in src) {
          if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
          const id = Number(k);
          if (!isFinite(id) || Math.round(id) !== id || id < 1 || id > max) continue;
          const v = clampInt(src[k], lo, hi, 0);
          if (v > 0) out[id] = v;
        }
        return out;
      }
      function normFlags(src, max) {
        const out = {};
        if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
        for (const k in src) {
          if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
          const id = Number(k);
          if (!isFinite(id) || Math.round(id) !== id || id < 1 || id > max) continue;
          if (src[k]) out[id] = true;
        }
        return out;
      }
      let maxId = 50;
      if (Sky.SaveSchema && typeof Sky.SaveSchema.pveMaxId === 'function') {
        maxId = Sky.SaveSchema.pveMaxId();
      } else if (Sky.PveData && Array.isArray(Sky.PveData.list) && Sky.PveData.list.length) {
        maxId = Sky.PveData.list.length;
      }
      p.stars = normMap(p.stars, maxId, 0, 3);
      p.best = normMap(p.best, maxId, 0, 100);
      p.gemStars = normMap(p.gemStars, maxId, 0, 3);
      p.rewarded = normFlags(p.rewarded, maxId);
      p.firstGems = normFlags(p.firstGems, maxId);
      if (p.current != null) {
        const cur = Number(p.current);
        if (isFinite(cur) && Math.round(cur) >= 1 && Math.round(cur) <= maxId) p.current = Math.round(cur);
        else delete p.current;
      }
      if (p.last != null) {
        const last = Number(p.last);
        if (isFinite(last) && Math.round(last) >= 1 && Math.round(last) <= maxId) p.last = Math.round(last);
        else delete p.last;
      }
      if (p.fromMap != null) p.fromMap = !!p.fromMap;
      if (p.seenMap != null) p.seenMap = !!p.seenMap;
      const pr = p.pendingReward;
      if (pr && typeof pr === 'object' && !Array.isArray(pr)) {
        const pend = {
          gold: clampInt(pr.gold, 0, 1e15, 0),
          elixir: clampInt(pr.elixir, 0, 1e15, 0),
          gems: clampInt(pr.gems, 0, 1e9, 0)
        };
        if (pend.gold > 0 || pend.elixir > 0 || pend.gems > 0) p.pendingReward = pend;
        else delete p.pendingReward;
      } else {
        delete p.pendingReward;
      }
      return p;
    },

    _parseSaveObject(raw) {
      if (raw && typeof raw === 'object') {
        return Array.isArray(raw) ? null : raw;
      }
      if (typeof raw !== 'string' || !raw.trim()) return null;
      try {
        const parsed = JSON.parse(raw);
        return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : null;
      } catch (e) { return null; }
    },

    _validSaveObject(g) {
      if (!g) return false;
      try { return !!(this.versionOk(g.v) && this.validateSave(g)); } catch (e) { return false; }
    },

    load() {
      let raw = null;
      let usedPreload = false;
      if (this._preloadRaw) {
        raw = this._preloadRaw;
        usedPreload = true;
        this._preloadRaw = null;
      }
      if (!raw) {
        try { raw = localStorage.getItem(C.SAVE_KEY); } catch (e) { /* приватный режим */ }
      }
      if (raw) {
        const parsed = this._parseSaveObject(raw);
        // Сервер (cloud.js) принимает v и числом, и строкой — клиент читает так же.
        if (parsed && this._validSaveObject(parsed)) {
          const prevSeen = Number(parsed.lastSeen) || 0;
          const g = this._applyLoadedGame(parsed, usedPreload, prevSeen);
          this._dirty = false;
          return g;
        }
        // невалидный сейв: сохраняем копию и начинаем заново, без частичной загрузки
        console.warn('[state] сохранение повреждено, создаём новое');
        this.backupSave(raw);
      }
      return this.newGame();
    },

    /* Явный импорт сейва (fallback Platform.load и восстановление):
       полная проверка/миграция/нормализация теми же путями, что и load(). */
    importSave(raw) {
      const parsed = this._parseSaveObject(raw);
      if (!parsed || !this._validSaveObject(parsed)) return false;
      try {
        const prevSeen = Number(parsed.lastSeen) || 0;
        const g = this._applyLoadedGame(parsed, false, prevSeen);
        this._dirty = false;
        this.game = g;
        this.save();
        return true;
      } catch (e) {
        console.warn('[state] импорт сейва не удался', e);
        return false;
      }
    },

    _applyLoadedGame(parsed, usedPreload, prevSeen) {
      let g = parsed;
      const oldPlayerId = g.playerId;
      if (Sky.SaveSchema && typeof Sky.SaveSchema.migrate === 'function') {
        const migrated = Sky.SaveSchema.migrate(g);
        if (migrated && typeof migrated === 'object' && !Array.isArray(migrated)) g = migrated;
      }
      this.game = g;
      g.v = C.VERSION;
      // дозаполнение полей после обновлений
          g.army = g.army || {};
          g.training = g.training || [];
          g.spells = g.spells || {};
          g.spellQueue = g.spellQueue || [];
          g.heroes = g.heroes || {};
          const heroesMigrated = this.migrateHeroes();
          this.syncHeroUnlocks();
          // Исследования появились позже: старым сейвам переносим прежний
          // уровень войск (по лаборатории и Цитадели), чтобы прогресс не пропал.
          if (!g.research || typeof g.research !== 'object') {
            g.research = { levels: {}, spells: { levels: {}, migrated: false }, job: null };
            const units = (Sky.Data && Sky.Data.units) || {};
            for (const id in units) {
              const u = units[id];
              if (!u || u.kind === 'hero' || !u.levels || !u.levels.length) continue;
              g.research.levels[id] = Math.max(1, Math.min(u.levels.length, this._legacyUnitLevel(id)));
            }
          } else {
            if (!g.research.levels || typeof g.research.levels !== 'object') g.research.levels = {};
            if (g.research.job === undefined) g.research.job = null;
            // Заклинания стали отдельной веткой исследований: старым сейвам
            // добавляем пустой контейнер, уровни по умолчанию считаются 1-ми.
            if (!g.research.spells || typeof g.research.spells !== 'object') {
              g.research.spells = { levels: {}, migrated: false };
            }
            if (!g.research.spells.levels || typeof g.research.spells.levels !== 'object') {
              g.research.spells.levels = {};
            }
            // Старые задания не знали kind — это исследование войска.
            if (g.research.job && g.research.job.kind === undefined) g.research.job.kind = 'unit';
          }
          // Заклинания раньше росли автоматически от фабрики и Цитадели.
          // Переносим этот уровень в новую ветку исследований, чтобы у
          // старых сейвов не откатился прогресс.
          this.migrateSpellResearch();
          const statDefaults = {
            attacks: 0, wins: 0, stars: 0, lootGold: 0, lootElixir: 0,
            collected: 0, spellsUsed: 0, troopsTrained: 0, obstacles: 0,
            defenses: 0, buildersBought: 0
          };
          g.stats = Object.assign(statDefaults, g.stats || {});
          if (!g.achievements || typeof g.achievements !== 'object') g.achievements = {};
          // заказы ВК появились позже: старым сейвам добавляем пустой журнал
          g.gemOrders = (g.gemOrders && typeof g.gemOrders === 'object') ? g.gemOrders : {};
          // playerId появился с веб-оплатой Prodamus: старым сейвам выдаём
          // новый и сохраняем, чтобы заказы не привязывались к чужому id.
          if (typeof g.playerId !== 'string' || !/^[0-9a-f]{32}$/.test(g.playerId)) {
            g.playerId = newPlayerId();
            this.scheduleSave();
          }
          g.presets = this.normalizePresets(g.presets);
          this.ensureDaily(true);
          this.ensureDailyOrder(true);
          g.settings = Object.assign({
            sound: true, music: true, quality: 'auto',
            sfxVolume: 0.55, musicVolume: 0.30, ambientVolume: 0.15
          }, g.settings || {});
          // Имя и аватар игрока. Новый формат: «ИгрокXXXXXXXXXX», старые
          // дефолтные «Вождь» без выбранного имени мигрируют в него.
          if (typeof g.name !== 'string' || !g.name.trim()) {
            g.name = (Sky.Names && typeof Sky.Names.randomPlayerName === 'function')
              ? Sky.Names.randomPlayerName()
              : ((Sky.SaveSchema && typeof Sky.SaveSchema.defaultPlayerName === 'function')
                ? Sky.SaveSchema.defaultPlayerName()
                : 'Игрок' + (1000000000 + Math.floor(Math.random() * 9000000000)));
          }
          g.nameSet = true;
          if (typeof g.nameEdits !== 'number' || !isFinite(g.nameEdits) || g.nameEdits < 0) {
            g.nameEdits = 0;
          }
          g.nameEdits = Math.floor(g.nameEdits);
          if (typeof g.namePromptDone !== 'boolean') {
            const legacyDefault = g.name === 'Вождь';
            g.namePromptDone = !legacyDefault && (Number(g.tutorial) || 0) >= 6;
          }
          if (typeof g.avatar !== 'string') g.avatar = '';
          g.attackLog = Array.isArray(g.attackLog) ? g.attackLog.slice(0, ATTACK_LOG_MAX) : [];
          for (const e of g.attackLog) {
            if (!e || typeof e !== 'object') continue;
            if (e.type !== 'pvp' && e.type !== 'pve') e.type = (e.trophies || 0) !== 0 ? 'pvp' : 'pve';
            if (!e.loot || typeof e.loot !== 'object') e.loot = { gold: 0, elixir: 0, dark: 0 };
          }
          if (typeof g.shieldUntil !== 'number' || !isFinite(g.shieldUntil) || g.shieldUntil < 0) {
            g.shieldUntil = 0;
          }
          // миграция журнала бурь: старые сейвы не должны сразу получать набеги.
          // Записи без флага real — фейковые (автогенерация прошлых версий):
          // их выкидываем, в журнале живут только реальные события.
          if (!Array.isArray(g.defenseLog)) g.defenseLog = [];
          g.defenseLog = g.defenseLog.filter(e => e && typeof e === 'object' && e.real === true)
            .slice(0, DEFENSE_LOG_MAX);
          for (const e of g.defenseLog) {
            if (typeof e.seen !== 'boolean') e.seen = true;
          }
          // Автобурь больше нет: таймер lastRaid не должен накопить «долг».
          g.lastRaid = Date.now();
          if (typeof g.defenseStars !== 'number' || !isFinite(g.defenseStars) || g.defenseStars < 0) {
            g.defenseStars = 0;
          }
          if (typeof g.raidsRepelled !== 'number' || !isFinite(g.raidsRepelled) || g.raidsRepelled < 0) {
            g.raidsRepelled = 0;
          }
          if (typeof g.raidSeq !== 'number' || !isFinite(g.raidSeq) || g.raidSeq < 0) {
            g.raidSeq = 0;
          }
          g.raidPending = !!g.raidPending;
          if (typeof g.xp !== 'number' || !isFinite(g.xp) || g.xp < 0) g.xp = 0;
          if (!g.xpAwards || typeof g.xpAwards !== 'object') g.xpAwards = {};
          g.lastSeen = g.lastSeen || Date.now();
          // миграция старых сейвов: заросли появились позже
          if (!Array.isArray(g.obstacles) || g.obstacles.length === 0 || !g.lastObstacle) {
            g.obstacles = Array.isArray(g.obstacles) ? g.obstacles : [];
            g.lastObstacle = Date.now();
            const nObs = 14 + Math.floor(Math.random() * 3);
            for (let i = 0; i < nObs; i++) {
              if (!this.spawnObstacle()) break;
            }
          } else {
            g.lastObstacle = g.lastObstacle || Date.now();
          }
          g.lastDaily = g.lastDaily || 0;
          g.lastAd = g.lastAd || 0;
          if (typeof g.adDay !== 'string' || g.adDay.length > 10) g.adDay = '';
          g.adCount = Math.max(0, Math.min(50, Math.floor(Number(g.adCount) || 0)));
          // Обучение: старым сейвам не навязываем его заново (M2).
          this.migrateTutorial(g);
          // Additive-поля удержания: безопасные дефолты для старых сейвов.
          if (!g.giftStreak || typeof g.giftStreak !== 'object' || Array.isArray(g.giftStreak)) {
            g.giftStreak = { v: 1, lastDay: '', day: 0, freezeAvailable: true };
          } else {
            if (typeof g.giftStreak.lastDay !== 'string' ||
                !/^(\d{4}-\d{2}-\d{2})?$/.test(g.giftStreak.lastDay)) g.giftStreak.lastDay = '';
            g.giftStreak.day = Math.max(0, Math.min(7, Math.floor(Number(g.giftStreak.day) || 0)));
            g.giftStreak.freezeAvailable = g.giftStreak.freezeAvailable !== false;
            g.giftStreak.v = 1;
          }
          if (!g.dailyPrize || typeof g.dailyPrize !== 'object' || Array.isArray(g.dailyPrize)) {
            g.dailyPrize = { v: 1, lastDay: '', day: 0 };
          } else {
            if (typeof g.dailyPrize.lastDay !== 'string' ||
                (g.dailyPrize.lastDay !== '' &&
                 (!/^\d{4}-\d{2}-\d{2}$/.test(g.dailyPrize.lastDay) ||
                  !Number.isFinite(retDayMs(g.dailyPrize.lastDay))))) {
              g.dailyPrize.lastDay = '';
            }
            g.dailyPrize.day = Math.max(0, Math.min(7, Math.floor(Number(g.dailyPrize.day) || 0)));
            g.dailyPrize.v = 1;
          }
          if (!g.returnGift || typeof g.returnGift !== 'object' || Array.isArray(g.returnGift)) {
            g.returnGift = {
              v: 1, active: false, day: '', lastClaimAt: 0, serverActiveAt: 0,
              base: { collected: 0, troopsTrained: 0, wins: 0 }
            };
          } else {
            const rg = g.returnGift;
            rg.v = 1;
            rg.active = rg.active === true;
            rg.day = (typeof rg.day === 'string' && /^(\d{4}-\d{2}-\d{2})?$/.test(rg.day)) ? rg.day : '';
            rg.lastClaimAt = Math.max(0, Number(rg.lastClaimAt) || 0);
            rg.serverActiveAt = Math.max(0, Number(rg.serverActiveAt) || 0);
            const rb = (rg.base && typeof rg.base === 'object' && !Array.isArray(rg.base)) ? rg.base : {};
            rg.base = {
              collected: Math.max(0, Math.floor(Number(rb.collected) || 0)),
              troopsTrained: Math.max(0, Math.floor(Number(rb.troopsTrained) || 0)),
              wins: Math.max(0, Math.floor(Number(rb.wins) || 0))
            };
          }
          this.ensureOnboard(true);
          // Окно паузы тренировки переживает перезапуск; битые значения чиним.
          const tp = g.trainingPause;
          if (!tp || typeof tp !== 'object' || !(Number(tp.until) > 0)) {
            g.trainingPause = null;
          } else {
            tp.since = Math.max(0, Number(tp.since) || 0);
            tp.until = Math.max(tp.since, Number(tp.until) || 0);
            tp.type = typeof tp.type === 'string' ? tp.type : 'any';
          }
          if (!g.pendingBattleLoot || typeof g.pendingBattleLoot !== 'object') {
            g.pendingBattleLoot = null;
          }
          if (!g.lootNotice || typeof g.lootNotice !== 'object') {
            g.lootNotice = null;
          }
          // Прогресс ПвЕ: чиним массивы/строки/битые id при загрузке.
          g.pve = this.normalizePve(g.pve);
          // размеры зданий могли вырасти — разводим наложения
          this.migrateLayout();
          const loadNow = Date.now();
          g.offlineSummary = this._buildOfflineSummary(g, prevSeen, loadNow);
          if ((Number(g.tutorial) || 0) < 6) g.offlineSummary = null;
          this.tick(true);
          this.syncBuilders();
          syncQualitySetting(g.settings && g.settings.quality);
          if (usedPreload) {
            this._writeLocal(JSON.stringify(g));
          }
          this._dirty = false;
          // Старому сейву без playerId выдали новый — сохраняем.
          // Мигрированных героев (king/queen/prince → новые) тоже сразу
          // отправляем в облако, иначе сервер продолжит видеть старые id.
          if (heroesMigrated ||
              typeof oldPlayerId !== 'string' || !/^[0-9a-f]{32}$/.test(oldPlayerId)) {
            this.scheduleSave();
          }
          return g;
    },

    save(force) {
      if (!this.game) return;
      this.game.lastSeen = Date.now();
      const raw = JSON.stringify(this.game);
      const local = this._writeLocal(raw);
      this._dirty = false;
      if (Sky.Platform && Sky.Platform.save) Sky.Platform.save(raw);
      /* Облако — отдельный слой: локальный сейв остаётся кэшем,
         сервер получает изменения с ревизией. */
      if (Sky.Cloud && Sky.Cloud.queue) {
        try { Sky.Cloud.queue(raw); } catch (e) { /* ignore */ }
      }
      return local;
    },

    /* Интервал 15с: пишем только при реальных изменениях. Без изменений
       обновляем лишь лёгкую метку в памяти (без записи и облака). */
    metaTick() {
      if (!this.game) return;
      if (this._dirty) { this.save(); return; }
      this.game.lastSeen = Date.now();
    },

    scheduleSave() {
      this._dirty = true;
      clearTimeout(this._saveTimer);
      this._saveTimer = setTimeout(() => this.save(), 700);
    },

    changed() {
      this._dirty = true;
      Sky.Bus.emit('game:changed');
      try { Sky.Bus.emit('progress:changed'); } catch (e) { /* ignore */ }
      this.scheduleSave();
    },

    reset() {
      try { localStorage.removeItem(C.SAVE_KEY); } catch (e) { /* ignore */ }
      this._hadFallback = false;
      try { SaveStore.removeFallback(C.SAVE_KEY).catch(function () {}); } catch (e) { /* ignore */ }
      this.newGame();
      Sky.Bus.emit('game:reset');
    },

    /* ================= время ================= */
    now() { return Date.now(); },

    /* ================= утилиты ================= */
    formatNumber(n) {
      n = Math.floor(n || 0);
      if (n < 10000) return String(n);
      if (n < 1e6) return (n / 1000).toFixed(n < 1e5 ? 1 : 0).replace('.0', '') + 'К';
      if (n < 1e9) return (n / 1e6).toFixed(n < 1e7 ? 2 : 1).replace(/\.?0+$/, '') + 'М';
      return (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'Б';
    },

    formatTime(sec) {
      sec = Math.max(0, Math.ceil(sec));
      const d = Math.floor(sec / 86400);
      const h = Math.floor((sec % 86400) / 3600);
      const m = Math.floor((sec % 3600) / 60);
      const s = sec % 60;
      if (d > 0) return d + 'д ' + h + 'ч';
      if (h > 0) return h + 'ч ' + m + 'м';
      if (m > 0) return m + 'м ' + s + 'с';
      return s + 'с';
    },

    currencyName(cur) {
      return { gold: 'золото', elixir: 'эфир', dark: 'мрак', gems: 'алмазы' }[cur] || cur;
    },

    currencyColor(cur) {
      return ({ gold: C.COLORS.gold, elixir: C.COLORS.elixir, dark: C.COLORS.dark, gems: C.COLORS.gems })[cur] || '#fff';
    },

    /* ================= опыт игрока ================= */
    // 1 ур. = 0 XP, далее 100, 250, 450, 700… (шаг растёт на 50)
    xpForLevel(level) {
      const l = Math.max(1, Math.floor(level || 1));
      return 25 * l * l + 25 * l - 50;
    },

    playerLevel(xp) {
      xp = Math.max(0, Math.floor(xp || 0));
      let level = 1;
      while (level < 99 && xp >= this.xpForLevel(level + 1)) level++;
      return level;
    },

    xpInfo() {
      const g = this.game || {};
      const xp = Math.max(0, Math.floor(g.xp || 0));
      const level = this.playerLevel(xp);
      const base = this.xpForLevel(level);
      const next = this.xpForLevel(level + 1);
      const need = Math.max(1, next - base);
      const into = Math.max(0, xp - base);
      let nextReward = null;
      try {
        if (Sky.Rewards && typeof Sky.Rewards.nextLevelReward === 'function') {
          nextReward = Sky.Rewards.nextLevelReward(level);
        }
      } catch (e) { nextReward = null; }
      return {
        level: level,
        xp: xp,
        base: base,
        next: next,
        into: Math.min(into, need),
        need: need,
        pct: level >= 99 ? 100 : Math.max(0, Math.min(100, Math.round(into / need * 100))),
        max: level >= 99,
        nextReward: nextReward
      };
    },

    awardXp(amount, key, silent) {
      amount = Math.max(0, Math.floor(amount || 0));
      const g = this.game;
      if (!g || !amount) return 0;
      if (typeof g.xp !== 'number' || !isFinite(g.xp)) g.xp = 0;
      if (!g.xpAwards || typeof g.xpAwards !== 'object') g.xpAwards = {};
      if (key) {
        if (g.xpAwards[key]) return 0;
        g.xpAwards[key] = 1;
      }
      const before = this.playerLevel(g.xp);
      g.xp = Math.max(0, g.xp + amount);
      const after = this.playerLevel(g.xp);
      let levelGems = 0;
      if (after > before && Sky.Rewards && typeof Sky.Rewards.grantOnce === 'function') {
        const online = economyOnline();
        for (let lv = before + 1; lv <= after; lv++) {
          const gems = Math.max(0, Math.floor(Number(Sky.Rewards.levelReward(lv)) || 0));
          if (!gems) continue;
          if (online) {
            /* Онлайн: награду за уровень выдаёт сервер (claim 'level:N'),
               локальный grantOnce — только офлайн-fallback при сбое сети. */
            const fallback = function (level, rewardGems) {
              return function () {
                const r = Sky.Rewards.grantOnce('level:' + level, { gems: rewardGems },
                  { level: level, source: 'level', silent: true });
                if (r && r.ok && !r.already) scheduleEconomySave();
                return r;
              };
            }(lv, gems);
            try {
              const pr = Sky.Economy.tryClaim('level', lv, fallback);
              if (pr && typeof pr.then === 'function') {
                pr.then(function () {}, function () {});
              } else if (pr && pr.ok && !pr.already) {
                levelGems += gems;
              }
            } catch (e) {
              const r = Sky.Rewards.grantOnce('level:' + lv, { gems: gems },
                { level: lv, source: 'level', silent: true });
              if (r && r.ok && !r.already) levelGems += gems;
            }
            continue;
          }
          const res = Sky.Rewards.grantOnce('level:' + lv, { gems: gems },
            { level: lv, source: 'level', silent: true });
          if (res && res.ok && !res.already) levelGems += gems;
        }
      }
      if (after > before && Sky.Bus) {
        Sky.Bus.emit('level:up', { level: after, xp: g.xp, gems: levelGems });
      }
      if (!silent) this.changed();
      return amount;
    },

    /* ================= ратуша ================= */
    th() {
      const b = this.game.buildings.find(b => b.type === 'citadel');
      return b || null;
    },

    thLevel() {
      const b = this.th();
      if (!b) return 1;
      return b.upTo ? Math.min(b.level || 1, b.upTo) : (b.level || 1);
    },

    townHallDef() {
      const t = Sky.Data.townHall;
      if (!t || !t.levels) return null;
      return t.levels[Math.min(this.thLevel(), t.levels.length) - 1];
    },

    /* ================= «Испытание Цитадели» ================= */
    // Босс предыдущего региона ПвЕ: 5, 10, … 45-й уровень
    // (по 5 уровней на Цитадель; для TH5 это 20, для TH10 — 45).
    citadelBossId(targetTH) {
      return (Math.max(2, targetTH | 0) - 1) * 5;
    },

    // Сколько звёзд на боссе и зданий на максимуме нужно для перехода.
    citadelNeed(targetTH) {
      const th = Math.max(2, targetTH | 0);
      return th <= 4 ? 3 : th <= 7 ? 4 : 5;
    },

    // Здания, уже выжатые до потолка текущей Цитадели.
    maxedBuildingsForTH() {
      let n = 0;
      for (const b of this.game.buildings) {
        if (!b) continue;
        if (b.type === 'citadel' || b.type === 'wall' || b.type === 'masters_house') continue;
        // Ловушки не считаются «зданиями на максимуме» для испытания Цитадели.
        if (this.isTrap(b.type)) continue;
        if (!b.level || b.level <= 0) continue;
        if (this.isUpgrading(b)) continue;
        if (b.level >= this.maxLevelFor(b.type)) n++;
      }
      return n;
    },

    citadelGate(targetTH) {
      const th = Math.max(2, (targetTH != null ? targetTH : this.thLevel() + 1) | 0);
      const bossId = this.citadelBossId(th);
      const need = this.citadelNeed(th);
      const pveStars = (this.game && this.game.pve && this.game.pve.stars) || {};
      const stars = Math.max(0, Math.min(3, pveStars[bossId] | 0));
      const maxed = this.maxedBuildingsForTH();
      // Ранняя Цитадель остаётся свободной: испытание включается с перехода на 5.
      if (th < 5) {
        return {
          targetTH: th, bossId, need, stars, starsNeed: 3,
          maxed, maxedNeed: need, ok: true, enforced: false,
          error: '', errors: []
        };
      }
      const errors = [];
      if (stars < 3) errors.push('Босс региона: ' + stars + '/3★');
      if (maxed < need) errors.push('Здания на максимуме: ' + maxed + '/' + need);
      return {
        targetTH: th,
        bossId: bossId,
        need: need,
        stars: stars,
        starsNeed: 3,
        maxed: maxed,
        maxedNeed: need,
        ok: errors.length === 0,
        enforced: true,
        error: errors.length ? ('Испытание Цитадели: ' + errors.join(' · ')) : '',
        errors: errors
      };
    },

    /* ================= данные зданий ================= */
    def(type) { return Sky.Data.buildings[type]; },

    levelDef(type, level) {
      const d = this.def(type);
      if (!d) return null;
      return d.levels[Math.max(0, Math.min(d.levels.length - 1, level - 1))] || null;
    },

    maxLevelFor(type) {
      const d = this.def(type);
      if (!d) return 1;
      const th = this.thLevel();
      if (type === 'citadel') return Math.min(C.MAX_TH, d.levels.length);
      let best = 1;
      for (const l of d.levels) {
        if ((l.th || 1) <= th) best = l.lvl;
      }
      return best;
    },

    countOf(type) {
      return this.game.buildings.filter(b => b.type === type).length;
    },

    // Общий пул ловушек: лимит даёт Цитадель, а не отдельный тип.
    isTrap(type) {
      const d = this.def(type);
      return !!(d && d.category === 'trap');
    },

    trapCount() {
      let n = 0;
      for (const b of this.game.buildings) {
        if (this.isTrap(b.type)) n++;
      }
      return n;
    },

    trapCountOf(type) {
      let n = 0;
      for (const b of this.game.buildings) {
        if (b.type === type && this.isTrap(b.type)) n++;
      }
      return n;
    },

    trapLimit() {
      const th = this.townHallDef();
      return th ? (th.maxTraps || 0) : 0;
    },

    // Лимит на ОДИН тип ловушки поверх общего maxTraps.
    // Формула: ceil(maxTraps / 4), но не меньше 2 и не больше 8.
    // TH3–5: 2, TH6: 3, TH7: 4, TH8: 6, TH9: 7, TH10: 8.
    // Сумма по 4 типам всегда >= общего лимита, поэтому общий пул остаётся
    // главным ограничителем, а «30 одинаковых грибов» поставить нельзя.
    trapLimitOf(type) {
      const th = this.townHallDef();
      const total = th ? (th.maxTraps || 0) : 0;
      if (total <= 0) return 0;
      const d = this.def(type);
      if (d && typeof d.trapLimit === 'number') {
        return Math.max(0, Math.min(total, d.trapLimit));
      }
      return Math.max(2, Math.min(8, Math.ceil(total / 4)));
    },

    limitOf(type) {
      const th = this.townHallDef();
      if (!th) return 99;
      if (type === 'wall') return th.maxWalls || 0;
      const d = this.def(type);
      if (d && d.category === 'trap') return this.trapLimitOf(type);
      const n = th.limits && th.limits[type];
      return n == null ? 0 : n;
    },

    unlocked(type) {
      const d = this.def(type);
      if (!d) return false;
      return (d.unlockTH || 1) <= this.thLevel();
    },

    byUid(uid) {
      return this.game.buildings.find(b => b.uid === uid) || null;
    },

    /* ================= Небесная крепость (клан) ================= */
    fortressBuilding() {
      if (!this.game || !Array.isArray(this.game.buildings)) return null;
      for (const b of this.game.buildings) {
        if (b && (b.type === 'sky_fortress' || b.type === 'clan_castle')) return b;
      }
      return null;
    },

    fortressSpoils(b) {
      if (!b) b = this.fortressBuilding();
      const src = (b && b.spoils && typeof b.spoils === 'object') ? b.spoils : {};
      const out = { gold: 0, elixir: 0, dark: 0, gems: 0 };
      for (const cur of ['gold', 'elixir', 'dark', 'gems']) {
        const n = Math.floor(Number(src[cur]) || 0);
        out[cur] = n > 0 ? n : 0;
      }
      return out;
    },

    fortressGarrison(b) {
      if (!b) b = this.fortressBuilding();
      const src = (b && b.garrison && typeof b.garrison === 'object' && !Array.isArray(b.garrison))
        ? b.garrison : {};
      const units = (Sky.Data && Sky.Data.units) || {};
      const out = {};
      for (const id in src) {
        if (!Object.prototype.hasOwnProperty.call(src, id)) continue;
        const u = Object.prototype.hasOwnProperty.call(units, id) ? units[id] : null;
        if (!u || u.kind !== 'troop') continue;
        const n = Math.floor(Number(src[id]) || 0);
        if (n > 0) out[id] = n;
      }
      return out;
    },

    fortressUsed(b) {
      const g = this.fortressGarrison(b);
      const units = (Sky.Data && Sky.Data.units) || {};
      let used = 0;
      for (const id in g) {
        const u = units[id];
        used += g[id] * ((u && u.housing) || 1);
      }
      return used;
    },

    fortressCapacity(b) {
      return 20;
    },

    collectFortress(uid) {
      const zero = function () { return { gold: 0, elixir: 0, dark: 0, gems: 0 }; };
      const b = this.byUid(uid);
      if (!b || (b.type !== 'sky_fortress' && b.type !== 'clan_castle') || (b.level || 0) < 1) {
        return { ok: false, error: 'Казна пуста', got: zero(), left: zero() };
      }
      const spoils = this.fortressSpoils(b);
      const total = spoils.gold + spoils.elixir + spoils.dark + spoils.gems;
      const got = zero();
      const left = zero();
      if (total <= 0) {
        return { ok: false, error: 'Казна пуста', got: got, left: left };
      }
      if (!this.game.resources) this.game.resources = { gold: 0, elixir: 0, dark: 0, gems: 0 };
      for (const cur of ['gold', 'elixir', 'dark']) {
        const want = spoils[cur];
        if (want <= 0) continue;
        const added = Math.max(0, Math.floor(Number(this.gain(cur, want)) || 0));
        got[cur] = added;
        left[cur] = Math.max(0, want - added);
      }
      if (spoils.gems > 0) {
        const have = Math.max(0, Number(this.game.resources.gems) || 0);
        this.game.resources.gems = have + spoils.gems;
        got.gems = spoils.gems;
        left.gems = 0;
      }
      const gotTotal = got.gold + got.elixir + got.dark + got.gems;
      const leftTotal = left.gold + left.elixir + left.dark + left.gems;
      if (leftTotal > 0) {
        const rest = {};
        for (const cur of ['gold', 'elixir', 'dark', 'gems']) {
          if (left[cur] > 0) rest[cur] = left[cur];
        }
        b.spoils = rest;
      } else {
        delete b.spoils;
      }
      if (gotTotal > 0) {
        if (typeof this.addStat === 'function') this.addStat('collected', gotTotal);
        this.changed();
        return { ok: true, got: got, left: left };
      }
      return { ok: false, error: 'Склады полны', got: got, left: left };
    },

    at(x, y) {
      for (const b of this.game.buildings) {
        const d = this.def(b.type);
        if (!d) continue;
        const [w, h] = d.size;
        if (x >= b.x && x < b.x + w && y >= b.y && y < b.y + h) return b;
      }
      return null;
    },

    /* ================= ресурсы ================= */
    resourceOf(type) {
      const d = this.def(type);
      if (!d) return null;
      if (d.resource) return d.resource;
      if (type === 'gold_vein' || type === 'gold_barn') return 'gold';
      if (type === 'cloud_catcher' || type === 'ether_storage') return 'elixir';
      if (type === 'deep_drill' || type === 'mrak_storage') return 'dark';
      return null;
    },

    amount(cur) { return this.game.resources[cur] || 0; },

    // Типы складов для ресурса (золото/эфир/мрак).
    storageTypes(cur) {
      const out = [];
      const all = (Sky.Data && Sky.Data.buildings) || {};
      for (const type in all) {
        const d = all[type];
        if (!d || d.category !== 'storage') continue;
        if (this.resourceOf(type) === cur) out.push(type);
      }
      return out;
    },

    // Потолок ёмкости складов конкретной Цитадели:
    // лимит складов × лучшая ёмкость уровня, доступного на этом TH.
    // Нужен как знаменатель, чтобы полный комплект складов давал ровно
    // табличный максимум (TH3 2×45К → 100К, TH10 4×1,75М → 8,5М).
    storageMaxForTH(cur, thLevel) {
      const levels = Sky.Data && Sky.Data.townHall && Sky.Data.townHall.levels;
      if (!levels || !levels.length) return 0;
      const th = Math.max(1, Math.min(thLevel == null ? this.thLevel() : thLevel, levels.length));
      const thDef = levels[th - 1];
      if (!thDef) return 0;
      let total = 0;
      for (const type of this.storageTypes(cur)) {
        const limit = (thDef.limits && thDef.limits[type]) || 0;
        if (limit <= 0) continue;
        const d = this.def(type);
        if (!d || !d.levels) continue;
        let best = 0;
        for (const ld of d.levels) {
          if ((ld.th || 1) <= th && (ld.capacity || 0) > best) best = ld.capacity || 0;
        }
        total += limit * best;
      }
      return total;
    },

    capacity(cur) {
      // Цитадель НЕ хранит ресурсы: её storageCap — только максимум по
      // таблице. Реальную ёмкость дают построенные склады. Склады больше
      // не масштабируются: уровень склада даёт свою табличную ёмкость.
      // Разница между табличным максимумом и полным комплектом складов
      // этого TH — «база» Цитадели, она есть всегда, пока есть склады.
      if (!this.game) return 0;
      const th = this.townHallDef();
      const thMax = (th && th.storageCap) ? (th.storageCap[cur] || 0) : 0;
      if (thMax <= 0) return 0;

      let built = 0;
      for (const b of this.game.buildings) {
        if (!b || b.level <= 0) continue;
        const d = this.def(b.type);
        if (!d || d.category !== 'storage') continue;
        if (this.resourceOf(b.type) !== cur) continue;
        const ld = this.levelDef(b.type, b.level);
        if (ld && ld.capacity) built += ld.capacity;
      }
      if (built <= 0) return 0;

      const maxPossible = this.storageMaxForTH(cur, this.thLevel());
      const base = Math.max(0, thMax - maxPossible);
      // min защищает от старых сейвов со складами сверх лимита Цитадели:
      // табличный максимум не превышаем, но и запасы не трогаем.
      return Math.min(thMax, base + built);
    },

    // Эффективная ёмкость одного склада: ровно его табличная ёмкость.
    storageEffective(b) {
      if (!b || !b.level || b.level <= 0 || !this.game) return 0;
      const d = this.def(b.type);
      if (!d || d.category !== 'storage') return 0;
      const ld = this.levelDef(b.type, b.level);
      return Math.max(0, (ld && ld.capacity) || 0);
    },

    canAfford(cost, cur) {
      if (!cost) return true;
      return this.amount(cur) >= cost;
    },

    spend(cost, cur) {
      if (!this.canAfford(cost, cur)) return false;
      this.game.resources[cur] = this.amount(cur) - cost;
      this.changed();
      return true;
    },

    gain(cur, amount) {
      if (!amount) return 0;
      const cap = this.capacity(cur);
      const curAmt = this.amount(cur);
      const room = Math.max(0, cap - curAmt);
      const add = Math.min(room, amount);
      this.game.resources[cur] = curAmt + add;
      return add;
    },

    /* ================= покупка ресурсов за алмазы ================= */
    // Курс: 1 алмаз = 100 золота/эфира, 1 алмаз = 10 мрака.
    resourceGemRate(cur) {
      return cur === 'dark' ? 10 : 100;
    },

    resourceGemCost(cur, amount) {
      const rate = this.resourceGemRate(cur);
      return Math.max(1, Math.ceil((Number(amount) || 0) / rate));
    },

    buyResource(cur, amount) {
      if (cur !== 'gold' && cur !== 'elixir' && cur !== 'dark') {
        return { ok: false, error: 'Неизвестный ресурс' };
      }
      const free = Math.max(0, this.capacity(cur) - this.amount(cur));
      if (free <= 0) return { ok: false, error: 'Склады полны' };
      const added = Math.min(Math.max(0, Math.floor(Number(amount) || 0)), free);
      const cost = this.resourceGemCost(cur, added);
      if (!this.canAfford(cost, 'gems')) {
        return { ok: false, error: 'Не хватает алмазов', cost, added };
      }
      this.spend(cost, 'gems');
      this.gain(cur, added);
      this.changed();
      return { ok: true, cur, added, cost };
    },

    // Докупить недостающее до следующего уровня здания за алмазы.
    topUpForUpgrade(uid) {
      const b = this.byUid(uid);
      const d = b ? this.def(b.type) : null;
      const hasNext = !!(b && d && d.levels && b.level + 1 <= d.levels.length);
      const next = hasNext ? this.levelDef(b.type, b.level + 1) : null;
      if (!next) return { ok: false, error: 'Максимальный уровень' };
      const cur = next.currency || 'gold';
      const need = next.cost || 0;
      const have = this.amount(cur);
      if (have >= need) return { ok: false, error: 'Уже хватает', needed: false };
      const missing = need - have;
      if (have + missing > this.capacity(cur)) {
        return { ok: false, error: 'Склады полны' };
      }
      const gems = this.resourceGemCost(cur, missing);
      if (!this.canAfford(gems, 'gems')) {
        return { ok: false, error: 'Не хватает алмазов', gems, missing, cur };
      }
      this.spend(gems, 'gems');
      const added = this.gain(cur, missing);
      this.changed();
      return { ok: true, cur, missing, gems, added };
    },

    /* ================= постройки ================= */
    // Единая цена ускорения: 1 алмаз за минуту (минимум 1).
    // Используется для построек, исследований, тренировки, варки и героев.
    boostCost(seconds) {
      const sec = Math.max(0, Number(seconds) || 0);
      return Math.max(1, Math.ceil(sec / 60));
    },

    activeJobs() {
      const now = this.now();
      let n = this.game.buildings.filter(b => b.upEnd && b.upEnd > now).length;
      // Улучшение героя занимает бригаду, как и стройка.
      for (const id of this.heroIds()) {
        const h = this._heroState(id);
        if (h && h.upgrading && h.upEnd > now) n++;
      }
      return n;
    },

    buildersForTH() {
      // бригады дают только реально построенные хижины бригад
      let huts = 0;
      for (const b of this.game.buildings) {
        if (b.type === 'masters_house' && b.level > 0) huts++;
      }
      return Math.max(1, Math.min(5, huts));
    },

    syncBuilders() {
      const n = this.buildersForTH();
      if (this.game.builders !== n) {
        this.game.builders = n;
        return true;
      }
      return false;
    },

    /* ================= алмазы (гемы) ================= */
    maxBuilders() { return 5; },

    // 3-я бригада открывается на TH5, 4-я — на TH8, 5-я — на TH9
    builderGateTH() {
      const n = this.game.builders || 0;
      if (n >= 4) return 9;
      if (n >= 3) return 8;
      return 5;
    },

    builderPrice() {
      const total = this.game.builders || 0;
      if (total >= this.maxBuilders()) return 0;
      if (this.thLevel() < this.builderGateTH()) return 0;
      if (total <= 2) return 250;
      if (total === 3) return 500;
      return 1000;
    },

    // свободное место под хижину бригады: спираль от центра базы
    findBuilderHutSpot() {
      const def = this.def('masters_house');
      if (!def) return null;
      const [w, h] = def.size;
      const th = this.th();
      const thDef = th ? this.def(th.type) : null;
      const cx = th && thDef ? th.x + Math.floor(thDef.size[0] / 2) : Math.floor(C.GRID / 2);
      const cy = th && thDef ? th.y + Math.floor(thDef.size[1] / 2) : Math.floor(C.GRID / 2);
      for (let r = 0; r <= C.GRID; r++) {
        for (let dx = -r; dx <= r; dx++) {
          for (let dy = -r; dy <= r; dy++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const x = cx + dx - Math.floor(w / 2);
            const y = cy + dy - Math.floor(h / 2);
            if (this.canPlace('masters_house', x, y)) return { x, y };
          }
        }
      }
      return null;
    },

    buyBuilder() {
      const total = this.game.builders || 0;
      if (total >= this.maxBuilders()) {
        return { ok: false, error: 'Все бригады уже наняты' };
      }
      const gate = this.builderGateTH();
      if (this.thLevel() < gate) return { ok: false, error: 'Нужна Цитадель ' + gate };
      const price = this.builderPrice();
      if (!price) return { ok: false, error: 'Покупка недоступна' };
      if (!this.canAfford(price, 'gems')) return { ok: false, error: 'Не хватает алмазов' };
      const spot = this.findBuilderHutSpot();
      if (!spot) return { ok: false, error: 'Нет места для домика' };
      this.spend(price, 'gems');
      const now = this.now();
      const hut = {
        uid: this.game.nextUid++,
        type: 'masters_house', x: spot.x, y: spot.y,
        level: 1, upTo: null, upEnd: null, upTime: 0,
        lastCollect: now, stored: 0
      };
      this.game.buildings.push(hut);
      this.syncBuilders();
      this.changed();
      return { ok: true, building: hut };
    },

    dailyAvailable() {
      if (!this.game) return false;
      return !this.dailyPrizePlan().claimedToday;
    },

    dailyLeft() {
      if (!this.game) return 0;
      const plan = this.dailyPrizePlan();
      if (!plan.claimedToday) return 0;
      return Math.max(0, (plan.nextMidnight - retEconomyNow()) / 1000);
    },

    /* ================= удержание: ежедневный приз, возврат, первая неделя ================= */

    _retLedger() {
      const g = this.game;
      return (g && g.rewardLedger && typeof g.rewardLedger === 'object' &&
        !Array.isArray(g.rewardLedger)) ? g.rewardLedger : {};
    },

    _retLatestLoginEntry() {
      const ledger = this._retLedger();
      let best = null;
      for (const k in ledger) {
        if (!Object.prototype.hasOwnProperty.call(ledger, k) || !ledger[k]) continue;
        const m = /^login:(\d{4}-\d{2}-\d{2}):([1-7])$/.exec(k);
        if (!m) continue;
        if (!Number.isFinite(retDayMs(m[1]))) continue;
        const cand = { date: m[1], day: Number(m[2]) };
        if (!best || cand.date > best.date ||
            (cand.date === best.date && cand.day > best.day)) best = cand;
      }
      return best;
    },

    _retDailyPrizeDef(day) {
      const n = Math.floor(Number(day));
      if (!Number.isInteger(n) || n < 1 || n > 7) return RET_DAILY_PRIZE_DAYS[0];
      return RET_DAILY_PRIZE_DAYS[n - 1] || RET_DAILY_PRIZE_DAYS[0];
    },

    _retDailyPrizeReward(day, save) {
      const def = this._retDailyPrizeDef(day);
      const g = save || this.game;
      let goldCap = 0;
      let elixirCap = 0;
      try {
        if (typeof this.capacity === 'function' && g) {
          const cg = Number(this.capacity('gold'));
          const ce = Number(this.capacity('elixir'));
          if (Number.isFinite(cg) && cg > 0) goldCap = cg;
          if (Number.isFinite(ce) && ce > 0) elixirCap = ce;
        }
      } catch (e) { goldCap = 0; elixirCap = 0; }
      return {
        gems: def.gems,
        gold: Math.floor(goldCap * def.goldPct / 100),
        elixir: Math.floor(elixirCap * def.elixirPct / 100),
        dark: 0,
        xp: 0
      };
    },

    _retStoredLoginReward(date, day) {
      const entry = this._retLedger()['login:' + date + ':' + day];
      if (!entry || typeof entry !== 'object' || !entry.reward ||
          typeof entry.reward !== 'object') return null;
      const rw = retCleanReward(entry.reward);
      if (rw.gems <= 0 && rw.gold <= 0 && rw.elixir <= 0) return null;
      return rw;
    },

    /* План ежедневного приза на сейчас (чистый расчёт, без мутаций).
       Время — через Sky.Economy.now()/offset (МСК), не Date.now() напрямую. */
    dailyPrizePlan(nowArg) {
      const now = Number.isFinite(Number(nowArg)) ? Number(nowArg) : retEconomyNow();
      const today = retMskDayKey(now);
      const nextMidnight = retDayMs(today) + RET_DAY_MS;
      const g = this.game || {};
      const dp = (g.dailyPrize && typeof g.dailyPrize === 'object' &&
        !Array.isArray(g.dailyPrize)) ? g.dailyPrize : {};
      let lastDay = (typeof dp.lastDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dp.lastDay) &&
        Number.isFinite(retDayMs(dp.lastDay))) ? dp.lastDay : '';
      let lastDayNum = Math.floor(Number(dp.day) || 0);
      if (lastDayNum < 0 || lastDayNum > 7) lastDayNum = 0;
      if (!lastDay) lastDayNum = 0;
      const latest = this._retLatestLoginEntry();
      if (latest && (!lastDay || latest.date > lastDay)) {
        lastDay = latest.date;
        lastDayNum = latest.day;
      }
      const rewardFor = (d) => this._retDailyPrizeReward(d, this.game);
      const defFor = (d) => this._retDailyPrizeDef(d);

      if (lastDay === today && lastDayNum >= 1) {
        const cycleDay = lastDayNum;
        const nextDay = cycleDay === 7 ? 1 : cycleDay + 1;
        const reward = this._retStoredLoginReward(today, cycleDay) || rewardFor(cycleDay);
        const nextReward = rewardFor(nextDay);
        const def = defFor(cycleDay);
        return {
          today: today, lastDay: today, claimedToday: true,
          cycleDay: cycleDay, completedDays: cycleDay, day: cycleDay,
          nextDay: nextDay, gapDays: 0, reset: false,
          key: 'login:' + today + ':' + cycleDay,
          reward: reward, nextReward: nextReward, lastReward: reward,
          goldPct: def.goldPct, elixirPct: def.elixirPct,
          nextMidnight: nextMidnight
        };
      }

      let nextDay = 1;
      let reset = false;
      let gapDays = 0;
      if (lastDay && lastDayNum >= 1) {
        const gap = retDiffDays(lastDay, today);
        if (Number.isFinite(gap) && gap >= 1) {
          gapDays = gap;
          if (gap === 1 && lastDayNum < 7) {
            nextDay = lastDayNum + 1;
          } else {
            nextDay = 1;
            reset = true;
          }
        } else {
          nextDay = 1;
          reset = true;
        }
      }
      const def = defFor(nextDay);
      const reward = rewardFor(nextDay);
      return {
        today: today, lastDay: lastDay, claimedToday: false,
        cycleDay: nextDay, completedDays: nextDay - 1, day: nextDay,
        nextDay: nextDay, gapDays: gapDays, reset: reset,
        key: 'login:' + today + ':' + nextDay,
        reward: reward, nextReward: reward, lastReward: null,
        goldPct: def.goldPct, elixirPct: def.elixirPct,
        nextMidnight: nextMidnight
      };
    },

    dailyPrizeInfo() {
      return this.dailyPrizePlan();
    },

    /* Совместимые алиасы старых имён (без заморозки). */
    streakPlan(nowArg) {
      return this.dailyPrizePlan(nowArg);
    },

    streakInfo(nowArg) {
      return this.dailyPrizePlan(nowArg);
    },

    _retCounters() {
      const g = this.game || {};
      const st = (g.stats && typeof g.stats === 'object') ? g.stats : {};
      let buildLevels = 0;
      for (const b of (g.buildings || [])) {
        if (b && Number(b.level) > 0) buildLevels += Math.min(1000, Math.floor(Number(b.level)));
      }
      let tasks = 0;
      const ledger = this._retLedger();
      for (const k in ledger) {
        if (!Object.prototype.hasOwnProperty.call(ledger, k) || !ledger[k]) continue;
        if (/^(daily|weekly|order):/.test(k)) tasks++;
      }
      function n(v) {
        const x = Number(v);
        return Number.isFinite(x) && x > 0 ? Math.min(1e9, Math.floor(x)) : 0;
      }
      return {
        collected: n(st.collected), troopsTrained: n(st.troopsTrained),
        attacks: n(st.attacks), wins: n(st.wins),
        buildLevels: Math.min(1e9, buildLevels), tasks: Math.min(1e9, tasks)
      };
    },

    _retGrantReward(key, reward, meta) {
      const clean = retCleanReward(reward);
      const g = this.game;
      if (!g) return { ok: false, already: false, error: 'no_game', reward: clean };
      if (key && this._retLedger()[key]) {
        return { ok: true, already: true, reward: clean };
      }
      const R = Sky.Rewards;
      if (R && typeof R.grantOnce === 'function') {
        const m = Object.assign({ silent: true }, meta || {});
        const r = R.grantOnce(key, clean, m);
        if (r && r.ok) return r;
      }
      // Резерв, если модуль наград не подключён (например, в юнит-тестах).
      if (!g.resources || typeof g.resources !== 'object') g.resources = {};
      for (const cur of ['gems', 'gold', 'elixir', 'dark']) {
        if (!clean[cur]) continue;
        g.resources[cur] = Math.max(0, Math.floor(Number(g.resources[cur]) || 0)) + clean[cur];
      }
      if (clean.xp > 0) {
        if (!g.xpAwards || typeof g.xpAwards !== 'object') g.xpAwards = {};
        g.xpAwards[key] = 1;
        if (typeof this.awardXp === 'function') this.awardXp(clean.xp, null, true);
        else g.xp = Math.max(0, Math.floor(Number(g.xp) || 0)) + clean.xp;
      }
      if (key) {
        if (!g.rewardLedger || typeof g.rewardLedger !== 'object') g.rewardLedger = {};
        g.rewardLedger[key] = { at: Date.now(), reward: clean, meta: meta || {} };
      }
      return { ok: true, already: false, reward: clean };
    },

    claimDaily(nowArg) {
      const g = this.game;
      if (!g) return { ok: false, error: 'Нет игры' };
      const now = Number.isFinite(Number(nowArg)) ? Number(nowArg) : retEconomyNow();
      const plan = this.dailyPrizePlan(now);
      if (plan.claimedToday) return { ok: false, error: 'Подарок уже получен' };
      const reward = retCopyReward(plan.reward);
      const res = this._retGrantReward(plan.key, reward, {
        kind: 'daily_prize', day: plan.nextDay, reset: plan.reset
      });
      if (!res || !res.ok) {
        return { ok: false, error: (res && res.error) || 'grant_failed' };
      }
      g.dailyPrize = { v: 1, lastDay: plan.today, day: plan.nextDay };
      g.lastDaily = Math.floor(now);
      this.changed();
      return {
        ok: true, already: !!res.already, key: plan.key, reward: reward,
        gems: reward.gems, gold: reward.gold, elixir: reward.elixir,
        day: plan.nextDay, cycleDay: plan.nextDay, reset: plan.reset,
        xp: 0
      };
    },

    syncServerActivity(ms) {
      const g = this.game;
      if (!g) return false;
      const n = Number(ms);
      if (!Number.isFinite(n) || n <= 0) return false;
      if (!g.returnGift || typeof g.returnGift !== 'object' || Array.isArray(g.returnGift)) {
        g.returnGift = {
          v: 1, active: false, day: '', lastClaimAt: 0, serverActiveAt: 0,
          base: { collected: 0, troopsTrained: 0, wins: 0 }
        };
      }
      const cur = Number(g.returnGift.serverActiveAt) || 0;
      if (n > cur) {
        g.returnGift.serverActiveAt = Math.floor(n);
        if (this.scheduleSave) this.scheduleSave();
        return true;
      }
      return false;
    },

    returnInfo(nowArg) {
      const g = this.game;
      const now = Number.isFinite(Number(nowArg)) ? Number(nowArg) : Date.now();
      try {
        if (Sky.Cloud && Number.isFinite(Number(Sky.Cloud.serverActivityAt))) {
          this.syncServerActivity(Sky.Cloud.serverActivityAt);
        }
      } catch (e) { /* ignore */ }
      const rg = (g && g.returnGift && typeof g.returnGift === 'object' && !Array.isArray(g.returnGift))
        ? g.returnGift : {};
      const today = retMskDayKey(now);
      const giftKey = 'return:gift:' + today;
      const ledger = this._retLedger();
      const cloudMeta = (Sky.Cloud && Sky.Cloud.returnMeta && typeof Sky.Cloud.returnMeta === 'object' &&
        !Array.isArray(Sky.Cloud.returnMeta)) ? Sky.Cloud.returnMeta : null;
      let metaAbsentMs = 0;
      let metaClaimedAt = 0;
      let metaDetectedAt = 0;
      let metaActive = false;
      if (cloudMeta) {
        metaAbsentMs = Math.max(0, Number(cloudMeta.absentMs) || 0);
        metaClaimedAt = Math.max(0, Number(cloudMeta.claimedAt) || 0);
        metaDetectedAt = Math.max(0, Number(cloudMeta.at) || 0);
        // Окно возврата из серверной записи переживает save/put и перезагрузку.
        if (metaAbsentMs >= RET_RETURN_MIN_MS && metaClaimedAt <= 0 &&
            metaDetectedAt > 0 && (now - metaDetectedAt) <= RET_RETURN_META_WINDOW_MS) {
          metaActive = true;
        }
      }
      const localLastClaimAt = Math.max(0, Number(rg.lastClaimAt) || 0);
      const lastClaimAt = Math.max(localLastClaimAt, metaClaimedAt);
      const serverActiveAt = Math.max(0, Number(rg.serverActiveAt) || 0);
      const syncAbsentMs = serverActiveAt > 0 ? Math.max(0, now - serverActiveAt) : 0;
      const absentMs = Math.max(syncAbsentMs, metaAbsentMs);
      const absentDays = Math.floor(absentMs / RET_DAY_MS);
      const cooldownLeftMs = lastClaimAt > 0
        ? Math.max(0, RET_RETURN_COOLDOWN_MS - (now - lastClaimAt)) : 0;
      const giftClaimedToday = !!ledger[giftKey] ||
        (lastClaimAt > 0 && retMskDayKey(lastClaimAt) === today);
      const tutorialOk = (Number(g && g.tutorial) || 0) >= 6;
      const absenceOk = metaActive || (absentMs >= RET_RETURN_MIN_MS &&
        !(cloudMeta && metaClaimedAt > 0) &&
        !(cloudMeta && metaDetectedAt > 0 && (now - metaDetectedAt) > RET_RETURN_META_WINDOW_MS));
      const canClaim = !!(g && tutorialOk && !giftClaimedToday &&
        absenceOk && cooldownLeftMs <= 0 && !(cloudMeta && metaClaimedAt > 0));
      if (metaActive && Number(g.returnGift && g.returnGift.serverActiveAt) === 0) {
        // Клиент без серверной метки активности: сохраняем окно локально.
        if (g.returnGift && typeof g.returnGift === 'object') {
          g.returnGift.serverActiveAt = Math.max(0, now - metaAbsentMs);
        }
      }
      const active = !!(g && rg.active === true && typeof rg.day === 'string' && rg.day);
      const dayOfReturn = (typeof rg.day === 'string' && rg.day) ? rg.day : '';
      const base = (rg.base && typeof rg.base === 'object' && !Array.isArray(rg.base))
        ? rg.base : {};
      const counters = this._retCounters();
      const quests = dayOfReturn ? RET_RETURN_QUESTS.map(function (q) {
        const key = 'return:quest:' + rg.day + ':' + q.id;
        const claimed = !!ledger[key];
        const progress = Math.max(0, Math.min(q.goal,
          (counters[q.stat] || 0) - Math.max(0, Number(base[q.stat]) || 0)));
        return {
          id: q.id, title: q.title, desc: q.desc, stat: q.stat,
          goal: q.goal, progress: progress, claimed: claimed,
          ready: !claimed && progress >= q.goal, key: key,
          reward: retCopyReward(q.reward)
        };
      }) : [];
      const anyQuestReady = quests.some(function (q) { return q.ready; });
      const hasOpenQuests = quests.some(function (q) { return !q.claimed; });
      return {
        canClaim: canClaim,
        visible: canClaim || (active && hasOpenQuests),
        active: active,
        day: active ? rg.day : '',
        absentMs: absentMs,
        absentDays: absentDays,
        cooldownLeftMs: cooldownLeftMs,
        serverActiveAt: serverActiveAt,
        lastClaimAt: lastClaimAt,
        giftClaimedToday: giftClaimedToday,
        key: giftKey,
        shieldHours: RET_RETURN_SHIELD_HOURS,
        gift: {
          gems: RET_RETURN_REWARD.gems,
          xp: RET_RETURN_REWARD.xp,
          reward: retCopyReward(RET_RETURN_REWARD),
          cosmetic: Object.assign({}, RET_RETURN_COSMETIC)
        },
        cosmetic: Object.assign({}, RET_RETURN_COSMETIC),
        quests: quests,
        anyQuestReady: anyQuestReady
      };
    },

    claimReturnGift(nowArg) {
      const g = this.game;
      if (!g) return { ok: false, error: 'Нет игры' };
      const now = Number.isFinite(Number(nowArg)) ? Number(nowArg) : Date.now();
      const info = this.returnInfo(now);
      if (info.giftClaimedToday) {
        return { ok: true, already: true, key: info.key,
          reward: retCopyReward(RET_RETURN_REWARD) };
      }
      if (!info.canClaim) {
        const reason = (Number(g.tutorial) || 0) < 6 ? 'tutorial'
          : (info.cooldownLeftMs > 0 ? 'cooldown' : 'absence');
        return { ok: false, error: reason };
      }
      const today = retMskDayKey(now);
      const res = this._retGrantReward(info.key, RET_RETURN_REWARD, {
        kind: 'return', day: today
      });
      if (!res || !res.ok) return { ok: false, error: (res && res.error) || 'grant_failed' };
      const counters = this._retCounters();
      g.returnGift = {
        v: 1, active: true, day: today, lastClaimAt: now, serverActiveAt: now,
        base: {
          collected: counters.collected,
          troopsTrained: counters.troopsTrained,
          wins: counters.wins
        }
      };
      const until = now + RET_RETURN_SHIELD_HOURS * 3600 * 1000;
      g.shieldUntil = Math.max(Number(g.shieldUntil) || 0, until);
      this.changed();
      return {
        ok: true, already: !!res.already, key: info.key,
        reward: retCopyReward(RET_RETURN_REWARD),
        shieldUntil: g.shieldUntil, shieldHours: RET_RETURN_SHIELD_HOURS,
        cosmetic: Object.assign({}, RET_RETURN_COSMETIC)
      };
    },

    claimReturnQuest(id, nowArg) {
      const g = this.game;
      if (!g) return { ok: false, error: 'Нет игры' };
      const now = Number.isFinite(Number(nowArg)) ? Number(nowArg) : Date.now();
      const info = this.returnInfo(now);
      const q = (info.quests || []).find(function (x) { return x.id === id; });
      if (!q) return { ok: false, error: info.active ? 'unknown_reward' : 'no_return' };
      if (q.claimed) return { ok: true, already: true, key: q.key, reward: q.reward };
      if (!info.active) return { ok: false, error: 'no_return' };
      if (!q.ready) return { ok: false, error: 'not_ready' };
      const res = this._retGrantReward(q.key, q.reward, {
        kind: 'return_quest', quest: q.id, day: info.day
      });
      if (!res || !res.ok) return { ok: false, error: (res && res.error) || 'grant_failed' };
      const ledger = this._retLedger();
      let all = true;
      for (const x of RET_RETURN_QUESTS) {
        if (!ledger['return:quest:' + info.day + ':' + x.id]) { all = false; break; }
      }
      if (all) g.returnGift.active = false;
      this.changed();
      return {
        ok: true, already: !!res.already, key: q.key, quest: q.id,
        reward: retCopyReward(q.reward), allDone: all
      };
    },

    ensureOnboard(silent) {
      const g = this.game;
      if (!g || (Number(g.tutorial) || 0) < 6) return false;
      const counters = this._retCounters();
      function fillBase(src) {
        const b = (src && typeof src === 'object' && !Array.isArray(src)) ? src : {};
        return {
          collected: Math.max(0, Math.floor(Number(b.collected) || 0)),
          troopsTrained: Math.max(0, Math.floor(Number(b.troopsTrained) || 0)),
          attacks: Math.max(0, Math.floor(Number(b.attacks) || 0)),
          wins: Math.max(0, Math.floor(Number(b.wins) || 0)),
          buildLevels: Math.max(0, Math.floor(Number(b.buildLevels) || 0)),
          tasks: Math.max(0, Math.floor(Number(b.tasks) || 0))
        };
      }
      if (g.onboard && typeof g.onboard === 'object' && !Array.isArray(g.onboard)) {
        const ob = g.onboard;
        ob.v = 1;
        ob.step = Math.max(0, Math.min(7, Math.floor(Number(ob.step) || 0)));
        ob.startedAt = Math.max(0, Number(ob.startedAt) || 0);
        ob.completedAt = Math.max(0, Number(ob.completedAt) || 0);
        ob.introShown = ob.introShown === true;
        ob.base = fillBase(ob.base);
        return false;
      }
      g.onboard = {
        v: 1, step: 0, startedAt: Date.now(), completedAt: 0,
        introShown: false, base: counters
      };
      if (!silent && this.scheduleSave) this.scheduleSave();
      return true;
    },

    onboardInfo(nowArg) {
      const g = this.game;
      if (!g || (Number(g.tutorial) || 0) < 6) {
        return { active: false, completed: false, step: 0, total: 7, completedSteps: 0 };
      }
      this.ensureOnboard(true);
      const ob = g.onboard;
      if (!ob) return { active: false, completed: false, step: 0, total: 7, completedSteps: 0 };
      const done = Math.max(0, Math.min(7, Math.floor(Number(ob.step) || 0)));
      const total = RET_ONBOARD_STEPS.length;
      if (done >= total) {
        return {
          active: false, completed: true, step: total, total: total,
          completedSteps: total, rewardClaimed: true
        };
      }
      const def = RET_ONBOARD_STEPS[done];
      const counters = this._retCounters();
      const base = ob.base || {};
      const progress = Math.max(0, Math.min(def.goal,
        (counters[def.stat] || 0) - Math.max(0, Number(base[def.stat]) || 0)));
      return {
        active: true, completed: false,
        step: def.n, total: total, completedSteps: done,
        id: def.id, title: def.title, desc: def.desc, icon: def.icon,
        stat: def.stat, goal: def.goal, progress: progress,
        ready: progress >= def.goal,
        reward: retCopyReward(def.reward), key: 'onboard:' + def.n,
        introShown: ob.introShown === true
      };
    },

    claimOnboardStep(nowArg) {
      const g = this.game;
      if (!g) return { ok: false, error: 'Нет игры' };
      const now = Number.isFinite(Number(nowArg)) ? Number(nowArg) : Date.now();
      const info = this.onboardInfo(now);
      if (!info.active) return { ok: false, error: 'Первая неделя уже пройдена' };
      if (!info.ready) return { ok: false, error: 'Цель ещё не выполнена' };
      const def = RET_ONBOARD_STEPS[info.step - 1];
      const res = this._retGrantReward(info.key, def.reward, {
        kind: 'onboard', step: info.step
      });
      if (!res || !res.ok) return { ok: false, error: (res && res.error) || 'grant_failed' };
      const counters = this._retCounters();
      const prev = (g.onboard && typeof g.onboard === 'object') ? g.onboard : {};
      g.onboard = {
        v: 1, step: info.step,
        startedAt: Number(prev.startedAt) > 0 ? Number(prev.startedAt) : now,
        completedAt: info.step === RET_ONBOARD_STEPS.length
          ? now : Math.max(0, Number(prev.completedAt) || 0),
        introShown: prev.introShown === true,
        base: counters
      };
      this.changed();
      return {
        ok: true, already: !!res.already, step: info.step, key: info.key,
        reward: retCopyReward(def.reward),
        completed: info.step === RET_ONBOARD_STEPS.length,
        next: info.step < RET_ONBOARD_STEPS.length ? info.step + 1 : 0
      };
    },

    /* Дневной лимит рекламы: 5 показов в день (день — по серверному времени,
       если Sky.Economy синхронизирован, иначе локальный). */
    AD_DAILY_LIMIT: 5,

    adUsedToday() {
      const g = this.game;
      if (!g) return 0;
      if (String(g.adDay || '') !== this.dayKey()) return 0;
      return Math.max(0, Math.floor(Number(g.adCount) || 0));
    },

    adRemaining() {
      const limit = Math.max(1, Math.floor(Number(this.AD_DAILY_LIMIT) || 5));
      return Math.max(0, limit - this.adUsedToday());
    },

    adAvailable() {
      if (this.adRemaining() <= 0) return false;
      return Date.now() - (this.game.lastAd || 0) >= 3600 * 1000;
    },

    claimAd() {
      if (this.adRemaining() <= 0) return { ok: false, error: 'На сегодня реклама закончилась' };
      if (!this.adAvailable()) return { ok: false, error: 'Приходи через час' };
      const g = this.game;
      const today = this.dayKey();
      if (String(g.adDay || '') !== today) {
        g.adDay = today;
        g.adCount = 0;
      }
      g.adCount = Math.max(0, Math.floor(Number(g.adCount) || 0)) + 1;
      g.lastAd = Date.now();
      g.resources.gems = (g.resources.gems || 0) + 1;
      this.changed();
      return { ok: true, gems: 1, remaining: this.adRemaining() };
    },

    /* Начисление по заказам сервера ВК. Берём только chargeable и только те
       order_id, которых ещё нет в журнале: повторный sync не дублирует гемы.
       refunded пока не обрабатываем — балансом распоряжается сервер.
       Возвращает сумму начисленных алмазов (0 — новых заказов нет). */
    applyGemOrders(orders) {
      const g = this.game;
      if (!g || !Array.isArray(orders)) return 0;
      if (!g.gemOrders || typeof g.gemOrders !== 'object') g.gemOrders = {};
      if (!g.resources || typeof g.resources !== 'object') g.resources = {};
      let added = 0;
      for (const o of orders) {
        if (!o || typeof o !== 'object') continue;
        if (o.status !== 'chargeable') continue;
        const id = (o.order_id == null) ? '' : String(o.order_id);
        if (!id || g.gemOrders[id] != null) continue;
        const gems = Math.max(0, Math.floor(Number(o.gems) || 0));
        g.gemOrders[id] = Date.now();
        if (!gems) continue;
        g.resources.gems = (g.resources.gems || 0) + gems;
        added += gems;
      }
      if (added > 0) this.changed();
      return added;
    },

    /* ================= совет острова ================= */
    dayKey(date) {
      try {
        if (Sky.Economy && typeof Sky.Economy.dayKey === 'function') {
          const k = Sky.Economy.dayKey(date);
          if (typeof k === 'string' && k) return k;
        }
      } catch (e) { /* локальный fallback */ }
      const d = date ? new Date(date) : new Date();
      const p = n => (n < 10 ? '0' : '') + n;
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    },

    // ключ недели — понедельник этой недели (локально) или ISO-неделя
    // серверного времени, когда Sky.Economy синхронизирован с /time.
    weekKey(date) {
      try {
        if (Sky.Economy && typeof Sky.Economy.weekKey === 'function') {
          const k = Sky.Economy.weekKey(date);
          if (typeof k === 'string' && k) return k;
        }
      } catch (e) { /* локальный fallback */ }
      const d = date ? new Date(date) : new Date();
      d.setHours(0, 0, 0, 0);
      const shift = (d.getDay() + 6) % 7;
      d.setDate(d.getDate() - shift);
      return this.dayKey(d);
    },

    _dailyDefs(weekly) {
      if (weekly) {
        return [{
          id: 'battles', title: 'Проведи 5 боёв', icon: 'swords',
          goal: 5, reward: 4, currency: 'gems', stat: 'attacks'
        }];
      }
      return [
        {
          id: 'collect', title: 'Собери 300 ресурсов', icon: 'gold',
          goal: 300, reward: 1, currency: 'gems', stat: 'collected'
        },
        {
          id: 'train', title: 'Обучи 5 войск', icon: 'shield',
          goal: 5, reward: 1, currency: 'gems', stat: 'troopsTrained'
        },
        {
          id: 'win', title: 'Победи в 1 бою', icon: 'swords',
          goal: 1, reward: 1, currency: 'gems', stat: 'wins'
        }
      ];
    },

    _dailySlot(bag, def, stats) {
      if (!bag[def.id] || typeof bag[def.id] !== 'object') {
        bag[def.id] = {
          progress: 0,
          claimed: false,
          base: Number(stats[def.stat] || 0)
        };
      }
      const slot = bag[def.id];
      if (typeof slot.base !== 'number' || !isFinite(slot.base)) {
        slot.base = Number(stats[def.stat] || 0);
      }
      if (typeof slot.claimed !== 'boolean') slot.claimed = !!slot.claimed;
      const value = Number(stats[def.stat] || 0);
      const progress = Math.max(0, Math.min(def.goal, Math.floor(value - slot.base)));
      if (slot.progress !== progress) slot.progress = progress;
      return slot;
    },

    /* Чистое чтение слота без записи в сейв: прогресс считается по дельте
       счётчика от base; если день/неделя не совпали, слот считается пустым. */
    _dailySlotRead(bag, def, stats, live) {
      const raw = (live && bag && typeof bag === 'object' &&
        bag[def.id] && typeof bag[def.id] === 'object') ? bag[def.id] : null;
      const statVal = Number(stats[def.stat] || 0);
      let base = raw && typeof raw.base === 'number' && isFinite(raw.base) ? raw.base : statVal;
      if (raw && raw.base == null) base = statVal;
      const value = Number.isFinite(statVal) ? statVal : 0;
      const progress = Math.max(0, Math.min(def.goal, Math.floor(value - base)));
      return {
        progress: progress,
        claimed: !!(raw && raw.claimed)
      };
    },

    // Ленивая миграция ежедневных поручений: новый день/неделя — новые цели.
    // Явная мутирующая команда (load / tick / claim); чтение её не вызывает.
    ensureDaily(silent) {
      const g = this.game;
      if (!g) return false;
      if (!g.daily || typeof g.daily !== 'object') g.daily = {};
      const d = g.daily;
      const today = this.dayKey();
      const week = this.weekKey();
      let changed = false;

      if (d.day !== today) {
        d.day = today;
        d.tasks = {};
        changed = true;
      }
      if (d.week !== week) {
        d.week = week;
        d.weekly = {};
        changed = true;
      }
      if (!d.tasks || typeof d.tasks !== 'object') { d.tasks = {}; changed = true; }
      if (!d.weekly || typeof d.weekly !== 'object') { d.weekly = {}; changed = true; }

      const stats = g.stats || {};
      const nDaily = Object.keys(d.tasks).length;
      this._dailyDefs(false).forEach(def => this._dailySlot(d.tasks, def, stats));
      if (Object.keys(d.tasks).length !== nDaily) changed = true;
      const nWeekly = Object.keys(d.weekly).length;
      this._dailyDefs(true).forEach(def => this._dailySlot(d.weekly, def, stats));
      if (Object.keys(d.weekly).length !== nWeekly) changed = true;

      if (!silent && changed && this.scheduleSave) this.scheduleSave();
      return changed;
    },

    // пересчёт прогресса по дельтам счётчиков (вызывается UI на changed/tick)
    dailyRefresh() {
      this.ensureDailyOrder(true);
      return this.ensureDaily(true);
    },

    /* Чистое чтение дел: не мутирует сейв (rollover делает tick/load/ensure). */
    dailyTasks(weekly) {
      if (!this.game) return [];
      const g = this.game;
      const d = (g.daily && typeof g.daily === 'object' && !Array.isArray(g.daily)) ? g.daily : null;
      const live = !!(d && (weekly ? d.week === this.weekKey() : d.day === this.dayKey()));
      const bag = live ? (weekly ? d.weekly : d.tasks) : null;
      const stats = g.stats || {};
      return this._dailyDefs(!!weekly).map(def => {
        const val = this._dailySlotRead(bag, def, stats, live);
        return Object.assign({}, def, {
          progress: val.progress,
          claimed: val.claimed,
          ready: !val.claimed && val.progress >= def.goal
        });
      });
    },

    dailyClaimableCount() {
      return this.dailyTasks(false).concat(this.dailyTasks(true))
        .filter(t => t.ready).length;
    },

    dailyClaim(id, weekly) {
      if (!this.game) return { ok: false, error: 'Нет игры' };
      this.ensureDaily(true);
      const defs = this._dailyDefs(!!weekly);
      const def = defs.find(x => x.id === id);
      if (!def) return { ok: false, error: 'Нет такого дела' };
      const bag = weekly ? this.game.daily.weekly : this.game.daily.tasks;
      const slot = this._dailySlot(bag, def, this.game.stats || {});
      if (slot.claimed) return { ok: false, error: 'Уже получено' };
      if (slot.progress < def.goal) return { ok: false, error: 'Ещё не готово' };
      const self = this;
      const localGrant = function () {
        slot.claimed = true;
        self.game.resources[def.currency] =
          (self.game.resources[def.currency] || 0) + def.reward;
        /* Журнал для офлайн-дел: тот же ключ, что у серверной экономики.
           Нужен для синхронизации и прогресса события «Снежные маяки». */
        try {
          if (!self.game.rewardLedger || typeof self.game.rewardLedger !== 'object') {
            self.game.rewardLedger = {};
          }
          const key = (weekly ? 'weekly:' + self.weekKey() : 'daily:' + self.dayKey()) +
            ':' + def.id;
          if (!self.game.rewardLedger[key]) {
            self.game.rewardLedger[key] = {
              at: Date.now(),
              reward: { gems: def.currency === 'gems' ? def.reward : 0 },
              meta: { kind: weekly ? 'weekly' : 'daily', id: def.id }
            };
          }
        } catch (e) { /* ignore */ }
        self.changed();
        return { ok: true, reward: def.reward, currency: def.currency };
      };
      if (economyOnline()) {
        const kind = weekly ? 'weekly' : 'daily';
        try {
          const r = Sky.Economy.tryClaim(kind, def.id, localGrant);
          if (r && typeof r.then === 'function') {
            return r.then(function (res) {
              if (res && res._fallback) {
                if (res.ok && typeof res.reward === 'number') return res;
                if (res.ok === false) return { ok: false, error: res.error || 'Не получилось' };
                return { ok: true, already: false, reward: def.reward, currency: def.currency };
              }
              if (!res || res.ok === false) {
                return { ok: false, error: economyErrorText(res), code: res && res.error };
              }
              const rw = res.reward && typeof res.reward === 'object' ? res.reward : {};
              const gems = Number.isFinite(Number(rw.gems)) ? Math.max(0, Math.floor(Number(rw.gems))) : def.reward;
              return {
                ok: true, already: !!res.already,
                reward: gems, currency: def.currency
              };
            });
          }
          if (r && r.ok && r.reward && typeof r.reward === 'object') {
            return {
              ok: true, already: !!r.already,
              reward: Math.max(0, Math.floor(Number(r.reward.gems) || 0)) || def.reward,
              currency: def.currency
            };
          }
          return r;
        } catch (e) { /* ниже локальный путь */ }
      }
      return localGrant();
    },

    /* ================= приказ дня =================
       Один выбор из трёх поручений на сутки. Прогресс считается по тем же
       счётчикам, что и «Совет острова», поэтому приказ нельзя накрутить
       повторным открытием панели. Выбор и награда хранятся в сейве. */
    _dailyOrderDefs() {
      return [
        {
          id: 'raid', title: 'Дерзкий налёт', desc: 'Выиграй 2 боя',
          icon: 'swords', goal: 2, stat: 'wins', reward: 6,
          bonus: { currency: 'gold', amount: 1250 }
        },
        {
          id: 'build', title: 'Большая стройка', desc: 'Подними 2 уровня зданий',
          icon: 'hammer', goal: 2, stat: 'levels', reward: 5,
          bonus: { currency: 'elixir', amount: 1250 }
        },
        {
          id: 'harvest', title: 'Богатый улов', desc: 'Собери 1500 ресурсов',
          icon: 'gold', goal: 1500, stat: 'collected', reward: 4,
          bonus: { currency: 'gold', amount: 750 }
        }
      ];
    },

    buildingLevels() {
      let n = 0;
      for (const b of this.game.buildings || []) {
        if (b && b.level > 0) n += b.level;
      }
      return n;
    },

    _dailyOrderValue(id) {
      if (id === 'levels') return this.buildingLevels();
      return Number((this.game.stats || {})[id] || 0);
    },

    ensureDailyOrder(silent) {
      const g = this.game;
      if (!g) return false;
      const today = this.dayKey();
      let o = g.dailyOrder;
      let changed = false;
      if (!o || typeof o !== 'object' || Array.isArray(o)) {
        o = g.dailyOrder = {};
        changed = true;
      }
      if (o.day !== today) {
        o.day = today;
        o.id = null;
        o.base = 0;
        o.claimed = false;
        changed = true;
      }
      if (o.id != null && !this._dailyOrderDefs().some(d => d.id === o.id)) {
        o.id = null;
        o.base = 0;
        o.claimed = false;
        changed = true;
      }
      if (typeof o.base !== 'number' || !isFinite(o.base)) { o.base = 0; changed = true; }
      if (typeof o.claimed !== 'boolean') { o.claimed = !!o.claimed; changed = true; }
      if (!silent && changed && this.scheduleSave) this.scheduleSave();
      return changed;
    },

    /* Текущий приказ: либо {picked:false, choices:[...]}, либо
       {picked:true, def, progress, ready, claimed}. Чистое чтение без
       мутаций сейва: смена дня применяется в ensureDailyOrder/tick/load. */
    dailyOrder() {
      if (!this.game) return { picked: false, choices: [] };
      const defs = this._dailyOrderDefs();
      const g = this.game;
      const o = (g.dailyOrder && typeof g.dailyOrder === 'object' &&
        !Array.isArray(g.dailyOrder)) ? g.dailyOrder : null;
      const live = !!(o && o.day === this.dayKey());
      const def = live && o.id != null ? defs.find(d => d.id === o.id) : null;
      if (!def) return { picked: false, choices: defs };
      const value = this._dailyOrderValue(def.stat);
      const rawBase = Number(o.base);
      const base = (o.base != null && isFinite(rawBase)) ? rawBase : value;
      const progress = Math.max(0, Math.min(def.goal, Math.floor(value - base)));
      const claimed = !!o.claimed;
      return {
        picked: true,
        def: def,
        progress: progress,
        goal: def.goal,
        ready: !claimed && progress >= def.goal,
        claimed: claimed
      };
    },

    pickDailyOrder(id) {
      if (!this.game) return { ok: false, error: 'Нет игры' };
      this.ensureDailyOrder(true);
      const def = this._dailyOrderDefs().find(d => d.id === id);
      if (!def) return { ok: false, error: 'Нет такого приказа' };
      const o = this.game.dailyOrder;
      if (o.id && o.id !== id) return { ok: false, error: 'Приказ уже выбран' };
      if (o.id === id) return { ok: true, already: true, def: def };
      o.id = id;
      o.base = this._dailyOrderValue(def.stat);
      o.claimed = false;
      this.scheduleSave();
      this.changed();
      try { Sky.Bus.emit('daily:order', { action: 'pick', id: id }); } catch (e) { /* ignore */ }
      return { ok: true, def: def };
    },

    claimDailyOrder() {
      if (!this.game) return { ok: false, error: 'Нет игры' };
      this.ensureDailyOrder(true);
      const cur = this.dailyOrder();
      if (!cur.picked) return { ok: false, error: 'Сначала выбери приказ' };
      if (cur.claimed) return { ok: false, error: 'Уже получено' };
      if (!cur.ready) return { ok: false, error: 'Ещё не готово' };
      const def = cur.def;
      const self = this;
      const bonusCurrency = def.bonus && def.bonus.currency ? def.bonus.currency : '';
      const localGrant = function () {
        self.game.dailyOrder.claimed = true;
        self.game.resources.gems = (self.game.resources.gems || 0) + def.reward;
        let bonus = 0;
        if (def.bonus && def.bonus.currency && def.bonus.amount > 0) {
          bonus = self.gain(def.bonus.currency, def.bonus.amount);
        }
        try {
          if (!self.game.rewardLedger || typeof self.game.rewardLedger !== 'object') {
            self.game.rewardLedger = {};
          }
          const day = self.game.dailyOrder.day || self.dayKey();
          const key = 'order:' + day + ':' + def.id;
          if (!self.game.rewardLedger[key]) {
            self.game.rewardLedger[key] = {
              at: Date.now(),
              reward: { gems: def.reward },
              meta: { kind: 'order', id: def.id }
            };
          }
        } catch (e) { /* ignore */ }
        self.scheduleSave();
        self.changed();
        try { Sky.Bus.emit('daily:order', { action: 'claim', id: def.id, reward: def.reward }); } catch (e) { /* ignore */ }
        return { ok: true, reward: def.reward, bonus: bonus, bonusCurrency: bonusCurrency };
      };
      if (economyOnline()) {
        try {
          const r = Sky.Economy.tryClaim('order', def.id, localGrant);
          if (r && typeof r.then === 'function') {
            return r.then(function (res) {
              if (res && res._fallback) {
                if (res.ok && typeof res.reward === 'number') return res;
                if (res.ok === false) return { ok: false, error: res.error || 'Не получилось' };
                return { ok: true, already: false, reward: def.reward, bonus: 0, bonusCurrency: bonusCurrency };
              }
              if (!res || res.ok === false) {
                return { ok: false, error: economyErrorText(res), code: res && res.error };
              }
              const rw = res.reward && typeof res.reward === 'object' ? res.reward : {};
              const gems = Number.isFinite(Number(rw.gems)) ? Math.max(0, Math.floor(Number(rw.gems))) : def.reward;
              let bonus = 0;
              if (bonusCurrency) bonus = Math.max(0, Math.floor(Number(rw[bonusCurrency]) || 0));
              try { Sky.Bus.emit('daily:order', { action: 'claim', id: def.id, reward: gems }); } catch (e) { /* ignore */ }
              return {
                ok: true, already: !!res.already,
                reward: gems, bonus: bonus, bonusCurrency: bonusCurrency
              };
            });
          }
          if (r && r.ok && r.reward && typeof r.reward === 'object') {
            const rw = r.reward;
            const gems = Math.max(0, Math.floor(Number(rw.gems) || 0)) || def.reward;
            let bonus = 0;
            if (bonusCurrency) bonus = Math.max(0, Math.floor(Number(rw[bonusCurrency]) || 0));
            return { ok: true, already: !!r.already, reward: gems, bonus: bonus, bonusCurrency: bonusCurrency };
          }
          return r;
        } catch (e) { /* ниже локальный путь */ }
      }
      return localGrant();
    },

    obstacleJobs() {
      const now = this.now();
      let n = 0;
      for (const o of this.game.obstacles || []) {
        if (o.end && o.end > now) n++;
      }
      return n;
    },

    freeBuilders() {
      return Math.max(0, this.game.builders - this.activeJobs() - this.obstacleJobs());
    },

    isUnderConstruction(b) { return !b.level || b.level <= 0; },

    isUpgrading(b) { return !!(b.upTo && b.upEnd && b.upEnd > this.now()); },

    // Улучшается ли здание данного типа, и при этом нет другого рабочего
    // здания того же типа. Пока идёт улучшение, здание полностью неактивно.
    isBuildingUpgrading(type) {
      if (!this.game || !type) return false;
      let upgrading = false;
      for (const b of this.game.buildings) {
        if (!b || b.type !== type || !(b.level > 0)) continue;
        if (this.isUpgrading(b)) upgrading = true;
        else return false;
      }
      return upgrading;
    },

    progress(b) {
      if (!b.upEnd) return 1;
      const total = b.upTime || 1;
      return Math.max(0, Math.min(1, 1 - (b.upEnd - this.now()) / total));
    },

    canPlace(type, x, y, ignoreUid) {
      const d = this.def(type);
      if (!d) return false;
      const [w, h] = d.size;
      if (x < 0 || y < 0 || x + w > C.GRID || y + h > C.GRID) return false;
      for (const b of this.game.buildings) {
        if (ignoreUid != null && b.uid === ignoreUid) continue;
        const bd = this.def(b.type);
        if (!bd) continue;
        const [bw, bh] = bd.size;
        if (x < b.x + bw && x + w > b.x && y < b.y + bh && y + h > b.y) return false;
      }
      // препятствия занимают свою клетку
      for (const o of this.game.obstacles || []) {
        if (x < o.x + 1 && x + w > o.x && y < o.y + 1 && y + h > o.y) return false;
      }
      return true;
    },

    // пересечение здания с другими зданиями по актуальным размерам
    buildingOverlaps(b) {
      const d = this.def(b.type);
      if (!d) return false;
      const [w, h] = d.size;
      for (const o of this.game.buildings) {
        if (o.uid === b.uid) continue;
        const od = this.def(o.type);
        if (!od) continue;
        const [ow, oh] = od.size;
        if (b.x < o.x + ow && b.x + w > o.x && b.y < o.y + oh && b.y + h > o.y) return true;
      }
      return false;
    },

    // ближайшее свободное место по спирали от текущей позиции (x,y — левый верхний угол)
    nearestFreeSpot(type, x, y, ignoreUid) {
      if (this.canPlace(type, x, y, ignoreUid)) return { x, y };
      for (let r = 1; r <= C.GRID; r++) {
        for (let dx = -r; dx <= r; dx++) {
          for (let dy = -r; dy <= r; dy++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const nx = x + dx, ny = y + dy;
            if (this.canPlace(type, nx, ny, ignoreUid)) return { x: nx, y: ny };
          }
        }
      }
      return null;
    },

    freeObstacleCell(x, y, ignoreUid) {
      if (x < 0 || y < 0 || x >= C.GRID || y >= C.GRID) return false;
      if (this.at(x, y)) return false;
      for (const o of this.game.obstacles || []) {
        if (o.uid === ignoreUid) continue;
        if (o.x === x && o.y === y) return false;
      }
      return true;
    },

    nearestFreeObstacleSpot(x, y, ignoreUid) {
      if (this.freeObstacleCell(x, y, ignoreUid)) return { x, y };
      for (let r = 1; r <= C.GRID; r++) {
        for (let dx = -r; dx <= r; dx++) {
          for (let dy = -r; dy <= r; dy++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const nx = x + dx, ny = y + dy;
            if (this.freeObstacleCell(nx, ny, ignoreUid)) return { x: nx, y: ny };
          }
        }
      }
      return null;
    },

    /* ================= обучение: миграция сейвов ================= */
    // Старые сейвы не знали поля tutorial. Не навязываем обучение тем, кто
    // уже играл: при заметном прогрессе (Цитадель > 1, больше стартовых
    // зданий, бои, звёзды ПвЕ) считаем обучение пройденным (6). Сейв без
    // прогресса начинает с шага 1. Явные значения 1–6 не трогаем, поэтому
    // незаконченное обучение продолжается с того же шага (M2).
    migrateTutorial(g) {
      if (!g) return false;
      const START_BUILDINGS = 9;
      const raw = g.tutorial;
      const hasRaw = raw != null && raw !== '' && isFinite(Number(raw));
      if (hasRaw) {
        const n = Math.max(0, Math.min(6, Math.floor(Number(raw))));
        g.tutorial = n;
        if (n > 0) {
          if (typeof g.tutorialGold !== 'number' || !isFinite(g.tutorialGold) || g.tutorialGold < 0) {
            g.tutorialGold = 0;
          }
          return false;
        }
      }
      let progress = false;
      const buildings = Array.isArray(g.buildings) ? g.buildings : [];
      const th = buildings.find(b => b && b.type === 'citadel');
      if (th && (th.level || 0) > 1) progress = true;
      if (!progress && buildings.length > START_BUILDINGS) progress = true;
      if (!progress && g.stats && (g.stats.attacks || 0) > 0) progress = true;
      if (!progress && Array.isArray(g.attackLog) && g.attackLog.length > 0) progress = true;
      if (!progress && g.pve && g.pve.stars && typeof g.pve.stars === 'object') {
        for (const k in g.pve.stars) {
          if ((g.pve.stars[k] | 0) > 0) { progress = true; break; }
        }
      }
      g.tutorial = progress ? 6 : 1;
      g.tutorialGold = 0;
      return true;
    },

    // миграция старых сейвов после изменения размеров зданий
    migrateLayout() {
      const g = this.game;
      if (!g || !Array.isArray(g.buildings)) return;
      for (const b of g.buildings) {
        if (!this.buildingOverlaps(b)) continue;
        const spot = this.nearestFreeSpot(b.type, b.x, b.y, b.uid);
        if (spot) { b.x = spot.x; b.y = spot.y; }
      }
      g.obstacles = Array.isArray(g.obstacles) ? g.obstacles : [];
      for (const o of g.obstacles) {
        if (!this.at(o.x, o.y)) continue;
        const spot = this.nearestFreeObstacleSpot(o.x, o.y, o.uid);
        if (spot) { o.x = spot.x; o.y = spot.y; }
      }
    },

    buildCost(type) {
      const d = this.levelDef(type, 1);
      return d ? { cost: d.cost || 0, currency: d.currency || 'gold', time: d.time || 0 } : null;
    },

    place(type, x, y, free) {
      const d = this.def(type);
      if (!d) return { ok: false, error: 'Неизвестное здание' };
      // стены, хижина бригады и ловушки не занимают бригаду и ставятся мгновенно
      const isTrap = d.category === 'trap';
      const instant = type === 'wall' || type === 'masters_house' || isTrap;
      if (!free) {
        if (!this.unlocked(type)) return { ok: false, error: 'Ещё не открыто' };
        if (isTrap) {
          if (this.trapCount() >= this.trapLimit()) return { ok: false, error: 'Достигнут лимит ловушек' };
          if (this.trapCountOf(type) >= this.trapLimitOf(type)) {
            return { ok: false, error: 'Достигнут лимит таких ловушек' };
          }
        } else if (this.countOf(type) >= this.limitOf(type)) {
          return { ok: false, error: 'Достигнут лимит зданий' };
        }
        if (!instant && this.freeBuilders() <= 0) return { ok: false, error: 'Нет свободных бригад' };
        if (!this.canPlace(type, x, y)) return { ok: false, error: 'Здесь нельзя строить' };
        const c = this.buildCost(type);
        if (c && !this.canAfford(c.cost, c.currency)) return { ok: false, error: 'Не хватает ресурсов' };
        if (c) this.spend(c.cost, c.currency);
      }
      const b = {
        uid: this.game.nextUid++,
        type, x, y,
        level: (free || instant) ? 1 : 0,
        upTo: (free || instant) ? null : 1,
        upEnd: (free || instant) ? null : this.now() + (this.buildCost(type).time || 5) * 1000,
        upTime: (free || instant) ? 0 : (this.buildCost(type).time || 5) * 1000,
        lastCollect: this.now(),
        stored: 0
      };
      this.game.buildings.push(b);
      this.syncBuilders();
      this.changed();
      try {
        if (Sky.Events && typeof Sky.Events.onBuildingPlaced === 'function') {
          const sz = d.size || [1, 1];
          Sky.Events.onBuildingPlaced(b.x, b.y, sz[0], sz[1]);
        }
      } catch (e) { /* сугробы не должны ломать стройку */ }
      return { ok: true, building: b };
    },

    upgrade(uid) {
      const b = this.byUid(uid);
      if (!b) return { ok: false, error: 'Здание не найдено' };
      if (this.isUpgrading(b)) return { ok: false, error: 'Уже улучшается' };
      if (this.isUnderConstruction(b)) return { ok: false, error: 'Сначала достройте' };
      if (b.type === 'citadel') {
        const next = this.levelDef('citadel', b.level + 1);
        if (!next) return { ok: false, error: 'Скоро здесь будет Цитадель 11!' };
      }
      const nextLevel = b.level + 1;
      const ld = this.levelDef(b.type, nextLevel);
      if (!ld) return { ok: false, error: 'Максимальный уровень' };
      const maxLvl = this.maxLevelFor(b.type);
      if (nextLevel > maxLvl) {
        const thDef = this.townHallDef();
        const thLabel = (thDef && thDef.name) || 'Цитадель';
        const needTH = (ld && (ld.th || 1)) || 0;
        if (needTH > this.thLevel()) {
          return { ok: false, error: 'Нужна ' + thLabel + ' ' + needTH };
        }
        return { ok: false, error: 'Максимальный уровень' };
      }
      if (b.type === 'citadel') {
        const gate = this.citadelGate(nextLevel);
        if (!gate.ok) return { ok: false, error: gate.error, gate: gate };
      }
      const isWall = b.type === 'wall';
      // Ловушки, как и стены, улучшаются мгновенно и не занимают бригаду:
      // ребёнку не нужно ждать и разбираться с очередью бригад.
      const isInstant = isWall || this.isTrap(b.type);
      if (!isInstant && this.freeBuilders() <= 0) return { ok: false, error: 'Нет свободных бригад' };
      if (!this.canAfford(ld.cost || 0, ld.currency || 'gold')) return { ok: false, error: 'Не хватает ресурсов' };
      this.spend(ld.cost || 0, ld.currency || 'gold');
      if (isInstant) {
        b.level = nextLevel;
        b.upTo = null;
        b.upEnd = null;
        b.upTime = 0;
      } else {
        b.upTo = nextLevel;
        b.upTime = (ld.time || 5) * 1000;
        b.upEnd = this.now() + b.upTime;
        // Здание на время улучшения полностью неактивно: сбрасываем
        // накопленное и начинаем добычу только после завершения работ.
        b.stored = 0;
        b.lastCollect = this.now();
        // Очередь тренировки стоит, пока идёт улучшение казармы/Логова.
        // Запоминаем окно паузы, чтобы офлайн не «догонял» войска (M3).
        this._noteTrainingPause(b);
      }
      this.changed();
      return { ok: true };
    },

    finishNow(uid) {
      const b = this.byUid(uid);
      if (!b || !b.upEnd) return { ok: false };
      const left = Math.max(0, (b.upEnd - this.now()) / 1000);
      const cost = this.boostCost(left);
      if (this.amount('gems') < cost) return { ok: false, error: 'Не хватает алмазов' };
      this.spend(cost, 'gems');
      const now = this.now();
      b.upEnd = now;
      // Ускорение завершает и паузу тренировки: очередь не должна «ждать»
      // уже закончившееся улучшение.
      this._endTrainingPause(b.type, now);
      this.tick(true);
      this.changed();
      return { ok: true, cost };
    },

    cancelUpgrade(uid) {
      const b = this.byUid(uid);
      if (!b || !b.upEnd) return { ok: false };
      if (this.isUnderConstruction(b)) {
        this.game.buildings = this.game.buildings.filter(x => x.uid !== uid);
        const c = this.buildCost(b.type);
        if (c) { this.game.resources[c.currency] = this.amount(c.currency) + (c.cost || 0); }
      } else {
        const ld = this.levelDef(b.type, b.upTo);
        if (ld) { this.game.resources[ld.currency || 'gold'] = this.amount(ld.currency || 'gold') + (ld.cost || 0) * 0.5; }
        b.upTo = null; b.upEnd = null;
        // Отмена — тоже конец простоя: добыча начинается с этого момента.
        this._endTrainingPause(b.type, this.now());
        this._applyTrainingPause(this.now());
        b.lastCollect = this.now();
        b.stored = 0;
      }
      this.changed();
      return { ok: true };
    },

    move(uid, x, y) {
      const b = this.byUid(uid);
      if (!b) return { ok: false };
      if (!this.canPlace(b.type, x, y, uid)) return { ok: false, error: 'Здесь нельзя ставить' };
      b.x = x; b.y = y;
      this.changed();
      try {
        if (Sky.Events && typeof Sky.Events.onBuildingPlaced === 'function') {
          const d = this.def(b.type);
          const sz = (d && d.size) || [1, 1];
          Sky.Events.onBuildingPlaced(b.x, b.y, sz[0], sz[1]);
        }
      } catch (e) { /* сугробы не должны ломать перенос */ }
      return { ok: true };
    },

    sell(uid) {
      const b = this.byUid(uid);
      if (!b || b.type === 'citadel') return { ok: false, error: 'Цитадель продать нельзя' };
      // Зал героев не продаётся: иначе уже прокачанные герои остались бы без
      // Зала и сервер помечал бы такой честный сейв как подозрительный.
      if (b.type === 'heroes_hall' || b.type === 'hero_hall') {
        return { ok: false, error: 'Зал героев продать нельзя' };
      }
      // Небесная крепость хранит награды войны и подкрепления — продавать нельзя.
      if (b.type === 'sky_fortress' || b.type === 'clan_castle') {
        return { ok: false, error: 'Нельзя продать' };
      }
      const ld = this.levelDef(b.type, b.level);
      if (ld && ld.cost) {
        this.game.resources[ld.currency || 'gold'] = this.amount(ld.currency || 'gold') + Math.floor(ld.cost * 0.5);
      }
      this.game.buildings = this.game.buildings.filter(x => x.uid !== uid);
      this.syncBuilders();
      this.changed();
      return { ok: true };
    },

    /* ================= препятствия ================= */
    obstacleSeconds(kind) {
      return OBSTACLE_SECONDS[kind] || 6;
    },

    obstacleAt(x, y) {
      for (const o of this.game.obstacles || []) {
        if (o.x === x && o.y === y) return o;
      }
      return null;
    },

    randomObstacleCell() {
      const G = C.GRID;
      for (let tries = 0; tries < 300; tries++) {
        const x = Math.floor(Math.random() * G);
        const y = Math.floor(Math.random() * G);
        if (!this.at(x, y) && !this.obstacleAt(x, y)) return { x, y };
      }
      for (let y = 0; y < G; y++) {
        for (let x = 0; x < G; x++) {
          if (!this.at(x, y) && !this.obstacleAt(x, y)) return { x, y };
        }
      }
      return null;
    },

    spawnObstacle() {
      const pos = this.randomObstacleCell();
      if (!pos) return null;
      const kind = OBSTACLE_KINDS[Math.floor(Math.random() * OBSTACLE_KINDS.length)];
      const o = {
        uid: this.game.nextUid++,
        kind, x: pos.x, y: pos.y, end: null
      };
      this.game.obstacles.push(o);
      return o;
    },

    // оффлайн-респавн: одно препятствие раз в 8 часов, максимум 30
    respawnObstacles(now) {
      const g = this.game;
      if (!g.lastObstacle) { g.lastObstacle = now; return false; }
      const n = Math.floor((now - g.lastObstacle) / OBSTACLE_PERIOD);
      if (n <= 0) return false;
      let spawned = 0;
      for (let i = 0; i < n && g.obstacles.length < OBSTACLE_MAX; i++) {
        if (this.spawnObstacle()) spawned++;
      }
      g.lastObstacle += n * OBSTACLE_PERIOD;
      return spawned > 0;
    },

    removeObstacle(uid) {
      const o = (this.game.obstacles || []).find(x => x.uid === uid);
      if (!o) return { ok: false, error: 'Препятствие не найдено' };
      if (o.end) return { ok: false, error: 'Уже убирается' };
      if (this.freeBuilders() <= 0) return { ok: false, error: 'Нет свободных бригад' };
      o.end = this.now() + this.obstacleSeconds(o.kind) * 1000;
      this.changed();
      return { ok: true, obstacle: o };
    },

    /* ================= добыча ================= */
    collectorInfo(b) {
      if (!b) return null;
      const d = this.def(b.type);
      if (!d) return null;
      // Строящееся или улучшающееся здание не добывает: полосы/иконки сбора
      // и «Собрать всё» его не видят. pendingLoot вернёт 0.
      if (b.level <= 0) return null;
      if (this.isUpgrading(b)) return null;
      const ld = this.levelDef(b.type, b.level);
      if (!ld || !ld.production) return null;
      const perHour = ld.production * C.PRODUCTION_MULT;
      const cap = ld.capacity || 0;
      const hours = Math.max(0, (this.now() - (b.lastCollect || this.now())) / 3600000);
      const amount = Math.min(cap, Math.floor(perHour * hours) + (b.stored || 0));
      return { amount, cap, perHour, currency: this.resourceOf(b.type) || 'gold' };
    },

    pendingLoot(b) {
      const info = this.collectorInfo(b);
      return info ? info.amount : 0;
    },

    collect(uid) {
      const b = this.byUid(uid);
      if (!b) return 0;
      const info = this.collectorInfo(b);
      if (!info) return 0;
      const added = this.gain(info.currency, info.amount);
      if (added > 0) this.addStat('collected', added);
      this._trackTutorialCollect(info.currency, added);
      const leftover = info.amount - added;
      b.stored = 0;
      if (leftover > 0) {
        // сохраняем остаток, «сдвигая» время назад
        const hoursBack = info.perHour > 0 ? leftover / info.perHour : 0;
        b.lastCollect = this.now() - hoursBack * 3600000;
        b.stored = 0;
      } else {
        b.lastCollect = this.now();
      }
      this.changed();
      return added;
    },

    /* Снимок «Собрать всё» без изменения состояния: сколько накоплено и
       сколько реально влезет в склады. Кнопка показывает сумму с учётом
       свободного места, а не «сырое» накопление (L1). Порядок обхода тот же,
       что в collectAll(), поэтому цифры совпадают. */
    collectAllPreview() {
      const out = {
        gold: { pending: 0, add: 0 },
        elixir: { pending: 0, add: 0 },
        dark: { pending: 0, add: 0 }
      };
      const room = {
        gold: Math.max(0, this.capacity('gold') - this.amount('gold')),
        elixir: Math.max(0, this.capacity('elixir') - this.amount('elixir')),
        dark: Math.max(0, this.capacity('dark') - this.amount('dark'))
      };
      for (const b of this.game.buildings) {
        const info = this.collectorInfo(b);
        if (!info || info.amount <= 0) continue;
        const cur = info.currency || 'gold';
        const slot = out[cur];
        if (!slot) continue;
        slot.pending += info.amount;
        const take = Math.min(info.amount, Math.max(0, room[cur] || 0));
        slot.add += take;
        room[cur] = Math.max(0, (room[cur] || 0) - take);
      }
      const total = out.gold.add + out.elixir.add + out.dark.add;
      const pendingTotal = out.gold.pending + out.elixir.pending + out.dark.pending;
      return {
        gold: out.gold, elixir: out.elixir, dark: out.dark,
        total: total,
        pendingTotal: pendingTotal,
        // Часть накопленного не помещается в склады.
        overflow: pendingTotal > total
      };
    },

    collectAll() {
      const now = this.now();
      let total = 0;
      let overflow = false;
      const byCur = { gold: 0, elixir: 0, dark: 0 };
      for (const b of this.game.buildings) {
        const info = this.collectorInfo(b);
        if (!info || info.amount <= 0) continue;
        const added = this.gain(info.currency, info.amount);
        const leftover = info.amount - added;
        byCur[info.currency] = (byCur[info.currency] || 0) + added;
        total += added;
        b.stored = 0;
        if (leftover > 0) {
          // как в collect(): не влезло — возвращаем остаток, сдвигая время назад
          overflow = true;
          if (info.perHour > 0) {
            b.lastCollect = now - (leftover / info.perHour) * 3600000;
          } else {
            b.stored = leftover; // нет выработки — храним остаток как есть
          }
        } else {
          b.lastCollect = now;
        }
      }
      if (total > 0) this.addStat('collected', total);
      if (total > 0) this._trackTutorialCollect('gold', byCur.gold || 0);
      if (total > 0 || overflow) this.changed();
      if (overflow) Sky.Bus.emit('loot:full');
      if (total > 0) Sky.Bus.emit('loot:collect', byCur);
      return byCur;
    },

    /* Шаг обучения «Собери 50 золота» закрывается по факту сбора золота.
       Считаем только золото: сбор эфира/мрака обучение не двигает, а
       collectAll() учитывается наравне с одиночным сбором (M1). */
    _trackTutorialCollect(cur, added) {
      const g = this.game;
      if (!g || !added || cur !== 'gold') return 0;
      if ((g.tutorial || 0) !== 1) return 0;
      g.tutorialGold = Math.max(0, Number(g.tutorialGold) || 0) + Math.max(0, added);
      if (g.tutorialGold < 50) return 0;
      this.completeTutorialCollect();
      return g.tutorialGold;
    },

    // Завершает шаг 1 обучения (идемпотентно).
    completeTutorialCollect() {
      const g = this.game;
      if (!g || (g.tutorial || 0) !== 1) return false;
      g.tutorial = 2;
      if (Sky.Bus) Sky.Bus.emit('tutorial:step', 2);
      return true;
    },

    boost(uid) { return this.finishNow(uid); },

    /* ================= армия ================= */
    armyCap() {
      let cap = 0;
      for (const b of this.game.buildings) {
        if (b.type !== 'airship' || b.level <= 0) continue;
        // Улучшающийся лагерь/дирижабль не вмещает войска, пока идут работы.
        if (this.isUpgrading(b)) continue;
        const ld = this.levelDef(b.type, b.level);
        if (ld && ld.capacity) cap += ld.capacity;
      }
      return cap;
    },

    armyUsed() {
      let used = 0;
      for (const id in this.game.army) {
        const n = this.game.army[id] || 0;
        if (!n) continue;
        const u = Sky.Data.units[id];
        used += n * ((u && u.housing) || 1);
      }
      return used;
    },

    trainingUsed() {
      let used = 0;
      for (const t of this.game.training || []) {
        const u = Sky.Data.units[t.unitId];
        used += (t.count || 0) * ((u && u.housing) || 1);
      }
      return used;
    },

    /* ================= исследования войск («Свитки Мастерской») ================= */
    // ECON-хук: при балансировке сюда добавятся множители цены/времени
    // исследований (сейчас формулы работают без множителей).
    _researchState() {
      const g = this.game;
      if (!g) return { levels: {}, spells: { levels: {} }, job: null };
      if (!g.research || typeof g.research !== 'object') {
        g.research = { levels: {}, spells: { levels: {} }, job: null };
      }
      if (!g.research.levels || typeof g.research.levels !== 'object') g.research.levels = {};
      if (g.research.job === undefined) g.research.job = null;
      if (!g.research.spells || typeof g.research.spells !== 'object') {
        g.research.spells = { levels: {} };
      }
      if (!g.research.spells.levels || typeof g.research.spells.levels !== 'object') {
        g.research.spells.levels = {};
      }
      return g.research;
    },

    // прежняя формула: уровень войск зависел от лаборатории и Цитадели
    _legacyUnitLevel(id) {
      const u = Sky.Data.units[id];
      if (!u) return 1;
      const lab = this.labLevel();
      let best = 1;
      for (const l of u.levels) if ((l.labLevel || 0) <= lab && (l.th || 1) <= this.thLevel()) best = l.lvl;
      return best;
    },

    // До появления ветки исследований уровень заклинания зависел только
    // от фабрики и Цитадели. Формула оставлена для миграции сейвов.
    _legacySpellLevel(id) {
      const d = this.spellDef(id);
      if (!d || !d.levels || !d.levels.length) return 0;
      const fac = this.spellFactoryFor(id);
      if (fac <= 0) return 0;
      const caps = { 1: 1, 2: 2, 3: 3, 4: 5, 5: 7 };
      const cap = caps[fac] || fac;
      const th = this.thLevel();
      let best = 0;
      for (const l of d.levels) {
        const lvl = l.lvl || 0;
        if ((l.th || 1) > th) continue;
        if (lvl > cap) continue;
        if (lvl > best) best = lvl;
      }
      return best;
    },

    // Дозаполняем ветку заклинаний у старых сейвов. Уже изученные уровни
    // не трогаем: новая система могла успеть их изменить.
    migrateSpellResearch() {
      const g = this.game;
      if (!g) return;
      if (!g.research || typeof g.research !== 'object') {
        g.research = { levels: {}, spells: { levels: {} }, job: null };
      }
      if (!g.research.spells || typeof g.research.spells !== 'object') {
        g.research.spells = { levels: {} };
      }
      if (!g.research.spells.levels || typeof g.research.spells.levels !== 'object') {
        g.research.spells.levels = {};
      }
      // Новые игры и уже мигрированные сейвы не получают бесплатных
      // уровней за одну лишь постройку фабрики.
      if (g.research.spells.migrated) return;
      const spells = (Sky.Data && Sky.Data.spells) || {};
      for (const id in spells) {
        if (g.research.spells.levels[id] != null) continue;
        const lvl = this._legacySpellLevel(id);
        if (lvl > 0) g.research.spells.levels[id] = lvl;
      }
      g.research.spells.migrated = true;
    },

    // исследованный уровень войска (1 — базовый, даже без Мастерской)
    researchLevel(id) {
      const u = Sky.Data.units[id];
      if (!u || !u.levels || !u.levels.length) return 0;
      const r = this._researchState();
      const raw = r.levels[id] | 0;
      const lvl = raw > 0 ? raw : 1;
      return Math.max(1, Math.min(u.levels.length, lvl));
    },

    // Мастерская ограничивает потолок: её уровень + 1, но не выше данных (7)
    maxResearchLevel(id) {
      const u = Sky.Data.units[id];
      if (!u || !u.levels || !u.levels.length || u.kind === 'hero') return 0;
      return Math.max(1, Math.min(10, this.labLevel() + 1, u.levels.length));
    },

    nextResearchDef(id) {
      const u = Sky.Data.units[id];
      if (!u || !u.levels) return null;
      const cur = this.unitLevel(id);
      return u.levels[cur] || null;
    },

    // Цена исследования — эликсир: раньше это были «8 обучений» (рыцарь 2 ур.
    // стоил 80), теперь стоимость поднята в 30 раз от старой базы и растёт
    // с уровнем: 1→2 у рыцаря ≈ 2 400, у дракона ≈ 240 000.
    // Это в разы дешевле референсной таблицы, но без гринда на десятки миллионов.
    // Валюта исследования: тёмные войска качаются за мрак, светлые — за эфир.
    researchCurrency(id) {
      const u = Sky.Data && Sky.Data.units && Sky.Data.units[id];
      const ld = u && u.levels && u.levels[0];
      return (ld && ld.currency === 'dark') ? 'dark' : 'elixir';
    },

    researchCost(id) {
      const next = this.nextResearchDef(id);
      if (!next || next.lvl <= 1) return 0;
      const base = Math.max(10, next.cost || 0);
      const growth = 1 + (next.lvl - 2) * 0.6;
      const raw = base * 8 * 30 * growth;
      const step = raw >= 100000 ? 1000 : raw >= 10000 ? 100 : 10;
      return Math.max(10, Math.round(raw / step) * step);
    },

    // Время исследования берём из таблицы (Research Time, реальные секунды).
    // Если у уровня нет данных — старая формула как безопасный фолбэк.
    researchSeconds(id) {
      const next = this.nextResearchDef(id);
      if (!next) return 0;
      if (next.researchTime > 0) return next.researchTime;
      const minutes = Math.min(360, 45 + Math.max(0, next.lvl - 2) * 40);
      return minutes * 60;
    },

    researchTimeLeft() {
      const job = this._researchState().job;
      if (!job) return 0;
      return Math.max(0, (job.endAt - this.now()) / 1000);
    },

    researchBoostCost() {
      if (!this._researchState().job) return 0;
      return this.boostCost(this.researchTimeLeft());
    },

    researchError(id) {
      const u = Sky.Data.units[id];
      if (!u || !u.levels || !u.levels.length) return 'Неизвестное войско';
      if (u.kind === 'hero') return 'Герои не исследуются';
      if (this.labLevel() <= 0) {
        return this.isBuildingUpgrading('troop_workshop') ? 'Мастерская улучшается' : 'Нужна Мастерская';
      }
      const r = this._researchState();
      if (r.job) {
        // Мастерская одна: заклинание и войско не могут исследоваться сразу.
        const mine = r.job.kind !== 'spell' && r.job.unitId === id;
        return mine ? 'Уже исследуется' : 'Мастерская занята';
      }
      const cur = this.unitLevel(id);
      if (cur >= u.levels.length) return 'Максимальный уровень';
      const max = this.maxResearchLevel(id);
      if (cur >= max) return 'Нужна Мастерская ' + Math.min(10, cur);
      const next = u.levels[cur];
      if (!next) return 'Максимальный уровень';
      if ((next.th || 1) > this.thLevel()) return 'Нужна Цитадель ' + (next.th || 1);
      const payCur = this.researchCurrency(id);
      if (this.amount(payCur) < this.researchCost(id)) return 'Не хватает ' + this.currencyName(payCur);
      return '';
    },

    canResearch(id) {
      return this.researchError(id) === '';
    },

    researchStart(id) {
      const err = this.researchError(id);
      if (err) return { ok: false, error: err };
      const next = this.nextResearchDef(id);
      if (!next) return { ok: false, error: 'Максимальный уровень' };
      const cost = this.researchCost(id);
      const cur = this.researchCurrency(id);
      if (!this.spend(cost, cur)) return { ok: false, error: 'Не хватает ' + this.currencyName(cur) };
      const now = this.now();
      const secs = this.researchSeconds(id);
      const r = this._researchState();
      r.job = { kind: 'unit', unitId: id, to: next.lvl, startAt: now, endAt: now + secs * 1000 };
      this.changed();
      return { ok: true, job: r.job, cost: cost, seconds: secs };
    },

    _finishResearch() {
      const r = this._researchState();
      const job = r.job;
      if (!job) return null;
      const isSpell = job.kind === 'spell' || !!job.spellId;
      if (isSpell) {
        const id = job.spellId;
        const d = this.spellDef(id);
        const maxLvl = d && d.levels ? d.levels.length : job.to;
        const level = Math.max(1, Math.min(maxLvl, job.to | 0));
        const learned = r.spells.levels[id] | 0;
        r.spells.levels[id] = Math.max(Math.max(1, learned), level);
        r.job = null;
        if (Sky.Bus) {
          Sky.Bus.emit('research:done', { kind: 'spell', id: id, level: r.spells.levels[id] });
        }
        return { kind: 'spell', id: id, level: r.spells.levels[id] };
      }
      const u = Sky.Data.units[job.unitId];
      const maxLvl = u ? u.levels.length : job.to;
      const level = Math.max(1, Math.min(maxLvl, job.to | 0));
      const id = job.unitId;
      r.levels[id] = Math.max(this.researchLevel(id), level);
      r.job = null;
      if (Sky.Bus) Sky.Bus.emit('research:done', { kind: 'unit', id: id, level: r.levels[id] });
      return { kind: 'unit', id: id, level: r.levels[id] };
    },

    researchFinishNow() {
      const r = this._researchState();
      if (!r.job) return { ok: false, error: 'Нет исследования' };
      const cost = this.researchBoostCost();
      if (this.amount('gems') < cost) return { ok: false, error: 'Не хватает алмазов', cost: cost };
      this.spend(cost, 'gems');
      r.job.endAt = this.now();
      const done = this._finishResearch();
      this.changed();
      return { ok: true, cost: cost, done: done };
    },

    unitLevel(id) {
      const u = Sky.Data.units[id];
      if (!u || !u.levels || !u.levels.length) return 1;
      return this.researchLevel(id);
    },

    labLevel() {
      const b = this.game.buildings.find(b => b.type === 'troop_workshop' && b.level > 0 && !this.isUpgrading(b));
      return b ? b.level : 0;
    },

    unitStats(id) {
      const u = Sky.Data.units[id];
      if (!u) return null;
      const lvl = this.unitLevel(id);
      const ld = u.levels[Math.min(u.levels.length - 1, lvl - 1)];
      return Object.assign({}, u, ld, { lvl });
    },

    /* ================= пауза тренировки (M3) =================
       Пока улучшается казарма (или Логово для тёмных войск), очередь стоит.
       В реальном времени это видно по isBarracksUpgradingFor(), но после
       перезапуска улучшение могло уже закончиться, и старая логика
       мгновенно выдавала войска «догоном». Поэтому окно паузы сохраняем в
       game.trainingPause = {type, since, until} и сдвигаем расписание на
       всё время, что очередь не могла работать — в том числе офлайн. */

    // Запоминает/продлевает окно паузы при старте улучшения казармы.
    _noteTrainingPause(b) {
      const g = this.game;
      if (!g || !b || !b.upEnd) return;
      if (b.type !== 'training_yard' && b.type !== 'lair') return;
      const first = (g.training || [])[0];
      if (!first) return; // очередь пуста — тренировать нечего
      // Пауза нужна, только если первая партия ждёт именно эту казарму.
      if (this.unitIsDark(first.unitId) !== (b.type === 'lair')) return;
      const now = this.now();
      const prev = g.trainingPause;
      const active = !!(prev && typeof prev === 'object' && Number(prev.until) > now);
      g.trainingPause = {
        type: active && prev.type !== b.type ? 'any' : b.type,
        since: active ? Math.max(0, Math.min(Number(prev.since) || now, now)) : now,
        until: active ? Math.max(Number(prev.until) || 0, b.upEnd) : b.upEnd
      };
    },

    // Если очередь стоит, а окна паузы нет (старый сейв в середине
    // улучшения) — открываем его с текущего момента, без отката назад.
    _ensureTrainingPause(id) {
      const g = this.game;
      if (!g || !id) return;
      if (g.trainingPause && Number(g.trainingPause.until) > this.now()) return;
      const type = this.unitIsDark(id) ? 'lair' : 'training_yard';
      const b = (g.buildings || []).find(x => x && x.type === type && this.isUpgrading(x));
      if (b) this._noteTrainingPause(b);
    },

    // Закрывает паузу этого типа (ускорение/отмена улучшения).
    _endTrainingPause(type, now) {
      const g = this.game;
      const p = g && g.trainingPause;
      if (!p || typeof p !== 'object') return;
      if (p.type === 'any' || p.type === type) {
        p.until = Math.min(Number(p.until) || 0, now);
      }
      if (!(Number(p.until) > 0)) g.trainingPause = null;
    },

    // Сдвигает всё расписание на прошедшую часть паузы. Возвращает true,
    // если состояние изменилось (для dirty в tick()).
    _applyTrainingPause(now) {
      const g = this.game;
      if (!g) return false;
      const p = g.trainingPause;
      if (!p || typeof p !== 'object') return false;
      const since = Math.max(0, Number(p.since) || 0);
      const until = Math.max(0, Number(p.until) || 0);
      if (!until || until <= since) {
        g.trainingPause = null;
        return true;
      }
      if (now < since) return false;
      const end = Math.min(now, until);
      const dt = Math.max(0, end - since);
      let dirty = false;
      const q = Array.isArray(g.training) ? g.training : [];
      if (q.length) {
        // Партии, поставленные уже во время паузы (например, тёмные при
        // улучшении светлой казармы), не сдвигаем.
        const shiftable = q.filter(t => !(t.startAt != null && t.startAt > since));
        if (dt > 0 && shiftable.length) {
          for (const t of shiftable) {
            t.startAt = (t.startAt || since) + dt;
            t.endAt = (t.endAt || since) + dt;
          }
          p.since = end;
          dirty = true;
        }
        // Партия, готовая к началу работ, не должна «выскочить» в первую
        // же секунду после паузы: держим её минимум на секунду впереди.
        const head = shiftable[0];
        if (now < until && head && head.endAt != null && head.endAt <= now) {
          const late = now + 1000 - head.endAt;
          for (const t of shiftable) {
            t.startAt = (t.startAt || now) + late;
            t.endAt = (t.endAt || now) + late;
          }
          dirty = true;
        }
      }
      if (now >= until) {
        g.trainingPause = null;
        dirty = true;
      }
      return dirty;
    },

    trainTimeLeft() {
      const t = this.game.training[this.game.training.length - 1];
      if (!t) return 0;
      return Math.max(0, (t.endAt - this.now()) / 1000);
    },

    training_yardLevel() {
      let lvl = 0;
      for (const b of this.game.buildings) {
        if (b.type !== 'training_yard') continue;
        // Улучшающаяся казарма не тренирует.
        if (this.isUpgrading(b)) continue;
        if (b.level > lvl) lvl = b.level;
      }
      return lvl;
    },

    darkBarracksLevel() {
      let lvl = 0;
      for (const b of this.game.buildings) {
        if (b.type !== 'lair') continue;
        // Улучшающееся Логово не тренирует.
        if (this.isUpgrading(b)) continue;
        if (b.level > lvl) lvl = b.level;
      }
      return lvl;
    },

    // Нужная казарма сейчас улучшается и другой рабочей нет:
    // очередь тренировки стоит на паузе, новые войска не начисляются.
    isBarracksUpgradingFor(id) {
      if (!this.game) return false;
      const type = this.unitIsDark(id) ? 'lair' : 'training_yard';
      return this.training_yardLevelFor(id) <= 0 && this.isBuildingUpgrading(type);
    },

    // Тёмные войска — те, что обучаются за тёмный эликсир (bes, kavaleriya, ...).
    unitIsDark(id) {
      const u = Sky.Data.units[id];
      return !!(u && u.levels && u.levels[0] && u.levels[0].currency === 'dark');
    },

    // Уровень нужной казармы: Логова для тёмных, Тренировочного двора для светлых.
    training_yardLevelFor(id) {
      return this.unitIsDark(id) ? this.darkBarracksLevel() : this.training_yardLevel();
    },

    // Требуемый уровень казармы. Для тёмных не требуем больше, чем есть
    // уровней у Логова (иначе frost_guard с unlockBarracks 8 недостижим при
    // максимальном уровне Логова 7).
    training_yardNeedFor(id) {
      const u = Sky.Data.units[id];
      if (!u) return 1;
      let need = Math.max(1, u.unlockBarracks || 1);
      if (this.unitIsDark(id)) {
        const db = Sky.Data.buildings && Sky.Data.buildings.lair;
        const max = (db && db.maxLevel) || 0;
        if (max > 0 && need > max) need = max;
      }
      return need;
    },

    // Список войск для панели найма: true — только тёмные, false — только светлые,
    // null/undefined — все. Используется UI и тестами.
    unitsForBarracks(dark) {
      const all = (Sky.Data && Sky.Data.units) || {};
      const th = this.thLevel();
      const filter = (dark === true || dark === false) ? dark : null;
      const out = [];
      for (const id in all) {
        const u = all[id];
        if (!u || u.kind !== 'troop') continue;
        if ((u.unlockTH || 1) > th) continue;
        if (filter !== null && this.unitIsDark(id) !== filter) continue;
        out.push(u);
      }
      out.sort((a, b) => {
        const ua = a.unlockTH || 1;
        const ub = b.unlockTH || 1;
        if (ua !== ub) return ua - ub;
        const ha = a.housing || 1;
        const hb = b.housing || 1;
        if (ha !== hb) return ha - hb;
        const sa = this.unitStats(a.id) || {};
        const sb = this.unitStats(b.id) || {};
        if ((sa.cost || 0) !== (sb.cost || 0)) return (sa.cost || 0) - (sb.cost || 0);
        return String(a.name || a.id).localeCompare(String(b.name || b.id), 'ru');
      });
      return out;
    },

    canTrain(id, n) {
      n = n || 1;
      const u = Sky.Data.units[id];
      if (!u || u.kind === 'hero') return false;
      const needBarracks = this.training_yardNeedFor(id);
      if (this.training_yardLevelFor(id) < needBarracks) return false;
      if ((u.unlockTH || 1) > this.thLevel()) return false;
      const ld = u.levels[Math.min(this.unitLevel(id), u.levels.length) - 1];
      if (!ld) return false;
      if (this.armyUsed() + this.trainingUsed() + n * u.housing > this.armyCap()) return false;
      if (this.amount(ld.currency || 'elixir') < (ld.cost || 0) * n) return false;
      return true;
    },

    train(id, n) {
      n = n || 1;
      const unit = Sky.Data.units[id];
      if (unit && unit.kind !== 'hero') {
        const need = this.training_yardNeedFor(id);
        if (this.training_yardLevelFor(id) < need) {
          if (this.isBarracksUpgradingFor(id)) {
            return {
              ok: false,
              error: this.unitIsDark(id) ? 'Логово улучшается' : 'Тренировочный двор улучшается'
            };
          }
          return {
            ok: false,
            error: (this.unitIsDark(id) ? 'Нужно Логово ' : 'Нужен Тренировочный двор ') + need
          };
        }
      }
      if (!this.canTrain(id, n)) return { ok: false, error: 'Недостаточно места или ресурсов' };
      const u = Sky.Data.units[id];
      const ld = u.levels[Math.min(this.unitLevel(id), u.levels.length) - 1];
      const totalCost = (ld.cost || 0) * n;
      const cur = ld.currency || 'elixir';
      if (!this.spend(totalCost, cur)) return { ok: false, error: 'Не хватает ресурсов' };
      const lastEnd = this.game.training.length
        ? this.game.training[this.game.training.length - 1].endAt
        : this.now();
      const dur = Math.max(1, (ld.trainTime || 5) * n) * 1000;
      this.game.training.push({
        unitId: id, count: n,
        startAt: Math.max(this.now(), lastEnd),
        endAt: Math.max(this.now(), lastEnd) + dur
      });
      this.changed();
      return { ok: true };
    },

    cancelTrain(idx) {
      const t = this.game.training[idx];
      if (!t) return { ok: false };
      const u = Sky.Data.units[t.unitId];
      const ld = u.levels[Math.min(this.unitLevel(t.unitId), u.levels.length) - 1];
      this.game.resources[ld.currency || 'elixir'] = this.amount(ld.currency || 'elixir') + (ld.cost || 0) * t.count;
      this.game.training.splice(idx, 1);
      // пересобираем расписание: следующая партия стартует сразу (или после предыдущей)
      const now = this.now();
      let cursor = now;
      if (idx > 0) {
        const prev = this.game.training[idx - 1];
        cursor = Math.max(now, prev ? prev.endAt : now);
      }
      for (let i = idx; i < this.game.training.length; i++) {
        const q = this.game.training[i];
        const dur = Math.max(0, (q.endAt || 0) - (q.startAt || 0));
        q.startAt = cursor;
        q.endAt = cursor + dur;
        cursor = q.endAt;
      }
      this.changed();
      return { ok: true };
    },

    trainBoostCost(idx) {
      const q = (this.game && this.game.training) || [];
      const t = q[idx];
      if (!t) return 0;
      return this.boostCost(Math.max(0, (t.endAt || 0) - this.now()) / 1000);
    },

    boostTrain(idx) {
      idx = Math.floor(Number(idx));
      const q = this.game && this.game.training;
      if (!q || !q[idx]) return { ok: false, error: 'Нет такой партии' };
      const t = q[idx];
      const cost = this.trainBoostCost(idx);
      if (this.amount('gems') < cost) {
        return { ok: false, error: 'Не хватает алмазов', cost: cost };
      }
      if (!this.spend(cost, 'gems')) {
        return { ok: false, error: 'Не хватает алмазов', cost: cost };
      }
      const count = Math.max(0, t.count || 0);
      const id = t.unitId;
      this.game.army[id] = (this.game.army[id] || 0) + count;
      this.game.stats.troopsTrained = (this.game.stats.troopsTrained || 0) + count;
      q.splice(idx, 1);
      // пересобираем расписание оставшихся партий
      const now = this.now();
      let cursor = now;
      if (idx > 0) {
        const prev = q[idx - 1];
        cursor = Math.max(now, prev ? prev.endAt : now);
      }
      for (let i = idx; i < q.length; i++) {
        const item = q[i];
        const dur = Math.max(0, (item.endAt || 0) - (item.startAt || 0));
        item.startAt = cursor;
        item.endAt = cursor + dur;
        cursor = item.endAt;
      }
      this.changed();
      if (Sky.Bus) Sky.Bus.emit('troop:trained', { id: id, count: count });
      return { ok: true, cost: cost };
    },

    /* ================= рецепты армии ================= */
    normalizePresets(raw) {
      const out = [null, null, null];
      if (!Array.isArray(raw)) return out;
      for (let i = 0; i < 3; i++) {
        const p = raw[i];
        if (!p || typeof p !== 'object' || !p.army || typeof p.army !== 'object') continue;
        const army = {};
        Object.keys(p.army).forEach(id => {
          const u = Sky.Data.units[id];
          const n = Math.floor(Number(p.army[id]) || 0);
          if (!u || u.kind === 'hero' || n <= 0) return;
          army[id] = Math.min(999, n);
        });
        if (!Object.keys(army).length) continue;
        let name = (typeof p.name === 'string' && p.name.trim()) ? p.name.trim() : ('Рецепт ' + (i + 1));
        out[i] = { name: name.slice(0, 24), army };
      }
      return out;
    },

    presets() {
      const g = this.game;
      if (!g) return [null, null, null];
      g.presets = this.normalizePresets(g.presets);
      return g.presets;
    },

    armySnapshot() {
      const g = this.game;
      const out = {};
      if (!g || !g.army) return out;
      Object.keys(g.army).forEach(id => {
        const u = Sky.Data.units[id];
        const n = Math.floor(Number(g.army[id]) || 0);
        if (!u || u.kind === 'hero' || n <= 0) return;
        out[id] = n;
      });
      return out;
    },

    savePreset(index, opts) {
      const g = this.game;
      if (!g) return { ok: false, error: 'Нет игры' };
      const i = Math.floor(Number(index));
      if (!(i >= 0 && i < 3)) return { ok: false, error: 'Только 3 рецепта' };
      const army = this.armySnapshot();
      if (!Object.keys(army).length) return { ok: false, error: 'Армия пуста' };
      const list = this.presets();
      const existing = list[i];
      if (existing && !(opts && opts.overwrite)) return { ok: false, error: 'Рецепт занят' };
      list[i] = {
        name: (existing && existing.name) || ('Рецепт ' + (i + 1)),
        army
      };
      this.changed();
      return { ok: true, index: i, preset: list[i] };
    },

    renamePreset(index) {
      const i = Math.floor(Number(index));
      const list = this.presets();
      if (!(i >= 0 && i < 3) || !list[i]) return { ok: false, error: 'Пусто' };
      const names = ['Рецепт', 'Отряд', 'Дружина'];
      const cur = String(list[i].name || '');
      const m = cur.match(/^(Рецепт|Отряд|Дружина)\b/);
      const next = m ? (names.indexOf(m[1]) + 1) % names.length : 0;
      list[i].name = names[next] + ' ' + (i + 1);
      this.changed();
      return { ok: true, name: list[i].name };
    },

    deletePreset(index) {
      const i = Math.floor(Number(index));
      const list = this.presets();
      if (!(i >= 0 && i < 3) || !list[i]) return { ok: false, error: 'Пусто' };
      list[i] = null;
      this.changed();
      return { ok: true };
    },

    // Добавляет недостающие войска в обычную очередь тренировки.
    // Никаких бесплатных войск: место и ресурсы проверяет train().
    applyPreset(index) {
      const g = this.game;
      if (!g) return { ok: false, error: 'Нет игры' };
      const i = Math.floor(Number(index));
      const list = this.presets();
      const p = (i >= 0 && i < 3) ? list[i] : null;
      if (!p) return { ok: false, error: 'Рецепт пуст' };

      const queued = {};
      (g.training || []).forEach(t => {
        queued[t.unitId] = (queued[t.unitId] || 0) + (t.count || 0);
      });

      const added = {};
      const skipped = {};
      let total = 0;

      Object.keys(p.army).forEach(id => {
        const u = Sky.Data.units[id];
        if (!u || u.kind === 'hero') return;
        const want = Math.floor(Number(p.army[id]) || 0);
        const have = Math.floor(Number(g.army[id]) || 0) + (queued[id] || 0);
        let missing = want - have;
        if (missing <= 0) return;

        const needBar = this.training_yardNeedFor(id);
        if (this.training_yardLevelFor(id) < needBar) {
          skipped[id] = {
            count: missing,
            reason: (this.unitIsDark(id) ? 'Нужно Логово ' : 'Нужен Тренировочный двор ') + needBar
          };
          return;
        }

        const room = Math.max(0, this.armyCap() - this.armyUsed() - this.trainingUsed());
        const housing = u.housing || 1;
        const stats = this.unitStats(id) || {};
        const cost = Math.max(0, stats.cost || 0);
        const cur = stats.currency || 'elixir';
        const byRoom = Math.floor(room / housing);
        const byRes = cost > 0 ? Math.floor(this.amount(cur) / cost) : Infinity;
        const n = Math.min(missing, byRoom, byRes);
        if (n <= 0) {
          skipped[id] = {
            count: missing,
            reason: byRoom <= 0 ? 'Нет места' : ('Не хватает ' + this.currencyName(cur))
          };
          return;
        }
        const r = this.train(id, n);
        if (!r || !r.ok) {
          skipped[id] = { count: missing, reason: (r && r.error) || 'Не получилось' };
          return;
        }
        added[id] = n;
        total += n;
      });

      return {
        ok: true,
        added,
        skipped,
        total,
        queued: total > 0,
        done: total === 0 && !Object.keys(skipped).length
      };
    },

    /* ================= герои ================= */
    // Порядок героев утверждён: он же используется в UI, бою и патруле.
    HERO_ORDER: ['strazh', 'ohotnica', 'iskrozhrets', 'klinok', 'grozoderzhets'],

    heroIds() {
      const units = (Sky.Data && Sky.Data.units) || {};
      const out = [];
      for (const id of this.HERO_ORDER) {
        if (units[id] && units[id].kind === 'hero' && out.indexOf(id) < 0) out.push(id);
      }
      for (const id in units) {
        if (units[id] && units[id].kind === 'hero' && out.indexOf(id) < 0) out.push(id);
      }
      return out;
    },

    // Состояние героя всегда объект: старые сейвы не знают об откате
    // способностей и восстановлении, поэтому дозаполняем поля и чиним битые.
    _heroState(id) {
      const g = this.game;
      if (!g || !id) return null;
      if (!g.heroes || typeof g.heroes !== 'object') g.heroes = {};
      let h = g.heroes[id];
      if (!h || typeof h !== 'object') {
        h = g.heroes[id] = {
          level: 0, restUntil: 0, recoverUntil: 0, abilityReadyAt: 0,
          upgrading: false, upTo: 0, upEnd: 0, upTime: 0
        };
      }
      if (typeof h.level !== 'number' || !isFinite(h.level) || h.level < 0) h.level = 0;
      h.level = Math.floor(h.level);
      if (typeof h.restUntil !== 'number' || !isFinite(h.restUntil) || h.restUntil < 0) h.restUntil = 0;
      if (typeof h.recoverUntil !== 'number' || !isFinite(h.recoverUntil) || h.recoverUntil < 0) h.recoverUntil = 0;
      if (typeof h.abilityReadyAt !== 'number' || !isFinite(h.abilityReadyAt) || h.abilityReadyAt < 0) h.abilityReadyAt = 0;
      // Старый сейв хранил отдых в restUntil: переносим в recoverUntil.
      if (!h.recoverUntil && h.restUntil > 0) h.recoverUntil = h.restUntil;
      h.restUntil = h.recoverUntil;
      if (typeof h.upgrading !== 'boolean') h.upgrading = !!h.upgrading;
      if (typeof h.upTo !== 'number' || !isFinite(h.upTo) || h.upTo < 0) h.upTo = 0;
      h.upTo = Math.floor(h.upTo);
      if (typeof h.upEnd !== 'number' || !isFinite(h.upEnd) || h.upEnd < 0) h.upEnd = 0;
      if (typeof h.upTime !== 'number' || !isFinite(h.upTime) || h.upTime < 0) h.upTime = 0;
      // Битый таймер не должен навсегда занимать бригаду.
      if (h.upgrading && (!h.upTo || !h.upEnd)) {
        h.upgrading = false;
        h.upTo = 0;
        h.upEnd = 0;
        h.upTime = 0;
      }
      return h;
    },

    _heroDef(id) {
      return (Sky.Data && Sky.Data.units && Sky.Data.units[id]) || null;
    },

    // Стоимость перехода на целевой уровень N (2..10): ровно 80% МАКС.
    // ёмкости эликсира Цитадели уровня N. Централизованно, чтобы не зависеть
    // от текущей заполненности или уровня Цитадели игрока.
    heroUpgradeCost(targetLevel) {
      const lvl = Math.floor(Number(targetLevel) || 0);
      if (lvl <= 1) return 0;
      const levels = (Sky.Data && Sky.Data.townHall && Sky.Data.townHall.levels) || [];
      const ld = levels[Math.min(levels.length, lvl) - 1];
      const cap = Number(ld && ld.storageCap && ld.storageCap.elixir) || 0;
      return cap > 0 ? Math.round(cap * 0.8) : 0;
    },

    // Время перехода на уровень N: 15 мин × 2^(N−2).
    heroUpgradeTime(targetLevel) {
      const lvl = Math.floor(Number(targetLevel) || 0);
      if (lvl <= 1) return 0;
      return 900 * Math.pow(2, lvl - 2);
    },

    // Миграция старых сейвов: убираем king/queen/prince и выдаём новых
    // героев 1 уровня по текущей Цитадели. Идемпотентно.
    migrateHeroes() {
      const g = this.game;
      if (!g) return false;
      if (!g.heroes || typeof g.heroes !== 'object') g.heroes = {};
      let changed = false;
      for (const old of ['king', 'queen', 'prince']) {
        if (Object.prototype.hasOwnProperty.call(g.heroes, old)) {
          delete g.heroes[old];
          changed = true;
        }
      }
      return this.syncHeroUnlocks() || changed;
    },

    // Автооткрытие героев по Цитадели: 1/3/5/7/9 -> сразу 1 уровень.
    syncHeroUnlocks() {
      const g = this.game;
      if (!g) return false;
      if (!g.heroes || typeof g.heroes !== 'object') g.heroes = {};
      let changed = false;
      const th = this.thLevel();
      for (const id of this.heroIds()) {
        const u = this._heroDef(id);
        if (!u) continue;
        const h = this._heroState(id);
        if (!h) continue;
        const unlock = Math.max(1, u.unlockTH || 1);
        if (th >= unlock && h.level < 1) {
          h.level = 1;
          changed = true;
        }
      }
      return changed;
    },

    heroAltarLevel() {
      const b = this.game.buildings.find(b => b.type === 'heroes_hall' && b.level > 0 && !this.isUpgrading(b));
      return b ? b.level : 0;
    },

    heroLevel(id) {
      const h = this._heroState(id);
      return (h && h.level) || 0;
    },

    // Шаг отката способностей: +10% / +12% / +15% базы за уровень.
    heroCooldownStep(id) {
      const u = this._heroDef(id);
      const raw = Number((u && (u.cooldownStep != null ? u.cooldownStep : (u.ability && u.ability.cooldownStep))));
      return isFinite(raw) && raw >= 0 ? raw : 0.1;
    },

    // Постоянный откат способности в секундах: 1800 × (1 + step × (L−1)).
    heroAbilityCooldown(id) {
      const u = this._heroDef(id);
      if (!u || u.kind !== 'hero') return 0;
      const lvl = Math.max(1, this.heroLevel(id));
      const step = this.heroCooldownStep(id);
      return Math.round(1800 * (1 + step * (lvl - 1)));
    },

    heroAbilityReadyAt(id) {
      const h = this._heroState(id);
      return (h && h.abilityReadyAt) || 0;
    },

    heroAbilityCooldownLeft(id) {
      if (this.heroLevel(id) <= 0) return 0;
      const h = this._heroState(id);
      if (!h) return 0;
      return Math.max(0, (h.abilityReadyAt - this.now()) / 1000);
    },

    heroCanUseAbility(id) {
      if (this.heroLevel(id) <= 0) return false;
      return this.heroAbilityCooldownLeft(id) <= 0;
    },

    // Запуск отката в момент активации способности в бою.
    markHeroAbilityUsed(id) {
      if (this.heroLevel(id) <= 0) return { ok: false, error: 'Герой не открыт' };
      const h = this._heroState(id);
      if (!h) return { ok: false, error: 'Нет героя' };
      const now = this.now();
      const cooldown = this.heroAbilityCooldown(id);
      h.abilityReadyAt = now + cooldown * 1000;
      this.changed();
      return { ok: true, cooldown: cooldown, readyAt: h.abilityReadyAt };
    },

    // Восстановление после гибели идёт вместе с откатом способности.
    heroRecoverLeft(id) {
      if (this.heroLevel(id) <= 0) return 0;
      const h = this._heroState(id);
      if (!h) return 0;
      return Math.max(0, (h.recoverUntil - this.now()) / 1000);
    },

    heroRestLeft(id) {
      return this.heroRecoverLeft(id);
    },

    heroIsRecovering(id) {
      return this.heroRecoverLeft(id) > 0;
    },

    heroIsResting(id) {
      return this.heroIsRecovering(id);
    },

    heroIsUpgrading(id) {
      const h = this._heroState(id);
      return !!(h && h.upgrading && h.upEnd > this.now());
    },

    canBattleHero(id) {
      return this.heroLevel(id) > 0 && !this.heroIsRecovering(id) && !this.heroIsUpgrading(id);
    },

    // Погибшие в бою герои выбывают до конца отката способности:
    // если способность готова — откат стартует сейчас; если уже шёл —
    // восстановление заканчивается вместе с ним.
    heroDied(id) {
      return this.restHeroes([id]).rested[0] || null;
    },

    restHeroes(ids) {
      const now = this.now();
      const rested = [];
      if (!Array.isArray(ids)) return { rested: rested };
      for (const id of ids) {
        if (!id || this.heroLevel(id) <= 0) continue;
        // Герой на улучшении не может выбыть: бригада уже занята.
        if (this.heroIsUpgrading(id)) continue;
        const h = this._heroState(id);
        const cooldown = this.heroAbilityCooldown(id);
        if (!(h.abilityReadyAt > now)) h.abilityReadyAt = now + cooldown * 1000;
        const until = h.abilityReadyAt;
        if (!(h.recoverUntil > until)) h.recoverUntil = until;
        h.restUntil = h.recoverUntil;
        const seconds = Math.max(0, (until - now) / 1000);
        rested.push({ id: id, until: until, seconds: seconds, minutes: seconds / 60, cooldown: cooldown });
      }
      if (rested.length) this.changed();
      return { rested: rested };
    },

    heroUpgradeLeft(id) {
      const h = this._heroState(id);
      if (!h || !h.upgrading || !h.upEnd) return 0;
      return Math.max(0, (h.upEnd - this.now()) / 1000);
    },

    heroBoostCost(id) {
      const h = this._heroState(id);
      if (!h || !h.upgrading) return 0;
      const left = this.heroUpgradeLeft(id);
      // Уже истёкшее улучшение доделывается без списания алмазов.
      if (left <= 0) return 0;
      return this.boostCost(left);
    },

    heroFinishNow(id) {
      const h = this._heroState(id);
      if (!h || !h.upgrading || !h.upEnd) return { ok: false, error: 'Герой не улучшается' };
      const cost = this.heroBoostCost(id);
      if (this.amount('gems') < cost) {
        return { ok: false, error: 'Не хватает алмазов', cost: cost };
      }
      this.spend(cost, 'gems');
      h.upEnd = this.now();
      this.tick(true);
      this.changed();
      return { ok: true, cost: cost, level: this.heroLevel(id) };
    },

    heroBoost(id) {
      return this.heroFinishNow(id);
    },

    upgradeHero(id) {
      const u = Sky.Data.units[id];
      if (!u || u.kind !== 'hero') return { ok: false, error: 'Нет героя' };
      this.syncHeroUnlocks();
      if (!this.heroAltarLevel()) {
        return {
          ok: false,
          error: this.isBuildingUpgrading('heroes_hall') ? 'Зал героев улучшается' : 'Нужен Зал героев'
        };
      }
      const h = this._heroState(id);
      if (h.upgrading) return { ok: false, error: 'Герой уже улучшается' };
      if (this.heroIsRecovering(id)) return { ok: false, error: 'Герой отдыхает' };
      const lvl = this.heroLevel(id);
      if (lvl < 1) {
        const need = Math.max(1, u.unlockTH || 1);
        return { ok: false, error: 'Нужна Цитадель ' + need };
      }
      const next = lvl + 1;
      const ld = u.levels[next - 1];
      if (!ld) return { ok: false, error: 'Максимальный уровень' };
      const th = this.thLevel();
      if (next > th || (ld.th || 1) > th) return { ok: false, error: 'Нужна Цитадель выше' };
      const cost = this.heroUpgradeCost(next);
      const currency = ld.currency || 'elixir';
      if (!this.canAfford(cost, currency)) return { ok: false, error: 'Не хватает ресурсов' };
      if (this.freeBuilders() <= 0) return { ok: false, error: 'Нет свободных бригад' };
      this.spend(cost, currency);
      const secs = Math.max(0, Math.round(this.heroUpgradeTime(next)));
      if (secs <= 0) {
        h.level = next;
        h.upgrading = false;
        h.upTo = 0;
        h.upEnd = 0;
        h.upTime = 0;
        this.changed();
        return { ok: true, job: { id: id, to: next, instant: true } };
      }
      const now = this.now();
      h.upgrading = true;
      h.upTo = next;
      h.upTime = secs * 1000;
      h.upEnd = now + h.upTime;
      this.changed();
      return {
        ok: true,
        job: {
          id: id, to: next, startAt: now, endAt: h.upEnd,
          seconds: secs, time: h.upTime
        }
      };
    },

    /* ================= заклинания ================= */
    spellDef(id) {
      return (Sky.Data && Sky.Data.spells && Sky.Data.spells[id]) || null;
    },

    spellFactoryLevel() {
      let l = 0;
      for (const b of this.game.buildings) {
        if (b.type !== 'spell_cauldron' || this.isUpgrading(b)) continue;
        if (b.level > l) l = b.level;
      }
      return l;
    },

    darkSpellFactoryLevel() {
      let l = 0;
      for (const b of this.game.buildings) {
        if (b.type !== 'dark_cauldron' || this.isUpgrading(b)) continue;
        if (b.level > l) l = b.level;
      }
      return l;
    },

    // обычные заклинания: ёмкость задана уровнями фабрики в данных (2/4/6/8/10)
    spellCap() {
      const lvl = this.spellFactoryLevel();
      if (lvl <= 0) return 0;
      const ld = this.levelDef('spell_cauldron', lvl);
      return (ld && ld.capacity) || 0;
    },

    darkSpellCap() {
      const lvl = this.darkSpellFactoryLevel();
      if (lvl <= 0) return 0;
      const ld = this.levelDef('dark_cauldron', lvl);
      return (ld && ld.capacity) || 0;
    },

    spellCurrency(id) {
      const d = this.spellDef(id);
      return (d && d.levels && d.levels[0] && d.levels[0].currency) || 'elixir';
    },

    spellFactoryFor(id) {
      return this.spellCurrency(id) === 'dark' ? this.darkSpellFactoryLevel() : this.spellFactoryLevel();
    },

    spellCapFor(id) {
      return this.spellCurrency(id) === 'dark' ? this.darkSpellCap() : this.spellCap();
    },

    // Потолок уровня заклинания от фабрики: 1→1, 2→2, 3→3, 4→5, 5→7.
    spellFactoryCap(id) {
      const fac = this.spellFactoryFor(id);
      if (fac <= 0) return 0;
      const caps = { 1: 1, 2: 2, 3: 3, 4: 5, 5: 7 };
      return caps[fac] || fac;
    },

    // Уровень заклинания — это исследованный уровень (ветка «Заклинания»
    // в Мастерской), а не автоматический подарок за фабрику/Цитадель.
    // Открытое заклинание начинает с 1 ур.; потолок задают фабрика, Цитадель
    // и данные. 0 — заклинание ещё не открыто.
    spellLevel(id) {
      const d = this.spellDef(id);
      if (!d || !d.levels || !d.levels.length) return 0;
      const th = this.thLevel();
      const unlock = d.unlockTH || (d.levels[0] && d.levels[0].th) || 1;
      if (unlock > th) return 0;
      const facCap = this.spellFactoryCap(id);
      if (facCap <= 0) return 0;
      const r = this._researchState();
      let learned = r.spells.levels[id] | 0;
      if (learned < 1) learned = 1;
      let thCap = 0;
      for (const l of d.levels) {
        const lvl = l.lvl || 0;
        if ((l.th || 1) > th) continue;
        if (lvl > thCap) thCap = lvl;
      }
      if (thCap <= 0) return 0;
      return Math.max(0, Math.min(learned, facCap, thCap, d.levels.length));
    },

    spellLevelDef(id) {
      const d = this.spellDef(id);
      if (!d || !d.levels || !d.levels.length) return null;
      const lvl = this.spellLevel(id);
      return d.levels[Math.max(0, Math.min(d.levels.length - 1, lvl - 1))] || d.levels[0];
    },

    // ===== исследования заклинаний (общая очередь Мастерской) =====
    spellResearchNextDef(id) {
      const d = this.spellDef(id);
      if (!d || !d.levels) return null;
      const cur = this.spellLevel(id);
      if (cur <= 0) return null;
      return d.levels[cur] || null;
    },

    spellResearchCurrency(id) {
      return this.spellCurrency(id);
    },

    spellResearchLab(id) {
      const next = this.spellResearchNextDef(id);
      return next ? Math.max(0, next.researchLab | 0) : 0;
    },

    spellResearchCost(id) {
      const next = this.spellResearchNextDef(id);
      if (!next) return 0;
      if (next.researchCost > 0) return Math.round(next.researchCost);
      // Фолбэк для данных без таблицы: заметно дороже варки.
      return Math.max(100, Math.round((next.cost || 100) * 12));
    },

    spellResearchSeconds(id) {
      const next = this.spellResearchNextDef(id);
      if (!next) return 0;
      if (next.researchTime > 0) return Math.round(next.researchTime);
      return Math.max(300, Math.round((next.time || 10) * 120));
    },

    spellResearchTimeLeft() {
      const job = this._researchState().job;
      if (!job || job.kind !== 'spell') return 0;
      return Math.max(0, (job.endAt - this.now()) / 1000);
    },

    spellResearchBoostCost() {
      const job = this._researchState().job;
      if (!job || job.kind !== 'spell') return 0;
      return this.boostCost(this.spellResearchTimeLeft());
    },

    spellResearchError(id) {
      const d = this.spellDef(id);
      if (!d || !d.levels || !d.levels.length) return 'Неизвестное заклинание';
      const isDark = this.spellCurrency(id) === 'dark';
      if (this.spellFactoryFor(id) <= 0) {
        if (this.isBuildingUpgrading(isDark ? 'dark_cauldron' : 'spell_cauldron')) {
          return isDark ? 'Котёл Мрака улучшается' : 'Котёл чар улучшается';
        }
        return isDark ? 'Нужен Котёл Мрака' : 'Нужен Котёл чар';
      }
      const cur = this.spellLevel(id);
      if (cur <= 0) {
        return 'Цитадель ' + (d.unlockTH || (d.levels[0] && d.levels[0].th) || 1);
      }
      const r = this._researchState();
      if (r.job) {
        const mine = r.job.kind === 'spell' && r.job.spellId === id;
        return mine ? 'Уже исследуется' : 'Мастерская занята';
      }
      const next = d.levels[cur];
      if (!next) return 'Максимальный уровень';
      if ((next.th || 1) > this.thLevel()) return 'Нужна Цитадель ' + (next.th || 1);
      const facCap = this.spellFactoryCap(id);
      if ((next.lvl || 0) > facCap) return 'Нужна фабрика выше';
      const needLab = this.spellResearchLab(id);
      if (this.labLevel() < needLab) {
        if (this.isBuildingUpgrading('troop_workshop')) return 'Мастерская улучшается';
        return 'Нужна Мастерская ' + needLab;
      }
      const payCur = this.spellResearchCurrency(id);
      if (this.amount(payCur) < this.spellResearchCost(id)) {
        return 'Не хватает ' + this.currencyName(payCur);
      }
      return '';
    },

    canSpellResearch(id) {
      return this.spellResearchError(id) === '';
    },

    spellResearchStart(id) {
      const err = this.spellResearchError(id);
      if (err) return { ok: false, error: err };
      const next = this.spellResearchNextDef(id);
      if (!next) return { ok: false, error: 'Максимальный уровень' };
      const cost = this.spellResearchCost(id);
      const cur = this.spellResearchCurrency(id);
      if (!this.spend(cost, cur)) return { ok: false, error: 'Не хватает ' + this.currencyName(cur) };
      const now = this.now();
      const secs = this.spellResearchSeconds(id);
      const r = this._researchState();
      r.job = {
        kind: 'spell', spellId: id, to: next.lvl,
        startAt: now, endAt: now + secs * 1000
      };
      this.changed();
      return { ok: true, job: r.job, cost: cost, seconds: secs };
    },

    spellResearchFinishNow() {
      const r = this._researchState();
      if (!r.job || r.job.kind !== 'spell') {
        return { ok: false, error: 'Нет исследования заклинания' };
      }
      const cost = this.spellResearchBoostCost();
      if (this.amount('gems') < cost) {
        return { ok: false, error: 'Не хватает алмазов', cost: cost };
      }
      this.spend(cost, 'gems');
      r.job.endAt = this.now();
      const done = this._finishResearch();
      this.changed();
      return { ok: true, cost: cost, done: done };
    },

    spellStats(id) {
      const d = this.spellDef(id);
      if (!d) return null;
      const lvl = this.spellLevel(id);
      if (lvl <= 0) return null;
      const ld = d.levels[Math.min(d.levels.length, lvl) - 1];
      return Object.assign({}, d, ld, { lvl });
    },

    _spellHousing(id) {
      const d = this.spellDef(id);
      return (d && d.housing) || 1;
    },

    // занято мест уже сваренными заклинаниями
    spellUsed(cur) {
      cur = cur || 'elixir';
      let used = 0;
      const stock = (this.game && this.game.spells) || {};
      for (const id in stock) {
        const n = stock[id] || 0;
        if (n <= 0) continue;
        if (this.spellCurrency(id) !== cur) continue;
        used += n * this._spellHousing(id);
      }
      return used;
    },

    // занято мест заклинаниями в очереди варки
    spellQueued(cur) {
      cur = cur || 'elixir';
      let used = 0;
      for (const q of (this.game && this.game.spellQueue) || []) {
        if (this.spellCurrency(q.id) !== cur) continue;
        used += (q.count || 0) * this._spellHousing(q.id);
      }
      return used;
    },

    spellUsedTotal(cur) {
      return this.spellUsed(cur) + this.spellQueued(cur);
    },

    brewError(id, n) {
      n = Math.max(1, Math.floor(n || 1));
      const d = this.spellDef(id);
      if (!d) return 'Неизвестное заклинание';
      const isDark = this.spellCurrency(id) === 'dark';
      if (this.spellFactoryFor(id) <= 0) {
        if (this.isBuildingUpgrading(isDark ? 'dark_cauldron' : 'spell_cauldron')) {
          return isDark ? 'Котёл Мрака улучшается' : 'Котёл чар улучшается';
        }
        return isDark ? 'Нужен Котёл Мрака' : 'Нужен Котёл чар';
      }
      if (this.spellLevel(id) <= 0) {
        return 'Цитадель ' + ((d.levels[0] && d.levels[0].th) || d.unlockTH || 1);
      }
      if ((this.game.spellQueue || []).length >= 2) return 'Очередь заполнена';
      const cap = this.spellCapFor(id);
      if (this.spellUsedTotal(this.spellCurrency(id)) + n * this._spellHousing(id) > cap) {
        return 'Нет места';
      }
      const ld = this.spellLevelDef(id);
      const cur = (ld && ld.currency) || this.spellCurrency(id);
      if (this.amount(cur) < ((ld && ld.cost) || 0) * n) {
        return 'Не хватает ' + this.currencyName(cur);
      }
      return 'Не получилось';
    },

    canBrew(id, n) {
      n = Math.max(1, Math.floor(n || 1));
      const d = this.spellDef(id);
      if (!d) return false;
      if (this.spellFactoryFor(id) <= 0) return false;
      if (this.spellLevel(id) <= 0) return false;
      if ((this.game.spellQueue || []).length >= 2) return false;
      const cap = this.spellCapFor(id);
      if (this.spellUsedTotal(this.spellCurrency(id)) + n * this._spellHousing(id) > cap) return false;
      const ld = this.spellLevelDef(id);
      const cur = (ld && ld.currency) || this.spellCurrency(id);
      return this.amount(cur) >= ((ld && ld.cost) || 0) * n;
    },

    brew(id, n) {
      n = Math.max(1, Math.floor(n || 1));
      if (!this.canBrew(id, n)) return { ok: false, error: this.brewError(id, n) };
      const ld = this.spellLevelDef(id);
      const cur = (ld && ld.currency) || this.spellCurrency(id);
      const total = ((ld && ld.cost) || 0) * n;
      if (!this.spend(total, cur)) return { ok: false, error: 'Не хватает ресурсов' };
      if (!Array.isArray(this.game.spellQueue)) this.game.spellQueue = [];
      const now = this.now();
      const last = this.game.spellQueue[this.game.spellQueue.length - 1];
      const startAt = Math.max(now, last ? last.endAt : 0);
      const dur = Math.max(1, (ld && ld.time) || 10) * 1000 * n;
      this.game.spellQueue.push({
        id, count: n,
        startAt, endAt: startAt + dur,
        cost: total, currency: cur
      });
      this.changed();
      return { ok: true };
    },

    cancelBrew(idx) {
      const q = (this.game.spellQueue || [])[idx];
      if (!q) return { ok: false };
      const cur = q.currency || this.spellCurrency(q.id);
      const refund = q.cost != null ? q.cost : 0;
      this.game.resources[cur] = this.amount(cur) + refund;
      this.game.spellQueue.splice(idx, 1);
      // пересобираем расписание: следующая партия стартует сразу (или после предыдущей)
      const now = this.now();
      let cursor = now;
      if (idx > 0) {
        const prev = this.game.spellQueue[idx - 1];
        cursor = Math.max(now, prev ? prev.endAt : now);
      }
      for (let i = idx; i < this.game.spellQueue.length; i++) {
        const item = this.game.spellQueue[i];
        const dur = Math.max(0, (item.endAt || 0) - (item.startAt || 0));
        item.startAt = cursor;
        item.endAt = cursor + dur;
        cursor = item.endAt;
      }
      this.changed();
      return { ok: true, refund };
    },

    brewBoostCost(idx) {
      const q = (this.game && this.game.spellQueue) || [];
      const item = q[idx];
      if (!item) return 0;
      return this.boostCost(Math.max(0, (item.endAt || 0) - this.now()) / 1000);
    },

    boostBrew(idx) {
      idx = Math.floor(Number(idx));
      const q = this.game && this.game.spellQueue;
      if (!q || !q[idx]) return { ok: false, error: 'Нет такой записи' };
      const item = q[idx];
      const cost = this.brewBoostCost(idx);
      if (this.amount('gems') < cost) {
        return { ok: false, error: 'Не хватает алмазов', cost: cost };
      }
      if (!this.spend(cost, 'gems')) {
        return { ok: false, error: 'Не хватает алмазов', cost: cost };
      }
      const count = Math.max(0, item.count || 0);
      const id = item.id;
      if (!this.game.spells) this.game.spells = {};
      this.game.spells[id] = (this.game.spells[id] || 0) + count;
      q.splice(idx, 1);
      // пересобираем расписание оставшихся записей
      const now = this.now();
      let cursor = now;
      if (idx > 0) {
        const prev = q[idx - 1];
        cursor = Math.max(now, prev ? prev.endAt : now);
      }
      for (let i = idx; i < q.length; i++) {
        const next = q[i];
        const dur = Math.max(0, (next.endAt || 0) - (next.startAt || 0));
        next.startAt = cursor;
        next.endAt = cursor + dur;
        cursor = next.endAt;
      }
      this.changed();
      if (Sky.Bus) Sky.Bus.emit('spell:brewed', { id: id, count: count });
      return { ok: true, cost: cost };
    },

    spellQueueTimeLeft() {
      const q = this.game.spellQueue || [];
      const last = q[q.length - 1];
      if (!last) return 0;
      return Math.max(0, (last.endAt - this.now()) / 1000);
    },

    consumeSpell(id) {
      const n = (this.game.spells && this.game.spells[id]) || 0;
      if (n <= 0) return false;
      this.game.spells[id] = n - 1;
      if (this.game.spells[id] <= 0) delete this.game.spells[id];
      this.changed();
      return true;
    },

    /* ================= настройки ================= */
    setSetting(k, v) {
      this.game.settings[k] = v;
      if (k === 'quality') syncQualitySetting(v);
      this.changed();
    },

    /* Декоративная новогодняя ёлка: игрок может переставить её на любую
       свободную клетку (не здание, не препятствие). Хранится additive-полем
       holidayTree {x,y}; при отсутствии поля ёлка стоит на месте по умолчанию. */
    setHolidayTree(x, y) {
      const g = this.game;
      if (!g) return { ok: false, error: 'Нет игры' };
      const tx = Number(x), ty = Number(y);
      if (!Number.isFinite(tx) || !Number.isFinite(ty) ||
          Math.floor(tx) !== tx || Math.floor(ty) !== ty ||
          tx < 0 || ty < 0 || tx >= C.GRID || ty >= C.GRID) {
        return { ok: false, error: 'Здесь нельзя поставить ёлку' };
      }
      if (this.at(tx, ty) || this.obstacleAt(tx, ty)) {
        return { ok: false, error: 'Здесь нельзя поставить ёлку' };
      }
      g.holidayTree = { x: tx, y: ty };
      this.changed();
      return { ok: true, x: tx, y: ty };
    },

    resetHolidayTree() {
      const g = this.game;
      if (!g) return { ok: false };
      if (g.holidayTree != null) {
        delete g.holidayTree;
        this.changed();
      }
      return { ok: true };
    },

    /* ================= имя и аватар игрока ================= */
    // Имя задаётся один раз при знакомстве, затем его можно сменить ещё
    // ровно один раз. Флаг nameSet отличает «имя ещё не выбрано» от
    // «смен не осталось».
    canChangeName() {
      const g = this.game;
      if (!g) return false;
      return !g.nameSet || (g.nameEdits | 0) < 1;
    },

    setName(name) {
      const g = this.game;
      if (!g) return { ok: false, error: 'Нет игры' };
      const N = Sky.Names;
      let value;
      if (N && typeof N.validateName === 'function') {
        const v = N.validateName(name);
        if (!v.ok) return { ok: false, error: v.error, code: v.code };
        value = v.name;
      } else {
        value = String(name == null ? '' : name).trim().replace(/\s+/g, ' ');
        if (value.length < 2 || value.length > 16) {
          return { ok: false, error: 'Имя: от 2 до 16 символов' };
        }
        if (!/^[А-Яа-яЁёA-Za-z0-9 -]+$/.test(value)) {
          return { ok: false, error: 'Только буквы, цифры, пробел и дефис' };
        }
      }
      if (value === (g.name || '')) {
        return { ok: false, error: 'Это уже твоё имя' };
      }
      if (g.nameSet && (g.nameEdits | 0) >= 1) {
        return { ok: false, error: 'Имя можно изменить только один раз' };
      }
      g.name = value;
      g.namePromptDone = true;
      if (!g.nameSet) {
        g.nameSet = true;
        this.changed();
        return { ok: true, initial: true };
      }
      g.nameEdits = (g.nameEdits | 0) + 1;
      this.changed();
      return { ok: true, changed: true };
    },

    // Аватар: '' (иконка по умолчанию), 'unit:<id>' (портрет героя/войска)
    // или фото из canvas — data:image/(png|jpeg|webp);base64,…
    setAvatar(value) {
      const g = this.game;
      if (!g) return { ok: false, error: 'Нет игры' };
      const v = String(value == null ? '' : value).trim();
      if (!v) {
        g.avatar = '';
        this.changed();
        return { ok: true, avatar: '' };
      }
      if (v.indexOf('unit:') === 0) {
        const id = v.slice(5);
        const units = (Sky.Data && Sky.Data.units) || {};
        if (!units[id]) return { ok: false, error: 'Такого героя нет' };
        g.avatar = 'unit:' + id;
        this.changed();
        return { ok: true, avatar: g.avatar };
      }
      const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(v);
      if (!m || !m[2]) return { ok: false, error: 'Нужен файл PNG, JPEG или WebP' };
      if (v.length > 200 * 1024) return { ok: false, error: 'Фото слишком большое' };
      g.avatar = v;
      this.changed();
      return { ok: true, avatar: v };
    },

    /* ================= бой ================= */
    addStat(key, n) {
      if (!this.game || !this.game.stats) return;
      this.game.stats[key] = (this.game.stats[key] || 0) + (n == null ? 1 : n);
    },

    /* Прогресс ПвЕ (звёзды) кампания хранит лениво в game.pve.
       Здесь только читаем/дозаполняем — поля кампании не перетираем. */
    _pveState() {
      const g = this.game;
      if (!g) return null;
      if (!g.pve || typeof g.pve !== 'object' || Array.isArray(g.pve)) g.pve = {};
      g.pve = this.normalizePve(g.pve);
      return g.pve;
    },

    // id ПвЕ-уровня: сначала из результата боя, затем из кампании.
    _pveLevelId(res) {
      let id = NaN;
      if (res && res.pveId != null) id = Math.round(Number(res.pveId));
      if (!isFinite(id) || id < 1) {
        try {
          if (Sky.Pve && typeof Sky.Pve.state === 'function') {
            const p = Sky.Pve.state();
            id = Math.round(Number(p && p.current));
          }
        } catch (e) { id = NaN; }
      }
      return (isFinite(id) && id >= 1 && id <= 50) ? id : null;
    },

    /* PvE-награды (звёзды/первое прохождение) остаются локальными прямыми
       алмазами с флагами pve.gemStars/pve.firstGems в сейве — они не идут
       через rewardLedger и намеренно не входят в серверный каталог claim
       (иначе алмазы начислились бы дважды). */

    /* halfReward(n): половина фиксированной награды с минимумом 1
       для положительных значений (1→1, 2→1, 3→1, 10→5). */
    _rewardHalf(n) {
      const v = Math.floor(Number(n) || 0);
      return v > 0 ? Math.max(1, Math.floor(v / 2)) : 0;
    },

    /* H1: алмазы за ПвЕ — только за новые звёзды конкретного уровня.
       Раньше res.gems = stars платило за каждый повтор, и 3★ можно было
       фармить бесконечно. Теперь награда за звёзды уровня — половина
       (1★/2★/3★ → максимум 1 алмаз за уровень); повторный 3★ даёт 0. */
    _pveStarGems(res, stars) {
      if (stars <= 0) return 0;
      const id = this._pveLevelId(res);
      // Без id неизвестно, какой это уровень: 0 безопаснее эксплойта.
      if (id == null) return 0;
      const p = this._pveState();
      if (!p) return 0;
      if (!p.gemStars || typeof p.gemStars !== 'object') p.gemStars = {};
      const known = Math.max(0, Math.min(3, p.stars[id] | 0));
      const awarded = Math.max(known, Math.max(0, Math.min(3, p.gemStars[id] | 0)));
      if (stars <= awarded) return 0;
      p.gemStars[id] = stars;
      const target = this._rewardHalf(stars);
      const paid = this._rewardHalf(awarded);
      return Math.max(0, target - paid);
    },

    /* Кристаллы за первое прохождение ПвЕ. Единственный владелец —
       applyBattleResult; кампания (Pve.onBattleResult) их больше не даёт. */
    _pveFirstGems(id, stars) {
      if (id == null || stars <= 0) return 0;
      const p = this._pveState();
      if (!p) return 0;
      if (!p.firstGems || typeof p.firstGems !== 'object') p.firstGems = {};
      if (p.firstGems[id]) return 0;
      const known = Math.max(0, Math.min(3, p.stars[id] | 0));
      // Уровень уже проходили (или награда уже отмечена) — первое прохождение не наше.
      if (known > 0 || (p.rewarded && p.rewarded[id])) return 0;
      const lv = Sky.PveData && Sky.PveData.levels && Sky.PveData.levels[id];
      const want = lv && lv.firstReward ? Math.max(0, Math.round(Number(lv.firstReward.gems) || 0)) : 0;
      if (want <= 0) return 0;
      p.firstGems[id] = true;
      return want;
    },

    /* Материальный лут боя. Возвращает реально зачисленное; blocked —
       сколько не влезло или некуда девать. Нулевая ёмкость не теряет лут
       молча: шлём loot:no-storage (L8), переполнение — loot:full (L1). */
    _grantBattleLoot(want, blocked) {
      const got = { gold: 0, elixir: 0, dark: 0 };
      const out = blocked || { gold: 0, elixir: 0, dark: 0 };
      let overflow = false;
      for (const cur of ['gold', 'elixir', 'dark']) {
        const amount = Math.max(0, Math.round(Number(want && want[cur]) || 0));
        if (!amount) continue;
        const cap = this.capacity(cur);
        if (cap <= 0) {
          // Склада этого типа нет вовсе — начислять некуда.
          out[cur] = (out[cur] || 0) + amount;
          if (this.game) this.game.lootNotice = { cur: cur, amount: amount, at: this.now() };
          if (Sky.Bus) Sky.Bus.emit('loot:no-storage', { cur: cur, amount: amount });
          continue;
        }
        const add = this.gain(cur, amount);
        got[cur] = add;
        if (add < amount) {
          out[cur] = (out[cur] || 0) + (amount - add);
          overflow = true;
        }
        if (cur === 'gold' && this.game.stats) this.game.stats.lootGold += add;
        if (cur === 'elixir' && this.game.stats) this.game.stats.lootElixir += add;
      }
      if (overflow && Sky.Bus) Sky.Bus.emit('loot:full', { from: 'battle' });
      return got;
    },

    /* M4-клиент: PvP-лут можно отложить до ответа сервера.
       applyBattleResult(res, {deferLoot:true}) складывает лут сюда,
       claimBattleLoot() начисляет его после подтверждения. */
    _deferBattleLoot(want) {
      const g = this.game;
      if (!g) return;
      if (!g.pendingBattleLoot || typeof g.pendingBattleLoot !== 'object') {
        g.pendingBattleLoot = { gold: 0, elixir: 0, dark: 0 };
      }
      for (const cur of ['gold', 'elixir', 'dark']) {
        const n = Math.max(0, Math.round(Number(want && want[cur]) || 0));
        if (n) g.pendingBattleLoot[cur] = (g.pendingBattleLoot[cur] || 0) + n;
      }
    },

    pendingBattleLoot() {
      const src = (this.game && this.game.pendingBattleLoot) || null;
      return {
        gold: Math.max(0, Math.floor(Number(src && src.gold) || 0)),
        elixir: Math.max(0, Math.floor(Number(src && src.elixir) || 0)),
        dark: Math.max(0, Math.floor(Number(src && src.dark) || 0))
      };
    },

    claimBattleLoot() {
      const g = this.game;
      const empty = { gold: 0, elixir: 0, dark: 0 };
      if (!g || !g.pendingBattleLoot) return { ok: false, claimed: empty, left: null };
      const want = this.pendingBattleLoot();
      if (!want.gold && !want.elixir && !want.dark) {
        g.pendingBattleLoot = null;
        return { ok: false, claimed: empty, left: null };
      }
      const blocked = { gold: 0, elixir: 0, dark: 0 };
      const claimed = this._grantBattleLoot(want, blocked);
      const left = {
        gold: Math.max(0, want.gold - claimed.gold),
        elixir: Math.max(0, want.elixir - claimed.elixir),
        dark: Math.max(0, want.dark - claimed.dark)
      };
      g.pendingBattleLoot = (left.gold || left.elixir || left.dark) ? left : null;
      const ok = !!(claimed.gold || claimed.elixir || claimed.dark);
      if (ok) this.changed();
      return { ok: ok, claimed: claimed, left: g.pendingBattleLoot };
    },

    /* opts.deferLoot — не начислять лут сразу (PvP до ответа сервера).
       Возвращает res, чтобы вызывающий мог показать итог. */
    applyBattleResult(res, opts) {
      const g = this.game;
      res = res || {};
      const stars = Math.max(0, Math.min(3, Math.round(res.stars || 0)));
      const trophies = Math.round(res.trophies || 0);
      // ПвЕ приходит с trophies === 0; ПвП всегда меняет кубки (±).
      const isPve = res.pvp === false || (res.pvp !== true && trophies === 0);
      const deferLoot = !!(opts && opts.deferLoot) || res.deferLoot === true;
      g.stats.attacks += 1;
      if (stars > 0) g.stats.wins += 1;
      if (!isPve && stars > 0) {
        g.stats.pvpWins = Math.max(0, Math.floor(Number(g.stats.pvpWins) || 0)) + 1;
      }
      g.stats.stars += stars;

      const wantLoot = {
        gold: Math.max(0, Math.round(Number(res.loot && res.loot.gold) || 0)),
        elixir: Math.max(0, Math.round(Number(res.loot && res.loot.elixir) || 0)),
        dark: Math.max(0, Math.round(Number(res.loot && res.loot.dark) || 0))
      };
      /* Ветер над архипелагом: в ПвП лут идёт с небольшим бонусом.
         Сервер получает тот же множитель (lootBonus) и не режет его. */
      if (!isPve) {
        const wm = this.windLootMult();
        if (wm !== 1) {
          wantLoot.gold = Math.round(wantLoot.gold * wm);
          wantLoot.elixir = Math.round(wantLoot.elixir * wm);
          wantLoot.dark = Math.round(wantLoot.dark * wm);
        }
        res.wind = this.wind();
      }
      const blockedLoot = { gold: 0, elixir: 0, dark: 0 };
      if (deferLoot && (wantLoot.gold || wantLoot.elixir || wantLoot.dark)) {
        this._deferBattleLoot(wantLoot);
        res.loot = wantLoot;
        res.lootDeferred = true;
      } else {
        res.loot = this._grantBattleLoot(wantLoot, blockedLoot);
        if (blockedLoot.gold || blockedLoot.elixir || blockedLoot.dark) {
          res.lootBlocked = blockedLoot;
        }
      }

      const trophiesBefore = g.trophies;
      g.trophies = Math.max(0, g.trophies + trophies);
      const actualTrophies = g.trophies - trophiesBefore;
      /* Награды за достижение новых лиг: один раз, только при росте кубков
         через порог лиги. Ключ league:<id> защищает от повторов. */
      let leagueGems = 0;
      if (!isPve && actualTrophies > 0 && Sky.Rewards &&
          typeof Sky.Rewards.grantOnce === 'function') {
        const leagues = Array.isArray(Sky.Rewards.leagues) ? Sky.Rewards.leagues : [];
        const online = economyOnline();
        for (const lg of leagues) {
          if (!lg || !(lg.reward > 0)) continue;
          if (trophiesBefore < lg.min && g.trophies >= lg.min) {
            if (online) {
              const fallback = function (league) {
                return function () {
                  const gr = Sky.Rewards.grantOnce('league:' + league.id, { gems: league.reward },
                    { league: league.id, source: 'league', silent: true });
                  if (gr && gr.ok && !gr.already) scheduleEconomySave();
                  return gr;
                };
              }(lg);
              try {
                const pr = Sky.Economy.tryClaim('league', lg.id, fallback);
                if (pr && typeof pr.then === 'function') {
                  pr.then(function () {}, function () {});
                } else if (pr && pr.ok && !pr.already) {
                  leagueGems += lg.reward;
                }
              } catch (e) {
                const gr = Sky.Rewards.grantOnce('league:' + lg.id, { gems: lg.reward },
                  { league: lg.id, source: 'league', silent: true });
                if (gr && gr.ok && !gr.already) leagueGems += lg.reward;
              }
              continue;
            }
            const gr = Sky.Rewards.grantOnce('league:' + lg.id, { gems: lg.reward },
              { league: lg.id, source: 'league', silent: true });
            if (gr && gr.ok && !gr.already) leagueGems += lg.reward;
          }
        }
      }
      res.gemsLeague = leagueGems;
      /* Алмазы. ПвП: половина от звёзд (1★/2★/3★ → 1 алмаз за бой).
         ПвЕ: единственный владелец — этот метод: новые звёзды (half) +
         бонус за первое прохождение. Pve.onBattleResult только фиксирует
         прогресс/лут и не начисляет алмазы. */
      if (isPve) {
        const id = this._pveLevelId(res);
        const firstGems = this._pveFirstGems(id, stars);
        const starGems = this._pveStarGems(res, stars);
        res.gemsStars = starGems;
        res.gemsFirst = firstGems;
        res.gems = starGems + firstGems;
        this._lastPveGems = {
          id: id, stars: stars,
          gemsStars: starGems, gemsFirst: firstGems, gems: res.gems,
          at: this.now()
        };
      } else {
        res.gemsStars = this._rewardHalf(stars);
        res.gemsFirst = 0;
        res.gems = res.gemsStars;
        this._lastPveGems = null;
      }
      if (res.gems) g.resources.gems = (g.resources.gems || 0) + res.gems;

      const logged = res.loot || { gold: 0, elixir: 0, dark: 0 };
      const entry = {
        at: this.now(),
        stars,
        percent: Math.max(0, Math.min(100, Math.round(res.percent || 0))),
        trophies: actualTrophies,
        th: res.th || 1,
        type: isPve ? 'pve' : 'pvp',
        loot: {
          gold: Math.max(0, Math.round(logged.gold || 0)),
          elixir: Math.max(0, Math.round(logged.elixir || 0)),
          dark: Math.max(0, Math.round(logged.dark || 0))
        }
      };
      if (isPve && res.pveId != null && isFinite(Number(res.pveId))) {
        entry.pveId = Math.round(Number(res.pveId));
      }
      if (res.levelName) entry.levelName = String(res.levelName);
      if (res.regionName) entry.regionName = String(res.regionName);
      if (!isPve) {
        const opp = res.opponentName || res.opponent || res.defenderName;
        if (opp) entry.opponentName = String(opp).slice(0, 64);
      }
      if (deferLoot && res.lootDeferred) entry.deferred = true;
      // L7: атакующий щит за бой не получает. Щит — только защитнику,
      // и только за реальный разгром базы на 3★ (recordDefense). Иначе
      // 0★-атака прикрывала бы базу атакующего от ответных набегов.
      g.attackLog.unshift(entry);
      g.attackLog = g.attackLog.slice(0, ATTACK_LOG_MAX);
      if (!res._xpAwarded) {
        res._xpAwarded = true;
        const isPveXp = trophies === 0; // в ПвП кубки всегда ±, в ПвЕ — 0
        const gain = 10 + 5 * stars + (isPveXp ? 15 : 0);
        this.awardXp(gain, 'battle:' + (g.stats.attacks + 1), true);
      }
      this.changed();
      return res;
    },

    /* ================= щит защитника ================= */
    shieldLeft(now) {
      const g = this.game;
      if (!g) return 0;
      const until = (typeof g.shieldUntil === 'number' && isFinite(g.shieldUntil)) ? g.shieldUntil : 0;
      const at = (typeof now === 'number' && isFinite(now)) ? now : Date.now();
      return Math.max(0, until - at);
    },

    hasShield(now) {
      return this.shieldLeft(now) > 0;
    },

    // Продлевает щит, но никогда не сокращает уже действующий.
    grantShield(hours, now, silent) {
      const g = this.game;
      if (!g) return 0;
      const h = Math.max(0, Number(hours) || 0);
      if (!h) return g.shieldUntil || 0;
      const at = (typeof now === 'number' && isFinite(now)) ? now : Date.now();
      const until = at + h * 3600 * 1000;
      g.shieldUntil = Math.max(g.shieldUntil || 0, until);
      if (!silent) this.changed();
      return g.shieldUntil;
    },

    /* ================= тихий час =================
       23:00–07:00 по локальному времени: входящие бури не приходят.
       Любая своя атака снимает тишину до конца ночи. Сервер уважает
       g.quietUntil как второй щит (см. server/pvp.js isShielded). */
    quietWindow() {
      return { from: 23, to: 7 };
    },

    ensureQuietHour(now) {
      const g = this.game;
      if (!g) return false;
      const at = (typeof now === 'number' && isFinite(now)) ? now : Date.now();
      const d = new Date(at);
      const h = d.getHours();
      const w = this.quietWindow();
      const active = h >= w.from || h < w.to;
      if (!active) {
        if (g.quietUntil) { g.quietUntil = 0; return true; }
        return false;
      }
      if (g.quietSkipDay === this.dayKey(d)) {
        if (g.quietUntil) { g.quietUntil = 0; return true; }
        return false;
      }
      const end = new Date(at);
      if (h >= w.from) end.setDate(end.getDate() + 1);
      end.setHours(w.to, 0, 0, 0);
      const until = end.getTime();
      if (Math.abs((Number(g.quietUntil) || 0) - until) > 60 * 1000) {
        g.quietUntil = until;
        return true;
      }
      return false;
    },

    quietStatus(now) {
      const g = this.game;
      const at = (typeof now === 'number' && isFinite(now)) ? now : Date.now();
      const until = g ? (Number(g.quietUntil) || 0) : 0;
      const w = this.quietWindow();
      return {
        active: until > at,
        until: until,
        left: Math.max(0, until - at),
        from: w.from,
        to: w.to
      };
    },

    breakQuiet(now) {
      const g = this.game;
      if (!g) return false;
      const at = (typeof now === 'number' && isFinite(now)) ? now : Date.now();
      const active = this.quietStatus(at).active;
      if (!active) return false;
      g.quietUntil = 0;
      g.quietSkipDay = this.dayKey(new Date(at));
      this.changed();
      try { Sky.Bus.emit('quiet:broken', {}); } catch (e) { /* ignore */ }
      return true;
    },

    /* ================= ветер над архипелагом =================
       Один детерминированный ветер на сутки. Он не «рандомный бафф»:
       воздушные войска и лут получают небольшой бонус, а игрок видит
       направление в разведке и журнале бурь. */
    wind() {
      const dirs = [
        { id: 'north', name: 'Северный', arrow: '↑', air: 1.10, loot: 1.00, text: 'воздух +10%' },
        { id: 'east', name: 'Восточный', arrow: '→', air: 1.00, loot: 1.05, text: 'лут +5%' },
        { id: 'south', name: 'Южный', arrow: '↓', air: 1.05, loot: 1.02, text: 'воздух +5%, лут +2%' },
        { id: 'west', name: 'Западный', arrow: '←', air: 1.00, loot: 1.03, text: 'лут +3%' }
      ];
      const key = this.dayKey();
      let n = 0;
      for (let i = 0; i < key.length; i++) n = (n * 31 + key.charCodeAt(i)) >>> 0;
      const def = dirs[n % dirs.length];
      return Object.assign({ day: key }, def);
    },

    windAirMult() {
      return this.wind().air || 1;
    },

    windLootMult() {
      return this.wind().loot || 1;
    },

    /* ================= «Пока тебя не было» ================= */
    _buildOfflineSummary(g, prevSeen, now) {
      /* Новый игрок (туториал ещё не пройден) не должен видеть
         «Пока тебя не было» после первого запуска. */
      if (!g || (Number(g.tutorial) || 0) < 6) return null;
      const ms = now - prevSeen;
      if (!(ms >= 5 * 60 * 1000)) return null;
      const hours = Math.min(24, ms / 3600000);
      const out = {
        at: now, ms: ms,
        gold: 0, elixir: 0, dark: 0,
        buildings: 0, troops: 0, raids: 0
      };
      for (const b of g.buildings || []) {
        if (!b) continue;
        if (b.upEnd && b.upEnd <= now && b.upEnd > prevSeen) out.buildings += 1;
        /* Добытчики копят всегда (в том числе офлайн), но на склад
           попадает только то, что игрок собрал сам. */
        const info = this.collectorInfo(b);
        if (!info) continue;
        const add = Math.min(info.amount, Math.max(0, Math.floor(info.perHour * hours)));
        if (add > 0) out[info.currency] = (out[info.currency] || 0) + add;
      }
      for (const job of g.training || []) {
        if (job && job.endAt <= now && job.endAt > prevSeen) {
          out.troops += Math.max(0, Math.floor(Number(job.count) || 0));
        }
      }
      for (const r of g.defenseLog || []) {
        if (r && r.real === true && r.at > prevSeen) out.raids += 1;
      }
      const total = out.gold + out.elixir + out.dark + out.buildings + out.troops + out.raids;
      return total > 0 ? out : null;
    },

    takeOfflineSummary() {
      const g = this.game;
      if (!g || !g.offlineSummary) return null;
      const out = g.offlineSummary;
      g.offlineSummary = null;
      this.scheduleSave();
      return out;
    },

    /* ================= журнал бурь (асинхронная оборона) ================= */
    defenseInterval() {
      let ms = DEFENSE_PERIOD;
      try {
        if (Sky.Defense && Sky.Defense.INTERVAL_MS > 0) ms = Sky.Defense.INTERVAL_MS;
        else if (Sky.Config && Sky.Config.DEFENSE_INTERVAL_MS > 0) ms = Sky.Config.DEFENSE_INTERVAL_MS;
      } catch (e) { /* остаёмся на 8 часах */ }
      return Math.max(1000, ms || DEFENSE_PERIOD);
    },

    // Рейтинг обороны: пушки/башни (вес типа × уровень), стены, ловушки,
    // прокачанные герои и сама Цитадель. Герои усиливают «Журнал бурь».
    // Пять героев открываются раньше и дают суммарно сопоставимый бонус
    // прежним трём: вес одного героя 4 + уровень (макс. 70 против ~78).
    heroDefenseBonus() {
      if (!this.game) return 0;
      let bonus = 0;
      for (const id of this.heroIds()) {
        const lvl = this.heroLevel(id);
        if (lvl > 0) bonus += 4 + lvl;
      }
      return bonus;
    },

    defenseRating() {
      const g = this.game;
      if (!g) return 0;
      let rating = 0;
      for (const b of g.buildings || []) {
        const d = this.def(b.type);
        if (!d || !(b.level > 0)) continue;
        // Улучшающееся здание временно не держит оборону: старая сила
        // уже разобрана, новая ещё не построена.
        if (b.upEnd && b.upEnd > this.now()) continue;
        if (d.category === 'defense') {
          const w = DEFENSE_WEIGHT[b.type] || 10;
          rating += (5 + b.level * 3) * (w / 10);
        } else if (b.type === 'wall' || d.category === 'wall') {
          rating += 0.6 + b.level * 0.4;
        } else if (d.category === 'trap' || d.isTrap) {
          rating += 4 + b.level * 2;
        }
      }
      rating += this.thLevel() * 8;
      rating += this.heroDefenseBonus();
      return Math.round(rating * 10) / 10;
    },

    defenseSummary() {
      const g = this.game;
      const out = {
        rating: this.defenseRating(), defenses: 0, walls: 0, traps: 0,
        heroes: 0, heroBonus: this.heroDefenseBonus(), th: this.thLevel()
      };
      if (!g) return out;
      for (const b of g.buildings || []) {
        const d = this.def(b.type);
        if (!d || !(b.level > 0)) continue;
        if (d.category === 'defense') out.defenses++;
        else if (b.type === 'wall' || d.category === 'wall') out.walls++;
        else if (d.category === 'trap' || d.isTrap) out.traps++;
      }
      out.heroes = this.heroIds().filter(id => this.heroLevel(id) > 0).length;
      return out;
    },

    // Бури открываются со 2-й Цитадели. До неё журнал пуст и закрыт.
    defenseUnlocked() {
      if (!this.game) return false;
      return this.thLevel() >= DEFENSE_UNLOCK_TH;
    },

    defenseUnlockTH() { return DEFENSE_UNLOCK_TH; },

    // Сколько бурь уже накопилось к текущему моменту (не генерирует).
    // Автобурь больше нет, поэтому в игре всегда 0.
    raidsDue(now) {
      return 0;
    },

    /* Записывает реальное нападение в журнал. Единая точка для будущих
       настоящих атак: отчёт получает real:true, потери списываются здесь.
       checkRaids({force:true}) использует её же для тестов. */
    recordDefense(report) {
      const g = this.game;
      if (!g) return null;
      if (!this.defenseUnlocked()) return null;
      if (!Array.isArray(g.defenseLog)) g.defenseLog = [];
      if (typeof g.raidSeq !== 'number' || !isFinite(g.raidSeq)) g.raidSeq = 0;
      const src = report || {};
      const now = (typeof src.at === 'number' && isFinite(src.at)) ? src.at : this.now();
      const stars = Math.max(0, Math.min(3, Math.floor(Number(src.stars) || 0)));
      const realLoss = { gold: 0, elixir: 0, dark: 0 };
      if (src.loss && typeof src.loss === 'object') {
        for (const cur of ['gold', 'elixir', 'dark']) {
          const want = Math.max(0, Math.floor(Number(src.loss[cur]) || 0));
          const before = Math.max(0, Math.floor(this.amount(cur) || 0));
          const take = Math.min(before, want);
          if (take > 0) {
            g.resources[cur] = Math.max(0, before - take);
            realLoss[cur] = take;
          }
        }
      }
      const entry = {
        id: ++g.raidSeq,
        at: now,
        stars,
        repelled: src.repelled != null ? !!src.repelled : stars <= 1,
        rating: Math.max(0, Math.round(Number(src.rating) || this.defenseRating())),
        power: Math.max(0, Math.round(Number(src.power) || 0)),
        lossPct: Math.max(0, Math.min(0.05, Number(src.lossPct) || 0)),
        loss: realLoss,
        seed: Number(src.seed) || 0,
        seen: false,
        real: true
      };
      g.defenseLog.unshift(entry);
      // В журнале живут только реальные записи (и лимит 20).
      g.defenseLog = g.defenseLog
        .filter(e => e && typeof e === 'object' && e.real === true)
        .slice(0, DEFENSE_LOG_MAX);
      g.defenseStars = Math.max(0, (g.defenseStars || 0) + stars);
      if (entry.repelled) g.raidsRepelled = Math.max(0, (g.raidsRepelled || 0) + 1);
      // Разгром базы (3★) даёт щит, чтобы реальные атаки не шли стеной.
      // Тестовый хук checkRaids({force:true}) передаёт noShield:true.
      if (stars >= 3 && !src.noShield) {
        const until = this.grantShield(SHIELD_HOURS, now, true);
        if (until > now) entry.shield = SHIELD_HOURS;
      }
      g.raidPending = true;
      this.changed();
      if (Sky.Bus) Sky.Bus.emit('defense:raid', entry);
      return entry;
    },

    // Ручная генерация для тестов. В игре авто-бурь нет: без force —
    // всегда пусто, до Цитадели 2 — всегда пусто.
    checkRaids(opts) {
      opts = opts || {};
      const g = this.game;
      if (!g) return { generated: 0, reports: [], rating: 0 };
      const now = (typeof opts.now === 'number' && isFinite(opts.now)) ? opts.now : Date.now();

      // Щит блокирует новые бури.
      const shieldLeft = this.shieldLeft(now);
      if (shieldLeft > 0 && !opts.ignoreShield) {
        return {
          generated: 0, reports: [], rating: this.defenseRating(),
          blocked: true, shieldLeft
        };
      }
      if (!this.defenseUnlocked()) {
        return {
          generated: 0, reports: [], rating: this.defenseRating(),
          locked: true, needTH: DEFENSE_UNLOCK_TH
        };
      }
      // Никакой автогенерации по таймеру.
      if (!opts.force) {
        return { generated: 0, reports: [], rating: this.defenseRating(), auto: false };
      }

      const baseSeed = opts.seed != null
        ? (opts.seed >>> 0)
        : ((now ^ (g.raidSeq * 2654435761)) >>> 0);
      const countRng = mulberry32(baseSeed ^ 0x9E3779B9);
      let count = opts.count != null ? Math.floor(opts.count) : (1 + Math.floor(countRng() * 3));
      count = Math.max(0, Math.min(3, count));
      if (!count) return { generated: 0, reports: [], rating: this.defenseRating() };

      const rating = Math.max(1, this.defenseRating());
      const th = Math.max(1, this.thLevel());
      // «Средний» набег для Цитадели: слабая база пробивается, сильная — держится.
      const baseline = 12 * Math.pow(th, 1.75);
      const reports = [];

      g.lastRaid = now;

      for (let i = 0; i < count; i++) {
        const seed = (baseSeed + i * 0x9E3779B1) >>> 0;
        const rng = mulberry32(seed);
        const power = baseline * (0.8 + rng() * 1.2) * (0.96 + rng() * 0.08);
        const ratio = power / rating;
        let stars;
        if (ratio >= 1.75) stars = 3;
        else if (ratio >= 1.15) stars = 2;
        else if (ratio >= 0.75) stars = 1;
        else stars = 0;

        // 0/1★ — отбита, 2–5 % складов теряются только при 2★/3★.
        let pct = 0;
        if (stars === 3) pct = 0.05;
        else if (stars === 2) pct = 0.02 + rng() * 0.03;

        const loss = { gold: 0, elixir: 0, dark: 0 };
        if (pct > 0) {
          for (const cur of ['gold', 'elixir', 'dark']) {
            const before = Math.max(0, Math.floor(this.amount(cur) || 0));
            loss[cur] = Math.floor(before * pct);
          }
        }

        const entry = this.recordDefense({
          at: now, stars, rating, power, lossPct: pct, loss, seed,
          repelled: stars <= 1, noShield: true
        });
        if (entry) reports.push(entry);
      }

      // force — ручной вызов/тесты: щит по нему не выдаём (noShield выше).
      return { generated: reports.length, reports, rating, shield: 0 };
    },

    unseenRaids() {
      const g = this.game;
      if (!g || !Array.isArray(g.defenseLog)) return 0;
      if (!this.defenseUnlocked()) return 0;
      let n = 0;
      for (const e of g.defenseLog) if (e && e.real === true && !e.seen) n++;
      return n;
    },

    markRaidsSeen() {
      const g = this.game;
      if (!g) return;
      if (!Array.isArray(g.defenseLog)) g.defenseLog = [];
      for (const e of g.defenseLog) if (e && e.real === true) e.seen = true;
      if (g.raidPending) {
        g.raidPending = false;
        this.changed();
      }
    },

    /* ================= тик ================= */
    tick(silent) {
      const g = this.game;
      if (!g) return;
      const now = this.now();
      let dirty = false;

      // Ежедневные/недельные дела и приказ дня: rollover по календарю.
      if (this.ensureDaily(true)) dirty = true;
      if (this.ensureDailyOrder(true)) dirty = true;

      // Тихий час включается/выключается по локальным часам.
      if (this.ensureQuietHour(now)) dirty = true;

      for (const b of g.buildings) {
        if (b.upEnd && b.upEnd <= now) {
          const target = b.upTo != null ? b.upTo : null;
          const wasNew = !b.level || b.level <= 0;
          if (b.upTo != null) {
            b.level = b.upTo;
            if (b.type === 'citadel') {
              this.syncBuilders();
              this.syncHeroUnlocks();
            }
          }
          b.upTo = null;
          b.upEnd = null;
          b.upTime = 0;
          // После улучшения добыча начинается с этого момента: за время
          // работ здание не работало и ничего не накопило.
          b.lastCollect = now;
          b.stored = 0;
          if (target != null) {
            this.awardXp(wasNew ? 5 : 15, 'build:' + b.uid + ':' + target, true);
          }
          dirty = true;
        }
      }

      // хижины бригад могли достроиться/исчезнуть — пересчитываем бригады
      if (this.syncBuilders()) dirty = true;

      // завершение улучшения героев
      for (const id of this.heroIds()) {
        const h = this._heroState(id);
        if (!h || !h.upgrading || !h.upEnd || h.upEnd > now) continue;
        const to = Math.max(1, h.upTo | 0);
        h.level = to;
        h.upgrading = false;
        h.upTo = 0;
        h.upEnd = 0;
        h.upTime = 0;
        this.awardXp(15 + 5 * to, 'hero:' + id + ':' + to, true);
        dirty = true;
        if (Sky.Bus) Sky.Bus.emit('hero:upgraded', { id: id, level: to });
      }

      // завершение уборки препятствий: +1 алмаз
      g.obstacles = g.obstacles || [];
      if (g.obstacles.length) {
        const done = [];
        g.obstacles = g.obstacles.filter(o => {
          if (o.end && o.end <= now) { done.push(o); return false; }
          return true;
        });
        for (const o of done) {
          g.resources.gems = (g.resources.gems || 0) + 1;
          g.stats.obstacles = (g.stats.obstacles || 0) + 1;
          dirty = true;
          Sky.Bus.emit('obstacle:done', { kind: o.kind, gems: 1 });
        }
      }

      // респавн: одно препятствие раз в 8 часов (с учётом оффлайна)
      if (this.respawnObstacles(now)) dirty = true;

      // исследование в Мастерской
      if (g.research && g.research.job && g.research.job.endAt <= now) {
        if (this._finishResearch()) dirty = true;
      }

      // Пауза тренировки: сдвигаем расписание на время, когда очередь не
      // могла работать (в том числе пока игра была закрыта). Делаем это до
      // проверки завершения партий, иначе офлайн «догонял» войска (M3).
      if (this._applyTrainingPause(now)) dirty = true;

      // очередь тренировки
      if (g.training && g.training.length) {
        const first = g.training[0];
        if (this.isBarracksUpgradingFor(first.unitId)) {
          // Пока казарма/Логово улучшается, очередь стоит: таймер не идёт,
          // войска не начисляются. Окно паузы ведёт _applyTrainingPause;
          // _ensureTrainingPause нужен старым сейвам, где записи ещё нет.
          this._ensureTrainingPause(first.unitId);
        } else if (first.endAt <= now) {
          const id = first.unitId;
          g.army[id] = (g.army[id] || 0) + first.count;
          g.stats.troopsTrained = (g.stats.troopsTrained || 0) + first.count;
          g.training.shift();
          dirty = true;
          if (Sky.Bus) Sky.Bus.emit('troop:trained', { id, count: first.count });
        }
      }

      // очередь варки заклинаний
      if (g.spellQueue && g.spellQueue.length) {
        const first = g.spellQueue[0];
        if (first.endAt <= now) {
          const id = first.id;
          g.spells[id] = (g.spells[id] || 0) + first.count;
          g.spellQueue.shift();
          dirty = true;
          if (Sky.Bus) Sky.Bus.emit('spell:brewed', { id, count: first.count });
        }
      }

      this._lastTick = now;
      if (dirty) {
        if (!silent) {
          this.changed();
          Sky.Bus.emit('build:complete');
        } else {
          // Загрузка/тихий тик: применяем изменения, но не дёргаем
          // подписчиков game:changed до init.
          this._dirty = true;
        }
      } else if (!silent) {
        Sky.Bus.emit('tick', now);
      }
    }
  };

  Sky.State = S;
})();
