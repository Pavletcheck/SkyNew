"""SkyNew — 3D battle sprites for the 5 new heroes on the unit_model.py chibi rig.

Runs inside Blender (headless) through assets3d/build_hero_units.py.

Each hero is authored facing +X, owns the same joint rig as ordinary troops
(root / hip / head / arm_l / arm_r / weapon / leg_l / leg_r), uses flat
3-band toon materials + inverted-hull outline #2b2338, and exposes 4
animations: idle (2), walk (6; 4 for the floating storm lord), attack (5),
death (5 with the shared smoke puff).  One visual tier t01 covers levels 1-10.
"""

import math
import bpy
import bmesh
from mathutils import Vector, Matrix

import template_scene as T
import unit_model as U

_reg = U._reg

HERO_IDS = ["strazh", "ohotnica", "iskrozhrets", "klinok", "grozoderzhets"]
HERO_TITLES = {
    "strazh": "Страж Цитадели",
    "ohotnica": "Эфирная охотница",
    "iskrozhrets": "Искрожрец",
    "klinok": "Клинок Зари",
    "grozoderzhets": "Грозодержец",
}

PAL = {
    "skin": "#ffd2a8", "skinD": "#e8b48a", "eye": "#2b2338", "white": "#ffffff",
    "blush": "#f09a8a",
    # strazh
    "st_blue": "#4f74c8", "st_blueL": "#7f9ee6", "st_blueD": "#33509a",
    "st_navy": "#24356b", "st_navyD": "#182550",
    "st_steel": "#93a4c8", "st_steelL": "#c6d2ea", "st_steelD": "#5f6f93",
    "st_gold": "#f6c945", "st_goldL": "#ffe48f", "st_goldD": "#c48f1c",
    "st_leather": "#8a5a34", "st_leatherD": "#5f3a1c",
    "st_plume": "#3f7be0", "st_plumeL": "#6aa0f5", "st_dark": "#1b1730",
    "st_eye": "#b8f1ff", "st_glow": "#8fe8ff",
    # ohotnica
    "oh_teal": "#2fae94", "oh_tealD": "#1d7a6c", "oh_tealL": "#63dcc2",
    "oh_cloak": "#1f8272", "oh_cloakD": "#155c52", "oh_cloakL": "#3aa895",
    "oh_leather": "#a06a3a", "oh_leatherD": "#6f4622", "oh_leatherL": "#cf9a5e",
    "oh_bronze": "#c58a3a", "oh_bronzeL": "#efc070", "oh_bronzeD": "#8a5a22",
    "oh_skin": "#ffd2a8", "oh_skinD": "#e8b48a", "oh_hair": "#d8602a",
    "oh_hairL": "#f28a44", "oh_wood": "#8a5a2e", "oh_woodD": "#5f3a1c",
    "oh_woodL": "#b98048", "oh_pants": "#27454c", "oh_pantsD": "#1a3138",
    "ether": "#6ff0ff", "etherL": "#dffbff", "etherM": "#9ff6ff",
    # iskrozhrets
    "is_burg": "#7a2233", "is_burgD": "#4e1524", "is_burgL": "#a83246",
    "is_orange": "#f0782a", "is_orangeD": "#b84d18", "is_orangeL": "#ffa24a",
    "is_gold": "#ffc23a", "is_goldL": "#ffe48f",
    "is_bronze": "#c58a3a", "is_bronzeL": "#efc070", "is_bronzeD": "#86551f",
    "is_dark": "#2a1622", "is_robeIn": "#3a1420", "is_glove": "#3b2430",
    "is_wood": "#5a3226", "is_woodD": "#3d2019", "is_woodL": "#7d4a34",
    "fireO": "#ff6a1f", "fireR": "#ff3f2a", "fireG": "#ffc23a",
    "fireY": "#ffe27a", "fireW": "#fff6d0", "ember": "#ffb347", "emberD": "#ff7a2a",
    # klinok
    "kl_white": "#f5efe0", "kl_whiteD": "#d7cdb8", "kl_whiteSh": "#ebe3d0",
    "kl_gold": "#f6c945", "kl_goldL": "#ffe89a", "kl_goldD": "#c48f1c",
    "kl_red": "#d8363e", "kl_redD": "#9f2230", "kl_redL": "#f25c5c",
    "kl_skin": "#ffd2a8", "kl_skinD": "#e8b48a", "kl_hair": "#ffe07a",
    "kl_hairL": "#fff3b8", "kl_hairD": "#d9a53a", "kl_grip": "#5a2a2e",
    "kl_bladeBody": "#ffc247", "kl_bladeEdge": "#fff7d6", "kl_bladeL": "#fffbe0",
    "kl_bladeM": "#ffb62e", "kl_bladeG": "#ff9a1f", "kl_gem": "#ff6b4a",
    "kl_eye": "#4a2f38",
    # grozoderzhets
    "gr_blue": "#4b44b8", "gr_blueL": "#6f68e0", "gr_blueD": "#2c2680",
    "gr_violet": "#8a5ad8", "gr_violetD": "#5a3aa0", "gr_violetL": "#b08cf0",
    "gr_navy": "#221d5c", "gr_navyD": "#15113e",
    "gr_silver": "#c9d3f0", "gr_silverL": "#eef2ff", "gr_silverD": "#7f8bbd",
    "gr_skin": "#bcc9ea", "gr_skinD": "#93a3cf", "gr_beard": "#eef3ff",
    "gr_wood": "#3a3166", "gr_woodD": "#251f48",
    "bolt": "#c8f6ff", "boltL": "#ffffff", "boltM": "#7fe8ff", "boltD": "#3fb8f0",
    "gr_orb": "#8fe8ff", "gr_orbL": "#e8fbff", "gr_rune": "#9fe8ff",
}

FLAT_KEYS = {
    "eye", "white", "st_eye", "st_glow", "ether", "etherL", "etherM",
    "fireO", "fireR", "fireG", "fireY", "fireW", "ember", "emberD",
    "kl_bladeEdge", "kl_bladeL", "kl_bladeM", "kl_bladeG", "kl_gem",
    "bolt", "boltL", "boltM", "boltD", "gr_orb", "gr_orbL", "gr_rune",
}

_MATS = {}


def hmat(key):
    if key in _MATS:
        return _MATS[key]
    hexv = PAL[key]
    if key in FLAT_KEYS:
        m = T.flat(hexv, "HU_" + key)
    else:
        m = T.toon(hexv, bands=(0.56, 0.82, 1.05), stops=(0.29, 0.60),
                   name="HU_" + key)
    _MATS[key] = m
    return m


# ---------------------------------------------------------------- primitives
def box(p, size, loc, key, bevel=0.012, rot=(0, 0, 0), seg=1):
    return T.cube(p, size, loc, rot=rot, bevel=bevel, mat=hmat(key), seg=seg)


def cyl(p, r, d, loc, key, rot=(0, 0, 0), verts=12, bevel=0.0):
    return T.cyl(p, r, d, loc, rot=rot, verts=verts, mat=hmat(key), bevel=bevel)


def sph(p, r, loc, key, scale=(1, 1, 1), seg=14, ring=9):
    return T.sphere(p, r, loc, scale=scale, seg=seg, ring=ring, mat=hmat(key))


def cone(p, r1, r2, d, loc, key, rot=(0, 0, 0), verts=10):
    return T.cone(p, r1, r2, d, loc, rot=rot, verts=verts, mat=hmat(key))


def torus(p, R, r, loc, key, rot=(0, 0, 0), maj=18, mino=7):
    return T.torus(p, R, r, loc, rot=rot, maj=maj, mino=mino, mat=hmat(key))


def ico(p, r, loc, key, sub=1, scale=(1, 1, 1)):
    return T.ico(p, r, loc, sub=sub, mat=hmat(key), scale=scale)


def _recalc(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()


def _new_mesh_obj(p, verts, faces, key, name="hu_mesh"):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.validate()
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    _recalc(ob)
    ob.data.materials.append(hmat(key))
    if p is not None:
        p.append(ob)
    return ob


def prism(p, pts, depth, key, axis="X", loc=(0, 0, 0), rot=(0, 0, 0),
          bevel=0.0, seg=1):
    n = len(pts)
    t = depth * 0.5

    def P(u, v, d):
        if axis == "X":
            return (d, u, v)
        if axis == "Y":
            return (u, d, v)
        return (u, v, d)

    verts = [P(u, v, d) for d in (-t, t) for (u, v) in pts]
    faces = [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))]
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n + j, n + i))
    ob = _new_mesh_obj(None, verts, faces, key, "hu_prism")
    ob.location = loc
    ob.rotation_euler = rot
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    T._apply()
    if bevel and bevel > 0:
        T._bevel(ob, bevel, seg)
    p.append(ob)
    return ob


def tube(p, pts, radius, key, segs=8, caps=True, name="hu_tube"):
    pts = [Vector(q) for q in pts]
    n = len(pts)
    radii = [radius] * n if isinstance(radius, (int, float)) else list(radius)
    tang = []
    for i in range(n):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        tang.append(t.normalized())
    t0 = tang[0]
    ref = Vector((0, 0, 1)) if abs(t0.z) < 0.9 else Vector((1, 0, 0))
    nrm = (ref - t0 * ref.dot(t0)).normalized()
    rings = []
    for i in range(n):
        if i > 0:
            q = tang[i - 1].rotation_difference(tang[i])
            nrm = q @ nrm
            nrm = (nrm - tang[i] * nrm.dot(tang[i])).normalized()
        bn = tang[i].cross(nrm).normalized()
        ring = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            ring.append(tuple(pts[i] + (nrm * math.cos(a) + bn * math.sin(a)) * radii[i]))
        rings.append(ring)
    verts = []
    for ring in rings:
        verts.extend(ring)
    faces = []
    for i in range(n - 1):
        for k in range(segs):
            k2 = (k + 1) % segs
            faces.append((i * segs + k, i * segs + k2,
                          (i + 1) * segs + k2, (i + 1) * segs + k))
    if caps:
        c0 = len(verts)
        verts.append(tuple(pts[0]))
        c1 = len(verts)
        verts.append(tuple(pts[-1]))
        for k in range(segs):
            k2 = (k + 1) % segs
            faces.append((c0, k2, k))
            faces.append((c1, (n - 1) * segs + k, (n - 1) * segs + k2))
    ob = _new_mesh_obj(p, verts, faces, key, name)
    return ob


def transform_parts(parts, M):
    for o in parts:
        o.data.transform(M)
        o.data.update()


def flame3d(p, base, h, w, outer="fireO", mid="fireG", core="fireY"):
    bx, by, bz = base
    sph(p, w * 0.78, (bx, by, bz + h * 0.10), outer, scale=(0.9, 0.9, 0.75),
        seg=10, ring=7)
    cone(p, w * 0.72, 0.0, h, (bx + 0.012, by, bz + h * 0.48), outer, verts=8)
    cone(p, w * 0.48, 0.0, h * 0.76, (bx - 0.01, by + 0.016, bz + h * 0.44),
         mid, verts=8)
    cone(p, w * 0.30, 0.0, h * 0.52, (bx + 0.012, by - 0.012, bz + h * 0.37),
         core, verts=6)
    cone(p, w * 0.44, 0.0, h * 0.62, (bx - w * 0.34, by + 0.02, bz + h * 0.28),
         mid, rot=(0, math.radians(-26), 0), verts=6)
    cone(p, w * 0.36, 0.0, h * 0.52, (bx + w * 0.30, by - 0.015, bz + h * 0.30),
         outer, rot=(0, math.radians(24), 0), verts=6)


def _fx_wrap(coll, parts, name):
    obj = T.join(parts, name)
    me = bpy.data.meshes.new(name + "_ol")
    ol = bpy.data.objects.new(name + "_ol", me)
    coll.objects.link(ol)
    obj.hide_render = True
    ol.hide_render = True
    return obj, ol


def _mk():
    P = {}

    def R(j, rx=0.0, ry=0.0, rz=0.0):
        P.setdefault(j, {})["r"] = (rx, ry, rz)

    def D(j, dx=0.0, dy=0.0, dz=0.0):
        P.setdefault(j, {})["d"] = (dx, dy, dz)

    return P, R, D


