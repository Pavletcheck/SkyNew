# assets3d — 3D-конвейер SkyNew (пушка, частокол, башня, склад)

Спрайты зданий, отрендеренные в Blender 5.3 (EEVEE) и приведённые к стилю игры:
плоские цвета, тёмная обводка `#2b2338`, мягкий свет, изометрия `TILE_W=64 / TILE_H=40`.

```
assets3d/
  manifest.json          ← единственный источник правды: пути, якоря, углы, стыки, заполнение
  preview.html           ← превью: пушка, частокол (струи + 16 форм), башня, склад
  preview_facilities.html ← превью второй партии: 8 зданий, ползунки уровня и заполнения
  yadrostrel/lvlNN/angNNN.webp          160  (10 уровней × 16 углов, 512×512)
  fire_lvlNN/angNNN_0..2.webp        48  (16 углов × 3 кадра, 192×192, центр = дуло)
  wall/lvlNN/<form>.webp            160  (10 уровней × 16 форм, 256×256, низкий забор)
  arbalest_tower/lvlNN/angNNN.webp    160  (10 уровней × 16 углов, 512×512, без плиты)
  gold_barn/lvlNN/fillNNN.webp    50  (10 уровней × 5 заполнений, 512×512, без крышки)
  citadel/lvlNN/main.webp           10  (10 уровней, один вид, 768×768, 4×4)
  gold_vein/lvlNN/fillNNN.webp       50  (10 уровней × 5 заполнений, 512×512)
  cloud_catcher/lvlNN/fillNNN.webp 200 (10 уровней × 5 заполнений × 4 кадра ротора)
  rock_thrower/lvlNN/angNNN.webp          160  (10 уровней × 16 углов, дуло в `muzzle`)
  masters_house/lvl01/main.webp         1  (один уровень, 2×2, 512×512)
  training_yard/lvlNN/main.webp           10  (10 уровней, один вид, 512×512)
  ether_storage/lvlNN/fillNNN.webp 50  (10 уровней × 5 заполнений, бак эфира)
  mrak_storage/lvlNN/fillNNN.webp   50  (10 уровней × 5 заполнений, сосуд мрака)
  deep_drill/lvlNN/fillNNN.webp     50  (10 уровней × 5 заполнений, вышка + бак)
  troop_workshop/lvlNN/main.webp        10  (мастерская: верстак, шестерни, чертежи)
  spell_cauldron/lvlNN/main.webp     10  (парящий котёл, пар)
  dark_cauldron/lvlNN/main.webp 10 (тот же котёл, фиолетовое пламя)
  lair/lvlNN/main.webp     10  (пещера в скале со ступенями)
  heroes_hall/lvlNN/main.webp        10  (ступенчатая платформа со статуями)
  sky_shield/lvlNN/angNNN.webp      80  (10 уровней × 8 углов, eam)
  windmill/lvlNN/main[_s1..3].webp 40 (10 уровней × 4 кадра пропеллера)
  lightning_rod/lvlNN/main.webp + hidden.webp 20 (10 уровней × 2 состояния)
  bomb_thrower/lvlNN/main.webp         10  (10 уровней, один вид)
  ballista/lvlNN/angNNN.webp            160  (10 уровней × 16 углов, muzzle)
  sun_lighthouse/lvlNN/angNNN.webp    80  (10 уровней × 8 углов, eam)
  sky_fortress/lvlNN/main.webp        10  (10 уровней, 768×768, 4×4)
  charodey_tower/lvlNN/main.webp       10  (10 уровней, 640×640, 3×3)
  airship/lvlNN/main[_s1..3].webp   40  (10 уровней × 4 кадра пропеллера, 768×768)
  holiday_tree/tree_base.webp + tree_calm.webp + tree_glow_0..7.webp  10 (новогодняя ёлка: база + свечение, 560×744)
  check/wall_joins_1x.png, 2x.png    проверка стыков стены в масштабе 1:1
  atlas/*.webp                       контактные листы
  units_preview.html                 превью войск: сетка, 8 направлений, 4 анимации, 5 тиров, 2D рядом
  unit_model.py                      чиби-риг войск: 5 тиров, сменное снаряжение, позы
  units/<id>/tNN/<anim>/angNNN_N.webp 160  (8 направлений × 18 кадров × 5 тиров)
  _template/template_scene.py        камера, свет, toon-материалы, обводка
  _template/preview_*.py             быстрые проверки стиля в живом Blender
  yadrostrel_model.py / wall_model.py / fire_model.py / arbalest_model.py / storage_model.py
  build.py                           рендер-джобы (headless или из MCP)
  tools/encode.py                    flip + WebP + manifest + атласы
  tools/encode_units.py              то же для войск (вызывается из encode.py)
  tools/reencode_type.py             перекодировать один тип и вмержить в manifest.json
  tools/join_check.py                композит стыков стены 1× и 2×
  _raw/                              исходные PNG (нужны для перекодирования)
  _destroyed/<type>/lvlNN/*.webp     разрушенное состояние: низкие проходимые обломки
  _destroyed/manifest_destroyed.json отдельный фрагмент манифеста (основной не трогается)
  build_destroyed.py / destroyed_model.py / tools/encode_destroyed.py
  preview_destroyed.html             превью: обычное vs разрушено + юнит поверх
```

