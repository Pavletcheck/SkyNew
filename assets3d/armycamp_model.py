"""
SkyNew army camp / airship — 4x4, 10 levels, 4 propeller frames.

An airship hovering over a thin concrete landing pad (~3.6 x 3.6 tiles, 90 % of
the footprint) with a landing circle. A rope ladder hangs from the gondola down
to the pad. The silhouette grows a lot across levels:

  1-2  patched canvas dirizhablik, ropes, small timber gondola, no trim
  3-4  clean fabric, windows, a flag, a copper propeller
  5-6  metal frame rings, steel gondola, tail rudder, crates
  7-8  gold hoops, big fins, pennants, richer gondola
  9-10 obsidian + gold, crystals on the hull, glow, double fins, balcony

The pad is not scaled by the level; only the ship grows.

Usage: armycamp_model.build(level, coll, spin_deg=0)
"""

import bpy
import math

import template_scene as T

PAD = 3.60          # world units (== tiles)
PAD_H = 0.07
GONDOLA_Z = 1.55    # design units (scaled by K)


def level_scale(level):
    return 1.050 + 0.041 * (level - 1)     # 1.05 .. 1.42


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv), "tier": 0,
        "hull": "woodD", "hull_d": "woodDD", "hull_l": "wood",
        "gond": "woodD", "gond_d": "woodDD", "gond_l": "wood",
        "band": "bronze", "band_d": "bronzeD",
        "metal": "iron", "metal_d": "ironD", "metal_l": "ironL",
        "trim": "iron", "trim_l": "ironL",
        "patches": True, "windows": False, "flag": False, "frame": False,
        "rudder": False, "crates": 0, "gold": False, "fins": 1,
        "crystal": False, "balcony": False, "glow": False,
        "rx": 1.30, "ry": 0.62, "gond_w": 0.92,
    }
    if lv <= 2:
        cfg.update(tier=0, hull="#8b7f6a", hull_d="#6d6250", hull_l="#a3967e",
                   gond="woodD", gond_d="woodDD", metal="ironD", metal_d="iron",
                   band="woodD", band_d="woodDD", trim="woodD", trim_l="wood")
    elif lv <= 4:
        cfg.update(tier=1, patches=False, windows=True, flag=True,
                   hull="#c9b79a", hull_d="#a08b6c", hull_l="#e2d3b8",
                   gond="woodD", gond_l="wood", metal="bronze", metal_d="bronzeD",
                   metal_l="goldD", band="bronze", band_d="bronzeD",
                   trim="bronze", trim_l="goldD")
    elif lv <= 6:
        cfg.update(tier=2, patches=False, windows=True, flag=True, frame=True,
                   rudder=True, crates=2, rx=1.34, ry=0.65,
                   hull="stoneM", hull_d="stoneD", hull_l="stoneL",
                   gond="gun", gond_d="gunD", gond_l="gunL",
                   metal="steel", metal_d="steelD", metal_l="steelL",
                   band="steel", band_d="steelD", trim="steel", trim_l="steelL")
    elif lv <= 8:
        cfg.update(tier=3, patches=False, windows=True, flag=True, frame=True,
                   rudder=True, crates=3, gold=True, fins=2, rx=1.40, ry=0.68,
                   gond_w=1.02, hull="stoneL", hull_d="stoneM", hull_l="#f2e6c8",
                   gond="woodDD", gond_d="woodD", gond_l="wood",
                   metal="goldD", metal_d="bronzeD", metal_l="goldL",
                   band="gold", band_d="goldD", trim="gold", trim_l="goldL")
    else:
        cfg.update(tier=4, patches=False, windows=True, flag=True, frame=True,
                   rudder=True, crates=3, gold=True, fins=2, rx=1.48, ry=0.72,
                   gond_w=1.14, crystal=True, balcony=True, glow=True,
                   hull="obsidian", hull_d="obsidianD", hull_l="obsidianL",
                   gond="obsidian", gond_d="obsidianD", gond_l="goldD",
                   metal="goldD", metal_d="bronzeD", metal_l="goldL",
                   band="gold", band_d="goldD", trim="gold", trim_l="goldL")
    return cfg


def build_pad():
    """Thin concrete pad, not scaled by the level."""
    p = []
    T.cube(p, (PAD, PAD, PAD_H), (0, 0, PAD_H / 2), bevel=0.020, mat="stoneM")
    # landing circle
    T.torus(p, 1.18, 0.030, (0, 0, PAD_H + 0.005), maj=40, mino=5, mat="stoneD")
    T.torus(p, 0.92, 0.018, (0, 0, PAD_H + 0.005), maj=36, mino=4, mat="stoneD")
    # corner scuffs
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        T.cube(p, (0.50, 0.50, 0.012), (sx * 1.32, sy * 1.32, PAD_H + 0.004),
               rot=(0, 0, 0.4 * sx), bevel=0.004, mat="stoneD")
    # edge trim
    for sy in (-1, 1):
        T.cube(p, (PAD, 0.08, 0.026), (0, sy * (PAD / 2 - 0.04), PAD_H - 0.005),
               bevel=0.006, mat="stoneD")
    for sx in (-1, 1):
        T.cube(p, (0.08, PAD - 0.12, 0.026), (sx * (PAD / 2 - 0.04), 0, PAD_H - 0.005),
               bevel=0.006, mat="stoneD")
    return T.join(p, "SDA_pad")


