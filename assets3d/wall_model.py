"""
SkyNew palisade wall — 1x1 tile, 10 levels x 16 join orientations.

Low, heavy fence (not a full-height palisade): ~24-26 game px at 64 px/tile,
two rows of thick stakes under one wide top beam. Levels swap material tiers:
    1-2   timber               3-5   stone
    6-8   iron / steel         9-10  obsidian + crystal (glow)
Cell convention: +x = east (screen right-down), +y = south (screen left-down).

    single       no joins
    end_px/nx/py/ny          one join
    straight_x   -x +x        straight_y   -y +y
    corner_pp/pn/np/nn       two joins
    tee_xpy/xny/ypx/ynx      three joins
    cross        all four edges

Join rule: the top beam stops on the edge midpoint (x = +/-0.5 or y = +/-0.5)
with a fixed section and ~1 px overlap, no stake stands on an edge, so any two
neighbouring tiles join without a seam in any combination.

Usage: wall_model.build(5, "corner_pp", coll)
"""

import bpy
import math

import template_scene as T

FORM_DIRS = {
    "single": [],
    "end_px": ["+x"], "end_nx": ["-x"], "end_py": ["+y"], "end_ny": ["-y"],
    "straight_x": ["-x", "+x"], "straight_y": ["-y", "+y"],
    "corner_pp": ["+x", "+y"], "corner_pn": ["+x", "-y"],
    "corner_np": ["-x", "+y"], "corner_nn": ["-x", "-y"],
    "tee_xpy": ["-x", "+x", "+y"], "tee_xny": ["-x", "+x", "-y"],
    "tee_ypx": ["-y", "+y", "+x"], "tee_ynx": ["-y", "+y", "-x"],
    "cross": ["-x", "+x", "-y", "+y"],
}

FORM_ALIASES = {
    "end": "end_px",
    "straight": "straight_x",
    "corner": "corner_pp",
    "tee": "tee_xpy",
    "end_y": "end_py",
}

POST_R = 0.100          # thick stake
ROW_OFF = 0.105         # two rows of stakes
POST_T = (0.145, 0.345)  # stake offsets along a half-run
BEAM_Z_OFF = -0.070     # beam centre relative to the stake tops
BEAM_H = 0.140
BEAM_W = 0.300


def _dirs(form, override=None):
    return list(override) if override else list(FORM_DIRS[form])


def wall_config(level):
    lv = level
    cfg = {
        "level": lv,
        "height": 0.575 + 0.008 * lv,
        "r": POST_R,
        "tier": 0,
    }
    if lv <= 2:
        cfg.update(post="wood", post_d="woodD", beam="woodD", beam_d="woodDD",
                   cap="woodD", cap_l="woodL", band="ironD", band_l="ironL",
                   accent="iron", accent_l="ironL")
    elif lv <= 5:
        cfg.update(tier=1, post="stoneD", post_d="stoneM", beam="stoneM",
                   beam_d="stoneD", cap="stoneM", cap_l="stone", band="stoneD",
                   band_l="stoneL", accent="stoneL", accent_l="stoneL")
    elif lv <= 8:
        cfg.update(tier=2, post="iron", post_d="ironD", beam="gun", beam_d="gunD",
                   cap="steelL", cap_l="steel", band="ironD", band_l="steelL",
                   accent="goldD", accent_l="gold")
    else:
        cfg.update(tier=3, post="obsidian", post_d="obsidianD", beam="obsidianD",
                   beam_d="obsidian", cap="crystal", cap_l="crystalL",
                   band="bronzeD", band_l="goldL", accent="crystal",
                   accent_l="crystalL")
    return cfg


def _vec(d):
    return {"+x": (1, 0), "-x": (-1, 0), "+y": (0, 1), "-y": (0, -1)}[d]


