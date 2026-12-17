"""
SkyNew yadrostrel — parametric 10-level gun on a 3x3 platform.

Silhouette is shared by all levels (wide octagonal plinth, two spoked wheels,
trail beam, turntable + cheeks, tapered barrel); level 1..10 upgrade materials
and greebles:
   1-2 wood + wrought iron       3-4 oak + steel
   5-6 stone plinth + gunmetal   7-8 bronze/gold fittings
   9   gilded elite              10  obsidian + crystal core

The turret (turntable, cheeks, barrel) rotates around Z for the 16 angles.
Built at "design scale" (plinth radius = 1.0, barrel axis at z = 0.86), then the
root empty scales the rig by K(level): plinth 1.45 tiles at lvl 1 -> 2.60 at lvl 10.

Usage (inside Blender):
    import sys; sys.path.insert(0, ROOT + "/assets3d")
    import yadrostrel_model; info = yadrostrel_model.build(level, coll)
"""

import bpy
import math
from mathutils import Vector, Matrix

import template_scene as T

BASE_R = 1.0
BARREL_Z = 0.99
TRUNNION_Z = 0.99
BARREL_TILT = -8.0
MUZZLE_LOCAL = Vector((0.905, 0.0, BARREL_Z))   # bore centre, tilted in build()


def level_scale(level):
    """Plinth diameter in tiles: 1.45 at lvl 1 -> 2.60 at lvl 10."""
    return 0.725 + 0.065 * (level - 1)


def level_config(level):
    lv = level
    cfg = {
        "level": lv,
        "K": level_scale(lv),
        "deck": "wood", "deck_d": "woodD", "rim": "woodD",
        "metal": "iron", "metal_d": "ironD", "metal_l": "ironL",
        "accent": "bronze", "accent_l": "goldD", "band_mat": "ironD",
        "stone": False, "gold_heavy": lv >= 7, "elite": lv >= 10,
        "bands": 2, "shields": lv >= 6, "ammo": lv >= 3,
        "posts": lv >= 2, "crystal": lv >= 10, "tall": 0.0,
    }
    if lv >= 2:
        cfg.update(accent="gold", accent_l="goldL", band_mat="gold")
    if lv in (3, 4):
        cfg.update(metal="steel", metal_d="steelD", metal_l="steelL", bands=3, tall=0.02)
    if lv in (5, 6):
        cfg.update(metal="gun", metal_d="gunD", metal_l="gunL", bands=3,
                   deck="stoneM", deck_d="stoneD", rim="stoneD", stone=True, tall=0.03)
    if lv in (7, 8):
        cfg.update(metal="gun", metal_d="gunD", metal_l="gunL", bands=4,
                   deck="stone", deck_d="stoneM", rim="bronze", stone=True, tall=0.05)
    if lv == 9:
        cfg.update(metal="bronze", metal_d="bronzeD", metal_l="goldL", bands=4,
                   deck="bronze", deck_d="bronzeD", rim="goldD", accent="goldL",
                   accent_l="goldL", stone=True, tall=0.06)
    if lv == 10:
        cfg.update(metal="obsidian", metal_d="obsidianD", metal_l="obsidianL", bands=4,
                   deck="obsidian", deck_d="obsidianD", rim="gold",
                   accent="crystal", accent_l="crystalL", stone=True, tall=0.08)
    if lv == 1:
        cfg.update(accent="bronze", accent_l="goldD", band_mat="ironD")
    return cfg


# ---------------------------------------------------------------- wheel
def wheel(parts, y, cfg, big=0.0):
    R = 0.365 + big
    x, z = -0.10, 0.300 + R
    rot = (math.pi / 2, 0, 0)
    m, md, ml = cfg["metal"], cfg["metal_d"], cfg["metal_l"]
    # tyre + outer rim
    T.cyl(parts, R, 0.150, (x, y, z), rot=rot, verts=28, mat=md, bevel=0.024)
    T.torus(parts, R - 0.010, 0.034, (x, y, z), rot=rot, maj=26, mino=7, mat=m)
    # wooden felly + face
    T.cyl(parts, R - 0.062, 0.170, (x, y, z), rot=rot, verts=28, mat="wood", bevel=0.018)
    T.cyl(parts, R - 0.105, 0.185, (x, y, z), rot=rot, verts=24, mat="woodD", bevel=0.014)
    # spokes
    for i in range(6):
        a = i * math.pi / 3 + math.pi / 12
        T.cube(parts, (0.070, 0.150, 2 * (R - 0.115)), (x, y, z), rot=(0, a, 0),
               bevel=0.016, mat="woodD")
    # hub
    T.cyl(parts, 0.118, 0.200, (x, y, z), rot=rot, verts=16, mat=m, bevel=0.018)
    T.cyl(parts, 0.074, 0.220, (x, y, z), rot=rot, verts=14, mat=cfg["accent"], bevel=0.012)
    T.cyl(parts, 0.030, 0.240, (x, y, z), rot=rot, verts=10, mat=cfg["accent_l"])
    # iron studs on the felly
    for i in range(6):
        a = i * math.pi / 3 + math.pi / 12
        T.ico(parts, 0.015, (x + math.cos(a) * (R - 0.062), y, z + math.sin(a) * (R - 0.062)),
              sub=1, mat=ml)