## Конвенции

* **Камера**: ортографическая, азимут 45°, наклон `asin(40/64) = 38.682°`, EEVEE,
  `film_transparent`, `Standard` view transform, 512×512 (стена 256×256).
* **Зеркало**: кадры отражаются по X при экспорте, чтобы `+X` читался вправо-вниз, а `+Y`
  влево-вниз как в `Sky.Iso`. В манифесте `anchor`, `muzzle`, `content_bbox` уже в
  координатах итогового файла.
* **Масштаб**: `px_per_tile = 164.56` у всех типов (1 тайл = 64 px в игре, множитель
  `64/164.56 ≈ 0.389`). Цитадель 4×4 рендерится в 768×768 с `ortho = 6.60`, поэтому
  масштаб тот же, а якорь гуляет только по Y.
* **Якорь** — точка земли в центре футпринта, у каждого типа/уровня своя:
  пушка `y≈312`, стена `y≈184`, склад `y≈312`, башня `y≈397`, цитадель `y≈488` в кадре 768.
  Брать из манифеста, не хардкодить.
* **Угол**: 0° = мировая ось +X, шаг 22.5°, рост против часовой стрелки в мире.
  Имена файлов — целая часть угла (`ang000 … ang337`), точный угол — в `angle`.
* **Вспышка**: отдельный слой 192×192, `anchor=[96,96]`, рисовать в точке `frame.muzzle`.
* **Стена**: 1×1, низкий крепкий забор (~25–27 px в игре): два ряда толстых кольев
  и широкая балка сверху; уровни меняют материал (1–2 дерево, 3–5 камень, 6–8 железо/сталь,
  9–10 обсидиан + кристалл). 16 форм, `joins` в каждой записи файла:
  `single`, `end_px|nx|py|ny`, `straight_x|y`, `corner_pp|pn|np|nn`,
  `tee_xpy|xny|ypx|ynx`, `cross`. Концы рельсов доходят до середины ребра тайла с
  нахлёстом ~1 px игры, столбы на ребро не ставятся → стыки без швов в любых сочетаниях.
  Старые ключи (`end`, `straight`, `corner`, `tee`, `end_y`) оставлены алиасами на те же файлы.
* **Жила/коллектор**: `gold_vein` и `cloud_catcher` — 3×3, без плит, 5 заполнений
  (`fill000…100`, поле `fill` 0…1). Эфир: тело `#3FB8FF` → `#2A8FE0` у дна, мениск
  `#9FE6FF`, пузыри `#DFF7FF`, свечение стекла `#6BD8FF` (add 18 %), стекло `#BFE9FF`.
  Тёмный эфир (`#8c3fc0`) в этой паре не используется.
