"""
SkyNew training_yard / training yard — 3x3, 10 levels, one view.

An open yard: timber shed with a gable roof and a door at the back, a fence,
training dummies, a weapon rack with a sword and shield, a flag and crates.
No pad (the yard is the ground the game draws).

Tiers: 1-2 timber, 3-4 stone, 5-6 iron, 7-8 gold, 9-10 obsidian + crystal.

Usage: training_yard_model.build(level, coll)
"""

import bpy
import math

import template_scene as T

WALL_H = 0.62


def level_scale(level):
    return 0.850 + 0.022 * (level - 1)     # 0.85 .. 1.05


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv), "tier": 0,
        "wall": "wood", "wall_d": "woodD", "wall_l": "woodL",
        "roof": "#b54836", "roof_l": "#e4674e", "roof_d": "#8a3324",
        "wood": "woodD", "wood_l": "wood",
        "metal": "iron", "metal_d": "ironD", "metal_l": "ironL",
        "trim": "woodD", "trim_l": "wood",
        "dummies": 2, "crates": 0, "gold": False, "elite": False,
    }
    if lv <= 2:
        pass
    elif lv <= 4:
        cfg.update(tier=1, wall="woodD", wall_d="woodDD", wall_l="wood",
                   metal="stoneD", trim="stoneD", trim_l="stoneM", dummies=3)
    elif lv <= 6:
        cfg.update(tier=2, wall="stoneM", wall_d="stoneD", wall_l="stoneL",
                   roof="#9c3f2e", roof_l="#c2593f", roof_d="#6f2a1e",
                   metal="steel", metal_d="steelD", metal_l="steelL",
                   trim="gun", trim_l="gunL", dummies=3, crates=1)
    elif lv <= 8:
        cfg.update(tier=3, wall="stoneM", wall_d="stoneD", wall_l="stoneL",
                   roof="#c48f1c", roof_l="#f6c945", roof_d="#8a5f10",
                   metal="goldD", metal_d="bronzeD", metal_l="goldL",
                   trim="gold", trim_l="goldL", dummies=4, crates=2, gold=True)
    else:
        cfg.update(tier=4, wall="obsidian", wall_d="obsidianD", wall_l="obsidianL",
                   roof="#c48f1c", roof_l="#f6c945", roof_d="#8a5f10",
                   metal="goldD", metal_d="bronzeD", metal_l="goldL",
                   trim="gold", trim_l="goldL", dummies=4, crates=2,
                   gold=True, elite=True)
    return cfg


def build_shed(cfg):
    p = []
    x, y = -0.34, -0.44
    w, d = 1.24, 0.92
    T.cube(p, (w, d, WALL_H), (x, y, WALL_H / 2 + 0.02), bevel=0.020, mat=cfg["wall"])
    for gz in (0.16, 0.34, 0.50):
        T.cube(p, (w + 0.02, d + 0.02, 0.02), (x, y, gz), bevel=0.003, mat=cfg["wall_d"])
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        T.cube(p, (0.09, 0.09, WALL_H + 0.04), (x + sx * (w / 2 - 0.04),
                                               y + sy * (d / 2 - 0.04), WALL_H / 2),
               bevel=0.008, mat=cfg["wall_d"])
    # door on +Y
    T.cube(p, (0.30, 0.05, 0.44), (x + 0.18, y + d / 2 + 0.01, 0.24), bevel=0.008,
           mat="hole")
    T.cube(p, (0.36, 0.04, 0.50), (x + 0.18, y + d / 2 + 0.035, 0.25), bevel=0.010,
           mat=cfg["trim"])
    # window on +X
    T.cube(p, (0.04, 0.24, 0.20), (x + w / 2 + 0.01, y - 0.10, 0.40), bevel=0.005,
           mat="hole")
    T.cube(p, (0.03, 0.30, 0.26), (x + w / 2 + 0.025, y - 0.10, 0.40), bevel=0.006,
           mat=cfg["trim"])
    # gable roof
    for sy, mat in ((1, "roofL"), (-1, "roofD")):
        T.cube(p, (w + 0.22, d * 0.62, 0.07), (x, y + sy * d * 0.24, WALL_H + 0.20),
               rot=(-sy * math.radians(34), 0, 0), bevel=0.010, mat=mat)
    T.cube(p, (w + 0.24, 0.08, 0.06), (x, y, WALL_H + 0.40), bevel=0.005, mat="roofD")
    if cfg["elite"]:
        T.cone(p, 0.05, 0.0, 0.16, (x, y, WALL_H + 0.52), verts=5, mat="crystal")
    return T.join(p, "SNK_shed")


