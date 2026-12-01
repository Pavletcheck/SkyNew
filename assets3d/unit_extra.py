"""
SkyNew troops — data-driven units on the knight's rig.

Every unit here reuses `unit_model` (joints, materials, outline, poses pipeline)
and only adds geometry + a spec row:

    SPEC[id] = dict(kind="human"|"flyer"|"balloon"|"hog", scale=1.0, ortho=1.95,
                    attack="swing"|"shoot"|"cast"|"throw"|"fist"|"breath"|"heal",
                    palette..., hat=..., weapon=..., off=..., tiers={2:{...}})

Tiers change materials and 1–2 accessory meshes (pauldrons → cuirass → gold trim →
cape/crest → crystal). Height never changes between tiers of one unit.

`build_*` return {"parts": [...], "puff": (obj, outline), "fx": (obj, outline)|None,
"unit": id, "tier": tier_index, "scale": s}
"""

import math
import bpy
from mathutils import Vector, Matrix

import template_scene as T
import unit_model as U

box, cyl, sph, cone = U.box, U.cyl, U.sph, U.cone
_reg, mat, PUFF_FRAMES = U._reg, U.mat, U.PUFF_FRAMES


# ---------------------------------------------------------------- palette
U.PAL.update({
    "woodDD": "#6d4220", "gun": "#565f72",
    "blue": "#5b8fe8", "blueD": "#3a64b4", "blueL": "#9dc0ff", "pine": "#2f7a3c",
    "fire": "#ff8a2b", "fireL": "#ffd25a", "fireW": "#fff6d8", "cream": "#f2e3c4",
    "gskin": "#8fd06a", "gskinD": "#6fae4e",
    "gcloth": "#3f9a4f", "gclothD": "#2f7a3c", "gclothL": "#57b566",
    "hairO": "#e0642f", "hairR": "#ff6a3a", "hairB": "#8a5a2b", "hairW": "#f2eee2",
    "grn": "#69bf59", "grnD": "#478f3a",
    "purp": "#6a4b9a", "purpD": "#45306b", "purpL": "#a887e0",
    "stoneS": "#b9b4a6", "stoneSD": "#8a8578", "stoneSL": "#d6d2c6",
    "ice": "#bfe8ff", "iceD": "#7fc4e8", "iceL": "#e8f8ff",
    "lava": "#ff8a2b", "lavaD": "#d4491c", "lavaL": "#ffd25a", "lavaRock": "#4a3d3d",
    "white": "#f4f7ff", "whiteD": "#cfd8e8",
    "bone": "#f2e3c4", "teal": "#7fbfc9", "tealD": "#5b9aa5",
    "skinG": "#e8b98a", "purpS": "#a67ae0", "lavaS": "#c9552e",
    "dragonG": "#5aa860", "dragonD": "#3f7a46", "belly": "#e2f2b8",
    "babyB": "#6fc9e8", "babyBD": "#3f8fb8", "babyL": "#b8f0ff",
    "scale": "#6f9f7a", "scaleD": "#4a7355",
})

ARMOR_T = [None, "leather", "steel", "steel", "brass"]
METAL_T = ["iron", "iron", "steel", "goldL", "crystal"]
TRIM_T = ["leatherD", "ironD", "gold", "gold", "goldL"]
CAPE_T = [None, None, None, "cape", "capeD"]
PLUME_T = [None, None, "cloth2", "red", "gold"]


def tier_cfg(uid, tier):
    sp = SPEC[uid]
    cfg = dict(sp)
    cfg["armor"] = ARMOR_T[tier]
    cfg["metal"] = METAL_T[tier]
    cfg["trim"] = TRIM_T[tier]
    cfg["cape"] = CAPE_T[tier]
    cfg["plume"] = PLUME_T[tier]
    cfg["t"] = tier
    cfg.update(sp.get("tiers", {}).get(tier, {}))
    return cfg


# ---------------------------------------------------------------- spec table
SPEC = {
    "archer": dict(kind="human", scale=1.0, ortho=1.95, attack="shoot",
                   skin="skin", cloth="grn", cloth2="grnD", pants="woodD", boot="leatherD",
                   hair="hairO", hat="hood", weapon="crossbow", off="quiver",
                   tabard="leather", dress=False),
    "goblin": dict(kind="human", scale=0.90, ortho=1.85, attack="swing",
                   skin="gskin", cloth="gcloth", cloth2="gclothD", pants="woodD",
                   boot="leatherD", hair="hairO", hat="leprechaun", weapon="pot",
                   off=None, tabard="leather", beard="hairO", bushy=True, ears=True,
                   dress=False),
    "giant": dict(kind="human", scale=1.42, ortho=2.75, attack="fist",
                  skin="skinG", cloth="woodD", cloth2="wood", pants="woodD", boot="leatherD",
                  hair="hairB", hat="none", weapon="none", off=None, tabard="leather",
                  beard="hairB", bushy=True, dress=False, wide=0.52),
    "wall_breaker": dict(kind="human", scale=0.86, ortho=1.80, attack="throw",
                         skin="skin", cloth="woodD", cloth2="woodDD", pants="leatherD",
                         boot="leatherD", hair="hairB", hat="hardhat", weapon="bomb",
                         off=None, tabard="leather", dress=False),
    "wizard": dict(kind="human", scale=1.0, ortho=1.95, attack="cast",
                   skin="skin", cloth="blue", cloth2="blueD", pants="blueD", boot="leatherD",
                   hair="hairW", hat="wizard", weapon="staff", off=None, tabard="blueD",
                   beard="hairW", dress=True),
    "healer": dict(kind="human", scale=1.0, ortho=1.95, attack="heal",
                   skin="skin", cloth="white", cloth2="whiteD", pants="whiteD",
                   boot="whiteD", hair="goldL", hat="none", weapon="staff", off="halo",
                   tabard="goldL", dress=True, feather=True),
    "lancer": dict(kind="human", scale=1.12, ortho=2.15, attack="swing",
                   skin="steelL", cloth="ironD", cloth2="gun", pants="ironD", boot="ironD",
                   hat="horns", weapon="bigsword", off=None, tabard="redD", visor=True,
                   dress=False),
    "miner": dict(kind="human", scale=0.94, ortho=1.88, attack="swing",
                  skin="skinG", cloth="blueD", cloth2="gun", pants="woodD", boot="leatherD",
                  hair="hairB", hat="miner", weapon="pick", off=None, tabard="woodD",
                  dress=False),
    "valkyrie": dict(kind="human", scale=1.02, ortho=1.98, attack="swing",
                     skin="skin", cloth="wood", cloth2="woodD", pants="woodD", boot="leatherD",
                     hair="hairR", hat="horns", weapon="axe", off=None, tabard="woodD",
                     dress=True),
    "golem": dict(kind="human", scale=1.30, ortho=2.55, attack="fist",
                  skin="stoneS", cloth="stoneSD", cloth2="stoneS", pants="stoneSD",
                  boot="stoneSD", hat="none", weapon="none", off=None, tabard="stoneSL",
                  dress=False, wide=0.52, stone=True),
    "witch": dict(kind="human", scale=1.0, ortho=1.95, attack="cast",
                  skin="white", cloth="purp", cloth2="purpD", pants="purpD", boot="purpD",
                  hair="hairB", hat="witch", weapon="staff", off=None, tabard="purpD",
                  dress=True),
    "bowler": dict(kind="human", scale=1.30, ortho=2.55, attack="throw",
                   skin="teal", cloth="purp", cloth2="purpD", pants="purpD", boot="leatherD",
                   hat="none", weapon="boulder", off=None, tabard="purpD", dress=False,
                   wide=0.50, hair="hairB"),
    "ice_golem": dict(kind="human", scale=1.30, ortho=2.55, attack="fist",
                      skin="ice", cloth="iceD", cloth2="ice", pants="iceD", boot="iceD",
                      hat="crystal", weapon="none", off=None, tabard="iceL",
                      dress=False, wide=0.52, stone=True),
    "king": dict(kind="human", scale=1.16, ortho=2.05, attack="swing",
                 skin="skin", cloth="gold", cloth2="goldD", pants="goldD", boot="leatherD",
                 hair="hairB", hat="crown", weapon="hammer", off=None, tabard="red",
                 beard="hairB", bushy=True, dress=False, cape=True),
    "queen": dict(kind="human", scale=1.12, ortho=2.0, attack="shoot",
                  skin="skin", cloth="purpL", cloth2="purp", pants="purp", boot="purpD",
                  hair="hairR", hat="queencrown", weapon="bow", off=None, tabard="gold",
                  dress=True, cape=True),

    # ------------------------------------------------------------ flyers
    "dragon": dict(kind="flyer", scale=1.05, ortho=2.75, attack="breath",
                   skin="dragonG", cloth="dragonD", cloth2="scale", belly="belly",
                   horn="bone", wing="fire", fire="fire", fireL="fireL", tail=True),
    "baby_dragon": dict(kind="flyer", scale=0.74, ortho=2.0, attack="breath",
                        skin="babyB", cloth="babyBD", cloth2="babyL", belly="babyL",
                        horn="bone", wing="purpL", fire="fire", fireL="fireL", tail=True),
    "minion": dict(kind="flyer", scale=0.80, ortho=1.95, attack="swing",
                   skin="purpS", cloth="purpD", cloth2="purp", belly="purpL",
                   horn="bone", wing="purpD", tail=False),
    "lava_hound": dict(kind="flyer", scale=0.95, ortho=2.2, attack="breath",
                       skin="lavaS", cloth="lavaRock", cloth2="lava", belly="lavaL",
                       horn="lavaL", wing="lavaRock", fire="fire", fireL="fireL", tail=True),

    # ------------------------------------------------------------ specials
    "balloon": dict(kind="balloon", scale=1.0, ortho=3.55, attack="throw",
                    cloth="red", cloth2="wood", metal="iron", trim="gold"),
    "hog": dict(kind="hog", scale=1.22, ortho=2.25, attack="swing",
                skin="hairB", cloth="wood", cloth2="woodD", metal="steel", trim="gold"),
}


