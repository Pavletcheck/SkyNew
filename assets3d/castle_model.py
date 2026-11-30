"""
SkyNew clan castle — 4x4, 10 levels, one view.

A mini castle on a rocky base: curtain walls with crenellations, a gate, four
corner turrets, a keep with a flag and a small airship mooring mast on the side.
No pad: the rock is the foundation.

Tiers: stone -> solid stone -> steel -> gold -> obsidian + crystal.

Usage: castle_model.build(level, coll)
"""

import bpy
import math

import template_scene as T

ROCK_H = 0.55
WALL_H = 0.86
KEEP_W = 0.94


def level_scale(level):
    return 1.020 + 0.018 * (level - 1)     # 1.02 .. 1.18


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv), "tier": 0,
        "rock": "stoneD", "rock_l": "stoneM", "wall": "stoneM", "wall_d": "stoneD",
        "wall_l": "stoneL",
        "roof": "#b54836", "roof_l": "#e4674e", "roof_d": "#8a3324",
        "metal": "iron", "metal_d": "ironD", "metal_l": "ironL",
        "trim": "stoneD", "trim_l": "stoneM",
        "turrets": 4, "flags": False, "gold": False, "crystal": False,
    }
    if lv <= 2:
        pass
    elif lv <= 4:
        cfg.update(tier=1, rock="stoneD", rock_l="stoneL", wall="stoneL",
                   wall_d="stoneM", wall_l="stoneL", metal="steel",
                   metal_d="steelD", metal_l="steelL", flags=True)
    elif lv <= 6:
        cfg.update(tier=2, rock="ironD", rock_l="stoneM", wall="stoneM",
                   wall_d="stoneD", metal="steel", metal_d="steelD",
                   metal_l="steelL", trim="steel", trim_l="steelL",
                   flags=True, turrets=4)
    elif lv <= 8:
        cfg.update(tier=3, rock="stoneD", rock_l="stoneM", wall="stoneM",
                   wall_d="stoneD", metal="goldD", metal_d="bronzeD",
                   metal_l="goldL", trim="gold", trim_l="goldL",
                   roof="#f6c945", roof_l="#ffe48f", roof_d="#c48f1c",
                   flags=True, gold=True, turrets=4)
    else:
        cfg.update(tier=4, rock="obsidianD", rock_l="obsidianL", wall="obsidian",
                   wall_d="obsidianD", wall_l="obsidianL", metal="goldD",
                   metal_d="bronzeD", metal_l="goldL", trim="gold", trim_l="goldL",
                   roof="#c48f1c", roof_l="#f6c945", roof_d="#8a5f10",
                   flags=True, gold=True, crystal=True, turrets=4)
    return cfg


def build_rock(cfg):
    p = []
    T.cube(p, (2.60, 2.60, ROCK_H), (0, 0, ROCK_H / 2), bevel=0.10, mat=cfg["rock"])
    T.cube(p, (2.36, 2.36, 0.16), (0, 0, ROCK_H + 0.04), bevel=0.05, mat=cfg["rock_l"])
    for sx, sy, r in ((1, 1, 0.34), (-1, 1, 0.30), (1, -1, 0.28), (-1, -1, 0.32)):
        T.ico(p, r, (sx * 1.22, sy * 1.22, 0.22), sub=1, mat=cfg["rock_l"],
              scale=(1.0, 1.0, 0.7))
    return T.join(p, "SNC_rock")