# ============================================================================
# HERO 1 — STRAZH, Citadel Guard (blue-gold heavy knight, tower shield + hammer)
# ============================================================================
def build_strazh(coll, tier=0):
    reg = []
    rig = {"parts": reg, "puff": None, "fx": None, "unit": "strazh", "tier": 0, "scale": 1.0}

    # --- legs ------------------------------------------------------
    for side, jn in (("l", "leg_l"), ("r", "leg_r")):
        p = []
        box(p, (0.165, 0.155, 0.21), (0, 0, -0.090), "st_navy", bevel=0.028, seg=2)
        box(p, (0.105, 0.170, 0.150), (0.040, 0, -0.100), "st_blueD", bevel=0.022)
        box(p, (0.032, 0.178, 0.060), (0.088, 0, -0.105), "st_gold", bevel=0.012)
        sph(p, 0.078, (0.032, 0, -0.172), "st_steelL", scale=(1.0, 0.95, 0.85),
            seg=12, ring=8)
        sph(p, 0.034, (0.094, 0, -0.172), "st_gold", seg=8, ring=6)
        box(p, (0.195, 0.165, 0.108), (0.032, 0, -0.243), "st_blue", bevel=0.022, seg=2)
        box(p, (0.075, 0.130, 0.080), (0.118, 0, -0.250), "st_gold", bevel=0.016)
        _reg(coll, reg, p, "HU_strazh_leg_" + side, jn, 0.016)

    # --- torso, armor, cape ----------------------------------------
    p = []
    box(p, (0.445, 0.365, 0.400), (0, 0, 0.200), "st_blue", bevel=0.040, seg=2)
    box(p, (0.480, 0.395, 0.235), (0.006, 0, 0.330), "st_blueL", bevel=0.030, seg=2)
    box(p, (0.470, 0.390, 0.078), (0, 0, 0.030), "st_gold", bevel=0.018)
    box(p, (0.475, 0.395, 0.040), (0, 0, 0.034), "st_leather", bevel=0.010)
    box(p, (0.060, 0.240, 0.058), (0.228, 0, 0.115), "st_gold", bevel=0.014)
    # chest tower panel
    box(p, (0.060, 0.215, 0.200), (0.236, 0, 0.325), "st_navy", bevel=0.016)
    box(p, (0.036, 0.100, 0.140), (0.268, 0, 0.305), "st_gold", bevel=0.010)
    for yy in (-0.040, 0.0, 0.040):
        box(p, (0.032, 0.032, 0.042), (0.268, yy, 0.392), "st_gold", bevel=0.006)
    box(p, (0.032, 0.052, 0.070), (0.286, 0, 0.290), "st_blueD", bevel=0.008)
    sph(p, 0.034, (0.286, 0, 0.425), "st_glow", scale=(0.55, 1, 1), seg=8, ring=6)
    # front tabard
    box(p, (0.050, 0.225, 0.200), (0.214, 0, 0.135), "st_gold", bevel=0.014)
    box(p, (0.054, 0.175, 0.155), (0.224, 0, 0.135), "st_navy", bevel=0.012)
    box(p, (0.032, 0.070, 0.100), (0.252, 0, 0.120), "st_gold", bevel=0.008)
    # pauldrons
    for sy in (1, -1):
        sph(p, 0.145, (0.010, sy * 0.205, 0.402), "st_blueL",
            scale=(1.08, 1.0, 0.82), seg=14, ring=9)
        box(p, (0.125, 0.050, 0.050), (0.018, sy * 0.236, 0.380), "st_gold",
            bevel=0.014, rot=(math.radians(sy * -16), 0, 0))
        sph(p, 0.040, (0.105, sy * 0.200, 0.428), "st_goldL", seg=8, ring=6)
    # navy cape with gold hem
    box(p, (0.055, 0.400, 0.560), (-0.238, 0, 0.155), "st_navy",
        bevel=0.030, rot=(0, math.radians(-8), 0), seg=2)
    box(p, (0.036, 0.418, 0.055), (-0.262, 0, -0.128), "st_gold", bevel=0.012)
    box(p, (0.030, 0.060, 0.520), (-0.268, 0, 0.155), "st_goldD", bevel=0.010)
    _reg(coll, reg, p, "HU_strazh_body", "hip", 0.020)

    # --- head / great helm + blue plume -----------------------------
    p = []
    cyl(p, 0.095, 0.11, (0, 0, 0.020), "st_steelD", verts=10)
    sph(p, 0.235, (0, 0, 0.235), "st_blueL", scale=(1.0, 1.0, 1.0), seg=18, ring=10)
    box(p, (0.115, 0.300, 0.205), (0.175, 0, 0.250), "st_blue", bevel=0.042, seg=2)
    box(p, (0.050, 0.245, 0.052), (0.238, 0, 0.258), "st_dark", bevel=0.010)
    for sy in (1, -1):
        sph(p, 0.030, (0.258, sy * 0.070, 0.258), "st_eye",
            scale=(0.45, 1.2, 0.78), seg=8, ring=6)
    box(p, (0.055, 0.050, 0.195), (0.248, 0, 0.245), "st_gold", bevel=0.014)
    box(p, (0.058, 0.305, 0.048), (0.236, 0, 0.330), "st_gold", bevel=0.014)
    cyl(p, 0.244, 0.048, (0, 0, 0.322), "st_goldD", verts=16)
    for sy in (-0.15, 0.0, 0.15):
        sph(p, 0.034, (0.222, sy, 0.322), "st_goldL", seg=8, ring=6)
    # crest fin + blue plume flowing back
    prism(p, [(-0.19, 0.44), (-0.10, 0.625), (0.06, 0.625), (0.17, 0.46),
              (0.11, 0.42), (0.03, 0.555), (-0.05, 0.555), (-0.12, 0.42)],
          0.070, "st_gold", axis="Y", bevel=0.016)
    tube(p, [(0.02, 0, 0.585), (-0.14, 0, 0.615), (-0.27, 0, 0.565),
             (-0.35, 0, 0.455), (-0.37, 0, 0.350)],
         [0.055, 0.085, 0.090, 0.065, 0.028], "st_plume", segs=9)
    tube(p, [(-0.02, 0.045, 0.605), (-0.14, 0.050, 0.630), (-0.24, 0.045, 0.590)],
         [0.032, 0.050, 0.040], "st_plumeL", segs=7)
    _reg(coll, reg, p, "HU_strazh_head", "head", 0.017)

    # --- arms ------------------------------------------------------
    for side, jn in (("l", "arm_l"), ("r", "arm_r")):
        p = []
        box(p, (0.115, 0.125, 0.265), (0, 0, -0.130), "st_blueD", bevel=0.024, seg=2)
        box(p, (0.098, 0.108, 0.062), (0.005, 0, -0.205), "st_gold", bevel=0.014)
        sph(p, 0.068, (0.010, 0, -0.275), "st_steelD", seg=10, ring=8)
        _reg(coll, reg, p, "HU_strazh_arm_" + side, jn, 0.016)

    # --- tower shield on the left arm (+Y side) --------------------
    p = []
    sy = 0.165
    outer = [(-0.185, 0.27), (-0.11, 0.32), (0.11, 0.32), (0.185, 0.27),
             (0.195, 0.05), (0.165, -0.26), (0.06, -0.40), (-0.06, -0.40),
             (-0.165, -0.26), (-0.195, 0.05)]
    inner = [(u * 0.86, v * 0.88 - 0.005) for (u, v) in outer]
    pane = [(u * 0.66, v * 0.70 - 0.015) for (u, v) in outer]
    prism(p, outer, 0.060, "st_gold", axis="Y", loc=(0.035, sy, -0.155), bevel=0.016)
    prism(p, inner, 0.066, "st_blue", axis="Y", loc=(0.035, sy + 0.012, -0.155), bevel=0.014)
    prism(p, pane, 0.030, "st_blueD", axis="Y", loc=(0.035, sy + 0.050, -0.160))
    box(p, (0.050, 0.030, 0.440), (0.035, sy + 0.062, -0.160), "st_gold", bevel=0.010)
    box(p, (0.250, 0.030, 0.052), (0.035, sy + 0.062, -0.030), "st_gold", bevel=0.010)
    # citadel tower emblem
    ex, ey = 0.035, sy + 0.072
    box(p, (0.080, 0.030, 0.155), (ex, ey, -0.195), "st_goldL", bevel=0.010)
    for xx in (-0.030, 0.0, 0.030):
        box(p, (0.024, 0.030, 0.036), (ex + xx, ey, -0.100), "st_goldL", bevel=0.005)
    box(p, (0.110, 0.030, 0.036), (ex, ey, -0.275), "st_goldL", bevel=0.008)
    box(p, (0.038, 0.034, 0.072), (ex, ey + 0.004, -0.230), "st_blueD", bevel=0.008)
    prism(p, [(0.0, 0.045), (0.038, 0.0), (0.0, -0.045), (-0.038, 0.0)],
          0.026, "st_glow", axis="Y", loc=(ex, ey + 0.014, -0.055))
    for xx, zz in ((-0.135, 0.20), (0.135, 0.20), (-0.130, -0.300), (0.130, -0.300)):
        sph(p, 0.030, (0.035 + xx, sy + 0.052, -0.155 + zz), "st_goldL",
            seg=8, ring=6)
    transform_parts(p, Matrix.Translation((0.0, 0.0, 0.200)))
    _reg(coll, reg, p, "HU_strazh_shield", "arm_l", 0.015)

    # --- warhammer in right hand (weapon joint) --------------------
    p = []
    cyl(p, 0.036, 0.170, (0, 0, 0.010), "st_leatherD", verts=8)
    sph(p, 0.055, (0, 0, -0.085), "st_gold", seg=10, ring=8)
    cyl(p, 0.032, 0.660, (0, 0, 0.320), "st_blueD", verts=10)
    cyl(p, 0.042, 0.050, (0, 0, 0.185), "st_gold", verts=10)
    cyl(p, 0.042, 0.050, (0, 0, 0.425), "st_gold", verts=10)
    # hammer head at z ~ 0.555
    hz = 0.555
    box(p, (0.235, 0.215, 0.170), (0, 0, hz), "st_blue", bevel=0.036, seg=2)
    box(p, (0.252, 0.105, 0.185), (0, 0, hz), "st_gold", bevel=0.028, seg=2)
    for sx in (-1, 1):
        box(p, (0.045, 0.195, 0.155), (sx * 0.135, 0, hz), "st_steelL", bevel=0.018)
        sph(p, 0.045, (sx * 0.162, 0, hz), "st_gold", scale=(0.7, 1, 1),
            seg=8, ring=6)
        prism(p, [(0.0, 0.055), (0.045, 0.0), (0.0, -0.055), (-0.045, 0.0)],
              0.045, "st_glow", axis="X", loc=(sx * 0.115, 0.108, hz))
    sph(p, 0.038, (0, 0.112, hz), "st_goldL", seg=8, ring=6)
    _reg(coll, reg, p, "HU_strazh_hammer", "weapon", 0.014)

    rig["puff"] = U._build_puff(coll, reg)

    # --- impact sparks fx ------------------------------------------
    p = []
    sph(p, 0.095, (0, 0, 0), "fireW", seg=10, ring=8)
    sph(p, 0.070, (0, 0, 0), "st_glow", seg=10, ring=8)
    for i in range(8):
        a = i * math.pi / 4.0
        d = Vector((math.cos(a), math.sin(a), 0.45 * (-1 if i % 2 else 1))).normalized()
        q = Vector((0, 0, 1)).rotation_difference(d)
        cone(p, 0.038, 0.0, 0.205, tuple(d * 0.155), "st_goldL" if i % 2 else "st_glow",
             rot=tuple(q.to_euler()), verts=6)
    rig["fx"] = _fx_wrap(coll, p, "HU_strazh_fx")
    return rig


def pose_strazh(rig, anim, frame):
    P, R, D = _mk()
    if anim == "idle":
        R("hip", ry=1.0 + (1.2 if frame else 0.0))
        D("hip", dz=0.015 if frame else 0.0)
        R("head", ry=-(1.0 if frame else 0.0), rz=(2.0 if frame else -1.0))
        R("arm_l", ry=-32.0 + (2.0 if frame else 0.0), rx=8.0)
        R("arm_r", ry=-22.0 + (3.0 if frame else 0.0), rx=-4.0)
        R("weapon", ry=56.0 - (4.0 if frame else 0.0))
        R("leg_l", ry=1.0)
        R("leg_r", ry=-1.0)
    elif anim == "walk":
        ph = 2.0 * math.pi * frame / 6.0
        s = math.sin(ph)
        R("hip", ry=5.0, rz=5.0 * s)
        D("hip", dz=0.028 * abs(math.cos(ph)))
        R("head", ry=-4.0, rz=-3.5 * s)
        R("leg_l", ry=30.0 * s)
        R("leg_r", ry=-30.0 * s)
        R("arm_l", ry=-32.0 + 3.0 * s, rx=8.0)
        R("arm_r", ry=-22.0 + 10.0 * s, rx=-4.0)
        R("weapon", ry=54.0 - 6.0 * s)
    elif anim == "attack":
        table = [
            # hy, hz, arm_r, weapon, arm_l, head, root dx, root dz
            (-2.0, -4.0, -22.0, 56.0, -32.0, 3.0, 0.000, 0.000),
            (-8.0, -18.0, 130.0, -118.0, -44.0, -6.0, -0.016, 0.000),
            (10.0, 14.0, -26.0, 58.0, -22.0, 6.0, 0.015, -0.010),
            (12.0, 16.0, -22.0, 50.0, -18.0, 7.0, 0.018, -0.012),
            (2.0, 2.0, -22.0, 56.0, -32.0, 2.0, 0.006, 0.000),
        ]
        hy, hz, ar, wr, al, hd, dx, dz = table[frame]
        R("hip", ry=hy, rz=hz)
        R("head", ry=hd, rz=-hz * 0.4)
        R("arm_r", ry=ar, rx=-6.0)
        R("weapon", ry=wr)
        R("arm_l", ry=al, rx=10.0)
        R("leg_l", ry=16.0 if frame in (2, 3) else -8.0)
        R("leg_r", ry=-16.0 if frame in (2, 3) else 8.0)
        D("root", dx=dx, dz=dz)
    elif anim == "death":
        table = [
            (0.000, -16.0, -6.0, -20.0, -44.0, 40.0, 6.0, -6.0),
            (-0.045, -8.0, 2.0, 8.0, -26.0, 30.0, -18.0, 14.0),
            (-0.105, 0.0, 7.0, 16.0, -8.0, 16.0, -38.0, 28.0),
            (-0.160, 6.0, 9.0, 22.0, 4.0, 10.0, -50.0, 36.0),
            (-0.220, 8.0, 10.0, 24.0, 8.0, 6.0, -54.0, 40.0),
        ]
        rz_, hy, hz, hd, al, ar, ll, lr = table[frame]
        D("root", dz=rz_)
        R("hip", ry=hy, rz=hz)
        R("head", ry=hd, rz=hz * 0.5)
        R("arm_l", ry=al, rx=10.0)
        R("arm_r", ry=ar, rx=-10.0)
        R("weapon", ry=46.0 if frame > 1 else 56.0)
        R("leg_l", ry=ll)
        R("leg_r", ry=lr)
    return P


