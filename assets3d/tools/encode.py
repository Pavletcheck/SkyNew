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
        "cannon": {"footprint": [3, 3], "angles": [i * 22.5 for i in range(16)],
                   "levels": {}},
        "fire": {"note": "muzzle-centred overlay, draw centred on the cannon's muzzle px",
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
        "archer_tower": {"footprint": [3, 3], "angles": [i * 22.5 for i in range(16)],
                         "levels": {}},
        "gold_storage": {"footprint": [3, 3], "fills": [0, 0.25, 0.5, 0.75, 1.0],
                         "levels": {}},
        "townhall": {"footprint": [4, 4], "levels": {}},
        "gold_mine": {"footprint": [3, 3], "fills": [0, 0.25, 0.5, 0.75, 1.0],
                      "levels": {}},
        "elixir_collector": {"footprint": [3, 3], "fills": [0, 0.25, 0.5, 0.75, 1.0],
                             "levels": {}},
        "builder_hut": {"footprint": [2, 2], "levels": {}},
        "mortar": {"footprint": [3, 3], "angles": [i * 22.5 for i in range(16)],
                       "levels": {}},
        "barracks": {"footprint": [3, 3], "levels": {}},
        "air_defense": {"footprint": [3, 3], "angles": [i * 45.0 for i in range(8)],
                        "levels": {}},
        "air_sweeper": {"footprint": [3, 3], "levels": {}},
        "hidden_tesla": {"footprint": [2, 2], "levels": {}},
        "bomb_tower": {"footprint": [3, 3], "levels": {}},
        "xbow": {"footprint": [3, 3], "angles": [i * 22.5 for i in range(16)],
                 "levels": {}},
        "inferno_tower": {"footprint": [2, 2], "angles": [i * 45.0 for i in range(8)],
                          "levels": {}},
        "clan_castle": {"footprint": [4, 4], "levels": {}},
        "wizard_tower": {"footprint": [3, 3], "levels": {}},
        "army_camp": {"footprint": [4, 4], "levels": {}},
        "elixir_storage": {"footprint": [3, 3], "fills": [0, 0.25, 0.5, 0.75, 1.0],
                           "levels": {}},
        "dark_storage": {"footprint": [3, 3], "fills": [0, 0.25, 0.5, 0.75, 1.0],
                         "levels": {}},
        "dark_drill": {"footprint": [3, 3], "fills": [0, 0.25, 0.5, 0.75, 1.0],
                       "levels": {}},
        "laboratory": {"footprint": [3, 3], "levels": {}},
        "spell_factory": {"footprint": [3, 3], "levels": {}},
        "dark_spell_factory": {"footprint": [3, 3], "levels": {}},
        "dark_barracks": {"footprint": [3, 3], "levels": {}},
        "hero_altar": {"footprint": [3, 3], "levels": {}},
    }
    WALL_ORDER = list(manifest["wall"]["forms"])

    # ---------------- cannon
    sheets = {}
    for meta in load_metas("cannon"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "cannon", key)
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
        manifest["cannon"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox,
            "files": files,
        }
        sheets[lvl] = contact_sheet(
            [os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
            128, 4, os.path.join(ASSETS, "atlas", "cannon_%s.webp" % key))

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

    # ---------------- archer tower
    for meta in load_metas("archer"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "archer_tower", key)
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
        manifest["archer_tower"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox_union(imgs),
            "files": files,
        }
        contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                      128, 4, os.path.join(ASSETS, "atlas", "archer_%s.webp" % key))

    # ---------------- gold storage
    for meta in load_metas("storage"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "gold_storage", key)
        files = {}
        imgs = []
        for fname, fr in meta["frames"].items():
            im = Image.open(os.path.join(ROOT, fr["file"])).convert("RGBA").transpose(FLIP)
            out = save_webp(im, os.path.join(outdir, fname + ".webp"))
            imgs.append(im)
            files[fname] = {"path": rel(out), "fill": fr["fill"]}
        manifest["gold_storage"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox_union(imgs),
            "files": files,
        }
        contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                      160, 5, os.path.join(ASSETS, "atlas", "storage_%s.webp" % key))

    # ---------------- citadel (townhall)
    for meta in load_metas("citadel"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "townhall", key)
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
        manifest["townhall"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox_union(imgs),
            "files": files,
        }
        contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                      160, 1, os.path.join(ASSETS, "atlas", "townhall_%s.webp" % key))

    # ---------------- mortar (16 turret angles)
    for meta in load_metas("mortar"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "mortar", key)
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
        manifest["mortar"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox_union(imgs),
            "files": files,
        }
        contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                      128, 4, os.path.join(ASSETS, "atlas", "mortar_%s.webp" % key))

    # ---------------- gold mine / elixir collector (fill-driven)

    for kind, folder in (("gold_mine", "gold_mine"), ("elixir_collector", "elixir_collector"),
                         ("elixir_storage", "elixir_storage"),
                         ("dark_storage", "dark_storage"),
                         ("dark_drill", "dark_drill")):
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
    for meta in load_metas("air_defense"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "air_defense", key)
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
        manifest["air_defense"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox_union(imgs),
            "files": files,
        }
        contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                      128, 4, os.path.join(ASSETS, "atlas", "air_defense_%s.webp" % key))

    # ---------------- air sweeper (4 propeller frames)
    for meta in load_metas("air_sweeper"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "air_sweeper", key)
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
        manifest["air_sweeper"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox_union(imgs),
            "files": files,
        }
        contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                      160, 1, os.path.join(ASSETS, "atlas", "air_sweeper_%s.webp" % key))

    # ---------------- xbow (16 angles) and inferno (8 angles, beam)
    for kind, folder, key_name in (("xbow", "xbow", "muzzle"),
                                   ("inferno_tower", "inferno_tower", "beam")):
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

    # ---------------- hidden tesla (deployed + hidden) and bomb tower
    for kind, folder in (("hidden_tesla", "hidden_tesla"), ("bomb_tower", "bomb_tower")):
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

    # ---------------- one view per level (clan castle, wizard tower, workshop...)
    for kind, folder in (("clan_castle", "clan_castle"), ("wizard_tower", "wizard_tower"),
                         ("laboratory", "laboratory"),
                         ("spell_factory", "spell_factory"),
                         ("dark_spell_factory", "dark_spell_factory"),
                         ("dark_barracks", "dark_barracks"),
                         ("hero_altar", "hero_altar")):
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

    # ---------------- barracks (one view per level)
    for meta in load_metas("barracks"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "barracks", key)
        files = {}
        imgs = []
        for name, fr in meta["frames"].items():
            im = Image.open(os.path.join(ROOT, fr["file"])).convert("RGBA").transpose(FLIP)
            out = save_webp(im, os.path.join(outdir, "main.webp"))
            imgs.append(im)
            files[name] = {"path": rel(out), "angle": 0}
        manifest["barracks"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox_union(imgs),
            "files": files,
        }
        contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                      160, 1, os.path.join(ASSETS, "atlas", "barracks_%s.webp" % key))

    # ---------------- army camp / airship (4 propeller frames per level)
    for meta in load_metas("army_camp"):
        lvl = meta["level"]
        key = "lvl%02d" % lvl
        outdir = os.path.join(ASSETS, "army_camp", key)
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
        manifest["army_camp"]["levels"][str(lvl)] = {
            "cell": meta["cell"],
            "px_per_tile": meta["px_per_tile"],
            "anchor": [round(meta["cell"] - meta["anchor"][0], 2), meta["anchor"][1]],
            "content_bbox": bbox_union(imgs),
            "files": files,
        }
        contact_sheet([os.path.join(ROOT, files[k]["path"]) for k in sorted(files)],
                      160, 1, os.path.join(ASSETS, "atlas", "army_camp_%s.webp" % key))

    # ---------------- single-frame buildings (hut, mortar)
    for kind, folder in (("builder_hut", "builder_hut"),):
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
            for k in ("destroyed",):
                if old.get(k):
                    manifest[k] = old[k]
        except Exception as exc:
            print("keep extra manifest keys skipped:", exc)
    with open(out_manifest, "w") as f:
        json.dump(manifest, f, indent=1)
    nc = sum(len(l["files"]) for l in manifest["cannon"]["levels"].values())
    nf = sum(len(l["frames"]) * 3 for l in manifest["fire"]["levels"].values())
    nw = sum(len(l["files"]) for l in manifest["wall"]["levels"].values())
    print("manifest:", rel(out_manifest))
    print("cannon frames:", nc, "fire frames:", nf, "wall frames:", nw)


if __name__ == "__main__":
    main()
