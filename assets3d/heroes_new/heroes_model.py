"""SkyNew — 5 new hero portraits (Blender 5.x, EEVEE, toon style).

Standalone source for the "global heroes update" visual assets.  Nothing here
touches game code, the manifest, or other Blender collections.

Usage (headless, factory startup):

    blender -b --factory-startup --python assets3d/heroes_new/heroes_model.py
    blender -b --factory-startup --python assets3d/heroes_new/heroes_model.py -- --only strazh

Outputs:
    assets3d/_raw/heroes_new/<id>.png     raw RGBA render 512x640 (not flipped)
    assets3d/_raw/heroes_new/<id>.json    camera / anchor / shadow / glow points
    assets3d/heroes_new/heroes_scene.blend  saved source scene (all five, showcase row)

Then `python assets3d/heroes_new/encode_heroes.py` adds soft shadow + glow halos,
flips horizontally (game convention), writes WebP portraits/icons and the preview.

Style: flat 3-band toon materials, inverted-hull outline #2b2338, warm key light,
orthographic camera (azimuth 35 deg, elevation 20 deg, slightly above eye level),
transparent film, Standard view transform.  All five are built facing +X and
mirrored on export, so they face screen-right with the key light from upper-left.
"""

import bpy
import bmesh
import json
import math
import os
import sys
import time
from mathutils import Vector, Matrix, Euler

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.dirname(HERE)
ROOT = os.path.dirname(ASSETS)
sys.path.insert(0, os.path.join(ASSETS, "_template"))
import template_scene as T  # noqa: E402

W, H = 512, 640
CAM_AZ = 35.0
CAM_EL = 20.0
RAW_DIR = os.path.join(ASSETS, "_raw", "heroes_new")
OUT_DIR = HERE

# outline palette entry (template already has "ol": "#2b2338")
OL = "#2b2338"


# ============================================================================
#  palette — every hero has its own key prefix so materials never collide
# ============================================================================
PALETTE = {
    # ---- strazh (Citadel Guard): blue steel, gold, navy cloth
    "st_blue": "#4f74c8", "st_blueL": "#7f9ee6", "st_blueD": "#33509a",
    "st_navy": "#24356b", "st_navyD": "#182550",
    "st_steel": "#93a4c8", "st_steelL": "#c6d2ea", "st_steelD": "#5f6f93",
    "st_gold": "#f6c945", "st_goldL": "#ffe48f", "st_goldD": "#c48f1c",
    "st_leather": "#8a5a34", "st_leatherD": "#5f3a1c",
    "st_plume": "#3f7be0", "st_plumeL": "#6aa0f5", "st_dark": "#1b1730",
    "st_eye": "#b8f1ff", "st_glow": "#8fe8ff",

    # ---- ohotnica (Ether Huntress): teal-green cloak, leather, bronze, ether glow
    "oh_teal": "#2fae94", "oh_tealD": "#1d7a6c", "oh_tealL": "#63dcc2",
    "oh_cloak": "#1f8272", "oh_cloakD": "#155c52", "oh_cloakL": "#3aa895",
    "oh_leather": "#a06a3a", "oh_leatherD": "#6f4622", "oh_leatherL": "#cf9a5e",
    "oh_bronze": "#c58a3a", "oh_bronzeL": "#efc070", "oh_bronzeD": "#8a5a22",
    "oh_skin": "#ffd2a8", "oh_skinD": "#e8b48a", "oh_hair": "#d8602a",
    "oh_hairL": "#f28a44", "oh_wood": "#8a5a2e", "oh_woodD": "#5f3a1c",
    "oh_woodL": "#b98048", "oh_pants": "#27454c", "oh_pantsD": "#1a3138",
    "oh_leg": "#35525c",
    "ether": "#6ff0ff", "etherL": "#dffbff", "etherM": "#9ff6ff", "etherD": "#2fc8e0",
    "eye": "#2b2338", "white": "#ffffff", "blush": "#f09a8a",

    # ---- iskrozhrets (Ember Priest): burgundy/orange robes, bronze, living flame
    "is_burg": "#7a2233", "is_burgD": "#4e1524", "is_burgL": "#a83246",
    "is_orange": "#f0782a", "is_orangeD": "#b84d18", "is_orangeL": "#ffa24a",
    "is_gold": "#ffc23a", "is_goldL": "#ffe48f",
    "is_bronze": "#c58a3a", "is_bronzeL": "#efc070", "is_bronzeD": "#86551f",
    "is_dark": "#2a1622", "is_robeIn": "#3a1420", "is_glove": "#3b2430",
    "is_wood": "#5a3226", "is_woodD": "#3d2019", "is_woodL": "#7d4a34",
    "fireO": "#ff6a1f", "fireR": "#ff3f2a", "fireG": "#ffc23a",
    "fireY": "#ffe27a", "fireW": "#fff6d0", "ember": "#ffb347", "emberD": "#ff7a2a",

    # ---- klinok (Dawn Blade): golden-white armor, scarlet cape, golden hair
    "kl_white": "#f5efe0", "kl_whiteD": "#d7cdb8", "kl_whiteSh": "#ebe3d0",
    "kl_gold": "#f6c945", "kl_goldL": "#ffe89a", "kl_goldD": "#c48f1c",
    "kl_red": "#d8363e", "kl_redD": "#9f2230", "kl_redL": "#f25c5c",
    "kl_skin": "#ffd2a8", "kl_skinD": "#e8b48a", "kl_hair": "#ffd76a",
    "kl_hairL": "#fff0b0", "kl_hairD": "#d9a53a", "kl_grip": "#5a2a2e",
    "kl_bladeBody": "#ffcf4a", "kl_bladeEdge": "#fff7d6", "kl_bladeL": "#fffbe0",
    "kl_bladeM": "#ffd257", "kl_bladeG": "#ffb23a", "kl_gem": "#ff6b4a",
    "kl_eye": "#4a2f38",

    # ---- grozoderzhets (Storm Lord): blue-violet robes, wing-cloak, lightning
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
    "st_eye", "st_glow", "ether", "etherL", "etherM", "white", "eye",
    "fireO", "fireR", "fireG", "fireY", "fireW", "ember", "emberD",
    "kl_bladeEdge", "kl_bladeL", "kl_bladeM", "kl_bladeG", "kl_gem",
    "bolt", "boltL", "boltM", "boltD", "gr_orb", "gr_orbL", "gr_rune",
}

BANDS = {
    "st_eye": None, "st_glow": None, "ether": None, "etherL": None, "etherM": None,
    "white": None, "eye": None,
    "kl_bladeL": None, "kl_blade": None, "kl_bladeM": None, "kl_bladeG": None,
    "kl_gem": None,
    "bolt": None, "boltL": None, "boltM": None, "boltD": None,
    "gr_orb": None, "gr_orbL": None, "gr_rune": None,
}

# default toon look: bright, 3 crisp bands (tree-style)
DEFAULT_BANDS = (0.58, 0.84, 1.07)
DEFAULT_STOPS = (0.32, 0.61)
SOFT_KEYS = {"skin", "white_oth"}
CUSTOM = {
    # slightly brighter, softer shadows for skin / white cloth / hair
    "st_steelL": ((0.68, 0.88, 1.05), (0.28, 0.60)),
    "st_gold": ((0.72, 0.93, 1.10), (0.26, 0.58)),
    "st_goldL": ((0.76, 0.94, 1.08), (0.26, 0.58)),
    "oh_skin": ((0.68, 0.89, 1.05), (0.28, 0.60)),
    "oh_skinD": ((0.68, 0.89, 1.05), (0.28, 0.60)),
    "kl_skin": ((0.68, 0.89, 1.05), (0.28, 0.60)),
    "kl_skinD": ((0.68, 0.89, 1.05), (0.28, 0.60)),
    "kl_white": ((0.66, 0.87, 1.03), (0.27, 0.60)),
    "kl_whiteSh": ((0.66, 0.87, 1.03), (0.27, 0.60)),
    "kl_whiteD": ((0.66, 0.87, 1.03), (0.27, 0.60)),
    "kl_gold": ((0.72, 0.93, 1.10), (0.26, 0.58)),
    "kl_goldL": ((0.76, 0.94, 1.08), (0.26, 0.58)),
    "kl_hair": ((0.70, 0.90, 1.06), (0.27, 0.59)),
    "kl_hairL": ((0.76, 0.93, 1.06), (0.27, 0.59)),
    "kl_hairD": ((0.68, 0.89, 1.06), (0.27, 0.59)),
    "gr_silver": ((0.70, 0.90, 1.07), (0.27, 0.59)),
    "gr_silverL": ((0.76, 0.93, 1.06), (0.27, 0.59)),
    "gr_skin": ((0.68, 0.89, 1.05), (0.28, 0.60)),
    "gr_beard": ((0.72, 0.90, 1.05), (0.28, 0.60)),
    "is_burg": ((0.62, 0.86, 1.08), (0.30, 0.60)),
    "is_burgD": ((0.64, 0.87, 1.09), (0.30, 0.60)),
}
for _k in list(PALETTE):
    if "skin" in _k and _k not in CUSTOM:
        CUSTOM[_k] = ((0.68, 0.89, 1.05), (0.28, 0.60))

T.HEX.update(PALETTE)


def build_all_materials():
    for key in PALETTE:
        if key in FLAT_KEYS:
            T.MAT[key] = T.flat(key)
        else:
            bands, stops = CUSTOM.get(key, (DEFAULT_BANDS, DEFAULT_STOPS))
            T.MAT[key] = T.toon(key, bands=bands, stops=stops, name="H_" + key)
    T.MAT["ol"] = T.outline_mat()