# ---------------------------------------------------------------- platform
def build_platform(cfg):
    p = []
    stone = cfg["stone"]
    # tiered octagonal plinth (0.00 .. 0.31)
    T.cyl(p, 1.000, 0.070, (0, 0, 0.035), verts=8, mat="ironD", bevel=0.010)
    T.cyl(p, 0.965, 0.105, (0, 0, 0.122), verts=8,
          mat="stoneD" if stone else "woodD", bevel=0.014)
    T.cyl(p, 0.910, 0.070, (0, 0, 0.210), verts=8, mat=cfg["rim"], bevel=0.012)
    T.cyl(p, 0.870, 0.090, (0, 0, 0.290), verts=8,
          mat="woodL" if cfg["level"] <= 2 else cfg["deck"], bevel=0.014)

    # deck pattern
    if stone:
        for i in range(4):
            a = i * math.pi / 4 + math.pi / 8
            T.cube(p, (0.80, 0.030, 0.012), (0, 0, 0.337), rot=(0, 0, a), bevel=0.003,
                   mat=cfg["deck_d"])
    else:
        for gy in (-0.36, -0.12, 0.12, 0.36):
            T.cube(p, (1.10, 0.026, 0.010), (0, gy, 0.338), bevel=0.003, mat=cfg["deck_d"])
        T.cube(p, (0.026, 1.10, 0.010), (0.02, 0, 0.338), bevel=0.003, mat=cfg["deck_d"])

    # rim band + rivets
    T.cyl(p, 0.885, 0.032, (0, 0, 0.258), verts=8, mat=cfg["rim"], bevel=0.008)
    for i in range(8):
        a = i * math.pi / 4 + math.pi / 8
        r = 0.835
        T.ico(p, 0.028, (math.cos(a) * r, math.sin(a) * r, 0.300), sub=1, mat=cfg["metal_d"])
        T.ico(p, 0.013, (math.cos(a) * r, math.sin(a) * r, 0.318), sub=1,
              mat=cfg["accent_l"] if cfg["gold_heavy"] else cfg["metal_l"])

    # corner bollards
    if cfg["posts"]:
        for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
            bx, by = sx * 0.700, sy * 0.700
            T.cyl(p, 0.088, 0.150, (bx, by, 0.395), verts=12, mat=cfg["deck_d"], bevel=0.016)
            T.cyl(p, 0.096, 0.030, (bx, by, 0.482), verts=12, mat=cfg["rim"], bevel=0.006)
            T.ico(p, 0.050, (bx, by, 0.512), sub=1,
                  mat=cfg["accent"] if cfg["gold_heavy"] else cfg["metal_d"])
            if cfg["gold_heavy"]:
                T.ico(p, 0.028, (bx, by, 0.540), sub=1, mat=cfg["accent_l"])
            if cfg["crystal"]:
                T.cone(p, 0.055, 0.0, 0.150, (bx, by, 0.600), verts=6, mat="crystal")

    # ammo pile + crate, kept clear of the barrel sweep
    if cfg["ammo"]:
        for i, (ax, ay, r) in enumerate(((-0.58, 0.56, 0.080), (-0.42, 0.62, 0.072),
                                         (-0.55, 0.60, 0.070))):
            T.sphere(p, r, (ax, ay, 0.345 + (0.03 if i == 2 else 0.0)), seg=14, ring=9,
                     mat=cfg["metal_d"])
            T.ico(p, 0.011, (ax - 0.02, ay - 0.02, 0.345 + r * 0.85), sub=1,
                  mat=cfg["metal_l"])
    if cfg["level"] >= 4:
        T.cube(p, (0.26, 0.22, 0.19), (-0.60, -0.50, 0.435), rot=(0, 0, math.radians(18)),
               bevel=0.016, mat="woodD")
        T.cube(p, (0.275, 0.235, 0.032), (-0.60, -0.50, 0.540), rot=(0, 0, math.radians(18)),
               bevel=0.008, mat=cfg["metal_d"])
        T.ico(p, 0.017, (-0.60, -0.50, 0.560), sub=1, mat=cfg["accent"])

    return T.join(p, "SNC_platform")


