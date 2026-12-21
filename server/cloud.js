/* SkyNew — облачные сейвы.
 *
 * Сервер хранит полный прогресс игрока и является источником истины.
 * Клиент присылает сейв с ожидаемой ревизией; если ревизия устарела —
 * получает 409 и обязан перечитать серверный сейв.
 *
 * Идентичность:
 *   - сайт:  player = "web:<32 hex>", token = "<64 hex>" (хранится хеш);
 *   - ВК:    player = "vk:<vk_user_id>", подпись launch-параметров (sign);
 *   - Telegram Mini Apps: player = "tg:<telegram_user_id>", initData (HMAC).
 *
 * Покупки: перед выдачей сейва сервер «вплавляет» оплаченные заказы в
 * resources.gems и записывает их ID в gemOrders и в серверный журнал
 * delivered. Повторно один и тот же заказ не начислится, даже если клиент
 * пришлёт сейв без gemOrders. Возврат (refund) отзывает алмазы через
 * revokeGems(); журнал отзывов revoked не даёт списать дважды.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const telegram = require('./telegram.js');
const { LEGACY_IDS, migrateLegacySave, migrateLegacyRecord } = require('./legacy_ids.js');
const { validateName, nameKey } = require('./names.js');
const eventsModule = require('./events.js');
const cosmeticsModule = require('./cosmetics.js');
const plausibility = require('./plausibility.js');
const timeModule = require('./time.js');
const retentionModule = require('./retention.js');

const DEFAULT_MAX_BYTES = 512 * 1024;
const CLOUD_VERSION = 1;

const WEB_PLAYER_RE = /^web:[a-f0-9]{32}$/;
const VK_PLAYER_RE = /^vk:\d+$/;
const TOKEN_RE = /^[a-f0-9]{64}$/;

/* ------------------------------------------------------------------ */
/* Утилиты                                                             */
/* ------------------------------------------------------------------ */

function sha256(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a), 'utf8');
  const right = Buffer.from(String(b), 'utf8');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function cleanReturnMeta(meta) {
  if (!isPlainObject(meta)) return null;
  const at = Number(meta.at);
  const absentMs = Number(meta.absentMs);
  const claimedAt = Number(meta.claimedAt);
  const prev = Number(meta.prevUpdatedAt);
  return {
    at: Number.isFinite(at) && at > 0 ? Math.floor(at) : 0,
    prevUpdatedAt: Number.isFinite(prev) && prev > 0 ? Math.floor(prev) : 0,
    absentMs: Number.isFinite(absentMs) && absentMs > 0 ? Math.floor(absentMs) : 0,
    dayKey: typeof meta.dayKey === 'string' ? meta.dayKey.slice(0, 10) : '',
    claimedAt: Number.isFinite(claimedAt) && claimedAt > 0 ? Math.floor(claimedAt) : 0
  };
}

function readJson(file, fallback) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return fallback;
    throw err;
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error('Не удалось разобрать ' + file + ': ' + err.message);
  }
}

function writeJsonAtomic(file, value) {
  const data = JSON.stringify(value, null, 2) + '\n';
  const tmp = file + '.tmp-' + process.pid + '-' + crypto.randomBytes(4).toString('hex');
  let fd;
  try {
    fd = fs.openSync(tmp, 'w');
    fs.writeFileSync(fd, data, 'utf8');
    try { fs.fsyncSync(fd); } catch (e) { /* некоторые ФС не поддерживают */ }
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmp, file);
  } catch (err) {
    if (fd != null) { try { fs.closeSync(fd); } catch (e) { /* ignore */ } }
    try { fs.unlinkSync(tmp); } catch (e) { /* ignore */ }
    throw err;
  }
}

/* Подпись launch-параметров ВК: только vk_*, сортировка по ключу,
   k=encodeURIComponent(v) через '&', HMAC-SHA256, base64url без '='. */
