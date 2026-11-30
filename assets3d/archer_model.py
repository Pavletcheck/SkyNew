"""
SkyNew archer tower — 3x3, 10 levels, rotating ballista (16 angles).

Same rig/scale as the cannon: design scale 1.0 = plinth radius, scaled by
K(level) 0.70..1.30, so the tower is ~1.4 -> 2.6 tiles wide and noticeably
taller than the cannon at every level.

Level ladder:
  1-2  timber tower on a dirt/wood plinth, iron bands
  3-4  stone footing, timber upper, iron
  5-6  stone tower, steel ballista
  7-8  stone + bronze/gold trim, gold ballista
  9    gilded
  10   obsidian + crystal

Usage: archer_model.build(level, coll)
"""

import bpy
import math
from mathutils import Vector, Matrix

import template_scene as T

Z0 = 0.42          # plinth top
BODY_H = 1.45      # design height of the shaft
TOP_DECK = 0.16
BALLISTA_Z = Z0 + BODY_H + TOP_DECK
BOLT_LOCAL = Vector((1.06, 0.0, BALLISTA_Z + 0.45))


def level_scale(level):
    return 0.700 + 0.056 * (level - 1)


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv),
        "stone": False, "wood_body": True,
        "wall": "wood", "wall_d": "woodD", "wall_l": "woodL",
        "trim": "iron", "trim_d": "ironD", "trim_l": "ironL",
        "metal": "iron", "metal_d": "ironD", "metal_l": "ironL",
        "accent": "iron", "accent_l": "ironL",
        "stone_c": "stoneM", "stone_d": "stoneD",
        "gold": False, "elite": False, "balcony": False,
        "body_h": BODY_H,
    }
    if lv in (3, 4):
        cfg.update(stone=True, stone_c="stoneM", trim="steel", trim_d="steelD",
                   trim_l="steelL", metal="steel", metal_d="steelD", metal_l="steelL")
    if lv in (5, 6):
        cfg.update(stone=True, wood_body=False, wall="stone", wall_d="stoneD",
                   wall_l="stoneL", stone_c="stone", metal="gun", metal_d="gunD",
                   metal_l="gunL", accent="steel", accent_l="steelL", body_h=1.52)
    if lv in (7, 8):
        cfg.update(stone=True, wood_body=False, wall="stone", wall_d="stoneD",
                   wall_l="stoneL", stone_c="stone", metal="gun", metal_d="gunD",
                   metal_l="gunL", accent="bronze", accent_l="goldD",
                   balcony=True, body_h=1.55)
    if lv == 9:
        cfg.update(stone=True, wood_body=False, wall="stoneL", wall_d="stoneM",
                   wall_l="stoneL", stone_c="stone", metal="bronze", metal_d="bronzeD",
                   metal_l="goldL", accent="goldD", accent_l="goldL",
                   balcony=True, body_h=1.58)
    if lv == 10:
        cfg.update(stone=True, wood_body=False, wall="obsidian", wall_d="obsidianD",
                   wall_l="obsidianL", stone_c="obsidianD", metal="goldD",
                   metal_d="bronzeD", metal_l="goldL", accent="crystal",
                   accent_l="crystalL", balcony=True, elite=True, body_h=1.62)
    if lv >= 8:
        cfg["gold"] = True
    if lv == 1:
        cfg.update(trim="iron", trim_d="ironD", trim_l="ironL", accent="iron")
    return cfg


def _ring_bolts(parts, r, z, n, mat, mat_l=None, s=0.024):
    for i in range(n):
        a = i * math.tau / n + math.pi / n
        T.ico(parts, s, (math.cos(a) * r, math.sin(a) * r, z), sub=1, mat=mat)
        if mat_l:
            T.ico(parts, s * 0.55, (math.cos(a) * r, math.sin(a) * r, z + s), sub=1, mat=mat_l)


def build_plinth(cfg):
    p = []
    stone = cfg["stone"]
    T.cyl(p, 1.000, 0.070, (0, 0, 0.035), verts=8, mat="ironD", bevel=0.010)
    T.cyl(p, 0.965, 0.130, (0, 0, 0.135), verts=8,
          mat=cfg["stone_d"] if stone else "woodD", bevel=0.014)
    T.cyl(p, 0.905, 0.085, (0, 0, 0.238), verts=8,
          mat="stoneD" if stone else "woodDD", bevel=0.012)
    T.cyl(p, 0.860, 0.105, (0, 0, 0.333), verts=8,
          mat=cfg["stone_c"] if stone else "wood", bevel=0.014)
    T.cyl(p, 0.905, 0.030, (0, 0, 0.288), verts=8, mat=cfg["trim"], bevel=0.006)
    _ring_bolts(p, 0.82, 0.386, 8, cfg["metal_d"], cfg["trim_l"], 0.026)

    # steps up to the door on the +Y (screen left-down) side
    for i in range(3):
        T.cube(p, (0.46 - i * 0.06, 0.13, 0.075), (0.10, 0.80 - i * 0.10, 0.20 - i * 0.055),
               bevel=0.012, mat=cfg["stone_d"] if stone else "woodD")
    return T.join(p, "SNA_plinth")


