"""
SkyNew gold storage — 3x3, 10 levels x 5 fill states (0/25/50/75/100%).

Open treasure chest on the ground (no plinth, no lid): thick banded box, visible
interior, coins inside and spilled around. Level 1 is already chunky (+30%),
growing to a full 3x3 footprint by level 10.

Material tiers: 1-2 wood, 3-4 stone, 5-6 iron/steel, 7-8 gold, 9-10 crystal.

Usage: storage_model.build(level, fill, coll)   # fill 0..1
"""

import bpy
import math
from mathutils import Vector, Matrix

import template_scene as T

CHEST_W = 1.55
CHEST_D = 1.00
CHEST_H = 0.64
COIN_R = 0.052


def level_scale(level):
    return 0.910 + 0.090 * (level - 1)   # 0.91 .. 1.72


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv), "tier": 0,
        "wood": "wood", "wood_d": "woodD", "wood_l": "woodL",
        "band": "iron", "band_d": "ironD", "band_l": "ironL",
        "trim": "iron", "trim_d": "ironD",
        "coin": "gold", "coin_l": "goldL",
        "stone": "stoneM", "stone_d": "stoneD",
    }
    if lv <= 2:
        pass
    elif lv <= 4:
        cfg.update(tier=1, wood="stoneM", wood_d="stoneD", wood_l="stoneL",
                   band="stoneD", band_d="stoneD", band_l="stoneL",
                   trim="stoneD", trim_d="stoneD", stone_d="stoneD")
    elif lv <= 6:
        cfg.update(tier=2, wood="gun", wood_d="gunD", wood_l="gunL",
                   band="steel", band_d="steelD", band_l="steelL",
                   trim="steel", trim_d="steelD")
    elif lv <= 8:
        cfg.update(tier=3, wood="woodDD", wood_d="woodD", wood_l="woodD",
                   band="gold", band_d="goldD", band_l="goldL",
                   trim="gold", trim_d="goldD")
    else:
        cfg.update(tier=4, wood="obsidian", wood_d="obsidianD", wood_l="obsidianL",
                   band="gold", band_d="bronzeD", band_l="goldL",
                   trim="gold", trim_d="goldD", coin="gold", coin_l="goldL")
    return cfg


def _rnd(seed):
    x = math.sin(seed * 12.9898 + 78.233) * 43758.5453
    return x - math.floor(x)


def build_chest(cfg):
    p = []
    zc = CHEST_H / 2
    thick = 0.15 if cfg["tier"] == 1 else 0.13
    # feet
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        T.cube(p, (0.18, 0.18, 0.10), (sx * (CHEST_W / 2 - 0.12), sy * (CHEST_D / 2 - 0.12),
                                       0.05), bevel=0.014, mat=cfg["wood_d"])
    # hollow body: bottom + four walls
    T.cube(p, (CHEST_W, CHEST_D, 0.14), (0, 0, 0.17), bevel=0.020, mat=cfg["wood"])
    T.cube(p, (CHEST_W, thick, CHEST_H), (0, CHEST_D / 2 - thick / 2, zc + 0.10),
           bevel=0.018, mat=cfg["wood"])
    T.cube(p, (CHEST_W, thick, CHEST_H), (0, -CHEST_D / 2 + thick / 2, zc + 0.10),
           bevel=0.018, mat=cfg["wood"])
    T.cube(p, (thick, CHEST_D - 2 * thick, CHEST_H), (CHEST_W / 2 - thick / 2, 0, zc + 0.10),
           bevel=0.018, mat=cfg["wood"])
    T.cube(p, (thick, CHEST_D - 2 * thick, CHEST_H), (-CHEST_W / 2 + thick / 2, 0, zc + 0.10),
           bevel=0.018, mat=cfg["wood"])
    # dark interior
    ix = CHEST_W / 2 - thick
    iy = CHEST_D / 2 - thick
    T.cube(p, (ix * 2, iy * 2, 0.04), (0, 0, 0.25), bevel=0.004, mat="hole")
    T.cube(p, (ix * 2, 0.02, CHEST_H - 0.06), (0, iy - 0.01, zc + 0.10), bevel=0.004,
           mat="hole")
    T.cube(p, (0.02, iy * 2, CHEST_H - 0.06), (ix - 0.01, 0, zc + 0.10), bevel=0.004,
           mat="hole")
    # outer ribs / panels
    if cfg["tier"] >= 1:
        for gx in (-0.42, 0.42):
            T.cube(p, (0.10, CHEST_D + 0.02, CHEST_H + 0.02), (gx, 0, zc + 0.10),
                   bevel=0.010, mat=cfg["wood_d"])
    else:
        for gx in (-0.36, 0.0, 0.36):
            T.cube(p, (0.026, CHEST_D + 0.014, CHEST_H - 0.16), (gx, 0, zc + 0.10),
                   bevel=0.004, mat=cfg["wood_d"])
    # metal bands
    for bx in (-0.50, 0.50):
        T.cube(p, (0.12, CHEST_D + 0.05, CHEST_H + 0.03), (bx, 0, zc + 0.10),
               bevel=0.010, mat=cfg["band"])
        T.cube(p, (0.16, CHEST_D + 0.065, 0.06), (bx, 0, 0.70), bevel=0.008,
               mat=cfg["band_l"])
        for sy in (-1, 1):
            T.ico(p, 0.021, (bx, sy * (CHEST_D / 2 + 0.028), zc + 0.22), sub=1,
                  mat=cfg["band_l"])
    # rim frame around the opening
    for sy in (-1, 1):
        T.cube(p, (CHEST_W + 0.05, 0.10, 0.085), (0, sy * (CHEST_D / 2 - 0.01), 0.71),
               bevel=0.012, mat=cfg["band"])
    for sx in (-1, 1):
        T.cube(p, (0.10, CHEST_D - 0.10, 0.085), (sx * (CHEST_W / 2 - 0.01), 0, 0.71),
               bevel=0.012, mat=cfg["band"])
    # lock plate on the front (+Y)
    T.cube(p, (0.38, 0.10, 0.34), (0, CHEST_D / 2 + 0.03, 0.44), bevel=0.020,
           mat=cfg["trim"])
    T.cyl(p, 0.060, 0.05, (0, CHEST_D / 2 + 0.09, 0.44), rot=(math.pi / 2, 0, 0),
          verts=12, mat="hole")
    T.cube(p, (0.032, 0.032, 0.11), (0, CHEST_D / 2 + 0.09, 0.36), bevel=0.004,
           mat="hole")
    if cfg["tier"] == 4:
        T.cone(p, 0.085, 0.0, 0.20, (0, CHEST_D / 2 + 0.09, 0.62),
               rot=(math.radians(62), 0, 0), verts=5, mat="crystal")
        T.ico(p, 0.042, (0, CHEST_D / 2 + 0.13, 0.70), sub=1, mat="crystalL")
        for sx in (-1, 1):
            T.cone(p, 0.05, 0.0, 0.16, (sx * (CHEST_W / 2 - 0.06), 0.30, 0.80),
                   rot=(math.radians(18), 0, 0), verts=5, mat="crystal")
    return T.join(p, "SNS_chest")


