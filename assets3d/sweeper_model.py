"""
SkyNew air sweeper — 3x3, 10 levels, 4 propeller frames.

A tall mast on a stone base carrying a large 4-blade propeller with a protective
grill. The propeller spins (4 frames, 22.5 deg step). No pad.

Tiers: timber/stone -> steel -> gold -> obsidian + crystal.

Usage: sweeper_model.build(level, coll, spin_deg=0)
"""

import bpy
import math

import template_scene as T

BASE_H = 0.46
MAST_H = 2.55
ROTOR_R = 0.95
ROTOR_Z = 3.05


def level_scale(level):
    return 0.980 + 0.030 * (level - 1)     # 0.98 .. 1.25


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv), "tier": 0,
        "base": "stoneD", "base_l": "stoneM",
        "mast": "woodD", "mast_d": "woodDD",
        "metal": "iron", "metal_d": "ironD", "metal_l": "ironL",
        "blade": "wood", "blade_l": "woodL", "blade_d": "woodD",
        "grill": "iron", "grill_d": "ironD",
        "elite": False,
    }
    if lv <= 2:
        pass
    elif lv <= 4:
        cfg.update(tier=1, base="stone", base_l="stoneL", mast="woodD",
                   metal="steel", metal_d="steelD", metal_l="steelL",
                   blade="woodD", blade_l="wood", grill="steel", grill_d="steelD")
    elif lv <= 6:
        cfg.update(tier=2, base="ironD", base_l="steelL", mast="gun", metal="gun",
                   metal_d="gunD", metal_l="gunL", blade="gunL", blade_l="steelL",
                   blade_d="gunD", grill="gun", grill_d="gunD")
    elif lv <= 8:
        cfg.update(tier=3, base="stoneD", base_l="stoneM", mast="woodDD",
                   metal="gun", metal_d="gunD", metal_l="gunL", blade="goldD",
                   blade_l="gold", blade_d="bronzeD", grill="goldD", grill_d="bronzeD")
    else:
        cfg.update(tier=4, base="obsidianD", base_l="obsidianL", mast="obsidian",
                   metal="goldD", metal_d="bronzeD", metal_l="goldL",
                   blade="obsidianD", blade_l="goldD", blade_d="obsidian",
                   grill="goldD", grill_d="bronzeD", elite=True)
    return cfg


def build_base(cfg):
    p = []
    T.cyl(p, 1.28, 0.16, (0, 0, 0.08), verts=8, mat=cfg["base"], bevel=0.018)
    T.cyl(p, 1.11, 0.18, (0, 0, 0.26), verts=8, mat=cfg["base_l"], bevel=0.016)
    T.cyl(p, 0.95, 0.08, (0, 0, BASE_H), verts=8, mat=cfg["metal_d"], bevel=0.010)
    for i in range(6):
        a = i * math.tau / 6 + math.pi / 6
        T.ico(p, 0.028, (math.cos(a) * 1.08, math.sin(a) * 1.08, 0.20), sub=1,
              mat=cfg["metal_l"])
    return T.join(p, "SNV_base")


def build_mast(cfg):
    p = []
    T.cyl(p, 0.12, MAST_H, (0, 0, BASE_H + MAST_H / 2), verts=10, mat=cfg["mast"],
          bevel=0.010)
    for i in range(4):
        T.cyl(p, 0.16, 0.05, (0, 0, BASE_H + 0.35 + i * 0.62), verts=10,
              mat=cfg["metal_d"], bevel=0.006)
    for sx in (-1, 1):
        T.cube(p, (0.05, 0.05, 0.62), (sx * 0.24, 0, BASE_H + 0.36),
               rot=(0, sx * 0.30, 0), bevel=0.004, mat=cfg["metal_d"])
    # head block for the rotor axle
    T.cyl(p, 0.16, 0.34, (0.04, 0, ROTOR_Z), rot=(0, math.pi / 2, 0), verts=12,
          mat=cfg["metal_d"], bevel=0.010)
    if cfg["elite"]:
        T.cone(p, 0.05, 0.0, 0.22, (0, 0, ROTOR_Z + 0.30), verts=5, mat="crystal")
    return T.join(p, "SNV_mast")


def build_rotor(cfg, spin_deg=0.0):
    p = []
    z = ROTOR_Z
    T.torus(p, ROTOR_R * 0.96, 0.035, (0.05, 0, z), rot=(0, math.pi / 2, 0),
            maj=24, mino=6, mat=cfg["metal"])
    for i in range(4):
        a = math.radians(spin_deg) + i * math.pi / 2
        T.cube(p, (0.05, 0.40, ROTOR_R * 0.93), (0.10, math.cos(a) * ROTOR_R * 0.50,
                                                 z + math.sin(a) * ROTOR_R * 0.50),
               rot=(a, 0, 0), bevel=0.012, mat=cfg["blade"])
        T.cube(p, (0.06, 0.12, ROTOR_R * 0.82), (0.105, math.cos(a) * ROTOR_R * 0.50,
                                                 z + math.sin(a) * ROTOR_R * 0.50),
               rot=(a, 0, 0), bevel=0.006, mat=cfg["blade_d"])
        T.cube(p, (0.05, 0.26, 0.14), (0.10, math.cos(a) * ROTOR_R * 0.92,
                                       z + math.sin(a) * ROTOR_R * 0.92),
               rot=(a, 0, 0), bevel=0.008, mat=cfg["blade_l"])
    T.ico(p, 0.10, (0.14, 0, z), sub=1, mat=cfg["metal_l"])
    return T.join(p, "SNV_rotor")


def build_grill(cfg):
    p = []
    z = ROTOR_Z
    for sy in (-1, 1):
        T.torus(p, ROTOR_R * 0.7, 0.018, (0.12, 0, z), rot=(0, math.pi / 2, 0),
                maj=18, mino=5, mat=cfg["grill_d"])
    for i in range(6):
        a = i * math.tau / 6
        T.cube(p, (0.20, 0.03, 0.03), (0.16, math.cos(a) * 0.58, z + math.sin(a) * 0.58),
               rot=(a, 0, 0), bevel=0.003, mat=cfg["grill_d"])
    return T.join(p, "SNV_grill")


def build(level, coll, spin_deg=0.0):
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
    mast = build_mast(cfg)
    rotor = build_rotor(cfg, spin_deg)
    grill = build_grill(cfg)
    for ob in (base, mast, rotor, grill):
        T.origin_to_world(ob)

    root = bpy.data.objects.new("SNV_root", None)
    coll.objects.link(root)
    for ob in (base, mast, rotor, grill):
        ob.parent = root
        T.outline_of(coll, ob, 0.028).parent = root
    root.scale = (cfg["K"], cfg["K"], cfg["K"])
    return {"root": root, "K": cfg["K"], "cfg": cfg}
