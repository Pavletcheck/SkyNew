#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Генератор игровых данных SkyNew из локальных CSV-таблиц (TH1-TH10).

Читает data-tables/csv/*.csv (локальные таблицы, вне публичного репозитория) и пишет:
  js/data/buildings.js   -> Sky.Data.buildings
  js/data/units.js       -> Sky.Data.units
  js/data/citadel.js    -> Sky.Data.townHall
  js/data/spells.js      -> Sky.Data.spells
  js/data/index.js       -> Sky.Data.meta
  BALANCE.md             -> человекочитаемая сводка

Скрипт идемпотентен: каждый запуск полностью перезаписывает выходные файлы,
содержимое детерминировано (без таймстемпов).

Правила "причёсывания" баланса (заказчик):
  * HP  -> кратно 5 (для значений >= 100; мелкие юниты не теряют гранулярность)
  * цена -> "красивое" число (250, 500, 1000, 2500, 5000, 10000, 25000, ...)
  * DPS -> x1.1, округление до целого
  * время -> реальные секунды из колонки «Время (сек)» таблицы (без сжатия)
  * всё, что открывается на TH > 10, отбрасывается.
"""

from __future__ import annotations

import csv
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CSV_DIR = ROOT / "data-tables" / "csv"
OUT_DIR = ROOT / "js" / "data"

MAX_TH = 10
DPS_SCALE = 1.1
HERO_ALTAR_UNLOCK = 1  # Зал героев доступен с Цитадели 1 (Страж Цитадели)

CURRENCY = {"золото": "gold", "эликсир": "elixir", "т. эликсир": "dark"}

# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def read_rows(name: str) -> list[dict]:
    path = CSV_DIR / name
    with path.open("r", encoding="utf-8-sig", newline="") as fh:
        return list(csv.DictReader(fh, delimiter=";"))


def to_int(value, default=None):
    if value is None:
        return default
    text = str(value).strip().replace("\u00a0", "").replace(" ", "").replace(",", "")
    if text in ("", "-", "—", "–", "N/A"):
        return default
    try:
        return int(round(float(text)))
    except ValueError:
        return default


def to_float(value, default=None):
    if value is None:
        return default
    text = str(value).strip().replace("\u00a0", "").replace(" ", "").replace(",", ".")
    if text in ("", "-", "—", "–"):
        return default
    try:
        return float(text)
    except ValueError:
        return default


_LADDER = (1.0, 1.25, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5,
           5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 9.0, 10.0)


def nice(value) -> int:
    """Округление цены до «красивого» числа: 250, 500, 1000, 2500, 5000, 10000..."""
    value = int(round(value or 0))
    if value <= 0:
        return 0
    if value < 10:
        return value
    exp = 10 ** (len(str(value)) - 1)
    mantissa = value / exp
    best = min(_LADDER, key=lambda c: (abs(c - mantissa), c))
    return int(round(best * exp))


def round_hp(value) -> int:
    """HP кратно 5; значения < 100 сохраняем как есть (мелкие юниты)."""
    value = int(round(value or 0))
    if value <= 0:
        return 0
    if value < 100:
        return value
    return int(round(value / 5.0)) * 5


def scaled_dps(value) -> int:
    return int(round((value or 0) * DPS_SCALE))


def snap(value, step: int) -> int:
    """Округление до заданного шага (для цен героев в тёмном эликсире)."""
    value = int(round(value or 0))
    if value <= 0:
        return 0
    return int(round(value / step)) * step


def table_time(seconds) -> int:
    """Реальное время из таблицы, в секундах. Без сжатия и без потолка."""
    return max(0, int(round(seconds or 0)))


def parse_time_text(text) -> int:
    """'30m', '2h', '1d 12h' -> секунды. Пустое/N/A -> 0."""
    text = (text or "").strip()
    if not text or text in ("—", "-", "–", "N/A"):
        return 0
    total = 0
    for part in text.split():
        unit = part[-1].lower()
        value = to_float(part[:-1], 0) or 0
        total += value * {"s": 1, "с": 1, "m": 60, "м": 60,
                          "h": 3600, "ч": 3600, "d": 86400, "д": 86400}.get(unit, 0)
    return int(round(total))


def research_time_from_extra(text) -> int:
    """Достаёт 'Research Time: 2h' из «Доп. параметры»."""
    if not text:
        return 0
    for chunk in str(text).split(";"):
        if ":" not in chunk:
            continue
        name, raw = chunk.split(":", 1)
        if "research time" in name.strip().lower():
            return parse_time_text(raw.strip())
    return 0


def research_cost_from_extra(text) -> int:
    """Достаёт 'Research Cost: 50,000' из «Доп. параметры»."""
    if not text:
        return 0
    for chunk in str(text).split(";"):
        if ":" not in chunk:
            continue
        name, raw = chunk.split(":", 1)
        if "research cost" in name.strip().lower():
            raw = raw.strip()
            if raw in ("", "-", "—", "–", "N/A"):
                return 0
            return to_int(raw, 0) or 0
    return 0


def research_lab_from_extra(text) -> int:
    """Достаёт 'Laboratory Level Required: 8' из «Доп. параметры»."""
    if not text:
        return 0
    for chunk in str(text).split(";"):
        if ":" not in chunk:
            continue
        name, raw = chunk.split(":", 1)
        key = name.strip().lower()
        if "troop_workshop level" in key or "lab level" in key:
            return to_int(raw.strip(), 0) or 0
    return 0


def parse_attack_speed(text) -> float:
    text = (text or "").strip()
    if not text:
        return 1.0
    value = to_float(text.replace("s", "").replace("с", ""))
    return value if value and value > 0 else 1.0


def parse_range(text) -> float:
    text = (text or "").strip()
    if not text or text in ("—", "-"):
        return 0.4
    value = to_float(text.split()[0])
    return value if value is not None else 0.4


def parse_targets(text) -> str:
    text = (text or "").strip().lower()
    if "воздух" in text and "земл" in text:
        return "both"
    if "воздух" in text:
        return "air"
    if "земл" in text:
        return "ground"
    return "ground"


def parse_extra(text, key):
    """Достаёт число из строки вида 'Push Strength: 1.6 tiles; Hitpoints: 750'."""
    if not text:
        return None
    for chunk in str(text).split(";"):
        if ":" not in chunk:
            continue
        name, raw = chunk.split(":", 1)
        if key.lower() in name.strip().lower():
            raw = raw.strip().replace(",", "").split()[0]
            return to_float(raw)
    return None


# ---------------------------------------------------------------------------
# source tables
# ---------------------------------------------------------------------------

TH_ROWS = {int(r["TH"]): r for r in read_rows("01_ratusha_TH.csv")}
LIMIT_ROWS = read_rows("02_kolichestvo_zdaniy.csv")
MAXLVL_ROWS = read_rows("03_maks_urovni.csv")
WALL_ROWS = read_rows("04_steny.csv")
DEFENSE_ROWS = read_rows("05_oborona.csv")
RESOURCE_ROWS = read_rows("06_resursy.csv")
ARMY_ROWS = read_rows("07_armiya.csv")
TROOP_ROWS = read_rows("09_voyska.csv")
HERO_ROWS = read_rows("10_geroi.csv")
SPELL_ROWS = read_rows("12_zaklinaniya.csv")


def group_by(rows, key):
    out = {}
    for row in rows:
        out.setdefault(row[key].strip(), []).append(row)
    return out


DEFENSE_BY_NAME = group_by(DEFENSE_ROWS, "Здание")
RESOURCE_BY_NAME = group_by(RESOURCE_ROWS, "Здание")
ARMY_BY_NAME = group_by(ARMY_ROWS, "Здание")
TROOP_BY_NAME = group_by(TROOP_ROWS, "Юнит")
HERO_BY_NAME = group_by(HERO_ROWS, "Юнит")
SPELL_BY_NAME = group_by(SPELL_ROWS, "Юнит")

# ---------------------------------------------------------------------------
# описания зданий (id -> метаданные)
# ---------------------------------------------------------------------------

BUILDING_ORDER = [
    "citadel", "wall", "yadrostrel", "arbalest_tower", "rock_thrower", "sky_shield",
    "charodey_tower", "windmill", "lightning_rod", "bomb_thrower", "ballista",
    "sun_lighthouse", "gold_vein", "cloud_catcher", "deep_drill",
    "gold_barn", "ether_storage", "mrak_storage", "airship", "training_yard",
    "lair", "spell_cauldron", "dark_cauldron", "troop_workshop",
    "sky_fortress", "masters_house", "heroes_hall",
]

# id -> (категория, размер, имя для CSV (05/06/07), слаг группы)
BUILDING_SPECS = [
    dict(id="yadrostrel", name="Пушка", table="def", src="Пушка", category="defense",
         size=(3, 3), color="#8b93a1", targets="ground", range=9, minRange=0,
         attackSpeed=0.8, damageType="single", splashRadius=0, projectile="cannonball",
         desc="Базовая наземная турель. Бьёт одну цель на короткой дистанции, дёшева и доступна с первого уровня ратуши."),
    dict(id="arbalest_tower", name="Башня лучников", table="def", src="Башня лучников", category="defense",
         size=(3, 3), color="#b08968", targets="both", range=10, minRange=0,
         attackSpeed=1.0, damageType="single", splashRadius=0, projectile="arrow",
         desc="Высокая башня с лучницами: достаёт и землю, и воздух, стреляет дальше пушки, но урон ниже."),
    dict(id="rock_thrower", name="Мортира", table="def", src="Мортира", category="defense",
         size=(3, 3), color="#6b7280", targets="ground", range=11, minRange=4,
         attackSpeed=5.0, damageType="splash", splashRadius=1.5, projectile="shell",
         desc="Навесной миномёт с уроном по площади. Вплотную к себе не попадает — у неё есть слепая зона."),
    dict(id="sky_shield", name="ПВО", table="def", src="ПВО", category="defense",
         size=(3, 3), color="#7c9cb5", targets="air", range=10, minRange=0,
         attackSpeed=1.0, damageType="single", splashRadius=0, projectile="rocket",
         desc="Ракетная установка, работающая только по воздуху. Больно бьёт по драконам и шарам, но по земле бесполезна."),
    dict(id="charodey_tower", name="Башня магов", table="def", src="Башня магов", category="defense",
         size=(3, 3), color="#7b6bb0", targets="both", range=7, minRange=0,
         attackSpeed=1.3, damageType="splash", splashRadius=1.2, projectile="magic",
         desc="Магическая башня с площадным уроном по земле и воздуху. Медленная, зато накрывает целые группы."),
    dict(id="windmill", name="Воздуходув", table="def", src="Воздуходув", category="defense",
         size=(3, 3), color="#7fb2c9", targets="air", range=6, minRange=0,
         attackSpeed=0, damageType="push", splashRadius=0, projectile="wind",
         desc="Урона не наносит: потоком воздуха отталкивает воздушные войска и срывает вражеский тайминг."),
    dict(id="lightning_rod", name="Скрытая тесла", table="def", src="Скрытая тесла", category="defense",
         size=(2, 2), color="#5b6ee1", targets="both", range=7, minRange=0,
         attackSpeed=0.6, damageType="single", splashRadius=0, projectile="spark",
         desc="Не видна до подхода врага. Бьёт электричеством и по земле, и по воздуху, но радиус небольшой."),
    dict(id="bomb_thrower", name="Бомбовая башня", table="def", src="Бомбовая башня", category="defense",
         size=(3, 3), color="#8a6d3b", targets="ground", range=7, minRange=0,
         attackSpeed=1.1, damageType="splash", splashRadius=1.5, projectile="bomb",
         desc="Кидает бомбы по наземным войскам, а после разрушения взрывается сама, задевая всё вокруг."),
    dict(id="ballista", name="X-Bow", table="def", src="X-Bow", category="defense",
         size=(3, 3), color="#6d5a3f", targets="both", range=10, minRange=0,
         attackSpeed=0.25, damageType="single", splashRadius=0, projectile="bolt",
         desc="Автоматическая установка с большой дальностью и ровным уроном. Дорогая, но отлично держит танков."),
    dict(id="sun_lighthouse", name="Башня инферно", table="def", src="Башня инферно", category="defense",
         size=(2, 2), color="#d9622b", targets="both", range=9, minRange=0,
         attackSpeed=0.4, damageType="beam", splashRadius=0, projectile="beam",
         desc="Прожигает цель лучом: урон растёт, пока цель жива. Главное оружие против танков и героев."),
    dict(id="gold_vein", name="Золотая шахта", table="res", src="Золотая шахта", category="resource",
         size=(3, 3), color="#d4af37", resource="gold", targets="ground", range=0,
         attackSpeed=0, damageType="none", splashRadius=0, projectile="none",
         desc="Добывает золото сама и копит его, пока вы не соберёте. Лёгкая добыча для гоблинов."),
    dict(id="cloud_catcher", name="Коллектор эликсира", table="res", src="Коллектор эликсира", category="resource",
         size=(3, 3), color="#b45fd8", resource="elixir", targets="ground", range=0,
         attackSpeed=0, damageType="none", splashRadius=0, projectile="none",
         desc="Автоматически качает эликсир и хранит его до сбора."),
    dict(id="deep_drill", name="Тёмная буровая", table="res", src="Тёмная буровая", category="resource",
         size=(3, 3), color="#6b3fa0", resource="dark", targets="ground", range=0,
         attackSpeed=0, damageType="none", splashRadius=0, projectile="none",
         desc="Медленно добывает тёмный эликсир — редкий ресурс для тёмных войск и героев."),
    dict(id="gold_barn", name="Золотой склад", table="res", src="Золотой склад", category="storage",
         size=(3, 3), color="#c9a227", resource="gold", targets="ground", range=0,
         attackSpeed=0, damageType="none", splashRadius=0, projectile="none",
         desc="Хранит золото и защищает часть запаса от разграбления. Ставьте под прикрытие обороны."),
    dict(id="ether_storage", name="Склад эликсира", table="res", src="Склад эликсира", category="storage",
         size=(3, 3), color="#9b59b6", resource="elixir", targets="ground", range=0,
         attackSpeed=0, damageType="none", splashRadius=0, projectile="none",
         desc="Хранит эликсир. Обычно стоит в центре базы, подальше от края."),
    dict(id="mrak_storage", name="Тёмный склад", table="res", src="Тёмный склад", category="storage",
         size=(3, 3), color="#4b2e83", resource="dark", targets="ground", range=0,
         attackSpeed=0, damageType="none", splashRadius=0, projectile="none",
         desc="Единственное хранилище тёмного эликсира — цель номер один для любой атаки."),
    dict(id="airship", name="Лагерь армии", table="army", src="Лагерь армии", category="army",
         size=(4, 4), color="#7a8f3a", targets="ground", range=0,
         attackSpeed=0, damageType="none", splashRadius=0, projectile="none",
         desc="Определяет, сколько войск вообще помещается в армию: каждый лагерь даёт места под юнитов."),
    dict(id="training_yard", name="Казарма", table="army", src="Казарма", category="army",
         size=(3, 3), color="#a8563a", targets="ground", range=0,
         attackSpeed=0, damageType="none", splashRadius=0, projectile="none",
         desc="Обучает обычные войска за эликсир. Уровень казармы открывает новых бойцов и ускоряет обучение."),
    dict(id="lair", name="Тёмная казарма", table="army", src="Тёмная казарма", category="army",
         size=(3, 3), color="#5a3a7a", targets="ground", range=0,
         attackSpeed=0, damageType="none", splashRadius=0, projectile="none",
         desc="Обучает тёмные войска за тёмный эликсир — от бесов до лавовых гончих."),
    dict(id="spell_cauldron", name="Фабрика заклинаний", table="army", src="Фабрика заклинаний", category="army",
         size=(3, 3), color="#4f7fd0", targets="ground", range=0,
         attackSpeed=0, damageType="none", splashRadius=0, projectile="none",
         desc="Готовит заклинания за эликсир и хранит их. Уровень открывает новые заклинания и добавляет слоты."),
    dict(id="dark_cauldron", name="Тёмная фабрика заклинаний", table="army", src="Тёмная фабрика заклинаний", category="army",
         size=(3, 3), color="#6a4fa0", targets="ground", range=0,
         attackSpeed=0, damageType="none", splashRadius=0, projectile="none",
         desc="Готовит тёмные заклинания за тёмный эликсир, например яд."),
    dict(id="troop_workshop", name="Лаборатория", table="army", src="Лаборатория", category="army",
         size=(3, 3), color="#3f8f7a", targets="ground", range=0,
         attackSpeed=0, damageType="none", splashRadius=0, projectile="none",
         desc="Улучшает войска и заклинания: здесь растут их DPS, HP и сила эффектов."),
    dict(id="sky_fortress", name="Небесная крепость", table="army", src="Замок клана", category="army",
         size=(4, 4), color="#9aa3ad", targets="ground", range=0,
         attackSpeed=0, damageType="none", splashRadius=0, projectile="none",
         desc="Крепость клана: здесь штаб клана, казна войны и подкрепления соклановцев. Вместимость подкреплений — 20 мест."),
    dict(id="masters_house", name="Хижина бригады", table="none", src="", category="other",
         size=(2, 2), color="#c0873f", targets="ground", range=0,
         attackSpeed=0, damageType="none", splashRadius=0, projectile="none",
         desc="Даёт одну бригаду: чем больше хижин, тем больше улучшений идёт параллельно."),
    dict(id="heroes_hall", name="Зал героев", table="army", src="Зал героев", category="army",
         size=(3, 3), color="#c9b037", targets="ground", range=0,
         attackSpeed=0, damageType="none", splashRadius=0, projectile="none",
         desc="Зал героев: здесь герои восстанавливаются после гибели и получают новые уровни."),
]

# ---------------------------------------------------------------------------
# имена зданий из 02/03 -> id
# ---------------------------------------------------------------------------

NAME_TO_ID = {
    "Пушка": "yadrostrel",
    "Башня лучников": "arbalest_tower",
    "Мортира": "rock_thrower",
    "ПВО": "sky_shield",
    "Башня магов": "charodey_tower",
    "Воздуходув": "windmill",
    "Скрытая тесла": "lightning_rod",
    "Бомбовая башня": "bomb_thrower",
    "X-Bow": "ballista",
    "Башня инферно": "sun_lighthouse",
    "Золотая шахта": "gold_vein",
    "Коллектор эликсира": "cloud_catcher",
    "Золотой склад": "gold_barn",
    "Склад эликсира": "ether_storage",
    "Тёмная буровая": "deep_drill",
    "Тёмный склад": "mrak_storage",
    "Лагерь армии": "airship",
    "Казарма": "training_yard",
    "Тёмная казарма": "lair",
    "Фабрика заклинаний": "spell_cauldron",
    "Тёмная фабрика заклинаний": "dark_cauldron",
    "Лаборатория": "troop_workshop",
    "Замок клана": "sky_fortress",
    "Зал героев": "heroes_hall",
    "Стена": "wall",
}

# Лимиты хижин строителей не заданы в CSV (в оригинале они покупаются за кристаллы).
# Для игры: 2 -> 3 -> 4 -> 5 построек по мере роста базы.
BUILDER_HUT_LIMITS = {1: 2, 2: 2, 3: 3, 4: 3, 5: 3, 6: 3, 7: 4, 8: 4, 9: 5, 10: 5}


def limits_by_th() -> dict[str, dict[int, int]]:
    """02_kolichestvo_zdaniy.csv -> {id: {th: count}} для TH1-10."""
    out: dict[str, dict[int, int]] = {bid: {} for bid in BUILDING_ORDER}
    for row in LIMIT_ROWS:
        name = (row.get("Здание") or "").strip()
        bid = NAME_TO_ID.get(name)
        if not bid:
            continue
        for th in range(1, MAX_TH + 1):
            raw = (row.get(f"TH{th}") or "").strip().rstrip("*").strip()
            out[bid][th] = to_int(raw, 0) if raw not in ("", "-", "—") else 0
    out["masters_house"] = dict(BUILDER_HUT_LIMITS)
    out["citadel"] = {th: 1 for th in range(1, MAX_TH + 1)}
    # Зал героев открыт с TH1 и всегда в одном экземпляре.
    out["heroes_hall"] = {th: 1 for th in range(1, MAX_TH + 1)}
    # стена: столбец «Стена» задаёт количество сегментов
    for th in range(1, MAX_TH + 1):
        out["wall"][th] = to_int(TH_ROWS[th]["Стен, шт"], 0) or 0
    return out


def max_levels_by_th() -> dict[str, dict[int, int]]:
    out: dict[str, dict[int, int]] = {}
    for row in MAXLVL_ROWS:
        name = (row.get("Здание") or "").strip()
        bid = NAME_TO_ID.get(name)
        if not bid:
            continue
        values = {}
        for th in range(1, MAX_TH + 1):
            raw = (row.get(f"TH{th}") or "").strip().replace("+", " ").split()
            values[th] = to_int(raw[0], 0) if raw else 0
        out[bid] = values
    return out


LIMITS = limits_by_th()
MAX_LEVELS = max_levels_by_th()

# ---------------------------------------------------------------------------
# здания: оборона
# ---------------------------------------------------------------------------

def build_defense(spec) -> dict:
    levels = []
    for row in DEFENSE_BY_NAME[spec["src"]]:
        th = to_int(row["Требуется TH"])
        if th is None or th > MAX_TH:
            continue
        dps = to_float(row["DPS"])
        entry = {
            "lvl": to_int(row["Уровень"]),
            "th": th,
            "hp": round_hp(to_float(row["HP"])),
            "dps": scaled_dps(dps) if dps is not None and dps > 0 else 0,
        }
        if spec["damageType"] == "push":
            push = parse_extra(row["Доп. параметры"], "Push Strength")
            if push:
                entry["pushStrength"] = round(push, 1)
        entry["cost"] = nice(to_float(row["Стоимость"]))
        entry["currency"] = CURRENCY.get((row["Валюта"] or "").strip(), "gold")
        entry["time"] = table_time(to_float(row["Время (сек)"]))
        levels.append(entry)
    return levels


# ---------------------------------------------------------------------------
# здания: ресурсы и склады
# ---------------------------------------------------------------------------

def build_resource(spec) -> dict:
    levels = []
    is_storage = spec["category"] == "storage"
    for row in RESOURCE_BY_NAME[spec["src"]]:
        th = to_int(row["Требуется TH"])
        if th is None or th > MAX_TH:
            continue
        entry = {"lvl": to_int(row["Уровень"]), "th": th, "hp": round_hp(to_float(row["HP"]))}
        if is_storage:
            entry["capacity"] = to_int(row["Вместимость"], 0)
        else:
            entry["production"] = to_int(row["Добыча/час"], 0)
            entry["capacity"] = to_int(row["Вместимость"], 0)
        entry["cost"] = nice(to_float(row["Стоимость"]))
        entry["currency"] = CURRENCY.get((row["Валюта"] or "").strip(), "gold")
        entry["time"] = table_time(to_float(row["Время (сек)"]))
        levels.append(entry)
    return levels


# ---------------------------------------------------------------------------
# здания: армия
# ---------------------------------------------------------------------------

def build_army(spec) -> dict:
    levels = []
    if spec["id"] == "heroes_hall":
        # Зал героев строго одноуровневый (утверждённый стартовый: TH1,
        # 800 HP, 1000 эликсира, 60 с, 1 слот). Прокачка героев идёт в нём,
        # сам Зал не улучшается.
        return [{
            "lvl": 1, "th": HERO_ALTAR_UNLOCK, "hp": 800,
            "capacity": 1, "cost": 1000, "currency": "elixir", "time": 60,
        }]
    for row in ARMY_BY_NAME[spec["src"]]:
        th = to_int(row["Требуется TH"])
        if th is None or th > MAX_TH:
            continue
        lvl = to_int(row["Уровень"])
        # Тренировочный двор 3 ур. недоступен на Цитадели 1.
        if spec["id"] == "training_yard" and lvl == 3:
            th = max(th, 2)
        # Небесная крепость открывается с 4-й Цитадели.
        if spec["id"] == "sky_fortress" and lvl == 1:
            th = max(th, 4)
        entry = {"lvl": lvl, "th": th, "hp": round_hp(to_float(row["HP"]))}
        capacity = to_int(row["Вместимость"])
        if capacity is not None and capacity > 0:
            entry["capacity"] = capacity
        if spec["id"] == "troop_workshop":
            entry["capacity"] = lvl
            entry["labLevel"] = lvl
        if spec["id"] == "dark_cauldron":
            entry["capacity"] = lvl
        if spec["id"] == "sky_fortress":
            # Вместимость подкреплений — всегда 20 мест на всех уровнях.
            entry["capacity"] = 20
            spells = parse_extra(row["Доп. параметры"], "Spell Capacity")
            if spells:
                entry["spellCapacity"] = int(spells)
        if spec["id"] in ("training_yard", "lair"):
            # множитель времени обучения: 1.0 на 1 ур. и -2.5% за уровень
            entry["trainTime"] = round(max(0.6, 1.0 - 0.025 * (lvl - 1)), 2)
        entry["cost"] = nice(to_float(row["Стоимость"]))
        entry["currency"] = CURRENCY.get((row["Валюта"] or "").strip(), "elixir")
        entry["time"] = table_time(to_float(row["Время (сек)"]))
        levels.append(entry)
    return levels


# ---------------------------------------------------------------------------
# ратуша, стены, хижина строителя
# ---------------------------------------------------------------------------

def build_citadel() -> dict:
    levels = []
    for th in range(1, MAX_TH + 1):
        row = TH_ROWS[th]
        levels.append({
            "lvl": th,
            "th": th,
            "hp": round_hp(to_float(row["HP"])),
            "cost": nice(to_float(row["Цена (золото)"])),
            "currency": "gold",
            "time": 0,
        })
    # время постройки ратуши берём из 01 (формат "10с", "30м", "3ч", "1д", "6д 12ч")
    def th_time(text: str) -> int:
        text = (text or "").strip()
        if not text or text in ("—", "-"):
            return 0
        total = 0
        for part in text.split():
            unit = part[-1]
            value = to_float(part[:-1], 0) or 0
            total += value * {"с": 1, "м": 60, "ч": 3600, "д": 86400}.get(unit, 0)
        return table_time(total)

    for item, th in zip(levels, range(1, MAX_TH + 1)):
        item["time"] = th_time(TH_ROWS[th]["Время"])
    return levels


def build_wall() -> dict:
    levels = []
    raw = []
    for row in WALL_ROWS:
        th = to_int(row["Требуется TH"])
        if th is None or th > MAX_TH:
            continue
        raw.append({
            "th": th,
            "hp": round_hp(to_float(row["HP"])),
            "cost": nice(to_float(row["Цена (золото)"])),
        })
    # Первый уровень в таблице — фантомная «бесплатная» стена (100 HP, цена 0),
    # которой в игре не существует. Выбрасываем и перенумеровываем 1..N.
    for lvl, item in enumerate(raw[1:], start=1):
        levels.append({
            "lvl": lvl,
            "th": item["th"],
            "hp": item["hp"],
            "cost": item["cost"],
            "currency": "gold",
            "time": 0,
        })
    return levels


def build_masters_house(spec) -> dict:
    # Хижины покупаются за кристаллы и не улучшаются: один уровень.
    return [{"lvl": 1, "th": 1, "hp": 250, "cost": 0, "currency": "gems", "time": 0}]


# ---------------------------------------------------------------------------
# сборка зданий
# ---------------------------------------------------------------------------

def max_level_from_table(bid: str) -> int:
    table = MAX_LEVELS.get(bid)
    return table.get(MAX_TH, 0) if table else 0


def build_buildings() -> tuple[dict, list[str]]:
    warnings: list[str] = []
    buildings: dict[str, dict] = {}

    th_levels = build_citadel()
    wall_levels = build_wall()

    buildings["citadel"] = {
        "id": "citadel",
        "name": "Ратуша",
        "category": "other",
        "size": [4, 4],
        "unlockTH": 1,
        "maxLevel": len(th_levels),
        "targets": "ground",
        "range": 0,
        "minRange": 0,
        "attackSpeed": 0,
        "damageType": "none",
        "splashRadius": 0,
        "projectile": "none",
        "color": "#b08d57",
        "desc": "Сердце базы. Уровень ратуши открывает новые здания, войска и повышает все лимиты.",
        "levels": th_levels,
    }
    buildings["wall"] = {
        "id": "wall",
        "name": "Стена",
        "category": "wall",
        "size": [1, 1],
        "unlockTH": 2,
        "maxLevel": len(wall_levels),
        "targets": "ground",
        "range": 0,
        "minRange": 0,
        "attackSpeed": 0,
        "damageType": "none",
        "splashRadius": 0,
        "projectile": "none",
        "color": "#9c8b6e",
        "desc": "Стена не атакует, но направляет движение наземных войск и заставляет их ломать проход.",
        "levels": wall_levels,
    }

    for spec in BUILDING_SPECS:
        if spec["table"] == "def":
            levels = build_defense(spec)
        elif spec["table"] == "res":
            levels = build_resource(spec)
        elif spec["table"] == "army":
            levels = build_army(spec)
        else:
            levels = build_masters_house(spec)

        if not levels:
            warnings.append(f"{spec['id']}: нет уровней для TH1-{MAX_TH}, здание пропущено")
            continue

        unlock_th = min(l["th"] for l in levels)
        expected = max_level_from_table(spec["id"])
        if expected and expected != len(levels):
            warnings.append(
                f"{spec['id']}: уровней в 05/06/07 = {len(levels)}, а в 03 на TH{MAX_TH} = {expected}"
            )
        # ограничиваем сверху значением из 03 (источник истины по max level)
        if expected and expected < len(levels):
            levels = [l for l in levels if l["lvl"] <= expected]

        entity = {
            "id": spec["id"],
            "name": spec["name"],
            "category": spec["category"],
            "size": list(spec["size"]),
            "unlockTH": unlock_th,
            "maxLevel": len(levels),
            "targets": spec.get("targets", "ground"),
            "range": spec.get("range", 0),
            "minRange": spec.get("minRange", 0),
            "attackSpeed": spec.get("attackSpeed", 0),
            "damageType": spec.get("damageType", "none"),
            "splashRadius": spec.get("splashRadius", 0),
            "projectile": spec.get("projectile", "none"),
            "color": spec["color"],
            "desc": spec["desc"],
        }
        if spec.get("resource"):
            entity["resource"] = spec["resource"]
        if spec["table"] == "army" and spec["id"] == "troop_workshop":
            entity["labLevel"] = True
        entity["levels"] = levels
        buildings[spec["id"]] = entity

    ordered = {bid: buildings[bid] for bid in BUILDING_ORDER if bid in buildings}
    return ordered, warnings


# ---------------------------------------------------------------------------
# войска
# ---------------------------------------------------------------------------

# Множители цены тренировки по уровню войска: прогрессия классики.
# Уровни выше таблицы продолжаются шагом +2.0 (защита от расширения таблиц).
COST_MULT = [1.0, 1.6, 2.4, 4.0, 6.0, 8.0, 10.0, 12.0, 14.0, 16.0, 18.0, 20.0, 22.0, 24.0]


def mult_for_level(lvl: int) -> float:
    """Множитель цены для уровня войска (1 -> COST_MULT[0])."""
    if lvl <= 1:
        return COST_MULT[0]
    if lvl <= len(COST_MULT):
        return COST_MULT[lvl - 1]
    return COST_MULT[-1] + 2.0 * (lvl - len(COST_MULT))


UNIT_ORDER = [
    "knight", "arbalest", "velikan", "skripun", "gromoboy", "dirizhablik", "charoplet",
    "tselitel", "sky_serpent", "lancer", "young_serpent", "zemlekop", "bes", "kavaleriya",
    "vihrevaya", "stone_guard", "zaklinatelnitsa", "flame_hound", "valunshchik", "frost_guard",
]

UNIT_SPECS = [
    dict(id="knight", name="Рыцарь", src="Варвар", role="melee", cost=25, projectile="none",
         color="#e0b060", training_yard=1,
         desc="Дешёвый боец ближнего боя. Быстрый и хорошо работает большой группой."),
    dict(id="arbalest", name="Лучница", src="Лучница", role="ranged", cost=50, projectile="arrow",
         color="#d98fb0", training_yard=2,
         desc="Стреляет по земле и воздуху с безопасной дистанции, но очень хрупкая."),
    dict(id="velikan", name="Гигант", src="Гигант", role="tank", cost=250, projectile="none",
         color="#c98b4b", training_yard=3,
         desc="Медленный танк, который идёт к обороне и принимает весь урон на себя."),
    dict(id="skripun", name="Гоблин", src="Гоблин", role="melee", cost=50, projectile="none",
         color="#7fae4d", training_yard=4,
         desc="Быстро бегает, бьёт слабо, зато обожает ресурсы и склады."),
    dict(id="gromoboy", name="Стенобой", src="Стенобой", role="melee", cost=100, projectile="none",
         color="#b9b3a5", training_yard=5,
         desc="Взрывается о стену и пробивает проход для остальной армии."),
    dict(id="dirizhablik", name="Шар", src="Шар", role="air", cost=250, projectile="bomb",
         color="#c96a4a", training_yard=6,
         desc="Летит к обороне и сбрасывает бомбы: медленный, зато бьёт по площади и больно."),
    dict(id="charoplet", name="Маг", src="Маг", role="ranged", cost=400, projectile="magic",
         color="#5f7fe0", training_yard=7,
         desc="Дальний маг с площадным уроном и по земле, и по воздуху."),
    dict(id="tselitel", name="Лекарь", src="Лекарь", role="support", cost=500, projectile="heal",
         color="#e8e2b0", training_yard=8,
         desc="Не атакует: висит позади и лечит наземные войска вокруг себя."),
    dict(id="sky_serpent", name="Дракон", src="Дракон", role="air", cost=2500, projectile="fire",
         color="#7a4fd0", training_yard=9,
         desc="Летающий танк с площадным уроном. Дорогой, но очень мощный."),
    dict(id="lancer", name="Латник", src="ПЕККА", role="melee", cost=3000, projectile="none",
         color="#8fa7c9", training_yard=10,
         desc="Тяжёлый латник: огромный урон и много HP, но идёт медленно."),
    dict(id="young_serpent", name="Дракончик", src="Малый дракон", role="air", cost=2000, projectile="fire",
         color="#6fc7b0", training_yard=11,
         desc="Летающий стрелок: без других драконов получает бонус к урону."),
    dict(id="zemlekop", name="Шахтёр", src="Шахтёр", role="melee", cost=1500, projectile="none",
         color="#a07850", training_yard=12,
         desc="Копает под землёй и выходит прямо под обороной, игнорируя стены."),
    dict(id="bes", name="Бес", src="Миньон", role="air", cost=20, projectile="dark_bolt",
         color="#6b4fa8", training_yard=1, dark=True,
         desc="Дешёвый воздушный стрелок. Хорош роем, но быстро падает от ПВО."),
    dict(id="kavaleriya", name="Кавалерия", src="Хог", role="melee", cost=60, projectile="none",
         color="#b06a3a", training_yard=2, dark=True, jump_walls=True,
         desc="Быстрый всадник: перепрыгивает частокол и стены, не ломая их, и сразу атакует постройки внутри."),
    dict(id="vihrevaya", name="Валькирия", src="Валькирия", role="melee", cost=90, projectile="none",
         color="#d07a3a", training_yard=3, dark=True,
         desc="Ближний бой с площадным уроном: крутит топор и задевает всех вокруг."),
    dict(id="stone_guard", name="Голем", src="Голем", role="tank", cost=250, projectile="none",
         color="#8a7f6a", training_yard=4, dark=True,
         desc="Очень живучий танк; после смерти распадается на маленьких големят."),
    dict(id="zaklinatelnitsa", name="Ведьма", src="Ведьма", role="ranged", cost=150, projectile="dark_bolt",
         color="#4fa06a", training_yard=5, dark=True,
         desc="Призывает скелетов, которые отвлекают оборону и добивают раненых."),
    dict(id="flame_hound", name="Лавовый гончий", src="Лавовый гончий", role="air", cost=300, projectile="none",
         color="#d04a2a", training_yard=6, dark=True,
         desc="Летающий танк, который после гибели распадается на лавовых щенков."),
    dict(id="valunshchik", name="Камнемёт", src="Боулер", role="ranged", cost=200, projectile="boulder",
         color="#6a8fb0", training_yard=7, dark=True,
         desc="Катает камни: урон по площади и по цели за первой."),
    # В источнике Ice Golem — TH11 и Логово 8. SkyNew сознательно оставляет
    # его бонусным танком TH10; training_yardNeedFor ограничивает требование
    # максимумом Логова (7), поэтому боец доступен на TH10.
    dict(id="frost_guard", name="Ледяной голем", src="Ледяной голем", role="tank", cost=350, projectile="none",
         color="#7fd0e0", training_yard=8, dark=True, unlock_override=10, max_level_override=1,
         desc="Морозный танк: при гибели замораживает оборону вокруг себя."),
]

# Утверждённое обновление героев (CSV 10_geroi.csv отсутствует в репозитории,
# поэтому все 5 героев заданы синтетическими уровнями по формулам).
# Стоимость перехода на уровень N = 80% макс. эликсира Цитадели N,
# время = 15 мин × 2^(N−2); DPS/HP линейно от базы; откат способности
# 1800 с × (1 + cooldown_step × (L−1)).
HERO_ELIXIR_CAPS = {
    1: 2500, 2: 8500, 3: 100000, 4: 500000, 5: 1000000,
    6: 2000000, 7: 4000000, 8: 6000000, 9: 8000000, 10: 8500000,
}

HERO_SPECS = [
    dict(id="strazh", name="Страж Цитадели", unlock=1, targets="ground", range=1.0,
         attackSpeed=1.3, speed=15, color="#e0a030", projectile="none",
         dps1=45, dps_step=0.10, hp1=650, hp_step=0.12, cooldown_step=0.10,
         passive=dict(id="stone_skin", name="Каменная плоть", defenseReduction=0.2,
                      desc="Получает на 20% меньше урона от башен и пушек (не от ловушек и заклинаний)."),
         ability=dict(id="bastion", name="Несокрушимый бастион", duration=8, radius=6,
                      shieldPct=0.35, allyDamageBonus=0.2, color="#e0a030",
                      desc="8 сек: щит 35% макс. HP герою; наземные башни и пушки в радиусе 6 переключаются на героя; союзные войска в радиусе 6 получают +20% урона."),
         desc="Страж Цитадели — ближний танк, который держит удар и защищает союзников."),
    dict(id="ohotnica", name="Эфирная охотница", unlock=3, targets="ground", range=6.0,
         attackSpeed=0.85, speed=23, color="#7fd6c2", projectile="arrow",
         dps1=75, dps_step=0.09, hp1=260, hp_step=0.07, cooldown_step=0.12,
         passive=dict(id="deadeye", name="Точный выстрел", every=4, critMult=2.2,
                      desc="Каждый 4-й выстрел — гарантированный крит ×2.2."),
         ability=dict(id="falcon_volley", name="Соколиный залп", radius=7, maxTargets=5,
                      factor=2, duration=0.6, color="#7fd6c2",
                      desc="До 5 самых крепких целей обороны в радиусе 7 получают по 200% DPS; если целей меньше 5 — остальные стрелы добивают главную цель."),
         desc="Эфирная охотница — дальний стрелок с точными критическими выстрелами."),
    dict(id="iskrozhrets", name="Искрожрец", unlock=5, targets="ground", range=3.5,
         attackSpeed=1.1, speed=17, color="#ff7a3c", projectile="fire",
         dps1=52, dps_step=0.10, hp1=420, hp_step=0.09, cooldown_step=0.15,
         passive=dict(id="heat", name="Жар", burnDuration=3, burnFactor=0.35,
                      desc="Атака поджигает цель на 3 сек на 35% DPS/сек; эффект обновляется и не складывается."),
         ability=dict(id="flame_breath", name="Пламенное дыхание", duration=4, radius=4.5,
                      factor=2.6, centerRange=5, color="#ff7a3c",
                      desc="4 сек обжигает зону радиусом 4.5 у скопления обороны: 260% DPS/сек всем зданиям в зоне и поджигает их."),
         desc="Искрожрец — огненный маг, поджигающий цель и выжигающий скопления обороны."),
    dict(id="klinok", name="Клинок Зари", unlock=7, targets="ground", range=1.0,
         attackSpeed=0.75, speed=25, color="#ffcf57", projectile="none",
         dps1=70, dps_step=0.11, hp1=520, hp_step=0.08, cooldown_step=0.12,
         passive=dict(id="battle_lust", name="Жажда боя", hpStep=0.25, perStep=0.06, maxStacks=3,
                      desc="+6% скорости атаки за каждые потерянные 25% HP (макс +18% при HP ≤25%)."),
         ability=dict(id="sun_slash", name="Солнечный разрез", duration=3, radius=3.5,
                      factor=2.4, healPct=0.25, healCapPct=0.3, color="#ffcf57",
                      desc="3 сек рубит оборону в радиусе 3.5 вокруг себя: 240% DPS/сек; лечится на 25% нанесённого урона (не более 30% макс. HP за активацию)."),
         desc="Клинок Зари — ближний ассасин, который ускоряется в бою и лечится от нанесённого урона."),
    dict(id="grozoderzhets", name="Грозодержец", unlock=9, targets="both", flying=True,
         range=5.5, attackSpeed=0.95, speed=21, color="#9a7cff", projectile="lightning",
         dps1=85, dps_step=0.10, hp1=480, hp_step=0.09, cooldown_step=0.15,
         passive=dict(id="chain_lightning", name="Цепная молния", jumpRadius=3, jumps=[0.45, 0.25],
                      desc="Основная цель получает 100% DPS, молния перескакивает на 2 ближайшие обороны в радиусе 3 на 45% и 25% DPS."),
         ability=dict(id="storm", name="Гроза", duration=6, radius=7,
                      strikes=8, interval=0.75, mainFactor=0.9, splashFactor=0.45,
                      splashRadius=2, color="#9a7cff",
                      desc="6 сек, 8 разрядов с интервалом 0.75 с по скоплению обороны в радиусе 7: основной цели 90% DPS, соседям в радиусе 2 — 45% DPS."),
         desc="Грозодержец — летающий маг, который бьёт цепной молнией и обрушивает грозу на оборону."),
]


def synthetic_hero_levels(spec: dict) -> list[dict]:
    levels = []
    for lvl in range(1, 11):
        cost = 0 if lvl <= 1 else round(HERO_ELIXIR_CAPS[lvl] * 0.8)
        half = cost // 2
        time = 0 if lvl <= 1 else 900 * (2 ** (lvl - 2))
        levels.append({
            "lvl": lvl,
            "th": max(spec["unlock"], lvl),
            "dps": round(spec["dps1"] * (1 + spec["dps_step"] * (lvl - 1))),
            "hp": round(spec["hp1"] * (1 + spec["hp_step"] * (lvl - 1))),
            "cost": cost,
            "costGold": half,
            "costElixir": cost - half,
            "currency": "gold+elixir",
            "time": time,
            "trainTime": 0,
            "labLevel": 0,
        })
    return levels


def build_unit_levels(spec) -> list[dict]:
    levels = []
    for row in TROOP_BY_NAME[spec["src"]]:
        th = to_int(row["Мин. TH"])
        if th is None or (th > MAX_TH and not spec.get("unlock_override")):
            continue
        lvl = to_int(row["Уровень"])
        if spec.get("max_level_override") and lvl > spec["max_level_override"]:
            continue
        unlock = spec.get("unlock_override") or th
        level_th = unlock if spec.get("unlock_override") else max(th, unlock)
        entry = {"lvl": lvl, "th": level_th}
        dps = to_float(row["DPS/эффект"])
        if spec["id"] == "tselitel":
            entry["healPerSec"] = scaled_dps(dps)
        else:
            entry["dps"] = scaled_dps(dps)
        entry["hp"] = round_hp(to_float(row["HP"]))
        entry["cost"] = nice(spec["cost"] * mult_for_level(lvl))
        entry["currency"] = CURRENCY.get((row["Валюта"] or "").strip(), "dark" if spec.get("dark") else "elixir")
        entry["trainTime"] = 3 + to_int(row["Место"], 1) * 2
        entry["labLevel"] = to_int(row["Лаб. ур."], 0) or 0
        entry["researchTime"] = research_time_from_extra(row.get("Доп. параметры"))
        levels.append(entry)
    return levels


def build_units() -> dict:
    units = {}
    for spec in UNIT_SPECS:
        rows = TROOP_BY_NAME[spec["src"]]
        first = rows[0]
        levels = build_unit_levels(spec)
        # Тренировочный двор 3 ур. открывается со 2-й Цитадели,
        # поэтому Великан (двор 3) тоже доступен только со 2-й.
        if spec["id"] == "velikan":
            for l in levels:
                l["th"] = max(l["th"], 2)
        unlock_th = min(l["th"] for l in levels)
        units[spec["id"]] = {
            "id": spec["id"],
            "name": spec["name"],
            "kind": "troop",
            "role": spec["role"],
            "housing": to_int(first["Место"], 1),
            "unlockTH": unlock_th,
            "unlockBarracks": spec["training_yard"],
            "targets": parse_targets(first["Цели"]),
            "speed": to_int(first["Скорость"], 16),
            "attackSpeed": parse_attack_speed(first["Ск. атаки"]),
            "range": parse_range(first["Дальность"]),
            "projectile": spec["projectile"],
            "color": spec["color"],
            "desc": spec["desc"],
            "levels": levels,
        }
        if spec.get("jump_walls"):
            units[spec["id"]]["jumpWalls"] = True
        if spec["id"] == "tselitel":
            units[spec["id"]]["attackSpeed"] = 1
            units[spec["id"]]["targets"] = "ground"

    for spec in HERO_SPECS:
        levels = synthetic_hero_levels(spec)
        units[spec["id"]] = {
            "id": spec["id"],
            "name": spec["name"],
            "kind": "hero",
            "role": "hero",
            "housing": 0,
            "unlockTH": spec["unlock"],
            "unlockBarracks": 0,
            "targets": spec.get("targets", "ground"),
            "speed": spec["speed"],
            "attackSpeed": spec["attackSpeed"],
            "range": spec["range"],
            "projectile": spec["projectile"],
            "color": spec["color"],
            "cooldownStep": spec.get("cooldown_step", 0.10),
            "passive": spec.get("passive"),
            "ability": spec.get("ability"),
            "desc": spec["desc"],
            "levels": levels,
        }
        if spec.get("flying"):
            units[spec["id"]]["flying"] = True
    return units


# ---------------------------------------------------------------------------
# заклинания
# ---------------------------------------------------------------------------

SPELL_SPECS = [
    dict(id="lightning", name="Молния", csv="Молния", unlockTH=5, housing=1, radius=2,
         effect="damage", projectile="lightning", color="#f2d24b",
         values=[150, 180, 210, 240, 270, 320, 400], ths=[5, 5, 5, 5, 8, 9, 10],
         costs=[800, 1000, 1200, 1500, 2000, 2500, 3000],
         times=[20, 25, 30, 35, 45, 60, 75], duration=lambda lvl: 0,
         desc="Бьёт молнией по небольшой площади. Хорошо добивает раненую оборону."),
    dict(id="heal", name="Лечение", csv="Лечение", unlockTH=5, housing=2, radius=5,
         effect="heal", projectile="heal", color="#6fe0a0",
         values=[615, 820, 1025, 1230, 1435, 1640, 1845], ths=[5, 6, 6, 7, 8, 9, 10],
         costs=[1500, 1750, 2000, 2250, 2500, 2750, 3000],
         times=[30, 35, 40, 45, 50, 55, 60], duration=lambda lvl: 12,
         desc="Накрывает зону и постепенно лечит войска внутри. Держит армию живой под обстрелом."),
    dict(id="rage", name="Ярость", csv="Ярость", unlockTH=6, housing=2, radius=5,
         effect="factor", projectile="rage", color="#e05a2a",
         values=[1.3, 1.4, 1.5, 1.6, 1.7], ths=[6, 7, 7, 7, 8],
         costs=[2000, 2500, 3000, 3500, 4000],
         times=[40, 45, 50, 55, 60], duration=lambda lvl: 18,
         desc="Ускоряет и усиливает войска в зоне: больше урона, больше скорости."),
    dict(id="jump", name="Прыжок", csv="Прыжок", unlockTH=9, housing=2, radius=4,
         effect="none", projectile="jump", color="#c07ad0",
         values=[1, 1, 1], ths=[9, 9, 10],
         costs=[2500, 3000, 3500],
         times=[45, 60, 75], duration=lambda lvl: [20, 40, 60][lvl - 1],
         desc="Открывает проход в стенах: войска проходят сквозь них, пока действует заклинание."),
    dict(id="freeze", name="Заморозка", csv="Заморозка", unlockTH=9, housing=1, radius=4,
         effect="none", projectile="freeze", color="#7fd0f0",
         values=[2.5, 3.0, 3.5, 4.0, 4.5], ths=[9, 9, 10, 10, 10],
         costs=[2000, 2200, 2500, 2700, 3000],
         times=[45, 55, 65, 75, 90], duration=lambda lvl: [2.5, 3.0, 3.5, 4.0, 4.5][lvl - 1],
         desc="Замораживает оборону в зоне: она не стреляет, пока действует лёд."),
    dict(id="poison", name="Яд", csv="Яд", unlockTH=8, housing=1, radius=4,
         effect="dps", projectile="poison", color="#7fbf3f",
         values=[90, 115, 145, 180], ths=[8, 9, 9, 10],
         costs=[300, 400, 500, 700],
         times=[60, 70, 80, 90], duration=lambda lvl: 8,
         desc="Травит оборону и защитников в зоне, замедляет их стрельбу. Лучшее средство против плотной защиты."),
    dict(id="curse", name="Проклятие", csv="Проклятие", unlockTH=8, housing=1, radius=4,
         radiuses=[4, 4.5, 4.5, 5],
         effect="curse", projectile="curse", color="#9b6cff",
         values=[0, 0, 0, 0], ths=[8, 8, 9, 10],
         costs=[350, 450, 600, 900],
         times=[60, 70, 80, 90], duration=lambda lvl: [8, 9, 10, 12][lvl - 1],
         attackSlow=0.7, damageFactor=0.8,
         desc="Накрывает оборону фиолетовым проклятием: она стреляет на 30% медленнее и наносит на 20% меньше урона."),
    dict(id="quake", name="Обвал", csv="Землетрясение", unlockTH=8, housing=1, radius=4,
         effect="quake", projectile="quake", color="#c98a4b",
         values=[420, 560, 700, 840], ths=[8, 8, 9, 10],
         costs=[800, 1000, 1200, 1500],
         times=[30, 40, 50, 60], duration=lambda lvl: 0,
         wallFactor=3,
         desc="Обвал бьёт по площади и втрое сильнее разрушает стены. Помогает вскрыть плотное кольцо обороны."),
    dict(id="tailwind", name="Попутный ветер", csv="Ускорение", unlockTH=8, housing=1, radius=4,
         effect="haste", projectile="tailwind", color="#ffb347",
         values=[1.5, 1.7, 1.9, 2.1], ths=[8, 8, 9, 10],
         costs=[600, 750, 900, 1100],
         times=[25, 30, 35, 40], duration=lambda lvl: [8, 10, 12, 14][lvl - 1],
         desc="Попутный ветер разгоняет войска в зоне: они быстрее бегут и чаще атакуют."),
    dict(id="bones", name="Костяной отряд", csv="Скелеты", unlockTH=8, housing=1, radius=3,
         effect="summon", projectile="bones", color="#e8e2d0", unit="skeleton", currency="dark",
         values=[8, 11, 14], ths=[8, 9, 10],
         costs=[350, 450, 600],
         times=[60, 70, 80], duration=lambda lvl: [20, 24, 28][lvl - 1],
         desc="Поднимает из земли отряд скелетов. Они отвлекают оборону и выигрывают время для основных войск."),
    dict(id="double", name="Двойники", csv="Клон", unlockTH=9, housing=2, radius=4,
         effect="clone", projectile="double", color="#7fd0f0", currency="dark",
         values=[10, 15, 20], ths=[9, 9, 10],
         costs=[500, 700, 900],
         times=[70, 80, 90], duration=lambda lvl: [20, 25, 30][lvl - 1],
         desc="Создаёт призрачные копии войск в зоне. Копии живут недолго, зато принимают удар на себя."),
    dict(id="bats", name="Ночные крылья", csv="Летучие мыши", unlockTH=10, housing=1, radius=4,
         effect="summon", projectile="bats", color="#8a6bd1", unit="bat", currency="dark",
         values=[8, 11, 14], ths=[10, 10, 10],
         costs=[400, 550, 700],
         times=[60, 70, 80], duration=lambda lvl: [20, 24, 28][lvl - 1],
         desc="Призывает стаю ночных крыльев. Стая кружит над обороной и выклёвывает одиночные цели."),
]


def build_spells(buildings=None, warnings=None) -> dict:
    spells = {}
    warnings = warnings if warnings is not None else []
    lab_levels = ((buildings or {}).get("troop_workshop") or {}).get("levels", [])

    def lab_cap(th: int) -> int:
        best = 0
        for lv in lab_levels:
            if (lv.get("th") or 1) <= th:
                best = max(best, lv.get("lvl") or 0)
        return best

    for spec in SPELL_SPECS:
        levels = []
        rows = SPELL_BY_NAME.get(spec.get("csv", ""), [])
        for idx, (value, th, cost, time) in enumerate(
                zip(spec["values"], spec["ths"], spec["costs"], spec["times"]), start=1):
            entry = {
                "lvl": idx,
                "th": th,
                "cost": cost,
                "currency": spec.get("currency") or ("dark" if spec["id"] in ("poison", "curse") else "elixir"),
                "time": time,
                "radius": (spec["radiuses"][idx - 1] if "radiuses" in spec else spec["radius"]),
                "duration": spec["duration"](idx),
            }
            if spec["effect"] == "damage":
                entry["damage"] = int(round(value / 5.0) * 5)
            elif spec["effect"] == "heal":
                entry["heal"] = int(round(value / 5.0) * 5)
            elif spec["effect"] == "factor":
                entry["factor"] = value
            elif spec["effect"] == "dps":
                entry["dps"] = scaled_dps(value)
            elif spec["effect"] == "quake":
                entry["damage"] = int(round(value / 10.0) * 10)
            elif spec["effect"] == "haste":
                entry["speedFactor"] = value
            elif spec["effect"] == "summon" or spec["effect"] == "clone":
                entry["count"] = int(round(value))
            elif spec["effect"] == "curse":
                entry["attackSlow"] = spec["attackSlow"]
                entry["damageFactor"] = spec["damageFactor"]

            # Исследование заклинаний: реальные значения из CSV.
            # 1-й уровень открывается вместе с заклинанием и не исследуется.
            if idx > 1:
                row = None
                for candidate in rows:
                    if to_int(candidate.get("Уровень")) == idx:
                        row = candidate
                        break
                extra = row.get("Доп. параметры") if row else ""
                rcost = research_cost_from_extra(extra)
                rtime = research_time_from_extra(extra)
                rlab = research_lab_from_extra(extra)
                missing = not row or not rcost or not rtime or not rlab
                if not rcost:
                    rcost = nice(max(1000, cost * 20))
                if not rtime:
                    rtime = max(1800, time * 180)
                if not rlab:
                    rlab = min(8, max(1, idx))
                # Не требуем лабораторию выше доступной на этой Цитадели:
                # иначе уровень «открыт на TH8», но недостижим.
                cap = lab_cap(th)
                if cap > 0 and rlab > cap:
                    rlab = cap
                entry["researchCost"] = rcost
                entry["researchTime"] = rtime
                entry["researchLab"] = rlab
                if missing:
                    warnings.append(
                        f'заклинание {spec["name"]} ур.{idx}: неполные данные CSV, '
                        f'research-поля оценены ({rcost}/{rtime}с/лаб.{rlab})')

            levels.append(entry)
        spells[spec["id"]] = {
            "id": spec["id"],
            "name": spec["name"],
            "kind": "spell",
            "unlockTH": spec["unlockTH"],
            "housing": spec["housing"],
            "radius": spec["radius"],
            "color": spec["color"],
            "projectile": spec["projectile"],
            "effect": spec["effect"],
            "desc": spec["desc"],
            "levels": levels,
        }
        if spec.get("unit"):
            spells[spec["id"]]["unit"] = spec["unit"]
        if spec.get("wallFactor"):
            spells[spec["id"]]["wallFactor"] = spec["wallFactor"]
    return spells


# ---------------------------------------------------------------------------
# ратуша по уровням
# ---------------------------------------------------------------------------

def build_citadel_table(buildings, units, spells) -> dict:
    def unlock_map(items):
        result = {}
        for key, item in items.items():
            result.setdefault(item["unlockTH"], []).append(key)
        return result

    b_unlocks = unlock_map(buildings)
    u_unlocks = unlock_map(units)
    s_unlocks = unlock_map(spells)

    levels = []
    for th in range(1, MAX_TH + 1):
        row = TH_ROWS[th]
        max_levels = MAX_LEVELS.get("troop_workshop", {})
        limits = {
            bid: (LIMITS.get(bid, {}).get(th, 0) if buildings[bid]["unlockTH"] <= th else 0)
            for bid in BUILDING_ORDER
        }
        unlocks = (
            [bid for bid in BUILDING_ORDER if bid in b_unlocks.get(th, [])]
            + [uid for uid in UNIT_ORDER if uid in u_unlocks.get(th, [])]
            + [hero["id"] for hero in HERO_SPECS if hero["id"] in u_unlocks.get(th, [])]
            + [sid for sid in (s["id"] for s in SPELL_SPECS) if sid in s_unlocks.get(th, [])]
        )
        levels.append({
            "lvl": th,
            "hp": round_hp(to_float(row["HP"])),
            "cost": nice(to_float(row["Цена (золото)"])),
            "time": buildings["citadel"]["levels"][th - 1]["time"],
            "currency": "gold",
            "maxBuildings": to_int(row["Макс. построек"], 0),
            "maxTraps": to_int(row["Макс. ловушек"], 0) or 0,
            "maxWalls": limits["wall"],
            "wallHp": to_int(row["HP стены"], 0) or 0,
            "wallCost": nice(to_float(row["Цена 1 стены"])),
            "storageCap": {
                "gold": to_int(row["Золото/эликсир всего"], 0),
                "elixir": to_int(row["Золото/эликсир всего"], 0),
                "dark": to_int(row["Тёмный эликсир всего"], 0) or 0,
            },
            "armyCap": to_int(row["Вместимость армии"], 0),
            "labLevel": max_levels.get(th, 0) if th >= 3 else 0,
            "limits": limits,
            "unlocks": unlocks,
        })
    return {"maxTH": MAX_TH, "levels": levels}


# ---------------------------------------------------------------------------
# запись файлов
# ---------------------------------------------------------------------------

HEADER = "/* AUTO-GENERATED by tools/build_game_data.py — не редактировать вручную. */\n"