def coin(parts, x, y, z, r=COIN_R, rot=(0, 0, 0), mat="gold"):
    T.cyl(parts, r, 0.022, (x, y, z), rot=rot, verts=9, mat=mat, bevel=0.003)


def build_coins(cfg, fill):
    p = []
    inner_x = CHEST_W / 2 - 0.16
    inner_y = CHEST_D / 2 - 0.16
    floor = 0.22
    fill = max(0.0, min(1.0, fill))
    if fill > 0.02:
        h = 0.14 + 0.40 * fill
        T.ico(p, 1.0, (0, 0, floor + h * 0.25), sub=2,
              scale=(inner_x * 0.93, inner_y * 0.93, h * 0.44), mat=cfg["coin"])
        n = int(10 + 30 * fill)
        for i in range(n):
            a = i * 2.399
            rr = 0.16 + 0.80 * _rnd(i * 13 + 3)
            x = math.cos(a) * rr * inner_x * 0.92
            y = math.sin(a) * rr * inner_y * 0.92
            z = floor + h * (0.40 + 0.42 * _rnd(i * 7)) + 0.01
            coin(p, x, y, z, rot=(math.radians(_rnd(i * 5) * 10), 0, 0),
                 mat=cfg["coin"] if i % 4 else cfg["coin_l"])
        if fill >= 0.75:
            for i in range(int(10 + 10 * fill)):
                a = i * 2.399 + 0.7
                rr = 0.20 + 0.45 * _rnd(i * 11 + 2)
                coin(p, math.cos(a) * rr, math.sin(a) * rr * 0.8,
                     0.72 + _rnd(i * 13) * 0.04, mat=cfg["coin_l"])
    if fill >= 0.4:
        n = int(5 + 26 * fill)
        for i in range(n):
            a = _rnd(i * 17 + 5) * math.tau
            rr = 0.95 + _rnd(i * 19 + 7) * 0.32
            x, y = math.cos(a) * rr, math.sin(a) * rr
            if abs(x) < CHEST_W / 2 + 0.05 and abs(y) < CHEST_D / 2 + 0.05:
                continue
            coin(p, x, y, 0.012, rot=(math.radians(_rnd(i * 23) * 8), 0, _rnd(i * 29) * 3),
                 mat=cfg["coin"] if i % 4 else cfg["coin_l"])
    if not p:
        return None
    return T.join(p, "SNS_coins")


def build(level, fill, coll):
    cfg = level_config(level)
    T.build_materials([
        "wood", "woodL", "woodD", "woodDD", "iron", "ironD", "ironL",
        "steel", "steelD", "steelL", "gun", "gunD", "gunL",
        "gold", "goldL", "goldD", "bronze", "bronzeD",
        "stone", "stoneM", "stoneD", "stoneL",
        "obsidian", "obsidianD", "obsidianL", "crystal", "crystalD", "crystalL",
        "hole",
    ])
    T.MAT["crystal"] = T.toon("crystal", bands=(0.86, 1.02, 1.30), stops=(0.24, 0.55))
    T.MAT["crystalL"] = T.flat("crystalL")
    T.MAT["hole"] = T.flat("hole")
    T.MAT["gold"] = T.toon("gold", bands=(0.66, 0.84, 1.02), stops=(0.26, 0.56))

    chest = build_chest(cfg)
    coins = build_coins(cfg, fill)
    T.origin_to_world(chest)
    if coins:
        T.origin_to_world(coins)

    root = bpy.data.objects.new("SNS_root", None)
    coll.objects.link(root)
    for ob in [chest] + ([coins] if coins else []):
        ob.parent = root
        T.outline_of(coll, ob, 0.030).parent = root
    root.scale = (cfg["K"], cfg["K"], cfg["K"])
    return {"root": root, "K": cfg["K"], "cfg": cfg, "has_coins": bool(coins)}
