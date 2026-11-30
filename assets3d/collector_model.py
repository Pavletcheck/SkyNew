"""
SkyNew cloud catcher / elixir collector — 3x3, 10 levels, 5 fills, 4 rotor frames.

Silhouette is the windmill: a tall timber/steel mast with a big 4-blade rotor
facing +X, a low glass tank of blue elixir beside it and a pipe from the hub down
to the tank. Rotor frames (0/22.5/45/67.5 deg) let the game spin it.

Tiers: 1-2 timber, 3-4 stone footing + steel, 5-6 gunmetal, 7-8 gold,
9-10 obsidian + crystal.

Usage: collector_model.build(level, fill, coll, spin_deg=0)
"""

import bpy
import math
from mathutils import Vector, Matrix

import template_scene as T

MAST_X, MAST_Y = -0.52, -0.10
MAST_H = 1.45
ROTOR_R = 0.60
TANK_X, TANK_Y = 0.62, 0.28
TANK_R = 0.34
TANK_H = 0.78
TANK_Z0 = 0.28


def level_scale(level):
    return 1.080 + 0.022 * (level - 1)     # 1.08 .. 1.278


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv), "tier": 0,
        "base": "stoneD", "base_l": "stoneM",
        "mast": "woodD", "mast_d": "woodDD",
        "metal": "iron", "metal_d": "ironD", "metal_l": "ironL",
        "trim": "iron", "trim_l": "ironL",
        "blade": "woodL", "blade_l": "woodL", "blade_d": "woodD",
        "elite": False,
    }
    if lv <= 2:
        pass
    elif lv <= 4:
        cfg.update(tier=1, base="stone", base_l="stoneL", mast="woodD",
                   mast_d="woodDD", metal="steel", metal_d="steelD",
                   metal_l="steelL", trim="steel", trim_l="steelL",
                   blade="woodD", blade_l="wood", blade_d="woodDD")
    elif lv <= 6:
        cfg.update(tier=2, base="ironD", base_l="steelL", mast="gun", mast_d="gunD",
                   metal="gun", metal_d="gunD", metal_l="gunL", trim="steel",
                   trim_l="steelL", blade="gunL", blade_l="steelL", blade_d="gunD")
    elif lv <= 8:
        cfg.update(tier=3, base="stoneD", base_l="stoneM", mast="woodDD",
                   mast_d="woodD", metal="gun", metal_d="gunD", metal_l="gunL",
                   trim="gold", trim_l="goldL", blade="goldD", blade_l="gold",
                   blade_d="bronzeD")
    else:
        cfg.update(tier=4, base="obsidianD", base_l="obsidianL", mast="obsidian",
                   mast_d="obsidianD", metal="goldD", metal_d="bronzeD",
                   metal_l="goldL", trim="gold", trim_l="goldL",
                   blade="obsidianD", blade_l="goldD", blade_d="obsidian",
                   elite=True)
    return cfg


def _rnd(seed):
    x = math.sin(seed * 12.9898 + 78.233) * 43758.5453
    return x - math.floor(x)


def build_base(cfg):
    p = []
    T.cyl(p, 0.78, 0.14, (0, 0, 0.07), verts=8, mat=cfg["base"], bevel=0.016)
    T.cyl(p, 0.66, 0.10, (0, 0, 0.19), verts=8, mat=cfg["base_l"], bevel=0.012)
    for i in range(6):
        a = i * math.tau / 6 + math.pi / 6
        T.ico(p, 0.028, (math.cos(a) * 0.62, math.sin(a) * 0.62, 0.17), sub=1,
              mat=cfg["metal_l"])
    return T.join(p, "SNE_base")