_NUM_ARRAY = re.compile(r"\[\s*\n((?:\s*-?\d+(?:\.\d+)?,?\s*\n)+)\s*\]")


def _compact_arrays(text: str) -> str:
    def repl(match):
        items = [chunk.strip().rstrip(",") for chunk in match.group(1).strip().splitlines()]
        return "[" + ", ".join(items) + "]"
    return _NUM_ARRAY.sub(repl, text)


def write_js(filename: str, varname: str, payload) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    body = _compact_arrays(json.dumps(payload, ensure_ascii=False, indent=2))
    text = (
        HEADER
        + "(function () {\n"
        + "  window.Sky = window.Sky || {};\n"
        + "  Sky.Data = Sky.Data || {};\n"
        + f"  Sky.Data.{varname} = {body};\n"
        + "})();\n"
    )
    (OUT_DIR / filename).write_text(text, encoding="utf-8", newline="\n")


# ---------------------------------------------------------------------------
# BALANCE.md
# ---------------------------------------------------------------------------

def fmt_num(value) -> str:
    if value is None:
        return "—"
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    if isinstance(value, int) and abs(value) >= 10000:
        return f"{value:,}".replace(",", " ")
    return str(value)


def fmt_time(seconds: int) -> str:
    if not seconds:
        return "0"
    seconds = int(seconds)
    if seconds < 60:
        return f"{seconds} с"
    minutes = seconds // 60
    if minutes < 60:
        return f"{minutes} мин"
    hours, rest = divmod(minutes, 60)
    return f"{hours} ч" + (f" {rest} мин" if rest else "")


