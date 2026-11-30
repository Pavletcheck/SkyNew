"""
SkyNew palisade wall — 1x1 tile, 10 levels x 16 join orientations.

Cell convention: +x = east (screen right-down), +y = south (screen left-down),
-x = west, -y = north.

    single       no joins
    end_px/nx/py/ny          one join
    straight_x   -x +x        straight_y   -y +y
    corner_pp/pn/np/nn       two joins
    tee_xpy/xny/ypx/ynx      three joins
    cross        all four edges

Join rule: every rail stops exactly on the edge midpoint (x = +/-0.5 or y =
+/-0.5) at a fixed height and section, and no post stands on an edge, so any two
neighbouring tiles join without a seam, in any orientation combination.
Post tops sit 46..54 game px above the ground at 64 px per tile.

Usage (inside Blender):
    import wall_model; wall_model.build(5, "corner_pp", coll)
"""

import bpy
import math

import template_scene as T

FORM_DIRS = {
    "single": [],
    # one-arm ends
    "end_px": ["+x"], "end_nx": ["-x"], "end_py": ["+y"], "end_ny": ["-y"],
    # straights
    "straight_x": ["-x", "+x"], "straight_y": ["-y", "+y"],
    # corners
    "corner_pp": ["+x", "+y"], "corner_pn": ["+x", "-y"],
    "corner_np": ["-x", "+y"], "corner_nn": ["-x", "-y"],
    # tees
    "tee_xpy": ["-x", "+x", "+y"], "tee_xny": ["-x", "+x", "-y"],
    "tee_ypx": ["-y", "+y", "+x"], "tee_ynx": ["-y", "+y", "-x"],
    # four-way
    "cross": ["-x", "+x", "-y", "+y"],
}

# legacy names from the first drop -> new canonical name
FORM_ALIASES = {
    "end": "end_px",
    "straight": "straight_x",
    "corner": "corner_pp",
    "tee": "tee_xpy",
    "end_y": "end_py",
}

POST_R = 0.079          # stake radius (design units)
POST_T = (0.100, 0.270, 0.440)   # stake offsets along a half-run (even rhythm across joins)
RAIL_Z = (0.52, 1.00)
RAIL_OFF = 0.088        # rails sit on the camera-facing (+X/+Y) side of the stakes
RAIL_W = 0.058


def _dirs(form, override=None):
    return list(override) if override else list(FORM_DIRS[form])


def wall_config(level):
    lv = level
    cfg = {
        "level": lv,
        "post": "wood", "post_d": "woodD",
        "rail": "woodD", "rail_d": "woodDD",
        "metal": "iron", "metal_d": "ironD", "metal_l": "ironL",
        "accent": "iron", "accent_l": "ironL",
        "stone": False, "gold": False, "elite": False,
        "height": 1.20 + 0.013 * lv,   # total art height 49.5..53.7 game px
        "r": POST_R,
    }
    if lv >= 2:
        cfg.update(accent="ironL")
    if lv >= 3:
        cfg.update(post="woodD", post_d="woodDD", rail="woodD", metal="ironD")
    if lv >= 4:
        cfg.update(stone=True, post="wood", post_d="woodD")
    if lv >= 5:
        cfg.update(metal="steel", metal_l="steelL", accent="steelL", rail="woodD")
    if lv >= 6:
        cfg.update(post="wood", post_d="woodDD", rail="woodDD", metal="gun",
                   accent="steelL")
    if lv >= 7:
        cfg.update(accent="bronze", accent_l="goldD", rail="woodDD")
    if lv >= 8:
        cfg.update(gold=True, accent="gold", accent_l="goldL")
    if lv >= 9:
        cfg.update(post="woodD", rail="bronzeD", metal="goldD", accent="goldL")
    if lv >= 10:
        cfg.update(post="obsidian", post_d="obsidianD", rail="obsidianD",
                   metal="goldD", accent="crystal", accent_l="crystalL",
                   elite=True)
    return cfg


def _vec(d):
    return {"+x": (1, 0), "-x": (-1, 0), "+y": (0, 1), "-y": (0, -1)}[d]


def _post(parts, x, y, h, cfg, scale=1.0, tilt=0.0, crystal=False):
    r = cfg["r"] * scale
    # stake body (slightly tapered capsule look: shaft + a wider collar near the top)
    T.cyl(parts, r, h, (x, y, h / 2 + 0.02), rot=(0, 0, tilt), verts=8,
          mat=cfg["post"], bevel=0.012)
    T.cyl(parts, r * 1.06, 0.075, (x, y, h * 0.80), rot=(0, 0, tilt), verts=8,
          mat=cfg["post"], bevel=0.008)
    # hand-cut tip
    if cfg["elite"] and crystal:
        T.torus(parts, r * 0.95, r * 0.26, (x, y, h + 0.03), maj=10, mino=5,
                mat=cfg["accent"])
        T.cone(parts, r * 0.78, 0.0, 0.24, (x, y, h + 0.13), verts=5, mat="crystal")
        T.ico(parts, r * 0.26, (x, y, h + 0.20), sub=1, mat="crystalL")
    else:
        T.cone(parts, r * 1.04, r * 0.26, 0.165, (x, y, h + 0.105), verts=8,
               mat=cfg["post_d"])
        if cfg["gold"]:
            T.torus(parts, r * 0.74, r * 0.22, (x, y, h + 0.175), maj=10, mino=5,
                    mat=cfg["accent"])
            T.ico(parts, r * 0.36, (x, y, h + 0.225), sub=1, mat=cfg["accent_l"])
    # iron band + nail on the camera side
    if cfg["level"] >= 3:
        T.torus(parts, r * 1.02, r * 0.18, (x, y, h * 0.38), maj=10, mino=5,
                mat=cfg["metal_d"])
    if cfg["level"] >= 5:
        T.ico(parts, r * 0.22, (x - r * 0.85, y - r * 0.85, h * 0.62), sub=1,
              mat=cfg["metal_l"])