def fx_strazh(rig, anim, frame):
    if anim != "attack" or frame not in (2, 3):
        return None
    mats = rig.get("_mats") or {}
    root = mats.get("root")
    if not root:
        return None
    s = 0.66 if frame == 2 else 0.78
    pos = (0.54, 0.0, 0.52) if frame == 2 else (0.56, 0.0, 0.50)
    return root @ Matrix.Translation(pos) @ Matrix.Scale(s, 4)


# ============================================================================
# HERO 2 — OHOTNICA, Ether Huntress (teal hooded archer, bow + ether arrow)
# ============================================================================
def build_ohotnica(coll, tier=0):
    reg = []
    rig = {"parts": reg, "puff": None, "fx": None, "unit": "ohotnica", "tier": 0, "scale": 1.0}

    # --- legs ------------------------------------------------------
    for side, jn in (("l", "leg_l"), ("r", "leg_r")):
        p = []
        box(p, (0.150, 0.140, 0.210), (0, 0, -0.090), "oh_pants", bevel=0.026, seg=2)
        box(p, (0.096, 0.155, 0.130), (0.036, 0, -0.100), "oh_leather", bevel=0.020)
        box(p, (0.030, 0.162, 0.045), (0.080, 0, -0.105), "oh_leatherD", bevel=0.010)
        sph(p, 0.066, (0.030, 0, -0.170), "oh_bronze", scale=(1.05, 0.95, 0.9),
            seg=10, ring=7)
        box(p, (0.180, 0.152, 0.108), (0.030, 0, -0.243), "oh_leatherD", bevel=0.022, seg=2)
        box(p, (0.062, 0.125, 0.075), (0.112, 0, -0.250), "oh_bronze", bevel=0.016)
        box(p, (0.085, 0.150, 0.040), (0.030, 0, -0.190), "oh_teal", bevel=0.012)
        _reg(coll, reg, p, "HU_ohotnica_leg_" + side, jn, 0.015)

    # --- torso, tunic skirt, cloak, quiver -------------------------
    p = []
    cone(p, 0.292, 0.235, 0.180, (0, 0, -0.060), "oh_tealD", verts=16)
    box(p, (0.048, 0.100, 0.195), (0.160, 0.080, -0.095), "oh_leather", bevel=0.014)
    box(p, (0.048, 0.100, 0.195), (0.160, -0.080, -0.095), "oh_leather", bevel=0.014)
    for yy in (0.080, -0.080):
        sph(p, 0.026, (0.188, yy, -0.175), "oh_bronzeL", seg=8, ring=6)
    box(p, (0.420, 0.350, 0.390), (0, 0, 0.200), "oh_teal", bevel=0.038, seg=2)
    box(p, (0.445, 0.362, 0.200), (0.006, 0, 0.300), "oh_leather", bevel=0.028, seg=2)
    box(p, (0.452, 0.372, 0.052), (0.004, 0, 0.408), "oh_bronze", bevel=0.014)
    # diagonal strap + buckle
    box(p, (0.036, 0.360, 0.050), (0.238, 0, 0.292), "oh_leatherD", bevel=0.010,
        rot=(math.radians(34), 0, 0))
    prism(p, [(0.0, 0.052), (0.042, 0.0), (0.0, -0.052), (-0.042, 0.0)],
          0.034, "oh_bronzeL", axis="X", loc=(0.246, 0.0, 0.292), bevel=0.008)
    sph(p, 0.026, (0.266, 0, 0.292), "ether", scale=(0.5, 1, 1), seg=8, ring=6)
    # belt + diamond buckle
    box(p, (0.462, 0.372, 0.072), (0, 0, 0.030), "oh_leatherD", bevel=0.016)
    prism(p, [(0.0, 0.052), (0.044, 0.0), (0.0, -0.052), (-0.044, 0.0)],
          0.036, "oh_bronzeL", axis="X", loc=(0.242, 0, 0.030), bevel=0.008)
    sph(p, 0.024, (0.264, 0, 0.030), "ether", scale=(0.5, 1, 1), seg=8, ring=6)
    # pauldrons
    for sy in (1, -1):
        sph(p, 0.122, (0.010, sy * 0.200, 0.402), "oh_bronze",
            scale=(1.05, 1.0, 0.82), seg=12, ring=8)
        torus(p, 0.090, 0.024, (0.010, sy * 0.212, 0.378), "oh_bronzeL",
              rot=(0, 0, 0), maj=14, mino=5)
    # cloak + mantle
    box(p, (0.055, 0.410, 0.580), (-0.232, 0, 0.145), "oh_cloak",
        bevel=0.030, rot=(0, math.radians(-9), 0), seg=2)
    box(p, (0.036, 0.430, 0.048), (-0.262, 0, -0.128), "oh_tealL", bevel=0.012)
    box(p, (0.026, 0.060, 0.520), (-0.260, 0.11, 0.145), "oh_cloakL", bevel=0.008,
        rot=(0, math.radians(-9), 0))
    box(p, (0.205, 0.470, 0.140), (-0.040, 0, 0.430), "oh_cloak",
        bevel=0.055, rot=(0, math.radians(-8), 0), seg=2)
    # quiver on the back + glowing ether fletching
    box(p, (0.092, 0.096, 0.320), (-0.245, -0.110, 0.320), "oh_leatherD",
        bevel=0.030, rot=(0, math.radians(-20), math.radians(-10)), seg=2)
    cyl(p, 0.060, 0.040, (-0.292, -0.140, 0.462), "oh_bronze", verts=10,
        rot=(0, math.radians(-20), math.radians(-10)))
    for i, (ox, oy) in enumerate(((-0.02, 0.0), (0.035, 0.015), (-0.055, -0.020))):
        box(p, (0.022, 0.022, 0.150), (-0.300 + ox, -0.145 + oy, 0.545 + i * 0.012),
            "oh_woodL", bevel=0.004, rot=(0, math.radians(-20), math.radians(-10)))
        box(p, (0.052, 0.056, 0.070), (-0.320 + ox, -0.150 + oy, 0.605 + i * 0.012),
            "ether" if i == 0 else "etherM", bevel=0.014,
            rot=(0, math.radians(-20), math.radians(-10)))
    _reg(coll, reg, p, "HU_ohotnica_body", "hip", 0.019)

    # --- head: face, hood, orange braid -----------------------------
    p = []
    cyl(p, 0.085, 0.100, (0, 0, 0.020), "oh_skinD", verts=10)
    sph(p, 0.212, (0.020, 0, 0.235), "oh_skin", scale=(0.98, 0.95, 1.0), seg=18, ring=10)
    sph(p, 0.032, (0.222, 0, 0.180), "oh_skinD", seg=8, ring=6)
    for sy in (1, -1):
        sph(p, 0.040, (0.190, sy * 0.076, 0.242), "eye",
            scale=(0.48, 0.95, 1.15), seg=10, ring=7)
        sph(p, 0.013, (0.212, sy * 0.068, 0.260), "white", seg=8, ring=6)
        box(p, (0.022, 0.072, 0.020), (0.196, sy * 0.080, 0.302), "oh_hair",
            bevel=0.006, rot=(math.radians(sy * 10), 0, 0))
        sph(p, 0.028, (0.176, sy * 0.118, 0.196), "blush",
            scale=(0.35, 1.0, 0.65), seg=8, ring=6)
    # hair fringe
    for sy in (-0.055, 0.060):
        sph(p, 0.060, (0.190, sy, 0.332), "oh_hair", scale=(0.62, 0.88, 0.66),
            seg=10, ring=7)
    # hood: back shell + side cheeks + rim + drooping peak
    sph(p, 0.252, (-0.025, 0, 0.262), "oh_cloak", scale=(1.03, 1.0, 1.02),
        seg=18, ring=10)
    for sy in (1, -1):
        sph(p, 0.145, (0.025, sy * 0.172, 0.238), "oh_cloak",
            scale=(0.72, 0.50, 1.0), seg=12, ring=8)
    torus(p, 0.205, 0.042, (0.118, 0, 0.242), "oh_teal",
          rot=(0, math.pi / 2, 0), maj=20, mino=7)
    tube(p, [(-0.055, 0, 0.455), (-0.190, 0, 0.520), (-0.310, 0, 0.470),
             (-0.360, 0, 0.375)],
         [0.120, 0.100, 0.065, 0.026], "oh_cloakD", segs=9)
    # teal feather pin on the hood
    prism(p, [(0.0, 0.0), (0.070, 0.050), (0.135, 0.020), (0.075, -0.040)],
          0.030, "oh_tealL", axis="Y", loc=(-0.03, 0.185, 0.445),
          rot=(0, math.radians(-40), 0))
    sph(p, 0.030, (-0.020, 0.190, 0.430), "oh_bronzeL", seg=8, ring=6)
    # braid hanging over the front-left shoulder
    tube(p, [(0.095, 0.120, 0.205), (0.165, 0.148, 0.090),
             (0.205, 0.158, -0.035), (0.220, 0.160, -0.150)],
         [0.045, 0.056, 0.048, 0.026], "oh_hair", segs=8)
    cyl(p, 0.040, 0.050, (0.221, 0.161, -0.145), "oh_bronze", verts=8)
    _reg(coll, reg, p, "HU_ohotnica_head", "head", 0.016)

    # --- arms ------------------------------------------------------
    for side, jn in (("l", "arm_l"), ("r", "arm_r")):
        p = []
        box(p, (0.100, 0.108, 0.255), (0, 0, -0.125), "oh_teal", bevel=0.022, seg=2)
        box(p, (0.088, 0.096, 0.062), (0.004, 0, -0.202), "oh_bronze", bevel=0.012)
        sph(p, 0.058, (0.010, 0, -0.270), "oh_skin", seg=10, ring=8)
        _reg(coll, reg, p, "HU_ohotnica_arm_" + side, jn, 0.015)

    # --- recurve bow (on the left arm, held out at the side so it reads)
    p = []
    gy = 0.155
    gx, gz = 0.045, -0.265
    pts = [
        (gx - 0.095, gy, gz + 0.625), (gx - 0.010, gy, gz + 0.575),
        (gx + 0.062, gy, gz + 0.445), (gx + 0.080, gy, gz + 0.280),
        (gx + 0.062, gy, gz + 0.130), (gx + 0.018, gy, gz + 0.010),
        (gx - 0.010, gy, gz), (gx + 0.018, gy, gz - 0.010),
        (gx + 0.062, gy, gz - 0.075), (gx + 0.075, gy, gz - 0.140),
        (gx + 0.040, gy, gz - 0.195), (gx - 0.038, gy, gz - 0.235),
    ]
    rr = [0.026, 0.036, 0.045, 0.048, 0.042, 0.054, 0.058, 0.054, 0.042,
          0.048, 0.045, 0.026]
    tube(p, pts, rr, "oh_woodL", segs=8)
    # grip wrap + bronze limb fittings
    cyl(p, 0.062, 0.140, (gx - 0.004, gy, gz), "oh_leatherD", verts=10)
    for zz in (gz + 0.155, gz - 0.095):
        sph(p, 0.046, (gx + 0.058, gy, zz), "oh_bronze", seg=8, ring=6)
    sph(p, 0.036, (gx - 0.095, gy, gz + 0.625), "oh_bronzeL", seg=8, ring=6)
    sph(p, 0.036, (gx - 0.038, gy, gz - 0.235), "oh_bronzeL", seg=8, ring=6)
    # glowing ether runes + string
    sph(p, 0.030, (gx + 0.072, gy + 0.040, gz + 0.255), "ether", seg=8, ring=6)
    sph(p, 0.028, (gx + 0.072, gy + 0.040, gz - 0.120), "ether", seg=8, ring=6)
    tube(p, [(gx - 0.095, gy, gz + 0.625), (gx - 0.066, gy, gz),
             (gx - 0.038, gy, gz - 0.235)], 0.014, "ether", segs=5)
    # teal ribbon near the top limb
    prism(p, [(0.0, 0.0), (0.095, 0.050), (0.165, 0.010), (0.105, -0.050)],
          0.026, "oh_teal", axis="X", loc=(gx + 0.020, gy + 0.030, gz + 0.480),
          rot=(0, math.radians(-30), 0))
    _reg(coll, reg, p, "HU_ohotnica_bow", "arm_l", 0.014)

    # --- glowing ether arrow in the right hand (weapon joint) ------
    p = []
    tube(p, [(-0.150, 0, 0), (0.300, 0, 0)], 0.020, "etherM", segs=7)
    tube(p, [(-0.150, 0, 0.012), (0.300, 0, 0.012)], 0.007, "etherL", segs=5)
    cone(p, 0.062, 0.0, 0.150, (0.365, 0, 0), "ether", rot=(0, math.pi / 2, 0), verts=4)
    cone(p, 0.036, 0.0, 0.115, (0.352, 0, 0), "etherL", rot=(0, math.pi / 2, 0), verts=4)
    sph(p, 0.040, (0.305, 0, 0), "ether", seg=8, ring=6)
    for sy in (-1, 1):
        prism(p, [(-0.155, 0.0), (-0.085, 0.0), (-0.105, 0.055 * sy),
                  (-0.150, 0.040 * sy)], 0.020, "ether", axis="Z", loc=(0, 0, 0))
        prism(p, [(-0.150, 0.0), (-0.095, 0.0), (-0.112, -0.050 * sy),
                  (-0.148, -0.036 * sy)], 0.020, "etherM", axis="Z", loc=(0, 0, 0))
    _reg(coll, reg, p, "HU_ohotnica_arrow", "weapon", 0.010)

    rig["puff"] = U._build_puff(coll, reg)

    # --- flying arrow fx -------------------------------------------
    p = []
    tube(p, [(-0.20, 0, 0), (0.22, 0, 0)], 0.038, "ether", segs=7)
    tube(p, [(-0.20, 0, 0.014), (0.22, 0, 0.014)], 0.016, "etherL", segs=5)
    cone(p, 0.090, 0.0, 0.210, (0.330, 0, 0), "etherL",
         rot=(0, math.pi / 2, 0), verts=6)
    for sy in (-1, 1):
        prism(p, [(-0.23, 0.0), (-0.10, 0.0), (-0.13, 0.070 * sy),
                  (-0.21, 0.055 * sy)], 0.030, "etherM", axis="Z")
    rig["fx"] = _fx_wrap(coll, p, "HU_ohotnica_fx")
    return rig


