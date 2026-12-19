"""SkyNew — render 3D battle sprites for the 5 new heroes (Blender headless).

    blender -b --factory-startup --python assets3d/build_hero_units.py -- --heroes all
    blender -b --factory-startup --python assets3d/build_hero_units.py -- --heroes strazh

Writes raw 160x160 RGBA PNGs + meta.json to
    assets3d/_raw/units/<hero>/t01/meta.json
which assets3d/tools/encode_hero_units.py encodes into mirrored WebP sprites.

Quick single-frame checks (no meta, output in assets3d/_raw/hero_unit_shots/):
    ... -- --heroes all --shot idle:0:0
    ... -- --heroes strazh --shot attack:0:2
"""

import json
import os
import sys
import time

import bpy

ROOT = os.environ.get("SKYNEW_ROOT", r"C:\Users\pasha\Desktop\SkyNew")
ASSETS = os.path.join(ROOT, "assets3d")
sys.path.insert(0, os.path.join(ASSETS, "_template"))
sys.path.insert(0, ASSETS)

import template_scene as T  # noqa: E402
import unit_model as U  # noqa: E402
import hero_unit_model as H  # noqa: E402

RAW = os.path.join(ASSETS, "_raw")
UNIT_CANVAS = 160
FPS = {"idle": 5, "walk": 10, "attack": 12, "death": 9}


def clean_scene():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)


def fmt_angle(a):
    return "ang%03d" % int(round(a))


def render_hero(uid):
    t0 = time.time()
    counts = U.anims_for(uid)
    dirs = list(U.DIRS)
    ortho = U.ORTHO.get(uid, 1.95)
    target = (0, 0, U.TARGET_Z.get(uid, 0.44 * ortho))
    coll_name = "SkyNew_HeroUnit_" + uid
    coll = T.new_collection(coll_name)
    rig = U.build(uid, 0, coll)
    cam = T.setup_rig(coll, ortho_scale=ortho, target=target,
                      resolution=UNIT_CANVAS, samples=16)
    T.hide_all_except(coll_name)
    png_dir = os.path.join(RAW, "units", uid, "t01")
    os.makedirs(png_dir, exist_ok=True)
    meta = {
        "kind": "unit", "unit": uid, "tier": 1, "tier_index": 1,
        "level_min": 1, "levels": [1, 10], "levelTiers": [[1, 10]],
        "name": H.HERO_TITLES.get(uid, uid),
        "cell": UNIT_CANVAS,
        "px_per_tile": round(UNIT_CANVAS / ortho * (2.0 ** 0.5), 2),
        "anchor": list(T.anchor_px(cam, (0, 0, 0))),
        "dirs": list(dirs), "anims": {},
    }
    n_frames = 0
    for anim, count in counts.items():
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
        meta["anims"][anim] = {
            "count": count, "fps": FPS[anim],
            "loop": anim in ("idle", "walk"), "files": files,
        }
    with open(os.path.join(png_dir, "meta.json"), "w") as f:
        json.dump(meta, f, indent=1)
    print("HERO %s: %d frames in %.1fs (anchor=%s, ppt=%.2f)" % (
        uid, n_frames, time.time() - t0, meta["anchor"], meta["px_per_tile"]))


def render_shot(uid, shots):
    counts = U.anims_for(uid)
    ortho = U.ORTHO.get(uid, 1.95)
    target = (0, 0, U.TARGET_Z.get(uid, 0.44 * ortho))
    coll_name = "SkyNew_HeroUnit_" + uid
    coll = T.new_collection(coll_name)
    rig = U.build(uid, 0, coll)
    cam = T.setup_rig(coll, ortho_scale=ortho, target=target,
                      resolution=UNIT_CANVAS, samples=16)
    T.hide_all_except(coll_name)
    outdir = os.path.join(RAW, "hero_unit_shots")
    os.makedirs(outdir, exist_ok=True)
    for anim, d, fr in shots:
        if anim not in counts:
            raise SystemExit("unknown anim " + anim)
        fr = max(0, min(counts[anim] - 1, fr))
        U.apply_pose(rig, anim, fr, float(d))
        path = os.path.join(outdir, "%s_%s_%03d_%d.png" % (uid, anim, int(d), fr))
        T.render_still(path)
        print("SHOT", os.path.relpath(path, ROOT))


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
    which = opts.get("heroes", "all")
    ids = H.HERO_IDS if which == "all" else [x.strip() for x in which.split(",") if x.strip()]
    if bpy.app.background:
        clean_scene()
    shot = opts.get("shot")
    if shot:
        shots = []
        for item in shot.split(","):
            parts = item.split(":")
            shots.append((parts[0],
                          int(parts[1]) if len(parts) > 1 else 0,
                          int(parts[2]) if len(parts) > 2 else 0))
        for uid in ids:
            render_shot(uid, shots)
    else:
        for uid in ids:
            render_hero(uid)


if __name__ == "__main__":
    main()