# ---------------------------------------------------------------- shared bits
def face(p, cfg, r=0.235, z=0.235):
    sph(p, 0.036, (r - 0.013, 0, z - 0.060), cfg["skinD"], seg=10, ring=8)
    if not cfg.get("visor"):
        eye_col = "crystal" if cfg.get("stone") else "eye"
        for sy in (1, -1):
            sph(p, 0.046, (r - 0.019, sy * 0.085, z - 0.003), eye_col,
                scale=(0.48, 1.0, 1.10), seg=10, ring=8)
            sph(p, 0.015, (r - 0.002, sy * 0.076, z + 0.014), "white", seg=8, ring=6)


def beard(p, cfg):
    key = cfg.get("beard")
    if not key:
        return
    if cfg.get("bushy"):
        for x, z, r in ((0.115, -0.020, 0.125), (0.165, -0.090, 0.095),
                        (0.075, -0.105, 0.105), (0.135, 0.030, 0.095)):
            sph(p, r, (x, 0, z), key, scale=(1, 1, 1.05), seg=10, ring=8)
    else:
        cone(p, 0.115, 0.030, 0.200, (0.105, 0, -0.035), key,
             rot=(0, math.radians(-28), 0), verts=8)


def ears(p, cfg):
    if not cfg.get("ears"):
        return
    for sy in (1, -1):
        cone(p, 0.075, 0.0, 0.20, (0.01, sy * 0.245, 0.245), cfg["skin"],
             rot=(math.radians(-sy * 72), 0, 0), verts=6)


