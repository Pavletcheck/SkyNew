"""
SkyNew rock_thrower — 3x3, 10 levels, one static view.

Squat stone/timber platform with a short wide tube angled up-right, stone shots
piled beside. No pad: the masonry base is part of the building.

Tiers: 1-2 timber + stone, 3-4 stone, 5-6 iron, 7-8 gold, 9-10 obsidian+crystal.

Usage: rock_thrower_model.build(level, coll)
"""

import bpy
import math
from mathutils import Vector, Matrix

import template_scene as T

BASE_H = 0.40
TILT = -38.0          # degrees, muzzle points up-right
TUBE_LEN = 0.96


def level_scale(level):
    return 1.150 + 0.045 * (level - 1)     # 1.15 .. 1.555


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv), "tier": 0,
        "wall": "stoneD", "wall_l": "stoneM", "wall_d": "ironD",
        "beam": "woodD", "beam_l": "wood",
        "metal": "iron", "metal_d": "ironD", "metal_l": "ironL",
        "accent": "iron", "accent_l": "ironL",
        "shot": "stoneM", "shot_l": "stoneL",
        "crystal": False,
    }
    if lv <= 2:
        pass
    elif lv <= 4:
        cfg.update(tier=1, wall="stoneD", wall_l="stoneM", beam="woodD",
                   beam_l="wood", metal="stoneD", metal_d="stoneM")
    elif lv <= 6:
        cfg.update(tier=2, wall="ironD", wall_l="stoneM", beam="gun", beam_l="gunL",
                   metal="steel", metal_d="steelD", metal_l="steelL",
                   shot="stoneD", shot_l="stoneM")
    elif lv <= 8:
        cfg.update(tier=3, wall="stoneD", wall_l="stoneM", beam="woodDD",
                   beam_l="woodD", metal="bronze", metal_d="bronzeD", metal_l="goldL",
                   accent="gold", accent_l="goldL", shot="stoneD")
    else:
        cfg.update(tier=4, wall="obsidianD", wall_l="obsidianL", beam="obsidian",
                   beam_l="obsidianL", metal="goldD", metal_d="bronzeD", metal_l="goldL",
                   accent="crystal", accent_l="crystalL", shot="obsidian",
                   crystal=True)
    return cfg


def build_base(cfg):
    p = []
    # squat masonry platform (part of the building)
    T.cyl(p, 1.02, 0.16, (0, 0, 0.08), verts=8, mat=cfg["wall_d"], bevel=0.020)
    T.cyl(p, 0.96, 0.16, (0, 0, 0.24), verts=8, mat=cfg["wall"], bevel=0.020)
    T.cyl(p, 0.86, 0.10, (0, 0, 0.36), verts=8, mat=cfg["wall_l"], bevel=0.014)
    for i in range(8):
        a = i * math.tau / 8 + math.pi / 8
        T.ico(p, 0.030, (math.cos(a) * 0.90, math.sin(a) * 0.90, 0.33), sub=1,
              mat=cfg["metal_d"])
    # timber cheeks under the tube
    for sy in (-1, 1):
        T.cube(p, (0.78, 0.13, 0.34), (-0.10, sy * 0.30, BASE_H + 0.14), bevel=0.020,
               mat=cfg["beam"])
    T.cube(p, (0.20, 0.74, 0.16), (-0.44, 0, BASE_H + 0.10), bevel=0.014,
           mat=cfg["beam_l"])
    return T.join(p, "SNB_base")


