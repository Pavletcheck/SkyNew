"""SkyNew holiday tree — festive 3D asset rendered in Blender (EEVEE, toon style).

Standalone source for the New Year village tree (not a building, not in manifest
`levels`): multi-tier pine with soft snow icing, colorful ornaments, a golden
star topper and a spiral garland with bulbs.

Usage (headless, same Blender 5.x as the rest of assets3d):

    blender -b --factory-startup --python assets3d/tree_model.py

Outputs:
    assets3d/_raw/holiday_tree/tree_base.png   raw RGBA render 560x744 (4x of 140x186)
    assets3d/_raw/holiday_tree/meta.json       canvas/anchor/bulb+star screen positions
    assets3d/holiday_tree/tree_scene.blend     saved source scene (compressed)

Then `python assets3d/tools/encode_tree.py` adds the soft ground shadow, builds the
glow overlay frames (static calm + 8 looping phases) and writes WebP files + manifest.

Safety: everything lives in its own collection `SkyNew_HolidayTree`; the script is
meant for `--factory-startup` headless runs and never saves over a user's scene
except its own `tree_scene.blend`.
"""

import bpy
import bmesh
import json
import math
import os
import sys
import time
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(HERE, "_template"))
sys.path.insert(0, HERE)
import template_scene as T  # noqa: E402

TAU = math.pi * 2.0

# ---------------------------------------------------------------- canvas / camera
# 560x744 = 4x the procedural sprite box (140x186); anchor (base) at (280, 680),
# exactly TREE_BASE_X*4 / TREE_BASE_Y*4 so the game can draw the image into the
# very same rect (px - 70, py - 170, 140, 186).
W, H = 560, 744
BASE_X, BASE_Y = 280, 680
PPU = 312.0                       # pixels per world unit
ORTHO = H / PPU                   # 2.289
ELEV_DEG = math.degrees(math.asin(40.0 / 64.0))   # 38.682 — same iso tilt as buildings
AZIM_DEG = 45.0

AZ = math.radians(AZIM_DEG)
EL = math.radians(ELEV_DEG)
CAM_DIR = Vector((math.cos(EL) * math.cos(AZ), math.cos(EL) * math.sin(AZ), math.sin(EL)))
CAM_UP = Vector((-math.sin(EL) * math.cos(AZ), -math.sin(EL) * math.sin(AZ), math.cos(EL)))
CAM_RIGHT = Vector((-math.sin(AZ), math.cos(AZ), 0.0))
CAM_TARGET = CAM_UP * ((BASE_Y - H * 0.5) / PPU)

COLL_NAME = "SkyNew_HolidayTree"
RAW_DIR = os.path.join(HERE, "_raw", "holiday_tree")
OUT_DIR = os.path.join(HERE, "holiday_tree")

PALETTE = {
    "pineA": "#358a58", "pineB": "#2f7d4f", "pineHi": "#4da36c",
    "snow": "#eef7ff",
    "wood": "#6b4a2e", "woodD": "#4a301c", "woodL": "#8a623c",
    "gold": "#ffd257", "goldL": "#fff3bf", "goldD": "#c8901f",
    "wire": "#b07a3c", "wireD": "#7a4a22",
    "orn_pink": "#ff6b8a", "orn_cyan": "#7fd8ff", "orn_violet": "#b48cff",
    "orn_green": "#8dff9e", "orn_gold": "#ffd257", "orn_red": "#ff5f6d",
    "white": "#ffffff",
    "ol": "#2b2338",
}
T.HEX.update(PALETTE)

ORN_COLORS = ["orn_pink", "orn_cyan", "orn_gold", "orn_violet", "orn_green"]
BULB_COLORS = ["gold", "orn_pink", "orn_cyan", "orn_green", "orn_violet", "orn_red"]

# tiers bottom -> top: zb (rim), zt (apex), R (base radius), L (lobe count), ph (phase)
TIERS = [
    {"zb": 0.80, "zt": 1.42, "R": 0.600, "L": 9, "ph": 0.35},
    {"zb": 1.10, "zt": 1.70, "R": 0.505, "L": 9, "ph": 1.10},
    {"zb": 1.38, "zt": 1.95, "R": 0.400, "L": 8, "ph": 0.20},
    {"zb": 1.64, "zt": 2.16, "R": 0.295, "L": 8, "ph": 0.85},
    {"zb": 1.88, "zt": 2.32, "R": 0.200, "L": 7, "ph": 0.45},
]
SCALLOP = 0.078
DROOP = 0.034
STAR_CENTER = Vector((0.0, 0.0, 2.43))
STAR_R = 0.200


