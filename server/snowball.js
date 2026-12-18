/* SkyNew — «Снежки» / «Снежный привет»: безопасная социалка без текста.
 *
 * Маршруты (под существующим прокси /pvp/*):
 *   POST /pvp/snowball/inbox  {player,token} | {vk:{...}} | vk_*&sign
 *        → {ok, dayKey, items:[{id,from,kind,at}], count, limit, sent, gem}
 *   POST /pvp/snowball/send   + { opponentToken, kind?: 'snow'|'star'|'frost' }
 *        → только недавнему сопернику (журнал бурь/атак/выданный токен),
 *          3 отправки в день МСК, не больше 1 одному сопернику в день,
 *          входящих до 10/день (TTL 48ч, всего <=20).
 *   POST /pvp/snowball/open   + { id }
 *        → отмечает снежок открытым; первый открытый за день даёт право
 *          на +1 алмаз через /economy/claim (ключ event:ny26:snowball:<день>),
 *          серверный ledger и kill switch события сохраняются.
 *
 * Внутренние player-id/токены наружу не отдаются; отправитель в инбоксе —
 * только безопасное публичное имя (как в рейтинге). Произвольный текст и
 * ссылки запрещены. Метаданные живут в record.snowball облачной записи
 * (cloud.mutateMeta не меняет rev сейва).
 */
'use strict';

const crypto = require('crypto');
const timeModule = require('./time.js');
const eventsModule = require('./events.js');
const cloudModule = require('./cloud.js');
const pvp = require('./pvp.js');

const BODY_LIMIT = 8 * 1024;
const SNOWBALL_KINDS = cloudModule.SNOWBALL_KINDS;
const LIMITS = cloudModule.SNOWBALL_LIMITS;
const normalizeSnowballState = cloudModule.normalizeSnowballState;
const cleanSnowballName = cloudModule.cleanSnowballName;

let testNowMs = null;

function _setNow(ms) {
  if (ms == null) { testNowMs = null; return; }
  const n = Number(ms);
  testNowMs = Number.isFinite(n) ? n : null;
}

function _resetForTests() {
  testNowMs = null;
}

function resolveNow(nowMs) {
  if (testNowMs != null) return testNowMs;
  if (nowMs != null && Number.isFinite(Number(nowMs))) return Number(nowMs);
  try {
    const n = Number(timeModule.serverNow());
    if (Number.isFinite(n)) return n;
  } catch (e) { /* fallback */ }
  return Date.now();
}

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function hashKey(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex').slice(0, 16);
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

function readBody(req, limit) {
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
      resolve(Buffer.concat(chunks));
    });
    req.on('error', function (err) {
      if (done) return;
      done = true;
      reject(err);
    });
  });
}

async function readJsonBody(req, limit) {
  const raw = (await readBody(req, limit)).toString('utf8');
  if (!raw) return {};
  let parsed;
  try { parsed = JSON.parse(raw); } catch (e) {
    const err = new Error('bad_json');
    err.statusCode = 400;
    throw err;
  }
  if (!isPlainObject(parsed)) {
    const err = new Error('bad_json');
    err.statusCode = 400;
    throw err;
  }
  return parsed;
}

function authFailed(res, auth, cors) {
  sendJson(res, auth.error === 'not_configured' ? 503 : 403,
    { ok: false, error: auth.error }, cors);
}

function readRecord(cloud, key) {
  if (!cloud || !key) return null;
  try {
    if (typeof cloud._read === 'function') return cloud._read(key);
  } catch (e) { /* fallback ниже */ }
  try {
    if (typeof cloud.peek === 'function') {
      const p = cloud.peek(key);
      if (p) return { player: key, save: p.save, rev: p.rev };
    }
  } catch (e) { /* ignore */ }
  return null;
}

function tokenMatches(raw, token, opponentKey, config) {
  if (!raw || typeof raw !== 'string') return false;
  if (raw === token) return true;
  try {
    return pvp.decodeOpponentToken(raw, config) === opponentKey;
  } catch (e) { return false; }
}

/* Недавний соперник: подтверждённый журнал бурь/атак, серверный
   record.pvp.recent (после /pvp/result) или недавно выданный /pvp/opponent. */
