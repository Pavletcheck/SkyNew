"""
SkyNew 3D sprite builder (runs inside Blender).

    blender -b --factory-startup --python assets3d/build.py -- --job cannon --levels 1-5
    blender -b --factory-startup --python assets3d/build.py -- --job wall  --levels 1-5
    blender -b --factory-startup --python assets3d/build.py -- --job fire

Raw PNGs + per-job meta JSON land in assets3d/_raw/. assets3d/tools/encode.py
then flips them horizontally, writes the WebP sprites and the manifest.

Jobs are safe to run in parallel (separate Blender processes), and never touch
anything outside their own SkyNew_Cannon / SkyNew_Wall collection.
"""

import bpy
import sys
import os
import json
import math
import time
from mathutils import Vector

ROOT = os.environ.get("SKYNEW_ROOT", r"C:\Users\pasha\Desktop\SkyNew")
ASSETS = os.path.join(ROOT, "assets3d")
sys.path.insert(0, os.path.join(ASSETS, "_template"))
sys.path.insert(0, ASSETS)

import template_scene as T
import cannon_model as C
import wall_model as W
import fire_model as F
import archer_model as A
import storage_model as S
import citadel_model as CT
import mine_model as M
import collector_model as CL
import hut_model as H
import mortar_model as MO
import barracks_model as BK
import armycamp_model as AC
import castle_model as CA
import wizard_model as WZ
import airdef_model as AD
import sweeper_model as SW
import tesla_model as TS
import bombtower_model as BT
import xbow_model as XB
import inferno_model as IF
import facility_model as FM

RAW = os.path.join(ASSETS, "_raw")
CANVAS = 512
WALL_CANVAS = 256
FIRE_CANVAS = 192
ORTHO = 4.4
WALL_ORTHO = 2.2
FIRE_ORTHO = FIRE_CANVAS / (CANVAS / ORTHO)
CANNON_TARGET = (0, 0, 0.62)
WALL_TARGET = (0, 0, 0.62)
ARCHER_CANVAS = 640
ARCHER_ORTHO = ARCHER_CANVAS / 164.56 * math.sqrt(2.0)
ARCHER_TARGET = (0, 0, 1.35)
STORAGE_TARGET = (0, 0, 0.62)
CITADEL_CANVAS = 768
CITADEL_ORTHO = CITADEL_CANVAS / 164.56 * math.sqrt(2.0)
CITADEL_TARGET = (0, 0, 1.50)
ANGLES = [i * 22.5 for i in range(16)]
FORMS = ["single",
         "end_px", "end_nx", "end_py", "end_ny",
         "straight_x", "straight_y",
         "corner_pp", "corner_pn", "corner_np", "corner_nn",
         "tee_xpy", "tee_xny", "tee_ypx", "tee_ynx",
         "cross"]


def meta_path(job, key):
    d = os.path.join(RAW, job)
    os.makedirs(d, exist_ok=True)
    return os.path.join(d, "meta_%s.json" % key)


def save_meta(job, key, data):
    with open(meta_path(job, key), "w") as f:
        json.dump(data, f, indent=1)


def clean_scene():
    """Only used by throw-away headless processes."""
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)


def fmt_angle(a):
    return "ang%03d" % int(round(a)) if a % 1 == 0 else "ang%05.1f" % a


def job_cannon(levels, angles=None):
    angles = angles or ANGLES
    for level in levels:
        t0 = time.time()
        coll = T.new_collection("SkyNew_Cannon")
        info = C.build(level, coll)
        cam = T.setup_rig(coll, ortho_scale=ORTHO, target=CANNON_TARGET,
                          resolution=CANVAS, samples=24)
        T.hide_all_except("SkyNew_Cannon")
        px_tile = round(CANVAS / ORTHO * math.sqrt(2.0), 2)
        anchor = T.anchor_px(cam, (0, 0, 0))
        entry = {
            "kind": "cannon", "level": level, "cell": CANVAS,
            "px_per_tile": px_tile, "anchor": list(anchor),
            "footprint": [3, 3], "frames": {},
        }
        outdir = os.path.join(RAW, "cannon", "lvl%02d" % level)
        os.makedirs(outdir, exist_ok=True)
        for a in angles:
            C.set_angle(info["rig"], a)
            name = fmt_angle(a)
            path = os.path.join(outdir, name + ".png")
            T.render_still(path)
            muzzle = T.anchor_px(cam, C.muzzle_world(info["rig"], info["muzzle_local"]))
            entry["frames"][name] = {
                "file": os.path.relpath(path, ROOT).replace("\\", "/"),
                "angle": a, "muzzle": list(muzzle),
            }
        save_meta("cannon", "l%02d" % level, entry)
        print("CANNON lvl%02d %d frames in %.1fs" % (level, len(angles), time.time() - t0))