# ---------------------------------------------------------------- profile helpers
def surface_r(t, th, tr):
    tt = max(0.0, min(1.0, t))
    lobe = math.cos(tr["L"] * th + tr["ph"])
    return tr["R"] * (tt ** 0.95) * (1.0 + SCALLOP * lobe * min(1.0, tt * 1.15))


def surface_z(t, th, tr):
    tt = max(0.0, min(1.0, t))
    lobe = 0.5 + 0.5 * math.cos(tr["L"] * th + tr["ph"])
    droop = DROOP * max(0.0, (tt - 0.80) / 0.20) * lobe
    return tr["zt"] - (tr["zt"] - tr["zb"]) * tt - droop


def tier_t_at_z(tr, z):
    return (tr["zt"] - z) / (tr["zt"] - tr["zb"])


def outer_r(z, th):
    """Outer envelope of the pine + snow at height z; includes the overhanging rim
    zone just below each tier (the snow lip droops there)."""
    best = 0.0
    for tr in TIERS:
        if z > tr["zt"] or z < tr["zb"] - 0.095:
            continue
        t = (tr["zt"] - z) / (tr["zt"] - tr["zb"])
        if t <= 1.0:
            r = surface_r(t, th, tr)
            if t >= 0.68:
                r += 0.042 * min(1.0, (t - 0.68) / 0.20)
        else:
            # below the rim: snow lip first, then taper inward so the wire drops to the next tier
            drop = max(0.0, 1.0 - (t - 1.0) * (tr["zt"] - tr["zb"]) / 0.095)
            r = surface_r(1.0, th, tr) + 0.046 * drop
        best = max(best, r)
    if best <= 0.0:
        tr = TIERS[-1]
        best = surface_r(tier_t_at_z(tr, z), th, tr)
    return best


# ---------------------------------------------------------------- mesh helpers
def activate(ob):
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


def new_mesh(parts, verts, faces, mat, name):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.validate()
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(T.MAT[mat] if isinstance(mat, str) else mat)
    parts.append(ob)
    return ob