# ============================================================================
#  geometry helpers
# ============================================================================
def _activate(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def _recalc(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()


def _bevel(ob, width, seg=2):
    if width and width > 0:
        _activate(ob)
        md = ob.modifiers.new("bev", "BEVEL")
        md.width = width
        md.segments = seg
        md.limit_method = "ANGLE"
        md.angle_limit = math.radians(40)
        bpy.ops.object.modifier_apply(modifier=md.name)


def _new_mesh_obj(verts, faces, mat, name="shape"):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.validate()
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    _recalc(ob)
    ob.data.materials.append(T.MAT[mat] if isinstance(mat, str) else mat)
    return ob


def box(p, size, loc, mat, bevel=0.03, rot=(0, 0, 0), seg=2):
    return T.cube(p, size, loc, rot=rot, bevel=bevel, mat=mat, seg=seg)


def sph(p, r, loc, mat, scale=(1, 1, 1), seg=18, ring=12, rot=(0, 0, 0)):
    o = T.sphere(p, r, loc, scale=scale, seg=seg, ring=ring, mat=mat)
    if any(rot):
        # T.sphere bakes loc/scale into the mesh (object matrix is identity), so rotate the
        # geometry about the sphere's own centre, not about the world origin.
        c = Vector(loc)
        M = Matrix.Translation(c) @ Euler(rot, "XYZ").to_matrix().to_4x4() @ Matrix.Translation(-c)
        o.data.transform(M)
        o.data.update()
    return o


def cyl(p, r, d, loc, mat, rot=(0, 0, 0), verts=16, bevel=0.0):
    return T.cyl(p, r, d, loc, rot=rot, verts=verts, mat=mat, bevel=bevel)


def cone(p, r1, r2, d, loc, mat, rot=(0, 0, 0), verts=16, bevel=0.0):
    return T.cone(p, r1, r2, d, loc, rot=rot, verts=verts, mat=mat, bevel=bevel)


def torus(p, R, r, loc, mat, rot=(0, 0, 0), maj=22, mino=8):
    return T.torus(p, R, r, loc, rot=rot, maj=maj, mino=mino, mat=mat)


def ico(p, r, loc, mat, sub=1, scale=(1, 1, 1)):
    return T.ico(p, r, loc, sub=sub, mat=mat, scale=scale)


def basis_matrix(origin, zdir, xhint=(1, 0, 0)):
    z = Vector(zdir).normalized()
    xh = Vector(xhint)
    x = xh - z * xh.dot(z)
    if x.length < 1e-6:
        xh = Vector((0, 1, 0))
        x = xh - z * xh.dot(z)
    x.normalize()
    y = z.cross(x).normalized()
    o = Vector(origin)
    return Matrix(((x.x, y.x, z.x, o.x),
                   (x.y, y.y, z.y, o.y),
                   (x.z, y.z, z.z, o.z),
                   (0.0, 0.0, 0.0, 1.0)))


def apply_matrix(objs, M):
    for o in objs:
        o.matrix_world = M @ o.matrix_world


def rot_about(objs, pivot, rx=0.0, ry=0.0, rz=0.0):
    p = Vector(pivot)
    R = Euler((math.radians(rx), math.radians(ry), math.radians(rz)), "XYZ").to_matrix().to_4x4()
    M = Matrix.Translation(p) @ R @ Matrix.Translation(-p)
    for o in objs:
        o.matrix_world = M @ o.matrix_world


def seg_box(p, a, b, sx, sy, mat, frac=0.5, off=(0.0, 0.0), bevel=0.03, extend=0.0,
            x_hint=(1, 0, 0), twist=0.0, seg=2):
    a = Vector(a)
    b = Vector(b)
    L = (b - a).length
    M = basis_matrix((0, 0, 0), b - a, x_hint)
    if twist:
        M = M @ Matrix.Rotation(math.radians(twist), 4, "Z")
    o = box(p, (sx, sy, L + extend), (0, 0, 0), mat, bevel=bevel, seg=seg)
    o.matrix_world = Matrix.Translation(a + (b - a) * frac) @ M @ o.matrix_world
    return o


def limb(p, a, b, r1, r2, mat, verts=14, frac=1.0, extend=0.0):
    """Tapered cone from a (r1) to b (r2)."""
    a = Vector(a)
    b = Vector(b)
    d = b - a
    L = d.length
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    rot = q.to_euler()
    c = a + d * (frac if extend == 0.0 else 0.5)
    return T.cone(p, r1, r2, L + extend, tuple(c), rot=tuple(rot), verts=verts, mat=mat)


def cyl_between(p, a, b, r, mat, verts=12, bevel=0.0):
    a = Vector(a)
    b = Vector(b)
    d = b - a
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    return T.cyl(p, r, d.length, tuple((a + b) * 0.5), rot=tuple(q.to_euler()),
                 verts=verts, mat=mat, bevel=bevel)


def prism(p, pts, depth, mat, axis="X", loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, seg=2):
    """Extruded 2D polygon.  axis X: (u,v)->(Y,Z); Y: (u,v)->(X,Z); Z: (u,v)->(X,Y)."""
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
    ob = _new_mesh_obj(verts, faces, mat, "prism")
    ob.location = loc
    ob.rotation_euler = rot
    _activate(ob)
    T._apply()
    _bevel(ob, bevel, seg)
    p.append(ob)
    return ob


def tube(p, pts, radius, mat, segs=8, caps=True, name="tube"):
    """Smooth tube along a polyline; radius may be a scalar or a per-point list."""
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
            faces.append((i * segs + k, i * segs + k2, (i + 1) * segs + k2, (i + 1) * segs + k))
    if caps:
        c0 = len(verts)
        verts.append(tuple(pts[0]))
        c1 = len(verts)
        verts.append(tuple(pts[-1]))
        for k in range(segs):
            k2 = (k + 1) % segs
            faces.append((c0, k2, k))
            faces.append((c1, (n - 1) * segs + k, (n - 1) * segs + k2))
    ob = _new_mesh_obj(verts, faces, mat, name)
    p.append(ob)
    return ob


def cloth(p, rows, thickness, mat, name="cloth"):
    """Closed thin cloth sheet from a grid of points (rows x cols)."""
    R = len(rows)
    C = len(rows[0])
    rows = [[Vector(q) for q in r] for r in rows]

    def normal(i, j):
        i0, i1 = max(0, i - 1), min(R - 1, i + 1)
        j0, j1 = max(0, j - 1), min(C - 1, j + 1)
        du = rows[i][j1] - rows[i][j0]
        dv = rows[i1][j] - rows[i0][j]
        nv = du.cross(dv)
        if nv.length < 1e-8:
            return Vector((1, 0, 0))
        return nv.normalized()

    verts = []
    for side in (-0.5, 0.5):
        for i in range(R):
            for j in range(C):
                verts.append(tuple(rows[i][j] + normal(i, j) * (thickness * side)))

    def idx(side, i, j):
        return side * R * C + i * C + j

    faces = []
    for i in range(R - 1):
        for j in range(C - 1):
            faces.append((idx(0, i, j), idx(0, i + 1, j), idx(0, i + 1, j + 1), idx(0, i, j + 1)))
            faces.append((idx(1, i, j), idx(1, i, j + 1), idx(1, i + 1, j + 1), idx(1, i + 1, j)))
    for j in range(C - 1):
        faces.append((idx(0, 0, j), idx(0, 0, j + 1), idx(1, 0, j + 1), idx(1, 0, j)))
        faces.append((idx(0, R - 1, j), idx(1, R - 1, j), idx(1, R - 1, j + 1), idx(0, R - 1, j + 1)))
    for i in range(R - 1):
        faces.append((idx(0, i, 0), idx(1, i, 0), idx(1, i + 1, 0), idx(0, i + 1, 0)))
        faces.append((idx(0, i, C - 1), idx(0, i + 1, C - 1), idx(1, i + 1, C - 1), idx(1, i, C - 1)))
    ob = _new_mesh_obj(verts, faces, mat, name)
    for poly in ob.data.polygons:
        poly.use_smooth = True
    p.append(ob)
    return ob


def flame(p, base, height, width, mat, az=0.0, depth=0.05, sway=0.18, flip=1.0):
    """Stylised 2D flame cut-out in the camera-facing vertical plane, rising from `base`."""
    bx, by, bz = base

    def outline(scale, sh):
        w = width * scale
        h = height * scale
        pts = [
            (-0.48 * w, 0.00),
            (-0.56 * w, 0.20 * h + sh),
            (-0.36 * w, 0.34 * h + sh),
            (-0.34 * w + sway * w * flip, 0.52 * h + sh),
            (-0.12 * w + sway * w * flip, 0.78 * h + sh),
            (0.02 * w * flip + sway * w * flip * 0.6, 1.00 * h + sh),
            (0.10 * w + sway * w * flip * 0.8, 0.74 * h + sh),
            (0.34 * w + sway * w * flip * 0.4, 0.60 * h + sh),
            (0.30 * w, 0.34 * h + sh),
            (0.54 * w, 0.18 * h + sh),
            (0.46 * w, 0.00),
        ]
        return pts

    parts = []
    # built in YZ plane (normal X) then rotated around Z so it faces the camera
    for sc, sh, dp, mt in ((1.0, 0.0, 0.0, mat[0]),
                           (0.68, 0.02 * height, 0.035, mat[1]),
                           (0.38, 0.03 * height, 0.065, mat[2])):
        pts = outline(sc, sh)
        o = prism(parts, [(u, v) for (u, v) in pts], depth + dp, mt, axis="X", loc=(0, 0, 0))
        # prism axis X: (u,v)->(Y,Z), centered at x=0.  Rotate so normal faces camera.
        M = Matrix.Translation(Vector(base)) @ Matrix.Rotation(math.radians(az), 4, "Z")
        o.matrix_world = M @ o.matrix_world
    p.extend(parts)
    return parts


def zigzag(a, b, n=5, amp=0.10, seed=0, jitter=0.35, normal_hint=(0, 0, 1)):
    """Jagged lightning polyline between a and b, deterministic."""
    a = Vector(a)
    b = Vector(b)
    d = b - a
    L = d.length
    t = d.normalized()
    nh = Vector(normal_hint)
    u = nh - t * nh.dot(t)
    if u.length < 1e-5:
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
        off = u * (r1 * 2.0 * amp) + v * (r2 * 2.0 * amp * jitter)
        pts.append(a + d * f + off)
    pts.append(b)
    return pts


# ============================================================================
#  scene / camera framing
# ============================================================================
def make_root(coll, name):
    root = bpy.data.objects.new(name, None)
    coll.objects.link(root)
    return root


def add_group(coll, root, parts, name, outline=0.024, smooth=True):
    if not parts:
        return None
    ob = T.join(parts, name, smooth=smooth)
    T.origin_to_world(ob)
    ob.parent = root
    ob.matrix_parent_inverse.identity()
    if outline and outline > 0:
        ol = T.outline_of(coll, ob, outline)
        T.origin_to_world(ol)
        ol.parent = root
        ol.matrix_parent_inverse.identity()
    return ob


def _cam_basis(az_deg, el_deg):
    az = math.radians(az_deg)
    el = math.radians(el_deg)
    cam_dir = Vector((math.cos(el) * math.cos(az), math.cos(el) * math.sin(az), math.sin(el)))
    right = Vector((-math.sin(az), math.cos(az), 0.0))
    up = cam_dir.cross(right).normalized()
    return cam_dir, right, up


def aim_cam(cam, target, az_deg=CAM_AZ, el_deg=CAM_EL, dist=16.0):
    cam_dir, right, up = _cam_basis(az_deg, el_deg)
    tgt = Vector(target)
    cam.location = tgt + cam_dir * dist
    cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()


def frame_hero(cam, coll, az_deg=CAM_AZ, el_deg=CAM_EL, fill_w=0.82, fill_h=0.87):
    """Fit all non-outline meshes of the collection into the 512x640 canvas."""
    cam_dir, right, up = _cam_basis(az_deg, el_deg)
    xs, ys = [], []
    for o in coll.objects:
        if o.type != "MESH" or o.get("sky_outline"):
            continue
        mw = o.matrix_world
        for v in o.data.vertices:
            wv = mw @ v.co
            xs.append(wv.dot(right))
            ys.append(wv.dot(up))
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    bw, bh = x1 - x0, y1 - y0
    aspect = W / float(H)
    view_h = max(bh / fill_h, bw / (fill_w * aspect))
    cx, cy = (x0 + x1) * 0.5, (y0 + y1) * 0.5
    target = right * cx + up * cy
    cam.data.type = "ORTHO"
    cam.data.sensor_fit = "VERTICAL"
    cam.data.ortho_scale = view_h
    aim_cam(cam, target, az_deg, el_deg)
    bpy.context.view_layer.update()
    return view_h


def _isolation(coll):
    """Render only objects from our active collection."""
    ours = set(o.name for o in coll.objects)
    for o in bpy.data.objects:
        o.hide_render = o.name not in ours


# ============================================================================
#  HERO 1 — STRAZH, Citadel Guard (tank)
# ============================================================================
def build_strazh(coll):
    root = make_root(coll, "HERO_strazh_root")
    g_body, g_head, g_arm, g_shield, g_fx = [], [], [], [], []
    meta = {"glow": [], "shadow": {"x": 0.0, "y": 0.0, "z": 0.0, "rx": 0.62, "alpha": 0.30}}

    # ---------------- legs / boots
    leg_data = [
        ((0.00, 0.15, 0.86), (0.05, 0.20, 0.50), (0.07, 0.23, 0.18)),
        ((0.00, -0.15, 0.86), (-0.01, -0.22, 0.50), (-0.01, -0.26, 0.18)),
    ]
    for hip, knee, ankle in leg_data:
        # thigh (navy cloth) + blue cuisse
        limb(g_body, hip, knee, 0.175, 0.14, "st_navy", verts=12)
        seg_box(g_body, hip, knee, 0.22, 0.27, "st_blueD", frac=0.56, off=(0.035, 0.0),
                bevel=0.055)
        seg_box(g_body, hip, knee, 0.05, 0.29, "st_gold", frac=0.92, off=(0.075, 0.0),
                bevel=0.018)
        # knee cop + gold stud
        sph(g_body, 0.145, (knee[0] + 0.05, knee[1], knee[2]), "st_blueL",
            scale=(1.05, 1.0, 0.95), seg=14, ring=9)
        sph(g_body, 0.055, (knee[0] + 0.16, knee[1], knee[2] + 0.01), "st_gold", seg=10, ring=8)
        # shin greave
        limb(g_body, knee, ankle, 0.135, 0.118, "st_blue", verts=12)
        seg_box(g_body, knee, ankle, 0.17, 0.21, "st_blueL", frac=0.55, off=(0.04, 0.0),
                bevel=0.045)
        seg_box(g_body, knee, ankle, 0.045, 0.22, "st_gold", frac=0.18, off=(0.10, 0.0),
                bevel=0.015)
        # armored boot
        ax, ay = ankle[0], ankle[1]
        box(g_body, (0.37, 0.255, 0.19), (ax + 0.06, ay, 0.115), "st_steelD", bevel=0.055, seg=2)
        box(g_body, (0.15, 0.26, 0.165), (ax + 0.215, ay, 0.115), "st_blueL", bevel=0.045)
        box(g_body, (0.085, 0.25, 0.12), (ax + 0.285, ay, 0.10), "st_gold", bevel=0.03)
        box(g_body, (0.39, 0.27, 0.055), (ax + 0.065, ay, 0.03), "st_navyD", bevel=0.02)

    # ---------------- hips, belt, tabard
    box(g_body, (0.44, 0.64, 0.32), (0.0, 0.0, 0.93), "st_navy", bevel=0.10, seg=2)
    box(g_body, (0.54, 0.80, 0.135), (0.015, 0.0, 1.01), "st_gold", bevel=0.045, seg=2)
    box(g_body, (0.57, 0.30, 0.15), (0.015, 0.0, 1.01), "st_leather", bevel=0.03)
    # buckle diamond + gem
    prism(g_body, [(0.0, 0.115), (0.10, 0.0), (0.0, -0.115), (-0.10, 0.0)], 0.075, "st_goldL",
          axis="X", loc=(0.295, 0.0, 1.01), bevel=0.02)
    sph(g_body, 0.048, (0.315, 0.0, 1.01), "st_glow", scale=(0.5, 1.0, 1.0), seg=12, ring=8)
    # tabard hanging between legs
    prism(g_body, [(-0.165, 0.94), (0.165, 0.94), (0.165, 0.60), (0.0, 0.44), (-0.165, 0.60)],
          0.055, "st_gold", axis="X", loc=(0.275, 0.0, 0.0), bevel=0.015)
    prism(g_body, [(-0.125, 0.92), (0.125, 0.92), (0.125, 0.62), (0.0, 0.50), (-0.125, 0.62)],
          0.07, "st_navy", axis="X", loc=(0.288, 0.0, 0.0), bevel=0.015)
    # small tower on tabard
    box(g_body, (0.035, 0.13, 0.17), (0.332, 0.0, 0.76), "st_gold", bevel=0.012)
    for yy in (-0.05, 0.0, 0.05):
        box(g_body, (0.035, 0.035, 0.05), (0.332, yy, 0.865), "st_gold", bevel=0.008, seg=1)
    box(g_body, (0.04, 0.055, 0.085), (0.336, 0.0, 0.725), "st_navyD", bevel=0.012, seg=1)

    # ---------------- torso
    sph(g_body, 0.44, (0.02, 0.0, 1.30), "st_blue", scale=(0.80, 0.99, 0.88), seg=22, ring=14)
    box(g_body, (0.54, 0.66, 0.42), (0.06, 0.0, 1.37), "st_blueL", bevel=0.125, seg=3)
    box(g_body, (0.48, 0.54, 0.22), (0.05, 0.0, 1.12), "st_blue", bevel=0.085, seg=2)
    box(g_body, (0.58, 0.70, 0.06), (0.045, 0.0, 1.175), "st_gold", bevel=0.022)
    box(g_body, (0.57, 0.56, 0.055), (0.075, 0.0, 1.52), "st_gold", bevel=0.02)
    # chest tower emblem
    ex = 0.335
    box(g_body, (0.05, 0.17, 0.20), (ex, 0.0, 1.37), "st_gold", bevel=0.018, seg=1)
    for yy in (-0.065, 0.0, 0.065):
        box(g_body, (0.05, 0.045, 0.065), (ex, yy, 1.505), "st_gold", bevel=0.012, seg=1)
    box(g_body, (0.055, 0.07, 0.10), (ex + 0.005, 0.0, 1.33), "st_blueD", bevel=0.014, seg=1)
    # rivets
    for yy in (-0.25, 0.0, 0.25):
        sph(g_body, 0.038, (0.33, yy, 1.555), "st_goldL", seg=10, ring=8)
    # collar
    cyl(g_body, 0.225, 0.15, (0.01, 0.0, 1.68), "st_steelD", verts=18)
    torus(g_body, 0.225, 0.042, (0.01, 0.0, 1.635), "st_gold", maj=22, mino=8)

    # ---------------- pauldrons
    for sy in (1, -1):
        sph(g_body, 0.275, (0.0, 0.48 * sy, 1.59), "st_blueL", scale=(1.0, 1.0, 0.84),
            seg=18, ring=11)
        sph(g_body, 0.20, (0.0, 0.54 * sy, 1.41), "st_blue", scale=(0.95, 0.95, 0.75),
            seg=16, ring=10)
        # gold ridge crest
        prism(g_body, [(-0.13, 0.0), (0.0, 0.15), (0.13, 0.0), (0.0, -0.08)], 0.09, "st_gold",
              axis="Z", loc=(-0.01, 0.49 * sy, 1.81), bevel=0.02)
        sph(g_body, 0.055, (-0.01, 0.51 * sy, 1.70), "st_goldL", seg=10, ring=8)
        sph(g_body, 0.045, (0.22, 0.48 * sy, 1.60), "st_gold", seg=10, ring=8)

    # ---------------- cape (navy, gold hem), flowing slightly back
    R, C = 6, 7
    rows = []
    for i in range(R):
        tt = i / (R - 1)
        zc = 1.64 - 1.42 * tt
        cx = -0.27 - 0.22 * tt
        cy = 0.02 + 0.10 * tt
        wd = 0.70 + 0.42 * tt
        row = []
        for j in range(C):
            u = -1.0 + 2.0 * j / (C - 1)
            y = cy + u * wd * 0.5 + 0.05 * tt * math.sin(u * 3.0 + tt * 4.0)
            x = cx - 0.07 * (1.0 - u * u) * (0.35 + 0.65 * tt)
            z = zc
            if i == R - 1:
                z += 0.075 * math.cos(u * 6.5 + 0.4)
            row.append((x, y, z))
        rows.append(row)
    cloth(g_body, rows, 0.06, "st_navy", "cape")
    hem_pts = [Vector(rows[-1][j]) + Vector((0.0, 0.0, 0.0)) for j in range(C)]
    tube(g_body, hem_pts, 0.04, "st_gold", segs=8)
    # inner lighter stripe
    mid_pts = [Vector(rows[2][j]) + Vector((-0.045, 0.0, 0.0)) for j in (1, 2, 3, 4, 5)]
    # (kept simple: a second short mantle over shoulders at the back)
    box(g_body, (0.20, 0.60, 0.28), (-0.27, 0.0, 1.52), "st_navy", bevel=0.07)

    # ---------------- right arm + warhammer (screen right after flip)
    sh_r = Vector((-0.02, -0.48, 1.58))
    el_r = Vector((-0.09, -0.75, 1.22))
    hand_r = Vector((0.16, -0.65, 1.31))
    limb(g_arm, sh_r, el_r, 0.155, 0.135, "st_blueD", verts=14)
    sph(g_arm, 0.145, tuple(el_r), "st_blueL", scale=(1.0, 1.0, 1.0), seg=16, ring=10)
    limb(g_arm, el_r, hand_r, 0.135, 0.12, "st_blue", verts=14)
    seg_box(g_arm, el_r, hand_r, 0.175, 0.185, "st_blueL", frac=0.62, off=(0.02, 0.0), bevel=0.04)
    # gold cuff
    cuff_d = (hand_r - el_r).normalized()
    cyl_between(g_arm, el_r + (hand_r - el_r) * 0.80, el_r + (hand_r - el_r) * 0.92,
                0.145, "st_gold", verts=16)
    sph(g_arm, 0.125, tuple(hand_r), "st_steelD", seg=14, ring=10)

    # hammer local frame
    zm = Vector((0.30, 0.03, 0.95)).normalized()
    Mp = basis_matrix((0, 0, 0), zm, (0.95, 0.0, -0.32))
    origin = hand_r - zm * 0.74
    Mh = Matrix.Translation(origin) @ Mp
    hp = []
    cyl(hp, 0.048, 1.86, (0, 0, 0.93), "st_blueD", verts=14)
    cyl(hp, 0.060, 0.40, (0, 0, 0.74), "st_leather", verts=14)
    for zz in (0.56, 0.92):
        cyl(hp, 0.068, 0.05, (0, 0, zz), "st_gold", verts=14)
    sph(hp, 0.085, (0, 0, 0.02), "st_gold", scale=(1, 1, 0.9), seg=14, ring=9)
    # hammer head
    box(hp, (0.56, 0.36, 0.32), (0, 0, 1.74), "st_blue", bevel=0.065, seg=2)
    box(hp, (0.21, 0.39, 0.35), (0, 0, 1.74), "st_gold", bevel=0.045, seg=2)
    for sx in (-1, 1):
        box(hp, (0.09, 0.375, 0.335), (sx * 0.275, 0, 1.74), "st_steelL", bevel=0.03)
        sph(hp, 0.062, (sx * 0.325, 0, 1.74), "st_gold", scale=(0.7, 1, 1), seg=12, ring=8)
        for sy in (-1, 1):
            box(hp, (0.13, 0.035, 0.18), (sx * 0.20, sy * 0.175, 1.74), "st_blueL", bevel=0.02)
    for sy in (-1, 1):
        sph(hp, 0.058, (0.0, sy * 0.195, 1.74), "st_goldL", seg=12, ring=8)
    # cyan rune on the hammer head faces (visible from camera side +Y_local)
    prism(hp, [(0.0, 0.085), (0.07, 0.0), (0.0, -0.085), (-0.07, 0.0)], 0.035, "st_glow",
          axis="X", loc=(0.0, 0.205, 1.74), bevel=0.0)
    apply_matrix(hp, Mh)
    g_arm.extend(hp)
    hammer_tip = Mh @ Vector((0.0, 0.21, 1.74))

    # ---------------- left arm (behind the shield)
    sh_l = Vector((0.04, 0.48, 1.58))
    el_l = Vector((0.14, 0.72, 1.24))
    hand_l = Vector((0.36, 0.60, 1.16))
    limb(g_arm, sh_l, el_l, 0.155, 0.135, "st_blueD", verts=14)
    sph(g_arm, 0.145, tuple(el_l), "st_blueL", seg=16, ring=10)
    limb(g_arm, el_l, hand_l, 0.135, 0.12, "st_blue", verts=14)
    sph(g_arm, 0.125, tuple(hand_l), "st_steelD", seg=14, ring=10)

    # ---------------- tower shield (screen left after flip)
    shield_c = Vector((0.46, 0.49, 1.00))
    sp = []
    outer = [(-0.43, 0.58), (-0.32, 0.68), (0.0, 0.72), (0.32, 0.68), (0.43, 0.58),
             (0.47, 0.20), (0.44, -0.42), (0.28, -0.62), (0.0, -0.73), (-0.28, -0.62),
             (-0.44, -0.42), (-0.47, 0.20)]
    inner = [(u * 0.87, v * 0.87 + 0.005) for (u, v) in outer]
    panel = [(u * 0.70, v * 0.70 + 0.02) for (u, v) in outer]
    prism(sp, outer, 0.15, "st_gold", axis="X", bevel=0.03)
    prism(sp, inner, 0.20, "st_blue", axis="X", loc=(0.01, 0, 0), bevel=0.035)
    prism(sp, panel, 0.055, "st_blueD", axis="X", loc=(0.135, 0, 0.02), bevel=0.02)
    # cross bands
    box(sp, (0.035, 0.07, 1.02), (0.17, 0.0, -0.01), "st_gold", bevel=0.012)
    box(sp, (0.035, 0.62, 0.07), (0.17, 0.0, 0.36), "st_gold", bevel=0.012)
    # citadel emblem: gold tower with crenellations + dark gate
    exs = 0.178
    box(sp, (0.045, 0.27, 0.36), (exs, 0.0, 0.075), "st_goldL", bevel=0.018, seg=1)
    for yy in (-0.095, 0.0, 0.095):
        box(sp, (0.045, 0.065, 0.09), (exs, yy, 0.305), "st_goldL", bevel=0.014, seg=1)
    box(sp, (0.045, 0.36, 0.055), (exs, 0.0, -0.13), "st_goldL", bevel=0.016, seg=1)
    box(sp, (0.05, 0.115, 0.15), (exs + 0.008, 0.0, -0.01), "st_blueD", bevel=0.018, seg=1)
    cyl(sp, 0.057, 0.05, (exs + 0.008, 0.0, 0.065), "st_blueD", rot=(0, math.pi / 2, 0),
        verts=14)
    # side turrets
    for yy in (-0.175, 0.175):
        box(sp, (0.04, 0.075, 0.20), (exs, yy, -0.02), "st_gold", bevel=0.014, seg=1)
        cone(sp, 0.062, 0.0, 0.11, (exs, yy, 0.13), "st_goldL", verts=4,
             rot=(0, 0, math.radians(45)))
    # gem above the gate + rivets
    prism(sp, [(0.0, 0.055), (0.045, 0.0), (0.0, -0.055), (-0.045, 0.0)], 0.04, "st_glow",
          axis="X", loc=(exs + 0.04, 0.0, 0.175), bevel=0.0)
    for (yy, zz) in ((-0.30, 0.44), (0.30, 0.44), (-0.34, -0.34), (0.34, -0.34)):
        sph(sp, 0.042, (0.14, yy, zz), "st_goldL", seg=10, ring=8)
    # transform: face forward, slightly toward camera
    Ms = Matrix.Translation(shield_c) @ Matrix.Rotation(math.radians(22), 4, "Z") \
        @ Matrix.Rotation(math.radians(-4), 4, "Y")
    apply_matrix(sp, Ms)
    g_shield.extend(sp)
    gem_w = Ms @ Vector((exs + 0.075, 0.0, 0.175))

    # ---------------- head / great helm
    hp2 = g_head
    sph(hp2, 0.285, (0.0, 0.0, 2.02), "st_blueL", scale=(1.0, 1.0, 1.02), seg=22, ring=14)
    box(hp2, (0.19, 0.37, 0.35), (0.165, 0.0, 1.965), "st_blue", bevel=0.075, seg=2)
    box(hp2, (0.17, 0.31, 0.15), (0.195, 0.0, 1.80), "st_steelD", bevel=0.05, seg=2)
    # visor slit + glowing eyes
    box(hp2, (0.065, 0.31, 0.075), (0.252, 0.0, 2.035), "st_dark", bevel=0.016, seg=1)
    for sy in (-1, 1):
        sph(hp2, 0.042, (0.283, sy * 0.085, 2.035), "st_eye", scale=(0.45, 1.05, 0.82),
            seg=12, ring=8, rot=(0, 0, 0))
    # gold nose guard + brow
    box(hp2, (0.06, 0.06, 0.34), (0.268, 0.0, 2.03), "st_gold", bevel=0.018, seg=1)
    box(hp2, (0.06, 0.35, 0.06), (0.252, 0.0, 2.10), "st_gold", bevel=0.018, seg=1)
    # gold crown band + rivets
    torus(hp2, 0.272, 0.048, (0.0, 0.0, 1.845), "st_gold", maj=24, mino=8)
    for sy in (-0.16, 0.0, 0.16):
        sph(hp2, 0.04, (0.245, sy, 1.845), "st_goldL", seg=10, ring=8)
    # crest fin (gold) + blue plume flowing back
    prism(hp2, [(-0.27, 2.06), (-0.12, 2.38), (0.10, 2.38), (0.27, 2.14), (0.20, 2.06),
                (0.06, 2.26), (-0.05, 2.26), (-0.19, 2.00)], 0.085, "st_gold",
          axis="Y", bevel=0.025)
    plume_pts = [(-0.11, 0.0, 2.36), (-0.30, 0.0, 2.40), (-0.48, 0.0, 2.30),
                 (-0.62, 0.0, 2.08), (-0.68, 0.0, 1.86)]
    tube(hp2, plume_pts, [0.07, 0.11, 0.115, 0.085, 0.035], "st_plume", segs=9)
    tube(hp2, [(p[0], p[1] + 0.06, p[2] - 0.02) for p in plume_pts[:4]],
         [0.04, 0.075, 0.08, 0.04], "st_plumeL", segs=8)

    # ---------------- finalize groups
    add_group(coll, root, g_body, "strazh_body", 0.028)
    add_group(coll, root, g_arm, "strazh_arms_hammer", 0.026)
    add_group(coll, root, g_shield, "strazh_shield", 0.028)
    add_group(coll, root, g_head, "strazh_head", 0.026)
    add_group(coll, root, g_fx, "strazh_fx", 0.0)

    meta["glow"] = [
        {"pos": tuple(gem_w), "r": 0.16, "color": "#8fe8ff", "strength": 0.50},
        {"pos": (0.315, 0.0, 1.01), "r": 0.10, "color": "#8fe8ff", "strength": 0.32},
    ]
    return root, meta


# ============================================================================
#  HERO 2 — OHOTNICA, Ether Huntress (archer)
# ============================================================================
def build_ohotnica(coll):
    root = make_root(coll, "HERO_ohotnica_root")
    g_body, g_head, g_arm, g_bow, g_fx = [], [], [], [], []
    meta = {"glow": [], "shadow": {"x": 0.03, "y": 0.0, "z": 0.0, "rx": 0.48, "alpha": 0.28}}

    # ---------------- legs: left forward, right back (wide archer stance)
    legs = [
        ((0.02, 0.14, 0.98), (0.20, 0.20, 0.57), (0.32, 0.22, 0.14), "L"),
        ((-0.02, -0.14, 0.98), (-0.14, -0.18, 0.56), (-0.30, -0.22, 0.14), "R"),
    ]
    for hip, knee, ankle, tag in legs:
        limb(g_body, hip, knee, 0.105, 0.085, "oh_pants", verts=12)
        seg_box(g_body, hip, knee, 0.135, 0.165, "oh_leather", frac=0.55,
                off=(0.028, 0.0), bevel=0.035)
        # thigh straps
        d_th = Vector(knee) - Vector(hip)
        for fr in (0.30, 0.62):
            a = Vector(hip) + d_th * fr
            cyl_between(g_body, a - d_th.normalized() * 0.022, a + d_th.normalized() * 0.022,
                        0.106, "oh_leatherD", verts=12)
        # knee cop + tall boot
        sph(g_body, 0.095, (knee[0] + 0.03, knee[1], knee[2]), "oh_bronze",
            scale=(1.05, 0.95, 0.95), seg=14, ring=9)
        limb(g_body, knee, ankle, 0.098, 0.088, "oh_leather", verts=12)
        seg_box(g_body, knee, ankle, 0.115, 0.13, "oh_leatherL", frac=0.62,
                off=(0.026, 0.0), bevel=0.03)
        d_sh = Vector(ankle) - Vector(knee)
        a = Vector(knee) + d_sh * 0.08
        cyl_between(g_body, a - d_sh.normalized() * 0.04, a + d_sh.normalized() * 0.04,
                    0.115, "oh_bronze", verts=14)
        ax, ay = ankle[0], ankle[1]
        box(g_body, (0.30, 0.19, 0.165), (ax + 0.055, ay, 0.092), "oh_leatherD",
            bevel=0.05, seg=2)
        box(g_body, (0.09, 0.175, 0.11), (ax + 0.185, ay, 0.085), "oh_bronze", bevel=0.03)
        box(g_body, (0.32, 0.20, 0.04), (ax + 0.055, ay, 0.022), "oh_pantsD", bevel=0.015)
        box(g_body, (0.10, 0.13, 0.05), (ax + 0.02, ay, 0.165), "oh_teal", bevel=0.02)

    # ---------------- hips, skirt, belt
    box(g_body, (0.30, 0.40, 0.24), (0.0, 0.0, 1.00), "oh_pants", bevel=0.08, seg=2)
    cone(g_body, 0.33, 0.215, 0.30, (0.0, 0.0, 0.95), "oh_tealD", verts=18)
    for yy in (-0.13, 0.0, 0.13):
        box(g_body, (0.055, 0.10, 0.27), (0.19 + (0.02 if yy == 0 else 0.0), yy, 0.86),
            "oh_leather", bevel=0.022)
        sph(g_body, 0.032, (0.225 + (0.02 if yy == 0 else 0.0), yy, 0.76), "oh_bronze",
            seg=10, ring=7)
    box(g_body, (0.35, 0.46, 0.085), (0.01, 0.0, 1.085), "oh_leatherD", bevel=0.03, seg=2)
    prism(g_body, [(0.0, 0.075), (0.065, 0.0), (0.0, -0.075), (-0.065, 0.0)], 0.06, "oh_bronzeL",
          axis="X", loc=(0.195, 0.0, 1.085), bevel=0.018)
    sph(g_body, 0.03, (0.232, 0.0, 1.085), "ether", scale=(0.5, 1.0, 1.0), seg=10, ring=7)

    # ---------------- torso + leather/bronze armor
    box(g_body, (0.32, 0.42, 0.46), (0.02, 0.0, 1.34), "oh_teal", bevel=0.10, seg=3)
    box(g_body, (0.34, 0.41, 0.34), (0.045, 0.0, 1.36), "oh_leather", bevel=0.10, seg=3)
    box(g_body, (0.36, 0.32, 0.14), (0.06, 0.0, 1.475), "oh_bronze", bevel=0.05, seg=2)
    box(g_body, (0.32, 0.22, 0.18), (0.11, 0.0, 1.275), "oh_leatherL", bevel=0.055, seg=2)
    box(g_body, (0.36, 0.45, 0.055), (0.03, 0.0, 1.175), "oh_bronze", bevel=0.022)
    # diagonal quiver strap across the chest + buckle
    strap = [(0.155, 0.205, 1.54), (0.215, 0.10, 1.44), (0.235, -0.05, 1.32),
             (0.20, -0.20, 1.17)]
    tube(g_body, strap, 0.036, "oh_leatherD", segs=8)
    sph(g_body, 0.05, (0.238, 0.0, 1.38), "oh_bronzeL", scale=(0.6, 1.0, 1.0), seg=12, ring=8)
    # gorget + cloak clasp
    cyl(g_body, 0.135, 0.11, (0.02, 0.0, 1.585), "oh_bronze", verts=16)
    sph(g_body, 0.058, (0.20, 0.09, 1.55), "oh_bronzeL", scale=(0.6, 1.0, 1.0), seg=12, ring=8)
    sph(g_body, 0.032, (0.238, 0.09, 1.55), "ether", scale=(0.5, 1.0, 1.0), seg=10, ring=7)
    # pauldrons (small leather + bronze)
    for sy in (1, -1):
        sph(g_body, 0.15, (0.02, 0.245 * sy, 1.56), "oh_bronze", scale=(1.05, 1.0, 0.8),
            seg=16, ring=10)
        torus(g_body, 0.10, 0.03, (0.02, 0.27 * sy, 1.52), "oh_bronzeL", maj=16, mino=7)

    # ---------------- cloak (teal-green, wind-swept, light trim)
    R, C = 7, 7
    rows = []
    for i in range(R):
        tt = i / (R - 1)
        zc = 1.63 - 1.30 * tt
        cx = -0.16 - 0.32 * tt
        cy = 0.04 + 0.11 * tt
        wd = 0.48 + 0.54 * tt
        row = []
        for j in range(C):
            u = -1.0 + 2.0 * j / (C - 1)
            y = cy + u * wd * 0.5 + 0.075 * tt * math.sin(u * 2.6 + tt * 2.2)
            x = cx - 0.09 * tt * (u + 1.0) * 0.5 - 0.06 * (1.0 - u * u) * (0.3 + 0.7 * tt)
            z = zc + (tt ** 3) * (0.095 * math.cos(u * 5.4 + 0.6) + 0.06 * (u + 1.0) * 0.5)
            row.append((x, y, z))
        rows.append(row)
    cloth(g_body, rows, 0.055, "oh_cloak", "cape")
    tube(g_body, [Vector(rows[-1][j]) + Vector((0.0, 0.0, -0.005)) for j in range(C)],
         0.034, "oh_tealL", segs=8)
    # soft fold ridges on the visible side of the cloak
    for jj, rr in ((2, 0.026), (4, 0.022)):
        pts = [Vector(rows[i][jj]) + Vector((0.042, 0.0, 0.0)) for i in range(1, R)]
        tube(g_body, pts, [rr * 0.6, rr, rr, rr * 0.9, rr * 0.8, rr * 0.5], "oh_cloakL", segs=6)
    # short shoulder mantle
    box(g_body, (0.25, 0.56, 0.16), (-0.05, 0.0, 1.61), "oh_cloak", bevel=0.07, seg=2,
        rot=(0, math.radians(-8), 0))
    tube(g_body, [(0.075, 0.23, 1.61), (0.09, 0.10, 1.56), (0.09, -0.10, 1.56),
                  (0.075, -0.23, 1.61)], 0.032, "oh_tealL", segs=8)

    # ---------------- quiver on the back + arrows with glowing fletching
    q_bot = Vector((-0.09, -0.20, 1.06))
    q_top = Vector((-0.35, -0.27, 1.82))
    limb(g_body, q_bot, q_top, 0.088, 0.095, "oh_leatherD", verts=14)
    sph(g_body, 0.088, tuple(q_bot), "oh_leatherD", scale=(1, 1, 0.6), seg=14, ring=8)
    qd = (q_top - q_bot).normalized()
    for fr in (0.10, 0.86):
        c = q_bot + (q_top - q_bot) * fr
        cyl_between(g_body, c - qd * 0.032, c + qd * 0.032, 0.105, "oh_bronze", verts=14)
    # arrows sticking out of the quiver
    arrow_offsets = [(-0.045, 0.02, 0.30, 0.14), (0.035, -0.02, 0.26, -0.10),
                     (0.0, 0.055, 0.34, 0.05), (0.02, -0.06, 0.22, -0.22)]
    for k, (dy, dz, ln, tilt) in enumerate(arrow_offsets):
        base = q_top + Vector((0.0, dy * 0.6, dz * 0.6))
        d = (qd + Vector((-0.10 * tilt, dy * 2.2, dz * 2.5))).normalized()
        tip = base + d * (ln + 0.16)
        tube(g_body, [base, tip], 0.018, "oh_woodL", segs=7)
        # glowing ether fletching puffs near the arrow tip (flat emissive)
        for sgn in (-1, 1):
            fc = base + d * (ln + 0.02) + Vector((0.0, sgn * 0.035, 0.0))
            sph(g_fx, 0.046, tuple(fc), "ether" if sgn > 0 else "etherM",
                scale=(0.55, 0.85, 1.9), seg=10, ring=7)
    # glowing bundle of fletchings (single soft glow anchor)
    fletch_pos = q_top + qd * 0.28

    # ---------------- head + hood
    hp = g_head
    cyl(hp, 0.075, 0.14, (0.03, 0.0, 1.65), "oh_skinD", verts=12)
    sph(hp, 0.205, (0.045, 0.0, 1.81), "oh_skin", scale=(0.98, 0.95, 1.0), seg=22, ring=14)
    # eyes, highlights, brows, nose, blush
    for sy in (1, -1):
        sph(hp, 0.040, (0.224, sy * 0.075, 1.818), "eye", scale=(0.5, 0.92, 1.15),
            seg=12, ring=8)
        sph(hp, 0.015, (0.247, sy * 0.068, 1.838), "white", seg=8, ring=6)
        box(hp, (0.025, 0.075, 0.022), (0.222, sy * 0.08, 1.884), "oh_hair",
            bevel=0.008, seg=1, rot=(math.radians(sy * 10), 0, 0))
        sph(hp, 0.032, (0.205, sy * 0.125, 1.765), "blush", scale=(0.35, 1.0, 0.65),
            seg=10, ring=7)
    sph(hp, 0.026, (0.25, 0.0, 1.79), "oh_skinD", seg=10, ring=8)
    box(hp, (0.02, 0.055, 0.018), (0.238, 0.0, 1.735), "oh_skinD", bevel=0.007, seg=1)
    # hair: fringe under the hood + braid over the left shoulder
    sph(hp, 0.07, (0.20, 0.055, 1.925), "oh_hair", scale=(0.6, 0.9, 0.7), seg=12, ring=8)
    sph(hp, 0.07, (0.20, -0.06, 1.915), "oh_hair", scale=(0.6, 0.9, 0.7), seg=12, ring=8)
    sph(hp, 0.065, (0.205, 0.145, 1.86), "oh_hair", scale=(0.55, 0.5, 1.0), seg=12, ring=8)
    braid_pts = [(0.07, 0.195, 1.72), (0.15, 0.225, 1.58), (0.20, 0.235, 1.42),
                 (0.225, 0.235, 1.26)]
    tube(hp, braid_pts, [0.05, 0.062, 0.052, 0.03], "oh_hair", segs=9)
    cyl_between(hp, (0.225, 0.235, 1.30), (0.232, 0.235, 1.235), 0.045, "oh_bronze", verts=10)
    # hood body + drooping peak
    sph(hp, 0.272, (-0.02, 0.0, 1.83), "oh_cloak", scale=(1.02, 1.0, 1.04), seg=22, ring=14)
    for sy in (1, -1):
        sph(hp, 0.16, (0.035, 0.18 * sy, 1.79), "oh_cloak", scale=(0.72, 0.50, 1.0),
            seg=14, ring=9)
    tube(hp, [(-0.08, 0.0, 2.02), (-0.20, 0.0, 2.11), (-0.32, 0.0, 2.06),
              (-0.37, 0.0, 1.95)], [0.15, 0.125, 0.085, 0.035], "oh_cloakD", segs=10)
    # hood rim around the face
    ring = []
    for k in range(24):
        a = 2.0 * math.pi * k / 24.0
        ring.append((0.112 + 0.045 * math.sin(a), 0.228 * math.cos(a),
                     1.83 + 0.238 * math.sin(a)))
    tube(hp, ring, 0.046, "oh_teal", segs=8)
    # hood crest charm: small bronze + teal feather pin
    prism(hp, [(0.0, 0.0), (0.07, 0.045), (0.115, 0.0), (0.055, -0.055)], 0.035, "oh_bronzeL",
          axis="Y", loc=(-0.03, 0.235, 2.02), rot=(0, math.radians(-35), 0))
    prism(hp, [(0.0, 0.0), (0.08, 0.055), (0.155, 0.015), (0.075, -0.045)], 0.03, "oh_tealL",
          axis="Y", loc=(-0.05, 0.228, 2.045), rot=(0, math.radians(-48), 0))

    # ---------------- arms (ready stance: bow low at her left side, arrow in the right hand)
    # bow arm (left, +Y): shoulder -> elbow -> grip, held out to the side so the face stays clear
    sh_l = Vector((0.06, 0.25, 1.53))
    el_l = Vector((0.21, 0.52, 1.40))
    hand_l = Vector((0.54, 0.56, 1.25))
    limb(g_arm, sh_l, el_l, 0.092, 0.078, "oh_teal", verts=14)
    sph(g_arm, 0.082, tuple(el_l), "oh_tealD", seg=14, ring=9)
    limb(g_arm, el_l, hand_l, 0.08, 0.07, "oh_leather", verts=14)
    seg_box(g_arm, el_l, hand_l, 0.095, 0.105, "oh_bronze", frac=0.72, off=(0.0, 0.0),
            bevel=0.028)
    cyl_between(g_arm, el_l + (hand_l - el_l) * 0.52, el_l + (hand_l - el_l) * 0.62,
                0.09, "oh_bronzeL", verts=14)
    sph(g_arm, 0.08, tuple(hand_l), "oh_skin", seg=14, ring=9)
    # arrow arm (right, -Y): bent across the waist, holding the glowing arrow ready
    sh_r = Vector((0.03, -0.25, 1.53))
    el_r = Vector((0.03, -0.48, 1.36))
    hand_r = Vector((0.25, -0.17, 1.355))
    limb(g_arm, sh_r, el_r, 0.092, 0.078, "oh_teal", verts=14)
    sph(g_arm, 0.082, tuple(el_r), "oh_tealD", seg=14, ring=9)
    limb(g_arm, el_r, hand_r, 0.08, 0.07, "oh_leather", verts=14)
    seg_box(g_arm, el_r, hand_r, 0.095, 0.105, "oh_bronze", frac=0.70, off=(0.0, 0.0),
            bevel=0.028)
    cyl_between(g_arm, el_r + (hand_r - el_r) * 0.52, el_r + (hand_r - el_r) * 0.62,
                0.09, "oh_bronzeL", verts=14)
    sph(g_arm, 0.08, tuple(hand_r), "oh_skin", seg=14, ring=9)

    # ---------------- recurve bow (plane y = 0.56, belly bulges forward +X, held low on the left)
    by = 0.56
    bow_pts = [(0.10, by, 2.18), (0.22, by, 2.10), (0.36, by, 1.95), (0.49, by, 1.70),
               (0.57, by, 1.44), (0.585, by, 1.25), (0.57, by, 1.06), (0.49, by, 0.80),
               (0.36, by, 0.55), (0.22, by, 0.40), (0.10, by, 0.32)]
    bow_r = [0.027, 0.044, 0.054, 0.060, 0.058, 0.064, 0.058, 0.060, 0.054, 0.044, 0.027]
    tube(g_bow, bow_pts, bow_r, "oh_wood", segs=10)
    # leather grip wrap + bronze fittings
    tube(g_bow, [(0.572, by, 1.08), (0.585, by, 1.25), (0.572, by, 1.42)],
         [0.070, 0.078, 0.070], "oh_leatherD", segs=10)
    for (aa, bb) in (((0.530, by, 0.87), (0.545, by, 0.94)),
                     ((0.545, by, 1.56), (0.530, by, 1.63))):
        cyl_between(g_bow, aa, bb, 0.066, "oh_bronze", verts=14)
    # bow tip caps
    for tp in (bow_pts[0], bow_pts[-1]):
        sph(g_bow, 0.048, tp, "oh_bronzeL", seg=12, ring=8)
    # glowing ether runes on the limbs
    for rp in ((0.555, by + 0.055, 0.94), (0.555, by + 0.055, 1.56)):
        sph(g_fx, 0.036, rp, "etherL", seg=10, ring=7)
    # teal ribbon tied near the top limb
    prism(g_bow, [(0.0, 0.0), (0.12, 0.055), (0.22, -0.02), (0.15, 0.10), (0.03, 0.085)], 0.03,
          "oh_teal", axis="X", loc=(0.40, by + 0.03, 1.90), rot=(0, math.radians(-40), 0))

    # ---------------- taut glowing ether string on the bow
    tip_top = Vector((0.125, by, 2.165))
    tip_bot = Vector((0.125, by, 0.335))
    tube(g_fx, [tip_top, Vector((0.115, by, 1.25)), tip_bot], 0.017, "ether", segs=6)
    tube(g_fx, [tip_top + Vector((0, 0.012, 0)), Vector((0.115, by + 0.012, 1.25)),
                tip_bot + Vector((0, 0.012, 0))], 0.007, "etherL", segs=5)

    # ---------------- glowing ether arrow held in the right hand
    a0 = Vector((0.06, -0.20, 1.34))
    a1 = Vector((1.08, -0.04, 1.42))
    ad = (a1 - a0).normalized()
    tube(g_fx, [a0, a1], 0.025, "etherM", segs=7)
    tube(g_fx, [a0, a1], 0.008, "etherL", segs=5)
    # arrowhead: slim glowing crystal guarded by swept barbs
    Mh = basis_matrix(a1, ad, (0, 0, 1))
    head_parts = []
    cone(head_parts, 0.082, 0.0, 0.32, (0, 0, 0.13), "ether", verts=4)
    cone(head_parts, 0.046, 0.0, 0.21, (0, 0, 0.09), "etherL", verts=4)
    sph(head_parts, 0.058, (0.0, 0.0, -0.015), "ether", scale=(1.0, 1.0, 0.9), seg=12, ring=8)
    for sgn in (1, -1):
        prism(head_parts, [(0.0, 0.0), (0.16, 0.055 * sgn + 0.06), (0.20, 0.0),
                           (0.10, -0.035)], 0.022, "etherM", axis="Y", loc=(0.0, 0.0, 0.02))
    apply_matrix(head_parts, Mh @ Matrix.Rotation(math.radians(45), 4, "Z"))
    g_fx.extend(head_parts)
    # ether fletching near the nock: two swept cyan vanes aligned with the shaft
    Mfl = Matrix.Translation((0.035, -0.20, 1.335)) @ Matrix.Rotation(math.radians(-4.6), 4, "Y") \
        @ Matrix.Rotation(math.radians(-9.2), 4, "Z")
    vane_up, vane_dn = [], []
    prism(vane_up, [(0.0, 0.02), (0.24, 0.02), (0.19, 0.10), (0.055, 0.082)], 0.028, "ether",
          axis="Y")
    prism(vane_dn, [(0.0, -0.02), (0.24, -0.02), (0.19, -0.095), (0.055, -0.08)], 0.028,
          "etherM", axis="Y")
    apply_matrix(vane_up + vane_dn, Mfl)
    g_fx.extend(vane_up + vane_dn)

    # ---------------- finalize
    add_group(coll, root, g_body, "ohotnica_body", 0.026)
    add_group(coll, root, g_head, "ohotnica_head", 0.024)
    add_group(coll, root, g_arm, "ohotnica_arms", 0.022)
    add_group(coll, root, g_bow, "ohotnica_bow", 0.022)
    add_group(coll, root, g_fx, "ohotnica_fx", 0.0)

    meta["glow"] = [
        {"pos": tuple(a1 + ad * 0.17), "r": 0.26, "color": "#8ff4ff", "strength": 0.60},
        {"pos": (0.12, -0.19, 1.35), "r": 0.16, "color": "#6ff0ff", "strength": 0.38},
        {"pos": (0.12, by, 1.78), "r": 0.12, "color": "#6ff0ff", "strength": 0.34},
        {"pos": (0.12, by, 0.72), "r": 0.12, "color": "#6ff0ff", "strength": 0.34},
        {"pos": tuple(fletch_pos), "r": 0.18, "color": "#6ff0ff", "strength": 0.38},
        {"pos": (0.555, by + 0.06, 0.94), "r": 0.09, "color": "#8ff4ff", "strength": 0.32},
        {"pos": (0.555, by + 0.06, 1.56), "r": 0.09, "color": "#8ff4ff", "strength": 0.32},
    ]
    return root, meta


# ============================================================================
#  HERO 3 — ISKROZHRETS, Ember Priest (fire shaman)
# ============================================================================
def build_iskrozhrets(coll):
    root = make_root(coll, "HERO_iskrozhrets_root")
    g_robe, g_head, g_arms, g_staff, g_fire = [], [], [], [], []
    meta = {"glow": [], "shadow": {"x": 0.03, "y": 0.03, "z": 0.0, "rx": 0.66, "alpha": 0.30}}

    # ---------------- robe: A-line lower robe, upper torso, mantle
    cone(g_robe, 0.57, 0.35, 1.06, (0.0, 0.0, 0.56), "is_burg", verts=24)
    cone(g_robe, 0.35, 0.41, 0.56, (0.0, 0.0, 1.33), "is_burg", verts=22)
    # dark inner under-robe peeking at the ground
    cone(g_robe, 0.60, 0.585, 0.11, (0.0, 0.0, 0.065), "is_robeIn", verts=24)
    # orange hem trim + second gold line
    torus(g_robe, 0.565, 0.048, (0.0, 0.0, 0.15), "is_orange", maj=28, mino=8)
    torus(g_robe, 0.535, 0.026, (0.0, 0.0, 0.25), "is_gold", maj=28, mino=7)
    # front stole / tabard panel (orange with gold inner stripe + ember runes)
    rot_panel = (0.0, math.radians(-12.0), 0.0)
    box(g_robe, (0.075, 0.235, 1.00), (0.442, 0.0, 0.585), "is_orange", bevel=0.028, seg=2,
        rot=rot_panel)
    box(g_robe, (0.06, 0.105, 0.93), (0.472, 0.0, 0.59), "is_gold", bevel=0.022, seg=2,
        rot=rot_panel)
    for zz in (0.86, 0.62, 0.38):
        xx = 0.392 + (0.86 - zz) * 0.2126 + 0.07
        prism(g_robe, [(0.0, 0.075), (0.05, 0.0), (0.0, -0.075), (-0.05, 0.0)], 0.035,
              "ember", axis="X", loc=(xx, 0.0, zz))
    # flame-shaped tongues rising from the hem (orange/gold on burgundy)
    for (yy, hh, ww, cc) in ((-0.33, 0.24, 0.16, "is_orange"), (-0.12, 0.30, 0.19, "is_gold"),
                             (0.14, 0.27, 0.18, "is_orange"), (0.35, 0.22, 0.15, "is_orange")):
        rr = 0.545 - 0.02
        ang = math.asin(max(-0.95, min(0.95, yy / rr)))
        fx = rr * math.cos(ang)
        flame(g_robe, (fx + 0.015, yy, 0.17), hh, ww, (cc, "is_orangeL" if cc == "is_orange" else "is_goldL",
                                                        "is_goldL"), az=CAM_AZ, depth=0.04, sway=0.15)
    # belt sash + knot + hanging ends
    torus(g_robe, 0.37, 0.055, (0.0, 0.0, 1.085), "is_gold", maj=26, mino=8)
    sph(g_robe, 0.075, (0.36, 0.17, 1.07), "is_orange", scale=(0.8, 1.0, 1.0), seg=12, ring=8)
    tube(g_robe, [(0.36, 0.17, 1.05), (0.42, 0.21, 0.92), (0.44, 0.22, 0.74)],
         [0.045, 0.05, 0.04], "is_gold", segs=8)
    tube(g_robe, [(0.35, 0.19, 1.05), (0.37, 0.26, 0.93), (0.36, 0.27, 0.80)],
         [0.042, 0.046, 0.036], "is_orange", segs=8)
    cone(g_robe, 0.055, 0.015, 0.11, (0.44, 0.22, 0.70), "is_goldL", verts=8)
    cone(g_robe, 0.05, 0.015, 0.10, (0.36, 0.27, 0.76), "is_orangeL", verts=8)
    # chest medallion (sun disc with ember core)
    cyl(g_robe, 0.12, 0.055, (0.40, 0.0, 1.435), "is_gold", rot=(0, math.pi / 2, 0), verts=18,
        bevel=0.02)
    sph(g_robe, 0.075, (0.437, 0.0, 1.435), "ember", scale=(0.55, 1.0, 1.0), seg=14, ring=9)
    for k in range(8):
        a = k * math.pi / 4.0
        prism(g_robe, [(0.0, -0.028), (0.085, 0.0), (0.0, 0.028)], 0.04, "is_goldL", axis="X",
              loc=(0.395, 0.115 * math.cos(a), 1.435 + 0.115 * math.sin(a)),
              rot=(a, 0, 0))
    # shoulder mantle (dark) + trim + domes
    box(g_robe, (0.50, 0.86, 0.24), (-0.02, 0.0, 1.60), "is_burgD", bevel=0.11, seg=3)
    for sy in (1, -1):
        sph(g_robe, 0.205, (-0.01, 0.43 * sy, 1.575), "is_burgD", scale=(1.05, 1.0, 0.8),
            seg=16, ring=10)
        sph(g_robe, 0.06, (-0.01, 0.43 * sy, 1.68), "is_orange", seg=10, ring=8)
    tube(g_robe, [(0.225, 0.34, 1.585), (0.275, 0.16, 1.545), (0.285, 0.0, 1.535),
                  (0.275, -0.16, 1.545), (0.225, -0.34, 1.585)], 0.04, "is_orange", segs=8)
    # collar / gorget ring
    torus(g_robe, 0.235, 0.06, (0.015, 0.0, 1.70), "is_orange", maj=22, mino=8)
    cyl(g_robe, 0.17, 0.12, (0.015, 0.0, 1.70), "is_dark", verts=16)

    # ---------------- head: hood, dark face, glowing eyes, bronze flame tiara
    hp = g_head
    sph(hp, 0.255, (0.0, 0.0, 1.90), "is_burg", scale=(1.05, 1.0, 1.05), seg=22, ring=14)
    tube(hp, [(-0.06, 0.0, 2.09), (-0.20, 0.0, 2.17), (-0.32, 0.0, 2.09),
              (-0.37, 0.0, 1.96)], [0.15, 0.125, 0.085, 0.035], "is_burgD", segs=10)
    # dark face cavity + glowing eyes
    sph(hp, 0.195, (0.105, 0.0, 1.875), "is_dark", scale=(0.62, 0.93, 0.99), seg=20, ring=12)
    for sy in (1, -1):
        sph(hp, 0.056, (0.240, sy * 0.082, 1.885), "fireY", scale=(0.40, 1.22, 0.56),
            seg=12, ring=8, rot=(math.radians(sy * 26), 0, 0))
        sph(hp, 0.022, (0.257, sy * 0.074, 1.890), "fireW", scale=(0.45, 0.95, 0.55),
            seg=8, ring=6, rot=(math.radians(sy * 26), 0, 0))
    # hood rim (orange/gold trim) around the face
    ring = []
    for k in range(24):
        a = 2.0 * math.pi * k / 24.0
        ring.append((0.158 + 0.04 * math.sin(a), 0.205 * math.cos(a),
                     1.895 + 0.225 * math.sin(a)))
    tube(hp, ring, 0.047, "is_orange", segs=8)
    tube(hp, [(0.196 + 0.035 * math.sin(2 * math.pi * k / 24.0),
               0.205 * math.cos(2 * math.pi * k / 24.0),
               1.895 + 0.225 * math.sin(2 * math.pi * k / 24.0)) for k in range(24)],
         0.018, "is_goldL", segs=6)
    for sy in (-1, 1):
        sph(hp, 0.145, (0.075, 0.168 * sy, 1.86), "is_burg", scale=(0.8, 0.55, 1.02),
            seg=14, ring=9)
    # bronze flame tiara on the hood
    prism(hp, [(-0.17, 0.0), (-0.15, 0.11), (-0.075, 0.035), (0.0, 0.19), (0.075, 0.035),
               (0.15, 0.11), (0.17, 0.0)], 0.065, "is_bronze", axis="X",
          loc=(0.195, 0.0, 2.065), rot=(0, math.radians(-26), 0), bevel=0.015)
    sph(hp, 0.048, (0.236, 0.0, 2.065), "fireG", scale=(0.7, 1.0, 1.0), seg=12, ring=8)
    for sy in (-1, 1):
        sph(hp, 0.032, (0.212, 0.118 * sy, 2.038), "ember", scale=(0.7, 1.0, 1.0), seg=10, ring=7)

    # ---------------- arms with wide fire-priest sleeves + bronze bracers
    # left arm holds the staff out to the side (near camera, +Y)
    sh_l = Vector((0.03, 0.40, 1.56))
    el_l = Vector((0.16, 0.62, 1.31))
    hand_l = Vector((0.40, 0.75, 1.42))
    limb(g_arms, sh_l, el_l, 0.15, 0.165, "is_burgD", verts=16)
    sl_end_l = el_l + (hand_l - el_l) * 0.72
    limb(g_arms, el_l, sl_end_l, 0.16, 0.195, "is_burg", verts=18)
    # sleeve opening trim
    dl = (sl_end_l - el_l).normalized()
    ql = Vector((0, 0, 1)).rotation_difference(dl)
    torus(g_arms, 0.186, 0.038, tuple(sl_end_l), "is_orange", rot=tuple(ql.to_euler()),
          maj=20, mino=8)
    # bronze bracer + hand
    br_a = el_l + (hand_l - el_l) * 0.66
    limb(g_arms, br_a, hand_l, 0.10, 0.09, "is_bronze", verts=14)
    for fr in (0.25, 0.75):
        c = br_a + (hand_l - br_a) * fr
        dbr = (hand_l - br_a).normalized()
        cyl_between(g_arms, c - dbr * 0.022, c + dbr * 0.022, 0.11, "is_bronzeL", verts=14)
    sph(g_arms, 0.088, tuple(hand_l), "is_glove", seg=14, ring=9)
    # right arm raised with conjured flame (far side, -Y, reaching forward)
    sh_r = Vector((0.03, -0.40, 1.56))
    el_r = Vector((0.16, -0.58, 1.28))
    hand_r = Vector((0.49, -0.32, 1.47))
    limb(g_arms, sh_r, el_r, 0.15, 0.165, "is_burgD", verts=16)
    sl_end_r = el_r + (hand_r - el_r) * 0.70
    limb(g_arms, el_r, sl_end_r, 0.16, 0.192, "is_burg", verts=18)
    dr = (sl_end_r - el_r).normalized()
    qr = Vector((0, 0, 1)).rotation_difference(dr)
    torus(g_arms, 0.182, 0.038, tuple(sl_end_r), "is_orange", rot=tuple(qr.to_euler()),
          maj=20, mino=8)
    br_a2 = el_r + (hand_r - el_r) * 0.64
    limb(g_arms, br_a2, hand_r, 0.098, 0.088, "is_bronze", verts=14)
    for fr in (0.25, 0.75):
        c = br_a2 + (hand_r - br_a2) * fr
        dbr = (hand_r - br_a2).normalized()
        cyl_between(g_arms, c - dbr * 0.022, c + dbr * 0.022, 0.108, "is_bronzeL", verts=14)
    sph(g_arms, 0.09, tuple(hand_r), "is_glove", seg=14, ring=9)
    # fingers cupping the flame
    for dy in (-0.06, 0.0, 0.06):
        finger = [hand_r + Vector((0.05, dy, 0.04)), hand_r + Vector((0.13, dy * 1.1, 0.085)),
                  hand_r + Vector((0.17, dy * 1.2, 0.03))]
        tube(g_arms, finger, 0.028, "is_glove", segs=7)

    # ---------------- staff (planted, held out to the left side) + bronze chalice bowl
    SXB, SYB = 0.36, 0.78
    SXT, SYT = 0.42, 0.73

    def shaft_at(zz):
        f = zz / 2.20
        return Vector((SXB + (SXT - SXB) * f, SYB + (SYT - SYB) * f, zz))

    st_pts = [tuple(shaft_at(z)) for z in (0.03, 0.62, 1.32, 1.95, 2.20)]
    tube(g_staff, st_pts, 0.055, "is_wood", segs=10)
    # bronze bands + highlight strip
    for (zz, rr) in ((0.30, 0.075), (0.72, 0.072), (1.18, 0.07), (1.72, 0.072), (2.06, 0.078)):
        c = shaft_at(zz)
        cyl(g_staff, rr, 0.085, tuple(c), "is_bronze", verts=14, bevel=0.015)
    # forked cradle under the bowl
    tube(g_staff, [(SXT, SYT, 2.20), (SXT, SYT, 2.30), (SXT, SYT, 2.36)],
         [0.065, 0.085, 0.10], "is_bronze", segs=12)
    # bowl (flared chalice) + rim + prongs + coals
    cone(g_staff, 0.10, 0.265, 0.25, (SXT, SYT, 2.455), "is_bronze", verts=20)
    torus(g_staff, 0.262, 0.047, (SXT, SYT, 2.585), "is_bronzeL", maj=24, mino=8)
    torus(g_staff, 0.145, 0.032, (SXT, SYT, 2.355), "is_gold", maj=20, mino=7)
    for k in range(4):
        a = math.radians(45 + k * 90)
        tube(g_staff, [(SXT + 0.06 * math.cos(a), SYT + 0.255 * math.sin(a), 2.575),
                       (SXT + 0.03 * math.cos(a), SYT + 0.30 * math.sin(a), 2.66),
                       (SXT, SYT + 0.27 * math.sin(a), 2.72)],
             [0.045, 0.036, 0.02], "is_bronzeL", segs=7)
    # glowing coals in the bowl
    for (dx, dy, cz, rr, cc) in ((0.0, -0.02, 2.59, 0.10, "emberD"), (-0.02, 0.04, 2.60, 0.085, "ember"),
                                 (0.03, 0.01, 2.605, 0.09, "fireG"), (0.01, -0.04, 2.615, 0.075, "fireY"),
                                 (-0.03, -0.01, 2.615, 0.07, "fireO"), (0.03, 0.05, 2.605, 0.07, "fireY")):
        sph(g_staff, rr, (SXT + dx, SYT + dy, cz), cc, scale=(1, 1, 0.75), seg=12, ring=8)

    # ---------------- living flame in the chalice (camera-facing cut-outs)
    fb = (SXT, SYT, 2.60)
    flame(g_fire, (fb[0] - 0.02, fb[1] + 0.02, fb[2] - 0.04), 0.52, 0.40,
          ("fireR", "fireO", "fireG"), az=CAM_AZ, depth=0.06, sway=0.22)
    flame(g_fire, (fb[0] - 0.01, fb[1] + 0.03, fb[2] - 0.02), 0.38, 0.27,
          ("fireO", "fireG", "fireY"), az=CAM_AZ, depth=0.08, sway=0.26, flip=-0.7)
    flame(g_fire, (fb[0] + 0.0, fb[1] + 0.04, fb[2] - 0.02), 0.25, 0.17,
          ("fireG", "fireY", "fireW"), az=CAM_AZ, depth=0.10, sway=0.30, flip=0.5)
    # side tongues
    flame(g_fire, (fb[0] - 0.13, fb[1] + 0.05, fb[2] - 0.03), 0.27, 0.17,
          ("fireO", "fireG", "fireY"), az=CAM_AZ, depth=0.05, sway=-0.30, flip=1.0)
    flame(g_fire, (fb[0] + 0.14, fb[1] - 0.02, fb[2] - 0.03), 0.22, 0.15,
          ("fireR", "fireO", "fireY"), az=CAM_AZ, depth=0.05, sway=0.34, flip=1.0)

    # ---------------- conjured palm flame
    pb = (hand_r.x + 0.07, hand_r.y + 0.01, hand_r.z + 0.09)
    flame(g_fire, pb, 0.30, 0.22, ("fireO", "fireG", "fireY"), az=CAM_AZ, depth=0.05, sway=0.20)
    flame(g_fire, (pb[0] + 0.01, pb[1] + 0.02, pb[2] + 0.01), 0.21, 0.15,
          ("fireG", "fireY", "fireW"), az=CAM_AZ, depth=0.07, sway=0.24, flip=-0.6)
    sph(g_fire, 0.075, (pb[0], pb[1] + 0.02, pb[2] + 0.02), "fireY", scale=(1, 1, 0.8),
        seg=12, ring=8)

    # ---------------- floating embers / sparks around the flame and the robe
    embers = [
        (SXT + 0.25, SYT + 0.10, 3.02, 0.040, "fireG"), (SXT - 0.12, SYT - 0.10, 2.96, 0.032, "ember"),
        (SXT + 0.17, SYT - 0.13, 2.84, 0.036, "fireY"), (SXT - 0.15, SYT + 0.13, 2.80, 0.040, "fireO"),
        (SXT + 0.35, SYT - 0.06, 2.66, 0.028, "ember"), (SXT + 0.24, SYT + 0.18, 2.38, 0.030, "fireG"),
        (SXT - 0.20, SYT - 0.22, 2.50, 0.034, "fireO"), (SXT + 0.44, SYT + 0.10, 1.96, 0.030, "ember"),
        (SXT + 0.16, SYT + 0.26, 1.72, 0.026, "fireG"), (SXT - 0.22, SYT - 0.40, 2.32, 0.032, "ember"),
        (SXT + 0.34, SYT - 0.44, 1.54, 0.026, "fireY"), (-0.42, 0.40, 1.92, 0.030, "fireO"),
        (-0.44, 0.30, 1.46, 0.034, "ember"), (SXT - 0.22, SYT + 0.18, 1.16, 0.024, "fireG"),
        (-0.36, 0.50, 0.86, 0.028, "fireO"), (SXT + 0.26, SYT - 0.36, 0.80, 0.024, "ember"),
    ]
    for (ex, ey, ez, er, ec) in embers:
        ico(g_fire, er, (ex, ey, ez), ec, sub=1, scale=(1, 1, 1.15))
    # glowing coals on the ground at the staff base
    for (cx, cy, rr, cc) in ((SXB + 0.06, SYB + 0.08, 0.07, "emberD"),
                             (SXB - 0.06, SYB + 0.11, 0.055, "ember"),
                             (SXB + 0.14, SYB - 0.04, 0.05, "fireO"),
                             (SXB - 0.10, SYB - 0.10, 0.05, "ember"),
                             (SXB + 0.05, SYB + 0.18, 0.042, "fireG")):
        ico(g_fire, rr, (cx, cy, rr * 0.55), cc, sub=1, scale=(1.15, 1.0, 0.62))

    # ---------------- finalize
    add_group(coll, root, g_robe, "iskrozhrets_robe", 0.027)
    add_group(coll, root, g_head, "iskrozhrets_head", 0.025)
    add_group(coll, root, g_arms, "iskrozhrets_arms", 0.024)
    add_group(coll, root, g_staff, "iskrozhrets_staff", 0.025)
    add_group(coll, root, g_fire, "iskrozhrets_fire", 0.0)

    meta["glow"] = [
        {"pos": (SXT, SYT + 0.02, 2.80), "r": 0.40, "color": "#ffb347", "strength": 0.56},
        {"pos": (pb[0] + 0.02, pb[1] + 0.03, pb[2] + 0.14), "r": 0.22, "color": "#ffc23a", "strength": 0.50},
        {"pos": (0.44, 0.05, 1.435), "r": 0.13, "color": "#ff9a3a", "strength": 0.36},
        {"pos": (0.34, 0.10, 0.30), "r": 0.16, "color": "#ff8a2b", "strength": 0.26},
    ]
    return root, meta


# ============================================================================
#  HERO 4 — KLINOK, Dawn Blade (dual curved solar blades, scarlet cape)
# ============================================================================
def build_klinok(coll):
    root = make_root(coll, "HERO_klinok_root")
    g_body, g_head, g_arm, g_blades = [], [], [], []
    meta = {"glow": [], "shadow": {"x": 0.0, "y": 0.0, "z": 0.0, "rx": 0.56, "alpha": 0.28}}

    # ---------------- legs: wide dynamic stance (front leg bent toward camera-left,
    # back leg extended away) so both legs read separately in the silhouette
    legs = [
        ((0.00, 0.14, 0.95), (0.22, 0.42, 0.60), (0.20, 0.46, 0.14), "L"),
        ((-0.02, -0.14, 0.93), (-0.14, -0.34, 0.58), (-0.26, -0.44, 0.15), "R"),
    ]
    for hip, knee, ankle, tag in legs:
        limb(g_body, hip, knee, 0.115, 0.09, "kl_whiteSh", verts=12)
        seg_box(g_body, hip, knee, 0.155, 0.175, "kl_white", frac=0.58, off=(0.03, 0.0),
                bevel=0.04)
        seg_box(g_body, hip, knee, 0.04, 0.185, "kl_gold", frac=0.92, off=(0.085, 0.0),
                bevel=0.016)
        # hip tasset plate
        seg_box(g_body, hip, knee, 0.19, 0.21, "kl_white", frac=0.22, off=(0.035, 0.0),
                bevel=0.045)
        # knee guard
        sph(g_body, 0.108, (knee[0] + 0.035, knee[1], knee[2]), "kl_gold",
            scale=(1.05, 0.95, 0.95), seg=14, ring=9)
        sph(g_body, 0.046, (knee[0] + 0.125, knee[1], knee[2] + 0.005), "kl_goldL",
            scale=(0.6, 1.0, 1.0), seg=10, ring=7)
        # greave
        limb(g_body, knee, ankle, 0.095, 0.082, "kl_white", verts=12)
        seg_box(g_body, knee, ankle, 0.125, 0.14, "kl_whiteSh", frac=0.58, off=(0.028, 0.0),
                bevel=0.032)
        d_sh = Vector(ankle) - Vector(knee)
        a = Vector(knee) + d_sh * 0.10
        cyl_between(g_body, a - d_sh.normalized() * 0.035, a + d_sh.normalized() * 0.035,
                    0.106, "kl_gold", verts=14)
        ax, ay = ankle[0], ankle[1]
        box(g_body, (0.29, 0.18, 0.155), (ax + 0.05, ay, 0.088), "kl_whiteD", bevel=0.045,
            seg=2)
        box(g_body, (0.09, 0.17, 0.115), (ax + 0.175, ay, 0.082), "kl_gold", bevel=0.03)
        box(g_body, (0.30, 0.19, 0.045), (ax + 0.05, ay, 0.022), "kl_redD", bevel=0.015)
        box(g_body, (0.095, 0.155, 0.085), (ax + 0.03, ay, 0.175), "kl_red", bevel=0.028)

    # ---------------- hips, scarlet battle skirt, belt
    box(g_body, (0.30, 0.38, 0.24), (0.0, 0.0, 0.98), "kl_whiteSh", bevel=0.08, seg=2)
    cone(g_body, 0.325, 0.225, 0.28, (0.0, 0.0, 0.96), "kl_red", verts=20)
    box(g_body, (0.035, 0.16, 0.27), (0.27, 0.0, 0.875), "kl_gold", bevel=0.022)
    prism(g_body, [(0.0, 0.07), (0.055, 0.0), (0.0, -0.085), (-0.055, 0.0)], 0.045, "kl_goldL",
          axis="X", loc=(0.292, 0.0, 0.875))
    box(g_body, (0.33, 0.42, 0.085), (0.015, 0.0, 1.09), "kl_gold", bevel=0.03, seg=2)
    sph(g_body, 0.06, (0.19, 0.0, 1.09), "kl_gem", scale=(0.6, 1.0, 1.0), seg=12, ring=8)

    # ---------------- torso (built upright, then leaned forward 14 deg about the waist)
    tp = []
    box(tp, (0.28, 0.36, 0.28), (0.0, 0.0, 1.17), "kl_whiteSh", bevel=0.08, seg=2)
    box(tp, (0.34, 0.44, 0.37), (0.02, 0.0, 1.38), "kl_white", bevel=0.10, seg=3)
    box(tp, (0.37, 0.47, 0.06), (0.03, 0.0, 1.505), "kl_gold", bevel=0.022)
    box(tp, (0.37, 0.47, 0.055), (0.01, 0.0, 1.215), "kl_gold", bevel=0.022)
    box(tp, (0.065, 0.075, 0.29), (0.195, 0.0, 1.37), "kl_gold", bevel=0.02)
    # high collar
    cone(tp, 0.17, 0.225, 0.15, (0.02, 0.0, 1.615), "kl_white", verts=16)
    torus(tp, 0.215, 0.032, (0.02, 0.0, 1.685), "kl_gold", maj=18, mino=7)
    # sun emblem on the chest
    cyl(tp, 0.092, 0.055, (0.205, 0.0, 1.415), "kl_gold", rot=(0, math.pi / 2, 0), verts=18,
        bevel=0.018)
    for k in range(8):
        a = k * math.pi / 4.0
        prism(tp, [(0.0, 0.0), (0.04, 0.028), (0.0, -0.028)], 0.035, "kl_goldL", axis="X",
              loc=(0.195, 0.112 * math.cos(a), 1.415 + 0.112 * math.sin(a)))
    sph(tp, 0.055, (0.242, 0.0, 1.415), "kl_gem", scale=(0.55, 1.0, 1.0), seg=12, ring=8)
    # back plate
    box(tp, (0.08, 0.36, 0.32), (-0.155, 0.0, 1.38), "kl_whiteD", bevel=0.035)
    # pauldrons (white with gold rim)
    for sy in (1, -1):
        sph(tp, 0.165, (0.015, 0.29 * sy, 1.575), "kl_white", scale=(1.05, 1.0, 0.82),
            seg=16, ring=10)
        box(tp, (0.24, 0.085, 0.055), (0.02, 0.335 * sy, 1.56), "kl_gold", bevel=0.02,
            rot=(math.radians(sy * 28), 0, 0))
        prism(tp, [(-0.065, 0.0), (0.0, 0.075), (0.065, 0.0), (0.0, -0.06)], 0.05, "kl_goldL",
              axis="X", loc=(0.13, 0.30 * sy, 1.60), rot=(0, 0, math.radians(sy * 12)))
    pivot = Vector((0.0, 0.0, 1.08))
    rot_about(tp, pivot, ry=14.0)
    g_body.extend(tp)

    def rp(p):
        return Vector((p[0] * math.cos(math.radians(14)) + (p[2] - 1.08) * math.sin(math.radians(14)),
                       p[1],
                       1.08 - p[0] * math.sin(math.radians(14)) + (p[2] - 1.08) * math.cos(math.radians(14))))

    shoulder_l = rp((0.02, 0.29, 1.53))
    shoulder_r = rp((0.02, -0.29, 1.53))
    chest_gem_w = rp((0.265, 0.0, 1.415))

    # ---------------- scarlet cape, billowing behind
    R, C = 7, 8
    rows = []
    for i in range(R):
        tt = i / (R - 1)
        zc = 1.60 - 1.24 * tt
        cx = -0.20 - 0.42 * tt
        cy = 0.02 + 0.20 * tt
        wd = 0.50 + 0.64 * tt
        row = []
        for j in range(C):
            u = -1.0 + 2.0 * j / (C - 1)
            y = cy + u * wd * 0.5 + 0.07 * tt * math.sin(u * 3.0 + tt * 3.0)
            x = cx - 0.11 * (1.0 - u * u) * (0.3 + 0.7 * tt) + 0.10 * tt * math.sin(u * 3.2 + 0.8)
            z = zc + (tt ** 3) * (0.11 * math.sin(u * 5.0 + 0.4) + 0.10 * (u + 1.0) * 0.5)
            row.append((x, y, z))
        rows.append(row)
    cloth(g_body, rows, 0.06, "kl_red", "cape")
    tube(g_body, [Vector(rows[-1][j]) for j in range(C)], 0.038, "kl_gold", segs=8)
    # darker inner fold layer
    rows2 = []
    for i in range(2, R):
        tt = i / (R - 1)
        rows2.append([Vector((rows[i][j][0] + 0.045, rows[i][j][1] * 1.0 - 0.02 * (j - 3.5),
                              rows[i][j][2])) for j in (1, 2, 3, 4, 5, 6)])
    # shoulder cape clasp / collar roll
    box(g_body, (0.22, 0.56, 0.15), (-0.06, 0.0, 1.60), "kl_redD", bevel=0.065, seg=2,
        rot=(0, math.radians(-8), 0))
    for sy in (1, -1):
        sph(g_body, 0.055, rp((0.115, 0.21 * sy, 1.575)), "kl_gold", seg=12, ring=8)

    # ---------------- arms
    # right arm (far side, thrust forward-up with the lead blade)
    el_r = Vector((0.28, -0.47, 1.40))
    hand_r = Vector((0.55, -0.48, 1.58))
    limb(g_arm, shoulder_r, el_r, 0.09, 0.076, "kl_whiteSh", verts=14)
    sph(g_arm, 0.082, tuple(el_r), "kl_gold", seg=14, ring=9)
    limb(g_arm, el_r, hand_r, 0.078, 0.07, "kl_white", verts=14)
    seg_box(g_arm, el_r, hand_r, 0.095, 0.10, "kl_gold", frac=0.82, off=(0.0, 0.0), bevel=0.026)
    sph(g_arm, 0.078, tuple(hand_r), "kl_white", seg=14, ring=9)
    # left arm (near side, swept back-left with the second blade)
    el_l = Vector((-0.10, 0.50, 1.33))
    hand_l = Vector((-0.30, 0.58, 1.46))
    limb(g_arm, shoulder_l, el_l, 0.09, 0.076, "kl_whiteSh", verts=14)
    sph(g_arm, 0.082, tuple(el_l), "kl_gold", seg=14, ring=9)
    limb(g_arm, el_l, hand_l, 0.078, 0.07, "kl_white", verts=14)
    seg_box(g_arm, el_l, hand_l, 0.095, 0.10, "kl_gold", frac=0.80, off=(0.0, 0.0), bevel=0.026)
    sph(g_arm, 0.078, tuple(hand_l), "kl_white", seg=14, ring=9)

    # ---------------- curved solar blades (local: handle along Z, blade rises +Z curving +X)
    def make_blade(p, origin, zdir, xhint, scale=1.0):
        bl = []
        # handle
        cyl(bl, 0.046, 0.27, (0.0, 0.0, 0.005), "kl_grip", verts=12)
        sph(bl, 0.066, (0.0, 0.0, -0.135), "kl_gold", scale=(1, 1, 0.9), seg=12, ring=8)
        # spiral grip rings
        for zz in (-0.06, 0.02, 0.09):
            torus(bl, 0.048, 0.018, (0.0, 0.0, zz), "kl_goldD", maj=12, mino=6)
        # guard: flared sun-disc / crescent
        box(bl, (0.27, 0.085, 0.075), (0.0, 0.0, 0.155), "kl_gold", bevel=0.028)
        sph(bl, 0.062, (0.0, 0.0, 0.155), "kl_goldL", scale=(1.25, 1.0, 0.9), seg=12, ring=8)
        prism(bl, [(0.0, 0.05), (0.045, 0.0), (0.0, -0.05), (-0.045, 0.0)], 0.05, "kl_gem",
              axis="Y", loc=(0.0, 0.0, 0.155))
        # main crescent blade (XZ plane, thickness along Y)
        outer = [(0.035, 0.19), (0.13, 0.42), (0.20, 0.68), (0.205, 0.88), (0.14, 1.02),
                 (0.015, 1.11)]
        inner = [(-0.055, 0.96), (-0.075, 0.82), (-0.06, 0.62), (-0.035, 0.42), (-0.045, 0.19)]
        prism(bl, outer + inner, 0.055, "kl_bladeBody", axis="Y", bevel=0.012)
        # bright cutting edge along the outer curve
        edge = [(0.045, 0.21), (0.145, 0.42), (0.215, 0.68), (0.22, 0.88), (0.152, 1.02),
                (0.02, 1.12)]
        tube(bl, [(u, 0.0, v) for (u, v) in edge], [0.040, 0.042, 0.038, 0.034, 0.028, 0.018],
             "kl_bladeEdge", segs=8)
        # inner golden fuller glow
        tube(bl, [(0.035, 0.0, 0.34), (0.085, 0.0, 0.56), (0.125, 0.0, 0.78), (0.105, 0.0, 0.94)],
             [0.024, 0.024, 0.02, 0.012], "kl_bladeL", segs=6)
        # small sun-ray hook at the blade base
        prism(bl, [(0.0, 0.0), (0.16, 0.04), (0.20, 0.0), (0.10, -0.035)], 0.045, "kl_goldL",
              axis="Y", loc=(-0.045, 0.0, 0.20), rot=(0, math.radians(-18), 0))
        M = basis_matrix(origin, zdir, xhint)
        apply_matrix(bl, M)
        p.extend(bl)
        return M

    Mr = make_blade(g_blades, hand_r, Vector((0.42, 0.02, 0.91)), Vector((0.92, -0.10, -0.25)))
    Ml = make_blade(g_blades, hand_l, Vector((-0.50, 0.06, 0.86)), Vector((-0.80, 0.05, 0.45)))
    blade_r_mid = Mr @ Vector((0.18, 0.0, 0.72))
    blade_l_mid = Ml @ Vector((-0.05, 0.0, 0.70))

    # ---------------- head: face, big eyes, golden hair, ponytail, tiara
    hp = g_head
    C_h = Vector((0.225, 0.0, 1.81))
    cyl(hp, 0.072, 0.15, (0.17, 0.0, 1.66), "kl_skinD", verts=12,
        rot=(0, math.radians(-10), 0))
    sph(hp, 0.205, tuple(C_h), "kl_skin", scale=(0.96, 0.95, 1.0), seg=22, ring=14)
    for sy in (1, -1):
        sph(hp, 0.038, (C_h.x + 0.176, sy * 0.078, 1.82), "eye", scale=(0.5, 0.92, 1.18),
            seg=12, ring=8)
        sph(hp, 0.015, (C_h.x + 0.199, sy * 0.069, 1.842), "white", seg=8, ring=6)
        sph(hp, 0.012, (C_h.x + 0.193, sy * 0.086, 1.80), "white", seg=8, ring=6)
        box(hp, (0.025, 0.08, 0.022), (C_h.x + 0.172, sy * 0.082, 1.888), "kl_hairD",
            bevel=0.008, seg=1, rot=(math.radians(sy * 12), 0, 0))
        sph(hp, 0.032, (C_h.x + 0.155, sy * 0.125, 1.762), "blush", scale=(0.35, 1.0, 0.65),
            seg=10, ring=7)
    sph(hp, 0.026, (C_h.x + 0.203, 0.0, 1.785), "kl_skinD", seg=10, ring=8)
    # confident smile
    prism(hp, [(-0.05, 0.0), (-0.018, -0.026), (0.026, -0.026), (0.058, 0.0), (0.026, -0.012),
               (-0.018, -0.012)], 0.022, "kl_red", axis="X", loc=(C_h.x + 0.186, 0.0, 1.722),
          rot=(0, math.radians(-10), 0))
    # hair: cap + side locks + bangs
    sph(hp, 0.24, (0.165, 0.0, 1.87), "kl_hair", scale=(1.0, 1.02, 1.0), seg=22, ring=14)
    sph(hp, 0.085, (0.345, 0.0, 1.985), "kl_hairL", scale=(0.65, 1.25, 0.72), seg=14, ring=9,
        rot=(0, math.radians(-22), 0))
    for sy in (1, -1):
        sph(hp, 0.08, (0.355, 0.135 * sy, 1.95), "kl_hair", scale=(0.58, 0.72, 0.86),
            seg=14, ring=9, rot=(0, math.radians(-16), math.radians(sy * 24)))
        sph(hp, 0.078, (0.30, 0.195 * sy, 1.80), "kl_hair", scale=(0.5, 0.5, 1.35),
            seg=14, ring=9)
        sph(hp, 0.07, (0.20, 0.21 * sy, 1.97), "kl_hairL", scale=(0.9, 0.55, 0.6),
            seg=12, ring=8)
    # ponytail sweeping back-up then down
    pony = [(0.07, 0.0, 2.03), (-0.11, 0.02, 2.14), (-0.33, 0.035, 2.09),
            (-0.52, 0.02, 1.91), (-0.62, 0.0, 1.66), (-0.64, -0.02, 1.44)]
    tube(hp, pony, [0.085, 0.12, 0.13, 0.108, 0.075, 0.028], "kl_hair", segs=10)
    tube(hp, [(p[0], p[1] + 0.05, p[2] + 0.055) for p in pony[:5]],
         [0.04, 0.065, 0.07, 0.06, 0.035], "kl_hairL", segs=8)
    tube(hp, [(p[0], p[1] - 0.06, p[2] + 0.02) for p in pony[1:5]],
         [0.055, 0.06, 0.05, 0.03], "kl_hairD", segs=8)
    # hair tie
    cyl(hp, 0.095, 0.07, (0.075, 0.01, 2.035), "kl_gold", rot=(0, math.radians(35), 0),
        verts=14, bevel=0.015)
    # tiara / sun diadem on the brow
    prism(hp, [(0.0, 0.085), (0.068, 0.0), (0.0, -0.075), (-0.068, 0.0)], 0.042, "kl_gold",
          axis="X", loc=(0.39, 0.0, 1.94), rot=(0, math.radians(-12), 0), bevel=0.012)
    for sy in (1, -1):
        prism(hp, [(0.0, 0.0), (0.11, 0.035), (0.16, 0.0), (0.08, -0.03)], 0.035, "kl_gold",
              axis="X", loc=(0.385, 0.045 * sy, 1.94), rot=(0, math.radians(-10), math.radians(sy * 22)))
    sph(hp, 0.033, (0.428, 0.0, 1.94), "kl_gem", scale=(0.55, 1.0, 1.0), seg=12, ring=8)

    # ---------------- finalize
    add_group(coll, root, g_body, "klinok_body", 0.027)
    add_group(coll, root, g_head, "klinok_head", 0.025)
    add_group(coll, root, g_arm, "klinok_arms", 0.023)
    add_group(coll, root, g_blades, "klinok_blades", 0.024)

    meta["glow"] = [
        {"pos": tuple(blade_r_mid), "r": 0.22, "color": "#ffd257", "strength": 0.50},
        {"pos": tuple(blade_l_mid), "r": 0.20, "color": "#ffd257", "strength": 0.44},
        {"pos": tuple(chest_gem_w), "r": 0.12, "color": "#ffb04a", "strength": 0.36},
        {"pos": (0.44, 0.0, 1.94), "r": 0.09, "color": "#ffe27a", "strength": 0.32},
    ]
    return root, meta


# ============================================================================
#  HERO 5 — GROZODERZHETS, Storm Lord (floating, wing-cloak, twin orbs)
# ============================================================================
def build_grozoderzhets(coll):
    root = make_root(coll, "HERO_grozoderzhets_root")
    g_wings, g_body, g_head, g_arms, g_staff, g_fx = [], [], [], [], [], []
    meta = {"glow": [], "shadow": {"x": 0.0, "y": 0.0, "z": 0.0, "rx": 0.46, "alpha": 0.20}}
    WING_AZ = 22.0

    def wing_pt(sy, u, v, xoff=0.0):
        x, y, z = -0.10 + xoff, sy * u, v
        px, py, pz = -0.18, 0.0, 0.0
        ang = math.radians(WING_AZ * sy)
        rx, ry = x - px, y - py
        return Vector((px + rx * math.cos(ang) - ry * math.sin(ang),
                       py + rx * math.sin(ang) + ry * math.cos(ang), pz + z))

    # ---------------- wing-cloak (two big feathered panels + inner panels + trim + arcs)
    wing_outer = [(0.24, 1.82), (0.42, 2.04), (0.64, 2.20), (0.84, 2.26), (0.97, 2.20),
                  (0.92, 2.04), (0.86, 1.90), (0.80, 1.98), (0.76, 1.72), (0.68, 1.82),
                  (0.62, 1.54), (0.54, 1.68), (0.44, 1.44), (0.38, 1.62), (0.26, 1.50)]
    cu, cv = 0.60, 1.86
    wing_inner = [(cu + (u - cu) * 0.68, cv + (v - cv) * 0.68 + 0.01) for (u, v) in wing_outer]
    lead = [(0.26, 1.85), (0.42, 2.02), (0.64, 2.17), (0.84, 2.23), (0.955, 2.18)]
    for sy in (1, -1):
        # main dark panel (prism in YZ plane, rotated about Z around the shoulder pivot)
        for pts, xoff, depth, mt, bev in ((wing_outer, 0.0, 0.09, "gr_blueD", 0.028),
                                          (wing_inner, 0.062, 0.055, "gr_violet", 0.022)):
            wp = []
            prism(wp, [(sy * u, v) for (u, v) in pts], depth, mt, axis="X")
            Mrot = Matrix.Translation((-0.18, 0, 0)) @ Matrix.Rotation(math.radians(WING_AZ * sy), 4, "Z") \
                @ Matrix.Translation((0.18, 0, 0))
            apply_matrix(wp, Mrot)
            apply_matrix(wp, Matrix.Translation((xoff, 0, 0)))
            g_wings.extend(wp)
        # feather spine ribs on the inner panel
        for (u0, v0, u1, v1) in ((0.36, 1.76, 0.86, 1.98), (0.42, 1.66, 0.76, 1.80),
                                 (0.40, 1.58, 0.62, 1.62), (0.46, 1.72, 0.62, 1.60)):
            a = wing_pt(sy, u0, v0, 0.095)
            b = wing_pt(sy, u1, v1, 0.10)
            mid = (a + b) * 0.5 + Vector((0.0, 0.0, -0.045))
            tube(g_wings, [a, mid, b], [0.04, 0.042, 0.022], "gr_violetD", segs=7)
        # leading-edge roll (bright blue trim)
        tube(g_wings, [wing_pt(sy, u, v, 0.045) for (u, v) in lead],
             [0.05, 0.062, 0.066, 0.056, 0.035], "gr_blueL", segs=8)
        # silver tip sparkle
        sph(g_wings, 0.055, tuple(wing_pt(sy, 0.955, 2.20, 0.045)), "gr_silverL", seg=12, ring=8)

    # ---------------- floating robe
    cone(g_body, 0.46, 0.30, 0.92, (0.0, 0.0, 0.93), "gr_blue", verts=22)
    # tattered hem strips hanging below the robe (camera-facing cut-outs around the rim)
    for k, (ang_deg, drop, cc) in enumerate(((-58, 0.20, "gr_violetD"), (-28, 0.26, "gr_blueD"),
                                              (4, 0.22, "gr_violetD"), (36, 0.27, "gr_blueD"),
                                              (68, 0.19, "gr_violetD"))):
        a = math.radians(ang_deg)
        loc = (0.435 * math.cos(a), 0.435 * math.sin(a), 0.0)
        pts = [(-0.105, 0.55), (0.105, 0.55), (0.075, 0.46), (0.015, 0.50 - drop),
               (-0.03, 0.48), (-0.085, 0.44)]
        prism(g_body, pts, 0.06, cc, axis="X", loc=loc, rot=(0, 0, a), bevel=0.02)
    # glowing rune-hem ring
    torus(g_body, 0.455, 0.038, (0.0, 0.0, 0.515), "gr_rune", maj=28, mino=7)
    torus(g_body, 0.44, 0.03, (0.0, 0.0, 0.60), "gr_silver", maj=28, mino=7)
    # rune diamonds on the robe front
    for (ry, rz, rr) in ((0.0, 0.86, 0.075), (-0.17, 0.72, 0.05)):
        rx = math.sqrt(max(0.0, 0.425 ** 2 - ry * ry)) + 0.02
        prism(g_body, [(0.0, rr), (rr * 0.72, 0.0), (0.0, -rr), (-rr * 0.72, 0.0)], 0.035,
              "gr_rune", axis="X", loc=(rx, ry, rz - 0.12 * (0.86 - rz) * 0.0), bevel=0.0)

    # ---------------- torso, chest plate, mantle, pauldrons, high collar
    box(g_body, (0.40, 0.58, 0.50), (0.02, 0.0, 1.42), "gr_blue", bevel=0.12, seg=3)
    box(g_body, (0.44, 0.52, 0.36), (0.05, 0.0, 1.45), "gr_violetD", bevel=0.10, seg=3)
    box(g_body, (0.08, 0.30, 0.35), (0.275, 0.0, 1.45), "gr_silverD", bevel=0.05, seg=2)
    box(g_body, (0.07, 0.22, 0.05), (0.285, 0.0, 1.63), "gr_silver", bevel=0.02)
    box(g_body, (0.07, 0.22, 0.05), (0.285, 0.0, 1.27), "gr_silver", bevel=0.02)
    prism(g_body, [(0.0, 0.115), (0.075, 0.0), (0.0, -0.115), (-0.075, 0.0)], 0.045, "gr_rune",
          axis="X", loc=(0.33, 0.0, 1.46), bevel=0.0)
    # belt band + gem
    box(g_body, (0.45, 0.60, 0.075), (0.03, 0.0, 1.225), "gr_silver", bevel=0.026, seg=2)
    sph(g_body, 0.058, (0.265, 0.0, 1.225), "gr_orb", scale=(0.6, 1.0, 1.0), seg=12, ring=8)
    # mantle / shoulder domes with spikes
    box(g_body, (0.50, 0.80, 0.20), (-0.01, 0.0, 1.60), "gr_violetD", bevel=0.095, seg=3)
    for sy in (1, -1):
        sph(g_body, 0.225, (0.01, 0.44 * sy, 1.615), "gr_violetD", scale=(1.05, 1.0, 0.8),
            seg=18, ring=11)
        # silver crest bar across the pauldron
        box(g_body, (0.30, 0.06, 0.055), (0.01, 0.48 * sy, 1.70), "gr_silver", bevel=0.02,
            rot=(math.radians(sy * 24), 0, 0))
        # upswept silver spikes on the pauldrons
        for (dy, hh, rr) in ((0.03, 0.26, 0.075), (-0.10, 0.18, 0.055)):
            cone(g_body, rr, 0.0, hh, (0.0, (0.50 + dy) * sy, 1.78), "gr_silver", verts=6,
                 rot=(math.radians(-26 * sy), 0, 0))
    # glowing silver gorget
    torus(g_body, 0.24, 0.055, (0.015, 0.0, 1.72), "gr_silver", maj=24, mino=8)
    # high collar: two upswept wings behind the head
    for sy in (1, -1):
        col_pts = [(sy * 0.10, 1.68), (sy * 0.22, 1.68), (sy * 0.40, 2.03), (sy * 0.31, 2.06),
                   (sy * 0.19, 1.88)]
        prism(g_body, col_pts, 0.085, "gr_blueD", axis="X", loc=(-0.10, 0.0, 0.0), bevel=0.022)
        tube(g_body, [(-0.055, sy * 0.22, 1.70), (-0.055, sy * 0.31, 1.86),
                      (-0.055, sy * 0.40, 2.03)], 0.032, "gr_silver", segs=7)

    # ---------------- head: pale storm-sage face, glowing eyes in a dark mask, white beard, cowl, crown
    hp = g_head
    sph(hp, 0.20, (0.05, 0.0, 1.88), "gr_skin", scale=(0.97, 0.96, 1.0), seg=22, ring=14)
    for sy in (1, -1):
        # dark eye socket mask with a bright glowing cyan eye and a white-hot core
        sph(hp, 0.078, (0.238, sy * 0.082, 1.902), "gr_navyD", scale=(0.32, 1.12, 0.72),
            seg=14, ring=9, rot=(math.radians(sy * 18), 0, 0))
        sph(hp, 0.052, (0.262, sy * 0.078, 1.902), "gr_orb", scale=(0.36, 1.20, 0.46),
            seg=12, ring=8, rot=(math.radians(sy * 24), 0, 0))
        sph(hp, 0.026, (0.275, sy * 0.070, 1.903), "boltL", scale=(0.4, 1.0, 0.42),
            seg=8, ring=6, rot=(math.radians(sy * 24), 0, 0))
        # bushy white eyebrows above the sockets
        sph(hp, 0.050, (0.236, sy * 0.088, 1.985), "gr_beard", scale=(0.44, 0.88, 0.34),
            seg=12, ring=8, rot=(math.radians(sy * 20), 0, 0))
    sph(hp, 0.028, (0.252, 0.0, 1.852), "gr_skinD", seg=10, ring=8)
    # beard: main flowing wedge + moustache (kept below the eyes)
    beard_pts = [(0.215, 0.0, 1.765), (0.28, 0.0, 1.66), (0.31, 0.0, 1.53),
                 (0.29, 0.02, 1.40), (0.24, 0.03, 1.28)]
    tube(hp, beard_pts, [0.095, 0.132, 0.115, 0.072, 0.02], "gr_beard", segs=10)
    for sy in (1, -1):
        must = [(0.238, 0.03 * sy, 1.825), (0.272, 0.10 * sy, 1.795), (0.258, 0.175 * sy, 1.73)]
        tube(hp, must, [0.044, 0.048, 0.024], "gr_beard", segs=8)
    # cowl / hood behind the head + drooping peak (sits well back so the face stays open)
    sph(hp, 0.25, (-0.155, 0.0, 1.94), "gr_blueD", scale=(1.0, 1.06, 1.06), seg=22, ring=14)
    for sy in (1, -1):
        sph(hp, 0.15, (-0.085, 0.19 * sy, 1.88), "gr_blueD", scale=(0.62, 0.50, 1.05),
            seg=14, ring=9)
    tube(hp, [(-0.20, 0.0, 2.10), (-0.31, 0.0, 2.17), (-0.41, 0.0, 2.07),
              (-0.44, 0.0, 1.96)], [0.13, 0.11, 0.07, 0.03], "gr_navy", segs=10)
    # silver circlet tilted back + crown spikes sitting on top of the brow + forehead gem
    torus(hp, 0.250, 0.028, (0.0, 0.0, 2.085), "gr_silver", rot=(0, math.radians(-8), 0),
          maj=24, mino=8)
    cone(hp, 0.060, 0.0, 0.20, (0.16, 0.0, 2.225), "gr_silverL", verts=6,
         rot=(0, math.radians(6), 0))
    for sy in (1, -1):
        cone(hp, 0.052, 0.0, 0.17, (0.10, 0.135 * sy, 2.19), "gr_silverL", verts=6,
             rot=(math.radians(-16 * sy), 0, 0))
        cone(hp, 0.044, 0.0, 0.13, (0.03, 0.205 * sy, 2.14), "gr_silver", verts=6,
             rot=(math.radians(-28 * sy), 0, 0))
    prism(hp, [(0.0, 0.055), (0.042, 0.0), (0.0, -0.055), (-0.042, 0.0)], 0.04, "gr_orbL",
          axis="X", loc=(0.262, 0.0, 2.095), bevel=0.0)

    # ---------------- sleeves + arms
    # left arm (+Y) holds the staff out to the side, clear of the head
    sh_l = Vector((0.04, 0.42, 1.60))
    el_l = Vector((0.17, 0.64, 1.36))
    hand_l = Vector((0.37, 0.80, 1.50))
    limb(g_arms, sh_l, el_l, 0.14, 0.155, "gr_blueD", verts=16)
    sl_l = el_l + (hand_l - el_l) * 0.40
    limb(g_arms, el_l, sl_l, 0.145, 0.152, "gr_blue", verts=18)
    dl = (sl_l - el_l).normalized()
    cyl_between(g_arms, sl_l - dl * 0.03, sl_l + dl * 0.025, 0.142, "gr_silver", verts=16)
    limb(g_arms, el_l + (hand_l - el_l) * 0.38, hand_l, 0.10, 0.086, "gr_skinD", verts=14)
    sph(g_arms, 0.088, tuple(hand_l), "gr_skin", seg=14, ring=9)
    # right arm (-Y) extended out and up, channelling lightning (hand clear of the pauldron)
    sh_r = Vector((0.03, -0.42, 1.60))
    el_r = Vector((0.24, -0.66, 1.66))
    hand_r = Vector((0.60, -0.54, 1.90))
    limb(g_arms, sh_r, el_r, 0.14, 0.15, "gr_blueD", verts=16)
    sl_r = el_r + (hand_r - el_r) * 0.48
    limb(g_arms, el_r, sl_r, 0.14, 0.162, "gr_blue", verts=18)
    dr = (sl_r - el_r).normalized()
    cyl_between(g_arms, sl_r - dr * 0.03, sl_r + dr * 0.025, 0.152, "gr_silver", verts=16)
    limb(g_arms, el_r + (hand_r - el_r) * 0.46, hand_r, 0.094, 0.082, "gr_skinD", verts=14)
    sph(g_arms, 0.088, tuple(hand_r), "gr_skin", seg=14, ring=9)
    hand_spark = hand_r + Vector((0.07, 0.03, 0.11))
    for (dx, dy, dz) in ((0.13, 0.02, 0.10), (0.12, -0.04, 0.08), (0.10, 0.07, 0.07), (0.08, -0.09, 0.09)):
        tube(g_arms, [hand_r + Vector((0.03, dy * 0.5, 0.05)),
                      hand_r + Vector((0.07, dy, 0.09)),
                      hand_r + Vector((dx + 0.04, dy * 1.2, dz))],
             [0.03, 0.028, 0.016], "gr_skin", segs=7)
    sph(g_fx, 0.075, tuple(hand_spark), "gr_orb", seg=14, ring=9)
    sph(g_fx, 0.045, tuple(hand_spark + Vector((0.02, 0.01, 0.02))), "gr_orbL", seg=12, ring=8)

    # ---------------- staff with two lightning orbs (held out to the left side, floating)
    SXB, SYB = 0.33, 0.83
    SXT, SYT = 0.40, 0.78
    SZ0, SZ1 = 0.58, 2.42

    def shaft_at(zz):
        f = (zz - SZ0) / (SZ1 - SZ0)
        return Vector((SXB + (SXT - SXB) * f, SYB + (SYT - SYB) * f, zz))

    st_pts = [tuple(shaft_at(z)) for z in (SZ0, 1.02, 1.56, 2.06, SZ1)]
    tube(g_staff, st_pts, 0.055, "gr_wood", segs=10)
    for zz in (0.72, 1.18, 1.80, 2.26):
        c = shaft_at(zz)
        cyl(g_staff, 0.074, 0.085, tuple(c), "gr_silver", verts=14, bevel=0.015)
    cone(g_staff, 0.055, 0.012, 0.22, (SXB, SYB, SZ0 - 0.10), "gr_silverD", verts=8,
         rot=(math.pi, 0, 0))
    # top ornament: silver collar + crescent prongs holding the twin orbs
    cyl(g_staff, 0.095, 0.16, (SXT, SYT, 2.48), "gr_silver", verts=16, bevel=0.02)
    torus(g_staff, 0.105, 0.035, (SXT, SYT, 2.55), "gr_silverL", maj=18, mino=7)
    orb_u = Vector((SXT + 0.03, SYT + 0.19, 2.73))
    orb_v = Vector((SXT - 0.02, SYT - 0.19, 2.67))
    tube(g_staff, [(SXT, SYT + 0.02, 2.54), (SXT + 0.01, SYT + 0.14, 2.57),
                   (SXT + 0.03, SYT + 0.27, 2.62), (SXT + 0.03, SYT + 0.26, 2.70)],
         [0.055, 0.048, 0.036, 0.028], "gr_silver", segs=8)
    tube(g_staff, [(SXT, SYT - 0.02, 2.54), (SXT - 0.01, SYT - 0.14, 2.56),
                   (SXT - 0.02, SYT - 0.26, 2.60), (SXT - 0.02, SYT - 0.25, 2.65)],
         [0.055, 0.048, 0.036, 0.028], "gr_silver", segs=8)
    # two orbs: bright outer, hot core
    for (oc, rr) in ((orb_u, 0.135), (orb_v, 0.125)):
        sph(g_fx, rr, tuple(oc), "gr_orb", seg=20, ring=12)
        sph(g_fx, rr * 0.66, tuple(oc + Vector((0.035, 0.02, 0.03))), "gr_orbL", seg=16, ring=10)
        sph(g_fx, rr * 0.3, tuple(oc + Vector((0.06, 0.03, 0.05))), "boltL", seg=12, ring=8)
        # little orbiting sparks
        for (dx, dy, dz, s) in ((0.16, 0.03, 0.10, 0.03), (-0.10, -0.09, 0.14, 0.026),
                                (0.10, 0.12, -0.11, 0.024)):
            ico(g_fx, s, tuple(oc + Vector((dx, dy, dz))), "boltL", sub=1)
    # lightning arcs (no outline, bright flat emissive)
    arcs = []
    arcs.append((zigzag(orb_u, orb_v, n=5, amp=0.085, seed=3.0), 0.019, "bolt"))
    arcs.append((zigzag(orb_u, orb_v, n=7, amp=0.045, seed=8.0), 0.011, "boltL"))
    arcs.append((zigzag(orb_u + Vector((0, 0.02, 0.08)), Vector((SXT + 0.06, SYT + 0.36, 3.02)),
                        n=5, amp=0.075, seed=5.0), 0.017, "boltM"))
    arcs.append((zigzag(orb_v + Vector((0, -0.03, 0.06)), Vector((SXT - 0.05, SYT - 0.33, 2.98)),
                        n=5, amp=0.07, seed=11.0), 0.016, "boltM"))
    # arcs from the raised hand to both orbs, arching high above the crown
    apex_a = Vector((0.36, 0.16, 2.90))
    apex_b = Vector((0.48, 0.04, 2.94))
    arcs.append((zigzag(hand_spark, apex_a, n=6, amp=0.075, seed=7.0), 0.019, "boltM"))
    arcs.append((zigzag(apex_a, orb_v, n=4, amp=0.055, seed=8.0), 0.018, "boltM"))
    arcs.append((zigzag(hand_spark, apex_b, n=7, amp=0.07, seed=17.0), 0.018, "bolt"))
    arcs.append((zigzag(apex_b, orb_u, n=4, amp=0.055, seed=18.0), 0.017, "bolt"))
    arcs.append((zigzag(hand_spark + Vector((0, 0.02, 0.04)), apex_b + Vector((0, 0, -0.06)),
                        n=9, amp=0.04, seed=19.0), 0.010, "boltL"))
    arcs.append((zigzag(apex_b + Vector((0, 0.02, 0.0)), orb_u, n=5, amp=0.032, seed=21.0),
                 0.010, "boltL"))
    # arcs along both wings
    for sy in (1, -1):
        a = wing_pt(sy, 0.34, 1.96, 0.11)
        b = wing_pt(sy, 0.62, 2.14, 0.11)
        c = wing_pt(sy, 0.90, 2.17, 0.11)
        arcs.append((zigzag(a, b, n=4, amp=0.065, seed=2.0 + sy), 0.016, "boltM"))
        arcs.append((zigzag(b, c, n=4, amp=0.06, seed=6.0 + sy), 0.015, "boltM"))
        arcs.append((zigzag(b, wing_pt(sy, 0.76, 1.84, 0.12), n=3, amp=0.055, seed=9.0 + sy),
                     0.013, "bolt"))
        arcs.append((zigzag(wing_pt(sy, 0.46, 1.68, 0.12), wing_pt(sy, 0.66, 1.64, 0.12),
                            n=3, amp=0.05, seed=14.0 + sy), 0.012, "boltM"))
    for pts, rr, mt in arcs:
        tube(g_fx, pts, rr, mt, segs=6)

    # ---------------- finalize (head is scaled up slightly for a clearer face)
    pivot_h = Vector((0.05, 0.0, 1.86))
    Mh_scale = Matrix.Translation(pivot_h) @ Matrix.Scale(1.10, 4) @ Matrix.Translation(-pivot_h)
    apply_matrix(g_head, Mh_scale)
    add_group(coll, root, g_body, "grozoderzhets_body", 0.027)
    add_group(coll, root, g_wings, "grozoderzhets_wings", 0.026)
    add_group(coll, root, g_head, "grozoderzhets_head", 0.025)
    add_group(coll, root, g_arms, "grozoderzhets_arms", 0.023)
    add_group(coll, root, g_staff, "grozoderzhets_staff", 0.024)
    add_group(coll, root, g_fx, "grozoderzhets_fx", 0.0)

    meta["glow"] = [
        {"pos": tuple(orb_u), "r": 0.26, "color": "#8fe8ff", "strength": 0.62},
        {"pos": tuple(orb_v), "r": 0.24, "color": "#8fe8ff", "strength": 0.58},
        {"pos": tuple(hand_spark), "r": 0.17, "color": "#9ff0ff", "strength": 0.48},
        {"pos": (0.34, 0.0, 1.46), "r": 0.14, "color": "#7fe8ff", "strength": 0.38},
        {"pos": tuple(wing_pt(1, 0.62, 2.14, 0.13)), "r": 0.18, "color": "#7fe8ff", "strength": 0.32},
        {"pos": tuple(wing_pt(-1, 0.62, 2.14, 0.13)), "r": 0.18, "color": "#7fe8ff", "strength": 0.32},
    ]
    return root, meta


# ============================================================================
#  registry + main
# ============================================================================
HEROES = [
    ("strazh", "Страж Цитадели", build_strazh),
    ("ohotnica", "Эфирная охотница", build_ohotnica),
    ("iskrozhrets", "Искрожрец", build_iskrozhrets),
    ("klinok", "Клинок Зари", build_klinok),
    ("grozoderzhets", "Грозодержец", build_grozoderzhets),
]


def render_hero(hero_id, builder, only_list=None):
    global _HERO_T0
    coll_name = "SkyNew_Hero_" + hero_id
    coll = T.new_collection(coll_name)
    root, meta = builder(coll)
    bpy.context.view_layer.update()

    sc = bpy.context.scene
    T.setup_render(W, samples=40)
    sc.render.resolution_x = W
    sc.render.resolution_y = H
    sc.render.resolution_percentage = 100
    # key light setup identical to the rest of assets3d
    T.setup_lights(coll)
    cam = T.setup_camera(coll, 3.0, (0, 0, 1.2), name="SNH_Cam_" + hero_id)
    view_h = frame_hero(cam, coll)
    _isolation(coll)

    os.makedirs(RAW_DIR, exist_ok=True)
    png = os.path.join(RAW_DIR, hero_id + ".png")
    T.render_still(png)

    ppu = H / view_h
    anchor = T.anchor_px(cam, (meta["shadow"]["x"], meta["shadow"]["y"], meta["shadow"]["z"]))
    sh = meta["shadow"]
    shadow = {
        "x": anchor[0], "y": anchor[1] + 0.02 * H * 0.0,
        "rx": sh["rx"] * ppu, "ry": sh["rx"] * ppu * math.sin(math.radians(CAM_EL)),
        "alpha": sh["alpha"],
    }
    glow = []
    for g in meta.get("glow", []):
        gx, gy = T.anchor_px(cam, g["pos"])
        glow.append({"x": gx, "y": gy, "r": g["r"] * ppu, "color": g["color"],
                     "strength": g["strength"]})
    data = {
        "id": hero_id,
        "canvas": [W, H],
        "flip_x_on_export": True,
        "camera": {"type": "ORTHO", "azimuth_deg": CAM_AZ, "elevation_deg": CAM_EL,
                   "ortho_scale": round(view_h, 4), "px_per_unit": round(ppu, 3),
                   "sensor_fit": "VERTICAL"},
        "anchor": [round(anchor[0], 2), round(anchor[1], 2)],
        "shadow": {k: round(v, 2) if isinstance(v, float) else v for k, v in shadow.items()},
        "glow": [{"x": round(g["x"], 2), "y": round(g["y"], 2), "r": round(g["r"], 2),
                  "color": g["color"], "strength": g["strength"]} for g in glow],
        "raw_png": os.path.relpath(png, ROOT).replace("\\", "/"),
    }
    with open(os.path.join(RAW_DIR, hero_id + ".json"), "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1, ensure_ascii=False)
    print("HERO_DONE %s view_h=%.3f ppu=%.1f anchor=(%.1f,%.1f) -> %s" % (
        hero_id, view_h, ppu, anchor[0], anchor[1], png))


def save_showcase_blend():
    """Arrange all five heroes side by side and save the source scene."""
    roots = []
    for hero_id, _title, _builder in HEROES:
        coll = bpy.data.collections.get("SkyNew_Hero_" + hero_id)
        root = bpy.data.objects.get("HERO_%s_root" % hero_id)
        if coll and root:
            roots.append((hero_id, coll, root))
    if not roots:
        return
    for o in bpy.data.objects:
        o.hide_render = False
    spacing = 3.4
    for i, (hero_id, coll, root) in enumerate(roots):
        root.location = (0.0, (i - (len(roots) - 1) * 0.5) * spacing, 0.0)
    sc = bpy.context.scene
    cam = sc.camera
    if cam:
        cam.data.ortho_scale = 3.6
        aim_cam(cam, (0.0, 0.0, 1.3), 0.0, 8.0, dist=20.0)
        cam.data.type = "ORTHO"
        cam.data.sensor_fit = "HORIZONTAL"
        cam.data.ortho_scale = spacing * len(roots) + 0.6
    # big key light on the row (the per-hero rigs stay too, harmless in the source)
    bpy.context.view_layer.update()
    blend = os.path.join(OUT_DIR, "heroes_scene.blend")
    try:
        if os.path.exists(blend):
            os.remove(blend)
        bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)
        print("BLEND_SAVED", blend)
    except Exception as exc:
        print("blend save skipped:", exc)


def main():
    argv = sys.argv
    args = argv[argv.index("--") + 1:] if "--" in argv else []
    only = None
    if "--only" in args:
        only = args[args.index("--only") + 1].split(",")
    t0 = time.time()
    build_all_materials()
    todo = [(hid, title, fn) for (hid, title, fn) in HEROES if (not only or hid in only)]
    for hero_id, _title, fn in todo:
        render_hero(hero_id, fn, only)
    if not only:
        save_showcase_blend()
    print("HEROES_ALL_DONE %d heroes in %.1fs" % (len(todo), time.time() - t0))


if __name__ == "__main__":
    main()