def job_wall(levels, forms=None):
    forms = forms or FORMS
    for level in levels:
        t0 = time.time()
        coll = T.new_collection("SkyNew_Wall")
        cam = None
        entry = {
            "kind": "wall", "level": level, "cell": WALL_CANVAS,
            "px_per_tile": round(WALL_CANVAS / WALL_ORTHO * math.sqrt(2.0), 2),
            "footprint": [1, 1], "frames": {},
        }
        outdir = os.path.join(RAW, "wall", "lvl%02d" % level)
        os.makedirs(outdir, exist_ok=True)
        for form in forms:
            objs = [o for o in coll.objects]
            for o in objs:
                if o.type == "MESH":
                    bpy.data.objects.remove(o, do_unlink=True)
            info = W.build(level, form, coll)
            if cam is None:
                cam = T.setup_rig(coll, ortho_scale=WALL_ORTHO, target=WALL_TARGET,
                                  resolution=WALL_CANVAS, samples=24)
                entry["anchor"] = list(T.anchor_px(cam, (0, 0, 0)))
            T.hide_all_except("SkyNew_Wall")
            path = os.path.join(outdir, form + ".png")
            T.render_still(path)
            entry["frames"][form] = {
                "file": os.path.relpath(path, ROOT).replace("\\", "/"),
                "joins": W.FORM_DIRS[form],
                "height_px": info["height_px"],
            }
        save_meta("wall", "l%02d" % level, entry)
        print("WALL lvl%02d %d forms in %.1fs" % (level, len(forms), time.time() - t0))


def job_fire(levels=(1,)):
    """3-frame flash overlay, 16 angles, camera centred on the muzzle."""
    level = levels[0]
    t0 = time.time()
    coll = T.new_collection("SkyNew_Cannon")
    info = C.build(level, coll)
    cam = T.setup_rig(coll, ortho_scale=FIRE_ORTHO, target=CANNON_TARGET,
                      resolution=FIRE_CANVAS, samples=16)
    flash = F.build(coll, bpy.data.objects["SNC_barrel"], info["muzzle_local"],
                    C.BARREL_TILT)
    cannon_meshes = [o for o in coll.objects if o.type == "MESH" and not o.name.startswith("SNF_")]
    entry = {
        "kind": "fire", "level": level, "cell": FIRE_CANVAS,
        "px_per_tile": round(FIRE_CANVAS / FIRE_ORTHO * math.sqrt(2.0), 2),
        "anchor": [FIRE_CANVAS / 2, FIRE_CANVAS / 2], "frames": {},
    }
    outdir = os.path.join(RAW, "fire", "lvl%02d" % level)
    os.makedirs(outdir, exist_ok=True)
    entry["frames"] = {}
    for a in ANGLES:
        C.set_angle(info["rig"], a)
        bpy.context.view_layer.update()
        mw = C.muzzle_world(info["rig"], info["muzzle_local"])
        for m in cannon_meshes:
            m.hide_render = True
        for f in flash:
            f.hide_render = True
        T.aim_camera(cam, mw)
        name = fmt_angle(a)
        entry["frames"][name] = {"angle": a, "frames": []}
        for i, f in enumerate(flash):
            f.hide_render = False
            path = os.path.join(outdir, "%s_%d.png" % (name, i))
            T.render_still(path)
            f.hide_render = True
            entry["frames"][name]["frames"].append(
                os.path.relpath(path, ROOT).replace("\\", "/"))
    save_meta("fire", "l%02d" % level, entry)
    print("FIRE lvl%02d 48 frames in %.1fs" % (level, time.time() - t0))


def job_archer(levels, angles=None):
    """Archer tower: 16 ballista angles per level."""
    angles = angles or ANGLES
    for level in levels:
        t0 = time.time()
        coll = T.new_collection("SkyNew_Archer")
        info = A.build(level, coll)
        cam = T.setup_rig(coll, ortho_scale=ARCHER_ORTHO, target=ARCHER_TARGET,
                          resolution=ARCHER_CANVAS, samples=24)
        T.hide_all_except("SkyNew_Archer")
        entry = {
            "kind": "archer_tower", "level": level, "cell": ARCHER_CANVAS,
            "px_per_tile": round(ARCHER_CANVAS / ARCHER_ORTHO * math.sqrt(2.0), 2),
            "anchor": list(T.anchor_px(cam, (0, 0, 0))),
            "footprint": [3, 3], "frames": {},
        }
        outdir = os.path.join(RAW, "archer", "lvl%02d" % level)
        os.makedirs(outdir, exist_ok=True)
        for a in angles:
            A.set_angle(info["rig"], a)
            name = fmt_angle(a)
            path = os.path.join(outdir, name + ".png")
            T.render_still(path)
            muzzle = T.anchor_px(cam, A.muzzle_world(info["rig"], info["muzzle_local"]))
            entry["frames"][name] = {
                "file": os.path.relpath(path, ROOT).replace("\\", "/"),
                "angle": a, "muzzle": list(muzzle),
            }
        save_meta("archer", "l%02d" % level, entry)
        print("ARCHER lvl%02d %d frames in %.1fs" % (level, len(angles), time.time() - t0))