* **Тренировочный двор**: `training_yard` — 3×3, 10 уровней, один вид (двор, навес, манекены,
  стойка с оружием, флаг); рост 1.9 → 2.35 тайла.
* **Дирижабль**: `airship` — 4×4, 10 уровней × 4 кадра пропеллера (`spin`, шаг 22.5°);
  баллон с полосами, гондола, причальная площадка; рост 2.0 → 2.4 тайла.
* **Золотая жила** уменьшена: 1.3 → 1.9 тайла шириной, скала 0.8 → 1.2 тайла высотой.
* **Камнеброс**: `rock_thrower` — 3×3, 10 уровней × 16 углов (вертлюг, основание неподвижно),
  у каждого кадра `muzzle` — как у пушки.
* **Ротор ловца**: у каждого `fillNNN` есть `spin` (4 пути, шаг `spin_step_deg = 22.5°`),
  `path` = первый кадр; анимация — перебор массива `spin`.
* **Разворот**: у `gold_vein` и `citadel` корень повёрнут на −90° по Z, поэтому вход/фасад
  смотрят вправо-вниз, как у пушки/башни/склада.
* **Хижина бригады**: `masters_house` — 2×2, один уровень, один кадр; в игре
  спрайт уменьшен до 0.82 от исходного, чтобы не вылезать за площадку.
* **Склад**: `gold_barn` — открытый сундук без крышки и без плиты, 5 состояний
  (`fill000/025/050/075/100`), в записи `fill` (0…1). 1 ур. уже крупный (K 0.91), к 10 ур. 3×3.
* **Башня**: `arbalest_tower` — без отдельной плиты (основание — каменная кладка башни),
  16 углов поворота баллисты, `muzzle` = кончик болта.
* **Цитадель**: `citadel` — 4×4, один вид, без плиты; в записи кадра есть `smoke`
  (труба, для дыма) и `flag` (полотнище, для анимации).

## Вторая партия зданий (facility_model.py)

Все 8 — 3×3, один вид (у складов и бура — 5 заполнений), без плит-подложек, один
масштаб камеры (`ortho 4.4`, `px_per_tile 164.56`), якорь = центр следа.

* **Общий рост минимальный**: `K = 1.34 + 0.016·(ур−1)` → 1.34 … 1.484 (+10.7 %),
  поэтому 1 и 10 ур. отличаются деталями и материалом, а не размером.
* **Пять материалов**: дерево (1–2) → камень (3–4) → железо/сталь (5–6) → золото (7–8) →
  обсидиан + кристалл (9–10). Внутри пары уровни различаются деталью:
  заклёпки/вентиль (2), рёбра/руны (3), лампа/черпак (4), шкала/фонарь (5),
  вторая труба/второй котёл (6), золотой кант (7), знамя (8), кристаллы (9), парящий кристалл (10).
* **ether_storage** — бак с деревянными/каменными/… обручами, стекло-шкала на 5 делений,
  слив с вентилем, лампа, лестница; эфир `#3FB8FF`, мениск `#9FE6FF`.
* **mrak_storage** — тёмный сосуд-урна на плите, шипы на крышке, окно-шкала мрака
  (`dark_elixir #8c3fc0`), кран, кристалл на крышке на 2 ур.
* **deep_drill** — вышка с раскосами, бур в яме, бак мрака спереди-слева со шкалой,
  труба; ступенчатые пятки и лестница на высоких уровнях.
* **troop_workshop** — открытая мастерская: верстак с чертежами, тиски, колба, шестерни на
  стене и на правом борту, лампа, навес, механическая рука (6 ур.), ящики (2 ур.).
