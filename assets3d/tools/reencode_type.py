"""
Re-encode one building type from its raw frames and merge it into manifest.json.

    python assets3d/tools/reencode_type.py hero_altar
    python assets3d/tools/reencode_type.py elixir_storage,dark_storage

Same flip + lossless WebP + anchor mirroring as encode.py, but only for the
named types: the other manifest entries and every other image are left alone.
Use it after re-rendering a single job instead of a full 15-minute re-encode.
"""

import glob
import json
import os
import sys

from PIL import Image

ROOT = r"C:\Users\pasha\Desktop\SkyNew"
ASSETS = os.path.join(ROOT, "assets3d")
RAW = os.path.join(ASSETS, "_raw")
FLIP = Image.Transpose.FLIP_LEFT_RIGHT


def rel(path):
    return os.path.relpath(path, ROOT).replace("\\", "/")


def save_webp(img, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, "WEBP", lossless=True, quality=100, method=4, exact=True)
    return path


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


def contact_sheet(paths, cell, cols, out_path):
    rows = (len(paths) + cols - 1) // cols
    sheet = Image.new("RGBA", (cell * cols, cell * rows), (0, 0, 0, 0))
    for i, p in enumerate(paths):
        im = Image.open(p).convert("RGBA").resize((cell, cell), Image.LANCZOS)
        sheet.alpha_composite(im, ((i % cols) * cell, (i // cols) * cell))
    save_webp(sheet, out_path)


def encode_type(manifest, kind):
    metas = []
    for p in sorted(glob.glob(os.path.join(RAW, kind, "meta_*.json"))):
        with open(p) as f:
            metas.append(json.load(f))
    if not metas:
        raise SystemExit("no raw meta for " + kind)

    fill_mode = bool(manifest.get(kind, {}).get("fills"))
    levels = {}
    for meta in metas:
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, kind, key)
        files = {}
        imgs = []
        for fname, fr in meta["frames"].items():
            raw = fr.get("files") or [fr["file"]]
            paths = []
            for i, one in enumerate(raw):
                im = Image.open(os.path.join(ROOT, one)).convert("RGBA").transpose(FLIP)
                suffix = "_s%d" % i if i else ""
                out = save_webp(im, os.path.join(outdir, fname + suffix + ".webp"))
                imgs.append(im)
                paths.append(rel(out))
            rec = {"path": paths[0], "fill": fr["fill"]} if fill_mode else \
                  {"path": paths[0], "angle": 0}
            if fill_mode and len(paths) > 1:
                rec["spin"] = paths
                rec["spin_step_deg"] = fr.get("spin_step_deg", 22.5)
                rec["spin_count"] = len(paths)
            smoke = fr.get("smoke")
            if isinstance(smoke, (list, tuple)) and len(smoke) >= 2:
                rec["smoke"] = [round(meta["cell"] - smoke[0], 2), smoke[1]]
            files[fname] = rec
        levels[str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox_union(imgs),
            "files": files,
        }
        cols = len(files) if fill_mode else 1
        contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                      160, cols, os.path.join(ASSETS, "atlas", "%s_%s.webp" % (kind, key)))
    manifest[kind]["levels"] = levels
    n = sum(len(l["files"]) for l in levels.values())
    print("%-20s %2d levels %3d frames" % (kind, len(levels), n))


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    kinds = [k.strip() for k in ",".join(args).split(",") if k.strip()]
    if not kinds:
        raise SystemExit("usage: reencode_type.py <type>[,<type>...]")
    mpath = os.path.join(ASSETS, "manifest.json")
    with open(mpath) as f:
        manifest = json.load(f)
    for kind in kinds:
        if kind not in manifest:
            raise SystemExit("unknown manifest type: " + kind)
        encode_type(manifest, kind)
    with open(mpath, "w") as f:
        json.dump(manifest, f, indent=1)
    print("manifest:", rel(mpath))


if __name__ == "__main__":
    main()
