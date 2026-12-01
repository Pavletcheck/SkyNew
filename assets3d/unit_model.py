"""
SkyNew units — chibi rig with 5 visual tiers, 8 directions, 4 animations.

One rig for every unit and every tier: joints are plain transforms computed in
Python (no armature, no parenting tricks), parts are joined meshes registered to
a joint, and an inverted-hull outline is generated per part.

    root
      hip      (torso, head, arms, cape, shield, weapon hang off here)
        head
        arm_l / arm_r
          weapon            (child of arm_r, the hand)
      leg_l / leg_r

Tiers change MATERIALS and SWAPPABLE MESHES only — the skeleton and the overall
height are identical, so all tiers share the same 18 frames per direction.

    1-2   recruit   : tunic, iron pot helm, wooden sword, round wood shield
    3-4   leather   : leather chest + pauldrons, metal sword, kite shield
    5-6   steel     : steel cuirass, plumed helm, heater shield, greaves
    7-8   gilded    : brass + gold trim, closed helm, crest, red cape
    9-10  elite     : obsidian + gold + crystal, tall crown, glowing blade

Usage:
    import unit_model as U
    rig = U.build("knight", tier, coll)     # tier = 0..4
    U.apply_pose(rig, "walk", frame, direction_deg)
    U.set_visible(rig, True)
"""

import bpy
import math
from mathutils import Vector, Matrix

import template_scene as T

# ---------------------------------------------------------------- palette
# Mirrors js/art/units.js (SPEC) so 3D troops sit next to the 2D art.
PAL = {
    "skin": "#ffd2a8", "skinD": "#e8b48a",
    "eye": "#2b2338", "white": "#ffffff",
    "cloth": "#5b8fe8", "clothD": "#3a64b4", "pants": "#33538f",
    "leather": "#a0703c", "leatherD": "#6b4522", "leatherL": "#c99a5e",
    "iron": "#8e97a8", "ironL": "#c3cbdc", "ironD": "#5b6577",
    "steel": "#9aa6bc", "steelL": "#c9d3e6", "steelD": "#6b7688",
    "gold": "#f6c945", "goldL": "#ffe48f", "goldD": "#c48f1c",
    "brass": "#c9992e",
    "red": "#c0392b", "redD": "#8f2a1f",
    "wood": "#b07a3c", "woodD": "#7a4a22", "woodL": "#d09a5c",
    "cape": "#2f55a8", "capeD": "#1e3a72",
    "obsidian": "#4a3f63", "obsidianL": "#6c5c8c", "obsidianD": "#2e2740",
    "crystal": "#79e8ff", "crystalD": "#2aa8d8", "crystalL": "#dffbff",
    "smoke": "#cfd6e4", "smokeL": "#eef2f8", "smokeD": "#8b93a8",
}

_MATS = {}


def mat(key):
    """Toon material for a palette key (cached, created once per process)."""
    if key in _MATS:
        return _MATS[key]
    if key == "eye":
        m = T.flat(PAL["eye"], "U_eye")
    elif key == "white":
        m = T.flat(PAL["white"], "U_white")
    elif key.startswith("crystal"):
        m = T.toon_glow(PAL[key], PAL["crystalL"], 0.32, "U_" + key)
    else:
        m = T.toon(PAL[key], name="U_" + key)
    _MATS[key] = m
    return m


# ---------------------------------------------------------------- primitives
def box(p, size, loc, key, bevel=0.012, rot=(0, 0, 0), seg=1):
    return T.cube(p, size, loc, rot=rot, bevel=bevel, mat=mat(key), seg=seg)


def cyl(p, r, d, loc, key, rot=(0, 0, 0), verts=12, bevel=0.0):
    return T.cyl(p, r, d, loc, rot=rot, verts=verts, mat=mat(key), bevel=bevel)


def sph(p, r, loc, key, scale=(1, 1, 1), seg=16, ring=10):
    return T.sphere(p, r, loc, scale=scale, seg=seg, ring=ring, mat=mat(key))