def build_mast(cfg):
    p = []
    x, y = MAST_X, MAST_Y
    z0 = 0.24
    top = z0 + MAST_H
    T.cyl(p, 0.085, MAST_H, (x, y, z0 + MAST_H / 2), verts=10, mat=cfg["mast"],
          bevel=0.010)
    # stepped foot + collar
    T.cyl(p, 0.16, 0.18, (x, y, z0 + 0.09), verts=10, mat=cfg["mast_d"], bevel=0.012)
    for i in range(4):
        T.cyl(p, 0.115, 0.05, (x, y, z0 + 0.48 + i * 0.36), verts=10, mat=cfg["trim"],
              bevel=0.006)
    # guy braces down to the base
    for sx in (-1, 1):
        T.cube(p, (0.06, 0.06, 0.62), (x + sx * 0.20, y, z0 + 0.34),
               rot=(0, sx * 0.32, 0), bevel=0.004, mat=cfg["metal_d"])
    # top platform under the hub
    T.cyl(p, 0.20, 0.07, (x, y, top), verts=10, mat=cfg["trim"], bevel=0.008)
    # hub
    T.cyl(p, 0.115, 0.26, (x + 0.06, y, top + 0.16), rot=(0, math.pi / 2, 0),
          verts=12, mat=cfg["metal_d"], bevel=0.010)
    T.ico(p, 0.075, (x + 0.20, y, top + 0.16), sub=1, mat=cfg["trim"])
    # pipe from the hub down to the tank
    T.cyl(p, 0.045, 0.72, (x + 0.16, y + 0.06, top - 0.28), rot=(math.pi / 2, 0, 0),
          verts=8, mat=cfg["metal_d"])
    T.cyl(p, 0.045, 0.48, (x + 0.40, y + 0.22, top - 0.66), verts=8,
          mat=cfg["metal_d"])
    T.cyl(p, 0.055, 0.10, (TANK_X, TANK_Y, TANK_Z0 + TANK_H + 0.05), verts=8,
          mat=cfg["metal_d"])
    if cfg["elite"]:
        T.cone(p, 0.05, 0.0, 0.20, (x, y, top + 0.46), verts=5, mat="crystal")
        T.ico(p, 0.028, (x, y, top + 0.57), sub=1, mat="crystalL")
    return T.join(p, "SNE_mast")


def build_rotor(cfg, spin_deg=0.0):
    p = []
    x, y = MAST_X, MAST_Y
    z = 0.24 + MAST_H + 0.16
    # rim ring behind the blades
    T.torus(p, ROTOR_R * 0.96, 0.030, (x + 0.05, y, z), rot=(0, math.pi / 2, 0),
            maj=24, mino=6, mat=cfg["metal"])
    for i in range(4):
        a = math.radians(spin_deg) + i * math.pi / 2
        # each blade is a wide tapered plate in the rotor plane (YZ)
        bx = x + 0.07
        by = y + math.cos(a) * ROTOR_R * 0.52
        bz = z + math.sin(a) * ROTOR_R * 0.52
        T.cube(p, (0.045, 0.38, ROTOR_R * 0.94), (bx, by, bz), rot=(a, 0, 0),
               bevel=0.010, mat=cfg["blade"])
        T.cube(p, (0.055, 0.10, ROTOR_R * 0.80), (bx + 0.005, by, bz), rot=(a, 0, 0),
               bevel=0.006, mat=cfg["blade_d"])
        tipy = y + math.cos(a) * ROTOR_R * 0.94
        tipz = z + math.sin(a) * ROTOR_R * 0.94
        T.cube(p, (0.05, 0.20, 0.14), (bx, tipy, tipz), rot=(a, 0, 0), bevel=0.008,
               mat=cfg["blade_l"])
    return T.join(p, "SNE_rotor")