def pose_ohotnica(rig, anim, frame):
    P, R, D = _mk()
    if anim == "idle":
        R("hip", ry=1.0 + (1.2 if frame else 0.0))
        D("hip", dz=0.014 if frame else 0.0)
        R("head", ry=-(1.0 if frame else 0.0), rz=(2.5 if frame else -1.5))
        R("arm_l", ry=-20.0 + (2.5 if frame else 0.0), rx=6.0)
        R("arm_r", ry=-20.0 + (3.0 if frame else 0.0), rx=-5.0)
        R("weapon", ry=20.0 - (3.0 if frame else 0.0))
        R("leg_l", ry=1.5)
        R("leg_r", ry=-1.5)
    elif anim == "walk":
        ph = 2.0 * math.pi * frame / 6.0
        s = math.sin(ph)
        R("hip", ry=5.0, rz=6.0 * s)
        D("hip", dz=0.028 * abs(math.cos(ph)))
        R("head", ry=-4.0, rz=-4.0 * s)
        R("leg_l", ry=30.0 * s)
        R("leg_r", ry=-30.0 * s)
        R("arm_l", ry=-22.0 + 4.0 * s, rx=6.0)
        R("arm_r", ry=-20.0 + 14.0 * s, rx=-5.0)
        R("weapon", ry=20.0 - 10.0 * s)
    elif anim == "attack":
        # hy, hz, arm_l ry, arm_l rx, arm_r ry, arm_r dx, arm_r dz, head ry, root dx
        table = [
            (-2.0, -3.0, -20.0, 6.0, -22.0, 0.000, 0.000, 2.0, 0.000),
            (-5.0, -10.0, -30.0, 8.0, -44.0, -0.080, 0.075, -4.0, -0.008),
            (8.0, 6.0, -34.0, 8.0, -62.0, 0.070, 0.055, 5.0, 0.018),
            (9.0, 7.0, -32.0, 8.0, -52.0, 0.040, 0.035, 6.0, 0.022),
            (1.0, 0.0, -20.0, 6.0, -21.0, 0.000, 0.000, 1.0, 0.006),
        ]
        hy, hz, al, alx, ar, adx, adz, hd, dx = table[frame]
        R("hip", ry=hy, rz=hz)
        R("head", ry=hd, rz=-hz * 0.4)
        R("arm_l", ry=al, rx=alx)
        R("arm_r", ry=ar, rx=-6.0)
        D("arm_r", dx=adx, dz=adz)
        R("weapon", ry=-ar)
        R("leg_l", ry=14.0 if frame in (2, 3) else -8.0)
        R("leg_r", ry=-14.0 if frame in (2, 3) else 8.0)
        D("root", dx=dx)
    elif anim == "death":
        table = [
            (0.000, -16.0, -6.0, -20.0, -44.0, 40.0, 6.0, -6.0),
            (-0.045, -8.0, 2.0, 8.0, -26.0, 30.0, -18.0, 14.0),
            (-0.085, 0.0, 7.0, 16.0, -8.0, 16.0, -38.0, 28.0),
            (-0.125, 6.0, 9.0, 22.0, 4.0, 10.0, -50.0, 36.0),
            (-0.165, 8.0, 10.0, 24.0, 8.0, 6.0, -54.0, 40.0),
        ]
        rz_, hy, hz, hd, al, ar, ll, lr = table[frame]
        D("root", dz=rz_)
        R("hip", ry=hy, rz=hz)
        R("head", ry=hd, rz=hz * 0.5)
        R("arm_l", ry=al, rx=10.0)
        R("arm_r", ry=ar, rx=-10.0)
        R("weapon", ry=-ar)
        R("leg_l", ry=ll)
        R("leg_r", ry=lr)
    return P


def fx_ohotnica(rig, anim, frame):
    if anim != "attack" or frame not in (2, 3):
        return None
    mats = rig.get("_mats") or {}
    root = mats.get("root")
    if not root:
        return None
    if frame == 2:
        return root @ Matrix.Translation((0.42, 0.0, 0.58)) @ Matrix.Scale(0.55, 4)
    return root @ Matrix.Translation((0.44, 0.0, 0.60)) @ Matrix.Scale(0.72, 4)


