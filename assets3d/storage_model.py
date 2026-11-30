"""
SkyNew gold storage — 3x3, 10 levels x 5 fill states (0/25/50/75/100%).

A banded treasure chest on a stone plinth, lid thrown open, coins inside and
spilled around it. Same rig / 164.56 px-per-tile as the cannon and tower.

Usage: storage_model.build(level, fill, coll)   # fill 0..1
"""

import bpy
import math
from mathutils import Vector, Matrix

import template_scene as T

Z0 = 0.34          # plinth top
CHEST_W = 1.55     # along X (long side faces the camera)
CHEST_D = 0.98     # along Y
CHEST_H = 0.60
COIN_R = 0.045


def level_scale(level):
    return 0.700 + 0.065 * (level - 1)


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv),
        "wood": "wood", "wood_d": "woodD", "wood_l": "woodL",
        "band": "iron", "band_d": "ironD", "band_l": "ironL",
        "trim": "iron", "trim_d": "ironD",
        "coin": "gold", "coin_l": "goldL", "coin_d": "goldD",
        "stone": "stoneM", "stone_d": "stoneD", "low": False,
        "gold": False, "elite": False,
    }
    if lv <= 2:
        cfg.update(stone="woodDD", stone_d="woodD", low=True)
    if lv in (3, 4):
        cfg.update(band="steel", band_d="steelD", band_l="steelL", wood="woodD",
                   wood_d="woodDD")
    if lv in (5, 6):
        cfg.update(wood="woodD", wood_d="woodDD", band="gun", band_d="gunD",
                   band_l="gunL", trim="steel", trim_d="steelD",
                   stone="stone", stone_d="stoneD")
    if lv in (7, 8):
        cfg.update(wood="woodDD", wood_d="woodD", band="ironD", band_d="iron",
                   band_l="goldD", trim="bronze", trim_d="bronzeD",
                   stone="stone", stone_d="stoneM", gold=True)
    if lv == 9:
        cfg.update(wood="woodDD", wood_d="woodD", band="bronze", band_d="bronzeD",
                   band_l="goldL", trim="gold", trim_d="goldD", stone="stoneL",
                   stone_d="stoneM", gold=True)
    if lv == 10:
        cfg.update(wood="obsidian", wood_d="obsidianD", wood_l="obsidianL",
                   band="gold", band_d="goldD", band_l="goldL", trim="gold",
                   trim_d="goldD", stone="obsidianD", stone_d="obsidian",
                   coin="gold", coin_l="goldL", gold=True, elite=True)
    return cfg


def _rnd(seed):
    """Deterministic 0..1 hash (no random module, so rebuilds are identical)."""
    x = math.sin(seed * 12.9898 + 78.233) * 43758.5453
    return x - math.floor(x)


def build_plinth(cfg):
    p = []
    T.cyl(p, 1.000, 0.080, (0, 0, 0.040), verts=8, mat="ironD", bevel=0.010)
    T.cyl(p, 0.960, 0.130, (0, 0, 0.145), verts=8, mat=cfg["stone_d"], bevel=0.014)
    T.cyl(p, 0.900, 0.100, (0, 0, 0.260), verts=8, mat=cfg["stone"], bevel=0.014)
    T.cyl(p, 0.940, 0.028, (0, 0, 0.286), verts=8, mat=cfg["trim"], bevel=0.006)
    for i in range(8):
        a = i * math.tau / 8 + math.pi / 8
        T.ico(p, 0.026, (math.cos(a) * 0.86, math.sin(a) * 0.86, 0.300), sub=1,
              mat=cfg["band_d"])
        T.ico(p, 0.013, (math.cos(a) * 0.86, math.sin(a) * 0.86, 0.318), sub=1,
              mat=cfg["band_l"])
    # deck planks under the chest
    for gy in (-0.30, 0.0, 0.30):
        T.cube(p, (1.30, 0.26, 0.028), (0, gy, 0.325), bevel=0.005, mat="woodD")
    return T.join(p, "SNS_plinth")


