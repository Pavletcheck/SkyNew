"""
SkyNew support buildings — 8 types, 10 levels, style-matched to the pipeline.

  elixir_storage      3x3  10 levels x 5 fills  (glass vat, blue elixir)
  dark_storage        3x3  10 levels x 5 fills  (dark urn, purple dark elixir)
  dark_drill          3x3  10 levels x 5 fills  (derrick, drill + dark tank)
  laboratory          3x3  10 levels            (workshop: bench, gears, blueprints)
  spell_factory       3x3  10 levels            (floating cauldron, steam)
  dark_spell_factory  3x3  10 levels            (same, purple flame)
  dark_barracks       3x3  10 levels            (cave mouth in a rock with steps)
  hero_altar          3x3  10 levels            (stepped platform + statues)

Design rules (same as the rest of assets3d):
  * no ground plates / pads — the game draws the grass trail;
  * 5 material tiers: wood -> stone -> iron -> gold -> obsidian + crystal;
  * every level adds one readable detail (rivets, ribs, lamp, gauge, second
    pipe, gold trim, banner, runes, crystal), so lvl1 vs lvl2 differ at a glance;
  * size grows only ~11% from level 1 to 10 (K 0.965 .. 1.0775).

Usage: facility_model.build(kind, level, coll, fill=0.0)
"""

import bpy
import math
from mathutils import Vector

import template_scene as T

FILL_KINDS = ("elixir_storage", "dark_storage", "dark_drill")

# extra colours on top of template_scene.HEX (kept in one place so materials
# stay identical across the eight builders)
EXTRA = {
    "dk0": "#4b3770", "dk0L": "#6b5099", "dk0D": "#2c1d43",
    "dk2": "#3f3162", "dk2L": "#5c4a85", "dk2D": "#251a3a",
    "dk4": "#2e2740", "dk4L": "#4a3f63",
    "teal": "#3f8f95", "tealL": "#65b8b8", "tealD": "#2f6f78",
    "brew": "#57d36b", "brewL": "#a6ff7a", "brewD": "#2f8f3f",
    "bone": "#efe6d0", "boneD": "#c9bd9e",
    "cloth": "#b54836", "clothL": "#e4674e", "clothD": "#8a3324",
    "violet": "#8a5ac8", "violetL": "#c9a6ff", "violetD": "#4a2a78",
    "violetFL": "#f0d9ff",
    "skin": "#efdfc4", "skinD": "#d8c3a0",
    "paper": "#f3ecd8", "paperD": "#cfc3a6",
    "ink": "#3a4a72",
}

PALETTE = [
    "wood", "woodL", "woodD", "woodDD", "iron", "ironD", "ironL",
    "steel", "steelD", "steelL", "gun", "gunD", "gunL",
    "gold", "goldL", "goldD", "bronze", "bronzeD",
    "stone", "stoneM", "stoneD", "stoneL",
    "obsidian", "obsidianD", "obsidianL", "crystal", "crystalD", "crystalL",
    "elixir", "elixirL", "elixirD",
    "dark_elixir", "dark_elixirL", "dark_elixirD",
    "glass", "bubble", "glow", "hole", "smoke", "smokeL", "smokeD",
    "fire", "fireL", "fireW", "blue", "blueL", "blueD", "red", "redD",
]


# ---------------------------------------------------------------- materials
def _mats():
    T.build_materials(PALETTE)
    for key, col in EXTRA.items():
        if key not in T.MAT:
            T.MAT[key] = T.toon(col, name="x_" + key)
    T.MAT["hole"] = T.flat("hole")
    T.MAT["fireW"] = T.flat("fireW")
    T.MAT["crystalL"] = T.flat("crystalL")
    T.MAT["crystal"] = T.toon("crystal", bands=(0.86, 1.02, 1.30), stops=(0.24, 0.55))
    T.MAT["crystalD"] = T.toon("crystalD", bands=(0.70, 0.86, 1.04), stops=(0.26, 0.58))
    T.MAT["glass"] = T.toon_glow("glass", "glow", 0.20)
    T.MAT["bubble"] = T.flat_alpha("bubble", 0.70)
    T.MAT["elixir"] = T.toon("elixir", bands=(0.80, 0.94, 1.04), stops=(0.24, 0.58))
    T.MAT["elixirD"] = T.toon("elixirD", bands=(0.72, 0.86, 0.98), stops=(0.24, 0.58))
    T.MAT["elixirL"] = T.toon("elixirL", bands=(0.88, 1.02, 1.20), stops=(0.22, 0.55))
    T.MAT["dark_elixir"] = T.toon("dark_elixir", bands=(0.80, 0.94, 1.06), stops=(0.24, 0.58))
    T.MAT["dark_elixirL"] = T.toon("dark_elixirL", bands=(0.86, 1.00, 1.18), stops=(0.22, 0.55))
    T.MAT["dark_elixirD"] = T.toon("dark_elixirD", bands=(0.70, 0.84, 0.98), stops=(0.24, 0.58))
    T.MAT["gold"] = T.toon("gold", bands=(0.70, 0.88, 1.04), stops=(0.26, 0.56))


# ---------------------------------------------------------------- config
def _K(level):
    return 1.340 + 0.016 * (level - 1)          # 1.34 .. 1.484 (+10.7%)


def _tier(level):
    if level <= 2:
        return 0
    if level <= 4:
        return 1
    if level <= 6:
        return 2
    if level <= 8:
        return 3
    return 4


def _det(level):
    """One new readable detail per level."""
    return {
        "rivets": level >= 2, "ribs": level >= 3, "lamp": level >= 4,
        "gauge": level >= 5, "pipe2": level >= 6, "gold": level >= 7,
        "banner": level >= 8, "runes": level >= 9, "apex": level >= 10,
    }


def _cfg(level):
    """Shared light-material ladder: timber -> stone -> iron -> gold -> obsidian."""
    c = {
        "level": level, "K": _K(level), "tier": _tier(level),
        "shell": "wood", "shell_d": "woodD", "shell_l": "woodL",
        "band": "iron", "band_d": "ironD", "band_l": "ironL",
        "cap": "woodD", "trim": "ironD",
    }
    t = c["tier"]
    if t == 1:
        c.update(shell="stoneM", shell_d="stoneD", shell_l="stoneL",
                 band="ironD", band_d="ironD", band_l="stoneL", cap="stoneD",
                 trim="bronze")
    elif t == 2:
        c.update(shell="gun", shell_d="gunD", shell_l="gunL",
                 band="steel", band_d="steelD", band_l="steelL", cap="gunD",
                 trim="steel")
    elif t == 3:
        c.update(shell="stoneM", shell_d="stoneD", shell_l="stoneL",
                 band="gold", band_d="goldD", band_l="goldL", cap="goldD",
                 trim="gold")
    elif t == 4:
        c.update(shell="obsidian", shell_d="obsidianD", shell_l="obsidianL",
                 band="gold", band_d="bronzeD", band_l="goldL", cap="goldD",
                 trim="gold")
    return c


def _dark_cfg(level):
    c = _cfg(level)
    t = c["tier"]
    if t <= 1:
        c.update(shell="dk0", shell_d="dk0D", shell_l="dk0L", cap="dk0D")
        c["band"] = "woodDD" if t == 0 else "stoneD"
        c["band_d"] = "woodD" if t == 0 else "stoneD"
        c["band_l"] = "wood" if t == 0 else "stoneM"
    elif t == 2:
        c.update(shell="dk2", shell_d="dk2D", shell_l="dk2L", cap="dk2D",
                 band="steel", band_d="steelD", band_l="steelL")
    elif t == 3:
        c.update(shell="dk0", shell_d="dk0D", shell_l="dk0L", cap="goldD",
                 band="gold", band_d="goldD", band_l="goldL")
    else:
        c.update(shell="dk4", shell_d="obsidianD", shell_l="dk4L", cap="goldD",
                 band="gold", band_d="bronzeD", band_l="goldL")
    return c


# ---------------------------------------------------------------- helpers
def beam(parts, a, b, thick, mat, bevel=0.008, thick2=None):
    """Box beam from point a to point b (local +Z aimed along the beam)."""
    va, vb = Vector(a), Vector(b)
    d = vb - va
    if d.length < 1e-5:
        return None
    rot = d.to_track_quat("Z", "Y").to_euler()
    t2 = thick if thick2 is None else thick2
    return T.cube(parts, (thick, t2, d.length), tuple((va + vb) / 2), rot=rot,
                  bevel=bevel, mat=mat)


