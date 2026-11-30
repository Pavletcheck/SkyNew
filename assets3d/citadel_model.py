"""
SkyNew citadel (townhall) — 4x4, 10 levels, one view, no detached platform.

Big and low at level 1 (3.2-3.4 tiles wide, ~2.6 units tall), growing mostly in
mass to 3.8-3.9 tiles at level 10. Every level changes the silhouette:

  1  plain wide hall, stone walls, wooden door, terracotta roof, one vent
  2  + chimney and a roof dormer
  3  + battlements along the eaves, taller hall (second floor band)
  4  + stone quoins, three windows, arched gate
  5  + second tower, two flags
  6  + side annex with a balcony, darker tiles
  7  + gold roof and a coat of arms
  8  + third tower and gilded cornice
  9  + crystal spire on the keep with a glow band
 10  obsidian keep, big crystal, spikes, rich gold detail

No pad: the stone base belongs to the building (grass is drawn by the game).

Usage: citadel_model.build(level, coll)
"""

import bpy
import math
from mathutils import Vector

import template_scene as T

BASE_H = 0.26
HALF = 1.30            # base half-width -> 2.6 design units across
HALL_W, HALL_D = 2.16, 1.98
KEEP_W = 0.88
DOOR_Z = BASE_H + 0.34


def level_scale(level):
    return 1.300 + 0.022 * (level - 1)     # 1.30 .. 1.498 (small growth)


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv),
        "hall_h": {1: 1.06, 2: 1.06, 3: 1.12, 4: 1.12, 5: 1.16,
                   6: 1.16, 7: 1.20, 8: 1.20, 9: 1.24, 10: 1.26}[lv],
        "roof_h": 0.50 + 0.010 * lv,
        "keep_top": 0.0,
        "keep": lv >= 2, "chimney": lv >= 2, "dormer": lv >= 2,
        "battlements": lv >= 3, "floor2": lv >= 3,
        "quoins": lv >= 4, "windows": 2 + (1 if lv >= 4 else 0) + (1 if lv >= 8 else 0),
        "tower2": lv >= 5, "flags": lv >= 5, "annex": lv >= 6,
        "gold_roof": lv >= 7, "emblem": lv >= 7, "tower3": lv >= 8,
        "crystal": lv >= 9, "elite": lv >= 10,
    }
    if cfg["keep"]:
        cfg["keep_top"] = {2: 1.74, 3: 1.80, 4: 1.88, 5: 1.94, 6: 2.00,
                           7: 2.06, 8: 2.10, 9: 2.13, 10: 2.16}[lv]

    # materials
    if lv <= 3:
        cfg.update(wall="stoneM", wall_d="stoneD", wall_l="stoneL",
                   roof="#b54836", roof_l="#e4674e", roof_d="#8a3324",
                   trim="woodD", trim_l="wood", door="woodD", door_l="wood",
                   metal="iron", metal_d="ironD", metal_l="ironL",
                   accent="wood", accent_l="woodL")
    elif lv <= 6:
        cfg.update(wall="stoneM", wall_d="stoneD", wall_l="stoneL",
                   roof="#9c3f2e" if lv == 6 else "#b54836",
                   roof_l="#c2593f" if lv == 6 else "#e4674e",
                   roof_d="#6f2a1e" if lv == 6 else "#8a3324",
                   trim="stoneD", trim_l="stoneM", door="woodDD", door_l="woodD",
                   metal="iron", metal_d="ironD", metal_l="ironL",
                   accent="bronze", accent_l="goldD")
    elif lv <= 8:
        cfg.update(wall="stoneM", wall_d="stoneD", wall_l="stoneL",
                   roof="#f6c945", roof_l="#ffe48f", roof_d="#c48f1c",
                   trim="gold", trim_l="goldL", door="woodDD", door_l="goldD",
                   metal="goldD", metal_d="bronzeD", metal_l="goldL",
                   accent="gold", accent_l="goldL")
    elif lv == 9:
        cfg.update(wall="stoneL", wall_d="stoneM", wall_l="stoneL",
                   roof="#f6c945", roof_l="#ffe48f", roof_d="#c48f1c",
                   trim="gold", trim_l="goldL", door="woodDD", door_l="goldD",
                   metal="goldD", metal_d="bronzeD", metal_l="goldL",
                   accent="gold", accent_l="goldL")
    else:
        cfg.update(wall="obsidian", wall_d="obsidianD", wall_l="obsidianL",
                   roof="#f6c945", roof_l="#ffe48f", roof_d="#c48f1c",
                   trim="gold", trim_l="goldL", door="obsidianD", door_l="goldD",
                   metal="goldD", metal_d="bronzeD", metal_l="goldL",
                   accent="crystal", accent_l="crystalL")
    return cfg