# ============================================================================
# HERO 3 — ISKROZHRETS, Ember Priest (burgundy-robed fire caster)
# ============================================================================
def build_iskrozhrets(coll, tier=0):
    reg = []
    rig = {"parts": reg, "puff": None, "fx": None, "unit": "iskrozhrets", "tier": 0, "scale": 1.0}

    # --- robe body (attached to hip; no legs, hem reaches the ground) ---
    p = []
    cone(p, 0.360, 0.245, 0.530, (0, 0, 0.005), "is_burg", verts=18)
    cone(p, 0.375, 0.355, 0.055, (0, 0, -0.238), "is_robeIn", verts=18)
    torus(p, 0.352, 0.038, (0, 0, -0.200), "is_orange", maj=20, mino=7)
    torus(p, 0.330, 0.022, (0, 0, -0.145), "is_gold", maj=20, mino=5)
    # flame-shaped tongues at the hem (3D, readable from every direction)
    for ang, cc in ((-150, "is_orange"), (-100, "is_gold"), (-50, "is_orange"),
                    (30, "is_orange"), (90, "is_gold"), (140, "is_orange")):
        a = math.radians(ang)
        bx, by = 0.315 * math.cos(a), 0.315 * math.sin(a)
        cone(p, 0.050, 0.0, 0.190, (bx, by, -0.155), cc,
             rot=(math.radians(12 * math.sin(a)), math.radians(16 * math.cos(a)), 0),
             verts=6)
    # front stole panel with gold stripe and ember runes
    box(p, (0.060, 0.170, 0.500), (0.318, 0, 0.000), "is_orange",
        bevel=0.020, rot=(0, math.radians(-12), 0), seg=2)
    box(p, (0.050, 0.076, 0.455), (0.336, 0, 0.000), "is_gold",
        bevel=0.016, rot=(0, math.radians(-12), 0))
    for zz in (-0.150, 0.010, 0.160):
        xx = 0.336 - (zz * math.tan(math.radians(-12))) + 0.030
        prism(p, [(0.0, 0.050), (0.036, 0.0), (0.0, -0.050), (-0.036, 0.0)],
              0.030, "ember", axis="X", loc=(xx, 0, zz))
    # upper torso + mantle
    box(p, (0.420, 0.345, 0.360), (0, 0, 0.225), "is_burg", bevel=0.038, seg=2)
    box(p, (0.460, 0.380, 0.140), (0, 0, 0.405), "is_burgD", bevel=0.048, seg=2)
    box(p, (0.452, 0.368, 0.046), (0.004, 0, 0.345), "is_orange", bevel=0.012)
    # sun medallion on chest
    cyl(p, 0.085, 0.036, (0.228, 0, 0.300), "is_gold", rot=(0, math.pi / 2, 0),
        verts=14, bevel=0.008)
    sph(p, 0.052, (0.252, 0, 0.300), "ember", scale=(0.55, 1, 1), seg=10, ring=7)
    for k in range(4):
        a = k * math.pi / 2.0 + 0.4
        box(p, (0.028, 0.024, 0.092), (0.226, 0.086 * math.cos(a),
                                       0.300 + 0.086 * math.sin(a)),
            "is_goldL", bevel=0.006, rot=(a - math.pi / 2, 0, 0))
    # belt sash + hanging ends
    torus(p, 0.252, 0.036, (0, 0, 0.060), "is_gold", maj=20, mino=6)
    sph(p, 0.055, (0.244, 0.060, 0.060), "is_orange", scale=(0.8, 1, 1), seg=10, ring=7)
    box(p, (0.036, 0.060, 0.190), (0.260, 0.095, -0.050), "is_gold",
        bevel=0.012, rot=(math.radians(-6), math.radians(8), 0))
    box(p, (0.036, 0.052, 0.160), (0.258, 0.025, -0.070), "is_orange",
        bevel=0.012, rot=(math.radians(4), math.radians(10), 0))
    # shoulder domes
    for sy in (1, -1):
        sph(p, 0.132, (0.0, sy * 0.200, 0.402), "is_burgD",
            scale=(1.05, 1.0, 0.82), seg=12, ring=8)
        sph(p, 0.038, (0.020, sy * 0.212, 0.468), "is_orange", seg=8, ring=6)
    _reg(coll, reg, p, "HU_iskrozhrets_body", "hip", 0.020)

    # --- head: hood, dark face, glowing fire eyes, bronze tiara ---
    p = []
    sph(p, 0.248, (-0.015, 0, 0.248), "is_burg", scale=(1.04, 1.0, 1.04),
        seg=18, ring=10)
    tube(p, [(-0.060, 0, 0.450), (-0.200, 0, 0.520), (-0.320, 0, 0.455),
             (-0.360, 0, 0.355)],
         [0.125, 0.105, 0.068, 0.026], "is_burgD", segs=9)
    for sy in (1, -1):
        sph(p, 0.140, (0.020, sy * 0.165, 0.228), "is_burg",
            scale=(0.78, 0.52, 1.02), seg=12, ring=8)
    # dark face cavity + glowing eyes
    sph(p, 0.188, (0.100, 0, 0.224), "is_dark", scale=(0.62, 0.95, 1.0),
        seg=16, ring=9)
    for sy in (1, -1):
        sph(p, 0.056, (0.210, sy * 0.078, 0.246), "fireY",
            scale=(0.44, 1.25, 0.64), seg=10, ring=7)
        sph(p, 0.028, (0.232, sy * 0.074, 0.249), "fireW",
            scale=(0.48, 1.0, 0.58), seg=8, ring=6)
    torus(p, 0.200, 0.034, (0.102, 0, 0.238), "is_orange",
          rot=(0, math.pi / 2, 0), maj=20, mino=7)
    torus(p, 0.196, 0.012, (0.132, 0, 0.238), "is_goldL",
          rot=(0, math.pi / 2, 0), maj=20, mino=5)
    # bronze flame tiara on the brow
    prism(p, [(-0.150, 0.0), (-0.132, 0.095), (-0.066, 0.030), (0.0, 0.165),
              (0.066, 0.030), (0.132, 0.095), (0.150, 0.0)],
          0.060, "is_bronze", axis="X", loc=(0.188, 0, 0.372),
          rot=(0, math.radians(-24), 0), bevel=0.014)
    sph(p, 0.042, (0.220, 0, 0.402), "fireG", scale=(0.7, 1, 1), seg=8, ring=6)
    for sy in (-1, 1):
        sph(p, 0.028, (0.198, sy * 0.106, 0.382), "ember",
            scale=(0.7, 1, 1), seg=8, ring=6)
    _reg(coll, reg, p, "HU_iskrozhrets_head", "head", 0.017)

    # --- arms with wide bell sleeves ---------------------------------
    for side, jn in (("l", "arm_l"), ("r", "arm_r")):
        p = []
        box(p, (0.130, 0.140, 0.215), (0, 0, -0.095), "is_burgD", bevel=0.026, seg=2)
        cone(p, 0.145, 0.098, 0.160, (0, 0, -0.205), "is_burg", verts=12)
        torus(p, 0.132, 0.028, (0, 0, -0.280), "is_orange", maj=14, mino=5)
        sph(p, 0.056, (0.012, 0, -0.300), "is_glove", seg=10, ring=7)
        _reg(coll, reg, p, "HU_iskrozhrets_arm_" + side, jn, 0.016)

    # --- staff in the left hand (arm_l): shaft planted, bronze bowl + flame
    p = []
    sx, sy_ = 0.030, 0.030
    dzs = -0.120
    cyl(p, 0.032, 1.240, (sx, sy_, 0.010), "is_wood", verts=10)
    for zz in (-0.420, -0.100, 0.220, 0.440, 0.585):
        cyl(p, 0.044, 0.050, (sx, sy_, zz), "is_bronze", verts=10, bevel=0.008)
    cone(p, 0.050, 0.035, 0.090, (sx, sy_, -0.585), "is_bronze", verts=8)
    # chalice bowl at the top
    cone(p, 0.070, 0.150, 0.150, (sx, sy_, 0.830 + dzs), "is_bronze", verts=14)
    torus(p, 0.150, 0.032, (sx, sy_, 0.905 + dzs), "is_bronzeL", maj=16, mino=6)
    torus(p, 0.090, 0.022, (sx, sy_, 0.760 + dzs), "is_gold", maj=14, mino=5)
    for k in range(4):
        a = math.radians(45 + k * 90)
        cone(p, 0.028, 0.0, 0.110,
             (sx + 0.030 * math.cos(a), sy_ + 0.130 * math.sin(a), 0.965 + dzs),
             "is_bronzeL", rot=(math.radians(-26 * math.sin(a)),
                                math.radians(26 * math.cos(a)), 0), verts=6)
    # glowing coals in the bowl
    for dx, dy, dz, rr, cc in ((0.0, 0.0, 0.915, 0.072, "emberD"),
                               (0.045, 0.030, 0.930, 0.056, "ember"),
                               (-0.040, 0.030, 0.930, 0.058, "fireG"),
                               (0.010, -0.035, 0.935, 0.052, "fireY")):
        sph(p, rr, (sx + dx, sy_ + dy, dz + dzs), cc, scale=(1, 1, 0.78),
            seg=8, ring=6)
    # 3D layered flame in the bowl
    flame3d(p, (sx, sy_, 0.930 + dzs), 0.270, 0.150, "fireR", "fireO", "fireG")
    flame3d(p, (sx + 0.015, sy_ + 0.020, 0.950 + dzs), 0.200, 0.105,
            "fireO", "fireG", "fireY")
    flame3d(p, (sx - 0.010, sy_ + 0.035, 0.965 + dzs), 0.135, 0.075,
            "fireG", "fireY", "fireW")
    # sparks around the bowl
    for dx, dy, dz, rr, cc in ((0.16, 0.05, 1.06, 0.028, "fireG"),
                               (-0.13, -0.02, 1.02, 0.024, "ember"),
                               (0.08, -0.10, 1.10, 0.022, "fireY"),
                               (-0.10, 0.09, 0.98, 0.026, "fireO"),
                               (0.18, -0.05, 0.92, 0.020, "ember")):
        ico(p, rr, (sx + dx, sy_ + dy, dz + dzs), cc, sub=1)
    _reg(coll, reg, p, "HU_iskrozhrets_staff", "arm_l", 0.014)

    # --- conjured palm flame (on weapon joint = right hand, kept upright) ---
    p = []
    flame3d(p, (0.025, 0.015, 0.015), 0.215, 0.105, "fireO", "fireG", "fireY")
    flame3d(p, (0.035, 0.030, 0.035), 0.145, 0.065, "fireG", "fireY", "fireW")
    sph(p, 0.050, (0.020, 0.010, 0.030), "fireY", scale=(1, 1, 0.85), seg=8, ring=6)
    ico(p, 0.020, (-0.02, 0.02, 0.20), "ember", sub=1)
    ico(p, 0.016, (0.06, -0.02, 0.17), "fireG", sub=1)
    _reg(coll, reg, p, "HU_iskrozhrets_palmfire", "weapon", 0.012)

    rig["puff"] = U._build_puff(coll, reg)

    # --- fireball fx ------------------------------------------------
    p = []
    sph(p, 0.135, (0, 0, 0), "fireG", seg=12, ring=8)
    sph(p, 0.095, (0.035, 0.015, 0.02), "fireY", seg=10, ring=8)
    sph(p, 0.055, (0.060, 0.020, 0.03), "fireW", seg=8, ring=6)
    for dy, dz, rr in ((-0.085, 0.055, 0.075), (0.070, 0.085, 0.090),
                       (0.0, -0.080, 0.080)):
        sph(p, rr, (-0.05, dy, dz), "fireO", seg=10, ring=7)
    for dy, dz, hh in ((-0.075, 0.045, 0.26), (0.065, 0.075, 0.30),
                       (0.0, -0.070, 0.25)):
        cone(p, 0.060, 0.0, hh, (-0.16, dy, dz), "fireR" if dy > 0 else "fireO",
             rot=(0, math.radians(-90), 0), verts=7)
    for i in range(6):
        a = i * math.pi / 3.0
        ico(p, 0.026, (math.cos(a) * 0.19, math.sin(a) * 0.15, 0.10 + 0.06 * (i % 2)),
            "fireY" if i % 2 else "ember", sub=1)
    rig["fx"] = _fx_wrap(coll, p, "HU_iskrozhrets_fx")
    return rig


def pose_iskrozhrets(rig, anim, frame):
    P, R, D = _mk()

    def arm_r_states(ry, rx=-5.0, dx=0.0, dz=0.0):
        R("arm_r", ry=ry, rx=rx)
        D("arm_r", dx=dx, dz=dz)
        R("weapon", ry=-ry, rx=-rx * 0.5)

    if anim == "idle":
        R("hip", ry=1.0 + (1.2 if frame else 0.0), rz=(1.2 if frame else -1.0))
        D("hip", dz=0.014 if frame else 0.0)
        R("head", ry=-(1.0 if frame else 0.0), rz=(2.5 if frame else -2.0))
        R("arm_l", ry=-4.0 + (2.0 if frame else 0.0), rx=3.0)
        arm_r_states(-14.0 + (4.0 if frame else 0.0), rx=5.0)
    elif anim == "walk":
        ph = 2.0 * math.pi * frame / 6.0
        s = math.sin(ph)
        R("hip", ry=6.0, rz=5.0 * s)
        D("root", dz=0.020 + 0.024 * abs(math.cos(ph)))
        R("head", ry=-4.0, rz=-3.5 * s)
        R("arm_l", ry=2.0 + 4.0 * s, rx=4.0)
        arm_r_states(-18.0 + 10.0 * s, rx=5.0)
    elif anim == "attack":
        # hy, hz, arm_l ry, arm_r ry, arm_r dx, arm_r dz, head ry, root dx, root dz
        table = [
            (-2.0, -3.0, -4.0, -14.0, 0.000, 0.000, 2.0, 0.000, 0.000),
            (-6.0, -9.0, -6.0, -34.0, -0.040, 0.060, -5.0, -0.010, 0.010),
            (10.0, 10.0, 10.0, -74.0, 0.060, 0.080, 6.0, 0.020, 0.002),
            (12.0, 12.0, 13.0, -80.0, 0.070, 0.085, 7.0, 0.024, 0.000),
            (1.0, 1.0, -4.0, -15.0, 0.000, 0.000, 1.0, 0.005, 0.000),
        ]
        hy, hz, al, ar, adx, adz, hd, dx, dz = table[frame]
        R("hip", ry=hy, rz=hz)
        R("head", ry=hd, rz=-hz * 0.4)
        R("arm_l", ry=al, rx=4.0)
        arm_r_states(ar, rx=-8.0, dx=adx, dz=adz)
        D("root", dx=dx, dz=dz)
    elif anim == "death":
        table = [
            (0.000, -8.0, -4.0, -10.0, 4.0, 40.0),
            (0.000, -4.0, 3.0, 8.0, 6.0, 30.0),
            (-0.004, 4.0, 7.0, 14.0, 9.0, 18.0),
            (-0.008, 8.0, 10.0, 20.0, 12.0, 12.0),
            (-0.012, 10.0, 10.0, 22.0, 14.0, 8.0),
        ]
        rz_, hy, hz, hd, al, ar = table[frame]
        D("root", dz=rz_)
        R("hip", ry=hy, rz=hz)
        R("head", ry=hd, rz=hz * 0.5)
        R("arm_l", ry=al, rx=10.0)
        arm_r_states(ar, rx=-10.0)
    return P


def fx_iskrozhrets(rig, anim, frame):
    if anim != "attack" or frame not in (2, 3):
        return None
    mats = rig.get("_mats") or {}
    root = mats.get("root")
    if not root:
        return None
    if frame == 2:
        return root @ Matrix.Translation((0.62, 0.0, 0.56)) @ Matrix.Scale(0.78, 4)
    return root @ Matrix.Translation((0.72, 0.0, 0.58)) @ Matrix.Scale(1.0, 4)