* **spell_cauldron / dark_cauldron** — парящий котёл на треноге с цепями, пламя под
  дном, пар, черпак (4 ур.), бочонок и склянка (2 ур.), фонарь (5 ур.), второй котёл (6 ур.),
  золотой обод (7 ур.), знамёна (8 ур.), кристаллы (9–10). Разница только в палитре:
  зелёное варево/оранжевое пламя против фиолетового мрака/пламени.
* **lair** — скала с пещерой, ступени вниз, каменный/золотой портал, факелы,
  кости и череп (2 ур.), глаза в темноте (5 ур.), второй лаз (6 ур.), знамя и тотем (8 ур.).
* **heroes_hall** — три круглых ступени, пьедестал, статуя героя (золотая с 7 ур.),
  боковые статуи (4 и 6 ур.), знамёна, жаровни (2 ур.), рунный круг (5 ур.), колонны (8 ур.).
* **smoke**: у `troop_workshop`, обоих котлов и `lair` в записи кадра есть `smoke`
  (px трубы/пара/факела) — деревня сама сыплет дым для этих типов.
* **Перекодировать один тип** после перерендера:
  `python assets3d\tools\reencode_type.py heroes_hall` (остальные записи манифеста не трогает).
* **Превью**: `assets3d/preview_facilities.html` — 8 карточек с ползунком уровня,
  у складов/бура ещё ползунок заполнения и полоса всех 10 уровней.

## Войска и герои (20 войск + 5 героев)

* **Один риг, один рост.** Скелет (root → hip → head / arm_l / arm_r → weapon, leg_l / leg_r)
  считается в Python-матрицах, без арматуры: части — отдельные меши, привязанные к суставам,
  у каждой своя inverted-hull обводка. Тиры меняют **материалы и сменные меши**, не размер.
* **20 обычных войск**: knight, arbalest, skripun, velikan, gromoboy, dirizhablik, charoplet, tselitel,
  lancer, zemlekop, vihrevaya, stone_guard, frost_guard, valunshchik, sky_serpent, young_serpent, bes,
  flame_hound, kavaleriya, zaklinatelnitsa.
* **5 героев** (`strazh`, `ohotnica`, `iskrozhrets`, `klinok`, `grozoderzhets`) — собственный риг
  `hero_unit_model.py` / `build_hero_units.py` / `tools/encode_hero_units.py`, один тир `t01`
  на уровни 1–10, 8 направлений, анимации idle/walk/attack/death (704 WebP, ~8 МБ).
  Портреты и иконки для Зала героев — в `assets3d/heroes_new/`. Четыре типа сборки: human (большинство), flyer (драконы, бес,
  лавовый гончий — walk = полёт, взмах крыльями), dirizhablik (корзина + оболочка) и
  cavalry (id `kavaleriya`: конь + всадник с копьём). Спека на юнита — SPEC в unit_extra.py.
* **5 визуальных тиров** (ключ = минимальный уровень): 1 (1–2) простое снаряжение, 3 (3–4)
  кожа/металл, 5 (5–6) сталь + шлем + поножи, 7 (7–8) сталь с золотом + гребень + плащ,
  9 (9–10) золото + кристалл + свечение. У рыцаря отдельная, более богатая линейка
  (вплоть до обсидиана) — он остаётся эталоном.
* **Кадр** 160×160. px_per_tile у каждого юнита свой (у рыцаря 116.04, у великана ~82,
  у аэростата ~77): камера подбирается под рост, поэтому в игре 1 мировой юнит = 45.2 px
  у всех. Якорь — ноги, в манифесте уже с учётом зеркала.
* **8 направлений** шагом 45° (0° = мировая +X, как у зданий), поворот корня по Z.
* **Анимации**: idle 2, walk 4 (у рыцаря 6), ttack 5, death 5 (реакция → оседание →
  «пушистое» облачко; на 3–4 кадре юнит скрыт, без крови). Атака зависит от оружия:
  swing (меч/топор/молот/кирка/горшок), shoot (лук/арбалет), cast (посох), throw
  (бомба/валун), fist (великан/голем), breath (драконы — конус огня из пасти), heal,
  lance (кавалерия — удар копьём).