def _hip(parts, hw, hd, z, h, cfg, over=0.16):
    rad = math.sqrt((hw + over) ** 2 + (hd + over) ** 2)
    T.cone(parts, rad, 0.10, h, (0, 0, z + h / 2), rot=(0, 0, math.pi / 4), verts=4,
           mat="roof")
    T.cone(parts, rad * 1.03, rad * 0.99, 0.09, (0, 0, z), rot=(0, 0, math.pi / 4),
           verts=4, mat="roofD")
    T.cone(parts, rad * 0.62, rad * 0.59, 0.035, (0, 0, z + h * 0.52),
           rot=(0, 0, math.pi / 4), verts=4, mat="roofD")
    T.ico(parts, 0.07, (0, 0, z + h + 0.02), sub=1, mat="roofL")


def build_base(cfg):
    p = []
    T.cube(p, (2 * HALF, 2 * HALF, 0.12), (0, 0, 0.06), bevel=0.022, mat=cfg["wall_d"])
    T.cube(p, (2 * HALF - 0.10, 2 * HALF - 0.10, 0.15), (0, 0, 0.185), bevel=0.026,
           mat="stoneD")
    T.cube(p, (2 * HALF - 0.22, 2 * HALF - 0.22, 0.03), (0, 0, 0.275), bevel=0.006,
           mat=cfg["wall_d"])
    # gate steps (+Y)
    for i in range(2):
        T.cube(p, (0.86 - i * 0.06, 0.18, 0.07), (0, 1.34 - i * 0.13, 0.16 - i * 0.05),
               bevel=0.010, mat="stoneD")
    return T.join(p, "SNT_base")


def build_hall(cfg):
    p = []
    z0 = BASE_H
    h = cfg["hall_h"]
    T.cube(p, (HALL_W, HALL_D, h), (0, 0, z0 + h / 2), bevel=0.028, mat=cfg["wall"])
    # stone course lines
    for i in range(1, 3):
        T.cube(p, (HALL_W + 0.015, HALL_D + 0.015, 0.025), (0, 0, z0 + h * i / 3),
               bevel=0.004, mat=cfg["wall_d"])
    if cfg["floor2"]:
        T.cube(p, (HALL_W + 0.07, HALL_D + 0.07, 0.07), (0, 0, z0 + h * 0.55),
               bevel=0.010, mat=cfg["trim"])
    if cfg["quoins"]:
        for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
            for k in range(3):
                T.cube(p, (0.20, 0.20, 0.16), (sx * (HALL_W / 2 - 0.05),
                                               sy * (HALL_D / 2 - 0.05),
                                               z0 + 0.10 + k * (h / 3)),
                       bevel=0.010, mat=cfg["wall_l"])
    # gate (wooden at low levels)
    gw = 0.50 if not cfg["quoins"] else 0.56
    T.cube(p, (gw + 0.14, 0.10, 0.20), (0, HALL_D / 2 + 0.02, DOOR_Z + 0.36),
           bevel=0.006, mat=cfg["wall_d"])
    T.cube(p, (gw, 0.09, 0.62), (0, HALL_D / 2 + 0.02, DOOR_Z), bevel=0.012,
           mat=cfg["door"])
    for gx in (-0.12, 0.12):
        T.cube(p, (0.03, 0.035, 0.52), (gx, HALL_D / 2 + 0.075, DOOR_Z),
               bevel=0.002, mat=cfg["door_l"])
    T.cyl(p, 0.030, 0.05, (0.16, HALL_D / 2 + 0.08, DOOR_Z - 0.02),
          rot=(math.pi / 2, 0, 0), verts=8, mat=cfg["metal"])
    # windows: dark slots with a stone frame
    n = cfg["windows"]
    xs = [-0.66, 0.66, 0.0, -0.90, 0.90][:n]
    for wx in xs:
        T.cube(p, (0.26, 0.07, 0.30), (wx, HALL_D / 2 + 0.01, z0 + h * 0.62),
               bevel=0.006, mat="hole")
        T.cube(p, (0.33, 0.05, 0.37), (wx, HALL_D / 2 + 0.035, z0 + h * 0.62),
               bevel=0.010, mat=cfg["wall_l"])
    # windows on the +X face too (visible side)
    for wz in (z0 + h * 0.40, z0 + h * 0.66):
        T.cube(p, (0.07, 0.24, 0.28), (HALL_W / 2 + 0.01, -0.35, wz), bevel=0.006,
               mat="hole")
    return T.join(p, "SNT_hall")