# ============================================================================
# HERO 4 — KLINOK, Dawn Blade (white-gold warrior, scarlet cape, dual blades)
# ============================================================================
def build_klinok(coll, tier=0):
    reg = []
    rig = {"parts": reg, "puff": None, "fx": None, "unit": "klinok", "tier": 0, "scale": 1.0}

    # --- legs ------------------------------------------------------
    for side, jn in (("l", "leg_l"), ("r", "leg_r")):
        p = []
        box(p, (0.150, 0.140, 0.205), (0, 0, -0.090), "kl_whiteSh", bevel=0.026, seg=2)
        box(p, (0.096, 0.155, 0.140), (0.036, 0, -0.098), "kl_white", bevel=0.020)
        box(p, (0.030, 0.162, 0.046), (0.082, 0, -0.100), "kl_gold", bevel=0.010)
        sph(p, 0.070, (0.030, 0, -0.170), "kl_gold", scale=(1.05, 0.95, 0.9),
            seg=10, ring=7)
        sph(p, 0.028, (0.088, 0, -0.170), "kl_goldL", seg=8, ring=6)
        box(p, (0.182, 0.152, 0.108), (0.030, 0, -0.243), "kl_whiteD", bevel=0.022, seg=2)
        box(p, (0.062, 0.125, 0.075), (0.112, 0, -0.250), "kl_gold", bevel=0.016)
        box(p, (0.082, 0.146, 0.036), (0.030, 0, -0.190), "kl_red", bevel=0.010)
        _reg(coll, reg, p, "HU_klinok_leg_" + side, jn, 0.015)

    # --- torso, skirt, cape ----------------------------------------
    p = []
    cone(p, 0.292, 0.232, 0.180, (0, 0, -0.060), "kl_red", verts=16)
    box(p, (0.045, 0.110, 0.195), (0.160, 0, -0.095), "kl_gold", bevel=0.012)
    prism(p, [(0.0, 0.060), (0.042, 0.0), (0.0, -0.060), (-0.042, 0.0)],
          0.030, "kl_goldL", axis="X", loc=(0.192, 0, -0.095))
    box(p, (0.420, 0.350, 0.390), (0, 0, 0.200), "kl_white", bevel=0.038, seg=2)
    box(p, (0.446, 0.364, 0.058), (0.004, 0, 0.406), "kl_gold", bevel=0.014)
    box(p, (0.446, 0.364, 0.056), (0.004, 0, 0.108), "kl_gold", bevel=0.014)
    box(p, (0.046, 0.070, 0.290), (0.222, 0, 0.260), "kl_gold", bevel=0.012)
    # sun emblem on chest
    cyl(p, 0.074, 0.030, (0.228, 0, 0.300), "kl_gold", rot=(0, math.pi / 2, 0),
        verts=14, bevel=0.008)
    for k in range(4):
        a = k * math.pi / 2.0 + 0.35
        box(p, (0.028, 0.022, 0.086), (0.226, 0.082 * math.cos(a),
                                       0.300 + 0.082 * math.sin(a)),
            "kl_goldL", bevel=0.006, rot=(a - math.pi / 2, 0, 0))
    sph(p, 0.040, (0.248, 0, 0.300), "kl_gem", scale=(0.55, 1, 1), seg=10, ring=7)
    # belt + red gem buckle
    box(p, (0.452, 0.366, 0.074), (0, 0, 0.030), "kl_gold", bevel=0.016)
    sph(p, 0.042, (0.238, 0, 0.030), "kl_gem", scale=(0.55, 1, 1), seg=10, ring=7)
    # pauldrons (white with gold rims)
    for sy in (1, -1):
        sph(p, 0.132, (0.010, sy * 0.198, 0.402), "kl_white",
            scale=(1.05, 1.0, 0.82), seg=12, ring=8)
        box(p, (0.108, 0.046, 0.042), (0.020, sy * 0.232, 0.378), "kl_gold",
            bevel=0.012, rot=(math.radians(sy * -18), 0, 0))
        prism(p, [(0.0, 0.040), (0.028, 0.0), (0.0, -0.040), (-0.028, 0.0)],
              0.028, "kl_goldL", axis="X", loc=(0.105, sy * 0.196, 0.405))
    # scarlet cape with gold hem + shoulder roll
    box(p, (0.055, 0.430, 0.590), (-0.232, 0, 0.135), "kl_red",
        bevel=0.030, rot=(0, math.radians(-10), 0), seg=2)
    box(p, (0.036, 0.452, 0.052), (-0.262, 0, -0.140), "kl_gold", bevel=0.012)
    box(p, (0.028, 0.070, 0.530), (-0.262, 0.115, 0.135), "kl_redL", bevel=0.010,
        rot=(0, math.radians(-10), 0))
    box(p, (0.028, 0.070, 0.530), (-0.262, -0.115, 0.135), "kl_redD", bevel=0.010,
        rot=(0, math.radians(-10), 0))
    box(p, (0.200, 0.470, 0.130), (-0.042, 0, 0.432), "kl_redD",
        bevel=0.050, rot=(0, math.radians(-8), 0), seg=2)
    _reg(coll, reg, p, "HU_klinok_body", "hip", 0.019)

    # --- head: face, golden hair, ponytail, tiara ---------------
    p = []
    cyl(p, 0.085, 0.100, (0, 0, 0.020), "kl_skinD", verts=10)
    sph(p, 0.220, (0.040, 0, 0.235), "kl_skin", scale=(0.97, 0.96, 1.0),
        seg=18, ring=10)
    sph(p, 0.032, (0.252, 0, 0.182), "kl_skinD", seg=8, ring=6)
    for sy in (1, -1):
        sph(p, 0.043, (0.208, sy * 0.080, 0.244), "kl_eye",
            scale=(0.50, 0.95, 1.20), seg=10, ring=7)
        sph(p, 0.014, (0.232, sy * 0.071, 0.262), "white", seg=8, ring=6)
        sph(p, 0.010, (0.226, sy * 0.090, 0.224), "white", seg=8, ring=6)
        box(p, (0.022, 0.076, 0.020), (0.212, sy * 0.082, 0.306), "kl_hairD",
            bevel=0.006, rot=(math.radians(sy * 12), 0, 0))
        sph(p, 0.028, (0.196, sy * 0.122, 0.196), "blush",
            scale=(0.35, 1.0, 0.65), seg=8, ring=6)
    # hair cap pulled well behind the face + top tufts + side locks
    sph(p, 0.225, (-0.090, 0, 0.305), "kl_hair", scale=(0.95, 1.02, 0.86),
        seg=18, ring=10)
    sph(p, 0.160, (-0.130, 0, 0.200), "kl_hair", scale=(0.90, 1.10, 1.00),
        seg=14, ring=9)
    box(p, (0.048, 0.086, 0.095), (0.172, 0, 0.405), "kl_hairL",
        bevel=0.018, rot=(0, math.radians(-10), 0))
    for sy in (1, -1):
        box(p, (0.050, 0.082, 0.105), (0.150, sy * 0.132, 0.388), "kl_hair",
            bevel=0.018, rot=(math.radians(sy * 10), math.radians(-14), 0))
        box(p, (0.062, 0.050, 0.205), (0.060, sy * 0.208, 0.195), "kl_hair",
            bevel=0.014, rot=(math.radians(sy * -5), 0, 0))
    # ponytail sweeping back-up
    tube(p, [(-0.060, 0, 0.455), (-0.190, 0, 0.535), (-0.320, 0, 0.520),
             (-0.420, 0, 0.425), (-0.455, 0, 0.295)],
         [0.055, 0.085, 0.090, 0.072, 0.026], "kl_hair", segs=9)
    tube(p, [(-0.095, 0.040, 0.500), (-0.200, 0.046, 0.555), (-0.315, 0.042, 0.545)],
         [0.030, 0.050, 0.038], "kl_hairL", segs=7)
    cyl(p, 0.066, 0.054, (-0.058, 0, 0.455), "kl_gold", rot=(0, math.radians(32), 0),
        verts=10, bevel=0.010)
    # tiara + red gem on the brow (clear of the eyes)
    box(p, (0.046, 0.230, 0.050), (0.226, 0, 0.338), "kl_gold", bevel=0.012,
        rot=(0, math.radians(-8), 0))
    prism(p, [(0.0, 0.070), (0.046, 0.0), (0.0, -0.060), (-0.046, 0.0)],
          0.036, "kl_goldL", axis="X", loc=(0.252, 0, 0.356),
          rot=(0, math.radians(-8), 0))
    sph(p, 0.030, (0.276, 0, 0.356), "kl_gem", scale=(0.55, 1, 1), seg=8, ring=6)
    _reg(coll, reg, p, "HU_klinok_head", "head", 0.016)

    # --- arms ------------------------------------------------------
    for side, jn in (("l", "arm_l"), ("r", "arm_r")):
        p = []
        box(p, (0.100, 0.108, 0.255), (0, 0, -0.125), "kl_whiteSh", bevel=0.022, seg=2)
        box(p, (0.088, 0.096, 0.062), (0.004, 0, -0.200), "kl_gold", bevel=0.012)
        sph(p, 0.060, (0.010, 0, -0.268), "kl_white", seg=10, ring=8)
        _reg(coll, reg, p, "HU_klinok_arm_" + side, jn, 0.015)

    # --- curved solar blade builder (relative to grip, +Z up, curves +X)
    def make_blade(p, pivot=None, rot_y_deg=0.0, rot_x_deg=0.0, off_y=0.0):
        bl = []
        cyl(bl, 0.032, 0.140, (0, 0, 0.000), "kl_grip", verts=10)
        sph(bl, 0.044, (0, 0, -0.072), "kl_gold", scale=(1, 1, 0.9), seg=10, ring=7)
        for zz in (-0.035, 0.025):
            torus(bl, 0.034, 0.012, (0, 0, zz), "kl_goldD", maj=12, mino=5)
        # sun-disc guard
        box(bl, (0.170, 0.075, 0.055), (0.0, 0, 0.090), "kl_gold", bevel=0.018)
        sph(bl, 0.044, (0.0, 0, 0.090), "kl_goldL", scale=(1.25, 1, 0.9), seg=10, ring=7)
        prism(bl, [(0.0, 0.040), (0.032, 0.0), (0.0, -0.040), (-0.032, 0.0)],
              0.040, "kl_gem", axis="Y", loc=(0.0, 0.0, 0.090))
        # crescent blade (flat XZ plane, normal Y, curves forward +X)
        outer = [(0.035, 0.125), (0.108, 0.310), (0.160, 0.520), (0.160, 0.690),
                 (0.095, 0.805), (0.010, 0.870)]
        inner = [(-0.040, 0.790), (-0.062, 0.655), (-0.048, 0.510), (-0.030, 0.330),
                 (-0.036, 0.140)]
        prism(bl, outer + inner, 0.046, "kl_bladeBody", axis="Y", bevel=0.010)
        # bright cutting edge along the outer curve
        tube(bl, [(u, 0.0, v) for (u, v) in
                  ((0.040, 0.140), (0.115, 0.310), (0.168, 0.520), (0.168, 0.690),
                   (0.100, 0.810), (0.012, 0.878))],
             [0.026, 0.027, 0.024, 0.022, 0.018, 0.010], "kl_bladeEdge", segs=7)
        # inner fiery fuller
        prism(bl, [(0.020, 0.250), (0.058, 0.430), (0.082, 0.600), (0.060, 0.735),
                   (0.040, 0.600), (0.022, 0.430)], 0.056, "kl_bladeM", axis="Y")
        # little sun-ray hook at blade base
        prism(bl, [(0.0, 0.0), (0.110, 0.030), (0.140, 0.0), (0.070, -0.026)],
              0.036, "kl_goldL", axis="Y", loc=(-0.030, 0.0, 0.140),
              rot=(0, math.radians(-18), 0))
        base = Vector(pivot) if pivot is not None else Vector((0, 0, 0))
        M = Matrix.Translation(base) @ Matrix.Translation((0.0, off_y, 0.0)) @ \
            Matrix.Rotation(math.radians(rot_y_deg), 4, "Y") @ \
            Matrix.Rotation(math.radians(rot_x_deg), 4, "X") @ \
            Matrix.Scale(0.70, 4)
        transform_parts(bl, M)
        p.extend(bl)

    # right blade on weapon joint: tilted outward (-Y) clear of the head
    p = []
    make_blade(p, off_y=-0.060, rot_x_deg=26.0)
    _reg(coll, reg, p, "HU_klinok_blade_r", "weapon", 0.011)

    # left blade rigid on arm_l: upright (+20 Y) and tilted outward (+Y)
    p = []
    make_blade(p, pivot=(0.010, 0.000, -0.268), rot_y_deg=20.0,
               rot_x_deg=-28.0, off_y=0.060)
    _reg(coll, reg, p, "HU_klinok_blade_l", "arm_l", 0.011)

    rig["puff"] = U._build_puff(coll, reg)

    # --- solar slash fx (two crossed glowing rings + core flash) ---
    p = []
    torus(p, 0.250, 0.026, (0, 0, 0), "kl_bladeM", rot=(math.pi / 2, 0, 0),
          maj=18, mino=6)
    torus(p, 0.195, 0.016, (0.02, 0.0, 0.02), "kl_bladeL", rot=(math.pi / 2, 0, 0),
          maj=16, mino=5)
    torus(p, 0.225, 0.020, (0, 0, 0), "kl_goldL", rot=(math.pi / 2, math.radians(58), 0),
          maj=16, mino=5)
    sph(p, 0.070, (0, 0, 0), "kl_bladeL", seg=10, ring=7)
    for i in range(6):
        a = i * math.pi / 3.0
        d = Vector((math.cos(a), 0.3 * math.sin(a), math.sin(a))).normalized()
        q = Vector((0, 0, 1)).rotation_difference(d)
        cone(p, 0.026, 0.0, 0.150, tuple(d * 0.265), "kl_bladeM",
             rot=tuple(q.to_euler()), verts=5)
    rig["fx"] = _fx_wrap(coll, p, "HU_klinok_fx")
    return rig


