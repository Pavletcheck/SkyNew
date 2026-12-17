"""
SkyNew hidden lightning_rod — 2x2, 10 levels, one view.

A coil tower: metal/stone base, vertical winding with rings, a discharge ball,
electric arcs, crystals on high levels. No pad.

Tiers: iron -> steel -> gold -> obsidian + crystal.

Usage: lightning_rod_model.build(level, coll)
"""

import bpy
import math

import template_scene as T


def level_scale(level):
    return 1.150 + 0.045 * (level - 1)     # 1.15 .. 1.555


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv), "tier": 0,
        "base": "stoneD", "base_l": "stoneM",
        "coil": "iron", "coil_d": "ironD", "coil_l": "ironL",
        "ring": "bronze", "ring_d": "bronzeD",
        "ball": "steelL", "arc": "crystal", "crystal": False,
    }
    if lv <= 2:
        pass
    elif lv <= 4:
        cfg.update(tier=1, base="stoneM", base_l="stoneL", coil="steel",
                   coil_d="steelD", coil_l="steelL", ring="bronze", ring_d="bronzeD")
    elif lv <= 6:
        cfg.update(tier=2, base="stoneM", base_l="stoneL", coil="steel",
                   coil_d="steelD", coil_l="steelL", ring="steel", ring_d="steelD",
                   ball="crystalL")
    elif lv <= 8:
        cfg.update(tier=3, base="stoneD", base_l="stoneM", coil="goldD",
                   coil_d="bronzeD", coil_l="goldL", ring="gold", ring_d="goldD",
                   ball="crystalL")
    else:
        cfg.update(tier=4, base="obsidianD", base_l="obsidianL", coil="obsidian",
                   coil_d="obsidianD", coil_l="obsidianL", ring="gold", ring_d="goldD",
                   ball="crystalL", crystal=True)
    return cfg


def build_hidden(cfg):
    p = []
    # low mound / hatch cover
    T.cyl(p, 0.62, 0.10, (0, 0, 0.05), verts=10, mat=cfg["base"], bevel=0.020)
    T.ico(p, 0.52, (0, 0, 0.10), sub=2, mat=cfg["base_l"], scale=(1.0, 1.0, 0.34))
    T.torus(p, 0.40, 0.032, (0, 0, 0.20), maj=18, mino=6, mat=cfg["ring"])
    T.cyl(p, 0.34, 0.06, (0, 0, 0.19), verts=10, mat=cfg["coil_d"], bevel=0.008)
    T.cube(p, (0.46, 0.10, 0.06), (0.02, 0, 0.24), rot=(0, 0, 0.35), bevel=0.006,
           mat=cfg["coil"])
    # barely visible tip
    T.cyl(p, 0.035, 0.14, (0, 0, 0.28), verts=8, mat=cfg["ring"])
    T.ico(p, 0.042, (0, 0, 0.36), sub=2, mat="crystalL")
    # sparks
    for i in range(3):
        a = i * 2.1 + 0.4
        T.ico(p, 0.026, (math.cos(a) * 0.34, math.sin(a) * 0.34, 0.30 + 0.05 * i),
              sub=1, mat="crystalL")
    T.cube(p, (0.10, 0.04, 0.04), (0.16, 0.18, 0.30), rot=(0, 0, 0.6), bevel=0.003,
           mat="crystal")
    return T.join(p, "SNT_TESLA_hidden")


def build(level, coll, hidden=False):
    cfg = level_config(level)
    T.build_materials([
        "wood", "woodL", "woodD", "iron", "ironD", "ironL",
        "steel", "steelD", "steelL", "gun", "gunD", "gunL",
        "gold", "goldL", "goldD", "bronze", "bronzeD",
        "stone", "stoneM", "stoneD", "stoneL",
        "obsidian", "obsidianD", "obsidianL", "crystal", "crystalD", "crystalL",
        "hole",
    ])
    T.MAT["crystal"] = T.toon("crystal", bands=(0.92, 1.12, 1.55), stops=(0.20, 0.48))
    T.MAT["crystalL"] = T.flat("crystalL")
    T.MAT["hole"] = T.flat("hole")

    if hidden:
        obj = build_hidden(cfg)
        T.origin_to_world(obj)
        root = bpy.data.objects.new("SNT_TESLA_root", None)
        coll.objects.link(root)
        obj.parent = root
        T.outline_of(coll, obj, 0.026).parent = root
        root.scale = (cfg["K"], cfg["K"], cfg["K"])
        return {"root": root, "K": cfg["K"], "cfg": cfg}

    p = []
    # base
    T.cyl(p, 0.72, 0.12, (0, 0, 0.06), verts=8, mat=cfg["base"], bevel=0.016)
    T.cyl(p, 0.60, 0.16, (0, 0, 0.20), verts=8, mat=cfg["base_l"], bevel=0.014)
    T.cyl(p, 0.46, 0.08, (0, 0, 0.32), verts=8, mat=cfg["coil_d"], bevel=0.010)
    for i in range(6):
        a = i * math.tau / 6 + math.pi / 6
        T.ico(p, 0.026, (math.cos(a) * 0.62, math.sin(a) * 0.62, 0.16), sub=1,
              mat=cfg["coil_l"])
    # coil shaft + windings
    T.cyl(p, 0.19, 1.02, (0, 0, 0.86), verts=12, mat=cfg["coil"], bevel=0.010)
    for i in range(4):
        T.torus(p, 0.235, 0.030, (0, 0, 0.55 + i * 0.24), maj=16, mino=6,
                mat=cfg["ring"])
    # discharge ball + tip
    T.ico(p, 0.235, (0, 0, 1.46), sub=3, mat=cfg["ball"], scale=(1, 1, 1.05))
    T.cyl(p, 0.045, 0.16, (0, 0, 1.64), verts=8, mat=cfg["ring"])
    T.ico(p, 0.055, (0, 0, 1.73), sub=2, mat="crystalL")
    # arcs
    for i in range(4):
        a = i * math.pi / 2 + 0.35
        for k in range(3):
            r = 0.26 + k * 0.11
            z = 1.46 + (0.16 if k % 2 == 0 else -0.10) + 0.05 * k
            T.cube(p, (0.075, 0.045, 0.045), (math.cos(a) * r, math.sin(a) * r, z),
                   rot=(0, 0, a + (0.4 if k % 2 else -0.4)), bevel=0.004, mat=cfg["arc"])
    if cfg["crystal"]:
        for i in range(4):
            a = i * math.tau / 4 + 0.4
            T.cone(p, 0.055, 0.0, 0.20, (math.cos(a) * 0.30, math.sin(a) * 0.30, 1.52),
                   rot=(0.4 * math.sin(a), 0.4 * math.cos(a), 0), verts=4, mat="crystal")
        T.torus(p, 0.30, 0.022, (0, 0, 1.46), rot=(0, 0, 0), maj=14, mino=5,
                mat="crystalL")
    obj = T.join(p, "SNT_TESLA")
    T.origin_to_world(obj)

    root = bpy.data.objects.new("SNT_TESLA_root", None)
    coll.objects.link(root)
    obj.parent = root
    T.outline_of(coll, obj, 0.028).parent = root
    root.scale = (cfg["K"], cfg["K"], cfg["K"])
    return {"root": root, "K": cfg["K"], "cfg": cfg}