function launchSignature(params, secret) {
  const keys = Object.keys(params || {})
    .filter((key) => key.indexOf('vk_') === 0)
    .sort();
  const base = keys
    .map((key) => key + '=' + encodeURIComponent(String(params[key])))
    .join('&');
  return crypto.createHmac('sha256', String(secret))
    .update(base, 'utf8')
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

const SAVE_MAX_TROPHIES = 1e7;
const SAVE_MAX_XP = 1e9;
const SAVE_MAX_RESOURCE = 1e12;
const SAVE_MAX_FUTURE_MS = 30 * 24 * 3600 * 1000;

/* Сейв должен быть объектом игры и полностью проходить те же базовые
   проверки, что и клиент (State/SaveSchema.validate): числа — только
   конечные числа (не строки/NaN), здания с uid/x/y/level, nextUid больше
   максимального uid, есть Цитадель, разумные границы кубков/опыта/щитов.
   v — версия формата: принимаем и число, и строку (старые бэкапы). */
function saveProblem(save, maxBytes) {
  if (!isPlainObject(save)) return 'save_must_be_object';
  if (save.v == null ||
      (typeof save.v !== 'string' && typeof save.v !== 'number') ||
      (typeof save.v === 'number' && !Number.isFinite(save.v)) ||
      (typeof save.v === 'string' && !save.v.trim())) {
    return 'save_missing_version';
  }
  if (!Array.isArray(save.buildings)) return 'save_missing_buildings';
  if (!isPlainObject(save.resources)) return 'save_missing_resources';
  /* Версия формата: принимаем число или строку, но только актуальную (1) —
     иначе клиент не загрузит сейв и создаст новую игру. */
  const versionNum = typeof save.v === 'number' ? save.v : Number(save.v);
  if (!Number.isFinite(versionNum) || versionNum !== CLOUD_VERSION) {
    return 'save_bad_version';
  }
  if (save.buildings.length > 1000) return 'save_too_many_buildings';
  if (save.name != null && String(save.name).length > 64) return 'save_bad_name';
  if (save.avatar != null && String(save.avatar).length > 400000) return 'save_bad_avatar';
  if (save.gemOrders != null && !isPlainObject(save.gemOrders)) return 'save_bad_gem_orders';
  /* Additive-поля v1: реклама/косметика/сезон. Проверяем только если заданы. */
  if (save.adDay != null && (typeof save.adDay !== 'string' || save.adDay.length > 10)) {
    return 'save_bad_ads';
  }
  if (save.adCount != null &&
      (typeof save.adCount !== 'number' || !Number.isFinite(save.adCount) ||
       save.adCount < 0 || save.adCount > 50)) {
    return 'save_bad_ads';
  }
  if (save.seasonSeen != null && (typeof save.seasonSeen !== 'string' || save.seasonSeen.length > 32)) {
    return 'save_bad_season';
  }
  if (save.cosmetics != null) {
    if (!isPlainObject(save.cosmetics)) return 'save_bad_cosmetics';
    const keys = Object.keys(save.cosmetics);
    if (keys.length > 100) return 'save_bad_cosmetics';
    for (const key of keys) {
      const value = save.cosmetics[key];
      if (typeof value !== 'string' || value.length > 200) return 'save_bad_cosmetics';
    }
  }
  /* Additive-поле события «Зимний караван / Снежные маяки»: снимок
     базовой статистики, extraPoints (зарезервировано под сугробы/босса),
     shared (поделился летописью) и intro. Строгая проверка формы. */
  if (save.eventNy26 != null && !eventsModule.validateEventState(save.eventNy26)) {
    return 'save_bad_event';
  }
  if (save.holidayTree != null) {
    if (!isPlainObject(save.holidayTree)) return 'save_bad_holiday_tree';
    const hx = save.holidayTree.x, hy = save.holidayTree.y;
    if (typeof hx !== 'number' || typeof hy !== 'number' ||
        !Number.isFinite(hx) || !Number.isFinite(hy) ||
        Math.floor(hx) !== hx || Math.floor(hy) !== hy ||
        hx < 0 || hy < 0 || hx > 43 || hy > 43) {
      return 'save_bad_holiday_tree';
    }
  }
  /* Additive-поля удержания: серия подарка дня, возврат, первая неделя. */
  const retentionProblem = retentionModule.validateSaveFields(save);
  if (retentionProblem) return retentionProblem;

  const resources = save.resources;
  for (const key of ['gold', 'elixir', 'dark', 'gems']) {
    const value = resources[key];
    if (typeof value !== 'number' || !Number.isFinite(value) ||
        value < 0 || value > SAVE_MAX_RESOURCE) {
      return 'save_bad_resources';
    }
  }

  /* Здания: тип, uid, координаты, уровень; должна быть Цитадель. */
  let maxUid = 0;
  let hasTownHall = false;
  for (const b of save.buildings) {
    if (!isPlainObject(b)) return 'save_bad_buildings';
    if (typeof b.type !== 'string' || !b.type) return 'save_bad_buildings';
    if (typeof b.uid !== 'number' || !Number.isFinite(b.uid) || b.uid < 1) {
      return 'save_bad_buildings';
    }
    if (typeof b.x !== 'number' || !Number.isFinite(b.x) ||
        typeof b.y !== 'number' || !Number.isFinite(b.y)) {
      return 'save_bad_buildings';
    }
    if (typeof b.level !== 'number' || !Number.isFinite(b.level) || b.level < 0) {
      return 'save_bad_buildings';
    }
    if (b.uid > maxUid) maxUid = b.uid;
    if (b.type === 'citadel' || LEGACY_IDS[b.type] === 'citadel') {
      hasTownHall = true;
      if (!(b.level >= 1)) return 'save_bad_buildings';
    }
  }
  if (!hasTownHall) return 'save_missing_citadel';

  if (typeof save.nextUid !== 'number' || !Number.isFinite(save.nextUid) ||
      Math.floor(save.nextUid) !== save.nextUid || save.nextUid < 1) {
    return 'save_bad_next_uid';
  }
  if (!(save.nextUid > maxUid)) return 'save_bad_next_uid';

  if (save.obstacles != null) {
    if (!Array.isArray(save.obstacles)) return 'save_bad_obstacles';
    if (save.obstacles.length > 500) return 'save_bad_obstacles';
    for (const o of save.obstacles) {
      if (!isPlainObject(o)) return 'save_bad_obstacles';
      if (typeof o.uid !== 'number' || !Number.isFinite(o.uid) || o.uid < 1) {
        return 'save_bad_obstacles';
      }
      if (typeof o.kind !== 'string') return 'save_bad_obstacles';
      if (typeof o.x !== 'number' || !Number.isFinite(o.x) ||
          typeof o.y !== 'number' || !Number.isFinite(o.y)) {
        return 'save_bad_obstacles';
      }
    }
  }
  if (save.lastObstacle != null &&
      (typeof save.lastObstacle !== 'number' || !Number.isFinite(save.lastObstacle) ||
       save.lastObstacle < 0)) {
    return 'save_bad_obstacles';
  }

  /* Разумные границы прогресса и таймеров. */
  if (save.trophies != null) {
    if (typeof save.trophies !== 'number' || !Number.isFinite(save.trophies) ||
        save.trophies < 0 || save.trophies > SAVE_MAX_TROPHIES) {
      return 'save_bad_trophies';
    }
  }
  if (save.xp != null) {
    if (typeof save.xp !== 'number' || !Number.isFinite(save.xp) ||
        save.xp < 0 || save.xp > SAVE_MAX_XP) {
      return 'save_bad_xp';
    }
  }
  const maxUntil = Date.now() + SAVE_MAX_FUTURE_MS;
  if (save.shieldUntil != null) {
    if (typeof save.shieldUntil !== 'number' || !Number.isFinite(save.shieldUntil) ||
        save.shieldUntil < 0 || save.shieldUntil > maxUntil) {
      return 'save_bad_shield';
    }
  }
  if (save.quietUntil != null) {
    if (typeof save.quietUntil !== 'number' || !Number.isFinite(save.quietUntil) ||
        save.quietUntil < 0 || save.quietUntil > maxUntil) {
      return 'save_bad_quiet';
    }
  }
  if (save.lastSeen != null &&
      (typeof save.lastSeen !== 'number' || !Number.isFinite(save.lastSeen) ||
       save.lastSeen < 0)) {
    return 'save_bad_last_seen';
  }
  /* Additive-поле attackLog: непрозрачный токен соперника для «Снежка».
     Старые записи без поля не ломаем; если поле задано — только строка. */
  if (Array.isArray(save.attackLog)) {
    for (const entry of save.attackLog) {
      if (!isPlainObject(entry)) continue;
      if (entry.opponentToken != null &&
          (typeof entry.opponentToken !== 'string' || entry.opponentToken.length > 512)) {
        return 'save_bad_attack_log';
      }
    }
  }

  let bytes;
  try {
    bytes = Buffer.byteLength(JSON.stringify(save), 'utf8');
  } catch (e) {
    return 'save_not_serializable';
  }
  if (bytes > maxBytes) return 'save_too_large';
  return '';
}

/* ------------------------------------------------------------------ */
/* Индексы для горячих путей (лидерборд, имена, PvP)                   */
/* ------------------------------------------------------------------ */

const LEADERBOARD_TTL_DEFAULT_MS = 30000;
const RECONCILE_INTERVAL_DEFAULT_MS = 2000;
const LEADERBOARD_LEAGUES = [
  { min: 0, name: 'Лига Бриза' },
  { min: 400, name: 'Лига Ветров' },
  { min: 1000, name: 'Лига Гроз' },
  { min: 1800, name: 'Небесная лига' },
  { min: 3000, name: 'Легенды небес' }
];
const MAX_XP_VALUE = 1e9;

function leagueNameFor(trophies) {
  let name = LEADERBOARD_LEAGUES[0].name;
  for (let i = 0; i < LEADERBOARD_LEAGUES.length; i++) {
    if (trophies >= LEADERBOARD_LEAGUES[i].min) name = LEADERBOARD_LEAGUES[i].name;
  }
  return name;
}

/* Формула уровня как в server/economy.js (js/core/state.js). */
function playerLevelFor(xp) {
  let value = Number(xp);
  if (!Number.isFinite(value) || value <= 0) return 1;
  value = Math.floor(value);
  let level = 1;
  while (level < 99 && value >= 25 * (level + 1) * (level + 1) + 25 * (level + 1) - 50) level++;
  return level;
}

function indexTownHallPvp(save) {
  if (!Array.isArray(save.buildings)) return 0;
  let best = 0;
  for (let i = 0; i < save.buildings.length; i++) {
    const b = save.buildings[i];
    if (!b || b.type !== 'citadel') continue;
    const level = Math.floor(Number(b.level) || 0);
    if (level > best) best = level;
  }
  return best;
}

function indexTownHallEconomy(save) {
  if (!Array.isArray(save.buildings)) return 1;
  for (let i = 0; i < save.buildings.length; i++) {
    const b = save.buildings[i];
    if (!b || b.type !== 'citadel') continue;
    const level = Number(b.level) || 1;
    if (b.upTo) return Math.min(level || 1, Number(b.upTo) || 1) || 1;
    return level || 1;
  }
  return 1;
}

/* ------------------------------------------------------------------ */
/* Недельный счётчик кубков и «Снежки» (серверные additive-метаданные)  */
/* ------------------------------------------------------------------ */

/* Неделя — ISO-неделя по Москве (serverWeekKey, понедельник — первый
   день). Счётчик живёт в облачной записи record.ratingWeek и считает
   чистое изменение кубков за текущую неделю; при смене недели
   сбрасывается только он, общие кубки/лига/прогресс не трогаются.
   Старые записи без ratingWeek дают 0. */
function normalizeRatingWeek(raw) {
  const src = isPlainObject(raw) ? raw : {};
  const week = typeof src.week === 'string' && /^\d{4}-W\d{2}$/.test(src.week)
    ? src.week : '';
  const gainedRaw = Number(src.gained);
  const gained = Number.isFinite(gainedRaw)
    ? Math.max(-1e7, Math.min(1e7, Math.trunc(gainedRaw))) : 0;
  const baseRaw = Number(src.base);
  const base = Number.isFinite(baseRaw)
    ? Math.max(0, Math.min(1e7, Math.trunc(baseRaw))) : 0;
  const atRaw = Number(src.at);
  const at = Number.isFinite(atRaw) ? Math.max(0, Math.floor(atRaw)) : 0;
  return { week: week, gained: gained, base: base, at: at };
}

function trophyIntFor(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(1e7, Math.floor(n));
}

/* Обновляет недельный счётчик при серверной записи сейва. */
function applyTrophyUpdate(record, prevTrophies, nextTrophies, nowMs) {
  if (!isPlainObject(record)) return;
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const week = timeModule.serverWeekKey(now);
  const prevT = trophyIntFor(prevTrophies);
  const nextT = trophyIntFor(nextTrophies);
  const st = normalizeRatingWeek(record.ratingWeek);
  const weekChanged = st.week !== week;
  const prevGain = weekChanged ? 0 : st.gained;
  const base = weekChanged ? prevT : st.base;
  const delta = nextT - prevT;
  record.ratingWeek = {
    week: week,
    gained: Math.max(-1e7, Math.min(1e7, prevGain + delta)),
    base: base,
    at: Math.floor(now)
  };
}

const SNOWBALL_KINDS = ['snow', 'star', 'frost'];
const SNOWBALL_LIMITS = Object.freeze({
  sendPerDay: 3,
  inboxPerDay: 10,
  inboxTotal: 20,
  ttlMs: 48 * 3600 * 1000,
  openedKeepMs: 24 * 3600 * 1000,
  recentOpponentMs: 7 * 24 * 3600 * 1000
});
const SNOWBALL_ID_RE = /^s\d{1,10}$/;
const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function cleanSnowballName(raw) {
  let s = typeof raw === 'string' ? raw : '';
  s = s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 32);
  return s || 'Игрок';
}

/* record.snowball = {
 *   sentDay: 'YYYY-MM-DD', sent: 0..3, to: ['<16hex>', ...],  — лимиты отправки
 *   openedDay: 'YYYY-MM-DD', seq: n,                           — открытия/id
 *   inbox: [{ i:'s1', f:'Имя', k:'snow', t:ms, o:false }]      — до 10/день
 * }
 * Нормализация чистит старые/битые записи, режет TTL и лимиты, чтобы
 * облачная запись не раздувалась. */