def build_roof(cfg):
    p = []
    z = BASE_H + cfg["hall_h"]
    _hip(p, HALL_W / 2, HALL_D / 2, z, cfg["roof_h"], cfg, over=0.11)
    if cfg["battlements"]:
        for sy in (-1, 1):
            for i in range(4):
                T.cube(p, (0.20, 0.13, 0.20), (-0.75 + i * 0.50,
                                               sy * (HALL_D / 2 + 0.02),
                                               z + 0.10), bevel=0.010, mat="wall_l")
        for sx in (-1, 1):
            for i in range(3):
                T.cube(p, (0.13, 0.20, 0.20), (sx * (HALL_W / 2 + 0.02),
                                               -0.55 + i * 0.55, z + 0.10),
                       bevel=0.010, mat="wall_l")
    if cfg["dormer"]:
        T.cube(p, (0.34, 0.30, 0.26), (-0.55, 0.62, z + 0.22), bevel=0.014,
               mat=cfg["wall_l"])
        T.cube(p, (0.20, 0.06, 0.16), (-0.55, 0.79, z + 0.22), bevel=0.006, mat="hole")
        T.cone(p, 0.30, 0.0, 0.20, (-0.55, 0.62, z + 0.44), verts=4,
               rot=(0, 0, math.pi / 4), mat="roof")
    if cfg["chimney"]:
        T.cube(p, (0.24, 0.24, 0.52), (0.72, -0.42, z + 0.24), bevel=0.014,
               mat=cfg["wall_d"])
        T.cube(p, (0.30, 0.30, 0.07), (0.72, -0.42, z + 0.52), bevel=0.010,
               mat=cfg["trim"])
    if cfg["emblem"]:
        T.cube(p, (0.44, 0.06, 0.34), (0, HALL_D / 2 + 0.03, DOOR_Z + 0.62),
               bevel=0.010, mat=cfg["trim"])
        T.ico(p, 0.11, (0, HALL_D / 2 + 0.09, DOOR_Z + 0.64), sub=2, mat=cfg["trim_l"],
              scale=(1, 0.4, 1))
    return T.join(p, "SNT_roof")


def build_keep(cfg):
    p = []
    z0 = BASE_H
    top = cfg["keep_top"]
    x, y = 0.0, -0.28
    T.cube(p, (KEEP_W, KEEP_W, top - z0), (x, y, z0 + (top - z0) / 2), bevel=0.020,
           mat=cfg["wall_d"])
    for i in range(3):
        T.cube(p, (KEEP_W + 0.05, KEEP_W + 0.05, 0.045), (x, y, z0 + 0.34 + i * 0.46),
               bevel=0.006, mat=cfg["trim"])
    # keep windows
    for zz in (z0 + 0.60, z0 + 1.05, z0 + 1.45):
        if zz < top - 0.14:
            T.cube(p, (0.20, 0.06, 0.24), (x, y + KEEP_W / 2 + 0.01, zz), bevel=0.005,
                   mat="hole")
            T.cube(p, (0.26, 0.04, 0.30), (x, y + KEEP_W / 2 + 0.03, zz), bevel=0.008,
                   mat=cfg["wall_l"])
    # cornice + roof
    for sy in (-1, 1):
        T.cube(p, (KEEP_W + 0.10, 0.13, 0.09), (x, y + sy * (KEEP_W / 2), top),
               bevel=0.008, mat=cfg["wall"])
    for sx in (-1, 1):
        T.cube(p, (0.13, KEEP_W + 0.10, 0.09), (x + sx * (KEEP_W / 2), y, top),
               bevel=0.008, mat=cfg["wall"])
    _hip(p, KEEP_W / 2, KEEP_W / 2, top + 0.03, 0.40, cfg, over=0.10)
    # flags
    if cfg["flags"]:
        for fx, fy in ((x, y), (-HALL_W / 2 + 0.10, HALL_D / 2 - 0.10)):
            pole_top = top + 0.44 + (0.46 if fx == x else 0.10)
            base_z = top + (0.40 if fx == x else 0.02)
            T.cyl(p, 0.022, pole_top - base_z, (fx, fy, (pole_top + base_z) / 2), verts=8,
                  mat=cfg["metal"])
            T.cube(p, (0.30, 0.02, 0.18), (fx + 0.16, fy, pole_top - 0.11), bevel=0.003,
                   mat=cfg["accent"])
            T.ico(p, 0.028, (fx, fy, pole_top + 0.02), sub=1, mat=cfg["accent_l"])
    # crystal spire
    if cfg["crystal"]:
        T.cone(p, 0.075, 0.0, 0.34, (x, y, top + 0.52), verts=5, mat="crystal")
        T.ico(p, 0.040, (x, y, top + 0.66), sub=1, mat="crystalL")
        T.torus(p, KEEP_W / 2 + 0.04, 0.020, (x, y, top + 0.06), maj=12, mino=5,
                mat="crystalL")
    if cfg["elite"]:
        for i, (sx, sy) in enumerate(((1, 1), (1, -1), (-1, 1), (-1, -1))):
            T.cone(p, 0.045, 0.0, 0.20, (x + sx * 0.36, y + sy * 0.36, top + 0.22),
                   rot=(0.25 * sy, 0.25 * sx, 0), verts=4, mat="crystal")
    return T.join(p, "SNT_keep")


