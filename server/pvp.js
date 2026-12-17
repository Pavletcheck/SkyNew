/* SkyNew — реальные ПвП-нападения через облачные сейвы.
 *
 *  POST /pvp/opponent  {player, token} | {vk:{...}} | vk_*&sign  — сайт/ВК
 *  GET  /pvp/opponent?player=web:<32hex>&token=<64hex>            — совместимо
 *  GET  /pvp/opponent?vk_*&sign=...                               — ВКонтакте
 *      Ищет случайного чужого игрока с облачным сейвом:
 *      Цитадель >= 2, без активного щита, по возможности ближайший TH.
 *      Отдаёт только публичную часть базы (без токенов, аватара и заказов).
 *      Идентификатор соперника — непрозрачный opponentToken
 *      (base64url(playerKey) + HMAC), а не web:<id>/vk:<id>: клиент не
 *      должен узнавать внутренние ключи игроков.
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

const WEB_PLAYER_RE = /^web:[a-f0-9]{32}$/;
const VK_PLAYER_RE = /^vk:\d+$/;
const ATTACK_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const BUILDING_TYPE_RE = /^[a-z0-9_]{1,40}$/;

const MAX_LOG = 20;
const MAX_ATTACK_IDS = 200;
const LOOT_SHARE = 0.2;
/* Попутный ветер даёт до +5% к луту: база 20% (10% за ответную бурю). */
const MAX_LOOT_BONUS = 1.05;
const MAX_LOOT_SHARE = LOOT_SHARE * MAX_LOOT_BONUS;
const SHIELD_MS = 4 * 3600 * 1000;
const MAX_BUILDINGS = 800;
const BODY_LIMIT = 16 * 1024;
const REVENGE_TTL_MS = 24 * 3600 * 1000;
const REVENGE_COOLDOWN_MS = 12 * 3600 * 1000;

/* Ответная буря: кто уже ответил и когда отвечал в последний раз.
   Живёт в памяти процесса: после рестарта защита от повторов мягче,
   зато не трогает ревизию облачного сейва (иначе клиент ловит 409). */
const REVENGE_USED = new Map();
const REVENGE_LAST = new Map();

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

function fromBase64url(text) {
  const s = String(text).replace(/-/g, '+').replace(/_/g, '/');
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  return Buffer.from(s + pad, 'base64').toString('utf8');
}

function tokenSignature(payload, config) {
  return base64url(
    crypto.createHmac('sha256', tokenSecret(config)).update(payload, 'utf8').digest()
  );
}

function safeEqualText(a, b) {
  const left = Buffer.from(String(a), 'utf8');
  const right = Buffer.from(String(b), 'utf8');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

/* web:<id>/vk:<id> → opaque token. Токен не раскрывает ключ без секрета. */
function makeOpponentToken(playerKey, config) {
  const key = String(playerKey || '');
  if (!WEB_PLAYER_RE.test(key) && !VK_PLAYER_RE.test(key)) return '';
  const payload = base64url(Buffer.from(key, 'utf8'));
  return payload + '.' + tokenSignature(payload, config);
}

/* Обратная операция с проверкой HMAC. null — токен битый/поддельный. */
function decodeOpponentToken(token, config) {
  const text = token == null ? '' : String(token);
  const dot = text.indexOf('.');
  if (dot <= 0 || dot !== text.lastIndexOf('.')) return null;
  const payload = text.slice(0, dot);
  const signature = text.slice(dot + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(payload) || !/^[A-Za-z0-9_-]+$/.test(signature)) return null;
  if (!safeEqualText(tokenSignature(payload, config), signature)) return null;
  let key;
  try {
    key = fromBase64url(payload);
  } catch (e) {
    return null;
  }
  if (!WEB_PLAYER_RE.test(key) && !VK_PLAYER_RE.test(key)) return null;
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
    if (!b || b.type !== 'townhall') continue;
    const level = Math.floor(Number(b.level) || 0);
    if (level > best) best = level;
  }
  return best;
}

/* Активный щит проверяем по абсолютному времени; Date.now() на сервере.
   Тихий час (quietUntil) — второй щит: ночью входящие бури не приходят. */
