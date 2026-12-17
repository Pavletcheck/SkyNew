"""
SkyNew destroyed-state models — универсальный генератор низких обломков.

Любое здание после разрушения превращается в плоскую проходимую кучу мусора
внутри своего футпринта: камни, доски, черепица, балки, гарь/пыль. Высота
~0.25 тайла (1×1 — ещё ниже), вертикальных стен/крыши/корпуса нет.

Материал зависит от уровня:
    1–2 дерево+камень, 3–4 камень, 5–6 железо/сталь,
    7–8 золото/бронза, 9–10 обсидиан+кристалл.

Камера/якорь/px_per_tile — как у обычных спрайтов (см. TYPES), поэтому спрайт
встаёт на место здания. Пилотные yadrostrel/citadel/gold_vein/wall тоже проходят
через этот генератор.

    import destroyed_model as D
    info = D.build("yadrostrel", 1, coll)
"""

import bpy
import math
import random
from mathutils import Vector

import template_scene as T

# ---------------------------------------------------------------- palette
EXTRA_HEX = {
    "char": "#4a3e39", "charL": "#6a574f", "charD": "#2c2528",
    "ash": "#7a746f", "ashL": "#9c968f", "ashD": "#56514d",
    "rust": "#8a4a30", "dust": "#7a7266", "dustD": "#5e574d",
    "scorch": "#2b2320", "roofBurnt": "#7d4b3c",
}
for _k, _v in EXTRA_HEX.items():
    T.HEX[_k] = _v

ALL_MATS = [
    "wood", "woodL", "woodD", "woodDD",
    "iron", "ironD", "ironL", "steel", "steelD", "steelL",
    "gun", "gunD", "gunL", "bronze", "bronzeD",
    "gold", "goldL", "goldD",
    "stone", "stoneD", "stoneM", "stoneL",
    "obsidian", "obsidianD", "obsidianL",
    "crystal", "crystalD", "crystalL",
    "elixir", "elixirL", "elixirD",
    "dark_elixir", "dark_elixirL", "dark_elixirD",
    "char", "charL", "charD", "ash", "ashL", "ashD", "rust",
]


def ensure_materials():
    T.build_materials(ALL_MATS)
    T.MAT["char"] = T.toon("char", bands=(0.52, 0.70, 1.0), stops=(0.25, 0.55))
    T.MAT["charL"] = T.toon("charL", bands=(0.55, 0.74, 1.0), stops=(0.25, 0.55))
    T.MAT["charD"] = T.toon("charD", bands=(0.55, 0.72, 1.0), stops=(0.25, 0.55))
    T.MAT["ash"] = T.toon("ash", bands=(0.60, 0.80, 1.0), stops=(0.26, 0.56))
    T.MAT["ashL"] = T.toon("ashL", bands=(0.62, 0.82, 1.0), stops=(0.26, 0.56))
    T.MAT["ashD"] = T.toon("ashD", bands=(0.58, 0.78, 1.0), stops=(0.26, 0.56))
    T.MAT["rust"] = T.toon("rust", bands=(0.58, 0.78, 1.0), stops=(0.26, 0.56))
    T.MAT["rb_dust"] = T.flat_alpha("dustD", 0.15, name="rb_dust")
    T.MAT["rb_scorch"] = T.flat_alpha("scorch", 0.38, name="rb_scorch")


def _mat(color):
    """Palette key, HEX string or material name -> material (created on demand)."""
    if hasattr(color, "name") and hasattr(color, "use_nodes"):
        return color
    if color in T.MAT:
        return T.MAT[color]
    if color in T.HEX:
        T.MAT[color] = T.toon(color)
        return T.MAT[color]
    if isinstance(color, str) and color.startswith("#"):
        name = "rb_" + color.strip("#").lower()
        T.MAT[name] = T.toon(color, name=name)
        return T.MAT[name]
    return T.MAT["stoneD"]


