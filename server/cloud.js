/* SkyNew — облачные сейвы.
 *
 * Сервер хранит полный прогресс игрока и является источником истины.
 * Клиент присылает сейв с ожидаемой ревизией; если ревизия устарела —
 * получает 409 и обязан перечитать серверный сейв.
 *
 * Идентичность:
 *   - сайт:  player = "web:<32 hex>", token = "<64 hex>" (хранится хеш);
 *   - ВК:    player = "vk:<vk_user_id>", подпись launch-параметров (sign).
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
const { LEGACY_IDS, migrateLegacySave, migrateLegacyRecord } = require('./legacy_ids.js');
const { validateName, nameKey } = require('./names.js');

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

    fs.mkdirSync(this.dir, { recursive: true });
    this.tokensFile = path.join(this.dir, 'tokens.json');
    this.tokens = readJson(this.tokensFile, { version: CLOUD_VERSION, players: {} });
    if (!isPlainObject(this.tokens) || !isPlainObject(this.tokens.players)) {
      this.tokens = { version: CLOUD_VERSION, players: {} };
    }
  }

  _playerFile(player) {
    return path.join(this.dir, sha256(player) + '.json');
  }

  _read(player) {
    const record = readJson(this._playerFile(player), null);
    if (!isPlainObject(record)) return null;
    if (!Number.isInteger(record.rev) || !isPlainObject(record.save)) return null;
    if (!isPlainObject(record.delivered)) record.delivered = {};
    if (!isPlainObject(record.revoked)) record.revoked = {};
    record.player = String(player);
    migrateLegacyRecord(record);
    return record;
  }

  _write(player, record) {
    record.version = CLOUD_VERSION;
    record.player = String(player);
    writeJsonAtomic(this._playerFile(player), record);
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

  /* Удаление данных игрока по его требованию (правила ВК 1.1.10). */
  deleteAll(player) {
    const key = String(player);
    try {
      fs.unlinkSync(this._playerFile(key));
    } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err;
    }
    if (this.tokens.players[key]) {
      delete this.tokens.players[key];
      writeJsonAtomic(this.tokensFile, this.tokens);
    }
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
      credited: injected.credited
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
      pvp: record.pvp != null ? record.pvp : null
    };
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

    const result = mutate(record.save, record);
    if (!result || result.ok !== true) {
      return result && typeof result === 'object' ? result : { ok: false, error: 'update_failed' };
    }

    record.rev += 1;
    record.updated_at = new Date().toISOString();
    this._write(player, record);
    return { ok: true, rev: record.rev, result: result };
  }

  /* Имя занято другим игроком? Сравнение без регистра/лишних пробелов. */
  nameTakenByOther(player, name) {
    const key = nameKey(name);
    if (!key) return false;
    const self = String(player);
    for (const record of this.saves()) {
      if (!record || String(record.player) === self) continue;
      const other = record.save && typeof record.save.name === 'string' ? record.save.name : '';
      if (other && nameKey(other) === key) return true;
    }
    return false;
  }

  put(player, rev, save) {
    migrateLegacySave(save);
    const problem = saveProblem(save, this.maxBytes);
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

    /* Смена/установка имени: запрещённые слова и уникальность. Неизменное
       старое имя не перепроверяем, чтобы не блокировать синхронизацию
       легаси-сейвов с дублями. */
    const prevName = record && isPlainObject(record.save) && typeof record.save.name === 'string'
      ? record.save.name : '';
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

    const now = new Date().toISOString();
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
    next.rev = expected + 1;
    next.save = save;
    next.updated_at = now;
    this._write(player, next);

    return {
      ok: true,
      rev: next.rev,
      updated_at: next.updated_at,
      credited: injected.credited,
      orders: injected.orders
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
    } else {
      auth = cloud.authVk(vkParamsFrom(body), config.appId, config.appSecret);
    }
    if (!auth.ok) {
      sendJson(res, auth.error === 'not_configured' ? 503 : 403,
        { ok: false, error: auth.error }, jsonHeaders);
      return true;
    }

    cloud.deleteAll(auth.player);
    if (typeof forget === 'function') forget(auth.player);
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
  DEFAULT_MAX_BYTES
};
