"""SkyNew gold mine — rebuild of the layout (rock massif at the back, adit + rails + cart in front)."""

import bpy
import math

import template_scene as T

Z = 0.0
ADIT_Y = 0.16


def level_scale(level):
    return 0.755 + 0.038 * (level - 1)     # 0.755 .. 1.10


def level_config(level):
    lv = level
    cfg = {
        "level": lv, "K": level_scale(lv), "tier": 0,
        "rock": "stoneD", "rock_d": "ironD", "rock_l": "stoneM",
        "frame": "wood", "frame_d": "woodD",
        "metal": "iron", "metal_d": "ironD", "metal_l": "ironL",
        "ore": "gold", "ore_l": "goldL", "ore_d": "goldD",
        "glow": "goldL", "crystal": False,
    }
    if lv <= 2:
        pass
    elif lv <= 4:
        cfg.update(tier=1, rock="stoneD", rock_l="stoneM", frame="woodD",
                   frame_d="woodDD", metal="stoneD")
    elif lv <= 6:
        cfg.update(tier=2, rock="ironD", rock_d="iron", rock_l="gunL",
                   frame="gun", frame_d="gunD", metal="steel", metal_l="steelL")
    elif lv <= 8:
        cfg.update(tier=3, rock="stoneD", rock_d="ironD", rock_l="stoneM",
                   frame="woodD", frame_d="woodDD", metal="bronze",
                   metal_d="bronzeD", metal_l="goldL")
    else:
        cfg.update(tier=4, rock="obsidianD", rock_d="obsidian", rock_l="obsidianL",
                   frame="bronzeD", frame_d="bronze", metal="goldD",
                   metal_d="bronzeD", metal_l="goldL", ore_l="goldL",
                   glow="crystalL", crystal=True)
    return cfg


def _rock(parts, cfg, loc, size, rot=0.0, mat=None):
    T.cube(parts, size, loc, rot=(math.radians(6), math.radians(4), rot),
           bevel=0.060, mat=mat or cfg["rock"])


def build_rock(cfg):
    p = []
    # massif: back half only, front stays free for the rails and the cart
    _rock(p, cfg, (0, -0.46, 0.46), (1.74, 1.20, 0.90), 0.08)
    _rock(p, cfg, (-0.12, -0.40, 0.94), (1.22, 0.92, 0.46), -0.14)
    _rock(p, cfg, (-0.76, -0.18, 0.34), (0.48, 0.64, 0.68), -0.22)
    _rock(p, cfg, (0.74, -0.28, 0.30), (0.50, 0.58, 0.60), 0.26)
    _rock(p, cfg, (0.16, -0.34, 1.02), (0.52, 0.54, 0.26), 0.34, mat=cfg["rock_l"])
    # adit: dark recess + stone arch
    T.cube(p, (0.84, 0.58, 0.84), (0, 0.10, 0.42), bevel=0.020, mat="hole")
    T.cyl(p, 0.42, 0.60, (0, 0.10, 0.84), rot=(math.pi / 2, 0, 0), verts=14, mat="hole")
    T.cube(p, (1.14, 0.18, 0.16), (0, 0.34, 0.96), bevel=0.020, mat=cfg["rock_l"])
    T.cube(p, (1.30, 0.34, 0.26), (0, 0.16, 1.06), rot=(math.radians(-18), 0, 0),
           bevel=0.050, mat=cfg["rock"])
    T.ico(p, 0.26, (-0.58, 0.02, 0.30), sub=1, mat=cfg["rock_l"],
          scale=(1.0, 1.2, 0.8))
    for sx in (-1, 1):
        T.cube(p, (0.18, 0.18, 0.88), (sx * 0.52, 0.34, 0.44), bevel=0.016,
               mat=cfg["rock_l"])
    if cfg["crystal"]:
        for i, (cx, cy, cz, h) in enumerate(((-0.52, -0.42, 1.32, 0.30),
                                             (0.44, -0.52, 1.24, 0.24),
                                             (-0.10, -0.66, 1.46, 0.22))):
            T.cone(p, 0.065, 0.0, h, (cx, cy, cz), rot=(0.2 * (i - 1), 0.15, 0),
                   verts=5, mat="crystal")
            T.ico(p, 0.026, (cx, cy, cz + h * 0.5), sub=1, mat="crystalL")
    return T.join(p, "SNM_rock")


def build_frame(cfg):
    p = []
    # timber portal in front of the adit
    for sx in (-1, 1):
        T.cube(p, (0.15, 0.15, 1.02), (sx * 0.48, 0.40, 0.51), bevel=0.014,
               mat=cfg["frame"])
        T.cube(p, (0.19, 0.19, 0.10), (sx * 0.48, 0.40, 1.02), bevel=0.010,
               mat=cfg["frame_d"])
        T.cube(p, (0.46, 0.07, 0.07), (sx * 0.25, 0.42, 0.94), rot=(0, sx * 0.62, 0),
               bevel=0.006, mat=cfg["frame_d"])
    T.cube(p, (1.22, 0.18, 0.16), (0, 0.40, 1.12), bevel=0.016, mat=cfg["frame"])
    T.cube(p, (1.10, 0.12, 0.06), (0, 0.42, 1.22), bevel=0.006, mat=cfg["frame_d"])
    # lantern on the left post
    T.cube(p, (0.10, 0.10, 0.08), (-0.62, 0.44, 1.14), bevel=0.006, mat=cfg["metal_d"])
    T.cube(p, (0.16, 0.16, 0.22), (-0.62, 0.48, 1.00), bevel=0.012, mat=cfg["metal"])
    T.cube(p, (0.11, 0.11, 0.15), (-0.62, 0.52, 1.00), bevel=0.006, mat=cfg["glow"])
    return T.join(p, "SNM_frame")