def gear(parts, r, thick, loc, axis="z", mat="steel", teeth=8, rim=True):
    """Toothed wheel: a disc plus radial teeth, axle along `axis`."""
    x, y, z = loc
    if axis == "z":
        T.cyl(parts, r, thick, loc, verts=18, mat=mat, bevel=0.006)
        for i in range(teeth):
            a = i * math.tau / teeth
            T.cube(parts, (r * 0.30, r * 0.22, thick * 0.92),
                   (x + math.cos(a) * r, y + math.sin(a) * r, z),
                   rot=(0, 0, a), bevel=0.004, mat=mat)
    elif axis == "x":
        T.cyl(parts, r, thick, loc, rot=(0, math.pi / 2, 0), verts=18, mat=mat,
              bevel=0.006)
        for i in range(teeth):
            a = i * math.tau / teeth
            T.cube(parts, (thick * 0.92, r * 0.30, r * 0.22),
                   (x, y + math.cos(a) * r, z + math.sin(a) * r),
                   rot=(a, 0, 0), bevel=0.004, mat=mat)
    else:  # y — wheel in the XZ plane
        T.cyl(parts, r, thick, loc, rot=(math.pi / 2, 0, 0), verts=18, mat=mat,
              bevel=0.006)
        for i in range(teeth):
            a = i * math.tau / teeth
            T.cube(parts, (r * 0.30, thick * 0.92, r * 0.22),
                   (x + math.cos(a) * r, y, z - math.sin(a) * r),
                   rot=(0, a, 0), bevel=0.004, mat=mat)
    if rim:
        if axis == "z":
            T.cyl(parts, r * 0.30, thick * 1.15, loc, verts=12, mat="hole")
        elif axis == "x":
            T.cyl(parts, r * 0.30, thick * 1.15, loc, rot=(0, math.pi / 2, 0),
                  verts=12, mat="hole")
        else:
            T.cyl(parts, r * 0.30, thick * 1.15, loc, rot=(math.pi / 2, 0, 0),
                  verts=12, mat="hole")


def gauge_front(parts, x, y, z0, h, w, fill, band, liq="elixir",
                liq_l="elixirL", liq_d="elixirD", bobbles=True):
    """Vertical sight glass mounted on a +Y face; returns liquid height."""
    fill = max(0.0, min(1.0, fill))
    zc = z0 + h / 2
    inner = h - 0.09
    # dark recessed back plate + liquid in front of it
    T.cube(parts, (w + 0.11, 0.06, h + 0.10), (x, y, zc), bevel=0.012, mat="hole")
    lh = inner * fill
    if lh > 0.012:
        T.cube(parts, (w, 0.03, lh), (x, y + 0.045, z0 + 0.045 + lh / 2),
               bevel=0.003, mat=liq)
        T.cube(parts, (w, 0.032, 0.030), (x, y + 0.045, z0 + 0.045 + lh),
               bevel=0.003, mat=liq_l)
        if bobbles:
            n = 2 + int(4 * fill)
            for i in range(n):
                bz = z0 + 0.09 + lh * (0.25 + 0.62 * ((i * 0.37) % 1.0))
                bx = x + (i - n / 2.0) * 0.045
                T.ico(parts, 0.012 + 0.006 * ((i * 7) % 3), (bx, y + 0.068, bz),
                      sub=1, mat=liq_l)
    else:
        T.cube(parts, (w, 0.03, 0.035), (x, y + 0.045, z0 + 0.055),
               bevel=0.003, mat=liq_d)
        T.cube(parts, (w, 0.02, 0.02), (x, y + 0.045, z0 + 0.032),
               bevel=0.0, mat="hole")
    # frame
    for sx in (-1, 1):
        T.cube(parts, (0.05, 0.07, h + 0.10),
               (x + sx * (w / 2 + 0.035), y + 0.05, zc), bevel=0.008, mat=band)
    for sz in (z0 - 0.02, z0 + h + 0.02):
        T.cube(parts, (w + 0.13, 0.07, 0.055), (x, y + 0.05, sz),
               bevel=0.008, mat=band)
    # 5-level scale on the frame
    for i in range(1, 5):
        z = z0 + 0.045 + inner * i / 5
        T.cube(parts, (0.055, 0.016, 0.012),
               (x + w / 2 - 0.062, y + 0.075, z), bevel=0.0, mat="glass")
    return lh


def flame(parts, x, y, z, h, mat="fire", mat_l="fireL", r=0.095):
    T.cone(parts, r, 0.0, h, (x, y, z + h / 2), verts=6, mat=mat)
    T.cone(parts, r * 0.62, 0.0, h * 0.70, (x + 0.012, y - 0.012, z + h * 0.40),
           rot=(0.14, 0, 0.25), verts=6, mat=mat_l)


def puff(parts, x, y, z, r, mat="smokeL", scale=(1, 1, 1)):
    T.sphere(parts, r, (x, y, z), scale=scale, seg=14, ring=10, mat=mat)


def _assemble(coll, groups, cfg, prefix, rot_z=0.0, smoke=None):
    for ob in groups:
        T.origin_to_world(ob)
    root = bpy.data.objects.new(prefix + "_root", None)
    coll.objects.link(root)
    for ob in groups:
        ob.parent = root
        T.outline_of(coll, ob, 0.032).parent = root
    root.scale = (cfg["K"], cfg["K"], cfg["K"])
    root.rotation_euler = (0, 0, math.radians(rot_z))
    return {"root": root, "K": cfg["K"], "cfg": cfg, "smoke_local": smoke}


# ================================================================ 1. elixir storage
def build_elixir_storage(level, fill, coll):
    _mats()
    c = _cfg(level)
    d = _det(level)
    fill = max(0.0, min(1.0, fill))
    p = []

    # legs + foot bolts
    for sx in (-1, 1):
        for sy in (-1, 1):
            T.cyl(p, 0.055, 0.26, (sx * 0.33, sy * 0.33, 0.13), verts=8,
                  mat=c["shell_d"], bevel=0.006)
            T.ico(p, 0.048, (sx * 0.33, sy * 0.33, 0.02), sub=1, mat=c["band_d"])
    # base ring + footing
    T.cyl(p, 0.52, 0.13, (0, 0, 0.29), verts=22, mat=c["band"], bevel=0.014)
    T.cyl(p, 0.46, 0.10, (0, 0, 0.37), verts=22, mat=c["shell"], bevel=0.010)

    # vat body (slightly bellied) and hoops
    T.cone(p, 0.435, 0.480, 0.88, (0, 0, 0.85), verts=22, mat=c["shell"],
           bevel=0.014)
    for z, r in ((0.49, 0.492), (0.80, 0.502), (1.13, 0.478)):
        T.torus(p, r, 0.030, (0, 0, z), maj=22, mino=6, mat=c["band"])

    # sight glass with the elixir level
    gauge_front(p, 0.0, 0.458, 0.49, 0.62, 0.44, fill, c["band"])

    # top cap / lid
    T.cyl(p, 0.455, 0.10, (0, 0, 1.315), verts=22, mat=c["cap"], bevel=0.012)
    T.torus(p, 0.435, 0.026, (0, 0, 1.365), maj=22, mino=6, mat=c["band_l"])
    if d["gold"]:
        T.cyl(p, 0.38, 0.09, (0, 0, 1.415), verts=20, mat="goldD", bevel=0.010)
        T.cone(p, 0.36, 0.11, 0.17, (0, 0, 1.525), verts=18, mat="gold")
    else:
        T.cone(p, 0.37, 0.13, 0.15, (0, 0, 1.475), verts=18, mat=c["shell_d"])
    T.ico(p, 0.055, (0, 0, 1.60), sub=1, mat=c["band_l"])

    # tap + hand wheel on +X
    T.cyl(p, 0.050, 0.26, (0.59, 0.06, 0.60), rot=(0, math.pi / 2, 0), verts=10,
          mat=c["band_d"])
    T.ico(p, 0.062, (0.48, 0.06, 0.60), sub=1, mat=c["band"])
    T.torus(p, 0.115, 0.022, (0.72, 0.06, 0.60), rot=(0, math.pi / 2, 0),
            maj=14, mino=5, mat=c["band"])
    for i in range(3):
        a = i * math.pi / 3
        T.cube(p, (0.022, 0.26, 0.022), (0.72, 0.06, 0.60), rot=(a, 0, 0),
               bevel=0.002, mat=c["band_l"])

    # level details ---------------------------------------------------------
    if d["rivets"]:
        for i in range(6):
            a = i * math.tau / 6 + 0.3
            T.ico(p, 0.042, (math.cos(a) * 0.51, math.sin(a) * 0.51, 0.30),
                  sub=1, mat=c["band_l"])
        # overflow vent on the lid
        T.cyl(p, 0.045, 0.26, (-0.31, -0.24, 1.46), verts=8, mat=c["band_d"])
        T.cyl(p, 0.082, 0.05, (-0.31, -0.24, 1.61), verts=10, mat=c["band"])
        T.cone(p, 0.078, 0.030, 0.07, (-0.31, -0.24, 1.66), verts=8,
               mat=c["band_l"])
    if d["ribs"]:
        for i in range(4):
            a = math.radians(45 + 90 * i)
            T.cube(p, (0.055, 0.055, 0.84), (math.cos(a) * 0.474,
                                             math.sin(a) * 0.474, 0.86),
                   rot=(0, 0, a), bevel=0.008, mat=c["band_d"])
    if d["lamp"]:
        T.cyl(p, 0.028, 0.54, (-0.58, -0.33, 0.55), verts=8, mat=c["band_d"])
        T.cube(p, (0.26, 0.06, 0.06), (-0.46, -0.33, 0.81), bevel=0.006,
               mat=c["band"])
        T.cube(p, (0.13, 0.13, 0.17), (-0.35, -0.33, 0.70), bevel=0.012,
               mat="fireL")
        T.cube(p, (0.17, 0.17, 0.045), (-0.35, -0.33, 0.81), bevel=0.006,
               mat=c["band_d"])
    if d["gauge"]:
        T.cyl(p, 0.105, 0.05, (0.47, 0.05, 1.00), rot=(0, math.pi / 2, 0),
              verts=16, mat=c["band"], bevel=0.006)
        T.cyl(p, 0.076, 0.02, (0.502, 0.05, 1.00), rot=(0, math.pi / 2, 0),
              verts=16, mat="hole")
        T.cube(p, (0.016, 0.014, 0.070), (0.517, 0.05, 1.02), bevel=0.0,
               mat="crystalL")
    if d["pipe2"]:
        T.cyl(p, 0.045, 0.52, (0.42, -0.40, 0.62), verts=10, mat=c["band_d"])
        T.cyl(p, 0.045, 0.22, (0.32, -0.40, 0.92), rot=(0, math.pi / 2, 0),
              verts=10, mat=c["band_d"])
        for sy in (-0.13, 0.13):
            T.cube(p, (0.034, 0.034, 1.02), (0.52, sy, 0.86), bevel=0.005,
                   mat=c["band_d"])
        for i in range(5):
            T.cube(p, (0.034, 0.30, 0.028), (0.52, 0, 0.44 + i * 0.20),
                   bevel=0.004, mat=c["band"])
    if d["banner"]:
        T.cube(p, (0.30, 0.055, 0.14), (0, 0.50, 0.30), bevel=0.008, mat="gold")
        T.ico(p, 0.036, (0, 0.537, 0.30), sub=1, mat=c["band_l"])
        for i in range(4):
            a = math.pi / 4 + i * math.pi / 2
            T.cone(p, 0.045, 0.0, 0.16, (math.cos(a) * 0.37,
                                         math.sin(a) * 0.37, 1.44),
                   verts=4, mat="gold")
    if d["runes"]:
        T.torus(p, 0.545, 0.014, (0, 0, 0.41), maj=26, mino=5, mat="crystal")
        for i in range(3):
            a = 0.6 + i * 2.1
            T.cone(p, 0.05, 0.0, 0.20, (math.cos(a) * 0.47,
                                        math.sin(a) * 0.47, 1.30),
                   rot=(0.2, 0.2, 0), verts=5, mat="crystal")
            T.ico(p, 0.024, (math.cos(a) * 0.47, math.sin(a) * 0.47, 1.41),
                  sub=1, mat="crystalL")
    if d["apex"]:
        T.cone(p, 0.105, 0.0, 0.30, (0, 0, 1.70), verts=5, mat="crystal")
        T.ico(p, 0.058, (0, 0, 1.88), sub=1, mat="crystalL")
        T.torus(p, 0.30, 0.014, (0, 0, 1.60), maj=20, mino=5, mat="gold")

    return _assemble(coll, [T.join(p, "SFE_vat")], c, "SFE")