def build_tower(cfg, x, y, r, top, roof_h=0.34):
    p = []
    T.cyl(p, r, top - BASE_H, (x, y, BASE_H + (top - BASE_H) / 2), verts=12,
          mat=cfg["wall_d"], bevel=0.014)
    T.cyl(p, r * 1.14, 0.09, (x, y, top), verts=12, mat=cfg["trim"], bevel=0.008)
    # slit windows
    for zz in (BASE_H + 0.35, BASE_H + 0.75):
        if zz < top - 0.1:
            T.cube(p, (0.12, 0.05, 0.18), (x, y + r * 0.98, zz), bevel=0.004, mat="hole")
    T.cone(p, r * 1.28, 0.0, roof_h, (x, y, top + roof_h / 2 + 0.04), verts=12,
           mat="roof")
    T.ico(p, 0.035, (x, y, top + roof_h + 0.08), sub=1, mat=cfg["accent_l"])
    return T.join(p, "SNT_tower")


def build_annex(cfg):
    p = []
    x, y = 0.98, 0.62
    w, d, h = 0.86, 0.92, 0.72
    T.cube(p, (w, d, h), (x, y, BASE_H + h / 2), bevel=0.020, mat=cfg["wall"])
    T.cube(p, (w + 0.02, d + 0.02, 0.02), (x, y, BASE_H + h * 0.6), bevel=0.003,
           mat=cfg["wall_d"])
    _hip(p, w / 2, d / 2, BASE_H + h, 0.34, cfg, over=0.10)
    # balcony rail on the front
    T.cube(p, (w, 0.06, 0.05), (x, y + d / 2 + 0.02, BASE_H + h * 0.62), bevel=0.004,
           mat=cfg["trim"])
    for i in range(4):
        T.cube(p, (0.05, 0.05, 0.20), (x - w / 2 + 0.12 + i * 0.22, y + d / 2 + 0.02,
                                       BASE_H + h * 0.62 + 0.10), bevel=0.004,
               mat=cfg["trim"])
    T.cube(p, (0.30, 0.06, 0.16), (x, y + d / 2 + 0.03, BASE_H + 0.22), bevel=0.006,
           mat="hole")
    return T.join(p, "SNT_annex")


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
    for key, col in (("roof", cfg["roof"]), ("roofL", cfg["roof_l"]),
                     ("roofD", cfg["roof_d"])):
        T.MAT[key] = T.toon(col, name="roof_%s_%s" % (key, col.strip("#")))
    T.MAT["crystal"] = T.toon("crystal", bands=(0.86, 1.02, 1.30), stops=(0.24, 0.55))
    T.MAT["crystalL"] = T.flat("crystalL")
    T.MAT["hole"] = T.flat("hole")

    parts = [build_base(cfg), build_hall(cfg), build_roof(cfg)]
    if cfg["keep"]:
        parts.append(build_keep(cfg))
    if cfg["tower2"]:
        parts.append(build_tower(cfg, -1.05, -0.62, 0.27, 1.46))
    if cfg["tower3"]:
        parts.append(build_tower(cfg, 1.04, -0.70, 0.25, 1.62))
    if cfg["annex"]:
        parts.append(build_annex(cfg))

    for ob in parts:
        T.origin_to_world(ob)

    root = bpy.data.objects.new("SNT_root", None)
    coll.objects.link(root)
    for ob in parts:
        ob.parent = root
        T.outline_of(coll, ob, 0.032).parent = root
    root.scale = (cfg["K"], cfg["K"], cfg["K"])
    root.rotation_euler = (0, 0, math.radians(-90))

    smoke = Vector((0.72, -0.42, BASE_H + cfg["hall_h"] + cfg["roof_h"] * 0.55 + 0.60))
    flag = Vector((0.0, -0.28, cfg["keep_top"] + 0.95))
    return {"root": root, "K": cfg["K"], "cfg": cfg,
            "smoke_local": smoke, "flag_local": flag}