def build_balance_md(buildings, units, spells, citadel, warnings) -> str:
    lines: list[str] = []
    add = lines.append

    add("# SkyNew — баланс TH1–TH10")
    add("")
    add("Файл сгенерирован `tools/build_game_data.py` из `data-tables/csv/`. "
        "Не редактируйте вручную — правьте CSV или скрипт и перезапускайте.")
    add("")
    add("## Правила пересчёта")
    add("")
    add("- HP: кратно 5 для значений ≥ 100; мелкие юниты (< 100 HP) оставлены как есть, чтобы не терять гранулярность.")
    add("- Стоимость: округление до «красивого» числа (250, 500, 1000, 2500, 5000, 10 000, 25 000…).")
    add("- DPS: базовый DPS × 1.1, округление до целого.")
    add("- Время: реальные секунды из колонки «Время (сек)» таблицы, без сжатия и потолка. "
        "Цитадель TH10 строится 3 дня, поэтому в UI таймеры показываются в днях и часах.")
    add("- Всё, что открывается на TH11+, в игру не попало (см. `Sky.Data.meta.comingSoon`).")
    add("")

    add("## Ратуша по уровням")
    add("")
    add("| TH | HP | Цена | Время | Построек | Ловушек | Стен | HP стены | Цена стены | Склад зол./эликс. | Склад т.эликс. | Армия | Лаб. |")
    add("|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|")
    for lvl in citadel["levels"]:
        add("| {lvl} | {hp} | {cost} | {time} | {mb} | {mt} | {mw} | {wh} | {wc} | {sc} | {sd} | {ac} | {lab} |".format(
            lvl=lvl["lvl"], hp=fmt_num(lvl["hp"]),
            cost=fmt_num(lvl["cost"]) if lvl["cost"] else "—",
            time=fmt_time(lvl["time"]) if lvl["time"] else "—",
            mb=lvl["maxBuildings"], mt=lvl["maxTraps"], mw=lvl["maxWalls"],
            wh=fmt_num(lvl["wallHp"]) if lvl["wallHp"] else "—",
            wc=fmt_num(lvl["wallCost"]) if lvl["wallCost"] else "—",
            sc=fmt_num(lvl["storageCap"]["gold"]), sd=fmt_num(lvl["storageCap"]["dark"]) if lvl["storageCap"]["dark"] else "—",
            ac=lvl["armyCap"], lab=lvl["labLevel"] or "—"))
    add("")

    add("## Что открывается на каждом TH")
    add("")
    for lvl in citadel["levels"]:
        if not lvl["unlocks"]:
            continue
        names = []
        for uid in lvl["unlocks"]:
            if uid in buildings:
                names.append(buildings[uid]["name"])
            elif uid in units:
                names.append(units[uid]["name"])
            elif uid in spells:
                names.append(f'{spells[uid]["name"]} (заклинание)')
        add(f"- **TH{lvl['lvl']}**: " + ", ".join(names))
    add("")

    add("## Лимиты зданий по TH")
    add("")
    add("| Здание | " + " | ".join(f"TH{th}" for th in range(1, MAX_TH + 1)) + " |")
    add("|---|" + "---:|" * MAX_TH)
    for bid in BUILDING_ORDER:
        if bid not in buildings:
            continue
        row = [str(LIMITS.get(bid, {}).get(th, 0) or "—") for th in range(1, MAX_TH + 1)]
        add(f"| {buildings[bid]['name']} | " + " | ".join(row) + " |")
    add("")

    add("## Оборона")
    add("")
    add("| Здание | Размер | Откр. | Ур. | Цели | Дальность | DPS L1 → макс | HP L1 → макс | Цена L1 → макс |")
    add("|---|---|---:|---:|---|---:|---:|---:|---:|")
    for bid in BUILDING_ORDER:
        b = buildings.get(bid)
        if not b or b["category"] != "defense":
            continue
        lv = b["levels"]
        add("| {name} | {w}×{h} | TH{th} | {lvl} | {tgt} | {rng} | {d1} → {d2} | {h1} → {h2} | {c1} → {c2} |".format(
            name=b["name"], w=b["size"][0], h=b["size"][1], th=b["unlockTH"], lvl=b["maxLevel"],
            tgt={"ground": "земля", "air": "воздух", "both": "земля+воздух"}[b["targets"]],
            rng=b["range"] if b["damageType"] != "push" else "—",
            d1=lv[0]["dps"], d2=lv[-1]["dps"], h1=fmt_num(lv[0]["hp"]), h2=fmt_num(lv[-1]["hp"]),
            c1=fmt_num(lv[0]["cost"]), c2=fmt_num(lv[-1]["cost"])))
    add("")

    add("## Ресурсы, склады и армейские здания")
    add("")
    add("| Здание | Откр. | Ур. | Что даёт L1 → макс | HP L1 → макс | Цена L1 → макс |")
    add("|---|---:|---:|---|---:|---:|")
    for bid in BUILDING_ORDER:
        b = buildings.get(bid)
        if not b or b["category"] not in ("resource", "storage", "army"):
            continue
        lv = b["levels"]
        if "production" in lv[0]:
            what = f"{fmt_num(lv[0]['production'])} → {fmt_num(lv[-1]['production'])}/час, буфер {fmt_num(lv[0]['capacity'])}"
        elif "capacity" in lv[0] and b["category"] == "army":
            what = f"вместимость {fmt_num(lv[0]['capacity'])} → {fmt_num(lv[-1]['capacity'])}"
        elif "capacity" in lv[0]:
            what = f"склад {fmt_num(lv[0]['capacity'])} → {fmt_num(lv[-1]['capacity'])}"
        else:
            what = "—"
        add("| {name} | TH{th} | {lvl} | {what} | {h1} → {h2} | {c1} → {c2} |".format(
            name=b["name"], th=b["unlockTH"], lvl=b["maxLevel"], what=what,
            h1=fmt_num(lv[0]["hp"]), h2=fmt_num(lv[-1]["hp"]),
            c1=fmt_num(lv[0]["cost"]), c2=fmt_num(lv[-1]["cost"])))
    add("")

    add("## Стены")
    add("")
    add("| Ур. | TH | HP | Цена |")
    add("|---:|---:|---:|---:|")
    for l in buildings["wall"]["levels"]:
        add(f"| {l['lvl']} | TH{l['th']} | {fmt_num(l['hp'])} | {fmt_num(l['cost'])} |")
    add("")

    add("## Войска")
    add("")
    add("| Войско | Роль | Место | Откр. | Казарма | Цена | DPS L1 → макс | HP L1 → макс | Ур. |")
    add("|---|---|---:|---:|---:|---:|---:|---:|---:|")
    for uid in UNIT_ORDER:
        u = units[uid]
        lv = u["levels"]
        dps = f"{lv[0]['dps']} → {lv[-1]['dps']}" if "dps" in lv[0] else f"лечит {lv[0]['healPerSec']} → {lv[-1]['healPerSec']}/с"
        add("| {name} | {role} | {house} | TH{th} | {bar} | {cost} | {dps} | {h1} → {h2} | {n} |".format(
            name=u["name"], role=u["role"], house=u["housing"], th=u["unlockTH"], bar=u["unlockBarracks"],
            cost=fmt_num(lv[0]["cost"]), dps=dps,
            h1=fmt_num(lv[0]["hp"]), h2=fmt_num(lv[-1]["hp"]), n=len(lv)))
    add("")

    add("## Герои")
    add("")
    add("| Герой | Откр. | Ур. | DPS L1 → макс | HP L1 → макс | Цена L1 → макс (т.эликс.) |")
    add("|---|---:|---:|---:|---:|---:|")
    for hero in HERO_SPECS:
        u = units[hero["id"]]
        lv = u["levels"]
        add("| {name} | TH{th} | {n} | {d1} → {d2} | {h1} → {h2} | {c1} → {c2} |".format(
            name=u["name"], th=u["unlockTH"], n=len(lv), d1=lv[0]["dps"], d2=lv[-1]["dps"],
            h1=fmt_num(lv[0]["hp"]), h2=fmt_num(lv[-1]["hp"]),
            c1=fmt_num(lv[0]["cost"]) if lv[0]["cost"] else "—",
            c2=fmt_num(lv[-1]["cost"])))
    add("")

    add("## Заклинания")
    add("")
    add("| Заклинание | Откр. | Место | Ур. | Эффект L1 → макс | Цена L1 → макс | Время L1 → макс |")
    add("|---|---:|---:|---:|---|---:|---:|")
    for spec in SPELL_SPECS:
        s = spells[spec["id"]]
        lv = s["levels"]
        if "damage" in lv[0]:
            effect = f"{lv[0]['damage']} → {lv[-1]['damage']} урона"
        elif "heal" in lv[0]:
            effect = f"{lv[0]['heal']} → {lv[-1]['heal']} лечения"
        elif "factor" in lv[0]:
            effect = f"×{lv[0]['factor']} → ×{lv[-1]['factor']} урона"
        elif "dps" in lv[0]:
            effect = f"{lv[0]['dps']} → {lv[-1]['dps']} DPS"
        else:
            effect = f"{lv[0]['duration']} → {lv[-1]['duration']} с"
        add("| {name} | TH{th} | {house} | {n} | {eff} | {c1} → {c2} | {t1} → {t2} |".format(
            name=s["name"], th=s["unlockTH"], house=s["housing"], n=len(lv), eff=effect,
            c1=fmt_num(lv[0]["cost"]), c2=fmt_num(lv[-1]["cost"]),
            t1=fmt_time(lv[0]["time"]), t2=fmt_time(lv[-1]["time"])))
    add("")

    add("## Допущения и отклонения от исходных таблиц")
    add("")
    add("1. **TH11+ вырезано.** Орёл-артиллерия, скаттершот, монолит, башня заклинаний, "
        "мульти-башни, кузница, дом питомцев, мастерская, отряды и питомцы не сгенерированы. "
        "Их список лежит в `Sky.Data.meta.comingSoon`.")
    add("2. **Герои обновлены (5 новых)**: Страж Цитадели (TH1), Эфирная охотница (TH3), "
        "Искрожрец (TH5), Клинок Зари (TH7), Грозодержец (TH9). Уровни синтетические: "
        "DPS/HP по формулам, цена — 80% макс. эликсира целевой Цитадели, время ×2 за уровень.")
    add("3. **Заклинания открываются раньше, чем в исходных данных:** лечение на TH5 (там TH6), ярость на TH6 (TH7). "
        "Яд и Проклятие — с TH8, как в таблице. Значения урона/лечения — из таблицы, цены и время готовки — дизайнерские.")
    add("4. **Ледяной голем** в исходных данных открывается на TH11. Оставлен в игре как «предпросмотр» на TH10 "
        "с одним уровнем и помечен в таблице; при желании можно убрать.")
    add("5. **Старые герои king/queen/prince удалены**; вместо них 5 новых героев "
        "с автооткрытием на Цитадели 1/3/5/7/9. Зал героев открыт с TH1 (1000 эфира, 60 с).")
    add("6. **Хижины строителей** не описаны в CSV (в оригинале покупаются за кристаллы). "
        "Лимит задан дизайнерски: 2 на TH1–2, 3 на TH3–6, 4 на TH7–8, 5 на TH9–10.")
    add("7. **Стоимость обучения войск** фиксирована по типу войск и не растёт с уровнем: "
        "прокачка в лаборатории делает юнита сильнее, а не дороже.")
    add("8. **Ловушки не реализованы** в v1, но `maxTraps` в ратуше остался.")
    add("9. **Скорость атаки, радиус сплэша, projectile и цвета** для зданий — дизайнерские: "
        "в CSV этих полей нет.")
    add("10. **Заклинания**: радиус и длительность взяты из исходной таблицы; "
        "для молнии длительность 0 (мгновенный удар), у яда — DPS на 8 секунд.")
    add("11. **Стены**: в исходной таблице первый уровень (100 HP, цена 0) — служебный, "
        "а не игровой. Он убран, уровни перенумерованы 1–10: 200 HP / 1000 … 5000 HP / 500 000. "
        "Стены строятся и улучшаются мгновенно (`time: 0`).")
    add("12. **Валюты**: в данных только `gold`, `elixir`, `dark`, `gems`. Тёмный эликсир везде — `dark`.")
    add("13. **Время**: у зданий, Цитадели и героев — реальные секунды из таблицы, без сжатия ×0.12. "
        "У войск добавлено `researchTime` из «Research Time» таблицы; UI показывает дни/часы.")
    add("")

    if warnings:
        add("## Предупреждения генератора")
        add("")
        for w in warnings:
            add(f"- {w}")
        add("")

    return "\n".join(lines)