* **Кавалерия (id `kavaleriya`)** — боевой конь с четырьмя ногами и копытами, гривой, хвостом,
  седлом и всадником в доспехах с копьём. Тир 1 (1–2) — дерево/кожа, 3 (3–4) — кожа/железо,
  5 (5–6) — сталь, 7 (7–8) — сталь с золотом + гребень + плащ, 9 (9–10) — золото + кристалл.
  idle/walk — конь перебирает передними ногами и дышит, attack — удар копьём, death — оседание
  и облачко. Рост между тирами не меняется; id `kavaleriya` сохранён для сейвов и таблиц боя.
* **Файлы**: units/<id>/tNN/<anim>/angNNN_N.webp. В манифесте
  units.<id>.tiers.<minLevel>.anims.<anim>: count, ps, loop, dir (папка) и
  rames (порядок dir-major: dirs[d]*count + i).
* **Пайплайн**: 720 кадров на юнита (рыцарь) / 640 (остальные), ~0.16 с/кадр headless;
  тиры можно рендерить параллельно (по процессу на тир), кодирование — тоже
  (encode_units.py --units ... --no-manifest, затем --merge-only).

## Перегенерация

```powershell
$bl = "C:\Program Files (x86)\Steam\steamapps\common\Blender\blender.exe"

& $bl -b --factory-startup --python assets3d\build.py -- --job yadrostrel  --levels 1-10
& $bl -b --factory-startup --python assets3d\build.py -- --job wall    --levels 1-10
& $bl -b --factory-startup --python assets3d\build.py -- --job fire
& $bl -b --factory-startup --python assets3d\build.py -- --job arbalest  --levels 1-10
& $bl -b --factory-startup --python assets3d\build.py -- --job storage --levels 1-10
& $bl -b --factory-startup --python assets3d\build.py -- --job citadel --levels 1-10
& $bl -b --factory-startup --python assets3d\build.py -- --job mine     --levels 1-10
& $bl -b --factory-startup --python assets3d\build.py -- --job collector --levels 1-10
& $bl -b --factory-startup --python assets3d\build.py -- --job rock_thrower   --levels 1-10
& $bl -b --factory-startup --python assets3d\build.py -- --job hut
& $bl -b --factory-startup --python assets3d\build.py -- --job training_yard --levels 1-10
& $bl -b --factory-startup --python assets3d\build.py -- --job armycamp --levels 1-10
& $bl -b --factory-startup --python assets3d\build.py -- --job troop_workshop --levels 1-10
& $bl -b --factory-startup --python assets3d\build.py -- --job spell_cauldron --levels 1-10
& $bl -b --factory-startup --python assets3d\build.py -- --job dark_cauldron --levels 1-10
& $bl -b --factory-startup --python assets3d\build.py -- --job lair --levels 1-10
& $bl -b --factory-startup --python assets3d\build.py -- --job heroes_hall --levels 1-10
& $bl -b --factory-startup --python assets3d\build.py -- --job ether_storage --levels 1-10
& $bl -b --factory-startup --python assets3d\build.py -- --job mrak_storage  --levels 1-10
& $bl -b --factory-startup --python assets3d\build.py -- --job deep_drill    --levels 1-10
# или все восемь: --job facility
& $bl -b --factory-startup --python assets3d\build.py -- --job units --unit all --tiers 1-5
# ^ все 21 новый юнит; рыцарь отдельно:
& $bl -b --factory-startup --python assets3d\build.py -- --job units --unit knight --tiers 1-5

# тир-параллельно (5 процессов, ~7 мин на все 22 юнита):
#   1..5 | % { Start-Process $bl -ArgumentList @('-b','--factory-startup','--python',
#     'assets3d\build.py','--','--job','units','--unit','all','--tiers',"$_") -NoNewWindow -PassThru } | Wait-Process

python assets3d\tools\encode.py        # flip + WebP + manifest + атласы (включая войска)
python assets3d\tools\encode_units.py  # только войска + manifest.units
python assets3d\tools\encode_units.py --merge-only   # пересобрать manifest.units без картинок
python assets3d\tools\join_check.py    # проверка стыков стены 1×/2×
```