# ================================================================ 2. dark storage
def build_dark_storage(level, fill, coll):
    _mats()
    c = _dark_cfg(level)
    d = _det(level)
    fill = max(0.0, min(1.0, fill))
    p = []

    # low plinth (architecture, not a ground pad)
    T.cyl(p, 0.51, 0.12, (0, 0, 0.06), verts=8, mat="dk0D", bevel=0.014)
    T.cyl(p, 0.46, 0.09, (0, 0, 0.155), verts=8, mat="dk0", bevel=0.012)
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        T.ico(p, 0.045, (math.cos(a) * 0.45, math.sin(a) * 0.45, 0.16),
              sub=1, mat=c["band_d"])

    # urn: flared foot, belly, shoulder, neck, lid
    T.cone(p, 0.50, 0.42, 0.28, (0, 0, 0.35), verts=20, mat=c["shell_d"],
           bevel=0.012)
    T.cyl(p, 0.505, 0.40, (0, 0, 0.68), verts=20, mat=c["shell"], bevel=0.012)
    T.cone(p, 0.505, 0.255, 0.28, (0, 0, 1.00), verts=20, mat=c["shell"],
           bevel=0.012)
    T.cyl(p, 0.245, 0.14, (0, 0, 1.20), verts=16, mat=c["shell_l"],
          bevel=0.010)
    T.torus(p, 0.505, 0.032, (0, 0, 0.83), maj=22, mino=6, mat=c["band"])
    T.torus(p, 0.30, 0.024, (0, 0, 1.13), maj=18, mino=5, mat=c["band_d"])

    # sight glass (front-left face) + dark elixir
    gauge_front(p, 0.0, 0.47, 0.47, 0.50, 0.40, fill, c["band"],
                liq="dark_elixir", liq_l="dark_elixirL", liq_d="dark_elixirD")

    # lid with spikes
    T.cyl(p, 0.31, 0.09, (0, 0, 1.295), verts=16, mat=c["cap"], bevel=0.012)
    T.cyl(p, 0.14, 0.05, (0, 0, 1.36), verts=12, mat=c["band_d"], bevel=0.006)
    for i in range(6):
        a = -math.pi * 0.9 + i * math.pi * 0.36
        T.cone(p, 0.045, 0.0, 0.16, (math.cos(a) * (0.28),
                                     math.sin(a) * 0.28, 1.365),
               verts=5, mat=c["band_l"] if d["runes"] else c["band"])

    # tap on +X
    T.cyl(p, 0.045, 0.28, (0.60, 0.10, 0.55), rot=(0, math.pi / 2, 0), verts=10,
          mat=c["band_d"])
    T.torus(p, 0.10, 0.020, (0.72, 0.10, 0.55), rot=(0, math.pi / 2, 0),
            maj=12, mino=5, mat=c["band"])
    T.cube(p, (0.02, 0.22, 0.02), (0.72, 0.10, 0.55), bevel=0.002, mat=c["band_l"])

    # level details ---------------------------------------------------------
    if d["rivets"]:
        for i in range(8):
            a = i * math.tau / 8 + 0.2
            T.ico(p, 0.038, (math.cos(a) * 0.505, math.sin(a) * 0.505, 0.64),
                  sub=1, mat=c["band_l"])
        T.ico(p, 0.080, (0, 0, 1.42), sub=1, scale=(1, 1, 1.15),
              mat="violetL")
        T.torus(p, 0.105, 0.014, (0, 0, 1.40), rot=(math.pi / 2, 0, 0),
                maj=12, mino=5, mat=c["band"])
    if d["ribs"]:
        for i in range(6):
            a = i * math.tau / 6
            T.cube(p, (0.05, 0.05, 0.32), (math.cos(a) * 0.49,
                                           math.sin(a) * 0.49, 0.74),
                   rot=(0, 0, a), bevel=0.008, mat=c["band_d"])
    if d["lamp"]:
        T.cyl(p, 0.026, 0.50, (-0.54, -0.34, 0.42), verts=8, mat=c["band_d"])
        T.cube(p, (0.22, 0.05, 0.05), (-0.44, -0.34, 0.66), bevel=0.005,
               mat=c["band"])
        T.cube(p, (0.12, 0.12, 0.15), (-0.34, -0.34, 0.56), bevel=0.010,
               mat="dark_elixirL")
    if d["gauge"]:
        T.cyl(p, 0.10, 0.05, (0.47, 0.02, 0.98), rot=(0, math.pi / 2, 0),
              verts=14, mat=c["band"], bevel=0.006)
        T.cyl(p, 0.072, 0.02, (0.502, 0.02, 0.98), rot=(0, math.pi / 2, 0),
              verts=14, mat="hole")
        T.cube(p, (0.015, 0.012, 0.062), (0.517, 0.02, 1.00), bevel=0.0,
               mat="dark_elixirL")
    if d["pipe2"]:
        for i in range(3):
            a = math.radians(200 + i * 45)
            beam(p, (math.cos(a) * 0.44, math.sin(a) * 0.44, 1.17),
                 (math.cos(a) * 0.30, math.sin(a) * 0.30, 1.38), 0.026,
                 c["band_d"], bevel=0.004)
        T.cyl(p, 0.04, 0.62, (0.36, -0.40, 0.44), verts=10, mat=c["band_d"])
    if d["banner"]:
        T.cube(p, (0.30, 0.05, 0.13), (0, 0.47, 0.10), bevel=0.008, mat="gold")
        T.ico(p, 0.034, (0, 0.50, 0.10), sub=1, mat="goldL")
        for i in range(4):
            a = math.pi / 4 + i * math.pi / 2
            T.ico(p, 0.030, (math.cos(a) * 0.24, math.sin(a) * 0.24, 1.40),
                  sub=1, mat="violetL")
    if d["runes"]:
        T.torus(p, 0.512, 0.013, (0, 0, 0.46), maj=26, mino=5, mat="violet")
        T.torus(p, 0.512, 0.013, (0, 0, 0.94), maj=26, mino=5, mat="violet")
        for i in range(4):
            a = math.pi / 4 + i * math.pi / 2
            T.cone(p, 0.045, 0.0, 0.18, (math.cos(a) * 0.40,
                                         math.sin(a) * 0.40, 1.28),
                   rot=(0.25, 0.25, 0), verts=5, mat="dark_elixirL")
    if d["apex"]:
        T.cone(p, 0.09, 0.0, 0.28, (0, 0, 1.58), verts=5, mat="dark_elixirL")
        T.ico(p, 0.05, (0, 0, 1.74), sub=1, mat="violetL")
        T.torus(p, 0.24, 0.012, (0, 0, 1.50), maj=18, mino=5, mat="gold")
        for i in range(2):
            a = i * math.pi
            T.ico(p, 0.028, (math.cos(a) * 0.30, math.sin(a) * 0.30, 1.62),
                  sub=1, mat="violetL")

    return _assemble(coll, [T.join(p, "SFD_vessel")], c, "SFD")


