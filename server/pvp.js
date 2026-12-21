/* SkyNew — реальные ПвП-нападения через облачные сейвы.
 *
 *  POST /pvp/opponent  {player, token} | {vk:{...}} | {tg:{initData}} | vk_*&sign
 *  GET  /pvp/opponent?player=web:<32hex>&token=<64hex>            — совместимо
 *  GET  /pvp/opponent?vk_*&sign=...                               — ВКонтакте
 *      Ищет случайного чужого игрока с облачным сейвом:
 *      Цитадель >= 2, без активного щита, по возможности ближайший TH.
 *      Отдаёт только публичную часть базы (без токенов, аватара и заказов).
 *      Идентификатор соперника — непрозрачный opponentToken:
 *      AES-256-GCM (случайный IV на каждый токен) от playerKey с ключом
 *      sha256(секрет + domain-separation). Клиент не узнаёт внутренние
 *      ключи игроков (web:<id>/vk:<id>) из токена.
 *
 *  POST /pvp/result  { opponentToken, attackId, stars, loot, attackerName, ...auth }
 *      Записывает реальный отчёт в defenseLog защитника, списывает лут
 *      (не больше 20% каждого ресурса), обновляет ревизию сейва и
 *      возвращает фактически списанный loot (loss).
 *      Идемпотентно по attackId: повтор не списывает лут второй раз.
 *      attackId хранится в save.attackIds (cap 200) отдельно от defenseLog.
 *
 * Авторизация — ровно как у /save/* (CloudStore.authWeb / authVk).
 * Хранилище — тот же CloudStore; запись атомарная (server/cloud.js).
 */
'use strict';

const crypto = require('crypto');
const telegram = require('./telegram.js');
const cosmeticsModule = require('./cosmetics.js');
const timeModule = require('./time.js');
const { serverDayKey } = timeModule;

/* Единое серверное время (как в economy/events/clans): тесты подменяют
   time.serverNow(), поэтому обработчики не должны звать Date.now() напрямую. */
function serverNowMs() {
  try {
    const n = Number(timeModule.serverNow());
    if (Number.isFinite(n)) return n;
  } catch (e) { /* ignore */ }
  return Date.now();
}

const WEB_PLAYER_RE = /^web:[a-f0-9]{32}$/;
const VK_PLAYER_RE = /^vk:\d+$/;
const TG_PLAYER_RE = telegram.TG_PLAYER_RE;
const ATTACK_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const BUILDING_TYPE_RE = /^[a-z0-9_]{1,40}$/;
const HERO_IDS = ['strazh', 'ohotnica', 'iskrozhrets', 'klinok', 'grozoderzhets'];
let HERO_UNIT_DATA = {};
try { HERO_UNIT_DATA = require('./plausibility_data.js').units || {}; } catch (e) { HERO_UNIT_DATA = {}; }

const MAX_LOG = 20;
const MAX_ATTACK_IDS = 200;
const MAX_ATTACKS_PER_DAY = 40;
const LOOT_SHARE = 0.2;
/* Попутный ветер даёт до +5% к луту: база 20% (10% за ответную бурю). */
const MAX_LOOT_BONUS = 1.05;
const MAX_LOOT_SHARE = LOOT_SHARE * MAX_LOOT_BONUS;
const SHIELD_MS = 4 * 3600 * 1000;
const MAX_BUILDINGS = 800;
const BODY_LIMIT = 16 * 1024;
const REVENGE_TTL_MS = 24 * 3600 * 1000;
const REVENGE_COOLDOWN_MS = 12 * 3600 * 1000;
const RECENT_OPPONENT_MS = 7 * 24 * 3600 * 1000;
const CLAN_FORTRESS_CAP = 20;
const RECENT_ENCOUNTERS = new Map();

function rememberRecentEncounter(attackerKey, opponentToken, nowMs) {
  if (!attackerKey || !opponentToken) return;
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const key = String(attackerKey) + '|' + String(opponentToken).slice(0, 512);
  RECENT_ENCOUNTERS.set(key, now);
  if (RECENT_ENCOUNTERS.size > 5000) {
    const cutoff = now - RECENT_OPPONENT_MS;
    for (const [k, ts] of RECENT_ENCOUNTERS) {
      if (ts < cutoff) RECENT_ENCOUNTERS.delete(k);
    }
  }
}

function isRecentEncounter(attackerKey, opponentToken, nowMs) {
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const key = String(attackerKey) + '|' + String(opponentToken).slice(0, 512);
  const ts = RECENT_ENCOUNTERS.get(key);
  return !!(ts && now - ts >= 0 && now - ts <= RECENT_OPPONENT_MS);
}

function resetRecentEncountersForTests() {
  RECENT_ENCOUNTERS.clear();
}
const TROPHY_LOSS = 8;
const TROPHY_OFFER_MIN = 20;
const TROPHY_OFFER_MAX = 35;
const TOKEN_AAD = 'skyname:pvp-opponent-token:v1';
const TOKEN_IV_BYTES = 12;
const TOKEN_TAG_BYTES = 16;

/* Ответная буря и дневной лимит атак живут в record.pvp облачной записи
   игрока (переживают рестарт). Map ниже — только запасной путь для
   игрока без облачной записи (сейв ещё не создан). */
const FALLBACK_PVP = new Map();

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/* ---------- непрозрачный токен соперника ---------- */

/* Секрет HMAC: PVP_TOKEN_SECRET → VK_APP_SECRET → PRODAMUS_SECRET →
   случайный секрет процесса (токены живут до перезапуска, это допустимо:
   клиент получает новый токен при следующем /pvp/opponent). */