def recalc_normals(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()


def smooth_faces(ob, flag=True):
    for p in ob.data.polygons:
        p.use_smooth = flag


def ring_tube(verts, faces, rings, segs, apex_top=None, apex_bot=None):
    """rings: list of list[(x,y,z)] each of length segs; faces quads between rings."""
    base = len(verts)
    for ring in rings:
        verts.extend(ring)
    nr = len(rings)
    for r in range(nr - 1):
        for s in range(segs):
            s2 = (s + 1) % segs
            a = base + r * segs + s
            b = base + r * segs + s2
            c = base + (r + 1) * segs + s2
            d = base + (r + 1) * segs + s
            faces.append((a, b, c, d))
    if apex_top is not None:
        ai = len(verts)
        verts.append(apex_top)
        for s in range(segs):
            s2 = (s + 1) % segs
            faces.append((ai, base + s2, base + s))
    if apex_bot is not None:
        bi = len(verts)
        verts.append(apex_bot)
        last = base + (nr - 1) * segs
        for s in range(segs):
            s2 = (s + 1) % segs
            faces.append((bi, last + s, last + s2))
    return base, nr


# ---------------------------------------------------------------- geometry parts
def build_tier(parts, idx, tr):
    segs = tr["L"] * 6
    mat = "pineA" if idx % 2 == 0 else "pineB"
    ths = [TAU * i / segs for i in range(segs)]
    ts = [0.10, 0.24, 0.40, 0.57, 0.73, 0.87, 1.0]
    verts, faces = [], []
    rings = []
    for t in ts:
        rings.append([(surface_r(t, th, tr) * math.cos(th),
                       surface_r(t, th, tr) * math.sin(th),
                       surface_z(t, th, tr)) for th in ths])
    # inner closing rings (hidden inside the tier) make a closed solid for hull outline
    rim = [(surface_r(1.0, th, tr), surface_z(1.0, th, tr)) for th in ths]
    rings.append([(max(0.02, r * 0.78) * math.cos(th), max(0.02, r * 0.78) * math.sin(th), z + 0.09)
                  for (r, z), th in zip(rim, ths)])
    rings.append([(max(0.015, r * 0.30) * math.cos(th), max(0.015, r * 0.30) * math.sin(th), z + 0.045)
                  for (r, z), th in zip(rim, ths)])
    ring_tube(verts, faces, rings, segs,
              apex_top=(0.0, 0.0, tr["zt"]),
              apex_bot=(0.0, 0.0, tr["zb"] + 0.30))
    ob = new_mesh(parts, verts, faces, mat, "tier%d" % idx)
    recalc_normals(ob)
    return ob


def build_snow(parts, idx, tr):
    segs = tr["L"] * 6
    ths = [TAU * i / segs for i in range(segs)]
    verts, faces = [], []
    rings = []
    profile = [(0.00, 0.003, 0.000), (0.28, 0.019, 0.000), (0.58, 0.031, 0.000),
               (0.84, 0.036, 0.003), (1.00, 0.036, -0.006)]
    for th in ths:
        lobe = 0.5 + 0.5 * math.cos(tr["L"] * th + tr["ph"])
        ripple = 0.5 + 0.5 * math.cos(tr["L"] * 2.0 * th + tr["ph"] * 1.7 + 0.6)
        t0 = 0.905 - 0.055 * lobe - 0.022 * ripple
        r_rim = surface_r(1.0, th, tr)
        z_rim = surface_z(1.0, th, tr)
        col = []
        for (u, dr, dz) in profile:
            t = t0 + (1.0 - t0) * u
            r = surface_r(t, th, tr) + dr
            z = surface_z(t, th, tr) + dz
            col.append((r, z))
        # rounded icing lip then hidden inner underside
        col.append((r_rim + 0.030, z_rim - 0.020))
        col.append((r_rim + 0.016, z_rim - 0.036 - 0.010 * lobe))
        col.append((r_rim - 0.014, z_rim - 0.026))
        col.append((max(0.03, r_rim - 0.045), z_rim + 0.030))
        col.append((max(0.025, surface_r(t0, th, tr) - 0.028), surface_z(t0, th, tr) + 0.012))
        rings.append((col, th))
    # transpose: rings across theta per profile level
    nlev = len(rings[0][0])
    lev_rings = []
    for k in range(nlev):
        ring = []
        for col, th in rings:
            r, z = col[k]
            ring.append((r * math.cos(th), r * math.sin(th), z))
        lev_rings.append(ring)
    base, nr = ring_tube(verts, faces, lev_rings, segs)
    for s in range(segs):  # close the top seam (hidden on the cone surface)
        s2 = (s + 1) % segs
        faces.append((base + (nr - 1) * segs + s, base + (nr - 1) * segs + s2, base + s2, base + s))
    ob = new_mesh(parts, verts, faces, "snow", "snow%d" % idx)
    recalc_normals(ob)
    smooth_faces(ob, True)
    return ob


def build_trunk(parts):
    # trunk starts inside the snow mound so nothing dark pokes out below it
    T.cyl(parts, 0.122, 0.94, (0, 0, 0.53), verts=16, mat="wood", bevel=0.020)
    # one smooth compact snow mound the tree stands in; its front edge stays above
    # the canvas bottom (0.27 world * sin(elev) * PPU ~ 53 px below the anchor)
    mound = []
    T.sphere(mound, 0.265, (0, 0, 0.060), scale=(1.0, 1.0, 0.230), seg=28, ring=14, mat="snow")
    smooth_faces(mound[0], True)
    parts.extend(mound)


def build_star(parts, core_parts):
    R = STAR_R
    r = R * 0.455
    th = 0.090
    verts, faces = [], []
    n = 10
    for side, d in ((0, -th * 0.5), (1, th * 0.5)):
        for i in range(n):
            a = math.pi / 2.0 + i * TAU / n
            rr = R if i % 2 == 0 else r
            P = STAR_CENTER + CAM_RIGHT * (math.cos(a) * rr) + CAM_UP * (math.sin(a) * rr) + CAM_DIR * d
            verts.append(tuple(P))
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n + j, n + i))          # side
    faces.append(tuple(range(n - 1, -1, -1)))        # back
    faces.append(tuple(range(n, 2 * n)))             # front
    ob = new_mesh(parts, verts, faces, "gold", "star")
    recalc_normals(ob)
    activate(ob)
    T._bevel(ob, 0.016, 2)
    # bright inner core on the camera-facing side
    cv, cf = [], []
    for side, d in ((0, th * 0.5 + 0.012), (1, th * 0.5 + 0.026)):
        for i in range(n):
            a = math.pi / 2.0 + i * TAU / n
            rr = (R * 0.56) if i % 2 == 0 else (r * 0.60)
            P = STAR_CENTER + CAM_RIGHT * (math.cos(a) * rr) + CAM_UP * (math.sin(a) * rr) + CAM_DIR * d
            cv.append(tuple(P))
    for i in range(n):
        j = (i + 1) % n
        cf.append((i, j, n + j, n + i))
    cf.append(tuple(range(n - 1, -1, -1)))
    cf.append(tuple(range(n, 2 * n)))
    core = new_mesh(core_parts, cv, cf, "goldL", "star_core")
    recalc_normals(core)
    # small finial column under the star
    T.cyl(core_parts, 0.036, 0.16, (0, 0, 2.32), verts=10, mat="goldD", bevel=0.008)