Джобы можно запускать параллельно (разные процессы, разные уровни, свои коллекции).

Превью: `python -m http.server 8090` → `http://localhost:8090/assets3d/preview.html`
и `http://localhost:8090/assets3d/preview_facilities.html`.

## Разрушенные состояния (все 27 зданий)

Разрушенное здание — **не** старое здание с уцелевшими стенами, а низкая куча
обломков на земле: камни, битый кирпич, черепица, доски, балки, немного гари/пыли.
Высота над землёй ≈ 0.25 тайла у 3×3/4×4 (≈16 px в игре) и ниже у 1×1/2×2;
юнит визуально идёт поверх/сквозь. Камера, якорь и `px_per_tile` — те же, что у
обычных спрайтов, поэтому спрайт встаёт на место здания.

```
$bl = "C:\Program Files (x86)\Steam\steamapps\common\Blender\blender.exe"
& $bl -b --factory-startup --python assets3d\build_destroyed.py -- `
    --types all --levels 1-10
python assets3d\tools\encode_destroyed.py
```

* `destroyed_model.py` — **универсальный** генератор: футпринт 1×1/2×2/3×3/4×4,
  материал по тиру уровня (дерево+камень → камень → железо/сталь → золото/бронза
  → обсидиан+кристалл), небольшие вариации от seed. Тип задаёт только акцентный
  цвет и характерные фрагменты (черепица, монеты, эфир/мрак, кристаллы, ткань,
  шестерни, кости, лопасти, оболочка дирижабля).
* `build_destroyed.py` пишет сырые PNG и `meta_lNN.json` в `_destroyed/_raw/<type>/lvlNN/`.
* `encode_destroyed.py` зеркалит по X, пишет lossless WebP в `_destroyed/<type>/lvlNN/`,
  считает `anchor`/`content_bbox`, обновляет `_destroyed/manifest_destroyed.json`
  и ключ `destroyed` в основном `manifest.json`.
* Пушка — 2 ракурса (0°/90°); у остальных 1 кадр (`main`) на уровень.
  `masters_house` — только 1 уровень. Летающие типы (`airship`, `windmill`)
  лежат обломками на земле, без парящего корпуса.
* `preview_destroyed.html` — выбор любого из 27 типов, уровень 1–10, ракурс
  пушки, обычное/разрушенное рядом и рыцарь для масштаба.

Структура `destroyed` в `manifest.json` (верхний уровень без поля `levels`,
поэтому `Sky.Assets._buildTypes()` не принимает его за тип здания):

```json
"destroyed": {
  "note": "Low passable rubble...",
  "camera": { "...": "..." },
  "types": {
    "yadrostrel": {"footprint": [3,3], "angles": [0,90],
      "levels": {"1": {"cell": 512, "px_per_tile": 164.56,
        "anchor": [256, 312.32], "content_bbox": [119,223,394,399],
        "files": {"ang000": {"path": "assets3d/_destroyed/yadrostrel/lvl01/ang000.webp", "angle": 0}}}}},
    "citadel": {"footprint": [4,4],
      "levels": {"1": {"cell": 768, "px_per_tile": 164.56, "anchor": [384, 520.25],
        "files": {"main": {"path": "assets3d/_destroyed/citadel/lvl01/main.webp", "angle": 0}}}}}
  }
}
```

Интеграция в бой (battle.js): рисовать обломки **до** отсортированного
`S.drawList`, наземным слоем, затем юнитов поверх; в `drawItem` для
`b.destroyed` ничего не рисовать (старый `rubbleSprite` убрать). В `assets.js`
добавить ленивый аксессор `destroyed(type, level, angle)`, который берёт кадр из
`manifest.destroyed.types[type].levels`, nearest level/angle, и возвращает
`{img, ax, ay, w, h}` в тех же единицах, что `get()`. Тогда:

```js
for (const b of S.buildings) {
  if (!b.destroyed) continue;
  const sp = Sky.Assets.destroyed(b.type, b.level || 1, 0);
  if (!sp) continue;                       // кадр ещё грузится
  const p = Sky.Iso.project(b.x + b.w / 2, b.y + b.h / 2);
  ctx.drawImage(sp.img, p.x - sp.ax, p.y - sp.ay, sp.w, sp.h);
}
```

Почему проходимо: в спрайтах нет вертикальных стен/крыши (только низкие
обломки), а в рендере они рисуются в ground-pass до юнитов — юнит не может
оказаться «за» мусором. Для 1×1 (стены/ловушки) — одна маленькая кучка на тайл,
без 16 форм: разрушенной стене форма стыка уже не нужна.

Факт: 27 типов, **271 кадр**, **14.67 МБ** WebP (среднее 55 КБ, 512 — ~50 КБ,
768 — ~90 КБ), сырые PNG 31.8 МБ. Рендер всех — 7 мин 40 с, кодирование — ~1 мин 40 с.
`manifest.json` — 1335 КБ (в нём появился ключ `destroyed`; `encode.py` сохраняет
его при пересборке).

Превью: `http://localhost:8090/assets3d/preview_destroyed.html`.

