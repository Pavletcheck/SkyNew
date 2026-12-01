"""
SkyNew unit sprites encoder: raw PNG -> flipped WebP + manifest.units + sheets.

    python assets3d/tools/encode_units.py        # units only, merges manifest.json
    (also called from encode.py so a full re-encode never drops the units)

Reads assets3d/_raw/units/<unit>/t<NN>/meta.json written by build.py --job units,
mirrors the frames horizontally (the game's iso projection is the camera view
mirrored), writes assets3d/units/<unit>/t<NN>/<anim>/angNNN_<frame>.webp and the
`units` section of assets3d/manifest.json.

Frame paths are ordered direction-major: frames[d*count + i] is direction
dirs[d], frame i. `by_dir` gives the same data keyed by "angNNN".
"""

import json
import os
import glob
from PIL import Image

ROOT = r"C:\Users\pasha\Desktop\SkyNew"
ASSETS = os.path.join(ROOT, "assets3d")
RAW = os.path.join(ASSETS, "_raw")
FLIP = Image.Transpose.FLIP_LEFT_RIGHT

TIER_NAMES = {1: "Новобранец", 3: "Кожаный доспех", 5: "Стальные латы",
              7: "Золочёный", 9: "Элита"}
TIER_LEVELS = {1: [1, 2], 3: [3, 4], 5: [5, 6], 7: [7, 8], 9: [9, 10]}


def save_webp(img, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    import time as _t
    for attempt in range(5):
        try:
            img.save(path, "WEBP", lossless=True, quality=100, method=4, exact=True)
            return path
        except OSError:
            if attempt == 4:
                raise
            _t.sleep(0.15)


def rel(path):
    return os.path.relpath(path, ROOT).replace("\\", "/")


def bbox_union(imgs):
    x0 = y0 = 10 ** 6
    x1 = y1 = -1
    for im in imgs:
        b = im.getchannel("A").getbbox()
        if not b:
            continue
        x0, y0 = min(x0, b[0]), min(y0, b[1])
        x1, y1 = max(x1, b[2]), max(y1, b[3])
    if x1 < 0:
        return None
    return [x0, y0, x1, y1]


def contact_sheet(paths, cell, cols, out_path, labels=None):
    rows = (len(paths) + cols - 1) // cols if paths else 0
    sheet = Image.new("RGBA", (max(1, cell * min(cols, len(paths))), max(1, cell * rows)),
                      (26, 30, 43, 255))
    for i, p in enumerate(paths):
        im = Image.open(p).convert("RGBA").resize((cell, cell), Image.LANCZOS)
        sheet.alpha_composite(im, ((i % cols) * cell, (i // cols) * cell))
    save_webp(sheet, out_path)
    return out_path


def encode(manifest=None, only=None):
    """Encode every raw unit tier into WebP and fill manifest['units'].

    Returns the manifest dict (also written to assets3d/manifest.json).
    """
    if manifest is None:
        with open(os.path.join(ASSETS, "manifest.json")) as f:
            manifest = json.load(f)

    units = {}
    clipped = []
    total_bytes = 0
    total_frames = 0
    metas = sorted(glob.glob(os.path.join(RAW, "units", "*", "t*", "meta.json")))
    for mp in metas:
        with open(mp) as f:
            meta = json.load(f)
        unit = meta["unit"]
        if only and unit not in only:
            continue
        tier = meta["tier"]
        tier_index = meta.get("tier_index", tier)
        u = units.setdefault(unit, {
            "id": unit,
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "dirs": meta["dirs"],
            "dir_step_deg": 45,
            "levelTiers": [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10]],
            "tiers": {},
        })
        outdir = os.path.join(ASSETS, "units", unit, "t%02d" % tier_index)
        t_imgs = []
        t_bytes = 0
        anims_out = {}
        idle_box = None
        for anim, spec in meta["anims"].items():
            count = spec["count"]
            flat = []
            dirname_out = None
            for d in meta["dirs"]:
                key = "ang%03d" % int(d)
                raws = spec["files"][key]
                outs = []
                for i, raw in enumerate(raws):
                    src = Image.open(os.path.join(ROOT, raw)).convert("RGBA").transpose(FLIP)
                    b = src.getchannel("A").getbbox()
                    if b and (b[0] <= 0 or b[1] <= 0 or
                              b[2] >= src.width or b[3] >= src.height):
                        clipped.append("%s %s %s_%d" % (unit, "t%d" % tier, key, i))
                    out = save_webp(src, os.path.join(outdir, anim, "%s_%d.webp" % (key, i)))
                    total_bytes += os.path.getsize(out)
                    t_bytes += os.path.getsize(out)
                    if anim == "idle" and key == "ang000" and i == 0:
                        idle_box = src.getchannel("A").getbbox()
                    outs.append(rel(out))
                    if dirname_out is None:
                        dirname_out = rel(os.path.dirname(out))
                    t_imgs.append(src)
                    total_frames += 1
                flat.extend(outs)
            anims_out[anim] = {
                "count": count, "fps": spec["fps"], "loop": spec["loop"],
                "dir": dirname_out, "frames": flat,
            }
        u["tiers"][str(tier)] = {
            "tier": tier,
            "levels": TIER_LEVELS.get(tier, meta["levels"]),
            "name": TIER_NAMES.get(tier, "Tier %d" % tier),
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": u["anchor"],
            "content_bbox": bbox_union(t_imgs),
            "height_px": round((meta["anchor"][1] - idle_box[1]) * 64.0 / meta["px_per_tile"], 1)
            if idle_box else None,
            "weight_bytes": t_bytes,
            "weight_kb": round(t_bytes / 1024),
            "frame_count": sum(a["count"] for a in anims_out.values()) * len(meta["dirs"]),
            "anims": anims_out,
        }
        # one sheet per tier: all 8 directions of the idle + attack strike
        picks = []
        for anim in ("idle", "walk", "attack", "death"):
            a = anims_out.get(anim)
            if not a:
                continue
            idx = 0 if anim in ("idle", "walk") else min(2, a["count"] - 1)
            for d in range(len(meta["dirs"])):
                picks.append(os.path.join(ROOT, a["frames"][d * a["count"] + idx]))
        sheet = contact_sheet(picks, 128, 8,
                              os.path.join(ASSETS, "atlas", "units_%s_t%02d.webp" % (unit, tier_index)))
        u["tiers"][str(tier)]["sheet"] = rel(sheet)

    if units:
        manifest["units"] = units
        manifest["unitsNote"] = (
            "units.<id>.tiers.<minLevel>.anims.<anim>: frames are ordered direction-major "
            "(dirs[d] * count + i); 5 visual tiers share one rig and one height, only "
            "materials and swappable gear change; sprites are mirrored on export.")
    with open(os.path.join(ASSETS, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=1)
    print("units:", ", ".join("%s t%s" % (u, sorted(units[u]["tiers"])) for u in units) or "-")
    print("frames:", total_frames, "bytes:", total_bytes,
          "(%.1f KB/frame)" % (total_bytes / max(1, total_frames) / 1024))
    if clipped:
        print("CLIPPED at frame edge (%d):" % len(clipped), ", ".join(clipped[:12]))
    return manifest


if __name__ == "__main__":
    encode()