def build_axle(cfg):
    p = []
    T.cyl(p, 0.068, 1.26, (-0.13, 0, 0.650), rot=(math.pi / 2, 0, 0), verts=16,
          mat=cfg["metal_d"], bevel=0.010)
    for sy in (-1, 1):
        T.torus(p, 0.084, 0.020, (-0.13, sy * 0.40, 0.650), rot=(math.pi / 2, 0, 0),
                maj=16, mino=6, mat=cfg["accent"])
    return T.join(p, "SNC_axle")


def build_trail(cfg):
    p = []
    # thick trail beam sloping to the rear, iron shoe and tow ring, all on the deck
    T.cube(p, (0.52, 0.19, 0.155), (-0.66, 0, 0.375), rot=(0, math.radians(12), 0),
           bevel=0.040, mat="wood")
    T.cube(p, (0.19, 0.21, 0.115), (-0.92, 0, 0.310), bevel=0.026, mat=cfg["metal_d"])
    T.cube(p, (0.09, 0.145, 0.070), (-0.90, 0, 0.372), bevel=0.012, mat=cfg["metal"])
    T.ico(p, 0.022, (-0.90, 0, 0.418), sub=1, mat=cfg["accent_l"])
    T.torus(p, 0.080, 0.022, (-1.00, 0, 0.360), rot=(0, math.pi / 2, 0), maj=14, mino=6,
            mat=cfg["metal"])
    # iron strap over the beam
    T.cube(p, (0.075, 0.215, 0.155), (-0.62, 0, 0.372), rot=(0, math.radians(12), 0),
           bevel=0.010, mat=cfg["metal"])
    if cfg["gold_heavy"]:
        T.cube(p, (0.09, 0.175, 0.030), (-0.80, 0, 0.352), bevel=0.006, mat=cfg["accent"])
    return T.join(p, "SNC_trail")


# ---------------------------------------------------------------- turret
def build_turret(cfg):
    p = []
    tall = cfg["tall"]
    # turntable 0.31 .. 0.47
    T.cyl(p, 0.520, 0.060, (0, 0, 0.335), verts=28, mat=cfg["metal_d"], bevel=0.016)
    T.cyl(p, 0.470, 0.090, (0, 0, 0.405), verts=28, mat=cfg["deck_d"], bevel=0.020)
    T.cyl(p, 0.435, 0.075, (0, 0, 0.480), verts=28, mat=cfg["deck"], bevel=0.018)
    T.torus(p, 0.460, 0.028, (0, 0, 0.450), maj=28, mino=8, mat=cfg["accent"])
    for i in range(10):
        a = i * math.pi / 5 + math.pi / 10
        T.ico(p, 0.019, (math.cos(a) * 0.408, math.sin(a) * 0.408, 0.520), sub=1,
              mat=cfg["accent_l"])

    # cradle cheeks
    z0 = 0.490
    h = 0.470 + tall
    for sy in (-1, 1):
        y = sy * 0.250
        T.cube(p, (0.70, 0.105, h), (-0.01, y, z0 + h / 2), bevel=0.048, mat="wood")
        for sx in (-0.245, 0.205):
            T.cube(p, (0.110, 0.125, h - 0.020), (sx, y, z0 + h / 2), bevel=0.020,
                   mat=cfg["metal"])
            for bz in (z0 + 0.045, z0 + h * 0.5, z0 + h - 0.045):
                T.ico(p, 0.016, (sx, y + sy * 0.066, bz), sub=1,
                      mat=cfg["accent_l"] if cfg["gold_heavy"] else cfg["metal_l"])
        T.cube(p, (0.28, 0.135, 0.080), (0.0, y, z0 + h), bevel=0.024, mat=cfg["metal_d"])
        if cfg["shields"]:
            T.cube(p, (0.32, 0.060, 0.215), (-0.05, y + sy * 0.068, z0 + h * 0.45),
                   bevel=0.022, mat=cfg["deck_d"])
            T.ico(p, 0.052, (-0.05, y + sy * 0.098, z0 + h * 0.47), sub=1, mat=cfg["accent"])
        if cfg["gold_heavy"]:
            T.cube(p, (0.72, 0.030, 0.036), (-0.01, y + sy * 0.060, z0 + 0.045),
                   bevel=0.006, mat=cfg["accent"])

    # trunnions
    T.cyl(p, 0.088, 0.70, (0, 0, TRUNNION_Z), rot=(math.pi / 2, 0, 0), verts=18,
          mat=cfg["metal"])
    for sy in (-1, 1):
        T.cyl(p, 0.116, 0.060, (0, sy * 0.340, TRUNNION_Z), rot=(math.pi / 2, 0, 0),
              verts=18, mat=cfg["metal_d"], bevel=0.010)
        T.cyl(p, 0.070, 0.070, (0, sy * 0.360, TRUNNION_Z), rot=(math.pi / 2, 0, 0),
              verts=14, mat=cfg["accent"])
        T.ico(p, 0.024, (0, sy * 0.396, TRUNNION_Z), sub=1, mat=cfg["accent_l"])

    # elevation wedge + rammer behind the barrel
    T.cube(p, (0.24, 0.32, 0.14), (-0.42, 0, 0.610), rot=(0, math.radians(-8), 0),
           bevel=0.018, mat=cfg["metal_d"])
    if cfg["level"] >= 2:
        T.cyl(p, 0.028, 0.66, (0.34, 0.34, 0.545), rot=(math.radians(78), 0, 0), verts=10,
              mat="woodD", bevel=0.004)
        T.cyl(p, 0.042, 0.11, (0.40, 0.30, 0.660), rot=(math.radians(78), 0, 0), verts=10,
              mat=cfg["metal"])

    return T.join(p, "SNC_turret")