def add_ornament(orn_parts, hl_parts, center, r, color):
    T.sphere(orn_parts, r, tuple(center), seg=16, ring=10, mat=color)
    # tiny golden cap on top
    T.cyl(orn_parts, r * 0.34, r * 0.30, (center.x, center.y, center.z + r * 0.95),
          verts=10, mat="goldD", bevel=r * 0.08)
    # flat glossy highlight toward camera / upper-left
    hv = (CAM_DIR * 0.86 + CAM_UP * 0.52 - CAM_RIGHT * 0.42).normalized()
    hp = center + hv * (r * 0.80)
    T.sphere(hl_parts, r * 0.27, tuple(hp), seg=10, ring=6, mat="white")


def place_ornaments(orn_parts, hl_parts, scene, depsgraph):
    """Deterministic ornament layout on the camera-facing sides of every tier."""
    placed = []
    ci = 0

    def try_place(th, z, r_ball):
        nonlocal ci
        # find the outer surface radius at this height / direction
        candidates = []
        for tr in TIERS:
            if tr["zb"] - 0.001 <= z <= tr["zt"]:
                t = tier_t_at_z(tr, z)
                candidates.append((surface_r(t, th, tr), tr))
        if not candidates:
            return False
        r_surf = max(c[0] for c in candidates)
        radial = Vector((math.cos(th), math.sin(th), 0.0))
        center = radial * (r_surf + r_ball * 0.30)
        center.z = z
        # must be visible from camera (not buried behind another tier / snow / ball)
        origin = center + CAM_DIR * (r_ball + 0.006)
        hit, loc, nrm, idx, obj, mat = scene.ray_cast(depsgraph, origin, CAM_DIR, distance=4.0)
        if hit:
            return False
        # keep ornaments from overlapping each other
        for p, pr in placed:
            if (p - center).length < (r_ball + pr) * 1.55:
                return False
        color = ORN_COLORS[ci % len(ORN_COLORS)]
        if r_ball > 0.052 and ci % 3 == 2:
            color = "orn_red"
        ci += 1
        add_ornament(orn_parts, hl_parts, center, r_ball, color)
        placed.append((center, r_ball))
        return True

    # per-tier angles (relative to camera azimuth) and radii of balls
    patterns = [
        dict(offs=[-84, -52, -18, 16, 48, 80], rad=0.060),
        dict(offs=[-88, -58, -24, 10, 44, 78], rad=0.055),
        dict(offs=[-80, -46, -10, 24, 58], rad=0.050),
        dict(offs=[-72, -34, 4, 42, 76], rad=0.045),
        dict(offs=[-60, -18, 24, 62], rad=0.040),
    ]
    for ti, pat in enumerate(patterns):
        tr = TIERS[ti]
        vis_top = TIERS[ti + 1]["zb"] - 0.045 if ti + 1 < len(TIERS) else tr["zt"] - 0.06
        # snow occupies roughly the lowest 12% of the tier; keep balls on the green
        green_lo = tr["zb"] + 0.135 * (tr["zt"] - tr["zb"]) + 0.035
        if vis_top <= green_lo:
            green_lo = tr["zb"] + 0.08 * (tr["zt"] - tr["zb"])
            vis_top = max(vis_top, green_lo + 0.05)
        for k, off in enumerate(pat["offs"]):
            frac = [0.16, 0.62, 0.36, 0.84, 0.24, 0.70][(k + ti) % 6]
            z = green_lo + (vis_top - green_lo) * frac
            th = AZ + math.radians(off)
            rad = pat["rad"] * (0.90 + 0.16 * ((k * 5 + ti) % 3) / 2.0)
            try_place(th, z, rad)
    # hanging ornaments under the bottom and second tier rims
    for ti in (0, 1):
        tr = TIERS[ti]
        for off in (-52.0, 8.0, 64.0) if ti == 0 else (-30.0, 36.0, 88.0):
            th = AZ + math.radians(off)
            radial = Vector((math.cos(th), math.sin(th), 0.0))
            z = surface_z(1.0, th, tr) - 0.068
            r_ball = 0.046 if ti == 0 else 0.042
            center = radial * (surface_r(1.0, th, tr) * 0.995 - r_ball * 0.10)
            center.z = z
            hit, loc, nrm, idx, obj, mat = scene.ray_cast(
                depsgraph, center + CAM_DIR * (r_ball + 0.006), CAM_DIR, distance=4.0)
            if hit:
                continue
            if any((p - center).length < (r_ball + pr) * 1.45 for p, pr in placed):
                continue
            color = ["orn_pink", "orn_gold", "orn_cyan", "orn_violet", "orn_green"][ci % 5]
            ci += 1
            add_ornament(orn_parts, hl_parts, center, r_ball, color)
            placed.append((center, r_ball))

    return placed


