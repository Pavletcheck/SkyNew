"""
SkyNew ballista (ballista) — 3x3, 10 levels, 16 turret angles.

A siege ballista on a rotating platform: timber/steel stock, two bow arms, a
thick bolt, a winch. Gold, a spare bolt and crystals arrive with the levels.
No pad.

Tiers: timber -> steel -> gold -> obsidian + crystal.

Usage: ballista_model.build(level, coll) + set_angle(rig, deg)
"""

import bpy
import math

import template_scene as T

BASE_H = 0.36
STOCK_Z = 0.78
MUZZLE_LOCAL = T.Vector((1.02, 0.0, STOCK_Z + 0.06))


def level_scale(level):
    return 0.980 + 0.038 * (level - 1)     # 0.98 .. 1.322


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv), "tier": 0,
        "base": "woodD", "base_l": "wood", "base_d": "woodDD",
        "stock": "woodD", "stock_l": "wood", "stock_d": "woodDD",
        "metal": "iron", "metal_d": "ironD", "metal_l": "ironL",
        "trim": "iron", "trim_l": "ironL",
        "bolt": "wood", "gold": False, "crystal": False,
    }
    if lv <= 2:
        pass
    elif lv <= 4:
        cfg.update(tier=1, base="woodD", base_l="wood", stock="woodD",
                   stock_l="wood", metal="steel", metal_d="steelD",
                   metal_l="steelL", trim="steel", trim_l="steelL")
    elif lv <= 6:
        cfg.update(tier=2, base="stoneD", base_l="stoneM", base_d="ironD",
                   stock="gun", stock_l="gunL", stock_d="gunD", metal="steel",
                   metal_d="steelD", metal_l="steelL", trim="steel", trim_l="steelL")
    elif lv <= 8:
        cfg.update(tier=3, base="stoneD", base_l="stoneM", stock="woodDD",
                   stock_l="woodD", metal="bronze", metal_d="bronzeD",
                   metal_l="goldL", trim="gold", trim_l="goldL", gold=True)
    else:
        cfg.update(tier=4, base="obsidianD", base_l="obsidianL", base_d="goldD",
                   stock="obsidian", stock_l="obsidianL", stock_d="obsidianD",
                   metal="goldD", metal_d="bronzeD", metal_l="goldL",
                   trim="gold", trim_l="goldL", gold=True, crystal=True)
    return cfg


def build_base(cfg):
    p = []
    T.cyl(p, 1.02, 0.14, (0, 0, 0.07), verts=8, mat=cfg["base_d"], bevel=0.016)
    T.cyl(p, 0.94, 0.16, (0, 0, 0.22), verts=8, mat=cfg["base"], bevel=0.018)
    T.cyl(p, 0.82, 0.08, (0, 0, 0.34), verts=8, mat=cfg["base_l"], bevel=0.012)
    T.cyl(p, 0.88, 0.05, (0, 0, 0.28), verts=8, mat=cfg["trim"], bevel=0.006)
    for i in range(8):
        a = i * math.tau / 8 + math.pi / 8
        T.ico(p, 0.026, (math.cos(a) * 0.84, math.sin(a) * 0.84, 0.30), sub=1,
              mat=cfg["metal_l"])
    return T.join(p, "SNX_base")


