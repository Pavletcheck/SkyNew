"""
SkyNew cloud catcher / elixir collector — 3x3, 10 levels x 5 fills.

A mast with a wind turbine, a glass tank of condensed elixir and a pipe feeding
it. The tank is drawn as a stack of two columns (elixir below, pale glass above)
so the liquid level is readable at a glance; bubbles and a gauge sit on top.
No pad: a small masonry footing belongs to the machine.

Tiers: 1-2 timber + iron, 3-4 stone footing + steel, 5-6 gunmetal, 7-8 gold,
9-10 obsidian + crystal.

Usage: collector_model.build(level, fill, coll)
"""

import bpy
import math

import template_scene as T

MAST_X, MAST_Y = -1.45, -0.20
TANK_X, TANK_Y = 1.05, 0.22
TANK_R = 0.48
TANK_H = 0.88
TANK_Z0 = 0.26


def level_scale(level):
    return 1.020 + 0.036 * (level - 1)     # 1.02 .. 1.344


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv), "tier": 0,
        "base": "stoneD", "base_l": "stoneM",
        "mast": "wood", "mast_d": "woodD",
        "metal": "iron", "metal_d": "ironD", "metal_l": "ironL",
        "trim": "iron", "trim_l": "ironL",
        "liquid": "elixir", "liquid_l": "elixirL",
        "mast_h": 1.35, "elite": False,
    }
    if lv <= 2:
        pass
    elif lv <= 4:
        cfg.update(tier=1, base="stone", base_l="stoneL", mast="woodD",
                   mast_d="woodDD", metal="steel", metal_d="steelD",
                   metal_l="steelL", trim="steel", trim_l="steelL")
    elif lv <= 6:
        cfg.update(tier=2, base="ironD", base_l="steelL", mast="gun", mast_d="gunD",
                   metal="gun", metal_d="gunD", metal_l="gunL", trim="steel",
                   trim_l="steelL", mast_h=1.40)
    elif lv <= 8:
        cfg.update(tier=3, base="stoneD", base_l="stoneM", mast="woodDD",
                   mast_d="woodD", metal="gun", metal_d="gunD", metal_l="gunL",
                   trim="gold", trim_l="goldL", mast_h=1.45)
    else:
        cfg.update(tier=4, base="obsidianD", base_l="obsidianL", mast="obsidian",
                   mast_d="obsidianD", metal="goldD", metal_d="bronzeD",
                   metal_l="goldL", trim="gold", trim_l="goldL",
                   mast_h=1.50, elite=True)
    return cfg


def _rnd(seed):
    x = math.sin(seed * 12.9898 + 78.233) * 43758.5453
    return x - math.floor(x)


def build_base(cfg):
    p = []
    T.cyl(p, 1.00, 0.14, (0, 0, 0.07), verts=8, mat=cfg["base"], bevel=0.016)
    T.cyl(p, 0.86, 0.09, (0, 0, 0.185), verts=8, mat=cfg["base_l"], bevel=0.012)
    for i in range(6):
        a = i * math.tau / 6 + math.pi / 6
        T.ico(p, 0.028, (math.cos(a) * 0.80, math.sin(a) * 0.80, 0.16), sub=1,
              mat=cfg["metal_l"])
    return T.join(p, "SNE_base")


