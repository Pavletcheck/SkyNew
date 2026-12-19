/* Запасные данные, если сгенерированные ещё не готовы (dev) */
(function () {
  window.Sky = window.Sky || {};
  Sky.Data = Sky.Data || {};

  const ok = Sky.Data.buildings && Sky.Data.buildings.yadrostrel &&
             Sky.Data.townHall && Sky.Data.townHall.levels &&
             Sky.Data.townHall.levels.length > 1;
  if (ok) return;

  console.warn('[data] используются временные данные dev-fallback');

  const B = {
    citadel: {
      id: 'citadel', name: 'Ратуша', category: 'other', size: [4, 4], unlockTH: 1,
      color: '#e8c06a', desc: 'Сердце твоей базы.',
      levels: Array.from({ length: 10 }, (_, i) => ({
        lvl: i + 1, th: i + 1, hp: 400 + i * 600, cost: i ? [1000, 4000, 25000, 150000, 500000, 1000000, 2000000, 2500000, 3500000][i - 1] : 0,
        currency: 'gold', time: [0, 10, 30, 180, 360, 720, 1080, 1800, 3600, 5400][i]
      }))
    },
    wall: {
      id: 'wall', name: 'Стена', category: 'wall', size: [1, 1], unlockTH: 2, color: '#b9b3a4',
      desc: 'Защищает базу.',
      levels: [{ lvl: 1, th: 2, hp: 200, cost: 1000, currency: 'gold', time: 1 }]
    },
    yadrostrel: {
      id: 'yadrostrel', name: 'Пушка', category: 'defense', size: [3, 3], unlockTH: 1,
      targets: 'ground', range: 9, attackSpeed: 0.8, damageType: 'single', projectile: 'cannonball',
      color: '#8b93a1', desc: 'Стреляет по наземным врагам.',
      levels: [
        { lvl: 1, th: 1, hp: 300, dps: 8, cost: 250, currency: 'gold', time: 5 },
        { lvl: 2, th: 1, hp: 360, dps: 11, cost: 1000, currency: 'gold', time: 30 },
        { lvl: 3, th: 2, hp: 420, dps: 14, cost: 4000, currency: 'gold', time: 120 },
        { lvl: 4, th: 3, hp: 500, dps: 19, cost: 16000, currency: 'gold', time: 600 }
      ]
    },
    arbalest_tower: {
      id: 'arbalest_tower', name: 'Башня лучников', category: 'defense', size: [3, 3], unlockTH: 2,
      targets: 'both', range: 10, attackSpeed: 1, damageType: 'single', projectile: 'arrow',
      color: '#c8b28d', desc: 'Бьёт по земле и воздуху.',
      levels: [
        { lvl: 1, th: 2, hp: 380, dps: 12, cost: 1000, currency: 'gold', time: 15 },
        { lvl: 2, th: 2, hp: 420, dps: 16, cost: 2000, currency: 'gold', time: 120 },
        { lvl: 3, th: 3, hp: 460, dps: 21, cost: 5000, currency: 'gold', time: 600 }
      ]
    },
    gold_vein: {
      id: 'gold_vein', name: 'Золотая шахта', category: 'resource', size: [3, 3], unlockTH: 1,
      color: '#d9b544', desc: 'Добывает золото.',
      levels: [
        { lvl: 1, th: 1, hp: 75, production: 200, capacity: 1000, cost: 150, currency: 'elixir', time: 5 },
        { lvl: 2, th: 2, hp: 100, production: 400, capacity: 2000, cost: 1000, currency: 'elixir', time: 60 }
      ]
    },
    cloud_catcher: {
      id: 'cloud_catcher', name: 'Ловец облаков', category: 'resource', size: [3, 3], unlockTH: 1,
      color: '#b45fd4', desc: 'Добывает эфир.',
      levels: [
        { lvl: 1, th: 1, hp: 75, production: 200, capacity: 1000, cost: 150, currency: 'gold', time: 5 },
        { lvl: 2, th: 2, hp: 100, production: 400, capacity: 2000, cost: 1000, currency: 'gold', time: 60 }
      ]
    },
    gold_barn: {
      id: 'gold_barn', name: 'Золотой склад', category: 'storage', size: [3, 3], unlockTH: 1,
      color: '#e0bf52', desc: 'Хранит золото.',
      levels: [{ lvl: 1, th: 1, hp: 400, capacity: 2500, cost: 300, currency: 'elixir', time: 30 }]
    },
    ether_storage: {
      id: 'ether_storage', name: 'Склад эфира', category: 'storage', size: [3, 3], unlockTH: 1,
      color: '#c06fe0', desc: 'Хранит эфир.',
      levels: [{ lvl: 1, th: 1, hp: 400, capacity: 2500, cost: 300, currency: 'gold', time: 30 }]
    },
    airship: {
      id: 'airship', name: 'Лагерь армии', category: 'army', size: [4, 4], unlockTH: 1,
      color: '#c9a06a', desc: 'Здесь живут твои войска.',
      levels: [
        { lvl: 1, th: 1, hp: 100, capacity: 20, cost: 200, currency: 'elixir', time: 60 },
        { lvl: 2, th: 2, hp: 150, capacity: 30, cost: 1000, currency: 'elixir', time: 300 }
      ]
    },
    training_yard: {
      id: 'training_yard', name: 'Казарма', category: 'army', size: [3, 3], unlockTH: 1,
      color: '#c98a52', desc: 'Тренирует войска.',
      levels: [{ lvl: 1, th: 1, hp: 250, cost: 200, currency: 'elixir', time: 60 }]
    },
    masters_house: {
      id: 'masters_house', name: 'Хижина бригады', category: 'other', size: [2, 2], unlockTH: 1,
      color: '#b98a5a', desc: 'Здесь живёт бригада.',
      levels: [{ lvl: 1, th: 1, hp: 250, cost: 0, currency: 'gems', time: 0 }]
    },
    troop_workshop: {
      id: 'troop_workshop', name: 'Лаборатория', category: 'army', size: [3, 3], unlockTH: 3,
      color: '#8fb0c9', desc: 'Улучшает войска.',
      levels: [{ lvl: 1, th: 3, hp: 500, cost: 5000, currency: 'elixir', time: 600 }]
    },
    heroes_hall: {
      id: 'heroes_hall', name: 'Зал героев', category: 'army', size: [3, 3], unlockTH: 1,
      color: '#c9b037', desc: 'Зал героев: здесь герои восстанавливаются и получают новые уровни.',
      levels: [{ lvl: 1, th: 1, hp: 800, capacity: 1, cost: 1000, currency: 'elixir', time: 60 }]
    }
  };

  const U = {
    knight: {
      id: 'knight', name: 'Рыцарь', kind: 'troop', role: 'melee', housing: 1, unlockTH: 1,
      targets: 'ground', speed: 18, attackSpeed: 1, range: 0.4, projectile: 'none',
      color: '#e0b060', desc: 'Смелый боец ближнего боя.',
      levels: [
        { lvl: 1, th: 1, dps: 10, hp: 45, cost: 25, currency: 'elixir', trainTime: 5 },
        { lvl: 2, th: 3, dps: 13, hp: 55, cost: 1000, currency: 'elixir', trainTime: 5, labLevel: 1 },
        { lvl: 3, th: 5, dps: 17, hp: 65, cost: 5000, currency: 'elixir', trainTime: 5, labLevel: 2 }
      ]
    },
    arbalest: {
      id: 'arbalest', name: 'Лучница', kind: 'troop', role: 'ranged', housing: 1, unlockTH: 1,
      targets: 'both', speed: 24, attackSpeed: 1, range: 3.5, projectile: 'arrow',
      color: '#e07fb0', desc: 'Стреляет издалека.',
      levels: [
        { lvl: 1, th: 1, dps: 9, hp: 22, cost: 50, currency: 'elixir', trainTime: 5 },
        { lvl: 2, th: 3, dps: 11, hp: 26, cost: 2000, currency: 'elixir', trainTime: 5, labLevel: 1 }
      ]
    },
    velikan: {
      id: 'velikan', name: 'Гигант', kind: 'troop', role: 'tank', housing: 5, unlockTH: 1,
      targets: 'ground', speed: 12, attackSpeed: 2, range: 1, projectile: 'none',
      color: '#c98a52', desc: 'Большой и прочный.',
      levels: [
        { lvl: 1, th: 1, dps: 13, hp: 400, cost: 250, currency: 'elixir', trainTime: 13 },
        { lvl: 2, th: 4, dps: 17, hp: 500, cost: 2000, currency: 'elixir', trainTime: 13, labLevel: 2 }
      ]
    }
  };

  Sky.Data.buildings = Object.assign(B, Sky.Data.buildings || {});
  Sky.Data.units = Object.assign(U, Sky.Data.units || {});
  Sky.Data.spells = Sky.Data.spells || {};

  if (!Sky.Data.townHall || !Sky.Data.townHall.levels) {
    Sky.Data.townHall = {
      levels: Array.from({ length: 10 }, (_, i) => ({
        lvl: i + 1,
        hp: 400 + i * 500,
        cost: [0, 1000, 4000, 25000, 150000, 500000, 1000000, 2000000, 2500000, 3500000][i],
        time: [0, 10, 30, 180, 360, 720, 1080, 1800, 3600, 5400][i],
        currency: 'gold',
        maxBuildings: [13, 17, 25, 29, 36, 42, 54, 65, 78, 85][i],
        maxTraps: [0, 0, 2, 4, 8, 11, 15, 23, 26, 30][i],
        maxWalls: [0, 25, 50, 75, 100, 125, 175, 225, 250, 275][i],
        wallHp: [0, 200, 400, 800, 1200, 1800, 2400, 3000, 4000, 5000][i],
        wallCost: [0, 1000, 5000, 10000, 20000, 30000, 50000, 75000, 200000, 500000][i],
        storageCap: { gold: [2500, 8500, 100000, 500000, 1000000, 2000000, 4000000, 6000000, 8000000, 8500000][i], elixir: [2500, 8500, 100000, 500000, 1000000, 2000000, 4000000, 6000000, 8000000, 8500000][i], dark: 0 },
        armyCap: [20, 30, 70, 80, 135, 150, 200, 200, 220, 240][i],
        labLevel: [0, 0, 1, 1, 1, 1, 1, 1, 1, 1][i],
        limits: { yadrostrel: 6, arbalest_tower: 7, wall: 275 }
      }))
    };
  }
  if (!Sky.Data.meta) Sky.Data.meta = { maxTH: 10, version: 1, comingSoon: ['Цитадель 11+'] };
})();