def build_barrel(cfg):
    p = []
    z = BARREL_Z
    m, md, ml = cfg["metal"], cfg["metal_d"], cfg["metal_l"]
    acc, accl = cfg["accent"], cfg["accent_l"]

    # tapered tube + breech
    T.cone(p, 0.196, 0.128, 1.26, (0.255, 0, z), rot=(0, math.pi / 2, 0), verts=26,
           mat=m, bevel=0.014)
    T.sphere(p, 0.208, (-0.385, 0, z), scale=(0.90, 1.0, 1.0), seg=22, ring=13, mat=m)
    T.cyl(p, 0.216, 0.092, (-0.425, 0, z), rot=(0, math.pi / 2, 0), verts=22, mat=md,
          bevel=0.016)

    # reinforcing bands
    n = cfg["bands"]
    xs = [-0.215 + i * (0.78 / max(1, n - 1)) for i in range(n)]
    for bx in xs:
        r = 0.204 - (bx + 0.22) * 0.050
        T.cyl(p, r, 0.072, (bx, 0, z), rot=(0, math.pi / 2, 0), verts=26,
              mat=cfg["band_mat"], bevel=0.014)
        for i in range(6):
            a = i * math.pi / 3
            T.ico(p, 0.013, (bx, math.cos(a) * (r - 0.004), z + math.sin(a) * (r - 0.004)),
                  sub=1, mat=accl)
    # muzzle bell + bore
    T.cyl(p, 0.164, 0.150, (0.895, 0, z), rot=(0, math.pi / 2, 0), verts=26, mat=md,
          bevel=0.018)
    T.torus(p, 0.152, 0.034, (0.972, 0, z), rot=(0, math.pi / 2, 0), maj=24, mino=8,
            mat=acc)
    T.cyl(p, 0.118, 0.090, (0.950, 0, z), rot=(0, math.pi / 2, 0), verts=22, mat="hole")
    T.cyl(p, 0.088, 0.028, (0.995, 0, z), rot=(0, math.pi / 2, 0), verts=20, mat="hole")
    # cascabel knob
    T.sphere(p, 0.070, (-0.555, 0, z), seg=14, ring=9, mat=md)
    T.torus(p, 0.058, 0.018, (-0.607, 0, z), rot=(0, math.pi / 2, 0), maj=12, mino=6,
            mat=acc)
    # top vent + sight
    T.cyl(p, 0.026, 0.050, (-0.320, 0, z + 0.195), verts=10, mat=acc)
    T.cube(p, (0.048, 0.080, 0.055), (0.045, 0, z + 0.160), bevel=0.010, mat=ml)

    if cfg["level"] >= 5:
        for sy in (-1, 1):
            T.cube(p, (0.56, 0.030, 0.058), (0.235, sy * 0.138, z + 0.058),
                   rot=(0, math.radians(-4), 0), bevel=0.010, mat=acc)
    if cfg["level"] >= 8:
        for sx in (-0.05, 0.30):
            T.torus(p, 0.196, 0.020, (sx, 0, z), rot=(0, math.pi / 2, 0), maj=24, mino=6,
                    mat=accl)
        T.ico(p, 0.050, (-0.470, 0, z + 0.200), sub=1, mat=accl)

    if cfg["crystal"]:
        # obsidian collar + glowing core at the muzzle, crystal growth at the breech
        T.cyl(p, 0.176, 0.095, (0.790, 0, z), rot=(0, math.pi / 2, 0), verts=6,
              mat="crystalD", bevel=0.008)
        T.torus(p, 0.162, 0.032, (0.845, 0, z), rot=(0, math.pi / 2, 0), maj=6, mino=8,
                mat="crystal")
        for i in range(6):
            a = i * math.pi / 3 + math.pi / 6
            T.cone(p, 0.034, 0.0, 0.110, (0.790, math.cos(a) * 0.168, z + math.sin(a) * 0.168),
                   rot=(a, 0, 0), verts=5, mat="crystalL")
        for i, (cx, cy, cz, hgt, r) in enumerate(((-0.06, 0.10, 0.14, 0.19, 0.050),
                                                  (-0.18, -0.07, 0.12, 0.14, 0.040),
                                                  (0.04, -0.11, 0.10, 0.11, 0.033))):
            T.cone(p, r, 0.0, hgt, (-0.400 + cx, cy, z + cz),
                   rot=(math.radians(-16 + 9 * i), 0, 0), verts=5, mat="crystal")
        T.ico(p, 0.050, (-0.400, 0, z + 0.12), sub=1, mat="crystalL")

    barrel = T.join(p, "SNC_barrel")
    piv = Vector((0, 0, z))
    M = Matrix.Translation(piv) @ Matrix.Rotation(math.radians(BARREL_TILT), 4, "Y") \
        @ Matrix.Translation(-piv)
    return barrel, M