def put_hat(p, cfg, t):
    kind = cfg.get("hat")
    helm = cfg.get("helm", "iron")
    if kind in ("helm", "cap", "horns", "hardhat", "miner"):
        r = 0.252 if kind != "hardhat" else 0.272
        z = 0.420
        sph(p, r, (0, 0, z), "gold" if kind in ("miner", "hardhat") else helm,
            scale=(1, 1, 0.86), seg=18, ring=10)
        cyl(p, r - 0.012, 0.038, (0, 0, z - 0.104), cfg["metal"], verts=18)
        if kind == "helm":
            box(p, (0.050, 0.054, 0.150), (0.240, 0, 0.258), cfg["metal"], bevel=0.014)
        elif kind == "cap":
            box(p, (0.046, 0.050, 0.086), (0.246, 0, 0.280), cfg["metal"], bevel=0.012)
        elif kind == "horns":
            for sy in (1, -1):
                cone(p, 0.060, 0.0, 0.235, (-0.010, sy * 0.215, 0.485), "bone",
                     rot=(math.radians(-sy * 24), math.radians(-20), 0), verts=6)
            if cfg.get("visor"):
                box(p, (0.100, 0.280, 0.115), (0.196, 0, 0.262), helm, bevel=0.035, seg=2)
                box(p, (0.045, 0.220, 0.040), (0.248, 0, 0.262), "eye", bevel=0.008)
                for sy in (1, -1):
                    sph(p, 0.026, (0.252, sy * 0.062, 0.262), "crystal", seg=8, ring=6)
            box(p, (0.180, 0.055, 0.220), (-0.020, 0, 0.610), "red", bevel=0.020,
                rot=(0, math.radians(-16), 0))
        elif kind == "hardhat":
            cyl(p, 0.290, 0.035, (0, 0, 0.330), "gold", verts=16)
            for sy in (1, -1):
                box(p, (0.055, 0.085, 0.055), (0.250, sy * 0.075, 0.268), "steelL",
                    bevel=0.014)
        elif kind == "miner":
            sph(p, 0.052, (0.255, 0, 0.395), "crystal", seg=10, ring=8)
            box(p, (0.045, 0.075, 0.045), (0.238, 0, 0.418), cfg["metal"], bevel=0.010)
    elif kind == "hood":
        sph(p, 0.250, (0, 0, 0.415), cfg["cloth2"], scale=(1, 1.02, 0.90),
            seg=18, ring=10)
        cyl(p, 0.244, 0.034, (0, 0, 0.318), cfg["cloth"], verts=18)
        cone(p, 0.120, 0.008, 0.190, (-0.170, 0, 0.360), cfg["cloth"],
             rot=(0, math.radians(-122), 0), verts=8)
    elif kind in ("wizard", "witch"):
        cyl(p, 0.330, 0.035, (0, 0, 0.420), cfg["cloth2"], verts=18)
        if kind == "wizard":
            cone(p, 0.200, 0.014, 0.430, (-0.020, 0, 0.640), cfg["cloth"],
                 rot=(0, math.radians(-8), 0), verts=14)
            for x, z in ((0.02, 0.60), (-0.03, 0.70), (0.01, 0.78)):
                sph(p, 0.022, (x, 0, z), "goldL", seg=8, ring=6)
        else:
            cone(p, 0.190, 0.060, 0.300, (-0.030, 0, 0.590), cfg["cloth"],
                 rot=(0, math.radians(-12), 0), verts=12)
            cone(p, 0.060, 0.010, 0.210, (-0.150, 0, 0.740), cfg["cloth"],
                 rot=(0, math.radians(-52), 0), verts=8)
            cyl(p, 0.196, 0.045, (0, 0, 0.462), cfg["trim"], verts=14)
    elif kind == "crown":
        cyl(p, 0.236, 0.075, (0, 0, 0.442), "gold", verts=16)
        for a in range(6):
            ang = -1.5 + a * 0.6
            cone(p, 0.045, 0.005, 0.145, (math.cos(ang) * 0.215, math.sin(ang) * 0.215,
                                          0.525), "goldL", verts=4)
        sph(p, 0.040, (0.215, 0, 0.455), "red", seg=10, ring=8)
    elif kind == "queencrown":
        cyl(p, 0.190, 0.060, (0, 0, 0.448), "gold", verts=16)
        for a in range(5):
            ang = -1.4 + a * 0.7
            cone(p, 0.035, 0.004, 0.115, (math.cos(ang) * 0.170, math.sin(ang) * 0.170,
                                          0.505), "goldL", verts=4)
        sph(p, 0.030, (0.180, 0, 0.458), "crystal", seg=10, ring=8)
    elif kind == "leprechaun":
        cyl(p, 0.205, 0.032, (0, 0, 0.398), "gclothD", verts=16)
        cyl(p, 0.148, 0.245, (0, 0, 0.535), "gcloth", verts=16)
        cyl(p, 0.152, 0.058, (0, 0, 0.450), "obsidianD", verts=16)
        box(p, (0.030, 0.090, 0.070), (0.140, 0, 0.448), "gold", bevel=0.010)
        box(p, (0.026, 0.045, 0.036), (0.152, 0, 0.448), "obsidianD", bevel=0.006)
    elif kind == "crystal":
        for sy in (1, -1):
            cone(p, 0.070, 0.0, 0.200, (0, sy * 0.150, 0.500), "crystal",
                 rot=(math.radians(-sy * 12), 0, 0), verts=6)
        cone(p, 0.060, 0.0, 0.170, (0.02, 0, 0.560), "crystalL", verts=6)
    if kind == "none" and not cfg.get("stone"):
        sph(p, 0.243, (0, 0, 0.290), cfg.get("hair", "hairB"), scale=(1, 1, 0.62),
            seg=16, ring=10)
        for sy in (1, -1):
            sph(p, 0.075, (0.02, sy * 0.222, 0.282), cfg.get("hair", "hairB"),
                scale=(1, 1.0, 1.15), seg=10, ring=8)


def cylinder_rim(p, r, h, loc, key, rot=(0, 0, 0)):
    cyl(p, r, h, loc, key, rot=rot, verts=16)