def build_chest(cfg):
    p = []
    zc = Z0 + CHEST_H / 2
    # hollow body: bottom + four walls, so the open chest shows its interior
    T.cube(p, (CHEST_W, CHEST_D, 0.14), (0, 0, Z0 + 0.07), bevel=0.020, mat=cfg["wood"])
    T.cube(p, (CHEST_W, 0.13, CHEST_H), (0, CHEST_D / 2 - 0.065, zc), bevel=0.018,
           mat=cfg["wood"])
    T.cube(p, (CHEST_W, 0.13, CHEST_H), (0, -CHEST_D / 2 + 0.065, zc), bevel=0.018,
           mat=cfg["wood"])
    T.cube(p, (0.13, CHEST_D - 0.26, CHEST_H), (CHEST_W / 2 - 0.065, 0, zc),
           bevel=0.018, mat=cfg["wood"])
    T.cube(p, (0.13, CHEST_D - 0.26, CHEST_H), (-CHEST_W / 2 + 0.065, 0, zc),
           bevel=0.018, mat=cfg["wood"])
    # dark liner (floor + inner panels)
    ix = CHEST_W / 2 - 0.13
    iy = CHEST_D / 2 - 0.13
    T.cube(p, (ix * 2, iy * 2, 0.04), (0, 0, Z0 + 0.145), bevel=0.004, mat="hole")
    T.cube(p, (ix * 2, 0.02, CHEST_H - 0.10), (0, iy - 0.01, zc), bevel=0.004, mat="hole")
    T.cube(p, (0.02, iy * 2, CHEST_H - 0.10), (ix - 0.01, 0, zc), bevel=0.004, mat="hole")
    # plank grooves on the outer long faces
    for gx in (-0.36, 0.0, 0.36):
        T.cube(p, (0.026, CHEST_D + 0.014, CHEST_H - 0.16), (gx, 0, zc),
               bevel=0.004, mat=cfg["wood_d"])
    # vertical metal bands
    for bx in (-0.50, 0.50):
        T.cube(p, (0.11, CHEST_D + 0.045, CHEST_H + 0.01), (bx, 0, zc), bevel=0.010,
               mat=cfg["band"])
        T.cube(p, (0.15, CHEST_D + 0.06, 0.055), (bx, 0, Z0 + CHEST_H - 0.02),
               bevel=0.008, mat=cfg["band_l"])
        for sy in (-1, 1):
            T.ico(p, 0.020, (bx, sy * (CHEST_D / 2 + 0.025), zc + 0.10), sub=1,
                  mat=cfg["band_l"])
    # rim frame around the opening (four bars, not a plate)
    for sy in (-1, 1):
        T.cube(p, (CHEST_W + 0.05, 0.095, 0.075), (0, sy * (CHEST_D / 2 - 0.01),
                                                   Z0 + CHEST_H - 0.035),
               bevel=0.012, mat=cfg["band"])
    for sx in (-1, 1):
        T.cube(p, (0.095, CHEST_D - 0.10, 0.075), (sx * (CHEST_W / 2 - 0.01), 0,
                                                   Z0 + CHEST_H - 0.035),
               bevel=0.012, mat=cfg["band"])
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        T.cube(p, (0.16, 0.16, 0.12), (sx * (CHEST_W / 2 - 0.10), sy * (CHEST_D / 2 - 0.10),
                                       Z0 + 0.02), bevel=0.012, mat=cfg["band_d"])
    # lock plate on the front (+Y)
    T.cube(p, (0.36, 0.10, 0.30), (0, CHEST_D / 2 + 0.02, Z0 + CHEST_H - 0.16),
           bevel=0.020, mat=cfg["trim"])
    T.cyl(p, 0.058, 0.05, (0, CHEST_D / 2 + 0.085, Z0 + CHEST_H - 0.16),
          rot=(math.pi / 2, 0, 0), verts=12, mat="hole")
    T.cube(p, (0.03, 0.03, 0.10), (0, CHEST_D / 2 + 0.085, Z0 + CHEST_H - 0.23),
           bevel=0.004, mat="hole")
    if cfg["elite"]:
        T.cone(p, 0.075, 0.0, 0.16, (0, CHEST_D / 2 + 0.07, Z0 + CHEST_H - 0.06),
               rot=(math.radians(70), 0, 0), verts=5, mat="crystal")
    return T.join(p, "SNS_chest")


