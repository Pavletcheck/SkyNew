/* SkyNew — кланы, чат клана, рейтинг и сезонные войны кланов.
 *
 * Серверный источник истины:
 *   DATA_DIR/clans/clans/<clanId>.json   — клан, состав, заявки, чат, рейтинг
 *   DATA_DIR/clans/seasons/<seasonId>.json — сезон войны (10 дней), пары,
 *                                            зеркала баз, очки и награды
 *   DATA_DIR/clans/meta.json             — кулдауны выхода/исключения
 *
 * Все действия с игроком авторизуются через CloudStore (web/vk/tg) и
 * принимают только полный ключ player (web:<...>/vk:<...>/tg:<...>).
 * Наружу никогда не отдаются внутренние player-ключи и токены.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const names = require('./names.js');
const timeModule = require('./time.js');
const dailyPrize = require('./daily_prize.js');
const pvpModule = require('./pvp.js');
const telegram = require('./telegram.js');
let UNIT_DEFS = {};
try { UNIT_DEFS = require('./plausibility_data.js').units || {}; } catch (e) { UNIT_DEFS = {}; }

const VERSION = 1;
const MAX_MEMBERS = 100;
const MAX_WAR_ROSTER = 20;
const MAX_OFFICERS = 12;
const MAX_APPLICATIONS = 50;
const MAX_PLAYER_APPLICATIONS = 3;
const MAX_CHAT = 50;
const CHAT_LEN_MAX = 200;
const CHAT_COOLDOWN_MS = 1500;
const APPLY_MSG_MAX = 140;
const DESC_MAX = 160;
const SEASON_DAYS = 10;
const DAY_MS = 24 * 3600 * 1000;
const SEASON_MS = SEASON_DAYS * DAY_MS;
/* 10-дневные окна с 01.01.2020 00:00 по Москве (UTC+3). */
const SEASON_ANCHOR_MS = Date.UTC(2019, 11, 31, 21, 0, 0);
const CREATE_TH = 4;
const CREATE_GEMS = 50;
const LEAVE_COOLDOWN_MS = 24 * 3600 * 1000;
const WAR_ATTACKS_PER_DAY = 5;
const WAR_MIRROR_ATTACKS_PER_DAY = 10;
const RATING_START = 1000;
const RATING_WIN = 50;
const RATING_LOSS = 30;
const WAR_WIN_GEMS = 25;
const WAR_LOSE_SHARE = 0.25;
const MAX_LOG = 50;
const MAX_HISTORY = 10;
const MAX_ATTACK_IDS = 2000;
const BODY_LIMIT = 16 * 1024;
const TICKET_TTL_MS = 2 * 3600 * 1000;
const PENDING_TTL_MS = 7 * DAY_MS;
const FORTRESS_CAP = 20;
const REINFORCE_COOLDOWN_MS = 60 * 1000;
const REINFORCE_TTL_MS = 24 * 3600 * 1000;
const SPOILS_MAX = 1e12;
const SPOILS_GEMS_MAX = 1e9;
const MAX_GARRISON_COUNT = 1000000;

const WEB_PLAYER_RE = /^web:[a-f0-9]{32}$/;
const VK_PLAYER_RE = /^vk:\d+$/;
const TG_PLAYER_RE = telegram.TG_PLAYER_RE || /^tg:\d{1,20}$/;
const ATTACK_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const ID_RE = /^[a-z]+_[a-f0-9]{6,24}$/;
const CLAN_NAME_MIN = 3;
const CLAN_NAME_MAX = 24;
const TAG_MIN = 2;
const TAG_MAX = 5;

let TEST_NOW_MS = null;
function nowMs() {
  if (TEST_NOW_MS != null) return TEST_NOW_MS;
  try {
    const n = Number(timeModule.serverNow());
    if (Number.isFinite(n)) return n;
  } catch (e) { /* ignore */ }
  return Date.now();
}
function _setNow(ms) {
  if (ms == null) { TEST_NOW_MS = null; return; }
  const n = Number(ms);
  TEST_NOW_MS = Number.isFinite(n) ? n : null;
}
function _resetForTests() { TEST_NOW_MS = null; }

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function hasOwn(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
function clampInt(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.floor(n)));
}
function toInt(v, dflt) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.floor(n) : (dflt || 0);
}
function randId(prefix, bytes) {
  return prefix + crypto.randomBytes(bytes || 5).toString('hex');
}
function validPlayerKey(key) {
  return typeof key === 'string' &&
    (WEB_PLAYER_RE.test(key) || VK_PLAYER_RE.test(key) || TG_PLAYER_RE.test(key));
}

/* ------------------------------------------------------------------ */
/* Небесная крепость: награды и подкрепления                           */
/* ------------------------------------------------------------------ */

function safeNonNegInt(v, max) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const f = Math.floor(n);
  return max != null ? Math.min(max, f) : f;
}
function isFortressType(type) {
  return type === 'sky_fortress' || type === 'clan_castle';
}
function findFortress(save) {
  if (!isPlainObject(save) || !Array.isArray(save.buildings)) return null;
  for (const b of save.buildings) {
    if (b && isFortressType(b.type)) return b;
  }
  return null;
}
function sanitizeFortressSpoils(raw) {
  const src = isPlainObject(raw) ? raw : {};
  return {
    gold: safeNonNegInt(src.gold, SPOILS_MAX),
    elixir: safeNonNegInt(src.elixir, SPOILS_MAX),
    dark: safeNonNegInt(src.dark, SPOILS_MAX),
    gems: safeNonNegInt(src.gems, SPOILS_GEMS_MAX)
  };
}
function unitHousingOf(unitId) {
  const u = UNIT_DEFS[unitId];
  const h = u ? Number(u.housing) : 1;
  return Number.isFinite(h) && h > 0 ? Math.floor(h) : 1;
}
function fortressGarrisonUsed(b) {
  if (!b || !isPlainObject(b.garrison)) return 0;
  let used = 0;
  for (const id of Object.keys(b.garrison)) {
    if (!hasOwn(UNIT_DEFS, id)) continue;
    const u = UNIT_DEFS[id];
    if (!u || u.kind !== 'troop') continue;
    const n = safeNonNegInt(b.garrison[id], MAX_GARRISON_COUNT);
    if (n > 0) used += n * unitHousingOf(id);
  }
  return used;
}
function fortressGarrisonList(b) {
  const out = [];
  if (!b || !isPlainObject(b.garrison)) return out;
  for (const id of Object.keys(b.garrison)) {
    if (!hasOwn(UNIT_DEFS, id)) continue;
    const u = UNIT_DEFS[id];
    if (!u || u.kind !== 'troop') continue;
    const n = safeNonNegInt(b.garrison[id], MAX_GARRISON_COUNT);
    if (n > 0) out.push({ unitId: id, count: n, housing: unitHousingOf(id) });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Файлы                                                              */
/* ------------------------------------------------------------------ */

function readJson(file, fallback) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return fallback;
    throw err;
  }
  try { return JSON.parse(raw); } catch (e) { return fallback; }
}
function writeJsonAtomic(file, value) {
  const data = JSON.stringify(value, null, 2) + '\n';
  const tmp = file + '.tmp-' + process.pid + '-' + crypto.randomBytes(4).toString('hex');
  let fd;
  try {
    fd = fs.openSync(tmp, 'w');
    fs.writeFileSync(fd, data, 'utf8');
    try { fs.fsyncSync(fd); } catch (e) { /* ignore */ }
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmp, file);
  } catch (err) {
    if (fd != null) { try { fs.closeSync(fd); } catch (e) { /* ignore */ } }
    try { fs.unlinkSync(tmp); } catch (e) { /* ignore */ }
    throw err;
  }
}

/* ------------------------------------------------------------------ */
/* Валидация текста/UGC                                               */
/* ------------------------------------------------------------------ */

function cleanLine(raw) {
  return String(raw == null ? '' : raw)
    .replace(/\u00a0/g, ' ')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function prepareText(raw) {
  return String(raw == null ? '' : raw)
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, '')
    .trim();
}
function logErr(message) {
  try { console.error('[clans] ' + message); } catch (e) { /* ignore */ }
}
function stripInvisible(s) {
  return String(s || '').replace(/[\u00ad\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, '');
}
function containsLinkOrContact(text) {
  const raw = String(text || '');
  if (!raw) return false;
  let s = stripInvisible(raw).toLowerCase().replace(/\u00a0/g, ' ');
  /* Нормализуем обфускацию доменов: точка/собака в скобках, пробелы у точки,
     фуллвайды, "dot"/"точка" между частями. */
  s = s
    .replace(/\s*[\[\(\{<]\s*[.\u2024\u3002\uff0e]\s*[\]\)\}>]\s*/g, '.')
    .replace(/\s*[\[\(\{<]\s*(?:dot|точка)\s*[\]\)\}>]\s*/g, '.')
    .replace(/\s*[\[\(\{<]\s*(?:at|собака)\s*[\]\)\}>]\s*/g, '@')
    .replace(/\s*[\u2024\u3002\uff0e]\s*/g, '.')
    .replace(/([a-zа-яё0-9-])\s*\.\s*([a-zа-яё0-9-])/g, '$1.$2')
    .replace(/([a-zа-яё0-9-])\s*\.\s*\.\s*([a-zа-яё0-9-])/g, '$1.$2')
    .replace(/([a-zа-яё0-9-])\s+(?:dot|точка)\s+([a-zа-яё0-9-])/g, '$1.$2');
  if (/(https?:\/\/|www\.)/i.test(s)) return true;
  if (/(?:^|[^a-zа-яё0-9])(?:t|telegram)\.me(?:[^a-zа-яё0-9]|$)/.test(s)) return true;
  if (/(?:^|[^a-zа-яё0-9])(?:vk|vkontakte)\.(?:com|ru)(?:[^a-zа-яё0-9]|$)/.test(s)) return true;
  if (/(?:^|[^a-zа-яё0-9])(?:wa|whatsapp)\.me(?:[^a-zа-яё0-9]|$)/.test(s)) return true;
  if (/(?:^|[^a-zа-яё0-9_])@[a-z0-9_]{3,}/.test(s)) return true;
  const tld = '(?:ru|com|net|org|io|me|app|su|info|xyz|club|site|shop|online|store|tv|cc|co|gg|py|to|link|top|live|pro|vk|by|kz|ua|рф|ме|укр|бел|каз|сайт|онлайн|магазин|москва|рус|дети)';
  try {
    if (new RegExp('[a-zа-яё0-9-]+\\.' + tld + '(?![a-zа-яё0-9])', 'i').test(s)) return true;
  } catch (e) { /* ignore */ }
  /* Телефоны: 10–15 цифр с разделителями или подряд. */
  const clean = stripInvisible(raw);
  const phoneRe = /\+?\d[\d\s().\-]{7,}\d/g;
  let pm;
  while ((pm = phoneRe.exec(clean))) {
    const digits = pm[0].replace(/\D/g, '');
    if (digits.length >= 10 && digits.length <= 15) return true;
  }
  return false;
}
function validateClanName(raw) {
  const name = cleanLine(raw);
  if (name.length < CLAN_NAME_MIN || name.length > CLAN_NAME_MAX) {
    return { ok: false, error: 'bad_name', message: 'Название клана: от 3 до 24 символов' };
  }
  if (!/^[А-Яа-яЁёA-Za-z0-9 -]+$/.test(name)) {
    return { ok: false, error: 'bad_name', message: 'В названии только буквы, цифры, пробел и дефис' };
  }
  if (names.hasForbidden(name) || containsLinkOrContact(name)) {
    return { ok: false, error: 'name_forbidden', message: 'Это название запрещено' };
  }
  return { ok: true, name: name };
}
function tagKeyOf(raw) {
  return cleanLine(raw).toUpperCase()
    .replace(/Ё/g, 'Е')
    .replace(/А/g, 'A').replace(/В/g, 'B').replace(/Е/g, 'E')
    .replace(/К/g, 'K').replace(/М/g, 'M').replace(/Н/g, 'H')
    .replace(/О/g, 'O').replace(/Р/g, 'P').replace(/С/g, 'C')
    .replace(/Т/g, 'T').replace(/У/g, 'Y').replace(/Х/g, 'X');
}
function validateClanTag(raw) {
  const tag = cleanLine(raw).toUpperCase();
  if (tag.length < TAG_MIN || tag.length > TAG_MAX) {
    return { ok: false, error: 'bad_tag', message: 'Тег клана: от 2 до 5 символов' };
  }
  if (!/^[A-ZА-ЯЁ0-9]+$/.test(tag)) {
    return { ok: false, error: 'bad_tag', message: 'Тег: только буквы и цифры' };
  }
  const key = tagKeyOf(tag);
  if (names.hasForbidden(key) || names.hasForbidden(tag)) {
    return { ok: false, error: 'tag_forbidden', message: 'Этот тег запрещён' };
  }
  const reserved = ['ADM', 'ADMIN', 'MOD', 'MODER', 'DEV', 'SKY', 'NEWS', 'NEW', 'SUPPORT', 'HELP', 'KLN', 'CLAN'];
  if (reserved.indexOf(key) >= 0) {
    return { ok: false, error: 'tag_reserved', message: 'Этот тег зарезервирован' };
  }
  return { ok: true, tag: tag, tagKey: key };
}
function validateDescription(raw) {
  const text = String(raw == null ? '' : raw)
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, '')
    .trim();
  if (!text) return { ok: true, text: '' };
  if (text.length > DESC_MAX) {
    return { ok: false, error: 'bad_description', message: 'Описание до ' + DESC_MAX + ' символов' };
  }
  if (/[<>]/.test(text) || containsLinkOrContact(text) || names.hasForbidden(text)) {
    return { ok: false, error: 'description_forbidden', message: 'Описание содержит запрещённые слова или ссылки' };
  }
  return { ok: true, text: text };
}
function validateShortText(raw, minLen, maxLen, errCode, label) {
  const text = prepareText(raw);
  if (text.length < minLen || text.length > maxLen) {
    return { ok: false, error: errCode, message: label + ': от ' + minLen + ' до ' + maxLen + ' символов' };
  }
  if (text.indexOf(' ') < 0 && minLen <= 0 && !text) return { ok: true, text: '' };
  if (/[<>]/.test(text) || containsLinkOrContact(text) || names.hasForbidden(text)) {
    return { ok: false, error: errCode, message: 'Текст содержит запрещённые слова или ссылки' };
  }
  return { ok: true, text: text };
}
function validateApplyMessage(raw) {
  if (raw == null || String(raw).trim() === '') return { ok: true, text: '' };
  return validateShortText(raw, 1, APPLY_MSG_MAX, 'bad_application', 'Сообщение заявки');
}
function validateChatText(raw) {
  const text = prepareText(raw).replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, error: 'bad_message', message: 'Введите сообщение' };
  if (text.length > CHAT_LEN_MAX) {
    return { ok: false, error: 'bad_message', message: 'Сообщение до ' + CHAT_LEN_MAX + ' символов' };
  }
  if (/[<>]/.test(text) || containsLinkOrContact(text)) {
    return { ok: false, error: 'message_forbidden', message: 'Ссылки и контакты в чате запрещены' };
  }
  if (names.hasForbidden(text)) {
    return { ok: false, error: 'message_forbidden', message: 'Сообщение содержит запрещённые слова' };
  }
  return { ok: true, text: text };
}

/* ------------------------------------------------------------------ */
/* Вспомогательные функции сезона/клана                                */
/* ------------------------------------------------------------------ */

function seasonDescriptor(now) {
  const t = Number.isFinite(Number(now)) ? Number(now) : nowMs();
  const idx = Math.floor((t - SEASON_ANCHOR_MS) / SEASON_MS);
  const startsAt = SEASON_ANCHOR_MS + idx * SEASON_MS;
  const endsAt = startsAt + SEASON_MS;
  const seasonId = 's' + timeModule.serverDayKey(startsAt).replace(/-/g, '');
  return { seasonId: seasonId, startsAt: startsAt, endsAt: endsAt, days: SEASON_DAYS };
}

function seasonPhaseOf(desc, now) {
  if (!desc) return 'active';
  if (Number(desc.endsAt) <= Number(now)) return 'ended';
  if (Number.isFinite(Number(desc.startsAt)) && Number(desc.startsAt) > Number(now)) return 'upcoming';
  return 'active';
}

function compareRatingClans(a, b) {
  if ((b.rating || 0) !== (a.rating || 0)) return (b.rating || 0) - (a.rating || 0);
  if ((b.wins || 0) !== (a.wins || 0)) return (b.wins || 0) - (a.wins || 0);
  if ((a.createdAt || 0) !== (b.createdAt || 0)) return (a.createdAt || 0) - (b.createdAt || 0);
  return String(a.id || '').localeCompare(String(b.id || ''));
}

function dayKeyOf(ms) {
  try { return timeModule.serverDayKey(ms); } catch (e) { return new Date(ms + 3 * 3600 * 1000).toISOString().slice(0, 10); }
}

function townHallOfSave(save) {
  if (!isPlainObject(save) || !Array.isArray(save.buildings)) return 0;
  let best = 0;
  for (const b of save.buildings) {
    if (!b || b.type !== 'citadel') continue;
    const lvl = Math.floor(Number(b.level) || 0);
    if (lvl > best) best = lvl;
  }
  return best;
}