def job_storage(levels):
    """Gold storage: 5 fill states per level."""
    fills = [0.0, 0.25, 0.5, 0.75, 1.0]
    for level in levels:
        t0 = time.time()
        entry = {
            "kind": "gold_storage", "level": level, "cell": CANVAS,
            "px_per_tile": round(CANVAS / ORTHO * math.sqrt(2.0), 2),
            "footprint": [3, 3], "frames": {},
        }
        outdir = os.path.join(RAW, "storage", "lvl%02d" % level)
        os.makedirs(outdir, exist_ok=True)
        for fill in fills:
            coll = T.new_collection("SkyNew_Storage")
            S.build(level, fill, coll)
            cam = T.setup_rig(coll, ortho_scale=ORTHO, target=STORAGE_TARGET,
                              resolution=CANVAS, samples=24)
            if "anchor" not in entry:
                entry["anchor"] = list(T.anchor_px(cam, (0, 0, 0)))
            T.hide_all_except("SkyNew_Storage")
            key = "fill%03d" % int(round(fill * 100))
            path = os.path.join(outdir, key + ".png")
            T.render_still(path)
            entry["frames"][key] = {
                "file": os.path.relpath(path, ROOT).replace("\\", "/"),
                "fill": fill,
            }
        save_meta("storage", "l%02d" % level, entry)
        print("STORAGE lvl%02d %d fills in %.1fs" % (level, len(fills), time.time() - t0))


def job_fillable(kind, module, levels, coll_name, target=None, spins=None):
    """5 fill states per level; `spins` adds rotor frames (degrees)."""
    fills = [0.0, 0.25, 0.5, 0.75, 1.0]
    for level in levels:
        t0 = time.time()
        entry = {
            "kind": kind, "level": level, "cell": CANVAS,
            "px_per_tile": round(CANVAS / ORTHO * math.sqrt(2.0), 2),
            "footprint": [3, 3], "frames": {},
        }
        outdir = os.path.join(RAW, kind, "lvl%02d" % level)
        os.makedirs(outdir, exist_ok=True)
        for fill in fills:
            spin_list = spins or [None]
            key = "fill%03d" % int(round(fill * 100))
            frame_entry = {"fill": fill, "files": []}
            for si, spin in enumerate(spin_list):
                coll = T.new_collection(coll_name)
                if spin is None:
                    module.build(level, fill, coll)
                else:
                    module.build(level, fill, coll, spin_deg=spin)
                cam = T.setup_rig(coll, ortho_scale=ORTHO,
                                  target=target or CANNON_TARGET,
                                  resolution=CANVAS, samples=24)
                if "anchor" not in entry:
                    entry["anchor"] = list(T.anchor_px(cam, (0, 0, 0)))
                T.hide_all_except(coll_name)
                suffix = "" if spin is None else "_s%d" % si
                path = os.path.join(outdir, key + suffix + ".png")
                T.render_still(path)
                frame_entry["files"].append(
                    os.path.relpath(path, ROOT).replace("\\", "/"))
            frame_entry["file"] = frame_entry["files"][0]
            entry["frames"][key] = frame_entry
        save_meta(kind, "l%02d" % level, entry)
        print("%s lvl%02d %d fills in %.1fs" % (kind.upper(), level, len(fills), time.time() - t0))


FACILITY_TARGETS = {
    "elixir_storage": (0, 0, 1.02),
    "dark_storage": (0, 0, 0.86),
    "dark_drill": (0, 0, 0.95),
    "laboratory": (0, 0, 0.66),
    "spell_factory": (0, 0, 0.88),
    "dark_spell_factory": (0, 0, 0.88),
    "dark_barracks": (0, 0, 0.66),
    "hero_altar": (0, 0, 0.96),
}
FACILITY_FILL = [0.0, 0.25, 0.5, 0.75, 1.0]


def job_facility(kind, levels):
    """The eight support buildings: 5 fills (storages/drill) or one view."""
    fill_mode = kind in FM.FILL_KINDS
    target = FACILITY_TARGETS[kind]
    for level in levels:
        t0 = time.time()
        entry = {
            "kind": kind, "level": level, "cell": CANVAS,
            "px_per_tile": round(CANVAS / ORTHO * math.sqrt(2.0), 2),
            "footprint": [3, 3], "frames": {},
        }
        outdir = os.path.join(RAW, kind, "lvl%02d" % level)
        os.makedirs(outdir, exist_ok=True)
        keys = FACILITY_FILL if fill_mode else [None]
        for fill in keys:
            coll = T.new_collection("SkyNew_Facility")
            info = FM.build(kind, level, coll, fill=fill or 0.0)
            cam = T.setup_rig(coll, ortho_scale=ORTHO, target=target,
                              resolution=CANVAS, samples=24)
            if "anchor" not in entry:
                entry["anchor"] = list(T.anchor_px(cam, (0, 0, 0)))
            T.hide_all_except("SkyNew_Facility")
            if fill_mode:
                key = "fill%03d" % int(round(fill * 100))
                path = os.path.join(outdir, key + ".png")
                T.render_still(path)
                entry["frames"][key] = {
                    "file": os.path.relpath(path, ROOT).replace("\\", "/"),
                    "fill": fill,
                }
            else:
                path = os.path.join(outdir, "main.png")
                T.render_still(path)
                frame = {
                    "file": os.path.relpath(path, ROOT).replace("\\", "/"),
                    "angle": 0,
                }
                if info.get("smoke_local"):
                    smoke = info["root"].matrix_world @ Vector(info["smoke_local"])
                    frame["smoke"] = list(T.anchor_px(cam, smoke))
                entry["frames"]["main"] = frame
        save_meta(kind, "l%02d" % level, entry)
        print("%s lvl%02d %d frames in %.1fs" % (
            kind.upper(), level, len(keys), time.time() - t0))