function isRecentOpponent(cloud, senderRecord, senderKey, token, opponentKey, now, config) {
  if (pvp.isRecentEncounter(senderKey, token, now)) return true;
  const save = senderRecord && isPlainObject(senderRecord.save) ? senderRecord.save : {};
  const maxAge = LIMITS.recentOpponentMs;
  const defenseLog = Array.isArray(save.defenseLog) ? save.defenseLog : [];
  for (let i = 0; i < defenseLog.length; i++) {
    const e = defenseLog[i];
    if (!e || typeof e !== 'object') continue;
    const at = Number(e.at) || 0;
    if (!at || now - at < -60000 || now - at > maxAge) continue;
    if (tokenMatches(e.attackerToken, token, opponentKey, config)) return true;
  }
  const attackLog = Array.isArray(save.attackLog) ? save.attackLog : [];
  for (let i = 0; i < attackLog.length; i++) {
    const e = attackLog[i];
    if (!e || typeof e !== 'object') continue;
    const at = Number(e.at) || 0;
    if (!at || now - at < -60000 || now - at > maxAge) continue;
    if (tokenMatches(e.opponentToken, token, opponentKey, config)) return true;
  }
  const pvpState = isPlainObject(senderRecord && senderRecord.pvp) ? senderRecord.pvp : null;
  if (pvpState && isPlainObject(pvpState.recent)) {
    const ts = Number(pvpState.recent[hashKey(opponentKey)]) || 0;
    if (ts > 0 && now - ts >= 0 && now - ts <= maxAge) return true;
  }
  return false;
}

function gemClaimInfo(record, now) {
  const day = timeModule.serverDayKey(now);
  const key = 'event:ny26:snowball:' + day;
  const sb = normalizeSnowballState(record && record.snowball, now);
  const openedToday = sb.openedDay === day;
  let eventActive = false;
  try {
    const st = eventsModule.eventState(now);
    eventActive = !!(st.enabled && (st.phase === 'active' || st.phase === 'catchup'));
  } catch (e) { eventActive = false; }
  const ecoLedger = record && isPlainObject(record.economy) && isPlainObject(record.economy.ledger)
    ? record.economy.ledger : {};
  const saveLedger = record && isPlainObject(record.save) && isPlainObject(record.save.rewardLedger)
    ? record.save.rewardLedger : {};
  const claimed = !!(ecoLedger[key] || saveLedger[key]);
  return {
    dayKey: day,
    key: key,
    openedToday: openedToday,
    claimed: claimed,
    eventActive: eventActive,
    claimable: openedToday && eventActive && !claimed
  };
}

function inboxTodayCount(sb, today) {
  let n = 0;
  for (const it of sb.inbox) {
    if (timeModule.serverDayKey(it.t) === today) n += 1;
  }
  return n;
}

function rejectsText(body) {
  const bad = ['text', 'message', 'msg', 'link', 'url', 'body', 'caption'];
  for (const k of bad) {
    if (Object.prototype.hasOwnProperty.call(body, k) &&
        body[k] != null && String(body[k]).trim() !== '') {
      return true;
    }
  }
  return false;
}