# ---------------------------------------------------------------- assembly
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
    T.MAT["wood"] = T.toon("wood", bands=(0.62, 0.80, 1.0), stops=(0.26, 0.55))
    T.MAT["woodD"] = T.toon("woodD", bands=(0.60, 0.79, 1.0), stops=(0.26, 0.55))
    T.MAT["crystal"] = T.toon("crystal", bands=(0.86, 1.02, 1.30), stops=(0.24, 0.55))
    T.MAT["crystalL"] = T.flat("crystalL")
    T.MAT["crystalD"] = T.toon("crystalD", bands=(0.72, 0.95, 1.15))
    T.MAT["hole"] = T.flat("hole")

    K = cfg["K"]

    platform = build_platform(cfg)
    axle = build_axle(cfg)
    trail = build_trail(cfg)
    wheels = []
    for side, y in ((-1, -0.560), (1, 0.560)):
        p = []
        wheel(p, y, cfg, big=0.022 if level >= 4 else 0.0)
        wheels.append(T.join(p, "SNC_wheel_%s" % ("L" if side < 0 else "R")))
    turret = build_turret(cfg)
    barrel, tiltM = build_barrel(cfg)

    static = [platform, axle, trail] + wheels
    for ob in static:
        T.origin_to_world(ob)
    T.origin_to_world(turret)
    T.origin_to_world(barrel)
    barrel.data.transform(tiltM)   # trunnion tilt, now in world space

    turret_ol = T.outline_of(coll, turret, 0.030)
    barrel_ol = T.outline_of(coll, barrel, 0.028)
    for ob in static:
        T.outline_of(coll, ob, 0.032)

    rig = bpy.data.objects.new("SNC_turret_rig", None)
    coll.objects.link(rig)
    for ob in (turret, turret_ol, barrel, barrel_ol):
        ob.parent = rig

    root = bpy.data.objects.new("SNC_root", None)
    coll.objects.link(root)
    rig.parent = root
    for ob in list(coll.objects):
        if ob.type == "MESH" and ob.parent is None:
            ob.parent = root
    root.scale = (K, K, K)

    muzzle = (tiltM @ MUZZLE_LOCAL.to_4d()).to_3d()
    return {
        "root": root, "rig": rig, "muzzle_local": muzzle,
        "K": K, "cfg": cfg,
    }


def set_angle(rig, angle_deg):
    rig.rotation_euler = (0, 0, math.radians(angle_deg))


def muzzle_world(rig, muzzle_local):
    bpy.context.view_layer.update()
    return rig.matrix_world @ muzzle_local