def job_citadel(levels):
    """Town hall: one view per level, 768px canvas, smoke/flag anchors."""
    for level in levels:
        t0 = time.time()
        coll = T.new_collection("SkyNew_Citadel")
        info = CT.build(level, coll)
        cam = T.setup_rig(coll, ortho_scale=CITADEL_ORTHO, target=CITADEL_TARGET,
                          resolution=CITADEL_CANVAS, samples=24)
        T.hide_all_except("SkyNew_Citadel")
        outdir = os.path.join(RAW, "citadel", "lvl%02d" % level)
        os.makedirs(outdir, exist_ok=True)
        path = os.path.join(outdir, "main.png")
        T.render_still(path)
        entry = {
            "kind": "townhall", "level": level, "cell": CITADEL_CANVAS,
            "px_per_tile": round(CITADEL_CANVAS / CITADEL_ORTHO * math.sqrt(2.0), 2),
            "anchor": list(T.anchor_px(cam, (0, 0, 0))),
            "footprint": [4, 4], "frames": {},
        }
        smoke = T.anchor_px(cam, info["root"].matrix_world @ info["smoke_local"])
        flag = T.anchor_px(cam, info["root"].matrix_world @ info["flag_local"])
        entry["frames"]["main"] = {
            "file": os.path.relpath(path, ROOT).replace("\\", "/"),
            "angle": 0, "smoke": list(smoke), "flag": list(flag),
        }
        save_meta("citadel", "l%02d" % level, entry)
        print("CITADEL lvl%02d in %.1fs" % (level, time.time() - t0))


def job_xbow(levels):
    """Ballista: 16 turret angles per level, muzzle per frame."""
    for level in levels:
        t0 = time.time()
        coll = T.new_collection("SkyNew_Xbow")
        info = XB.build(level, coll)
        cam = T.setup_rig(coll, ortho_scale=ORTHO, target=CANNON_TARGET,
                          resolution=CANVAS, samples=24)
        T.hide_all_except("SkyNew_Xbow")
        entry = {
            "kind": "xbow", "level": level, "cell": CANVAS,
            "px_per_tile": round(CANVAS / ORTHO * math.sqrt(2.0), 2),
            "anchor": list(T.anchor_px(cam, (0, 0, 0))),
            "footprint": [3, 3], "frames": {},
        }
        outdir = os.path.join(RAW, "xbow", "lvl%02d" % level)
        os.makedirs(outdir, exist_ok=True)
        for a in ANGLES:
            XB.set_angle(info["rig"], a)
            name = fmt_angle(a)
            path = os.path.join(outdir, name + ".png")
            T.render_still(path)
            muzzle = T.anchor_px(cam, XB.muzzle_world(info["rig"], info["muzzle_local"]))
            entry["frames"][name] = {
                "file": os.path.relpath(path, ROOT).replace("\\", "/"),
                "angle": a, "muzzle": list(muzzle),
            }
        save_meta("xbow", "l%02d" % level, entry)
        print("XBOW lvl%02d 16 frames in %.1fs" % (level, time.time() - t0))


def job_inferno(levels):
    """Inferno tower: 8 lens angles per level, beam point, 640 canvas."""
    for level in levels:
        t0 = time.time()
        coll = T.new_collection("SkyNew_Inferno")
        info = IF.build(level, coll)
        cam = T.setup_rig(coll, ortho_scale=CITADEL_ORTHO, target=(0, 0, 1.55),
                          resolution=CITADEL_CANVAS, samples=24)
        T.hide_all_except("SkyNew_Inferno")
        entry = {
            "kind": "inferno_tower", "level": level, "cell": CITADEL_CANVAS,
            "px_per_tile": round(CITADEL_CANVAS / CITADEL_ORTHO * math.sqrt(2.0), 2),
            "anchor": list(T.anchor_px(cam, (0, 0, 0))),
            "footprint": [2, 2], "frames": {},
        }
        outdir = os.path.join(RAW, "inferno_tower", "lvl%02d" % level)
        os.makedirs(outdir, exist_ok=True)
        for a in [i * 45.0 for i in range(8)]:
            IF.set_angle(info["rig"], a)
            name = fmt_angle(a)
            path = os.path.join(outdir, name + ".png")
            T.render_still(path)
            beam = T.anchor_px(cam, IF.beam_world(info["rig"], info["beam_local"]))
            entry["frames"][name] = {
                "file": os.path.relpath(path, ROOT).replace("\\", "/"),
                "angle": a, "beam": list(beam),
            }
        save_meta("inferno_tower", "l%02d" % level, entry)
        print("INFERNO lvl%02d 8 frames in %.1fs" % (level, time.time() - t0))