def cone(p, r1, r2, d, loc, key, rot=(0, 0, 0), verts=12):
    return T.cone(p, r1, r2, d, loc, rot=rot, verts=verts, mat=mat(key))


# ---------------------------------------------------------------- rig definition
REST = {
    "root": (None, (0.0, 0.0, 0.0)),
    "hip": ("root", (0.0, 0.0, 0.30)),
    "head": ("hip", (0.0, 0.0, 0.42)),
    "arm_l": ("hip", (0.02, 0.215, 0.34)),
    "arm_r": ("hip", (0.02, -0.215, 0.34)),
    "weapon": ("arm_r", (0.02, 0.0, -0.28)),
    "leg_l": ("root", (0.0, 0.105, 0.30)),
    "leg_r": ("root", (0.0, -0.105, 0.30)),
}
JOINT_ORDER = ["root", "hip", "head", "arm_l", "arm_r", "weapon", "leg_l", "leg_r"]

UNIT_H = 1.50          # world height incl. plume; ~53 px in game


def _reg(coll, reg, parts, name, joint, outline=0.016):
    obj = T.join(parts, name)
    h = T.outline_of(coll, obj, outline)
    reg.append({"obj": obj, "ol": h, "joint": joint})
    return obj


# ---------------------------------------------------------------- tier table
TIER_CFG = {
    0: dict(tunic="cloth", sleeve="clothD", hand="skin", pants="pants", boot="woodD",
            armor=None, metal="iron", helm="iron", helm_style="pot",
            shield_style="round", shield="wood", shield2="woodL", boss="iron",
            blade="woodL", guard="woodD", grip="leatherD", pommel=None,
            plume=None, cape=None, gem=None, trim="leatherD", tabard="clothD"),
    1: dict(tunic="cloth", sleeve="leather", hand="leatherD", pants="leatherD", boot="leatherD",
            armor="leather", metal="iron", helm="leather", helm_style="cap",
            shield_style="kite", shield="woodL", shield2="wood", boss="iron",
            blade="ironL", guard="ironD", grip="leatherD", pommel="ironD",
            plume=None, cape=None, gem=None, trim="ironD", tabard="clothD"),
    2: dict(tunic="clothD", sleeve="steelD", hand="leatherD", pants="ironD", boot="steelD",
            armor="steel", metal="steelL", helm="steel", helm_style="plume",
            shield_style="heater", shield="cloth", shield2="red", boss="gold",
            blade="steelL", guard="gold", grip="clothD", pommel="gold",
            plume="cloth", cape=None, gem=None, trim="gold", tabard="red"),
    3: dict(tunic="redD", sleeve="brass", hand="goldD", pants="clothD", boot="leatherD",
            armor="steel", metal="goldL", helm="brass", helm_style="crest",
            shield_style="heater2", shield="red", shield2="brass", boss="goldL",
            blade="steelL", guard="gold", grip="redD", pommel="goldL",
            plume="red", cape="cape", gem=None, trim="gold", tabard="red"),
    4: dict(tunic="obsidian", sleeve="obsidianL", hand="goldD", pants="obsidianD", boot="goldD",
            armor="obsidianL", metal="crystal", helm="obsidian", helm_style="crown",
            shield_style="crystal", shield="obsidian", shield2="goldL", boss="crystal",
            blade="crystal", guard="gold", grip="obsidianD", pommel="crystal",
            plume="gold", cape="capeD", gem="crystal", trim="gold", tabard="gold"),
}


