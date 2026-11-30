"""
SkyNew citadel (townhall) — 4x4, 10 levels, one view, no detached platform.

Logic taken from the CoC reference: massive stone base, thick walls, a big
hip roof (terracotta at low tiers, gold higher), a central keep with its own
roof, corner turrets, banners, a chimney (smoke point) and a flag pole
(flag point for animation). Growth: 1.87 -> 3.5 tiles wide, best part of
4.6 tiles tall at level 10.

Tiers: 1-3 simple timber/stone, 4-6 sturdier with turrets, 7-8 gold trim,
9-10 obsidian + crystal + glow.

Usage: citadel_model.build(level, coll)
"""

import bpy
import math
from mathutils import Vector, Matrix

import template_scene as T

BASE_H = 0.30
HALL_W, HALL_D = 2.00, 1.80
HALL_H = 0.86
ROOF_H = 0.74
KEEP_W = 1.02
KEEP_TOP = 2.22
KEEP_ROOF = 0.62
POLE_TOP = 3.42
CHIMNEY = Vector((0.78, 0.30, 1.92))
FLAG = Vector((0.0, 0.0, POLE_TOP - 0.16))


def level_scale(level):
    return 0.780 + 0.075 * (level - 1)


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv), "tier": 0,
        "wall": "stoneM", "wall_d": "stoneD", "wall_l": "stoneL",
        "base": "stoneD", "base_d": "ironD",
        "roof": "#b54836", "roof_l": "#e4674e", "roof_d": "#8a3324",
        "trim": "woodD", "trim_l": "wood", "accent": "iron", "accent_l": "ironL",
        "gold": False, "elite": False, "turrets": False, "flag": True,
        "keep_h": KEEP_TOP, "hall_h": HALL_H,
    }
    # roof colours per tier (terracotta -> gold)
    if lv <= 3:
        cfg.update(tier=0, roof="#b54836", roof_l="#e4674e", roof_d="#8a3324",
                   wall="stoneM", wall_d="stoneD", wall_l="stoneL")
    elif lv <= 6:
        cfg.update(tier=1, roof="#c48f1c", roof_l="#f6c945", roof_d="#8a5f10",
                   trim="stoneD", trim_l="stoneM", turrets=True,
                   keep_h=KEEP_TOP + 0.12, hall_h=HALL_H + 0.06)
    elif lv <= 8:
        cfg.update(tier=2, roof="#f6c945", roof_l="#ffe48f", roof_d="#c48f1c",
                   trim="bronze", trim_l="goldD", accent="gold", accent_l="goldL",
                   turrets=True, gold=True, keep_h=KEEP_TOP + 0.22,
                   hall_h=HALL_H + 0.10)
    else:
        cfg.update(tier=3, roof="#c48f1c", roof_l="#f6c945", roof_d="#8a5f10",
                   wall="obsidian", wall_d="obsidianD", wall_l="obsidianL",
                   base="obsidianD", base_d="goldD", trim="gold", trim_l="goldL",
                   accent="crystal", accent_l="crystalL", turrets=True, gold=True,
                   elite=True, keep_h=KEEP_TOP + 0.26, hall_h=HALL_H + 0.12)
    return cfg


def _roof_color(cfg):
    return cfg["roof"], cfg["roof_l"], cfg["roof_d"]


def build_base(cfg):
    p = []
    w = 2.44
    T.cube(p, (w, w, 0.10), (0, 0, 0.05), bevel=0.020, mat=cfg["base_d"])
    T.cube(p, (w - 0.08, w - 0.08, 0.14), (0, 0, 0.17), bevel=0.024, mat=cfg["base"])
    T.cube(p, (w - 0.22, w - 0.22, 0.08), (0, 0, 0.28), bevel=0.016, mat=cfg["base"])
    # steps to the gate (+Y)
    for i in range(3):
        T.cube(p, (0.72 - i * 0.06, 0.16, 0.07), (0, 1.26 - i * 0.12, 0.16 - i * 0.05),
               bevel=0.012, mat=cfg["base"])
    # corner buttresses
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        T.cube(p, (0.30, 0.30, 0.34), (sx * 1.02, sy * 1.02, 0.17), bevel=0.020,
               mat=cfg["base"])
    return T.join(p, "SNT_base")