def build_tube(cfg):
    p = []
    z = BASE_H + 0.34
    # wide, short tube along +X, tilted up
    T.cone(p, 0.30, 0.24, TUBE_LEN, (0.10, 0, 0), rot=(0, math.pi / 2, 0), verts=18,
           mat=cfg["metal"], bevel=0.014)
    T.sphere(p, 0.30, (-0.40, 0, 0), scale=(0.9, 1, 1), seg=18, ring=10,
             mat=cfg["metal"])
    T.cyl(p, 0.32, 0.10, (-0.44, 0, 0), rot=(0, math.pi / 2, 0), verts=16,
          mat=cfg["metal_d"], bevel=0.012)
    # reinforcing bands
    for bx in (-0.20, 0.16, 0.46):
        T.cyl(p, 0.295 - (bx + 0.3) * 0.05, 0.075, (bx, 0, 0), rot=(0, math.pi / 2, 0),
              verts=18, mat=cfg["accent"], bevel=0.010)
    # muzzle bell + bore
    T.cyl(p, 0.255, 0.11, (0.60, 0, 0), rot=(0, math.pi / 2, 0), verts=16,
          mat=cfg["metal_d"], bevel=0.012)
    T.torus(p, 0.235, 0.028, (0.655, 0, 0), rot=(0, math.pi / 2, 0), maj=16, mino=6,
            mat=cfg["accent"])
    T.cyl(p, 0.185, 0.07, (0.64, 0, 0), rot=(0, math.pi / 2, 0), verts=14, mat="hole")
    # breech knob
    T.sphere(p, 0.10, (-0.56, 0, 0), seg=12, ring=8, mat=cfg["metal_d"])
    T.torus(p, 0.08, 0.02, (-0.62, 0, 0), rot=(0, math.pi / 2, 0), maj=12, mino=5,
            mat=cfg["accent"])
    # elevation wedge + rivets
    T.cube(p, (0.22, 0.44, 0.12), (-0.30, 0, -0.30), bevel=0.014, mat=cfg["metal_d"])
    for i in range(5):
        a = i * math.pi / 2.5
        T.ico(p, 0.018, (-0.20, math.cos(a) * 0.30, math.sin(a) * 0.30), sub=1,
              mat=cfg["accent_l"])
    if cfg["crystal"]:
        T.torus(p, 0.26, 0.026, (0.50, 0, 0), rot=(0, math.pi / 2, 0), maj=6, mino=6,
                mat="crystal")
        T.cone(p, 0.05, 0.0, 0.22, (-0.10, 0, 0.34), verts=5, mat="crystal")
    tube = T.join(p, "SNB_tube")
    piv = Vector((0, 0, z))
    M = (Matrix.Translation(piv) @ Matrix.Rotation(math.radians(TILT), 4, "Y")
         @ Matrix.Translation(-piv))
    tube.data.transform(M)
    return tube


def build_shots(cfg):
    p = []
    spots = [(0.62, 0.56, 0.10), (0.46, 0.74, 0.09), (0.72, 0.34, 0.08),
             (-0.74, 0.52, 0.09), (-0.58, 0.70, 0.075)]
    for i, (x, y, r) in enumerate(spots):
        T.sphere(p, r, (x, y, r * 0.9), seg=14, ring=9, mat=cfg["shot"])
        T.ico(p, r * 0.30, (x - r * 0.3, y - r * 0.3, r * 1.5), sub=1,
              mat=cfg["shot_l"])
    return T.join(p, "SNB_shots")


MUZZLE_LOCAL = None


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
    T.MAT["crystal"] = T.toon("crystal", bands=(0.86, 1.02, 1.30), stops=(0.24, 0.55))
    T.MAT["crystalL"] = T.flat("crystalL")
    T.MAT["hole"] = T.flat("hole")

    base = build_base(cfg)
    tube = build_tube(cfg)
    shots = build_shots(cfg)
    for ob in (base, tube, shots):
        T.origin_to_world(ob)

    root = bpy.data.objects.new("SNB_root", None)
    coll.objects.link(root)
    rig = bpy.data.objects.new("SNB_rig", None)
    coll.objects.link(rig)
    rig.parent = root
    for ob in (base, shots):
        ob.parent = root
        T.outline_of(coll, ob, 0.030).parent = root
    tube.parent = rig
    T.outline_of(coll, tube, 0.030).parent = rig
    root.scale = (cfg["K"], cfg["K"], cfg["K"])

    piv = Vector((0, 0, BASE_H + 0.34))
    M = (Matrix.Translation(piv) @ Matrix.Rotation(math.radians(TILT), 4, "Y")
         @ Matrix.Translation(-piv))
    muzzle = (M @ Vector((0.705, 0, BASE_H + 0.34)).to_4d()).to_3d()
    return {"root": root, "rig": rig, "K": cfg["K"], "cfg": cfg, "muzzle_local": muzzle}


def set_angle(rig, angle_deg):
    rig.rotation_euler = (0, 0, math.radians(angle_deg))


def muzzle_world(rig, local):
    bpy.context.view_layer.update()
    return rig.matrix_world @ local
