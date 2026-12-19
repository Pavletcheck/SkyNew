"""SkyNew — regular troops portraits encoder.

    python assets3d/tools/encode_troop_portraits.py

Inputs (written by assets3d/troop_portrait_model.py):
    assets3d/_raw/troop_portraits/<id>.png    raw RGBA render 512x640 (not flipped)
    assets3d/_raw/troop_portraits/<id>.json   camera, anchor, pose, kind

Outputs:
    assets3d/troop_portraits/<id>/portrait.webp   512x640 RGBA, flipped (faces right)
    assets3d/troop_portraits/<id>/icon.webp       256x256 RGBA (tight full-body fit)
    assets3d/troop_portraits/troops_meta.json     paths, sizes, bbox, bytes, camera
    assets3d/preview_troops_new.png               contact sheet: 20 portraits + 20 icons
    assets3d/manifest.json                        top-level `troop_portraits` key
                                                  (inserted textually; all other keys untouched)

All 40 WebP files are checked against the 96 KB service-worker cache limit.
"""

import io
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.dirname(HERE)
ROOT = os.path.dirname(ASSETS)
RAW = os.path.join(ASSETS, "_raw", "troop_portraits")
OUT_DIR = os.path.join(ASSETS, "troop_portraits")
META_OUT = os.path.join(OUT_DIR, "troops_meta.json")
MANIFEST = os.path.join(ASSETS, "manifest.json")
PREVIEW = os.path.join(ASSETS, "preview_troops_new.png")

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

FLIP = Image.Transpose.FLIP_LEFT_RIGHT
MAX_BYTES = 96 * 1024


def save_webp(img, path, quality=92, alpha_quality=100, method=6):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    data = b""
    for q in (quality, 86, 80, 74, 68, 60):
        buf = io.BytesIO()
        try:
            img.save(buf, "WEBP", quality=q, method=method, exact=True,
                     alpha_quality=alpha_quality)
        except TypeError:
            buf = io.BytesIO()
            img.save(buf, "WEBP", quality=q, method=method, exact=True)
        data = buf.getvalue()
        if len(data) <= MAX_BYTES:
            break
    with open(path, "wb") as f:
        f.write(data)
    return len(data)


def alpha_bbox(img, thresh=16):
    a = np.asarray(img.getchannel("A"))
    ys, xs = np.where(a > thresh)
    if len(xs) == 0:
        return (0, 0, img.width, img.height)
    return (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)