def put_weapon(p, cfg, t):
    kind = cfg.get("weapon")
    grip, metal, trim = cfg.get("grip", "leatherD"), cfg["metal"], cfg["trim"]
    blade = cfg.get("blade") or ("woodL" if t == 0 else metal)
    if kind == "none":
        return
    if kind in ("sword", "bigsword"):
        big = kind == "bigsword"
        cyl(p, 0.038, 0.165, (0, 0, 0.025), grip, verts=8)
        sph(p, 0.052, (0, 0, -0.060), cfg.get("pommel", "gold" if t >= 2 else "ironD"),
            seg=12, ring=8)
        box(p, (0.058, 0.240 if big else 0.215, 0.058), (0, 0, 0.112), trim, bevel=0.016)
        box(p, (0.050, 0.130 if big else 0.090, 0.400 if big else 0.300),
            (0, 0, 0.310 if not big else 0.360), blade, bevel=0.012)
        cone(p, 0.054 if not big else 0.068, 0.0, 0.105, (0, 0, 0.515 if not big else 0.600),
             blade, verts=4, rot=(0, 0, math.radians(45)))
        if t >= 3:
            box(p, (0.030, 0.040, 0.240), (0.030, 0, 0.310), "gold", bevel=0.008)
    elif kind in ("axe", "pick"):
        cyl(p, 0.032, 0.720, (0, 0, 0.150), cfg.get("wood", "wood"), verts=8)
        cyl(p, 0.036, 0.070, (0, 0, 0.470), trim, verts=8)
        if kind == "axe":
            box(p, (0.050, 0.200, 0.160), (0.060, 0, 0.470), metal, bevel=0.020)
            box(p, (0.030, 0.260, 0.190), (0.105, 0, 0.470), metal, bevel=0.026)
            if t >= 3:
                box(p, (0.035, 0.070, 0.060), (0.120, 0, 0.470), "gold", bevel=0.008)
        else:
            box(p, (0.055, 0.100, 0.070), (0, 0, 0.470), metal, bevel=0.014)
            for sy in (1, -1):
                cone(p, 0.030, 0.0, 0.230, (0, sy * 0.135, 0.470), metal,
                     rot=(math.radians(-sy * 90), 0, 0), verts=5)
    elif kind == "hammer":
        cyl(p, 0.040, 0.640, (0, 0, 0.140), cfg.get("wood", "woodD"), verts=8)
        box(p, (0.190, 0.300, 0.190), (0, 0, 0.450), metal, bevel=0.035, seg=2)
        box(p, (0.200, 0.090, 0.200), (0, 0.150, 0.450), trim, bevel=0.020)
        box(p, (0.200, 0.090, 0.200), (0, -0.150, 0.450), trim, bevel=0.020)
        if t >= 3:
            sph(p, 0.050, (0.105, 0, 0.450), "goldL", seg=10, ring=8)
    elif kind == "staff":
        cyl(p, 0.030, 0.780, (0, 0, 0.150), cfg.get("wood", "woodD"), verts=8)
        cyl(p, 0.036, 0.060, (0, 0, 0.330), trim, verts=8)
        if t >= 1:
            sph(p, 0.082 if t >= 3 else 0.070, (0, 0, 0.560),
                "crystal" if t >= 4 else ("crystalD" if t >= 2 else "ironL"),
                seg=14, ring=10)
        if t >= 2:
            for sy in (1, -1):
                cone(p, 0.026, 0.0, 0.110, (0.02, sy * 0.075, 0.540), "gold",
                     rot=(math.radians(-sy * 32), 0, 0), verts=4)
    elif kind == "bow":
        for sy in (1, -1):
            box(p, (0.040, 0.048, 0.320), (0.020, 0.012 * sy, 0.150 + sy * 0.120),
                cfg.get("wood", "woodD"), rot=(sy * math.radians(20), 0, 0), bevel=0.014)
        box(p, (0.040, 0.030, 0.060), (0.030, 0, 0.150), trim, bevel=0.010)
        box(p, (0.010, 0.008, 0.560), (-0.052, 0, 0.150), "bone", bevel=0.002)
        box(p, (0.420, 0.014, 0.014), (0.130, 0, 0.150), "woodL", bevel=0.004)
    elif kind == "crossbow":
        box(p, (0.500, 0.068, 0.068), (0.120, 0, 0.0), cfg.get("wood", "woodD"), bevel=0.014)
        for sy in (1, -1):
            box(p, (0.250, 0.036, 0.036), (0.280, sy * 0.115, 0.0), metal,
                rot=(sy * math.radians(14), 0, 0), bevel=0.008)
        box(p, (0.014, 0.280, 0.014), (0.390, 0, 0.0), "bone", bevel=0.002)
        box(p, (0.430, 0.016, 0.016), (0.170, 0, 0.014), "woodL", bevel=0.004)
        cone(p, 0.024, 0.0, 0.110, (0.430, 0, 0.014), metal,
             rot=(0, math.radians(90), 0), verts=4)
        if t >= 2:
            box(p, (0.080, 0.085, 0.062), (0.040, 0, -0.052), trim, bevel=0.012)
    elif kind == "pot":
        cyl(p, 0.155, 0.215, (0, 0, 0.0), "goldD", verts=14)
        cyl(p, 0.168, 0.045, (0, 0, 0.100), "gold", verts=14)
        for i in range(5):
            a = i * 1.3
            sph(p, 0.045 if i % 2 else 0.052,
                (math.cos(a) * 0.075, math.sin(a) * 0.075, 0.130), "goldL", seg=10, ring=8)
        T.torus(p, 0.115, 0.018, (0, 0, 0.115), rot=(math.pi / 2, 0, 0), maj=14, mino=5,
                mat=mat("goldD"))
        if t >= 2:
            cyl(p, 0.060, 0.050, (0.085, 0, 0.060), "gold", verts=8)
    elif kind == "bomb":
        sph(p, 0.140, (0, 0, 0.0), "obsidian", scale=(1, 1, 1.05), seg=16, ring=10)
        cyl(p, 0.050, 0.060, (0, 0, 0.130), "ironD", verts=8)
        cyl(p, 0.016, 0.130, (0.020, 0, 0.205), "woodD", verts=6,
            rot=(0, math.radians(18), 0))
        sph(p, 0.038, (0.045, 0, 0.272), "fireL", seg=8, ring=6)
        if t >= 2:
            T.torus(p, 0.130, 0.018, (0, 0, 0.0), rot=(math.pi / 2, 0, 0), maj=16, mino=5,
                    mat=mat(trim))
    elif kind == "boulder":
        sph(p, 0.185, (0, 0, 0.0), "stoneSD", scale=(1.05, 0.95, 1.0), seg=14, ring=10)
        sph(p, 0.090, (0.070, 0.060, 0.090), "stoneS", seg=10, ring=8)
        sph(p, 0.075, (-0.080, -0.050, -0.060), "stoneS", seg=10, ring=8)
        if t >= 3:
            sph(p, 0.040, (0.090, 0.020, 0.120), "goldL", seg=8, ring=6)
    elif kind == "bag":
        sph(p, 0.170, (0, 0, 0.0), cfg.get("cloth2", "wood"), scale=(1, 1, 1.08),
            seg=14, ring=10)
        cyl(p, 0.060, 0.075, (0, 0, 0.160), "woodD", verts=8)
        sph(p, 0.045, (0, 0, 0.210), "goldL", seg=8, ring=6)


def put_off(p, cfg, t):
    off = cfg.get("off")
    if off == "quiver":
        cyl(p, 0.058, 0.290, (-0.115, -0.075, 0.090), "woodD", verts=8,
            rot=(math.radians(18), math.radians(-10), 0))
        for i in range(3):
            box(p, (0.018, 0.018, 0.110), (-0.115 + 0.018 * i, -0.090 + 0.022 * i, 0.250),
                "woodL", bevel=0.004)
            cone(p, 0.022, 0.0, 0.055, (-0.115 + 0.018 * i, -0.090 + 0.022 * i, 0.325),
                 "steelL", verts=4)
    elif off == "book":
        box(p, (0.060, 0.170, 0.200), (-0.150, 0.120, 0.060), "redD", bevel=0.012)
        box(p, (0.065, 0.030, 0.180), (-0.152, 0.120, 0.060), "goldL", bevel=0.006)