def job_tesla(levels):
    """Hidden tesla: deployed + hidden frame per level (2x2)."""
    for level in levels:
        t0 = time.time()
        entry = {
            "kind": "hidden_tesla", "level": level, "cell": CANVAS,
            "px_per_tile": round(CANVAS / ORTHO * math.sqrt(2.0), 2),
            "footprint": [2, 2], "frames": {},
        }
        outdir = os.path.join(RAW, "hidden_tesla", "lvl%02d" % level)
        os.makedirs(outdir, exist_ok=True)
        for name, hidden in (("main", False), ("hidden", True)):
            coll = T.new_collection("SkyNew_Tesla")
            TS.build(level, coll, hidden=hidden)
            cam = T.setup_rig(coll, ortho_scale=ORTHO, target=(0, 0, 0.95),
                              resolution=CANVAS, samples=24)
            if "anchor" not in entry:
                entry["anchor"] = list(T.anchor_px(cam, (0, 0, 0)))
            T.hide_all_except("SkyNew_Tesla")
            path = os.path.join(outdir, name + ".png")
            T.render_still(path)
            entry["frames"][name] = {
                "file": os.path.relpath(path, ROOT).replace("\\", "/"), "angle": 0}
        save_meta("hidden_tesla", "l%02d" % level, entry)
        print("TESLA lvl%02d 2 frames in %.1fs" % (level, time.time() - t0))


def job_bombtower(levels):
    """Bomb tower: one view per level."""
    for level in levels:
        t0 = time.time()
        coll = T.new_collection("SkyNew_BombTower")
        BT.build(level, coll)
        cam = T.setup_rig(coll, ortho_scale=ORTHO, target=CANNON_TARGET,
                          resolution=CANVAS, samples=24)
        T.hide_all_except("SkyNew_BombTower")
        outdir = os.path.join(RAW, "bomb_tower", "lvl%02d" % level)
        os.makedirs(outdir, exist_ok=True)
        path = os.path.join(outdir, "main.png")
        T.render_still(path)
        entry = {
            "kind": "bomb_tower", "level": level, "cell": CANVAS,
            "px_per_tile": round(CANVAS / ORTHO * math.sqrt(2.0), 2),
            "anchor": list(T.anchor_px(cam, (0, 0, 0))),
            "footprint": [3, 3], "frames": {},
        }
        entry["frames"]["main"] = {
            "file": os.path.relpath(path, ROOT).replace("\\", "/"), "angle": 0}
        save_meta("bomb_tower", "l%02d" % level, entry)
        print("BOMB_TOWER lvl%02d in %.1fs" % (level, time.time() - t0))


def job_airdef(levels):
    """Air defense: 8 crystal angles per level, beam point."""
    for level in levels:
        t0 = time.time()
        coll = T.new_collection("SkyNew_AirDef")
        info = AD.build(level, coll)
        cam = T.setup_rig(coll, ortho_scale=ORTHO, target=(0, 0, 0.95),
                          resolution=CANVAS, samples=24)
        T.hide_all_except("SkyNew_AirDef")
        entry = {
            "kind": "air_defense", "level": level, "cell": CANVAS,
            "px_per_tile": round(CANVAS / ORTHO * math.sqrt(2.0), 2),
            "anchor": list(T.anchor_px(cam, (0, 0, 0))),
            "footprint": [3, 3], "frames": {},
        }
        outdir = os.path.join(RAW, "air_defense", "lvl%02d" % level)
        os.makedirs(outdir, exist_ok=True)
        for a in [i * 45.0 for i in range(8)]:
            AD.set_angle(info["rig"], a)
            name = fmt_angle(a)
            path = os.path.join(outdir, name + ".png")
            T.render_still(path)
            beam = T.anchor_px(cam, AD.beam_world(info["rig"], info["beam_local"]))
            entry["frames"][name] = {
                "file": os.path.relpath(path, ROOT).replace("\\", "/"),
                "angle": a, "beam": list(beam),
            }
        save_meta("air_defense", "l%02d" % level, entry)
        print("AIRDEF lvl%02d 8 angles in %.1fs" % (level, time.time() - t0))


def job_sweeper(levels, spins=(0.0, 22.5, 45.0, 67.5)):
    """Air sweeper: 4 propeller frames per level, 768 canvas."""
    for level in levels:
        t0 = time.time()
        entry = {
            "kind": "air_sweeper", "level": level, "cell": CITADEL_CANVAS,
            "px_per_tile": round(CITADEL_CANVAS / CITADEL_ORTHO * math.sqrt(2.0), 2),
            "footprint": [3, 3], "frames": {},
        }
        outdir = os.path.join(RAW, "air_sweeper", "lvl%02d" % level)
        os.makedirs(outdir, exist_ok=True)
        paths = []
        for i, spin in enumerate(spins):
            coll = T.new_collection("SkyNew_Sweeper")
            SW.build(level, coll, spin_deg=spin)
            cam = T.setup_rig(coll, ortho_scale=CITADEL_ORTHO, target=(0, 0, 1.9),
                              resolution=CITADEL_CANVAS, samples=24)
            if "anchor" not in entry:
                entry["anchor"] = list(T.anchor_px(cam, (0, 0, 0)))
            T.hide_all_except("SkyNew_Sweeper")
            path = os.path.join(outdir, "main_s%d.png" % i)
            T.render_still(path)
            paths.append(os.path.relpath(path, ROOT).replace("\\", "/"))
        entry["frames"]["main"] = {
            "file": paths[0], "files": paths, "angle": 0, "spin_step_deg": 22.5}
        save_meta("air_sweeper", "l%02d" % level, entry)
        print("SWEEPER lvl%02d %d spins in %.1fs" % (level, len(spins), time.time() - t0))