async function handleSnowballRequest(req, res, url, config, cloud, corsHeaders) {
  const method = req.method || 'GET';
  const pathname = url && url.pathname ? url.pathname : '';
  const cors = Object.assign({}, corsHeaders || {});
  if (pathname.indexOf('/pvp/snowball/') !== 0) return false;
  if (method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method_not_allowed' }, cors);
    return true;
  }
  if (!cloud || typeof cloud.mutateMeta !== 'function') {
    sendJson(res, 503, { ok: false, error: 'not_configured' }, cors);
    return true;
  }

  let body;
  try {
    body = await readJsonBody(req, BODY_LIMIT);
  } catch (err) {
    sendJson(res, err.statusCode || 400,
      { ok: false, error: err.message === 'too_large' ? 'body_too_large' : 'bad_json' }, cors);
    return true;
  }

  const auth = pvp.authorize(body, config, cloud);
  if (!auth || !auth.ok) {
    authFailed(res, auth || { error: 'unauthorized' }, cors);
    return true;
  }

  const now = resolveNow();
  const today = timeModule.serverDayKey(now);

  if (pathname === '/pvp/snowball/inbox') {
    const record = readRecord(cloud, auth.player);
    if (!record) {
      const gem = gemClaimInfo({}, now);
      sendJson(res, 200, {
        ok: true, dayKey: today, items: [], count: 0,
        limit: LIMITS.inboxPerDay, totalLimit: LIMITS.inboxTotal,
        sent: { day: today, count: 0, limit: LIMITS.sendPerDay },
        gem: gem
      }, cors);
      return true;
    }
    const sb = normalizeSnowballState(record.snowball, now);
    const items = [];
    for (let i = sb.inbox.length - 1; i >= 0; i--) {
      const it = sb.inbox[i];
      if (it.o === true) continue;
      items.push({
        id: it.i,
        from: cleanSnowballName(it.f),
        kind: it.k,
        at: it.t
      });
    }
    const gem = gemClaimInfo(record, now);
    sendJson(res, 200, {
      ok: true,
      dayKey: today,
      items: items,
      count: items.length,
      limit: LIMITS.inboxPerDay,
      totalLimit: LIMITS.inboxTotal,
      sent: { day: today, count: sb.sent, limit: LIMITS.sendPerDay },
      gem: gem,
      updatedAt: new Date(now).toISOString()
    }, cors);
    return true;
  }

  if (pathname === '/pvp/snowball/send') {
    if (rejectsText(body)) {
      sendJson(res, 400, { ok: false, error: 'text_not_allowed' }, cors);
      return true;
    }
    const kind = body.kind == null || body.kind === '' ? 'snow' : String(body.kind);
    if (SNOWBALL_KINDS.indexOf(kind) < 0) {
      sendJson(res, 400, { ok: false, error: 'bad_kind' }, cors);
      return true;
    }
    const token = body.opponentToken == null ? '' : String(body.opponentToken);
    if (!token || token.length > 512) {
      sendJson(res, 400, { ok: false, error: 'bad_opponent_token' }, cors);
      return true;
    }
    const opponentKey = pvp.decodeOpponentToken(token, config);
    if (!opponentKey) {
      sendJson(res, 400, { ok: false, error: 'bad_opponent_token' }, cors);
      return true;
    }
    if (opponentKey === auth.player) {
      sendJson(res, 400, { ok: false, error: 'self_snowball' }, cors);
      return true;
    }
    const sender = readRecord(cloud, auth.player);
    if (!sender || !isPlainObject(sender.save)) {
      sendJson(res, 404, { ok: false, error: 'not_found' }, cors);
      return true;
    }
    if (!isRecentOpponent(cloud, sender, auth.player, token, opponentKey, now, config)) {
      sendJson(res, 403, { ok: false, error: 'not_recent_opponent' }, cors);
      return true;
    }
    const recipient = readRecord(cloud, opponentKey);
    if (!recipient || !isPlainObject(recipient.save)) {
      sendJson(res, 404, { ok: false, error: 'not_found' }, cors);
      return true;
    }
    const recipientSb = normalizeSnowballState(recipient.snowball, now);
    if (inboxTodayCount(recipientSb, today) >= LIMITS.inboxPerDay) {
      sendJson(res, 429, {
        ok: false, error: 'inbox_full', limit: LIMITS.inboxPerDay
      }, cors);
      return true;
    }

    const opponentHash = hashKey(opponentKey);
    const senderName = cleanSnowballName(sender.save.name);
    const reserved = cloud.mutateMeta(auth.player, function (record) {
      const sb = normalizeSnowballState(record.snowball, now);
      if (sb.to.indexOf(opponentHash) >= 0) {
        return { ok: false, error: 'duplicate', duplicate: true, sent: sb.sent };
      }
      if (sb.sent >= LIMITS.sendPerDay) {
        return { ok: false, error: 'snowball_limit', sent: sb.sent };
      }
      sb.sent += 1;
      sb.to.push(opponentHash);
      sb.sentDay = today;
      record.snowball = sb;
      return { ok: true, sent: sb.sent };
    });
    if (!reserved || reserved.ok !== true) {
      if (reserved && reserved.duplicate) {
        sendJson(res, 200, {
          ok: true, duplicate: true, kind: kind,
          sent: { day: today, count: Number(reserved.sent) || 0, limit: LIMITS.sendPerDay }
        }, cors);
        return true;
      }
      if (reserved && reserved.error === 'snowball_limit') {
        sendJson(res, 429, {
          ok: false, error: 'snowball_limit', day: today, limit: LIMITS.sendPerDay
        }, cors);
        return true;
      }
      if (reserved && reserved.error === 'not_found') {
        sendJson(res, 404, { ok: false, error: 'not_found' }, cors);
        return true;
      }
      sendJson(res, 500, { ok: false, error: 'send_failed' }, cors);
      return true;
    }

    let newId = '';
    const delivered = cloud.mutateMeta(opponentKey, function (record) {
      const sb = normalizeSnowballState(record.snowball, now);
      if (inboxTodayCount(sb, today) >= LIMITS.inboxPerDay) {
        return { ok: false, error: 'inbox_full' };
      }
      let seq = Math.max(0, Math.floor(Number(sb.seq) || 0)) + 1;
      let id = 's' + seq;
      while (sb.inbox.some(function (x) { return x.i === id; })) {
        seq += 1;
        id = 's' + seq;
      }
      sb.seq = seq;
      sb.inbox.push({
        i: id,
        f: senderName,
        k: kind,
        t: Math.floor(now),
        o: false
      });
      while (sb.inbox.length > LIMITS.inboxTotal) sb.inbox.shift();
      record.snowball = sb;
      newId = id;
      return { ok: true };
    });
    if (!delivered || delivered.ok !== true) {
      /* Откат резерва отправителя (на случай гонки/внешнего изменения). */
      try {
        cloud.mutateMeta(auth.player, function (record) {
          const sb = normalizeSnowballState(record.snowball, now);
          const idx = sb.to.indexOf(opponentHash);
          if (idx >= 0) {
            sb.to.splice(idx, 1);
            sb.sent = Math.max(0, sb.sent - 1);
            record.snowball = sb;
            return { ok: true };
          }
          return { ok: false, error: 'nothing_to_rollback' };
        });
      } catch (e) { /* ignore */ }
      if (delivered && delivered.error === 'inbox_full') {
        sendJson(res, 429, { ok: false, error: 'inbox_full', limit: LIMITS.inboxPerDay }, cors);
        return true;
      }
      sendJson(res, 500, { ok: false, error: 'send_failed' }, cors);
      return true;
    }

    sendJson(res, 200, {
      ok: true,
      duplicate: false,
      kind: kind,
      delivered: true,
      sent: { day: today, count: Number(reserved.sent) || 0, limit: LIMITS.sendPerDay }
    }, cors);
    return true;
  }

  if (pathname === '/pvp/snowball/open') {
    const id = body.id == null ? '' : String(body.id);
    if (!/^s\d{1,10}$/.test(id)) {
      sendJson(res, 400, { ok: false, error: 'bad_id' }, cors);
      return true;
    }
    const record = readRecord(cloud, auth.player);
    if (!record) {
      sendJson(res, 404, { ok: false, error: 'not_found' }, cors);
      return true;
    }
    let captured = null;
    const upd = cloud.mutateMeta(auth.player, function (rec) {
      const sb = normalizeSnowballState(rec.snowball, now);
      let idx = -1;
      for (let i = 0; i < sb.inbox.length; i++) {
        if (sb.inbox[i].i === id) { idx = i; break; }
      }
      if (idx < 0) return { ok: false, error: 'snowball_not_found' };
      const item = sb.inbox[idx];
      if (item.o === true) {
        captured = { already: true, kind: item.k, from: item.f };
        return { ok: false, error: 'already', already: true };
      }
      item.o = true;
      const firstToday = sb.openedDay !== today;
      if (firstToday) sb.openedDay = today;
      rec.snowball = sb;
      captured = { already: false, firstToday: firstToday, kind: item.k, from: item.f };
      return { ok: true };
    });
    if (!upd || upd.ok !== true) {
      if (upd && (upd.already || upd.error === 'already')) {
        const rec2 = readRecord(cloud, auth.player) || record;
        sendJson(res, 200, Object.assign({
          ok: true,
          already: true,
          gem: gemClaimInfo(rec2, now)
        }, captured ? { kind: captured.kind, from: captured.from } : {}), cors);
        return true;
      }
      if (upd && upd.error === 'snowball_not_found') {
        sendJson(res, 404, { ok: false, error: 'snowball_not_found' }, cors);
        return true;
      }
      sendJson(res, 500, { ok: false, error: 'open_failed' }, cors);
      return true;
    }
    const rec2 = readRecord(cloud, auth.player) || record;
    sendJson(res, 200, {
      ok: true,
      already: false,
      firstToday: !!(captured && captured.firstToday),
      kind: captured ? captured.kind : 'snow',
      from: captured ? captured.from : 'Игрок',
      gem: gemClaimInfo(rec2, now)
    }, cors);
    return true;
  }

  sendJson(res, 404, { ok: false, error: 'not_found' }, cors);
  return true;
}

module.exports = {
  handleSnowballRequest,
  gemClaimInfo,
  normalizeSnowballState,
  cleanSnowballName,
  SNOWBALL_KINDS,
  SNOWBALL_LIMITS: LIMITS,
  _setNow,
  _resetForTests,
  resolveNow
};