def make_shadow(w, h, cx, cy, rx, ry, alpha):
    """Soft elliptical ground shadow (same look as the hero encoder)."""
    orig_ry = max(1.0, ry)
    cy = cy - 0.32 * ry
    ry = min(ry, max(7.0, (h - 6.0 - cy) / 2.25))
    alpha_k = 0.55 + 0.45 * min(1.0, ry / orig_ry)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    dx = (xx - cx) / max(1.0, rx)
    dy = (yy - cy) / max(1.0, ry)
    d2 = dx * dx + dy * dy
    a = np.exp(-d2 * 1.55) * alpha * alpha_k
    a[d2 > 2.8] = 0.0
    arr = np.zeros((h, w, 4), dtype=np.uint8)
    arr[..., 0], arr[..., 1], arr[..., 2] = 18, 24, 44
    arr[..., 3] = np.round(a * 255.0).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def make_icon(portrait, size=256, margin=10):
    x0, y0, x1, y1 = alpha_bbox(portrait, 24)
    crop = portrait.crop((x0, y0, x1, y1))
    avail = size - margin * 2
    sc = min(avail / float(crop.width), avail / float(crop.height))
    nw, nh = max(1, int(round(crop.width * sc))), max(1, int(round(crop.height * sc)))
    crop = crop.resize((nw, nh), Image.LANCZOS)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.alpha_composite(crop, ((size - nw) // 2, (size - nh) // 2))
    return out


def load_font(size, bold=False):
    names = ["arialbd.ttf", "segoeuib.ttf"] if bold else ["arial.ttf", "segoeui.ttf"]
    for n in names:
        p = os.path.join("C:/Windows/Fonts", n)
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    try:
        return ImageFont.load_default()
    except Exception:
        return None


def vgrad(w, h, top, bottom):
    arr = np.zeros((h, w, 3), dtype=np.float32)
    t = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    for c in range(3):
        col = np.array(top[c], dtype=np.float32) * (1 - t) + np.array(bottom[c], dtype=np.float32) * t
        arr[..., c] = col
    return Image.fromarray(np.round(arr).astype(np.uint8), "RGB").convert("RGBA")


def make_preview(items):
    """Contact sheet: 5x4 portrait cards (light) + 10x2 icon cards."""
    cols = 5
    gap = 12
    pad = 20
    cw, ch = 236, 295
    label_h = 28
    header_h = 58
    rows = (len(items) + cols - 1) // cols
    row_h = ch + label_h
    width = pad * 2 + cols * cw + (cols - 1) * gap

    icon_hdr = 34
    icols = 10
    irows = (len(items) + icols - 1) // icols
    icell_w = (width - pad * 2 - gap * (icols - 1)) // icols
    ichip = icell_w - 8
    icell_h = ichip + 22
    icons_h = icon_hdr + irows * icell_h + (irows - 1) * 8 + 10

    height = header_h + rows * row_h + (rows - 1) * gap + 14 + icons_h + pad

    sheet = Image.new("RGBA", (width, height), (18, 22, 40, 255))
    draw = ImageDraw.Draw(sheet)
    f_title = load_font(22, bold=True)
    f_sub = load_font(13)
    f_label = load_font(15, bold=True)
    f_small = load_font(12)
    f_sec = load_font(15, bold=True)

    draw.text((pad, 10),
              "SkyNew · обычные войска — 3D-портреты (Blender EEVEE, toon, 512×640 / иконки 256×256)",
              font=f_title, fill=(236, 240, 252))
    draw.text((pad, 36),
              "вверху — портреты 512×640 (прозрачный фон, контур #2b2338), внизу — иконки 256×256 (плотная вписываемость)",
              font=f_sub, fill=(150, 164, 196))

    light_top, light_bot = (196, 224, 250), (236, 245, 255)

    for i, it in enumerate(items):
        x0 = pad + (i % cols) * (cw + gap)
        y0 = header_h + (i // cols) * (row_h + gap)
        card = vgrad(cw, ch, light_top, light_bot)
        band = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        bd = ImageDraw.Draw(band)
        bd.ellipse((-40, ch - 66, cw + 40, ch + 56), fill=(214, 226, 238, 150))
        card.alpha_composite(band)
        p = it["portrait"]
        sc = min((cw - 16) / float(p.width), (ch - 12) / float(p.height))
        nw, nh = int(round(p.width * sc)), int(round(p.height * sc))
        pp = p.resize((nw, nh), Image.LANCZOS)
        card.alpha_composite(pp, ((cw - nw) // 2, (ch - nh) // 2))
        mask = Image.new("L", (cw, ch), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, cw - 1, ch - 1), radius=12, fill=255)
        card.putalpha(mask)
        sheet.alpha_composite(card, (x0, y0))
        draw.text((x0 + 3, y0 + ch + 5), it["title"], font=f_label, fill=(232, 238, 252))
        draw.text((x0 + cw - 4, y0 + ch + 8), it["id"], font=f_small, fill=(132, 144, 178),
                  anchor="ra")

    # ---- icons section
    iy = header_h + rows * row_h + (rows - 1) * gap + 14
    draw.rounded_rectangle((pad, iy, width - pad, iy + icons_h), radius=14,
                           fill=(28, 34, 60, 255), outline=(58, 68, 108, 255), width=1)
    draw.text((pad + 14, iy + 8), "Иконки 256×256 · тот же персонаж плотно по alpha-bbox",
              font=f_sec, fill=(232, 238, 252))
    icons_top = iy + icon_hdr
    for i, it in enumerate(items):
        cx0 = pad + 4 + (i % icols) * (icell_w + gap) + 0
        cy0 = icons_top + (i // icols) * (icell_h + 8)
        draw.rounded_rectangle((cx0 + 4, cy0, cx0 + 4 + ichip, cy0 + ichip), radius=10,
                               fill=(226, 238, 250, 255))
        ic = it["icon"].resize((ichip - 8, ichip - 8), Image.LANCZOS)
        chip = Image.new("RGBA", (ichip, ichip), (0, 0, 0, 0))
        ImageDraw.Draw(chip).rounded_rectangle((0, 0, ichip - 1, ichip - 1), radius=10,
                                               fill=(226, 238, 250, 255))
        chip.alpha_composite(ic, (4, 4))
        sheet.alpha_composite(chip, (cx0 + 4, cy0))
        draw.text((cx0 + 4 + ichip // 2, cy0 + ichip + 3), it["id"], font=f_small,
                  fill=(170, 184, 214), anchor="ma")

    out = sheet.convert("RGB")
    out.save(PREVIEW, "PNG", optimize=True)
    return PREVIEW


def update_manifest(records):
    """Insert/replace the top-level `troop_portraits` key without reformatting
    the rest of manifest.json (keeps CRLF and all existing keys byte-for-byte)."""
    raw = open(MANIFEST, "rb").read().decode("utf-8")
    marker = '\r\n "troop_portraits":'
    if marker in raw:
        # already inserted as the last top-level key: cut it (and its leading comma)
        prefix = raw[:raw.index(marker)].rstrip()
        if prefix.endswith(","):
            prefix = prefix[:-1].rstrip()
        before = json.loads(prefix + "\r\n}")
    else:
        before = json.loads(raw)
        rpos = raw.rstrip().rfind("}")
        prefix = raw[:rpos].rstrip()
    block = {
        "troop_portraits": {
            "note": "3D-портреты обычных войск из Blender (transparent WebP).",
            "units": {
                uid: {
                    "title": title,
                    "portrait": "assets3d/troop_portraits/%s/portrait.webp" % uid,
                    "icon": "assets3d/troop_portraits/%s/icon.webp" % uid,
                }
                for uid, title in TROOPS
            },
        }
    }
    dumped = json.dumps(block, indent=1, ensure_ascii=True)
    assert dumped.startswith("{\n") and dumped.endswith("\n}")
    inner = dumped[2:-2].replace("\n", "\r\n")
    new = prefix + ",\r\n" + inner + "\r\n}"
    # validate: all old keys preserved, new key present, 20 units in both
    after = json.loads(new)
    for k in before:
        if k == "troop_portraits":
            continue
        assert k in after, "lost manifest key " + k
    assert len(after["troop_portraits"]["units"]) == len(TROOPS) == 20
    assert len(after["units"]) == len(before["units"])
    with open(MANIFEST, "wb") as f:
        f.write(new.encode("utf-8"))
    return len(new.encode("utf-8"))


def main():
    items = []
    meta_all = {
        "note": "3D portraits of the 20 regular SkyNew troops rendered from the existing unit rigs "
                "in Blender (EEVEE, toon, outline #2b2338). portrait.webp is 512x640 RGBA flipped "
                "horizontally (faces screen-right); icon.webp is 256x256 tight full-body fit.",
        "canvas": [512, 640],
        "icon": [256, 256],
        "flip_x_on_export": True,
        "outline": "#2b2338",
        "units": {},
    }
    records = {}
    total_portrait = 0
    total_icon = 0

    for uid, title in TROOPS:
        with open(os.path.join(RAW, uid + ".json"), encoding="utf-8") as f:
            meta = json.load(f)
        w, h = meta["canvas"]
        raw = Image.open(os.path.join(RAW, uid + ".png")).convert("RGBA")
        if raw.size != (w, h):
            raise SystemExit("unexpected raw size %s for %s" % (raw.size, uid))
        render = raw.transpose(FLIP)

        rb = alpha_bbox(render, 16)
        content_w = rb[2] - rb[0]
        content_h = rb[3] - rb[1]
        kind = meta.get("kind", "human")
        anchor_x = w - meta["anchor"][0]
        anchor_y = meta["anchor"][1]
        rx = content_w * (0.32 if kind == "dirizhablik" else 0.28 if kind != "human" else 0.30)
        ry = rx * math.sin(math.radians(meta["camera"]["elevation_deg"]))
        alpha = 0.22 if kind in ("flyer", "dirizhablik") else 0.28
        shadow_img = make_shadow(w, h, anchor_x, anchor_y, rx, ry, alpha)
        canvas = Image.alpha_composite(shadow_img, render)

        portrait_path = os.path.join(OUT_DIR, uid, "portrait.webp")
        icon_path = os.path.join(OUT_DIR, uid, "icon.webp")
        p_bytes = save_webp(canvas, portrait_path, quality=92, alpha_quality=100)
        icon = make_icon(canvas, 256, margin=10)
        i_bytes = save_webp(icon, icon_path, quality=90, alpha_quality=100)
        if p_bytes > MAX_BYTES or i_bytes > MAX_BYTES:
            raise SystemExit("WebP exceeds 96 KB limit: %s" % uid)
        total_portrait += p_bytes
        total_icon += i_bytes
        bbox = list(alpha_bbox(canvas, 24))
        ibbox = list(alpha_bbox(icon, 24))

        rec = {
            "id": uid,
            "title": title,
            "kind": kind,
            "portrait": "assets3d/troop_portraits/%s/portrait.webp" % uid,
            "icon": "assets3d/troop_portraits/%s/icon.webp" % uid,
            "canvas": [w, h],
            "icon_size": [256, 256],
            "sizes": {"portrait": [w, h], "icon": [256, 256]},
            "anchor": [round(anchor_x, 2), round(anchor_y, 2)],
            "content_bbox": bbox,
            "bbox": bbox,
            "icon_content_bbox": ibbox,
            "shadow": {"x": round(anchor_x, 2), "y": round(anchor_y, 2),
                       "rx": round(rx, 2), "ry": round(ry, 2), "alpha": alpha},
            "camera": meta["camera"],
            "pose": meta.get("pose", {}),
            "raw_png": meta["raw_png"],
            "bytes": {"portrait": p_bytes, "icon": i_bytes},
            "source": "assets3d/troop_portrait_model.py",
        }
        meta_all["units"][uid] = rec
        records[uid] = rec
        items.append({"id": uid, "title": title, "portrait": canvas, "icon": icon})
        print("  %-16s portrait %5.1f KB  icon %5.1f KB  bbox=%s" % (
            uid, p_bytes / 1024.0, i_bytes / 1024.0, bbox))

    with open(META_OUT, "w", encoding="utf-8") as f:
        json.dump(meta_all, f, indent=1, ensure_ascii=False)

    prev = make_preview(items)
    mbytes = update_manifest(records)
    total = total_portrait + total_icon
    print("troop_portraits: %d units, %d webp, total %.1f KB (portraits %.1f + icons %.1f), "
          "largest %.1f KB, manifest %.1f KB" % (
              len(TROOPS), len(TROOPS) * 2, total / 1024.0,
              total_portrait / 1024.0, total_icon / 1024.0,
              max(max(r["bytes"].values()) for r in records.values()) / 1024.0,
              mbytes / 1024.0))
    print("meta -> %s, preview -> %s" % (
        os.path.relpath(META_OUT, ROOT).replace("\\", "/"),
        os.path.relpath(prev, ROOT).replace("\\", "/")))


if __name__ == "__main__":
    main()