let FALLBACK_TOKEN_SECRET = '';
function tokenSecret(config) {
  if (typeof config === 'string' && config) return config;
  const c = config || {};
  const configured = c.pvpTokenSecret || c.appSecret || c.prodamusSecret;
  if (configured) return String(configured);
  if (!FALLBACK_TOKEN_SECRET) FALLBACK_TOKEN_SECRET = crypto.randomBytes(32).toString('hex');
  return FALLBACK_TOKEN_SECRET;
}

function base64url(buffer) {
  return Buffer.from(buffer).toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function fromBase64urlBuffer(text) {
  const s = String(text == null ? '' : text);
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return null;
  const base = s.replace(/-/g, '+').replace(/_/g, '/');
  if (base.length % 4 === 1) return null;
  const pad = base.length % 4 === 0 ? '' : '='.repeat(4 - (base.length % 4));
  let buf;
  try {
    buf = Buffer.from(base + pad, 'base64');
  } catch (e) {
    return null;
  }
  /* Каноническая проверка: лишние символы/нестандартный паддинг не пройдут. */
  if (base64url(buf) !== s) return null;
  return buf;
}

function tokenKey(config) {
  return crypto.createHash('sha256')
    .update(TOKEN_AAD + '|' + tokenSecret(config), 'utf8')
    .digest();
}

/* web:<id>/vk:<id> → непрозрачный шифрованный токен (AES-256-GCM).
   Случайный IV на каждый вызов: одинаковый игрок даёт разные токены. */
function makeOpponentToken(playerKey, config) {
  const key = String(playerKey || '');
  if (!WEB_PLAYER_RE.test(key) && !VK_PLAYER_RE.test(key) && !TG_PLAYER_RE.test(key)) return '';
  const iv = crypto.randomBytes(TOKEN_IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', tokenKey(config), iv);
  cipher.setAAD(Buffer.from(TOKEN_AAD, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return base64url(Buffer.concat([iv, tag, ciphertext]));
}

/* Обратная операция с проверкой целостности GCM. null — токен битый/поддельный. */
function decodeOpponentToken(token, config) {
  const text = token == null ? '' : String(token);
  if (!text || text.length > 512) return null;
  const raw = fromBase64urlBuffer(text);
  if (!raw || raw.length < TOKEN_IV_BYTES + TOKEN_TAG_BYTES + 1) return null;
  const iv = raw.subarray(0, TOKEN_IV_BYTES);
  const tag = raw.subarray(TOKEN_IV_BYTES, TOKEN_IV_BYTES + TOKEN_TAG_BYTES);
  const ciphertext = raw.subarray(TOKEN_IV_BYTES + TOKEN_TAG_BYTES);
  let key;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', tokenKey(config), iv);
    decipher.setAAD(Buffer.from(TOKEN_AAD, 'utf8'));
    decipher.setAuthTag(tag);
    key = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch (e) {
    return null;
  }
  if (!WEB_PLAYER_RE.test(key) && !VK_PLAYER_RE.test(key) && !TG_PLAYER_RE.test(key)) return null;
  return key;
}

function clampInt(value, min, max) {
  const n = Number(value);
  if (!isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

/* Уровень Цитадели в сейве (0 — нет ратуши). */
function townHallLevel(save) {
  if (!isPlainObject(save) || !Array.isArray(save.buildings)) return 0;
  let best = 0;
  for (let i = 0; i < save.buildings.length; i++) {
    const b = save.buildings[i];
    if (!b || b.type !== 'citadel') continue;
    const level = Math.floor(Number(b.level) || 0);
    if (level > best) best = level;
  }
  return best;
}

/* Подкрепления из Небесной крепости защитника: только обычные troop-юниты,
   count — целое > 0, level — уровень исследования (1..maxLevel), суммарный
   housing не больше 20. Неизвестные/битые записи пропускаем, лишнее обрезаем. */
function clanTroopsOfSave(save) {
  if (!isPlainObject(save) || !Array.isArray(save.buildings)) return [];
  let fortress = null;
  for (let i = 0; i < save.buildings.length; i++) {
    const b = save.buildings[i];
    if (b && (b.type === 'sky_fortress' || b.type === 'clan_castle')) {
      fortress = b;
      break;
    }
  }
  if (!fortress || !isPlainObject(fortress.garrison)) return [];
  const researchLevels = isPlainObject(save.research) && isPlainObject(save.research.levels)
    ? save.research.levels : {};
  const out = [];
  let used = 0;
  for (const unitId of Object.keys(fortress.garrison)) {
    if (!Object.prototype.hasOwnProperty.call(HERO_UNIT_DATA, unitId)) continue;
    const def = HERO_UNIT_DATA[unitId];
    if (!def || def.kind !== 'troop') continue;
    const rawCount = fortress.garrison[unitId];
    if (typeof rawCount !== 'number' || !isFinite(rawCount) ||
        !Number.isInteger(rawCount) || rawCount <= 0) continue;
    const housing = Math.max(1, Math.floor(Number(def.housing) || 1));
    const room = CLAN_FORTRESS_CAP - used;
    if (room <= 0) break;
    const fits = Math.floor(room / housing);
    if (fits <= 0) continue;
    const count = Math.min(rawCount, fits);
    if (count <= 0) continue;
    const maxLevel = Math.max(1, Math.floor(Number(def.maxLevel) || 1));
    const rl = researchLevels[unitId];
    let level = (typeof rl === 'number' && isFinite(rl) &&
      Number.isInteger(rl) && rl >= 1) ? rl : 1;
    if (level > maxLevel) level = maxLevel;
    if (level < 1) level = 1;
    used += count * housing;
    out.push({ id: unitId, count: count, level: level });
  }
  return out;
}

/* Активный щит проверяем по абсолютному времени; Date.now() на сервере.
   Тихий час (quietUntil) — второй щит: ночью входящие бури не приходят. */
function isShielded(save, now) {
  const until = Number(save && save.shieldUntil);
  if (isFinite(until) && until > now) return true;
  const quiet = Number(save && save.quietUntil);
  return isFinite(quiet) && quiet > now;
}

/* ---------- серверное состояние PvP в record.pvp ---------- */

/* record.pvp = {
 *   day: 'YYYY-MM-DD', dayCount: n,           — дневной лимит атак (Москва)
 *   used: { '<revengeId>': ts }, lastTs: ts,  — ответные бури
 *   offer: { day, value }                     — кубки за победу на сутки
 * }
 * Неизвестные поля сохраняем: запись может использоваться и другими
 * серверными подсистемами. */
function normalizePvpState(raw) {
  const src = isPlainObject(raw) ? raw : {};
  const state = Object.assign({}, src);
  state.day = typeof src.day === 'string' ? src.day : '';
  state.dayCount = clampInt(src.dayCount, 0, 100000000);
  state.lastTs = clampInt(src.lastTs, 0, Number.MAX_SAFE_INTEGER);
  const used = {};
  if (isPlainObject(src.used)) {
    for (const key of Object.keys(src.used)) {
      if (!/^\d{1,12}$/.test(key)) continue;
      const ts = clampInt(src.used[key], 0, Number.MAX_SAFE_INTEGER);
      if (ts > 0) used[key] = ts;
    }
  }
  state.used = used;
  const recent = {};
  if (isPlainObject(src.recent)) {
    let count = 0;
    for (const key of Object.keys(src.recent)) {
      if (!/^[a-f0-9]{16}$/.test(key)) continue;
      const ts = clampInt(src.recent[key], 0, Number.MAX_SAFE_INTEGER);
      if (ts > 0 && count < 20) { recent[key] = ts; count++; }
    }
  }
  state.recent = recent;
  if (isPlainObject(src.offer) && typeof src.offer.day === 'string') {
    state.offer = {
      day: src.offer.day,
      value: clampInt(src.offer.value, TROPHY_OFFER_MIN, TROPHY_OFFER_MAX)
    };
  } else {
    delete state.offer;
  }
  return state;
}

/* Чтение record без записи: сначала публичный peekMeta (если появится в
   CloudStore), затем приватный _read текущего cloud.js. */
function readPvpState(cloud, player) {
  if (cloud && typeof cloud === 'object') {
    try {
      if (typeof cloud.peekMeta === 'function') {
        const meta = cloud.peekMeta(player);
        if (meta && typeof meta === 'object') {
          return {
            state: normalizePvpState(meta.pvp),
            save: isPlainObject(meta.save) ? meta.save : null,
            found: true
          };
        }
      }
    } catch (e) { /* пробуем другие пути */ }
    try {
      if (typeof cloud._read === 'function') {
        const record = cloud._read(player);
        if (record && typeof record === 'object') {
          return {
            state: normalizePvpState(record.pvp),
            save: isPlainObject(record.save) ? record.save : null,
            found: true
          };
        }
      }
    } catch (e) { /* пробуем peek */ }
    try {
      if (typeof cloud.peek === 'function') {
        const peeked = cloud.peek(player);
        if (peeked && typeof peeked === 'object') {
          return {
            state: normalizePvpState(peeked.pvp),
            save: isPlainObject(peeked.save) ? peeked.save : null,
            found: true
          };
        }
      }
    } catch (e) { /* нет записи */ }
  }
  const fallback = FALLBACK_PVP.get(String(player || ''));
  return {
    state: normalizePvpState(fallback),
    save: null,
    found: false
  };
}

/* Атомарное изменение record.pvp через cloud.update (ревизия растёт).
   mutate(state) возвращает {ok:false,...} — запись не меняется. */
function mutatePvpState(cloud, player, mutate) {
  if (!cloud || typeof cloud.update !== 'function' || !player) {
    return { ok: false, error: 'not_found' };
  }
  return cloud.update(player, function (save, record) {
    const state = normalizePvpState(record.pvp);
    const result = mutate(state, save, record);
    if (!result || result.ok !== true) {
      return result && typeof result === 'object'
        ? result
        : { ok: false, error: 'bad_pvp_state' };
    }
    record.pvp = state;
    return result;
  });
}

function fallbackMutatePvp(player, mutate) {
  const key = String(player || '');
  const state = normalizePvpState(FALLBACK_PVP.get(key));
  const result = mutate(state);
  if (!result || result.ok !== true) return result || { ok: false, error: 'bad_pvp_state' };
  FALLBACK_PVP.set(key, state);
  return result;
}

/* ---------- кубки: предложение 20..35 и серверная дельта ---------- */

function trophyOfferFor(playerKey, now, pvp) {
  const day = serverDayKey(now);
  if (isPlainObject(pvp) && isPlainObject(pvp.offer) && pvp.offer.day === day) {
    const value = Math.round(Number(pvp.offer.value));
    if (Number.isFinite(value)) {
      return Math.max(TROPHY_OFFER_MIN, Math.min(TROPHY_OFFER_MAX, value));
    }
  }
  const digest = crypto.createHash('sha256')
    .update(String(playerKey || '') + '|' + day + '|trophy-offer-v1', 'utf8')
    .digest();
  return TROPHY_OFFER_MIN + (digest[0] % (TROPHY_OFFER_MAX - TROPHY_OFFER_MIN + 1));
}

/* Та же формула, что в js/ui/pvp.js: 2–3★ +offer, 1★ max(1, floor(offer/2)),
   0★ −8. Ответ всегда положительный или TROPHY_LOSS. */
function trophyDelta(stars, offer) {
  const s = clampInt(stars, 0, 3);
  const n = clampInt(offer, TROPHY_OFFER_MIN, TROPHY_OFFER_MAX);
  if (s >= 2) return n;
  if (s === 1) return Math.max(1, Math.floor(n / 2));
  return -TROPHY_LOSS;
}

/* ---------- авторизация (те же правила, что у /save/*) ---------- */

function vkParamsFrom(obj) {
  const out = {};
  const source = isPlainObject(obj && obj.vk) ? obj.vk : obj;
  if (!source) return out;
  for (const key in source) {
    if (key === 'sign' || key === 'odr' || key.indexOf('vk_') === 0) out[key] = source[key];
  }
  return out;
}

function webAuthFrom(source) {
  const player = source && source.player != null ? String(source.player) : '';
  const token = source && source.token != null ? String(source.token) : '';
  if (!WEB_PLAYER_RE.test(player)) return { ok: false, error: 'bad_player' };
  return { ok: true, player, token };
}

function authorize(source, config, cloud) {
  let auth;
  if (source && source.player != null) {
    const web = webAuthFrom(source);
    auth = web.ok ? Object.assign({}, web, cloud.authWeb(web.player, web.token)) : web;
  } else if (telegram.hasTgAuth(source)) {
    if (!config || !config.telegramBotToken) {
      auth = { ok: false, error: 'not_configured' };
    } else {
      auth = cloud.authTelegram(
        telegram.tgInitDataFrom(source),
        config.telegramBotToken,
        { maxAgeSec: config.telegramAuthMaxAgeSec }
      );
    }
  } else {
    auth = cloud.authVk(vkParamsFrom(source), config.appId, config.appSecret);
  }
  return auth;
}

/* ---------- выбор соперника ---------- */

function publicOpponent(record, now, config) {
  const save = record.save;
  const th = townHallLevel(save);
  const out = [];
  const list = Array.isArray(save.buildings) ? save.buildings : [];
  for (let i = 0; i < list.length && out.length < MAX_BUILDINGS; i++) {
    const b = list[i];
    if (!b || typeof b.type !== 'string' || !BUILDING_TYPE_RE.test(b.type)) continue;
    const x = Math.round(Number(b.x));
    const y = Math.round(Number(b.y));
    if (!isFinite(x) || !isFinite(y)) continue;
    out.push({
      type: b.type,
      x: x,
      y: y,
      level: clampInt(b.level, 1, 99)
    });
  }

  const res = isPlainObject(save.resources) ? save.resources : {};
  const name = typeof save.name === 'string' && save.name.trim()
    ? save.name.trim().slice(0, 40)
    : 'Игрок';
  const trophyOffer = trophyOfferFor(record.player, now, record.pvp);

  /* Защитники базы: только открытые герои (level > 0) с реальными уровнями,
     допустимыми по Цитадели и порогу открытия; без Зала героев защитников
     нет. Клиент привяжет их к Залу героев из buildings. */
  const heroes = [];
  let oppHasHall = false;
  for (let i = 0; i < out.length; i++) {
    if (out[i] && out[i].type === 'heroes_hall') { oppHasHall = true; break; }
  }
  if (oppHasHall && isPlainObject(save.heroes)) {
    const nowMs = Number.isFinite(Number(now)) ? Number(now) : Date.now();
    for (const id of HERO_IDS) {
      const h = save.heroes[id];
      const def = HERO_UNIT_DATA[id];
      if (!isPlainObject(h) || !def) continue;
      // Восстанавливающийся/улучшающийся герой не защищает базу.
      if (h.upgrading === true) continue;
      const recoverAt = Number(h.recoverUntil != null ? h.recoverUntil : h.restUntil);
      if (isFinite(recoverAt) && recoverAt > nowMs) continue;
      const unlock = Math.max(1, def.unlockTH || 1);
      if (unlock > th) continue;
      const maxLvl = Math.min(10, def.maxLevel || 10, th);
      const lvl = Number(h.level);
      if (!isFinite(lvl) || Math.floor(lvl) !== lvl || lvl <= 0 || lvl > maxLvl) continue;
      const req = Array.isArray(def.th) ? def.th[lvl - 1] : 0;
      if (req != null && req > th) continue;
      heroes.push({ id: id, level: lvl });
    }
  }

  return {
    /* Внутренний ключ (web:/vk:) наружу не отдаём — только GCM-токен. */
    token: makeOpponentToken(record.player, config),
    name: name,
    th: th,
    trophies: clampInt(save.trophies, 0, 10000000),
    trophyOffer: trophyOffer,
    buildings: out,
    heroes: heroes,
    clanTroops: clanTroopsOfSave(save),
    resources: {
      gold: clampInt(res.gold, 0, 1e12),
      elixir: clampInt(res.elixir, 0, 1e12),
      dark: clampInt(res.dark, 0, 1e12)
    },
    shieldUntil: clampInt(save.shieldUntil, 0, now + 365 * 24 * 3600 * 1000),
    cosmetics: cosmeticsModule.publicProjection(save, record)
  };
}

/* Случайный чужой игрок: без щита, с соблюдением правил ИИ-подбора
   (Sky.Match.pick): новички TH1 и игроки с низкими кубками (<60) не видят
   соперников выше своей Цитадели; при высоких кубках (>=250) не попадаются
   соперники ниже своей Цитадели; остальные — в коридоре TH ±1 и по кубкам.
   Сначала ищем в узком коридоре кубков, затем шире; для не-новичков
   оставляем прежний фолбэк на любого доступного соперника. */
function pickOpponent(records, selfKey, attackerTH, attackerTrophies, now) {
  if (now === undefined) {
    now = attackerTrophies;
    attackerTrophies = 0;
  }
  attackerTH = clampInt(attackerTH, 1, 100);
  attackerTrophies = clampInt(attackerTrophies, 0, 10000000);
  now = Number(now) || Date.now();

  const newbie = attackerTH <= 1 || attackerTrophies < 60;
  const minDefTH = attackerTH <= 1 ? 1 : 2;
  const valid = [];
  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    if (!record || !record.player || record.player === selfKey) continue;
    if (record.suspicious === true ||
        (record.trust && record.trust.suspicious === true)) continue;
    let th;
    let trophies;
    if (record.__indexCandidate === true) {
      /* Лёгкая запись из CloudStore.pvpCandidates(): без полного сейва. */
      if (record.suspicious === true) continue;
      th = Number(record.th);
      if (!isFinite(th)) th = 0;
      if (th < minDefTH) continue;
      if (isShielded({ shieldUntil: record.shieldUntil, quietUntil: record.quietUntil }, now)) continue;
      trophies = clampInt(record.trophies, 0, 10000000);
    } else {
      const save = record.save;
      if (!isPlainObject(save)) continue;
      th = townHallLevel(save);
      if (th < minDefTH) continue;
      if (isShielded(save, now)) continue;
      trophies = clampInt(save.trophies, 0, 10000000);
    }
    valid.push({
      record: record,
      th: th,
      trophies: trophies
    });
  }
  if (!valid.length) return null;

  const allowedByTH = valid.filter(function (item) {
    if (attackerTH <= 1) return item.th <= 1;
    const off = item.th - attackerTH;
    if (off < -1 || off > 1) return false;
    if (attackerTrophies < 60 && off > 0) return false;
    if (attackerTrophies >= 250 && off < 0) return false;
    return true;
  });

  let pool = [];
  const bands = [150, 300, 600, 1200];
  for (let bi = 0; bi < bands.length && !pool.length; bi++) {
    const band = bands[bi];
    pool = allowedByTH.filter(function (item) {
      return Math.abs(item.trophies - attackerTrophies) <= band;
    });
  }
  if (!pool.length && !newbie) {
    /* Прежний мягкий фолбэк: если рядом никого, берём любого без щита. */
    pool = valid;
  }
  if (!pool.length) return null;

  let index;
  try {
    index = crypto.randomInt(pool.length);
  } catch (e) {
    index = Math.floor(Math.random() * pool.length);
  }
  return pool[index].record;
}

/* ---------- запись результата ---------- */

/* Мутация сейва защитника. Выполняется внутри CloudStore.update(),
   то есть синхронно между чтением и атомарной записью. */
function applyAttack(save, opts) {
  if (!isPlainObject(save)) return { ok: false, error: 'bad_save' };
  if (!Array.isArray(save.defenseLog)) save.defenseLog = [];
  if (!Array.isArray(save.attackIds)) save.attackIds = [];

  /* Идемпотентность: тот же attackId не списывает лут повторно.
     defenseLog ограничен 20 записями, поэтому доставленные id живут ещё
     и в отдельном save.attackIds (cap 200): 21-я и последующие атаки не
     должны «забывать» старые id и списывать лут заново. */
  const knownIds = save.attackIds.filter(function (id) {
    return typeof id === 'string' && ATTACK_ID_RE.test(id);
  });
  if (knownIds.indexOf(opts.attackId) >= 0) return { ok: false, error: 'duplicate' };
  for (let i = 0; i < save.defenseLog.length; i++) {
    const e = save.defenseLog[i];
    if (e && e.attackId === opts.attackId) return { ok: false, error: 'duplicate' };
  }

  if (isShielded(save, opts.now)) return { ok: false, error: 'shielded' };

  knownIds.unshift(opts.attackId);
  save.attackIds = knownIds.slice(0, MAX_ATTACK_IDS);

  const resources = isPlainObject(save.resources) ? save.resources : (save.resources = {});
  const loss = { gold: 0, elixir: 0, dark: 0 };
  let beforeTotal = 0;
  let lostTotal = 0;
  /* Обычная атака — до 20% каждого ресурса, с попутным ветром до 21%.
     Ответная буря приходит с lootShare = 10% × ветер (до 10.5%). */
  const share = Math.max(0, Math.min(MAX_LOOT_SHARE, Number(opts.lootShare) || LOOT_SHARE));

  for (const cur of ['gold', 'elixir', 'dark']) {
    const before = Math.max(0, Math.floor(Number(resources[cur]) || 0));
    beforeTotal += before;
    const want = Math.max(0, Math.floor(Number(opts.loot && opts.loot[cur]) || 0));
    const cap = Math.floor(before * share);
    const take = Math.min(want, cap);
    loss[cur] = take;
    if (take > 0) resources[cur] = before - take;
    lostTotal += take;
  }

  const stars = clampInt(opts.stars, 0, 3);
  const offer = opts.trophyOffer == null
    ? trophyOfferFor(opts.defenderKey || '', opts.now, opts.defenderPvp)
    : clampInt(opts.trophyOffer, TROPHY_OFFER_MIN, TROPHY_OFFER_MAX);
  const trophies = trophyDelta(stars, offer);
  const seq = clampInt(save.raidSeq, 0, Number.MAX_SAFE_INTEGER - 1) + 1;
  save.raidSeq = seq;

  const entry = {
    id: seq,
    at: opts.now,
    stars: stars,
    repelled: stars <= 1,
    loss: loss,
    lossPct: beforeTotal > 0 ? Math.round((lostTotal / beforeTotal) * 10000) / 10000 : 0,
    seen: false,
    real: true,
    attacker: opts.attackerName || 'Игрок',
    attackerToken: opts.attackerToken || '',
    attackId: opts.attackId,
    trophies: trophies
  };

  save.defenseLog.unshift(entry);
  save.defenseLog = save.defenseLog
    .filter(function (e) { return e && typeof e === 'object' && e.real === true; })
    .slice(0, MAX_LOG);

  save.defenseStars = clampInt(save.defenseStars, 0, 100000000) + stars;
  if (stars <= 1) {
    save.raidsRepelled = clampInt(save.raidsRepelled, 0, 100000000) + 1;
  }
  if (stars === 3) {
    save.shieldUntil = Math.max(Number(save.shieldUntil) || 0, opts.now + SHIELD_MS);
  }
  save.raidPending = true;

  return { ok: true, loss: loss, id: seq, stars: stars, trophyOffer: offer, trophies: trophies };
}

/* ---------- HTTP ---------- */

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
  return new Promise(function (resolve, reject) {
    const chunks = [];
    let size = 0;
    req.on('data', function (chunk) {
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
    req.on('end', function () { resolve(Buffer.concat(chunks)); });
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

function authFailed(res, auth, cors) {
  sendJson(res, auth.error === 'not_configured' ? 503 : 403,
    { ok: false, error: auth.error }, cors);
}

/* Возвращает true, если маршрут обработан. */
async function handlePvpRequest(req, res, url, config, cloud, corsHeaders) {
  const method = req.method || 'GET';
  const jsonHeaders = Object.assign({}, corsHeaders || {});
  const pathname = url.pathname;

  if (pathname === '/pvp/opponent') {
    if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, jsonHeaders);
      return true;
    }

    /* POST — для новых клиентов: токен сейва уходит в теле, а не в query.
       GET оставлен совместимым со старыми сборками игры. */
    let source;
    if (method === 'POST') {
      try {
        source = await readJsonBody(req, BODY_LIMIT);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { ok: false, error: 'bad_json' }, jsonHeaders);
        return true;
      }
    } else {
      source = {};
      url.searchParams.forEach(function (value, key) { source[key] = value; });
    }
    const auth = authorize(source, config, cloud);
    if (!auth.ok) {
      authFailed(res, auth, jsonHeaders);
      return true;
    }

    const now = serverNowMs();
    const self = cloud.peek(auth.player);
    const attackerSave = self && self.save ? self.save : null;
    const attackerTH = attackerSave ? Math.max(1, townHallLevel(attackerSave)) : 2;
    const attackerTrophies = attackerSave
      ? clampInt(attackerSave.trophies, 0, 10000000) : 0;
    let opponent = null;
    if (typeof cloud.pvpCandidates === 'function') {
      const picked = pickOpponent(cloud.pvpCandidates(), auth.player, attackerTH, attackerTrophies, now);
      if (picked && picked.__indexCandidate === true) {
        /* Выбранный по индексу игрок: читаем его запись один раз (O(1)). */
        if (typeof cloud._read === 'function') {
          opponent = cloud._read(picked.player);
        }
        if (!opponent && typeof cloud.peek === 'function') {
          const peeked = cloud.peek(picked.player);
          if (peeked && peeked.save) {
            opponent = { player: picked.player, save: peeked.save, pvp: null };
          }
        }
      } else {
        opponent = picked;
      }
    } else {
      opponent = pickOpponent(cloud.saves(), auth.player, attackerTH, attackerTrophies, now);
    }
    const publicPart = opponent && opponent.save ? publicOpponent(opponent, now, config) : null;
    if (publicPart && publicPart.token) {
      rememberRecentEncounter(auth.player, publicPart.token, now);
    }

    sendJson(res, 200, {
      ok: true,
      opponent: publicPart,
      /* Дублируем на верхнем уровне: удобно клиенту, не раскрывая ключ. */
      opponentToken: publicPart ? publicPart.token : null
    }, jsonHeaders);
    return true;
  }

  if (pathname === '/pvp/target') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, jsonHeaders);
      return true;
    }
    let body;
    try {
      body = await readJsonBody(req, BODY_LIMIT);
    } catch (err) {
      sendJson(res, err.statusCode || 400, { ok: false, error: 'bad_json' }, jsonHeaders);
      return true;
    }
    const auth = authorize(body, config, cloud);
    if (!auth.ok) {
      authFailed(res, auth, jsonHeaders);
      return true;
    }
    const token = body.revengeToken == null ? '' : String(body.revengeToken);
    const opponentKey = decodeOpponentToken(token, config);
    if (!opponentKey) {
      sendJson(res, 400, { ok: false, error: 'bad_revenge_token' }, jsonHeaders);
      return true;
    }
    if (opponentKey === auth.player) {
      sendJson(res, 400, { ok: false, error: 'self_attack' }, jsonHeaders);
      return true;
    }
    const now = serverNowMs();
    const self = cloud.peek(auth.player);
    const save = self && self.save ? self.save : null;
    const log = Array.isArray(save && save.defenseLog) ? save.defenseLog : [];
    const entry = log.find(function (e) {
      return e && e.real === true && e.attackerToken === token;
    });
    if (!entry) {
      sendJson(res, 404, { ok: false, error: 'no_revenge' }, jsonHeaders);
      return true;
    }
    if (now - Number(entry.at || 0) > REVENGE_TTL_MS) {
      sendJson(res, 409, { ok: false, error: 'revenge_expired' }, jsonHeaders);
      return true;
    }
    const pvpRead = readPvpState(cloud, auth.player);
    const pvp = pvpRead.state;
    if (pvp.used[String(entry.id)]) {
      sendJson(res, 409, { ok: false, error: 'revenge_used' }, jsonHeaders);
      return true;
    }
    const last = pvp.lastTs || 0;
    if (last && now - last < REVENGE_COOLDOWN_MS) {
      sendJson(res, 429, {
        ok: false, error: 'revenge_cooldown',
        retryIn: REVENGE_COOLDOWN_MS - (now - last)
      }, jsonHeaders);
      return true;
    }
    let record = null;
    if (typeof cloud._read === 'function') {
      record = cloud._read(opponentKey);
    } else {
      const allRecords = cloud.saves();
      record = allRecords.find(function (r) { return r && r.player === opponentKey; });
    }
    if (!record || !record.save) {
      sendJson(res, 404, { ok: false, error: 'not_found' }, jsonHeaders);
      return true;
    }
    if (record.trust && record.trust.suspicious === true) {
      sendJson(res, 404, { ok: false, error: 'not_found' }, jsonHeaders);
      return true;
    }
    const pub = publicOpponent(record, now, config);
    pub.revengeId = entry.id;
    sendJson(res, 200, {
      ok: true,
      opponent: pub,
      opponentToken: pub.token,
      revengeId: entry.id
    }, jsonHeaders);
    return true;
  }

  if (pathname === '/pvp/result') {
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, jsonHeaders);
      return true;
    }

    let body;
    try {
      body = await readJsonBody(req, BODY_LIMIT);
    } catch (err) {
      sendJson(res, err.statusCode || 400, { ok: false, error: 'bad_json' }, jsonHeaders);
      return true;
    }

    const auth = authorize(body, config, cloud);
    if (!auth.ok) {
      authFailed(res, auth, jsonHeaders);
      return true;
    }

    /* Только непрозрачный opponentToken с проверкой HMAC/GCM.
       Legacy opponent=web:<id>/vk:<id> больше не принимаем: иначе можно
       атаковать любого игрока в обход выдачи токена. */
    if (body.opponentToken == null || typeof body.opponentToken !== 'string' ||
        !body.opponentToken) {
      sendJson(res, 400, { ok: false, error: 'bad_opponent_token' }, jsonHeaders);
      return true;
    }
    const opponentKey = decodeOpponentToken(body.opponentToken, config) || '';
    if (!opponentKey) {
      sendJson(res, 400, { ok: false, error: 'bad_opponent_token' }, jsonHeaders);
      return true;
    }
    if (opponentKey === auth.player) {
      sendJson(res, 400, { ok: false, error: 'self_attack' }, jsonHeaders);
      return true;
    }

    const attackId = body.attackId == null ? '' : String(body.attackId);
    if (!ATTACK_ID_RE.test(attackId)) {
      sendJson(res, 400, { ok: false, error: 'bad_attack_id' }, jsonHeaders);
      return true;
    }

    const attackerName = typeof body.attackerName === 'string' && body.attackerName.trim()
      ? body.attackerName.trim().slice(0, 32)
      : 'Игрок';
    const loot = isPlainObject(body.loot) ? body.loot : {};
    const now = serverNowMs();
    const today = serverDayKey(now);
    const pvpRead = readPvpState(cloud, auth.player);
    const pvp = pvpRead.state;
    const revengeToken = body.opponentToken == null ? '' : String(body.opponentToken);

    /* Ответная буря: проверяем, что это ответ на реальную запись из
       собственного журнала, не старше 24 часов, и что 12-часовой
       кулдаун ещё не истёк. Использование и время живут в record.pvp. */
    const revengeId = clampInt(body.revengeId, 0, 1000000000);
    let revengeEntry = null;
    if (revengeId > 0) {
      const self = cloud.peek(auth.player);
      const log = (self && self.save && Array.isArray(self.save.defenseLog)) ? self.save.defenseLog : [];
      revengeEntry = log.find(function (e) {
        if (!e || e.real !== true || Number(e.id) !== revengeId) return false;
        if (revengeToken && e.attackerToken === revengeToken) return true;
        /* Токены теперь случайные (AES-GCM IV), поэтому сверяем ключ. */
        return decodeOpponentToken(e.attackerToken, config) === opponentKey;
      }) || null;
      if (!revengeEntry) {
        sendJson(res, 400, { ok: false, error: 'bad_revenge' }, jsonHeaders);
        return true;
      }
      if (now - Number(revengeEntry.at || 0) > REVENGE_TTL_MS) {
        sendJson(res, 409, { ok: false, error: 'revenge_expired' }, jsonHeaders);
        return true;
      }
      if (pvp.used[String(revengeId)]) {
        sendJson(res, 409, { ok: false, error: 'revenge_used' }, jsonHeaders);
        return true;
      }
      const last = pvp.lastTs || 0;
      if (last && now - last < REVENGE_COOLDOWN_MS) {
        sendJson(res, 429, {
          ok: false, error: 'revenge_cooldown',
          retryIn: REVENGE_COOLDOWN_MS - (now - last)
        }, jsonHeaders);
        return true;
      }
    }

    /* Дневной лимит атак по московскому дню: хранится в record.pvp. */
    const usedToday = pvp.day === today ? pvp.dayCount : 0;
    if (usedToday >= MAX_ATTACKS_PER_DAY) {
      sendJson(res, 429, {
        ok: false, error: 'attack_limit', day: today,
        limit: MAX_ATTACKS_PER_DAY
      }, jsonHeaders);
      return true;
    }

    const lootBonusRaw = Number(body.lootBonus);
    const lootBonus = isFinite(lootBonusRaw)
      ? Math.max(1, Math.min(MAX_LOOT_BONUS, lootBonusRaw)) : 1;
    const lootShare = LOOT_SHARE * (revengeEntry ? 0.5 : 1) * lootBonus;

    const outcome = cloud.update(opponentKey, function (save, record) {
      const offer = trophyOfferFor(record.player || opponentKey, now, record.pvp);
      const res = applyAttack(save, {
        now: now,
        attackId: attackId,
        stars: clampInt(body.stars, 0, 3),
        loot: {
          gold: clampInt(loot.gold, 0, 1e12),
          elixir: clampInt(loot.elixir, 0, 1e12),
          dark: clampInt(loot.dark, 0, 1e12)
        },
        attackerName: attackerName,
        attackerToken: makeOpponentToken(auth.player, config),
        lootShare: lootShare,
        defenderKey: opponentKey,
        trophyOffer: offer
      });
      if (!res || res.ok !== true) return res;
      /* Фиксируем предложение кубков защитника на сутки в его record.pvp. */
      const defenderPvp = normalizePvpState(record.pvp);
      if (!isPlainObject(defenderPvp.offer) || defenderPvp.offer.day !== today) {
        defenderPvp.offer = { day: today, value: offer };
      }
      record.pvp = defenderPvp;
      return res;
    });

    if (!outcome.ok) {
      if (outcome.error === 'duplicate') {
        sendJson(res, 200, { ok: true, duplicate: true }, jsonHeaders);
        return true;
      }
      if (outcome.error === 'shielded') {
        sendJson(res, 409, { ok: false, error: 'shielded', loss: { gold: 0, elixir: 0, dark: 0 } }, jsonHeaders);
        return true;
      }
      if (outcome.error === 'not_found') {
        sendJson(res, 404, { ok: false, error: 'not_found' }, jsonHeaders);
        return true;
      }
      sendJson(res, 400, { ok: false, error: outcome.error || 'bad_save' }, jsonHeaders);
      return true;
    }

    /* Фиксируем лимит/ответную бурю атакующего в record.pvp. Если облачной
       записи ещё нет — запасной in-memory счётчик (до перезапуска). */
    const commitAttacker = function (state) {
      if (state.day !== today) {
        state.day = today;
        state.dayCount = 0;
      }
      state.dayCount = clampInt(state.dayCount, 0, 100000000) + 1;
      if (revengeEntry) {
        const used = {};
        for (const key of Object.keys(state.used)) {
          const ts = Number(state.used[key]) || 0;
          if (ts > 0 && now - ts <= REVENGE_TTL_MS) used[key] = ts;
        }
        used[String(revengeId)] = now;
        state.used = used;
        state.lastTs = now;
      }
      /* Недавний соперник для «Снежка»: сервер подтвердил реальный бой. */
      const recent = isPlainObject(state.recent) ? state.recent : {};
      const cleanedRecent = {};
      for (const key of Object.keys(recent)) {
        if (!/^[a-f0-9]{16}$/.test(key)) continue;
        const ts = Number(recent[key]) || 0;
        if (ts > 0 && now - ts <= RECENT_OPPONENT_MS) cleanedRecent[key] = ts;
      }
      const hash = crypto.createHash('sha256').update(String(opponentKey), 'utf8').digest('hex').slice(0, 16);
      cleanedRecent[hash] = now;
      const keys = Object.keys(cleanedRecent);
      if (keys.length > 20) {
        keys.sort(function (a, b) { return cleanedRecent[a] - cleanedRecent[b]; });
        for (let i = 0; i < keys.length - 20; i++) delete cleanedRecent[keys[i]];
      }
      state.recent = cleanedRecent;
      return { ok: true };
    };
    const saved = mutatePvpState(cloud, auth.player, commitAttacker);
    if (!saved || saved.ok !== true) {
      fallbackMutatePvp(auth.player, commitAttacker);
    }

    sendJson(res, 200, {
      ok: true,
      duplicate: false,
      rev: outcome.rev,
      revenge: !!revengeEntry,
      /* Фактически списанный лут — клиент обязан сверить локальные ресурсы. */
      loss: outcome.result.loss,
      /* Серверная дельта кубков (та же формула, что на клиенте). */
      trophies: outcome.result.trophies,
      trophyOffer: outcome.result.trophyOffer
    }, jsonHeaders);
    return true;
  }

  return false;
}

module.exports = {
  handlePvpRequest,
  applyAttack,
  pickOpponent,
  publicOpponent,
  makeOpponentToken,
  decodeOpponentToken,
  townHallLevel,
  isShielded,
  LOOT_SHARE,
  MAX_LOOT_BONUS,
  MAX_LOOT_SHARE,
  SHIELD_MS,
  MAX_LOG,
  MAX_ATTACK_IDS,
  MAX_ATTACKS_PER_DAY,
  TROPHY_LOSS,
  TROPHY_OFFER_MIN,
  TROPHY_OFFER_MAX,
  trophyOfferFor,
  trophyDelta,
  REVENGE_TTL_MS,
  REVENGE_COOLDOWN_MS,
  RECENT_OPPONENT_MS,
  authorize,
  rememberRecentEncounter,
  isRecentEncounter,
  resetRecentEncountersForTests,
  resetFallbackPvp: function () { FALLBACK_PVP.clear(); }
};
