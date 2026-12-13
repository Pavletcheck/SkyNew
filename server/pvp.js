/* SkyNew — реальные ПвП-нападения через облачные сейвы.
 *
 *  GET  /pvp/opponent?player=web:<32hex>&token=<64hex>   — сайт
 *  GET  /pvp/opponent?vk_*&sign=...                      — ВКонтакте
 *      Ищет случайного чужого игрока с облачным сейвом:
 *      Цитадель >= 2, без активного щита, по возможности ближайший TH.
 *      Отдаёт только публичную часть базы (без токенов, аватара и заказов).
 *
 *  POST /pvp/result  { opponent, attackId, stars, loot, attackerName, ...auth }
 *      Записывает реальный отчёт в defenseLog защитника, списывает лут
 *      (не больше 20% каждого ресурса), обновляет ревизию сейва.
 *      Идемпотентно по attackId: повтор не списывает лут второй раз.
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
const LOOT_SHARE = 0.2;
const SHIELD_MS = 4 * 3600 * 1000;
const MAX_BUILDINGS = 800;
const BODY_LIMIT = 16 * 1024;

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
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

/* Активный щит проверяем по абсолютному времени; Date.now() на сервере. */
function isShielded(save, now) {
  const until = Number(save && save.shieldUntil);
  return isFinite(until) && until > now;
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

function publicOpponent(record, now) {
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
    key: String(record.player),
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

/* Случайный чужой игрок: Цитадель >= 2, без щита. Сначала пробуем TH ±1
   от атакующего, иначе — любого. Случайный индекс убирает перекос
   в сторону первого файла в каталоге. */
function pickOpponent(records, selfKey, attackerTH, now) {
  const valid = [];
  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    if (!record || !record.player || record.player === selfKey) continue;
    const save = record.save;
    if (!isPlainObject(save)) continue;
    const th = townHallLevel(save);
    if (th < 2) continue;
    if (isShielded(save, now)) continue;
    valid.push({ record: record, th: th });
  }
  if (!valid.length) return null;

  let pool = valid.filter(function (item) {
    return Math.abs(item.th - attackerTH) <= 1;
  });
  if (!pool.length) pool = valid;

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

  /* Идемпотентность: тот же attackId не списывает лут повторно. */
  for (let i = 0; i < save.defenseLog.length; i++) {
    const e = save.defenseLog[i];
    if (e && e.attackId === opts.attackId) return { ok: false, error: 'duplicate' };
  }

  if (isShielded(save, opts.now)) return { ok: false, error: 'shielded' };

  const resources = isPlainObject(save.resources) ? save.resources : (save.resources = {});
  const loss = { gold: 0, elixir: 0, dark: 0 };
  let beforeTotal = 0;
  let lostTotal = 0;

  for (const cur of ['gold', 'elixir', 'dark']) {
    const before = Math.max(0, Math.floor(Number(resources[cur]) || 0));
    beforeTotal += before;
    const want = Math.max(0, Math.floor(Number(opts.loot && opts.loot[cur]) || 0));
    const cap = Math.floor(before * LOOT_SHARE);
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
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, jsonHeaders);
      return true;
    }

    const source = {};
    url.searchParams.forEach(function (value, key) { source[key] = value; });
    const auth = authorize(source, config, cloud);
    if (!auth.ok) {
      authFailed(res, auth, jsonHeaders);
      return true;
    }

    const now = Date.now();
    const self = cloud.peek(auth.player);
    const attackerTH = self && self.save ? Math.max(1, townHallLevel(self.save)) : 2;
    const opponent = pickOpponent(cloud.saves(), auth.player, attackerTH, now);

    sendJson(res, 200, {
      ok: true,
      opponent: opponent ? publicOpponent(opponent, now) : null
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

    const opponent = body.opponent == null ? '' : String(body.opponent);
    if (!WEB_PLAYER_RE.test(opponent) && !VK_PLAYER_RE.test(opponent)) {
      sendJson(res, 400, { ok: false, error: 'bad_opponent' }, jsonHeaders);
      return true;
    }
    if (opponent === auth.player) {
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

    const outcome = cloud.update(opponent, function (save) {
      return applyAttack(save, {
        now: Date.now(),
        attackId: attackId,
        stars: clampInt(body.stars, 0, 3),
        loot: {
          gold: clampInt(loot.gold, 0, 1e12),
          elixir: clampInt(loot.elixir, 0, 1e12),
          dark: clampInt(loot.dark, 0, 1e12)
        },
        attackerName: attackerName
      });
    });

    if (!outcome.ok) {
      if (outcome.error === 'duplicate') {
        sendJson(res, 200, { ok: true, duplicate: true }, jsonHeaders);
        return true;
      }
      if (outcome.error === 'shielded') {
        sendJson(res, 409, { ok: false, error: 'shielded' }, jsonHeaders);
        return true;
      }
      if (outcome.error === 'not_found') {
        sendJson(res, 404, { ok: false, error: 'not_found' }, jsonHeaders);
        return true;
      }
      sendJson(res, 400, { ok: false, error: outcome.error || 'bad_save' }, jsonHeaders);
      return true;
    }

    sendJson(res, 200, {
      ok: true,
      duplicate: false,
      rev: outcome.rev,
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
  townHallLevel,
  LOOT_SHARE,
  SHIELD_MS,
  MAX_LOG
};