# ---------------------------------------------------------------- humanoid
def build_humanoid(uid, tier, coll):
    sp = SPEC[uid]
    cfg = tier_cfg(uid, tier)
    cfg.setdefault("skinD", "skinD")
    cfg["helm"] = ["iron", "leather", "steel", "brass", "gold"][tier]
    cfg["grip"] = "leatherD"
    cfg["wood"] = "woodD"
    t = tier
    reg = []
    rig = {"parts": reg, "puff": None, "fx": None, "unit": uid, "tier": t,
           "scale": sp["scale"]}

    W = cfg.get("wide", 0.44)
    D = 0.36
    H = 0.40

    # --- legs ------------------------------------------------------
    if not cfg.get("dress"):
        for side, jn in (("l", "leg_l"), ("r", "leg_r")):
            p = []
            box(p, (W * 0.34, 0.150, 0.215), (0, 0, -0.090), cfg["pants"], bevel=0.026, seg=2)
            box(p, (W * 0.40, 0.162, 0.105), (0.032, 0, -0.243),
                "steelD" if t >= 2 and not cfg.get("stone") else cfg["boot"], bevel=0.022, seg=2)
            if t >= 2:
                sph(p, 0.082, (0.030, 0, -0.165), cfg["metal"], scale=(0.9, 1, 0.8),
                    seg=12, ring=8)
            _reg(coll, reg, p, "UN_%s_leg_%s" % (uid, side), jn, 0.015)
    else:
        p = []
        cone(p, 0.360, 0.255, 0.360, (0, 0, -0.150), cfg["cloth"], verts=16)
        cyl(p, 0.362, 0.055, (0, 0, -0.325), cfg["trim"], verts=16)
        box(p, (0.055, 0.230, 0.300), (0.150, 0, -0.150), cfg["tabard"], bevel=0.012,
            rot=(0, math.radians(6), 0))
        _reg(coll, reg, p, "UN_%s_skirt" % uid, "hip", 0.018)

    # --- torso -----------------------------------------------------
    p = []
    box(p, (W, D, H), (0, 0, H / 2), cfg["cloth"], bevel=0.038, seg=2)
    box(p, (W + 0.030, D + 0.030, 0.080), (0, 0, 0.030), cfg["trim"], bevel=0.018)
    box(p, (0.050, 0.235, 0.205), (W / 2 - 0.006, 0, 0.145), cfg["tabard"], bevel=0.012)
    if cfg["armor"]:
        if cfg.get("robe"):
            box(p, (0.070, 0.120, 0.360), (W / 2 - 0.010, 0, 0.220), cfg["trim"], bevel=0.010)
            box(p, (W + 0.045, D + 0.040, 0.130), (0, 0, 0.380), cfg["armor"],
                bevel=0.030, seg=2)
        else:
            box(p, (W + 0.045, D + 0.035, 0.240), (0.006, 0, 0.330), cfg["armor"],
                bevel=0.026, seg=2)
            box(p, (0.062, 0.150, 0.190), (W / 2 + 0.010, 0, 0.330), cfg["metal"], bevel=0.020)
            box(p, (0.060, 0.300, 0.045), (W / 2 + 0.014, 0, 0.418), cfg["trim"], bevel=0.012)
    if cfg.get("stone"):
        for sy in (1, -1):
            sph(p, 0.110, (0.075, sy * 0.135, 0.300), cfg["skin"], seg=10, ring=8)
        sph(p, 0.075, (W / 2 - 0.020, 0, 0.300), cfg.get("gem", "crystal"), seg=10, ring=8)
    if t >= 4:
        sph(p, 0.060, (W / 2 - 0.004, 0, 0.345), "crystal", seg=12, ring=8)
        box(p, (0.050, 0.300, 0.040), (W / 2 + 0.006, 0, 0.430), "goldL", bevel=0.010)
    if t >= 1 and not cfg.get("stone"):
        for sy in (1, -1):
            sph(p, 0.138 if W < 0.48 else 0.155, (0.010, sy * (W / 2 - 0.015), 0.398),
                cfg["armor"] or cfg["metal"], scale=(1.05, 1.0, 0.80), seg=14, ring=8)
    if cfg.get("cape") and t >= 3:
        box(p, (0.055, 0.380, 0.540), (-W / 2 - 0.025, 0, 0.180), cfg["cape"],
            bevel=0.030, rot=(0, math.radians(-7), 0), seg=2)
        if t >= 4:
            box(p, (0.030, 0.400, 0.058), (-W / 2 - 0.036, 0, -0.082), "gold", bevel=0.010)
    if cfg.get("feather"):
        for sy in (1, -1):
            for i in range(3):
                box(p, (0.040, 0.250 - i * 0.050, 0.050),
                    (-0.155, sy * (0.250 + i * 0.058), 0.300 + i * 0.080), "white",
                    rot=(math.radians(sy * -6), math.radians(-16), 0), bevel=0.012)
    put_off(p, cfg, t)
    _reg(coll, reg, p, "UN_%s_body" % uid, "hip", 0.020)

    # --- head ------------------------------------------------------
    p = []
    cyl(p, 0.098, 0.110, (0, 0, 0.020), cfg["skin"], verts=10)
    sph(p, 0.235, (0, 0, 0.235), cfg["skin"], scale=(1, 1, 0.98), seg=18, ring=10)
    face(p, cfg)
    ears(p, cfg)
    put_hat(p, cfg, t)
    beard(p, cfg)
    _reg(coll, reg, p, "UN_%s_head" % uid, "head", 0.016)

    # --- arms ------------------------------------------------------
    for side, jn in (("l", "arm_l"), ("r", "arm_r")):
        p = []
        box(p, (0.110, 0.120, 0.265), (0, 0, -0.130), cfg["cloth2"], bevel=0.022, seg=2)
        sph(p, 0.064, (0.010, 0, -0.275), cfg.get("hand", "skin"), seg=12, ring=8)
        if t >= 2:
            box(p, (0.090, 0.100, 0.062), (0.005, 0, -0.205), cfg["metal"], bevel=0.014)
        _reg(coll, reg, p, "UN_%s_arm_%s" % (uid, side), jn, 0.015)

    # --- weapon ----------------------------------------------------
    p = []
    put_weapon(p, cfg, t)
    if p:
        _reg(coll, reg, p, "UN_%s_weapon" % uid, "weapon", 0.013)

    if cfg.get("halo"):
        p = []
        T.torus(p, 0.150, 0.022, (0, 0, 0.690), rot=(math.radians(12), 0, 0),
                maj=18, mino=5, mat=mat("goldL"))
        _reg(coll, reg, p, "UN_%s_halo" % uid, "head", 0.010)

    rig["puff"] = U._build_puff(coll, reg)
    return rig


