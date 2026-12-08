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

  // Утверждённый нейминг SkyNew
  const RENAME = {
    townhall: ['Цитадель', 'Сердце базы. Улучшай её, чтобы открыть новое.'],
    archer: ['Арбалетчик', 'Стреляет из арбалета по земле и воздуху.'],
    archer_tower: ['Башня арбалетчиков', 'Высокая башня с арбалетчиками. Бьёт по земле и воздуху.'],
    mortar: ['Камнеброс', 'Навесная катапульта: кидает камни по площади.'],
    air_defense: ['Небесный щит', 'Парящий кристалл-турель. Бьёт только по воздуху.'],
    wizard_tower: ['Башня чародея', 'Кристальный шпиль, бьёт магией по площади.'],
    air_sweeper: ['Ветряная мельница', 'Огромный пропеллер раздувает воздушные войска.'],
    hidden_tesla: ['Громоотвод', 'Прячется под землёй и бьёт разрядом из облаков.'],
    bomb_tower: ['Бомбомёт', 'Кидает бомбы по площади, а когда рушится — взрывается и подкидывает войска.'],
    xbow: ['Баллиста', 'Осадная баллиста: тяжёлые болты по земле и воздуху.'],
    inferno_tower: ['Солнечный маяк', 'Линза копит свет и прожигает цель, а перегревшись — бьёт сразу по трём.'],
    giant: ['Великан', 'Огромный и прочный. Идёт ломать оборону.'],
    goblin: ['Лепрекон', 'Быстрый добытчик: первым бежит к ресурсам и уносит золото.'],
    wall_breaker: ['Громобой', 'Взрывает стены, чтобы открыть путь.'],
    balloon: ['Мини-дирижабль', 'Маленький воздушный корабль с бомбовым отсеком.'],
    healer: ['Целитель', 'Лечит войска, но не атакует.'],
    bowler: ['Валунщик', 'Кидает валуны, которые отскакивают и бьют дважды.'],
    elixir_collector: ['Ловец облаков', 'Конденсирует эфир из проплывающих облаков.'],
    dark_drill: ['Глубинный бур', 'Бурит под островом и добывает мрак.'],
    barracks: ['Тренировочный двор', 'Здесь тренируются войска.'],
    dark_barracks: ['Логово', 'Мрачная пещера, откуда выходят тёмные войска.'],
    spell_factory: ['Котёл чар', 'Варит заклинания из эфира.'],
    dark_spell_factory: ['Тёмный котёл', 'Варит тёмные заклинания из мрака.'],
    laboratory: ['Мастерская войск', 'Улучшает войска.'],
    clan_castle: ['Небесная крепость', 'Замок для друзей и подкрепления.'],
    hero_altar: ['Зал героев', 'Здесь ждут своего часа герои.'],
    gold_mine: ['Золотая жила', 'Добывает золото.'],
    elixir_storage: ['Склад эфира', 'Хранит эфир. Обычно стоит в центре базы, подальше от края.'],
    dark_storage: ['Склад мрака', 'Единственное хранилище мрака — цель номер один для любой атаки.'],
    builder_hut: ['Хижина бригады', 'Здесь живёт бригадир.'],
    wall: ['Частокол']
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

  // Крепость вернём вместе с кланами: сейчас она ничего не даёт игроку.
  if (Sky.Data.buildings && Sky.Data.buildings.clan_castle) {
    Sky.Data.buildings.clan_castle.hidden = true;
  }

  // Уровень казармы, с которого доступен каждый светлый юнит.
  // Тёмные войска сюда не входят: у них своя шкала Логова (см. ниже).
  const BARRACKS_UNLOCK = {
    knight: 1, archer: 2, goblin: 2, giant: 3, wall_breaker: 3, balloon: 4,
    wizard: 5, healer: 6, dragon: 7, minion: 7, hog: 7, lancer: 8,
    valkyrie: 8, golem: 8, baby_dragon: 9, witch: 9, lava_hound: 9,
    miner: 10, bowler: 10, ice_golem: 10
  };
  for (const id in BARRACKS_UNLOCK) {
    const def = Sky.Data.units && Sky.Data.units[id];
    if (!def) continue;
    // Тёмные войска привязаны к Логову, у него своя шкала уровней.
    // Не перезаписываем их требования казарменными (иначе миньон требовал бы
    // Логово 7, а валькирия и голем были бы недостижимы при максимуме 7).
    if (def.levels && def.levels[0] && def.levels[0].currency === 'dark') continue;
    def.unlockBarracks = BARRACKS_UNLOCK[id];
  }

  Sky.Data.economy = { costScale: SCALE, productionMultiplier: 1 };
})();