def build_rails(cfg):
    p = []
    for sx in (-1, 1):
        T.cube(p, (0.06, 1.02, 0.05), (sx * 0.19, 0.62, 0.075), bevel=0.008,
               mat=cfg["metal"])
    for i in range(4):
        T.cube(p, (0.60, 0.10, 0.045), (0, 0.24 + i * 0.24, 0.035), bevel=0.006,
               mat=cfg["frame_d"])
    T.cube(p, (0.54, 0.10, 0.24), (0, 1.10, 0.12), bevel=0.010, mat=cfg["metal_d"])
    return T.join(p, "SNM_rails")


def build_cart(cfg):
    p = []
    x, y, z = 0, 0.70, 0.10
    T.cube(p, (0.60, 0.46, 0.38), (x, y, z + 0.22), bevel=0.030, mat=cfg["frame"])
    T.cube(p, (0.64, 0.50, 0.05), (x, y, z + 0.425), bevel=0.010, mat=cfg["metal_d"])
    T.cube(p, (0.50, 0.36, 0.04), (x, y, z + 0.43), bevel=0.006, mat="hole")
    for sx in (-1, 1):
        for sy in (-1, 1):
            T.cyl(p, 0.080, 0.05, (x + sx * 0.24, y + sy * 0.15, z + 0.06),
                  rot=(0, math.pi / 2, 0), verts=10, mat=cfg["metal_d"])
    return T.join(p, "SNM_cart")


def build_ore(cfg, fill):
    p = []
    fill = max(0.0, min(1.0, fill))
    if fill > 0.02:
        # ore heaped in the cart
        n = int(2 + 8 * fill)
        for i in range(n):
            a = i * 2.399
            r = 0.05 + 0.20 * math.sqrt(_rnd(i * 7 + 1)) * fill
            x = math.cos(a) * r
            y = 0.70 + math.sin(a) * r * 0.75
            z = 0.47 + 0.06 * _rnd(i * 5)
            T.ico(p, 0.052 + 0.030 * _rnd(i * 3), (x, y, z), sub=1,
                  mat=cfg["ore"] if i % 3 else cfg["ore_l"])
        # stockpile on the ground, left of the tracks
        pile = 0.12 + 0.34 * fill
        T.ico(p, 1.0, (-0.72, 0.56, pile * 0.26), sub=2,
              scale=(0.30 + 0.20 * fill, 0.24 + 0.14 * fill, pile * 0.42), mat=cfg["ore_d"])
        n2 = int(3 + 10 * fill)
        for i in range(n2):
            a = i * 2.1
            r = 0.05 + 0.28 * _rnd(i * 11 + 2) * (0.4 + fill)
            T.ico(p, 0.042 + 0.026 * _rnd(i * 13), (-0.72 + math.cos(a) * r,
                                                   0.56 + math.sin(a) * r * 0.8,
                                                   pile * 0.80 + 0.05 * _rnd(i * 17)),
                  sub=1, mat=cfg["ore"] if i % 2 else cfg["ore_l"])
    else:
        # grey spoil only
        for i in range(4):
            a = i * 1.7 + 0.4
            T.ico(p, 0.055, (-0.70 + math.cos(a) * 0.20, 0.56 + math.sin(a) * 0.16, 0.05),
                  sub=1, mat=cfg["rock_l"])
    if not p:
        return None
    return T.join(p, "SNM_ore")


def _rnd(seed):
    x = math.sin(seed * 12.9898 + 78.233) * 43758.5453
    return x - math.floor(x)


def build(level, fill, coll):
    cfg = level_config(level)
    T.build_materials([
        "wood", "woodL", "woodD", "woodDD", "iron", "ironD", "ironL",
        "steel", "steelD", "steelL", "gun", "gunD", "gunL",
        "gold", "goldL", "goldD", "bronze", "bronzeD",
        "stone", "stoneM", "stoneD", "stoneL",
        "obsidian", "obsidianD", "obsidianL", "crystal", "crystalD", "crystalL",
        "hole",
    ])
    T.MAT["crystal"] = T.toon("crystal", bands=(0.86, 1.02, 1.30), stops=(0.24, 0.55))
    T.MAT["crystalL"] = T.flat("crystalL")
    T.MAT["hole"] = T.flat("hole")
    T.MAT["gold"] = T.toon("gold", bands=(0.72, 0.88, 1.02), stops=(0.26, 0.56))

    rock = build_rock(cfg)
    frame = build_frame(cfg)
    rails = build_rails(cfg)
    cart = build_cart(cfg)
    ore = build_ore(cfg, fill)

    for ob in (rock, frame, rails, cart):
        T.origin_to_world(ob)
    if ore:
        T.origin_to_world(ore)

    root = bpy.data.objects.new("SNM_root", None)
    coll.objects.link(root)
    for ob in [rock, frame, rails, cart] + ([ore] if ore else []):
        ob.parent = root
        T.outline_of(coll, ob, 0.030).parent = root
    root.scale = (cfg["K"], cfg["K"], cfg["K"])
    root.rotation_euler = (0, 0, math.radians(-90))
    return {"root": root, "K": cfg["K"], "cfg": cfg, "has_ore": bool(ore)}
