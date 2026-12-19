"""SkyNew holiday tree encoder: Blender raw PNG -> WebP base + glow overlay frames.

    python assets3d/tools/encode_tree.py

Inputs (written by assets3d/tree_model.py):
    assets3d/_raw/holiday_tree/tree_base.png   560x744 RGBA render
    assets3d/_raw/holiday_tree/meta.json       canvas, anchor, bulbs/star screen positions

Outputs:
    assets3d/holiday_tree/tree_base.webp       static tree (+ soft ground shadow)
    assets3d/holiday_tree/tree_calm.webp       calm static glow overlay (reduced motion / low)
    assets3d/holiday_tree/tree_glow_0..7.webp  8 looping glow phases (period 2.4 s)
    assets3d/preview_tree.png                  preview sheet (light / dark / phase strip)
    assets3d/manifest.json                     key "holiday_tree" (top-level, no "levels")

The overlay frames are fully procedural (same canvas/camera, transparent background):
soft colored halos around the bulbs and the star, brighter cores, a gentle traveling
twinkle wave along the garland and a slow breathing star. Frames loop seamlessly, so
the game can crossfade adjacent frames by time (sm,max) without any timer.

No external assets, fonts or logos are used; only the project's palette.
"""

import json
import math
import os
import io
import sys

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ASSETS = os.path.join(ROOT, "assets3d")
RAW = os.path.join(ASSETS, "_raw", "holiday_tree")
OUT = os.path.join(ASSETS, "holiday_tree")
MANIFEST = os.path.join(ASSETS, "manifest.json")

N_FRAMES = 8
PERIOD_MS = 2400
TAU = math.pi * 2.0

WHITE = np.array([1.0, 1.0, 0.975], dtype=np.float32)


def hex_rgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], dtype=np.float32)


def mix(c, k):
    return c * (1.0 - k) + WHITE * k


def bulb_twinkle(order, phase, k, calm=False):
    """Brightness 0..1 of one bulb. Periodic over N_FRAMES (integer harmonics only)."""
    if calm:
        return 0.58 + 0.07 * math.sin(order * 1.9 + 0.4)
    u = TAU * (k % N_FRAMES) / N_FRAMES
    a = 0.5 + 0.5 * math.sin(u - order * 0.62 + 0.30 * math.sin(order * 1.3))
    b = 0.5 + 0.5 * math.sin(2.0 * u + phase * 1.1 + order * 0.9)
    raw = 0.70 * a + 0.30 * b
    raw = raw * raw * (3.0 - 2.0 * raw)          # smoothstep -> softer rise/fall
    return 0.28 + 0.72 * raw


def star_intensity(k, calm=False):
    if calm:
        return 0.82
    u = TAU * (k % N_FRAMES) / N_FRAMES
    return max(0.30, min(1.0, 0.72 + 0.20 * math.sin(u - 0.5) + 0.08 * math.sin(2.0 * u + 0.4)))


class Overlay:
    """Additive-looking RGBA accumulator: P = sum(c*a), A = 1 - prod(1-a)."""

    def __init__(self, w, h):
        self.w, self.h = w, h
        self.p = np.zeros((h, w, 3), dtype=np.float32)
        self.a = np.zeros((h, w), dtype=np.float32)

    def add(self, x0, y0, alpha, color):
        h, w = alpha.shape
        x1, y1 = x0 + w, y0 + h
        cx0, cy0 = max(0, x0), max(0, y0)
        cx1, cy1 = min(self.w, x1), min(self.h, y1)
        if cx1 <= cx0 or cy1 <= cy0:
            return
        sa = alpha[cy0 - y0:cy1 - y0, cx0 - x0:cx1 - x0]
        region_p = self.p[cy0:cy1, cx0:cx1]
        region_a = self.a[cy0:cy1, cx0:cx1]
        region_p += sa[..., None] * color[None, None, :]
        region_a[:] = region_a + sa * (1.0 - region_a)

    def add_radial(self, cx, cy, radius, fn, color):
        x0, x1 = int(math.floor(cx - radius)), int(math.ceil(cx + radius)) + 1
        y0, y1 = int(math.floor(cy - radius)), int(math.ceil(cy + radius)) + 1
        yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
        dx, dy = xx - cx, yy - cy
        alpha = fn(dx, dy).astype(np.float32)
        self.add(x0, y0, alpha, color)

    def to_image(self):
        a = np.clip(self.a, 0.0, 1.0)
        with np.errstate(divide="ignore", invalid="ignore"):
            rgb = np.where(a[..., None] > 1e-4, self.p / np.maximum(a[..., None], 1e-4), 0.0)
        rgb = np.clip(rgb, 0.0, 1.0)
        arr = np.empty((self.h, self.w, 4), dtype=np.uint8)
        arr[..., :3] = np.round(rgb * 255.0).astype(np.uint8)
        arr[..., 3] = np.round(a * 255.0).astype(np.uint8)
        # zero RGB where fully transparent (smaller, cleaner WebP)
        arr[arr[..., 3] == 0] = 0
        return Image.fromarray(arr, "RGBA")


