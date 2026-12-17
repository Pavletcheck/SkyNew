"""
Headless render job for SkyNew destroyed states (all 27 building types).

    blender -b --factory-startup --python assets3d/build_destroyed.py -- \
        --types all --levels 1-10

Пишет сырые PNG в assets3d/_destroyed/_raw/<type>/lvlNN/ и meta_lNN.json.
Кодирование — assets3d/tools/encode_destroyed.py.
Работает только в своих коллекциях SkyNew_Destroyed_*, .blend не сохраняет.
"""

import bpy
import os
import sys
import json
import math
import time

ROOT = os.environ.get("SKYNEW_ROOT", r"C:\Users\pasha\Desktop\SkyNew")
ASSETS = os.path.join(ROOT, "assets3d")
sys.path.insert(0, os.path.join(ASSETS, "_template"))
sys.path.insert(0, ASSETS)

import template_scene as T
import destroyed_model as D

RAW = os.path.join(ASSETS, "_destroyed", "_raw")
PIXELS_PER_TILE = 164.56


def fmt_angle(a):
    return "ang%03d" % int(round(a)) if a % 1 == 0 else "ang%05.1f" % a


def rel(path):
    return os.path.relpath(path, ROOT).replace("\\", "/")


def purge_own():
    """Удалить только свои коллекции/объекты (headless-процесс)."""
    for c in list(bpy.data.collections):
        if not c.name.startswith("SkyNew_Destroyed"):
            continue
        for ob in list(c.objects):
            bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.collections.remove(c)


def render_one(kind, level):
    cfg = D.TYPES[kind]
    cell = cfg["cell"]
    ortho = cell / PIXELS_PER_TILE * math.sqrt(2.0)
    angles = [0.0, 90.0] if cfg["frames"] == "angle" else None

    purge_own()
    coll = T.new_collection("SkyNew_Destroyed_%s" % kind)
    info = D.build(kind, level, coll)
    cam = T.setup_rig(coll, ortho_scale=ortho, target=cfg["target"],
                      resolution=cell, samples=24)
    T.hide_all_except(coll.name)

    entry = {
        "kind": kind, "level": level, "cell": cell,
        "px_per_tile": round(cell / ortho * math.sqrt(2.0), 2),
        "anchor": list(T.anchor_px(cam, (0, 0, 0))),
        "footprint": list(cfg["fp"]), "frames": {},
    }
    outdir = os.path.join(RAW, kind, "lvl%02d" % level)
    os.makedirs(outdir, exist_ok=True)

    if angles is None:
        path = os.path.join(outdir, "main.png")
        T.render_still(path)
        entry["frames"]["main"] = {"file": rel(path), "angle": 0}
    else:
        import yadrostrel_model as C
        for a in angles:
            C.set_angle(info["rig"], a)
            bpy.context.view_layer.update()
            name = fmt_angle(a)
            path = os.path.join(outdir, name + ".png")
            T.render_still(path)
            entry["frames"][name] = {"file": rel(path), "angle": a}

    metadir = os.path.join(RAW, kind)
    os.makedirs(metadir, exist_ok=True)
    with open(os.path.join(metadir, "meta_l%02d.json" % level), "w") as f:
        json.dump(entry, f, indent=1)
    return entry


def parse_levels(txt):
    out = []
    for part in str(txt).split(","):
        part = part.strip()
        if not part:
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

    wanted = opts.get("types", "all")
    types = list(D.TYPES.keys()) if wanted == "all" else [x.strip() for x in wanted.split(",")]
    levels = parse_levels(opts.get("levels", "1-10"))
    skip = opts.get("skip-existing", "0") in ("1", "true", "yes")

    if bpy.app.background:
        purge_own()

    t_all = time.time()
    total = 0
    for kind in types:
        if kind not in D.TYPES:
            print("SKIP unknown type", kind)
            continue
        ks = [1] if kind == "masters_house" else levels
        for level in ks:
            outdir = os.path.join(RAW, kind, "lvl%02d" % level)
            meta = os.path.join(RAW, kind, "meta_l%02d.json" % level)
            if skip and os.path.exists(meta):
                with open(meta) as f:
                    ok = all(os.path.exists(os.path.join(ROOT, fr["file"]))
                             for fr in json.load(f).get("frames", {}).values())
                if ok:
                    print("SKIP", kind, level)
                    continue
            t0 = time.time()
            e = render_one(kind, level)
            n = len(e["frames"])
            total += n
            print("DESTROYED %-18s lvl%02d  %d frame(s)  %.1fs" % (
                kind, level, n, time.time() - t0))
    print("DONE destroyed: %d frames in %.1fs" % (total, time.time() - t_all))


if __name__ == "__main__":
    main()
