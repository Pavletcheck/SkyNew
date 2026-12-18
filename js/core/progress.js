/* SkyNew — единые селекторы прогресса для UI.
 *
 * Контракт:
 *   Sky.Progress.summary()      — сводка уровня/лиги/наград/дел/обороны/ПвЕ
 *   Sky.Progress.badges()       — счётчики для бейджей хаба/вкладок
 *   Sky.Progress.leagueProgress(trophies)
 *   Sky.Progress.pickOrder(id) / claimOrder()
 *   Sky.Progress.claimDaily(id, weekly) / claimAllRewards()
 *   Sky.Progress.dailyGiftAvailable() / claimDailyGift()
 *
 * Все геттеры чистые: не мутируют сейв. Команды явно вызывают State.
 * Модуль безопасен до загрузки UI-модулей (Sky.Achievements, Sky.Quests,
 * Sky.Leagues, Sky.Pve): использует State API и guard'ы.
 */
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);
  root.Sky = root.Sky || {};
  const P = root.Sky.Progress = root.Sky.Progress || {};

  const DEFAULT_LEAGUES = [
    { id: 'meadows', name: 'Лига Бриза', min: 0, color: '#7bd389', reward: 0 },
    { id: 'cliffs', name: 'Лига Ветров', min: 400, color: '#8fc7e8', reward: 5 },
    { id: 'storms', name: 'Лига Гроз', min: 1000, color: '#a78bfa', reward: 7 },
    { id: 'sky', name: 'Небесная лига', min: 1800, color: '#ffd257', reward: 10 },
    { id: 'legend', name: 'Легенды небес', min: 3000, color: '#ff9a88', reward: 15 }
  ];
  const PVE_MAX_DEFAULT = 50;
  const TOTAL_STARS_DEFAULT = 150;

  function isObj(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function hasOwn(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  }

  function stateApi() {
    return root.Sky && root.Sky.State ? root.Sky.State : null;
  }

  function game() {
    const S = stateApi();
    return S && S.game ? S.game : null;
  }

  function safeCall(fn, fallback) {
    try { return fn(); } catch (e) { return fallback; }
  }

  function economyOnline() {
    try {
      const E = root.Sky && root.Sky.Economy;
      return !!(E && typeof E.ready === 'function' &&
        typeof E.claimAll === 'function' &&
        typeof E.tryClaim === 'function' && E.ready());
    } catch (e) { return false; }
  }

  function num(v, def) {
    const n = Number(v);
    return Number.isFinite(n) ? n : (def || 0);
  }

  function clampInt(v, min, max) {
    const n = Math.round(Number(v) || 0);
    return Math.max(min, Math.min(max, n));
  }

  /* ================= лиги ================= */
  function leagueList() {
    const L = root.Sky && root.Sky.Leagues;
    if (L && Array.isArray(L.list) && L.list.length) return L.list;
    return DEFAULT_LEAGUES;
  }

  function leagueRewardOf(id) {
    const R = root.Sky && root.Sky.Rewards;
    if (R && typeof R.leagueReward === 'function') {
      const v = Number(R.leagueReward(id));
      if (Number.isFinite(v)) return v;
    }
    for (const l of DEFAULT_LEAGUES) if (l.id === id) return l.reward || 0;
    return 0;
  }

  function leagueProgress(trophies) {
    const t = Math.max(0, Math.round(num(trophies, 0)));
    const list = leagueList();
    let idx = 0;
    for (let i = 0; i < list.length; i++) {
      if (list[i] && t >= num(list[i].min, 0)) idx = i;
    }
    const cur = list[idx] || DEFAULT_LEAGUES[0];
    const nxt = idx + 1 < list.length ? list[idx + 1] : null;
    const curMin = num(cur.min, 0);
    let into = 0, need = 0, left = 0, pct = 100;
    if (nxt) {
      const nxtMin = num(nxt.min, curMin);
      need = Math.max(1, nxtMin - curMin);
      into = Math.max(0, Math.min(need, t - curMin));
      left = Math.max(0, nxtMin - t);
      pct = Math.max(0, Math.min(100, Math.round(into / need * 100)));
    }
    const track = list.map(function (l, i) {
      return {
        id: l.id,
        name: l.name,
        min: num(l.min, 0),
        color: l.color || '',
        reward: leagueRewardOf(l.id),
        reached: t >= num(l.min, 0),
        active: i === idx
      };
    });
    return {
      id: cur.id,
      name: cur.name,
      color: cur.color || '',
      min: curMin,
      index: idx,
      trophies: t,
      next: nxt ? {
        id: nxt.id, name: nxt.name, min: num(nxt.min, 0), color: nxt.color || ''
      } : null,
      nextId: nxt ? nxt.id : null,
      nextAt: nxt ? num(nxt.min, 0) : null,
      into: into,
      need: need,
      left: left,
      pct: pct,
      max: !nxt,
      track: track
    };
  }
  P.leagueProgress = leagueProgress;

  /* ================= уровень ================= */
  function levelInfo() {
    const g = game();
    const S = stateApi();
    let info = null;
    if (S && typeof S.xpInfo === 'function') info = safeCall(function () { return S.xpInfo(); }, null);
    if (!isObj(info)) {
      info = {
        level: 1, xp: g ? num(g.xp, 0) : 0, into: 0, need: 100,
        pct: 0, max: false, nextReward: null
      };
    }
    return {
      level: num(info.level, 1),
      xp: num(info.xp, 0),
      base: num(info.base, 0),
      next: num(info.next, 0),
      into: num(info.into, 0),
      need: Math.max(1, num(info.need, 1)),
      pct: clampInt(info.pct, 0, 100),
      max: !!info.max,
      nextReward: info.nextReward || null
    };
  }

  /* ================= достижения ================= */
  function achievementInfo(g) {
    const out = { earned: 0, total: 0, ready: 0, gems: 0, list: [] };
    if (!g) return out;
    if (isObj(g.achievements)) {
      for (const k in g.achievements) {
        if (!hasOwn(g.achievements, k)) continue;
        if (g.achievements[k]) out.earned += 1;
      }
    }
    const A = root.Sky && root.Sky.Achievements;
    if (!A) return out;
    out.total = Math.max(0, num(A.total, Array.isArray(A.list) ? A.list.length : 0));
    if (typeof A.claimable === 'function') {
      const hadProp = hasOwn(g, 'achievements');
      const arr = safeCall(function () { return A.claimable(g); }, []);
      // claimable() внутри вызывает bag(g), который мог создать пустой объект.
      if (!hadProp && g.achievements && isObj(g.achievements) &&
          Object.keys(g.achievements).length === 0) {
        try { delete g.achievements; } catch (e) { /* ignore */ }
      }
      if (Array.isArray(arr)) {
        out.ready = arr.length;
        out.gems = arr.reduce(function (s, a) {
          return s + Math.max(0, num(a && a.reward, 0));
        }, 0);
        out.list = arr.map(function (a) {
          return {
            id: a && a.id,
            title: a && a.title,
            reward: num(a && a.reward, 0),
            group: a && a.group
          };
        });
      }
    } else if (typeof A.claimableCount === 'function') {
      const hadProp = hasOwn(g, 'achievements');
      out.ready = Math.max(0, num(safeCall(function () { return A.claimableCount(); }, 0), 0));
      if (!hadProp && g.achievements && isObj(g.achievements) &&
          Object.keys(g.achievements).length === 0) {
        try { delete g.achievements; } catch (e) { /* ignore */ }
      }
    }
    return out;
  }

  /* ================= квесты ================= */
  function questInfo(g) {
    const out = { done: 0, total: 0, allDone: false };
    if (!g) return out;
    const Q = root.Sky && root.Sky.Quests;
    if (!Q) {
      if (isObj(g.quests) && isObj(g.quests.claimed)) {
        for (const k in g.quests.claimed) {
          if (hasOwn(g.quests.claimed, k) && g.quests.claimed[k]) out.done += 1;
        }
      }
      return out;
    }
    const hadQuests = hasOwn(g, 'quests');
    const hadClaimed = isObj(g.quests) ? hasOwn(g.quests, 'claimed') : false;
    let done = 0;
    if (typeof Q.doneCount === 'function') {
      done = safeCall(function () { return Q.doneCount(); }, 0);
    } else if (typeof Q.tutorialDone === 'function') {
      const all = !!safeCall(function () { return Q.tutorialDone(); }, false);
      done = all ? Math.max(0, num(Q.total, 0)) : 0;
    }
    // doneCount использует ensureState — убираем возможный пустой контейнер.
    if (!hadQuests && g.quests && isObj(g.quests)) {
      const claimed = g.quests.claimed;
      const emptyClaimed = !claimed || (isObj(claimed) && Object.keys(claimed).length === 0);
      if (emptyClaimed && Object.keys(g.quests).length <= 1) {
        try { delete g.quests; } catch (e) { /* ignore */ }
      }
    } else if (hadQuests && !hadClaimed && isObj(g.quests) && isObj(g.quests.claimed) &&
               Object.keys(g.quests.claimed).length === 0) {
      try { delete g.quests.claimed; } catch (e) { /* ignore */ }
    }
    out.done = Math.max(0, Math.round(num(done, 0)));
    out.total = Math.max(0, Math.round(num(Q.total, 0)));
    out.allDone = out.total > 0 && out.done >= out.total;
    return out;
  }

  /* ================= дела / приказ ================= */
  function dailyTasks(weekly) {
    const S = stateApi();
    if (!S || typeof S.dailyTasks !== 'function') return [];
    const arr = safeCall(function () { return S.dailyTasks(!!weekly); }, []);
    return Array.isArray(arr) ? arr : [];
  }

  function rawOrder() {
    const S = stateApi();
    if (!S || typeof S.dailyOrder !== 'function') return { picked: false, choices: [] };
    return safeCall(function () { return S.dailyOrder(); }, { picked: false, choices: [] }) ||
      { picked: false, choices: [] };
  }

  function orderChoiceDefs(fallbackChoices) {
    if (Array.isArray(fallbackChoices) && fallbackChoices.length) return fallbackChoices;
    const S = stateApi();
    if (S && typeof S._dailyOrderDefs === 'function') {
      return safeCall(function () { return S._dailyOrderDefs(); }, []) || [];
    }
    return [];
  }

  function orderSummary(raw) {
    const o = isObj(raw) ? raw : rawOrder();
    const def = o.def || null;
    return {
      picked: !!o.picked,
      def: def,
      progress: Math.max(0, num(o.progress, 0)),
      goal: Math.max(0, num(o.goal, def ? def.goal : 0)),
      ready: !!(o.picked && o.ready),
      claimed: !!o.claimed,
      choices: orderChoiceDefs(o.choices)
    };
  }

  /* ================= событие «Зимний караван / Снежные маяки» ================= */
  function eventRewardsInfo() {
    const Ev = root.Sky && root.Sky.Events;
    if (!Ev || typeof Ev.readySummary !== 'function') {
      return { ready: 0, gems: 0, enabled: false, active: false };
    }
    const s = safeCall(function () { return Ev.readySummary(); }, null);
    if (!isObj(s)) return { ready: 0, gems: 0, enabled: false, active: false };
    return {
      ready: Math.max(0, Math.floor(num(s.ready, 0))),
      gems: Math.max(0, Math.floor(num(s.gems, 0))),
      enabled: !!s.enabled,
      active: !!s.active,
      phase: s.phase || 'disabled',
      doorsClaimed: Math.max(0, Math.floor(num(s.doorsClaimed, 0))),
      doorsTotal: Math.max(0, Math.floor(num(s.doorsTotal, 0))),
      points: Math.max(0, Math.floor(num(s.points, 0))),
      tier: Math.max(0, Math.floor(num(s.tier, 0))),
      tiersTotal: Math.max(0, Math.floor(num(s.tiersTotal, 0))),
      snowClaimed: Math.max(0, Math.floor(num(s.snowClaimed, 0))),
      snowTotal: Math.max(0, Math.floor(num(s.snowTotal, 0))),
      yearbookClaimed: !!s.yearbookClaimed,
      driftsToday: Math.max(0, Math.floor(num(s.driftsToday, 0))),
      driftsPerDay: Math.max(1, Math.floor(num(s.driftsPerDay, 3))),
      driftsTotal: Math.max(0, Math.floor(num(s.driftsTotal, 0))),
      driftsNext: Math.max(0, Math.floor(num(s.driftsNext, 10))),
      driftReady: !!s.driftReady,
      bossStars: Math.max(0, Math.min(3, Math.floor(num(s.bossStars, 0)))),
      bossBest: Math.max(0, Math.min(100, Math.floor(num(s.bossBest, 0)))),
      bossAttempts: Math.max(0, Math.floor(num(s.bossAttempts, 0))),
      bossClaimed: !!s.bossClaimed,
      bossReady: !!s.bossReady,
      bossAvailable: !!s.bossAvailable,
      bossState: typeof s.bossState === 'string' ? s.bossState : 'disabled'
    };
  }

  /* ================= награды ================= */
  function collect() {
    const g = game() || {};
    const level = levelInfo();
    const trophies = Math.max(0, Math.round(num(g.trophies, 0)));
    const league = leagueProgress(trophies);
    const dailyList = dailyTasks(false);
    const weeklyList = dailyTasks(true);
    const order = orderSummary(rawOrder());
    const achievements = achievementInfo(game());
    const quests = questInfo(game());
    const event = eventRewardsInfo();

    const dailyReady = dailyList.filter(function (t) { return !!t.ready; });
    const weeklyReady = weeklyList.filter(function (t) { return !!t.ready; });
    const dailyGems = dailyReady.reduce(function (s, t) { return s + Math.max(0, num(t.reward, 0)); }, 0);
    const weeklyGems = weeklyReady.reduce(function (s, t) { return s + Math.max(0, num(t.reward, 0)); }, 0);
    const orderReady = !!(order.picked && order.ready);
    const orderGems = orderReady && order.def ? Math.max(0, num(order.def.reward, 0)) : 0;
    const orderPick = !order.picked;
    const councilCount = dailyReady.length + weeklyReady.length + (orderReady ? 1 : 0);
    const councilGems = dailyGems + weeklyGems + orderGems;
    /* Сезон/событие учитываются отдельно (вкладка «Сезон» в окне ёлочки):
       в «Награды» и «Забрать всё» они больше не попадают. */
    const total = councilCount + achievements.ready;
    const totalGems = councilGems + achievements.gems;

    const rewards = {
      total: total,
      gems: totalGems,
      council: { count: councilCount, gems: councilGems },
      daily: { count: dailyReady.length, gems: dailyGems },
      weekly: { count: weeklyReady.length, gems: weeklyGems },
      achievements: { count: achievements.ready, gems: achievements.gems },
      event: { count: event.ready, gems: event.gems },
      order: {
        picked: order.picked,
        ready: orderReady,
        unpicked: orderPick,
        gems: orderGems
      }
    };

    const S = stateApi();
    let defense = { unlocked: false, unseen: 0, shieldMs: 0, quietMs: 0 };
    if (S) {
      defense.unlocked = !!safeCall(function () {
        return typeof S.defenseUnlocked === 'function' ? S.defenseUnlocked() : false;
      }, false);
      defense.unseen = Math.max(0, Math.round(num(safeCall(function () {
        return typeof S.unseenRaids === 'function' ? S.unseenRaids() : 0;
      }, 0), 0)));
      defense.shieldMs = Math.max(0, num(safeCall(function () {
        return typeof S.shieldLeft === 'function' ? S.shieldLeft() : 0;
      }, 0), 0));
      let q = null;
      if (typeof S.quietStatus === 'function') q = safeCall(function () { return S.quietStatus(); }, null);
      defense.quietMs = Math.max(0, num(q && q.left, 0));
      defense.quietActive = !!(q && q.active);
    }

    // ПвЕ
    const pve = { stars: 0, total: TOTAL_STARS_DEFAULT, nextId: null, levelName: '', regionName: '' };
    const D = root.Sky && root.Sky.PveData;
    let maxLevel = PVE_MAX_DEFAULT;
    if (D) {
      if (Array.isArray(D.list) && D.list.length) maxLevel = D.list.length;
      pve.total = Math.max(0, num(D.totalStars, maxLevel * 3) || maxLevel * 3);
    }
    const Pve = root.Sky && root.Sky.Pve;
    if (Pve && typeof Pve.totalStars === 'function') {
      pve.stars = Math.max(0, Math.round(num(safeCall(function () { return Pve.totalStars(); }, 0), 0)));
    } else {
      const starsMap = isObj(g.pve) && isObj(g.pve.stars) ? g.pve.stars : {};
      let sum = 0;
      for (let id = 1; id <= maxLevel; id++) {
        sum += clampInt(starsMap[id], 0, 3);
      }
      pve.stars = sum;
    }
    let nextStatus = null;
    if (Pve && typeof Pve.nextStatus === 'function') {
      nextStatus = safeCall(function () { return Pve.nextStatus(); }, null);
    }
    if (isObj(nextStatus)) {
      pve.nextId = nextStatus.id != null ? nextStatus.id : null;
      pve.levelName = nextStatus.levelName || '';
      pve.regionName = nextStatus.regionName || '';
      pve.allDone = !!nextStatus.allDone;
    } else {
      const starsMap = isObj(g.pve) && isObj(g.pve.stars) ? g.pve.stars : {};
      let found = null;
      for (let id = 1; id <= maxLevel; id++) {
        if (clampInt(starsMap[id], 0, 3) < 1) { found = id; break; }
      }
      pve.nextId = found;
      pve.allDone = found == null;
      const lv = D && D.levels ? D.levels[found] : null;
      if (lv) {
        pve.levelName = lv.name || '';
        pve.regionName = lv.regionName || '';
      }
    }
    pve.total = Math.max(0, Math.round(num(pve.total, TOTAL_STARS_DEFAULT)));

    const summary = {
      level: level,
      trophies: trophies,
      league: league,
      rewards: rewards,
      daily: {
        tasks: dailyList,
        weekly: weeklyList,
        dailyReady: dailyReady.length,
        weeklyReady: weeklyReady.length
      },
      order: order,
      achievements: achievements,
      quests: quests,
      event: event,
      defense: defense,
      pve: pve
    };
    return {
      summary: summary,
      badges: {
        rewardsTotal: rewards.total,
        councilCount: rewards.council.count,
        achCount: rewards.achievements.count,
        eventReady: event.ready,
        orderReady: orderReady,
        orderUnpicked: orderPick,
        hasRewards: rewards.total > 0
      }
    };
  }

  P.summary = function () {
    return collect().summary;
  };

  P.badges = function () {
    return collect().badges;
  };

  /* ================= команды ================= */
  P.pickOrder = function (id) {
    const S = stateApi();
    if (!S || typeof S.pickDailyOrder !== 'function') return { ok: false, error: 'Нет игры' };
    return S.pickDailyOrder(id);
  };

  P.claimOrder = function () {
    const S = stateApi();
    if (!S || typeof S.claimDailyOrder !== 'function') return { ok: false, error: 'Нет игры' };
    return S.claimDailyOrder();
  };

  P.claimDaily = function (id, weekly) {
    const S = stateApi();
    if (!S || typeof S.dailyClaim !== 'function') return { ok: false, error: 'Нет игры' };
    return S.dailyClaim(id, !!weekly);
  };

  function localClaimAllRewards(opts) {
    const excludeEvent = !!(opts && opts.excludeEvent);
    const S = stateApi();
    const g = game();
    if (!S || !g) {
      return {
        ok: false, error: 'Нет игры', count: 0, gems: 0,
        daily: [], weekly: [], order: null, achievements: null
      };
    }
    const gemOf = function () {
      const v = Number(g.resources && g.resources.gems);
      return Number.isFinite(v) && v > 0 ? v : 0;
    };
    const gemsBefore = gemOf();
    const result = {
      ok: true,
      count: 0,
      gems: 0,
      daily: [],
      weekly: [],
      order: null,
      achievements: null,
      event: null
    };

    const daily = dailyTasks(false);
    for (const t of daily) {
      if (!t || !t.ready || !t.id) continue;
      const r = safeCall(function () { return S.dailyClaim(t.id, false); }, null);
      if (r && r.ok) {
        result.daily.push({ id: t.id, reward: r.reward, currency: r.currency });
        result.count += 1;
      }
    }
    const weekly = dailyTasks(true);
    for (const t of weekly) {
      if (!t || !t.ready || !t.id) continue;
      const r = safeCall(function () { return S.dailyClaim(t.id, true); }, null);
      if (r && r.ok) {
        result.weekly.push({ id: t.id, reward: r.reward, currency: r.currency });
        result.count += 1;
      }
    }
    const order = rawOrder();
    if (order && order.picked && order.ready && typeof S.claimDailyOrder === 'function') {
      const r = safeCall(function () { return S.claimDailyOrder(); }, null);
      result.order = r || null;
      if (r && r.ok) result.count += 1;
    }

    /* Достижения: делегируем UI-модулю, если он уже загружен. */
    const A = root.Sky && root.Sky.Achievements;
    if (A) {
      if (typeof A.claimAllReady === 'function') {
        result.achievements = safeCall(function () { return A.claimAllReady(); }, null);
      } else if (typeof A.claimAll === 'function') {
        result.achievements = safeCall(function () { return A.claimAll(); }, null);
      }
    }
    if (typeof result.achievements === 'number' && result.achievements > 0) {
      result.count += result.achievements;
    }

    /* Награды события «Зимний караван / Снежные маяки» (офлайн-путь).
       При excludeEvent (кнопка «Забрать всё» в «Наградах») их не трогаем:
       сезон забирается в отдельном окне ёлочки. */
    if (!excludeEvent) {
      const Ev = root.Sky && root.Sky.Events;
      if (Ev && typeof Ev.claimAllReady === 'function') {
        const er = safeCall(function () { return Ev.claimAllReady({ localOnly: true }); }, null);
        if (isObj(er)) {
          result.event = er;
          if (er.count > 0) result.count += Math.max(0, Math.floor(num(er.count, 0)));
        }
      }
    }

    result.gems = Math.max(0, gemOf() - gemsBefore);
    return result;
  }

  function emptyClaimAllResult(error) {
    return {
      ok: false, error: error || 'Не удалось забрать награды', count: 0, gems: 0,
      daily: [], weekly: [], order: null, achievements: null, event: null
    };
  }

  function claimAllOnline(opts) {
    const excludeEvent = !!(opts && opts.excludeEvent);
    const S = stateApi();
    const g = game();
    if (!S || !g) return localClaimAllRewards(opts);
    const daily = dailyTasks(false).filter(function (t) { return t && t.ready && !t.claimed && t.id; });
    const weekly = dailyTasks(true).filter(function (t) { return t && t.ready && !t.claimed && t.id; });
    const order = rawOrder();
    const orderReady = !!(order && order.picked && order.ready && !order.claimed &&
      order.def && order.def.id);
    const A = root.Sky && root.Sky.Achievements;
    let achList = [];
    if (A && typeof A.claimable === 'function') {
      achList = safeCall(function () { return A.claimable(); }, []) || [];
      if (!Array.isArray(achList)) achList = [];
    }
    achList = achList.filter(function (a) { return a && a.id; });
    const requests = [];
    const meta = [];
    daily.forEach(function (t) {
      requests.push({ kind: 'daily', id: t.id });
      meta.push({ type: 'daily', id: t.id, reward: num(t.reward, 0), currency: t.currency || 'gems' });
    });
    weekly.forEach(function (t) {
      requests.push({ kind: 'weekly', id: t.id });
      meta.push({ type: 'weekly', id: t.id, reward: num(t.reward, 0), currency: t.currency || 'gems' });
    });
    if (orderReady) {
      requests.push({ kind: 'order', id: order.def.id });
      meta.push({ type: 'order', id: order.def.id, reward: num(order.def.reward, 0), def: order.def });
    }
    achList.forEach(function (a) {
      requests.push({ kind: 'achievement', id: a.id });
      meta.push({ type: 'ach', id: a.id, reward: num(a.reward, 0) });
    });
    /* Событие: готовые двери/тиры/снежинки/летопись уходят тем же пакетом,
       кроме режима excludeEvent (хаб «Награды»). */
    const Ev = root.Sky && root.Sky.Events;
    let eventClaims = [];
    if (!excludeEvent && Ev && typeof Ev.claimableKeys === 'function') {
      eventClaims = safeCall(function () { return Ev.claimableKeys(); }, []) || [];
      if (!Array.isArray(eventClaims)) eventClaims = [];
    }
    eventClaims = eventClaims.filter(function (it) { return it && typeof it.key === 'string' && it.key; });
    eventClaims.forEach(function (it) {
      requests.push({ key: it.key });
      meta.push({ type: 'event', key: it.key, reward: num(it.gems, 0), gems: num(it.gems, 0) });
    });
    if (!requests.length) return localClaimAllRewards(opts);

    let p;
    try { p = root.Sky.Economy.claimAll(requests); }
    catch (e) { return localClaimAllRewards(opts); }
    if (!p || typeof p.then !== 'function') return localClaimAllRewards(opts);
    return p.then(function (res) {
      if (!res || res.ok === false) {
        if (res && res.network) return localClaimAllRewards(opts);
        const E = root.Sky && root.Sky.Economy;
        const msg = (E && typeof E.errorText === 'function' && res && res.error)
          ? E.errorText(res.error) : '';
        return emptyClaimAllResult(msg);
      }
      const results = Array.isArray(res.results) ? res.results : [];
      const result = {
        ok: true, count: 0, gems: 0,
        daily: [], weekly: [], order: null, achievements: 0, event: 0
      };
      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        const m = meta[i];
        if (!r || !m || r.ok !== true) continue;
        if (m.type === 'ach') {
          const gg = game();
          if (gg) {
            if (!gg.achievements || typeof gg.achievements !== 'object') gg.achievements = {};
            if (!gg.achievements[m.id]) gg.achievements[m.id] = Date.now();
          }
        }
        if (r.already) continue;
        const rw = r.reward || {};
        const gems = num(rw.gems, 0);
        result.gems += gems;
        result.count += 1;
        if (m.type === 'daily') {
          result.daily.push({ id: m.id, reward: m.reward, currency: m.currency });
        } else if (m.type === 'weekly') {
          result.weekly.push({ id: m.id, reward: m.reward, currency: m.currency });
        } else if (m.type === 'order') {
          const bonusCur = m.def && m.def.bonus ? m.def.bonus.currency : '';
          let bonus = 0;
          if (bonusCur) bonus = num(rw[bonusCur], 0);
          result.order = {
            ok: true, reward: m.reward, bonus: bonus, bonusCurrency: bonusCur
          };
        } else if (m.type === 'ach') {
          result.achievements += 1;
        } else if (m.type === 'event') {
          result.event += 1;
        }
      }
      if (Sky.State && typeof Sky.State.changed === 'function' && result.count > 0) {
        safeCall(function () { Sky.State.changed(); }, null);
      }
      return result;
    }).catch(function () {
      return localClaimAllRewards(opts);
    });
  }

  P.claimAllRewards = function (opts) {
    if (economyOnline()) return claimAllOnline(opts);
    return localClaimAllRewards(opts);
  };

  /* Подарок дня — ежедневный приз входа (недельный цикл 7 дней, один
     клейм в московские сутки). Онлайн идёт через Sky.Retention/сервер,
     офлайн — локальный фолбэк через тот же Retention. */
  P.dailyGiftAvailable = function () {
    const S = stateApi();
    if (!S || !S.game) return false;
    if (S.dailyPrizePlan) {
      return !safeCall(function () { return S.dailyPrizePlan().claimedToday; }, true);
    }
    if (typeof S.dailyAvailable !== 'function') return false;
    return !!safeCall(function () { return S.dailyAvailable(); }, false);
  };

  P.claimDailyGift = function () {
    const Ret = root.Sky && root.Sky.Retention;
    if (Ret && typeof Ret.claimDailyGift === 'function') {
      return Ret.claimDailyGift();
    }
    const S = stateApi();
    if (!S || typeof S.claimDaily !== 'function') return { ok: false, error: 'Нет игры' };
    return S.claimDaily();
  };
})();
