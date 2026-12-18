/* SkyNew — клиентский слой удержания: ежедневный приз входа (недельный
 * цикл 7 дней, ключи login:YYYY-MM-DD:day, пропуск сбрасывает цикл),
 * «Подарок возвращения» и «Первая неделя» после обучения.
 *
 * Источник наград онлайн — серверный идемпотентный каталог
 * (/economy/claim|sync), офлайн-фолбэк — локальные методы State с
 * Rewards.grantOnce и теми же ключами (login:*, return:*, onboard:*).
 * Модуль безопасен без сети и без облака.
 *
 * API:
 *   Sky.Retention.init() / refresh()
 *   Sky.Retention.dailyPrizeInfo() / claimDailyGift()
 *   Sky.Retention.returnInfo() / claimReturnGift() / claimReturnQuest(id)
 *   Sky.Retention.onboardInfo() / claimOnboardStep()
 */
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);
  root.Sky = root.Sky || {};
  const R = root.Sky.Retention = root.Sky.Retention || {};

  let bound = false;
  let visitLogged = false;

  function isObj(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function stateApi() {
    return root.Sky && root.Sky.State ? root.Sky.State : null;
  }

  function game() {
    const S = stateApi();
    return S && S.game ? S.game : null;
  }

  function nowMs() {
    try {
      const E = root.Sky && root.Sky.Economy;
      if (E && typeof E.now === 'function') {
        const n = Number(E.now());
        if (Number.isFinite(n)) return n;
      }
    } catch (e) { /* ignore */ }
    return Date.now();
  }

  function economyReady() {
    try {
      const E = root.Sky && root.Sky.Economy;
      return !!(E && typeof E.tryClaim === 'function' && typeof E.ready === 'function' && E.ready());
    } catch (e) { return false; }
  }

  function track(name, props) {
    try {
      const T = root.Sky && root.Sky.Track;
      if (T && typeof T.event === 'function') T.event(name, props || {});
    } catch (e) { /* аналитика не должна ломать награды */ }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }

  function rewardGems(r) {
    const n = Number(r && r.gems);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function rewardXp(r) {
    const n = Number(r && r.xp);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function rewardGold(r) {
    const n = Number(r && r.gold);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function rewardElixir(r) {
    const n = Number(r && r.elixir);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function dayFromLoginKey(key) {
    const m = /^login:(\d{4}-\d{2}-\d{2}):([1-7])$/.exec(String(key || ''));
    if (!m) return null;
    return { date: m[1], day: Number(m[2]) };
  }

  function failResult(res) {
    const code = res && typeof res.error === 'string' ? res.error : '';
    let text = code || 'Не удалось получить награду';
    try {
      const E = root.Sky && root.Sky.Economy;
      if (code && /^[a-z_]+$/.test(code) && E && typeof E.errorText === 'function') {
        text = E.errorText(code) || text;
      }
    } catch (e) { /* ignore */ }
    return { ok: false, error: text, code: code, reason: (res && res.reason) || '' };
  }

  /* ---------------- ежедневный приз входа ---------------- */

  R.dailyPrizeInfo = function () {
    const S = stateApi();
    if (!S || typeof S.dailyPrizePlan !== 'function' || !S.game) {
      return {
        today: '', lastDay: '', claimedToday: false, cycleDay: 0,
        completedDays: 0, day: 1, nextDay: 1, gapDays: 0, reset: false,
        key: '', goldPct: 5, elixirPct: 5,
        reward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 0 },
        nextReward: { gems: 1, gold: 0, elixir: 0, dark: 0, xp: 0 },
        lastReward: null, nextMidnight: 0
      };
    }
    return S.dailyPrizePlan(nowMs());
  };

  /* Совместимое имя старого API. */
  R.streakInfo = function () {
    return R.dailyPrizeInfo();
  };

  function trackDailyPrizeClaim(result, plan) {
    if (!result || !result.ok || result.already) return;
    const day = Number(result.day || (plan && plan.nextDay) || 1);
    const reward = result.reward || (plan && plan.reward) || {};
    track('daily_prize_claim', {
      day: day,
      gems: rewardGems(reward) || Number(result.gems) || 0,
      gold: rewardGold(reward) || Number(result.gold) || 0,
      elixir: rewardElixir(reward) || Number(result.elixir) || 0,
      reset: !!(result.reset || (plan && plan.reset))
    });
  }

  function applyLoginStateFromKey(key, fallbackPlan) {
    const S = stateApi();
    const g = game();
    if (!S || !g) return;
    const parsed = dayFromLoginKey(key);
    if (parsed) {
      g.dailyPrize = { v: 1, lastDay: parsed.date, day: parsed.day };
    } else if (fallbackPlan && fallbackPlan.today && fallbackPlan.nextDay) {
      g.dailyPrize = {
        v: 1, lastDay: fallbackPlan.today, day: fallbackPlan.nextDay
      };
    }
    if (S.scheduleSave) S.scheduleSave();
    if (S.changed) S.changed();
  }

  R.claimDailyGift = function () {
    const S = stateApi();
    const g = game();
    if (!S || !g) return { ok: false, error: 'Нет игры' };
    const plan = (typeof S.dailyPrizePlan === 'function')
      ? S.dailyPrizePlan(nowMs())
      : ((typeof S.streakPlan === 'function') ? S.streakPlan(nowMs()) : null);
    if (!plan || plan.claimedToday) {
      return { ok: false, already: true, error: 'Подарок уже получен' };
    }
    const local = function () { return S.claimDaily(); };
    if (!economyReady()) {
      const r = local();
      trackDailyPrizeClaim(r, plan);
      return r;
    }
    let p;
    try {
      /* kind/id: сервер сам подставит сегодняшнюю московскую дату и
         проверит день серии по record.economy.ledger. */
      p = root.Sky.Economy.tryClaim('daily_prize', plan.nextDay, local);
    } catch (e) {
      const r = local();
      trackDailyPrizeClaim(r, plan);
      return r;
    }
    if (!p || typeof p.then !== 'function') {
      const r = p || local();
      trackDailyPrizeClaim(r, plan);
      return r;
    }
    return p.then(function (res) {
      if (!res) return { ok: false, error: 'claim_failed' };
      if (res._fallback) {
        trackDailyPrizeClaim(res, plan);
        return res;
      }
      if (res.ok === false) return failResult(res);
      const parsed = dayFromLoginKey(res.key || plan.key);
      const reward = res.reward || plan.reward;
      if (res.already) {
        // Сервер уже выдал приз за сегодня (например, на другом устройстве).
        applyLoginStateFromKey(res.key || plan.key, plan);
        return {
          ok: true, already: true, key: res.key || plan.key,
          reward: reward, gems: rewardGems(reward),
          gold: rewardGold(reward), elixir: rewardElixir(reward),
          day: parsed ? parsed.day : plan.nextDay,
          cycleDay: parsed ? parsed.day : plan.nextDay,
          reset: false
        };
      }
      const out = {
        ok: true, already: false, key: res.key || plan.key, reward: reward,
        gems: rewardGems(reward) || rewardGems(plan.reward),
        gold: rewardGold(reward), elixir: rewardElixir(reward),
        day: parsed ? parsed.day : plan.nextDay,
        cycleDay: parsed ? parsed.day : plan.nextDay,
        reset: !!plan.reset, xp: 0, server: true
      };
      trackDailyPrizeClaim(out, plan);
      return out;
    }, function () {
      const r = local();
      trackDailyPrizeClaim(r, plan);
      return r;
    });
  };

  /* ---------------- подарок возвращения ---------------- */

  R.returnInfo = function () {
    const S = stateApi();
    if (!S || typeof S.returnInfo !== 'function' || !S.game) {
      return {
        canClaim: false, visible: false, active: false, absentMs: 0,
        absentDays: 0, cooldownLeftMs: 0, quests: [], gift: null
      };
    }
    return S.returnInfo(nowMs());
  };

  function trackReturnGift(result, info) {
    if (!result || !result.ok || result.already) return;
    const reward = result.reward || (info && info.gift && info.gift.reward) || {};
    track('return_gift_claim', {
      days: Math.max(0, Math.floor(Number(info && info.absentDays) || 0)),
      gems: rewardGems(reward),
      xp: rewardXp(reward),
      shield_hours: 4
    });
  }

  R.claimReturnGift = function () {
    const S = stateApi();
    const g = game();
    if (!S || !g) return { ok: false, error: 'Нет игры' };
    const info = R.returnInfo();
    if (info.giftClaimedToday) {
      return { ok: true, already: true, key: info.key, reward: info.gift ? info.gift.reward : null };
    }
    if (!info.canClaim) return { ok: false, error: 'not_eligible' };
    const local = function () { return S.claimReturnGift(); };
    if (!economyReady()) {
      const r = local();
      trackReturnGift(r, info);
      return r;
    }
    let p;
    try {
      p = root.Sky.Economy.tryClaim(info.key, null, local);
    } catch (e) {
      const r = local();
      trackReturnGift(r, info);
      return r;
    }
    if (!p || typeof p.then !== 'function') {
      const r = p || local();
      trackReturnGift(r, info);
      return r;
    }
    return p.then(function (res) {
      if (!res) return { ok: false, error: 'claim_failed' };
      if (res._fallback) {
        trackReturnGift(res, info);
        return res;
      }
      if (res.ok === false) return failResult(res);
      const out = {
        ok: true, already: !!res.already, key: res.key || info.key,
        reward: res.reward || (info.gift && info.gift.reward),
        shieldHours: 4, shieldUntil: g.shieldUntil || 0,
        cosmetic: info.cosmetic || (info.gift && info.gift.cosmetic) || null
      };
      trackReturnGift(out, info);
      return out;
    }, function () {
      const r = local();
      trackReturnGift(r, info);
      return r;
    });
  };

  R.claimReturnQuest = function (id) {
    const S = stateApi();
    const g = game();
    if (!S || !g || typeof S.claimReturnQuest !== 'function') {
      return { ok: false, error: 'Нет игры' };
    }
    const info = R.returnInfo();
    const quest = (info.quests || []).find(function (q) { return q.id === id; });
    if (!quest) return { ok: false, error: info.active ? 'unknown_reward' : 'no_return' };
    if (quest.claimed) return { ok: true, already: true, key: quest.key, reward: quest.reward };
    if (!info.active) return { ok: false, error: 'no_return' };
    if (!quest.ready) return { ok: false, error: 'not_ready' };
    const local = function () { return S.claimReturnQuest(id); };
    const trackQuest = function (res) {
      if (!res || !res.ok || res.already) return;
      const rw = res.reward || quest.reward || {};
      track('return_quest_complete', {
        quest: String(id).slice(0, 16),
        gems: rewardGems(rw), xp: rewardXp(rw)
      });
    };
    if (!economyReady()) {
      const r = local();
      trackQuest(r);
      return r;
    }
    let p;
    try {
      p = root.Sky.Economy.tryClaim(quest.key, null, local);
    } catch (e) {
      const r = local();
      trackQuest(r);
      return r;
    }
    if (!p || typeof p.then !== 'function') {
      const r = p || local();
      trackQuest(r);
      return r;
    }
    return p.then(function (res) {
      if (!res) return { ok: false, error: 'claim_failed' };
      if (res._fallback) {
        trackQuest(res);
        return res;
      }
      if (res.ok === false) return failResult(res);
      const out = {
        ok: true, already: !!res.already, key: res.key || quest.key,
        quest: id, reward: res.reward || quest.reward
      };
      trackQuest(out);
      return out;
    }, function () {
      const r = local();
      trackQuest(r);
      return r;
    });
  };

  /* ---------------- первая неделя ---------------- */

  R.onboardInfo = function () {
    const S = stateApi();
    if (!S || typeof S.onboardInfo !== 'function' || !S.game) {
      return { active: false, completed: false, step: 0, total: 7, completedSteps: 0 };
    }
    return S.onboardInfo(nowMs());
  };

  function trackOnboard(result, info) {
    if (!result || !result.ok || result.already) return;
    const step = Number(result.step || (info && info.step) || 1);
    const reward = result.reward || (info && info.reward) || {};
    track('onboard_step', {
      step: step, gems: rewardGems(reward), xp: rewardXp(reward)
    });
    if (result.completed || step >= 7) {
      track('onboard_complete', { steps: 7 });
    }
  }

  R.claimOnboardStep = function () {
    const S = stateApi();
    const g = game();
    if (!S || !g || typeof S.claimOnboardStep !== 'function') {
      return { ok: false, error: 'Нет игры' };
    }
    const info = R.onboardInfo();
    if (!info || !info.active) return { ok: false, error: 'Первая неделя уже пройдена' };
    if (!info.ready) return { ok: false, error: 'Цель ещё не выполнена' };
    const local = function () { return S.claimOnboardStep(); };
    if (!economyReady()) {
      const r = local();
      trackOnboard(r, info);
      return r;
    }
    let p;
    try {
      p = root.Sky.Economy.tryClaim(info.key, null, local);
    } catch (e) {
      const r = local();
      trackOnboard(r, info);
      return r;
    }
    if (!p || typeof p.then !== 'function') {
      const r = p || local();
      trackOnboard(r, info);
      return r;
    }
    return p.then(function (res) {
      if (!res) return { ok: false, error: 'claim_failed' };
      if (res._fallback) {
        trackOnboard(res, info);
        return res;
      }
      if (res.ok === false) return failResult(res);
      const out = {
        ok: true, already: !!res.already, key: res.key || info.key,
        step: info.step, reward: res.reward || info.reward,
        completed: info.step >= 7,
        next: info.step < 7 ? info.step + 1 : 0
      };
      trackOnboard(out, info);
      return out;
    }, function () {
      const r = local();
      trackOnboard(r, info);
      return r;
    });
  };

  /* ---------------- визит после 3+ дней и уведомление о первой неделе ---------------- */

  R.trackReturnVisit = function () {
    if (visitLogged) return false;
    const S = stateApi();
    if (!S || typeof S.returnInfo !== 'function' || !S.game) return false;
    const info = S.returnInfo(nowMs());
    if (!info || info.absentDays < 3) return false;
    visitLogged = true;
    let eventActive = false;
    try {
      const Ev = root.Sky && root.Sky.Events;
      if (Ev && typeof Ev.state === 'function') {
        const st = Ev.state();
        eventActive = !!(st && st.active);
      }
    } catch (e) { eventActive = false; }
    let platform = 'web';
    try {
      const T = root.Sky && root.Sky.Track;
      if (T && typeof T.platform === 'function') platform = String(T.platform() || 'web').slice(0, 12);
      else if (root.Sky && root.Sky.Platform && root.Sky.Platform.id) {
        platform = String(root.Sky.Platform.id).slice(0, 12);
      }
    } catch (e) { platform = 'web'; }
    track('return_visit', {
      days: Math.max(0, Math.floor(info.absentDays)),
      platform: platform,
      event_active: eventActive,
      gift_available: info.canClaim === true
    });
    return true;
  };

  function onboardingNoticeHTML(info) {
    return '<div class="welcome-list">' +
      '<div class="welcome-row"><div><b>Первая неделя</b>' +
      '<span>Шаг ' + info.step + ' из ' + info.total + ': ' + esc(info.title || '') +
      '. Награда: +' + rewardGems(info.reward) + ' алмазов и +' + rewardXp(info.reward) + ' опыта.</span>' +
      '</div></div></div>';
  }

  R.maybeShowOnboardIntro = function () {
    const S = stateApi();
    const UI = root.Sky && root.Sky.UI;
    if (!S || !UI || typeof UI.enqueueNotice !== 'function' || typeof UI.modal !== 'function') return false;
    if (typeof S.onboardInfo !== 'function') return false;
    // Только в деревне: не поверх лоадера, обучения и чужих модалок.
    if (!(root.Sky.Scenes && root.Sky.Scenes.currentName === 'village')) return false;
    const info = S.onboardInfo(nowMs());
    if (!info || !info.active || info.introShown) return false;
    // Не поверх обучения: если туториал ещё идёт, очередь сама подождёт,
    // а when не даст показать уведомление до завершения.
    if ((Number(game() && game().tutorial) || 0) < 6) return false;
    return UI.enqueueNotice({
      id: 'onboard-first-week',
      priority: -1,
      when: function () {
        const g = game();
        if (!g || (Number(g.tutorial) || 0) < 6) return false;
        if (!(root.Sky.Scenes && root.Sky.Scenes.currentName === 'village')) return false;
        const i = S.onboardInfo(nowMs());
        return !!(i && i.active && !i.introShown);
      },
      show: function () {
        const g = game();
        const i = S.onboardInfo(nowMs());
        if (!g || !i || !i.active || i.introShown) return false;
        if (g.onboard && typeof g.onboard === 'object') g.onboard.introShown = true;
        if (S.scheduleSave) S.scheduleSave();
        UI.modal({
          title: 'Первая неделя',
          icon: '#i-quest',
          bodyHTML: onboardingNoticeHTML(i),
          actions: [
            {
              label: 'Открыть задания', kind: 'green', icon: '#i-quest',
              onClick: function () {
                try { if (UI.openProgress) UI.openProgress('quests'); } catch (e) { /* ignore */ }
              }
            },
            { label: 'Позже', kind: 'dark' }
          ],
          dismissible: true
        });
        return true;
      }
    });
  };

  R.refresh = function () {
    const S = stateApi();
    if (S && typeof S.ensureOnboard === 'function') S.ensureOnboard(true);
    R.trackReturnVisit();
    R.maybeShowOnboardIntro();
    return {
      dailyPrize: R.dailyPrizeInfo(),
      streak: R.streakInfo(),
      ret: R.returnInfo(),
      onboard: R.onboardInfo()
    };
  };

  R.bind = function () {
    if (bound) return;
    bound = true;
    try {
      const Bus = root.Sky && root.Sky.Bus;
      if (Bus && typeof Bus.on === 'function') {
        Bus.on('tutorial:step', function () {
          const S = stateApi();
          if (S && typeof S.ensureOnboard === 'function') S.ensureOnboard(true);
          R.maybeShowOnboardIntro();
        });
        Bus.on('game:changed', function () {
          const S = stateApi();
          if (S && typeof S.ensureOnboard === 'function') S.ensureOnboard(true);
        });
        Bus.on('scene:changed', function () {
          R.trackReturnVisit();
          R.maybeShowOnboardIntro();
        });
        Bus.on('cloud:remote', function () {
          const S = stateApi();
          if (S && typeof S.returnInfo === 'function') S.returnInfo(nowMs());
          R.trackReturnVisit();
        });
        Bus.on('game:reset', function () {
          visitLogged = false;
        });
      }
    } catch (e) { /* ignore */ }
  };

  R.init = function () {
    R.bind();
    const S = stateApi();
    if (S && typeof S.ensureOnboard === 'function') S.ensureOnboard(true);
    R.trackReturnVisit();
    R.maybeShowOnboardIntro();
    return true;
  };

  R._resetForTests = function () {
    bound = false;
    visitLogged = false;
  };
})();
