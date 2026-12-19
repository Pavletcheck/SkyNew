"""SkyNew — 3D portraits for the 20 regular troops (Blender, EEVEE, toon).

Builds the existing chibi unit rigs (`unit_model.py` + `unit_extra.py`) at
visual tier 0 (t01 / level 1-2), poses them, frames them with a hero-style
orthographic camera (azimuth 35 deg, elevation 20 deg) and renders raw RGBA
PNGs into `assets3d/_raw/troop_portraits/`.

Usage (headless, factory startup):

    blender -b --factory-startup --python assets3d/troop_portrait_model.py
    blender -b --factory-startup --python assets3d/troop_portrait_model.py -- --only knight,bes

Outputs:
    assets3d/_raw/troop_portraits/<id>.png    raw RGBA render 512x640 (not flipped)
    assets3d/_raw/troop_portraits/<id>.json   camera, anchor, pose, raw_png

Then `python assets3d/tools/encode_troop_portraits.py` flips horizontally,
adds a soft ground shadow, writes WebP portraits/icons, meta and preview, and
updates `manifest.json` (`troop_portraits` key).
"""

import bpy
import json
import math
import os
import sys
import time
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = HERE
ROOT = os.path.dirname(ASSETS)
sys.path.insert(0, os.path.join(ASSETS, "_template"))
sys.path.insert(0, ASSETS)
import template_scene as T  # noqa: E402
import unit_model as U  # noqa: E402
import unit_extra  # noqa: E402,F401  (registers the other 19 ordinary units)

W, H = 512, 640
CAM_AZ = 35.0
CAM_EL = 20.0
RAW_DIR = os.path.join(ASSETS, "_raw", "troop_portraits")
OL = "#2b2338"

# All 20 regular troops (heroes are NOT included here).
TROOPS = [
    ("knight", "Рыцарь"),
    ("arbalest", "Лучница"),
    ("skripun", "Гоблин"),
    ("velikan", "Гигант"),
    ("gromoboy", "Стенобой"),
    ("dirizhablik", "Шар"),
    ("charoplet", "Маг"),
    ("tselitel", "Лекарь"),
    ("lancer", "Латник"),
    ("zemlekop", "Шахтёр"),
    ("vihrevaya", "Валькирия"),
    ("stone_guard", "Голем"),
    ("frost_guard", "Ледяной голем"),
    ("valunshchik", "Каменемёт"),
    ("sky_serpent", "Дракон"),
    ("young_serpent", "Дракончик"),
    ("bes", "Бес"),
    ("flame_hound", "Лавовый гончий"),
    ("kavaleriya", "Кавалерия"),
    ("zaklinatelnitsa", "Ведьма"),
]

# Per-unit pose choice: (anim, frame, direction_deg).
# Idle frame 1 keeps the rig in its authored ready stance with a touch of life;
# attack frame 2 adds a readable action beat for the casters / shooters / melee.
POSES = {
    "knight": ("idle", 1, 0.0),
    "arbalest": ("attack", 2, 0.0),
    "skripun": ("idle", 1, 0.0),
    "velikan": ("idle", 1, 0.0),
    "gromoboy": ("attack", 2, 0.0),
    "dirizhablik": ("idle", 1, 0.0),
    "charoplet": ("attack", 2, 0.0),
    "tselitel": ("attack", 2, 0.0),
    "lancer": ("attack", 2, 0.0),
    "zemlekop": ("attack", 2, 0.0),
    "vihrevaya": ("attack", 2, 0.0),
    "stone_guard": ("attack", 2, 0.0),
    "frost_guard": ("attack", 2, 0.0),
    "valunshchik": ("attack", 2, 0.0),
    "sky_serpent": ("idle", 1, 0.0),
    "young_serpent": ("idle", 1, 0.0),
    "bes": ("idle", 1, 0.0),
    "flame_hound": ("attack", 2, 0.0),
    "kavaleriya": ("idle", 1, 0.0),
    "zaklinatelnitsa": ("attack", 2, 0.0),
}

# Small pose overrides applied on top of the authored pose (so the portrait
# keeps the real rig / real model but presents its weapon clearly).
POSE_TWEAKS = {
    # raise the couched lance so it clears the rider/horse silhouette
    "kavaleriya": {"weapon": {"r": (0.0, -8.0, -52.0)}},
}


def install_pose_tweaks():
    for uid, tweaks in POSE_TWEAKS.items():
        base = U.POSERS.get(uid)
        if base is None:
            continue

        def make(base_fn, tw):
            def poser(rig, anim, frame):
                P = base_fn(rig, anim, frame)
                for joint, vals in tw.items():
                    P.setdefault(joint, {})
                    P[joint].update(vals)
                return P
            return poser
        U.POSERS[uid] = make(base, tweaks)


