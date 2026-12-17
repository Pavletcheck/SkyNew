# SkyNew — post-process Blender yadrostrel renders into 512px sprites + sheet.
# Usage: python post_yadrostrel.py  (Pillow required)
import json, os
from PIL import Image, ImageOps

ROOT = r"C:\Users\pasha\Desktop\SkyNew"
OUT = os.path.join(ROOT, "assets", "blender", "yadrostrel")
RAW = r"C:\Users\pasha\AppData\Local\Temp\opencode\yadrostrel_raw"
FRAMES = os.path.join(OUT, "frames")
CELL = 512
PAD = 0.065

os.makedirs(FRAMES, exist_ok=True)
meta = json.load(open(os.path.join(RAW, "meta.json")))
angles = meta["angles"]
names = ["frame_%03d.png" % a for a in angles] + ["frame_base.png"]

# The render is from +X,+Y (a normal 3D camera); Sky.Iso is the mirrored
# projection. Mirroring the frame gives the game's +X right-down / +Y left-down.
# union alpha bbox over all frames so the sheet never jumps
imgs = {n: ImageOps.mirror(Image.open(os.path.join(RAW, n)).convert("RGBA")) for n in names}
meta["anchor_x"] = meta["raw_w"] - meta["anchor_x"]
boxes = [im.getchannel("A").getbbox() for im in imgs.values()]
x0 = min(b[0] for b in boxes); y0 = min(b[1] for b in boxes)
x1 = max(b[2] for b in boxes); y1 = max(b[3] for b in boxes)
w, h = x1 - x0, y1 - y0
side = int(max(w, h) * (1 + 2 * PAD))
cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
left = cx - side // 2
top = cy - side // 2
# clamp inside the raw canvas, keep a square
left = max(0, min(left, imgs[names[0]].width - side))
top = max(0, min(top, imgs[names[0]].height - side))
print("union", (x0, y0, x1, y1), "crop", (left, top, side))

scale = CELL / side
ax = (meta["anchor_x"] - left) * scale
ay = (meta["anchor_y"] - top) * scale
print("anchor final", round(ax, 1), round(ay, 1))

def save_opt(im, path):
    # flat art: a small palette cuts PNG weight ~8x with no visible loss
    q = im.quantize(colors=128, method=Image.FASTOCTREE, dither=Image.NONE)
    q.save(path, optimize=True)
    print("saved", path, os.path.getsize(path))

for n in names:
    crop = imgs[n].crop((left, top, left + side, top + side)).resize((CELL, CELL), Image.LANCZOS)
    dst = os.path.join(FRAMES, n) if n != "frame_base.png" else os.path.join(OUT, "frame_base.png")
    save_opt(crop, dst)

# 8 frames in a row
sheet = Image.new("RGBA", (CELL * len(angles), CELL), (0, 0, 0, 0))
for i, a in enumerate(angles):
    sheet.alpha_composite(imgs["frame_%03d.png" % a].crop((left, top, left + side, top + side)).resize((CELL, CELL), Image.LANCZOS), (i * CELL, 0))
p = os.path.join(OUT, "sheet.png")
save_opt(sheet, p)

# lighter runtime version (half resolution)
sh = sheet.resize((CELL * len(angles) // 2, CELL // 2), Image.LANCZOS)
p2 = os.path.join(OUT, "sheet@256.png")
save_opt(sh, p2)

meta_out = {
    "cell": CELL,
    "sheet": "sheet.png",
    "sheet_cells": len(angles),
    "angles": angles,
    "anchor": {"x": round(ax, 2), "y": round(ay, 2)},
    "tile": {"w": 64, "h": 40},
    "footprint": [3, 3],
    "camera": {"ortho": True, "azimuth_deg": 45, "elevation_deg": 38.659},
    "source": "assets/blender/yadrostrel/build_yadrostrel.py",
}
with open(os.path.join(OUT, "yadrostrel.json"), "w") as f:
    json.dump(meta_out, f, indent=1)
print("done")