def build_lid(cfg):
    p = []
    hz = Z0 + CHEST_H
    # gently curved lid: three planks, the middle one raised
    for i, (dy, dz, tilt) in enumerate(((-0.33, -0.015, 0.07), (0.0, 0.035, 0.0),
                                        (0.33, -0.015, -0.07))):
        T.cube(p, (CHEST_W + 0.06, 0.325, 0.085), (0, dy, 0.045 + dz),
               rot=(tilt, 0, 0), bevel=0.020, mat=cfg["wood_d"])
    # rim + bands
    T.cube(p, (CHEST_W + 0.10, CHEST_D + 0.10, 0.030), (0, 0, 0.095), bevel=0.008,
           mat=cfg["band"])
    for bx in (-0.50, 0.50):
        T.cube(p, (0.11, CHEST_D + 0.16, 0.11), (bx, 0, 0.055), bevel=0.008, mat=cfg["band"])
    T.cube(p, (0.30, 0.13, 0.06), (0, CHEST_D / 2 - 0.02, 0.125), bevel=0.008,
           mat=cfg["trim"])
    lid = T.join(p, "SNS_lid")
    # rotate around the hinge line at y=-CHEST_D/2, z=hz (opens up and back)
    M = (Matrix.Translation(Vector((0, -CHEST_D / 2, hz)))
         @ Matrix.Rotation(math.radians(105), 4, "X")
         @ Matrix.Translation(Vector((0, CHEST_D / 2, 0))))
    return lid, M


def coin(parts, x, y, z, r=COIN_R, rot=(0, 0, 0), mat="gold"):
    T.cyl(parts, r, 0.020, (x, y, z), rot=rot, verts=9, mat=mat, bevel=0.003)


def build_coins(cfg, fill):
    p = []
    inner_x = CHEST_W / 2 - 0.12
    inner_y = CHEST_D / 2 - 0.12
    floor = Z0 + 0.14
    fill = max(0.0, min(1.0, fill))
    if fill > 0.02:
        h = 0.12 + 0.46 * fill
        # faceted gold mound inside the chest (stays below the rim)
        T.ico(p, 1.0, (0, 0, floor + h * 0.25), sub=2,
              scale=(inner_x * 0.93, inner_y * 0.93, h * 0.42), mat=cfg["coin"])
        # individual coins scattered on the mound
        n = int(10 + 30 * fill)
        for i in range(n):
            a = i * 2.399
            rr = 0.16 + 0.80 * _rnd(i * 13 + 3)
            x = math.cos(a) * rr * inner_x * 0.92
            y = math.sin(a) * rr * inner_y * 0.92
            z = floor + h * (0.40 + 0.42 * _rnd(i * 7)) + 0.01
            coin(p, x, y, z, rot=(math.radians(_rnd(i * 5) * 10), 0, 0),
                 mat=cfg["coin"] if i % 4 else cfg["coin_l"])
        # overflow above the rim
        if fill >= 0.75:
            for i in range(int(10 + 10 * fill)):
                a = i * 2.399 + 0.7
                rr = 0.20 + 0.45 * _rnd(i * 11 + 2)
                coin(p, math.cos(a) * rr, math.sin(a) * rr * 0.8,
                     Z0 + CHEST_H + 0.01 + _rnd(i * 13) * 0.04, mat=cfg["coin_l"])
    # spilled coins around the chest
    if fill >= 0.4:
        n = int(5 + 26 * fill)
        for i in range(n):
            a = _rnd(i * 17 + 5) * math.tau
            rr = 0.80 + _rnd(i * 19 + 7) * 0.28
            x, y = math.cos(a) * rr, math.sin(a) * rr
            if abs(x) < CHEST_W / 2 + 0.05 and abs(y) < CHEST_D / 2 + 0.05:
                continue
            coin(p, x, y, Z0 + 0.035, rot=(math.radians(_rnd(i * 23) * 8), 0,
                                            _rnd(i * 29) * 3),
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

    plinth = build_plinth(cfg)
    chest = build_chest(cfg)
    lid, lidM = build_lid(cfg)
    coins = build_coins(cfg, fill)

    for ob in (plinth, chest, lid):
        T.origin_to_world(ob)
    lid.data.transform(lidM)
    if coins:
        T.origin_to_world(coins)

    root = bpy.data.objects.new("SNS_root", None)
    coll.objects.link(root)
    for ob in [plinth, chest, lid] + ([coins] if coins else []):
        ob.parent = root
        T.outline_of(coll, ob, 0.028).parent = root
    root.scale = (cfg["K"], cfg["K"], cfg["K"])

    return {"root": root, "K": cfg["K"], "cfg": cfg, "has_coins": bool(coins)}