function memberName(raw) {
  const s = String(raw == null ? '' : raw).trim();
  return s ? s.slice(0, 32) : 'Игрок';
}

function cleanClanRecord(raw) {
  const c = isPlainObject(raw) ? raw : {};
  const out = Object.assign({}, c);
  out.version = VERSION;
  out.id = typeof c.id === 'string' ? c.id : '';
  out.name = typeof c.name === 'string' ? c.name : '';
  out.tag = typeof c.tag === 'string' ? c.tag : '';
  out.nameKey = typeof c.nameKey === 'string' ? c.nameKey : names.nameKey(out.name);
  out.tagKey = typeof c.tagKey === 'string' ? c.tagKey : tagKeyOf(out.tag);
  out.description = typeof c.description === 'string' ? c.description : '';
  out.joinMode = 'applications';
  out.createdAt = clampInt(c.createdAt, 0, Number.MAX_SAFE_INTEGER);
  out.updatedAt = clampInt(c.updatedAt, 0, Number.MAX_SAFE_INTEGER);
  out.rating = Number.isFinite(Number(c.rating)) ? Math.max(0, Math.floor(Number(c.rating))) : RATING_START;
  out.wars = clampInt(c.wars, 0, 100000);
  out.wins = clampInt(c.wins, 0, 100000);
  out.losses = clampInt(c.losses, 0, 100000);
  out.profileChangedAt = clampInt(c.profileChangedAt, 0, Number.MAX_SAFE_INTEGER);
  out.members = [];
  if (Array.isArray(c.members)) {
    for (const m of c.members) {
      if (!isPlainObject(m) || !validPlayerKey(m.player) || typeof m.id !== 'string') continue;
      out.members.push({
        id: m.id,
        player: m.player,
        name: memberName(m.name),
        role: (m.role === 'leader' || m.role === 'officer') ? m.role : 'member',
        joinedAt: clampInt(m.joinedAt, 0, Number.MAX_SAFE_INTEGER),
        lastChatAt: clampInt(m.lastChatAt, 0, Number.MAX_SAFE_INTEGER),
        lastRequestAt: clampInt(m.lastRequestAt, 0, Number.MAX_SAFE_INTEGER)
      });
    }
  }
  out.applications = [];
  if (Array.isArray(c.applications)) {
    for (const a of c.applications) {
      if (!isPlainObject(a) || !validPlayerKey(a.player) || typeof a.id !== 'string') continue;
      out.applications.push({
        id: a.id,
        player: a.player,
        name: memberName(a.name),
        message: typeof a.message === 'string' ? a.message.slice(0, APPLY_MSG_MAX) : '',
        at: clampInt(a.at, 0, Number.MAX_SAFE_INTEGER)
      });
    }
  }
  out.invites = [];
  if (Array.isArray(c.invites)) {
    for (const inv of c.invites.slice(0, 50)) {
      if (!isPlainObject(inv) || !validPlayerKey(inv.player) || typeof inv.id !== 'string') continue;
      out.invites.push({
        id: inv.id,
        player: inv.player,
        name: memberName(inv.name),
        at: clampInt(inv.at, 0, Number.MAX_SAFE_INTEGER)
      });
    }
  }
  out.chat = [];
  if (Array.isArray(c.chat)) {
    for (const msg of c.chat.slice(-MAX_CHAT)) {
      if (!isPlainObject(msg) || typeof msg.id !== 'string') continue;
      const kind = msg.kind === 'request' ? 'request' : 'text';
      out.chat.push({
        id: msg.id,
        player: validPlayerKey(msg.player) ? msg.player : '',
        name: memberName(msg.name),
        role: (msg.role === 'leader' || msg.role === 'officer') ? msg.role : 'member',
        text: typeof msg.text === 'string' ? msg.text.slice(0, CHAT_LEN_MAX) : '',
        at: clampInt(msg.at, 0, Number.MAX_SAFE_INTEGER),
        kind: kind,
        requestOpen: kind === 'request' ? msg.requestOpen === true : false,
        requestClosedAt: kind === 'request' ? clampInt(msg.requestClosedAt, 0, Number.MAX_SAFE_INTEGER) : 0
      });
    }
  }
  out.history = [];
  if (Array.isArray(c.history)) {
    for (const h of c.history.slice(0, MAX_HISTORY)) {
      if (!isPlainObject(h)) continue;
      out.history.push({
        seasonId: typeof h.seasonId === 'string' ? h.seasonId : '',
        result: (h.result === 'win' || h.result === 'lose' || h.result === 'draw') ? h.result : 'draw',
        points: clampInt(h.points, 0, 10000000),
        oppPoints: clampInt(h.oppPoints, 0, 10000000),
        opponentTag: typeof h.opponentTag === 'string' ? h.opponentTag.slice(0, 8) : '',
        opponentName: typeof h.opponentName === 'string' ? h.opponentName.slice(0, 40) : '',
        at: clampInt(h.at, 0, Number.MAX_SAFE_INTEGER)
      });
    }
  }
  return out;
}

function cleanSeasonRecord(raw, desc) {
  const s = isPlainObject(raw) ? raw : {};
  const out = Object.assign({}, s);
  out.version = VERSION;
  out.seasonId = desc ? desc.seasonId : (typeof s.seasonId === 'string' ? s.seasonId : '');
  out.startsAt = desc ? desc.startsAt : clampInt(s.startsAt, 0, Number.MAX_SAFE_INTEGER);
  out.endsAt = desc ? desc.endsAt : clampInt(s.endsAt, 0, Number.MAX_SAFE_INTEGER);
  out.ended = !!s.ended;
  out.endedAt = clampInt(s.endedAt, 0, Number.MAX_SAFE_INTEGER);
  out.entries = isPlainObject(s.entries) ? s.entries : {};
  out.matches = Array.isArray(s.matches) ? s.matches : [];
  out.matchSeq = clampInt(s.matchSeq, 0, 1000000);
  return out;
}

function publicMember(m) {
  return {
    id: m.id,
    name: m.name,
    role: m.role,
    joinedAt: m.joinedAt
  };
}
function publicClanSummary(c, store, now) {
  let points = 0, inWar = false;
  const desc = seasonDescriptor(now);
  const s = store._seasonMemory(desc.seasonId);
  if (s) {
    const e = s.entries && s.entries[c.id];
    inWar = !!(e && e.matchId);
    for (const m of s.matches || []) {
      if (m.aClanId === c.id) { points += m.pointsA || 0; inWar = inWar || m.finalized !== true; }
      else if (m.bClanId === c.id) { points += m.pointsB || 0; inWar = inWar || m.finalized !== true; }
    }
  }
  return {
    id: c.id,
    name: c.name,
    tag: c.tag,
    description: c.description,
    joinMode: c.joinMode,
    createdAt: c.createdAt,
    members: c.members.length,
    maxMembers: MAX_MEMBERS,
    rating: c.rating,
    wars: c.wars,
    wins: c.wins,
    losses: c.losses,
    seasonPoints: points,
    inWar: inWar
  };
}

function authFromBody(body, config, cloud) {
  try {
    return pvpModule.authorize(body, config, cloud);
  } catch (e) {
    return { ok: false, error: 'bad_auth' };
  }
}
function authFailed(res, auth, headers) {
  const err = (auth && auth.error) || 'unauthorized';
  sendJson(res, err === 'not_configured' ? 503 : 403, { ok: false, error: err }, headers);
}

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
function readJsonBody(req, limit) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', function (chunk) {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        done = true;
        const err = new Error('too_large');
        err.statusCode = 413;
        try { req.destroy(); } catch (e) { /* ignore */ }
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', function () {
      if (done) return;
      done = true;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      let parsed;
      try { parsed = JSON.parse(raw); } catch (e) {
        const err = new Error('bad_json');
        err.statusCode = 400;
        reject(err);
        return;
      }
      if (!isPlainObject(parsed)) {
        const err = new Error('bad_json');
        err.statusCode = 400;
        reject(err);
        return;
      }
      resolve(parsed);
    });
    req.on('error', function (err) {
      if (done) return;
      done = true;
      reject(err);
    });
  });
}

function mirrorSnapshot(record, now, config) {
  if (!record || !isPlainObject(record.save)) return null;
  const save = record.save;
  const th = townHallOfSave(save);
  if (th < 1) return null;
  const pub = pvpModule.publicOpponent(record, now, config || {});
  if (!pub || !Array.isArray(pub.buildings) || !pub.buildings.length) return null;
  if (!pub.buildings.some(function (b) { return b.type === 'citadel'; })) return null;
  return {
    name: pub.name,
    th: pub.th,
    trophies: pub.trophies,
    buildings: pub.buildings,
    heroes: pub.heroes,
    clanTroops: Array.isArray(pub.clanTroops) ? pub.clanTroops : [],
    /* Лут в зеркале не начисляется: ресурсы не копируются в бой. */
    resources: { gold: 0, elixir: 0, dark: 0 },
    cosmetics: pub.cosmetics || {}
  };
}

/* ------------------------------------------------------------------ */
/* ClanStore                                                           */
/* ------------------------------------------------------------------ */

class ClanStore {
  constructor(options) {
    const opts = options || {};
    this.dir = opts.dir || '';
    if (!this.dir) throw new Error('ClanStore: не задан dir');
    this.cloud = opts.cloud || null;
    this.clansDir = path.join(this.dir, 'clans');
    this.seasonsDir = path.join(this.dir, 'seasons');
    fs.mkdirSync(this.clansDir, { recursive: true });
    fs.mkdirSync(this.seasonsDir, { recursive: true });
    this.metaFile = path.join(this.dir, 'meta.json');
    this.meta = this._loadMeta();
    this.clans = new Map();
    this.seasons = new Map();
    this.byPlayer = new Map();
    this.byTag = new Map();
    this.byName = new Map();
    this._loadAll();
  }

  _loadMeta() {
    const raw = readJson(this.metaFile, null);
    const m = isPlainObject(raw) ? raw : {};
    const cooldowns = {};
    if (isPlainObject(m.cooldowns)) {
      for (const k of Object.keys(m.cooldowns)) {
        if (!validPlayerKey(k)) continue;
        const until = toInt(m.cooldowns[k], 0);
        if (until > 0) cooldowns[k] = until;
      }
    }
    return { version: VERSION, cooldowns: cooldowns };
  }
  _saveMeta() { writeJsonAtomic(this.metaFile, this.meta); }

  _loadAll() {
    let files = [];
    try { files = fs.readdirSync(this.clansDir); } catch (e) { files = []; }
    for (const name of files) {
      if (!/\.json$/.test(name)) continue;
      const raw = readJson(path.join(this.clansDir, name), null);
      if (!isPlainObject(raw) || !raw.id) continue;
      const clan = cleanClanRecord(raw);
      if (!clan.id) continue;
      this.clans.set(clan.id, clan);
      this._indexClan(clan);
    }
    let sfiles = [];
    try { sfiles = fs.readdirSync(this.seasonsDir); } catch (e) { sfiles = []; }
    for (const name of sfiles) {
      if (!/\.json$/.test(name)) continue;
      const raw = readJson(path.join(this.seasonsDir, name), null);
      if (!isPlainObject(raw) || !raw.seasonId) continue;
      const season = cleanSeasonRecord(raw);
      if (!season.seasonId) continue;
      this.seasons.set(season.seasonId, season);
    }
  }

  _indexClan(clan) {
    if (!clan) return;
    this.byTag.set(clan.tagKey, clan.id);
    this.byName.set(clan.nameKey, clan.id);
    for (const m of clan.members) {
      if (m.player) this.byPlayer.set(m.player, clan.id);
    }
  }
  _unindexClan(clan) {
    if (!clan) return;
    if (this.byTag.get(clan.tagKey) === clan.id) this.byTag.delete(clan.tagKey);
    if (this.byName.get(clan.nameKey) === clan.id) this.byName.delete(clan.nameKey);
    for (const m of clan.members) {
      if (m.player && this.byPlayer.get(m.player) === clan.id) this.byPlayer.delete(m.player);
    }
    for (const id of Array.from(this.byPlayer.keys())) {
      if (this.byPlayer.get(id) === clan.id) this.byPlayer.delete(id);
    }
  }
  _saveClan(clan) {
    writeJsonAtomic(path.join(this.clansDir, clan.id + '.json'), clan);
  }
  _removeClanFile(clanId) {
    try { fs.unlinkSync(path.join(this.clansDir, clanId + '.json')); } catch (e) { /* ignore */ }
  }
  _saveSeason(season) {
    writeJsonAtomic(path.join(this.seasonsDir, season.seasonId + '.json'), season);
  }
  _seasonMemory(seasonId) {
    return this.seasons.get(seasonId) || null;
  }
  _getOrCreateSeason(desc) {
    let s = this.seasons.get(desc.seasonId);
    if (!s) {
      s = cleanSeasonRecord({}, desc);
      this.seasons.set(desc.seasonId, s);
    }
    return s;
  }
  _findClanOf(player) {
    const id = this.byPlayer.get(String(player || ''));
    return id ? (this.clans.get(id) || null) : null;
  }
  _clanById(id) {
    return this.clans.get(String(id || '')) || null;
  }
  _memberOf(clan, player) {
    if (!clan) return null;
    for (const m of clan.members) if (m.player === player) return m;
    return null;
  }
  _newClanId() {
    for (let i = 0; i < 20; i++) {
      const id = 'c_' + crypto.randomBytes(4).toString('hex');
      if (!this.clans.has(id)) return id;
    }
    return 'c_' + Date.now().toString(16);
  }
  _newMemberId(clan) {
    for (let i = 0; i < 20; i++) {
      const id = 'm_' + crypto.randomBytes(4).toString('hex');
      if (!clan.members.some(function (m) { return m.id === id; })) return id;
    }
    return 'm_' + Date.now().toString(16);
  }
  _newAppId(clan) {
    for (let i = 0; i < 20; i++) {
      const id = 'a_' + crypto.randomBytes(4).toString('hex');
      if (!clan.applications.some(function (a) { return a.id === id; })) return id;
    }
    return 'a_' + Date.now().toString(16);
  }
  _newInviteId(clan) {
    for (let i = 0; i < 20; i++) {
      const id = 'i_' + crypto.randomBytes(4).toString('hex');
      if (!(clan.invites || []).some(function (a) { return a.id === id; })) return id;
    }
    return 'i_' + Date.now().toString(16);
  }
  _newMessageId(clan) {
    for (let i = 0; i < 20; i++) {
      const id = 'msg_' + crypto.randomBytes(5).toString('hex');
      if (!clan.chat.some(function (m) { return m.id === id; })) return id;
    }
    return 'msg_' + Date.now().toString(16);
  }
  _cooldownUntil(player) {
    const t = toInt(this.meta.cooldowns[player], 0);
    return t > 0 ? t : 0;
  }
  _pruneCooldowns(now, doSave) {
    const t = Number.isFinite(Number(now)) ? Number(now) : nowMs();
    let changed = false;
    if (this.meta && isPlainObject(this.meta.cooldowns)) {
      for (const k of Object.keys(this.meta.cooldowns)) {
        const until = toInt(this.meta.cooldowns[k], 0);
        if (!validPlayerKey(k) || until <= t) {
          delete this.meta.cooldowns[k];
          changed = true;
        }
      }
    }
    if (changed && doSave !== false) {
      try { this._saveMeta(); } catch (e) { logErr('save meta failed: ' + (e && e.message ? e.message : String(e))); }
    }
    return changed;
  }
  _setCooldown(player, until, now) {
    const t = Number.isFinite(Number(now)) ? Number(now) : nowMs();
    this._pruneCooldowns(t, false);
    if (until > t) this.meta.cooldowns[player] = until;
    else delete this.meta.cooldowns[player];
    this._saveMeta();
  }