# ---------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------

def main() -> None:
    buildings, warnings = build_buildings()
    units = build_units()
    spells = build_spells(buildings, warnings)
    citadel = build_citadel_table(buildings, units, spells)

    total_levels = sum(len(b["levels"]) for b in buildings.values())
    unit_levels = sum(len(u["levels"]) for u in units.values())
    spell_levels = sum(len(s["levels"]) for s in spells.values())

    meta = {
        "maxTH": MAX_TH,
        "version": 1,
        "comingSoon": [
            "TH11+",
            "Орёл-артиллерия",
            "Скаттершот",
            "Монолит",
            "Башня заклинаний",
            "Мульти-башня лучников",
            "Рикошет-пушка",
            "Мульти-гир-башня",
            "Огнемёт",
            "Башня мести",
            "Супер-башня магов",
            "Шипастая башня",
            "Башня-фейерверк",
            "Станция крафта",
            "Кузница",
            "Дом питомцев",
            "Мастерская",
            "Казарма отрядов",
            "Питомцы",
            "Осадные машины",
            "Герои TH11+",
        ],
        "counts": {
            "buildings": len(buildings),
            "buildingLevels": total_levels,
            "units": len(units),
            "unitLevels": unit_levels,
            "spells": len(spells),
            "spellLevels": spell_levels,
            "townHallLevels": len(citadel["levels"]),
        },
    }

    write_js("buildings.js", "buildings", buildings)
    write_js("units.js", "units", units)
    write_js("spells.js", "spells", spells)
    write_js("citadel.js", "townHall", citadel)
    write_js("index.js", "meta", meta)

    (ROOT / "BALANCE.md").write_text(
        build_balance_md(buildings, units, spells, citadel, warnings),
        encoding="utf-8", newline="\n")

    print("[build_game_data] готово")
    print(f"  зданий: {len(buildings)} (уровней {total_levels})")
    print(f"  войск/героев: {len(units)} (уровней {unit_levels})")
    print(f"  заклинаний: {len(spells)} (уровней {spell_levels})")
    print(f"  TH: {len(citadel['levels'])}")
    for w in warnings:
        print("  ! " + w)


if __name__ == "__main__":
    main()