# ---------------------------------------------------------------- knight
def build_knight(coll, tier=0):
    cfg = TIER_CFG[tier]
    reg = []
    rig = {"parts": reg, "puff": None, "unit": "knight", "tier": tier}

    # --- legs -------------------------------------------------------
    for side, jn in (("l", "leg_l"), ("r", "leg_r")):
        p = []
        box(p, (0.155, 0.150, 0.21), (0, 0, -0.090), cfg["pants"], bevel=0.028, seg=2)
        box(p, (0.185, 0.160, 0.105), (0.032, 0, -0.243), cfg["boot"], bevel=0.022, seg=2)
        if tier >= 2:
            sph(p, 0.082, (0.030, 0, -0.165), cfg["metal"], scale=(0.9, 1.0, 0.8),
                seg=12, ring=8)
        elif tier == 1:
            box(p, (0.140, 0.120, 0.055), (0.020, 0, -0.180), "leatherL", bevel=0.012)
        _reg(coll, reg, p, "UN_knight_leg_" + side, jn, 0.015)

    # --- torso + cape ----------------------------------------------
    p = []
    box(p, (0.440, 0.360, 0.400), (0, 0, 0.200), cfg["tunic"], bevel=0.038, seg=2)
    # belt / hem
    box(p, (0.465, 0.385, 0.080), (0, 0, 0.028), cfg["trim"], bevel=0.018)
    box(p, (0.470, 0.390, 0.052), (0, 0, 0.098), cfg["trim"], bevel=0.012)
    box(p, (0.055, 0.110, 0.100), (0.238, 0, 0.030), "gold" if tier >= 2 else cfg["metal"],
        bevel=0.014)
    # front tabard / belly panel (below the cuirass)
    box(p, (0.050, 0.235, 0.200), (0.216, 0, 0.140), cfg["tabard"], bevel=0.012)
    if cfg["armor"]:
        # cuirass sits on the upper chest, clearly proud of the tunic
        box(p, (0.480, 0.390, 0.240), (0.006, 0, 0.330), cfg["armor"], bevel=0.026, seg=2)
        box(p, (0.062, 0.150, 0.190), (0.238, 0, 0.330), cfg["metal"], bevel=0.020)
        box(p, (0.060, 0.300, 0.045), (0.242, 0, 0.418), cfg["trim"], bevel=0.012)
        if tier >= 3:
            box(p, (0.055, 0.100, 0.045), (0.246, 0, 0.235), "gold", bevel=0.010)
            box(p, (0.030, 0.290, 0.040), (0.252, 0, 0.330), "gold", bevel=0.008)
    if tier >= 1:
        # pauldrons
        for sy in (1, -1):
            sph(p, 0.138, (0.010, sy * 0.198, 0.398), cfg["armor"] or cfg["metal"],
                scale=(1.05, 1.0, 0.80), seg=14, ring=8)
        if tier >= 3:
            for sy in (1, -1):
                box(p, (0.120, 0.048, 0.050), (0.020, sy * 0.232, 0.365), "gold",
                    bevel=0.012, rot=(math.radians(sy * -14), 0, 0))
    if cfg["gem"]:
        sph(p, 0.060, (0.250, 0, 0.335), cfg["gem"], seg=12, ring=8)
    if cfg["cape"]:
        box(p, (0.055, 0.380, 0.540), (-0.232, 0, 0.180), cfg["cape"],
            bevel=0.030, rot=(0, math.radians(-7), 0), seg=2)
        if tier >= 4:
            box(p, (0.030, 0.400, 0.058), (-0.243, 0, -0.082), "gold", bevel=0.010)
            box(p, (0.030, 0.070, 0.520), (-0.248, 0, 0.180), "gold", bevel=0.010)
    _reg(coll, reg, p, "UN_knight_body", "hip", 0.020)

    # --- head -------------------------------------------------------
    p = []
    cyl(p, 0.098, 0.11, (0, 0, 0.020), "skin", verts=10)            # neck
    sph(p, 0.235, (0, 0, 0.235), "skin", scale=(1.0, 1.0, 0.98), seg=20, ring=12)
    sph(p, 0.036, (0.224, 0, 0.175), "skinD", seg=10, ring=8)       # nose
    if tier < 3:
        for sy in (1, -1):
            sph(p, 0.046, (0.216, sy * 0.085, 0.232), "eye",
                scale=(0.48, 1.0, 1.10), seg=10, ring=8)
            sph(p, 0.015, (0.233, sy * 0.076, 0.249), "white", seg=8, ring=6)
    # helmet: dome cap + band, then an open face (low tiers) or a closed visor
    sph(p, 0.252, (0, 0, 0.420), cfg["helm"], scale=(1, 1, 0.86), seg=18, ring=10)
    cyl(p, 0.240, 0.038, (0, 0, 0.316), cfg["metal"], verts=18)
    if cfg["helm_style"] in ("pot", "cap"):
        box(p, (0.050, 0.054, 0.150), (0.240, 0, 0.258), cfg["metal"], bevel=0.014)
    else:
        # closed visor plate
        box(p, (0.115, 0.300, 0.205), (0.180, 0, 0.252), cfg["helm"], bevel=0.045, seg=2)
        box(p, (0.045, 0.245, 0.042), (0.244, 0, 0.258), "eye", bevel=0.008)
        for sy in (1, -1):
            sph(p, 0.026, (0.258, sy * 0.068, 0.258), "crystal" if tier >= 4 else "steelL",
                seg=10, ring=8)
    if cfg["helm_style"] in ("crest", "crown"):
        if tier >= 4:
            box(p, (0.062, 0.062, 0.100), (0, 0, 0.628), "gold", bevel=0.014)
            cone(p, 0.048, 0.0, 0.105, (0, 0, 0.722), "crystal", verts=6)
        else:
            box(p, (0.235, 0.050, 0.110), (-0.015, 0, 0.612), cfg["plume"], bevel=0.020,
                rot=(0, math.radians(-12), 0))
            box(p, (0.075, 0.048, 0.085), (-0.120, 0, 0.652), cfg["plume"], bevel=0.018,
                rot=(0, math.radians(-34), 0))
    if cfg["plume"] and cfg["helm_style"] == "plume":
        # mascot plume on the open helm
        box(p, (0.140, 0.050, 0.070), (-0.015, 0, 0.615), cfg["plume"], bevel=0.022,
            rot=(0, math.radians(-20), 0))
        box(p, (0.080, 0.046, 0.150), (-0.086, 0, 0.664), cfg["plume"], bevel=0.022,
            rot=(0, math.radians(-40), 0))
    _reg(coll, reg, p, "UN_knight_head", "head", 0.016)

    # --- arms -------------------------------------------------------
    for side, jn in (("l", "arm_l"), ("r", "arm_r")):
        p = []
        box(p, (0.110, 0.120, 0.265), (0, 0, -0.130), cfg["sleeve"], bevel=0.022, seg=2)
        sph(p, 0.064, (0.010, 0, -0.275), cfg["hand"], seg=12, ring=8)
        if tier >= 2:
            box(p, (0.090, 0.100, 0.062), (0.005, 0, -0.205), cfg["metal"], bevel=0.014)
        _reg(coll, reg, p, "UN_knight_arm_" + side, jn, 0.015)

    # --- shield (outer side of the left forearm) --------------------
    p = []
    sy = 0.135
    if cfg["shield_style"] == "round":
        cyl(p, 0.178, 0.055, (0.012, sy, -0.145), cfg["shield"],
            rot=(math.pi / 2, 0, 0), verts=16, bevel=0.012)
        cyl(p, 0.130, 0.062, (0.012, sy + 0.008, -0.145), cfg["shield2"],
            rot=(math.pi / 2, 0, 0), verts=16)
        sph(p, 0.062, (0.012, sy + 0.040, -0.145), cfg["boss"], scale=(1, 0.6, 1),
            seg=12, ring=8)
    elif cfg["shield_style"] == "kite":
        box(p, (0.265, 0.055, 0.345), (0.012, sy, -0.140), cfg["shield"], bevel=0.070, seg=2)
        box(p, (0.200, 0.035, 0.272), (0.012, sy + 0.032, -0.140), cfg["shield2"],
            bevel=0.052, seg=2)
        sph(p, 0.056, (0.012, sy + 0.050, -0.125), cfg["boss"], scale=(1, 0.55, 1),
            seg=12, ring=8)
    elif cfg["shield_style"] in ("heater", "heater2"):
        box(p, (0.275, 0.055, 0.300), (0.012, sy, -0.135), cfg["shield"], bevel=0.058, seg=2)
        box(p, (0.230, 0.030, 0.052), (0.012, sy + 0.030, -0.090), cfg["shield2"], bevel=0.012)
        box(p, (0.052, 0.030, 0.242), (0.012, sy + 0.030, -0.135), cfg["shield2"], bevel=0.012)
        if cfg["shield_style"] == "heater2":
            T.torus(p, 0.138, 0.026, (0.012, sy + 0.020, -0.135),
                    rot=(math.pi / 2, 0, 0), maj=18, mino=6, mat=mat("gold"))
        sph(p, 0.054, (0.012, sy + 0.046, -0.135), cfg["boss"], scale=(1, 0.55, 1),
            seg=12, ring=8)
    else:  # crystal
        box(p, (0.275, 0.060, 0.320), (0.012, sy, -0.140), cfg["shield"], bevel=0.058, seg=2)
        T.torus(p, 0.142, 0.026, (0.012, sy + 0.022, -0.140),
                rot=(math.pi / 2, 0, 0), maj=18, mino=6, mat=mat("gold"))
        cone(p, 0.072, 0.0, 0.170, (0.012, sy + 0.040, -0.140), "crystal",
             rot=(-math.pi / 2, 0, 0), verts=6)
    _reg(coll, reg, p, "UN_knight_shield", "arm_l", 0.015)

    # --- sword ------------------------------------------------------
    p = []
    sy = -0.048                                   # keep the blade clear of the torso
    cyl(p, 0.036, 0.150, (0, sy, 0.030), cfg["grip"], verts=8)
    if cfg["pommel"]:
        sph(p, 0.052, (0, sy, -0.058), cfg["pommel"], seg=12, ring=8)
    box(p, (0.055, 0.215, 0.055), (0, sy, 0.112), cfg["guard"], bevel=0.016)
    box(p, (0.048, 0.090, 0.300), (0, sy, 0.295), cfg["blade"], bevel=0.012)
    cone(p, 0.052, 0.0, 0.100, (0, sy, 0.495), cfg["blade"], verts=4,
         rot=(0, 0, math.radians(45)))
    if tier >= 3:
        box(p, (0.030, 0.040, 0.230), (0.030, sy, 0.295), "gold", bevel=0.008)
    _reg(coll, reg, p, "UN_knight_sword", "weapon", 0.011)

    rig["puff"] = _build_puff(coll, reg)
    return rig