# ================================================================ 3. dark drill
def build_dark_drill(level, fill, coll):
    _mats()
    c = _dark_cfg(level)
    d = _det(level)
    fill = max(0.0, min(1.0, fill))
    p = []
    TX, TY, TR = -0.80, 0.40, 0.255
    TZ = 0.10

    # the hole the drill eats
    T.cyl(p, 0.215, 0.07, (0.22, 0.16, 0.035), verts=14, mat="hole")
    T.torus(p, 0.225, 0.022, (0.22, 0.16, 0.075), maj=16, mino=5, mat="stoneD")
    for i in range(5):
        a = i * 1.7
        T.ico(p, 0.030, (0.22 + math.cos(a) * 0.29, 0.16 + math.sin(a) * 0.26,
                         0.03), sub=1, mat="stoneD")

    # derrick legs
    top = 1.30

    def sp(z):
        return 0.46 - (0.33 / 1.20) * (z - 0.06)

    for sx in (-1, 1):
        for sy in (-1, 1):
            beam(p, (sx * 0.46, sy * 0.44, 0.06),
                 (sx * 0.13, sy * 0.13, top), 0.085, c["shell"], bevel=0.008)
    # horizontal bays + X-bracing on the two visible faces
    for z0, z1 in ((0.06, 0.50), (0.50, 0.88), (0.88, 1.12), (1.12, top)):
        s0, s1 = sp(z0), sp(z1)
        for z, s in ((z1, s1),):
            beam(p, (-s, s, z), (s, s, z), 0.048, c["band_d"], bevel=0.005)
            beam(p, (s, -s, z), (s, s, z), 0.048, c["band_d"], bevel=0.005)
        beam(p, (-s0, s0, z0), (s1, s1, z1), 0.038, c["band"], bevel=0.004)
        beam(p, (s0, s0, z0), (s1, -s1, z1), 0.038, c["band"], bevel=0.004)

    # top platform, sheave and motor
    T.cube(p, (0.46, 0.46, 0.09), (0, 0, top + 0.03), bevel=0.012, mat=c["band"])
    T.cyl(p, 0.15, 0.13, (0, 0.02, top + 0.17), rot=(math.pi / 2, 0, 0), verts=16,
          mat=c["band_d"], bevel=0.008)
    T.ico(p, 0.055, (0, 0.095, top + 0.17), sub=1, mat=c["band_l"])
    T.cube(p, (0.26, 0.20, 0.16), (0.19, -0.17, top + 0.035), bevel=0.012,
           mat=c["band_d"])

    # drill string, housing and bit
    T.cyl(p, 0.028, 0.92, (0.22, 0.16, 0.80), verts=8, mat=c["band_d"])
    T.cyl(p, 0.105, 0.26, (0.22, 0.16, 0.90), verts=12, mat=c["shell_d"],
          bevel=0.010)
    T.torus(p, 0.11, 0.018, (0.22, 0.16, 0.79), maj=12, mino=5, mat=c["band"])
    T.cone(p, 0.160, 0.015, 0.34, (0.22, 0.16, 0.22), verts=10, mat="steelL",
           bevel=0.004)
    for i in range(3):
        a = i * math.tau / 3
        T.cube(p, (0.12, 0.040, 0.12), (0.22 + math.cos(a) * 0.075,
                                        0.16 + math.sin(a) * 0.075, 0.30),
               rot=(0, 0, a), bevel=0.004, mat="steel")

    # dark elixir tank in front-left with its own sight glass
    T.cyl(p, TR, 0.10, (TX, TY, TZ), verts=16, mat=c["band_d"], bevel=0.012)
    T.cyl(p, TR * 0.96, 0.52, (TX, TY, TZ + 0.30), verts=16, mat=c["shell"],
          bevel=0.010)
    for zz in (0.20, 0.46):
        T.torus(p, TR * 0.99, 0.022, (TX, TY, zz), maj=16, mino=5, mat=c["band"])
    T.cyl(p, TR * 0.80, 0.07, (TX, TY, TZ + 0.60), verts=14, mat=c["cap"],
          bevel=0.008)
    gauge_front(p, TX, TY + TR - 0.01, TZ + 0.10, 0.36, 0.19, fill, c["band"],
                liq="dark_elixir", liq_l="dark_elixirL", liq_d="dark_elixirD",
                bobbles=False)
    # pipe from the drill housing into the tank
    beam(p, (0.10, 0.06, 0.66), (TX + 0.12, TY - 0.02, 0.62), 0.050,
         c["band_d"], bevel=0.006)
    # spill at the bit once the tank fills up
    if fill > 0.3:
        T.ico(p, 0.11, (0.26, 0.19, 0.03), sub=1, scale=(1.2, 1.0, 0.22),
              mat="dark_elixirD")

    # level details ---------------------------------------------------------
    if d["rivets"]:
        for sx in (-1, 1):
            for sy in (-1, 1):
                T.ico(p, 0.040, (sx * 0.46, sy * 0.44, 0.10), sub=1,
                      mat=c["band_l"])
    if d["ribs"]:
        for sx in (-1, 1):
            for sy in (-1, 1):
                T.cube(p, (0.16, 0.16, 0.10), (sx * 0.44, sy * 0.42, 0.05),
                       bevel=0.010, mat="stoneD")
    if d["lamp"]:
        T.cube(p, (0.05, 0.05, 0.30), (0.30, 0.30, 0.96), bevel=0.005,
               mat=c["band_d"])
        T.cube(p, (0.11, 0.11, 0.14), (0.30, 0.30, 1.16), bevel=0.010,
               mat="fireL")
    if d["gauge"]:
        T.cyl(p, 0.095, 0.05, (0.14, 0.09, 1.10), rot=(0, math.pi / 2, 0),
              verts=14, mat=c["band"], bevel=0.006)
        T.cyl(p, 0.068, 0.02, (0.172, 0.09, 1.10), rot=(0, math.pi / 2, 0),
              verts=14, mat="hole")
        T.cube(p, (0.015, 0.011, 0.058), (0.187, 0.09, 1.12), bevel=0.0,
               mat="dark_elixirL")
    if d["pipe2"]:
        for sy in (-1, 1):
            T.cube(p, (0.03, 0.03, 1.10), (0.55, sy * 0.10, 0.78), bevel=0.004,
                   mat=c["band_d"])
        for i in range(6):
            T.cube(p, (0.03, 0.22, 0.026), (0.55, 0, 0.30 + i * 0.17),
                   bevel=0.003, mat=c["band"])
    if d["banner"]:
        T.cube(p, (0.05, 0.05, 0.62), (-0.02, 0.47, 1.06), bevel=0.005,
               mat=c["band_d"])
        T.cube(p, (0.26, 0.02, 0.30), (0.12, 0.47, 1.24), bevel=0.006,
               mat="violet")
        T.ico(p, 0.032, (0.12, 0.48, 1.24), sub=1, mat="goldL")
        T.cyl(p, TR * 0.85, 0.05, (TX, TY, TZ + 0.65), verts=14, mat="gold",
              bevel=0.006)
    if d["runes"]:
        T.torus(p, 0.24, 0.013, (0.14, 0.09, 0.44), maj=18, mino=5,
                mat="dark_elixirL")
        for i in range(3):
            a = 0.4 + i * 2.0
            T.cone(p, 0.038, 0.0, 0.16, (0.14 + math.cos(a) * 0.20,
                                         0.09 + math.sin(a) * 0.20, 0.50),
                   rot=(0.2, 0.2, 0), verts=5, mat="violetL")
    if d["apex"]:
        T.cone(p, 0.065, 0.0, 0.26, (0, 0, top + 0.36), verts=5, mat="crystal")
        T.ico(p, 0.042, (0, 0, top + 0.52), sub=1, mat="crystalL")
        for i in range(2):
            a = i * math.pi
            T.ico(p, 0.026, (math.cos(a) * 0.22, math.sin(a) * 0.22, top + 0.24),
                  sub=1, mat="violetL")

    return _assemble(coll, [T.join(p, "SFB_rig")], c, "SFB")