def build_turret(cfg):
    p = []
    z = STOCK_Z
    # turntable
    T.cyl(p, 0.66, 0.09, (0, 0, BASE_H + 0.06), verts=20, mat=cfg["metal_d"],
          bevel=0.010)
    T.cyl(p, 0.56, 0.08, (0, 0, BASE_H + 0.14), verts=20, mat=cfg["stock_d"],
          bevel=0.010)
    T.torus(p, 0.60, 0.024, (0, 0, BASE_H + 0.11), maj=20, mino=6, mat=cfg["trim"])
    # stock
    T.cube(p, (1.90, 0.22, 0.18), (0.18, 0, z), bevel=0.030, mat=cfg["stock"])
    T.cube(p, (0.50, 0.34, 0.16), (-0.72, 0, z + 0.01), bevel=0.020, mat=cfg["stock_d"])
    # bow mount + arms
    T.cyl(p, 0.13, 0.30, (0.70, 0, z), rot=(math.pi / 2, 0, 0), verts=12, mat=cfg["metal"],
          bevel=0.010)
    ang = math.radians(36)
    for sy in (-1, 1):
        L = 0.86
        cx = 0.70 - math.sin(ang) * L * 0.5
        cy = sy * math.cos(ang) * L * 0.5
        T.cube(p, (L, 0.075, 0.10), (cx, cy, z), rot=(0, 0, -sy * ang), bevel=0.014,
               mat=cfg["metal"])
        tx = 0.70 - math.sin(ang) * L
        ty = sy * math.cos(ang) * L
        T.ico(p, 0.06, (tx, ty, z), sub=1, mat=cfg["trim"])
        T.cone(p, 0.045, 0.0, 0.12, (tx - 0.02, ty * 1.02, z),
               rot=(math.pi / 2, 0, 0), verts=6, mat=cfg["trim_l"])
    # string
    T.cyl(p, 0.016, 1.12, (0.24, 0, z + 0.02), rot=(math.pi / 2, 0, 0), verts=6,
          mat="hole")
    # thick bolt
    T.cyl(p, 0.055, 1.48, (0.36, 0, z + 0.15), rot=(0, math.pi / 2, 0), verts=8,
          mat=cfg["bolt"])
    T.cone(p, 0.10, 0.0, 0.26, (1.12, 0, z + 0.15), rot=(0, math.pi / 2, 0), verts=6,
           mat=cfg["metal_l"] if not cfg["gold"] else "goldL")
    for i in range(3):
        T.cube(p, (0.035, 0.19, 0.14), (0.22 + i * 0.18, 0, z + 0.15), bevel=0.004,
               mat=cfg["trim"])
    # spare bolt on the other side
    if cfg["gold"]:
        T.cyl(p, 0.045, 1.10, (-0.10, -0.34, z + 0.02), rot=(0, math.pi / 2, 0),
              verts=8, mat=cfg["bolt"])
    # winch
    T.cyl(p, 0.10, 0.34, (-0.78, 0, z - 0.04), rot=(math.pi / 2, 0, 0), verts=12,
          mat=cfg["metal_d"])
    T.ico(p, 0.045, (-0.94, 0, z - 0.04), sub=1, mat=cfg["trim"])
    # lever / aiming handle
    T.cube(p, (0.06, 0.06, 0.34), (-0.42, 0.24, z + 0.14), rot=(0.4, 0, 0), bevel=0.006,
           mat=cfg["metal_d"])
    if cfg["crystal"]:
        T.cone(p, 0.06, 0.0, 0.24, (-0.30, 0, z + 0.28), verts=5, mat="crystal")
        T.torus(p, 0.20, 0.020, (0.70, 0, z), rot=(0, math.pi / 2, 0), maj=14, mino=5,
                mat="crystalL")
    return T.join(p, "SNX_turret")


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

    base = build_base(cfg)
    turret = build_turret(cfg)
    for ob in (base, turret):
        T.origin_to_world(ob)

    root = bpy.data.objects.new("SNX_root", None)
    coll.objects.link(root)
    base.parent = root
    T.outline_of(coll, base, 0.030).parent = root

    rig = bpy.data.objects.new("SNX_rig", None)
    coll.objects.link(rig)
    rig.parent = root
    turret.parent = rig
    T.outline_of(coll, turret, 0.028).parent = rig
    root.scale = (cfg["K"], cfg["K"], cfg["K"])
    return {"root": root, "rig": rig, "K": cfg["K"], "cfg": cfg,
            "muzzle_local": MUZZLE_LOCAL}


def set_angle(rig, deg):
    rig.rotation_euler = (0, 0, math.radians(deg))


def muzzle_world(rig, local):
    bpy.context.view_layer.update()
    return rig.matrix_world @ local
