"""
Join check: compose wall sprites at exactly 1:1 game scale (64 px per tile)
and 2:1, with the tile grid, so seams can be verified pixel by pixel.

    python assets3d/tools/join_check.py

Reads assets3d/manifest.json + the final (already flipped) wall WebP files and
writes assets3d/check/wall_joins_1x.png and wall_joins_2x.png.
"""

import json
import os
from PIL import Image, ImageDraw

ROOT = r"C:\Users\pasha\Desktop\SkyNew"
ASSETS = os.path.join(ROOT, "assets3d")
OUT = os.path.join(ASSETS, "check")
TILE_W, TILE_H = 64, 40
LEVEL = int(os.environ.get("SN_JOIN_LEVEL", "1"))

LAYOUTS = [
    ("линия: 5 x straight_x", [(-2, 0, "straight_x"), (-1, 0, "straight_x"), (0, 0, "straight_x"),
                               (1, 0, "straight_x"), (2, 0, "straight_x")]),
    ("угол: corner_pp + straight_x/straight_y", [(0, 0, "corner_pp"),
                                                 (1, 0, "straight_x"), (2, 0, "straight_x"),
                                                 (0, 1, "straight_y"), (0, 2, "straight_y")]),
    ("T: tee_xpy + 3 x straight", [(0, 0, "tee_xpy"),
                                   (-1, 0, "straight_x"), (1, 0, "straight_x"),
                                   (0, 1, "straight_y")]),
    ("крест: cross + 4 x straight", [(0, 0, "cross"),
                                     (-1, 0, "straight_x"), (1, 0, "straight_x"),
                                     (0, -1, "straight_y"), (0, 1, "straight_y")]),
]


def draw_panel(meta, boxes, scale):
    tw, th = TILE_W * scale, TILE_H * scale
    pw, ph = 420 * scale, 300 * scale
    img = Image.new("RGBA", (pw, ph), (58, 76, 58, 255))
    d = ImageDraw.Draw(img, "RGBA")
    cx, cy = pw // 2, ph // 2 + 30 * scale

    def iso(x, y):
        return cx + (x - y) * tw / 2, cy + (x + y) * th / 2

    # tile grid
    for gx in range(-6, 7):
        for gy in range(-6, 7):
            px, py = iso(gx, gy)
            d.polygon([(px, py - th / 2), (px + tw / 2, py), (px, py + th / 2), (px - tw / 2, py)],
                      fill=(120, 150, 110, 26), outline=(210, 225, 200, 70))
    s = tw / meta["px_per_tile"]
    ax, ay = meta["anchor"]
    for x, y, form in sorted(boxes, key=lambda b: (b[0] + b[1])):
        f = meta["files"][form]
        im = Image.open(os.path.join(ROOT, f["path"])).convert("RGBA")
        im = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)
        px, py = iso(x, y)
        img.alpha_composite(im, (round(px - ax * s), round(py - ay * s)))
    return img


def main():
    from PIL import ImageFont
    font_path = r"C:\Windows\Fonts\segoeui.ttf"
    m = json.load(open(os.path.join(ASSETS, "manifest.json")))
    meta = m["wall"]["levels"][str(LEVEL)]
    print("level", LEVEL, "px_per_tile", meta["px_per_tile"], "anchor", meta["anchor"])
    for scale in (1, 2):
        cols, rows = 2, 2
        pw, ph = 420 * scale, 300 * scale
        sheet = Image.new("RGBA", (pw * cols, ph * rows + 28 * scale), (24, 28, 38, 255))
        d = ImageDraw.Draw(sheet)
        try:
            f_big = ImageFont.truetype(font_path, 13 * scale)
            f_small = ImageFont.truetype(font_path, 12 * scale)
        except Exception:
            f_big = f_small = None
        for i, (title, boxes) in enumerate(LAYOUTS):
            panel = draw_panel(meta, boxes, scale)
            ox, oy = (i % cols) * pw, (i // cols) * ph
            sheet.alpha_composite(panel, (ox, oy))
            d.rectangle([ox, oy, ox + pw - 1, oy + ph - 1], outline=(70, 80, 100, 255))
            d.text((ox + 8 * scale, oy + 6 * scale), title, fill=(226, 234, 246, 255), font=f_big)
        d.text((8 * scale, ph * rows + 7 * scale),
               "1 tile = %d px  |  level %d  |  gaps: none" % (64 * scale, LEVEL),
               fill=(150, 165, 190, 255), font=f_small)
        os.makedirs(OUT, exist_ok=True)
        path = os.path.join(OUT, "wall_joins_%dx.png" % scale)
        sheet.convert("RGB").save(path)
        print("wrote", path, sheet.size)


if __name__ == "__main__":
    main()