# ================================================================ 4. laboratory
def build_laboratory(level, coll):
    _mats()
    c = _cfg(level)
    d = _det(level)
    p = []
    W, D, H = 1.44, 1.04, 0.76

    # corner footings
    for sx in (-1, 1):
        for sy in (-1, 1):
            T.cube(p, (0.16, 0.16, 0.12), (sx * 0.66, sy * 0.43, 0.06),
                   bevel=0.012, mat="stoneD")

    # back + side walls (front stays open over the bench)
    T.cube(p, (W, 0.13, H), (0, -0.46, H / 2 + 0.02), bevel=0.018,
           mat=c["shell"])
    for sx in (-1, 1):
        T.cube(p, (0.13, D * 0.88, H), (sx * 0.655, -0.04, H / 2 + 0.02),
               bevel=0.016, mat=c["shell"])
        T.cube(p, (0.10, 0.10, H + 0.08), (sx * 0.70, 0.40, H / 2 + 0.02),
               bevel=0.008, mat=c["shell_d"])
    # wall courses at higher tiers
    if d["ribs"]:
        for gz in (0.22, 0.42):
            T.cube(p, (W + 0.03, 0.15, 0.025), (0, -0.46, gz), bevel=0.004,
                   mat=c["shell_d"])
        for sx in (-1, 1):
            T.cube(p, (0.15, D * 0.88, 0.025), (sx * 0.655, -0.04, 0.22),
                   bevel=0.004, mat=c["shell_d"])

    # narrow canopy over the back wall; the wall with gears stays visible
    T.cube(p, (W + 0.34, 0.42, 0.07), (0, -0.58, 0.96),
           rot=(math.radians(12), 0, 0), bevel=0.010, mat="teal")
    T.cube(p, (W + 0.36, 0.06, 0.05), (0, -0.78, 0.92), bevel=0.005,
           mat="tealD")
    for sx in (-1, 1):
        T.cube(p, (0.07, 0.07, 0.30), (sx * 0.66, -0.38, 0.80), bevel=0.005,
               mat="woodD")
    if d["gold"]:
        T.cube(p, (W + 0.36, 0.07, 0.035), (0, -0.78, 0.96), bevel=0.004,
               mat="gold")
        T.ico(p, 0.05, (0.60, 0.30, H + 0.10), sub=1, mat="goldL")

    # workbench across the open front
    T.cube(p, (1.28, 0.46, 0.075), (0, 0.30, 0.48), bevel=0.010, mat="woodL")
    for sx in (-1, 1):
        for sy in (-1, 1):
            T.cube(p, (0.08, 0.08, 0.44), (sx * 0.56, 0.30 + sy * 0.17, 0.22),
                   bevel=0.006, mat="woodD")
    T.cube(p, (1.22, 0.06, 0.10), (0, 0.10, 0.34), bevel=0.006, mat="woodD")
    T.cube(p, (1.30, 0.03, 0.02), (0, 0.30, 0.52), bevel=0.002, mat="wood")

    # blueprints + tools on the bench
    T.cube(p, (0.36, 0.26, 0.012), (-0.32, 0.30, 0.525), rot=(0, 0, 0.10),
           bevel=0.003, mat="paper")
    T.cube(p, (0.26, 0.19, 0.012), (-0.32, 0.30, 0.532), rot=(0, 0, -0.06),
           bevel=0.003, mat="paperD")
    for i in range(4):
        T.cube(p, (0.20, 0.016, 0.004), (-0.32, 0.26 + i * 0.045, 0.540),
               rot=(0, 0, -0.06), bevel=0.0, mat="ink")
    T.cube(p, (0.02, 0.02, 0.02), (-0.46, 0.24, 0.55), bevel=0.0, mat="ink")
    # vice + hammer
    T.cube(p, (0.16, 0.14, 0.10), (0.22, 0.34, 0.56), bevel=0.010, mat="iron")
    T.cube(p, (0.06, 0.06, 0.14), (0.22, 0.34, 0.65), bevel=0.004, mat="ironD")
    T.cube(p, (0.30, 0.045, 0.045), (0.48, 0.22, 0.53), rot=(0, 0, 0.5),
           bevel=0.004, mat="woodD")
    T.cube(p, (0.10, 0.10, 0.08), (0.60, 0.16, 0.53), bevel=0.008, mat="steel")

    # crates by the front corner (level 2)
    if d["rivets"]:
        T.cube(p, (0.30, 0.30, 0.26), (0.52, 0.54, 0.13), rot=(0, 0, 0.16),
               bevel=0.010, mat="woodL")
        T.cube(p, (0.08, 0.32, 0.03), (0.52, 0.54, 0.27), rot=(0, 0, 0.16),
               bevel=0.004, mat="woodD")
        T.cube(p, (0.24, 0.24, 0.20), (0.52, 0.54, 0.36), rot=(0, 0, -0.22),
               bevel=0.010, mat="wood")

    # gears + pinned blueprint on the back wall
    gear(p, 0.19, 0.055, (-0.34, -0.37, 0.66), axis="y", mat=c["band"],
         teeth=8)
    if d["rivets"]:
        gear(p, 0.11, 0.05, (-0.08, -0.37, 0.60), axis="y", mat=c["band_d"],
             teeth=6)
    if d["gauge"]:
        gear(p, 0.14, 0.05, (-0.09, -0.37, 0.71), axis="y", mat="steel",
             teeth=7)
    T.cube(p, (0.34, 0.02, 0.26), (0.30, -0.385, 0.60), bevel=0.003,
           mat="paper")
    for i in range(3):
        T.cube(p, (0.24, 0.006, 0.012), (0.30, -0.398, 0.52 + i * 0.06),
               bevel=0.0, mat="ink")
    T.ico(p, 0.014, (0.30, -0.40, 0.72), sub=1, mat="redD")

    # big gear on the visible +X flank
    T.cube(p, (0.10, 0.10, 0.36), (0.76, -0.26, 0.38), bevel=0.006,
           mat=c["shell_d"])
    gear(p, 0.21, 0.05, (0.78, -0.26, 0.58), axis="x", mat=c["band"], teeth=8)
    T.cube(p, (0.06, 0.26, 0.05), (0.82, -0.26, 0.58), rot=(0, 0, 0.4),
           bevel=0.004, mat="ironD")

    # glass flask with bubbling brew
    if d["lamp"]:
        T.cyl(p, 0.085, 0.06, (0.50, 0.30, 0.55), verts=12, mat="glass",
              bevel=0.006)
        T.cone(p, 0.085, 0.035, 0.10, (0.50, 0.30, 0.63), verts=12,
               mat="glass", bevel=0.004)
        T.cyl(p, 0.072, 0.10, (0.50, 0.30, 0.59), verts=12, mat="brew",
              bevel=0.004)
        for i in range(3):
            T.ico(p, 0.014, (0.48 + i * 0.02, 0.30, 0.64 + i * 0.015), sub=1,
                  mat="brewL")
    else:
        T.cyl(p, 0.07, 0.16, (0.52, 0.30, 0.58), verts=10, mat="brew",
              bevel=0.006)

    # lamp bracket on the back wall, hanging over the bench
    T.cube(p, (0.045, 0.045, 0.24), (0.0, -0.39, 0.70), bevel=0.004,
           mat=c["shell_d"])
    T.cube(p, (0.045, 0.40, 0.045), (0.0, -0.20, 0.81), bevel=0.004,
           mat=c["shell_d"])
    T.cube(p, (0.18, 0.18, 0.05), (0.0, -0.02, 0.77), bevel=0.008,
           mat=c["band"])
    T.cube(p, (0.12, 0.12, 0.10), (0.0, -0.02, 0.70), bevel=0.010,
           mat="fireL")

    # chimney at the back
    T.cyl(p, 0.09, 0.44, (-0.52, -0.62, 1.06), verts=12, mat=c["shell_d"],
          bevel=0.008)
    T.cyl(p, 0.12, 0.06, (-0.52, -0.62, 1.29), verts=12, mat=c["band"],
          bevel=0.006)
    T.cyl(p, 0.10, 0.04, (-0.52, -0.62, 1.33), verts=12, mat="ironD",
          bevel=0.004)

    # level details ---------------------------------------------------------
    if d["rivets"]:
        for sx in (-1, 1):
            T.ico(p, 0.030, (sx * 0.70, 0.40, H + 0.06), sub=1, mat="goldL")
    if d["ribs"]:
        T.cube(p, (0.80, 0.05, 0.02), (0, 0.46, 0.50), bevel=0.0, mat="ink")
    if d["pipe2"]:
        # mechanical arm over the bench
        beam(p, (-0.12, -0.40, 0.86), (0.16, 0.10, 0.94), 0.05, c["band_d"])
        beam(p, (0.16, 0.10, 0.94), (0.34, 0.30, 0.76), 0.045, c["band"])
        T.ico(p, 0.045, (0.16, 0.10, 0.94), sub=1, mat="steelL")
        T.cube(p, (0.06, 0.06, 0.08), (0.35, 0.30, 0.72), bevel=0.004,
               mat="steel")
    if d["banner"]:
        T.cube(p, (0.04, 0.04, 0.54), (-0.62, 0.42, 0.84), bevel=0.004,
               mat=c["band_d"])
        T.cube(p, (0.24, 0.02, 0.26), (-0.49, 0.42, 0.94), bevel=0.006,
               mat="teal")
        T.ico(p, 0.026, (-0.49, 0.43, 0.94), sub=1, mat="goldL")
    if d["runes"]:
        T.torus(p, 0.22, 0.012, (-0.34, -0.33, 0.66), rot=(math.pi / 2, 0, 0),
                maj=18, mino=5, mat="crystal")
        for i in range(3):
            T.ico(p, 0.022, (-0.30 + i * 0.10, 0.22, 0.56), sub=1,
                  mat="crystalL")
    if d["apex"]:
        T.cone(p, 0.085, 0.0, 0.24, (0, -0.02, H + 0.56), verts=5,
               mat="crystal")
        T.ico(p, 0.05, (0, -0.02, H + 0.72), sub=1, mat="crystalL")
        T.torus(p, 0.22, 0.012, (0, -0.02, H + 0.48), maj=18, mino=5,
                mat="gold")

    return _assemble(coll, [T.join(p, "SFL_shop")], c, "SFL",
                    smoke=(-0.52, -0.62, 1.36))