def job_castle(levels):
    """Clan castle: 4x4, one view per level, 768 canvas."""
    for level in levels:
        t0 = time.time()
        coll = T.new_collection("SkyNew_Castle")
        CA.build(level, coll)
        cam = T.setup_rig(coll, ortho_scale=CITADEL_ORTHO, target=(0, 0, 1.10),
                          resolution=CITADEL_CANVAS, samples=24)
        T.hide_all_except("SkyNew_Castle")
        outdir = os.path.join(RAW, "clan_castle", "lvl%02d" % level)
        os.makedirs(outdir, exist_ok=True)
        path = os.path.join(outdir, "main.png")
        T.render_still(path)
        entry = {
            "kind": "clan_castle", "level": level, "cell": CITADEL_CANVAS,
            "px_per_tile": round(CITADEL_CANVAS / CITADEL_ORTHO * math.sqrt(2.0), 2),
            "anchor": list(T.anchor_px(cam, (0, 0, 0))),
            "footprint": [4, 4], "frames": {},
        }
        entry["frames"]["main"] = {
            "file": os.path.relpath(path, ROOT).replace("\\", "/"), "angle": 0}
        save_meta("clan_castle", "l%02d" % level, entry)
        print("CLAN_CASTLE lvl%02d in %.1fs" % (level, time.time() - t0))


def job_wizard(levels):
    """Wizard tower: 3x3, one view per level, 640 canvas (tall)."""
    for level in levels:
        t0 = time.time()
        coll = T.new_collection("SkyNew_Wizard")
        WZ.build(level, coll)
        cam = T.setup_rig(coll, ortho_scale=ARCHER_ORTHO, target=(0, 0, 1.95),
                          resolution=ARCHER_CANVAS, samples=24)
        T.hide_all_except("SkyNew_Wizard")
        outdir = os.path.join(RAW, "wizard_tower", "lvl%02d" % level)
        os.makedirs(outdir, exist_ok=True)
        path = os.path.join(outdir, "main.png")
        T.render_still(path)
        entry = {
            "kind": "wizard_tower", "level": level, "cell": ARCHER_CANVAS,
            "px_per_tile": round(ARCHER_CANVAS / ARCHER_ORTHO * math.sqrt(2.0), 2),
            "anchor": list(T.anchor_px(cam, (0, 0, 0))),
            "footprint": [3, 3], "frames": {},
        }
        entry["frames"]["main"] = {
            "file": os.path.relpath(path, ROOT).replace("\\", "/"), "angle": 0}
        save_meta("wizard_tower", "l%02d" % level, entry)
        print("WIZARD lvl%02d in %.1fs" % (level, time.time() - t0))


def job_barracks(levels):
    """Barracks: one view per level."""
    for level in levels:
        t0 = time.time()
        coll = T.new_collection("SkyNew_Barracks")
        BK.build(level, coll)
        cam = T.setup_rig(coll, ortho_scale=ORTHO, target=CANNON_TARGET,
                          resolution=CANVAS, samples=24)
        T.hide_all_except("SkyNew_Barracks")
        outdir = os.path.join(RAW, "barracks", "lvl%02d" % level)
        os.makedirs(outdir, exist_ok=True)
        path = os.path.join(outdir, "main.png")
        T.render_still(path)
        entry = {
            "kind": "barracks", "level": level, "cell": CANVAS,
            "px_per_tile": round(CANVAS / ORTHO * math.sqrt(2.0), 2),
            "anchor": list(T.anchor_px(cam, (0, 0, 0))),
            "footprint": [3, 3], "frames": {},
        }
        entry["frames"]["main"] = {
            "file": os.path.relpath(path, ROOT).replace("\\", "/"), "angle": 0}
        save_meta("barracks", "l%02d" % level, entry)
        print("BARRACKS lvl%02d in %.1fs" % (level, time.time() - t0))