def _build_puff(coll, reg):
    """Soft 'poof' cloud used by the death animation (no blood, no gore)."""
    p = []
    ring = [(0.00, 0.00, 0.26, 0.215),
            (0.24, 0.00, 0.24, 0.175),
            (-0.24, 0.00, 0.22, 0.170),
            (0.12, 0.20, 0.24, 0.155),
            (-0.12, -0.20, 0.25, 0.160),
            (0.12, -0.20, 0.22, 0.150),
            (-0.12, 0.20, 0.22, 0.150),
            (0.00, 0.00, 0.42, 0.165),
            (0.18, 0.06, 0.44, 0.120),
            (-0.14, -0.06, 0.45, 0.115)]
    for i, (x, y, z, r) in enumerate(ring):
        sph(p, r, (x, y, z), "smoke" if i % 3 else "smokeL", seg=12, ring=8)
    for x, y, z in ((0.30, 0.10, 0.34), (-0.30, -0.08, 0.33), (0.05, 0.30, 0.36),
                    (-0.04, -0.30, 0.35)):
        sph(p, 0.085, (x, y, z), "smokeD", seg=10, ring=8)
    obj = T.join(p, "UN_puff")
    h = T.outline_of(coll, obj, 0.016)
    reg.append({"obj": obj, "ol": h, "joint": None})   # handled separately
    return obj, h