function normalizeSnowballState(raw, nowMs) {
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const today = timeModule.serverDayKey(now);
  const src = isPlainObject(raw) ? raw : {};
  const sameSentDay = typeof src.sentDay === 'string' && src.sentDay === today;
  let sent = sameSentDay ? Math.max(0, Math.min(SNOWBALL_LIMITS.sendPerDay,
    Math.floor(Number(src.sent) || 0))) : 0;
  const to = [];
  if (sameSentDay && Array.isArray(src.to)) {
    for (const h of src.to.slice(0, 50)) {
      if (typeof h !== 'string' || !/^[a-f0-9]{16}$/.test(h)) continue;
      if (to.indexOf(h) >= 0) continue;
      if (to.length >= SNOWBALL_LIMITS.sendPerDay) break;
      to.push(h);
    }
  }
  const openedDay = typeof src.openedDay === 'string' && DAY_KEY_RE.test(src.openedDay)
    ? src.openedDay : '';
  let seq = Math.max(0, Math.min(1e9, Math.floor(Number(src.seq) || 0)));
  const inbox = [];
  if (Array.isArray(src.inbox)) {
    const cutoff = now - SNOWBALL_LIMITS.ttlMs;
    const openedCutoff = now - SNOWBALL_LIMITS.openedKeepMs;
    const perDay = new Map();
    for (const it of src.inbox.slice(-100)) {
      if (!isPlainObject(it)) continue;
      const t = Number(it.t);
      if (!Number.isFinite(t) || t <= 0 || t > now + 5 * 60 * 1000) continue;
      if (t < cutoff) continue;
      const opened = it.o === true;
      if (opened && t < openedCutoff) continue;
      const id = typeof it.i === 'string' && SNOWBALL_ID_RE.test(it.i) ? it.i : '';
      if (!id) continue;
      const kind = SNOWBALL_KINDS.indexOf(it.k) >= 0 ? it.k : 'snow';
      const day = timeModule.serverDayKey(t);
      const count = perDay.get(day) || 0;
      if (count >= SNOWBALL_LIMITS.inboxPerDay) continue;
      perDay.set(day, count + 1);
      const num = Number(id.slice(1)) || 0;
      if (num > seq) seq = num;
      inbox.push({ i: id, f: cleanSnowballName(it.f), k: kind, t: Math.floor(t), o: opened });
    }
    inbox.sort(function (a, b) { return a.t - b.t; });
    while (inbox.length > SNOWBALL_LIMITS.inboxTotal) inbox.shift();
  }
  return { sentDay: today, sent: sent, to: to, openedDay: openedDay, seq: seq, inbox: inbox };
}

/* Фильтр по Цитадели: '' / 'all' / '0' — без фильтра; '5' — ровно 5;
   '1-3' / '1..3' / '1:3' — диапазон 1..100. */
function parseThFilter(raw) {
  if (raw == null) return { ok: true, active: false, min: 0, max: 0, label: '' };
  if (isPlainObject(raw)) {
    const a = Number(raw.min);
    const b = Number(raw.max != null ? raw.max : raw.min);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < 1 ||
        a > 100 || b > 100 || a > b) {
      return { ok: false, error: 'bad_th' };
    }
    const active = raw.active !== false;
    if (!active) return { ok: true, active: false, min: 0, max: 0, label: '' };
    return {
      ok: true, active: true, min: a, max: b,
      label: a === b ? String(a) : a + '-' + b
    };
  }
  const text = String(raw).trim().toLowerCase();
  if (!text || text === 'all' || text === '*' || text === '0') {
    return { ok: true, active: false, min: 0, max: 0, label: '' };
  }
  const m = /^(\d{1,3})(?:\s*(?:-|\.\.|:)\s*(\d{1,3}))?$/.exec(text);
  if (!m) return { ok: false, error: 'bad_th' };
  const a = Number(m[1]);
  const b = m[2] != null ? Number(m[2]) : a;
  if (!Number.isInteger(a) || !Number.isInteger(b) ||
      a < 1 || b < 1 || a > 100 || b > 100 || a > b) {
    return { ok: false, error: 'bad_th' };
  }
  return {
    ok: true, active: true, min: a, max: b,
    label: m[2] != null ? a + '-' + b : String(a)
  };
}

function parseLeaderboardScope(raw) {
  const s = String(raw == null ? '' : raw).trim().toLowerCase();
  if (!s || s === 'all' || s === 'alltime' || s === 'total') return 'all';
  if (s === 'week' || s === 'weekly') return 'week';
  return null;
}

function buildIndexEntry(record, file, sig) {
  if (!isPlainObject(record)) return null;
  if (!Number.isInteger(record.rev) || !isPlainObject(record.save)) return null;
  if (!record.player) return null;
  const save = record.save;
  const trophyRaw = save.trophies == null ? 0 : Number(save.trophies);
  const trophiesValid = Number.isFinite(trophyRaw) && trophyRaw >= 0 && trophyRaw <= 1e7;
  const trophies = trophiesValid ? Math.floor(trophyRaw) : 0;
  const trophiesPvp = Number.isFinite(trophyRaw)
    ? Math.max(0, Math.min(1e7, Math.floor(trophyRaw))) : 0;
  const xpRaw = save.xp == null ? 0 : Number(save.xp);
  const xp = Number.isFinite(xpRaw) && xpRaw >= 0 && xpRaw <= MAX_XP_VALUE
    ? Math.floor(xpRaw) : 0;
  const nameTrim = typeof save.name === 'string' && save.name.trim()
    ? save.name.trim().slice(0, 32) : '';
  const nk = typeof save.name === 'string' ? nameKey(save.name) : '';
  const shieldRaw = Number(save.shieldUntil);
  const quietRaw = Number(save.quietUntil);
  const rw = normalizeRatingWeek(record.ratingWeek);
  return {
    player: String(record.player),
    file: file || '',
    mtimeMs: sig && Number(sig.mtimeMs) || 0,
    ctimeMs: sig && Number(sig.ctimeMs) || 0,
    size: sig && Number(sig.size) || 0,
    nameKey: nk,
    nameTrim: nameTrim,
    suspicious: plausibility.isFlaggedRecord(record),
    trophiesValid: trophiesValid,
    trophies: trophies,
    trophiesPvp: trophiesPvp,
    xp: xp,
    thPvp: indexTownHallPvp(save),
    thEco: indexTownHallEconomy(save),
    cosmetics: cosmeticsModule.publicProjection(save, record),
    shieldUntil: Number.isFinite(shieldRaw) ? shieldRaw : NaN,
    quietUntil: Number.isFinite(quietRaw) ? quietRaw : NaN,
    ratingWeek: rw.week,
    ratingGain: rw.gained
  };
}

/* ------------------------------------------------------------------ */
/* Хранилище                                                           */
/* ------------------------------------------------------------------ */

class CloudStore {
  constructor(options) {
    const opts = options || {};
    this.dir = opts.dir;
    if (!this.dir) throw new Error('CloudStore: не задан dir');
    this.maxBytes = Number(opts.maxBytes) > 0 ? Math.floor(Number(opts.maxBytes)) : DEFAULT_MAX_BYTES;
    this.pending = opts.pending && typeof opts.pending.list === 'function'
      ? opts.pending
      : { list: function () { return []; } };

    /* Индекс строится лениво при первом обращении к лидерборду/именам/PvP
       или при первой записи. В памяти хранятся только лёгкие поля записи,
       а не полные сейвы: так рост числа игроков не раздувает RAM. */
    this._reconcileMs = opts.reconcileMs != null && Number.isFinite(Number(opts.reconcileMs)) &&
      Number(opts.reconcileMs) >= 0
      ? Math.floor(Number(opts.reconcileMs)) : RECONCILE_INTERVAL_DEFAULT_MS;
    this._leaderboardTtlMs = opts.leaderboardTtlMs != null &&
      Number.isFinite(Number(opts.leaderboardTtlMs)) && Number(opts.leaderboardTtlMs) > 0
      ? Math.floor(Number(opts.leaderboardTtlMs)) : LEADERBOARD_TTL_DEFAULT_MS;
    this._entries = new Map();
    this._nameIndex = new Map();
    this._indexBuilt = false;
    this._lastReconcileAt = 0;
    this._dirMtimeMs = null;
    this._leaderboardCache = { public: null, economy: null };
    this._pvpPoolCache = null;
    /* Точка подмены времени (единая с серверными ключами МСК). */
    const nowFn = typeof opts.now === 'function' ? opts.now : null;
    this._now = function () {
      if (nowFn) {
        const n = Number(nowFn());
        if (Number.isFinite(n)) return n;
      }
      return Date.now();
    };
    this._scanCount = 0;
    this._parseCount = 0;
    this._suspendInvalidate = false;

    fs.mkdirSync(this.dir, { recursive: true });
    this.tokensFile = path.join(this.dir, 'tokens.json');
    this.tokens = readJson(this.tokensFile, { version: CLOUD_VERSION, players: {} });
    if (!isPlainObject(this.tokens) || !isPlainObject(this.tokens.players)) {
      this.tokens = { version: CLOUD_VERSION, players: {} };
    }
  }

  /* ---------- внутреннее обслуживание индексов ---------- */

  _statSig(file) {
    try {
      const st = fs.statSync(file);
      return {
        mtimeMs: st.mtimeMs,
        ctimeMs: st.ctimeMs,
        size: st.size
      };
    } catch (err) {
      return null;
    }
  }

  _markDirMtime() {
    try {
      this._dirMtimeMs = fs.statSync(this.dir).mtimeMs;
    } catch (err) { /* каталог мог исчезнуть — следующая сверка разберётся */ }
  }