def build_body(cfg):
    p = []
    h = cfg["body_h"]
    seg = 5
    for i in range(seg):
        f0 = i / seg
        hw = 0.615 - 0.115 * f0
        z = Z0 + h * f0 + h / (2 * seg)
        T.cube(p, (hw * 2, hw * 2, h / seg + 0.004), (0, 0, z), bevel=0.014,
               mat=cfg["wall"])
        if i:
            T.cube(p, (hw * 2 + 0.035, hw * 2 + 0.035, 0.030), (0, 0, Z0 + h * f0),
                   bevel=0.006, mat=cfg["trim"])
    hw_top = 0.615 - 0.115

    # corner posts / quoins
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        if cfg["wood_body"]:
            T.cube(p, (0.105, 0.105, h + 0.02), (sx * 0.60, sy * 0.60, Z0 + h / 2),
                   bevel=0.018, mat="woodD")
        else:
            for k in range(5):
                sz = 0.09
                T.cube(p, (0.135, 0.135, sz), (sx * (0.60 - k * 0.018),
                                               sy * (0.60 - k * 0.018),
                                               Z0 + 0.06 + k * (h / 5)),
                       bevel=0.010, mat=cfg["stone_d"])

    # door on +Y face, arrow slits on +X / +Y
    T.cube(p, (0.32, 0.10, 0.42), (0.05, 0.625, Z0 + 0.21), bevel=0.012, mat="hole")
    T.cube(p, (0.38, 0.055, 0.46), (0.05, 0.655, Z0 + 0.23), bevel=0.016, mat=cfg["trim_d"])
    T.cube(p, (0.28, 0.055, 0.36), (0.05, 0.685, Z0 + 0.23), bevel=0.010, mat="hole")
    for zz in (0.62, 0.98):
        T.cube(p, (0.07, 0.05, 0.20), (0.24, 0.575, Z0 + zz), bevel=0.006, mat="hole")
        T.cube(p, (0.05, 0.07, 0.20), (0.575, 0.24, Z0 + zz), bevel=0.006, mat="hole")

    # balcony ring (7+): planks on brackets
    if cfg["balcony"]:
        z = Z0 + h - 0.02
        for sx in (-1, 1):
            T.cube(p, (0.22, 1.50, 0.055), (sx * 0.72, 0, z), bevel=0.008, mat="woodD")
            T.cube(p, (1.50, 0.22, 0.055), (0, sx * 0.72, z), bevel=0.008, mat="woodD")
        for i in range(6):
            a = -0.75 + i * 0.30
            T.cube(p, (0.06, 0.06, 0.26), (math.cos(a) * 0.86, math.sin(a) * 0.86, z + 0.14),
                   bevel=0.006, mat="woodD")
        for i in range(4):
            a = i * math.pi / 2 + math.pi / 4
            T.cube(p, (0.08, 0.08, 0.24), (math.cos(a) * 0.74, math.sin(a) * 0.74, z - 0.16),
                   rot=(0.6, 0.6, 0), bevel=0.006, mat=cfg["trim_d"])
    return T.join(p, "SNA_body")


def build_top(cfg):
    p = []
    z = Z0 + cfg["body_h"]
    # overhanging deck on brackets
    T.cube(p, (1.24, 1.24, 0.09), (0, 0, z + 0.045), bevel=0.012, mat=cfg["wall_d"])
    T.cube(p, (1.16, 1.16, 0.09), (0, 0, z + 0.12), bevel=0.012, mat=cfg["wall_l"])
    for sx, sy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        for t in (-0.36, 0.0, 0.36):
            if sx:
                T.cube(p, (0.12, 0.10, 0.20), (sx * 0.56, t, z - 0.02), bevel=0.006,
                       mat=cfg["trim_d"])
            else:
                T.cube(p, (0.10, 0.12, 0.20), (t, sy * 0.56, z - 0.02), bevel=0.006,
                       mat=cfg["trim_d"])
    # slim crenellations
    for sx, sy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        for i in range(2):
            t = (i - 0.5) * 0.44
            if sx:
                T.cube(p, (0.11, 0.22, 0.18), (sx * 0.56, t, z + 0.25), bevel=0.010,
                       mat=cfg["wall_d"])
            else:
                T.cube(p, (0.22, 0.11, 0.18), (t, sy * 0.56, z + 0.25), bevel=0.010,
                       mat=cfg["wall_d"])
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        T.cube(p, (0.20, 0.20, 0.22), (sx * 0.52, sy * 0.52, z + 0.27), bevel=0.012,
               mat=cfg["wall_d"])
    # turntable
    T.cyl(p, 0.46, 0.06, (0, 0, z + 0.20), verts=24, mat=cfg["metal_d"], bevel=0.012)
    T.cyl(p, 0.38, 0.06, (0, 0, z + 0.25), verts=24, mat=cfg["metal"], bevel=0.010)
    T.torus(p, 0.41, 0.022, (0, 0, z + 0.23), maj=24, mino=7, mat=cfg["accent"])
    for i in range(8):
        a = i * math.tau / 8 + math.pi / 8
        T.ico(p, 0.018, (math.cos(a) * 0.36, math.sin(a) * 0.36, z + 0.28), sub=1,
              mat=cfg["accent_l"])
    return T.join(p, "SNA_top")