def build_walls(cfg):
    p = []
    z0 = ROCK_H + 0.08
    w = 2.16
    T.cube(p, (w, w, WALL_H), (0, 0, z0 + WALL_H / 2), bevel=0.020, mat=cfg["wall"])
    for i in range(1, 3):
        T.cube(p, (w + 0.015, w + 0.015, 0.025), (0, 0, z0 + WALL_H * i / 3),
               bevel=0.004, mat=cfg["wall_d"])
    # crenellations on all four sides
    for sx, sy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        for i in range(4):
            t = -0.75 + i * 0.50
            if sx:
                T.cube(p, (0.14, 0.26, 0.20), (sx * (w / 2 - 0.02), t, z0 + WALL_H + 0.08),
                       bevel=0.008, mat=cfg["wall_l"])
            else:
                T.cube(p, (0.26, 0.14, 0.20), (t, sy * (w / 2 - 0.02), z0 + WALL_H + 0.08),
                       bevel=0.008, mat=cfg["wall_l"])
    # gate on +X (right-down face)
    gz = z0 + 0.34
    T.cube(p, (0.09, 0.62, 0.62), (w / 2 + 0.02, 0, gz), bevel=0.010, mat="hole")
    T.cube(p, (0.05, 0.74, 0.72), (w / 2 + 0.05, 0, gz + 0.02), bevel=0.014,
           mat=cfg["trim"])
    T.cyl(p, 0.34, 0.10, (w / 2 + 0.01, 0, gz + 0.34), rot=(0, math.pi / 2, 0),
          verts=12, mat=cfg["trim"])
    # keep
    kz = z0 + WALL_H
    T.cube(p, (KEEP_W, KEEP_W, 1.05), (0.10, -0.10, kz + 0.52), bevel=0.022,
           mat=cfg["wall_d"])
    for sy in (-1, 1):
        T.cube(p, (KEEP_W + 0.10, 0.13, 0.09), (0.10, -0.10 + sy * KEEP_W / 2, kz + 1.05),
               bevel=0.008, mat=cfg["wall_l"])
    for sx in (-1, 1):
        T.cube(p, (0.13, KEEP_W + 0.10, 0.09), (0.10 + sx * KEEP_W / 2, -0.10, kz + 1.05),
               bevel=0.008, mat=cfg["wall_l"])
    T.cone(p, 0.82, 0.06, 0.52, (0.10, -0.10, kz + 1.32), rot=(0, 0, math.pi / 4),
           verts=4, mat="roof")
    # keep windows
    for zz in (kz + 0.55, kz + 0.85):
        T.cube(p, (0.08, 0.20, 0.22), (0.10 + KEEP_W / 2, -0.10, zz), bevel=0.004,
               mat="hole")
    # corner turrets
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        tx, ty = sx * 1.02, sy * 1.02
        T.cyl(p, 0.27, 1.28, (tx, ty, z0 + 0.64), verts=12, mat=cfg["wall_d"],
              bevel=0.014)
        T.cyl(p, 0.31, 0.08, (tx, ty, z0 + 1.28), verts=12, mat=cfg["trim"],
              bevel=0.008)
        T.cone(p, 0.34, 0.0, 0.46, (tx, ty, z0 + 1.55), verts=12, mat="roof")
        T.ico(p, 0.035, (tx, ty, z0 + 1.80), sub=1, mat=cfg["metal_l"])
        if cfg["flags"]:
            T.cyl(p, 0.018, 0.34, (tx, ty, z0 + 1.94), verts=6, mat=cfg["metal"])
            T.cube(p, (0.22, 0.015, 0.14), (tx + 0.11, ty, z0 + 2.02), bevel=0.002,
                   mat=cfg["roof_l"])
    # airship mooring mast + perron on the back corner
    mx, my = -1.05, -1.05
    T.cube(p, (0.62, 0.62, 0.14), (mx, my, z0 + 0.07), bevel=0.012, mat=cfg["trim"])
    T.cyl(p, 0.075, 1.85, (mx, my, z0 + 0.95), verts=10, mat=cfg["metal"], bevel=0.008)
    T.ico(p, 0.07, (mx, my, z0 + 1.90), sub=1, mat=cfg["metal_l"])
    T.cube(p, (0.05, 0.05, 0.34), (mx, my, z0 + 1.62), rot=(0, 0.5, 0), bevel=0.004,
           mat=cfg["metal_d"])
    if cfg["crystal"]:
        T.cone(p, 0.06, 0.0, 0.24, (0.10, -0.10, kz + 1.72), verts=5, mat="crystal")
        T.ico(p, 0.03, (0.10, -0.10, kz + 1.86), sub=1, mat="crystalL")
    return T.join(p, "SNC_walls")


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

    rock = build_rock(cfg)
    walls = build_walls(cfg)
    for ob in (rock, walls):
        T.origin_to_world(ob)

    root = bpy.data.objects.new("SNC_root", None)
    coll.objects.link(root)
    for ob in (rock, walls):
        ob.parent = root
        T.outline_of(coll, ob, 0.032).parent = root
    root.scale = (cfg["K"], cfg["K"], cfg["K"])
    return {"root": root, "K": cfg["K"], "cfg": cfg}