  _invalidateDerived() {
    if (this._suspendInvalidate) return;
    this._leaderboardCache = { public: null, economy: null };
    this._pvpPoolCache = null;
  }

  _nameRemove(player, key) {
    if (!key) return;
    const set = this._nameIndex.get(key);
    if (!set) return;
    set.delete(player);
    if (set.size === 0) this._nameIndex.delete(key);
  }

  _nameAdd(player, key) {
    if (!key) return;
    let set = this._nameIndex.get(key);
    if (!set) {
      set = new Set();
      this._nameIndex.set(key, set);
    }
    set.add(player);
  }

  _indexSetEntry(entry) {
    if (!entry || !entry.player) return;
    const old = this._entries.get(entry.player);
    if (old) this._nameRemove(old.player, old.nameKey);
    this._entries.set(entry.player, entry);
    this._nameAdd(entry.player, entry.nameKey);
    this._invalidateDerived();
  }

  _indexRemovePlayer(player) {
    const old = this._entries.get(String(player));
    if (!old) return;
    this._nameRemove(old.player, old.nameKey);
    this._entries.delete(old.player);
    this._invalidateDerived();
  }

  _refreshEntryFromFile(player, file, record, sig) {
    const entry = buildIndexEntry(record, file, sig);
    if (!entry) {
      this._indexRemovePlayer(player);
      return;
    }
    this._indexSetEntry(entry);
  }

  _rebuildIndex() {
    this._entries = new Map();
    this._nameIndex = new Map();
    this._indexBuilt = true;
    this._invalidateDerived();
    this._reconcileIndexFiles();
  }

  _reconcileIndexFiles() {
    let files;
    try {
      files = fs.readdirSync(this.dir);
    } catch (err) {
      files = [];
    }
    this._scanCount += 1;
    const jsonFiles = files.filter((name) => /\.json$/.test(name) && name !== 'tokens.json');
    const byFile = new Map();
    for (const entry of this._entries.values()) {
      if (entry.file) byFile.set(entry.file, entry.player);
    }
    const seenFiles = new Set();
    let changed = false;
    this._suspendInvalidate = true;
    try {
      for (const name of jsonFiles) {
        seenFiles.add(name);
        const full = path.join(this.dir, name);
        const sig = this._statSig(full);
        if (!sig) {
          const oldPlayer = byFile.get(name);
          if (oldPlayer && this._entries.delete(oldPlayer)) changed = true;
          continue;
        }
        const oldPlayer = byFile.get(name);
        const oldEntry = oldPlayer ? this._entries.get(oldPlayer) : null;
        if (oldEntry && oldEntry.mtimeMs === sig.mtimeMs &&
            oldEntry.ctimeMs === sig.ctimeMs && oldEntry.size === sig.size) {
          continue;
        }
        let record = null;
        try {
          record = readJson(full, null);
        } catch (err) {
          record = null;
        }
        this._parseCount += 1;
        if (!isPlainObject(record)) {
          if (oldPlayer && this._entries.delete(oldPlayer)) changed = true;
          continue;
        }
        migrateLegacyRecord(record);
        const entry = buildIndexEntry(record, name, sig);
        if (!entry) {
          if (oldPlayer && this._entries.delete(oldPlayer)) changed = true;
          continue;
        }
        if (oldPlayer && oldPlayer !== entry.player) {
          const old = this._entries.get(oldPlayer);
          if (old) this._nameRemove(old.player, old.nameKey);
          this._entries.delete(oldPlayer);
          changed = true;
        }
        const prev = this._entries.get(entry.player);
        if (prev) this._nameRemove(prev.player, prev.nameKey);
        this._entries.set(entry.player, entry);
        this._nameAdd(entry.player, entry.nameKey);
        changed = true;
      }
      /* Удалённые/переименованные файлы убираем из индекса. */
      for (const [player, entry] of Array.from(this._entries.entries())) {
        if (!entry.file || !seenFiles.has(entry.file)) {
          this._nameRemove(entry.player, entry.nameKey);
          this._entries.delete(player);
          changed = true;
        }
      }
    } finally {
      this._suspendInvalidate = false;
    }
    this._lastReconcileAt = Date.now();
    this._markDirMtime();
    if (changed) this._invalidateDerived();
  }

  _maybeReconcile() {
    if (!this._indexBuilt) {
      this._rebuildIndex();
      return;
    }
    const now = Date.now();
    if (this._reconcileMs > 0 && now - this._lastReconcileAt < this._reconcileMs) {
      /* Дешёвая проверка: внешнее добавление/атомарная замена меняет mtime
         каталога — сверяемся сразу, не дожидаясь периода. */
      let dirMtime = null;
      try { dirMtime = fs.statSync(this.dir).mtimeMs; } catch (err) { dirMtime = null; }
      if (dirMtime == null || this._dirMtimeMs == null || dirMtime === this._dirMtimeMs) return;
    }
    this._reconcileIndexFiles();
  }

  _playerFile(player) {
    return path.join(this.dir, sha256(player) + '.json');
  }

  _read(player) {
    const file = this._playerFile(player);
    const record = readJson(file, null);
    if (!isPlainObject(record)) {
      this._indexRemovePlayer(player);
      return null;
    }
    if (!Number.isInteger(record.rev) || !isPlainObject(record.save)) {
      this._indexRemovePlayer(player);
      return null;
    }
    if (!isPlainObject(record.delivered)) record.delivered = {};
    if (!isPlainObject(record.revoked)) record.revoked = {};
    record.player = String(player);
    migrateLegacyRecord(record);
    /* Additive-метаданные читаем нормализованными: битые/старые значения
       не ломают индексы и не раздувают запись (TTL снежков чистится). */
    if (record.ratingWeek != null) record.ratingWeek = normalizeRatingWeek(record.ratingWeek);
    if (record.snowball != null) {
      record.snowball = normalizeSnowballState(record.snowball, this._now());
    }
    if (record.returnMeta != null) record.returnMeta = cleanReturnMeta(record.returnMeta);
    const sig = this._statSig(file);
    const fileName = path.basename(file);
    const existing = this._entries.get(String(player));
    if (!existing || existing.file !== fileName ||
        existing.mtimeMs !== (sig && Number(sig.mtimeMs) || 0) ||
        existing.ctimeMs !== (sig && Number(sig.ctimeMs) || 0) ||
        existing.size !== (sig && Number(sig.size) || 0)) {
      this._refreshEntryFromFile(String(player), fileName, record, sig);
    }
    return record;
  }

  _write(player, record) {
    record.version = CLOUD_VERSION;
    record.player = String(player);
    const file = this._playerFile(player);
    writeJsonAtomic(file, record);
    const sig = this._statSig(file);
    this._refreshEntryFromFile(String(player), path.basename(file), record, sig);
    this._markDirMtime();
  }

  /* Регистрация веб-игрока. Повтор с тем же токеном — успех,
     другой токен для занятого player — отказ. */
  register(player, token) {
    if (!WEB_PLAYER_RE.test(String(player))) return { ok: false, error: 'bad_player' };
    if (!TOKEN_RE.test(String(token))) return { ok: false, error: 'bad_token' };

    const key = String(player);
    const hash = sha256(token);
    const existing = this.tokens.players[key];
    if (existing) {
      if (!safeEqual(existing.token_hash || '', hash)) return { ok: false, error: 'token_mismatch' };
      return { ok: true };
    }

    this.tokens.players[key] = {
      token_hash: hash,
      created_at: new Date().toISOString()
    };
    writeJsonAtomic(this.tokensFile, this.tokens);
    this._markDirMtime();

    const record = this._read(key);
    return { ok: true, rev: record ? record.rev : 0 };
  }

  authWeb(player, token) {
    if (!WEB_PLAYER_RE.test(String(player))) return { ok: false, error: 'bad_player' };
    if (!TOKEN_RE.test(String(token))) return { ok: false, error: 'bad_token' };
    const existing = this.tokens.players[String(player)];
    if (!existing) return { ok: false, error: 'not_registered' };
    if (!safeEqual(existing.token_hash || '', sha256(token))) {
      return { ok: false, error: 'token_mismatch' };
    }
    return { ok: true };
  }

  /* Ротация токена восстановления: старый токен сразу становится
     недействительным, сейв/ревизия/заказы не меняются. */
  rotate(player, token) {
    const auth = this.authWeb(player, token);
    if (!auth.ok) return auth;
    const key = String(player);
    const existing = this.tokens.players[key];
    if (!existing) return { ok: false, error: 'not_registered' };
    let nextToken = '';
    do {
      nextToken = crypto.randomBytes(32).toString('hex');
    } while (nextToken === String(token));
    existing.token_hash = sha256(nextToken);
    existing.rotated_at = new Date().toISOString();
    writeJsonAtomic(this.tokensFile, this.tokens);
    this._markDirMtime();
    return { ok: true, token: nextToken, player: key };
  }

  rotateToken(player, token) {
    return this.rotate(player, token);
  }

  authVk(params, appId, appSecret) {
    if (!appSecret) return { ok: false, error: 'not_configured' };
    const userId = params && params.vk_user_id;
    if (!userId || !/^\d+$/.test(String(userId))) return { ok: false, error: 'bad_player' };
    if (appId && String(params.vk_app_id || '') !== String(appId)) {
      return { ok: false, error: 'bad_app' };
    }
    const sign = params && params.sign;
    if (!sign) return { ok: false, error: 'missing_sign' };
    const expected = launchSignature(params, appSecret);
    if (!safeEqual(expected, sign)) return { ok: false, error: 'bad_sign' };
    return { ok: true, player: 'vk:' + String(userId) };
  }