  _pruneClanPending(clan, now) {
    if (!clan) return false;
    const t = Number.isFinite(Number(now)) ? Number(now) : nowMs();
    const cutoff = t - PENDING_TTL_MS;
    let changed = false;
    if (Array.isArray(clan.applications)) {
      const before = clan.applications.length;
      clan.applications = clan.applications.filter(function (a) {
        return a && toInt(a.at, 0) >= cutoff;
      });
      if (clan.applications.length !== before) changed = true;
    }
    if (Array.isArray(clan.invites)) {
      const before = clan.invites.length;
      clan.invites = clan.invites.filter(function (inv) {
        return inv && toInt(inv.at, 0) >= cutoff;
      });
      if (clan.invites.length !== before) changed = true;
    }
    if (Array.isArray(clan.chat)) {
      const reqCutoff = t - REINFORCE_TTL_MS;
      for (const msg of clan.chat) {
        if (!msg || msg.kind !== 'request' || msg.requestOpen !== true) continue;
        if (toInt(msg.at, 0) < reqCutoff) {
          msg.requestOpen = false;
          msg.requestClosedAt = Math.floor(t);
          changed = true;
        }
      }
    }
    return changed;
  }
  _prunePending(now) {
    const t = Number.isFinite(Number(now)) ? Number(now) : nowMs();
    let any = false;
    for (const clan of this.clans.values()) {
      if (this._pruneClanPending(clan, t)) {
        clan.updatedAt = Math.floor(t);
        try { this._saveClan(clan); } catch (e) { logErr('save clan failed: ' + (e && e.message ? e.message : String(e))); }
        any = true;
      }
    }
    return any;
  }
  _pruneSeasonWaiting(season) {
    if (!season || !isPlainObject(season.entries)) return false;
    let changed = false;
    for (const cid of Object.keys(season.entries)) {
      const e = season.entries[cid];
      if (!e) { delete season.entries[cid]; changed = true; continue; }
      if (!this._clanById(cid)) { delete season.entries[cid]; changed = true; continue; }
      if (e.matchId) continue;
      if (!Array.isArray(e.roster) || !e.roster.length) {
        delete season.entries[cid];
        changed = true;
      }
    }
    return changed;
  }
  _removePlayerPendingAll(player, exceptClanId, now) {
    const t = Number.isFinite(Number(now)) ? Number(now) : nowMs();
    for (const c of this.clans.values()) {
      if (exceptClanId && c.id === exceptClanId) continue;
      let changed = false;
      if (Array.isArray(c.applications)) {
        const before = c.applications.length;
        c.applications = c.applications.filter(function (a) { return !a || a.player !== player; });
        if (c.applications.length !== before) changed = true;
      }
      if (Array.isArray(c.invites)) {
        const beforeInv = c.invites.length;
        c.invites = c.invites.filter(function (i) { return !i || i.player !== player; });
        if (c.invites.length !== beforeInv) changed = true;
      }
      if (changed) {
        c.updatedAt = Math.floor(t);
        try { this._saveClan(c); } catch (e) { logErr('save clan failed: ' + (e && e.message ? e.message : String(e))); }
      }
    }
  }
  _closeOpenReinforceRequests(clan, player, now) {
    if (!clan || !Array.isArray(clan.chat)) return false;
    const t = Number.isFinite(Number(now)) ? Math.floor(Number(now)) : nowMs();
    let changed = false;
    for (const msg of clan.chat) {
      if (!msg || msg.player !== player || msg.kind !== 'request' || msg.requestOpen !== true) continue;
      msg.requestOpen = false;
      msg.requestClosedAt = t;
      changed = true;
    }
    return changed;
  }

  _nowName(cloud, player, fallback) {
    try {
      const p = cloud && typeof cloud.peek === 'function' ? cloud.peek(player) : null;
      const s = p && p.save;
      if (s && typeof s.name === 'string' && s.name.trim()) return memberName(s.name);
    } catch (e) { /* ignore */ }
    return memberName(fallback);
  }

  _flagged(cloud, player) {
    try {
      if (cloud && typeof cloud.isFlagged === 'function') return cloud.isFlagged(player) === true;
      const meta = cloud && typeof cloud.peekMeta === 'function' ? cloud.peekMeta(player) : null;
      return !!(meta && meta.suspicious);
    } catch (e) { return false; }
  }

  /* ---------- начисления за войну ---------- */

  _applyWarReward(player, season, match, side, outcome, now) {
    const cloud = this.cloud;
    const at = Math.floor(now);
    if (!cloud || typeof cloud.update !== 'function') {
      return { outcome: outcome, at: at, retryable: true, error: 'no_cloud', toFortress: false };
    }
    const key = 'clanwar:' + season.seasonId + ':' + match.id;
    let res;
    try {
      res = cloud.update(player, function (save, record) {
        if (!isPlainObject(save)) return { ok: false, error: 'invalid_save' };
        if (!isPlainObject(record.economy)) record.economy = {};
        if (!isPlainObject(record.economy.ledger)) record.economy.ledger = {};
        if (hasOwn(record.economy.ledger, key) && record.economy.ledger[key]) {
          const old = record.economy.ledger[key];
          return { ok: false, error: 'duplicate', reward: old && old.reward ? old.reward : null };
        }
        if (isPlainObject(record.trust) && record.trust.suspicious === true) {
          return { ok: false, error: 'flagged' };
        }
        const resOut = { gems: 0, gold: 0, elixir: 0, dark: 0 };
        const fortress = findFortress(save);
        let toFortress = false;
        if (fortress) {
          toFortress = true;
          const spoils = sanitizeFortressSpoils(fortress.spoils);
          for (const cur of ['gold', 'elixir', 'dark']) {
            const cap = Math.max(0, Math.floor(Number(dailyPrize.storageCapacityOfSave(save, cur)) || 0));
            if (!cap) continue;
            let add = 0;
            if (outcome === 'win') add = cap;
            else if (outcome === 'lose') add = Math.floor(cap * WAR_LOSE_SHARE);
            if (add > 0) {
              const before = spoils[cur];
              const after = Math.min(SPOILS_MAX, before + add);
              spoils[cur] = after;
              resOut[cur] = after - before;
            }
          }
          if (outcome === 'win') {
            const before = spoils.gems;
            const after = Math.min(SPOILS_GEMS_MAX, before + WAR_WIN_GEMS);
            spoils.gems = after;
            resOut.gems = after - before;
          }
          fortress.spoils = spoils;
        } else {
          if (!isPlainObject(save.resources)) save.resources = {};
          for (const cur of ['gold', 'elixir', 'dark']) {
            const cap = Math.max(0, Math.floor(Number(dailyPrize.storageCapacityOfSave(save, cur)) || 0));
            if (!cap) continue;
            const before = Math.max(0, Math.floor(Number(save.resources[cur]) || 0));
            let after = before;
            if (outcome === 'win') {
              after = Math.max(before, cap);
            } else if (outcome === 'lose') {
              /* Поражение: доводим склады до 25% вместимости, не уменьшая
                 текущий запас (если уже больше 25% — разницу не начисляем). */
              const target = Math.min(cap, Math.floor(cap * WAR_LOSE_SHARE));
              after = Math.max(before, target);
            }
            if (after > before) {
              save.resources[cur] = after;
              resOut[cur] = after - before;
            }
          }
          if (outcome === 'win') {
            const g0 = Math.max(0, Math.floor(Number(save.resources.gems) || 0));
            save.resources.gems = g0 + WAR_WIN_GEMS;
            resOut.gems = WAR_WIN_GEMS;
          }
        }
        record.economy.ledger[key] = {
          at: at,
          reward: {
            gems: resOut.gems, gold: resOut.gold, elixir: resOut.elixir,
            dark: resOut.dark, xp: 0, toFortress: toFortress
          },
          kind: 'clanwar',
          id: match.id,
          meta: {
            seasonId: season.seasonId,
            matchId: match.id,
            side: side,
            outcome: outcome,
            clanId: side === 'a' ? match.aClanId : match.bClanId
          }
        };
        return { ok: true, reward: resOut, toFortress: toFortress };
      });
    } catch (e) {
      res = { ok: false, error: 'reward_error' };
      logErr('war reward failed: ' + (e && e.message ? e.message : String(e)));
    }
    if (res && res.ok === true) {
      const r = (res.result && res.result.reward) || { gems: 0, gold: 0, elixir: 0, dark: 0 };
      return {
        outcome: outcome, at: at,
        gems: toInt(r.gems, 0), gold: toInt(r.gold, 0), elixir: toInt(r.elixir, 0), dark: toInt(r.dark, 0),
        toFortress: !!(res.result && res.result.toFortress === true)
      };
    }
    if (res && res.error === 'duplicate') {
      const r = res.reward || (res.result && res.result.reward) || { gems: 0, gold: 0, elixir: 0, dark: 0 };
      return {
        outcome: outcome, at: at, duplicate: true,
        gems: toInt(r.gems, 0), gold: toInt(r.gold, 0), elixir: toInt(r.elixir, 0), dark: toInt(r.dark, 0),
        toFortress: r.toFortress === true
      };
    }
    if (res && res.error === 'flagged') {
      return { outcome: outcome, at: at, skipped: 'flagged', toFortress: false };
    }
    if (res && res.error === 'not_found') {
      return { outcome: outcome, at: at, skipped: 'not_found', toFortress: false };
    }
    const err = (res && res.error) || 'reward_error';
    return {
      outcome: outcome, at: at, retryable: true,
      error: err === 'bad_mutator' ? 'reward_error' : err,
      gems: 0, gold: 0, elixir: 0, dark: 0, toFortress: false
    };
  }

  _awardClanHistory(clan, season, match, side, outcome, now) {
    if (!clan) return false;
    if (Array.isArray(clan.history) && clan.history.some(function (h) {
      return h && h.seasonId === season.seasonId;
    })) return false;
    const snap = {
      rating: clan.rating,
      wins: clan.wins,
      losses: clan.losses,
      wars: clan.wars,
      history: Array.isArray(clan.history) ? clan.history.slice() : [],
      updatedAt: clan.updatedAt
    };
    const oppClan = this._clanById(side.key === 'a' ? match.bClanId : match.aClanId);
    if (outcome === 'win') { clan.rating = Math.max(0, (clan.rating || 0) + RATING_WIN); clan.wins += 1; }
    else if (outcome === 'lose') { clan.rating = Math.max(0, (clan.rating || 0) - RATING_LOSS); clan.losses += 1; }
    clan.wars += 1;
    if (!Array.isArray(clan.history)) clan.history = [];
    clan.history.unshift({
      seasonId: season.seasonId,
      result: outcome,
      points: side.points,
      oppPoints: side.oppPoints,
      opponentTag: oppClan ? oppClan.tag : '',
      opponentName: oppClan ? oppClan.name : 'Соперник',
      at: Math.floor(now)
    });
    if (clan.history.length > MAX_HISTORY) clan.history.length = MAX_HISTORY;
    clan.updatedAt = Math.floor(now);
    try {
      this._saveClan(clan);
    } catch (e) {
      clan.rating = snap.rating;
      clan.wins = snap.wins;
      clan.losses = snap.losses;
      clan.wars = snap.wars;
      clan.history = snap.history;
      clan.updatedAt = snap.updatedAt;
      throw e;
    }
    return true;
  }

  _applyMatchRewards(match, season, side, outcome, now) {
    if (!isPlainObject(match.rewards)) match.rewards = {};
    let changed = false;
    for (const rp of side.roster || []) {
      if (!rp || !validPlayerKey(rp.player)) continue;
      const player = rp.player;
      const existing = hasOwn(match.rewards, player) ? match.rewards[player] : null;
      if (existing && existing.retryable !== true) continue;
      let reward;
      if (this._flagged(this.cloud, player)) {
        reward = { outcome: outcome, at: Math.floor(now), skipped: 'flagged', toFortress: false };
      } else {
        reward = this._applyWarReward(player, season, match, side.key, outcome, now);
      }
      match.rewards[player] = reward;
      changed = true;
    }
    return changed;
  }

  _retryMatchRewards(match, season, now) {
    if (!match || match.voided || !isPlainObject(match.rewards)) return false;
    let changed = false;
    const nowNum = Math.floor(now);
    const winner = match.winner || 'draw';
    for (const player of Object.keys(match.rewards)) {
      const existing = match.rewards[player];
      if (!existing || existing.retryable !== true) continue;
      if (!validPlayerKey(player)) {
        match.rewards[player] = { outcome: existing.outcome || null, at: nowNum, skipped: 'not_found', toFortress: false };
        changed = true;
        continue;
      }
      const part = match.participants && isPlainObject(match.participants) && hasOwn(match.participants, player)
        ? match.participants[player] : null;
      let sideKey = part && (part.side === 'a' || part.side === 'b') ? part.side : '';
      if (!sideKey) {
        for (const k of ['a', 'b']) {
          const rlist = match.rosters && match.rosters[k];
          if (Array.isArray(rlist) && rlist.some(function (r) { return r && r.player === player; })) {
            sideKey = k;
            break;
          }
        }
      }
      if (!sideKey) {
        match.rewards[player] = { outcome: existing.outcome || null, at: nowNum, skipped: 'not_found', toFortress: false };
        changed = true;
        continue;
      }
      let outcome = existing.outcome;
      if (outcome !== 'win' && outcome !== 'lose' && outcome !== 'draw') {
        outcome = winner === 'draw' ? 'draw' : (winner === sideKey ? 'win' : 'lose');
      }
      if (this._flagged(this.cloud, player)) {
        match.rewards[player] = { outcome: outcome, at: nowNum, skipped: 'flagged', toFortress: false };
        changed = true;
        continue;
      }
      match.rewards[player] = this._applyWarReward(player, season, match, sideKey, outcome, nowNum);
      changed = true;
    }
    return changed;
  }

  _finalizeSeason(season, now) {
    if (season.ended) return;
    const nowNum = Math.floor(now);
    if (!Array.isArray(season.matches)) season.matches = [];
    this._pruneSeasonWaiting(season);
    for (const match of season.matches) {
      if (!isPlainObject(match)) continue;
      const clanA = this._clanById(match.aClanId);
      const clanB = this._clanById(match.bClanId);
      const sideA = {
        key: 'a', clanId: match.aClanId,
        roster: match.rosters && Array.isArray(match.rosters.a) ? match.rosters.a : [],
        points: match.pointsA || 0, oppPoints: match.pointsB || 0
      };
      const sideB = {
        key: 'b', clanId: match.bClanId,
        roster: match.rosters && Array.isArray(match.rosters.b) ? match.rosters.b : [],
        points: match.pointsB || 0, oppPoints: match.pointsA || 0
      };
      const sides = [sideA, sideB];
      const mirrorsA = match.mirrors && Array.isArray(match.mirrors.a) ? match.mirrors.a : [];
      const mirrorsB = match.mirrors && Array.isArray(match.mirrors.b) ? match.mirrors.b : [];
      const voided = !!match.voided || !clanA || !clanB ||
        !sideA.roster.length || !sideB.roster.length || !mirrorsA.length || !mirrorsB.length;
      if (voided) {
        /* Матч не состоялся (клан удалён/зеркала пропали): не начисляем
           поражение живому сопернику и не выдаём награды. */
        match.voided = true;
        match.finalized = true;
        match.finishedAt = match.finishedAt || nowNum;
        match.winner = null;
        continue;
      }
      let winner = 'draw';
      if ((match.pointsA || 0) > (match.pointsB || 0)) winner = 'a';
      else if ((match.pointsB || 0) > (match.pointsA || 0)) winner = 'b';
      match.winner = winner;
      for (const side of sides) {
        const clan = side.key === 'a' ? clanA : clanB;
        const outcome = winner === 'draw' ? 'draw' : (winner === side.key ? 'win' : 'lose');
        this._awardClanHistory(clan, season, match, side, outcome, nowNum);
      }
      for (const side of sides) {
        const outcome = winner === 'draw' ? 'draw' : (winner === side.key ? 'win' : 'lose');
        this._applyMatchRewards(match, season, side, outcome, nowNum);
      }
      match.finalized = true;
      match.finishedAt = nowNum;
      match.winner = winner;
      match.ended = true;
    }
    const prevEnded = season.ended;
    const prevEndedAt = season.endedAt;
    season.ended = true;
    season.endedAt = nowNum;
    try {
      this._saveSeason(season);
    } catch (e) {
      season.ended = prevEnded;
      season.endedAt = prevEndedAt;
      throw e;
    }
  }

  finalizeDue(now) {
    const t = Number.isFinite(Number(now)) ? Number(now) : nowMs();
    for (const season of Array.from(this.seasons.values())) {
      const endedBefore = !!season.ended;
      if (!season.ended && t >= season.endsAt) {
        try {
          this._finalizeSeason(season, t);
        } catch (e) {
          /* Не помечаем сезон завершённым необратимо: повторим на следующем запросе. */
          logErr('finalizeDue season ' + season.seasonId + ' failed: ' + (e && e.message ? e.message : String(e)));
        }
      }
      if (season.ended && endedBefore) {
        try {
          let changed = false;
          for (const match of season.matches || []) {
            if (match && match.finalized && !match.voided && this._retryMatchRewards(match, season, t)) {
              changed = true;
            }
          }
          if (changed) this._saveSeason(season);
        } catch (e) {
          logErr('finalizeDue rewards ' + season.seasonId + ' failed: ' + (e && e.message ? e.message : String(e)));
        }
      }
    }
  }

  /* ---------- публичные проекции ---------- */

  _publicClan(clan, viewer) {
    if (!clan) return null;
    const viewerMember = viewer ? this._memberOf(clan, viewer) : null;
    return {
      id: clan.id,
      name: clan.name,
      tag: clan.tag,
      description: clan.description,
      joinMode: clan.joinMode,
      createdAt: clan.createdAt,
      members: clan.members.map(publicMember),
      membersCount: clan.members.length,
      maxMembers: MAX_MEMBERS,
      rating: clan.rating,
      wars: clan.wars,
      wins: clan.wins,
      losses: clan.losses,
      history: clan.history.slice(0, MAX_HISTORY)
    };
  }