# ================================================================ 5/6. spell factory
def _build_spell(level, coll, dark):
    _mats()
    c = _dark_cfg(level) if dark else _cfg(level)
    d = _det(level)
    p = []
    tier = c["tier"]
    if dark:
        stone, stone_d = (("obsidian", "obsidianD") if tier >= 4 else
                          ("dk2", "dk2D") if tier == 2 else ("dk0", "dk0D"))
    else:
        stone, stone_d = (("obsidian", "obsidianD") if tier >= 4 else
                          ("stoneL", "stoneM") if tier >= 3 else
                          ("stoneM", "stoneD"))
    flame_m = "violetL" if dark else "fire"
    flame_l = "violetFL" if dark else "fireL"
    brew = "dark_elixir" if dark else "brew"
    brew_l = "dark_elixirL" if dark else "brewL"
    brew_d = "dark_elixirD" if dark else "brewD"
    pot_mat = "steelD" if dark else "gun"
    pot_d = "dk2D" if dark else "gunD"
    pot_rim = "gold" if d["gold"] else c["band"]
    post_mat = "dk2" if dark else ("gun" if tier >= 2 else
                                   "woodD" if tier == 0 else "stoneM")

    # stepped round dais (architecture, not a flat ground pad)
    T.cyl(p, 0.64, 0.10, (0, 0, 0.05), verts=10, mat=stone_d, bevel=0.014)
    T.cyl(p, 0.55, 0.10, (0, 0, 0.15), verts=10, mat=stone, bevel=0.012)
    T.torus(p, 0.565, 0.020, (0, 0, 0.20), maj=20, mino=5, mat=c["band"])

    # three posts holding the arch (outside the cauldron, so it stays readable)
    for i in range(3):
        a = i * math.tau / 3 + math.pi / 6
        px, py = math.cos(a) * 0.58, math.sin(a) * 0.58
        T.cube(p, (0.10, 0.10, 0.90), (px, py, 0.65), bevel=0.010,
               mat=post_mat)
        T.cube(p, (0.15, 0.15, 0.06), (px, py, 0.23), bevel=0.006,
               mat=c["band"])
        if d["ribs"]:
            T.torus(p, 0.085, 0.016, (px, py, 0.56), maj=10, mino=5,
                    mat=c["band"])
    for i in range(3):
        a0 = i * math.tau / 3 + math.pi / 6
        a1 = (i + 1) * math.tau / 3 + math.pi / 6
        beam(p, (math.cos(a0) * 0.58, math.sin(a0) * 0.58, 1.10),
             (math.cos(a1) * 0.58, math.sin(a1) * 0.58, 1.10), 0.075,
             c["band"], bevel=0.008)
    T.cyl(p, 0.10, 0.10, (0, 0, 1.16), verts=10, mat=c["band_d"], bevel=0.008)
    T.ico(p, 0.055, (0, 0, 1.23), sub=1, mat="gold" if d["gold"] else c["band_l"])

    # chains from the arch down to the cauldron rim
    for i in range(3):
        a = i * math.tau / 3 + math.pi / 6
        beam(p, (0, 0, 1.10), (math.cos(a) * 0.40, math.sin(a) * 0.40, 0.93),
             0.022, c["band_d"], bevel=0.002)

    # floating cauldron: bowl belly, rim, brew, bubbles
    T.cone(p, 0.21, 0.44, 0.24, (0, 0, 0.62), verts=20, mat=pot_d,
           bevel=0.008)
    T.cyl(p, 0.445, 0.22, (0, 0, 0.83), verts=20, mat=pot_mat, bevel=0.010)
    T.torus(p, 0.448, 0.026, (0, 0, 0.755), maj=22, mino=5, mat=c["band_d"])
    T.torus(p, 0.450, 0.038, (0, 0, 0.93), maj=22, mino=6, mat=pot_rim)
    T.cyl(p, 0.400, 0.03, (0, 0, 0.935), verts=20, mat=brew, bevel=0.004)
    for i in range(5):
        a = i * 2.1
        T.ico(p, 0.035 + 0.012 * (i % 3), (math.cos(a) * 0.22,
                                          math.sin(a) * 0.22, 0.955),
              sub=1, mat=brew_l)
    for i in range(3):
        a = i * math.tau / 3
        T.cube(p, (0.07, 0.07, 0.14), (math.cos(a) * 0.25, math.sin(a) * 0.25,
                                      0.50), rot=(0.2, 0.2, a), bevel=0.006,
               mat=pot_d)

    # fire licking the underside of the floating bowl
    for i in range(3):
        a = i * math.tau / 3 + math.pi / 3
        flame(p, math.cos(a) * 0.30, math.sin(a) * 0.30, 0.28, 0.26,
              flame_m, flame_l, r=0.075)

    # ladle resting on the rim (level 4 adds it)
    if d["lamp"]:
        beam(p, (0.40, 0.14, 0.96), (0.60, 0.28, 1.08), 0.030, "woodD",
             bevel=0.004)
        T.cyl(p, 0.075, 0.06, (0.61, 0.29, 1.06), verts=10, mat=pot_d,
              bevel=0.005)
        T.cyl(p, 0.058, 0.02, (0.61, 0.29, 1.09), verts=10, mat=brew_l,
              bevel=0.003)

    # steam (starts above the brew, avoids the arch beams visually)
    if not d["apex"]:
        puff(p, -0.12, 0.02, 1.10, 0.075, mat="smoke")
        puff(p, 0.08, -0.06, 1.20, 0.090, mat="smoke")
        puff(p, -0.02, 0.04, 1.33, 0.105, mat="smokeL")
        if d["lamp"]:
            puff(p, 0.18, -0.10, 1.15, 0.065, mat="smoke")

    # level details ---------------------------------------------------------
    if d["rivets"]:
        for i in range(4):
            a = i * math.tau / 4 + 0.4
            T.cube(p, (0.06, 0.06, 0.02), (math.cos(a) * 0.50,
                                           math.sin(a) * 0.50, 0.205),
                   rot=(0, 0, a), bevel=0.0, mat=c["band_l"])
        # a keg and two potion bottles beside the cauldron
        T.cyl(p, 0.130, 0.30, (0.40, 0.34, 0.35), verts=12, mat="woodD",
              bevel=0.008)
        T.torus(p, 0.132, 0.018, (0.40, 0.34, 0.27), maj=12, mino=4,
                mat=c["band"])
        T.torus(p, 0.132, 0.018, (0.40, 0.34, 0.43), maj=12, mino=4,
                mat=c["band"])
        T.cyl(p, 0.072, 0.19, (-0.02, 0.56, 0.295), verts=10, mat="glass",
              bevel=0.005)
        T.cyl(p, 0.058, 0.10, (-0.02, 0.56, 0.25), verts=10, mat=brew_d,
              bevel=0.004)
        T.cyl(p, 0.028, 0.05, (-0.02, 0.56, 0.41), verts=8, mat="woodD")
    if d["ribs"]:
        for i in range(6):
            a = i * math.tau / 6
            T.cube(p, (0.07, 0.07, 0.025), (math.cos(a) * 0.44,
                                            math.sin(a) * 0.44, 0.205),
                   rot=(0, 0, a), bevel=0.003, mat=c["band_l"])
    if d["gauge"]:
        T.cube(p, (0.34, 0.10, 0.04), (-0.40, 0.34, 0.62), rot=(0, 0, 0.5),
               bevel=0.004, mat="woodD")
        for i in range(2):
            T.cyl(p, 0.045, 0.11, (-0.46 + i * 0.10, 0.36 - i * 0.06, 0.69),
                  verts=8, mat="glass", bevel=0.004)
            T.cyl(p, 0.036, 0.06, (-0.46 + i * 0.10, 0.36 - i * 0.06, 0.665),
                  verts=8, mat=brew_d, bevel=0.003)
        # lantern on the right-hand post
        T.cube(p, (0.10, 0.10, 0.05), (0.56, 0.28, 0.86), bevel=0.006,
               mat=c["band"])
        T.cube(p, (0.13, 0.13, 0.17), (0.56, 0.28, 0.76), bevel=0.010,
               mat="fireL")
        T.cube(p, (0.16, 0.16, 0.04), (0.56, 0.28, 0.87), bevel=0.005,
               mat=c["band_d"])
    if d["pipe2"]:
        # a small second cauldron hanging off the dais
        T.cyl(p, 0.15, 0.16, (-0.34, -0.40, 0.30), verts=14, mat=pot_mat,
              bevel=0.008)
        T.torus(p, 0.155, 0.022, (-0.34, -0.40, 0.38), maj=14, mino=5,
                mat=pot_rim)
        T.cyl(p, 0.13, 0.02, (-0.34, -0.40, 0.385), verts=14, mat=brew,
              bevel=0.003)
        T.ico(p, 0.030, (-0.34, -0.40, 0.41), sub=1, mat=brew_l)
        puff(p, -0.34, -0.40, 0.47, 0.055, mat="smoke")
    if d["gold"]:
        T.cube(p, (0.26, 0.05, 0.09), (0, 0.40, 1.10), bevel=0.006, mat="gold")
        T.ico(p, 0.028, (0, 0.43, 1.10), sub=1, mat="goldL")
    if d["banner"]:
        for i in range(3):
            a = i * math.tau / 3 + math.pi / 6
            x0, y0 = math.cos(a) * 0.44, math.sin(a) * 0.44
            T.cube(p, (0.16, 0.02, 0.30), (x0, y0, 0.94), rot=(0, 0, a),
                   bevel=0.004, mat="violet" if dark else "cloth")
            T.ico(p, 0.022, (x0, y0, 0.80), sub=1, mat="goldL")
    if d["runes"]:
        for i in range(4):
            a = i * math.tau / 4 + 0.3
            T.ico(p, 0.032, (math.cos(a) * 0.30, math.sin(a) * 0.30, 1.10),
                  sub=1, mat="crystalL")
            T.cube(p, (0.06, 0.06, 0.02), (math.cos(a) * 0.44,
                                           math.sin(a) * 0.44, 0.215),
                   rot=(0, 0, a), bevel=0.0, mat="crystal")
        T.torus(p, 0.32, 0.012, (0, 0, 1.02), maj=20, mino=5, mat="crystal")
    if d["apex"]:
        T.cone(p, 0.10, 0.0, 0.30, (0, 0, 1.48), verts=5, mat="crystal")
        T.ico(p, 0.055, (0, 0, 1.66), sub=1, mat="crystalL")
        for i in range(2):
            a = i * math.pi
            T.ico(p, 0.026, (math.cos(a) * 0.26, math.sin(a) * 0.26, 1.44),
                  sub=1, mat="crystalL")

    name = "SFX_cauldron" if dark else "SFY_cauldron"
    return _assemble(coll, [T.join(p, name)], c, name.split("_")[0],
                     smoke=(0.0, 0.0, 1.42))