def build_ballista(cfg):
    p = []
    z = BALLISTA_Z + 0.34
    m, md, ml = cfg["metal"], cfg["metal_d"], cfg["metal_l"]
    # mount block + stock
    T.cube(p, (0.34, 0.30, 0.20), (0.02, 0, z - 0.13), bevel=0.016, mat=md)
    T.cube(p, (1.30, 0.17, 0.14), (0.12, 0, z), bevel=0.022, mat="woodD")
    T.cube(p, (0.26, 0.24, 0.18), (-0.50, 0, z + 0.01), bevel=0.014, mat=md)
    # bow mount + arms swept back
    T.cyl(p, 0.10, 0.22, (0.50, 0, z), rot=(math.pi / 2, 0, 0), verts=12, mat=m,
          bevel=0.010)
    ang = math.radians(40)
    for sy in (-1, 1):
        L = 0.78
        cx = 0.50 - math.sin(ang) * L * 0.5
        cy = sy * math.cos(ang) * L * 0.5
        T.cube(p, (L, 0.065, 0.085), (cx, cy, z), rot=(0, 0, -sy * ang), bevel=0.014,
               mat=m)
        tipx = 0.50 - math.sin(ang) * L
        tipy = sy * math.cos(ang) * L
        T.ico(p, 0.055, (tipx, tipy, z), sub=1, mat=cfg["accent"])
        T.cone(p, 0.042, 0.0, 0.11, (tipx - 0.02, tipy * 1.02, z),
               rot=(math.pi / 2, 0, 0), verts=6, mat=cfg["accent_l"])
    # string across the arms
    T.cyl(p, 0.015, 1.02, (0.06, 0, z + 0.01), rot=(math.pi / 2, 0, 0), verts=6, mat="hole")
    # bolt in the groove, tip forward
    T.cyl(p, 0.040, 1.10, (0.28, 0, z + 0.11), rot=(0, math.pi / 2, 0), verts=8, mat="wood")
    T.cone(p, 0.075, 0.0, 0.20, (0.93, 0, z + 0.11), rot=(0, math.pi / 2, 0), verts=6,
           mat=cfg["accent_l"] if cfg["gold"] else ml)
    for i in range(3):
        T.cube(p, (0.03, 0.15, 0.12), (0.10 + i * 0.14, 0, z + 0.10), bevel=0.004,
               mat=cfg["accent"])
    # winch + sight
    T.cyl(p, 0.085, 0.24, (-0.52, 0, z - 0.04), rot=(math.pi / 2, 0, 0), verts=12, mat=m)
    T.cube(p, (0.05, 0.05, 0.17), (0.12, 0.11, z + 0.15), bevel=0.004, mat=cfg["accent"])
    if cfg["elite"]:
        T.torus(p, 0.135, 0.028, (0.50, 0, z), rot=(0, math.pi / 2, 0), maj=6, mino=6,
                mat="crystal")
        T.cone(p, 0.050, 0.0, 0.18, (-0.10, 0, z + 0.24), verts=5, mat="crystal")
        T.ico(p, 0.032, (-0.10, 0, z + 0.33), sub=1, mat="crystalL")
    return T.join(p, "SNA_ballista")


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

    plinth = build_plinth(cfg)
    body = build_body(cfg)
    top = build_top(cfg)
    ballista = build_ballista(cfg)

    for ob in (plinth, body, top, ballista):
        T.origin_to_world(ob)
    dz = cfg["body_h"] - BODY_H
    if abs(dz) > 1e-6:
        ballista.data.transform(Matrix.Translation(Vector((0, 0, dz))))

    static = [plinth, body, top]
    bl = T.outline_of(coll, ballista, 0.026)
    for ob in static:
        T.outline_of(coll, ob, 0.030)

    rig = bpy.data.objects.new("SNA_rig", None)
    coll.objects.link(rig)
    ballista.parent = rig
    bl.parent = rig

    root = bpy.data.objects.new("SNA_root", None)
    coll.objects.link(root)
    rig.parent = root
    for ob in list(coll.objects):
        if ob.type == "MESH" and ob.parent is None:
            ob.parent = root
    root.scale = (cfg["K"], cfg["K"], cfg["K"])

    muzzle = Vector((BOLT_LOCAL.x, BOLT_LOCAL.y, BOLT_LOCAL.z + dz))
    return {"root": root, "rig": rig, "muzzle_local": muzzle, "K": cfg["K"], "cfg": cfg}


def set_angle(rig, angle_deg):
    rig.rotation_euler = (0, 0, math.radians(angle_deg))


def muzzle_world(rig, local):
    bpy.context.view_layer.update()
    return rig.matrix_world @ local