def build_tank(cfg, fill):
    p = []
    fill = max(0.0, min(1.0, fill))
    cx, cy, R, H = TANK_X, TANK_Y, TANK_R, TANK_H
    z0 = TANK_Z0
    inner = R * 0.93
    col_h = H - 0.10
    lh = max(0.0, fill) * col_h
    T.cyl(p, R * 0.98, 0.10, (cx, cy, z0 - 0.04), verts=16, mat=cfg["metal_d"],
          bevel=0.012)
    T.torus(p, R * 1.01, 0.028, (cx, cy, z0 + 0.03), maj=18, mino=6, mat=cfg["trim"])
    T.torus(p, R * 1.01, 0.028, (cx, cy, z0 + H - 0.02), maj=18, mino=6,
            mat=cfg["trim"])
    if lh > 0.015:
        deep = lh * 0.45
        T.cyl(p, inner, deep, (cx, cy, z0 + 0.05 + deep / 2), verts=16,
              mat="elixirD", bevel=0.006)
        T.cyl(p, inner, lh - deep, (cx, cy, z0 + 0.05 + deep + (lh - deep) / 2),
              verts=16, mat="elixir", bevel=0.006)
        T.cyl(p, inner * 0.99, 0.03, (cx, cy, z0 + 0.05 + lh), verts=16,
              mat="elixirL")
    rest = col_h - lh
    if rest > 0.015:
        T.cyl(p, inner, rest, (cx, cy, z0 + 0.05 + lh + rest / 2), verts=16,
              mat="glass", bevel=0.006)
    T.cube(p, (0.05, 0.04, col_h * 0.78), (cx + R * 0.55, cy + R * 0.80,
                                           z0 + 0.06 + col_h * 0.45),
           bevel=0.012, mat="bubble")
    T.cyl(p, R * 0.70, 0.09, (cx, cy, z0 + H + 0.03), verts=12, mat=cfg["metal"],
          bevel=0.008)
    if lh > 0.12:
        nb = int(2 + 7 * fill)
        for i in range(nb):
            a = i * 2.399
            r = 0.07 + 0.14 * _rnd(i * 7)
            T.ico(p, 0.018 + 0.011 * _rnd(i * 11),
                  (cx + math.cos(a) * r, cy + math.sin(a) * r * 0.8,
                   z0 + 0.10 + lh * (0.55 + 0.4 * _rnd(i * 13))), sub=1,
                  mat="bubble")
    T.cube(p, (0.10, 0.05, 0.24), (cx - R * 0.62, cy + R * 0.78, z0 + H * 0.52),
           bevel=0.008, mat=cfg["trim"])
    T.cube(p, (0.055, 0.03, 0.14), (cx - R * 0.62, cy + R * 0.84, z0 + H * 0.50),
           bevel=0.004, mat="elixirL")
    return T.join(p, "SNE_tank")


def build(level, fill, coll, spin_deg=0.0):
    cfg = level_config(level)
    T.build_materials([
        "wood", "woodL", "woodD", "woodDD", "iron", "ironD", "ironL",
        "steel", "steelD", "steelL", "gun", "gunD", "gunL",
        "gold", "goldL", "goldD", "bronze", "bronzeD",
        "stone", "stoneM", "stoneD", "stoneL",
        "obsidian", "obsidianD", "obsidianL", "crystal", "crystalD", "crystalL",
        "elixir", "elixirL", "elixirD", "glass", "bubble", "hole",
    ])
    T.MAT["crystal"] = T.toon("crystal", bands=(0.86, 1.02, 1.30), stops=(0.24, 0.55))
    T.MAT["crystalL"] = T.flat("crystalL")
    T.MAT["hole"] = T.flat("hole")
    T.MAT["glass"] = T.toon_glow("glass", "glow", 0.18)
    T.MAT["bubble"] = T.flat_alpha("bubble", 0.72)
    T.MAT["elixir"] = T.toon("elixir", bands=(0.78, 0.92, 1.02), stops=(0.24, 0.58))
    T.MAT["elixirD"] = T.toon("elixirD", bands=(0.74, 0.88, 1.0), stops=(0.24, 0.58))
    T.MAT["elixirL"] = T.toon("elixirL", bands=(0.86, 1.0, 1.18), stops=(0.22, 0.55))

    base = build_base(cfg)
    mast = build_mast(cfg)
    rotor = build_rotor(cfg, spin_deg)
    tank = build_tank(cfg, fill)
    for ob in (base, mast, rotor, tank):
        T.origin_to_world(ob)

    root = bpy.data.objects.new("SNE_root", None)
    coll.objects.link(root)
    for ob in (base, mast, rotor, tank):
        ob.parent = root
        T.outline_of(coll, ob, 0.028).parent = root
    root.scale = (cfg["K"], cfg["K"], cfg["K"])
    return {"root": root, "K": cfg["K"], "cfg": cfg}
