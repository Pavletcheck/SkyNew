/* SkyNew — клиент «Снежков» / «Снежного привета» (без текста).
 *
 * API:
 *   Sky.Snowball.inbox()                 — POST /pvp/snowball/inbox (кэш + событие)
 *   Sky.Snowball.send(opponentToken, kind, opts) — POST /pvp/snowball/send
 *   Sky.Snowball.open(id)                — POST /pvp/snowball/open + claim +1 алмаза
 *   Sky.Snowball.state() / unread()      — последний известный инбокс
 *   Sky.Snowball.errorText(code)         — понятные сообщения об ошибках
 *
 * Авторизация — те же данные Cloud.authPayload(), что у /save/* и /pvp/*:
 * токен/подпись уходят только в теле POST, не в query. В инбоксе нет
 * внутренних id/токенов — только безопасное имя отправителя и вид снежка.
 * Аналитика: snowball_sent / snowball_opened / snowball_blocked (без PII).
 */
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);
  root.Sky = root.Sky || {};
  const SB = root.Sky.Snowball = root.Sky.Snowball || {};

  const FETCH_TIMEOUT = 8000;
  const KINDS = ['snow', 'star', 'frost'];
  const REFRESH_MIN_MS = 30000;
  let state = null;
  let lastFetchAt = 0;
  let bound = false;
  let inflight = null;

  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }

  function sky() { return root.Sky || {}; }

  function baseUrl() {
    const cfg = (sky().Config && sky().Config.PAYMENTS) || {};
    const url = cfg.url ? String(cfg.url).replace(/\/+$/, '') : '';
    if (url) return url;
    try {
      return (root.location && root.location.origin) ? String(root.location.origin) : '';
    } catch (e) { return ''; }
  }

  function authPayload() {
    try {
      const C = sky().Cloud;
      if (C && typeof C.authPayload === 'function') {
        const a = C.authPayload();
        if (isObj(a) && (a.player || a.vk || a.tg)) return a;
      }
    } catch (e) { /* ignore */ }
    try {
      const Eco = sky().Economy;
      if (Eco && typeof Eco.authPayload === 'function') {
        const a = Eco.authPayload();
        if (isObj(a) && (a.player || a.vk || a.tg)) return a;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function track(name, props) {
    try {
      if (sky().Track && typeof sky().Track.event === 'function') {
        sky().Track.event(name, props || {});
      }
    } catch (e) { /* ignore */ }
  }

  function emitChanged() {
    try {
      const Bus = sky().Bus;
      if (Bus && typeof Bus.emit === 'function') Bus.emit('snowball:changed', { unread: SB.unread() });
    } catch (e) { /* ignore */ }
  }

  function requestJson(path, body, timeoutMs) {
    if (typeof fetch !== 'function' || !baseUrl()) {
      return Promise.resolve({ status: 0, json: {}, offline: true });
    }
    const init = {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    };
    let timer = null;
    let ctrl = null;
    try {
      if (typeof AbortController === 'function') {
        ctrl = new AbortController();
        init.signal = ctrl.signal;
        timer = setTimeout(function () {
          try { ctrl.abort(); } catch (e) { /* ignore */ }
        }, Number(timeoutMs) > 0 ? Number(timeoutMs) : FETCH_TIMEOUT);
      }
    } catch (e) { ctrl = null; }
    return fetch(baseUrl() + path, init).then(function (res) {
      if (timer) { try { clearTimeout(timer); } catch (e) { /* ignore */ } }
      return res.json().catch(function () { return {}; }).then(function (json) {
        return { status: Number(res && res.status) || 0, json: isObj(json) ? json : {} };
      });
    }, function () {
      if (timer) { try { clearTimeout(timer); } catch (e) { /* ignore */ } }
      return { status: 0, json: {}, offline: true };
    });
  }

  function cleanItem(raw) {
    if (!isObj(raw)) return null;
    const id = typeof raw.id === 'string' && /^s\d{1,10}$/.test(raw.id) ? raw.id : '';
    if (!id) return null;
    const from = String(raw.from == null ? 'Игрок' : raw.from)
      .replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 32) || 'Игрок';
    const kind = KINDS.indexOf(raw.kind) >= 0 ? raw.kind : 'snow';
    const at = Number(raw.at) > 0 ? Math.floor(Number(raw.at)) : 0;
    return { id: id, from: from, kind: kind, at: at };
  }

  function cleanGem(raw) {
    const g = isObj(raw) ? raw : {};
    return {
      dayKey: String(g.dayKey || '').slice(0, 10),
      key: String(g.key || '').slice(0, 60),
      openedToday: g.openedToday === true,
      claimed: g.claimed === true,
      eventActive: g.eventActive === true,
      claimable: g.claimable === true
    };
  }

  function cleanState(json) {
    const items = (Array.isArray(json.items) ? json.items : [])
      .map(cleanItem).filter(Boolean).slice(0, 20);
    const sent = isObj(json.sent) ? json.sent : {};
    return {
      ok: true,
      dayKey: String(json.dayKey || '').slice(0, 10),
      items: items,
      count: items.length,
      limit: Math.max(1, Math.floor(Number(json.limit) || 10)),
      totalLimit: Math.max(1, Math.floor(Number(json.totalLimit) || 20)),
      sent: {
        day: String(sent.day || '').slice(0, 10),
        count: Math.max(0, Math.floor(Number(sent.count) || 0)),
        limit: Math.max(1, Math.floor(Number(sent.limit) || 3))
      },
      gem: cleanGem(json.gem),
      updatedAt: json.updatedAt || null
    };
  }

  SB.state = function () { return state; };
  SB.unread = function () { return state && Array.isArray(state.items) ? state.items.length : 0; };
  SB.gemClaimable = function () { return !!(state && state.gem && state.gem.claimable); };

  SB.inbox = function (opts) {
    const o = opts || {};
    const auth = authPayload();
    if (!auth) return Promise.resolve({ ok: false, error: 'unauthorized', offline: true });
    if (!o.force && Date.now() - lastFetchAt < 5000) {
      return Promise.resolve(state || { ok: false, error: 'offline', offline: true });
    }
    if (inflight) return inflight;
    const body = Object.assign({}, auth);
    const p = requestJson('/pvp/snowball/inbox', body).then(function (res) {
      const j = res.json || {};
      if (res.status === 200 && j.ok === true) {
        state = cleanState(j);
        lastFetchAt = Date.now();
        emitChanged();
        return state;
      }
      return {
        ok: false,
        error: j.error || (res.status === 0 ? 'offline' : ('http_' + res.status)),
        offline: res.status === 0 || res.status >= 500
      };
    }).then(function (out) {
      if (inflight === p) inflight = null;
      return out;
    }, function () {
      if (inflight === p) inflight = null;
      return { ok: false, error: 'offline', offline: true };
    });
    inflight = p;
    return p;
  };

  SB.refresh = function (opts) {
    const o = opts || {};
    if (!o.force && Date.now() - lastFetchAt < REFRESH_MIN_MS && state) {
      return Promise.resolve(state);
    }
    return SB.inbox(o);
  };

  SB.send = function (opponentToken, kind, opts) {
    const o = opts || {};
    const source = String(o.source || 'ui').replace(/[^a-z0-9_]/gi, '').slice(0, 16) || 'ui';
    const token = opponentToken == null ? '' : String(opponentToken);
    const k = kind == null || kind === '' ? 'snow' : String(kind);
    const safeKind = KINDS.indexOf(k) >= 0 ? k : 'snow';
    if (!token) {
      track('snowball_blocked', { reason: 'bad_token', kind: safeKind, source: source });
      return Promise.resolve({ ok: false, error: 'bad_token' });
    }
    const auth = authPayload();
    if (!auth) {
      track('snowball_blocked', { reason: 'unauthorized', kind: safeKind, source: source });
      return Promise.resolve({ ok: false, error: 'unauthorized', offline: true });
    }
    const body = Object.assign({}, auth, { opponentToken: token, kind: safeKind });
    return requestJson('/pvp/snowball/send', body).then(function (res) {
      const j = res.json || {};
      if (res.status === 200 && j.ok === true) {
        track('snowball_sent', {
          kind: safeKind, source: source, duplicate: j.duplicate === true
        });
        try {
          const Bus = sky().Bus;
          if (Bus && typeof Bus.emit === 'function') {
            Bus.emit('snowball:sent', { kind: safeKind, duplicate: j.duplicate === true });
          }
        } catch (e) { /* ignore */ }
        return {
          ok: true, duplicate: j.duplicate === true, kind: safeKind,
          sent: isObj(j.sent) ? j.sent : null
        };
      }
      const code = j.error || (res.status === 0 ? 'offline' : ('http_' + res.status));
      track('snowball_blocked', { reason: String(code).slice(0, 32), kind: safeKind, source: source });
      return {
        ok: false, error: code, offline: res.status === 0 || res.status >= 500,
        status: res.status
      };
    });
  };

  function claimSnowballGem(gemKey) {
    const key = String(gemKey || '');
    if (!key) return Promise.resolve({ ok: false, error: 'offline' });
    const Eco = sky().Economy;
    if (!Eco || typeof Eco.claim !== 'function') {
      return Promise.resolve({ ok: false, error: 'offline' });
    }
    try {
      return Promise.resolve(Eco.claim('event', null, { key: key })).then(function (r) {
        return r || { ok: false, error: 'claim_failed' };
      }, function () {
        return { ok: false, error: 'offline' };
      });
    } catch (e) {
      return Promise.resolve({ ok: false, error: 'offline' });
    }
  }

  SB.open = function (id) {
    const sid = id == null ? '' : String(id);
    if (!/^s\d{1,10}$/.test(sid)) {
      track('snowball_blocked', { reason: 'bad_id', action: 'open' });
      return Promise.resolve({ ok: false, error: 'bad_id' });
    }
    const auth = authPayload();
    if (!auth) {
      track('snowball_blocked', { reason: 'unauthorized', action: 'open' });
      return Promise.resolve({ ok: false, error: 'unauthorized', offline: true });
    }
    const body = Object.assign({}, auth, { id: sid });
    return requestJson('/pvp/snowball/open', body).then(function (res) {
      const j = res.json || {};
      if (res.status !== 200 || j.ok !== true) {
        const code = j.error || (res.status === 0 ? 'offline' : ('http_' + res.status));
        track('snowball_blocked', { reason: String(code).slice(0, 32), action: 'open' });
        return {
          ok: false, error: code, offline: res.status === 0 || res.status >= 500,
          status: res.status
        };
      }
      const kind = KINDS.indexOf(j.kind) >= 0 ? j.kind : 'snow';
      const gem = cleanGem(j.gem);
      track('snowball_opened', {
        kind: kind, already: j.already === true, first_today: j.firstToday === true
      });
      /* Убираем открытый снежок из локального кэша сразу. */
      if (state && Array.isArray(state.items)) {
        const next = state.items.filter(function (it) { return it.id !== sid; });
        state.items = next;
        state.count = next.length;
        if (gem.dayKey) state.gem = gem;
        emitChanged();
      }
      const out = {
        ok: true, already: j.already === true, firstToday: j.firstToday === true,
        kind: kind, from: String(j.from == null ? 'Игрок' : j.from).slice(0, 32),
        gem: gem, gemReward: null
      };
      if (!gem.claimable || !gem.key) return out;
      return claimSnowballGem(gem.key).then(function (claim) {
        const ok = !!(claim && claim.ok === true);
        const already = !!(claim && claim.already === true);
        if (ok) {
          out.gemReward = { gems: already ? 0 : Math.max(0, Number(claim.reward && claim.reward.gems) || 1), already: already };
          if (state && state.gem) {
            state.gem.claimed = true;
            state.gem.claimable = false;
            emitChanged();
          }
        } else if (claim && claim.error === 'event_disabled') {
          out.gemDisabled = true;
        }
        return out;
      });
    });
  };

  /* Забрать отложенный +1 алмаз за первый открытый сегодня снежок
     (например, если сеть пропала между open и claim). */
  SB.claimGem = function () {
    const gem = state && state.gem ? state.gem : null;
    if (!gem || !gem.claimable || !gem.key) {
      return Promise.resolve({ ok: false, error: 'not_eligible' });
    }
    return claimSnowballGem(gem.key).then(function (claim) {
      if (claim && claim.ok) {
        if (state && state.gem) {
          state.gem.claimed = true;
          state.gem.claimable = false;
          emitChanged();
        }
        return {
          ok: true, already: claim.already === true,
          reward: claim.reward || { gems: claim.already ? 0 : 1 }
        };
      }
      return claim || { ok: false, error: 'claim_failed' };
    });
  };

  SB.errorText = function (code) {
    switch (String(code || '')) {
      case 'snowball_limit': return 'Сегодня уже отправлено 3 снежка — попробуй завтра';
      case 'inbox_full': return 'У соперника сегодня уже много снежков';
      case 'not_recent_opponent': return 'Снежок можно отправить только недавнему сопернику';
      case 'self_snowball': return 'Себе снежок не отправить';
      case 'text_not_allowed': return 'Снежок — только без текста и ссылок';
      case 'bad_kind': return 'Такого снежка нет';
      case 'snowball_not_found': return 'Снежок уже открыт или пропал';
      case 'event_disabled': return 'Событие сейчас недоступно';
      case 'not_eligible': return 'Награда пока недоступна';
      case 'unauthorized': return 'Войди в облако, чтобы отправлять снежки';
      case 'offline': return 'Нет связи с сервером';
      case 'bad_token': return 'Соперник уже не в списке недавних';
      default: return 'Не удалось выполнить действие';
    }
  };

  SB.bind = function () {
    if (bound) return;
    bound = true;
    try {
      const Bus = sky().Bus;
      if (Bus && typeof Bus.on === 'function') {
        Bus.on('scene:changed', function () {
          if (SB._refreshing) return;
          if (Date.now() - lastFetchAt < REFRESH_MIN_MS) return;
          if (!authPayload()) return;
          SB._refreshing = true;
          SB.refresh().then(function () { SB._refreshing = false; },
            function () { SB._refreshing = false; });
        });
      }
    } catch (e) { /* ignore */ }
  };

  SB._resetForTests = function () {
    state = null;
    lastFetchAt = 0;
    inflight = null;
    bound = false;
    SB._refreshing = false;
  };
  SB._KINDS = KINDS;

  SB.bind();
  if (root.Sky && root.Sky.Bus && typeof root.Sky.Bus.on === 'function') {
    try {
      root.Sky.Bus.on('game:reset', function () { SB._resetForTests(); SB.bind(); });
    } catch (e) { /* ignore */ }
  }
})();