def job_armycamp(levels, spins=(0.0, 22.5, 45.0, 67.5)):
    """Airship: 4 propeller frames per level, 768 canvas (4x4)."""
    for level in levels:
        t0 = time.time()
        entry = {
            "kind": "army_camp", "level": level, "cell": CITADEL_CANVAS,
            "px_per_tile": round(CITADEL_CANVAS / CITADEL_ORTHO * math.sqrt(2.0), 2),
            "footprint": [4, 4], "frames": {},
        }
        outdir = os.path.join(RAW, "army_camp", "lvl%02d" % level)
        os.makedirs(outdir, exist_ok=True)
        paths = []
        for i, spin in enumerate(spins):
            coll = T.new_collection("SkyNew_Airship")
            AC.build(level, coll, spin_deg=spin)
            cam = T.setup_rig(coll, ortho_scale=CITADEL_ORTHO, target=(0, 0, 1.75),
                              resolution=CITADEL_CANVAS, samples=24)
            if "anchor" not in entry:
                entry["anchor"] = list(T.anchor_px(cam, (0, 0, 0)))
            T.hide_all_except("SkyNew_Airship")
            path = os.path.join(outdir, "main_s%d.png" % i)
            T.render_still(path)
            paths.append(os.path.relpath(path, ROOT).replace("\\", "/"))
        entry["frames"]["main"] = {
            "file": paths[0], "files": paths, "angle": 0,
            "spin_step_deg": 22.5,
        }
        save_meta("army_camp", "l%02d" % level, entry)
        print("ARMY_CAMP lvl%02d %d spins in %.1fs" % (level, len(spins), time.time() - t0))


def job_hut():
    """Builder hut: single level, single frame."""
    t0 = time.time()
    coll = T.new_collection("SkyNew_Hut")
    H.build(coll)
    cam = T.setup_rig(coll, ortho_scale=ORTHO, target=CANNON_TARGET,
                      resolution=CANVAS, samples=24)
    T.hide_all_except("SkyNew_Hut")
    outdir = os.path.join(RAW, "builder_hut", "lvl01")
    os.makedirs(outdir, exist_ok=True)
    path = os.path.join(outdir, "main.png")
    T.render_still(path)
    entry = {
        "kind": "builder_hut", "level": 1, "cell": CANVAS,
        "px_per_tile": round(CANVAS / ORTHO * math.sqrt(2.0), 2),
        "anchor": list(T.anchor_px(cam, (0, 0, 0))),
        "footprint": [2, 2], "frames": {},
    }
    entry["frames"]["main"] = {
        "file": os.path.relpath(path, ROOT).replace("\\", "/"),
        "angle": 0,
    }
    save_meta("builder_hut", "l01", entry)
    print("BUILDER_HUT 1 frame in %.1fs" % (time.time() - t0))


def job_mortar(levels):
    """Mortar: 16 turret angles per level, muzzle per frame."""
    for level in levels:
        t0 = time.time()
        coll = T.new_collection("SkyNew_Mortar")
        info = MO.build(level, coll)
        cam = T.setup_rig(coll, ortho_scale=ORTHO, target=CANNON_TARGET,
                          resolution=CANVAS, samples=24)
        T.hide_all_except("SkyNew_Mortar")
        entry = {
            "kind": "mortar", "level": level, "cell": CANVAS,
            "px_per_tile": round(CANVAS / ORTHO * math.sqrt(2.0), 2),
            "anchor": list(T.anchor_px(cam, (0, 0, 0))),
            "footprint": [3, 3], "frames": {},
        }
        outdir = os.path.join(RAW, "mortar", "lvl%02d" % level)
        os.makedirs(outdir, exist_ok=True)
        for a in ANGLES:
            MO.set_angle(info["rig"], a)
            name = fmt_angle(a)
            path = os.path.join(outdir, name + ".png")
            T.render_still(path)
            muzzle = T.anchor_px(cam, MO.muzzle_world(info["rig"], info["muzzle_local"]))
            entry["frames"][name] = {
                "file": os.path.relpath(path, ROOT).replace("\\", "/"),
                "angle": a, "muzzle": list(muzzle),
            }
        save_meta("mortar", "l%02d" % level, entry)
        print("MORTAR lvl%02d %d frames in %.1fs" % (level, len(ANGLES), time.time() - t0))


