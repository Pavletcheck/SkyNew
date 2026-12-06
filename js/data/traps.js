/* SkyNew — ловушки: данные. Подключать после js/data/buildings.js.
   Ловушки живут в Sky.Data.buildings с category:'trap', но в бою
   обрабатываются отдельным списком S.traps (см. js/battle/battle.js). */
(function () {
  window.Sky = window.Sky || {};
  Sky.Data = Sky.Data || {};
  if (!Sky.Data.buildings) Sky.Data.buildings = {};

  function levels(rows) {
    return rows.map(function (r, i) {
      return {
        lvl: i + 1,
        th: r.th,
        hp: r.hp,
        cost: r.cost,
        currency: 'gold',
        time: 0,
        damage: r.damage || 0,
        splashRadius: r.splash || 0,
        triggerRadius: r.trigger || 1,
        effect: r.effect,
        slowFactor: r.slowFactor,
        duration: r.duration,
        pushDistance: r.pushDistance,
        maxTargets: r.maxTargets,
        damageFactor: r.damageFactor
      };
    });
  }

  Sky.Data.buildings.trap_mushroom = {
    id: 'trap_mushroom',
    name: 'Гриб-хлопушка',
    category: 'trap',
    size: [1, 1],
    unlockTH: 3,
    maxLevel: 5,
    targets: 'ground',
    damageType: 'splash',
    range: 0,
    minRange: 0,
    attackSpeed: 0,
    splashRadius: 1.5,
    triggerRadius: 0.9,
    projectile: 'none',
    color: '#e86a4a',
    desc: 'Лопается, когда рядом шагают наземные войска, и обсыпает их искрами по площади.',
    levels: levels([
      { th: 3,  hp: 120, cost: 300,   damage: 45,  splash: 1.5,  trigger: 0.9,  effect: 'splash' },
      { th: 5,  hp: 180, cost: 1200,  damage: 80,  splash: 1.65, trigger: 1.0,  effect: 'splash' },
      { th: 7,  hp: 260, cost: 5000,  damage: 130, splash: 1.8,  trigger: 1.1,  effect: 'splash' },
      { th: 9,  hp: 380, cost: 20000, damage: 210, splash: 1.9,  trigger: 1.2,  effect: 'splash' },
      { th: 10, hp: 520, cost: 80000, damage: 330, splash: 2.0,  trigger: 1.3,  effect: 'splash' }
    ])
  };

  Sky.Data.buildings.trap_spring = {
    id: 'trap_spring',
    name: 'Шипастая ямка',
    category: 'trap',
    size: [1, 1],
    unlockTH: 3,
    maxLevel: 5,
    targets: 'ground',
    damageType: 'push',
    range: 0,
    minRange: 0,
    attackSpeed: 0,
    splashRadius: 1.4,
    triggerRadius: 1.0,
    projectile: 'none',
    color: '#c9a15a',
    desc: 'Подкидывает до трёх наземных войск в сторону и сбивает им цель. Урона почти нет.',
    levels: levels([
      { th: 3,  hp: 100, cost: 250,   damage: 6,  splash: 1.4, trigger: 1.0,  effect: 'push', pushDistance: 2,   maxTargets: 3 },
      { th: 5,  hp: 150, cost: 1000,  damage: 10, splash: 1.5, trigger: 1.05, effect: 'push', pushDistance: 2.2, maxTargets: 3 },
      { th: 7,  hp: 220, cost: 4000,  damage: 14, splash: 1.6, trigger: 1.1,  effect: 'push', pushDistance: 2.5, maxTargets: 3 },
      { th: 9,  hp: 320, cost: 16000, damage: 18, splash: 1.7, trigger: 1.15, effect: 'push', pushDistance: 2.8, maxTargets: 3 },
      { th: 10, hp: 450, cost: 65000, damage: 24, splash: 1.8, trigger: 1.2,  effect: 'push', pushDistance: 3,   maxTargets: 3 }
    ])
  };

  Sky.Data.buildings.trap_icicle = {
    id: 'trap_icicle',
    name: 'Громовая сосулька',
    category: 'trap',
    size: [1, 1],
    unlockTH: 4,
    maxLevel: 5,
    targets: 'air',
    damageType: 'single',
    range: 0,
    minRange: 0,
    attackSpeed: 0,
    splashRadius: 0,
    triggerRadius: 1.2,
    projectile: 'none',
    color: '#7fd8ff',
    desc: 'Бьёт только по воздуху: одна цель получает сильный разряд, когда пролетает рядом.',
    levels: levels([
      { th: 4,  hp: 90,  cost: 600,    damage: 100, trigger: 1.2,  effect: 'single' },
      { th: 5,  hp: 140, cost: 2500,   damage: 170, trigger: 1.25, effect: 'single' },
      { th: 7,  hp: 220, cost: 10000,  damage: 270, trigger: 1.3,  effect: 'single' },
      { th: 9,  hp: 330, cost: 40000,  damage: 420, trigger: 1.35, effect: 'single' },
      { th: 10, hp: 470, cost: 150000, damage: 650, trigger: 1.4,  effect: 'single' }
    ])
  };

  Sky.Data.buildings.trap_tar = {
    id: 'trap_tar',
    name: 'Смоляная лужа',
    category: 'trap',
    size: [1, 1],
    unlockTH: 3,
    maxLevel: 5,
    targets: 'ground',
    damageType: 'slow',
    range: 0,
    minRange: 0,
    attackSpeed: 0,
    splashRadius: 1.8,
    triggerRadius: 1.2,
    projectile: 'none',
    color: '#4a3b52',
    desc: 'Разливается под ногами наземных войск и замедляет их на несколько секунд. Без урона.',
    levels: levels([
      { th: 3,  hp: 110, cost: 400,   damage: 0, splash: 1.8, trigger: 1.2,  effect: 'slow', slowFactor: 0.55, duration: 3 },
      { th: 5,  hp: 160, cost: 1500,  damage: 0, splash: 2.0, trigger: 1.25, effect: 'slow', slowFactor: 0.5,  duration: 3.5 },
      { th: 7,  hp: 240, cost: 6000,  damage: 0, splash: 2.2, trigger: 1.3,  effect: 'slow', slowFactor: 0.45, duration: 4 },
      { th: 9,  hp: 350, cost: 25000, damage: 0, splash: 2.5, trigger: 1.35, effect: 'slow', slowFactor: 0.4,  duration: 4.5 },
      { th: 10, hp: 480, cost: 90000, damage: 0, splash: 2.8, trigger: 1.4,  effect: 'slow', slowFactor: 0.35, duration: 5 }
    ])
  };

  Sky.Data.buildings.trap_geyser = {
    id: 'trap_geyser',
    name: 'Гейзер',
    category: 'trap',
    size: [1, 1],
    unlockTH: 5,
    maxLevel: 5,
    targets: 'air',
    damageType: 'push',
    range: 0,
    minRange: 0,
    attackSpeed: 0,
    splashRadius: 1.6,
    triggerRadius: 1.1,
    projectile: 'none',
    color: '#66d9e8',
    desc: 'Пробивает паровую струю в небо: подбрасывает и разбрасывает воздушные войска. Урона почти нет.',
    levels: levels([
      { th: 5,  hp: 110, cost: 700,    damage: 4,  splash: 1.6, trigger: 1.1,  effect: 'geyser', pushDistance: 2.2, maxTargets: 3 },
      { th: 6,  hp: 160, cost: 2800,   damage: 6,  splash: 1.7, trigger: 1.15, effect: 'geyser', pushDistance: 2.4, maxTargets: 3 },
      { th: 8,  hp: 240, cost: 11000,  damage: 8,  splash: 1.8, trigger: 1.2,  effect: 'geyser', pushDistance: 2.6, maxTargets: 3 },
      { th: 9,  hp: 340, cost: 45000,  damage: 11, splash: 1.9, trigger: 1.25, effect: 'geyser', pushDistance: 2.8, maxTargets: 3 },
      { th: 10, hp: 480, cost: 170000, damage: 15, splash: 2.0, trigger: 1.3,  effect: 'geyser', pushDistance: 3,   maxTargets: 3 }
    ])
  };

  Sky.Data.buildings.trap_web = {
    id: 'trap_web',
    name: 'Паутина',
    category: 'trap',
    size: [1, 1],
    unlockTH: 6,
    maxLevel: 5,
    targets: 'ground',
    damageType: 'slow',
    range: 0,
    minRange: 0,
    attackSpeed: 0,
    splashRadius: 1.7,
    triggerRadius: 1.1,
    projectile: 'none',
    color: '#b9a5e8',
    desc: 'Опутывает наземные войска липкой сетью: они замедляются и бьют слабее. Урона нет.',
    levels: levels([
      { th: 6,  hp: 120, cost: 600,    damage: 0, splash: 1.7, trigger: 1.1,  effect: 'web', slowFactor: 0.65, duration: 3.5, damageFactor: 0.85 },
      { th: 7,  hp: 170, cost: 2400,   damage: 0, splash: 1.9, trigger: 1.15, effect: 'web', slowFactor: 0.6,  duration: 4,   damageFactor: 0.82 },
      { th: 8,  hp: 250, cost: 9500,   damage: 0, splash: 2.1, trigger: 1.2,  effect: 'web', slowFactor: 0.55, duration: 4.5, damageFactor: 0.8 },
      { th: 9,  hp: 360, cost: 38000,  damage: 0, splash: 2.3, trigger: 1.25, effect: 'web', slowFactor: 0.5,  duration: 5,   damageFactor: 0.78 },
      { th: 10, hp: 500, cost: 130000, damage: 0, splash: 2.5, trigger: 1.3,  effect: 'web', slowFactor: 0.45, duration: 5.5, damageFactor: 0.75 }
    ])
  };

  Sky.Data.traps = {
    mushroom: 'trap_mushroom',
    spring: 'trap_spring',
    icicle: 'trap_icicle',
    tar: 'trap_tar',
    geyser: 'trap_geyser',
    web: 'trap_web'
  };
})();
