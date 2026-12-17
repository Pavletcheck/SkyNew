"""
SkyNew charoplet tower — 3x3, 10 levels, one view (crystal is static).

A tall tapered tower on a rock root: balcony, glowing windows, a crystal orb on
a spire, floating stones around it at high levels. No pad.

Tiers: timber/stone -> steel -> gold -> obsidian + crystal.

Usage: charoplet_model.build(level, coll)
"""

import bpy
import math

import template_scene as T

BASE_H = 0.42
TOWER_H = 2.35


def level_scale(level):
    return 1.000 + 0.036 * (level - 1)     # 1.00 .. 1.324


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv), "tier": 0,
        "base": "stoneD", "base_l": "stoneM",
        "wall": "stoneM", "wall_d": "stoneD", "wall_l": "stoneL",
        "trim": "woodD", "trim_l": "wood",
        "metal": "iron", "metal_d": "ironD", "metal_l": "ironL",
        "roof": "#b54836", "roof_l": "#e4674e", "roof_d": "#8a3324",
        "orb": "crystal", "orb_l": "crystalL", "orb_d": "crystalD",
        "balcony": lv >= 3, "floaters": lv >= 8, "spikes": lv >= 9,
        "tower_h": TOWER_H + (0.08 if lv >= 5 else 0.0) + (0.12 if lv >= 8 else 0.0),
    }
    if lv <= 2:
        cfg.update(tier=0, base="stoneD", wall="stoneM", trim="woodD", trim_l="wood")
    elif lv <= 4:
        cfg.update(tier=1, base="stoneD", base_l="stoneL", wall="stoneL",
                   wall_d="stoneM", trim="stoneD", trim_l="stone", metal="steel",
                   metal_d="steelD", metal_l="steelL")
    elif lv <= 6:
        cfg.update(tier=2, base="ironD", base_l="steelL", wall="stoneM",
                   wall_d="stoneD", trim="steel", trim_l="steelL", metal="steel",
                   metal_d="steelD", metal_l="steelL", roof="#9c3f2e",
                   roof_l="#c2593f", roof_d="#6f2a1e")
    elif lv <= 8:
        cfg.update(tier=3, base="stoneD", base_l="stoneM", wall="stoneM",
                   wall_d="stoneD", trim="gold", trim_l="goldL", metal="goldD",
                   metal_d="bronzeD", metal_l="goldL", roof="#f6c945",
                   roof_l="#ffe48f", roof_d="#c48f1c")
    else:
        cfg.update(tier=4, base="obsidianD", base_l="obsidianL", wall="obsidian",
                   wall_d="obsidianD", wall_l="obsidianL", trim="gold",
                   trim_l="goldL", metal="goldD", metal_d="bronzeD",
                   metal_l="goldL", roof="#c48f1c", roof_l="#f6c945",
                   roof_d="#8a5f10")
    if lv >= 9:
        cfg["orb"] = "crystal"
        cfg["orb_l"] = "crystalL"
    return cfg


def build_root(cfg):
    p = []
    T.cyl(p, 0.92, 0.16, (0, 0, 0.08), verts=8, mat=cfg["base"], bevel=0.020)
    T.cyl(p, 0.80, 0.16, (0, 0, 0.22), verts=8, mat=cfg["base_l"], bevel=0.020)
    for i in range(4):
        a = i * math.pi / 2 + 0.6
        T.ico(p, 0.18, (math.cos(a) * 0.78, math.sin(a) * 0.78, 0.12), sub=1,
              mat=cfg["base_l"], scale=(1, 1, 0.7))
    return T.join(p, "SNW_root")


def build_tower(cfg):
    p = []
    z = BASE_H
    h = cfg["tower_h"]
    # tapered shaft in three bands
    r0, r1 = 0.60, 0.40
    bands = 4
    for i in range(bands):
        f0 = i / bands
        f1 = (i + 1) / bands
        ra = r0 + (r1 - r0) * f0
        rb = r0 + (r1 - r0) * f1
        T.cyl(p, (ra + rb) / 2, h / bands, (0, 0, z + h * (f0 + f1) / 2), verts=12,
              mat=cfg["wall"], bevel=0.014)
        T.cyl(p, ra * 1.06, 0.05, (0, 0, z + h * f0), verts=12, mat=cfg["trim"],
              bevel=0.006)
    # windows on the +X face
    for f in (0.28, 0.52, 0.76):
        T.cube(p, (0.06, 0.20, 0.26), (0.40, 0, z + h * f), bevel=0.004, mat="hole")
        T.cube(p, (0.04, 0.26, 0.32), (0.43, 0, z + h * f), bevel=0.006,
               mat=cfg["trim_l"])
    # balcony
    if cfg["balcony"]:
        bz = z + h * 0.60
        T.cyl(p, 0.80, 0.07, (0, 0, bz), verts=12, mat=cfg["trim"], bevel=0.008)
        for i in range(8):
            a = i * math.tau / 8
            T.cube(p, (0.05, 0.05, 0.20), (math.cos(a) * 0.72, math.sin(a) * 0.72,
                                           bz + 0.12), bevel=0.004, mat=cfg["metal_d"])
        T.torus(p, 0.74, 0.022, (0, 0, bz + 0.22), maj=16, mino=5, mat=cfg["metal"])
    # crown: platform + crystal orb
    top = z + h
    T.cyl(p, 0.48, 0.09, (0, 0, top + 0.04), verts=12, mat=cfg["trim"], bevel=0.008)
    T.cyl(p, 0.30, 0.10, (0, 0, top + 0.13), verts=12, mat=cfg["metal_d"], bevel=0.008)
    T.ico(p, 0.36, (0, 0, top + 0.50), sub=2, mat=cfg["orb"], scale=(1, 1, 1.05))
    T.ico(p, 0.15, (0, 0, top + 0.62), sub=2, mat=cfg["orb_l"], scale=(1, 1, 1))
    T.torus(p, 0.40, 0.028, (0, 0, top + 0.50), rot=(math.radians(90), 0, 0), maj=16,
            mino=5, mat=cfg["orb_l"])
    if cfg["spikes"]:
        for i in range(4):
            a = i * math.pi / 2 + 0.4
            T.cone(p, 0.050, 0.0, 0.26, (math.cos(a) * 0.28, math.sin(a) * 0.28,
                                        top + 0.44), rot=(0.5 * math.sin(a), 0.5 * math.cos(a), 0),
                   verts=4, mat="crystal")
    # floating stones
    if cfg["floaters"]:
        for i in range(5):
            a = i * math.tau / 5 + 0.3
            rr = 0.72
            T.ico(p, 0.10, (math.cos(a) * rr, math.sin(a) * rr * 0.9,
                            top + 0.36 + 0.14 * math.sin(i * 1.7)), sub=1,
                  mat=cfg["base_l"], scale=(1, 1, 0.8))
    return T.join(p, "SNW_tower")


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
    T.MAT["crystal"] = T.toon("crystal", bands=(0.88, 1.06, 1.45), stops=(0.22, 0.5))
    T.MAT["crystalL"] = T.flat("crystalL")
    T.MAT["hole"] = T.flat("hole")

    root_ob = build_root(cfg)
    tower = build_tower(cfg)
    for ob in (root_ob, tower):
        T.origin_to_world(ob)

    root = bpy.data.objects.new("SNW_root_obj", None)
    coll.objects.link(root)
    for ob in (root_ob, tower):
        ob.parent = root
        T.outline_of(coll, ob, 0.030).parent = root
    root.scale = (cfg["K"], cfg["K"], cfg["K"])
    return {"root": root, "K": cfg["K"], "cfg": cfg}