# ---------------------------------------------------------------- flyers
def build_flyer(uid, tier, coll):
    sp = SPEC[uid]
    cfg = tier_cfg(uid, tier)
    t = tier
    reg = []
    rig = {"parts": reg, "puff": None, "fx": None, "unit": uid, "tier": t,
           "scale": sp["scale"]}
    skin, cloth, belly = cfg["skin"], cfg["cloth"], cfg.get("belly", "belly")
    HOVER = 0.42

    # --- body ------------------------------------------------------
    p = []
    sph(p, 0.300, (0, 0, 0.300), skin, scale=(1.30, 0.95, 0.92), seg=18, ring=10)
    sph(p, 0.240, (0.040, 0, 0.215), belly, scale=(1.20, 0.90, 0.80), seg=16, ring=10)
    for sy in (1, -1):
        sph(p, 0.105, (-0.030, sy * 0.185, 0.135), skin, scale=(1.1, 0.9, 0.9),
            seg=10, ring=8)
    # spine ridge / armor by tier
    for i in range(4):
        z = 0.470 - i * 0.055
        cone(p, 0.045 + t * 0.004, 0.0, 0.100 + t * 0.010,
             (-0.050 - i * 0.095, 0, z + 0.075), cfg.get("horn", "bone"), verts=4)
    if t >= 2:
        for sy in (1, -1):
            box(p, (0.220, 0.060, 0.070), (0.010, sy * 0.235, 0.400), cfg["metal"],
                bevel=0.014)
    if t >= 3:
        box(p, (0.260, 0.040, 0.050), (0.030, 0, 0.360), "gold", bevel=0.010)
    # tail
    if sp.get("tail"):
        for i in range(3):
            cone(p, 0.085 - i * 0.022, 0.055 - i * 0.018, 0.240,
                 (-0.400 - i * 0.170, 0, 0.250 - i * 0.030), skin,
                 rot=(0, math.radians(90 + i * 6), 0), verts=6)
        cone(p, 0.120, 0.0, 0.220, (-0.880, 0, 0.180), cfg.get("horn", "bone"),
             rot=(0, math.radians(96), 0), verts=4)
    # tucked legs
    for sy in (1, -1):
        box(p, (0.150, 0.110, 0.100), (-0.060, sy * 0.175, 0.120), skin,
            rot=(0, math.radians(-20), 0), bevel=0.020)
        box(p, (0.160, 0.120, 0.050), (0.030, sy * 0.190, 0.055), cfg.get("horn", "bone"),
            bevel=0.012)
    _reg(coll, reg, p, "UN_%s_body" % uid, "hip", 0.018)

    # --- head (neck + snout) --------------------------------------
    p = []
    sph(p, 0.150, (0.130, 0, -0.120), skin, scale=(1.25, 1.0, 0.95), seg=14, ring=8)
    sph(p, 0.170, (0.320, 0, -0.090), skin, scale=(1.05, 1.0, 0.95), seg=16, ring=10)
    box(p, (0.230, 0.170, 0.130), (0.470, 0, -0.115), skin, bevel=0.035, seg=2)
    box(p, (0.090, 0.120, 0.070), (0.560, 0, -0.150), belly, bevel=0.016)
    sph(p, 0.055, (0.585, 0, -0.098), skin, seg=10, ring=8)
    for sy in (1, -1):
        sph(p, 0.042, (0.430, sy * 0.118, -0.030), "eye", scale=(0.7, 1.0, 1.0),
            seg=10, ring=8)
        sph(p, 0.014, (0.452, sy * 0.108, -0.014), "white", seg=8, ring=6)
        cone(p, 0.055, 0.0, 0.220, (0.300, sy * 0.135, 0.060), cfg.get("horn", "bone"),
             rot=(math.radians(-sy * 22), math.radians(-30), 0), verts=5)
    if t >= 2:
        box(p, (0.090, 0.200, 0.060), (0.400, 0, 0.020), cfg["metal"], bevel=0.012)
    if t >= 3:
        sph(p, 0.040, (0.300, 0, 0.045), "goldL", seg=10, ring=8)
    _reg(coll, reg, p, "UN_%s_head" % uid, "head", 0.015)

    # --- wings -----------------------------------------------------
    for side, jn, sy in (("l", "arm_l", 1), ("r", "arm_r", -1)):
        p = []
        box(p, (0.120, 0.140, 0.110), (0, 0, 0), cfg["cloth"], bevel=0.022)
        for i, (yc, ys, zc) in enumerate(((0.235, 0.230, 0.090),
                                          (0.420, 0.200, 0.180),
                                          (0.580, 0.175, 0.265))):
            box(p, (0.400 - i * 0.070, ys, 0.042), (0.020 - i * 0.045, sy * yc, zc),
                cfg.get("wing", cfg["cloth"]), rot=(sy * math.radians(10), 0, 0),
                bevel=0.010)
            box(p, (0.330 - i * 0.070, 0.030, 0.070), (0.020 - i * 0.045,
                                                       sy * (yc + ys * 0.50), zc),
                cfg.get("horn", "bone"), bevel=0.008)
        if t >= 2:
            box(p, (0.360, 0.055, 0.050), (-0.010, sy * 0.300, 0.215), cfg["metal"],
                bevel=0.010)
        if t >= 4:
            box(p, (0.280, 0.035, 0.035), (0.030, sy * 0.520, 0.290), "crystal",
                bevel=0.006)
        _reg(coll, reg, p, "UN_%s_wing_%s" % (uid, side), jn, 0.014)

    rig["puff"] = U._build_puff(coll, reg)

    # --- breath flame (fx) ----------------------------------------
    if cfg.get("fire"):
        p = []
        cone(p, 0.075, 0.135, 0.520, (0.700, 0, -0.120), "fire",
             rot=(0, math.radians(90), 0), verts=10)
        cone(p, 0.050, 0.090, 0.640, (0.760, 0, -0.120), "fireL",
             rot=(0, math.radians(90), 0), verts=8)
        for sy in (1, -1):
            sph(p, 0.070, (0.520, sy * 0.060, -0.060), "fireL", seg=10, ring=8)
        obj = T.join(p, "UN_%s_flame" % uid)
        ol = T.outline_of(coll, obj, 0.012)
        obj.hide_render = True
        ol.hide_render = True
        rig["fx"] = (obj, ol)
    return rig


def fx_dragon(rig, anim, frame):
    if anim != "attack" or frame < 2:
        return None
    mats = rig.get("_mats") or {}
    h = mats.get("head")
    if not h:
        return None
    s = [0.0, 0.0, 0.62, 0.92, 1.0][frame]
    return h @ Matrix.Scale(s, 4)


# ---------------------------------------------------------------- balloon
def build_balloon(uid, tier, coll):
    t = tier
    cfg = tier_cfg(uid, t)
    reg = []
    rig = {"parts": reg, "puff": None, "fx": None, "unit": uid, "tier": t,
           "scale": 1.0}
    env = ["red", "red", "cloth", "cloth", "purp"][t]
    env2 = ["wood", "cream" if "cream" in U.PAL else "bone", "bone", "goldL", "crystal"][t]

    # basket
    p = []
    box(p, (0.400, 0.360, 0.300), (0, 0, 0.480), "woodD", bevel=0.030, seg=2)
    box(p, (0.420, 0.380, 0.070), (0, 0, 0.640), cfg["trim"], bevel=0.014)
    for sy in (1, -1):
        box(p, (0.420, 0.040, 0.050), (0, sy * 0.180, 0.360), cfg["trim"], bevel=0.010)
    cyl(p, 0.070, 0.120, (0, 0, 0.700), cfg["metal"], verts=10)
    sph(p, 0.065, (0, 0, 0.770), "fireL", seg=10, ring=8)
    _reg(coll, reg, p, "UN_%s_basket" % uid, "hip", 0.018)

    # envelope
    p = []
    sph(p, 0.560, (0, 0, 1.450), env, scale=(1.0, 1.0, 1.22), seg=20, ring=14)
    sph(p, 0.300, (0, 0, 1.890), env2, scale=(1.35, 1.35, 0.95), seg=18, ring=10)
    T.torus(p, 0.535, 0.062, (0, 0, 1.450), rot=(0, 0, 0), maj=26, mino=6,
            mat=mat(env2))
    T.torus(p, 0.470, 0.045, (0, 0, 1.820), rot=(0, 0, 0), maj=24, mino=5,
            mat=mat(env2))
    sph(p, 0.180, (0, 0, 0.800), env2, scale=(1.0, 1.0, 0.55), seg=14, ring=8)
    if t >= 2:
        T.torus(p, 0.400, 0.045, (0, 0, 1.450), rot=(0, 0, 0), maj=24, mino=6,
                mat=mat(cfg["metal"]))
    if t >= 3:
        for sy in (1, -1):
            box(p, (0.050, 0.070, 0.560), (0.0, sy * 0.540, 1.450), "gold", bevel=0.012)
    if t >= 4:
        sph(p, 0.090, (0.360, 0, 1.790), "crystal", seg=12, ring=8)
    # ropes
    for sy in (1, -1):
        for sx in (1, -1):
            box(p, (0.028, 0.028, 0.520), (sx * 0.170, sy * 0.150, 0.820), "bone",
                rot=(math.radians(-sy * 10), math.radians(sx * 8), 0), bevel=0.006)
    _reg(coll, reg, p, "UN_%s_env" % uid, "head", 0.018)

    rig["puff"] = U._build_puff(coll, reg)
    return rig


