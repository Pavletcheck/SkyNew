"""
Encoder for destroyed-state sprites (all building types).

    python assets3d/tools/encode_destroyed.py

Читает assets3d/_destroyed/_raw/<type>/meta_lNN.json, зеркалит кадры по X
(как encode.py), пишет lossless WebP в assets3d/_destroyed/<type>/lvlNN/,
обновляет отдельный _destroyed/manifest_destroyed.json и ключ `destroyed`
верхнего уровня в основном assets3d/manifest.json.

`destroyed` не имеет поля `levels` на верхнем уровне, поэтому Sky.Assets
не принимает его за тип здания и не тянет в фоновую предзагрузку.
"""

import json
import os
import glob
from PIL import Image, ImageDraw

ROOT = r"C:\Users\pasha\Desktop\SkyNew"
ASSETS = os.path.join(ROOT, "assets3d")
RAW = os.path.join(ASSETS, "_destroyed", "_raw")
OUT = os.path.join(ASSETS, "_destroyed")
TILE = {"w": 64, "h": 40}
FLIP = Image.Transpose.FLIP_LEFT_RIGHT


def rel(path):
    return os.path.relpath(path, ROOT).replace("\\", "/")


def save_webp(img, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for attempt in range(5):
        try:
            img.save(path, "WEBP", lossless=True, quality=100, method=4, exact=True)
            return path
        except OSError:
            if attempt == 4:
                raise
            import time
            time.sleep(0.15)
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


def load_metas(kind):
    out = []
    for p in sorted(glob.glob(os.path.join(RAW, kind, "meta_*.json"))):
        with open(p) as f:
            out.append(json.load(f))
    return out


def contact_sheet(items, out_path, cell=140, pad=22, cols=6):
    if not items:
        return None
    rows = (len(items) + cols - 1) // cols
    W = cell * cols
    H = (cell + pad) * rows
    sheet = Image.new("RGBA", (W, H), (36, 33, 46, 255))
    dr = ImageDraw.Draw(sheet)
    for i, (label, path) in enumerate(items):
        col, row = i % cols, i // cols
        x, y = col * cell, row * (cell + pad)
        for cy in range(0, cell, 20):
            for cx in range(0, cell, 20):
                if ((cx // 20) + (cy // 20)) % 2 == 0:
                    dr.rectangle([x + cx, y + cy, x + cx + 19, y + cy + 19],
                                 fill=(42, 39, 54, 255))
        im = Image.open(path).convert("RGBA").resize((cell, cell), Image.LANCZOS)
        sheet.alpha_composite(im, (x, y))
        dr.text((x + 4, y + cell + 5), label, fill=(220, 220, 232, 255))
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    save_webp(sheet, out_path)
    return out_path


def main():
    types = sorted([d for d in os.listdir(RAW)
                    if os.path.isdir(os.path.join(RAW, d))
                    and glob.glob(os.path.join(RAW, d, "meta_*.json"))])
    frag = {
        "schema": 1,
        "project": "SkyNew",
        "generated_by": "assets3d/build_destroyed.py + assets3d/tools/encode_destroyed.py",
        "note": "Разрушенное состояние зданий: низкие проходимые обломки. "
                "Ключ можно вмержить в manifest.json под `destroyed` "
                "(верхний уровень без `levels`, загрузчик не считает его типом здания).",
        "tile": TILE,
        "camera": {
            "type": "orthographic",
            "azimuth_deg": 45.0,
            "elevation_deg": 38.6822,
            "flip_x_on_export": True,
            "engine": "EEVEE",
            "view_transform": "Standard",
            "film_transparent": True,
            "notes": "тот же ракурс/масштаб/якорь, что у обычных спрайтов; "
                     "высота обломков ~0.25 тайла, юнит идёт поверх",
        },
        "types": {},
    }

    sheet_items = []
    total_bytes = 0
    for kind in types:
        metas = load_metas(kind)
        out_type = {"footprint": metas[0].get("footprint"), "levels": {}}
        all_angles = []
        for meta in metas:
            lvl = meta["level"]
            key = "lvl%02d" % lvl
            outdir = os.path.join(OUT, kind, key)
            files = {}
            imgs = []
            for fkey in sorted(meta["frames"]):
                fr = meta["frames"][fkey]
                im = Image.open(os.path.join(ROOT, fr["file"])).convert("RGBA").transpose(FLIP)
                out = save_webp(im, os.path.join(outdir, fkey + ".webp"))
                imgs.append(im)
                rec = {"path": rel(out)}
                if "angle" in fr:
                    rec["angle"] = fr["angle"]
                    if fr["angle"] not in all_angles:
                        all_angles.append(fr["angle"])
                files[fkey] = rec
            out_type["levels"][str(lvl)] = {
                "cell": meta["cell"],
                "px_per_tile": meta["px_per_tile"],
                "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
                "content_bbox": bbox_union(imgs),
                "files": files,
            }
            # убрать устаревшие webp прошлых прогонов
            keep = {fkey + ".webp" for fkey in files}
            if os.path.isdir(outdir):
                for nm in os.listdir(outdir):
                    if nm.endswith(".webp") and nm not in keep:
                        os.remove(os.path.join(outdir, nm))
            # контактный лист: уровни 1 и 10
            if lvl in (1, 10):
                first_key = sorted(files)[0]
                sheet_items.append(("%s lvl%02d" % (kind, lvl),
                                    os.path.join(ROOT, files[first_key]["path"])))
        if all_angles:
            out_type["angles"] = sorted(all_angles)
        frag["types"][kind] = out_type

    out_frag = os.path.join(OUT, "manifest_destroyed.json")
    with open(out_frag, "w", encoding="utf-8") as f:
        json.dump(frag, f, indent=1, ensure_ascii=False)

    # --- merge into the main manifest (top-level `destroyed`, no `levels`)
    main_path = os.path.join(ASSETS, "manifest.json")
    with open(main_path, encoding="utf-8") as f:
        main_m = json.load(f)
    main_m["destroyed"] = {
        "schema": 1,
        "note": "Low passable rubble. Optional overlay; see assets3d/_destroyed/README.md",
        "tile": frag["tile"],
        "camera": dict(frag["camera"], notes="same camera/scale/anchor as normal sprites; "
                                             "low rubble, units draw on top"),
        "types": frag["types"],
    }
    with open(main_path, "w", encoding="utf-8") as f:
        json.dump(main_m, f, indent=1)

    # --- validation: all paths exist
    missing = []
    n = 0
    for kind, t in frag["types"].items():
        for lv, L in t["levels"].items():
            for fk, rec in L["files"].items():
                n += 1
                if not os.path.exists(os.path.join(ROOT, rec["path"])):
                    missing.append(rec["path"])
                total_bytes += os.path.getsize(os.path.join(ROOT, rec["path"]))
    if missing:
        raise SystemExit("MISSING %d paths, e.g. %s" % (len(missing), missing[:3]))

    sheet = contact_sheet(sheet_items, os.path.join(OUT, "atlas", "destroyed_all.webp"),
                          cell=140, pad=22, cols=6)

    print("types:", len(types))
    print("destroyed frames:", n)
    print("webp total: %.2f MB" % (total_bytes / 1024.0 / 1024.0))
    print("fragment:", rel(out_frag))
    print("main manifest: %s (%.0f KB)" % (rel(main_path),
                                           os.path.getsize(main_path) / 1024.0))
    if sheet:
        print("contact sheet:", rel(sheet))


if __name__ == "__main__":
    main()