def build_hall(cfg):
    p = []
    z0 = BASE_H
    h = cfg["hall_h"]
    T.cube(p, (HALL_W, HALL_D, h), (0, 0, z0 + h / 2), bevel=0.030, mat=cfg["wall"])
    # course lines
    for i in range(1, 3):
        T.cube(p, (HALL_W + 0.02, HALL_D + 0.02, 0.03), (0, 0, z0 + h * i / 3),
               bevel=0.006, mat=cfg["wall_d"])
    # corner quoins
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        for k in range(3):
            T.cube(p, (0.22, 0.22, 0.18), (sx * (HALL_W / 2 - 0.06),
                                           sy * (HALL_D / 2 - 0.06),
                                           z0 + 0.12 + k * (h / 3)),
                   bevel=0.012, mat=cfg["wall_l"])
    # gate on +Y with gold frame and arch
    T.cube(p, (0.62, 0.10, 0.56), (0, HALL_D / 2 + 0.02, z0 + 0.28), bevel=0.012,
           mat="hole")
    T.cube(p, (0.74, 0.06, 0.66), (0, HALL_D / 2 + 0.05, z0 + 0.30), bevel=0.018,
           mat=cfg["trim"])
    T.cube(p, (0.54, 0.06, 0.56), (0, HALL_D / 2 + 0.08, z0 + 0.28), bevel=0.010,
           mat="hole")
    T.cyl(p, 0.16, 0.08, (0, HALL_D / 2 + 0.02, z0 + 0.56), rot=(math.pi / 2, 0, 0),
          verts=12, mat=cfg["trim"])
    # windows
    for sx in (-0.62, 0.62):
        T.cube(p, (0.26, 0.08, 0.30), (sx, HALL_D / 2 + 0.02, z0 + 0.52), bevel=0.008,
               mat="hole")
        T.cube(p, (0.34, 0.05, 0.38), (sx, HALL_D / 2 + 0.045, z0 + 0.52), bevel=0.012,
               mat=cfg["trim"])
        T.cube(p, (0.20, 0.04, 0.24), (sx, HALL_D / 2 + 0.06, z0 + 0.52), bevel=0.006,
               mat="hole")
    return T.join(p, "SNT_hall")


def _hip_roof(parts, half_w, half_d, z, h, cfg, over=0.14):
    """Four-sided hip roof: a 4-gon cone rotated 45 degrees, plus an eave band."""
    rad = math.sqrt((half_w + over) ** 2 + (half_d + over) ** 2)
    T.cone(parts, rad, 0.09, h, (0, 0, z + h / 2), rot=(0, 0, math.pi / 4), verts=4,
           mat="roof")
    # eaves
    T.cone(parts, rad * 1.02, rad * 0.98, 0.09, (0, 0, z), rot=(0, 0, math.pi / 4),
           verts=4, mat="roofD")
    # tile rows
    for i in range(1):
        f = 0.42 + 0.28 * i
        T.cone(parts, rad * (1 - f * 0.62), rad * (1 - f * 0.62) * 0.97, 0.030,
               (0, 0, z + h * f), rot=(0, 0, math.pi / 4), verts=4, mat="roofD")
    # ridge ball
    T.ico(parts, 0.075, (0, 0, z + h + 0.02), sub=1, mat="roofL")


def _elite_crystals(parts, cfg, z_roof):
    for i, (x, y, sc) in enumerate(((-0.58, 0.62, 1.0), (0.10, 0.80, 0.8),
                                    (0.74, 0.16, 0.9))):
        T.cone(parts, 0.075 * sc, 0.0, 0.30 * sc, (x, y, z_roof + 0.12 * sc),
               rot=(0.22 * (i - 1), 0.20 * (i - 1), 0), verts=5, mat="crystal")
        T.ico(parts, 0.030 * sc, (x, y, z_roof + 0.26 * sc), sub=1, mat="crystalL")
    T.torus(parts, KEEP_W / 2 + 0.06, 0.024, (0, 0, z_roof + 0.02), maj=16, mino=5,
            mat="crystalL")


def build_roof(cfg):
    p = []
    z = BASE_H + cfg["hall_h"]
    _hip_roof(p, HALL_W / 2, HALL_D / 2, z, ROOF_H, cfg, over=0.16)
    # chimney
    T.cube(p, (0.24, 0.24, 0.55), (CHIMNEY.x, CHIMNEY.y, z + 0.18), bevel=0.014,
           mat=cfg["wall_d"])
    T.cube(p, (0.30, 0.30, 0.07), (CHIMNEY.x, CHIMNEY.y, z + 0.47), bevel=0.010,
           mat=cfg["trim"])
    if cfg["elite"]:
        _elite_crystals(p, cfg, z + ROOF_H * 0.52)
    return T.join(p, "SNT_roof")