# ---------------------------------------------------------------- hog rider
def build_hog(uid, tier, coll):
    t = tier
    cfg = tier_cfg(uid, t)
    reg = []
    rig = {"parts": reg, "puff": None, "fx": None, "unit": uid, "tier": t,
           "scale": 1.0}

    # boar body + head + back legs
    p = []
    sph(p, 0.300, (0, 0, 0.120), cfg["skin"], scale=(1.35, 0.95, 0.82), seg=18, ring=10)
    sph(p, 0.230, (0.360, 0, 0.090), cfg["skin"], scale=(1.0, 0.90, 0.90), seg=14, ring=8)
    box(p, (0.200, 0.170, 0.140), (0.500, 0, 0.060), "hairO", bevel=0.030)
    sph(p, 0.070, (0.585, 0, 0.035), "skinD", scale=(1.0, 1.15, 0.85), seg=10, ring=8)
    for sy in (1, -1):
        sph(p, 0.038, (0.420, sy * 0.110, 0.180), "eye", seg=8, ring=6)
        cone(p, 0.070, 0.010, 0.130, (0.360, sy * 0.170, 0.230), cfg["skin"],
             rot=(math.radians(-sy * 38), math.radians(-20), 0), verts=6)
        cone(p, 0.028, 0.0, 0.110, (0.470, sy * 0.085, 0.010), "bone",
             rot=(math.radians(sy * 20), math.radians(60), 0), verts=4)
        sph(p, 0.095, (0.170, sy * 0.230, 0.130), cfg["skin"], seg=10, ring=8)
    # back legs
    for sy in (1, -1):
        box(p, (0.130, 0.130, 0.240), (-0.230, sy * 0.170, -0.020), cfg["skin"], bevel=0.026)
        box(p, (0.170, 0.140, 0.070), (-0.230, sy * 0.170, -0.150), "obsidianD", bevel=0.016)
    # saddle + rider torso
    box(p, (0.240, 0.300, 0.090), (-0.050, 0, 0.290), cfg["trim"], bevel=0.020)
    box(p, (0.320, 0.300, 0.300), (-0.060, 0, 0.450), cfg["cloth"], bevel=0.034, seg=2)
    box(p, (0.340, 0.320, 0.075), (-0.060, 0, 0.320), cfg["trim"], bevel=0.016)
    if t >= 1:
        box(p, (0.350, 0.330, 0.200), (-0.060, 0, 0.520), cfg["armor"], bevel=0.026, seg=2)
    if t >= 3:
        box(p, (0.055, 0.340, 0.420), (-0.230, 0, 0.500), "cape", bevel=0.024,
            rot=(0, math.radians(-8), 0))
    _reg(coll, reg, p, "UN_%s_boar" % uid, "hip", 0.018)

    # rider head
    p = []
    sph(p, 0.210, (0, 0, 0.130), "skin", scale=(1, 1, 0.98), seg=18, ring=10)
    sph(p, 0.034, (0.200, 0, 0.080), "skinD", seg=8, ring=6)
    for sy in (1, -1):
        sph(p, 0.040, (0.194, sy * 0.075, 0.132), "eye", scale=(0.5, 1, 1.1),
            seg=10, ring=8)
    sph(p, 0.216, (0, 0, 0.190), cfg["metal"] if t >= 1 else "hairB",
        scale=(1, 1, 0.55), seg=16, ring=8)
    if t >= 2:
        for sy in (1, -1):
            cone(p, 0.045, 0.0, 0.150, (-0.02, sy * 0.190, 0.240), "bone",
                 rot=(math.radians(-sy * 30), math.radians(-20), 0), verts=5)
    _reg(coll, reg, p, "UN_%s_head" % uid, "head", 0.014)

    # front legs
    for side, jn in (("l", "leg_l"), ("r", "leg_r")):
        p = []
        box(p, (0.120, 0.120, 0.240), (0, 0, -0.120), cfg["skin"], bevel=0.024)
        box(p, (0.160, 0.130, 0.070), (0.020, 0, -0.250), "obsidianD", bevel=0.014)
        _reg(coll, reg, p, "UN_%s_leg_%s" % (uid, side), jn, 0.014)

    # arms + hammer
    for side, jn in (("l", "arm_l"), ("r", "arm_r")):
        p = []
        box(p, (0.100, 0.105, 0.240), (0, 0, -0.115), cfg["cloth2"], bevel=0.020)
        sph(p, 0.058, (0.010, 0, -0.250), "skin", seg=10, ring=8)
        _reg(coll, reg, p, "UN_%s_arm_%s" % (uid, side), jn, 0.014)

    p = []
    cyl(p, 0.034, 0.520, (0, 0, 0.140), "woodD", verts=8)
    box(p, (0.170, 0.260, 0.170), (0, 0, 0.400), cfg["metal"], bevel=0.030, seg=2)
    if t >= 2:
        for sy in (1, -1):
            box(p, (0.180, 0.070, 0.180), (0, sy * 0.130, 0.400), cfg["trim"], bevel=0.016)
    _reg(coll, reg, p, "UN_%s_weapon" % uid, "weapon", 0.012)

    rig["puff"] = U._build_puff(coll, reg)
    return rig


# ---------------------------------------------------------------- poses
ATK = {
    # (hip_ry, hip_rz, arm_r, weapon, arm_l, head, root_dx)
    "shoot": [(0, -4, -20, 20, -20, 0, 0.0),
              (-4, -6, -62, 62, -58, -3, 0.0),
              (8, 4, -70, 70, -66, 4, 0.020),
              (-3, 0, -56, 56, -52, 1, 0.010),
              (0, -4, -20, 20, -20, 0, 0.0)],
    "cast": [(0, -4, -16, 16, -12, 0, 0.0),
             (-6, -8, -42, -58, -30, -6, 0.0),
             (10, 10, -78, 78, -70, 6, 0.030),
             (12, 12, -72, 86, -64, 8, 0.030),
             (0, -4, -16, 16, -12, 0, 0.0)],
    "throw": [(-3, -6, -24, 62, 10, 3, 0.0),
              (-8, -22, 145, -145, 30, -6, -0.030),
              (14, 18, -50, 148, -12, 7, 0.055),
              (16, 24, -42, 140, -6, 8, 0.070),
              (2, 2, -22, 60, 6, 2, 0.010)],
    "fist": [(0, 0, -10, 0, -10, 0, 0.0),
             (-8, 0, 150, 0, 150, -6, -0.020),
             (16, 0, -55, 0, -55, 10, 0.050),
             (12, 0, -40, 0, -40, 8, 0.060),
             (0, 0, -10, 0, -10, 0, 0.0)],
    "heal": [(0, -2, -20, 16, -20, 0, 0.0),
             (-4, -4, -40, 40, -40, -4, 0.0),
             (6, 4, -75, 75, -75, 4, 0.030),
             (6, 4, -70, 70, -70, 5, 0.030),
             (0, -2, -20, 16, -20, 0, 0.0)],
    "breath": [(0, 0, -12, 8, -10, 0, 0.0),
               (-6, 0, -14, 8, -12, -26, 0.0),
               (10, 0, -16, 8, -14, 18, 0.030),
               (8, 0, -14, 8, -12, 13, 0.030),
               (0, 0, -12, 8, -10, 0, 0.0)],
}
DEATH = [(0.000, -16.0, -6.0, -20.0, -44.0, 40.0, 6.0, -6.0),
         (-0.050, -6.0, 2.0, 8.0, -20.0, 24.0, -22.0, 18.0),
         (-0.120, 4.0, 8.0, 18.0, 2.0, 12.0, -44.0, 32.0),
         (-0.180, 8.0, 10.0, 24.0, 10.0, 6.0, -58.0, 44.0),
         (-0.240, 10.0, 10.0, 26.0, 14.0, 2.0, -62.0, 48.0)]