def build_garland(parts, bulbs, scene, depsgraph):
    """Spiral wire around the tree, kept just outside the pine silhouette; bulbs sit on it."""
    turns = 2.45
    z_top, z_bot = 2.00, 0.76
    n = 200
    th0 = math.radians(45.0) + 0.9
    # The wire follows the outer envelope (pine + snow lip) with a small air gap,
    # so it drapes around every tier rim and never tunnels through the tree.
    pts = []
    for i in range(n + 1):
        s = i / n
        z = z_top - (z_top - z_bot) * s
        th = th0 + TAU * turns * s
        rr = outer_r(z, th) + 0.046
        pts.append(Vector((rr * math.cos(th), rr * math.sin(th), z)))
    # one light pass to soften the corners where the wire leaves a rim
    for _ in range(2):
        sm = [pts[0]]
        for i in range(1, len(pts) - 1):
            # smooth only the radius, keep height progression
            p = (pts[i - 1] + pts[i] * 2.0 + pts[i + 1]) * 0.25
            p.z = pts[i].z
            sm.append(p)
        sm.append(pts[-1])
        pts = sm

    # --- wire as a curve with round bevel, converted to mesh
    cu = bpy.data.curves.new("SNT_XTREE_wire_curve", "CURVE")
    cu.dimensions = "3D"
    cu.resolution_u = 2
    cu.bevel_depth = 0.0135
    cu.bevel_resolution = 2
    cu.use_fill_caps = True
    sp = cu.splines.new("POLY")
    sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        sp.points[i].co = (p.x, p.y, p.z, 1.0)
    wob = bpy.data.objects.new("SNT_XTREE_wire", cu)
    bpy.context.collection.objects.link(wob)
    bpy.context.view_layer.objects.active = wob
    bpy.ops.object.select_all(action="DESELECT")
    wob.select_set(True)
    bpy.ops.object.convert(target="MESH")
    wob = bpy.context.view_layer.objects.active
    wob.data.materials.clear()
    wob.data.materials.append(T.MAT["wire"])
    parts.append(wob)

    # --- bulbs every ~0.165 world units of arc length
    cum = [0.0]
    for i in range(1, len(pts)):
        cum.append(cum[-1] + (pts[i] - pts[i - 1]).length)
    total = cum[-1]
    spacing = 0.170
    count = int(total / spacing)
    seg = 0
    for k in range(count):
        target = spacing * (k + 0.5)
        while seg < len(cum) - 2 and cum[seg + 1] < target:
            seg += 1
        f = (target - cum[seg]) / max(1e-6, cum[seg + 1] - cum[seg])
        base = pts[seg].lerp(pts[seg + 1], f)
        th = math.atan2(base.y, base.x)
        radial = Vector((math.cos(th), math.sin(th), 0.0))
        col = BULB_COLORS[k % len(BULB_COLORS)]
        # socket hugs the wire, glass bulb hangs slightly outward toward the camera
        sock = base + radial * 0.010 - Vector((0, 0, 0.030))
        T.cyl(parts, 0.026, 0.060, tuple(sock), verts=10, mat="goldD", bevel=0.006)
        center = base + radial * 0.026 - Vector((0, 0, 0.064)) + CAM_DIR * 0.010
        T.sphere(parts, 0.039, tuple(center), seg=12, ring=8, mat=col)
        # start the visibility ray just in front of the bulb itself
        hit, loc, nrm, idx, obj, mat = scene.ray_cast(
            depsgraph, center + CAM_DIR * 0.044, CAM_DIR, distance=5.0)
        visible = not hit
        bulbs.append({"pos": tuple(center), "color": T.HEX[col], "key": col,
                      "phase": k * 0.78 + 0.35 * math.sin(k * 2.3), "visible": visible,
                      "order": k})
    return total, count