## Стиль и уровни

* Материалы: `Diffuse → ShaderToRGB → ColorRamp (constant, 3 полосы) → multiply → Emission`,
  палитра из `js/art/buildings.js`.
* Обводка: копия меши, раздутая по нормалям, материал «прозрачный спереди / цвет обводки
  сзади» (`Geometry.Backface`) — backface culling в EEVEE 5.3 в рендере не сработал.
* Пушка: дерево+железо → сталь → камень/пушечный металл → бронза/золото → обсидиан+кристалл;
  плита 1.45 → 2.60 тайла; ствол вращается (16 углов, наклон +8°).
* Башня: тот же ряд материалов; тело 1.45 → 1.62, K 0.70 → 1.204 (плита 1.4 → 2.4 тайла),
  выше пушки в 1.7–2.3 раза; баллиста на вертлюге (лук, тетива, болт, ворот).
* Частокол: низкий забор — два ряда толстых кольев + широкая балка, высота 24.8–27.4 px
  в игре; 1–2 дерево, 3–5 камень, 6–8 железо/сталь, 9–10 кристалл.
* Склад: открытый сундук без крышки и плиты, замок на лицевой стороне; заполнение 0→100% —
  горка монет внутри и рассыпанные монеты вокруг.
* Цитадель: каменное основание, стены с рустами, черепичная (1–3) → золотая (4+) крыша,
  донжон с флагом, башенки, труба; 9–10 — обсидиан, кристаллы и золотой кант.

## Безопасность Blender

`build.py` работает только в своих коллекциях (`SkyNew_Cannon`, `SkyNew_Wall`,
`SkyNew_Archer`, `SkyNew_Storage`, `SkyNew_Units`), не сохраняет .blend и не трогает чужие
объекты. Headless-запуски идут с `--factory-startup`, живая сцена не затрагивается.

## Новогодняя ёлка (`holiday_tree`) — отдельный ассет события, не здание