def build_spell_factory(level, coll):
    return _build_spell(level, coll, dark=False)


def build_dark_spell_factory(level, coll):
    return _build_spell(level, coll, dark=True)


# ================================================================ 7. dark barracks
def build_dark_barracks(level, coll):
    _mats()
    c = _dark_cfg(level)
    d = _det(level)
    p = []
    rock = c["shell"]
    rock_d = c["shell_d"]
    rock_l = c["shell_l"]

    # rock texture: lighter chunks + cracks
    T.ico(p, 0.22, (-0.62, 0.08, 0.62), sub=1, scale=(1.1, 1.0, 0.8),
          mat=rock_l)
    T.ico(p, 0.17, (0.70, -0.12, 0.58), sub=1, scale=(1.0, 1.0, 0.9),
          mat=rock_l)
    T.ico(p, 0.13, (0.34, 0.06, 0.90), sub=1, scale=(1.0, 1.0, 0.8),
          mat=rock_d)
    for i, (cx, cz, ang) in enumerate(((-0.40, 0.48, -0.30),
                                      (0.44, 0.56, 0.22),
                                      (-0.20, 0.94, 0.1))):
        T.cube(p, (0.035, 0.03, 0.26), (cx, 0.05, cz), rot=(0, 0, ang),
               bevel=0.0, mat=rock_d)
    T.cube(p, (1.62, 0.92, 0.76), (0.02, -0.42, 0.38), rot=(0.03, 0.02, 0.04),
           bevel=0.090, mat=rock)
    T.cube(p, (1.22, 0.66, 0.50), (-0.20, -0.44, 0.88),
           rot=(-0.04, 0.02, -0.06), bevel=0.090, mat=rock)
    T.ico(p, 0.36, (-0.76, -0.02, 0.30), sub=1, scale=(0.9, 1.05, 1.10),
          mat=rock_d)
    T.ico(p, 0.33, (0.78, -0.02, 0.27), sub=1, scale=(0.9, 1.05, 1.05),
          mat=rock_d)
    T.cube(p, (0.72, 0.44, 0.24), (0.16, 0.00, 1.06),
           rot=(0.04, 0.02, 0.12), bevel=0.070, mat=rock_l)
    T.cube(p, (1.10, 0.30, 0.18), (0.06, 0.22, 0.96),
           rot=(0.10, 0, 0.03), bevel=0.055, mat=rock_d)

    # cave mouth set into the front face
    T.cube(p, (0.60, 0.38, 0.46), (0.06, 0.28, 0.25), bevel=0.020,
           mat="hole")
    T.cyl(p, 0.30, 0.38, (0.06, 0.28, 0.48), rot=(math.pi / 2, 0, 0),
          verts=16, mat="hole")
    T.torus(p, 0.305, 0.045, (0.06, 0.475, 0.48), rot=(math.pi / 2, 0, 0),
            maj=16, mino=5, mat=rock_l)
    # steps descending into the dark
    for i in range(3):
        T.cube(p, (0.44, 0.09, 0.09), (0.06, 0.41 - i * 0.09, 0.20 - i * 0.06),
               bevel=0.006, mat=c["band"] if i else rock_l)
    # front steps up to the mouth
    for i in range(2):
        T.cube(p, (0.64, 0.16, 0.07), (0.06, 0.60 + i * 0.15,
                                       0.075 - i * 0.035),
               bevel=0.010, mat=rock_l)

    # portal frame (posts + lintel)
    for sx in (-1, 1):
        T.cube(p, (0.13, 0.16, 0.78), (0.06 + sx * 0.44, 0.50, 0.39),
               bevel=0.010, mat=c["band"])
        T.ico(p, 0.055, (0.06 + sx * 0.44, 0.50, 0.80), sub=1,
              mat=c["band_l"])
    T.cube(p, (1.02, 0.18, 0.16), (0.06, 0.50, 0.82), bevel=0.012,
           mat=c["band"])
    T.cube(p, (1.12, 0.10, 0.06), (0.06, 0.54, 0.91), bevel=0.005,
           mat=c["band_d"])

    # torches
    for sx in (-1, 1):
        T.cube(p, (0.07, 0.07, 0.34), (0.06 + sx * 0.64, 0.54, 0.22),
               bevel=0.006, mat="woodD")
        T.cube(p, (0.12, 0.12, 0.06), (0.06 + sx * 0.64, 0.54, 0.40),
               bevel=0.006, mat="ironD")
        if d["lamp"] or sx < 0:
            flame(p, 0.06 + sx * 0.64, 0.54, 0.42, 0.20,
                  "violetL" if d["runes"] else "fire",
                  "violetFL" if d["runes"] else "fireL", r=0.07)

    # eyes deep in the cave
    if d["gauge"]:
        for sx in (-1, 1):
            T.ico(p, 0.030, (0.06 + sx * 0.10, 0.478, 0.33), sub=1,
                  mat="violetL")

    # bones + skull by the mouth
    if d["rivets"]:
        for i in range(3):
            a = 1.2 + i * 0.9
            T.cube(p, (0.03, 0.16, 0.03), (-0.48 + math.cos(a) * 0.12,
                                           0.58 + math.sin(a) * 0.16, 0.035),
                   rot=(0, 0, a), bevel=0.006, mat="bone")
        T.ico(p, 0.075, (-0.58, 0.52, 0.075), sub=1,
              scale=(1.0, 1.05, 0.9), mat="bone")
        for sx in (-1, 1):
            T.ico(p, 0.022, (-0.58 + sx * 0.032, 0.578, 0.085), sub=1,
                  mat="hole")
    if d["banner"]:
        # banner above the portal + skull totem on the rock
        T.cube(p, (0.04, 0.04, 0.55), (0.06, 0.20, 1.16), bevel=0.003,
               mat="band_d")
        T.cube(p, (0.30, 0.02, 0.34), (0.23, 0.20, 1.28), bevel=0.006,
               mat="violet")
        T.ico(p, 0.05, (0.23, 0.21, 1.28), sub=1, mat="goldL")
        T.ico(p, 0.10, (-0.30, -0.10, 1.24), sub=1, scale=(1, 0.95, 1.05),
              mat="bone")
        for sx in (-1, 1):
            T.ico(p, 0.030, (-0.30 + sx * 0.045, -0.01, 1.26), sub=1,
                  mat="hole")
    if d["pipe2"]:
        # second, smaller burrow in the front rock
        T.cyl(p, 0.15, 0.08, (0.62, 0.20, 0.06), verts=14, mat="hole")
        T.torus(p, 0.17, 0.030, (0.62, 0.20, 0.075), maj=16, mino=5,
                mat=rock_l)
        T.ico(p, 0.055, (0.72, 0.20, 0.035), sub=1, mat=rock_d)
    if d["gold"]:
        T.cube(p, (0.22, 0.06, 0.10), (0.06, 0.585, 0.80), bevel=0.006,
               mat="gold")
        T.ico(p, 0.030, (0.06, 0.615, 0.80), sub=1, mat="goldL")
    if d["runes"]:
        for i, (cx, cy) in enumerate(((-0.52, -0.20), (0.44, -0.24),
                                      (-0.10, -0.58), (0.36, -0.52))):
            T.cone(p, 0.055, 0.0, 0.22, (cx, cy, 1.12 + 0.02 * i),
                   rot=(0.22, 0.28, 0), verts=5, mat="crystal")
            T.ico(p, 0.026, (cx, cy, 1.24 + 0.02 * i), sub=1, mat="crystalL")
    if d["apex"]:
        T.cone(p, 0.09, 0.0, 0.30, (0.10, -0.10, 1.28), verts=5, mat="crystal")
        T.ico(p, 0.05, (0.10, -0.10, 1.46), sub=1, mat="crystalL")
        T.torus(p, 0.24, 0.012, (0.10, -0.10, 1.20), maj=18, mino=5,
                mat="gold")

    return _assemble(coll, [T.join(p, "SFK_cave")], c, "SFK",
                     smoke=(0.70, 0.54, 0.58))