  _warStateFor(player, clan, now, seasonDesc, config) {
    const base = {
      seasonId: seasonDesc.seasonId,
      startsAt: seasonDesc.startsAt,
      endsAt: seasonDesc.endsAt,
      days: SEASON_DAYS,
      now: Math.floor(now),
      phase: seasonPhaseOf(seasonDesc, now),
      maxRoster: MAX_WAR_ROSTER,
      maxAttacksPerDay: WAR_ATTACKS_PER_DAY,
      mirrorLimitPerDay: WAR_MIRROR_ATTACKS_PER_DAY,
      entered: false,
      waiting: false,
      matched: false,
      inRoster: false,
      roster: [],
      match: null,
      warDisabled: !!(config && config.clanWarDisabled)
    };
    if (!clan) return base;
    const season = this._seasonMemory(seasonDesc.seasonId);
    if (!season) return base;
    const entry = season.entries && season.entries[clan.id];
    if (entry) {
      base.entered = true;
      base.roster = Array.isArray(entry.roster)
        ? entry.roster.map(function (r) { return r.memberId; }).filter(Boolean)
        : [];
    }
    let match = null;
    for (const m of season.matches || []) {
      if (m.aClanId === clan.id || m.bClanId === clan.id) { match = m; break; }
    }
    if (!match) {
      base.waiting = !!(entry && !entry.matchId && !season.ended);
      return base;
    }
    const side = match.aClanId === clan.id ? 'a' : 'b';
    const oppSide = side === 'a' ? 'b' : 'a';
    const oppClan = this._clanById(side === 'a' ? match.bClanId : match.aClanId);
    base.matched = true;
    base.waiting = false;
    const matchRoster = match.rosters && Array.isArray(match.rosters[side]) ? match.rosters[side] : null;
    if (matchRoster) {
      base.roster = matchRoster.map(function (r) { return r && r.memberId; }).filter(Boolean);
    }
    const myPart = match.participants && isPlainObject(match.participants) && hasOwn(match.participants, player)
      ? match.participants[player] : null;
    const partOk = !!(myPart && typeof myPart === 'object' && (!myPart.side || myPart.side === side));
    base.inRoster = partOk;
    base.match = {
      id: match.id,
      side: side,
      finalized: !!match.finalized,
      voided: !!match.voided,
      winner: match.voided ? null : (match.winner || null),
      outcome: (match.finalized && !match.voided)
        ? (match.winner === 'draw' ? 'draw' : (match.winner === side ? 'win' : 'lose'))
        : null,
      pointsSelf: side === 'a' ? (match.pointsA || 0) : (match.pointsB || 0),
      pointsOpponent: side === 'b' ? (match.pointsA || 0) : (match.pointsB || 0),
      opponent: oppClan ? {
        id: oppClan.id, name: oppClan.name, tag: oppClan.tag, rating: oppClan.rating
      } : { id: '', name: 'Соперник', tag: '???', rating: 0 },
      startedAt: match.startedAt || 0,
      finishedAt: match.finishedAt || 0,
      defenders: [],
      myStats: { attacks: 0, points: 0, wins: 0, stars: 0 },
      attacksToday: 0,
      attacksLeftToday: 0,
      dayKey: dayKeyOf(now),
      log: [],
      reward: null,
      canAttack: false
    };
    if (partOk) {
      const day = dayKeyOf(now);
      const today = myPart.day === day ? (myPart.dayCount || 0) : 0;
      base.match.myStats = {
        attacks: myPart.attacks || 0,
        points: myPart.points || 0,
        wins: myPart.wins || 0,
        stars: myPart.stars || 0
      };
      base.match.attacksToday = today;
      base.match.attacksLeftToday = Math.max(0, WAR_ATTACKS_PER_DAY - today);
      base.match.canAttack = !season.ended && !match.finalized && !match.voided &&
        !(config && config.clanWarDisabled) &&
        now < seasonDesc.endsAt && today < WAR_ATTACKS_PER_DAY &&
        !this._flagged(this.cloud, player);
    }
    const mirrors = match.mirrors && match.mirrors[oppSide] ? match.mirrors[oppSide] : [];
    const mirrorDay = match.mirrorDay || {};
    const pairDays = myPart && isPlainObject(myPart.pairDays) ? myPart.pairDays : {};
    const day = dayKeyOf(now);
    for (const mir of mirrors) {
      if (!mir || !mir.mirrorId) continue;
      const md = mirrorDay[mir.mirrorId];
      base.match.defenders.push({
        mirrorId: mir.mirrorId,
        name: mir.name || 'Игрок',
        th: mir.th || 1,
        trophies: mir.trophies || 0,
        lostPoints: mir.pointsConceded || 0,
        attacksToday: md && md.day === day ? (md.count || 0) : 0,
        attackedByMeToday: pairDays[mir.mirrorId] === day,
        mirrorLimitPerDay: WAR_MIRROR_ATTACKS_PER_DAY
      });
    }
    const log = Array.isArray(match.log) ? match.log.slice(-MAX_LOG) : [];
    base.match.log = log.slice(-12).map(function (e) {
      return {
        at: e.at || 0,
        attackerName: e.attackerName || 'Игрок',
        defenderName: e.defenderName || 'Игрок',
        stars: e.stars || 0,
        points: e.points || 0,
        side: e.side || 'a'
      };
    });
    if (match.rewards && isPlainObject(match.rewards) && hasOwn(match.rewards, player) && match.rewards[player]) {
      const r = match.rewards[player];
      base.match.reward = {
        outcome: r.outcome || null,
        gems: toInt(r.gems, 0),
        gold: toInt(r.gold, 0),
        elixir: toInt(r.elixir, 0),
        dark: toInt(r.dark, 0),
        at: toInt(r.at, 0),
        skipped: r.skipped || null,
        retryable: r.retryable === true,
        error: r.error || null,
        toFortress: r.toFortress === true
      };
    }
    return base;
  }

  _lastWarFor(player, currentClan) {
    let best = null;
    let bestAt = -1;
    for (const season of this.seasons.values()) {
      if (!season.ended) continue;
      for (const m of season.matches || []) {
        if (!m.finalized) continue;
        const r = m.rewards && m.rewards[player];
        if (!r) continue;
        const side = m.aClanId === currentClan.id ? 'a'
          : (m.bClanId === currentClan.id ? 'b' : null);
        if (!side) continue;
        if ((m.finishedAt || season.endedAt || 0) <= bestAt) continue;
        bestAt = m.finishedAt || season.endedAt || 0;
        const oppClan = this._clanById(side === 'a' ? m.bClanId : m.aClanId);
        best = {
          seasonId: season.seasonId,
          outcome: r.outcome || (m.winner === 'draw' ? 'draw' : (m.winner === side ? 'win' : 'lose')),
          points: side === 'a' ? (m.pointsA || 0) : (m.pointsB || 0),
          oppPoints: side === 'b' ? (m.pointsA || 0) : (m.pointsB || 0),
          opponent: oppClan ? { name: oppClan.name, tag: oppClan.tag } : { name: 'Соперник', tag: '' },
          reward: {
            outcome: r.outcome || null,
            gems: toInt(r.gems, 0), gold: toInt(r.gold, 0),
            elixir: toInt(r.elixir, 0), dark: toInt(r.dark, 0),
            skipped: r.skipped || null, at: toInt(r.at, 0),
            toFortress: r.toFortress === true
          },
          at: toInt(m.finishedAt || season.endedAt, 0)
        };
      }
    }
    return best;
  }

