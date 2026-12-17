/* SkyNew — идемпотентные награды: уровни, лиги, задания, приказы.
 *
 * Sky.Rewards.grantOnce(key, reward, meta?) пишет в g.rewardLedger[key]
 * (и в g.xpAwards[key] для XP-компонента), поэтому повторный клик,
 * перезагрузка или облачная синхронизация не выдают награду дважды.
 */
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);
  root.Sky = root.Sky || {};
  const R = root.Sky.Rewards = root.Sky.Rewards || {};

  const MAX_REWARD = 1e15;

  // Награды за достижение уровня (алмазы). 10-й — особый, далее каждый 5-й.
  const LEVEL_REWARDS = { 2: 5, 3: 10, 5: 15, 7: 20, 10: 30 };
  const MAX_LEVEL = 99;

  // Лиги совпадают с js/ui/pvp.js (Sky.Leagues) по id/порогам.
  const LEAGUES = [
    { id: 'meadows', name: 'Лига Бриза', min: 0, color: '#7bd389', reward: 0 },
    { id: 'cliffs', name: 'Лига Ветров', min: 400, color: '#8fc7e8', reward: 10 },
    { id: 'storms', name: 'Лига Гроз', min: 1000, color: '#a78bfa', reward: 15 },
    { id: 'sky', name: 'Небесная лига', min: 1800, color: '#ffd257', reward: 20 },
    { id: 'legend', name: 'Легенды небес', min: 3000, color: '#ff9a88', reward: 30 }
  ];
  const LEAGUE_REWARDS = {};
  for (const l of LEAGUES) LEAGUE_REWARDS[l.id] = l.reward;

  function isObj(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function toInt(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.floor(n));
  }

  function cleanReward(reward) {
    const src = isObj(reward) ? reward : {};
    return {
      gems: Math.min(1e9, toInt(src.gems)),
      gold: Math.min(MAX_REWARD, toInt(src.gold)),
      elixir: Math.min(MAX_REWARD, toInt(src.elixir)),
      dark: Math.min(MAX_REWARD, toInt(src.dark)),
      xp: Math.min(1e9, toInt(src.xp))
    };
  }
  R.cleanReward = cleanReward;

  function rewardTotal(reward, out) {
    const t = out || { gems: 0, gold: 0, elixir: 0, dark: 0, xp: 0 };
    const r = cleanReward(reward);
    t.gems += r.gems;
    t.gold += r.gold;
    t.elixir += r.elixir;
    t.dark += r.dark;
    t.xp += r.xp;
    return t;
  }

  function ledgerOf(g, create) {
    if (!g) return null;
    if (!isObj(g.rewardLedger)) {
      if (!create) return null;
      g.rewardLedger = {};
    }
    return g.rewardLedger;
  }

  function state() {
    return (root.Sky && root.Sky.State) || null;
  }

  function game() {
    const S = state();
    return S && S.game ? S.game : null;
  }

  R.has = function (key) {
    if (typeof key !== 'string' || !key) return false;
    const g = game();
    if (!g) return false;
    if (isObj(g.rewardLedger) && Object.prototype.hasOwnProperty.call(g.rewardLedger, key)) {
      return true;
    }
    if (isObj(g.xpAwards) && Object.prototype.hasOwnProperty.call(g.xpAwards, key) && g.xpAwards[key]) {
      return true;
    }
    return false;
  };

  R.claimStatus = function (key) {
    const claimed = R.has(key);
    return {
      key: key,
      claimed: claimed,
      already: claimed,
      available: !claimed
    };
  };

  /* Идемпотентная выдача. reward: {gems,gold,elixir,dark,xp}.
     meta.silent — не звать State.changed() (для пакетных начислений).
     Возвращает {ok, reward, already}. */
  R.grantOnce = function (key, reward, meta) {
    const clean = cleanReward(reward);
    if (typeof key !== 'string' || !key) {
      return { ok: false, already: false, error: 'bad_key', reward: clean };
    }
    const g = game();
    if (!g) {
      return { ok: false, already: false, error: 'no_game', reward: clean };
    }
    if (R.has(key)) {
      return { ok: true, already: true, reward: clean };
    }

    const silent = !!(meta && typeof meta === 'object' && meta.silent);
    let storedMeta = null;
    if (typeof meta === 'string') {
      storedMeta = meta.slice(0, 200);
    } else if (isObj(meta)) {
      const m = {};
      for (const k in meta) {
        if (!Object.prototype.hasOwnProperty.call(meta, k)) continue;
        if (k === 'silent' || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        const v = meta[k];
        if (v == null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
          m[k] = typeof v === 'string' ? v.slice(0, 200) : v;
        }
      }
      if (Object.keys(m).length) storedMeta = m;
    }

    const ledger = ledgerOf(g, true);
    const entry = { at: Date.now(), reward: clean };
    if (storedMeta) entry.meta = storedMeta;
    ledger[key] = entry;

    if (!isObj(g.resources)) g.resources = {};
    for (const cur of ['gems', 'gold', 'elixir', 'dark']) {
      if (!clean[cur]) continue;
      const curVal = Number(g.resources[cur]);
      g.resources[cur] = (Number.isFinite(curVal) && curVal > 0 ? curVal : 0) + clean[cur];
    }
    if (clean.xp > 0) {
      if (!isObj(g.xpAwards)) g.xpAwards = {};
      g.xpAwards[key] = 1;
      const S = state();
      if (S && typeof S.awardXp === 'function') {
        S.awardXp(clean.xp, null, true);
      } else {
        const xp = Number(g.xp);
        g.xp = (Number.isFinite(xp) && xp > 0 ? xp : 0) + clean.xp;
      }
    }

    const S = state();
    if (!silent && S && typeof S.changed === 'function') {
      try { S.changed(); } catch (e) { /* ignore */ }
    }
    return { ok: true, already: false, reward: clean };
  };

  /* Пакетная выдача: [{key, reward, meta?}, ...].
     Возвращает {ok, count, already, total, results}. */
  R.grantAll = function (list) {
    const out = {
      ok: true,
      count: 0,
      already: 0,
      total: { gems: 0, gold: 0, elixir: 0, dark: 0, xp: 0 },
      results: []
    };
    if (!Array.isArray(list)) return out;
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const res = R.grantOnce(item.key, item.reward, item.meta);
      out.results.push(Object.assign({ key: item.key }, res));
      if (!res.ok) continue;
      if (res.already) {
        out.already += 1;
      } else {
        out.count += 1;
        rewardTotal(res.reward, out.total);
      }
    }
    return out;
  };

  R.levelReward = function (level) {
    const l = Math.floor(Number(level));
    if (!Number.isFinite(l) || l < 2) return 0;
    if (Object.prototype.hasOwnProperty.call(LEVEL_REWARDS, l)) return LEVEL_REWARDS[l];
    if (l > 10 && l % 5 === 0 && l <= MAX_LEVEL) return 10;
    return 0;
  };

  /* Следующая награда за уровень: {level, gems} или null. */
  R.nextLevelReward = function (level) {
    const cur = Math.floor(Number(level));
    if (!Number.isFinite(cur) || cur < 1) return null;
    for (let l = cur + 1; l <= MAX_LEVEL; l++) {
      const gems = R.levelReward(l);
      if (gems > 0) return { level: l, gems: gems };
    }
    return null;
  };

  function leagueById(id) {
    for (const l of LEAGUES) if (l.id === id) return l;
    return null;
  }

  R.leagues = LEAGUES;

  R.leagueForTrophies = function (trophies) {
    const t = Math.max(0, Math.round(Number(trophies) || 0));
    let out = LEAGUES[0];
    for (const l of LEAGUES) if (t >= l.min) out = l;
    return out;
  };

  /* Награда за лигу: по id ('cliffs','storms','sky','legend'),
     по объекту лиги или по числу кубков. */
  R.leagueReward = function (league) {
    if (typeof league === 'object' && league) {
      const byId = leagueById(league.id);
      if (byId) return byId.reward;
      return 0;
    }
    if (typeof league === 'number' && Number.isFinite(league)) {
      return R.leagueForTrophies(league).reward || 0;
    }
    const id = String(league == null ? '' : league);
    if (Object.prototype.hasOwnProperty.call(LEAGUE_REWARDS, id)) return LEAGUE_REWARDS[id];
    for (const l of LEAGUES) if (l.name === id) return l.reward;
    return 0;
  };

  R.LEVEL_REWARDS = LEVEL_REWARDS;
  R.LEAGUE_REWARDS = LEAGUE_REWARDS;
})();