def build_scene():
    coll = T.new_collection(COLL_NAME)
    T.build_materials([
        "pineA", "pineB", "snow", "wood", "woodD", "woodL", "gold", "goldL", "goldD",
        "wire", "wireD", "orn_pink", "orn_cyan", "orn_violet", "orn_green", "orn_gold",
        "orn_red", "white", "ol",
    ])
    # tuned toon band materials (flat 3-band shading like the buildings)
    T.MAT["pineA"] = T.toon("pineA", bands=(0.58, 0.84, 1.08), stops=(0.33, 0.62), name="tree_pineA")
    T.MAT["pineB"] = T.toon("pineB", bands=(0.55, 0.82, 1.06), stops=(0.33, 0.62), name="tree_pineB")
    T.MAT["snow"] = T.toon("snow", bands=(0.74, 0.89, 1.0), stops=(0.30, 0.58), name="tree_snow")
    T.MAT["gold"] = T.toon("gold", bands=(0.78, 0.96, 1.12), stops=(0.24, 0.58), name="tree_gold")
    T.MAT["goldL"] = T.flat("goldL", name="tree_goldL")
    T.MAT["goldD"] = T.toon("goldD", bands=(0.72, 0.95, 1.10), stops=(0.30, 0.62), name="tree_goldD")
    T.MAT["wire"] = T.toon("wire", bands=(0.62, 0.86, 1.06), stops=(0.32, 0.62), name="tree_wire")
    T.MAT["wood"] = T.toon("wood", bands=(0.62, 0.86, 1.06), stops=(0.32, 0.62), name="tree_wood")
    T.MAT["woodD"] = T.toon("woodD", bands=(0.62, 0.86, 1.06), stops=(0.32, 0.62), name="tree_woodD")
    T.MAT["white"] = T.flat("white", name="tree_white")
    for ck, hx in (("orn_pink", "#ff6b8a"), ("orn_cyan", "#7fd8ff"), ("orn_violet", "#b48cff"),
                   ("orn_green", "#8dff9e"), ("orn_gold", "#ffd257"), ("orn_red", "#ff5f6d")):
        T.MAT[ck] = T.toon(ck, bands=(0.70, 0.92, 1.10), stops=(0.28, 0.58), name="tree_" + ck)

    # ---- main body: trunk, tiers, snow
    main_parts = []
    build_trunk(main_parts)
    for i, tr in enumerate(TIERS):
        build_tier(main_parts, i, tr)
    for i, tr in enumerate(TIERS):
        build_snow(main_parts, i, tr)
    main = T.join(main_parts, "SNT_XTREE_body", smooth=False)
    T.origin_to_world(main)

    # rig up render + camera now so ray casts work against the real tree
    T.setup_render(H, samples=48)
    scene = bpy.context.scene
    scene.render.resolution_x = W
    scene.render.resolution_y = H
    cam = T.setup_camera(coll, ORTHO, tuple(CAM_TARGET))
    T.setup_lights(coll)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    scene.view_layers.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()

    # ---- ornaments + highlights
    orn_parts, hl_parts = [], []
    # ray casts see the main body once it is in the view layer
    place_ornaments(orn_parts, hl_parts, scene, depsgraph)
    orn = T.join(orn_parts, "SNT_XTREE_ornaments", smooth=True)
    T.origin_to_world(orn)
    hl = T.join(hl_parts, "SNT_XTREE_highlights", smooth=True)
    T.origin_to_world(hl)

    # ---- garland + bulbs
    bulb_parts, bulbs = [], []
    g_len, g_cnt = build_garland(bulb_parts, bulbs, scene, depsgraph)
    bulbs_obj = T.join(bulb_parts, "SNT_XTREE_garland", smooth=True)
    T.origin_to_world(bulbs_obj)

    # ---- star
    star_parts, star_core = [], []
    build_star(star_parts, star_core)
    star = T.join(star_parts, "SNT_XTREE_star", smooth=False)
    T.origin_to_world(star)
    for ob in list(star_core):
        if ob.name in bpy.data.objects:
            T.origin_to_world(ob)

    # ---- outlines (inverted hull, template style) + root
    root = bpy.data.objects.new("SNT_XTREE_root", None)
    coll.objects.link(root)
    outline_specs = [(main, 0.022), (orn, 0.012), (bulbs_obj, 0.009), (star, 0.015)]
    outlined = [main, orn, bulbs_obj, star]
    for ob, th in outline_specs:
        ol = T.outline_of(coll, ob, th)
        outlined.append(ol)
    for ob in outlined + list(star_core):
        ob.parent = root
        ob.matrix_parent_inverse.identity()

    bpy.context.view_layer.update()
    return coll, cam, scene, {"bulbs": bulbs, "garland_len": g_len, "garland_count": g_cnt}


