"""SkyNew — new heroes encoder: raw Blender PNG -> WebP portraits/icons + preview.

    python assets3d/heroes_new/encode_heroes.py

Inputs (written by assets3d/heroes_new/heroes_model.py):
    assets3d/_raw/heroes_new/<id>.png    raw RGBA render 512x640 (not flipped)
    assets3d/_raw/heroes_new/<id>.json   camera, anchor, shadow, glow points

Outputs:
    assets3d/heroes_new/<id>/portrait.webp   512x640 RGBA, flipped (faces right)
    assets3d/heroes_new/<id>/icon.webp       256x256 RGBA (tight full-body fit)
    assets3d/heroes_new/heroes_meta.json     paths, anchors, focal/glow points, sizes
    assets3d/preview_heroes_new.png          contact sheet: light / dark / small sizes

Everything is procedural (soft ground shadow + glow halos from the meta points);
no external assets or fonts besides the system Arial for labels.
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
RAW = os.path.join(ASSETS, "_raw", "heroes_new")
META_OUT = os.path.join(HERE, "heroes_meta.json")
PREVIEW = os.path.join(ASSETS, "preview_heroes_new.png")

HEROES = [
    ("strazh", "Страж Цитадели", "Citadel Guard"),
    ("ohotnica", "Эфирная охотница", "Ether Huntress"),
    ("iskrozhrets", "Искрожрец", "Ember Priest"),
    ("klinok", "Клинок Зари", "Dawn Blade"),
    ("grozoderzhets", "Грозодержец", "Storm Lord"),
]

FLIP = Image.Transpose.FLIP_LEFT_RIGHT
TAU = math.pi * 2.0


def hex_rgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], dtype=np.float32)


def mix(c, k):
    return c * (1.0 - k) + np.array([1.0, 1.0, 1.0], dtype=np.float32) * k


class Overlay:
    """Additive-style RGBA accumulator (same idea as encode_tree.py)."""

    def __init__(self, w, h):
        self.w, self.h = w, h
        self.p = np.zeros((h, w, 3), dtype=np.float32)
        self.a = np.zeros((h, w), dtype=np.float32)

    def add_radial(self, cx, cy, radius, fn, color):
        x0, x1 = int(math.floor(cx - radius)), int(math.ceil(cx + radius)) + 1
        y0, y1 = int(math.floor(cy - radius)), int(math.ceil(cy + radius)) + 1
        cx0, cy0 = max(0, x0), max(0, y0)
        cx1, cy1 = min(self.w, x1), min(self.h, y1)
        if cx1 <= cx0 or cy1 <= cy0:
            return
        yy, xx = np.mgrid[cy0:cy1, cx0:cx1].astype(np.float32)
        dx = xx - cx
        dy = yy - cy
        alpha = np.clip(fn(dx, dy), 0.0, 1.0).astype(np.float32)
        reg_p = self.p[cy0:cy1, cx0:cx1]
        reg_a = self.a[cy0:cy1, cx0:cx1]
        reg_p += alpha[..., None] * color[None, None, :]
        reg_a[:] = reg_a + alpha * (1.0 - reg_a)

    def to_image(self):
        a = np.clip(self.a, 0.0, 1.0)
        with np.errstate(divide="ignore", invalid="ignore"):
            rgb = np.where(a[..., None] > 1e-4, self.p / np.maximum(a[..., None], 1e-4), 0.0)
        rgb = np.clip(rgb, 0.0, 1.0)
        arr = np.empty((self.h, self.w, 4), dtype=np.uint8)
        arr[..., :3] = np.round(rgb * 255.0).astype(np.uint8)
        arr[..., 3] = np.round(a * 255.0).astype(np.uint8)
        arr[arr[..., 3] == 0] = 0
        return Image.fromarray(arr, "RGBA")


def make_shadow(w, h, sh):
    cx, cy = sh["x"], sh["y"]
    rx, ry = max(1.0, sh["rx"]), max(1.0, sh["ry"])
    # keep the soft ellipse inside the canvas: lift it a bit and flatten near the bottom edge
    cy = cy - 0.32 * ry
    ry = min(ry, max(7.0, (h - 6.0 - cy) / 2.25))
    alpha_k = 0.55 + 0.45 * min(1.0, ry / max(1.0, sh["ry"]))
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    dx = (xx - cx) / rx
    dy = (yy - cy) / ry
    d2 = dx * dx + dy * dy
    alpha = np.exp(-d2 * 1.55) * sh["alpha"] * alpha_k
    alpha[d2 > 2.8] = 0.0
    arr = np.zeros((h, w, 4), dtype=np.uint8)
    arr[..., 0], arr[..., 1], arr[..., 2] = 18, 24, 44
    arr[..., 3] = np.round(alpha * 255.0).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def fade_edges(img, margin=14):
    """Fade alpha to zero near the canvas borders so glow halos never touch the edge."""
    arr = np.asarray(img).astype(np.float32).copy()
    w, h = img.size
    xs = np.arange(w, dtype=np.float32)[None, :]
    ys = np.arange(h, dtype=np.float32)[:, None]
    fx = np.clip(np.minimum(xs, w - 1 - xs) / float(margin), 0.0, 1.0)
    fy = np.clip(np.minimum(ys, h - 1 - ys) / float(margin), 0.0, 1.0)
    arr[..., 3] *= (fx * fy) ** 0.75
    arr[..., 3] = np.round(np.clip(arr[..., 3], 0, 255))
    arr[arr[..., 3] == 0] = 0
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def render_glow(w, h, glows, flip=True):
    ov = Overlay(w, h)
    for g in glows:
        gx = (w - g["x"]) if flip else g["x"]
        gy = g["y"]
        r = float(g["r"])
        s = float(g.get("strength", 0.5))
        c = hex_rgb(g.get("color", "#ffffff"))
        # wide soft halo
        sig = r * 0.90
        cut = sig * 2.5

        def halo(dx, dy, sig=sig, cut=cut, amp=0.42 * s):
            d2 = dx * dx + dy * dy
            a = amp * np.exp(-0.5 * d2 / (sig * sig))
            a[d2 > cut * cut] = 0.0
            return a

        ov.add_radial(gx, gy, cut, halo, mix(c, 0.16))
        # mid bloom
        rc = r * 0.50

        def mid(dx, dy, rc=rc, amp=0.55 * s):
            q = np.sqrt(dx * dx + dy * dy) / rc
            return amp * np.clip(1.0 - q * q, 0.0, 1.0) ** 1.4

        ov.add_radial(gx, gy, rc + 1.0, mid, mix(c, 0.42))
        # hot core
        rh = r * 0.20

        def hot(dx, dy, rh=rh, amp=0.60 * (s ** 1.3)):
            q = np.sqrt(dx * dx + dy * dy) / rh
            return amp * np.clip(1.0 - q * q, 0.0, 1.0) ** 1.2

        ov.add_radial(gx, gy, rh + 1.0, hot, mix(c, 0.80))
    return fade_edges(ov.to_image(), margin=16)


def save_webp(img, path, quality=92, alpha_quality=100, method=6):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    buf = io.BytesIO()
    try:
        img.save(buf, "WEBP", quality=quality, method=method, exact=True,
                 alpha_quality=alpha_quality)
    except TypeError:
        buf = io.BytesIO()
        img.save(buf, "WEBP", quality=quality, method=method, exact=True)
    data = buf.getvalue()
    with open(path, "wb") as f:
        f.write(data)
    return len(data)


def alpha_bbox(img, thresh=16):
    a = np.asarray(img.getchannel("A"))
    ys, xs = np.where(a > thresh)
    if len(xs) == 0:
        return (0, 0, img.width, img.height)
    return (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)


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
    """Contact sheet: light row, dark row, small-size readability strip."""
    cw, ch = 264, 330
    gap = 14
    pad = 20
    cols = len(items)
    width = pad * 2 + cols * cw + (cols - 1) * gap
    header_h = 54
    label_h = 30
    row_h = ch + label_h
    strip_h = 150
    height = header_h + row_h + gap + row_h + gap + strip_h + pad

    sheet = Image.new("RGBA", (width, height), (18, 22, 40, 255))
    draw = ImageDraw.Draw(sheet)
    f_title = load_font(22, bold=True)
    f_sub = load_font(13)
    f_label = load_font(16, bold=True)
    f_small = load_font(12)

    draw.text((pad, 12), "SkyNew · новые герои — Blender EEVEE, toon, 512×640 / иконки 256×256",
              font=f_title, fill=(236, 240, 252))
    draw.text((pad, 38), "вверху — светлый фон, в середине — тёмный, внизу — размеры 80 px (портрет) и 38 px (силуэт в бою)",
              font=f_sub, fill=(150, 164, 196))

    light_top, light_bot = (196, 224, 250), (236, 245, 255)
    dark_top, dark_bot = (36, 44, 86), (18, 22, 48)

    for row_i, (top, bot, label_col) in enumerate(((light_top, light_bot, (232, 238, 252)),
                                                   (dark_top, dark_bot, (232, 238, 252)))):
        y0 = header_h + row_i * (row_h + gap)
        for i, it in enumerate(items):
            x0 = pad + i * (cw + gap)
            card = vgrad(cw, ch, top, bot)
            # soft ground glow/band for context
            band = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
            bd = ImageDraw.Draw(band)
            if row_i == 0:
                bd.ellipse((-40, ch - 74, cw + 40, ch + 60), fill=(214, 226, 238, 150))
            else:
                bd.ellipse((-40, ch - 74, cw + 40, ch + 60), fill=(44, 52, 96, 150))
            card.alpha_composite(band)
            p = it["portrait"]
            sc = min(cw / float(p.width), ch / float(p.height))
            nw, nh = int(round(p.width * sc)), int(round(p.height * sc))
            pp = p.resize((nw, nh), Image.LANCZOS)
            card.alpha_composite(pp, ((cw - nw) // 2, (ch - nh) // 2))
            # rounded corners mask
            mask = Image.new("L", (cw, ch), 0)
            ImageDraw.Draw(mask).rounded_rectangle((0, 0, cw - 1, ch - 1), radius=14, fill=255)
            card.putalpha(mask)
            sheet.alpha_composite(card, (x0, y0))
            draw.text((x0 + 4, y0 + ch + 5), "%s" % it["title"], font=f_label, fill=label_col)
            draw.text((x0 + 4 + (cw - 62), y0 + ch + 8), it["id"], font=f_small,
                      fill=(132, 144, 178))

    # ---- small-size readability strip
    sy = header_h + 2 * (row_h + gap) + 6
    draw.rounded_rectangle((pad, sy, width - pad, sy + strip_h - 8), radius=14,
                           fill=(28, 34, 60, 255), outline=(58, 68, 108, 255), width=1)
    cell_w = (width - 2 * pad - 24) // cols
    for i, it in enumerate(items):
        cx0 = pad + 12 + i * cell_w
        cy0 = sy + 8
        small_port = it["portrait"].resize((60, 75), Image.LANCZOS)
        tiny_port = it["portrait"].resize((32, 40), Image.LANCZOS)
        draw.text((cx0 + 2, cy0), "%s · 80 / 38 px" % it["title"], font=f_label,
                  fill=(232, 238, 252))
        cy1 = cy0 + 26
        # 80 px portrait on light
        chip1 = vgrad(74, 94, (200, 226, 250), (236, 245, 255))
        chip1.alpha_composite(small_port, (7, 10))
        sheet.alpha_composite(chip1, (cx0, cy1))
        # 80 px portrait on dark
        chip2 = vgrad(82, 94, (36, 44, 86), (18, 22, 48))
        chip2.alpha_composite(small_port, (11, 10))
        sheet.alpha_composite(chip2, (cx0 + 78, cy1))
        # 38 px battle silhouettes (dark and light)
        chip3 = vgrad(44, 52, (36, 44, 86), (18, 22, 48))
        chip3.alpha_composite(tiny_port, (6, 6))
        sheet.alpha_composite(chip3, (cx0 + 164, cy1 + 10))
        chip4 = vgrad(44, 52, (200, 226, 250), (236, 245, 255))
        chip4.alpha_composite(tiny_port, (6, 6))
        sheet.alpha_composite(chip4, (cx0 + 212, cy1 + 10))

    out = sheet.convert("RGB")
    out.save(PREVIEW, "PNG", optimize=True)
    return PREVIEW


def main():
    items = []
    meta_all = {
        "note": "New hero visual assets rendered in Blender (EEVEE, toon, outline #2b2338). "
                "portrait.webp is 512x640 RGBA flipped horizontally (faces screen-right); "
                "icon.webp is 256x256 tight full-body fit. Do not edit manifest.json here.",
        "canvas": [512, 640],
        "icon": [256, 256],
        "flip_x_on_export": True,
        "outline": "#2b2338",
        "heroes": {},
    }
    for hero_id, title, title_en in HEROES:
        with open(os.path.join(RAW, hero_id + ".json"), encoding="utf-8") as f:
            meta = json.load(f)
        w, h = meta["canvas"]
        raw = Image.open(os.path.join(RAW, hero_id + ".png")).convert("RGBA")
        if raw.size != (w, h):
            raise SystemExit("unexpected raw size %s for %s" % (raw.size, hero_id))
        render = raw.transpose(FLIP)

        # mirror screen-space meta (flip on export)
        sh = dict(meta["shadow"])
        sh["x"] = w - sh["x"]
        glows = []
        for g in meta.get("glow", []):
            gg = dict(g)
            gg["x"] = w - gg["x"]
            glows.append(gg)

        shadow = make_shadow(w, h, sh)
        canvas = Image.alpha_composite(shadow, render)
        if glows:
            canvas = Image.alpha_composite(canvas, render_glow(w, h, glows, flip=False))

        portrait_path = os.path.join(HERE, hero_id, "portrait.webp")
        icon_path = os.path.join(HERE, hero_id, "icon.webp")
        p_bytes = save_webp(canvas, portrait_path, quality=92, alpha_quality=100)
        icon = make_icon(canvas, 256, margin=10)
        i_bytes = save_webp(icon, icon_path, quality=90, alpha_quality=100)
        bbox = alpha_bbox(canvas, 24)

        meta_all["heroes"][hero_id] = {
            "title": title,
            "title_en": title_en,
            "portrait": "assets3d/heroes_new/%s/portrait.webp" % hero_id,
            "icon": "assets3d/heroes_new/%s/icon.webp" % hero_id,
            "canvas": [w, h],
            "icon_size": [256, 256],
            "anchor": [round(w - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": list(bbox),
            "shadow": {k: (round(v, 2) if isinstance(v, float) else v) for k, v in sh.items()},
            "glow": [{"x": round(g["x"], 2), "y": round(g["y"], 2), "r": round(g["r"], 2),
                      "color": g["color"], "strength": g["strength"]} for g in glows],
            "camera": meta["camera"],
            "raw_png": meta["raw_png"],
            "bytes": {"portrait": p_bytes, "icon": i_bytes},
            "source": "assets3d/heroes_new/heroes_model.py",
        }
        items.append({"id": hero_id, "title": title, "title_en": title_en, "portrait": canvas})
        print("  %-14s portrait %5.1f KB  icon %5.1f KB  bbox=%s" % (
            hero_id, p_bytes / 1024.0, i_bytes / 1024.0, bbox))

    with open(META_OUT, "w", encoding="utf-8") as f:
        json.dump(meta_all, f, indent=1, ensure_ascii=False)

    prev = make_preview(items)
    total = sum(v["bytes"]["portrait"] + v["bytes"]["icon"] for v in meta_all["heroes"].values())
    print("heroes_new: total %.1f KB, meta -> %s, preview -> %s" % (
        total / 1024.0, os.path.relpath(META_OUT, ROOT), os.path.relpath(prev, ROOT)))


if __name__ == "__main__":
    main()