function isShielded(save, now) {
  const until = Number(save && save.shieldUntil);
  if (isFinite(until) && until > now) return true;
  const quiet = Number(save && save.quietUntil);
  return isFinite(quiet) && quiet > now;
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

  return {
    /* Внутренний ключ (web:/vk:) наружу не отдаём — только HMAC-токен. */
    token: makeOpponentToken(record.player, config),
    name: name,
    th: th,
    trophies: clampInt(save.trophies, 0, 10000000),
    buildings: out,
    resources: {
      gold: clampInt(res.gold, 0, 1e12),
      elixir: clampInt(res.elixir, 0, 1e12),
      dark: clampInt(res.dark, 0, 1e12)
    },
    shieldUntil: clampInt(save.shieldUntil, 0, now + 365 * 24 * 3600 * 1000)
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
    const save = record.save;
    if (!isPlainObject(save)) continue;
    const th = townHallLevel(save);
    if (th < minDefTH) continue;
    if (isShielded(save, now)) continue;
    valid.push({
      record: record,
      th: th,
      trophies: clampInt(save.trophies, 0, 10000000)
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
    attackId: opts.attackId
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

  return { ok: true, loss: loss, id: seq, stars: stars };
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

    const now = Date.now();
    const self = cloud.peek(auth.player);
    const attackerSave = self && self.save ? self.save : null;
    const attackerTH = attackerSave ? Math.max(1, townHallLevel(attackerSave)) : 2;
    const attackerTrophies = attackerSave
      ? clampInt(attackerSave.trophies, 0, 10000000) : 0;
    const opponent = pickOpponent(cloud.saves(), auth.player, attackerTH, attackerTrophies, now);
    const publicPart = opponent ? publicOpponent(opponent, now, config) : null;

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
    const now = Date.now();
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
    if (REVENGE_USED.get(auth.player + '|' + entry.id)) {
      sendJson(res, 409, { ok: false, error: 'revenge_used' }, jsonHeaders);
      return true;
    }
    const last = REVENGE_LAST.get(auth.player) || 0;
    if (now - last < REVENGE_COOLDOWN_MS) {
      sendJson(res, 429, {
        ok: false, error: 'revenge_cooldown',
        retryIn: REVENGE_COOLDOWN_MS - (now - last)
      }, jsonHeaders);
      return true;
    }
    const allRecords = cloud.saves();
    const record = allRecords.find(function (r) { return r && r.player === opponentKey; });
    if (!record || !record.save) {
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

    /* Основной путь — непрозрачный opponentToken с проверкой HMAC.
       Старый opponent=web:<id>/vk:<id> принимаем для совместимости с
       уже установленными клиентами (ключи и так случайные). */
    let opponentKey = '';
    if (body.opponentToken != null) {
      opponentKey = decodeOpponentToken(body.opponentToken, config) || '';
      if (!opponentKey) {
        sendJson(res, 400, { ok: false, error: 'bad_opponent_token' }, jsonHeaders);
        return true;
      }
    } else {
      const legacy = body.opponent == null ? '' : String(body.opponent);
      if (!WEB_PLAYER_RE.test(legacy) && !VK_PLAYER_RE.test(legacy)) {
        sendJson(res, 400, { ok: false, error: 'bad_opponent' }, jsonHeaders);
        return true;
      }
      opponentKey = legacy;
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

    /* Ответная буря: проверяем, что это ответ на реальную запись из
       собственного журнала, не старше 24 часов, и что 12-часовой
       кулдаун ещё не истёк. */
    const revengeId = clampInt(body.revengeId, 0, 1000000000);
    let revengeEntry = null;
    if (revengeId > 0) {
      const self = cloud.peek(auth.player);
      const log = (self && self.save && Array.isArray(self.save.defenseLog)) ? self.save.defenseLog : [];
      revengeEntry = log.find(function (e) {
        return e && e.real === true && Number(e.id) === revengeId &&
          e.attackerToken === body.opponentToken;
      }) || null;
      if (!revengeEntry) {
        sendJson(res, 400, { ok: false, error: 'bad_revenge' }, jsonHeaders);
        return true;
      }
      const now = Date.now();
      if (now - Number(revengeEntry.at || 0) > REVENGE_TTL_MS) {
        sendJson(res, 409, { ok: false, error: 'revenge_expired' }, jsonHeaders);
        return true;
      }
      if (REVENGE_USED.get(auth.player + '|' + revengeId)) {
        sendJson(res, 409, { ok: false, error: 'revenge_used' }, jsonHeaders);
        return true;
      }
      const last = REVENGE_LAST.get(auth.player) || 0;
      if (now - last < REVENGE_COOLDOWN_MS) {
        sendJson(res, 429, {
          ok: false, error: 'revenge_cooldown',
          retryIn: REVENGE_COOLDOWN_MS - (now - last)
        }, jsonHeaders);
        return true;
      }
    }

    const lootBonusRaw = Number(body.lootBonus);
    const lootBonus = isFinite(lootBonusRaw)
      ? Math.max(1, Math.min(MAX_LOOT_BONUS, lootBonusRaw)) : 1;
    const lootShare = LOOT_SHARE * (revengeEntry ? 0.5 : 1) * lootBonus;

    const outcome = cloud.update(opponentKey, function (save) {
      return applyAttack(save, {
        now: Date.now(),
        attackId: attackId,
        stars: clampInt(body.stars, 0, 3),
        loot: {
          gold: clampInt(loot.gold, 0, 1e12),
          elixir: clampInt(loot.elixir, 0, 1e12),
          dark: clampInt(loot.dark, 0, 1e12)
        },
        attackerName: attackerName,
        attackerToken: makeOpponentToken(auth.player, config),
        lootShare: lootShare
      });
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

    if (revengeEntry) {
      REVENGE_USED.set(auth.player + '|' + revengeId, Date.now());
      REVENGE_LAST.set(auth.player, Date.now());
    }

    sendJson(res, 200, {
      ok: true,
      duplicate: false,
      rev: outcome.rev,
      revenge: !!revengeEntry,
      /* Фактически списанный лут — клиент обязан сверить локальные ресурсы. */
      loss: outcome.result.loss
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
  MAX_ATTACK_IDS
};