def build(level, form, coll, dirs=None):
    cfg = wall_config(level)
    T.build_materials([
        "wood", "woodL", "woodD", "woodDD", "iron", "ironD", "ironL",
        "steel", "steelD", "steelL", "gun", "gunD", "gunL",
        "gold", "goldL", "goldD", "bronze", "bronzeD",
        "stone", "stoneM", "stoneD", "stoneL",
        "obsidian", "obsidianD", "obsidianL", "crystal", "crystalD", "crystalL",
    ])
    T.MAT["crystal"] = T.toon("crystal", bands=(0.86, 1.02, 1.30), stops=(0.24, 0.55))
    T.MAT["crystalL"] = T.flat("crystalL")
    T.MAT["crystalD"] = T.toon("crystalD", bands=(0.72, 0.95, 1.15))

    dirs = _dirs(form, dirs)
    parts = []
    h = cfg["height"]

    # stone footing along the run
    if cfg["stone"] and dirs:
        for d in dirs:
            dx, dy = _vec(d)
            T.cube(parts, (0.56 if dy == 0 else 0.205, 0.205 if dy == 0 else 0.56, 0.115),
                   (dx * 0.25, dy * 0.25, 0.0575), bevel=0.016, mat="stoneD")
            T.cube(parts, (0.545 if dy == 0 else 0.155, 0.155 if dy == 0 else 0.545, 0.032),
                   (dx * 0.25, dy * 0.25, 0.130), bevel=0.010, mat="stoneM")

    # rails on the camera side (-X / -Y faces)
    for d in dirs:
        dx, dy = _vec(d)
        for rz in RAIL_Z:
            if dy == 0:
                T.cube(parts, (0.560, RAIL_W, RAIL_W), (dx * 0.25, RAIL_OFF, rz),
                       bevel=0.012, mat=cfg["rail"])
            else:
                T.cube(parts, (RAIL_W, 0.560, RAIL_W), (RAIL_OFF, dy * 0.25, rz),
                       bevel=0.012, mat=cfg["rail"])
        # strap where the rail crosses the tile edge
        if cfg["level"] >= 2:
            for rz in RAIL_Z:
                if dy == 0:
                    T.cube(parts, (0.055, RAIL_W + 0.018, RAIL_W + 0.018),
                           (dx * 0.478, RAIL_OFF, rz), bevel=0.008, mat=cfg["metal"])
                else:
                    T.cube(parts, (RAIL_W + 0.018, 0.055, RAIL_W + 0.018),
                           (RAIL_OFF, dy * 0.478, rz), bevel=0.008, mat=cfg["metal"])

    # stakes
    if dirs:
        _post(parts, 0, 0, h + 0.075, cfg,
              scale=1.22 if len(dirs) >= 2 else 1.14,
              crystal=cfg["elite"])
        for d in dirs:
            dx, dy = _vec(d)
            for i, t in enumerate(POST_T):
                hh = h - 0.020 + (0.030 if i % 2 else 0.0)
                _post(parts, dx * t, dy * t, hh, cfg, tilt=(i - 1) * 0.05)
    else:
        for i, x in enumerate((-0.165, 0.0, 0.165)):
            _post(parts, x, 0.0, h + (0.03 if i == 1 else 0.0), cfg, scale=1.06,
                  tilt=(i - 1) * 0.08, crystal=(cfg["elite"] and i == 1))
        for rz in RAIL_Z:
            T.cube(parts, (0.40, RAIL_W, RAIL_W), (0, RAIL_OFF, rz), bevel=0.012,
                   mat=cfg["rail"])

    # extra centre detail on the heavy joins
    if len(dirs) >= 3 and cfg["level"] >= 4:
        T.torus(parts, 0.105, 0.022, (0, 0, h * 0.58), rot=(math.pi / 2, 0, 0), maj=14,
                mino=6, mat=cfg["accent"])

    obj = T.join(parts, "SNW_%s" % form)
    T.origin_to_world(obj)
    T.outline_of(coll, obj, 0.028)
    # art height in game px at 64 px per tile (sprite scale 164.56 px/tile)
    art_h = (h + 0.19) * 0.78 * 116.4 * (64.0 / 164.56)
    return {"obj": obj, "height_px": round(art_h, 1), "cfg": cfg}