def _stake(parts, x, y, h, cfg, scale=1.0, tilt=0.0):
    r = cfg["r"] * scale
    T.cyl(parts, r, h, (x, y, h / 2 + 0.01), rot=(0, 0, tilt), verts=8,
          mat=cfg["post"], bevel=0.014)
    # squared-off collar for the stone / metal tiers
    if cfg["tier"] >= 1:
        T.cyl(parts, r * 1.12, 0.055, (x, y, h * 0.72), verts=8, mat=cfg["post_d"],
              bevel=0.008)
    # cap
    if cfg["tier"] == 3:
        T.torus(parts, r * 0.96, r * 0.22, (x, y, h + 0.008), maj=10, mino=5,
                mat=cfg["accent"])
        T.cone(parts, r * 0.72, 0.0, 0.16, (x, y, h + 0.09), verts=5, mat="crystal")
        T.ico(parts, r * 0.24, (x, y, h + 0.16), sub=1, mat="crystalL")
    elif cfg["tier"] == 2:
        T.cyl(parts, r * 1.10, 0.035, (x, y, h + 0.015), verts=8, mat=cfg["cap"],
              bevel=0.006)
        T.ico(parts, r * 0.42, (x, y, h + 0.055), sub=1, mat=cfg["cap_l"])
    elif cfg["tier"] == 1:
        T.cone(parts, r * 0.92, r * 0.50, 0.060, (x, y, h + 0.035), verts=8,
               mat=cfg["cap"])
    else:
        T.cone(parts, r * 0.95, 0.0, 0.080, (x, y, h + 0.05), verts=8, mat=cfg["cap"])
    # band + nail
    if cfg["tier"] >= 2:
        T.torus(parts, r * 1.02, r * 0.16, (x, y, h * 0.42), maj=10, mino=5,
                mat=cfg["band"])
    if cfg["tier"] == 0 and cfg["level"] >= 2:
        T.ico(parts, r * 0.18, (x - r * 0.8, y, h * 0.62), sub=1, mat=cfg["band_l"])


def build(level, form, coll, dirs=None):
    cfg = wall_config(level)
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
    T.MAT["crystalD"] = T.toon("crystalD", bands=(0.72, 0.95, 1.15))

    dirs = _dirs(form, dirs)
    parts = []
    h = cfg["height"]
    beam_z = h + BEAM_Z_OFF

    # footing + wide top beam along each joined arm (these carry the join)
    for d in dirs:
        dx, dy = _vec(d)
        if dy == 0:
            T.cube(parts, (0.56, BEAM_W, 0.075), (dx * 0.25, 0, 0.0375),
                   bevel=0.012, mat=cfg["beam_d"])
            T.cube(parts, (0.56, BEAM_W, BEAM_H), (dx * 0.25, 0, beam_z),
                   bevel=0.018, mat=cfg["beam"])
            # metal straps where the beam crosses the cell edge
            if cfg["tier"] >= 2:
                T.cube(parts, (0.06, BEAM_W + 0.016, BEAM_H + 0.016),
                       (dx * 0.505, 0, beam_z), bevel=0.008, mat=cfg["band"])
        else:
            T.cube(parts, (BEAM_W, 0.56, 0.075), (0, dy * 0.25, 0.0375),
                   bevel=0.012, mat=cfg["beam_d"])
            T.cube(parts, (BEAM_W, 0.56, BEAM_H), (0, dy * 0.25, beam_z),
                   bevel=0.018, mat=cfg["beam"])
            if cfg["tier"] >= 2:
                T.cube(parts, (BEAM_W + 0.016, 0.06, BEAM_H + 0.016),
                       (0, dy * 0.505, beam_z), bevel=0.008, mat=cfg["band"])

    # two rows of thick stakes per arm + the corner post
    if dirs:
        _stake(parts, 0, 0, h + 0.035, cfg, scale=1.28)
        for d in dirs:
            dx, dy = _vec(d)
            for t in POST_T:
                for side in (-1, 1):
                    ox = 0 if dy == 0 else side * ROW_OFF
                    oy = 0 if dy == 0 else 0
                    if dy == 0:
                        ox, oy = 0, side * ROW_OFF
                    _stake(parts, dx * t + ox, dy * t + oy, h, cfg,
                           tilt=(t - 0.25) * 0.20)
    else:
        for i, x in enumerate((-0.20, 0.0, 0.20)):
            for side in (-1, 1):
                _stake(parts, x, side * ROW_OFF, h + (0.02 if i == 1 else 0.0),
                       cfg, scale=1.05 if i == 1 else 1.0)
        T.cube(parts, (0.52, BEAM_W, BEAM_H), (0, 0, beam_z), bevel=0.018,
               mat=cfg["beam"])
        T.cube(parts, (0.52, BEAM_W, 0.075), (0, 0, 0.0375), bevel=0.012,
               mat=cfg["beam_d"])

    # crystal glow line on the elite tier
    if cfg["tier"] == 3 and dirs:
        for d in dirs:
            dx, dy = _vec(d)
            if dy == 0:
                T.cube(parts, (0.50, 0.035, 0.028), (dx * 0.25, 0, beam_z + 0.01),
                       bevel=0.004, mat="crystalL")
            else:
                T.cube(parts, (0.035, 0.50, 0.028), (0, dy * 0.25, beam_z + 0.01),
                       bevel=0.004, mat="crystalL")

    obj = T.join(parts, "SNW_%s" % form)
    T.origin_to_world(obj)
    T.outline_of(coll, obj, 0.026)
    art_h = (h + 0.12) * 0.78 * 116.4 * (64.0 / 164.56)
    return {"obj": obj, "height_px": round(art_h, 1), "cfg": cfg}
