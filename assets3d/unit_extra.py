"""
SkyNew troops — data-driven units on the knight's rig.

Every unit here reuses `unit_model` (joints, materials, outline, poses pipeline)
and only adds geometry + a spec row:

    SPEC[id] = dict(kind="human"|"flyer"|"dirizhablik"|"cavalry", scale=1.0, ortho=1.95,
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
    "sky_serpentG": "#5aa860", "sky_serpentD": "#3f7a46", "belly": "#e2f2b8",
    "babyB": "#6fc9e8", "babyBD": "#3f8fb8", "babyL": "#b8f0ff",
    "scale": "#6f9f7a", "scaleD": "#4a7355",
    "pale": "#ffe6cf", "paleD": "#e9c3aa",
    "frost": "#d8f4ff", "frostD": "#8ed4e8",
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
    "arbalest": dict(kind="human", scale=1.0, ortho=1.95, attack="shoot",
                   skin="skin", cloth="grn", cloth2="grnD", pants="woodD", boot="leatherD",
                   hair="hairO", hat="hood", weapon="crossbow", off="quiver",
                   tabard="leather", dress=False),
    "skripun": dict(kind="human", scale=0.90, ortho=1.85, attack="swing",
                   skin="gskin", cloth="gcloth", cloth2="gclothD", pants="woodD",
                   boot="leatherD", hair="hairO", hat="leprechaun", weapon="pot",
                   off=None, tabard="leather", beard="hairO", bushy=True, ears=True,
                   dress=False),
    "velikan": dict(kind="human", scale=1.42, ortho=2.75, attack="fist",
                  skin="skinG", cloth="woodD", cloth2="wood", pants="woodD", boot="leatherD",
                  hair="hairB", hat="none", weapon="none", off=None, tabard="leather",
                  beard="hairB", bushy=True, dress=False, wide=0.52),
    "gromoboy": dict(kind="human", scale=0.86, ortho=1.80, attack="throw",
                         skin="skin", cloth="woodD", cloth2="woodDD", pants="leatherD",
                         boot="leatherD", hair="hairB", hat="hardhat", weapon="bomb",
                         off=None, tabard="leather", dress=False),
    "charoplet": dict(kind="human", scale=1.0, ortho=1.95, attack="cast",
                   skin="skin", cloth="blue", cloth2="blueD", pants="blueD", boot="leatherD",
                   hair="hairW", hat="charoplet", weapon="staff", off=None, tabard="blueD",
                   beard="hairW", dress=True),
    "tselitel": dict(kind="human", scale=1.0, ortho=1.95, attack="heal",
                   skin="skin", cloth="white", cloth2="whiteD", pants="whiteD",
                   boot="whiteD", hair="goldL", hat="none", weapon="staff", off="halo",
                   tabard="goldL", dress=True, feather=True),
    "lancer": dict(kind="human", scale=1.12, ortho=2.15, attack="swing",
                   skin="steelL", cloth="ironD", cloth2="gun", pants="ironD", boot="ironD",
                   hat="horns", weapon="bigsword", off=None, tabard="redD", visor=True,
                   dress=False),
    "zemlekop": dict(kind="human", scale=0.94, ortho=1.88, attack="swing",
                  skin="skinG", cloth="blueD", cloth2="gun", pants="woodD", boot="leatherD",
                  hair="hairB", hat="zemlekop", weapon="pick", off=None, tabard="woodD",
                  dress=False),
    "vihrevaya": dict(kind="human", scale=1.02, ortho=1.98, attack="swing",
                     skin="skin", cloth="wood", cloth2="woodD", pants="woodD", boot="leatherD",
                     hair="hairR", hat="horns", weapon="axe", off=None, tabard="woodD",
                     dress=True),
    "stone_guard": dict(kind="human", scale=1.30, ortho=2.55, attack="fist",
                  skin="stoneS", cloth="stoneSD", cloth2="stoneS", pants="stoneSD",
                  boot="stoneSD", hat="none", weapon="none", off=None, tabard="stoneSL",
                  dress=False, wide=0.52, stone=True),
    "zaklinatelnitsa": dict(kind="human", scale=1.0, ortho=1.95, attack="cast",
                  skin="white", cloth="purp", cloth2="purpD", pants="purpD", boot="purpD",
                  hair="hairB", hat="zaklinatelnitsa", weapon="staff", off=None, tabard="purpD",
                  dress=True),
    "valunshchik": dict(kind="human", scale=1.30, ortho=2.55, attack="throw",
                   skin="teal", cloth="purp", cloth2="purpD", pants="purpD", boot="leatherD",
                   hat="none", weapon="boulder", off=None, tabard="purpD", dress=False,
                   wide=0.50, hair="hairB"),
    "frost_guard": dict(kind="human", scale=1.30, ortho=2.55, attack="fist",
                      skin="ice", cloth="iceD", cloth2="ice", pants="iceD", boot="iceD",
                      hat="crystal", weapon="none", off=None, tabard="iceL",
                      dress=False, wide=0.52, stone=True),
    "king": dict(kind="human", scale=1.16, ortho=2.05, attack="swing",
                 skin="skin", cloth="gold", cloth2="goldD", pants="goldD", boot="leatherD",
                 hair="hairB", hat="crown", weapon="hammer", off=None, tabard="red",
                 beard="hairB", bushy=True, dress=False, cape=True),
    # wind prince: floating chibi air hero (custom builder/poser below)
    "prince": dict(kind="prince", scale=1.06, ortho=2.15, attack="wind",
                   skin="pale", cloth="iceL", cloth2="white", pants="whiteD",
                   boot="iceD", hair="white", hat="none", weapon="none", off=None,
                   tabard="white", dress=False),
    "queen": dict(kind="human", scale=1.12, ortho=2.0, attack="shoot",
                  skin="skin", cloth="purpL", cloth2="purp", pants="purp", boot="purpD",
                  hair="hairR", hat="queencrown", weapon="bow", off=None, tabard="gold",
                  dress=True, cape=True),

    # ------------------------------------------------------------ flyers
    "sky_serpent": dict(kind="flyer", scale=1.05, ortho=2.75, attack="breath",
                   skin="sky_serpentG", cloth="sky_serpentD", cloth2="scale", belly="belly",
                   horn="bone", wing="fire", fire="fire", fireL="fireL", tail=True),
    "young_serpent": dict(kind="flyer", scale=0.74, ortho=2.0, attack="breath",
                        skin="babyB", cloth="babyBD", cloth2="babyL", belly="babyL",
                        horn="bone", wing="purpL", fire="fire", fireL="fireL", tail=True),
    "bes": dict(kind="flyer", scale=0.80, ortho=1.95, attack="swing",
                   skin="purpS", cloth="purpD", cloth2="purp", belly="purpL",
                   horn="bone", wing="purpD", tail=False),
    "flame_hound": dict(kind="flyer", scale=0.95, ortho=2.2, attack="breath",
                       skin="lavaS", cloth="lavaRock", cloth2="lava", belly="lavaL",
                       horn="lavaL", wing="lavaRock", fire="fire", fireL="fireL", tail=True),

    # ------------------------------------------------------------ specials
    "dirizhablik": dict(kind="dirizhablik", scale=1.12, ortho=3.15, attack="bomb",
                    cloth="red", cloth2="wood", metal="iron", trim="gold"),
    # "kavaleriya" keeps its id (saves, battle tables) but is built as cavalry:
    # a warhorse + armoured rider with a lance.  Same rig, same 5 tiers.
    "kavaleriya": dict(kind="cavalry", scale=0.80, ortho=2.25, attack="lance",
                skin="skin", cloth="wood", cloth2="woodD", metal="steel", trim="gold"),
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
    if kind in ("helm", "cap", "horns", "hardhat", "zemlekop"):
        r = 0.252 if kind != "hardhat" else 0.272
        z = 0.420
        sph(p, r, (0, 0, z), "gold" if kind in ("zemlekop", "hardhat") else helm,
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
        elif kind == "zemlekop":
            sph(p, 0.052, (0.255, 0, 0.395), "crystal", seg=10, ring=8)
            box(p, (0.045, 0.075, 0.045), (0.238, 0, 0.418), cfg["metal"], bevel=0.010)
    elif kind == "hood":
        sph(p, 0.250, (0, 0, 0.415), cfg["cloth2"], scale=(1, 1.02, 0.90),
            seg=18, ring=10)
        cyl(p, 0.244, 0.034, (0, 0, 0.318), cfg["cloth"], verts=18)
        cone(p, 0.120, 0.008, 0.190, (-0.170, 0, 0.360), cfg["cloth"],
             rot=(0, math.radians(-122), 0), verts=8)
    elif kind in ("charoplet", "zaklinatelnitsa"):
        cyl(p, 0.330, 0.035, (0, 0, 0.420), cfg["cloth2"], verts=18)
        if kind == "charoplet":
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


def fx_sky_serpent(rig, anim, frame):
    if anim != "attack" or frame < 2:
        return None
    mats = rig.get("_mats") or {}
    h = mats.get("head")
    if not h:
        return None
    s = [0.0, 0.0, 0.62, 0.92, 1.0][frame]
    return h @ Matrix.Scale(s, 4)


# ---------------------------------------------------------------- wind prince
# A chibi air hero: pale skin, white/ice hair, cyan-and-white outfit with gold
# trim, an ice crown, feather wings, a wind swirl under the feet and a wind
# vortex for the attack.  No weapon.  Tier changes are materials + add-ons only
# (armour, bigger crown/wings, extra swirls), the rig and height stay identical.
PR_TUNIC = ["ice", "white", "iceL", "white", "iceL"]
PR_SLEEVE = ["white", "iceD", "ice", "goldL", "crystalL"]
PR_PANTS = ["iceD", "iceD", "whiteD", "iceD", "crystalD"]
PR_BOOT = ["iceD", "iceD", "goldD", "gold", "goldL"]
PR_ARMOR = [None, "iceD", "steelL", "gold", "crystal"]
PR_CAPE = [None, None, "iceD", "white", "crystalL"]
PR_WING = [("white", "iceD"), ("white", "ice"), ("iceL", "iceD"),
           ("white", "goldL"), ("crystalL", "crystal")]
PR_CROWN = ["goldD", "gold", "gold", "goldL", "goldL"]
PR_SWIRL = [1, 2, 2, 3, 3]


def prince_crown(p, t):
    key = PR_CROWN[t]
    z = 0.545
    cyl(p, 0.190, 0.050, (0, 0, z), key, verts=18)
    n = [3, 4, 5, 5, 5][t]
    h = [0.110, 0.135, 0.165, 0.195, 0.220][t]
    rad = 0.185
    for i in range(n):
        ang = -1.25 + (2.50 * i / (n - 1)) if n > 1 else 0.0
        px = math.cos(ang) * rad + 0.020
        py = math.sin(ang) * rad
        cone(p, 0.036, 0.003, h, (px, py, z + 0.025 + h / 2), key, verts=4)
        if t >= 3:
            sph(p, 0.018, (px, py, z + 0.035 + h), "crystalL", seg=6, ring=4)
    sph(p, 0.043, (0.198, 0, z + 0.020), "crystal" if t >= 3 else "red",
        seg=10, ring=8)


def prince_wings(p, t):
    wkey, tip = PR_WING[t]
    for sy in (1, -1):
        sph(p, 0.105, (-0.090, sy * 0.185, 0.355), wkey,
            scale=(1.0, 1.0, 1.20), seg=12, ring=8)
        box(p, (0.060, 0.155, 0.058), (-0.072, sy * 0.185, 0.390),
            "gold" if t >= 1 else wkey, bevel=0.012)
        for i in range(5):
            ln = 0.380 - 0.030 * i
            y = 0.235 + 0.098 * i
            z = 0.440 + 0.030 * i
            ang = -sy * math.radians(14 + 2.0 * i)
            box(p, (0.062, 0.105, ln), (-0.118 - 0.018 * i, sy * y, z), wkey,
                rot=(ang, 0, 0), bevel=0.013)
            box(p, (0.026, 0.036, ln * 0.52),
                (-0.118 - 0.018 * i, sy * (y + 0.030), z + ln * 0.22),
                tip, rot=(ang, 0, 0), bevel=0.006)
        # short covert row, slightly forward and lower
        for i in range(3):
            ln = 0.300 - 0.045 * i
            y = 0.205 + 0.075 * i
            z = 0.395 + 0.030 * i
            box(p, (0.058, 0.092, ln), (-0.090 - 0.014 * i, sy * y, z), wkey,
                rot=(-sy * math.radians(12 + 4 * i), 0, 0), bevel=0.012)
        if t >= 2:
            box(p, (0.045, 0.220, 0.042), (-0.090, sy * 0.250, 0.320),
                "gold", rot=(0, 0, sy * math.radians(-10)), bevel=0.010)
        if t >= 3:
            sph(p, 0.038, (-0.206, sy * 0.690, 0.672), tip, seg=8, ring=6)
        if t >= 4:
            sph(p, 0.030, (-0.230, sy * 0.750, 0.700), "crystal", seg=8, ring=6)


def prince_swirl(p, t):
    rings = PR_SWIRL[t]
    keys = ("iceL", "white", "crystalL")
    for r in range(rings):
        rad = 0.295 + 0.048 * r
        z0 = 0.035 + 0.048 * r
        key = keys[(r + (1 if t >= 4 else 0)) % 3]
        for a in range(6):
            ang = a * 60.0 + r * 19.0
            x = math.cos(math.radians(ang)) * rad
            y = math.sin(math.radians(ang)) * rad
            box(p, (0.170 - 0.012 * r, 0.040, 0.042), (x, y, z0), key,
                rot=(0, math.radians(16), math.radians(ang + 90)), bevel=0.010)
            if t >= 3 and a % 2 == 0:
                sph(p, 0.020, (x * 1.14, y * 1.14, z0 + 0.050), "crystal",
                    seg=6, ring=4)


def build_prince(uid, tier, coll):
    t = tier
    sp = SPEC[uid]
    cfg = tier_cfg(uid, t)
    cfg["skinD"] = "paleD"
    reg = []
    rig = {"parts": reg, "puff": None, "fx": None, "unit": uid, "tier": t,
           "scale": sp["scale"]}
    tunic, sleeve = PR_TUNIC[t], PR_SLEEVE[t]
    pants, boot = PR_PANTS[t], PR_BOOT[t]
    armor = PR_ARMOR[t]
    trim = ["goldD", "gold", "gold", "goldL", "goldL"][t]

    # --- legs (dangling, chibi) ------------------------------------
    for side, jn in (("l", "leg_l"), ("r", "leg_r")):
        p = []
        box(p, (0.150, 0.145, 0.205), (0, 0, -0.088), pants, bevel=0.026, seg=2)
        box(p, (0.180, 0.155, 0.112), (0.030, 0, -0.245), boot, bevel=0.022, seg=2)
        box(p, (0.188, 0.162, 0.028), (0.030, 0, -0.192), trim, bevel=0.008)
        if t >= 2:
            sph(p, 0.078, (0.030, 0, -0.166), "ice" if t < 3 else "goldL",
                scale=(0.9, 1.0, 0.8), seg=12, ring=8)
        _reg(coll, reg, p, "UN_%s_leg_%s" % (uid, side), jn, 0.014)

    # --- torso, coat tails, cape -----------------------------------
    p = []
    box(p, (0.430, 0.345, 0.400), (0, 0, 0.200), tunic, bevel=0.038, seg=2)
    box(p, (0.455, 0.370, 0.075), (0, 0, 0.030), trim, bevel=0.016)
    box(p, (0.048, 0.225, 0.200), (0.212, 0, 0.145),
        "gold" if t >= 3 else "white", bevel=0.012)
    # split coat tails behind the legs
    box(p, (0.058, 0.320, 0.290), (-0.200, 0, -0.055), "white" if t < 2 else "iceD",
        bevel=0.030, rot=(0, math.radians(9), 0), seg=2)
    for sy in (1, -1):
        box(p, (0.060, 0.112, 0.255), (-0.160, sy * 0.140, -0.050),
            tunic, bevel=0.020, rot=(0, math.radians(7), 0), seg=2)
        box(p, (0.050, 0.115, 0.036), (-0.166, sy * 0.140, -0.180), trim,
            bevel=0.008)
    if armor:
        box(p, (0.465, 0.365, 0.215), (0.004, 0, 0.335), armor, bevel=0.028, seg=2)
        box(p, (0.058, 0.150, 0.175), (0.232, 0, 0.335), trim, bevel=0.018)
        box(p, (0.055, 0.300, 0.040), (0.238, 0, 0.420), trim, bevel=0.010)
    if t >= 1:
        for sy in (1, -1):
            sph(p, 0.132, (0.010, sy * 0.196, 0.402), armor,
                scale=(1.05, 1.0, 0.80), seg=14, ring=8)
        if t >= 3:
            for sy in (1, -1):
                box(p, (0.105, 0.045, 0.045), (0.030, sy * 0.232, 0.366),
                    "gold", bevel=0.010, rot=(math.radians(sy * -14), 0, 0))
    if t >= 2:
        sph(p, 0.055, (0.232, 0, 0.355), "crystal", seg=10, ring=8)
    if t >= 4:
        box(p, (0.030, 0.260, 0.032), (0.246, 0, 0.300), "crystalL", bevel=0.008)
        sph(p, 0.030, (0.250, 0, 0.430), "crystalL", seg=8, ring=6)
    cape = PR_CAPE[t]
    if cape:
        box(p, (0.055, 0.400, 0.560), (-0.242, 0, 0.150), cape,
            bevel=0.030, rot=(0, math.radians(-8), 0), seg=2)
        if t >= 3:
            box(p, (0.032, 0.420, 0.055), (-0.256, 0, -0.125), "gold", bevel=0.010)
        if t >= 4:
            box(p, (0.030, 0.060, 0.540), (-0.258, 0, 0.150), "crystalL",
                bevel=0.008)
    prince_wings(p, t)
    _reg(coll, reg, p, "UN_%s_body" % uid, "hip", 0.020)

    # --- head + hair + ice crown -----------------------------------
    p = []
    cyl(p, 0.098, 0.110, (0, 0, 0.020), "pale", verts=10)
    sph(p, 0.235, (0, 0, 0.235), "pale", scale=(1, 1, 0.98), seg=18, ring=10)
    face(p, cfg)
    # hair cap (kept above the eyes) + back mass
    sph(p, 0.240, (0, 0, 0.420), "white", scale=(1.00, 1.00, 0.54),
        seg=18, ring=10)
    sph(p, 0.185, (-0.115, 0, 0.285), "white", scale=(0.85, 1.05, 0.95),
        seg=14, ring=10)
    # bangs and side locks
    for sy, zz, ln in ((-0.105, 0.352, 0.155), (0.0, 0.372, 0.185),
                       (0.105, 0.352, 0.155)):
        box(p, (0.055, 0.082, ln), (0.196, sy, zz), "white",
            rot=(0, math.radians(-12), 0), bevel=0.018)
    for sy in (1, -1):
        box(p, (0.060, 0.050, 0.260), (0.100, sy * 0.212, 0.215), "white",
            rot=(math.radians(sy * -5), 0, 0), bevel=0.014)
        box(p, (0.018, 0.020, 0.200), (0.140, sy * 0.208, 0.235), "iceL",
            rot=(math.radians(sy * -5), 0, 0), bevel=0.004)
    prince_crown(p, t)
    _reg(coll, reg, p, "UN_%s_head" % uid, "head", 0.016)

    # --- arms ------------------------------------------------------
    for side, jn in (("l", "arm_l"), ("r", "arm_r")):
        p = []
        box(p, (0.105, 0.115, 0.255), (0, 0, -0.125), sleeve, bevel=0.024, seg=2)
        sph(p, 0.062, (0.010, 0, -0.265), "pale", seg=12, ring=8)
        if t >= 1:
            box(p, (0.085, 0.098, 0.058), (0.005, 0, -0.200),
                "gold" if t >= 3 else "iceD", bevel=0.012)
        if t >= 4:
            sph(p, 0.026, (0.020, 0, -0.292), "crystal", seg=8, ring=6)
        # sleeve ribbon trailing back
        box(p, (0.035, 0.050, 0.160), (-0.075, 0, -0.190), "iceL",
            rot=(0, math.radians(24), 0), bevel=0.010)
        _reg(coll, reg, p, "UN_%s_arm_%s" % (uid, side), jn, 0.014)

    # --- wind swirl under the feet (rides the root joint) ----------
    p = []
    prince_swirl(p, t)
    _reg(coll, reg, p, "UN_%s_swirl" % uid, "root", 0.012)

    rig["puff"] = U._build_puff(coll, reg)

    # --- attack gust / vortex (fx) ---------------------------------
    p = []
    for i, (r1, r2, x, ln) in enumerate(((0.115, 0.190, 0.180, 0.280),
                                          (0.085, 0.145, 0.380, 0.320),
                                          (0.050, 0.095, 0.580, 0.280))):
        cone(p, r1, r2, ln, (x, 0, 0), "iceL" if i % 2 == 0 else "white",
             rot=(0, math.radians(90), 0), verts=12)
    for x, r in ((0.140, 0.185), (0.320, 0.215), (0.500, 0.170)):
        T.torus(p, r, 0.024, (x, 0, 0), rot=(0, math.pi / 2, 0), maj=18, mino=5,
                mat=mat("crystal"))
    for i in range(5):
        a = i * 2.0
        sph(p, 0.036, (0.240 + i * 0.075, math.cos(a) * 0.180,
                       math.sin(a) * 0.180), "crystalL", seg=8, ring=6)
    obj = T.join(p, "UN_%s_gust" % uid)
    ol = T.outline_of(coll, obj, 0.012)
    obj.hide_render = True
    ol.hide_render = True
    rig["fx"] = (obj, ol)
    return rig


def fx_prince(rig, anim, frame):
    if anim != "attack" or frame < 2:
        return None
    mats = rig.get("_mats") or {}
    root = mats.get("root")
    if not root:
        return None
    s = [0.0, 0.0, 0.55, 0.85, 1.0][frame]
    return root @ Matrix.Translation((0.22, 0.02, 0.58)) @ Matrix.Scale(s, 4)


# ---------------------------------------------------------------- dirizhablik
# The old hot-air dirizhablik is now a compact mini airship: elongated rounded
# hull, wooden/metal gondola, tail fins + rudder, two side propellers and a
# visible bomb rack under the gondola.  The id stays `dirizhablik`.
BAL_HULL = ["red", "red", "redD", "redD", "red"]
BAL_HULL2 = ["cream", "bone", "goldD", "gold", "crystalD"]
BAL_BAND = ["cream", "bone", "gold", "goldL", "crystalL"]
BAL_METAL = ["iron", "ironD", "steel", "gold", "crystal"]
BAL_GOND = ["woodD", "woodDD", "leatherD", "steelD", "goldD"]
BAL_PROP = ["woodD", "steelD", "steelL", "gold", "goldL"]
BAL_PROP_R = [0.225, 0.255, 0.285, 0.315, 0.345]
BAL_BOMBS = [2, 2, 3, 3, 3]


def build_dirizhablik(uid, tier, coll):
    t = tier
    sp = SPEC[uid]
    cfg = tier_cfg(uid, t)
    reg = []
    rig = {"parts": reg, "puff": None, "fx": None, "unit": uid, "tier": t,
           "scale": sp["scale"]}
    hull, hull2 = BAL_HULL[t], BAL_HULL2[t]
    band, metal, gond = BAL_BAND[t], BAL_METAL[t], BAL_GOND[t]
    prop_key = BAL_PROP[t]
    prop_r = BAL_PROP_R[t]

    # --- hull (elongated ellipsoid) --------------------------------
    p = []
    sph(p, 0.520, (0, 0, 0.850), hull, scale=(1.45, 0.82, 0.74), seg=24, ring=14)
    sph(p, 0.225, (0.700, 0, 0.850), hull, scale=(1.10, 0.92, 0.90), seg=16, ring=10)
    sph(p, 0.210, (-0.700, 0, 0.850), hull, scale=(0.78, 0.98, 0.94), seg=14, ring=10)
    # cream/gold banding around the hull (axis X)
    for x, rr, mj in ((-0.360, 0.392, 0.030), (0.040, 0.438, 0.032),
                      (0.430, 0.360, 0.026)):
        T.torus(p, rr, mj, (x, 0, 0.850), rot=(0, math.pi / 2, 0), maj=22, mino=6,
                mat=mat(band))
    if t >= 1:
        # metal nose cap + side armour strips
        sph(p, 0.235, (0.790, 0, 0.850), metal, scale=(0.70, 0.88, 0.86),
            seg=14, ring=10)
        for sy in (1, -1):
            box(p, (0.560, 0.050, 0.155), (0.080, sy * 0.442, 0.965), metal,
                bevel=0.014, seg=2)
    if t >= 2:
        for sy in (1, -1):
            box(p, (0.520, 0.030, 0.048), (0.080, sy * 0.466, 0.892), "gold",
                bevel=0.008)
    if t >= 3:
        # crystal portholes on both flanks
        for sy in (1, -1):
            for x in (-0.180, 0.140, 0.420):
                sph(p, 0.048, (x, sy * 0.400, 0.940), "crystal", seg=10, ring=8)
                T.torus(p, 0.060, 0.014, (x, sy * 0.398, 0.940),
                        rot=(math.pi / 2, 0, 0), maj=14, mino=4, mat=mat("goldL"))
    if t >= 4:
        box(p, (0.360, 0.030, 0.038), (0.070, 0.436, 1.060), "crystalL",
            bevel=0.008)
        sph(p, 0.060, (-0.560, 0, 1.180), "crystal", seg=10, ring=8)

    # --- tail fins + rudder ---------------------------------------
    box(p, (0.300, 0.055, 0.340), (-0.760, 0, 1.300), hull, bevel=0.024, seg=2)
    box(p, (0.230, 0.045, 0.300), (-0.760, 0, 1.320), band, bevel=0.014)
    for sy in (1, -1):
        box(p, (0.280, 0.260, 0.048), (-0.780, sy * 0.235, 1.035),
            hull2 if t >= 2 else hull, bevel=0.016,
            rot=(0, 0, sy * math.radians(18)))
    box(p, (0.070, 0.320, 0.300), (-0.930, 0, 1.150), hull2, bevel=0.014, seg=2)
    if t >= 2:
        box(p, (0.060, 0.040, 0.380), (-0.905, 0, 1.345), "gold", bevel=0.010)
        for sy in (1, -1):
            box(p, (0.290, 0.040, 0.040), (-0.780, sy * 0.330, 1.035), "gold",
                bevel=0.008)
    if t >= 4:
        cone(p, 0.055, 0.0, 0.220, (-0.960, 0, 1.300), "crystal",
             rot=(0, math.radians(-104), 0), verts=5)

    # --- gondola + struts -----------------------------------------
    box(p, (0.540, 0.330, 0.260), (0.120, 0, 0.195), gond, bevel=0.055, seg=2)
    box(p, (0.495, 0.360, 0.045), (0.120, 0, 0.315), band, bevel=0.012)
    box(p, (0.560, 0.348, 0.055), (0.120, 0, 0.070), metal, bevel=0.010)
    # cabin nose / windshield and side windows
    box(p, (0.055, 0.250, 0.130), (0.392, 0, 0.220), "crystal" if t >= 3 else "bone",
        bevel=0.018, seg=2)
    for sy in (1, -1):
        box(p, (0.330, 0.028, 0.030), (0.120, sy * 0.168, 0.160), metal,
            bevel=0.006)
        for x in (0.040, 0.230):
            sph(p, 0.050, (x, sy * 0.170, 0.235), "crystal" if t >= 3 else "bone",
                seg=10, ring=8)
        box(p, (0.405, 0.036, 0.062), (0.120, sy * 0.172, 0.258), metal,
            bevel=0.010)
    if t >= 4:
        box(p, (0.060, 0.360, 0.050), (0.120, 0, 0.315), "goldL", bevel=0.008)
    # suspension struts to the hull
    for sx, sy in ((0.330, 0.115), (-0.090, 0.115), (0.330, -0.115),
                   (-0.090, -0.115)):
        box(p, (0.048, 0.048, 0.220), (sx, sy, 0.405), metal, bevel=0.006)
    # bomb bay frame under the gondola
    box(p, (0.340, 0.240, 0.035), (0.120, 0, 0.055), "obsidianD", bevel=0.006)
    for sy in (1, -1):
        box(p, (0.420, 0.034, 0.055), (0.120, sy * 0.130, 0.058), metal,
            bevel=0.008)
    box(p, (0.038, 0.265, 0.055), (0.325, 0, 0.058), metal, bevel=0.008)
    box(p, (0.038, 0.265, 0.055), (-0.085, 0, 0.058), metal, bevel=0.008)

    # --- side propeller pylons + nacelles -------------------------
    for sy in (1, -1):
        box(p, (0.185, 0.245, 0.105), (0.020, sy * 0.555, 0.760), metal,
            bevel=0.014, seg=2)
        cyl(p, 0.105, 0.195, (0.020, sy * 0.655, 0.740), metal,
            rot=(0, math.pi / 2, 0), verts=12, bevel=0.012)
        cyl(p, 0.112, 0.048, (0.020, sy * 0.718, 0.740), band,
            rot=(0, math.pi / 2, 0), verts=12)
    _reg(coll, reg, p, "UN_%s_airship" % uid, "hip", 0.018)

    # --- side propellers (spin; ride arm_l / arm_r) ---------------
    bkey = ["steelL", "steelL", "steelL", "goldL", "crystalL"][t]
    for side, jn in (("l", "arm_l"), ("r", "arm_r")):
        p = []
        cyl(p, 0.062, 0.120, (0, 0, 0), prop_key, rot=(0, math.pi / 2, 0), verts=10)
        cone(p, 0.058, 0.012, 0.115, (0.120, 0, 0), prop_key,
             rot=(0, math.pi / 2, 0), verts=8)
        for a in range(3):
            box(p, (0.036, 0.100, prop_r * 2.0), (0, 0, 0), bkey,
                rot=(math.radians(a * 120.0), 0, 0), bevel=0.010)
            box(p, (0.042, 0.108, 0.060), (0, 0, prop_r * 0.94),
                prop_key, rot=(math.radians(a * 120.0), 0, 0), bevel=0.005)
        T.torus(p, prop_r + 0.025, 0.020, (0, 0, 0), rot=(0, math.pi / 2, 0),
                maj=20, mino=5, mat=mat(metal))
        _reg(coll, reg, p, "UN_%s_prop_%s" % (uid, side), jn, 0.010)

    # --- bombs in the rack (drop on attack; ride leg_r) -----------
    p = []
    n = BAL_BOMBS[t]
    bomb_key = "goldD" if t >= 4 else "ironD"
    for i in range(n):
        bx = 0.120 + (i - (n - 1) / 2.0) * 0.150
        sph(p, 0.095, (bx, 0.105, -0.055), bomb_key, scale=(0.95, 0.95, 1.30),
            seg=12, ring=8)
        T.torus(p, 0.090, 0.016, (bx, 0.105, -0.030), maj=14, mino=4,
                mat=mat("crystal" if t >= 4 else "gold"))
        # tail fins around the top (nose points down when released)
        for a in range(3):
            ang = math.radians(a * 120.0)
            box(p, (0.070, 0.020, 0.100),
                (bx + math.cos(ang) * 0.055, 0.105 + math.sin(ang) * 0.055, 0.020),
                metal, bevel=0.004, rot=(0, 0, ang))
        sph(p, 0.026, (bx, 0.105, 0.108), "fireL" if t < 4 else "crystalL",
            seg=6, ring=4)
    _reg(coll, reg, p, "UN_%s_bombs" % uid, "leg_r", 0.010)

    rig["puff"] = U._build_puff(coll, reg)

    # --- death fire burst (fx) ------------------------------------
    p = []
    sph(p, 0.230, (0, 0, 0.020), "fireL", scale=(1.10, 1.00, 0.90), seg=14, ring=10)
    for i in range(6):
        a = i * math.pi / 3.0
        sph(p, 0.115, (math.cos(a) * 0.200, math.sin(a) * 0.170, 0.090), "fire",
            seg=10, ring=8)
        cone(p, 0.085, 0.0, 0.320, (math.cos(a) * 0.190, math.sin(a) * 0.160, 0.240),
             "fire", rot=(math.radians(22), 0, 0), verts=6)
    sph(p, 0.115, (0, 0, 0.190), "fireW", seg=10, ring=8)
    obj = T.join(p, "UN_%s_fire" % uid)
    ol = T.outline_of(coll, obj, 0.012)
    obj.hide_render = True
    ol.hide_render = True
    rig["fx"] = (obj, ol)
    return rig


def fx_dirizhablik(rig, anim, frame):
    if anim != "death" or frame < 2:
        return None
    mats = rig.get("_mats") or {}
    hip = mats.get("hip")
    if not hip:
        return None
    s = [0.0, 0.0, 0.70, 1.05, 1.35][frame]
    return hip @ Matrix.Translation((-0.400, 0.0, 1.220)) @ Matrix.Scale(s, 4)





# ---------------------------------------------------------------- cavalry (kavaleriya)
# `kavaleriya` keeps its id, but the model is now a warhorse + armoured rider with a
# lance.  Same rig / height across tiers; only materials and swappable gear move.
CAV_CLOTH = [("redD", "red"), ("redD", "red"), ("red", "redD"),
             ("red", "redD"), ("red", "gold")]
CAV_PANTS = ["woodD", "leatherD", "ironD", "ironD", "goldD"]
CAV_BOOT = ["leatherD", "leatherD", "steelD", "steelD", "goldD"]
CAV_BARD = [None, "leatherD", "steel", "steel", "gold"]
CAV_LANCE = ["woodL", "wood", "wood", "woodD", "goldD"]
CAV_TIP = ["woodD", "iron", "steelL", "goldL", "crystal"]
CAV_HELM = ["leather", "ironD", "steel", "brass", "gold"]
CAV_PLUME = [None, None, "red", "red", "gold"]


def build_cavalry(uid, tier, coll):
    t = tier
    cfg = tier_cfg(uid, t)
    cfg.setdefault("skinD", "skinD")
    reg = []
    rig = {"parts": reg, "puff": None, "fx": None, "unit": uid, "tier": t,
           "scale": cfg["scale"]}

    ARMOR = cfg["armor"] if t < 4 else "goldL"
    METAL = "crystal" if t == 4 else cfg["metal"]
    TRIM = cfg["trim"]
    CAPE = cfg.get("cape")
    coat, coatL = "hairB", "wood"
    mane, hoof = "woodDD", "obsidianD"
    cloth, cloth2 = CAV_CLOTH[t]
    pants, boot = CAV_PANTS[t], CAV_BOOT[t]
    barding = CAV_BARD[t]
    lance_key, tip_key = CAV_LANCE[t], CAV_TIP[t]
    helm_key, plume = CAV_HELM[t], CAV_PLUME[t]

    # --- horse body, tack, rider legs/torso, barding -----------------
    p = []
    # barrel is the first part -> authored coords below are hip-local
    sph(p, 0.280, (0.000, 0, 0.350), coat, scale=(1.42, 0.95, 0.90), seg=20, ring=12)
    sph(p, 0.235, (0.300, 0, 0.380), coat, scale=(1.02, 0.92, 1.00), seg=16, ring=10)
    sph(p, 0.245, (-0.310, 0, 0.360), coat, scale=(1.00, 0.94, 1.00), seg=16, ring=10)
    sph(p, 0.205, (-0.010, 0, 0.255), coatL, scale=(1.22, 0.78, 0.46), seg=14, ring=8)
    box(p, (0.195, 0.230, 0.440), (0.430, 0, 0.640), coat, bevel=0.055,
        rot=(0, math.radians(26), 0), seg=2)
    sph(p, 0.195, (0.645, 0, 0.865), coat, scale=(1.18, 1.00, 1.00), seg=18, ring=10)
    box(p, (0.255, 0.178, 0.170), (0.780, 0, 0.815), coat, bevel=0.046,
        rot=(0, math.radians(10), 0), seg=2)
    sph(p, 0.078, (0.878, 0, 0.795), coatL, scale=(1.0, 1.05, 0.9), seg=12, ring=8)
    for sy in (1, -1):
        sph(p, 0.023, (0.886, sy * 0.048, 0.793), "obsidianD", seg=8, ring=6)
        sph(p, 0.040, (0.642, sy * 0.158, 0.905), "eye", scale=(0.75, 1.0, 1.15),
            seg=10, ring=8)
        sph(p, 0.014, (0.662, sy * 0.152, 0.920), "white", seg=8, ring=6)
        cone(p, 0.065, 0.0, 0.200, (0.575, sy * 0.112, 1.040), coat,
             rot=(math.radians(-sy * 14), math.radians(-8), 0), verts=6)
        sph(p, 0.032, (0.573, sy * 0.112, 0.950), coatL, seg=8, ring=6)
    # mane crest + forelock (spikes sit proud of the neck line)
    for i in range(5):
        cone(p, 0.058 - i * 0.004, 0.0, 0.165, (0.310 + i * 0.058, 0,
                                                0.930 + i * 0.045), mane,
             rot=(0, math.radians(-30), 0), verts=5)
    cone(p, 0.052, 0.0, 0.150, (0.610, 0, 1.105), mane,
         rot=(0, math.radians(34), 0), verts=5)
    # tail: hangs off the top of the rump, clearly outside the body
    for i, (bx, bz, d, ang) in enumerate(((-0.545, 0.545, 0.280, 237),
                                          (-0.640, 0.435, 0.260, 232),
                                          (-0.705, 0.320, 0.210, 222))):
        cone(p, 0.074 - i * 0.014, 0.0, d, (bx, 0, bz), mane,
             rot=(0, math.radians(ang), 0), verts=6)
    # rear legs stay with the body
    for sy in (1, -1):
        sph(p, 0.110, (-0.315, sy * 0.150, 0.180), coat, scale=(1, 0.9, 1.0),
            seg=10, ring=8)
        box(p, (0.130, 0.115, 0.270), (-0.315, sy * 0.150, 0.115), coat,
            bevel=0.030, seg=2, rot=(0, math.radians(-7), 0))
        box(p, (0.082, 0.085, 0.225), (-0.345, sy * 0.150, -0.115), coat,
            bevel=0.020, seg=2)
        box(p, (0.132, 0.105, 0.075), (-0.335, sy * 0.150, -0.255), hoof,
            bevel=0.014)
    # saddle + stirrups
    box(p, (0.470, 0.360, 0.060), (-0.030, 0, 0.555), cloth2, bevel=0.016, seg=2)
    box(p, (0.330, 0.300, 0.105), (-0.030, 0, 0.625),
        "leatherD" if t < 2 else TRIM, bevel=0.030, seg=2)
    box(p, (0.070, 0.260, 0.065), (0.135, 0, 0.680), TRIM, bevel=0.014)
    box(p, (0.065, 0.250, 0.085), (-0.190, 0, 0.675), TRIM, bevel=0.014)
    for sy in (1, -1):
        box(p, (0.030, 0.030, 0.230), (-0.020, sy * 0.185, 0.510), "leatherD",
            bevel=0.008)
        box(p, (0.075, 0.045, 0.055), (-0.020, sy * 0.190, 0.390), METAL,
            bevel=0.010)
    # rider legs astride
    for sy in (1, -1):
        box(p, (0.160, 0.130, 0.170), (-0.035, sy * 0.195, 0.705), pants,
            bevel=0.026, seg=2)
        box(p, (0.105, 0.115, 0.215), (-0.010, sy * 0.240, 0.540), boot,
            bevel=0.020, seg=2)
        box(p, (0.145, 0.120, 0.075), (-0.005, sy * 0.245, 0.445), boot,
            bevel=0.016)
    # rider torso
    box(p, (0.250, 0.300, 0.160), (-0.020, 0, 0.710), cloth2, bevel=0.030, seg=2)
    box(p, (0.280, 0.290, 0.260), (-0.020, 0, 0.880), cloth, bevel=0.040, seg=2)
    box(p, (0.300, 0.310, 0.070), (-0.020, 0, 0.755), TRIM, bevel=0.016)
    box(p, (0.055, 0.235, 0.180), (0.125, 0, 0.840), cloth2, bevel=0.012)
    if ARMOR:
        box(p, (0.310, 0.320, 0.190), (-0.015, 0, 0.905), ARMOR, bevel=0.032, seg=2)
        box(p, (0.060, 0.160, 0.150), (0.155, 0, 0.900), METAL, bevel=0.016)
        box(p, (0.055, 0.280, 0.045), (0.162, 0, 0.980), TRIM, bevel=0.010)
    if t >= 2:
        for sy in (1, -1):
            sph(p, 0.105, (0.000, sy * 0.190, 0.995), ARMOR or METAL,
                scale=(1.05, 1.0, 0.80), seg=12, ring=8)
    if t >= 4:
        sph(p, 0.050, (0.162, 0, 0.905), "crystal", seg=10, ring=8)
    if CAPE:
        box(p, (0.050, 0.330, 0.360), (-0.185, 0, 0.795), CAPE, bevel=0.026,
            rot=(0, math.radians(-8), 0), seg=2)
        if t >= 4:
            box(p, (0.026, 0.350, 0.045), (-0.195, 0, 0.625), "gold", bevel=0.008)
    # barding: chest peytral, side skirts, rump plate
    if barding:
        box(p, (0.200, 0.330, 0.250), (0.345, 0, 0.340), barding, bevel=0.042, seg=2)
        for sy in (1, -1):
            box(p, (0.400, 0.045, 0.230), (-0.030, sy * 0.260, 0.310), barding,
                bevel=0.024, seg=2)
        box(p, (0.130, 0.300, 0.230), (-0.395, 0, 0.350), barding, bevel=0.030, seg=2)
        if t >= 3:
            box(p, (0.030, 0.345, 0.060), (0.450, 0, 0.340), "gold", bevel=0.010)
            for sy in (1, -1):
                box(p, (0.410, 0.028, 0.050), (-0.030, sy * 0.282, 0.425), "gold",
                    bevel=0.008)
    if t >= 2:
        # chanfron + bridle
        box(p, (0.225, 0.165, 0.100), (0.675, 0, 0.965), barding or METAL,
            bevel=0.030, rot=(0, math.radians(6), 0), seg=2)
        if t >= 3:
            cone(p, 0.038, 0.0, 0.120, (0.710, 0, 1.065), "gold",
                 rot=(0, math.radians(-12), 0), verts=5)
    for sy in (1, -1):
        box(p, (0.500, 0.020, 0.020), (0.365, sy * 0.132, 0.842), "leatherD",
            bevel=0.005, rot=(0, math.radians(5), 0))
    box(p, (0.030, 0.200, 0.028), (0.805, 0, 0.845), "leatherD", bevel=0.006)
    _reg(coll, reg, p, "UN_%s_horse" % uid, "hip", 0.018)

    # --- front legs, registered to the two leg joints -----------------
    # Pivot is set by pose_unit (dx 0.40 / dz 0.20), so these hang from the
    # chest and the hooves land at the same ground line as the rear hooves.
    for side, jn in (("l", "leg_l"), ("r", "leg_r")):
        p = []
        sph(p, 0.095, (0, 0, 0.000), coat, scale=(1.0, 0.90, 1.15), seg=12, ring=8)
        box(p, (0.115, 0.115, 0.240), (0, 0, -0.115), coat, bevel=0.028, seg=2)
        sph(p, 0.060, (0.010, 0, -0.235), coat, seg=10, ring=8)
        box(p, (0.078, 0.082, 0.220), (0.018, 0, -0.345), coat, bevel=0.018, seg=2)
        box(p, (0.135, 0.110, 0.080), (0.025, 0, -0.455), hoof, bevel=0.014)
        _reg(coll, reg, p, "UN_%s_leg_%s" % (uid, side), jn, 0.014)

    # --- rider head (helmet by tier) ----------------------------------
    p = []
    cyl(p, 0.075, 0.100, (0, 0, 0.020), cfg["skin"], verts=10)
    sph(p, 0.210, (0, 0, 0.300), cfg["skin"], scale=(1, 1, 0.98), seg=18, ring=10)
    sph(p, 0.036, (0.204, 0, 0.245), cfg["skinD"], seg=10, ring=8)
    for sy in (1, -1):
        sph(p, 0.048, (0.202, sy * 0.078, 0.300), "eye", scale=(0.55, 1.0, 1.15),
            seg=10, ring=8)
        sph(p, 0.015, (0.226, sy * 0.070, 0.318), "white", seg=8, ring=6)
    sph(p, 0.218, (0, 0, 0.495), helm_key, scale=(1, 1, 0.68), seg=18, ring=10)
    cyl(p, 0.212, 0.036, (0, 0, 0.392), TRIM, verts=18)
    if t >= 2:
        box(p, (0.045, 0.048, 0.130), (0.205, 0, 0.320), METAL, bevel=0.012)
        for sy in (1, -1):
            box(p, (0.070, 0.038, 0.120), (0.040, sy * 0.205, 0.315), METAL,
                bevel=0.012)
    if plume:
        box(p, (0.090, 0.048, 0.190), (-0.040, 0, 0.610), plume, bevel=0.020,
            rot=(0, math.radians(-24), 0))
        if t >= 4:
            cone(p, 0.045, 0.0, 0.150, (-0.095, 0, 0.660), "crystal",
                 rot=(0, math.radians(-38), 0), verts=6)
    _reg(coll, reg, p, "UN_%s_head" % uid, "head", 0.015)

    # --- rider arms ---------------------------------------------------
    for side, jn in (("l", "arm_l"), ("r", "arm_r")):
        p = []
        sph(p, 0.085, (0, 0, 0.000), ARMOR or cloth, scale=(1.0, 1.0, 0.95),
            seg=12, ring=8)
        box(p, (0.100, 0.110, 0.240), (0, 0, -0.115), cloth2, bevel=0.022, seg=2)
        sph(p, 0.058, (0.012, 0, -0.245), cfg["skin"], seg=10, ring=8)
        if t >= 2:
            box(p, (0.085, 0.095, 0.058), (0.005, 0, -0.180), METAL, bevel=0.012)
        _reg(coll, reg, p, "UN_%s_arm_%s" % (uid, side), jn, 0.014)

    # --- lance (weapon joint) -----------------------------------------
    p = []
    cyl(p, 0.030, 0.150, (0, 0, 0.000), "leatherD", verts=8)
    T.torus(p, 0.034, 0.012, (0.010, 0, 0.055), rot=(0, math.radians(90), 0),
            maj=12, mino=5, mat=mat(TRIM))
    cyl(p, 0.026, 0.860, (0.230, 0, 0.030), lance_key, verts=8,
        rot=(0, math.radians(90), 0))
    cone(p, 0.060, 0.014, 0.085, (0.615, 0, 0.030), TRIM,
         rot=(0, math.radians(90), 0), verts=8)
    cone(p, 0.040, 0.0, 0.160, (0.725, 0, 0.030), tip_key,
         rot=(0, math.radians(90), 0), verts=6)
    if t >= 3:
        box(p, (0.160, 0.018, 0.100), (0.575, 0.055, 0.095), "red",
            bevel=0.008, rot=(0, 0, math.radians(6)))
    if t >= 4:
        sph(p, 0.040, (0.620, 0, 0.030), "crystal", seg=10, ring=8)
    _reg(coll, reg, p, "UN_%s_lance" % uid, "weapon", 0.011)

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

# cavalry: (hip_ry, hip_rz, arm_r ry, weapon ry, weapon rz, arm_l ry, head ry,
#           root dx, leg_l ry, leg_r ry)
CAV_ATK = [(2.0, 0.0, -34.0, 28.0, 2.0, -26.0, 0.0, 0.000, -3.0, 3.0),
           (-6.0, -6.0, -14.0, 34.0, 16.0, -18.0, -4.0, -0.035, 20.0, 16.0),
           (12.0, 7.0, -74.0, 62.0, -10.0, -38.0, 7.0, 0.015, -18.0, -14.0),
           (14.0, 8.0, -66.0, 58.0, -8.0, -34.0, 8.0, 0.010, -14.0, -12.0),
           (3.0, 1.0, -36.0, 30.0, 1.0, -27.0, 1.0, 0.010, -3.0, 3.0)]

# cavalry: horse folds, rider slumps, cloud takes over on frames 3-4
CAV_DEATH = [(0.000, -14.0, -5.0, -18.0, -38.0, 36.0, 6.0, -6.0),
             (-0.030, -4.0, 3.0, 8.0, -18.0, 22.0, -18.0, 16.0),
             (-0.038, 6.0, 9.0, 18.0, 2.0, 10.0, -34.0, 28.0),
             (-0.175, 12.0, 11.0, 24.0, 10.0, 6.0, -46.0, 38.0),
             (-0.235, 14.0, 11.0, 26.0, 14.0, 2.0, -52.0, 42.0)]

# wind prince: (hip_ry, hip_rz, arm_r_ry, arm_r_rx, arm_l_ry, arm_l_rx,
#               head_ry, head_rz, root_dz, root_dx)
PR_ATK = [(-4.0, -4.0, -30.0, -6.0, -24.0, 6.0, 2.0, 2.0, 0.180, 0.000),
          (-11.0, -12.0, 34.0, -16.0, 28.0, 16.0, -7.0, -6.0, 0.220, -0.020),
          (16.0, 10.0, -104.0, 10.0, -98.0, -10.0, 12.0, 8.0, 0.160, 0.050),
          (18.0, 12.0, -98.0, 12.0, -92.0, -12.0, 14.0, 9.0, 0.150, 0.060),
          (2.0, -2.0, -32.0, -4.0, -26.0, 4.0, 3.0, 1.0, 0.185, 0.010)]

# wind prince death: fall + spin, the smoke puff takes over on frames 3-4
PR_DEATH = [(0.000, 0.180, 0.0, -10.0, -35.0, 38.0, -20.0, 0.0),
            (-0.020, 0.130, -30.0, 4.0, -18.0, 24.0, 8.0, -6.0),
            (-0.060, 0.030, -75.0, 16.0, 8.0, 16.0, 18.0, -10.0),
            (-0.090, -0.020, -125.0, 24.0, 18.0, 10.0, 24.0, -14.0),
            (-0.110, -0.070, -170.0, 30.0, 24.0, 6.0, 28.0, -16.0)]

# dirizhablik (airship): (hip_ry, hip_rz) on attack
BAL_ATK = [(-2.0, -1.0), (-9.0, -5.0), (11.0, 7.0), (9.0, 6.0), (1.0, 0.0)]
# dirizhablik death: (root_rz, root_dz, hip_ry, hip_rz)
BAL_DEATH = [(0.0, 0.120, 0.0, 0.0),
             (-14.0, 0.060, 9.0, -4.0),
             (-38.0, -0.010, 22.0, -8.0),
             (-70.0, -0.090, 38.0, -12.0),
             (-100.0, -0.160, 52.0, -16.0)]


def pose_prince(rig, anim, frame):
    P = {}

    def R(j, rx=0.0, ry=0.0, rz=0.0):
        P.setdefault(j, {})["r"] = (rx, ry, rz)

    def D(j, dx=0.0, dy=0.0, dz=0.0):
        P.setdefault(j, {})["d"] = (dx, dy, dz)

    hover = 0.180
    if anim == "idle":
        D("root", dz=hover + (0.036 if frame else 0.0))
        R("hip", ry=-2.0 + (1.6 if frame else 0.0))
        R("head", ry=1.0, rz=(3.0 if frame else -2.0))
        R("arm_l", ry=-7.0, rx=(-11.0 if frame else -4.0))
        R("arm_r", ry=-7.0, rx=(11.0 if frame else 4.0))
        R("leg_l", ry=-7.0, rz=(3.0 if frame else -2.0))
        R("leg_r", ry=7.0, rz=(-3.0 if frame else 2.0))
    elif anim == "walk":
        ph = 2.0 * math.pi * frame / 4.0
        s = math.sin(ph)
        D("root", dx=0.020, dz=hover + 0.050 * abs(math.cos(ph)))
        R("hip", ry=14.0, rz=4.0 * s)
        R("head", ry=-8.0, rz=-3.0 * s)
        R("arm_l", ry=-26.0 - 6.0 * s, rx=-7.0)
        R("arm_r", ry=-26.0 + 6.0 * s, rx=7.0)
        R("leg_l", ry=20.0 + 8.0 * s, rz=2.0)
        R("leg_r", ry=20.0 - 8.0 * s, rz=-2.0)
    elif anim == "attack":
        hy, hz, ar, arx, al, alx, hd, hrz, dz, dx = PR_ATK[frame]
        R("hip", ry=hy, rz=hz)
        R("head", ry=hd, rz=hrz)
        R("arm_r", ry=ar, rx=arx)
        R("arm_l", ry=al, rx=alx)
        D("root", dx=dx, dz=dz)
        R("leg_l", ry=-10.0 + 6.0 * frame, rz=3.0)
        R("leg_r", ry=10.0 - 6.0 * frame, rz=-3.0)
    elif anim == "death":
        dx, dz, spin, hy, al, ar, hd, hz = PR_DEATH[frame]
        D("root", dx=dx, dz=dz)
        R("root", rz=spin)
        R("hip", ry=hy, rz=hz)
        R("head", ry=hd, rz=hz * 0.5)
        R("arm_l", ry=-20.0 + frame * 10.0, rx=al)
        R("arm_r", ry=20.0 - frame * 10.0, rx=ar)
        R("leg_l", ry=-12.0 + frame * 6.0, rz=4.0)
        R("leg_r", ry=12.0 - frame * 6.0, rz=-4.0)
    return P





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
    cav = kind == "cavalry"
    hover = 0.42 if flier else 0.0
    if kind == "dirizhablik":
        hover = 0.0
        # side propellers ride the arm joints; they spin with rx
        D("arm_l", dy=0.440, dz=0.400)
        D("arm_r", dy=-0.440, dz=0.400)
        spin = {"idle": 24.0, "walk": 92.0, "attack": 74.0, "death": 58.0}[anim] * frame
        R("arm_l", rx=spin)
        R("arm_r", rx=spin)

    # The cavalry rig reuses the humanoid joints for a mounted silhouette:
    # horse forelegs -> leg_l/leg_r, rider -> head/arms, lance -> weapon.
    if cav:
        D("leg_l", dx=0.400, dy=0.060, dz=0.200)
        D("leg_r", dx=0.400, dy=-0.060, dz=0.200)
        D("head", dz=0.500)
        D("arm_l", dz=0.620)
        D("arm_r", dz=0.620)

    if anim == "idle":
        bob = 0.016 if frame else 0.0
        if flier:
            D("root", dz=hover + 0.035 * (1 if frame else 0))
            R("hip", ry=-2.0 + (2.0 if frame else 0.0))
            R("head", ry=1.0, rz=(3.0 if frame else -2.0))
            R("arm_l", rx=-16.0 if frame else -8.0)
            R("arm_r", rx=16.0 if frame else 8.0)
        elif kind == "dirizhablik":
            D("root", dz=0.120 + (0.030 if frame else -0.010))
            R("hip", ry=1.0, rz=(1.5 if frame else -1.0))
        elif cav:
            D("hip", dz=0.014 if frame else 0.0)
            R("hip", ry=1.6)
            R("head", ry=-(2.0 if frame else 0.0), rz=(2.5 if frame else -1.0))
            R("arm_l", ry=-26.0 + (2.0 if frame else 0.0), rx=2.0)
            R("arm_r", ry=-34.0 + (3.0 if frame else 0.0), rx=-2.0)
            R("weapon", ry=28.0 + (2.0 if frame else 0.0), rz=2.0)
            R("leg_l", ry=(5.0 if frame else -3.0))
            R("leg_r", ry=(-3.0 if frame else 5.0))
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
        elif kind == "dirizhablik":
            D("root", dz=0.120 + 0.020 + 0.045 * math.sin(ph))
            R("hip", ry=7.0, rz=2.5 * s)
        elif cav:
            D("hip", dz=0.040 * abs(math.cos(ph)))
            R("hip", ry=2.5, rz=2.5 * s)
            R("head", ry=-2.0, rz=-1.5 * s)
            R("leg_l", ry=26.0 * s)
            R("leg_r", ry=-26.0 * s)
            R("arm_l", ry=-26.0 - 3.0 * s)
            R("arm_r", ry=-34.0 + 5.0 * s)
            R("weapon", ry=28.0)
        else:
            R("hip", ry=5.0, rz=6.0 * s)
            D("hip", dz=bob)
            R("head", ry=-4.0, rz=-4.0 * s)
            R("leg_l", ry=30.0 * s)
            R("leg_r", ry=-30.0 * s)
            R("arm_l", ry=-22.0 * s, rx=3.0)
            R("arm_r", ry=-22.0 + 14.0 * s, rx=-3.0)
            R("weapon", ry=18.0 - 8.0 * s)

    elif anim == "attack" and kind == "dirizhablik":
        # 0 hover, 1 pitch up / bay opens, 2-4 bombs release and fall
        hy, hz = BAL_ATK[frame]
        R("hip", ry=hy, rz=hz)
        D("root", dz=[0.140, 0.150, 0.120, 0.110, 0.100][frame])
        D("leg_r", dz=-[0.000, 0.020, 0.160, 0.340, 0.550][frame])
        R("leg_r", rx=[0.0, 0.0, 8.0, 16.0, 26.0][frame])

    elif anim == "attack" and cav:
        # 0 ready, 1 the horse gathers / lance is drawn back, 2 thrust,
        # 3 ride-through, 4 recover.
        hy, hz, ar, wr, wrz, al, hd, dx, ll, lr = CAV_ATK[frame]
        R("hip", ry=hy, rz=hz)
        R("head", ry=hd, rz=-hz * 0.4)
        R("arm_r", ry=ar, rx=-6.0)
        R("weapon", ry=wr, rz=wrz)
        R("arm_l", ry=al, rx=8.0)
        R("leg_l", ry=ll)
        R("leg_r", ry=lr)
        D("root", dx=dx, dz=-0.012 if frame in (1, 2, 3) else 0.0)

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
        if not flier:
            R("leg_l", ry=14.0 if frame in (2, 3) else -8.0)
            R("leg_r", ry=-14.0 if frame in (2, 3) else 8.0)

    elif anim == "death":
        if kind == "dirizhablik":
            rz_, dz, hy, hz = BAL_DEATH[frame]
            D("root", dz=dz)
            R("root", rz=rz_)
            R("hip", ry=hy, rz=hz)
        elif cav:
            rz_, hy, hz, hd, al, ar, ll, lr = CAV_DEATH[frame]
            D("root", dz=rz_)
            R("hip", ry=hy, rz=hz)
            R("head", ry=hd, rz=hz * 0.4)
            R("arm_l", ry=al, rx=10.0)
            R("arm_r", ry=ar, rx=-10.0)
            R("weapon", ry=20.0 if frame > 1 else 0.0, rz=8.0)
            R("leg_l", ry=ll)
            R("leg_r", ry=lr)
        else:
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
        if kind == "dirizhablik":
            return build_dirizhablik(uid, tier, coll)
        if kind == "prince":
            return build_prince(uid, tier, coll)
        if kind == "cavalry":
            return build_cavalry(uid, tier, coll)
        return build_humanoid(uid, tier, coll)
    return build


for _uid in SPEC:
    U.BUILDERS[_uid] = _bind(_uid)
    U.ANIMS_BY_UNIT[_uid] = {"idle": 2, "walk": 4, "attack": 5, "death": 5}
    U.POSERS[_uid] = pose_prince if _uid == "prince" else pose_unit
    U.ORTHO[_uid] = SPEC[_uid]["ortho"]
    if SPEC[_uid]["kind"] == "flyer":
        U.FX_FN[_uid] = fx_sky_serpent
    elif _uid == "prince":
        U.FX_FN[_uid] = fx_prince
    elif _uid == "dirizhablik":
        U.FX_FN[_uid] = fx_dirizhablik

# camera framing height for the floating units
U.TARGET_Z["prince"] = 0.845
U.TARGET_Z["dirizhablik"] = 1.170