# ---------------------------------------------------------------- config
# cell, target, footprint, frames. Камеры 1:1 с build.py.
TYPES = {
    "yadrostrel":            {"cell": 512, "target": (0, 0, 0.62),  "fp": (3, 3), "frames": "angle"},
    "wall":              {"cell": 256, "target": (0, 0, 0.62),  "fp": (1, 1), "frames": "main"},
    "arbalest_tower":      {"cell": 640, "target": (0, 0, 1.35),  "fp": (3, 3), "frames": "main"},
    "gold_barn":      {"cell": 512, "target": (0, 0, 0.62),  "fp": (3, 3), "frames": "main"},
    "citadel":          {"cell": 768, "target": (0, 0, 1.50),  "fp": (4, 4), "frames": "main"},
    "gold_vein":         {"cell": 512, "target": (0, 0, 0.62),  "fp": (3, 3), "frames": "main"},
    "cloud_catcher":  {"cell": 512, "target": (0, 0, 1.585), "fp": (3, 3), "frames": "main"},
    "masters_house":       {"cell": 512, "target": (0, 0, 0.62),  "fp": (2, 2), "frames": "main"},
    "rock_thrower":            {"cell": 512, "target": (0, 0, 0.62),  "fp": (3, 3), "frames": "main"},
    "training_yard":          {"cell": 512, "target": (0, 0, 0.62),  "fp": (3, 3), "frames": "main"},
    "sky_shield":       {"cell": 512, "target": (0, 0, 0.95),  "fp": (3, 3), "frames": "main"},
    "windmill":       {"cell": 768, "target": (0, 0, 1.90),  "fp": (3, 3), "frames": "main"},
    "lightning_rod":      {"cell": 512, "target": (0, 0, 0.95),  "fp": (2, 2), "frames": "main"},
    "bomb_thrower":        {"cell": 512, "target": (0, 0, 0.62),  "fp": (3, 3), "frames": "main"},
    "ballista":              {"cell": 512, "target": (0, 0, 0.62),  "fp": (3, 3), "frames": "main"},
    "sun_lighthouse":     {"cell": 768, "target": (0, 0, 1.55),  "fp": (2, 2), "frames": "main"},
    "sky_fortress":       {"cell": 768, "target": (0, 0, 1.10),  "fp": (4, 4), "frames": "main"},
    "charodey_tower":      {"cell": 640, "target": (0, 0, 1.95),  "fp": (3, 3), "frames": "main"},
    "airship":         {"cell": 768, "target": (0, 0, 1.75),  "fp": (4, 4), "frames": "main"},
    "ether_storage":    {"cell": 512, "target": (0, 0, 1.02),  "fp": (3, 3), "frames": "main"},
    "mrak_storage":      {"cell": 512, "target": (0, 0, 0.86),  "fp": (3, 3), "frames": "main"},
    "deep_drill":        {"cell": 512, "target": (0, 0, 0.95),  "fp": (3, 3), "frames": "main"},
    "troop_workshop":        {"cell": 512, "target": (0, 0, 0.66),  "fp": (3, 3), "frames": "main"},
    "spell_cauldron":     {"cell": 512, "target": (0, 0, 0.88),  "fp": (3, 3), "frames": "main"},
    "dark_cauldron":{"cell": 512, "target": (0, 0, 0.88),  "fp": (3, 3), "frames": "main"},
    "lair":     {"cell": 512, "target": (0, 0, 0.66),  "fp": (3, 3), "frames": "main"},
    "heroes_hall":        {"cell": 512, "target": (0, 0, 0.96),  "fp": (3, 3), "frames": "main"},
}

# радиус/высота кучи по футпринту (мировые единицы; 1 тайл ≈ 1.414)
RADIUS = {1: 0.34, 2: 0.85, 3: 1.30, 4: 1.65}
HEIGHT = {1: 0.16, 2: 0.30, 3: 0.40, 4: 0.44}