def build_mast(cfg):
    p = []
    h = cfg["mast_h"]
    x, y = MAST_X, MAST_Y
    T.cyl(p, 0.09, h, (x, y, 0.20 + h / 2), verts=10, mat=cfg["mast"], bevel=0.010)
    T.cyl(p, 0.12, 0.09, (x, y, 0.26), verts=10, mat=cfg["trim"], bevel=0.008)
    # braces to the tank side
    for i in range(4):
        T.cube(p, (0.34, 0.05, 0.045), (x + 0.16, y, 0.46 + i * 0.30), rot=(0, 0.18, 0),
               bevel=0.006, mat=cfg["metal_d"])
    # turbine ring + blades
    z = 0.20 + h
    T.torus(p, 0.34, 0.030, (x + 0.06, y, z), rot=(0, math.pi / 2, 0), maj=20, mino=6,
            mat=cfg["metal"])
    T.cyl(p, 0.10, 0.26, (x + 0.06, y, z), rot=(0, math.pi / 2, 0), verts=12,
          mat=cfg["metal_d"], bevel=0.010)
    for i in range(4):
        a = i * math.tau / 4 + 0.35
        T.cube(p, (0.03, 0.29, 0.10), (x + 0.10, y + math.cos(a) * 0.16,
                                       z + math.sin(a) * 0.16),
               rot=(a, 0, 0), bevel=0.010, mat=cfg["metal_l"])
    T.ico(p, 0.075, (x + 0.19, y, z), sub=1, mat=cfg["trim"])
    # pipe: from the mast head down and across to the tank
    T.cyl(p, 0.045, 0.70, (x + 0.26, y + 0.10, z - 0.40), rot=(math.pi / 2, 0, 0),
          verts=8, mat=cfg["metal_d"])
    T.cyl(p, 0.045, 0.42, (x + 0.42, y + 0.24, z - 0.74), verts=8, mat=cfg["metal_d"])
    T.cyl(p, 0.055, 0.10, (TANK_X, TANK_Y, TANK_Z0 + TANK_H + 0.06), verts=8,
          mat=cfg["metal_d"])
    if cfg["elite"]:
        T.cone(p, 0.06, 0.0, 0.26, (x, y, z + 0.34), verts=5, mat="crystal")
        T.ico(p, 0.03, (x, y, z + 0.48), sub=1, mat="crystalL")
    return T.join(p, "SNE_mast")


def build_tank(cfg, fill):
    p = []
    fill = max(0.0, min(1.0, fill))
    cx, cy, R, H = TANK_X, TANK_Y, TANK_R, TANK_H
    z0 = TANK_Z0
    inner = R * 0.94
    col_h = H - 0.10
    lh = max(0.0, fill) * col_h
    # footing + rims
    T.cyl(p, R * 0.98, 0.10, (cx, cy, z0 - 0.04), verts=16, mat=cfg["metal_d"],
          bevel=0.012)
    T.torus(p, R * 1.01, 0.030, (cx, cy, z0 + 0.03), maj=18, mino=6, mat=cfg["trim"])
    T.torus(p, R * 1.01, 0.030, (cx, cy, z0 + H - 0.02), maj=18, mino=6,
            mat=cfg["trim"])
    # elixir column + empty glass above it (blue palette, gradient to the bottom)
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
    # vertical highlight strip on the front + top cap
    T.cube(p, (0.055, 0.045, col_h * 0.78), (cx + R * 0.55, cy + R * 0.80,
                                             z0 + 0.06 + col_h * 0.45),
           bevel=0.012, mat="bubble")
    T.cyl(p, R * 0.72, 0.10, (cx, cy, z0 + H + 0.04), verts=12, mat=cfg["metal"],
          bevel=0.010)
    # bubbles
    if lh > 0.12:
        nb = int(2 + 7 * fill)
        for i in range(nb):
            a = i * 2.399
            r = 0.08 + 0.16 * _rnd(i * 7)
            T.ico(p, 0.020 + 0.012 * _rnd(i * 11),
                  (cx + math.cos(a) * r, cy + math.sin(a) * r * 0.8,
                   z0 + 0.10 + lh * (0.55 + 0.4 * _rnd(i * 13))), sub=1,
                  mat="bubble")
    # gauge on the front rim
    T.cube(p, (0.11, 0.06, 0.28), (cx - R * 0.62, cy + R * 0.78, z0 + H * 0.52),
           bevel=0.008, mat=cfg["trim"])
    T.cube(p, (0.06, 0.03, 0.16), (cx - R * 0.62, cy + R * 0.84, z0 + H * 0.50),
           bevel=0.004, mat=cfg["liquid_l"])
    return T.join(p, "SNE_tank")


def build(level, fill, coll):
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
    tank = build_tank(cfg, fill)
    for ob in (base, mast, tank):
        T.origin_to_world(ob)

    root = bpy.data.objects.new("SNE_root", None)
    coll.objects.link(root)
    for ob in (base, mast, tank):
        ob.parent = root
        T.outline_of(coll, ob, 0.028).parent = root
    root.scale = (cfg["K"], cfg["K"], cfg["K"])
    return {"root": root, "K": cfg["K"], "cfg": cfg}
