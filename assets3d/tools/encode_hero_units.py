"""SkyNew hero battle sprites encoder: raw PNG -> flipped WebP + manifest.units.

    python assets3d/tools/encode_hero_units.py

Reads assets3d/_raw/units/<hero>/t01/meta.json (written by
assets3d/build_hero_units.py), mirrors frames horizontally, writes
assets3d/units/<hero>/t01/<anim>/angNNN_<frame>.webp, sidecar out.json,
contact sheet assets3d/atlas/units_<hero>_t01.webp, and updates
assets3d/manifest.json:

  * units.strazh / ohotnica / iskrozhrets / klinok / grozoderzhets are added
    with one visual tier t01 covering levels 1-10 (levelTiers [[1,10]]);
  * legacy units king / queen / prince are removed from manifest.units;
  * all other manifest keys and other units are preserved untouched;
  * assets3d/preview_hero_units.png is written (8 directions + anim strips).
"""

import glob
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

ROOT = r"C:\Users\pasha\Desktop\SkyNew"
ASSETS = os.path.join(ROOT, "assets3d")
RAW = os.path.join(ASSETS, "_raw")
FLIP = Image.Transpose.FLIP_LEFT_RIGHT

HEROES = [
    ("strazh", "Страж Цитадели"),
    ("ohotnica", "Эфирная охотница"),
    ("iskrozhrets", "Искрожрец"),
    ("klinok", "Клинок Зари"),
    ("grozoderzhets", "Грозодержец"),
]
HERO_IDS = [h[0] for h in HEROES]
HERO_TITLES = dict(HEROES)
LEGACY_UNITS = ("king", "queen", "prince")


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