  _ratingInfo(clan) {
    if (!clan) return null;
    const desc = seasonDescriptor(nowMs());
    const s = this._seasonMemory(desc.seasonId);
    const pts = new Map();
    if (s) {
      for (const m of s.matches || []) {
        pts.set(m.aClanId, (pts.get(m.aClanId) || 0) + (m.pointsA || 0));
        pts.set(m.bClanId, (pts.get(m.bClanId) || 0) + (m.pointsB || 0));
      }
    }
    const list = Array.from(this.clans.values());
    list.sort(function (a, b) {
      if ((b.rating || 0) !== (a.rating || 0)) return (b.rating || 0) - (a.rating || 0);
      const ap = pts.get(a.id) || 0;
      const bp = pts.get(b.id) || 0;
      if (bp !== ap) return bp - ap;
      if ((b.wins || 0) !== (a.wins || 0)) return (b.wins || 0) - (a.wins || 0);
      if ((a.createdAt || 0) !== (b.createdAt || 0)) return (a.createdAt || 0) - (b.createdAt || 0);
      return String(a.id || '').localeCompare(String(b.id || ''));
    });
    let rank = 0;
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === clan.id) { rank = i + 1; break; }
    }
    return { rank: rank, total: list.length, rating: clan.rating, seasonPoints: pts.get(clan.id) || 0 };
  }

  publicState(player, now, config) {
    this._prunePending(now);
    const clan = this._findClanOf(player);
    const desc = seasonDescriptor(now);
    const season = this._seasonMemory(desc.seasonId);
    const role = clan ? ((this._memberOf(clan, player) || {}).role || null) : null;
    const canManage = role === 'leader' || role === 'officer';
    const invites = [];
    if (!clan) {
      for (const c of this.clans.values()) {
        if (!Array.isArray(c.invites)) continue;
        for (const inv of c.invites) {
          if (!inv || inv.player !== player) continue;
          invites.push({
            id: inv.id,
            at: inv.at,
            clan: {
              id: c.id, name: c.name, tag: c.tag, description: c.description,
              members: c.members.length, maxMembers: MAX_MEMBERS, rating: c.rating
            }
          });
        }
      }
      invites.sort(function (a, b) { return b.at - a.at; });
    }
    let cloudRev = 0;
    let resources = null;
    let fortressInfo = {
      hasFortress: false, capacity: FORTRESS_CAP, used: 0, free: FORTRESS_CAP, garrison: []
    };
    try {
      const pk = this.cloud && typeof this.cloud.peek === 'function' ? this.cloud.peek(player) : null;
      if (pk) {
        cloudRev = Math.max(0, Math.floor(Number(pk.rev) || 0));
        const r = pk.save && isPlainObject(pk.save.resources) ? pk.save.resources : null;
        if (r) {
          resources = {
            gold: Math.max(0, Math.floor(Number(r.gold) || 0)),
            elixir: Math.max(0, Math.floor(Number(r.elixir) || 0)),
            dark: Math.max(0, Math.floor(Number(r.dark) || 0)),
            gems: Math.max(0, Math.floor(Number(r.gems) || 0))
          };
        }
        const fb = pk.save ? findFortress(pk.save) : null;
        if (fb) {
          const used = fortressGarrisonUsed(fb);
          fortressInfo = {
            hasFortress: true,
            capacity: FORTRESS_CAP,
            used: used,
            free: Math.max(0, FORTRESS_CAP - used),
            garrison: fortressGarrisonList(fb)
          };
        }
      }
    } catch (e) { /* ignore */ }
    const freeCache = new Map();
    freeCache.set(player, fortressInfo.hasFortress ? fortressInfo.free : 0);
    const freeSlotsFor = (who) => {
      if (!who) return 0;
      if (freeCache.has(who)) return freeCache.get(who);
      let free = 0;
      try {
        const pk = this.cloud && typeof this.cloud.peek === 'function' ? this.cloud.peek(who) : null;
        const fb = pk && pk.save ? findFortress(pk.save) : null;
        if (fb) free = Math.max(0, FORTRESS_CAP - fortressGarrisonUsed(fb));
      } catch (e) { free = 0; }
      freeCache.set(who, free);
      return free;
    };
    return {
      ok: true,
      now: Math.floor(now),
      cloudRev: cloudRev,
      resources: resources,
      fortress: fortressInfo,
      season: {
        seasonId: desc.seasonId,
        startsAt: desc.startsAt,
        endsAt: desc.endsAt,
        days: SEASON_DAYS,
        phase: seasonPhaseOf(desc, now),
        serverNow: Math.floor(now)
      },
      clan: clan ? this._publicClan(clan, player) : null,
      role: role,
      memberId: clan ? ((this._memberOf(clan, player) || {}).id || null) : null,
      can: {
        manage: canManage,
        editProfile: canManage,
        editName: role === 'leader',
        officers: role === 'leader',
        war: canManage,
        chat: !!clan
      },
      applications: canManage && clan ? clan.applications.map(function (a) {
        return { id: a.id, name: a.name, message: a.message, at: a.at };
      }) : [],
      invites: invites,
      chat: clan ? clan.chat.slice(-MAX_CHAT).map(function (m) {
        const kind = m.kind === 'request' ? 'request' : 'text';
        const open = kind === 'request' && m.requestOpen === true;
        return {
          id: m.id,
          name: m.name,
          role: m.role,
          text: m.text,
          at: m.at,
          kind: kind,
          mine: m.player === player,
          open: open,
          remaining: open ? freeSlotsFor(m.player) : 0
        };
      }) : [],
      rating: this._ratingInfo(clan),
      war: this._warStateFor(player, clan, now, desc, config),
      lastWar: clan ? this._lastWarFor(player, clan) : null,
      warEntered: !!(season && clan && season.entries && season.entries[clan.id]),
      cooldownUntil: this._cooldownUntil(player)
    };
  }

  /* ---------- действия ---------- */

  createClan(player, body, now, config) {
    if (this._findClanOf(player)) return { ok: false, error: 'already_in_clan' };
    const nm = validateClanName(body && body.name);
    if (!nm.ok) return nm;
    const tg = validateClanTag(body && body.tag);
    if (!tg.ok) return tg;
    const ds = validateDescription(body && body.description);
    if (!ds.ok) return ds;
    if (this.byTag.has(tg.tagKey)) return { ok: false, error: 'tag_taken', message: 'Этот тег уже занят' };
    const nameKey = names.nameKey(nm.name);
    if (this.byName.has(nameKey)) return { ok: false, error: 'name_taken', message: 'Клан с таким названием уже есть' };
    if (this._cooldownUntil(player) > now) {
      return { ok: false, error: 'cooldown', retryAt: this._cooldownUntil(player) };
    }
    const cloud = this.cloud;
    if (!cloud || typeof cloud.peek !== 'function') return { ok: false, error: 'not_configured' };
    const peek = cloud.peek(player);
    if (!peek || !isPlainObject(peek.save)) return { ok: false, error: 'not_found', message: 'Сначала создай сохранение' };
    if (this._flagged(cloud, player)) return { ok: false, error: 'flagged', message: 'Действие недоступно' };
    const th = townHallOfSave(peek.save);
    if (th < CREATE_TH) {
      return { ok: false, error: 'need_citadel', needTH: CREATE_TH, message: 'Нужна Цитадель ' + CREATE_TH };
    }
    const gems = Math.max(0, Math.floor(Number(peek.save.resources && peek.save.resources.gems) || 0));
    if (gems < CREATE_GEMS) {
      return { ok: false, error: 'need_gems', needGems: CREATE_GEMS, message: 'Нужно ' + CREATE_GEMS + ' алмазов' };
    }
    const pay = cloud.update(player, function (save) {
      if (!isPlainObject(save.resources)) save.resources = {};
      const have = Math.max(0, Math.floor(Number(save.resources.gems) || 0));
      if (have < CREATE_GEMS) return { ok: false, error: 'need_gems', message: 'Нужно ' + CREATE_GEMS + ' алмазов' };
      save.resources.gems = have - CREATE_GEMS;
      return { ok: true };
    });
    if (!pay || pay.ok !== true) {
      return pay && pay.error ? pay : { ok: false, error: 'payment_failed' };
    }
    const clan = cleanClanRecord({
      version: VERSION,
      id: this._newClanId(),
      name: nm.name,
      tag: tg.tag,
      nameKey: nameKey,
      tagKey: tg.tagKey,
      description: ds.text,
      joinMode: 'applications',
      createdAt: Math.floor(now),
      updatedAt: Math.floor(now),
      rating: RATING_START,
      wars: 0, wins: 0, losses: 0,
      members: [{
        id: 'm_' + crypto.randomBytes(4).toString('hex'),
        player: player,
        name: this._nowName(cloud, player, 'Лидер'),
        role: 'leader',
        joinedAt: Math.floor(now),
        lastChatAt: 0,
        lastRequestAt: 0
      }],
      applications: [],
      chat: [],
      history: []
    });
    try {
      this._saveClan(clan);
    } catch (e) {
      /* Возвращаем алмазы, если запись клана не удалась. */
      try {
        cloud.update(player, function (save) {
          if (!isPlainObject(save.resources)) save.resources = {};
          save.resources.gems = Math.max(0, Math.floor(Number(save.resources.gems) || 0)) + CREATE_GEMS;
          return { ok: true };
        });
      } catch (e2) { /* ignore */ }
      return { ok: false, error: 'write_failed' };
    }
    this.clans.set(clan.id, clan);
    this._indexClan(clan);
    return { ok: true, clanId: clan.id };
  }

  applyToClan(player, body, now, config) {
    if (this._findClanOf(player)) return { ok: false, error: 'already_in_clan' };
    if (this._prunePending(now)) { /* очистили истёкшие заявки/приглашения */ }
    const clanId = String((body && body.clanId) || '');
    const clan = this._clanById(clanId);
    if (!clan) return { ok: false, error: 'not_found' };
    if (clan.members.length >= MAX_MEMBERS) return { ok: false, error: 'clan_full' };
    const cooling = this._cooldownUntil(player);
    if (cooling > now) return { ok: false, error: 'cooldown', retryAt: cooling };
    const cloud = this.cloud;
    if (this._flagged(cloud, player)) return { ok: false, error: 'flagged' };
    const msg = validateApplyMessage(body && body.message);
    if (!msg.ok) return msg;
    /* Не больше 3 активных заявок от игрока и одна в конкретный клан. */
    let totalApps = 0;
    for (const c of this.clans.values()) {
      for (const a of c.applications) {
        if (a.player !== player) continue;
        if (c.id === clan.id) return { ok: false, error: 'already_applied' };
        totalApps += 1;
      }
    }
    if (totalApps >= MAX_PLAYER_APPLICATIONS) {
      return { ok: false, error: 'too_many_applications', max: MAX_PLAYER_APPLICATIONS };
    }
    if (clan.applications.length >= MAX_APPLICATIONS) {
      return { ok: false, error: 'applications_full' };
    }
    const app = {
      id: this._newAppId(clan),
      player: player,
      name: this._nowName(cloud, player, 'Игрок'),
      message: msg.text,
      at: Math.floor(now)
    };
    clan.applications.push(app);
    clan.updatedAt = Math.floor(now);
    this._saveClan(clan);
    return { ok: true, applicationId: app.id };
  }

  _removePlayerApplications(player, exceptClanId, now) {
    const t = Number.isFinite(Number(now)) ? Number(now) : nowMs();
    for (const c of this.clans.values()) {
      if (c.id === exceptClanId) continue;
      const before = c.applications.length;
      c.applications = c.applications.filter(function (a) { return a.player !== player; });
      if (c.applications.length !== before) {
        c.updatedAt = Math.floor(t);
        this._saveClan(c);
      }
    }
  }

  invitePlayer(player, body, now) {
    const clan = this._findClanOf(player);
    if (!clan) return { ok: false, error: 'not_in_clan' };
    const me = this._memberOf(clan, player);
    if (!me || (me.role !== 'leader' && me.role !== 'officer')) return { ok: false, error: 'not_officer' };
    if (this._pruneClanPending(clan, now)) {
      clan.updatedAt = Math.floor(now);
      this._saveClan(clan);
    }
    const targetNameRaw = cleanLine(body && body.name);
    const vn = names.validateName(targetNameRaw);
    if (!vn.ok) return { ok: false, error: 'bad_name', message: 'Введите точное имя игрока' };
    const target = this.cloud && typeof this.cloud.findPlayerByName === 'function'
      ? this.cloud.findPlayerByName(vn.name) : '';
    if (!target) return { ok: false, error: 'player_not_found', message: 'Игрок с таким именем не найден' };
    if (target === player) return { ok: false, error: 'bad_target' };
    if (this._findClanOf(target)) return { ok: false, error: 'player_in_clan' };
    if (this._flagged(this.cloud, target)) return { ok: false, error: 'flagged' };
    const targetCooling = this._cooldownUntil(target);
    if (targetCooling > now) return { ok: false, error: 'cooldown', retryAt: targetCooling };
    if (clan.members.length >= MAX_MEMBERS) return { ok: false, error: 'clan_full' };
    if (!Array.isArray(clan.invites)) clan.invites = [];
    if (clan.invites.some(function (i) { return i.player === target; })) {
      return { ok: false, error: 'already_invited' };
    }
    if (clan.invites.length >= 30) return { ok: false, error: 'invites_full' };
    const inv = {
      id: this._newInviteId(clan),
      player: target,
      name: this._nowName(this.cloud, target, vn.name),
      at: Math.floor(now)
    };
    clan.invites.push(inv);
    clan.updatedAt = Math.floor(now);
    this._saveClan(clan);
    return { ok: true, inviteId: inv.id };
  }

  respondInvite(player, body, now, accept) {
    const invId = String((body && body.inviteId) || '');
    if (!invId) return { ok: false, error: 'invite_not_found' };
    let foundClan = null;
    let found = null;
    for (const c of this.clans.values()) {
      if (!Array.isArray(c.invites)) continue;
      const inv = c.invites.find(function (i) { return i.id === invId && i.player === player; });
      if (inv) { foundClan = c; found = inv; break; }
    }
    if (!foundClan || !found) return { ok: false, error: 'invite_not_found' };
    if (!accept) {
      foundClan.invites = foundClan.invites.filter(function (i) { return i.id !== invId; });
      foundClan.updatedAt = Math.floor(now);
      this._saveClan(foundClan);
      return { ok: true };
    }
    if (this._findClanOf(player)) return { ok: false, error: 'already_in_clan' };
    const cooling = this._cooldownUntil(player);
    if (cooling > now) return { ok: false, error: 'cooldown', retryAt: cooling };
    if (foundClan.members.length >= MAX_MEMBERS) return { ok: false, error: 'clan_full' };
    if (this._flagged(this.cloud, player)) return { ok: false, error: 'flagged' };
    const member = {
      id: this._newMemberId(foundClan),
      player: player,
      name: this._nowName(this.cloud, player, found.name),
      role: 'member',
      joinedAt: Math.floor(now),
      lastChatAt: 0,
      lastRequestAt: 0
    };
    foundClan.members.push(member);
    this.byPlayer.set(player, foundClan.id);
    /* При любом вступлении убираем все заявки и приглашения игрока во всех кланах. */
    this._removePlayerPendingAll(player, null, now);
    foundClan.updatedAt = Math.floor(now);
    this._saveClan(foundClan);
    return { ok: true, clanId: foundClan.id };
  }

  acceptApplication(player, body, now) {
    const clan = this._findClanOf(player);
    if (!clan) return { ok: false, error: 'not_in_clan' };
    const me = this._memberOf(clan, player);
    if (!me || (me.role !== 'leader' && me.role !== 'officer')) return { ok: false, error: 'not_officer' };
    if (this._pruneClanPending(clan, now)) {
      clan.updatedAt = Math.floor(now);
      this._saveClan(clan);
    }
    const appId = String((body && body.applicationId) || '');
    const app = clan.applications.find(function (a) { return a.id === appId; });
    if (!app) return { ok: false, error: 'application_not_found' };
    if (clan.members.length >= MAX_MEMBERS) return { ok: false, error: 'clan_full' };
    const targetClan = this._findClanOf(app.player);
    if (targetClan && targetClan.id !== clan.id) return { ok: false, error: 'player_in_clan' };
    if (!targetClan) {
      const cooling = this._cooldownUntil(app.player);
      if (cooling > now) return { ok: false, error: 'cooldown', retryAt: cooling };
      if (this._flagged(this.cloud, app.player)) {
        return { ok: false, error: 'flagged' };
      }
      const member = {
        id: this._newMemberId(clan),
        player: app.player,
        name: this._nowName(this.cloud, app.player, app.name),
        role: 'member',
        joinedAt: Math.floor(now),
        lastChatAt: 0,
        lastRequestAt: 0
      };
      clan.members.push(member);
      this.byPlayer.set(app.player, clan.id);
    }
    clan.applications = clan.applications.filter(function (a) { return a.id !== appId; });
    /* При вступлении чистим все заявки и приглашения игрока во всех кланах. */
    this._removePlayerPendingAll(app.player, null, now);
    clan.updatedAt = Math.floor(now);
    this._saveClan(clan);
    return { ok: true };
  }

  rejectApplication(player, body, now) {
    const clan = this._findClanOf(player);
    if (!clan) return { ok: false, error: 'not_in_clan' };
    const me = this._memberOf(clan, player);
    if (!me || (me.role !== 'leader' && me.role !== 'officer')) return { ok: false, error: 'not_officer' };
    const appId = String((body && body.applicationId) || '');
    const before = clan.applications.length;
    clan.applications = clan.applications.filter(function (a) { return a.id !== appId; });
    if (clan.applications.length === before) return { ok: false, error: 'application_not_found' };
    clan.updatedAt = Math.floor(now);
    this._saveClan(clan);
    return { ok: true };
  }

  leaveClan(player, now) {
    const clan = this._findClanOf(player);
    if (!clan) return { ok: false, error: 'not_in_clan' };
    if (this._warActiveForClan(clan, now)) return { ok: false, error: 'war_active', message: 'Нельзя выйти из клана во время войны' };
    const me = this._memberOf(clan, player);
    if (!me) return { ok: false, error: 'not_in_clan' };
    if (me.role === 'leader') return { ok: false, error: 'leader_cannot_leave' };
    clan.members = clan.members.filter(function (m) { return m.player !== player; });
    this.byPlayer.delete(player);
    this._removeFromWaitingWar(clan, me.id, now);
    this._closeOpenReinforceRequests(clan, player, now);
    this._removePlayerPendingAll(player, null, now);
    clan.updatedAt = Math.floor(now);
    this._saveClan(clan);
    this._setCooldown(player, now + LEAVE_COOLDOWN_MS, now);
    return { ok: true };
  }

  kickMember(player, body, now) {
    const clan = this._findClanOf(player);
    if (!clan) return { ok: false, error: 'not_in_clan' };
    const me = this._memberOf(clan, player);
    if (!me || (me.role !== 'leader' && me.role !== 'officer')) return { ok: false, error: 'not_officer' };
    if (this._warActiveForClan(clan, now)) return { ok: false, error: 'war_active', message: 'Нельзя исключать участников во время войны' };
    const memberId = String((body && body.memberId) || '');
    const target = clan.members.find(function (m) { return m.id === memberId; });
    if (!target) return { ok: false, error: 'member_not_found' };
    if (target.player === player) return { ok: false, error: 'cannot_kick_self' };
    if (target.role === 'leader') return { ok: false, error: 'cannot_kick_leader' };
    if (me.role === 'officer' && target.role !== 'member') return { ok: false, error: 'not_allowed' };
    clan.members = clan.members.filter(function (m) { return m.id !== memberId; });
    this.byPlayer.delete(target.player);
    this._removeFromWaitingWar(clan, memberId, now);
    this._closeOpenReinforceRequests(clan, target.player, now);
    this._removePlayerPendingAll(target.player, null, now);
    clan.updatedAt = Math.floor(now);
    this._saveClan(clan);
    this._setCooldown(target.player, now + LEAVE_COOLDOWN_MS, now);
    return { ok: true };
  }

  setRole(player, body, now) {
    const clan = this._findClanOf(player);
    if (!clan) return { ok: false, error: 'not_in_clan' };
    const me = this._memberOf(clan, player);
    if (!me || me.role !== 'leader') return { ok: false, error: 'not_leader' };
    const memberId = String((body && body.memberId) || '');
    const role = (body && body.role) === 'officer' ? 'officer' : (body && body.role === 'member' ? 'member' : '');
    if (!role) return { ok: false, error: 'bad_role' };
    const target = clan.members.find(function (m) { return m.id === memberId; });
    if (!target) return { ok: false, error: 'member_not_found' };
    if (target.role === 'leader') return { ok: false, error: 'cannot_change_leader' };
    if (role === 'officer' && clan.members.filter(function (m) { return m.role === 'officer'; }).length >= MAX_OFFICERS) {
      return { ok: false, error: 'officers_full', max: MAX_OFFICERS };
    }
    target.role = role;
    clan.updatedAt = Math.floor(now);
    this._saveClan(clan);
    return { ok: true };
  }

  transferLeadership(player, body, now) {
    const clan = this._findClanOf(player);
    if (!clan) return { ok: false, error: 'not_in_clan' };
    const me = this._memberOf(clan, player);
    if (!me || me.role !== 'leader') return { ok: false, error: 'not_leader' };
    const memberId = String((body && body.memberId) || '');
    const target = clan.members.find(function (m) { return m.id === memberId; });
    if (!target) return { ok: false, error: 'member_not_found' };
    if (target.player === player) return { ok: false, error: 'bad_target' };
    const remainingOfficers = clan.members.filter(function (m) {
      return m !== me && m !== target && m.role === 'officer';
    }).length;
    target.role = 'leader';
    /* Старый лидер становится офицером, только если лимит офицеров не превышен. */
    me.role = (remainingOfficers + 1) <= MAX_OFFICERS ? 'officer' : 'member';
    clan.updatedAt = Math.floor(now);
    this._saveClan(clan);
    return { ok: true };
  }

  disbandClan(player, now) {
    const clan = this._findClanOf(player);
    if (!clan) return { ok: false, error: 'not_in_clan' };
    const me = this._memberOf(clan, player);
    if (!me || me.role !== 'leader') return { ok: false, error: 'not_leader' };
    if (this._warActiveForClan(clan, now)) return { ok: false, error: 'war_active', message: 'Нельзя распустить клан во время войны' };
    const leavingPlayers = clan.members.map(function (m) { return m.player; }).filter(Boolean);
    for (const m of clan.members) if (m.player) this.byPlayer.delete(m.player);
    this._unindexClan(clan);
    this.clans.delete(clan.id);
    this._removeClanFile(clan.id);
    /* Чистим приглашения/заявки участников в оставшихся кланах. */
    for (const p of leavingPlayers) this._removePlayerPendingAll(p, null, now);
    /* Убираем клан из ожидающих записей сезона; прочие матчи с кланом позже
       будут помечены voided при финализации (клан отсутствует). */
    for (const s of this.seasons.values()) {
      let changed = false;
      if (s.entries && s.entries[clan.id]) {
        delete s.entries[clan.id];
        changed = true;
      }
      for (const m of s.matches || []) {
        if (!m || m.finalized || m.voided) continue;
        if (m.aClanId === clan.id || m.bClanId === clan.id) {
          if (this._markMatchVoid(m, now)) changed = true;
        }
      }
      if (changed) this._saveSeason(s);
    }
    return { ok: true };
  }

  updateSettings(player, body, now) {
    const clan = this._findClanOf(player);
    if (!clan) return { ok: false, error: 'not_in_clan' };
    const me = this._memberOf(clan, player);
    if (!me || (me.role !== 'leader' && me.role !== 'officer')) return { ok: false, error: 'not_officer' };
    const hasDesc = !!(body && body.description != null);
    const hasName = !!(body && body.name != null);
    const hasTag = !!(body && body.tag != null);
    if (hasName || hasTag) {
      if (me.role !== 'leader') return { ok: false, error: 'not_leader' };
    }
    let newDesc = null;
    if (hasDesc) {
      const ds = validateDescription(body.description);
      if (!ds.ok) return ds;
      newDesc = ds.text;
    }
    let newName = null, newNameKey = null, newTag = null, newTagKey = null;
    if (hasName) {
      const nm = validateClanName(body.name);
      if (!nm.ok) return nm;
      newName = nm.name;
      newNameKey = names.nameKey(nm.name);
    }
    if (hasTag) {
      const tg = validateClanTag(body.tag);
      if (!tg.ok) return tg;
      newTag = tg.tag;
      newTagKey = tg.tagKey;
    }
    const nameKeyChanged = hasName && newNameKey !== clan.nameKey;
    const tagKeyChanged = hasTag && newTagKey !== clan.tagKey;
    const profileChanged = nameKeyChanged || tagKeyChanged;
    if (hasName && nameKeyChanged && this.byName.has(newNameKey) && this.byName.get(newNameKey) !== clan.id) {
      return { ok: false, error: 'name_taken', message: 'Клан с таким названием уже есть' };
    }
    if (hasTag && tagKeyChanged && this.byTag.has(newTagKey) && this.byTag.get(newTagKey) !== clan.id) {
      return { ok: false, error: 'tag_taken', message: 'Этот тег уже занят' };
    }
    if (profileChanged && clan.profileChangedAt && now - clan.profileChangedAt < 7 * DAY_MS) {
      return { ok: false, error: 'profile_cooldown', retryAt: clan.profileChangedAt + 7 * DAY_MS };
    }
    /* Все проверки пройдены — применяем изменения атомарно. */
    const snap = {
      description: clan.description,
      name: clan.name,
      nameKey: clan.nameKey,
      tag: clan.tag,
      tagKey: clan.tagKey,
      profileChangedAt: clan.profileChangedAt,
      updatedAt: clan.updatedAt
    };
    let changed = false;
    if (hasDesc && clan.description !== newDesc) { clan.description = newDesc; changed = true; }
    if (hasName && (clan.name !== newName || clan.nameKey !== newNameKey)) {
      const oldKey = clan.nameKey;
      clan.name = newName;
      clan.nameKey = newNameKey;
      if (oldKey !== newNameKey) {
        if (this.byName.get(oldKey) === clan.id) this.byName.delete(oldKey);
        this.byName.set(newNameKey, clan.id);
      }
      changed = true;
    }
    if (hasTag && (clan.tag !== newTag || clan.tagKey !== newTagKey)) {
      const oldKey = clan.tagKey;
      clan.tag = newTag;
      clan.tagKey = newTagKey;
      if (oldKey !== newTagKey) {
        if (this.byTag.get(oldKey) === clan.id) this.byTag.delete(oldKey);
        this.byTag.set(newTagKey, clan.id);
      }
      changed = true;
    }
    if (profileChanged) {
      clan.profileChangedAt = Math.floor(now);
      changed = true;
    }
    if (changed) {
      clan.updatedAt = Math.floor(now);
      try {
        this._saveClan(clan);
      } catch (e) {
        if (clan.nameKey !== snap.nameKey) {
          if (this.byName.get(clan.nameKey) === clan.id) this.byName.delete(clan.nameKey);
          this.byName.set(snap.nameKey, clan.id);
        }
        if (clan.tagKey !== snap.tagKey) {
          if (this.byTag.get(clan.tagKey) === clan.id) this.byTag.delete(clan.tagKey);
          this.byTag.set(snap.tagKey, clan.id);
        }
        clan.description = snap.description;
        clan.name = snap.name;
        clan.nameKey = snap.nameKey;
        clan.tag = snap.tag;
        clan.tagKey = snap.tagKey;
        clan.profileChangedAt = snap.profileChangedAt;
        clan.updatedAt = snap.updatedAt;
        logErr('updateSettings save failed: ' + (e && e.message ? e.message : String(e)));
        return { ok: false, error: 'write_failed' };
      }
    }
    return { ok: true, changed: changed };
  }

  sendChat(player, body, now) {
    const clan = this._findClanOf(player);
    if (!clan) return { ok: false, error: 'not_in_clan' };
    const me = this._memberOf(clan, player);
    if (!me) return { ok: false, error: 'not_in_clan' };
    const val = validateChatText(body && body.text);
    if (!val.ok) return val;
    if (me.lastChatAt && now - me.lastChatAt < CHAT_COOLDOWN_MS) {
      return { ok: false, error: 'chat_cooldown', retryIn: CHAT_COOLDOWN_MS - (now - me.lastChatAt) };
    }
    me.lastChatAt = Math.floor(now);
    me.name = this._nowName(this.cloud, player, me.name);
    const msg = {
      id: this._newMessageId(clan),
      player: player,
      name: me.name,
      role: me.role,
      text: val.text,
      at: Math.floor(now)
    };
    clan.chat.push(msg);
    if (clan.chat.length > MAX_CHAT) clan.chat = clan.chat.slice(-MAX_CHAT);
    clan.updatedAt = Math.floor(now);
    this._saveClan(clan);
    return { ok: true, message: { id: msg.id, name: msg.name, role: msg.role, text: msg.text, at: msg.at } };
  }

  /* ---------- подкрепления в Небесную крепость ---------- */

  requestReinforce(player, body, now) {
    const clan = this._findClanOf(player);
    if (!clan) return { ok: false, error: 'not_in_clan' };
    const me = this._memberOf(clan, player);
    if (!me) return { ok: false, error: 'not_in_clan' };
    if (this._flagged(this.cloud, player)) return { ok: false, error: 'flagged' };
    const t = Number.isFinite(Number(now)) ? Math.floor(Number(now)) : Math.floor(nowMs());
    const cloud = this.cloud;
    let pk = null;
    try { pk = cloud && typeof cloud.peek === 'function' ? cloud.peek(player) : null; } catch (e) { pk = null; }
    const fortress = pk && pk.save ? findFortress(pk.save) : null;
    if (!fortress) return { ok: false, error: 'no_fortress' };
    const used = fortressGarrisonUsed(fortress);
    if (used >= FORTRESS_CAP) return { ok: false, error: 'fortress_full', remaining: 0 };
    const openMsg = (Array.isArray(clan.chat) ? clan.chat : []).find(function (m) {
      return m && m.player === player && m.kind === 'request' && m.requestOpen === true;
    });
    if (openMsg) return { ok: false, error: 'already_requested', requestId: openMsg.id };
    const lastAt = Number(me.lastRequestAt) || 0;
    if (lastAt > 0 && t - lastAt < REINFORCE_COOLDOWN_MS) {
      return { ok: false, error: 'reinforce_cooldown', retryAt: lastAt + REINFORCE_COOLDOWN_MS };
    }
    me.lastRequestAt = t;
    me.name = this._nowName(cloud, player, me.name);
    const msg = {
      id: this._newMessageId(clan),
      player: player,
      name: me.name,
      role: me.role,
      kind: 'request',
      text: 'Просит подкрепление в Небесную крепость',
      at: t,
      requestOpen: true,
      requestClosedAt: 0
    };
    if (!Array.isArray(clan.chat)) clan.chat = [];
    clan.chat.push(msg);
    if (clan.chat.length > MAX_CHAT) clan.chat = clan.chat.slice(-MAX_CHAT);
    clan.updatedAt = t;
    this._saveClan(clan);
    return { ok: true, requestId: msg.id };
  }

  cancelReinforce(player, body, now) {
    const clan = this._findClanOf(player);
    if (!clan) return { ok: false, error: 'not_in_clan' };
    const me = this._memberOf(clan, player);
    if (!me) return { ok: false, error: 'not_in_clan' };
    const t = Number.isFinite(Number(now)) ? Math.floor(Number(now)) : Math.floor(nowMs());
    const reqId = body && body.requestId != null ? String(body.requestId) : '';
    let closed = 0;
    if (Array.isArray(clan.chat)) {
      for (const msg of clan.chat) {
        if (!msg || msg.player !== player || msg.kind !== 'request' || msg.requestOpen !== true) continue;
        if (reqId && msg.id !== reqId) continue;
        msg.requestOpen = false;
        msg.requestClosedAt = t;
        closed += 1;
      }
    }
    if (!closed) return { ok: false, error: 'request_not_found' };
    clan.updatedAt = t;
    this._saveClan(clan);
    return { ok: true, closed: closed };
  }

  donateReinforce(player, body, now) {
    const clan = this._findClanOf(player);
    if (!clan) return { ok: false, error: 'not_in_clan' };
    const me = this._memberOf(clan, player);
    if (!me) return { ok: false, error: 'not_in_clan' };
    if (this._flagged(this.cloud, player)) return { ok: false, error: 'flagged' };
    const cloud = this.cloud;
    if (!cloud || typeof cloud.update !== 'function' || typeof cloud.peek !== 'function') {
      return { ok: false, error: 'not_configured' };
    }
    const t = Number.isFinite(Number(now)) ? Math.floor(Number(now)) : Math.floor(nowMs());
    const requestId = body && body.requestId != null ? String(body.requestId) : '';
    const reqMsg = (Array.isArray(clan.chat) ? clan.chat : []).find(function (m) {
      return m && m.id === requestId && m.kind === 'request' && m.requestOpen === true;
    });
    if (!reqMsg) return { ok: false, error: 'request_not_found' };
    if (reqMsg.player === player) return { ok: false, error: 'self_donate' };
    const recipient = this._memberOf(clan, reqMsg.player);
    if (!recipient) return { ok: false, error: 'request_not_found' };
    const closeRequest = () => {
      reqMsg.requestOpen = false;
      reqMsg.requestClosedAt = t;
    };
    let recPk = null;
    try { recPk = cloud.peek(reqMsg.player); } catch (e) { recPk = null; }
    const recFortress = recPk && recPk.save ? findFortress(recPk.save) : null;
    if (!recFortress) {
      closeRequest();
      clan.updatedAt = t;
      this._saveClan(clan);
      return { ok: false, error: 'no_fortress' };
    }
    const unitId = body && typeof body.unitId === 'string' ? body.unitId : '';
    const unitDef = unitId && hasOwn(UNIT_DEFS, unitId) ? UNIT_DEFS[unitId] : null;
    if (!unitDef || unitDef.kind !== 'troop') return { ok: false, error: 'bad_unit' };
    const count = body ? body.count : undefined;
    if (typeof count !== 'number' || !Number.isFinite(count) || !Number.isInteger(count) ||
        count < 1 || count > 1000) {
      return { ok: false, error: 'bad_count' };
    }
    const housing = unitHousingOf(unitId);
    const used = fortressGarrisonUsed(recFortress);
    const free = Math.max(0, FORTRESS_CAP - used);
    if (free <= 0) {
      closeRequest();
      clan.updatedAt = t;
      this._saveClan(clan);
      return { ok: false, error: 'fortress_full', remaining: 0 };
    }
    const need = housing * count;
    if (need > free) {
      return { ok: false, error: 'fortress_full', remaining: free, maxCount: Math.floor(free / housing) };
    }
    let donorPk = null;
    try { donorPk = cloud.peek(player); } catch (e) { donorPk = null; }
    const donorSave = donorPk && isPlainObject(donorPk.save) ? donorPk.save : null;
    const donorArmy = donorSave && isPlainObject(donorSave.army) ? donorSave.army : {};
    const have = Math.max(0, Math.floor(Number(donorArmy[unitId]) || 0));
    if (!donorSave || have < count) return { ok: false, error: 'not_enough_troops' };

    const ded = cloud.update(player, function (save) {
      if (!isPlainObject(save)) return { ok: false, error: 'invalid_save' };
      if (save.army != null && !isPlainObject(save.army)) return { ok: false, error: 'invalid_save' };
      if (!isPlainObject(save.army)) save.army = {};
      const cur = Math.max(0, Math.floor(Number(save.army[unitId]) || 0));
      if (cur < count) return { ok: false, error: 'not_enough_troops' };
      const left = cur - count;
      if (left > 0) save.army[unitId] = left;
      else delete save.army[unitId];
      return { ok: true, left: left };
    });
    if (!ded || ded.ok !== true) {
      const derr = ded && ded.error;
      const allowed = ['not_found', 'invalid_save', 'not_enough_troops'];
      return { ok: false, error: allowed.indexOf(derr) >= 0 ? derr : 'reward_error' };
    }

    const addRes = cloud.update(reqMsg.player, function (save, record) {
      if (!isPlainObject(save)) return { ok: false, error: 'invalid_save' };
      if (isPlainObject(record.trust) && record.trust.suspicious === true) {
        return { ok: false, error: 'flagged' };
      }
      const rb = findFortress(save);
      if (!rb) return { ok: false, error: 'no_fortress' };
      if (!isPlainObject(rb.garrison)) rb.garrison = {};
      const usedNow = fortressGarrisonUsed(rb);
      if (usedNow + housing * count > FORTRESS_CAP) {
        return { ok: false, error: 'fortress_full', remaining: Math.max(0, FORTRESS_CAP - usedNow) };
      }
      const before = safeNonNegInt(rb.garrison[unitId], MAX_GARRISON_COUNT);
      rb.garrison[unitId] = before + count;
      return { ok: true, remaining: FORTRESS_CAP - (usedNow + housing * count) };
    });
    if (!addRes || addRes.ok !== true) {
      const rawErr = (addRes && addRes.error) || 'reward_error';
      const allowed = ['invalid_save', 'flagged', 'no_fortress', 'fortress_full', 'not_found'];
      const mapped = allowed.indexOf(rawErr) >= 0 ? rawErr : 'reward_error';
      try {
        cloud.update(player, function (save) {
          if (!isPlainObject(save)) return { ok: false, error: 'invalid_save' };
          if (!isPlainObject(save.army)) save.army = {};
          const cur = Math.max(0, Math.floor(Number(save.army[unitId]) || 0));
          save.army[unitId] = cur + count;
          return { ok: true };
        });
      } catch (e) {
        logErr('reinforce rollback failed: ' + (e && e.message ? e.message : String(e)));
      }
      if (mapped === 'no_fortress') {
        closeRequest();
        clan.updatedAt = t;
        try { this._saveClan(clan); } catch (e) { logErr('save clan failed: ' + (e && e.message ? e.message : String(e))); }
      }
      const out = { ok: false, error: mapped };
      if (mapped === 'fortress_full' && addRes && addRes.remaining != null) {
        out.remaining = Math.max(0, Math.floor(Number(addRes.remaining) || 0));
      }
      return out;
    }

    const remRaw = addRes.result ? Number(addRes.result.remaining) : NaN;
    const remainingAfter = Number.isFinite(remRaw) ? Math.max(0, Math.floor(remRaw)) : 0;
    if (remainingAfter <= 0) closeRequest();
    clan.updatedAt = t;
    this._saveClan(clan);
    return {
      ok: true,
      donated: { unitId: unitId, count: count, housing: need },
      remaining: remainingAfter,
      requestOpen: remainingAfter > 0
    };
  }

  /* ---------- война ---------- */

  _markMatchVoid(match, now) {
    if (!match) return false;
    let changed = false;
    if (match.voided !== true) { match.voided = true; changed = true; }
    if (match.finalized !== true) { match.finalized = true; changed = true; }
    if (!match.finishedAt) { match.finishedAt = Math.floor(now); changed = true; }
    if (match.winner != null) { match.winner = null; changed = true; }
    return changed;
  }

  _warActiveForClan(clan, now) {
    const desc = seasonDescriptor(now);
    if (now >= desc.endsAt) return false;
    const season = this._seasonMemory(desc.seasonId);
    if (!season) return false;
    const entry = season.entries && season.entries[clan.id];
    if (!entry || !entry.matchId) return false;
    const match = (season.matches || []).find(function (m) { return m.id === entry.matchId; });
    return !!(match && !match.finalized && !match.voided);
  }

  _removeFromWaitingWar(clan, memberId, now) {
    const desc = seasonDescriptor(now);
    const season = this._seasonMemory(desc.seasonId);
    if (!season) return;
    const entry = season.entries && season.entries[clan.id];
    if (!entry || entry.matchId) return;
    let changed = false;
    if (Array.isArray(entry.roster)) {
      const before = entry.roster.length;
      entry.roster = entry.roster.filter(function (r) { return r.memberId !== memberId; });
      if (entry.roster.length !== before) changed = true;
    }
    if (entry.roster && entry.roster.length === 0) {
      delete season.entries[clan.id];
      changed = true;
    }
    if (changed) this._saveSeason(season);
  }

  _createMatch(season, desc, entryA, entryB, now, config) {
    const clanA = this._clanById(entryA.clanId);
    const clanB = this._clanById(entryB.clanId);
    if (!clanA || !clanB) return null;
    const buildSide = (entry) => {
      const mirrors = [];
      const roster = [];
      for (const rp of entry.roster || []) {
        if (!rp || !validPlayerKey(rp.player)) continue;
        let rec = null;
        try { rec = this.cloud && typeof this.cloud.peek === 'function' ? this.cloud.peek(rp.player) : null; } catch (e) { rec = null; }
        if (!rec || !rec.save) continue;
        if (this._flagged(this.cloud, rp.player)) continue;
        const snap = mirrorSnapshot(rec, now, config);
        if (!snap) continue;
        const mirrorId = 'd_' + crypto.randomBytes(5).toString('hex');
        mirrors.push(Object.assign({ mirrorId: mirrorId, player: rp.player, pointsConceded: 0 }, snap));
        roster.push({ memberId: rp.memberId, player: rp.player, name: snap.name || rp.name || 'Игрок', mirrorId: mirrorId });
      }
      return { mirrors: mirrors, roster: roster };
    };
    const sideA = buildSide(entryA);
    const sideB = buildSide(entryB);
    /* Фиксируем фактический состав после отсева непригодных зеркал. */
    entryA.roster = sideA.roster.map(function (r) {
      return { memberId: r.memberId, player: r.player, name: r.name };
    });
    entryB.roster = sideB.roster.map(function (r) {
      return { memberId: r.memberId, player: r.player, name: r.name };
    });
    if (!sideA.mirrors.length || !sideB.mirrors.length) return null;
    const match = {
      id: 'w_' + crypto.randomBytes(4).toString('hex'),
      aClanId: clanA.id,
      bClanId: clanB.id,
      startedAt: Math.floor(now),
      finishedAt: 0,
      finalized: false,
      winner: null,
      voided: false,
      pointsA: 0,
      pointsB: 0,
      rosters: { a: sideA.roster, b: sideB.roster },
      mirrors: { a: sideA.mirrors, b: sideB.mirrors },
      participants: Object.create(null),
      attackIds: Object.create(null),
      tickets: Object.create(null),
      mirrorDay: Object.create(null),
      log: [],
      rewards: Object.create(null)
    };
    for (const side of ['a', 'b']) {
      for (const rp of match.rosters[side]) {
        if (!rp.player) continue;
        match.participants[rp.player] = {
          side: side,
          clanId: side === 'a' ? clanA.id : clanB.id,
          attacks: 0, points: 0, wins: 0, stars: 0,
          day: '', dayCount: 0, pairDays: Object.create(null)
        };
      }
    }
    season.matchSeq = (season.matchSeq || 0) + 1;
    season.matches.push(match);
    entryA.matchId = match.id;
    entryB.matchId = match.id;
    return match;
  }

  enterWar(player, body, now, config) {
    if (config && config.clanWarDisabled) return { ok: false, error: 'war_disabled' };
    const clan = this._findClanOf(player);
    if (!clan) return { ok: false, error: 'not_in_clan' };
    const me = this._memberOf(clan, player);
    if (!me || (me.role !== 'leader' && me.role !== 'officer')) return { ok: false, error: 'not_officer' };
    const desc = seasonDescriptor(now);
    if (now >= desc.endsAt) return { ok: false, error: 'season_ended' };
    if (this._warActiveForClan(clan, now)) return { ok: false, error: 'already_in_war' };
    const rawRoster = body && Array.isArray(body.roster) ? body.roster : [];
    if (!rawRoster.length) return { ok: false, error: 'empty_roster', message: 'Выбери хотя бы одного участника' };
    if (rawRoster.length > MAX_WAR_ROSTER) {
      return { ok: false, error: 'roster_too_large', max: MAX_WAR_ROSTER, message: 'В войне участвует до ' + MAX_WAR_ROSTER + ' игроков' };
    }
    const seen = new Set();
    const roster = [];
    for (const rawId of rawRoster) {
      if (typeof rawId !== 'string' || seen.has(rawId)) continue;
      seen.add(rawId);
      const member = clan.members.find(function (m) { return m.id === rawId; });
      if (!member) continue;
      if (this._flagged(this.cloud, member.player)) {
        return { ok: false, error: 'member_unavailable', message: 'Один из выбранных игроков недоступен' };
      }
      let rec = null;
      try { rec = this.cloud && typeof this.cloud.peek === 'function' ? this.cloud.peek(member.player) : null; } catch (e) { rec = null; }
      if (!rec || !rec.save || !mirrorSnapshot(rec, now, config)) {
        return { ok: false, error: 'member_unavailable', message: 'У одного из выбранных игроков нет базы для зеркала' };
      }
      roster.push({ memberId: member.id, player: member.player, name: member.name });
    }
    if (!roster.length) return { ok: false, error: 'empty_roster', message: 'Выбери участников войны' };

    const season = this._getOrCreateSeason(desc);
    season.entries = isPlainObject(season.entries) ? season.entries : {};
    const oldEntry = season.entries[clan.id];
    if (oldEntry && oldEntry.matchId) return { ok: false, error: 'already_in_war' };
    /* Убираем пустые/осиротевшие ожидающие записи, чтобы очередь не зависала. */
    this._pruneSeasonWaiting(season);
    const entry = {
      clanId: clan.id,
      enteredAt: Math.floor(now),
      roster: roster,
      matchId: ''
    };
    season.entries[clan.id] = entry;
    /* Ищем ожидающего соперника с близким рейтингом. */
    let candidates = [];
    for (const cid of Object.keys(season.entries)) {
      if (cid === clan.id) continue;
      const e = season.entries[cid];
      if (!e || e.matchId) continue;
      if (!Array.isArray(e.roster) || !e.roster.length) continue;
      const c = this._clanById(cid);
      if (!c) continue;
      candidates.push({ entry: e, clan: c, diff: Math.abs((c.rating || 0) - (clan.rating || 0)) });
    }
    candidates.sort(function (a, b) { return a.diff - b.diff || a.clan.createdAt - b.clan.createdAt; });
    for (const cand of candidates) {
      if (!season.entries[cand.clan.id] || season.entries[cand.clan.id].matchId) continue;
      const match = this._createMatch(season, desc, cand.entry, entry, now, config);
      if (match) {
        this._saveSeason(season);
        return { ok: true, matched: true, matchId: match.id };
      }
      /* Кандидат после отсева остался без зеркал — удаляем пустую запись. */
      if (cand.entry && (!Array.isArray(cand.entry.roster) || !cand.entry.roster.length)) {
        delete season.entries[cand.clan.id];
      }
      if (!Array.isArray(entry.roster) || !entry.roster.length) {
        delete season.entries[clan.id];
        this._saveSeason(season);
        return { ok: false, error: 'member_unavailable', message: 'У выбранных игроков нет базы для зеркала' };
      }
    }
    this._saveSeason(season);
    return { ok: true, matched: false, waiting: true };
  }

  cancelWar(player, now) {
    const clan = this._findClanOf(player);
    if (!clan) return { ok: false, error: 'not_in_clan' };
    const me = this._memberOf(clan, player);
    if (!me || (me.role !== 'leader' && me.role !== 'officer')) return { ok: false, error: 'not_officer' };
    const desc = seasonDescriptor(now);
    const season = this._seasonMemory(desc.seasonId);
    if (!season) return { ok: false, error: 'not_in_war' };
    const entry = season.entries && season.entries[clan.id];
    if (!entry) return { ok: false, error: 'not_in_war' };
    if (entry.matchId) return { ok: false, error: 'already_matched' };
    delete season.entries[clan.id];
    this._saveSeason(season);
    return { ok: true };
  }

  warTarget(player, body, now, config) {
    if (config && config.clanWarDisabled) return { ok: false, error: 'war_disabled' };
    const clan = this._findClanOf(player);
    if (!clan) return { ok: false, error: 'not_in_clan' };
    const me = this._memberOf(clan, player);
    if (!me) return { ok: false, error: 'not_in_clan' };
    if (this._flagged(this.cloud, player)) return { ok: false, error: 'flagged' };
    const desc = seasonDescriptor(now);
    if (now >= desc.endsAt) return { ok: false, error: 'season_ended' };
    const season = this._seasonMemory(desc.seasonId);
    if (!season || season.ended) return { ok: false, error: 'not_in_war' };
    const entry = season.entries && season.entries[clan.id];
    if (!entry || !entry.matchId) return { ok: false, error: 'not_in_war' };
    const match = (season.matches || []).find(function (m) { return m.id === entry.matchId; });
    if (!match || match.finalized || match.voided || match.ended) return { ok: false, error: 'not_in_war' };
    const side = match.aClanId === clan.id ? 'a' : (match.bClanId === clan.id ? 'b' : '');
    const myPart = side && match.participants && isPlainObject(match.participants) && hasOwn(match.participants, player)
      ? match.participants[player] : null;
    if (!myPart || typeof myPart !== 'object' || (myPart.side && myPart.side !== side)) {
      return { ok: false, error: 'not_in_roster', message: 'Ты не участвуешь в этой войне' };
    }
    const mirrorId = String((body && body.mirrorId) || '');
    const oppSide = side === 'a' ? 'b' : 'a';
    const mir = (match.mirrors && match.mirrors[oppSide] || []).find(function (m) { return m && m.mirrorId === mirrorId; });
    if (!mir) return { ok: false, error: 'mirror_not_found' };
    const day = dayKeyOf(now);
    const today = myPart.day === day ? (myPart.dayCount || 0) : 0;
    if (today >= WAR_ATTACKS_PER_DAY) {
      return { ok: false, error: 'attack_limit', limit: WAR_ATTACKS_PER_DAY, day: day };
    }
    const pairDays = isPlainObject(myPart.pairDays) ? myPart.pairDays : {};
    if (hasOwn(pairDays, mirrorId) && pairDays[mirrorId] === day) {
      return { ok: false, error: 'pair_limit', message: 'Это зеркало уже атаковано сегодня' };
    }
    const mirrorDay = isPlainObject(match.mirrorDay) ? match.mirrorDay : {};
    const md = hasOwn(mirrorDay, mirrorId) && isPlainObject(mirrorDay[mirrorId]) ? mirrorDay[mirrorId] : null;
    if (md && md.day === day && (md.count || 0) >= WAR_MIRROR_ATTACKS_PER_DAY) {
      return { ok: false, error: 'mirror_limit', limit: WAR_MIRROR_ATTACKS_PER_DAY };
    }
    if (!isPlainObject(match.tickets)) match.tickets = {};
    const tickets = match.tickets;
    for (const k of Object.keys(tickets)) {
      const tk = tickets[k];
      if (k !== player && (!tk || !(Number(tk.expiresAt) > now))) delete tickets[k];
    }
    const ticketId = 't_' + crypto.randomBytes(8).toString('hex');
    const expiresAt = Math.min(Math.floor(now) + TICKET_TTL_MS, desc.endsAt);
    tickets[player] = {
      id: ticketId,
      mirrorId: mirrorId,
      at: Math.floor(now),
      expiresAt: expiresAt
    };
    this._saveSeason(season);
    const opponent = {
      token: mirrorId,
      name: mir.name || 'Игрок',
      th: mir.th || 1,
      trophies: mir.trophies || 0,
      trophyOffer: 0,
      buildings: Array.isArray(mir.buildings) ? mir.buildings : [],
      heroes: Array.isArray(mir.heroes) ? mir.heroes : [],
      clanTroops: Array.isArray(mir.clanTroops) ? mir.clanTroops : [],
      resources: { gold: 0, elixir: 0, dark: 0 },
      shieldUntil: 0,
      cosmetics: mir.cosmetics || {}
    };
    return {
      ok: true,
      ticketId: ticketId,
      ticketExpiresAt: expiresAt,
      opponent: opponent,
      mirror: {
        mirrorId: mirrorId,
        name: mir.name || 'Игрок',
        th: mir.th || 1,
        trophies: mir.trophies || 0,
        seasonId: desc.seasonId,
        matchId: match.id
      }
    };
  }

  warResult(player, body, now, config) {
    if (config && config.clanWarDisabled) return { ok: false, error: 'war_disabled' };
    const clan = this._findClanOf(player);
    if (!clan) return { ok: false, error: 'not_in_clan' };
    const me = this._memberOf(clan, player);
    if (!me) return { ok: false, error: 'not_in_clan' };
    if (this._flagged(this.cloud, player)) return { ok: false, error: 'flagged' };
    const desc = seasonDescriptor(now);
    if (now >= desc.endsAt) return { ok: false, error: 'season_ended' };
    const season = this._seasonMemory(desc.seasonId);
    if (!season || season.ended) return { ok: false, error: 'not_in_war' };
    const entry = season.entries && season.entries[clan.id];
    if (!entry || !entry.matchId) return { ok: false, error: 'not_in_war' };
    const match = (season.matches || []).find(function (m) { return m.id === entry.matchId; });
    if (!match || match.finalized || match.voided || match.ended) return { ok: false, error: 'not_in_war' };
    const side = match.aClanId === clan.id ? 'a' : (match.bClanId === clan.id ? 'b' : '');
    const myPart = side && match.participants && isPlainObject(match.participants) && hasOwn(match.participants, player)
      ? match.participants[player] : null;
    if (!myPart || typeof myPart !== 'object' || (myPart.side && myPart.side !== side)) {
      return { ok: false, error: 'not_in_roster', message: 'Ты не участвуешь в этой войне' };
    }
    const attackId = String((body && body.attackId) || '');
    if (!ATTACK_ID_RE.test(attackId)) return { ok: false, error: 'bad_attack_id' };
    const mirrorId = String((body && body.mirrorId) || '');
    const pointsSelfNow = function () {
      return side === 'a' ? (match.pointsA || 0) : (match.pointsB || 0);
    };
    const pointsOppNow = function () {
      return side === 'a' ? (match.pointsB || 0) : (match.pointsA || 0);
    };

    /* Идемпотентность: повтор attackId проверяем до поиска зеркала/билета. */
    if (!isPlainObject(match.attackIds)) match.attackIds = Object.create(null);
    const attackKey = player + ':' + attackId;
    let old = null;
    let legacyKey = '';
    if (hasOwn(match.attackIds, attackKey) && match.attackIds[attackKey]) {
      old = match.attackIds[attackKey];
    } else if (hasOwn(match.attackIds, attackId) && match.attackIds[attackId] &&
               match.attackIds[attackId].player === player) {
      old = match.attackIds[attackId];
      legacyKey = attackId;
    }
    if (old) {
      if (old.player && old.player !== player) return { ok: false, error: 'bad_attack_id' };
      if (mirrorId && old.mirrorId && old.mirrorId !== mirrorId) {
        return { ok: false, error: 'attack_conflict', message: 'attackId уже использован для другого зеркала' };
      }
      if (legacyKey) {
        delete match.attackIds[legacyKey];
        match.attackIds[attackKey] = old;
        this._saveSeason(season);
      }
      const oldStars = clampInt(old.stars, 0, 3);
      const oldPoints = old.points != null ? clampInt(old.points, 0, 3) : oldStars;
      return {
        ok: true, duplicate: true,
        points: oldPoints, stars: oldStars, matchId: match.id,
        pointsSelf: pointsSelfNow(), pointsOpponent: pointsOppNow()
      };
    }

    /* Звёзды: строго целое число 0..3 (строки/NaN/дроби отклоняем). */
    const rawStars = body ? body.stars : undefined;
    if (typeof rawStars !== 'number' || !Number.isFinite(rawStars) ||
        !Number.isInteger(rawStars) || rawStars < 0 || rawStars > 3) {
      return { ok: false, error: 'bad_stars', message: 'Звёзды должны быть целым числом от 0 до 3' };
    }
    const stars = rawStars;

    /* Одноразовый серверный билет из /clan/war/target. */
    const ticketId = String((body && body.ticketId) || '');
    if (!ticketId) return { ok: false, error: 'bad_ticket', message: 'Нет билета атаки' };
    const tickets = isPlainObject(match.tickets) ? match.tickets : {};
    if (!isPlainObject(match.tickets)) match.tickets = tickets;
    const ticket = hasOwn(tickets, player) && tickets[player] && typeof tickets[player] === 'object'
      ? tickets[player] : null;
    if (!ticket || ticket.id !== ticketId) {
      return { ok: false, error: 'bad_ticket', message: 'Билет атаки недействителен' };
    }
    if (ticket.mirrorId !== mirrorId) {
      return { ok: false, error: 'bad_ticket', message: 'Билет выдан на другую цель' };
    }
    const exp = Number(ticket.expiresAt);
    if (!Number.isFinite(exp) || now > exp) {
      delete tickets[player];
      this._saveSeason(season);
      return { ok: false, error: 'ticket_expired', message: 'Билет атаки истёк' };
    }

    const oppSide = side === 'a' ? 'b' : 'a';
    const mir = (match.mirrors && match.mirrors[oppSide] || []).find(function (m) { return m && m.mirrorId === mirrorId; });
    if (!mir) {
      delete tickets[player];
      this._saveSeason(season);
      return { ok: false, error: 'mirror_not_found' };
    }

    const day = dayKeyOf(now);
    const today = myPart.day === day ? (myPart.dayCount || 0) : 0;
    if (today >= WAR_ATTACKS_PER_DAY) {
      return { ok: false, error: 'attack_limit', limit: WAR_ATTACKS_PER_DAY, day: day };
    }
    if (!isPlainObject(myPart.pairDays)) myPart.pairDays = {};
    if (hasOwn(myPart.pairDays, mirrorId) && myPart.pairDays[mirrorId] === day) {
      return { ok: false, error: 'pair_limit', message: 'Это зеркало уже атаковано сегодня' };
    }
    if (!isPlainObject(match.mirrorDay)) match.mirrorDay = {};
    const md = hasOwn(match.mirrorDay, mirrorId) && isPlainObject(match.mirrorDay[mirrorId])
      ? match.mirrorDay[mirrorId] : { day: day, count: 0 };
    if (md.day !== day) { md.day = day; md.count = 0; }
    if ((md.count || 0) >= WAR_MIRROR_ATTACKS_PER_DAY) {
      return { ok: false, error: 'mirror_limit', limit: WAR_MIRROR_ATTACKS_PER_DAY };
    }
    const points = stars;
    myPart.day = day;
    myPart.dayCount = (today || 0) + 1;
    myPart.pairDays[mirrorId] = day;
    md.count = (md.count || 0) + 1;
    match.mirrorDay[mirrorId] = md;
    myPart.attacks = (myPart.attacks || 0) + 1;
    myPart.points = (myPart.points || 0) + points;
    if (points > 0) myPart.wins = (myPart.wins || 0) + 1;
    myPart.stars = (myPart.stars || 0) + stars;
    if (side === 'a') match.pointsA = (match.pointsA || 0) + points;
    else match.pointsB = (match.pointsB || 0) + points;
    mir.pointsConceded = (mir.pointsConceded || 0) + points;
    if (!Array.isArray(match.log)) match.log = [];
    match.log.push({
      at: Math.floor(now),
      attackerName: me.name,
      defenderName: mir.name || 'Игрок',
      stars: stars,
      points: points,
      side: side,
      attackerPlayer: player,
      defenderPlayer: mir.player || ''
    });
    if (match.log.length > MAX_LOG) match.log = match.log.slice(-MAX_LOG);
    match.attackIds[attackKey] = {
      at: Math.floor(now), stars: stars, player: player,
      mirrorId: mirrorId, points: points
    };
    delete tickets[player];
    const ids = Object.keys(match.attackIds);
    if (ids.length > MAX_ATTACK_IDS) {
      ids.sort(function (a, b) {
        return ((match.attackIds[a] && match.attackIds[a].at) || 0) - ((match.attackIds[b] && match.attackIds[b].at) || 0);
      });
      for (let i = 0; i < ids.length - MAX_ATTACK_IDS; i++) delete match.attackIds[ids[i]];
    }
    this._saveSeason(season);
    return {
      ok: true,
      duplicate: false,
      points: points,
      stars: stars,
      matchId: match.id,
      pointsSelf: side === 'a' ? match.pointsA : match.pointsB,
      pointsOpponent: side === 'a' ? match.pointsB : match.pointsA
    };
  }

  /* ---------- рейтинг/список ---------- */

  listClans(query, limit, now, config) {
    this.finalizeDue(now);
    const q = cleanLine(query || '').toLowerCase();
    const lim = clampInt(limit, 1, 50);
    let list = Array.from(this.clans.values());
    if (q) {
      list = list.filter(function (c) {
        return c.name.toLowerCase().indexOf(q) >= 0 || c.tag.toLowerCase().indexOf(q) >= 0;
      });
    }
    list.sort(compareRatingClans);
    return {
      ok: true,
      now: Math.floor(now),
      clans: list.slice(0, lim).map(function (c) { return publicClanSummary(c, this, now); }, this)
    };
  }

  rating(limit, seasonId, now, config) {
    this.finalizeDue(now);
    const lim = clampInt(limit, 1, 50);
    const desc = seasonDescriptor(now);
    const sid = typeof seasonId === 'string' && this.seasons.has(seasonId) ? seasonId : desc.seasonId;
    const season = this._seasonMemory(sid);
    const pts = new Map();
    if (season) {
      for (const m of season.matches || []) {
        pts.set(m.aClanId, (pts.get(m.aClanId) || 0) + (m.pointsA || 0));
        pts.set(m.bClanId, (pts.get(m.bClanId) || 0) + (m.pointsB || 0));
      }
    }
    const createdMap = new Map();
    const list = Array.from(this.clans.values()).map(function (c) {
      createdMap.set(c.id, c.createdAt || 0);
      return {
        id: c.id, name: c.name, tag: c.tag, description: c.description,
        members: c.members.length, maxMembers: MAX_MEMBERS,
        rating: c.rating, wars: c.wars, wins: c.wins, losses: c.losses,
        points: pts.get(c.id) || 0,
        inWar: !!(season && season.entries && season.entries[c.id] && season.entries[c.id].matchId && !season.ended)
      };
    });
    list.sort(function (a, b) {
      if (b.rating !== a.rating) return b.rating - a.rating;
      if (b.points !== a.points) return b.points - a.points;
      if (b.wins !== a.wins) return b.wins - a.wins;
      const ac = createdMap.get(a.id) || 0;
      const bc = createdMap.get(b.id) || 0;
      if (ac !== bc) return ac - bc;
      return a.name.localeCompare(b.name);
    });
    return {
      ok: true,
      now: Math.floor(now),
      seasonId: sid,
      seasonStartsAt: season ? season.startsAt : desc.startsAt,
      seasonEndsAt: season ? season.endsAt : desc.endsAt,
      updatedAt: new Date(Math.floor(now)).toISOString(),
      clans: list.slice(0, lim).map(function (c, i) {
        return Object.assign({ rank: i + 1 }, c);
      })
    };
  }

  /* ---------- удаление данных игрока ---------- */

  removePlayer(player, now) {
    const p = String(player || '');
    const t = Number.isFinite(Number(now)) ? Number(now) : nowMs();
    if (!validPlayerKey(p)) return { ok: true, changed: false };
    let changedAny = false;
    const removedClanIds = new Set();
    /* Чистим игрока во всех кланах (идемпотентно, даже если он уже не в клане). */
    for (const clan of Array.from(this.clans.values())) {
      const mem = this._memberOf(clan, p);
      const hadApp = Array.isArray(clan.applications) && clan.applications.some(function (a) { return a && a.player === p; });
      const hadInv = Array.isArray(clan.invites) && clan.invites.some(function (i) { return i && i.player === p; });
      const hadChat = Array.isArray(clan.chat) && clan.chat.some(function (m) { return m && m.player === p; });
      if (!mem && !hadApp && !hadInv && !hadChat) continue;
      changedAny = true;
      const wasLeader = !!(mem && mem.role === 'leader');
      if (mem) {
        clan.members = clan.members.filter(function (m) { return m.player !== p; });
        this.byPlayer.delete(p);
        if (wasLeader || !clan.members.some(function (m) { return m.role === 'leader'; })) {
          const next = clan.members.find(function (m) { return m.role === 'officer'; }) ||
            clan.members.find(function (m) { return m.role === 'member'; }) || null;
          if (next) {
            for (const m of clan.members) if (m.role === 'leader') m.role = 'member';
            next.role = 'leader';
          }
        }
      }
      if (hadApp) clan.applications = clan.applications.filter(function (a) { return !a || a.player !== p; });
      if (hadInv) clan.invites = clan.invites.filter(function (i) { return !i || i.player !== p; });
      if (hadChat) {
        for (const msg of clan.chat) {
          if (msg && msg.player === p) {
            if (msg.kind === 'request') {
              if (msg.requestOpen === true || !msg.requestClosedAt) {
                msg.requestClosedAt = msg.requestClosedAt || Math.floor(t);
              }
              msg.requestOpen = false;
            }
            msg.player = '';
            msg.name = 'Игрок';
          }
        }
      }
      if (!clan.members.length) {
        this._unindexClan(clan);
        this.clans.delete(clan.id);
        this._removeClanFile(clan.id);
        removedClanIds.add(clan.id);
      } else {
        clan.updatedAt = Math.floor(t);
        this._saveClan(clan);
      }
    }
    /* Чистим участие в сезонах/зеркалах/наградах и обезличиваем логи. */
    for (const s of this.seasons.values()) {
      let changed = false;
      if (isPlainObject(s.entries)) {
        for (const cid of Object.keys(s.entries)) {
          const e = s.entries[cid];
          if (removedClanIds.has(cid)) {
            delete s.entries[cid];
            changed = true;
            continue;
          }
          if (!e || !Array.isArray(e.roster)) continue;
          const before = e.roster.length;
          e.roster = e.roster.filter(function (r) { return !r || r.player !== p; });
          if (e.roster.length !== before) changed = true;
          if (!e.matchId && e.roster.length === 0) {
            delete s.entries[cid];
            changed = true;
          }
        }
      }
      for (const m of s.matches || []) {
        if (!m) continue;
        for (const side of ['a', 'b']) {
          const rlist = m.rosters && m.rosters[side];
          if (Array.isArray(rlist)) {
            const before = rlist.length;
            m.rosters[side] = rlist.filter(function (r) { return !r || r.player !== p; });
            if (m.rosters[side].length !== before) changed = true;
          }
          const mlist = m.mirrors && m.mirrors[side];
          if (Array.isArray(mlist)) {
            const before2 = mlist.length;
            m.mirrors[side] = mlist.filter(function (mir) { return !mir || mir.player !== p; });
            if (m.mirrors[side].length !== before2) changed = true;
          }
        }
        if (m.participants && isPlainObject(m.participants) && hasOwn(m.participants, p)) {
          delete m.participants[p];
          changed = true;
        }
        if (m.rewards && isPlainObject(m.rewards) && hasOwn(m.rewards, p)) {
          delete m.rewards[p];
          changed = true;
        }
        if (m.tickets && isPlainObject(m.tickets) && hasOwn(m.tickets, p)) {
          delete m.tickets[p];
          changed = true;
        }
        if (m.attackIds && isPlainObject(m.attackIds)) {
          for (const k of Object.keys(m.attackIds)) {
            const v = m.attackIds[k];
            if ((v && v.player === p) || k.indexOf(p + ':') === 0) {
              delete m.attackIds[k];
              changed = true;
            }
          }
        }
        if (Array.isArray(m.log)) {
          for (const e of m.log) {
            if (e && e.attackerPlayer === p) { e.attackerName = 'Игрок'; delete e.attackerPlayer; changed = true; }
            if (e && e.defenderPlayer === p) { e.defenderName = 'Игрок'; delete e.defenderPlayer; changed = true; }
          }
        }
        /* Если в активном матче у стороны не осталось зеркал/ростера или
           клан исчез — матч не состоялся (voided). */
        if (!m.finalized && !m.voided) {
          const clanA = this._clanById(m.aClanId);
          const clanB = this._clanById(m.bClanId);
          const rosterA = m.rosters && Array.isArray(m.rosters.a) ? m.rosters.a : [];
          const rosterB = m.rosters && Array.isArray(m.rosters.b) ? m.rosters.b : [];
          const mirA = m.mirrors && Array.isArray(m.mirrors.a) ? m.mirrors.a : [];
          const mirB = m.mirrors && Array.isArray(m.mirrors.b) ? m.mirrors.b : [];
          if (!clanA || !clanB || !rosterA.length || !rosterB.length || !mirA.length || !mirB.length) {
            if (this._markMatchVoid(m, t)) changed = true;
          }
        }
      }
      if (changed) this._saveSeason(s);
    }
    /* meta.json: удаляем кулдаун игрока и подчищаем истёкшие. */
    let metaChanged = false;
    if (this.meta && isPlainObject(this.meta.cooldowns) && hasOwn(this.meta.cooldowns, p)) {
      delete this.meta.cooldowns[p];
      metaChanged = true;
    }
    if (metaChanged) this._saveMeta();
    return { ok: true, changed: changedAny };
  }
}