def render_overlay(meta, k=None, calm=False):
    w, h = meta["canvas"]
    ov = Overlay(w, h)

    for b in meta["bulbs"]:
        x, y, r = float(b["x"]), float(b["y"]), float(b["r"])
        c = hex_rgb(b["color"])
        t = bulb_twinkle(int(b.get("order", 0)), float(b.get("phase", 0.0)), k or 0, calm)
        bright = t ** 1.25

        # 1) soft colored halo
        sigma = r * 1.12
        cut = sigma * 3.1
        halo_c = mix(c, 0.20)
        h_amp = 0.46 * bright

        def halo(dx, dy, s=sigma, cut=cut, amp=h_amp):
            d2 = dx * dx + dy * dy
            a = amp * np.exp(-0.5 * d2 / (s * s))
            a[(d2) > cut * cut] = 0.0
            return a

        ov.add_radial(x, y, cut, halo, halo_c)

        # 2) colored core (slightly larger than the bulb)
        rc = r * 1.04
        core_c = mix(c, 0.10)
        c_amp = 0.78 * t

        def core(dx, dy, rc=rc, amp=c_amp):
            q = np.sqrt(dx * dx + dy * dy) / rc
            a = amp * np.clip(1.0 - q * q * q, 0.0, 1.0)
            return a

        ov.add_radial(x, y, rc + 1.0, core, core_c)

        # 3) hot white-ish center
        rh = r * 0.60
        hot_c = mix(c, 0.66)
        hh_amp = 0.88 * (t ** 1.6)

        def hot(dx, dy, rh=rh, amp=hh_amp):
            q = np.sqrt(dx * dx + dy * dy) / rh
            a = amp * np.clip(1.0 - q * q, 0.0, 1.0) ** 1.2
            return a

        ov.add_radial(x, y, rh + 1.0, hot, hot_c)

    # --- star topper glow
    st = meta["star"]
    sx, sy, sr = float(st["x"]), float(st["y"]), float(st["r"])
    s = star_intensity(k or 0, calm)
    gold = hex_rgb(st.get("color", "#ffd257"))

    # wide warm halo
    sig = sr * 0.44
    cut = sig * 2.65

    def star_halo(dx, dy, sig=sig, cut=cut, amp=0.46 * s):
        d2 = dx * dx + dy * dy
        a = amp * np.exp(-0.5 * d2 / (sig * sig))
        a[d2 > cut * cut] = 0.0
        return a

    ov.add_radial(sx, sy, cut, star_halo, mix(gold, 0.16))
    # closer amber glow
    sig2 = sr * 0.26

    def star_mid(dx, dy, sig2=sig2, amp=0.50 * s):
        d2 = dx * dx + dy * dy
        a = amp * np.exp(-0.5 * d2 / (sig2 * sig2))
        a[d2 > (sig2 * 3.0) ** 2] = 0.0
        return a

    ov.add_radial(sx, sy, sig2 * 3.0, star_mid, mix(gold, 0.50))

    # subtle 4-point sparkle (kept inside the canvas margins around the star)
    ray_c = np.array([1.0, 0.965, 0.82], dtype=np.float32)

    def rays(dx, dy, s=s):
        a = np.zeros_like(dx)
        # horizontal ray
        a += 0.34 * s * np.exp(-(dy / 2.3) ** 2) * np.exp(-(dx / 44.0) ** 2) * (np.abs(dx) > sr * 0.62)
        # vertical ray (shorter upward so it never reaches the canvas edge)
        vy = np.where(dy < 0, dy / 0.62, dy / 1.0)      # dy<0 is up
        a += 0.30 * s * np.exp(-(dx / 2.3) ** 2) * np.exp(-(vy / 34.0) ** 2) * (np.abs(dy) > sr * 0.55)
        # two short diagonal rays
        u = (dx + dy) * 0.7071
        v = (dx - dy) * 0.7071
        a += 0.18 * s * np.exp(-(v / 2.0) ** 2) * np.exp(-(u / 22.0) ** 2) * (np.abs(u) > sr * 0.58)
        return a

    ov.add_radial(sx, sy, 80.0, rays, ray_c)

    # hot core
    sig3 = sr * 0.17

    def star_core(dx, dy, sig3=sig3, amp=0.62 * (s ** 1.4)):
        d2 = dx * dx + dy * dy
        a = amp * np.exp(-0.5 * d2 / (sig3 * sig3))
        a[d2 > (sig3 * 2.8) ** 2] = 0.0
        return a

    ov.add_radial(sx, sy, sig3 * 2.8, star_core, np.array([1.0, 0.985, 0.90], dtype=np.float32))
    return ov.to_image()