  authTelegram(initData, botToken, opts) {
    if (!botToken) return { ok: false, error: 'not_configured' };
    const result = telegram.validateInitData(initData, botToken, opts);
    if (!result || !result.ok) {
      return { ok: false, error: (result && result.error) || 'bad_init_data' };
    }
    return { ok: true, player: result.player, user: result.user };
  }

  /* Удаление данных игрока по его требованию (правила ВК 1.1.10). */
  deleteAll(player) {
    const key = String(player);
    try {
      fs.unlinkSync(this._playerFile(key));
    } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err;
    }
    this._indexRemovePlayer(key);
    if (this.tokens.players[key]) {
      delete this.tokens.players[key];
      writeJsonAtomic(this.tokensFile, this.tokens);
    }
    this._markDirMtime();
    return { ok: true };
  }

  _inject(record, save) {
    const orders = this.pending.list(record.player, save) || [];
    let credited = 0;
    const ids = [];
    const creditedOrders = [];
    if (!isPlainObject(save.gemOrders)) save.gemOrders = {};
    if (!isPlainObject(save.resources)) save.resources = {};
    if (!isPlainObject(record.revoked)) record.revoked = {};

    for (const order of orders) {
      if (!order || typeof order !== 'object') continue;
      if (order.status != null && order.status !== 'chargeable') continue;
      const id = order.order_id == null ? '' : String(order.order_id);
      if (!id) continue;
      /* Серверный журнал важнее клиентского сейва: даже если игрок
         прислал старый сейв без gemOrders, второй раз не начисляем. */
      if (record.delivered[id] != null) continue;
      /* Возвращённый заказ не начисляем, даже если он снова попал в
         pending (например, из-за рассинхрона статусов у провайдера). */
      if (record.revoked[id] != null) continue;
      if (save.gemOrders[id] != null) {
        record.delivered[id] = String(save.gemOrders[id]);
        continue;
      }

      const gems = Math.max(0, Math.floor(Number(order.gems) || 0));
      save.gemOrders[id] = Date.now();
      record.delivered[id] = String(save.gemOrders[id]);
      if (gems > 0) {
        save.resources.gems = Math.max(0, Math.floor(Number(save.resources.gems) || 0)) + gems;
        credited += gems;
        creditedOrders.push({ order_id: id, gems: gems });
      }
      ids.push(id);
    }

    return { credited, ids, orders: creditedOrders };
  }

  get(player) {
    const record = this._read(player);
    if (!record) return { ok: true, rev: 0, updated_at: null, save: null, credited: 0 };

    const injected = this._inject(record, record.save);
    if (injected.ids.length) {
      record.rev += 1;
      record.updated_at = new Date().toISOString();
      this._write(player, record);
    }

    return {
      ok: true,
      rev: record.rev,
      updated_at: record.updated_at,
      save: record.save,
      credited: injected.credited,
      returnMeta: cleanReturnMeta(retentionModule.effectiveReturnMeta(record, this._now()))
    };
  }

  /* Атомарно меняет баланс алмазов в облачном сейве игрока.
     delta < 0 — списание; баланс никогда не уходит в минус.
     Читает и пишет запись синхронно (в одном процессе гонок нет).
     Возвращает фактически применённую дельту:
       { ok:true, applied:-80, gems:100, rev:5 }
     Если сейва ещё нет — applied:0 и error:'not_found' (списывать нечего). */
  adjustGems(player, delta) {
    const record = this._read(player);
    if (!record) return { ok: false, error: 'not_found', applied: 0, gems: 0 };

    const amount = Math.trunc(Number(delta));
    const save = record.save;
    if (!isPlainObject(save.resources)) save.resources = {};
    const before = Math.max(0, Math.floor(Number(save.resources.gems) || 0));
    if (!Number.isFinite(amount) || amount === 0) {
      return { ok: true, applied: 0, gems: before, rev: record.rev };
    }

    const after = Math.max(0, before + amount);
    const applied = after - before;
    if (applied !== 0) {
      save.resources.gems = after;
      record.rev += 1;
      record.updated_at = new Date().toISOString();
      this._write(player, record);
    }
    return { ok: true, applied, gems: after, rev: record.rev };
  }

  /* Отзыв алмазов по возврату покупки.
     Идемпотентно: orderId запоминается в серверной записи (record.revoked,
     а не в клиентском сейве), поэтому повторный refund ничего не спишет.
     Если заказ ещё не был вплавлен в сейв (delivered), вычитать нечего —
     просто помечаем заказ отозванным, чтобы _inject его больше не начислил.
     Чужие сейвы не затрагиваются: playerKey передаётся вызывающим кодом. */
  revokeGems(player, gems, options) {
    const opts = options || {};
    const orderId = opts.orderId == null ? '' : String(opts.orderId);
    const record = this._read(player);
    if (!record) return { ok: false, error: 'not_found', applied: 0, gems: 0 };

    if (!isPlainObject(record.revoked)) record.revoked = {};
    if (orderId && record.revoked[orderId] != null) {
      const save = record.save;
      const current = isPlainObject(save.resources)
        ? Math.max(0, Math.floor(Number(save.resources.gems) || 0))
        : 0;
      return { ok: true, duplicate: true, applied: 0, gems: current, rev: record.rev };
    }

    const amount = Math.max(0, Math.floor(Number(gems) || 0));
    const delivered = orderId ? record.delivered[orderId] != null : true;
    const save = record.save;
    if (!isPlainObject(save.resources)) save.resources = {};
    const before = Math.max(0, Math.floor(Number(save.resources.gems) || 0));
    const applied = (amount > 0 && delivered) ? -Math.min(amount, before) : 0;
    if (applied !== 0) save.resources.gems = before + applied;

    if (orderId) {
      record.revoked[orderId] = {
        gems: amount,
        applied: applied,
        delivered: delivered,
        at: new Date().toISOString()
      };
    }

    /* Ревизию поднимаем и при нулевом списании: изменился журнал отзывов
       (или это первая фиксация возврата), клиент должен увидеть новый rev. */
    record.rev += 1;
    record.updated_at = new Date().toISOString();
    this._write(player, record);

    return { ok: true, applied, gems: before + applied, rev: record.rev, delivered };
  }

  /* Чтение без побочных эффектов: не вплавляет заказы и не пишет ревизию.
     Нужно ПвП-подбору, которому достаточно публичной части базы. */
  peek(player) {
    const record = this._read(player);
    if (!record) return null;
    return {
      rev: record.rev,
      updated_at: record.updated_at,
      save: record.save
    };
  }

  /* Лёгкие метаданные записи без побочных эффектов и без записи на диск:
     нужны модулям экономики/ПвП, которым не нужен полный сейв и которые
     не должны видеть save/token. Возвращает null, если записи нет. */
  peekMeta(player) {
    const record = this._read(String(player));
    if (!record) return null;
    return {
      rev: record.rev,
      updated_at: record.updated_at || null,
      economy: record.economy != null ? record.economy : null,
      pvp: record.pvp != null ? record.pvp : null,
      suspicious: plausibility.isFlaggedRecord(record),
      ratingWeek: record.ratingWeek != null ? normalizeRatingWeek(record.ratingWeek) : null,
      snowball: record.snowball != null
        ? normalizeSnowballState(record.snowball, this._now())
        : null,
      returnMeta: cleanReturnMeta(retentionModule.effectiveReturnMeta(record, this._now()))
    };
  }

  isFlagged(player) {
    const record = this._read(String(player));
    return !!record && plausibility.isFlaggedRecord(record);
  }

  /* Атомарная правка только серверных метаданных записи (снежки/инбокс,
     недельный счётчик): НЕ меняет save и НЕ поднимает rev, поэтому клиент
     не получает ложный конфликт синхронизации. */
  mutateMeta(player, mutate) {
    const key = String(player || '');
    if (!key) return { ok: false, error: 'bad_player' };
    const record = this._read(key);
    if (!record) return { ok: false, error: 'not_found' };
    if (typeof mutate !== 'function') return { ok: false, error: 'bad_mutator' };
    const result = mutate(record, record.save);
    if (!result || result.ok !== true) {
      return result && typeof result === 'object'
        ? result
        : { ok: false, error: 'meta_failed' };
    }
    /* Не меняем rev/updated_at: это не новая ревизия сейва. */
    this._write(key, record);
    return Object.assign({ ok: true, rev: record.rev }, result);
  }

  /* Все сохранённые игроки (web и vk). Каталог — источник списка, а поле
     player в записи — ключ игрока. Битые/временные файлы пропускаем. */
  saves() {
    let files;
    try {
      files = fs.readdirSync(this.dir);
    } catch (err) {
      return [];
    }
    const out = [];
    for (const name of files) {
      if (!/\.json$/.test(name) || name === 'tokens.json') continue;
      const record = readJson(path.join(this.dir, name), null);
      if (!isPlainObject(record)) continue;
      if (!Number.isInteger(record.rev) || !isPlainObject(record.save)) continue;
      if (!record.player) continue;
      migrateLegacyRecord(record);
      out.push(record);
    }
    return out;
  }

  /* Атомарное изменение чужого сейва без гонки ревизий (ПвП-результат).
     mutate(save, record) возвращает {ok:true, ...} — тогда ревизия растёт
     и файл перезаписывается; любой другой результат отменяет запись.
     Между чтением и записью нет await: в одном процессе это атомарно. */
  update(player, mutate) {
    const record = this._read(player);
    if (!record) return { ok: false, error: 'not_found' };
    if (typeof mutate !== 'function') return { ok: false, error: 'bad_mutator' };

    const beforeTrophies = isPlainObject(record.save) ? record.save.trophies : 0;
    const result = mutate(record.save, record);
    if (!result || result.ok !== true) {
      return result && typeof result === 'object' ? result : { ok: false, error: 'update_failed' };
    }

    applyTrophyUpdate(record, beforeTrophies,
      isPlainObject(record.save) ? record.save.trophies : 0, this._now());
    record.rev += 1;
    record.updated_at = new Date(Date.now()).toISOString();
    this._write(player, record);
    return { ok: true, rev: record.rev, result: result };
  }

  /* Имя занято другим игроком? Сравнение без регистра/лишних пробелов.
     Использует индекс nameKey → игроки, без чтения сейвов с диска. */
  nameTakenByOther(player, name) {
    const key = nameKey(name);
    if (!key) return false;
    this._maybeReconcile();
    const owners = this._nameIndex.get(key);
    if (!owners || owners.size === 0) return false;
    const self = String(player);
    for (const owner of Array.from(owners)) {
      if (owner === self) continue;
      /* Если файл владельца имени изменился извне (in-place write не меняет
         mtime каталога), сверяем ровно его — O(1) вместо полного скана. */
      const entry = this._entries.get(owner);
      if (entry && entry.file) {
        const full = path.join(this.dir, entry.file);
        const sig = this._statSig(full);
        if (!sig) {
          this._indexRemovePlayer(owner);
          continue;
        }
        if (sig.mtimeMs !== entry.mtimeMs || sig.ctimeMs !== entry.ctimeMs ||
            sig.size !== entry.size) {
          let record = null;
          try { record = readJson(full, null); } catch (e) { record = null; }
          if (isPlainObject(record)) migrateLegacyRecord(record);
          const fresh = buildIndexEntry(record, entry.file, sig);
          if (fresh) this._indexSetEntry(fresh);
          else this._indexRemovePlayer(owner);
          if (!fresh || fresh.nameKey !== key) continue;
        }
      }
      return true;
    }
    return false;
  }

  /* Найти игрока по точному имени (для приглашений в клан).
     При легаси-дублях имени возвращаем '', чтобы не пригласить не того. */
  findPlayerByName(name) {
    const key = nameKey(name);
    if (!key) return '';
    this._maybeReconcile();
    const owners = this._nameIndex.get(key);
    if (!owners || owners.size === 0) return '';
    let found = '';
    for (const owner of owners) {
      if (!this._entries.has(owner)) continue;
      if (found) return '';
      found = owner;
    }
    return found;
  }

  /* ---------- публичные индексные представления ---------- */

  /* Рейтинг из индекса с коротким TTL и инвалидацией при записи.
     variant: 'public' (как payments.js /leaderboard, без level)
              'economy' (как economy.js /economy/leaderboard, с level).
     options (обратно совместимо): { scope: 'all'|'week', th: '5'|'1-3'|'1..3' }.
     Кэш хранит полные отсортированные лёгкие строки (без сейвов), а
     фильтры/ранги считаются по индексу в памяти — без скана диска. */
  getLeaderboard(variant, limit, options) {
    const kind = variant === 'economy' ? 'economy' : 'public';
    const opts = options || {};
    const scope = opts.scope === 'week' ? 'week' : 'all';
    const thRaw = opts.th != null ? opts.th : opts.thFilter;
    const th = parseThFilter(thRaw != null ? thRaw : '');
    const boardInfo = this._getBoard(kind, scope);
    const rows = th.ok && th.active
      ? this._filteredBoard(boardInfo.board, th).rows
      : boardInfo.board.rows;
    const fallbackLimit = kind === 'economy' ? 100 : 50;
    const max = Number.isFinite(Number(limit))
      ? Math.max(1, Math.min(100, Math.floor(Number(limit))))
      : fallbackLimit;
    const players = [];
    const end = Math.min(rows.length, max);
    for (let i = 0; i < end; i++) {
      players.push(this._publicLeaderboardRow(rows[i], kind, scope, i + 1));
    }
    return {
      updatedAt: boardInfo.cache.updatedAt,
      weekKey: boardInfo.weekKey,
      scope: scope,
      th: th.ok && th.active ? th.label : null,
      players: players
    };
  }

  /* «Моё место» по индексу/кэшу: без полного скана и без внутренних
     player-id в ответе. Возвращает публичную запись, соседей и ранг
     внутри выбранных scope/фильтра Цитадели. */
  getPlayerRank(player, options) {
    const opts = options || {};
    const kind = opts.variant === 'economy' ? 'economy' : 'public';
    const scope = opts.scope === 'week' ? 'week' : 'all';
    const thRaw = opts.th != null ? opts.th : opts.thFilter;
    const th = parseThFilter(thRaw != null ? thRaw : '');
    if (!th.ok) return { ok: false, error: 'bad_th' };
    const boardInfo = this._getBoard(kind, scope);
    const view = th.active
      ? this._filteredBoard(boardInfo.board, th)
      : { rows: boardInfo.board.rows, byPlayer: boardInfo.board.byPlayer };
    const total = view.rows.length;
    const idx = view.byPlayer.has(String(player)) ? view.byPlayer.get(String(player)) : -1;
    const weekKey = boardInfo.weekKey;
    if (idx < 0) {
      return {
        ok: true, rank: null, totalPlayers: total, entry: null, neighbors: [],
        weekKey: weekKey, scope: scope, th: th.active ? th.label : null,
        updatedAt: boardInfo.cache.updatedAt
      };
    }
    const entry = this._publicLeaderboardRow(view.rows[idx], kind, scope, idx + 1);
    const neighbors = [];
    if (idx > 0) {
      neighbors.push(this._publicLeaderboardRow(view.rows[idx - 1], kind, scope, idx));
    }
    if (idx + 1 < total) {
      neighbors.push(this._publicLeaderboardRow(view.rows[idx + 1], kind, scope, idx + 2));
    }
    return {
      ok: true, rank: idx + 1, totalPlayers: total, entry: entry, neighbors: neighbors,
      weekKey: weekKey, scope: scope, th: th.active ? th.label : null,
      updatedAt: boardInfo.cache.updatedAt
    };
  }

  _getBoard(kind, scope, nowOverride) {
    this._maybeReconcile();
    const now = nowOverride != null ? Number(nowOverride) : this._now();
    const weekKey = timeModule.serverWeekKey(now);
    let cache = this._leaderboardCache[kind];
    if (!cache || cache.weekKey !== weekKey || now - cache.builtAt >= this._leaderboardTtlMs ||
        now < cache.builtAt) {
      cache = this._buildLeaderboardCache(kind, now, weekKey);
      this._leaderboardCache[kind] = cache;
    }
    return {
      cache: cache,
      board: scope === 'week' ? cache.week : cache.all,
      weekKey: cache.weekKey
    };
  }

  _filteredBoard(board, th) {
    const key = th.min + '-' + th.max;
    let view = board.filtered.get(key);
    if (view) return view;
    const rows = board.rows.filter(function (row) {
      return row._th >= th.min && row._th <= th.max;
    });
    const byPlayer = new Map();
    for (let i = 0; i < rows.length; i++) byPlayer.set(rows[i]._player, i);
    view = { rows: rows, byPlayer: byPlayer };
    if (board.filtered.size > 100) board.filtered.clear();
    board.filtered.set(key, view);
    return view;
  }

  _publicLeaderboardRow(row, kind, scope, rank) {
    const out = {
      rank: rank,
      name: row.name,
      th: row.th,
      trophies: row.trophies,
      xp: row.xp
    };
    if (kind === 'economy') out.level = row.level;
    out.league = row.league;
    out.cosmetics = row.cosmetics || {};
    if (scope === 'week') out.weekGain = row.weekGain;
    return out;
  }

  _buildLeaderboardCache(kind, now, weekKey) {
    const allRows = [];
    const weekRows = [];
    const curWeek = weekKey || timeModule.serverWeekKey(now);
    for (const entry of this._entries.values()) {
      if (!entry.trophiesValid) continue;
      if (entry.suspicious) continue;
      let th;
      let baseName;
      if (kind === 'public') {
        if (!Number.isFinite(entry.thPvp) || entry.thPvp < 1) continue;
        th = Math.max(1, Math.min(100, Math.floor(entry.thPvp)));
        baseName = entry.nameTrim || 'Игрок';
      } else {
        th = Math.max(1, Math.min(100, Math.floor(entry.thEco) || 1));
        baseName = entry.nameTrim || 'Вождь';
      }
      const base = {
        _player: entry.player,
        _th: th,
        name: baseName,
        th: th,
        trophies: entry.trophies,
        xp: entry.xp,
        league: leagueNameFor(entry.trophies),
        cosmetics: entry.cosmetics || {}
      };
      if (kind === 'economy') base.level = playerLevelFor(entry.xp);
      const gain = entry.ratingWeek === curWeek ? Math.max(0, Math.floor(Number(entry.ratingGain) || 0)) : 0;
      allRows.push(base);
      weekRows.push(Object.assign({}, base, { weekGain: gain }));
    }
    allRows.sort(function (a, b) {
      if (b.trophies !== a.trophies) return b.trophies - a.trophies;
      if (b.xp !== a.xp) return b.xp - a.xp;
      return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0);
    });
    weekRows.sort(function (a, b) {
      if (b.weekGain !== a.weekGain) return b.weekGain - a.weekGain;
      if (b.trophies !== a.trophies) return b.trophies - a.trophies;
      if (b.xp !== a.xp) return b.xp - a.xp;
      return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0);
    });
    const makeBoard = function (rows) {
      const byPlayer = new Map();
      for (let i = 0; i < rows.length; i++) byPlayer.set(rows[i]._player, i);
      return { rows: rows, byPlayer: byPlayer, filtered: new Map() };
    };
    return {
      builtAt: now,
      updatedAt: new Date(now).toISOString(),
      weekKey: curWeek,
      all: makeBoard(allRows),
      week: makeBoard(weekRows)
    };
  }

  /* Лёгкий пул кандидатов для PvP-подбора: только поля, нужные
     pickOpponent(); полный сейв выбранного игрока читается один раз. */
  pvpCandidates() {
    this._maybeReconcile();
    if (!this._pvpPoolCache) {
      const arr = [];
      for (const entry of this._entries.values()) {
        if (entry.suspicious) continue;
        arr.push({
          __indexCandidate: true,
          player: entry.player,
          th: entry.thPvp,
          trophies: entry.trophiesPvp,
          shieldUntil: entry.shieldUntil,
          quietUntil: entry.quietUntil
        });
      }
      this._pvpPoolCache = arr;
    }
    return this._pvpPoolCache;
  }

  /* Сводка для /metrics: количество/размер сейвов без полного скана. */
  indexStats() {
    this._maybeReconcile();
    let saves = 0;
    let bytes = 0;
    for (const entry of this._entries.values()) {
      saves += 1;
      bytes += Number(entry.size) || 0;
    }
    return {
      saves: saves,
      bytes: bytes,
      indexBuilt: this._indexBuilt,
      reconciles: this._scanCount,
      parses: this._parseCount
    };
  }

  /* Принудительная сверка индекса с диском (для админ-скриптов/тестов). */
  refreshIndex() {
    this._reconcileIndexFiles();
  }

  put(player, rev, save) {
    migrateLegacySave(save);
    /* Базовая строгая проверка сейва (включая eventNy26/base) до любых
       серверных подстановок. */
    let problem = saveProblem(save, this.maxBytes);
    if (problem) return { ok: false, error: problem };

    const expected = Number(rev);
    if (!Number.isInteger(expected) || expected < 0) return { ok: false, error: 'bad_rev' };

    const record = this._read(player);
    if (!record && expected !== 0) {
      return { ok: false, error: 'conflict', rev: 0, updated_at: null };
    }
    if (record && record.rev !== expected) {
      return { ok: false, error: 'conflict', rev: record.rev, updated_at: record.updated_at };
    }

    const nowMs = this._now();
    const prevSave = record && isPlainObject(record.save) ? record.save : null;
    const prevUpdatedAt = record ? record.updated_at : null;
    const prevEvent = prevSave && isPlainObject(prevSave.eventNy26) ? prevSave.eventNy26 : null;
    let eventBaselineChanged = false;
    if (prevEvent && isPlainObject(save.eventNy26)) {
      try { eventBaselineChanged = eventsModule.baselineChanged(prevEvent, save.eventNy26); }
      catch (e) { eventBaselineChanged = false; }
    }

    /* Снимок старта участия в событии и защита серверного baseline:
       prepareSave фиксирует уже сохранённый baseline (prevEvent), а при его
       отсутствии в окне события создаёт снимок сам, с реальным временем. */
    try { eventsModule.prepareSave(save, nowMs, undefined, prevEvent); } catch (e) { /* ignore */ }
    problem = saveProblem(save, this.maxBytes);
    if (problem) return { ok: false, error: problem };

    /* Смена/установка имени: запрещённые слова и уникальность. Неизменное
       старое имя не перепроверяем, чтобы не блокировать синхронизацию
       легаси-сейвов с дублями. */
    const prevName = prevSave && typeof prevSave.name === 'string' ? prevSave.name : '';
    const incomingName = typeof save.name === 'string' ? save.name : '';
    if (incomingName && (!record || incomingName.trim() !== prevName.trim())) {
      const named = validateName(incomingName);
      if (!named.ok) {
        return {
          ok: false,
          error: named.code === 'name_forbidden' ? 'name_forbidden'
            : (named.code === 'name_length' ? 'name_bad_length' : 'name_bad_chars'),
          message: named.error
        };
      }
      /* Старый клиент до релиза 20261217-6 создаёт новых игроков с дефолтным
         «Вождь» (nameSet=false) — не блокируем ему первый сейв из-за дубля;
         новый клиент сразу генерирует «ИгрокXXXXXXXXXX». */
      const legacyDefault = named.name === 'Вождь' && save.nameSet !== true;
      if (!legacyDefault && this.nameTakenByOther(player, named.name)) {
        return { ok: false, error: 'name_taken', message: 'Это имя уже занято' };
      }
      if (!legacyDefault) save.name = named.name;
    }

    /* Фиксация отсутствия 3+ дней по серверной метке record.updated_at
       ДО того, как она будет обновлена этим сохранением. */
    if (record) {
      try { retentionModule.noteActivity(record, nowMs); } catch (e) { /* ignore */ }
    }
    const now = new Date(nowMs).toISOString();
    const next = record || {
      version: CLOUD_VERSION,
      player: String(player),
      rev: 0,
      updated_at: null,
      delivered: {},
      revoked: {},
      save: null
    };

    const injected = this._inject(next, save);
    if (prevSave) {
      applyTrophyUpdate(next, prevSave.trophies, save.trophies, nowMs);
    } else {
      next.ratingWeek = {
        week: timeModule.serverWeekKey(nowMs),
        gained: 0,
        base: trophyIntFor(save.trophies),
        at: Math.floor(nowMs)
      };
    }
    next.rev = expected + 1;
    next.save = save;
    next.updated_at = now;
    /* Офлайн-сверка ежедневного приза: переносим в серверный ledger только
       честную цепочку login:* из save.rewardLedger, продолжающую серверную
       историю (защита от поддельного дня 7 и дублей на втором устройстве). */
    try { retentionModule.reconcileDailyPrize(save, next, Date.now()); } catch (e) { /* ignore */ }
    /* Проверка правдоподобности: не отклоняем сейв, только помечаем
       запись additive-полем trust и пересчитываем при каждой записи. */
    const trust = plausibility.evaluateSave(save, {
      prevSave: prevSave,
      prevUpdatedAt: prevUpdatedAt,
      paidGems: injected.credited,
      nowMs: nowMs,
      eventNowMs: eventsModule.resolveNow(nowMs),
      eventBaselineChanged: eventBaselineChanged
    });
    if (trust.suspicious) {
      next.trust = {
        suspicious: true,
        flags: trust.flags,
        at: now,
        rev: next.rev
      };
    } else if (next.trust != null) {
      delete next.trust;
    }
    this._write(player, next);

    return {
      ok: true,
      rev: next.rev,
      updated_at: next.updated_at,
      credited: injected.credited,
      orders: injected.orders,
      returnMeta: cleanReturnMeta(retentionModule.effectiveReturnMeta(next, nowMs))
    };
  }
}

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */

