import os, sys
from PIL import Image, ImageDraw

ORDER = ["arbalest", "skripun", "velikan", "gromoboy", "charoplet", "tselitel",
         "lancer", "zemlekop", "vihrevaya", "stone_guard", "frost_guard",
         "valunshchik", "sky_serpent", "young_serpent", "bes", "flame_hound", "dirizhablik", "kavaleriya",
         "strazh", "ohotnica", "iskrozhrets", "klinok", "grozoderzhets"]
ROOT = r"assets3d/units"
DIRS = [0, 45, 90, 135, 180, 225, 270, 315]


def sheet(tier, anim, frame, cell, out, cols=5, names=None, dirn=0):
    names = names or [n for n in ORDER if os.path.isdir(os.path.join(ROOT, n, tier))]
    cols = cols or 5
    rows = (len(names) + cols - 1) // cols
    sh = Image.new("RGBA", (cell * cols, cell * rows), (28, 32, 46, 255))
    d = ImageDraw.Draw(sh)
    for i, n in enumerate(names):
        p = os.path.join(ROOT, n, tier, anim, "ang%03d_%d.webp" % (dirn, frame))
        if not os.path.exists(p):
            continue
        im = Image.open(p).convert("RGBA").resize((cell, cell), Image.LANCZOS)
        sh.alpha_composite(im, ((i % cols) * cell, (i // cols) * cell))
        d.rectangle([(i % cols) * cell, (i // cols) * cell,
                     (i % cols) * cell + cell - 1, (i // cols) * cell + cell - 1],
                    outline=(60, 70, 100, 255))
        d.text(((i % cols) * cell + 6, (i // cols) * cell + 4), n,
               fill=(230, 210, 120, 255))
    sh.save(out)
    print(out, sh.size)


if __name__ == "__main__":
    tier = sys.argv[1] if len(sys.argv) > 1 else "t01"
    anim = sys.argv[2] if len(sys.argv) > 2 else "idle"
    fr = int(sys.argv[3]) if len(sys.argv) > 3 else 0
    sheet(tier, anim, fr, 210, "assets3d/_test/final_%s_%s%d.png" % (tier, anim, fr))