# ---------------------------------------------------------------- poses
def _base_pose():
    return {}


def _pose(tier, anim, frame):
    """Return {joint: {'r': (rx, ry, rz), 'd': (dx, dy, dz)}} in degrees/world units."""
    P = {}

    def R(j, rx=0.0, ry=0.0, rz=0.0):
        P.setdefault(j, {})["r"] = (rx, ry, rz)

    def D(j, dx=0.0, dy=0.0, dz=0.0):
        P.setdefault(j, {})["d"] = (dx, dy, dz)

    if anim == "idle":
        breathe = 0.016 if frame else 0.0
        R("hip", ry=1.0 + (1.2 if frame else 0.0))
        D("hip", dz=breathe)
        R("head", ry=-(1.0 if frame else 0.0), rz=(2.5 if frame else 0.0))
        R("arm_l", ry=(-4.0 if frame else 1.0), rx=2.0)
        R("arm_r", ry=-26.0 + (3.0 if frame else 0.0), rx=-2.0)
        R("weapon", ry=60.0 - (4.0 if frame else 0.0))
        R("leg_l", ry=1.0)
        R("leg_r", ry=-1.0)

    elif anim == "walk":
        ph = 2.0 * math.pi * frame / 6.0
        s = math.sin(ph)
        bob = 0.030 * abs(math.cos(ph))
        R("hip", ry=5.0, rz=6.0 * s)
        D("hip", dz=bob)
        R("head", ry=-4.0, rz=-4.0 * s)
        R("leg_l", ry=30.0 * s)
        R("leg_r", ry=-30.0 * s)
        R("arm_l", ry=-22.0 * s, rx=3.0)
        R("arm_r", ry=-24.0 + 14.0 * s, rx=-3.0)
        R("weapon", ry=56.0 - 8.0 * s)

    elif anim == "attack":
        # 0 ready, 1 windup, 2 strike, 3 follow-through, 4 recover
        A = [
            # (hip ry, hip rz, arm_r ry, weapon ry, arm_l ry, head ry, root dx)
            (-3.0, -6.0, -24.0, 62.0, 10.0, 3.0, 0.000),
            (-6.0, -22.0, 145.0, -145.0, 30.0, -4.0, -0.030),
            (10.0, 18.0, -60.0, 148.0, -12.0, 5.0, 0.055),
            (12.0, 20.0, -48.0, 128.0, -6.0, 6.0, 0.070),
            (2.0, 2.0, -22.0, 60.0, 6.0, 2.0, 0.010),
        ]
        hy, hz, ar, wr, al, hd, dx = A[frame]
        R("hip", ry=hy, rz=hz)
        R("head", ry=hd, rz=-hz * 0.45)
        R("arm_r", ry=ar, rx=-6.0)
        R("weapon", ry=wr, rx=0.0)
        R("arm_l", ry=al, rx=8.0)
        R("leg_l", ry=14.0 if frame in (2, 3) else -8.0)
        R("leg_r", ry=-14.0 if frame in (2, 3) else 8.0)
        D("root", dx=dx)
        if frame in (1, 2, 3):
            D("root", dz=-0.010)

    elif anim == "death":
        # 0 hit, 1 buckle, 2 collapse, 3 ground, 4 gone (puff only)
        A = [
            # (root dz, hip ry, hip rz, head ry, arm_l ry, arm_r ry, leg_l, leg_r)
            (0.000, -16.0, -6.0, -20.0, -44.0, 40.0, 6.0, -6.0),
            (-0.050, -6.0, 2.0, 8.0, -20.0, 24.0, -22.0, 18.0),
            (-0.120, 4.0, 8.0, 18.0, 2.0, 12.0, -44.0, 32.0),
            (-0.180, 8.0, 10.0, 24.0, 10.0, 6.0, -58.0, 44.0),
            (-0.240, 10.0, 10.0, 26.0, 14.0, 2.0, -62.0, 48.0),
        ]
        rz_, hy, hz, hd, al, ar, ll, lr = A[frame]
        D("root", dz=rz_)
        R("hip", ry=hy, rz=hz)
        R("head", ry=hd, rz=hz * 0.5)
        R("arm_l", ry=al, rx=10.0)
        R("arm_r", ry=ar, rx=-10.0)
        R("weapon", ry=35.0 if frame > 1 else 45.0)
        R("leg_l", ry=ll)
        R("leg_r", ry=lr)
    return P


