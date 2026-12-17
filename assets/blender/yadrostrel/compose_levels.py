# Build the low/mid/top material comparison from the Blender test renders.
import os
from PIL import Image, ImageOps, ImageDraw, ImageFont

ROOT = r"C:\Users\pasha\Desktop\SkyNew"
OUT = os.path.join(ROOT, "assets", "blender", "yadrostrel", "levels")
RAW = r"C:\Users\pasha\AppData\Local\Temp\opencode"
os.makedirs(OUT, exist_ok=True)

CROP = (101, 111, 101 + 603, 111 + 603)
CELL = 512
items = [
    ("low", "LVL 1–2", "дерево + чёрный чугун", "#cfd8e6"),
    ("mid", "LVL 4–5", "стальные обручи · тот же лафет", "#bfe0ff"),
    ("top", "LVL 7–8", "золото/латунь · тот же лафет", "#ffe48f"),
]
font_b = ImageFont.truetype(r"C:\Windows\Fonts\arialbd.ttf", 26)
font_s = ImageFont.truetype(r"C:\Windows\Fonts\arial.ttf", 16)
font_t = ImageFont.truetype(r"C:\Windows\Fonts\arialbd.ttf", 12)

imgs = {}
for key, _, _, _ in items:
    im = ImageOps.mirror(Image.open(os.path.join(RAW, "variant_%s.png" % key)).convert("RGBA"))
    im = im.crop(CROP).resize((CELL, CELL), Image.LANCZOS)
    q = im.quantize(colors=128, method=Image.FASTOCTREE, dither=Image.NONE)
    p = os.path.join(OUT, "variant_%s.png" % key)
    q.save(p, optimize=True)
    imgs[key] = im
    print("saved", p, os.path.getsize(p))

W, H = 3 * 410 + 30, 556
canvas = Image.new("RGBA", (W, H), (22, 32, 58, 255))
d = ImageDraw.Draw(canvas)
for i, (key, title, sub, col) in enumerate(items):
    x = 15 + i * 410
    panel = Image.new("RGBA", (392, 490), (30, 41, 66, 255))
    pd = ImageDraw.Draw(panel)
    pd.rounded_rectangle([0, 0, 391, 489], radius=18, fill=(30, 41, 66, 255), outline=(15, 23, 41, 255), width=3)
    pd.text((18, 14), title, font=font_b, fill=col)
    pd.text((18, 48), sub, font=font_s, fill=(169, 182, 207, 255))
    sp = imgs[key].resize((360, 360), Image.LANCZOS)
    panel.alpha_composite(sp, (16, 92))
    pd.text((18, 462), "512²  ·  current pipeline", font=font_t, fill=(120, 136, 166, 255))
    canvas.alpha_composite(panel, (x, 15))

d.text((18, 520), "Тест: одна и та же геометрия, менялись только материалы. Усиленный лафет, обвес и кристаллы ещё не смоделированы.",
       font=font_t, fill=(150, 164, 190, 255))

p = os.path.join(ROOT, "assets", "blender", "yadrostrel", "level_variants.png")
canvas.convert("RGB").save(p, optimize=True)
print("saved", p, os.path.getsize(p))