def build_ship(cfg, spin_deg=0.0):
    p = []
    rx, ry, rz = cfg["rx"], cfg["ry"], cfg["ry"]
    cz = 2.30
    cx, cy = 0.05, 0.0
    # dirizhablik
    T.sphere(p, 1.0, (cx, cy, cz), scale=(rx, ry, rz), seg=28, ring=16, mat=cfg["hull"])
    # bands / hoops
    for f in (-0.66, -0.33, 0.0, 0.33, 0.66):
        r = ry * math.sqrt(max(0.04, 1 - f * f)) * 1.02
        T.torus(p, r, 0.045 if not cfg["gold"] else 0.055, (cx + rx * f, cy, cz),
                rot=(0, math.pi / 2, 0), maj=24, mino=6, mat=cfg["band"])
    # nose cap + fins
    T.cone(p, ry * 0.92, 0.04, 0.36, (cx + rx + 0.12, cy, cz), rot=(0, math.pi / 2, 0),
           verts=14, mat=cfg["hull_d"])
    for sy, sz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        big = 1.0 if cfg["fins"] > 1 else 0.72
        T.cube(p, (0.42, 0.05, 0.34 * big) if sy else (0.42, 0.34 * big, 0.05),
               (cx - rx * 0.86, cy + sy * 0.20, cz + sz * 0.20), bevel=0.008,
               mat=cfg["band_d"])
    # metal frame rings
    if cfg["frame"]:
        for f in (-0.5, 0.0, 0.5):
            r = ry * math.sqrt(max(0.05, 1 - f * f)) * 1.10
            T.torus(p, r, 0.022, (cx + rx * f, cy, cz), rot=(0, math.pi / 2, 0),
                    maj=22, mino=5, mat=cfg["metal_l"])
        for i in range(4):
            a = i * math.pi / 2 + 0.78
            T.cube(p, (rx * 1.6, 0.03, 0.03), (cx, cy + math.cos(a) * ry * 0.55,
                                              cz + math.sin(a) * ry * 0.55),
                   rot=(a, 0, 0), bevel=0.003, mat=cfg["metal_d"])
    # patches + ropes on the low tiers
    if cfg["patches"]:
        for i in range(4):
            a = 0.6 + i * 1.5
            T.cube(p, (0.34, 0.02, 0.26), (cx - 0.55 + 0.34 * i, cy + math.cos(a) * ry,
                                           cz + 0.18 * math.sin(i)), rot=(0, 0, 0.2 * i),
                   bevel=0.006, mat="#7a6f5d")
        for i in range(3):
            a = i * 2.0 + 0.4
            T.torus(p, ry * 1.01, 0.014, (cx + rx * (-0.4 + 0.4 * i), cy, cz),
                    rot=(0, math.pi / 2, 0), maj=20, mino=4, mat="#6d6250")
    # gondola
    gz = GONDOLA_Z
    gw = cfg["gond_w"]
    T.cube(p, (gw, 0.52, 0.42), (cx + 0.12, cy, gz), bevel=0.060, mat=cfg["gond"])
    T.cube(p, (gw * 0.96, 0.48, 0.07), (cx + 0.12, cy, gz + 0.22), bevel=0.014,
           mat=cfg["gond_l"])
    if cfg["windows"]:
        for i in range(3):
            T.cube(p, (0.13, 0.05, 0.15), (cx + 0.12 - 0.28 + i * 0.28,
                                           cy + 0.265, gz + 0.02), bevel=0.004,
                   mat="glass")
    # skids
    for sy in (-1, 1):
        T.cube(p, (gw * 0.7, 0.05, 0.05), (cx + 0.12, cy + sy * 0.22, gz - 0.24),
               bevel=0.004, mat=cfg["metal_d"])
    # balcony
    if cfg["balcony"]:
        T.cube(p, (gw + 0.10, 0.10, 0.04), (cx + 0.12, cy + 0.33, gz - 0.12),
               bevel=0.004, mat=cfg["trim"])
        for i in range(5):
            T.cube(p, (0.035, 0.035, 0.14), (cx + 0.12 - gw / 2 + 0.10 + i * (gw - 0.2) / 4,
                                             cy + 0.36, gz - 0.05), bevel=0.003,
                   mat=cfg["trim"])
    # propeller(s)
    px = cx - rx - 0.20
    for k in range(2 if cfg["rudder"] else 1):
        pz = cz + (0.0 if k == 0 else 0.0)
        py = cy + (0.0 if k == 0 else 0.0)
        T.cyl(p, 0.09, 0.16, (px - k * 0.26, py, pz), rot=(0, math.pi / 2, 0), verts=12,
              mat=cfg["metal_d"], bevel=0.006)
        for i in range(3):
            a = math.radians(spin_deg) + i * math.tau / 3 + k * 0.5
            T.cube(p, (0.035, 0.11, 0.50), (px - k * 0.26 - 0.05,
                                            py + math.cos(a) * 0.26,
                                            pz + math.sin(a) * 0.26),
                   rot=(a, 0, 0), bevel=0.008, mat=cfg["metal_l"])
    # tail rudder
    if cfg["rudder"]:
        T.cube(p, (0.30, 0.04, 0.44), (cx - rx - 0.42, cy, cz + 0.10), bevel=0.008,
               mat=cfg["band"])
    # crates on the gondola
    for i in range(cfg["crates"]):
        T.cube(p, (0.24, 0.24, 0.20), (cx + 0.30 + (i % 2) * 0.26,
                                       cy - 0.12 + (i // 2) * 0.24, gz + 0.34),
               rot=(0, 0, 0.2 * i), bevel=0.008, mat=cfg["gond_l"])
    # flag + pennant
    if cfg["flag"]:
        T.cyl(p, 0.018, 0.42, (cx + rx * 0.12, cy, cz + rz + 0.30), verts=6,
              mat=cfg["metal"])
        T.cube(p, (0.26, 0.015, 0.15), (cx + rx * 0.12 + 0.13, cy, cz + rz + 0.44),
               bevel=0.002, mat=cfg["band"] if not cfg["gold"] else "goldL")
    # crystals + glow
    if cfg["crystal"]:
        for i, (f, a) in enumerate(((-0.35, 0.5), (0.10, 2.4), (0.45, 4.2))):
            T.cone(p, 0.055, 0.0, 0.22, (cx + rx * f, cy + math.cos(a) * ry * 0.9,
                                         cz + math.sin(a) * ry * 0.9),
                   rot=(0.5, 0, 0), verts=5, mat="crystal")
            T.ico(p, 0.025, (cx + rx * f, cy + math.cos(a) * ry * 0.9,
                             cz + math.sin(a) * ry * 0.9 + 0.10), sub=1, mat="crystalL")
        T.torus(p, 0.30, 0.020, (cx, cy, GONDOLA_Z - 0.28), maj=14, mino=5,
                mat="crystalL")
    return T.join(p, "SDA_ship")


def build_ladder(cfg, top_z):
    """Rope ladder from the gondola bottom to the pad (world units)."""
    p = []
    x = 0.05 + 0.12
    y = 0.28
    bottom = PAD_H
    rung_mat = cfg["trim"] if cfg["gold"] else "woodD"
    # side ropes
    for sy in (-0.10, 0.10):
        T.cyl(p, 0.020, top_z - bottom, (x, y + sy, (top_z + bottom) / 2), verts=6,
              mat="woodD")
    n = max(3, int((top_z - bottom) / 0.17))
    for i in range(n):
        z = bottom + 0.12 + i * (top_z - bottom - 0.16) / max(1, n - 1)
        T.cube(p, (0.055, 0.26, 0.028), (x, y, z), bevel=0.004, mat=rung_mat)
    return T.join(p, "SDA_ladder")


def build(level, coll, spin_deg=0.0):
    cfg = level_config(level)
    T.build_materials([
        "wood", "woodL", "woodD", "woodDD", "iron", "ironD", "ironL",
        "steel", "steelD", "steelL", "gun", "gunD", "gunL",
        "gold", "goldL", "goldD", "bronze", "bronzeD",
        "stone", "stoneM", "stoneD", "stoneL",
        "obsidian", "obsidianD", "obsidianL", "crystal", "crystalD", "crystalL",
        "glass", "hole",
    ])
    T.MAT["crystal"] = T.toon("crystal", bands=(0.92, 1.14, 1.60), stops=(0.20, 0.46))
    T.MAT["crystalL"] = T.flat("crystalL")
    T.MAT["hole"] = T.flat("hole")
    T.MAT["glass"] = T.toon("glass", bands=(0.72, 0.86, 1.0))

    pad = build_pad()
    ship = build_ship(cfg, spin_deg)
    T.origin_to_world(pad)
    T.origin_to_world(ship)

    root = bpy.data.objects.new("SDA_root", None)
    coll.objects.link(root)
    pad.parent = root
    T.outline_of(coll, pad, 0.022).parent = root

    ship_rig = bpy.data.objects.new("SDA_ship_rig", None)
    coll.objects.link(ship_rig)
    ship_rig.parent = root
    ship.parent = ship_rig
    T.outline_of(coll, ship, 0.030).parent = ship_rig
    ship_rig.scale = (cfg["K"], cfg["K"], cfg["K"])

    ladder_top = (GONDOLA_Z - 0.26) * cfg["K"]
    ladder = build_ladder(cfg, ladder_top)
    T.origin_to_world(ladder)
    ladder.parent = root
    T.outline_of(coll, ladder, 0.020).parent = root

    return {"root": root, "K": cfg["K"], "cfg": cfg}