def pose_unit(rig, anim, frame):
    uid = rig["unit"]
    sp = SPEC[uid]
    kind = sp["kind"]
    P = {}

    def R(j, rx=0.0, ry=0.0, rz=0.0):
        P.setdefault(j, {})["r"] = (rx, ry, rz)

    def D(j, dx=0.0, dy=0.0, dz=0.0):
        P.setdefault(j, {})["d"] = (dx, dy, dz)

    flier = kind == "flyer"
    hover = 0.42 if flier else 0.0
    if kind == "balloon":
        hover = 0.0

    if anim == "idle":
        bob = 0.016 if frame else 0.0
        if flier:
            D("root", dz=hover + 0.035 * (1 if frame else 0))
            R("hip", ry=-2.0 + (2.0 if frame else 0.0))
            R("head", ry=1.0, rz=(3.0 if frame else -2.0))
            R("arm_l", rx=-16.0 if frame else -8.0)
            R("arm_r", rx=16.0 if frame else 8.0)
        elif kind == "balloon":
            D("root", dz=0.030 if frame else -0.010)
            R("head", rz=(2.5 if frame else -2.5), ry=(1.0 if frame else 0.0))
            R("hip", ry=1.0)
        elif kind == "hog":
            D("hip", dz=bob)
            R("hip", ry=1.0)
            R("head", ry=-(1.0 if frame else 0.0), rz=(2.0 if frame else 0.0))
            R("arm_l", ry=(-4.0 if frame else 1.0))
            R("arm_r", ry=-16.0 + (3.0 if frame else 0.0))
            R("weapon", ry=14.0 - (3.0 if frame else 0.0))
        else:
            R("hip", ry=1.0 + (1.2 if frame else 0.0))
            D("hip", dz=bob)
            R("head", ry=-(1.0 if frame else 0.0), rz=(2.5 if frame else 0.0))
            R("arm_l", ry=(-4.0 if frame else 1.0), rx=2.0)
            R("arm_r", ry=-22.0 + (3.0 if frame else 0.0), rx=-2.0)
            R("weapon", ry=18.0 - (3.0 if frame else 0.0))
            R("leg_l", ry=1.0)
            R("leg_r", ry=-1.0)

    elif anim == "walk":
        ph = 2.0 * math.pi * frame / 4.0
        s = math.sin(ph)
        bob = 0.030 * abs(math.cos(ph))
        if flier:
            D("root", dz=hover + 0.055 * abs(math.cos(ph)))
            R("hip", ry=10.0, rz=3.0 * s)
            R("head", ry=-7.0, rz=-3.0 * s)
            R("arm_l", rx=-38.0 * s, ry=6.0)
            R("arm_r", rx=38.0 * s, ry=-6.0)
        elif kind == "balloon":
            D("root", dz=0.045 * math.sin(ph))
            R("hip", ry=2.0, rz=3.0 * s)
            R("head", ry=-1.0, rz=-4.0 * s)
        elif kind == "hog":
            D("hip", dz=0.045 * abs(math.cos(ph)))
            R("hip", ry=3.0, rz=3.0 * s)
            R("head", ry=-3.0)
            R("leg_l", ry=34.0 * s)
            R("leg_r", ry=-34.0 * s)
            R("arm_l", ry=-14.0 * s)
            R("arm_r", ry=-16.0 + 10.0 * s)
            R("weapon", ry=14.0)
        else:
            R("hip", ry=5.0, rz=6.0 * s)
            D("hip", dz=bob)
            R("head", ry=-4.0, rz=-4.0 * s)
            R("leg_l", ry=30.0 * s)
            R("leg_r", ry=-30.0 * s)
            R("arm_l", ry=-22.0 * s, rx=3.0)
            R("arm_r", ry=-22.0 + 14.0 * s, rx=-3.0)
            R("weapon", ry=18.0 - 8.0 * s)

    elif anim == "attack":
        table = ATK.get(sp["attack"], ATK["throw"])
        hy, hz, ar, wr, al, hd, dx = table[frame]
        R("hip", ry=hy, rz=hz)
        R("head", ry=hd, rz=-hz * 0.4)
        R("arm_r", ry=ar, rx=-6.0)
        R("weapon", ry=wr)
        R("arm_l", ry=al, rx=8.0)
        D("root", dx=dx)
        if sp["attack"] in ("throw", "fist"):
            D("root", dz=-0.010 if frame in (1, 2, 3) else 0.0)
        if flier and sp["attack"] in ("breath", "shoot"):
            R("arm_l", rx=-26.0 if frame < 2 else 10.0)
            R("arm_r", rx=26.0 if frame < 2 else -10.0)
        if not flier and kind != "hog":
            R("leg_l", ry=14.0 if frame in (2, 3) else -8.0)
            R("leg_r", ry=-14.0 if frame in (2, 3) else 8.0)
        if kind == "hog":
            R("leg_l", ry=-20.0 if frame in (1, 2) else 12.0)
            R("leg_r", ry=18.0 if frame in (1, 2) else -10.0)

    elif anim == "death":
        rz_, hy, hz, hd, al, ar, ll, lr = DEATH[frame]
        D("root", dz=rz_ + (hover * (1.0 - frame / 4.0) if flier else 0.0))
        R("hip", ry=hy, rz=hz)
        R("head", ry=hd, rz=hz * 0.5)
        R("arm_l", ry=al, rx=10.0)
        R("arm_r", ry=ar, rx=-10.0)
        R("weapon", ry=20.0 if frame > 1 else 0.0)
        R("leg_l", ry=ll)
        R("leg_r", ry=lr)
        if flier:
            R("arm_l", rx=-40.0 + frame * 12.0)
            R("arm_r", rx=40.0 - frame * 12.0)
    return P


# ---------------------------------------------------------------- registration
def _bind(uid):
    def build(coll, tier, uid=uid):
        kind = SPEC[uid]["kind"]
        if kind == "flyer":
            return build_flyer(uid, tier, coll)
        if kind == "balloon":
            return build_balloon(uid, tier, coll)
        if kind == "hog":
            return build_hog(uid, tier, coll)
        return build_humanoid(uid, tier, coll)
    return build


for _uid in SPEC:
    U.BUILDERS[_uid] = _bind(_uid)
    U.ANIMS_BY_UNIT[_uid] = {"idle": 2, "walk": 4, "attack": 5, "death": 5}
    U.POSERS[_uid] = pose_unit
    U.ORTHO[_uid] = SPEC[_uid]["ortho"]
    if SPEC[_uid]["kind"] == "flyer":
        U.FX_FN[_uid] = fx_dragon