PUFF_FRAMES = [(0.00, 0.00), (0.20, 0.05), (0.45, 0.10), (1.00, 0.24), (1.00, 0.20)]


def _joint_mats(pose, direction, scale=1.0):
    out = {}
    for name in JOINT_ORDER:
        parent, off = REST[name]
        p = pose.get(name, {})
        d = p.get("d", (0.0, 0.0, 0.0))
        r = p.get("r", (0.0, 0.0, 0.0))
        loc = Vector((off[0] + d[0], off[1] + d[1], off[2] + d[2]))
        rot = Matrix.Rotation(math.radians(r[2]), 4, "Z") @ \
              Matrix.Rotation(math.radians(r[1]), 4, "Y") @ \
              Matrix.Rotation(math.radians(r[0]), 4, "X")
        m = Matrix.Translation(loc) @ rot
        if parent is None:
            m = Matrix.Translation(loc) @ Matrix.Rotation(math.radians(direction), 4, "Z") @ rot
            if scale != 1.0:
                m = m @ Matrix.Scale(scale, 4)
            out[name] = m
        else:
            out[name] = out[parent] @ m
    return out


def apply_pose(rig, anim, frame, direction=0.0):
    """Pose the rig for one frame; `direction` is world yaw in degrees (0 = +X)."""
    if rig["unit"] in POSERS:
        pose = POSERS[rig["unit"]](rig, anim, frame)
    else:
        pose = _pose(rig["tier"], anim, frame)
    mats = _joint_mats(pose, direction, rig.get("scale", 1.0))
    rig["_mats"] = mats
    for it in rig["parts"]:
        if it["joint"] is None:
            continue
        m = mats[it["joint"]]
        it["obj"].matrix_world = m
        if it["ol"]:
            it["ol"].matrix_world = m

    puff, pol = rig["puff"]
    scale, z = PUFF_FRAMES[frame] if anim == "death" else (0.0, 0.0)
    if scale > 0.0:
        sc = scale * rig.get("scale", 1.0)
        m = Matrix.Translation((0.0, 0.0, z * rig.get("scale", 1.0))) @ Matrix.Scale(sc, 4)
        puff.matrix_world = m
        pol.matrix_world = m
        puff.hide_render = False
        pol.hide_render = False
    else:
        puff.hide_render = True
        pol.hide_render = True

    fx = rig.get("fx")
    if fx:
        fobj, fol = fx
        fn = FX_FN.get(rig["unit"])
        fm = fn(rig, anim, frame) if fn else None
        if fm is not None:
            fobj.matrix_world = fm
            fol.matrix_world = fm
            fobj.hide_render = False
            fol.hide_render = False
        else:
            fobj.hide_render = True
            fol.hide_render = True

    gone = (anim == "death" and frame >= 3)
    for it in rig["parts"]:
        if it["joint"] is None:
            continue
        it["obj"].hide_render = gone
        if it["ol"]:
            it["ol"].hide_render = gone

    bpy.context.view_layer.update()


def set_visible(rig, on=True):
    for it in rig["parts"]:
        it["obj"].hide_render = not on
        if it["ol"]:
            it["ol"].hide_render = not on


BUILDERS = {"knight": build_knight}
ANIMS = {"idle": 2, "walk": 6, "attack": 5, "death": 5}
DIRS = [i * 45.0 for i in range(8)]


def build(unit_id, tier, coll):
    return BUILDERS[unit_id](coll, tier)


# units added by unit_extra.py register their own frame counts / posers here
ANIMS_BY_UNIT = {}
POSERS = {}
FX_FN = {}
ORTHO = {"knight": 1.95}
TARGET_Z = {"knight": 0.86}


def anims_for(unit_id):
    return ANIMS_BY_UNIT.get(unit_id, ANIMS)
