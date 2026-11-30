"""
SkyNew army camp / airship — 4x4, 10 levels, 4 propeller frames.

A striped airship hovering over its mooring deck: balloon with bands, gondola
with windows, tail propeller, fins, ropes to a mast. Cargo crates, flags, gold
trim and crystals arrive with the levels. The deck is part of the model.

Tiers: 1-2 canvas + timber, 3-4 steel, 5-6 gunmetal, 7-8 gold, 9-10 obsidian +
crystal.

Usage: armycamp_model.build(level, coll, spin_deg=0)
"""

import bpy
import math

import template_scene as T

DECK_H = 0.34
MAST_X, MAST_Y = -0.92, -0.92
MAST_H = 2.30
BALLOON_Z = 2.52
BALLOON = (1.30, 0.60, 0.60)


def level_scale(level):
    return 1.050 + 0.026 * (level - 1)     # 1.05 .. 1.28


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv), "tier": 0,
        "deck": "woodD", "deck_l": "wood", "deck_d": "woodDD",
        "hull": "wood", "hull_d": "woodD", "hull_l": "woodL",
        "band": "bronze", "band_d": "bronzeD",
        "metal": "iron", "metal_d": "ironD", "metal_l": "ironL",
        "trim": "iron", "trim_l": "ironL",
        "cargo": 0, "flags": False, "crystal": False, "elite": False,
    }
    if lv <= 2:
        pass
    elif lv <= 4:
        cfg.update(tier=1, deck="woodD", deck_l="wood", hull="woodD", hull_d="woodDD",
                   hull_l="wood", metal="steel", metal_d="steelD", metal_l="steelL",
                   trim="steel", trim_l="steelL", cargo=1)
    elif lv <= 6:
        cfg.update(tier=2, deck="gun", deck_l="gunL", deck_d="gunD",
                   hull="stoneM", hull_d="stoneD", hull_l="stoneL",
                   band="gunD", band_d="gun", metal="gun", metal_d="gunD",
                   metal_l="gunL", trim="steel", trim_l="steelL",
                   cargo=2, flags=True)
    elif lv <= 8:
        cfg.update(tier=3, deck="woodDD", deck_l="woodD", hull="wood", hull_d="woodD",
                   hull_l="woodL", band="gold", band_d="goldD", metal="gun",
                   metal_d="gunD", metal_l="gunL", trim="gold", trim_l="goldL",
                   cargo=3, flags=True)
    else:
        cfg.update(tier=4, deck="obsidianD", deck_l="obsidianL", hull="obsidian",
                   hull_d="obsidianD", hull_l="obsidianL", band="gold", band_d="goldD",
                   metal="goldD", metal_d="bronzeD", metal_l="goldL", trim="gold",
                   trim_l="goldL", cargo=3, flags=True, crystal=True, elite=True)
    return cfg


def build_deck(cfg):
    p = []
    T.cyl(p, 1.18, 0.12, (0, 0, 0.06), verts=8, mat=cfg["deck_d"], bevel=0.014)
    T.cyl(p, 1.10, 0.14, (0, 0, 0.18), verts=8, mat=cfg["deck"], bevel=0.016)
    T.cyl(p, 1.02, 0.06, (0, 0, 0.28), verts=8, mat=cfg["deck_l"], bevel=0.008)
    for i in range(8):
        a = i * math.tau / 8 + math.pi / 8
        T.ico(p, 0.026, (math.cos(a) * 1.04, math.sin(a) * 1.04, 0.30), sub=1,
              mat=cfg["metal_d"])
    # mooring stanchions + mast
    T.cyl(p, 0.13, MAST_H, (MAST_X, MAST_Y, DECK_H + MAST_H / 2), verts=10,
          mat=cfg["metal"], bevel=0.010)
    T.cyl(p, 0.18, 0.14, (MAST_X, MAST_Y, DECK_H + 0.10), verts=10, mat=cfg["trim"],
          bevel=0.010)
    T.ico(p, 0.09, (MAST_X, MAST_Y, DECK_H + MAST_H + 0.04), sub=1, mat=cfg["trim_l"])
    for a in (0.35, 2.4, 4.4):
        T.cube(p, (0.05, 0.05, 0.55), (MAST_X + math.cos(a) * 0.24,
                                       MAST_Y + math.sin(a) * 0.24, DECK_H + 0.30),
               rot=(math.sin(a) * 0.5, math.cos(a) * 0.5, 0), bevel=0.004,
               mat=cfg["metal_d"])
    return T.join(p, "SND_deck")