# ================================================================ 8. hero altar
def _statue(p, x, y, z, body, body_d, body_l, cape, s=1.0, gold=False,
            sword=True, shield=True):
    for sx in (-1, 1):
        T.cube(p, (0.085 * s, 0.10 * s, 0.20 * s),
               (x + sx * 0.058 * s, y, z + 0.10 * s), bevel=0.012 * s,
               mat=body_d)
    T.cube(p, (0.24 * s, 0.16 * s, 0.12 * s), (x, y, z + 0.24 * s),
           bevel=0.014 * s, mat=body)
    T.cube(p, (0.27 * s, 0.19 * s, 0.22 * s), (x, y, z + 0.40 * s),
           bevel=0.020 * s, mat=body)
    T.cube(p, (0.28 * s, 0.20 * s, 0.05 * s), (x, y, z + 0.30 * s),
           bevel=0.008 * s, mat=body_d)
    for sx in (-1, 1):
        T.ico(p, 0.075 * s, (x + sx * 0.145 * s, y, z + 0.50 * s), sub=1,
              scale=(1, 0.9, 0.8), mat=body_l)
    T.ico(p, 0.088 * s, (x, y, z + 0.60 * s), sub=2, mat="skin")
    T.cyl(p, 0.098 * s, 0.075 * s, (x, y, z + 0.645 * s), verts=10, mat=body)
    for sx in (-1, 1):
        T.cone(p, 0.030 * s, 0.0, 0.12 * s, (x + sx * 0.095 * s, y,
                                             z + 0.70 * s),
               rot=(0, sx * 0.5, 0), verts=5,
               mat="gold" if gold else body_d)
    T.cube(p, (0.27 * s, 0.03 * s, 0.34 * s), (x, y - 0.10 * s, z + 0.30 * s),
           rot=(0.10, 0, 0), bevel=0.010 * s, mat=cape)
    if sword:
        beam(p, (x + 0.17 * s, y + 0.02 * s, z + 0.34 * s),
             (x + 0.30 * s, y + 0.02 * s, z + 0.78 * s), 0.035 * s, "steelL")
        T.cube(p, (0.13 * s, 0.05 * s, 0.045 * s),
               (x + 0.185 * s, y + 0.02 * s, z + 0.38 * s), rot=(0, 0, -0.55),
               bevel=0.006 * s, mat="goldD")
    if shield:
        T.cyl(p, 0.105 * s, 0.035 * s, (x - 0.17 * s, y + 0.06 * s,
                                       z + 0.42 * s),
              rot=(math.pi / 2, 0, 0), verts=12, mat=body_d, bevel=0.008 * s)
        T.ico(p, 0.040 * s, (x - 0.17 * s, y + 0.09 * s, z + 0.42 * s),
              sub=1, mat="goldL" if gold else body_l)


def build_hero_altar(level, coll):
    _mats()
    c = _cfg(level)
    d = _det(level)
    p = []
    gold = level >= 7
    if level >= 9:
        stone, stone_d = "obsidian", "obsidianD"
    elif level >= 5:
        stone, stone_d = "stoneL", "stoneM"
    else:
        stone, stone_d = "stoneM", "stoneD"
    body = "gold" if gold else ("stoneL" if level >= 5 else "stoneM")
    body_d = "goldD" if gold else "stoneD"
    body_l = "goldL" if gold else "stoneL"
    cape = "gold" if gold else "blue"

    # round steps (3 rising discs, 8-sided)
    T.cyl(p, 0.76, 0.10, (0, 0, 0.05), verts=12, mat=stone_d, bevel=0.016)
    T.cyl(p, 0.64, 0.10, (0, 0, 0.15), verts=12, mat=stone, bevel=0.014)
    T.cyl(p, 0.52, 0.10, (0, 0, 0.25), verts=12, mat=stone, bevel=0.014)
    for i in range(8):
        a = i * math.tau / 8 + math.pi / 8
        T.cube(p, (0.10, 0.10, 0.05), (math.cos(a) * 0.70,
                                       math.sin(a) * 0.70, 0.10),
               rot=(0, 0, a), bevel=0.008, mat=c["band"])
    # front stair
    T.cube(p, (0.68, 0.20, 0.09), (0, 0.80, 0.045), bevel=0.010, mat=stone)
    T.cube(p, (0.56, 0.18, 0.05), (0, 0.96, 0.025), bevel=0.010, mat=stone)

    # central pedestal
    T.cube(p, (0.44, 0.44, 0.10), (0, 0, 0.32), bevel=0.014, mat=stone_d)
    T.cube(p, (0.36, 0.36, 0.26), (0, 0, 0.48), bevel=0.014, mat=stone)
    T.cube(p, (0.46, 0.46, 0.07), (0, 0, 0.645), bevel=0.012, mat=c["band"])
    if d["rivets"]:
        for i in range(4):
            a = i * math.tau / 4 + math.pi / 4
            T.ico(p, 0.030, (math.cos(a) * 0.22, math.sin(a) * 0.22, 0.645),
                  sub=1, mat="goldL")

    # hero statue
    _statue(p, 0, 0, 0.68, body, body_d, body_l, cape, s=1.15, gold=gold)

    # side statues
    if level >= 4:
        _statue(p, -0.50, 0.10, 0.30, "stoneM", "stoneD", "stoneL", "blue",
                s=0.62, gold=gold, sword=False)
    if level >= 6:
        _statue(p, 0.50, 0.10, 0.30, "stoneM", "stoneD", "stoneL", "blue",
                s=0.62, gold=gold, sword=False)
    if level >= 4:
        T.cyl(p, 0.19, 0.10, (-0.50, 0.10, 0.25), verts=10, mat=stone_d,
              bevel=0.010)
        T.cyl(p, 0.19, 0.10, (0.50, 0.10, 0.25), verts=10, mat=stone_d,
              bevel=0.010)

    # back banners
    for sx in (-1, 1):
        T.cyl(p, 0.030, 0.96, (sx * 0.58, -0.26, 0.58), verts=8,
              mat=c["band_d"])
        T.cube(p, (0.22, 0.02, 0.44), (sx * 0.47, -0.26, 0.86), bevel=0.006,
               mat="cloth" if not d["gold"] else "gold")
        T.ico(p, 0.030, (sx * 0.47, -0.26, 0.86), sub=1, mat="goldL")

    # braziers
    if d["rivets"]:
        for sx in (-1, 1):
            T.cyl(p, 0.075, 0.30, (sx * 0.66, 0.30, 0.24), verts=8,
                  mat=stone_d, bevel=0.006)
            T.cyl(p, 0.13, 0.07, (sx * 0.66, 0.30, 0.41), verts=10,
                  mat=c["band"], bevel=0.008)
            flame(p, sx * 0.66, 0.30, 0.44, 0.18,
                  "violetL" if d["runes"] else "fire",
                  "violetFL" if d["runes"] else "fireL", r=0.065)

    # glow ring under the hero + light plate
    if d["gauge"]:
        T.torus(p, 0.30, 0.016, (0, 0, 0.31), maj=20, mino=5, mat="crystal")
    if d["gold"]:
        T.torus(p, 0.52, 0.014, (0, 0, 0.27), maj=24, mino=5, mat="gold")
        T.cube(p, (0.24, 0.05, 0.08), (0, 0.50, 0.30), bevel=0.006, mat="gold")
        T.ico(p, 0.026, (0, 0.53, 0.30), sub=1, mat="goldL")
    if d["banner"]:
        # 4 small pillars around the top step
        for i in range(4):
            a = math.pi / 4 + i * math.pi / 2
            T.cyl(p, 0.045, 0.24, (math.cos(a) * 0.47, math.sin(a) * 0.47,
                                   0.36), verts=8, mat=stone, bevel=0.005)
            T.ico(p, 0.045, (math.cos(a) * 0.47, math.sin(a) * 0.47, 0.50),
                  sub=1, mat=c["band"])
    if d["runes"]:
        for i in range(6):
            a = i * math.tau / 6
            T.cube(p, (0.07, 0.07, 0.02), (math.cos(a) * 0.60,
                                           math.sin(a) * 0.60, 0.205),
                   rot=(0, 0, a), bevel=0.0, mat="crystal")
        T.torus(p, 0.615, 0.013, (0, 0, 0.22), maj=26, mino=5, mat="crystal")
    if d["apex"]:
        T.cone(p, 0.10, 0.0, 0.28, (0, -0.26, 1.62), verts=5, mat="crystal")
        T.ico(p, 0.055, (0, -0.26, 1.80), sub=1, mat="crystalL")
        for i in range(2):
            a = i * math.pi + 0.6
            T.ico(p, 0.028, (math.cos(a) * 0.26, -0.26 + math.sin(a) * 0.26,
                             1.50), sub=1, mat="crystalL")
        T.torus(p, 0.30, 0.012, (0, -0.26, 1.54), maj=20, mino=5, mat="gold")

    return _assemble(coll, [T.join(p, "SFH_altar")], c, "SFH")


# ================================================================ dispatch
BUILDERS = {
    "elixir_storage": build_elixir_storage,
    "dark_storage": build_dark_storage,
    "dark_drill": build_dark_drill,
    "laboratory": build_laboratory,
    "spell_factory": build_spell_factory,
    "dark_spell_factory": build_dark_spell_factory,
    "dark_barracks": build_dark_barracks,
    "hero_altar": build_hero_altar,
}


def build(kind, level, coll, fill=0.0):
    fn = BUILDERS[kind]
    if kind in FILL_KINDS:
        return fn(level, fill, coll)
    return fn(level, coll)