def build_keep(cfg):
    p = []
    z0 = BASE_H
    top = cfg["keep_h"]
    T.cube(p, (KEEP_W, KEEP_W, top - z0), (0, 0, z0 + (top - z0) / 2), bevel=0.020,
           mat=cfg["wall_d"])
    # banded shaft
    for i in range(3):
        T.cube(p, (KEEP_W + 0.05, KEEP_W + 0.05, 0.05), (0, 0, z0 + 0.35 + i * 0.55),
               bevel=0.008, mat=cfg["trim"])
    # keep windows
    for zz in (1.25, 1.72):
        T.cube(p, (0.20, 0.06, 0.26), (0, KEEP_W / 2 + 0.01, zz), bevel=0.006, mat="hole")
        T.cube(p, (0.26, 0.04, 0.32), (0, KEEP_W / 2 + 0.03, zz), bevel=0.010,
               mat=cfg["trim"])
    # crenellated cornice
    for sy in (-1, 1):
        T.cube(p, (KEEP_W + 0.08, 0.14, 0.10), (0, sy * (KEEP_W / 2), top), bevel=0.008,
               mat=cfg["wall"])
    for sx in (-1, 1):
        T.cube(p, (0.14, KEEP_W + 0.08, 0.10), (sx * (KEEP_W / 2), 0, top), bevel=0.008,
               mat=cfg["wall"])
    # keep roof + flag pole
    _hip_roof(p, KEEP_W / 2, KEEP_W / 2, top + 0.04, KEEP_ROOF, cfg, over=0.10)
    T.cyl(p, 0.028, POLE_TOP - (top + KEEP_ROOF + 0.06), (0, 0, (POLE_TOP + top + KEEP_ROOF) / 2),
          verts=8, mat=cfg["accent"])
    T.ico(p, 0.045, (0, 0, POLE_TOP + 0.02), sub=1, mat=cfg["accent_l"])
    # flag (triangular pennant)
    fp = []
    T.cube(fp, (0.46, 0.025, 0.26), (0.24, 0, POLE_TOP - 0.16), rot=(0, 0, 0),
           bevel=0.004, mat="roofL")
    T.cube(fp, (0.13, 0.025, 0.18), (0.50, 0, POLE_TOP - 0.19), rot=(0, 0.5, 0),
           bevel=0.003, mat="roof")
    flag = T.join(fp, "SNT_flag")
    return T.join(p, "SNT_keep"), flag


def build_turrets(cfg):
    p = []
    z0 = BASE_H
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        x, y = sx * 1.06, sy * 1.06
        T.cyl(p, 0.20, 1.10, (x, y, z0 + 0.55), verts=12, mat=cfg["wall_d"],
              bevel=0.014)
        T.cyl(p, 0.26, 0.10, (x, y, z0 + 1.10), verts=12, mat=cfg["trim"], bevel=0.010)
        T.cone(p, 0.26, 0.0, 0.52, (x, y, z0 + 1.41), verts=12, mat="roof")
        T.ico(p, 0.045, (x, y, z0 + 1.69), sub=1, mat=cfg["accent_l"])
    return T.join(p, "SNT_turrets")


def build(level, coll):
    cfg = level_config(level)
    T.build_materials([
        "wood", "woodL", "woodD", "woodDD", "iron", "ironD", "ironL",
        "steel", "steelD", "steelL", "gun", "gunD", "gunL",
        "gold", "goldL", "goldD", "bronze", "bronzeD",
        "stone", "stoneM", "stoneD", "stoneL",
        "obsidian", "obsidianD", "obsidianL", "crystal", "crystalD", "crystalL",
        "hole",
    ])
    # per-level roof materials (flat colours from the config)
    for key, col in (("roof", cfg["roof"]), ("roofL", cfg["roof_l"]),
                     ("roofD", cfg["roof_d"])):
        T.MAT[key] = T.toon(col, name="roof_%s_%s" % (key, col.strip("#")))
    T.MAT["crystal"] = T.toon("crystal", bands=(0.86, 1.02, 1.30), stops=(0.24, 0.55))
    T.MAT["crystalL"] = T.flat("crystalL")
    T.MAT["hole"] = T.flat("hole")

    base = build_base(cfg)
    hall = build_hall(cfg)
    roof = build_roof(cfg)
    keep, flag = build_keep(cfg)
    parts = [base, hall, roof, keep]
    if cfg["turrets"]:
        parts.append(build_turrets(cfg))

    for ob in parts + [flag]:
        T.origin_to_world(ob)

    root = bpy.data.objects.new("SNT_root", None)
    coll.objects.link(root)
    for ob in parts + [flag]:
        ob.parent = root
        T.outline_of(coll, ob, 0.032).parent = root
    root.scale = (cfg["K"], cfg["K"], cfg["K"])

    smoke = CHIMNEY + Vector((0, 0, 0.30))
    flag_pt = Vector((0.0, -0.02, POLE_TOP - 0.10))
    return {"root": root, "K": cfg["K"], "cfg": cfg,
            "smoke_local": smoke, "flag_local": flag_pt}