3D-ёлка для деревни (рендер Blender 5.3, EEVEE, toon-палитра, контур `#2b2338`,
камера iso 45°/38.682°, фон прозрачный). Не входит в `levels` манифеста и не
трогает существующие типы; ключ `holiday_tree` в `assets3d/manifest.json` хранит
только пути и геометрию (без `levels`), поэтому `build_release` копирует WebP в
`dist`, а `Sky.Assets` не считает запись зданием.

```
assets3d/
  tree_model.py                          модель + рендер (headless Blender, своя коллекция SkyNew_HolidayTree)
  tools/encode_tree.py                   тень + overlay-фазы + WebP + manifest.holiday_tree + preview
  holiday_tree/tree_base.webp            база 560×744 RGBA, 45 КБ (4× от 140×186)
  holiday_tree/tree_calm.webp            статичное спокойное свечение, 18 КБ (reduced-motion / экономия)
  holiday_tree/tree_glow_0..7.webp       8 фаз гирлянды/звезды, ~18 КБ каждая, петля 2.4 с
  holiday_tree/tree_scene.blend          сохранённая сцена-исходник (в dist не попадает)
  preview_tree.png                       превью: день/calm, ночь/фаза и все 8 фаз (в dist не попадает)
  _raw/holiday_tree/tree_base.png, meta.json   сырой рендер и экранные координаты лампочек/звезды
```

* **Якорь и размер**: холст 560×744 = 4× от игрового бокса 140×186; основание в
  `(280,680)` = 4× `(70,170)` (`TREE_BASE_X/Y` в `holiday_fx.js`). В игре рисуется
  `drawImage(img, px-70, py-170, 140, 186)` — перенос ёлки, `_nyTreeRect` и
  `test_tree_move.js` не менялись.
* **Гирлянда**: база содержит ёлку, снег, шары, звезду и провод с лампочками;
  `tree_calm/tree_glow_*` — только прозрачные overlay-кадры (ореолы лампочек и
  звезды, яркие ядра, лучи). 8 фаз замкнуты в петлю (целые гармоники по `now`):
  бегущая волна по спирали + мягкое «дыхание» звезды, без резких вспышек.
* **Интеграция**: `js/core/holiday_fx.js` → `drawTree()`. Ассет грузится лениво при
  первом рисовании; пока не загрузился/ошибка — процедурный спрайт. Анимация
  только при `animAllowed() && qAllows('glow')` (кроссфейд соседних фаз, alpha
  родителя сохраняется — призрак переноса полупрозрачный); в reduced-motion,
  без `glow`, при скрытой вкладке или `low` — статичный кадр/декор выключен.
  `HolidayFX._resetForTests()` сбрасывает загруженные кадры и поколение загрузок.
* **Вес/SW**: ~205 КБ на весь набор, каждый файл < 96 КБ → ленивый runtime-кэш
  `sw.js` (`skyname-runtime-v1`) кэширует их по требованию; в precache они не
  входят. `encode.py` при полной пересборке манифеста сохраняет ключ `holiday_tree`.
* **Перегенерация**:
  ```powershell
  $bl = "C:\Program Files (x86)\Steam\steamapps\common\Blender\blender.exe"
  & $bl -b --factory-startup --python assets3d\tree_model.py   # рендер базы + meta + .blend (~3 с)
  python assets3d\tools\encode_tree.py                          # WebP + manifest + preview
  ```
* **Проверка**: `node tools/test_tree_asset.js` (манифест, размеры WebP/холста,
  ленивая загрузка, fallback, кроссфейд, reduced-motion/low/hidden, reset).

## Ограничения

* Вспышка пушки отрендерена в масштабе 1-го уровня — для 6–10 ур. берите `muzzle` из манифеста.
* У стены 16 форм покрывают все комбинации `joins`, но арт каждой формы снят в одной
  ориентации; для нестандартных комбинаций (например, `tee` с другим набором) используйте
  `wall_model.build(lvl, form, coll, dirs=[...])`.
* `_raw/` (~30 МБ PNG) можно удалить, если не нужно перекодировать без Blender.
