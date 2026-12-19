"""
SkyNew sprite encoder: raw PNG -> flipped WebP + manifest + contact sheets.

    python assets3d/tools/encode.py

Reads assets3d/_raw/**/meta_*.json (written by build.py), mirrors each frame
horizontally (the game's iso projection is the mirror of the camera view),
writes lossless WebP sprites to the paths the game expects and regenerates
assets3d/manifest.json.
"""

import json
import os
import glob
from PIL import Image

ROOT = r"C:\Users\pasha\Desktop\SkyNew"
ASSETS = os.path.join(ROOT, "assets3d")
RAW = os.path.join(ASSETS, "_raw")
TILE = {"w": 64, "h": 40}
FLIP = Image.Transpose.FLIP_LEFT_RIGHT


def load_metas(kind):
    out = []
    for p in sorted(glob.glob(os.path.join(RAW, kind, "meta_*.json"))):
        with open(p) as f:
            out.append(json.load(f))
    return out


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
    return path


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
    rows = (len(paths) + cols - 1) // cols
    sheet = Image.new("RGBA", (cell * cols, cell * rows), (0, 0, 0, 0))
    for i, p in enumerate(paths):
        im = Image.open(p).convert("RGBA").resize((cell, cell), Image.LANCZOS)
        sheet.alpha_composite(im, ((i % cols) * cell, (i // cols) * cell))
    save_webp(sheet, out_path)
    return out_path


def canon_name(angle):
    return "ang%03d" % int(angle)


def main():
    manifest = {
        "project": "SkyNew",
        "generated_by": "assets3d/build.py + assets3d/tools/encode.py",
        "tile": TILE,
        "camera": {
            "type": "orthographic",
            "azimuth_deg": 45.0,
            "elevation_deg": 38.6822,
            "flip_x_on_export": True,
            "engine": "EEVEE",
            "view_transform": "Standard",
            "film_transparent": True,
            "notes": "sprites are mirrored on export so +X reads right-down and +Y left-down, "
                     "matching Sky.Iso; angle is world CCW from +X, 16 steps of 22.5 deg",
        },
        "style": {
            "outline": "#2b2338",
            "outline_px_at_native": 3,
            "palette": "js/art/buildings.js",
        },
        "yadrostrel": {"footprint": [3, 3], "angles": [i * 22.5 for i in range(16)],
                   "levels": {}},
        "fire": {"note": "muzzle-centred overlay, draw centred on the yadrostrel's muzzle px",
                 "frames_per_angle": 3, "levels": {}},
        "wall": {"footprint": [1, 1],
                 "forms": ["single",
                           "end_px", "end_nx", "end_py", "end_ny",
                           "straight_x", "straight_y",
                           "corner_pp", "corner_pn", "corner_np", "corner_nn",
                           "tee_xpy", "tee_xny", "tee_ypx", "tee_ynx",
                           "cross"],
                 "aliases": {"end": "end_px", "straight": "straight_x",
                             "corner": "corner_pp", "tee": "tee_xpy",
                             "end_y": "end_py"},
                 "joins_note": "+x = east (screen right-down), +y = south (screen left-down)",
                 "levels": {}},
        "arbalest_tower": {"footprint": [3, 3], "angles": [i * 22.5 for i in range(16)],
                         "levels": {}},
        "gold_barn": {"footprint": [3, 3], "fills": [0, 0.25, 0.5, 0.75, 1.0],
                         "levels": {}},
        "citadel": {"footprint": [4, 4], "levels": {}},
        "gold_vein": {"footprint": [3, 3], "fills": [0, 0.25, 0.5, 0.75, 1.0],
                      "levels": {}},
        "cloud_catcher": {"footprint": [3, 3], "fills": [0, 0.25, 0.5, 0.75, 1.0],
                             "levels": {}},
        "masters_house": {"footprint": [2, 2], "levels": {}},
        "rock_thrower": {"footprint": [3, 3], "angles": [i * 22.5 for i in range(16)],
                       "levels": {}},
        "training_yard": {"footprint": [3, 3], "levels": {}},
        "sky_shield": {"footprint": [3, 3], "angles": [i * 45.0 for i in range(8)],
                        "levels": {}},
        "windmill": {"footprint": [3, 3], "levels": {}},
        "lightning_rod": {"footprint": [2, 2], "levels": {}},
        "bomb_thrower": {"footprint": [3, 3], "levels": {}},
        "ballista": {"footprint": [3, 3], "angles": [i * 22.5 for i in range(16)],
                 "levels": {}},
        "sun_lighthouse": {"footprint": [2, 2], "angles": [i * 45.0 for i in range(8)],
                          "levels": {}},
        "sky_fortress": {"footprint": [4, 4], "levels": {}},
        "charodey_tower": {"footprint": [3, 3], "levels": {}},
        "airship": {"footprint": [4, 4], "levels": {}},
        "ether_storage": {"footprint": [3, 3], "fills": [0, 0.25, 0.5, 0.75, 1.0],
                           "levels": {}},
        "mrak_storage": {"footprint": [3, 3], "fills": [0, 0.25, 0.5, 0.75, 1.0],
                         "levels": {}},
        "deep_drill": {"footprint": [3, 3], "fills": [0, 0.25, 0.5, 0.75, 1.0],
                       "levels": {}},
        "troop_workshop": {"footprint": [3, 3], "levels": {}},
        "spell_cauldron": {"footprint": [3, 3], "levels": {}},
        "dark_cauldron": {"footprint": [3, 3], "levels": {}},
        "lair": {"footprint": [3, 3], "levels": {}},
        "heroes_hall": {"footprint": [3, 3], "levels": {}},
    }
    WALL_ORDER = list(manifest["wall"]["forms"])

    # ---------------- yadrostrel
    sheets = {}
    for meta in load_metas("yadrostrel"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "yadrostrel", key)
        files = {}
        imgs = []
        for name, fr in meta["frames"].items():
            im = Image.open(os.path.join(ROOT, fr["file"])).convert("RGBA").transpose(FLIP)
            out = save_webp(im, os.path.join(outdir, canon_name(fr["angle"]) + ".webp"))
            imgs.append(im)
            files[canon_name(fr["angle"])] = {
                "path": rel(out),
                "angle": fr["angle"],
                "muzzle": [round(meta["cell"] - fr["muzzle"][0], 2), fr["muzzle"][1]],
            }
        bbox = bbox_union(imgs)
        manifest["yadrostrel"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox,
            "files": files,
        }
        sheets[lvl] = contact_sheet(
            [os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
            128, 4, os.path.join(ASSETS, "atlas", "yadrostrel_%s.webp" % key))

    # ---------------- fire
    for meta in load_metas("fire"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "fire_%s" % key)
        frames = {}
        for name, fr in meta["frames"].items():
            frames[canon_name(fr["angle"])] = {"angle": fr["angle"], "frames": []}
            for i, raw in enumerate(fr["frames"]):
                im = Image.open(os.path.join(ROOT, raw)).convert("RGBA").transpose(FLIP)
                out = save_webp(im, os.path.join(outdir, "%s_%d.webp" % (canon_name(fr["angle"]), i)))
                frames[canon_name(fr["angle"])]["frames"].append(rel(out))
        manifest["fire"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": meta["anchor"],
            "frames": frames,
        }

    # ---------------- wall
    for meta in load_metas("wall"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "wall", key)
        files = {}
        imgs = []
        for form, fr in meta["frames"].items():
            im = Image.open(os.path.join(ROOT, fr["file"])).convert("RGBA").transpose(FLIP)
            out = save_webp(im, os.path.join(outdir, form + ".webp"))
            imgs.append(im)
            files[form] = {
                "path": rel(out),
                "joins": fr["joins"],
                "height_px": fr["height_px"],
            }
        # legacy names stay readable: same path, marked alias_of
        for alias, target in manifest["wall"]["aliases"].items():
            if target in files:
                files[alias] = {"path": files[target]["path"], "joins": files[target]["joins"],
                                "height_px": files[target]["height_px"], "alias_of": target}
        if imgs:
            manifest["wall"]["levels"][str(lvl)] = {
                "cell": meta["cell"],
                "px_per_tile": meta["px_per_tile"],
                "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
                "content_bbox": bbox_union(imgs),
                "files": files,
            }
        paths = [os.path.join(ROOT, files[f]["path"]) for f in WALL_ORDER if f in files]
        contact_sheet(paths, 128, 4, os.path.join(ASSETS, "atlas", "wall_%s.webp" % key))

    # ---------------- arbalest tower
    for meta in load_metas("arbalest"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "arbalest_tower", key)
        files = {}
        imgs = []
        for name, fr in meta["frames"].items():
            im = Image.open(os.path.join(ROOT, fr["file"])).convert("RGBA").transpose(FLIP)
            out = save_webp(im, os.path.join(outdir, canon_name(fr["angle"]) + ".webp"))
            imgs.append(im)
            files[canon_name(fr["angle"])] = {
                "path": rel(out),
                "angle": fr["angle"],
                "muzzle": [round(meta["cell"] - fr["muzzle"][0], 2), fr["muzzle"][1]],
            }
        manifest["arbalest_tower"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox_union(imgs),
            "files": files,
        }
        contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                      128, 4, os.path.join(ASSETS, "atlas", "arbalest_%s.webp" % key))

    # ---------------- gold storage
    for meta in load_metas("storage"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "gold_barn", key)
        files = {}
        imgs = []
        for fname, fr in meta["frames"].items():
            im = Image.open(os.path.join(ROOT, fr["file"])).convert("RGBA").transpose(FLIP)
            out = save_webp(im, os.path.join(outdir, fname + ".webp"))
            imgs.append(im)
            files[fname] = {"path": rel(out), "fill": fr["fill"]}
        manifest["gold_barn"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox_union(imgs),
            "files": files,
        }
        contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                      160, 5, os.path.join(ASSETS, "atlas", "storage_%s.webp" % key))

    # ---------------- citadel (citadel)
    for meta in load_metas("citadel"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "citadel", key)
        files = {}
        imgs = []
        for name, fr in meta["frames"].items():
            im = Image.open(os.path.join(ROOT, fr["file"])).convert("RGBA").transpose(FLIP)
            out = save_webp(im, os.path.join(outdir, "main.webp"))
            imgs.append(im)
            files[name] = {
                "path": rel(out),
                "angle": 0,
                "smoke": [round(meta["cell"] - fr["smoke"][0], 2), fr["smoke"][1]],
                "flag": [round(meta["cell"] - fr["flag"][0], 2), fr["flag"][1]],
            }
        manifest["citadel"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox_union(imgs),
            "files": files,
        }
        contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                      160, 1, os.path.join(ASSETS, "atlas", "citadel_%s.webp" % key))

    # ---------------- rock_thrower (16 turret angles)
    for meta in load_metas("rock_thrower"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "rock_thrower", key)
        files = {}
        imgs = []
        for name, fr in meta["frames"].items():
            im = Image.open(os.path.join(ROOT, fr["file"])).convert("RGBA").transpose(FLIP)
            out = save_webp(im, os.path.join(outdir, canon_name(fr["angle"]) + ".webp"))
            imgs.append(im)
            files[canon_name(fr["angle"])] = {
                "path": rel(out), "angle": fr["angle"],
                "muzzle": [round(meta["cell"] - fr["muzzle"][0], 2), fr["muzzle"][1]],
            }
        manifest["rock_thrower"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox_union(imgs),
            "files": files,
        }
        contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                      128, 4, os.path.join(ASSETS, "atlas", "rock_thrower_%s.webp" % key))

    # ---------------- gold mine / elixir collector (fill-driven)

    for kind, folder in (("gold_vein", "gold_vein"), ("cloud_catcher", "cloud_catcher"),
                         ("ether_storage", "ether_storage"),
                         ("mrak_storage", "mrak_storage"),
                         ("deep_drill", "deep_drill")):
        for meta in load_metas(kind):
            lvl = meta["level"]
            key = "lvl%02d" % lvl
            outdir = os.path.join(ASSETS, folder, key)
            files = {}
            imgs = []
            for fname, fr in meta["frames"].items():
                paths = []
                for raw in fr.get("files", [fr["file"]]):
                    im = Image.open(os.path.join(ROOT, raw)).convert("RGBA").transpose(FLIP)
                    suffix = "_s%d" % len(paths) if len(paths) else ""
                    out = save_webp(im, os.path.join(outdir, fname + suffix + ".webp"))
                    imgs.append(im)
                    paths.append(rel(out))
                files[fname] = {"path": paths[0], "fill": fr["fill"]}
                if len(paths) > 1:
                    files[fname]["spin"] = paths
                    files[fname]["spin_step_deg"] = 22.5
                    files[fname]["spin_count"] = len(paths)
            manifest[kind]["levels"][str(lvl)] = {
                "cell": meta["cell"],
                "px_per_tile": meta["px_per_tile"],
                "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
                "content_bbox": bbox_union(imgs),
                "files": files,
            }
            contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                          160, 5, os.path.join(ASSETS, "atlas", "%s_%s.webp" % (folder, key)))

    # ---------------- air defense (8 crystal angles)
    for meta in load_metas("sky_shield"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "sky_shield", key)
        files = {}
        imgs = []
        for name, fr in meta["frames"].items():
            im = Image.open(os.path.join(ROOT, fr["file"])).convert("RGBA").transpose(FLIP)
            out = save_webp(im, os.path.join(outdir, canon_name(fr["angle"]) + ".webp"))
            imgs.append(im)
            files[canon_name(fr["angle"])] = {
                "path": rel(out), "angle": fr["angle"],
                "beam": [round(meta["cell"] - fr["beam"][0], 2), fr["beam"][1]],
            }
        manifest["sky_shield"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox_union(imgs),
            "files": files,
        }
        contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                      128, 4, os.path.join(ASSETS, "atlas", "sky_shield_%s.webp" % key))

    # ---------------- air sweeper (4 propeller frames)
    for meta in load_metas("windmill"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "windmill", key)
        files = {}
        imgs = []
        for name, fr in meta["frames"].items():
            paths = []
            for raw in fr.get("files", [fr["file"]]):
                im = Image.open(os.path.join(ROOT, raw)).convert("RGBA").transpose(FLIP)
                suffix = "_s%d" % len(paths) if len(paths) else ""
                out = save_webp(im, os.path.join(outdir, "main" + suffix + ".webp"))
                imgs.append(im)
                paths.append(rel(out))
            files[name] = {"path": paths[0], "angle": 0, "spin": paths,
                           "spin_step_deg": fr.get("spin_step_deg", 22.5),
                           "spin_count": len(paths)}
        manifest["windmill"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox_union(imgs),
            "files": files,
        }
        contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                      160, 1, os.path.join(ASSETS, "atlas", "windmill_%s.webp" % key))

    # ---------------- ballista (16 angles) and inferno (8 angles, beam)
    for kind, folder, key_name in (("ballista", "ballista", "muzzle"),
                                   ("sun_lighthouse", "sun_lighthouse", "beam")):
        for meta in load_metas(kind):
            lvl = meta["level"]
            key = "lvl%02d" % lvl
            outdir = os.path.join(ASSETS, folder, key)
            files = {}
            imgs = []
            for name, fr in meta["frames"].items():
                im = Image.open(os.path.join(ROOT, fr["file"])).convert("RGBA").transpose(FLIP)
                out = save_webp(im, os.path.join(outdir, canon_name(fr["angle"]) + ".webp"))
                imgs.append(im)
                files[canon_name(fr["angle"])] = {
                    "path": rel(out), "angle": fr["angle"],
                    key_name: [round(meta["cell"] - fr[key_name][0], 2), fr[key_name][1]],
                }
            manifest[kind]["levels"][str(lvl)] = {
                "cell": meta["cell"],
                "px_per_tile": meta["px_per_tile"],
                "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
                "content_bbox": bbox_union(imgs),
                "files": files,
            }
            contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                          128, 4, os.path.join(ASSETS, "atlas", "%s_%s.webp" % (folder, key)))

    # ---------------- hidden lightning_rod (deployed + hidden) and bomb tower
    for kind, folder in (("lightning_rod", "lightning_rod"), ("bomb_thrower", "bomb_thrower")):
        for meta in load_metas(kind):
            lvl = meta["level"]
            key = "lvl%02d" % lvl
            outdir = os.path.join(ASSETS, folder, key)
            files = {}
            imgs = []
            for name, fr in meta["frames"].items():
                im = Image.open(os.path.join(ROOT, fr["file"])).convert("RGBA").transpose(FLIP)
                out = save_webp(im, os.path.join(outdir, name + ".webp"))
                imgs.append(im)
                files[name] = {"path": rel(out), "angle": 0}
            manifest[kind]["levels"][str(lvl)] = {
                "cell": meta["cell"],
                "px_per_tile": meta["px_per_tile"],
                "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
                "content_bbox": bbox_union(imgs),
                "files": files,
            }
            contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                          160, 2, os.path.join(ASSETS, "atlas", "%s_%s.webp" % (folder, key)))

    # ---------------- one view per level (clan castle, charoplet tower, workshop...)
    for kind, folder in (("sky_fortress", "sky_fortress"), ("charodey_tower", "charodey_tower"),
                         ("troop_workshop", "troop_workshop"),
                         ("spell_cauldron", "spell_cauldron"),
                         ("dark_cauldron", "dark_cauldron"),
                         ("lair", "lair"),
                         ("heroes_hall", "heroes_hall")):
        for meta in load_metas(kind):
            lvl = meta["level"]
            key = "lvl%02d" % lvl
            outdir = os.path.join(ASSETS, folder, key)
            files = {}
            imgs = []
            for name, fr in meta["frames"].items():
                im = Image.open(os.path.join(ROOT, fr["file"])).convert("RGBA").transpose(FLIP)
                out = save_webp(im, os.path.join(outdir, "main.webp"))
                imgs.append(im)
                rec = {"path": rel(out), "angle": 0}
                smoke = fr.get("smoke")
                if isinstance(smoke, (list, tuple)) and len(smoke) >= 2:
                    rec["smoke"] = [round(meta["cell"] - smoke[0], 2), smoke[1]]
                files[name] = rec
            manifest[kind]["levels"][str(lvl)] = {
                "cell": meta["cell"],
                "px_per_tile": meta["px_per_tile"],
                "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
                "content_bbox": bbox_union(imgs),
                "files": files,
            }
            contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                          160, 1, os.path.join(ASSETS, "atlas", "%s_%s.webp" % (folder, key)))

    # ---------------- training_yard (one view per level)
    for meta in load_metas("training_yard"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "training_yard", key)
        files = {}
        imgs = []
        for name, fr in meta["frames"].items():
            im = Image.open(os.path.join(ROOT, fr["file"])).convert("RGBA").transpose(FLIP)
            out = save_webp(im, os.path.join(outdir, "main.webp"))
            imgs.append(im)
            files[name] = {"path": rel(out), "angle": 0}
        manifest["training_yard"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox_union(imgs),
            "files": files,
        }
        contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                      160, 1, os.path.join(ASSETS, "atlas", "training_yard_%s.webp" % key))

    # ---------------- army camp / airship (4 propeller frames per level)
    for meta in load_metas("airship"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "airship", key)
        files = {}
        imgs = []
        for name, fr in meta["frames"].items():
            paths = []
            for raw in fr.get("files", [fr["file"]]):
                im = Image.open(os.path.join(ROOT, raw)).convert("RGBA").transpose(FLIP)
                suffix = "_s%d" % len(paths) if len(paths) else ""
                out = save_webp(im, os.path.join(outdir, "main" + suffix + ".webp"))
                imgs.append(im)
                paths.append(rel(out))
            files[name] = {"path": paths[0], "angle": 0,
                           "spin": paths,
                           "spin_step_deg": fr.get("spin_step_deg", 22.5),
                           "spin_count": len(paths)}
        manifest["airship"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox_union(imgs),
            "files": files,
        }
        contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                      160, 1, os.path.join(ASSETS, "atlas", "airship_%s.webp" % key))

    # ---------------- single-frame buildings (hut, rock_thrower)
    for kind, folder in (("masters_house", "masters_house"),):
        for meta in load_metas(kind):
            lvl = meta["level"]
            key = "lvl%02d" % lvl
            outdir = os.path.join(ASSETS, folder, key)
            files = {}
            imgs = []
            for name, fr in meta["frames"].items():
                im = Image.open(os.path.join(ROOT, fr["file"])).convert("RGBA").transpose(FLIP)
                out = save_webp(im, os.path.join(outdir, "main.webp"))
                imgs.append(im)
                files[name] = {"path": rel(out), "angle": 0}
            manifest[kind]["levels"][str(lvl)] = {
                "cell": meta["cell"],
                "px_per_tile": meta["px_per_tile"],
                "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
                "content_bbox": bbox_union(imgs),
                "files": files,
            }
            contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                          160, 1, os.path.join(ASSETS, "atlas", "%s_%s.webp" % (folder, key)))

    # ---------------- units (chibi troops, 5 visual tiers x 8 dirs)
    try:
        import encode_units
        encode_units.ensure(manifest)
    except Exception as exc:            # never break a building re-encode
        print("units skipped:", exc)

    out_manifest = os.path.join(ASSETS, "manifest.json")
    # Сохраняем необязательные дополнительные разделы (destroyed и пр.),
    # которые пишут отдельные энкодеры, чтобы пересборка их не потеряла.
    if os.path.exists(out_manifest):
        try:
            with open(out_manifest, encoding="utf-8") as f:
                old = json.load(f)
            for k in ("destroyed", "holiday_tree"):
                if old.get(k):
                    manifest[k] = old[k]
        except Exception as exc:
            print("keep extra manifest keys skipped:", exc)
    with open(out_manifest, "w") as f:
        json.dump(manifest, f, indent=1)
    nc = sum(len(l["files"]) for l in manifest["yadrostrel"]["levels"].values())
    nf = sum(len(l["frames"]) * 3 for l in manifest["fire"]["levels"].values())
    nw = sum(len(l["files"]) for l in manifest["wall"]["levels"].values())
    print("manifest:", rel(out_manifest))
    print("yadrostrel frames:", nc, "fire frames:", nf, "wall frames:", nw)


if __name__ == "__main__":
    main()
