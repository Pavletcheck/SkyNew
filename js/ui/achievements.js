/* SkyNew — достижения: 5 групп, награды алмазами и +5 опыта.
 * UI рисует единый хаб «Прогресс» (js/ui/progress_panel.js);
 * здесь остаются данные, прогресс и идемпотентные начисления. */
(function () {
  'use strict';
  window.Sky = window.Sky || {};
  Sky.UI = Sky.UI || {};
  const UI = Sky.UI;

  function game() { return Sky.State && Sky.State.game; }
  function num(v) {
    v = Number(v);
    return isFinite(v) && v > 0 ? v : 0;
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function fmt(n) {
    return (Sky.State && Sky.State.formatNumber)
      ? Sky.State.formatNumber(n) : String(Math.floor(n || 0));
  }
  function sfx(name) {
    try { if (Sky.Audio && Sky.Audio.play) Sky.Audio.play(name || 'click'); } catch (e) { /* без звука */ }
  }
  function toast(text, kind, ic) {
    if (UI.toast) UI.toast(text, kind, ic);
  }
  function safe(fn, dflt) {
    try { const r = fn(); return r == null ? dflt : r; } catch (e) { return dflt; }
  }

  function economyOnline() {
    try {
      const E = Sky.Economy;
      return !!(E && typeof E.ready === 'function' &&
        typeof E.tryClaim === 'function' && typeof E.claimAll === 'function' && E.ready());
    } catch (e) { return false; }
  }
  function economyErrorText(res) {
    try {
      if (Sky.Economy && typeof Sky.Economy.errorText === 'function') {
        return Sky.Economy.errorText(res && res.error);
      }
    } catch (e) { /* ignore */ }
    const code = res && res.error;
    if (code === 'not_eligible') return 'Награда ещё не готова';
    if (code === 'offline' || code === 'server_error') return 'Нет связи с сервером';
    return 'Не удалось получить награду';
  }

  /* ---------- вспомогательные подсчёты (только безопасные поля) ---------- */
  function builtCount(g) {
    let n = 0;
    const list = (g && g.buildings) || [];
    for (let i = 0; i < list.length; i++) if ((list[i].level || 0) > 0) n++;
    return n;
  }
  function pveStarsMap(g) {
    const map = g && g.pve && g.pve.stars;
    return (map && typeof map === 'object' && !Array.isArray(map)) ? map : {};
  }
  function pveStarsTotal(g) {
    if (Sky.Pve && typeof Sky.Pve.totalStars === 'function') {
      const n = safe(function () { return Sky.Pve.totalStars(); }, null);
      if (n != null && isFinite(Number(n))) return Math.max(0, Math.round(Number(n)));
    }
    const map = pveStarsMap(g);
    let total = 0;
    for (const k in map) {
      if (!Object.prototype.hasOwnProperty.call(map, k)) continue;
      total += clamp(Math.floor(num(map[k])), 0, 3);
    }
    return total;
  }
  function pveBestStar(g) {
    const map = pveStarsMap(g);
    let best = 0;
    for (const k in map) {
      if (!Object.prototype.hasOwnProperty.call(map, k)) continue;
      const s = clamp(Math.floor(num(map[k])), 0, 3);
      if (s > best) best = s;
    }
    return best;
  }
  function armyFull(g) {
    return safe(function () {
      const S = Sky.State;
      const cap = S.armyCap ? num(S.armyCap()) : 0;
      const used = (S.armyUsed ? num(S.armyUsed()) : 0) +
        (S.trainingUsed ? num(S.trainingUsed()) : 0);
      return cap > 0 && used >= cap ? 1 : 0;
    }, 0);
  }
  function heroLevelOf(id) {
    return safe(function () {
      return Sky.State && Sky.State.heroLevel ? num(Sky.State.heroLevel(id)) : 0;
    }, 0);
  }
  function heroBest() {
    let ids = ['strazh', 'ohotnica', 'iskrozhrets', 'klinok', 'grozoderzhets'];
    if (Sky.State && typeof Sky.State.heroIds === 'function') {
      const list = safe(function () { return Sky.State.heroIds(); }, null);
      if (Array.isArray(list) && list.length) ids = list;
    }
    let best = 0;
    for (let i = 0; i < ids.length; i++) {
      const lvl = heroLevelOf(ids[i]);
      if (lvl > best) best = lvl;
    }
    return best;
  }
  function thOf(g) {
    return safe(function () { return Sky.State.thLevel ? Sky.State.thLevel() : 1; }, 1);
  }
  function thName() {
    const d = Sky.Data && Sky.Data.buildings && Sky.Data.buildings.citadel;
    return (d && d.name) || 'Цитадель';
  }

  /* ---------- группы ---------- */
  const GROUPS = [
    { id: 'all', name: 'Все', icon: 'star' },
    { id: 'citadel', name: 'Цитадель', icon: 'home' },
    { id: 'battles', name: 'Бои', icon: 'swords' },
    { id: 'wealth', name: 'Богатство', icon: 'gold' },
    { id: 'army', name: 'Армия', icon: 'shield' },
    { id: 'village', name: 'Деревня', icon: 'hammer' }
  ];

  /* ---------- список достижений (24, всего 53 алмаза) ----------
     Дубли убраны: first_battle (дублировал обучение), th2 (дублировал
     обучение), cups100 (кубки уже ведут лигу). Награды перераспределены
     на Цитадель 5/8/10 и «Три звезды». Старые id в сейвах просто
     игнорируются: учитываются только записи из этого LIST. */
  const LIST = [
    /* Цитадель */
    {
      id: 'th5', group: 'citadel', title: 'Цитадель 5', icon: 'home',
      desc: 'Улучши цитадель до 5 уровня', goal: 5, reward: 4,
      progress: function (g) { return thOf(g); }
    },
    {
      id: 'th8', group: 'citadel', title: 'Цитадель 8', icon: 'up',
      desc: 'Улучши цитадель до 8 уровня', goal: 8, reward: 6,
      progress: function (g) { return thOf(g); }
    },
    {
      id: 'th10', group: 'citadel', title: 'Цитадель 10', icon: 'star',
      desc: 'Прокачай цитадель до максимума', goal: 10, reward: 8,
      progress: function (g) { return thOf(g); }
    },

    /* Бои */
    {
      id: 'battles10', group: 'battles', title: '10 боёв', icon: 'swords',
      desc: 'Проведи 10 боёв', goal: 10, reward: 1, unit: ['бой', 'боя', 'боёв'],
      progress: function (g) { return num((g && g.stats && g.stats.attacks)); }
    },
    {
      id: 'wins10', group: 'battles', title: '10 побед', icon: 'star',
      desc: 'Победи в 10 боях', goal: 10, reward: 1, unit: ['победа', 'победы', 'побед'],
      progress: function (g) { return num((g && g.stats && g.stats.wins)); }
    },
    {
      id: 'wins30', group: 'battles', title: '30 побед', icon: 'shield',
      desc: 'Победи в 30 боях', goal: 30, reward: 3, unit: ['победа', 'победы', 'побед'],
      progress: function (g) { return num((g && g.stats && g.stats.wins)); }
    },
    {
      id: 'stars100', group: 'battles', title: '100 звёзд', icon: 'star',
      desc: 'Собери 100 звёзд в Походе', goal: 100, reward: 3, unit: ['звезда', 'звезды', 'звёзд'],
      progress: function (g) { return pveStarsTotal(g); }
    },
    {
      id: 'perfect', group: 'battles', title: 'Три звезды', icon: 'star',
      desc: 'Получи 3★ хотя бы на одном уровне Похода', goal: 3, reward: 3,
      hint: function (g) {
        const p = pveBestStar(g);
        return p >= 3 ? '' : ('Нужно 3★ на уровне Похода · ещё ' + (3 - p));
      },
      progress: function (g) { return pveBestStar(g); }
    },
    {
      id: 'repel1', group: 'battles', title: 'Первая буря', icon: 'shield',
      desc: 'Отбей первую бурю', goal: 1, reward: 1, unit: ['буря', 'бури', 'бурь'],
      progress: function (g) { return num(g && g.raidsRepelled); }
    },
    {
      id: 'repel10', group: 'battles', title: '10 бурь', icon: 'shield',
      desc: 'Отбей 10 бурь', goal: 10, reward: 2, unit: ['буря', 'бури', 'бурь'],
      progress: function (g) { return num(g && g.raidsRepelled); }
    },
    {
      id: 'repel50', group: 'battles', title: '50 бурь', icon: 'home',
      desc: 'Отбей 50 бурь', goal: 50, reward: 4, unit: ['буря', 'бури', 'бурь'],
      progress: function (g) { return num(g && g.raidsRepelled); }
    },

    /* Богатство */
    {
      id: 'gold10k', group: 'wealth', title: '10К золота', icon: 'gold',
      desc: 'Собери 10 000 золота в боях', goal: 10000, reward: 1, unit: 'золота',
      progress: function (g) { return num(g && g.stats && g.stats.lootGold); }
    },
    {
      id: 'gold100k', group: 'wealth', title: '100К золота', icon: 'gold',
      desc: 'Собери 100 000 золота в боях', goal: 100000, reward: 1, unit: 'золота',
      progress: function (g) { return num(g && g.stats && g.stats.lootGold); }
    },
    {
      id: 'gold1m', group: 'wealth', title: 'Миллион золота', icon: 'gold',
      desc: 'Собери 1 000 000 золота в боях', goal: 1000000, reward: 3, unit: 'золота',
      progress: function (g) { return num(g && g.stats && g.stats.lootGold); }
    },
    {
      id: 'elix100k', group: 'wealth', title: '100К эфира', icon: 'elixir',
      desc: 'Собери 100 000 эфира в боях', goal: 100000, reward: 1, unit: 'эфира',
      progress: function (g) { return num(g && g.stats && g.stats.lootElixir); }
    },

    /* Армия */
    {
      id: 'troops50', group: 'army', title: '50 воинов', icon: 'shield',
      desc: 'Обучи 50 воинов', goal: 50, reward: 1, unit: ['воин', 'воина', 'воинов'],
      progress: function (g) { return num(g && g.stats && g.stats.troopsTrained); }
    },
    {
      id: 'troops250', group: 'army', title: '250 воинов', icon: 'people',
      desc: 'Обучи 250 воинов', goal: 250, reward: 1, unit: ['воин', 'воина', 'воинов'],
      progress: function (g) { return num(g && g.stats && g.stats.troopsTrained); }
    },
    {
      id: 'army_full', group: 'army', title: 'Полная армия', icon: 'people',
      desc: 'Заполни всю вместимость армии', goal: 1, reward: 2,
      hint: 'Заполни лагерь и очередь тренировки',
      progress: armyFull
    },
    {
      id: 'spell_cauldron', group: 'army', title: 'Котёл чар', icon: 'elixir',
      desc: 'Построй Котёл чар', goal: 1, reward: 1,
      hint: 'Построй Котёл чар',
      progress: function () {
        return safe(function () {
          return Sky.State.spellFactoryLevel ? Sky.State.spellFactoryLevel() : 0;
        }, 0);
      }
    },
    {
      id: 'hero1', group: 'army', title: 'Первый герой', icon: 'star',
      desc: 'Прокачай героя в Зале героев', goal: 1, reward: 1,
      hint: 'Прокачай героя в Зале героев',
      progress: heroBest
    },

    /* Деревня */
    {
      id: 'obst10', group: 'village', title: '10 зарослей', icon: 'trash',
      desc: 'Убери 10 препятствий', goal: 10, reward: 1, unit: ['заросль', 'заросли', 'зарослей'],
      progress: function (g) { return num(g && g.stats && g.stats.obstacles); }
    },
    {
      id: 'obst50', group: 'village', title: '50 зарослей', icon: 'trash',
      desc: 'Убери 50 препятствий', goal: 50, reward: 1, unit: ['заросль', 'заросли', 'зарослей'],
      progress: function (g) { return num(g && g.stats && g.stats.obstacles); }
    },
    {
      id: 'build25', group: 'village', title: '25 построек', icon: 'hammer',
      desc: 'Построй 25 зданий', goal: 25, reward: 1, unit: ['постройка', 'постройки', 'построек'],
      progress: builtCount
    },
    {
      id: 'builder1', group: 'village', title: 'Третья бригада', icon: 'people',
      desc: 'Найми третью бригаду', goal: 1, reward: 2,
      hint: 'Найми третью бригаду',
      progress: function (g) { return Math.max(0, num(g && g.builders) - 2); }
    }
  ];

  const TOTAL = LIST.length;
  const TOTAL_REWARD = LIST.reduce(function (s, a) { return s + a.reward; }, 0);

  function bag(g) {
    if (!g) return {};
    if (!g.achievements || typeof g.achievements !== 'object') g.achievements = {};
    return g.achievements;
  }
  function resolveItem(aOrId) {
    if (aOrId && typeof aOrId === 'object') return aOrId;
    if (typeof aOrId === 'string') {
      return LIST.find(function (a) { return a.id === aOrId; }) || null;
    }
    return null;
  }
  function safeProgress(a, g) {
    if (!a) return 0;
    try {
      const v = a.progress ? a.progress(g) : 0;
      return Math.max(0, Math.min(a.goal, Math.floor(num(v))));
    } catch (e) { return 0; }
  }
  function isEarned(g, a) { return !!(a && g && g.achievements && g.achievements[a.id]); }

  function claimableList(g) {
    g = g || game();
    if (!g) return [];
    bag(g);
    return LIST.filter(function (a) { return !isEarned(g, a) && safeProgress(a, g) >= a.goal; });
  }
  function earnedCount(g) {
    g = g || game();
    if (!g || !g.achievements) return 0;
    let n = 0;
    LIST.forEach(function (a) { if (g.achievements[a.id]) n++; });
    return n;
  }
  function claimableCount(g) { return claimableList(g).length; }

  function plural(n, forms) {
    n = Math.abs(Math.floor(n)) % 100;
    const n1 = n % 10;
    if (n > 10 && n < 20) return forms[2];
    if (n1 === 1) return forms[0];
    if (n1 >= 2 && n1 <= 4) return forms[1];
    return forms[2];
  }
  function hintFor(a, p, g) {
    if (!a) return '';
    if (typeof a.hint === 'function') {
      const h = safe(function () { return a.hint(g || game(), p); }, '');
      if (h) return String(h);
    }
    if (typeof a.hint === 'string') return a.hint;
    if (a.group === 'citadel' || /^th\d+$/.test(a.id || '')) {
      return 'Нужна ' + thName() + ' ' + a.goal;
    }
    const rem = Math.max(0, a.goal - (p || 0));
    if (!rem) return '';
    if (Array.isArray(a.unit)) return 'Ещё ' + fmt(rem) + ' ' + plural(rem, a.unit);
    if (typeof a.unit === 'string' && a.unit) return 'Ещё ' + fmt(rem) + ' ' + a.unit;
    return 'Ещё ' + fmt(rem);
  }

  /* ---------- начисление ---------- */
  function grantList(list, opts) {
    opts = opts || {};
    const g = game();
    if (!g || !Array.isArray(list) || !list.length) return { got: 0, gems: 0, xp: 0 };
    bag(g);
    let sumGems = 0;
    let xpGain = 0;
    let got = 0;
    list.forEach(function (raw) {
      const a = resolveItem(raw);
      if (!a || g.achievements[a.id]) return;
      if (safeProgress(a, g) < a.goal) return;
      let gemsAdded = a.reward;
      let xpAdded = 5;
      let already = false;
      if (Sky.Rewards && typeof Sky.Rewards.grantOnce === 'function') {
        const r = safe(function () {
          return Sky.Rewards.grantOnce('ach:' + a.id, { gems: a.reward, xp: 5 },
            { silent: true, kind: 'achievement', id: a.id });
        }, null);
        if (r && r.ok) {
          if (r.already) {
            already = true;
          } else {
            gemsAdded = num(r.reward && r.reward.gems != null ? r.reward.gems : a.reward);
            xpAdded = num(r.reward && r.reward.xp != null ? r.reward.xp : 5);
          }
        } else {
          // API недоступен/ошибка — аккуратно начисляем сами
          g.resources = g.resources || {};
          g.resources.gems = (g.resources.gems || 0) + a.reward;
          if (Sky.State && typeof Sky.State.awardXp === 'function') {
            const gotXp = safe(function () { return Sky.State.awardXp(5, 'ach:' + a.id, true); }, 0);
            xpAdded = num(gotXp);
          } else {
            if (!g.xpAwards || typeof g.xpAwards !== 'object') g.xpAwards = {};
            if (!g.xpAwards['ach:' + a.id]) {
              g.xpAwards['ach:' + a.id] = 1;
              g.xp = num(g.xp) + 5;
            } else {
              xpAdded = 0;
            }
          }
        }
      } else {
        g.resources = g.resources || {};
        g.resources.gems = (g.resources.gems || 0) + a.reward;
        if (Sky.State && typeof Sky.State.awardXp === 'function') {
          const gotXp = safe(function () { return Sky.State.awardXp(5, 'ach:' + a.id, true); }, 0);
          xpAdded = num(gotXp);
        } else {
          if (!g.xpAwards || typeof g.xpAwards !== 'object') g.xpAwards = {};
          if (!g.xpAwards['ach:' + a.id]) {
            g.xpAwards['ach:' + a.id] = 1;
            g.xp = num(g.xp) + 5;
          } else {
            xpAdded = 0;
          }
        }
      }
      g.achievements[a.id] = Date.now();
      if (already) return;
      got++;
      sumGems += gemsAdded;
      xpGain += xpAdded;
    });
    if (!got) return { got: 0, gems: 0, xp: 0 };
    if (Sky.State && Sky.State.changed) {
      safe(function () { Sky.State.changed(); }, null);
    }
    if (!opts.silent) {
      sfx(got > 1 ? 'levelup' : 'gem');
      if (got > 1) {
        toast('Получено достижений: ' + got + ' · +' + sumGems + ' алмазов', 'gem', '#i-gem');
      } else {
        toast('+' + sumGems + ' алмазов!' + (xpGain ? ' +' + xpGain + ' опыта' : ''), 'gem', '#i-gem');
      }
    }
    if (UI.refresh) { safe(function () { UI.refresh(); }, null); }
    if (UI._progressRefresh) { safe(function () { UI._progressRefresh(); }, null); }
    const all = earnedCount(g) >= TOTAL;
    if (all && !opts.silent) {
      setTimeout(function () {
        sfx('levelup');
        toast('Все достижения собраны!', 'gem', '#i-medal');
      }, 350);
    }
    return { got: got, gems: sumGems, xp: xpGain };
  }

  function publicProgress(aOrId, g) {
    const a = resolveItem(aOrId);
    if (!a) return 0;
    return safeProgress(a, g || game());
  }
  function publicEarned(aOrG, maybeA) {
    if (maybeA !== undefined) return isEarned(aOrG, maybeA);
    const a = resolveItem(aOrG);
    return a ? isEarned(game(), a) : false;
  }

  function openAchievements() {
    if (typeof UI.openProgress === 'function') {
      UI.openProgress('rewards');
      return true;
    }
    if (UI.toast) UI.toast('Награды загружаются…', 'bad', '#i-medal');
    return false;
  }

  /* ---------- онлайн-выдача через сервер (Sky.Economy) ---------- */
  function claimOneOnline(a, opts) {
    const g = game();
    if (!g || !a) return 0;
    if (isEarned(g, a) || safeProgress(a, g) < a.goal) {
      return grantList([a], opts).got;
    }
    const localGrant = function () { return grantList([a], opts).got; };
    let p;
    try { p = Sky.Economy.tryClaim('achievement', a.id, localGrant); }
    catch (e) { return grantList([a], opts).got; }
    if (!p || typeof p.then !== 'function') return p;
    return p.then(function (res) {
      if (res && res._fallback) {
        if (res.ok === false) return 0;
        if (typeof res.result === 'number') return res.result;
        return num(res.got);
      }
      if (!res || res.ok === false) {
        return { ok: false, got: 0, gems: 0, xp: 0, error: economyErrorText(res), code: res && res.error };
      }
      const reward = res.reward || {};
      const got = res.already ? 0 : 1;
      const gems = res.already ? 0 : num(reward.gems);
      const xp = res.already ? 0 : num(reward.xp);
      if (got > 0) {
        if (!opts || !opts.silent) {
          sfx('gem');
          toast('+' + gems + ' алмазов!' + (xp ? ' +' + xp + ' опыта' : ''), 'gem', '#i-gem');
        }
        if (UI.refresh) { safe(function () { UI.refresh(); }, null); }
        if (UI._progressRefresh) { safe(function () { UI._progressRefresh(); }, null); }
        const all = earnedCount(game()) >= TOTAL;
        if (all && !(opts && opts.silent)) {
          setTimeout(function () {
            sfx('levelup');
            toast('Все достижения собраны!', 'gem', '#i-medal');
          }, 350);
        }
      }
      return { ok: true, got: got, gems: gems, xp: xp, already: !!res.already };
    });
  }

  function claimManyOnline(list, opts) {
    const g = game();
    if (!g || !Array.isArray(list) || !list.length) return 0;
    const eligible = [];
    for (const raw of list) {
      const a = resolveItem(raw);
      if (!a || isEarned(g, a) || safeProgress(a, g) < a.goal) continue;
      eligible.push(a);
    }
    if (!eligible.length) return 0;
    const requests = eligible.map(function (a) { return { kind: 'achievement', id: a.id }; });
    let p;
    try { p = Sky.Economy.claimAll(requests); }
    catch (e) { return grantList(eligible, opts).got; }
    if (!p || typeof p.then !== 'function') return 0;
    return p.then(function (res) {
      if (!res || res.ok === false) {
        if (res && res.network) return grantList(eligible, opts).got;
        return { ok: false, got: 0, gems: 0, xp: 0, error: economyErrorText(res), code: res && res.error };
      }
      const results = Array.isArray(res.results) ? res.results : [];
      let got = 0, gems = 0, xp = 0;
      const g2 = game();
      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        if (!r || r.ok !== true) continue;
        if (g2 && eligible[i]) {
          if (!g2.achievements || typeof g2.achievements !== 'object') g2.achievements = {};
          if (!g2.achievements[eligible[i].id]) g2.achievements[eligible[i].id] = Date.now();
        }
        if (r.already) continue;
        got++;
        const rw = r.reward || {};
        gems += num(rw.gems);
        xp += num(rw.xp);
      }
      if (got > 0) {
        if (Sky.State && Sky.State.changed) safe(function () { Sky.State.changed(); }, null);
        if (!opts || !opts.silent) {
          sfx(got > 1 ? 'levelup' : 'gem');
          if (got > 1) {
            toast('Получено достижений: ' + got + ' · +' + gems + ' алмазов', 'gem', '#i-gem');
          } else {
            toast('+' + gems + ' алмазов!' + (xp ? ' +' + xp + ' опыта' : ''), 'gem', '#i-gem');
          }
        }
        if (UI.refresh) { safe(function () { UI.refresh(); }, null); }
        if (UI._progressRefresh) { safe(function () { UI._progressRefresh(); }, null); }
        const all = earnedCount(game()) >= TOTAL;
        if (all && !(opts && opts.silent)) {
          setTimeout(function () {
            sfx('levelup');
            toast('Все достижения собраны!', 'gem', '#i-medal');
          }, 350);
        }
      }
      return { ok: true, got: got, gems: gems, xp: xp };
    });
  }

  /* ---------- публичный API ---------- */
  Sky.Achievements = {
    list: LIST,
    groups: GROUPS,
    total: TOTAL,
    totalReward: TOTAL_REWARD,
    progress: publicProgress,
    earned: publicEarned,
    earnedCount: earnedCount,
    claimable: function (g) { return claimableList(g || game()); },
    claimableCount: function (g) { return claimableCount(g); },
    hint: hintFor,
    claim: function (aOrId, opts) {
      const a = resolveItem(aOrId);
      if (!a) return 0;
      if (!economyOnline()) return grantList([a], opts).got;
      return claimOneOnline(a, opts);
    },
    claimAll: function (opts) {
      if (!economyOnline()) return grantList(claimableList(), opts).got;
      return claimManyOnline(claimableList(), opts);
    },
    claimAllReady: function () {
      if (!economyOnline()) return grantList(claimableList(), { silent: true }).got;
      return claimManyOnline(claimableList(), { silent: true });
    },
    open: openAchievements
  };

  Sky.openAchievements = openAchievements;
  UI.openAchievements = openAchievements;

  if (Sky.Bus && Sky.Bus.on) {
    Sky.Bus.on('game:reset', function () {
      if (UI._progressRefresh) { try { UI._progressRefresh(); } catch (e) { /* ignore */ } }
    });
  }
})();