def job_units(unit="knight", tiers=(1, 2, 3, 4, 5), dirs=None, anims=None):
    """Chibi troops: 5 visual tiers x 8 directions x 4 animations.

    Tiers are 1..5 (level ranges 1-2, 3-4, ... 9-10); geometry/material changes
    only, the rig and the height stay identical.
    """
    import unit_model as U
    import unit_extra  # noqa: F401  (registers the other 21 units)
    dirs = U.DIRS if dirs is None else dirs
    counts = U.anims_for(unit)
    anims = list(counts.keys()) if anims is None else anims
    coll_name = "SkyNew_Units"
    UNIT_CANVAS = 160
    ortho = U.ORTHO.get(unit, 1.95)
    UNIT_TARGET = (0, 0, U.TARGET_Z.get(unit, 0.44 * ortho))
    t_all = time.time()
    for tier in tiers:
        t0 = time.time()
        coll = T.new_collection(coll_name)
        rig = U.build(unit, tier - 1, coll)
        cam = T.setup_rig(coll, ortho_scale=ortho, target=UNIT_TARGET,
                          resolution=UNIT_CANVAS, samples=16)
        T.hide_all_except(coll_name)
        png_dir = os.path.join(RAW, "units", unit, "t%02d" % tier)
        os.makedirs(png_dir, exist_ok=True)
        entry = {
            "kind": "unit", "unit": unit, "tier": 2 * tier - 1, "tier_index": tier,
            "level_min": 2 * tier - 1, "levels": [2 * tier - 1, 2 * tier],
            "cell": UNIT_CANVAS,
            "px_per_tile": round(UNIT_CANVAS / ortho * math.sqrt(2.0), 2),
            "anchor": list(T.anchor_px(cam, (0, 0, 0))),
            "dirs": list(dirs), "anims": {},
        }
        n_frames = 0
        for anim in anims:
            count = counts[anim]
            files = {}
            for d in dirs:
                key = fmt_angle(d)
                files[key] = []
                for i in range(count):
                    U.apply_pose(rig, anim, i, d)
                    path = os.path.join(png_dir, "%s_%s_%d.png" % (anim, key, i))
                    T.render_still(path)
                    files[key].append(os.path.relpath(path, ROOT).replace("\\", "/"))
                    n_frames += 1
            entry["anims"][anim] = {
                "count": count,
                "fps": {"idle": 5, "walk": 10, "attack": 12, "death": 9}[anim],
                "loop": anim in ("idle", "walk"),
                "files": files,
            }
        with open(os.path.join(png_dir, "meta.json"), "w") as f:
            json.dump(entry, f, indent=1)
        print("UNIT %s tier %d: %d frames in %.1fs" % (unit, tier, n_frames, time.time() - t0))
    print("UNITS total %.1fs" % (time.time() - t_all))


def run(job, levels, forms=None, opts=None):
    opts = opts or {}
    print("JOB", job, levels, forms)
    if job == "cannon":
        job_cannon(levels)
    elif job == "wall":
        job_wall(levels, forms)
    elif job == "fire":
        job_fire(levels)
    elif job == "archer":
        job_archer(levels)
    elif job == "storage":
        job_storage(levels)
    elif job == "citadel":
        job_citadel(levels)
    elif job == "mine":
        job_fillable("gold_mine", M, levels, "SkyNew_Mine")
    elif job == "collector":
        job_fillable("elixir_collector", CL, levels, "SkyNew_Collector",
                  (0, 0, 1.585), spins=[0.0, 22.5, 45.0, 67.5])
    elif job == "xbow":
        job_xbow(levels)
    elif job == "inferno":
        job_inferno(levels)
    elif job == "tesla":
        job_tesla(levels)
    elif job == "bombtower":
        job_bombtower(levels)
    elif job == "airdef":
        job_airdef(levels)
    elif job == "sweeper":
        job_sweeper(levels)
    elif job == "castle":
        job_castle(levels)
    elif job == "wizard":
        job_wizard(levels)
    elif job == "barracks":
        job_barracks(levels)
    elif job == "armycamp":
        job_armycamp(levels)
    elif job == "hut":
        job_hut()
    elif job == "mortar":
        job_mortar(levels)
    elif job == "facility":
        for kind in FM.BUILDERS:
            job_facility(kind, levels)
    elif job in FM.BUILDERS:
        job_facility(job, levels)
    elif job == "units":
        unit = opts.get("unit", "knight")
        tiers = parse_levels(opts.get("tiers", "1-5"))
        dirs = [float(x) for x in opts["dirs"].split(",")] if opts.get("dirs") else None
        anims = opts["anims"].split(",") if opts.get("anims") else None
        if unit == "all":
            import unit_model as U2
            import unit_extra  # noqa: F401
            for u in list(U2.BUILDERS.keys()):
                if u == "knight":
                    continue
                job_units(u, tiers, dirs, anims)
        else:
            job_units(unit, tiers, dirs, anims)
    elif job == "all":
        job_cannon(levels)
        job_wall(levels)
        job_fire([1])
        job_archer(levels)
        job_storage(levels)
        job_citadel(levels)
        job_fillable("gold_mine", M, levels, "SkyNew_Mine")
        job_fillable("elixir_collector", CL, levels, "SkyNew_Collector",
                  (0, 0, 1.585), spins=[0.0, 22.5, 45.0, 67.5])
        job_barracks(levels)
        job_armycamp(levels)
    print("DONE", job)


def parse_levels(txt):
    out = []
    for part in str(txt).split(","):
        if not part.strip():
            continue
        if "-" in part:
            a, b = part.split("-")
            out.extend(range(int(a), int(b) + 1))
        else:
            out.append(int(part))
    return out


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    opts = {}
    i = 0
    while i < len(args):
        if args[i].startswith("--"):
            key = args[i][2:]
            val = args[i + 1] if i + 1 < len(args) and not args[i + 1].startswith("--") else "1"
            opts[key] = val
            i += 2
        else:
            i += 1
    job = opts.get("job", "all")
    levels = parse_levels(opts.get("levels", "1-10"))
    forms = opts.get("forms").split(",") if opts.get("forms") else None
    if bpy.app.background:
        clean_scene()
    run(job, levels, forms, opts)


if __name__ == "__main__":
    main()