# палитра по визуальному тиру (уровни 1–2, 3–4, 5–6, 7–8, 9–10)
TIERS = [
    {"stone": ("stoneD", "stoneM", "stone", "ash"),
     "wood": ("wood", "woodD", "woodDD"),
     "metal": ("iron", "ironD", "bronze"),
     "tile": ("#b54836", "#8a3324", "#c2593f")},
    {"stone": ("stoneD", "stoneM", "stoneL", "ashD"),
     "wood": ("woodD", "woodDD"),
     "metal": ("ironD", "stoneD", "iron"),
     "tile": ("#9c3f2e", "#b54836", "#8a3324")},
    {"stone": ("stoneD", "stoneM", "steelD"),
     "wood": ("woodDD", "charL"),
     "metal": ("iron", "ironD", "steel", "steelD", "gun"),
     "tile": ("#6b5a52", "#8a4a30", "#5a6274")},
    {"stone": ("stoneM", "stoneD", "bronzeD"),
     "wood": ("woodDD", "char"),
     "metal": ("gold", "goldD", "bronze", "bronzeD"),
     "tile": ("#c48f1c", "#f6c945", "#8a3324")},
    {"stone": ("obsidian", "obsidianD", "obsidianL"),
     "wood": ("char", "charD"),
     "metal": ("gold", "goldD", "crystalD", "crystal"),
     "tile": ("#f6c945", "#c48f1c", "#3a2566")},
]

# характерный цвет здания для мелких фрагментов
ACCENT = {
    "yadrostrel": "#b07a3c", "wall": "#c9874a", "arbalest_tower": "#b54836",
    "gold_barn": "#f6c945", "citadel": "#b54836", "gold_vein": "#f6c945",
    "cloud_catcher": "#3FB8FF", "masters_house": "#c9874a",
    "rock_thrower": "#5a6274", "training_yard": "#b54836", "sky_shield": "#79e8ff",
    "windmill": "#7d8899", "lightning_rod": "#79e8ff",
    "bomb_thrower": "#5a6274", "ballista": "#b07a3c", "sun_lighthouse": "#ff8a2b",
    "sky_fortress": "#8a3324", "charodey_tower": "#5b8fe8",
    "airship": "#b54836", "ether_storage": "#3FB8FF",
    "mrak_storage": "#8c3fc0", "deep_drill": "#8c3fc0",
    "troop_workshop": "#5b8fe8", "spell_cauldron": "#7fbf5a",
    "dark_cauldron": "#8c3fc0", "lair": "#8c3fc0",
    "heroes_hall": "#f6c945",
}

STYLES = {
    "citadel": {"tiles", "cloth"},
    "sky_fortress": {"tiles", "cloth"},
    "training_yard": {"tiles", "cloth"},
    "masters_house": {"tiles"},
    "arbalest_tower": {"tiles"},
    "charodey_tower": {"tiles", "crystal"},
    "gold_barn": {"coins"},
    "gold_vein": {"coins"},
    "cloud_catcher": {"elixir_glass", "gears"},
    "ether_storage": {"elixir_glass", "gears"},
    "mrak_storage": {"dark", "gears"},
    "deep_drill": {"dark", "gears"},
    "sky_shield": {"crystal"},
    "lightning_rod": {"crystal"},
    "sun_lighthouse": {"crystal"},
    "spell_cauldron": {"crystal", "gears"},
    "dark_cauldron": {"dark", "crystal", "gears"},
    "troop_workshop": {"gears", "crystal"},
    "lair": {"dark", "bones"},
    "airship": {"cloth", "wreck"},
    "windmill": {"rotor", "gears"},
    "heroes_hall": {"cloth", "crystal"},
}