def main():
    t0 = time.time()
    if bpy.data.collections.get(COLL_NAME):
        T.new_collection(COLL_NAME)  # clear our previous run
    coll, cam, scene, info = build_scene()
    T.hide_all_except(COLL_NAME)

    base_anchor = T.anchor_px(cam, (0.0, 0.0, 0.0))
    os.makedirs(RAW_DIR, exist_ok=True)
    os.makedirs(OUT_DIR, exist_ok=True)
    png = os.path.join(RAW_DIR, "tree_base.png")
    T.render_still(png)

    meta = {
        "canvas": [W, H],
        "anchor": [base_anchor[0], base_anchor[1]],
        "px_per_unit": PPU,
        "camera": {"type": "ORTHO", "azimuth_deg": AZIM_DEG, "elevation_deg": ELEV_DEG,
                   "mirror_x": False, "ortho_scale": ORTHO},
        "flip_x_on_export": False,
        "outline": T.HEX["ol"],
        "bulbs": [],
        "star": {},
        "garland": {"length": round(info["garland_len"], 3), "placed": info["garland_count"]},
    }
    for b in info["bulbs"]:
        if not b["visible"]:
            continue
        x, y = T.anchor_px(cam, b["pos"])
        meta["bulbs"].append({"x": x, "y": y, "r": round(0.039 * PPU, 2),
                              "color": b["color"], "key": b["key"],
                              "phase": round(b["phase"], 3), "order": b["order"]})
    sx, sy = T.anchor_px(cam, STAR_CENTER)
    meta["star"] = {"x": sx, "y": sy, "r": round(STAR_R * PPU, 2), "color": T.HEX["gold"]}
    with open(os.path.join(RAW_DIR, "meta.json"), "w") as f:
        json.dump(meta, f, indent=1)

    blend = os.path.join(OUT_DIR, "tree_scene.blend")
    try:
        if os.path.exists(blend):
            os.remove(blend)          # no Blender .blend1 backup next to the source
        bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)
    except Exception as exc:  # saving the source scene is nice-to-have, never fatal
        print("blend save skipped:", exc)

    print("TREE_DONE base_anchor=%s visible_bulbs=%d/%d garland_len=%.2f in %.1fs -> %s" % (
        base_anchor, len(meta["bulbs"]), info["garland_count"], info["garland_len"],
        time.time() - t0, png))


if __name__ == "__main__":
    main()
