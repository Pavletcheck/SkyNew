/* Экономический масштаб: стоимость в игре = базовая стоимость × COST_SCALE.
   Добыча при этом остаётся базовой (единицы в час),
   поэтому шахта 1 уровня заполняется за ~5 часов, а не за полчаса. */
(function () {
  window.Sky = window.Sky || {};
  Sky.Data = Sky.Data || {};

  const SCALE = 0.4;

  function nice(v) {
    if (!v || v <= 0) return 0;
    const s = v * SCALE;
    if (s < 10) return Math.max(1, Math.round(s));
    if (s < 100) return Math.round(s / 5) * 5;
    if (s < 1000) return Math.round(s / 10) * 10;
    if (s < 10000) return Math.round(s / 50) * 50;
    if (s < 100000) return Math.round(s / 500) * 500;
    if (s < 1000000) return Math.round(s / 5000) * 5000;
    return Math.round(s / 50000) * 50000;
  }

  const B = Sky.Data.buildings || {};
  for (const id in B) {
    const levels = B[id].levels || [];
    for (const l of levels) {
      if (l.cost) l.cost = nice(l.cost);
    }
  }

  const U = Sky.Data.units || {};
  for (const id in U) {
    const levels = U[id].levels || [];
    for (const l of levels) {
      if (l.cost) l.cost = nice(l.cost);
    }
  }

  const SP = Sky.Data.spells || {};
  for (const id in SP) {
    const levels = SP[id].levels || [];
    for (const l of levels) {
      if (l.cost) l.cost = nice(l.cost);
    }
  }

  if (Sky.Data.townHall && Sky.Data.townHall.levels) {
    for (const t of Sky.Data.townHall.levels) {
      if (t.cost) t.cost = nice(t.cost);
      if (t.wallCost) t.wallCost = nice(t.wallCost);
    }
  }

  // Дирижабль вместо лагеря армии: сколько мест — столько войск в бой
  const camp = Sky.Data.buildings && Sky.Data.buildings.army_camp;
  if (camp) {
    camp.name = 'Дирижабль';
    camp.desc = 'Воздушный корабль для войск. Сколько в нём мест — столько бойцов возьмёшь в бой.';
    camp.color = '#e4674e';
  }

  // Переименования: чуть больше своего, меньше заимствований
  const RENAME = {
    townhall: ['Цитадель', 'Сердце базы. Улучшай её, чтобы открыть новое.'],
    archer: ['Арбалетчик', 'Стреляет из арбалета по земле и воздуху.'],
    archer_tower: ['Башня арбалетчиков', 'Высокая башня с арбалетчиками. Бьёт по земле и воздуху.'],
    giant: ['Великан', 'Огромный и прочный. Идёт ломать оборону.'],
    goblin: ['Лепрекон', 'Быстрый добытчик: первым бежит к ресурсам и уносит золото.'],
    wall_breaker: ['Громобой', 'Взрывает стены, чтобы открыть путь.'],
    balloon: ['Аэростат', 'Летающий аэростат с бомбами.'],
    healer: ['Целитель', 'Лечит войска, но не атакует.'],
    builder_hut: ['Домик мастера', 'Здесь живёт мастер-строитель.'],
    elixir_collector: ['Накопитель эликсира', 'Собирает эликсир и хранит его.'],
    clan_castle: ['Замок ордена', 'Замок для друзей и подкрепления.']
  };
  for (const id in RENAME) {
    const pair = RENAME[id];
    const def = (Sky.Data.buildings && Sky.Data.buildings[id]) ||
                (Sky.Data.units && Sky.Data.units[id]);
    if (def) {
      def.name = pair[0];
      if (pair[1]) def.desc = pair[1];
    }
  }

  // Компактная база: оборона и добыча занимают 2×2 (склады/казармы/прочее не трогаем)
  const SIZE_2 = [
    'cannon', 'archer_tower', 'mortar', 'air_defense', 'wizard_tower', 'air_sweeper',
    'bomb_tower', 'xbow', 'inferno_tower',
    'gold_mine', 'elixir_collector', 'dark_drill'
  ];
  for (const id of SIZE_2) {
    const def = Sky.Data.buildings && Sky.Data.buildings[id];
    if (def) def.size = [2, 2];
  }

  // Уровень казармы, с которого доступен каждый юнит
  const BARRACKS_UNLOCK = {
    knight: 1, archer: 2, goblin: 2, giant: 3, wall_breaker: 3, balloon: 4,
    wizard: 5, healer: 6, dragon: 7, minion: 7, hog: 7, lancer: 8,
    valkyrie: 8, golem: 8, baby_dragon: 9, witch: 9, lava_hound: 9,
    miner: 10, bowler: 10, ice_golem: 10
  };
  for (const id in BARRACKS_UNLOCK) {
    const def = Sky.Data.units && Sky.Data.units[id];
    if (def) def.unlockBarracks = BARRACKS_UNLOCK[id];
  }

  Sky.Data.economy = { costScale: SCALE, productionMultiplier: 1 };
})();