function sendJson(res, status, payload, extra) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  }, extra || {}));
  res.end(body);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        const err = new Error('too_large');
        err.statusCode = 413;
        req.destroy();
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req, limit) {
  const raw = (await readBody(req, limit)).toString('utf8');
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : {};
  } catch (e) {
    const err = new Error('bad_json');
    err.statusCode = 400;
    throw err;
  }
}

function vkParamsFrom(obj) {
  const out = {};
  const source = isPlainObject(obj && obj.vk) ? obj.vk : obj;
  if (!source) return out;
  for (const key in source) {
    if (key === 'sign' || key === 'odr' || key.indexOf('vk_') === 0) out[key] = source[key];
  }
  return out;
}

function webAuthFrom(source, config) {
  const player = source && source.player != null ? String(source.player) : '';
  const token = source && source.token != null ? String(source.token) : '';
  if (!WEB_PLAYER_RE.test(player)) return { ok: false, error: 'bad_player' };
  return { ok: true, player, token };
}

function telegramAuthFrom(source, config, cloud) {
  if (!telegram.hasTgAuth(source)) return null;
  if (!config || !config.telegramBotToken) return { ok: false, error: 'not_configured' };
  const raw = telegram.tgInitDataFrom(source);
  return cloud.authTelegram(raw, config.telegramBotToken, {
    maxAgeSec: config.telegramAuthMaxAgeSec
  });
}

