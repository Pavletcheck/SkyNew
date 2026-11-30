"""
SkyNew air defense — 3x3, 10 levels, 8 crystal angles.

A floating crystal turret over a stone pedestal: stepped base, a rotating ring
with petals/orbit stones, a glowing crystal core (cyan/white), sparks.
No pad.

Tiers: stone -> steel -> gold -> obsidian + crystal.

Usage: airdef_model.build(level, coll) + set_angle(rig, deg)
"""

import bpy
import math

import template_scene as T

BASE_H = 0.48
CRYSTAL_Z = 1.34


def level_scale(level):
    return 1.180 + 0.060 * (level - 1)     # 1.18 .. 1.72


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv), "tier": 0,
        "base": "stoneD", "base_l": "stoneM", "base_d": "ironD",
        "metal": "iron", "metal_d": "ironD", "metal_l": "ironL",
        "trim": "stoneD", "trim_l": "stoneM",
        "core": "crystal", "core_l": "crystalL", "glow": "crystal",
        "petals": 3, "elite": False,
    }
    if lv <= 2:
        pass
    elif lv <= 4:
        cfg.update(tier=1, base="stoneM", base_l="stoneL", metal="steel",
                   metal_d="steelD", metal_l="steelL", trim="steel", trim_l="steelL")
    elif lv <= 6:
        cfg.update(tier=2, base="stoneM", base_l="stoneL", metal="gun",
                   metal_d="gunD", metal_l="gunL", trim="steel", trim_l="steelL")
    elif lv <= 8:
        cfg.update(tier=3, base="stoneD", base_l="stoneM", metal="goldD",
                   metal_d="bronzeD", metal_l="goldL", trim="gold", trim_l="goldL")
    else:
        cfg.update(tier=4, base="obsidianD", base_l="obsidianL", metal="goldD",
                   metal_d="bronzeD", metal_l="goldL", trim="gold", trim_l="goldL",
                   elite=True)
    return cfg


def build_base(cfg):
    p = []
    T.cyl(p, 0.92, 0.14, (0, 0, 0.07), verts=8, mat=cfg["base_d"], bevel=0.016)
    T.cyl(p, 0.84, 0.18, (0, 0, 0.22), verts=8, mat=cfg["base"], bevel=0.018)
    T.cyl(p, 0.70, 0.14, (0, 0, 0.38), verts=8, mat=cfg["base_l"], bevel=0.014)
    T.cyl(p, 0.78, 0.05, (0, 0, 0.31), verts=8, mat=cfg["trim"], bevel=0.006)
    for i in range(6):
        a = i * math.tau / 6 + math.pi / 6
        T.ico(p, 0.028, (math.cos(a) * 0.74, math.sin(a) * 0.74, 0.34), sub=1,
              mat=cfg["metal_l"])
    # stone petals around the pedestal top
    for i in range(4):
        a = i * math.pi / 2 + math.pi / 4
        T.cube(p, (0.34, 0.16, 0.12), (math.cos(a) * 0.56, math.sin(a) * 0.56, 0.48),
               rot=(0, 0, a), bevel=0.012, mat=cfg["base_l"])
    # support struts (the turret floats but is anchored)
    for i in range(3):
        a = i * math.tau / 3 + 0.5
        T.cube(p, (0.06, 0.06, 0.34), (math.cos(a) * 0.34, math.sin(a) * 0.34, 0.62),
               rot=(math.sin(a) * 0.3, math.cos(a) * 0.3, 0), bevel=0.004,
               mat=cfg["metal_d"])
    return T.join(p, "SNAD_base")


def build_crystal(cfg, angle_deg=0.0):
    p = []
    z = CRYSTAL_Z
    a0 = math.radians(angle_deg)
    # core: two cones (octahedron) + white tip
    T.cone(p, 0.20, 0.0, 0.34, (0, 0, z + 0.17), verts=6, mat=cfg["core"])
    T.cone(p, 0.20, 0.0, 0.30, (0, 0, z - 0.15), rot=(math.pi, 0, 0), verts=6,
           mat=cfg["core"])
    T.ico(p, 0.085, (0, 0, z + 0.02), sub=2, mat=cfg["core_l"])
    # horizontal ring
    T.torus(p, 0.42, 0.028, (0, 0, z), maj=20, mino=6, mat=cfg["metal"])
    # petals / orbit stones rotate with the crystal
    for i in range(cfg["petals"] + (2 if cfg["elite"] else 0)):
        a = a0 + i * math.tau / (cfg["petals"] + (2 if cfg["elite"] else 0))
        px, py = math.cos(a) * 0.52, math.sin(a) * 0.52
        T.cube(p, (0.26, 0.08, 0.10), (px, py, z), rot=(0, 0, a + 0.4), bevel=0.008,
               mat=cfg["metal_l"])
        T.ico(p, 0.045, (math.cos(a) * 0.66, math.sin(a) * 0.66, z + 0.06), sub=1,
              mat=cfg["core"])
    # sparks
    for i in range(5):
        a = a0 + i * 1.35
        T.ico(p, 0.022, (math.cos(a) * 0.34, math.sin(a) * 0.34,
                         z + 0.26 + 0.06 * math.sin(i * 2.1)), sub=1, mat="crystalL")
    if cfg["elite"]:
        T.cone(p, 0.07, 0.0, 0.26, (0, 0, z + 0.52), verts=5, mat="crystal")
    return T.join(p, "SNAD_crystal")


def build(level, coll):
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

    base = build_base(cfg)
    crystal = build_crystal(cfg)
    T.origin_to_world(base)
    T.origin_to_world(crystal)

    root = bpy.data.objects.new("SNAD_root", None)
    coll.objects.link(root)
    base.parent = root
    T.outline_of(coll, base, 0.030).parent = root

    rig = bpy.data.objects.new("SNAD_rig", None)
    coll.objects.link(rig)
    rig.parent = root
    crystal.parent = rig
    T.outline_of(coll, crystal, 0.024).parent = rig
    root.scale = (cfg["K"], cfg["K"], cfg["K"])
    return {"root": root, "rig": rig, "K": cfg["K"], "cfg": cfg,
            "beam_local": T.Vector((0, 0, CRYSTAL_Z))}


def set_angle(rig, deg):
    rig.rotation_euler = (0, 0, math.radians(deg))


def beam_world(rig, local):
    bpy.context.view_layer.update()
    return rig.matrix_world @ local