def pose_klinok(rig, anim, frame):
    P, R, D = _mk()

    def arms(al_ry, al_rx, ar_ry, ar_rx, wr):
        R("arm_l", ry=al_ry, rx=al_rx)
        R("arm_r", ry=ar_ry, rx=ar_rx)
        R("weapon", ry=wr)

    if anim == "idle":
        R("hip", ry=1.0 + (1.2 if frame else 0.0), rz=(1.5 if frame else -1.0))
        D("hip", dz=0.014 if frame else 0.0)
        R("head", ry=-(1.0 if frame else 0.0), rz=(2.0 if frame else -1.5))
        # arms slightly spread, blades upright in a guard stance
        arms(-20.0 + (2.0 if frame else 0.0), 16.0,
             -20.0 + (2.0 if frame else 0.0), -16.0, 20.0 - (2.0 if frame else 0.0))
        R("leg_l", ry=3.0)
        R("leg_r", ry=-3.0)
    elif anim == "walk":
        ph = 2.0 * math.pi * frame / 6.0
        s = math.sin(ph)
        R("hip", ry=5.0, rz=6.0 * s)
        D("hip", dz=0.028 * abs(math.cos(ph)))
        R("head", ry=-4.0, rz=-4.0 * s)
        R("leg_l", ry=30.0 * s)
        R("leg_r", ry=-30.0 * s)
        arms(-18.0 + 9.0 * s, 16.0, -18.0 - 9.0 * s, -16.0, 18.0 + 7.0 * s)
    elif anim == "attack":
        # hy, hz, al ry, al rx, ar ry, ar rx, weapon ry, head ry, dx, dz
        table = [
            (-2.0, -4.0, -20.0, 16.0, -20.0, -16.0, 20.0, 3.0, 0.000, 0.000),
            (-8.0, -18.0, 35.0, 26.0, 42.0, -28.0, -38.0, -5.0, -0.016, 0.005),
            (14.0, 18.0, -68.0, 4.0, -66.0, -8.0, 86.0, 8.0, 0.020, -0.012),
            (16.0, 20.0, -76.0, -4.0, -74.0, 2.0, 96.0, 9.0, 0.026, -0.015),
            (2.0, 2.0, -20.0, 16.0, -20.0, -16.0, 20.0, 2.0, 0.006, 0.000),
        ]
        hy, hz, al, alx, ar, arx, wr, hd, dx, dz = table[frame]
        R("hip", ry=hy, rz=hz)
        R("head", ry=hd, rz=-hz * 0.4)
        arms(al, alx, ar, arx, wr)
        R("leg_l", ry=18.0 if frame in (2, 3) else -10.0)
        R("leg_r", ry=-18.0 if frame in (2, 3) else 10.0)
        D("root", dx=dx, dz=dz)
    elif anim == "death":
        table = [
            (0.000, -16.0, -6.0, -20.0, -44.0, 40.0, 6.0, -6.0),
            (-0.045, -8.0, 2.0, 8.0, -26.0, 30.0, -18.0, 14.0),
            (-0.105, 0.0, 7.0, 16.0, -8.0, 16.0, -38.0, 28.0),
            (-0.160, 6.0, 9.0, 22.0, 4.0, 10.0, -50.0, 36.0),
            (-0.220, 8.0, 10.0, 24.0, 8.0, 6.0, -54.0, 40.0),
        ]
        rz_, hy, hz, hd, al, ar, ll, lr = table[frame]
        D("root", dz=rz_)
        R("hip", ry=hy, rz=hz)
        R("head", ry=hd, rz=hz * 0.5)
        R("arm_l", ry=al, rx=10.0)
        R("arm_r", ry=ar, rx=-10.0)
        R("weapon", ry=26.0 if frame > 1 else 20.0)
        R("leg_l", ry=ll)
        R("leg_r", ry=lr)
    return P


def fx_klinok(rig, anim, frame):
    if anim != "attack" or frame not in (2, 3):
        return None
    mats = rig.get("_mats") or {}
    root = mats.get("root")
    if not root:
        return None
    if frame == 2:
        return root @ Matrix.Translation((0.46, 0.0, 0.55)) @ \
            Matrix.Rotation(math.radians(-18), 4, "Y") @ Matrix.Scale(0.58, 4)
    return root @ Matrix.Translation((0.50, 0.0, 0.53)) @ \
        Matrix.Rotation(math.radians(22), 4, "Y") @ Matrix.Scale(0.68, 4)


# ============================================================================
# HERO 5 — GROZODERZHETS, Storm Lord (floating blue-violet mage)
# ============================================================================
def build_grozoderzhets(coll, tier=0):
    reg = []
    rig = {"parts": reg, "puff": None, "fx": None, "unit": "grozoderzhets", "tier": 0, "scale": 1.0}

    # --- wing-cloak + robe body (attached to hip) -------------------
    p = []
    for sy in (1, -1):
        # outer dark feather panel (in YZ plane, normal X, behind the torso)
        outer = [(0.120, 0.420), (0.310, 0.520), (0.470, 0.625), (0.615, 0.610),
                 (0.575, 0.490), (0.460, 0.390), (0.415, 0.285), (0.330, 0.345),
                 (0.245, 0.240), (0.165, 0.320)]
        inner = [(0.385 + (u - 0.385) * 0.68, 0.440 + (v - 0.440) * 0.68 + 0.010)
                 for (u, v) in outer]
        prism(p, [(sy * u, v) for (u, v) in outer], 0.080, "gr_blueD", axis="X",
              loc=(-0.165, 0, 0), bevel=0.024)
        prism(p, [(sy * u, v) for (u, v) in inner], 0.050, "gr_violet", axis="X",
              loc=(-0.105, 0, 0), bevel=0.018)
        # leading-edge blue trim
        tube(p, [(-0.160, sy * 0.140, 0.435), (-0.160, sy * 0.310, 0.530),
                 (-0.160, sy * 0.470, 0.630), (-0.150, sy * 0.610, 0.620)],
             [0.032, 0.040, 0.040, 0.024], "gr_blueL", segs=7)
        # feather ribs
        for u0, v0, u1, v1 in ((0.24, 0.45, 0.50, 0.56), (0.25, 0.38, 0.44, 0.40),
                               (0.28, 0.32, 0.39, 0.32)):
            tube(p, [(-0.080, sy * u0, v0), (-0.085, sy * (u0 + u1) * 0.5, v0 + 0.025),
                     (-0.085, sy * u1, v1)], [0.024, 0.026, 0.014],
                 "gr_violetD", segs=6)
        # silver wing tip
        sph(p, 0.036, (-0.150, sy * 0.605, 0.615), "gr_silverL", seg=8, ring=6)

    # floating robe: A-line cone with tattered strips and glowing rune hem
    cone(p, 0.320, 0.235, 0.520, (0, 0, -0.020), "gr_blue", verts=18)
    for ang, cc, drop in ((-150, "gr_violetD", 0.12), (-105, "gr_blueD", 0.15),
                          (-60, "gr_violetD", 0.11), (-15, "gr_blueD", 0.14),
                          (35, "gr_violetD", 0.12), (85, "gr_blueD", 0.15),
                          (135, "gr_violetD", 0.11), (180, "gr_blueD", 0.13)):
        a = math.radians(ang)
        bx, by = 0.295 * math.cos(a), 0.295 * math.sin(a)
        prism(p, [(-0.070, 0.0), (0.070, 0.0), (0.050, -0.090),
                  (0.010, -drop - 0.020), (-0.030, -drop), (-0.058, -0.085)],
              0.050, cc, axis="X",
              loc=(bx - 0.02, by, -0.270), rot=(0, 0, a), bevel=0.014)
    torus(p, 0.315, 0.030, (0, 0, -0.250), "gr_rune", maj=20, mino=6)
    torus(p, 0.300, 0.024, (0, 0, -0.190), "gr_silver", maj=20, mino=5)
    for ry, rz, rr in ((0.0, -0.090, 0.050), (-0.150, -0.150, 0.036)):
        rx = math.sqrt(max(0.0, 0.285 ** 2 - ry * ry)) + 0.022
        prism(p, [(0.0, rr), (rr * 0.72, 0.0), (0.0, -rr), (-rr * 0.72, 0.0)],
              0.026, "gr_rune", axis="X", loc=(rx, ry, rz))
    # torso + chest plate + trim
    box(p, (0.420, 0.345, 0.390), (0, 0, 0.205), "gr_blue", bevel=0.038, seg=2)
    box(p, (0.445, 0.360, 0.205), (0.005, 0, 0.305), "gr_violetD",
        bevel=0.028, seg=2)
    box(p, (0.055, 0.260, 0.042), (0.232, 0, 0.402), "gr_silver", bevel=0.010)
    box(p, (0.055, 0.260, 0.042), (0.232, 0, 0.218), "gr_silver", bevel=0.010)
    prism(p, [(0.0, 0.070), (0.048, 0.0), (0.0, -0.070), (-0.048, 0.0)],
          0.032, "gr_rune", axis="X", loc=(0.246, 0, 0.315))
    box(p, (0.452, 0.366, 0.070), (0, 0, 0.038), "gr_silver", bevel=0.016)
    sph(p, 0.040, (0.238, 0, 0.038), "gr_orb", scale=(0.55, 1, 1), seg=8, ring=6)
    # mantle + pauldrons + silver spikes
    box(p, (0.460, 0.420, 0.150), (-0.010, 0, 0.405), "gr_violetD",
        bevel=0.050, seg=2)
    for sy in (1, -1):
        sph(p, 0.135, (0.005, sy * 0.205, 0.402), "gr_violetD",
            scale=(1.05, 1.0, 0.82), seg=12, ring=8)
        box(p, (0.128, 0.050, 0.044), (0.020, sy * 0.236, 0.382), "gr_silver",
            bevel=0.012, rot=(math.radians(sy * -18), 0, 0))
        cone(p, 0.036, 0.0, 0.155, (0.0, sy * 0.238, 0.495), "gr_silverL",
             rot=(math.radians(-sy * 20), 0, 0), verts=6)
    # upswept high collar behind the head
    for sy in (1, -1):
        prism(p, [(sy * 0.085, 0.430), (sy * 0.185, 0.430), (sy * 0.330, 0.660),
                  (sy * 0.255, 0.685), (sy * 0.155, 0.565)], 0.070, "gr_blueD",
              axis="X", loc=(-0.100, 0, 0), bevel=0.018)
        tube(p, [(-0.060, sy * 0.190, 0.445), (-0.060, sy * 0.255, 0.560),
                 (-0.060, sy * 0.315, 0.655)], [0.028, 0.026, 0.018],
             "gr_silver", segs=6)
    _reg(coll, reg, p, "HU_grozoderzhets_body", "hip", 0.019)

    # --- head: pale storm sage, glowing eyes, white beard, cowl, crown
    p = []
    sph(p, 0.200, (0.045, 0, 0.220), "gr_skin", scale=(0.97, 0.96, 1.0),
        seg=18, ring=10)
    for sy in (1, -1):
        sph(p, 0.070, (0.205, sy * 0.078, 0.240), "gr_navyD",
            scale=(0.34, 1.12, 0.72), seg=10, ring=7)
        sph(p, 0.044, (0.228, sy * 0.072, 0.240), "gr_orb",
            scale=(0.38, 1.2, 0.50), seg=8, ring=6)
        sph(p, 0.020, (0.242, sy * 0.066, 0.242), "boltL",
            scale=(0.42, 1.0, 0.46), seg=6, ring=5)
        sph(p, 0.042, (0.200, sy * 0.084, 0.312), "gr_beard",
            scale=(0.46, 0.90, 0.34), seg=8, ring=6)
    sph(p, 0.026, (0.222, 0, 0.190), "gr_skinD", seg=8, ring=6)
    # white beard flowing down over the chest
    tube(p, [(0.180, 0, 0.125), (0.205, 0, 0.020), (0.215, 0, -0.095),
             (0.190, 0, -0.200)],
         [0.085, 0.110, 0.085, 0.020], "gr_beard", segs=9)
    for sy in (1, -1):
        tube(p, [(0.195, sy * 0.025, 0.170), (0.222, sy * 0.090, 0.142),
                 (0.205, sy * 0.150, 0.088)], [0.032, 0.035, 0.016],
             "gr_beard", segs=7)
    # cowl / hood behind the head + drooping peak
    sph(p, 0.242, (-0.135, 0, 0.248), "gr_blueD", scale=(1.0, 1.06, 1.06),
        seg=18, ring=10)
    for sy in (1, -1):
        sph(p, 0.145, (-0.070, sy * 0.170, 0.222), "gr_blueD",
            scale=(0.62, 0.50, 1.05), seg=12, ring=8)
    tube(p, [(-0.170, 0, 0.455), (-0.290, 0, 0.520), (-0.380, 0, 0.445),
             (-0.410, 0, 0.350)],
         [0.115, 0.100, 0.065, 0.026], "gr_navy", segs=9)
    # silver circlet + crown spikes + forehead gem
    torus(p, 0.222, 0.026, (-0.010, 0, 0.385), "gr_silver",
          rot=(math.radians(-4), 0, 0), maj=18, mino=6)
    cone(p, 0.048, 0.0, 0.170, (0.110, 0, 0.495), "gr_silverL",
         rot=(0, math.radians(8), 0), verts=6)
    for sy in (1, -1):
        cone(p, 0.042, 0.0, 0.145, (0.060, sy * 0.115, 0.470), "gr_silverL",
             rot=(math.radians(-sy * 16), 0, 0), verts=6)
        cone(p, 0.035, 0.0, 0.110, (0.015, sy * 0.180, 0.428), "gr_silver",
             rot=(math.radians(-sy * 28), 0, 0), verts=6)
    prism(p, [(0.0, 0.045), (0.034, 0.0), (0.0, -0.045), (-0.034, 0.0)],
          0.030, "gr_orbL", axis="X", loc=(0.212, 0, 0.380))
    _reg(coll, reg, p, "HU_grozoderzhets_head", "head", 0.017)

    # --- arms with wide sleeves -------------------------------------
    for side, jn in (("l", "arm_l"), ("r", "arm_r")):
        p = []
        box(p, (0.120, 0.130, 0.225), (0, 0, -0.100), "gr_blueD", bevel=0.026, seg=2)
        cone(p, 0.132, 0.090, 0.150, (0, 0, -0.195), "gr_blue", verts=12)
        torus(p, 0.120, 0.026, (0, 0, -0.268), "gr_silver", maj=14, mino=5)
        sph(p, 0.056, (0.010, 0, -0.292), "gr_skin", seg=10, ring=7)
        _reg(coll, reg, p, "HU_grozoderzhets_arm_" + side, jn, 0.015)

    # --- staff in left hand (arm_l): dark shaft, silver collar, twin orbs
    p = []
    sx, sy_ = 0.030, 0.030
    dzs = -0.220
    cyl(p, 0.032, 1.260, (sx, sy_, -0.005), "gr_wood", verts=10)
    for zz in (-0.430, -0.130, 0.210, 0.400, 0.565):
        cyl(p, 0.044, 0.048, (sx, sy_, zz), "gr_silver", verts=10, bevel=0.008)
    cone(p, 0.048, 0.014, 0.130, (sx, sy_, -0.585), "gr_silverD",
         rot=(math.pi, 0, 0), verts=8)
    cyl(p, 0.068, 0.110, (sx, sy_, 0.830 + dzs), "gr_silver", verts=12, bevel=0.014)
    torus(p, 0.075, 0.024, (sx, sy_, 0.885 + dzs), "gr_silverL", maj=14, mino=5)
    # crescent prongs
    tube(p, [(sx, sy_ + 0.01, 0.860 + dzs), (sx + 0.01, sy_ + 0.125, 0.905 + dzs),
             (sx + 0.015, sy_ + 0.190, 0.945 + dzs), (sx + 0.015, sy_ + 0.175, 0.985 + dzs)],
         [0.038, 0.032, 0.024, 0.016], "gr_silver", segs=7)
    tube(p, [(sx, sy_ - 0.01, 0.860 + dzs), (sx - 0.01, sy_ - 0.125, 0.890 + dzs),
             (sx - 0.015, sy_ - 0.190, 0.915 + dzs), (sx - 0.015, sy_ - 0.175, 0.955 + dzs)],
         [0.038, 0.032, 0.024, 0.016], "gr_silver", segs=7)
    # twin lightning orbs (flat glow + hot core)
    for ox, oy, oz, rr in ((0.015, 0.175, 0.985 + dzs, 0.082),
                           (-0.015, -0.175, 0.955 + dzs, 0.078)):
        sph(p, rr, (sx + ox, sy_ + oy, oz), "gr_orb", seg=10, ring=8)
        sph(p, rr * 0.62, (sx + ox + 0.020, sy_ + oy, oz + 0.015), "gr_orbL",
            seg=8, ring=6)
        sph(p, rr * 0.28, (sx + ox + 0.035, sy_ + oy, oz + 0.025), "boltL",
            seg=6, ring=5)
    # small crackling arcs between the orbs and above them
    tube(p, [(sx, sy_ + 0.14, 1.01 + dzs), (sx + 0.02, sy_ + 0.05, 1.055 + dzs),
             (sx, sy_ - 0.05, 1.02 + dzs), (sx - 0.01, sy_ - 0.14, 0.995 + dzs)],
         0.011, "boltM", segs=5)
    tube(p, [(sx, sy_ + 0.16, 1.02 + dzs), (sx + 0.02, sy_ + 0.09, 1.105 + dzs),
             (sx + 0.01, sy_ + 0.03, 1.06 + dzs)], 0.010, "bolt", segs=5)
    tube(p, [(sx, sy_ - 0.16, 0.99 + dzs), (sx - 0.02, sy_ - 0.10, 1.065 + dzs),
             (sx - 0.01, sy_ - 0.04, 1.03 + dzs)], 0.010, "bolt", segs=5)
    for dx, dy, dz, rr in ((0.09, 0.06, 1.09 + dzs, 0.018), (-0.06, 0.10, 1.06 + dzs, 0.016),
                           (0.05, -0.09, 1.07 + dzs, 0.017), (-0.07, -0.07, 1.03 + dzs, 0.015)):
        ico(p, rr, (sx + dx, sy_ + dy, dz), "boltL", sub=1)
    _reg(coll, reg, p, "HU_grozoderzhets_staff", "arm_l", 0.013)

    # --- channeled orb + sparks on right hand (weapon joint) -------
    p = []
    sph(p, 0.070, (0.030, 0.015, 0.045), "gr_orb", seg=10, ring=8)
    sph(p, 0.042, (0.048, 0.015, 0.062), "gr_orbL", seg=8, ring=6)
    sph(p, 0.020, (0.060, 0.015, 0.072), "boltL", seg=6, ring=5)
    tube(p, [(0.02, 0.015, 0.09), (0.06, 0.04, 0.14), (0.03, 0.07, 0.18)],
         0.012, "boltM", segs=5)
    tube(p, [(0.03, 0.01, 0.09), (0.09, -0.01, 0.13), (0.11, 0.01, 0.175)],
         0.012, "bolt", segs=5)
    ico(p, 0.018, (0.11, 0.06, 0.12), "boltL", sub=1)
    ico(p, 0.015, (-0.02, -0.04, 0.10), "boltM", sub=1)
    _reg(coll, reg, p, "HU_grozoderzhets_handorb", "weapon", 0.012)

    rig["puff"] = U._build_puff(coll, reg)

    # --- lightning strike fx (in root-local space: X forward, Z up) --
    p = []

    def zigzag(a, b, n=6, amp=0.09, seed=0.0):
        a, b = Vector(a), Vector(b)
        d = b - a
        t = d.normalized()
        u = Vector((0, 0, 1)) - t * t.z
        if u.length < 1e-4:
            u = Vector((1, 0, 0)) - t * t.x
        u.normalize()
        v = t.cross(u).normalized()
        pts = [a]
        for i in range(1, n):
            f = i / n
            r1 = math.sin(seed * 12.9898 + i * 78.233) * 43758.5453
            r1 = (r1 - math.floor(r1)) - 0.5
            r2 = math.sin(seed * 4.1414 + i * 21.17) * 27183.13
            r2 = (r2 - math.floor(r2)) - 0.5
            pts.append(a + d * f + u * (r1 * 2 * amp) + v * (r2 * 1.2 * amp))
        pts.append(b)
        return pts

    bolt_a = (0.14, 0.0, 0.84)
    bolt_b = (0.58, 0.0, 0.38)
    tube(p, zigzag(bolt_a, bolt_b, 7, 0.09, 3.0), 0.034, "boltM", segs=6)
    tube(p, [q + Vector((0.01, 0.01, 0.0)) for q in zigzag(bolt_a, bolt_b, 9, 0.050, 7.0)],
         0.017, "boltL", segs=5)
    tube(p, zigzag((0.36, 0.0, 0.60), (0.46, 0.12, 0.72), 4, 0.055, 5.0),
         0.020, "bolt", segs=5)
    tube(p, zigzag((0.44, 0.0, 0.50), (0.55, -0.10, 0.54), 4, 0.050, 8.0),
         0.018, "bolt", segs=5)
    # impact flash
    sph(p, 0.072, bolt_b, "boltL", seg=10, ring=7)
    sph(p, 0.046, bolt_b, "bolt", seg=8, ring=6)
    for i in range(6):
        a = i * math.pi / 3.0
        d = Vector((math.cos(a), 0.35 * math.sin(a), 0.45 * (-1 if i % 2 else 1)))
        d.normalize()
        q = Vector((0, 0, 1)).rotation_difference(d)
        cone(p, 0.024, 0.0, 0.120, tuple(Vector(bolt_b) + d * 0.095),
             "boltM", rot=tuple(q.to_euler()), verts=5)
    rig["fx"] = _fx_wrap(coll, p, "HU_grozoderzhets_fx")
    return rig