def build_ship(cfg, spin_deg=0.0):
    p = []
    cx, cy, cz = 0.10, 0.08, BALLOON_Z
    rx, ry, rz = BALLOON
    # balloon
    T.sphere(p, 1.0, (cx, cy, cz), scale=(rx, ry, rz), seg=26, ring=14, mat=cfg["hull"])
    # bands around the hull
    for f in (-0.62, -0.28, 0.28, 0.62):
        r = ry * math.sqrt(max(0.05, 1 - f * f)) * 1.02
        T.torus(p, r, 0.050, (cx + rx * f, cy, cz), rot=(0, math.pi / 2, 0),
                maj=24, mino=6, mat=cfg["band"])
    # nose cone + tail fins
    T.cone(p, 0.30, 0.02, 0.34, (cx + rx * 0.98, cy, cz), rot=(0, math.pi / 2, 0),
           verts=14, mat=cfg["hull_d"])
    for sy, sz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        T.cube(p, (0.36, 0.05, 0.30) if sy else (0.36, 0.30, 0.05),
               (cx - rx * 0.88, cy + sy * 0.18, cz + sz * 0.18), bevel=0.008,
               mat=cfg["band_d"])
    # gondola under the balloon
    gx, gy, gz = cx + 0.18, cy, cz - rz - 0.40
    T.cube(p, (1.02, 0.52, 0.42), (gx, gy, gz), bevel=0.055, mat=cfg["hull_d"])
    T.cube(p, (0.96, 0.46, 0.07), (gx, gy, gz + 0.22), bevel=0.012, mat=cfg["band"])
    for i in range(3):
        T.cube(p, (0.14, 0.05, 0.16), (gx - 0.26 + i * 0.26, gy + 0.265, gz + 0.02),
               bevel=0.004, mat="hole")
    # skids
    for sy in (-1, 1):
        T.cube(p, (0.66, 0.05, 0.05), (gx, gy + sy * 0.20, gz - 0.22), bevel=0.004,
               mat=cfg["metal_d"])
    # ropes from the balloon down to the deck
    for sy in (-0.28, 0.28):
        T.cyl(p, 0.012, 1.55, (MAST_X + 0.30, MAST_Y + 0.30 + sy, DECK_H + 1.05),
              rot=(0.10, -0.28, 0), verts=6, mat=cfg["metal_d"])
    # propeller at the tail, spins around X
    px = cx - rx - 0.16
    T.cyl(p, 0.09, 0.18, (px, cy, cz), rot=(0, math.pi / 2, 0), verts=12,
          mat=cfg["metal_d"], bevel=0.008)
    for i in range(3):
        a = math.radians(spin_deg) + i * math.tau / 3
        T.cube(p, (0.04, 0.12, 0.64), (px - 0.06, cy + math.cos(a) * 0.32,
                                        cz + math.sin(a) * 0.32),
               rot=(a, 0, 0), bevel=0.008, mat=cfg["metal_l"])
    # cargo crates on the deck
    for i in range(cfg["cargo"]):
        cxx = 0.55 + (i % 2) * 0.32
        cyy = -0.45 + (i // 2) * 0.36
        T.cube(p, (0.30, 0.30, 0.26), (cxx, cyy, DECK_H + 0.13), rot=(0, 0, 0.2 * i),
               bevel=0.010, mat=cfg["hull_l"])
        T.cube(p, (0.32, 0.32, 0.04), (cxx, cyy, DECK_H + 0.26), rot=(0, 0, 0.2 * i),
               bevel=0.004, mat=cfg["band"])
    # pennant on the mast
    if cfg["flags"]:
        T.cube(p, (0.36, 0.02, 0.20), (MAST_X + 0.20, MAST_Y, DECK_H + MAST_H - 0.28),
               bevel=0.003, mat=cfg["band"])
        T.cube(p, (0.30, 0.02, 0.16), (cx + 0.3, cy - 0.4, cz + rz + 0.06),
               bevel=0.003, mat=cfg["hull_l"])
    if cfg["crystal"]:
        T.cone(p, 0.07, 0.0, 0.26, (cx, cy, cz + rz + 0.20), verts=5, mat="crystal")
        T.ico(p, 0.035, (cx, cy, cz + rz + 0.34), sub=1, mat="crystalL")
        T.torus(p, 0.30, 0.022, (gx, gy, gz), rot=(0, 0, 0), maj=14, mino=5,
                mat="crystalL")
    return T.join(p, "SND_ship")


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
    T.MAT["crystal"] = T.toon("crystal", bands=(0.86, 1.02, 1.30), stops=(0.24, 0.55))
    T.MAT["crystalL"] = T.flat("crystalL")
    T.MAT["hole"] = T.flat("hole")

    deck = build_deck(cfg)
    ship = build_ship(cfg, spin_deg)
    for ob in (deck, ship):
        T.origin_to_world(ob)

    root = bpy.data.objects.new("SND_root", None)
    coll.objects.link(root)
    for ob in (deck, ship):
        ob.parent = root
        T.outline_of(coll, ob, 0.030).parent = root
    root.scale = (cfg["K"], cfg["K"], cfg["K"])
    return {"root": root, "K": cfg["K"], "cfg": cfg}
