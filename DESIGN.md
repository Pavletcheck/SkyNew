# SkyNew — дизайн-документ v1

Браузерная HTML5-стратегия на летающих островах для **Яндекс Игр** и **ВК**.
Стек: чистый HTML/CSS/JS (без сборки, без внешних зависимостей), Canvas 2D.
Запуск: открыть `index.html` (работает и по `file://`), либо локальный сервер.

## Контент

* Ратуша 1–10 — полностью играбельно.
* TH11+ и всё, что выше, — экран «В разработке».
* Сетка базы — **44 × 44** клетки, стены 1×1.
* База висит в небе на парящем острове: трава, скальный конус вниз, облака.
* Названия изменены (Рыцарь вместо Варвара, Латник вместо ПЕККА и т.д.).
* Характеристики сбалансированы и округлены.

## Экраны

1. **Загрузка** — логотип SkyNew, инициализация платформы (Яндекс/VK), кнопка «Играть».
2. **Деревня** — изометрия, строительство, апгрейды, сбор ресурсов, армия.
3. **Бой** — высадка войск на базу противника, 3 минуты, звёзды, лут.
4. **Результат боя** — звёзды, добыча, кубки, «Вернуться».
5. **Магазин** — здания по категориям.
6. **Армия** — казарма, тренировка войск, герои.
7. **Настройки** — звук, сброс прогресса, инфо о платформе.

## Управление

* Тап/клик по зданию — карточка (улучшить, ускорить, собрать, перенести, продать).
* Перетаскивание — панорама. Колесо/пинч — зум. Двойной тап — сброс зума.
* Магазин → выбрать здание → тап по клетке → «Построить».
* Стены: выбор стены и протяжка пальцем/мышью ставит линию стен.

## Архитектура

Глобальное пространство имён `window.Sky`, без ES-модулей.

```
js/config.js          константы, цвета
js/core/bus.js        шина событий
js/core/iso.js        камера, проекция, изометрические примитивы
js/core/state.js      состояние игры, экономика, сохранение
js/data/*.js          сгенерированные данные (здания, войска, TH, заклинания)
js/art/buildings.js   отрисовка зданий
js/art/units.js       отрисовка юнитов
js/art/fx.js          снаряды, взрывы, частицы
js/ui/*.js            HUD, панели, тосты
js/village/village.js сцена деревни
js/battle/*.js        сцена боя, генератор баз противника
js/platform/platform.js  Яндекс Игры / VK / локально
js/audio.js           процедурные звуки (WebAudio)
js/main.js            загрузка, цикл, переключение сцен
```

### Сцена

```js
Sky.Scenes.register('village', {
  enter(params), exit(),
  update(dt, now), draw(ctx),
  onPointer(ev),              // {type:'down'|'move'|'up'|'wheel', x,y, ...}
  ui: '#scene-ui'             // контейнер для собственного DOM-интерфейса
});
```

`Sky.Scenes.go(name, params)` переключает сцену.

### Данные

```js
Sky.Data.buildings[id] = {
  id, name, category, size:[w,h], unlockTH, maxLevel,
  targets:'ground'|'air'|'both', range, minRange, attackSpeed,
  damageType:'single'|'splash'|'push'|'beam', splashRadius, projectile,
  color, desc,
  levels:[{lvl, th, hp, dps, cost, currency, time,
           production, capacity, /* для экономики */}]
}
Sky.Data.units[id] = {
  id, name, kind:'troop'|'hero', role, housing, unlockTH,
  targets, speed, attackSpeed, range, projectile, color, desc,
  levels:[{lvl, th, dps, hp, cost, currency, trainTime, labLevel,
           healPerSec, healingSpeed}]
}
Sky.Data.townHall.levels[i] = {
  lvl, hp, cost, time, maxBuildings, maxTraps, maxWalls, wallHp, wallCost,
  storageCap:{gold,elixir}, armyCap, labLevel, limits:{type:count}, unlocks:[]
}
```

### Состояние

```js
Sky.State.game = {
  v, name, createdAt, lastSeen,
  resources:{gold, elixir, dark, gems},
  builders:2,
  buildings:[{uid, type, level, x, y, upTo, upEnd, lastCollect, stored}],
  army:{unitId:count},
  training:[{unitId, count, endAt}],
  heroes:{king:{level}, queen:{level}},
  spells:{lightning:count},
  trophies, attackLog, stats, settings:{sound,music}, tutorial
}
```

`Sky.State` — единственная точка мутации. После изменений вызывает
`Sky.Bus.emit('game:changed')` (UI перерисовывается) и `save()` (дебаунс).

Ключевые методы: `thLevel`, `limitOf`, `canPlace`, `place`, `upgrade`,
`finishNow`, `move`, `sell`, `collect`, `pendingLoot`, `armyCap`, `armyUsed`,
`train`, `cancelTrain`, `upgradeHero`, `applyBattleResult`, `formatNumber`,
`formatTime`.

### Бой

`Sky.Battle.start({th, seed})` генерирует базу противника (`enemybase.js`),
сцена `battle`:
* расстановка войск по краю (вне зоны 44×44? — на поле 3 клетки от края),
* ИИ: цель по приоритету роли, A* по сетке, стены ломаются,
* оборона: выбор цели, кулдаун, снаряды, сплэш,
* 180 с, процент разрушения, звёзды: 50 % / ратуша / 100 %.
* лут: 20 % от складов противника + бонус за звёзды, кубки ±.

## Платформа

`Sky.Platform.init()` → `{id:'yandex'|'vk'|'local'}`, `save(data)`, `load()`,
`showAd()`, `gameReady()`. Всё с graceful fallback в localStorage.

## Правила баланса

* DPS сбалансирован, HP до 5, цены — «круглые».
* Время постройки: `max(5, round(base_sec * 0.12))`.
* Добыча ресурсов — **базовая** (единицы в час),
  поэтому шахта 1 уровня заполняется примерно за 5 часов.
* Все цены (здания, стены, войска, герои, заклинания) умножены на **0.4**
  и округлены — прогресс не упирается в ожидание.
* Обучение войск: `3 + housing*2` секунд.
* Кристаллы: +2 за звезду в бою, +5 ежедневный подарок, +5 за рекламу.
  Трата: ускорение (1 кристалл = 1 минута), строители 250/500/1000.
