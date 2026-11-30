"""
SkyNew bomb tower — 3x3, 10 levels, one view (the bomb is static).

A squat catapult tower: stone/timber base, a short cradle arm holding a big
bomb with a burning fuse, spare bombs beside it. No pad.

Tiers: wood -> stone -> iron -> gold -> obsidian + crystal.

Usage: bombtower_model.build(level, coll)
"""

import bpy
import math

import template_scene as T

BASE_H = 0.42


def level_scale(level):
    return 1.100 + 0.047 * (level - 1)     # 1.10 .. 1.523


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv), "tier": 0,
        "base": "stoneD", "base_l": "stoneM", "base_d": "ironD",
        "wood": "woodD", "wood_l": "wood", "wood_d": "woodDD",
        "metal": "iron", "metal_d": "ironD", "metal_l": "ironL",
        "bomb": "#3b4352", "bomb_l": "steelL", "fuse": "woodL",
        "trim": "woodD", "trim_l": "wood", "crystal": False,
    }
    if lv <= 2:
        pass
    elif lv <= 4:
        cfg.update(tier=1, base="stoneM", base_l="stoneL", wood="woodD",
                   wood_l="wood", metal="stoneD", metal_d="stoneM",
                   trim="stoneD", trim_l="stoneM")
    elif lv <= 6:
        cfg.update(tier=2, base="ironD", base_l="stoneM", wood="gun", wood_l="gunL",
                   wood_d="gunD", metal="steel", metal_d="steelD", metal_l="steelL",
                   trim="steel", trim_l="steelL")
    elif lv <= 8:
        cfg.update(tier=3, base="stoneD", base_l="stoneM", wood="woodDD",
                   wood_l="woodD", metal="bronze", metal_d="bronzeD", metal_l="goldL",
                   trim="gold", trim_l="goldL", bomb_l="goldL")
    else:
        cfg.update(tier=4, base="obsidianD", base_l="obsidianL", wood="obsidian",
                   wood_l="obsidianL", wood_d="obsidianD", metal="goldD",
                   metal_d="bronzeD", metal_l="goldL", trim="gold", trim_l="goldL",
                   bomb_l="crystalL", crystal=True)
    return cfg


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
    T.MAT["crystal"] = T.toon("crystal", bands=(0.90, 1.10, 1.50), stops=(0.22, 0.5))
    T.MAT["crystalL"] = T.flat("crystalL")
    T.MAT["hole"] = T.flat("hole")
    T.MAT["bomb"] = T.toon("#3b4352", name="bomb_body")
    T.MAT["bomb_l"] = T.toon("#566074", name="bomb_hi")

    p = []
    # squat platform (part of the building)
    T.cyl(p, 1.00, 0.14, (0, 0, 0.07), verts=8, mat=cfg["base_d"], bevel=0.018)
    T.cyl(p, 0.94, 0.18, (0, 0, 0.23), verts=8, mat=cfg["base"], bevel=0.020)
    T.cyl(p, 0.82, 0.08, (0, 0, 0.37), verts=8, mat=cfg["base_l"], bevel=0.012)
    T.cyl(p, 0.90, 0.04, (0, 0, 0.31), verts=8, mat=cfg["trim"], bevel=0.006)
    for i in range(8):
        a = i * math.tau / 8 + math.pi / 8
        T.ico(p, 0.026, (math.cos(a) * 0.86, math.sin(a) * 0.86, 0.30), sub=1,
              mat=cfg["metal_l"])
    # cradle posts + diagonal arm
    z0 = BASE_H + 0.02
    for sy in (-1, 1):
        T.cube(p, (0.16, 0.13, 0.86), (-0.12, sy * 0.30, z0 + 0.43), bevel=0.016,
               mat=cfg["wood"])
        T.cube(p, (0.20, 0.16, 0.08), (-0.12, sy * 0.30, z0 + 0.88), bevel=0.008,
               mat=cfg["metal_d"])
    T.cube(p, (0.30, 0.72, 0.12), (-0.12, 0, z0 + 0.30), bevel=0.014, mat=cfg["metal"])
    T.cube(p, (0.86, 0.16, 0.12), (0.24, 0, z0 + 0.74), rot=(0, -0.55, 0), bevel=0.014,
           mat=cfg["wood_l"])
    T.cube(p, (0.20, 0.24, 0.10), (0.60, 0, z0 + 0.92), rot=(0, -0.55, 0), bevel=0.010,
           mat=cfg["metal_d"])
    # big bomb on top
    bx, bz = 0.62, z0 + 1.16
    T.sphere(p, 0.34, (bx, 0, bz), seg=20, ring=12, mat="bomb")
    T.torus(p, 0.32, 0.030, (bx, 0, bz), rot=(0, math.pi / 2, 0), maj=18, mino=6,
            mat=cfg["bomb_l"])
    T.cyl(p, 0.07, 0.10, (bx, 0, bz + 0.33), verts=10, mat=cfg["bomb_l"])
    T.cyl(p, 0.028, 0.24, (bx + 0.06, 0, bz + 0.46), rot=(0, 0.4, 0), verts=6,
          mat=cfg["fuse"])
    T.ico(p, 0.04, (bx + 0.12, 0, bz + 0.56), sub=1, mat="crystalL")
    # spare bombs beside the platform
    for i, (sx, sy, r) in enumerate(((0.62, 0.62, 0.13), (0.46, 0.78, 0.11),
                                      (0.78, 0.40, 0.12))):
        T.sphere(p, r, (sx, sy, r + 0.02), seg=14, ring=9, mat="bomb")
        T.ico(p, 0.014, (sx - r * 0.3, sy - r * 0.3, r * 1.7), sub=1,
              mat=cfg["bomb_l"])
    if cfg["crystal"]:
        T.cone(p, 0.06, 0.0, 0.22, (-0.42, 0, z0 + 1.02), verts=5, mat="crystal")
        T.torus(p, 0.34, 0.020, (bx, 0, bz), maj=16, mino=5, mat="crystalL")
    obj = T.join(p, "SNBT_tower")
    T.origin_to_world(obj)

    root = bpy.data.objects.new("SNBT_root", None)
    coll.objects.link(root)
    obj.parent = root
    T.outline_of(coll, obj, 0.030).parent = root
    root.scale = (cfg["K"], cfg["K"], cfg["K"])
    return {"root": root, "K": cfg["K"], "cfg": cfg}
