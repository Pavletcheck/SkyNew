# troop_portraits — 3D-портреты 20 обычных войск

Портреты и иконки обычных войск (не героев), собранные из существующих
chibi-моделей `assets3d/unit_model.py` + `assets3d/unit_extra.py` (тир t01 /
tier 0, те же цвета, оружие и риг). Стиль как у `heroes_new`: Blender EEVEE,
3-полосные toon-материалы, контур inverted-hull `#2b2338`, орто-камера
(азимут 35°, наклон 20°), прозрачный фон, мягкая тень под ногами, экспорт
отзеркален по X (войска смотрят вправо).

```
assets3d/troop_portrait_model.py          модель + позы + рендер сырых PNG (Blender 5.x, EEVEE)
assets3d/tools/encode_troop_portraits.py  flip + тень + WebP (портрет 512x640, иконка 256x256)
                                          + troops_meta.json + preview_troops_new.png
                                          + ключ troop_portraits в assets3d/manifest.json
assets3d/troop_portraits/<id>/portrait.webp   512x640 RGBA
assets3d/troop_portraits/<id>/icon.webp       256x256 RGBA (плотно по alpha-bbox, поля 10 px)
assets3d/troop_portraits/troops_meta.json     id, title, пути, размеры, bbox, байты, камера, поза
assets3d/_raw/troop_portraits/<id>.png|json   сырые рендеры и мета (в релиз не входят)
assets3d/preview_troops_new.png               контакт-лист: 20 портретов + 20 иконок
```

## Пересборка

```powershell
$bl = "C:\Program Files (x86)\Steam\steamapps\common\Blender\blender.exe"

# 1) рендер всех 20 моделей (~45 с) или выборочно:
& $bl -b --factory-startup --python assets3d\troop_portrait_model.py
& $bl -b --factory-startup --python assets3d\troop_portrait_model.py -- --only knight,kavaleriya

# 2) WebP, мета, превью и manifest.troop_portraits (~2 с)
python assets3d\tools\encode_troop_portraits.py
```

Требования: Blender 5.x, Python с `PIL` и `numpy`. Все 40 WebP < 96 КБ
(лимит runtime-кэша SW), суммарно ~0.66 МБ.

## Правки поз

Позы задаются таблицей `POSES` в `troop_portrait_model.py` (anim/idle/attack
и кадр). Для `kavaleriya` есть небольшой доворот копья (`POSE_TWEAKS`), чтобы
копьё читалось рядом с всадником. Материалы портретов используют чуть более
светлые полосы toon, чем боевые спрайты, чтобы совпадать по яркости с
карточками героев. `encode_troop_portraits.py` пересобирает только ключ
`troop_portraits` в `manifest.json` (текстовая вставка, остальные ключи не
меняются).