def contact_sheet(paths, cell, cols, out_path):
    rows = (len(paths) + cols - 1) // cols if paths else 0
    sheet = Image.new("RGBA", (max(1, cell * min(cols, len(paths))), max(1, cell * rows)),
                      (26, 30, 43, 255))
    for i, p in enumerate(paths):
        im = Image.open(p).convert("RGBA").resize((cell, cell), Image.LANCZOS)
        sheet.alpha_composite(im, ((i % cols) * cell, (i // cols) * cell))
    save_webp(sheet, out_path)
    return out_path


def encode_hero(uid):
    mp = os.path.join(RAW, "units", uid, "t01", "meta.json")
    with open(mp, encoding="utf-8") as f:
        meta = json.load(f)
    outdir = os.path.join(ASSETS, "units", uid, "t01")
    t_imgs = []
    t_bytes = 0
    anims_out = {}
    idle_box = None
    clipped = []
    for anim, spec in meta["anims"].items():
        count = spec["count"]
        flat = []
        dirname_out = None
        for d in meta["dirs"]:
            key = "ang%03d" % int(d)
            raws = spec["files"][key]
            for i, raw in enumerate(raws):
                src = Image.open(os.path.join(ROOT, raw)).convert("RGBA").transpose(FLIP)
                b = src.getchannel("A").getbbox()
                if b and (b[0] <= 0 or b[1] <= 0 or
                          b[2] >= src.width or b[3] >= src.height):
                    clipped.append("%s_%s_%d" % (anim, key, i))
                out = save_webp(src, os.path.join(outdir, anim, "%s_%d.webp" % (key, i)))
                t_bytes += os.path.getsize(out)
                if anim == "idle" and key == "ang000" and i == 0:
                    idle_box = src.getchannel("A").getbbox()
                flat.append(rel(out))
                if dirname_out is None:
                    dirname_out = rel(os.path.dirname(out))
                t_imgs.append(src)
        anims_out[anim] = {"count": count, "fps": spec["fps"], "loop": spec["loop"],
                           "dir": dirname_out, "frames": flat}
    sheet_dir = os.path.join(ASSETS, "atlas")
    picks = []
    for anim in ("idle", "walk", "attack", "death"):
        a = anims_out.get(anim)
        if not a:
            continue
        idx = 0 if anim in ("idle", "walk") else min(2, a["count"] - 1)
        for d in range(len(meta["dirs"])):
            picks.append(os.path.join(ROOT, a["frames"][d * a["count"] + idx]))
    sheet = contact_sheet(picks, 128, 8,
                          os.path.join(sheet_dir, "units_%s_t01.webp" % uid))
    cell = meta["cell"]
    rec = {
        "tier": 1, "levels": [1, 10], "levelTiers": [[1, 10]],
        "name": meta.get("name") or HERO_TITLES.get(uid, uid),
        "cell": cell, "px_per_tile": meta["px_per_tile"],
        "anchor": [round(cell - meta["anchor"][0], 2), meta["anchor"][1]],
        "content_bbox": bbox_union(t_imgs),
        "height_px": round((meta["anchor"][1] - idle_box[1]) * 64.0 / meta["px_per_tile"], 1)
        if idle_box else None,
        "weight_bytes": t_bytes, "weight_kb": round(t_bytes / 1024),
        "frame_count": sum(a["count"] for a in anims_out.values()) * len(meta["dirs"]),
        "anims": anims_out, "sheet": rel(sheet),
        "unit": uid, "tier_index": 1, "dirs": meta["dirs"],
    }
    with open(os.path.join(os.path.dirname(mp), "out.json"), "w") as f:
        json.dump(rec, f)
    print("  %-14s t01 %4d frames %6.1f KB%s" % (
        uid, rec["frame_count"], t_bytes / 1024.0,
        (" CLIP " + ",".join(clipped[:6])) if clipped else ""))
    return rec, meta


def update_manifest(records):
    mpath = os.path.join(ASSETS, "manifest.json")
    with open(mpath, encoding="utf-8") as f:
        manifest = json.load(f)
    units = manifest.setdefault("units", {})
    removed = []
    for uid in LEGACY_UNITS:
        if uid in units:
            del units[uid]
            removed.append(uid)
    for uid, (rec, meta) in records.items():
        tier = {k: v for k, v in rec.items()
                if k not in ("unit", "tier_index", "dirs", "levelTiers")}
        units[uid] = {
            "id": uid,
            "cell": rec["cell"],
            "px_per_tile": rec["px_per_tile"],
            "anchor": rec["anchor"],
            "dirs": rec["dirs"],
            "dir_step_deg": 45,
            "levelTiers": rec.get("levelTiers", [[1, 10]]),
            "tiers": {"1": tier},
        }
    manifest["units"] = units
    manifest["unitsNote"] = (
        "units.<id>.tiers.<minLevel>.anims.<anim>: frames are direction-major "
        "(dirs[d]*count + i), `dir` is the folder; ordinary units have 5 visual tiers "
        "sharing one rig and one height; the new heroes (strazh, ohotnica, iskrozhrets, "
        "klinok, grozoderzhets) use one t01 tier covering levels 1-10; sprites are "
        "mirrored on export.")
    with open(mpath, "w") as f:
        json.dump(manifest, f, indent=1)
    return manifest, removed


def _font(size, bold=False):
    names = ["arialbd.ttf", "segoeuib.ttf"] if bold else ["arial.ttf", "segoeui.ttf"]
    for n in names:
        p = os.path.join("C:/Windows/Fonts", n)
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()


def make_preview(records, out_path):
    """Contact sheet: per hero one row of 8 directions + one strip of animations."""
    cell_d = 144
    cell_a = 64
    left = 132
    pad = 16
    header = 46
    label_h = 22
    row_gap = 10
    row_h = label_h + cell_d + cell_a + row_gap
    width = pad * 2 + left + 8 * cell_d
    height = header + len(HEROES) * row_h + pad
    sheet = Image.new("RGBA", (width, height), (22, 26, 40, 255))
    draw = ImageDraw.Draw(sheet)
    f_title = _font(20, True)
    f_sub = _font(12)
    f_name = _font(15, True)
    f_small = _font(11)
    f_tiny = _font(9)
    draw.text((pad, 10), "SkyNew · новые герои — 3D-спрайты боя (Blender EEVEE, 160×160, 8 направлений)",
              font=f_title, fill=(236, 240, 252))
    draw.text((pad, 30),
              "8 направлений (idle, кадр 0) · анимации: idle 2 / walk 6 (4 у грозодержца) / attack 5 / death 5, направление 0°",
              font=f_sub, fill=(150, 164, 196))

    for hi, (uid, title) in enumerate(HEROES):
        rec, meta = records[uid]
        y0 = header + hi * row_h
        draw.text((pad, y0 + 3), title, font=f_name, fill=(255, 235, 170))
        draw.text((pad, y0 + label_h + 2), "8 направлений", font=f_small,
                  fill=(150, 164, 196))
        draw.text((pad, y0 + label_h + cell_d + 2), "анимации →", font=f_small,
                  fill=(150, 164, 196))
        draw.text((pad, y0 + label_h + cell_d + 18), "idle 2 · walk · attack · death",
                  font=f_tiny, fill=(122, 136, 170))
        draw.text((pad, y0 + label_h + cell_d + 32), "%d кадров · %d КБ" % (
            rec["frame_count"], rec["weight_kb"]), font=f_tiny, fill=(122, 136, 170))
        # directions row: idle frame 0, dirs 0..315
        a = rec["anims"]["idle"]
        for d in range(8):
            p = os.path.join(ROOT, a["frames"][d * a["count"]])
            im = Image.open(p).convert("RGBA").resize((cell_d, cell_d), Image.LANCZOS)
            x = pad + left + d * cell_d
            bg = Image.new("RGBA", (cell_d, cell_d),
                           (44, 50, 78, 255) if (d + hi) % 2 == 0 else (34, 40, 62, 255))
            bg.alpha_composite(im)
            sheet.alpha_composite(bg, (x, y0 + label_h))
            draw.text((x + 4, y0 + label_h + 2), "%d°" % int(rec["dirs"][d]),
                      font=f_tiny, fill=(150, 164, 196))
        # animations row at direction index 0
        x = pad + left
        for anim in ("idle", "walk", "attack", "death"):
            a = rec["anims"][anim]
            for fi in range(a["count"]):
                p = os.path.join(ROOT, a["frames"][fi])
                im = Image.open(p).convert("RGBA").resize((cell_a, cell_a), Image.LANCZOS)
                bg = Image.new("RGBA", (cell_a, cell_a), (40, 46, 72, 255))
                bg.alpha_composite(im)
                sheet.alpha_composite(bg, (x, y0 + label_h + cell_d))
                if fi == 0:
                    draw.text((x + 3, y0 + label_h + cell_d + 1), anim[:2],
                              font=f_tiny, fill=(255, 235, 170))
                x += cell_a
    sheet.convert("RGB").save(out_path, "PNG", optimize=True)
    return out_path


def main():
    records = {}
    total_bytes = 0
    total_frames = 0
    for uid in HERO_IDS:
        rec, meta = encode_hero(uid)
        records[uid] = (rec, meta)
        total_bytes += rec["weight_bytes"]
        total_frames += rec["frame_count"]
    manifest, removed = update_manifest(records)
    prev = make_preview(records, os.path.join(ASSETS, "preview_hero_units.png"))
    print("hero units: %d heroes, %d frames, %.2f MB" % (
        len(records), total_frames, total_bytes / 1048576.0))
    print("removed legacy units:", ", ".join(removed) or "(none)")
    print("preview:", rel(prev))
    print("units in manifest:", ", ".join(manifest["units"].keys()))


if __name__ == "__main__":
    main()
