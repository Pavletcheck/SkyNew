"""
SkyNew inferno tower (sun lens) — 2x2, 10 levels, 8 lens angles.

A narrow tower with a big focusing lens on top: stone/steel shaft, mirror rings,
a glowing crystal lens that turns (8 frames). No pad.

Tiers: stone -> steel -> gold -> obsidian + crystal.

Usage: inferno_model.build(level, coll) + set_angle(rig, deg)
"""

import bpy
import math

import template_scene as T

BASE_H = 0.40
LENS_Z = 2.05
BEAM_LOCAL = T.Vector((0.0, 0.0, LENS_Z))


def level_scale(level):
    return 1.350 + 0.045 * (level - 1)     # 1.35 .. 1.755


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv), "tier": 0,
        "base": "stoneD", "base_l": "stoneM",
        "wall": "stoneM", "wall_d": "stoneD", "wall_l": "stoneL",
        "metal": "iron", "metal_d": "ironD", "metal_l": "ironL",
        "trim": "stoneD", "trim_l": "stoneM",
        "lens": "crystal", "lens_l": "crystalL", "glow": "crystal",
        "height": 1.55, "mirrors": 2, "elite": False,
    }
    if lv <= 2:
        pass
    elif lv <= 4:
        cfg.update(tier=1, base="stoneM", base_l="stoneL", wall="stoneL",
                   wall_d="stoneM", metal="steel", metal_d="steelD",
                   metal_l="steelL", trim="steel", trim_l="steelL", height=1.62)
    elif lv <= 6:
        cfg.update(tier=2, base="ironD", base_l="steelL", wall="stoneM",
                   wall_d="stoneD", metal="steel", metal_d="steelD",
                   metal_l="steelL", trim="steel", trim_l="steelL", height=1.70,
                   mirrors=3)
    elif lv <= 8:
        cfg.update(tier=3, base="stoneD", base_l="stoneM", wall="stoneM",
                   wall_d="stoneD", metal="goldD", metal_d="bronzeD",
                   metal_l="goldL", trim="gold", trim_l="goldL", height=1.78,
                   mirrors=3)
    else:
        cfg.update(tier=4, base="obsidianD", base_l="obsidianL", wall="obsidian",
                   wall_d="obsidianD", wall_l="obsidianL", metal="goldD",
                   metal_d="bronzeD", metal_l="goldL", trim="gold", trim_l="goldL",
                   height=1.86, mirrors=3, elite=True)
    return cfg


def build_base(cfg):
    p = []
    T.cyl(p, 0.62, 0.14, (0, 0, 0.07), verts=8, mat=cfg["base"], bevel=0.016)
    T.cyl(p, 0.52, 0.16, (0, 0, 0.22), verts=8, mat=cfg["base_l"], bevel=0.014)
    for i in range(4):
        a = i * math.pi / 2 + math.pi / 4
        T.cube(p, (0.24, 0.12, 0.10), (math.cos(a) * 0.42, math.sin(a) * 0.42, 0.30),
               rot=(0, 0, a), bevel=0.008, mat=cfg["base_l"])
    return T.join(p, "SIF_base")


def build_tower(cfg):
    p = []
    z = BASE_H
    h = cfg["height"]
    T.cyl(p, 0.30, h, (0, 0, z + h / 2), verts=10, mat=cfg["wall"], bevel=0.012)
    T.cyl(p, 0.34, 0.06, (0, 0, z + h * 0.55), verts=10, mat=cfg["trim"], bevel=0.006)
    T.cyl(p, 0.34, 0.06, (0, 0, z + h * 0.80), verts=10, mat=cfg["trim"], bevel=0.006)
    # windows
    for f in (0.30, 0.52, 0.72):
        T.cube(p, (0.20, 0.05, 0.22), (0, 0.28, z + h * f), bevel=0.004, mat="hole")
        T.cube(p, (0.26, 0.04, 0.28), (0, 0.31, z + h * f), bevel=0.006, mat=cfg["trim_l"])
    # crown
    top = z + h
    T.cyl(p, 0.42, 0.10, (0, 0, top + 0.05), verts=12, mat=cfg["metal_d"], bevel=0.008)
    T.cyl(p, 0.34, 0.08, (0, 0, top + 0.13), verts=12, mat=cfg["metal"], bevel=0.006)
    # support arms for the lens
    for sy in (-1, 1):
        T.cube(p, (0.06, 0.06, 0.34), (0, sy * 0.30, top + 0.28), bevel=0.004,
               mat=cfg["metal_d"])
    return T.join(p, "SIF_tower")


def build_lens(cfg, angle_deg=0.0):
    p = []
    z = LENS_Z
    a0 = math.radians(angle_deg)
    # lens disc facing +X (normal along X), a ring + glowing core
    T.cyl(p, 0.34, 0.10, (0.10, 0, z), rot=(0, math.pi / 2, 0), verts=16,
          mat=cfg["metal_d"], bevel=0.010)
    T.cyl(p, 0.28, 0.06, (0.15, 0, z), rot=(0, math.pi / 2, 0), verts=16,
          mat=cfg["lens"])
    T.ico(p, 0.15, (0.20, 0, z), sub=2, mat=cfg["lens_l"])
    T.torus(p, 0.32, 0.030, (0.12, 0, z), rot=(0, math.pi / 2, 0), maj=18, mino=6,
            mat=cfg["metal_l"])
    # mirror plates on a rotating frame
    for i in range(cfg["mirrors"]):
        a = a0 + i * math.tau / cfg["mirrors"]
        px, py = math.cos(a) * 0.44, math.sin(a) * 0.44
        T.cube(p, (0.05, 0.20, 0.16), (px, py, z),
               rot=(0, 0, a + 0.5), bevel=0.006, mat=cfg["lens_l"])
    # focus sparks
    for i in range(4):
        a = a0 + i * 1.6
        T.ico(p, 0.022, (0.30 + 0.06 * math.cos(a), math.sin(a) * 0.16,
                         z + math.cos(a) * 0.16), sub=1, mat="crystalL")
    if cfg["elite"]:
        T.torus(p, 0.40, 0.022, (0.10, 0, z), rot=(0, math.pi / 2, 0), maj=18, mino=5,
                mat="crystalL")
    return T.join(p, "SIF_lens")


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
    T.MAT["crystal"] = T.toon("crystal", bands=(0.92, 1.14, 1.60), stops=(0.20, 0.46))
    T.MAT["crystalL"] = T.flat("crystalL")
    T.MAT["hole"] = T.flat("hole")

    base = build_base(cfg)
    tower = build_tower(cfg)
    lens = build_lens(cfg)
    for ob in (base, tower, lens):
        T.origin_to_world(ob)

    root = bpy.data.objects.new("SIF_root", None)
    coll.objects.link(root)
    for ob in (base, tower):
        ob.parent = root
        T.outline_of(coll, ob, 0.030).parent = root
    rig = bpy.data.objects.new("SIF_rig", None)
    coll.objects.link(rig)
    rig.parent = root
    lens.parent = rig
    T.outline_of(coll, lens, 0.024).parent = rig
    root.scale = (cfg["K"], cfg["K"], cfg["K"])
    return {"root": root, "rig": rig, "K": cfg["K"], "cfg": cfg,
            "beam_local": BEAM_LOCAL}


def set_angle(rig, deg):
    rig.rotation_euler = (0, 0, math.radians(deg))


def beam_world(rig, local):
    bpy.context.view_layer.update()
    return rig.matrix_world @ local