def install_brighter_toon():
    """Match the hero portrait toon bands (slightly brighter than sprite bands)."""
    orig = T.toon

    def toon(key, bands=(0.58, 0.84, 1.07), stops=(0.31, 0.61), name=None):
        if name and name.startswith("U_") and "crystal" not in key:
            bands, stops = (0.58, 0.84, 1.07), (0.31, 0.61)
        return orig(key, bands=bands, stops=stops, name=name)
    T.toon = toon
    U._MATS.clear()


def _cam_basis(az_deg, el_deg):
    az = math.radians(az_deg)
    el = math.radians(el_deg)
    cam_dir = Vector((math.cos(el) * math.cos(az), math.cos(el) * math.sin(az),
                      math.sin(el)))
    right = Vector((-math.sin(az), math.cos(az), 0.0))
    up = cam_dir.cross(right).normalized()
    return cam_dir, right, up


def aim_cam(cam, target, az_deg=CAM_AZ, el_deg=CAM_EL, dist=16.0):
    cam_dir, _right, _up = _cam_basis(az_deg, el_deg)
    tgt = Vector(target)
    cam.location = tgt + cam_dir * dist
    cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()


def frame_coll(cam, coll, az_deg=CAM_AZ, el_deg=CAM_EL, fill_w=0.82, fill_h=0.87):
    """Fit all visible non-outline meshes of the collection into 512x640."""
    cam_dir, right, up = _cam_basis(az_deg, el_deg)
    xs, ys = [], []
    for o in coll.objects:
        if o.type != "MESH" or o.get("sky_outline") or o.hide_render:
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


def isolation(coll):
    ours = set(o.name for o in coll.objects)
    for o in bpy.data.objects:
        if o.name not in ours:
            o.hide_render = True
        # keep our own hidden helpers (puff / fx) hidden as posed by apply_pose


def render_troop(unit_id, title):
    t0 = time.time()
    coll_name = "SkyNew_TroopPortrait_" + unit_id
    coll = T.new_collection(coll_name)
    rig = U.build(unit_id, 0, coll)
    anim, frame, direction = POSES.get(unit_id, ("idle", 1, 0.0))
    U.apply_pose(rig, anim, frame, direction)

    sc = bpy.context.scene
    T.setup_render(W, samples=40)
    sc.render.resolution_x = W
    sc.render.resolution_y = H
    sc.render.resolution_percentage = 100
    T.setup_lights(coll)
    cam = T.setup_camera(coll, 3.0, (0, 0, 0.9), name="SNT_Cam_" + unit_id)
    view_h = frame_coll(cam, coll)
    isolation(coll)

    os.makedirs(RAW_DIR, exist_ok=True)
    png = os.path.join(RAW_DIR, unit_id + ".png")
    T.render_still(png)

    ppu = H / view_h
    anchor = T.anchor_px(cam, (0, 0, 0))
    data = {
        "id": unit_id,
        "title": title,
        "kind": unit_extra.SPEC.get(unit_id, {}).get("kind", "human"),
        "canvas": [W, H],
        "flip_x_on_export": True,
        "outline": OL,
        "camera": {"type": "ORTHO", "azimuth_deg": CAM_AZ, "elevation_deg": CAM_EL,
                   "ortho_scale": round(view_h, 4), "px_per_unit": round(ppu, 3),
                   "sensor_fit": "VERTICAL"},
        "pose": {"anim": anim, "frame": frame, "direction_deg": direction},
        "anchor": [round(anchor[0], 2), round(anchor[1], 2)],
        "raw_png": os.path.relpath(png, ROOT).replace("\\", "/"),
    }
    with open(os.path.join(RAW_DIR, unit_id + ".json"), "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1, ensure_ascii=False)
    print("TROOP_DONE %-16s view_h=%.3f ppu=%.1f anchor=(%.1f,%.1f) %.1fs" % (
        unit_id, view_h, ppu, anchor[0], anchor[1], time.time() - t0))


def main():
    argv = sys.argv
    args = argv[argv.index("--") + 1:] if "--" in argv else []
    only = None
    if "--only" in args:
        only = set(args[args.index("--only") + 1].split(","))
    t0 = time.time()
    install_pose_tweaks()
    install_brighter_toon()
    todo = [(uid, title) for uid, title in TROOPS if (not only or uid in only)]
    for unit_id, title in todo:
        render_troop(unit_id, title)
        # drop this unit's collection before the next one (keeps scene small)
        # T.new_collection reuses the same name per unit, so nothing else is touched.
    print("TROOPS_PORTRAITS_DONE %d units in %.1fs" % (len(todo), time.time() - t0))


if __name__ == "__main__":
    main()