/* Возвращает true, если маршрут обработан. */
async function handleCloudRequest(req, res, url, config, cloud, corsHeaders, forget) {
  const method = req.method || 'GET';
  const pathname = url.pathname;
  const jsonHeaders = Object.assign({}, corsHeaders || {});

  if (pathname === '/save/register') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, jsonHeaders);
      return true;
    }
    let body;
    try {
      body = await readJsonBody(req, 4096);
    } catch (err) {
      sendJson(res, err.statusCode || 400, { ok: false, error: 'bad_json' }, jsonHeaders);
      return true;
    }
    const result = cloud.register(body.player, body.token);
    if (!result.ok) {
      sendJson(res, result.error === 'token_mismatch' ? 403 : 400,
        { ok: false, error: result.error }, jsonHeaders);
      return true;
    }
    sendJson(res, 200, { ok: true, rev: result.rev || 0 }, jsonHeaders);
    return true;
  }

  /* Проверка кода восстановления до изменения локального состояния клиента.
     Только подтверждает, что игрок зарегистрирован и токен совпадает;
     ничего не создаёт и не раскрывает данных сейва. */
  if (pathname === '/save/verify') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, jsonHeaders);
      return true;
    }
    let body;
    try {
      body = await readJsonBody(req, 4096);
    } catch (err) {
      sendJson(res, err.statusCode || 400, { ok: false, error: 'bad_json' }, jsonHeaders);
      return true;
    }
    if (body.player == null) {
      sendJson(res, 400, { ok: false, error: 'bad_player' }, jsonHeaders);
      return true;
    }
    const web = webAuthFrom(body);
    if (!web.ok) {
      sendJson(res, 400, { ok: false, error: web.error }, jsonHeaders);
      return true;
    }
    const result = cloud.authWeb(web.player, web.token);
    if (!result.ok) {
      const status = result.error === 'not_registered' ? 404
        : (result.error === 'token_mismatch' ? 403 : 400);
      sendJson(res, status, { ok: false, error: result.error }, jsonHeaders);
      return true;
    }
    sendJson(res, 200, { ok: true }, jsonHeaders);
    return true;
  }

  /* Проверка имени перед сменой в профиле: формат, запрещённые слова и
     уникальность среди облачных сейвов. Требует ту же авторизацию, что
     /save/get (web player+token или VK-подпись). */
  if (pathname === '/save/name-check') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, jsonHeaders);
      return true;
    }
    let body;
    try {
      body = await readJsonBody(req, 4096);
    } catch (err) {
      sendJson(res, err.statusCode || 400, { ok: false, error: 'bad_json' }, jsonHeaders);
      return true;
    }
    let auth;
    if (body.player != null) {
      const web = webAuthFrom(body);
      auth = web.ok ? Object.assign({}, web, cloud.authWeb(web.player, web.token)) : web;
    } else if (telegram.hasTgAuth(body)) {
      auth = telegramAuthFrom(body, config, cloud);
    } else {
      auth = cloud.authVk(vkParamsFrom(body), config.appId, config.appSecret);
    }
    if (!auth.ok) {
      sendJson(res, auth.error === 'not_configured' ? 503 : 403,
        { ok: false, error: auth.error }, jsonHeaders);
      return true;
    }
    const named = validateName(body.name);
    if (!named.ok) {
      sendJson(res, 200, {
        ok: true, available: false, reason: named.code, error: named.error
      }, jsonHeaders);
      return true;
    }
    const taken = cloud.nameTakenByOther(auth.player, named.name);
    sendJson(res, 200, {
      ok: true,
      available: !taken,
      name: named.name,
      reason: taken ? 'name_taken' : '',
      error: taken ? 'Это имя уже занято' : ''
    }, jsonHeaders);
    return true;
  }

  /* Обновление кода восстановления (только сайт). В ВК прогресс привязан
     к аккаунту, отдельный токен не нужен — 400 not_supported. */
  if (pathname === '/save/rotate') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, jsonHeaders);
      return true;
    }
    let body;
    try {
      body = await readJsonBody(req, 4096);
    } catch (err) {
      sendJson(res, err.statusCode || 400, { ok: false, error: 'bad_json' }, jsonHeaders);
      return true;
    }
    if (body.player == null) {
      sendJson(res, 400, { ok: false, error: 'not_supported' }, jsonHeaders);
      return true;
    }
    const web = webAuthFrom(body);
    if (!web.ok) {
      sendJson(res, 400, { ok: false, error: web.error }, jsonHeaders);
      return true;
    }
    const result = cloud.rotate(web.player, web.token);
    if (!result.ok) {
      const status = result.error === 'token_mismatch' ? 403
        : ((result.error === 'bad_player' || result.error === 'bad_token') ? 400 : 403);
      sendJson(res, status, { ok: false, error: result.error }, jsonHeaders);
      return true;
    }
    const payload = JSON.stringify({
      v: 1,
      player: result.player,
      token: result.token,
      at: Date.now()
    });
    const recovery = 'SKYNEW1.' + Buffer.from(payload, 'utf8').toString('base64url');
    sendJson(res, 200, { ok: true, token: result.token, recovery }, jsonHeaders);
    return true;
  }

  if (pathname === '/save/delete') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, jsonHeaders);
      return true;
    }
    let body;
    try {
      body = await readJsonBody(req, 4096);
    } catch (err) {
      sendJson(res, err.statusCode || 400, { ok: false, error: 'bad_json' }, jsonHeaders);
      return true;
    }

    let auth;
    if (body.player != null) {
      const web = webAuthFrom(body);
      auth = web.ok ? Object.assign({}, web, cloud.authWeb(web.player, web.token)) : web;
    } else if (telegram.hasTgAuth(body)) {
      auth = telegramAuthFrom(body, config, cloud);
    } else {
      auth = cloud.authVk(vkParamsFrom(body), config.appId, config.appSecret);
    }
    if (!auth.ok) {
      sendJson(res, auth.error === 'not_configured' ? 503 : 403,
        { ok: false, error: auth.error }, jsonHeaders);
      return true;
    }

    try {
      cloud.deleteAll(auth.player);
      if (typeof forget === 'function') forget(auth.player);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: 'delete_failed' }, jsonHeaders);
      return true;
    }
    sendJson(res, 200, { ok: true }, jsonHeaders);
    return true;
  }

  if (pathname === '/save/get') {
    /* POST — основной способ для новых клиентов: токен уходит в теле,
       а не в query, поэтому не попадает в access-логи журналов/прокси.
       GET оставлен совместимым со старыми клиентами. */
    let auth;
    if (method === 'POST') {
      let body;
      try {
        body = await readJsonBody(req, 16 * 1024);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { ok: false, error: 'bad_json' }, jsonHeaders);
        return true;
      }
      if (body.player != null) {
        const web = webAuthFrom(body);
        auth = web.ok ? Object.assign({}, web, cloud.authWeb(web.player, web.token)) : web;
      } else if (telegram.hasTgAuth(body)) {
        auth = telegramAuthFrom(body, config, cloud);
      } else {
        auth = cloud.authVk(vkParamsFrom(body), config.appId, config.appSecret);
      }
    } else if (method === 'GET' || method === 'HEAD') {
      if (url.searchParams.get('player')) {
        auth = webAuthFrom({
          player: url.searchParams.get('player'),
          token: url.searchParams.get('token')
        });
        if (auth.ok) auth = Object.assign({}, auth, cloud.authWeb(auth.player, auth.token));
      } else {
        const params = {};
        url.searchParams.forEach((value, key) => { params[key] = value; });
        auth = cloud.authVk(params, config.appId, config.appSecret);
      }
    } else {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, jsonHeaders);
      return true;
    }
    if (!auth.ok) {
      sendJson(res, auth.error === 'not_configured' ? 503 : 403,
        { ok: false, error: auth.error }, jsonHeaders);
      return true;
    }

    const result = cloud.get(auth.player);
    sendJson(res, 200, result, jsonHeaders);
    return true;
  }

  if (pathname === '/save/put') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, jsonHeaders);
      return true;
    }

    let body;
    try {
      body = await readJsonBody(req, cloud.maxBytes + 64 * 1024);
    } catch (err) {
      sendJson(res, err.statusCode || 400, { ok: false, error: 'bad_json' }, jsonHeaders);
      return true;
    }

    let auth;
    if (body.player != null) {
      const web = webAuthFrom(body);
      auth = web.ok ? Object.assign({}, web, cloud.authWeb(web.player, web.token)) : web;
    } else if (telegram.hasTgAuth(body)) {
      auth = telegramAuthFrom(body, config, cloud);
    } else {
      auth = cloud.authVk(vkParamsFrom(body), config.appId, config.appSecret);
    }
    if (!auth.ok) {
      sendJson(res, auth.error === 'not_configured' ? 503 : 403,
        { ok: false, error: auth.error }, jsonHeaders);
      return true;
    }

    const result = cloud.put(auth.player, body.rev, body.save);
    if (!result.ok && result.error === 'conflict') {
      sendJson(res, 409, result, jsonHeaders);
      return true;
    }
    if (!result.ok) {
      sendJson(res, result.error === 'save_too_large' ? 413 : 400, result, jsonHeaders);
      return true;
    }
    sendJson(res, 200, result, jsonHeaders);
    return true;
  }

  return false;
}

module.exports = {
  CloudStore,
  handleCloudRequest,
  launchSignature,
  saveProblem,
  sha256,
  DEFAULT_MAX_BYTES,
  plausibility,
  evaluateSavePlausibility: plausibility.evaluateSave,
  normalizeRatingWeek,
  applyTrophyUpdate,
  parseThFilter,
  parseLeaderboardScope,
  normalizeSnowballState,
  cleanSnowballName,
  SNOWBALL_KINDS,
  SNOWBALL_LIMITS
};