# ---------------------------------------------------------------- rubble
class Rubble:
    """Низкая куча: solid-части с обводкой + плоские пятна гари/пыли без неё."""

    def __init__(self, coll, seed, radius, height):
        self.coll = coll
        self.rng = random.Random(seed)
        self.radius = radius
        self.height = height
        self.solid = []
        self.decal = []

    # ---- placement
    def point(self, rmax=None, rmin=0.0, bias=1.0):
        rmax = (1.0 if rmax is None else rmax) * self.radius
        rmin = rmin * self.radius
        a = self.rng.uniform(0.0, math.tau)
        u = self.rng.uniform(0.0, 1.0) ** bias
        r = rmin + (rmax - rmin) * u
        return math.cos(a) * r, math.sin(a) * r

    def ground_z(self, x, y):
        r = math.hypot(x, y) / max(0.001, self.radius)
        return 0.02 + self.height * 0.28 * max(0.0, 1.0 - r) ** 1.5

    # ---- solid pieces
    def stone(self, x, y, r, z=None, mat=None, squash=0.62):
        mats = mat or self.rng.choice(("stoneD", "stoneM", "ash", "ashL", "ashD"))
        if z is None:
            z = self.ground_z(x, y)
        T.ico(self.solid, r, (x, y, z), sub=1, mat=_mat(mats),
              scale=(self.rng.uniform(0.85, 1.3), self.rng.uniform(0.75, 1.15),
                     squash * self.rng.uniform(0.7, 1.1)))

    def block(self, x, y, z, size, rot=(0, 0, 0), mat="stoneD", bevel=0.012):
        T.cube(self.solid, size, (x, y, z), rot=rot, bevel=bevel, mat=_mat(mat))

    def plank(self, x, y, z, size, rot=(0, 0, 0), mat="woodD"):
        T.cube(self.solid, size, (x, y, z), rot=rot, bevel=0.008, mat=_mat(mat))

    def tile(self, x, y, z, size, rot=(0, 0, 0), mat="#b54836"):
        T.cube(self.solid, size, (x, y, z), rot=rot, bevel=0.006, mat=_mat(mat))

    def shard(self, x, y, z, r, h, rot=(0, 0, 0), mat="crystal"):
        T.cone(self.solid, r, 0.0, h, (x, y, z), rot=rot, verts=5, mat=_mat(mat))

    def ring(self, x, y, z, R, r=0.030, rot=(0, 0, 0), mat="ironD"):
        T.torus(self.solid, R, r, (x, y, z), rot=rot, maj=20, mino=6, mat=_mat(mat))

    def coin(self, x, y, z, r=0.030, mat="gold"):
        T.cyl(self.solid, r, 0.012, (x, y, z), verts=10, mat=_mat(mat),
              bevel=0.003)

    def cloth(self, x, y, z, size, rot=(0, 0, 0), mat="#b54836"):
        T.cube(self.solid, size, (x, y, z), rot=rot, bevel=0.006, mat=_mat(mat))

    def gear(self, x, y, z, R=0.050, mat="ironD"):
        T.torus(self.solid, R, 0.015, (x, y, z), rot=(0, 0, self.rng.uniform(0, 3.14)),
                maj=12, mino=5, mat=_mat(mat))

    def bone(self, x, y, z, length=0.16, r=0.018, ang=0.0):
        T.cyl(self.solid, r, length, (x, y, z), rot=(math.pi / 2, 0, ang),
              verts=8, mat=_mat("stoneL"), bevel=0.004)

    # ---- decals
    def dust(self, x, y, r, sx=1.0, sy=0.7, z=0.006):
        T.ico(self.decal, r, (x, y, z), sub=2, mat=T.MAT["rb_dust"],
              scale=(sx, sy, 0.008))

    def scorch(self, x, y, r, sx=1.0, sy=0.7, z=0.008):
        T.ico(self.decal, r, (x, y, z), sub=2, mat=T.MAT["rb_scorch"],
              scale=(sx, sy, 0.008))

    # ---- finish
    def finish(self):
        root = bpy.data.objects.new("SND_root", None)
        self.coll.objects.link(root)
        if self.solid:
            ob = T.join(self.solid, "SND_rubble")
            T.origin_to_world(ob)
            ob.parent = root
            T.outline_of(self.coll, ob, 0.016).parent = root
        if self.decal:
            ob = T.join(self.decal, "SND_dust")
            T.origin_to_world(ob)
            ob.parent = root
        return root


def _seed(kind, level):
    s = 7919
    for i, ch in enumerate(kind):
        s = (s * 131 + ord(ch) * (i + 3)) & 0x7fffffff
    return s ^ (level * 104729)


def _tier(level):
    return 0 if level <= 2 else 1 if level <= 4 else 2 if level <= 6 else 3 if level <= 8 else 4


