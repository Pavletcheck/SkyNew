/* SkyNew — клиент кланов: состояние, API, чат, рейтинг, сезонные войны.
 *
 * Сервер — источник истины. Все запросы авторизуются тем же
 * Cloud.authPayload(), что /save/* и /pvp/* (токен/подпись только в теле POST).
 * В памяти хранится последнее состояние для UI; локально в сейв не пишется.
 */
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);
  root.Sky = root.Sky || {};
  const Clan = root.Sky.Clan = root.Sky.Clan || {};

  const FETCH_TIMEOUT = 8000;
  const OUTBOX_KEY = 'skyname_clan_war_outbox_v1';
  const OUTBOX_MAX = 10;
  const MAX_WAR_ROSTER = 20;
  const MAX_MEMBERS = 100;
  const SEASON_DAYS = 10;
  const CREATE_TH = 4;
  const CREATE_GEMS = 50;
  const WAR_ATTACKS_PER_DAY = 5;
  const WAR_WIN_GEMS = 25;

  let data = null;
  let loaded = false;
  let loading = false;
  let error = '';
  let searchCache = null;
  let ratingCache = null;
  let lastRefreshAt = 0;
  let inflight = null;
  let outboxBusy = false;
  let bound = false;

  function sky() { return root.Sky || {}; }
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }

  function baseUrl() {
    const cfg = (sky().Config && sky().Config.PAYMENTS) || {};
    const url = cfg.url ? String(cfg.url).replace(/\/+$/, '') : '';
    if (url) return url;
    try { return (root.location && root.location.origin) ? String(root.location.origin) : ''; }
    catch (e) { return ''; }
  }

  function authPayload() {
    try {
      const C = sky().Cloud;
      if (C && typeof C.authPayload === 'function') {
        const a = C.authPayload();
        if (isObj(a) && (a.player || a.vk || a.tg)) return a;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function request(path, opts) {
    const o = opts || {};
    const base = baseUrl();
    if (typeof fetch !== 'function' || !base) {
      return Promise.resolve({ status: 0, json: { ok: false, error: 'offline' }, offline: true });
    }
    const init = {
      method: o.method || 'POST',
      credentials: 'omit',
      cache: 'no-store',
      headers: {}
    };
    if (o.method !== 'GET') {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(o.body || {});
    }
    let timer = null;
    try {
      if (typeof AbortController === 'function') {
        const ctrl = new AbortController();
        init.signal = ctrl.signal;
        timer = setTimeout(function () { try { ctrl.abort(); } catch (e) { /* ignore */ } }, FETCH_TIMEOUT);
      }
    } catch (e) { /* ignore */ }
    return fetch(base + path, init).then(function (res) {
      if (timer) { try { clearTimeout(timer); } catch (e) { /* ignore */ } }
      return res.json().catch(function () { return {}; }).then(function (json) {
        return { status: Number(res && res.status) || 0, json: isObj(json) ? json : {}, offline: false };
      });
    }, function () {
      if (timer) { try { clearTimeout(timer); } catch (e) { /* ignore */ } }
      return { status: 0, json: { ok: false, error: 'offline' }, offline: true };
    });
  }

  function postClan(pathname, body) {
    const auth = authPayload();
    if (!auth) return Promise.resolve({ ok: false, error: 'unauthorized', offline: true, status: 0 });
    return request('/clan/' + pathname, {
      method: 'POST',
      body: Object.assign({}, auth, body || {})
    }).then(function (res) {
      const j = res.json || {};
      const out = Object.assign({}, j);
      if (out.ok !== true) {
        if (!out.error) out.error = res.status === 0 ? 'offline' : ('http_' + res.status);
        out.offline = !!res.offline || res.status === 0 || res.status >= 500;
      }
      out.status = res.status;
      return out;
    });
  }

  function syncCloud(s) {
    if (!isObj(s)) return;
    try {
      const C = sky().Cloud;
      if (!C) return;
      const cloudRev = Math.max(0, Math.floor(Number(s.cloudRev) || 0));
      const resources = isObj(s.resources) ? s.resources : null;
      if (cloudRev > (Number(C.rev) || 0)) {
        C.rev = cloudRev;
        C._lastError = '';
        C.offline = false;
      }
      const S = sky().State;
      const g = S && S.game;
      if (resources && g) {
        if (!isObj(g.resources)) g.resources = {};
        let changed = false;
        for (const cur of ['gold', 'elixir', 'dark', 'gems']) {
          const v = Math.max(0, Math.floor(Number(resources[cur]) || 0));
          if (Number(g.resources[cur]) !== v) { g.resources[cur] = v; changed = true; }
        }
        if (changed) {
          try { if (typeof S.changed === 'function') S.changed(); } catch (e) { /* ignore */ }
        }
      }
    } catch (e) { /* ignore */ }
  }

  function applyState(s) {
    if (!isObj(s) || s.ok === false) return false;
    data = s;
    loaded = true;
    error = '';
    lastRefreshAt = Date.now();
    syncCloud(s);
    emitChanged();
    return true;
  }

  function emitChanged() {
    try {
      const Bus = sky().Bus;
      if (Bus && typeof Bus.emit === 'function') {
        Bus.emit('clan:changed', { loaded: loaded, inClan: !!(data && data.clan) });
      }
    } catch (e) { /* ignore */ }
  }

  function refresh(opts) {
    const o = opts || {};
    if (inflight && !o.force) return inflight;
    if (!authPayload()) {
      return Promise.resolve({ ok: false, error: 'unauthorized', offline: true });
    }
    loading = true;
    const p = postClan('state', {}).then(function (res) {
      loading = false;
      if (res.ok === true) {
        applyState(res);
        try { Clan.flushOutbox(); } catch (e) { /* ignore */ }
        return res;
      }
      error = res.error || 'error';
      try {
        const Bus = sky().Bus;
        if (Bus && typeof Bus.emit === 'function') Bus.emit('clan:changed', { loaded: loaded, error: error });
      } catch (e) { /* ignore */ }
      return res;
    }, function () {
      loading = false;
      return { ok: false, error: 'offline', offline: true };
    });
    if (inflight && !o.force) return inflight;
    inflight = p;
    p.then(function () { if (inflight === p) inflight = null; },
      function () { if (inflight === p) inflight = null; });
    return p;
  }

  function refreshIfStale(maxAgeMs) {
    const age = maxAgeMs != null ? maxAgeMs : 30000;
    if (loading) return Promise.resolve(data);
    if (loaded && Date.now() - lastRefreshAt < age) return Promise.resolve(data);
    return refresh();
  }

  function action(name, body) {
    return postClan(name, body || {}).then(function (res) {
      if (res.ok === true) {
        if (res.state) applyState(res.state);
        else if (name !== 'war/target' && name !== 'war/result' && name !== 'apply' && name !== 'chat') {
          try { refresh({ force: true }); } catch (e) { /* ignore */ }
        }
      }
      return res;
    });
  }

  function publicGet(pathname) {
    return request(pathname, { method: 'GET' }).then(function (res) {
      const j = res.json || {};
      const out = Object.assign({}, j);
      if (out.ok !== true && !out.error) out.error = res.offline ? 'offline' : ('http_' + res.status);
      return out;
    });
  }

  /* ---------- поиск/рейтинг ---------- */

  Clan.search = function (query) {
    const q = String(query == null ? '' : query).trim().slice(0, 40);
    return publicGet('/clan/list?q=' + encodeURIComponent(q) + '&limit=30').then(function (j) {
      if (j.ok === true && Array.isArray(j.clans)) {
        searchCache = { q: q, clans: j.clans };
        return { ok: true, clans: j.clans, q: q };
      }
      return { ok: false, error: j.error || 'offline', clans: [] };
    });
  };
  Clan.lastSearch = function () { return searchCache; };

  Clan.rating = function () {
    return publicGet('/clan/rating?limit=50').then(function (j) {
      if (j.ok === true && Array.isArray(j.clans)) {
        ratingCache = j;
        return j;
      }
      return { ok: false, error: j.error || 'offline', clans: [] };
    });
  };
  Clan.lastRating = function () { return ratingCache; };

  /* ---------- действия ---------- */

  Clan.create = function (name, tag, description) {
    return action('create', { name: name, tag: tag, description: description || '' });
  };
  Clan.apply = function (clanId, message) {
    return action('apply', { clanId: clanId, message: message || '' });
  };
  Clan.accept = function (applicationId) {
    return action('accept', { applicationId: applicationId });
  };
  Clan.reject = function (applicationId) {
    return action('reject', { applicationId: applicationId });
  };
  Clan.invite = function (name) {
    return postClan('invite', { name: name }).then(function (res) {
      if (res.ok === true) { try { refresh({ force: true }); } catch (e) { /* ignore */ } }
      return res;
    });
  };
  Clan.acceptInvite = function (inviteId) {
    return action('invite-accept', { inviteId: inviteId });
  };
  Clan.declineInvite = function (inviteId) {
    return action('invite-decline', { inviteId: inviteId });
  };
  Clan.leave = function () { return action('leave', {}); };
  Clan.kick = function (memberId) { return action('kick', { memberId: memberId }); };
  Clan.setRole = function (memberId, role) { return action('role', { memberId: memberId, role: role }); };
  Clan.transfer = function (memberId) { return action('transfer', { memberId: memberId }); };
  Clan.disband = function () { return action('disband', {}); };
  Clan.settings = function (payload) { return action('settings', payload || {}); };

  Clan.sendChat = function (text) {
    return postClan('chat', { text: text }).then(function (res) {
      if (res.ok === true && res.message && data && Array.isArray(data.chat)) {
        data.chat.push(res.message);
        if (data.chat.length > 50) data.chat = data.chat.slice(-50);
        emitChanged();
      }
      return res;
    });
  };

  Clan.enterWar = function (roster) {
    return action('war/enter', { roster: Array.isArray(roster) ? roster.slice(0, MAX_WAR_ROSTER) : [] });
  };
  Clan.cancelWar = function () { return action('war/cancel', {}); };

  /* ---------- бой с зеркалом ---------- */

  Clan.attackMirror = function (mirrorId) {
    return postClan('war/target', { mirrorId: String(mirrorId || '') }).then(function (res) {
      if (res.ok !== true) return res;
      const P = sky().Pvp;
      if (!P || typeof P.opponentEntry !== 'function' || typeof P.start !== 'function') {
        return { ok: false, error: 'battle_unavailable' };
      }
      const entry = P.opponentEntry(res.opponent);
      if (!entry || !entry.enemy) return { ok: false, error: 'bad_mirror' };
      entry.clanWar = {
        mirrorId: String(res.mirror && res.mirror.mirrorId || mirrorId),
        matchId: String(res.mirror && res.mirror.matchId || ''),
        seasonId: String(res.mirror && res.mirror.seasonId || ''),
        defenderName: String(res.mirror && res.mirror.name || 'Игрок')
      };
      const started = P.start(entry);
      if (!started) return { ok: false, error: 'battle_failed' };
      return { ok: true, started: true };
    });
  };

  function newAttackId() {
    try {
      const c = root.crypto || (typeof crypto !== 'undefined' ? crypto : null);
      if (c && typeof c.getRandomValues === 'function') {
        const bytes = new Uint8Array(16);
        c.getRandomValues(bytes);
        let out = '';
        for (let i = 0; i < bytes.length; i++) {
          out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
        }
        return out;
      }
    } catch (e) { /* ignore */ }
    let out = '';
    for (let i = 0; i < 32; i++) out += '0123456789abcdef'[Math.floor(Math.random() * 16)];
    return out;
  }

  function readOutbox() {
    try {
      const raw = root.localStorage && root.localStorage.getItem(OUTBOX_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(function (e) {
        return isObj(e) && typeof e.mirrorId === 'string' && typeof e.attackId === 'string';
      }) : [];
    } catch (e) { return []; }
  }
  function writeOutbox(list) {
    try {
      if (root.localStorage) root.localStorage.setItem(OUTBOX_KEY, JSON.stringify((list || []).slice(0, OUTBOX_MAX)));
    } catch (e) { /* ignore */ }
  }
  function queueOutbox(entry) {
    const list = readOutbox();
    if (list.some(function (e) { return e.attackId === entry.attackId; })) return;
    list.push(entry);
    writeOutbox(list.length > OUTBOX_MAX ? list.slice(-OUTBOX_MAX) : list);
  }

  Clan.flushOutbox = function () {
    if (outboxBusy) return Promise.resolve();
    const list = readOutbox();
    if (!list.length) return Promise.resolve();
    const auth = authPayload();
    if (!auth) return Promise.resolve();
    const C = sky().Cloud;
    const me = C && C.playerKey ? String(C.playerKey) : '';
    const item = list[0];
    if (item.playerKey && me && item.playerKey !== me) return Promise.resolve();
    outboxBusy = true;
    return postClan('war/result', {
      mirrorId: item.mirrorId,
      attackId: item.attackId,
      stars: item.stars
    }).then(function (res) {
      outboxBusy = false;
      if (res.ok === true) {
        const rest = readOutbox().filter(function (e) { return e.attackId !== item.attackId; });
        writeOutbox(rest);
        try { refresh({ force: true }); } catch (e) { /* ignore */ }
        return Clan.flushOutbox();
      }
      if (!res.offline && res.error !== 'offline') {
        const rest = readOutbox().filter(function (e) { return e.attackId !== item.attackId; });
        writeOutbox(rest);
        return Clan.flushOutbox();
      }
      return null;
    }, function () { outboxBusy = false; return null; });
  };

  /* Вызывается боем при завершении клановой войны (см. battle.js finish). */
  Clan.onBattleFinished = function (res, war) {
    if (!war || !war.mirrorId) return Promise.resolve({ ok: false, error: 'bad_war' });
    const stars = Math.max(0, Math.min(3, Math.floor(Number(res && res.stars) || 0)));
    const payload = {
      mirrorId: String(war.mirrorId),
      attackId: newAttackId(),
      stars: stars
    };
    const C = sky().Cloud;
    const playerKey = C && C.playerKey ? String(C.playerKey) : '';
    return postClan('war/result', payload).then(function (out) {
      if (out.ok === true) {
        const pts = Math.max(0, Math.floor(Number(out.points) || 0));
        try {
          if (sky().UI && sky().UI.toast) {
            sky().UI.toast(out.duplicate ? 'Бой уже учтён в войне'
              : ('Вклад в войну: +' + pts + ' ' + (pts === 1 ? 'очко' : (pts >= 2 && pts <= 4 ? 'очка' : 'очков'))),
              pts > 0 ? 'good' : 'bad', '#i-swords');
          }
        } catch (e) { /* ignore */ }
        try { refresh({ force: true }); } catch (e) { /* ignore */ }
        return out;
      }
      if (out.offline) {
        queueOutbox({ playerKey: playerKey, mirrorId: payload.mirrorId, attackId: payload.attackId, stars: stars });
        try {
          if (sky().UI && sky().UI.toast) sky().UI.toast('Нет связи — результат войны отправится позже', 'bad', '#i-clock');
        } catch (e) { /* ignore */ }
      } else {
        try {
          if (sky().UI && sky().UI.toast) sky().UI.toast(Clan.errorText(out.error), 'bad', '#i-x');
        } catch (e) { /* ignore */ }
      }
      return out;
    });
  };

  /* ---------- сводка для профиля/хаба ---------- */

  Clan.state = function () { return data; };
  Clan.loaded = function () { return loaded; };
  Clan.loading = function () { return loading; };
  Clan.error = function () { return error; };
  Clan.authAvailable = function () { return !!authPayload(); };

  Clan.summary = function () {
    if (!data) return { loaded: false, inClan: false };
    const c = data.clan;
    if (!c) return { loaded: true, inClan: false, applications: 0 };
    const war = data.war || {};
    const match = war.match || null;
    return {
      loaded: true,
      inClan: true,
      id: c.id,
      name: c.name,
      tag: c.tag,
      role: data.role || 'member',
      members: c.members ? c.members.length : 0,
      maxMembers: c.maxMembers || MAX_MEMBERS,
      rating: c.rating || 0,
      applications: (data.applications || []).length,
      warEntered: !!war.entered,
      warMatched: !!(match && !match.finalized),
      warWaiting: !!war.waiting,
      warEndsAt: war.endsAt || 0,
      lastWar: data.lastWar || null
    };
  };

  Clan.roleLabel = function (role) {
    if (role === 'leader') return 'Лидер';
    if (role === 'officer') return 'Офицер';
    return 'Участник';
  };

  Clan.formatLeft = function (ms) {
    const s = Math.max(0, Math.ceil(Number(ms || 0) / 1000));
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (d > 0) return d + 'д ' + h + 'ч';
    if (h > 0) return h + 'ч ' + m + 'м';
    if (m > 0) return m + 'м';
    return s + 'с';
  };

  Clan.errorText = function (code) {
    const map = {
      unauthorized: 'Нужен вход в облако',
      offline: 'Нет связи с сервером',
      not_in_clan: 'Ты не в клане',
      already_in_clan: 'Ты уже в клане',
      already_applied: 'Заявка уже отправлена',
      too_many_applications: 'Слишком много активных заявок',
      applications_full: 'В клане слишком много заявок',
      clan_full: 'В клане нет свободных мест',
      tag_taken: 'Этот тег уже занят',
      name_taken: 'Клан с таким названием уже есть',
      need_citadel: 'Нужна Цитадель 4',
      need_gems: 'Нужно 50 алмазов',
      bad_name: 'Название: 3–24 символа, буквы/цифры/пробел/дефис',
      bad_tag: 'Тег: 2–5 букв или цифр',
      bad_description: 'Описание до 160 символов',
      name_forbidden: 'Это название запрещено',
      tag_forbidden: 'Этот тег запрещён',
      tag_reserved: 'Этот тег зарезервирован',
      description_forbidden: 'В описании запрещённые слова или ссылки',
      bad_application: 'Сообщение заявки содержит запрещённые слова или ссылки',
      bad_message: 'Сообщение пустое или слишком длинное',
      message_forbidden: 'В чате запрещены ссылки и мат',
      chat_cooldown: 'Не так быстро — подожди секунду',
      profile_cooldown: 'Название и тег можно менять раз в 7 дней',
      not_officer: 'Нужны права офицера',
      not_leader: 'Только лидер может это сделать',
      cannot_kick_leader: 'Лидера нельзя исключить',
      cannot_change_leader: 'Роль лидера не меняется',
      cannot_kick_self: 'Нельзя исключить себя',
      not_allowed: 'Недостаточно прав',
      leader_cannot_leave: 'Сначала передай лидерство или распусти клан',
      war_active: 'Нельзя во время активной войны',
      cooldown: 'Подожди перед вступлением в клан',
      flagged: 'Действие недоступно для этого аккаунта',
      empty_roster: 'Выбери хотя бы одного участника войны',
      roster_too_large: 'В войне участвует до 20 игроков',
      member_unavailable: 'У выбранного игрока нет доступной базы',
      already_in_war: 'Клан уже участвует в этой войне',
      already_matched: 'Соперник уже найден',
      season_ended: 'Сезон войны завершён',
      not_in_war: 'Клан не участвует в войне',
      not_in_roster: 'Ты не в списке участников войны',
      war_disabled: 'Войны кланов временно отключены',
      attack_limit: 'На сегодня лимит атак исчерпан',
      pair_limit: 'Это зеркало уже атаковано сегодня',
      mirror_limit: 'Это зеркало уже атаковали слишком много раз',
      mirror_not_found: 'Зеркало не найдено',
      application_not_found: 'Заявка не найдена',
      member_not_found: 'Участник не найден',
      invite_not_found: 'Приглашение уже неактуально',
      player_not_found: 'Игрок с таким именем не найден',
      player_in_clan: 'Игрок уже состоит в клане',
      already_invited: 'Этому игроку уже отправлено приглашение',
      invites_full: 'Слишком много активных приглашений',
      bad_mirror: 'Не удалось открыть зеркало боя',
      battle_unavailable: 'Бой сейчас недоступен'
    };
    return map[String(code || '')] || 'Не удалось выполнить действие';
  };

  Clan.bind = function () {
    if (bound) return;
    bound = true;
    const maybeInitialRefresh = function () {
      const C = sky().Cloud;
      if (!authPayload() || loaded || loading) return;
      if (C && C._everSynced === false) return;
      refresh();
    };
    try {
      const Bus = sky().Bus;
      if (Bus && typeof Bus.on === 'function') {
        Bus.on('cloud:status', maybeInitialRefresh);
        Bus.on('save:status', maybeInitialRefresh);
        Bus.on('scene:changed', function (name) {
          if (name === 'village' && authPayload()) refreshIfStale(30000);
        });
        Bus.on('game:reset', function () {
          data = null; loaded = false; error = ''; searchCache = null; ratingCache = null;
          emitChanged();
        });
        Bus.on('online', function () { if (authPayload() && loaded) refresh({ force: true }); });
      }
    } catch (e) { /* ignore */ }
    if (root.addEventListener) {
      try { root.addEventListener('online', function () { if (authPayload()) Clan.flushOutbox(); }); } catch (e) { /* ignore */ }
    }
    /* Первичная загрузка после инициализации облака. */
    try {
      if (typeof setTimeout === 'function') {
        setTimeout(maybeInitialRefresh, 1500);
      }
    } catch (e) { /* ignore */ }
  };

  Clan._resetForTests = function () {
    data = null; loaded = false; loading = false; error = '';
    searchCache = null; ratingCache = null; lastRefreshAt = 0; inflight = null; outboxBusy = false;
  };
  Clan._OUTBOX_KEY = OUTBOX_KEY;
  Clan._MAX_WAR_ROSTER = MAX_WAR_ROSTER;
  Clan._MAX_MEMBERS = MAX_MEMBERS;
  Clan._SEASON_DAYS = SEASON_DAYS;
  Clan._CREATE_TH = CREATE_TH;
  Clan._CREATE_GEMS = CREATE_GEMS;
  Clan._WAR_ATTACKS_PER_DAY = WAR_ATTACKS_PER_DAY;
  Clan._WAR_WIN_GEMS = WAR_WIN_GEMS;
  Clan.refreshIfStale = refreshIfStale;
  Clan.refresh = refresh;

  Clan.bind();
})();