def pose_grozoderzhets(rig, anim, frame):
    P, R, D = _mk()
    hover = 0.160

    def arm_r_states(ry, rx=-8.0, dx=0.0, dz=0.0):
        R("arm_r", ry=ry, rx=rx)
        D("arm_r", dx=dx, dz=dz)
        R("weapon", ry=-ry, rx=-rx * 0.5)

    if anim == "idle":
        R("root", rz=0.0)
        D("root", dz=hover + (0.032 if frame else 0.0))
        R("hip", ry=-2.0 + (2.0 if frame else 0.0), rz=(1.5 if frame else -1.5))
        R("head", ry=1.0, rz=(3.0 if frame else -2.0))
        R("arm_l", ry=-12.0 + (3.0 if frame else 0.0), rx=4.0)
        arm_r_states(-24.0 + (5.0 if frame else 0.0), rx=-10.0)
    elif anim == "walk":
        ph = 2.0 * math.pi * frame / 4.0
        s = math.sin(ph)
        D("root", dz=hover + 0.045 * abs(math.cos(ph)), dx=0.018)
        R("hip", ry=12.0, rz=4.0 * s)
        R("head", ry=-8.0, rz=-3.0 * s)
        R("arm_l", ry=-18.0 + 6.0 * s, rx=6.0)
        arm_r_states(-28.0 + 8.0 * s, rx=12.0)
    elif anim == "attack":
        # hy, hz, al ry, ar ry, ar rx, ar dx, ar dz, head ry, root dx, root dz
        table = [
            (-3.0, -4.0, -12.0, -24.0, -10.0, 0.000, 0.000, 2.0, 0.000, 0.000),
            (-9.0, -12.0, 10.0, -108.0, -16.0, -0.030, 0.100, -6.0, -0.020, 0.045),
            (14.0, 12.0, -36.0, -82.0, -20.0, 0.070, 0.070, 7.0, 0.040, -0.020),
            (16.0, 14.0, -42.0, -88.0, -22.0, 0.075, 0.075, 8.0, 0.048, -0.024),
            (2.0, 0.0, -13.0, -26.0, -10.0, 0.000, 0.000, 1.0, 0.008, 0.000),
        ]
        hy, hz, al, ar, arx, adx, adz, hd, dx, dz = table[frame]
        R("hip", ry=hy, rz=hz)
        R("head", ry=hd, rz=-hz * 0.4)
        R("arm_l", ry=al, rx=4.0)
        arm_r_states(ar, rx=arx, dx=adx, dz=adz)
        D("root", dx=dx, dz=hover + dz)
    elif anim == "death":
        table = [
            (0.000, 0.000, -12.0, -6.0, -20.0, -44.0, 40.0),
            (0.035, -18.0, -4.0, 4.0, 8.0, -26.0, 30.0),
            (-0.010, -42.0, 6.0, 10.0, 16.0, -8.0, 16.0),
            (-0.075, -68.0, 12.0, 12.0, 22.0, 4.0, 10.0),
            (-0.140, -92.0, 15.0, 12.0, 24.0, 8.0, 6.0),
        ]
        dz, spin, hy, hz, hd, al, ar = table[frame]
        D("root", dz=hover + dz)
        R("root", rz=spin)
        R("hip", ry=hy, rz=hz)
        R("head", ry=hd, rz=hz * 0.5)
        R("arm_l", ry=al, rx=10.0)
        arm_r_states(ar, rx=-10.0)
    return P


def fx_grozoderzhets(rig, anim, frame):
    if anim != "attack" or frame not in (2, 3):
        return None
    mats = rig.get("_mats") or {}
    root = mats.get("root")
    if not root:
        return None
    if frame == 2:
        return root @ Matrix.Scale(0.88, 4)
    return root @ Matrix.Scale(1.0, 4)


# ---------------------------------------------------------------- registration
U.ORTHO.update({uid: 1.95 for uid in HERO_IDS})
U.TARGET_Z.update({uid: 0.44 * 1.95 for uid in HERO_IDS})

_BUILDERS = {
    "strazh": build_strazh,
    "ohotnica": build_ohotnica,
    "iskrozhrets": build_iskrozhrets,
    "klinok": build_klinok,
    "grozoderzhets": build_grozoderzhets,
}
_POSERS = {
    "strazh": pose_strazh,
    "ohotnica": pose_ohotnica,
    "iskrozhrets": pose_iskrozhrets,
    "klinok": pose_klinok,
    "grozoderzhets": pose_grozoderzhets,
}
_FX = {
    "strazh": fx_strazh,
    "ohotnica": fx_ohotnica,
    "iskrozhrets": fx_iskrozhrets,
    "klinok": fx_klinok,
    "grozoderzhets": fx_grozoderzhets,
}

for _uid in HERO_IDS:
    U.BUILDERS[_uid] = _BUILDERS[_uid]
    U.POSERS[_uid] = _POSERS[_uid]
    U.FX_FN[_uid] = _FX[_uid]
    U.ANIMS_BY_UNIT[_uid] = {"idle": 2, "walk": 4 if _uid == "grozoderzhets" else 6,
                             "attack": 5, "death": 5}
