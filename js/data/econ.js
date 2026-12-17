/* Экономический масштаб: стоимость зданий, заклинаний и ратуши в игре =
   базовая стоимость × COST_SCALE. Цены тренировки войск — без масштаба
   (заданы в данных по классической прогрессии, tools/build_game_data.py);
   цены апгрейда героев — по-прежнему ×0.4.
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

  // В Sky.Data.units лежат и войска, и герои. Цены тренировки войск уже
  // заданы генератором по уровням (классическая прогрессия) — их не трогаем.
  // Цены апгрейда героев по-прежнему масштабируем на 0.4.
  const U = Sky.Data.units || {};
  for (const id in U) {
    const def = U[id];
    if (!def || def.kind !== 'hero') continue;
    const levels = def.levels || [];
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
  const camp = Sky.Data.buildings && Sky.Data.buildings.airship;
  if (camp) {
    camp.name = 'Дирижабль';
    camp.desc = 'Воздушный корабль для войск. Сколько в нём мест — столько бойцов возьмёшь в бой.';
    camp.color = '#e4674e';
  }

  // Утверждённый нейминг SkyNew
  const RENAME = {
    citadel: ['Цитадель', 'Сердце базы. Улучшай её, чтобы открыть новое.'],
    arbalest: ['Арбалетчик', 'Стреляет из арбалета по земле и воздуху.'],
    arbalest_tower: ['Башня арбалетчиков', 'Высокая башня с арбалетчиками. Бьёт по земле и воздуху.'],
    rock_thrower: ['Камнеброс', 'Навесная катапульта: кидает камни по площади.'],
    sky_shield: ['Небесный щит', 'Парящая турель-щит. Бьёт только по воздуху.'],
    charodey_tower: ['Башня чародея', 'Кристальный шпиль, бьёт магией по площади.'],
    windmill: ['Ветряная мельница', 'Огромный пропеллер раздувает воздушные войска.'],
    lightning_rod: ['Громоотвод', 'Прячется под землёй и бьёт разрядом из облаков.'],
    bomb_thrower: ['Бомбомёт', 'Кидает бомбы по площади, а когда рушится — взрывается и подкидывает войска.'],
    ballista: ['Баллиста', 'Осадная баллиста: тяжёлые болты по земле и воздуху.'],
    sun_lighthouse: ['Солнечный маяк', 'Линза копит свет и прожигает цель, а перегревшись — бьёт сразу по трём.'],
    velikan: ['Великан', 'Огромный и прочный. Идёт ломать оборону.'],
    skripun: ['Лепрекон', 'Быстрый добытчик: первым бежит к ресурсам и уносит золото.'],
    gromoboy: ['Громобой', 'Взрывает стены, чтобы открыть путь.'],
    dirizhablik: ['Мини-дирижабль', 'Маленький воздушный корабль с бомбовым отсеком.'],
    tselitel: ['Целитель', 'Лечит войска, но не атакует.'],
    valunshchik: ['Валунщик', 'Кидает валуны, которые отскакивают и бьют дважды.'],
    cloud_catcher: ['Ловец облаков', 'Конденсирует эфир из проплывающих облаков.'],
    deep_drill: ['Глубинный бур', 'Бурит под островом и добывает мрак.'],
    training_yard: ['Тренировочный двор', 'Здесь тренируются войска.'],
    lair: ['Логово', 'Мрачная пещера, откуда выходят тёмные войска.'],
    spell_cauldron: ['Котёл чар', 'Варит заклинания из эфира.'],
    dark_cauldron: ['Котёл Мрака', 'Варит тёмные заклинания из мрака.'],
    troop_workshop: ['Мастерская войск', 'Улучшает войска.'],
    sky_fortress: ['Небесная крепость', 'Замок для друзей и подкрепления.'],
    heroes_hall: ['Зал героев', 'Здесь ждут своего часа герои.'],
    gold_vein: ['Золотая жила', 'Добывает золото.'],
    ether_storage: ['Склад эфира', 'Хранит эфир. Обычно стоит в центре базы, подальше от края.'],
    mrak_storage: ['Склад мрака', 'Единственное хранилище мрака — цель номер один для любой атаки.'],
    masters_house: ['Хижина бригады', 'Здесь живёт бригадир.'],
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
  if (Sky.Data.buildings && Sky.Data.buildings.sky_fortress) {
    Sky.Data.buildings.sky_fortress.hidden = true;
  }

  // Уровни Тренировочного двора и Логова для каждого войска задаются
  // генератором (tools/build_game_data.py) и проверяются тестами зависимостей.
  // Не дублируем их здесь, чтобы данные и UI не расходились.

  Sky.Data.economy = { costScale: SCALE, productionMultiplier: 1 };
})();