function configWarDisabled(config) {
  return !!(config && config.clanWarDisabled);
}

/* ------------------------------------------------------------------ */
/* HTTP-обработчик                                                     */
/* ------------------------------------------------------------------ */

async function handleClanRequest(req, res, url, config, cloud, store, corsHeaders) {
  const method = req.method || 'GET';
  const pathname = url && url.pathname ? url.pathname : '';
  const headers = Object.assign({}, corsHeaders || {});
  if (!store || !cloud) {
    sendJson(res, 503, { ok: false, error: 'not_configured' }, headers);
    return true;
  }
  if (config && config.clansDisabled) {
    sendJson(res, 503, { ok: false, error: 'clans_disabled' }, headers);
    return true;
  }
  const now = nowMs();
  store.finalizeDue(now);
  if (typeof store._pruneCooldowns === 'function') store._pruneCooldowns(now);
  if (typeof store._prunePending === 'function') store._prunePending(now);

  if (pathname === '/clan/list') {
    if (method !== 'GET') { sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, headers); return true; }
    let q = '';
    let limit = 30;
    try {
      q = url.searchParams.get('q') || '';
      limit = Number(url.searchParams.get('limit') || 30);
    } catch (e) { /* ignore */ }
    sendJson(res, 200, store.listClans(q, limit, now, config), headers);
    return true;
  }
  if (pathname === '/clan/rating') {
    if (method !== 'GET') { sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, headers); return true; }
    let limit = 50, season = '';
    try {
      limit = Number(url.searchParams.get('limit') || 50);
      season = url.searchParams.get('season') || '';
    } catch (e) { /* ignore */ }
    sendJson(res, 200, store.rating(limit, season, now, config), headers);
    return true;
  }
  if (pathname === '/clan/season') {
    if (method !== 'GET') { sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, headers); return true; }
    const d = seasonDescriptor(now);
    sendJson(res, 200, {
      ok: true,
      now: Math.floor(now),
      seasonId: d.seasonId,
      startsAt: d.startsAt,
      endsAt: d.endsAt,
      days: SEASON_DAYS,
      phase: seasonPhaseOf(d, now),
      warDisabled: configWarDisabled(config)
    }, headers);
    return true;
  }

  if (method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, headers);
    return true;
  }
  let body;
  try {
    body = await readJsonBody(req, BODY_LIMIT);
  } catch (err) {
    sendJson(res, err.statusCode || 400, { ok: false, error: err.statusCode === 413 ? 'too_large' : 'bad_json' }, headers);
    return true;
  }
  const auth = authFromBody(body, config, cloud);
  if (!auth.ok) { authFailed(res, auth, headers); return true; }
  const player = auth.player;

  let out;
  if (pathname === '/clan/state') {
    /* Обновляем имя участника (если игрок сменил ник). */
    const clan = store._findClanOf(player);
    if (clan) {
      const me = store._memberOf(clan, player);
      if (me) {
        const nm = store._nowName(cloud, player, me.name);
        if (nm !== me.name) {
          me.name = nm;
          clan.updatedAt = Math.floor(now);
          store._saveClan(clan);
        }
      }
    }
    out = store.publicState(player, now, config);
  } else if (pathname === '/clan/create') {
    out = store.createClan(player, body, now, config);
  } else if (pathname === '/clan/apply') {
    out = store.applyToClan(player, body, now, config);
  } else if (pathname === '/clan/accept') {
    out = store.acceptApplication(player, body, now);
  } else if (pathname === '/clan/reject') {
    out = store.rejectApplication(player, body, now);
  } else if (pathname === '/clan/invite') {
    out = store.invitePlayer(player, body, now);
  } else if (pathname === '/clan/invite-accept') {
    out = store.respondInvite(player, body, now, true);
  } else if (pathname === '/clan/invite-decline') {
    out = store.respondInvite(player, body, now, false);
  } else if (pathname === '/clan/leave') {
    out = store.leaveClan(player, now);
  } else if (pathname === '/clan/kick') {
    out = store.kickMember(player, body, now);
  } else if (pathname === '/clan/role') {
    out = store.setRole(player, body, now);
  } else if (pathname === '/clan/transfer') {
    out = store.transferLeadership(player, body, now);
  } else if (pathname === '/clan/disband') {
    out = store.disbandClan(player, now);
  } else if (pathname === '/clan/settings') {
    out = store.updateSettings(player, body, now);
  } else if (pathname === '/clan/chat') {
    out = store.sendChat(player, body, now);
  } else if (pathname === '/clan/reinforce/request') {
    out = store.requestReinforce(player, body, now);
  } else if (pathname === '/clan/reinforce/cancel') {
    out = store.cancelReinforce(player, body, now);
  } else if (pathname === '/clan/reinforce/donate') {
    out = store.donateReinforce(player, body, now);
  } else if (pathname === '/clan/war/enter') {
    out = store.enterWar(player, body, now, config);
  } else if (pathname === '/clan/war/cancel') {
    out = store.cancelWar(player, body, now);
  } else if (pathname === '/clan/war/target') {
    out = store.warTarget(player, body, now, config);
  } else if (pathname === '/clan/war/result') {
    out = store.warResult(player, body, now, config);
  } else {
    const r = { ok: false, error: 'not_found' };
    out = r;
  }
  if (!out || typeof out !== 'object') out = { ok: false, error: 'error' };
  let status = 200;
  if (out.ok !== true) {
    if (out.error === 'not_found' || out.error === 'application_not_found' || out.error === 'member_not_found' ||
        out.error === 'mirror_not_found' || out.error === 'invite_not_found' || out.error === 'player_not_found' ||
        out.error === 'request_not_found') status = 404;
    else if (out.error === 'already_in_clan' || out.error === 'already_applied' || out.error === 'tag_taken' || out.error === 'name_taken' ||
             out.error === 'already_in_war' || out.error === 'already_matched' || out.error === 'season_ended' || out.error === 'war_active' ||
             out.error === 'attack_limit' || out.error === 'pair_limit' || out.error === 'mirror_limit' || out.error === 'cooldown' ||
             out.error === 'chat_cooldown' || out.error === 'profile_cooldown' || out.error === 'too_many_applications' ||
             out.error === 'clan_full' || out.error === 'applications_full' || out.error === 'officers_full' ||
             out.error === 'already_invited' || out.error === 'invites_full' || out.error === 'player_in_clan' ||
             out.error === 'not_in_war' || out.error === 'ticket_expired' || out.error === 'attack_conflict' ||
             out.error === 'fortress_full' || out.error === 'already_requested' || out.error === 'reinforce_cooldown' ||
             out.error === 'not_enough_troops' || out.error === 'no_fortress') status = 409;
    else if (out.error === 'need_citadel' || out.error === 'need_gems' || out.error === 'bad_name' || out.error === 'bad_tag' ||
             out.error === 'bad_description' || out.error === 'name_forbidden' || out.error === 'tag_forbidden' ||
             out.error === 'tag_reserved' || out.error === 'description_forbidden' || out.error === 'bad_application' ||
             out.error === 'bad_message' || out.error === 'message_forbidden' || out.error === 'empty_roster' ||
             out.error === 'roster_too_large' || out.error === 'bad_attack_id' || out.error === 'bad_role' ||
             out.error === 'bad_target' || out.error === 'member_unavailable' || out.error === 'bad_stars' ||
             out.error === 'bad_ticket' || out.error === 'bad_unit' || out.error === 'bad_count' ||
             out.error === 'self_donate') status = 400;
    else if (out.error === 'not_officer' || out.error === 'not_leader' || out.error === 'not_in_roster' ||
             out.error === 'leader_cannot_leave' || out.error === 'not_allowed' || out.error === 'cannot_kick_leader' ||
             out.error === 'cannot_change_leader' || out.error === 'cannot_kick_self' || out.error === 'not_in_clan') status = 403;
    else if (out.error === 'flagged') status = 403;
    else if (out.error === 'payment_failed' || out.error === 'write_failed' || out.error === 'error') status = 500;
    else if (out.error === 'war_disabled' || out.error === 'not_configured' || out.error === 'clans_disabled') status = 503;
    else status = 500;
  }
  /* После мутаций отдаём свежее состояние, чтобы клиент не делал лишний запрос. */
  const needState = out.ok === true && pathname !== '/clan/state' &&
    pathname !== '/clan/apply' && pathname !== '/clan/invite' && pathname !== '/clan/war/target' &&
    pathname !== '/clan/war/result' && pathname !== '/clan/chat' &&
    pathname !== '/clan/create';
  const payload = Object.assign({}, out);
  if (needState) payload.state = store.publicState(player, now, config);
  if (out.ok === true && pathname === '/clan/create') payload.state = store.publicState(player, now, config);
  sendJson(res, status, payload, headers);
  return true;
}

module.exports = {
  ClanStore,
  handleClanRequest,
  handleRequest: handleClanRequest,
  _setNow,
  _resetForTests,
  seasonDescriptor,
  dayKeyOf,
  validateClanName,
  validateClanTag,
  validateDescription,
  validateApplyMessage,
  validateChatText,
  mirrorSnapshot,
  MAX_MEMBERS,
  MAX_WAR_ROSTER,
  MAX_WAR_ATTACKS_PER_DAY: WAR_ATTACKS_PER_DAY,
  WAR_MIRROR_ATTACKS_PER_DAY,
  SEASON_DAYS,
  CREATE_TH,
  CREATE_GEMS,
  FORTRESS_CAP,
  RATING_START,
  RATING_WIN,
  RATING_LOSS,
  WAR_WIN_GEMS,
  WAR_LOSE_SHARE
};