def make_shadow(meta):
    w, h = meta["canvas"]
    ax, ay = meta["anchor"]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    dx = (xx - ax) / 148.0
    dy = (yy - (ay + 6.0)) / 33.0
    d2 = dx * dx + dy * dy
    alpha = np.exp(-d2 * 1.55) * 0.26
    alpha[d2 > 2.6] = 0.0
    arr = np.zeros((h, w, 4), dtype=np.uint8)
    arr[..., 0], arr[..., 1], arr[..., 2] = 18, 24, 44
    arr[..., 3] = np.round(alpha * 255.0).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def save_webp(img, path, quality, alpha_quality=100):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    buf = io.BytesIO()
    try:
        img.save(buf, "WEBP", quality=quality, method=6, exact=True, alpha_quality=alpha_quality)
    except TypeError:
        buf = io.BytesIO()
        img.save(buf, "WEBP", quality=quality, method=6, exact=True)
    with open(path, "wb") as f:
        f.write(buf.getvalue())
    return len(buf.getvalue())


def composite_bg(img, bg):
    base = Image.new("RGBA", img.size, bg)
    base.alpha_composite(img)
    return base.convert("RGB")


def make_preview(base, calm, glow_imgs, canvas, sheet_dir):
    w, h = canvas
    pad = 16
    # panel 1: light daytime background + calm static glow
    day = Image.new("RGBA", (w, h), (116, 162, 208, 255))
    # soft snow ground band for context
    ground = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    gy = np.arange(h)[:, None]
    ga = np.clip((gy - 610) / 110.0, 0.0, 1.0) * 0.55
    garr = np.zeros((h, w, 4), dtype=np.uint8)
    garr[..., 0], garr[..., 1], garr[..., 2] = 232, 240, 250
    garr[..., 3] = np.round(np.broadcast_to(ga, (h, w)) * 255).astype(np.uint8)
    day.alpha_composite(Image.fromarray(garr, "RGBA"))
    day.alpha_composite(base)
    day.alpha_composite(calm)
    # panel 2: night background + a bright phase
    night = Image.new("RGBA", (w, h), (22, 32, 60, 255))
    night.alpha_composite(base)
    night.alpha_composite(glow_imgs[2])
    # panel 3: 4x2 strip of all phases over the night base
    from PIL import ImageDraw
    cols, gap = 4, 8
    tw = (w // 2 + 4) // cols - gap       # ~132 px per thumbnail, keeps 560:744 ratio
    tw = min(tw, 132)
    th = int(round(tw * h / float(w)))
    strip_w = cols * tw + (cols - 1) * gap
    strip_h = h
    strip = Image.new("RGBA", (strip_w, strip_h), (16, 22, 42, 255))
    small_base = night.copy()
    draw = ImageDraw.Draw(strip)
    for k, g in enumerate(glow_imgs):
        cell = small_base.copy()
        cell.alpha_composite(g)
        cell = cell.convert("RGB").resize((tw, th), Image.LANCZOS)
        cx = (k % cols) * (tw + gap)
        cy = (k // cols) * (th + 30)
        strip.paste(cell, (cx, cy))
        draw.text((cx + 4, cy + th + 4), "phase %d / %d" % (k, len(glow_imgs)), fill=(170, 190, 220))
    draw.text((4, h - 18), "glow phases loop: %d ms (crossfade in game)" % PERIOD_MS, fill=(170, 190, 220))
    sheet = Image.new("RGB", (w * 2 + strip_w + pad * 4, h + pad * 2), (24, 28, 44))
    sheet.paste(composite_bg(day, (20, 20, 20, 255)), (pad, pad))
    sheet.paste(composite_bg(night, (20, 20, 20, 255)), (pad * 2 + w, pad))
    sheet.paste(strip.convert("RGB"), (pad * 3 + w * 2, pad))
    out = os.path.join(sheet_dir, "preview_tree.png")
    sheet.save(out, "PNG", optimize=True)
    return out


def main():
    with open(os.path.join(RAW, "meta.json"), encoding="utf-8") as f:
        meta = json.load(f)
    w, h = meta["canvas"]
    render = Image.open(os.path.join(RAW, "tree_base.png")).convert("RGBA")
    if render.size != (w, h):
        raise SystemExit("unexpected raw size %s != %s" % (render.size, (w, h)))

    # --- base with soft ground shadow baked in under the tree
    base = Image.alpha_composite(make_shadow(meta), render)
    base_path = os.path.join(OUT, "tree_base.webp")
    base_bytes = save_webp(base, base_path, quality=92, alpha_quality=100)

    # --- overlays (drawn 4x smaller in game, so quality 74/alpha 70 is visually lossless
    #     while keeping each frame ~18 KB: the whole set stays ~210 KB)
    calm = render_overlay(meta, calm=True)
    calm_bytes = save_webp(calm, os.path.join(OUT, "tree_calm.webp"), quality=74, alpha_quality=70)
    glow_imgs, glow_paths = [], []
    for k in range(N_FRAMES):
        g = render_overlay(meta, k=k, calm=False)
        glow_imgs.append(g)
        p = os.path.join(OUT, "tree_glow_%d.webp" % k)
        gb = save_webp(g, p, quality=74, alpha_quality=70)
        glow_paths.append("assets3d/holiday_tree/tree_glow_%d.webp" % k)
        if gb > 96 * 1024:
            print("  WARN: overlay %d is %d bytes (>96 KB SW runtime cache limit)" % (k, gb))

    # --- manifest: top-level key without "levels" -> not a building type, collected by build_release
    if os.path.exists(MANIFEST):
        with open(MANIFEST, encoding="utf-8") as f:
            manifest = json.load(f)
    else:
        manifest = {}
    manifest["holiday_tree"] = {
        "note": "Holiday village tree overlay: base + calm static glow + looping glow phases; "
                "draw at anchor with draw rect 140x186 (anchor 70,170). Lazy-loaded on demand.",
        "canvas": [w, h],
        "draw": {"w": 140, "h": 186, "ax": meta["anchor"][0] / 4.0, "ay": meta["anchor"][1] / 4.0},
        "anchor": meta["anchor"],
        "period_ms": PERIOD_MS,
        "frames": N_FRAMES,
        "base": "assets3d/holiday_tree/tree_base.webp",
        "calm": "assets3d/holiday_tree/tree_calm.webp",
        "glow": glow_paths,
    }
    with open(MANIFEST, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=1)

    # --- preview sheet (source only; never copied into dist)
    prev = make_preview(base, calm, glow_imgs, (w, h), ASSETS)
    calm_bytes_total = base_bytes + calm_bytes
    print("holiday_tree: base %.1f KB, calm %.1f KB, %d glow frames, preview -> %s" % (
        base_bytes / 1024.0, calm_bytes / 1024.0, N_FRAMES, os.path.relpath(prev, ROOT)))
    glow_sizes = [os.path.getsize(os.path.join(ROOT, p)) for p in glow_paths]
    print("  glow sizes KB:", ", ".join("%.1f" % (s / 1024.0) for s in glow_sizes),
          "| total %.1f KB" % ((calm_bytes_total + sum(glow_sizes)) / 1024.0))


if __name__ == "__main__":
    main()