def build_yard(cfg):
    p = []
    # fence along +Y and +X
    for i in range(4):
        px = -1.05 + i * 0.68
        T.cube(p, (0.10, 0.10, 0.52), (px, 1.10, 0.28), bevel=0.010, mat=cfg["wood"])
        T.ico(p, 0.045, (px, 1.10, 0.55), sub=1, mat=cfg["wood_l"])
    for i in range(3):
        py = 0.72 - i * 0.66
        T.cube(p, (0.10, 0.10, 0.52), (1.10, py, 0.28), bevel=0.010, mat=cfg["wood"])
    for zz in (0.20, 0.40):
        T.cube(p, (2.34, 0.06, 0.07), (0.02, 1.10, zz), bevel=0.006, mat=cfg["wood_l"])
        T.cube(p, (0.06, 1.50, 0.07), (1.10, 0.32, zz), bevel=0.006, mat=cfg["wood_l"])
    # training dummies
    for i in range(cfg["dummies"]):
        dx = -0.35 + (i % 2) * 0.55
        dy = 0.62 + (i // 2) * 0.34
        T.cyl(p, 0.035, 0.72, (dx, dy, 0.38), verts=8, mat=cfg["wood"])
        T.cube(p, (0.42, 0.06, 0.06), (dx, dy, 0.60), bevel=0.006, mat=cfg["wood_l"])
        T.ico(p, 0.10, (dx, dy, 0.78), sub=1, mat=cfg["metal_d"], scale=(1, 1, 0.9))
        T.torus(p, 0.115, 0.020, (dx, dy, 0.66), maj=10, mino=5, mat=cfg["metal"])
    # weapon rack with a sword and a shield
    rx, ry = -0.95, 0.30
    for sy in (-0.18, 0.18):
        T.cube(p, (0.07, 0.07, 0.60), (rx, ry + sy, 0.32), bevel=0.006, mat=cfg["wood"])
    T.cube(p, (0.08, 0.50, 0.07), (rx, ry, 0.58), bevel=0.006, mat=cfg["wood_l"])
    T.cube(p, (0.05, 0.05, 0.44), (rx, ry - 0.10, 0.44), rot=(0, 0.12, 0), bevel=0.006,
           mat=cfg["metal_l"])
    T.cube(p, (0.16, 0.04, 0.05), (rx, ry - 0.10, 0.62), bevel=0.004, mat=cfg["metal_d"])
    T.cyl(p, 0.13, 0.04, (rx + 0.08, ry + 0.12, 0.42), rot=(0, math.pi / 2, 0),
          verts=10, mat=cfg["metal"], bevel=0.006)
    T.ico(p, 0.05, (rx + 0.10, ry + 0.12, 0.42), sub=1, mat=cfg["trim_l"])
    # flag pole
    T.cyl(p, 0.026, 1.30, (0.92, -0.86, 0.65), verts=8, mat=cfg["metal"])
    T.cube(p, (0.30, 0.02, 0.18), (1.08, -0.86, 1.12), bevel=0.003, mat="roofL")
    T.ico(p, 0.030, (0.92, -0.86, 1.32), sub=1, mat=cfg["trim_l"])
    # crates
    for i in range(cfg["crates"]):
        cx = 0.62 + i * 0.34
        T.cube(p, (0.30, 0.30, 0.26), (cx, -0.62, 0.15), rot=(0, 0, 0.2 * i), bevel=0.010,
               mat=cfg["wood_l"])
    return T.join(p, "SNK_yard")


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

    shed = build_shed(cfg)
    yard = build_yard(cfg)
    for ob in (shed, yard):
        T.origin_to_world(ob)

    root = bpy.data.objects.new("SNK_root", None)
    coll.objects.link(root)
    for ob in (shed, yard):
        ob.parent = root
        T.outline_of(coll, ob, 0.030).parent = root
    root.scale = (cfg["K"], cfg["K"], cfg["K"])
    return {"root": root, "K": cfg["K"], "cfg": cfg}