# ---------------------------------------------------------------- generic builder
def _build_generic(kind, level, coll):
    cfg = TYPES[kind]
    fw, fh = cfg["fp"]
    area = fw * fh
    rf = min(fw, fh)
    rng = random.Random(_seed(kind, level))
    tier = _tier(level)
    pal = TIERS[tier]
    accent = ACCENT.get(kind, "#b54836")
    styles = STYLES.get(kind, set())

    r = Rubble(coll, _seed(kind, level), RADIUS[rf], HEIGHT[rf])

    # пыль и гарь
    r.dust(0.0, 0.0, r.radius * 0.50 if rf > 1 else 0.16, sx=1.1, sy=0.7)
    if rf > 1:
        for _ in range(2 if rf <= 3 else 3):
            x, y = r.point(0.6, 0.0, bias=1.5)
            r.dust(x, y, rng.uniform(0.18, 0.34), sx=1.2, sy=0.75)
    r.scorch(0.0, 0.0, r.radius * 0.55, sx=1.15, sy=0.8)
    x, y = r.point(0.6, 0.0, bias=1.2)
    r.scorch(x, y, r.radius * 0.28, sx=1.0, sy=0.7)

    # низкая подушка из битого камня (несколько перекрывающихся кусков)
    r.stone(0.0, 0.0, r.radius * 0.40, z=0.012,
            mat="ashD", squash=0.18)
    for _ in range(2):
        x, y = r.point(0.30, 0.0)
        r.stone(x, y, r.radius * rng.uniform(0.22, 0.30),
                z=rng.uniform(0.02, 0.05),
                mat=rng.choice(pal["stone"]), squash=0.26)
    for _ in range(6 + area):
        x, y = r.point(0.42, 0.0)
        r.stone(x, y, rng.uniform(0.05, 0.10), z=0.10 + rng.uniform(0.0, 0.09),
                mat=rng.choice(pal["stone"]), squash=0.8)

    # крупная кладка
    for _ in range(max(3, int(3 + area * 0.55))):
        x, y = r.point(0.72, 0.05)
        z = r.ground_z(x, y) + rng.uniform(0.03, 0.09)
        r.block(x, y, z,
                (rng.uniform(0.16, 0.30), rng.uniform(0.13, 0.24),
                 rng.uniform(0.07, 0.13)),
                rot=(rng.uniform(-10, 10), rng.uniform(-10, 10), rng.uniform(0, 180)),
                mat=rng.choice(pal["stone"]))

    # доски и щепа
    for _ in range(max(4, int(4 + area * 0.7))):
        x, y = r.point(0.95, 0.1)
        r.plank(x, y, r.ground_z(x, y) + 0.03,
                (rng.uniform(0.18, 0.40), rng.uniform(0.05, 0.12),
                 rng.uniform(0.025, 0.045)),
                rot=(rng.uniform(-6, 6), rng.uniform(-6, 6), rng.uniform(0, 180)),
                mat=rng.choice(pal["wood"]))
    # обугленные балки
    for _ in range(3 if rf <= 2 else 4):
        x, y = r.point(0.62, 0.05)
        r.plank(x, y, 0.09 + rng.uniform(0.0, 0.05),
                (rng.uniform(0.26, 0.46), rng.uniform(0.06, 0.11), 0.06),
                rot=(rng.uniform(-5, 5), rng.uniform(-7, 7), rng.uniform(0, 180)),
                mat=rng.choice(("char", "charL", "charD")))

    # камни/щебень
    for _ in range(10 + area * 2):
        x, y = r.point(1.0, 0.05, bias=1.2)
        r.stone(x, y, rng.uniform(0.030, 0.095), mat=rng.choice(pal["stone"]))

    # черепица/кровля
    if "tiles" in styles:
        n = min(18, 4 + area)
        for i in range(n):
            x, y = r.point(1.0, 0.1, bias=1.15)
            z = r.ground_z(x, y) + 0.018
            mat = rng.choice((pal["tile"][0], pal["tile"][1], pal["tile"][2]))
            if i < 2:
                mat = accent
            r.tile(x, y, z, (rng.uniform(0.10, 0.20), rng.uniform(0.08, 0.16),
                             rng.uniform(0.015, 0.028)),
                   rot=(rng.uniform(-8, 8), rng.uniform(-8, 8), rng.uniform(0, 180)),
                   mat=mat)
    # монеты/руда
    if "coins" in styles:
        for _ in range(10):
            x, y = r.point(0.95, 0.0)
            r.coin(x, y, r.ground_z(x, y) + 0.02,
                   rng.uniform(0.022, 0.040), mat=rng.choice(("gold", "goldL", "goldD")))
    # эфирные/тёмные осколки
    if "elixir_glass" in styles:
        for _ in range(7):
            x, y = r.point(0.9, 0.0)
            r.shard(x, y, 0.04, rng.uniform(0.025, 0.045), rng.uniform(0.07, 0.13),
                    rot=(rng.uniform(1.1, 1.5), 0, rng.uniform(0, 6.28)),
                    mat=rng.choice(("elixir", "elixirL", "elixirD")))
    if "dark" in styles:
        for _ in range(6):
            x, y = r.point(0.9, 0.0)
            r.shard(x, y, 0.04, rng.uniform(0.025, 0.045), rng.uniform(0.07, 0.13),
                    rot=(rng.uniform(1.1, 1.5), 0, rng.uniform(0, 6.28)),
                    mat=rng.choice(("dark_elixir", "dark_elixirL", "dark_elixirD")))
    # кристаллы
    if "crystal" in styles:
        n = 2 + (1 if tier >= 3 else 0) + (1 if tier >= 4 else 0)
        for _ in range(n):
            x, y = r.point(0.8, 0.0)
            r.shard(x, y, 0.04, rng.uniform(0.030, 0.055), rng.uniform(0.08, 0.15),
                    rot=(rng.uniform(1.1, 1.5), 0, rng.uniform(0, 6.28)),
                    mat=rng.choice(("crystal", "crystalD", "crystalL")))
    # ткань/знамёна
    if "cloth" in styles:
        for _ in range(4):
            x, y = r.point(0.95, 0.0)
            r.cloth(x, y, r.ground_z(x, y) + 0.025,
                    (rng.uniform(0.20, 0.34), rng.uniform(0.12, 0.22), 0.025),
                    rot=(rng.uniform(-4, 4), rng.uniform(-4, 4), rng.uniform(0, 180)),
                    mat=rng.choice((accent, "redD", "woodD")))
    # шестерни/кольца
    if "gears" in styles:
        for _ in range(3):
            x, y = r.point(0.8, 0.0)
            r.gear(x, y, 0.025, rng.uniform(0.040, 0.065),
                   mat=rng.choice(pal["metal"]))
    # кости (без крови, просто светлые обломки)
    if "bones" in styles:
        for _ in range(4):
            x, y = r.point(0.85, 0.0)
            r.bone(x, y, 0.03, rng.uniform(0.10, 0.20), 0.016,
                   rng.uniform(0, 3.14))
    # лопасти ловца
    if "rotor" in styles:
        for _ in range(3):
            x, y = r.point(0.9, 0.0)
            r.plank(x, y, 0.035, (rng.uniform(0.36, 0.52), 0.045, 0.020),
                    rot=(0, 0, rng.uniform(0, 3.14)), mat=rng.choice(("gun", "steelD")))
    # упавшая оболочка дирижабля/крупные панели
    if "wreck" in styles:
        x, y = r.point(0.55, 0.0)
        r.cloth(x, y, 0.035, (rng.uniform(0.50, 0.75), rng.uniform(0.35, 0.55), 0.035),
                rot=(rng.uniform(-3, 3), rng.uniform(-3, 3), rng.uniform(0, 180)),
                mat=accent)
        for _ in range(2):
            x, y = r.point(0.7, 0.0)
            r.plank(x, y, 0.05, (rng.uniform(0.30, 0.45), 0.05, 0.035),
                    rot=(rng.uniform(-4, 4), rng.uniform(-4, 4), rng.uniform(0, 180)),
                    mat="charL")

    # мелкий характерный цвет поверх
    for _ in range(4 if rf >= 3 else 2):
        x, y = r.point(0.85, 0.0)
        r.stone(x, y, rng.uniform(0.020, 0.035), z=0.05,
                mat=accent, squash=0.8)

    return r.finish()


def build(kind, level, coll, seed=None):
    ensure_materials()
    if kind not in TYPES:
        raise KeyError("unknown destroyed type: %s" % kind)
    root = _build_generic(kind, level, coll)
    return {"root": root, "rig": root, "K": 1.0}
