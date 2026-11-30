"""
SkyNew builder hut — 2x2, single level, one frame.

Small timber workshop: plank walls, gable roof, door, window, a sign board with
a hammer, a barrel, a crate and a ladder. No pad (grass is drawn by the game).

Usage: hut_model.build(coll)
"""

import bpy
import math

import template_scene as T

WALL_H = 0.86


def build(coll):
    T.build_materials([
        "wood", "woodL", "woodD", "woodDD", "iron", "ironD", "ironL",
        "steel", "steelL", "gold", "goldD", "goldL", "stoneD", "stoneM",
        "crystal", "crystalL", "hole",
    ])
    T.MAT["hole"] = T.flat("hole")
    p = []

    # plank walls
    T.cube(p, (1.34, 1.10, WALL_H), (0, 0, WALL_H / 2 + 0.02), bevel=0.020,
           mat="wood")
    for gz in (0.20, 0.40, 0.58):
        T.cube(p, (1.36, 1.12, 0.022), (0, 0, gz), bevel=0.004, mat="woodD")
    # corner posts
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        T.cube(p, (0.10, 0.10, WALL_H + 0.06), (sx * 0.65, sy * 0.53, WALL_H / 2),
               bevel=0.010, mat="woodD")
    # door on +Y
    T.cube(p, (0.30, 0.06, 0.50), (0.24, 0.57, 0.27), bevel=0.010, mat="woodDD")
    T.cube(p, (0.36, 0.04, 0.56), (0.24, 0.60, 0.28), bevel=0.012, mat="woodD")
    T.ico(p, 0.022, (0.36, 0.63, 0.30), sub=1, mat="ironL")
    # window on +X
    T.cube(p, (0.05, 0.28, 0.24), (0.68, -0.10, 0.44), bevel=0.006, mat="hole")
    T.cube(p, (0.04, 0.34, 0.30), (0.70, -0.10, 0.44), bevel=0.008, mat="woodD")
    # gable roof: two slopes with different tones + ridge cap
    for sy, mat in ((1, "wood"), (-1, "woodDD")):
        T.cube(p, (1.58, 0.74, 0.09), (0, sy * 0.305, WALL_H + 0.20),
               rot=(-sy * math.radians(35), 0, 0), bevel=0.012, mat=mat)
    T.cube(p, (1.22, 0.09, 0.07), (0, 0, WALL_H + 0.44), bevel=0.006, mat="woodDD")
    T.cube(p, (1.48, 1.22, 0.06), (0, 0, WALL_H + 0.02), bevel=0.006, mat="woodDD")
    # chimney pipe
    T.cyl(p, 0.06, 0.34, (-0.42, -0.30, WALL_H + 0.42), verts=8, mat="ironD")
    T.cyl(p, 0.09, 0.06, (-0.42, -0.30, WALL_H + 0.60), verts=8, mat="iron")
    # sign board with a hammer, on a post by the door
    T.cyl(p, 0.032, 0.62, (0.64, 0.40, 0.33), verts=6, mat="woodD")
    T.cube(p, (0.36, 0.05, 0.26), (0.64, 0.40, 0.68), bevel=0.010, mat="woodL")
    T.cube(p, (0.16, 0.03, 0.05), (0.64, 0.44, 0.70), rot=(0, 0, 0.5), bevel=0.004,
           mat="ironD")
    T.cube(p, (0.05, 0.03, 0.14), (0.60, 0.44, 0.66), rot=(0, 0, 0.5), bevel=0.004,
           mat="woodD")
    # barrel + crate on the other side
    T.cyl(p, 0.16, 0.30, (-0.62, 0.52, 0.17), verts=12, mat="woodD", bevel=0.012)
    T.torus(p, 0.165, 0.018, (-0.62, 0.52, 0.07), maj=12, mino=5, mat="ironD")
    T.torus(p, 0.165, 0.018, (-0.62, 0.52, 0.27), maj=12, mino=5, mat="ironD")
    T.cube(p, (0.30, 0.30, 0.28), (-0.10, 0.66, 0.16), rot=(0, 0, 0.15), bevel=0.012,
           mat="woodL")
    for gz in (0.08, 0.24):
        T.cube(p, (0.31, 0.31, 0.02), (-0.10, 0.66, gz), rot=(0, 0, 0.15), bevel=0.003,
               mat="woodD")
    # ladder leaning on the wall
    for sx in (-1, 1):
        T.cube(p, (0.055, 0.045, 0.98), (0.86 + sx * 0.11, -0.42, 0.48),
               rot=(0, 0, math.radians(-6)), bevel=0.006, mat="woodD")
    for i in range(4):
        T.cube(p, (0.28, 0.04, 0.035), (0.86, -0.42, 0.14 + i * 0.24), bevel=0.004,
               mat="woodD")
    # sawdust / small plank pile
    T.cube(p, (0.42, 0.09, 0.035), (-0.30, 0.62, 0.03), rot=(0, 0, 0.3), bevel=0.004,
           mat="woodL")

    obj = T.join(p, "SNH_hut")
    T.origin_to_world(obj)

    root = bpy.data.objects.new("SNH_root", None)
    coll.objects.link(root)
    obj.parent = root
    T.outline_of(coll, obj, 0.030).parent = root
    root.scale = (1.12, 1.12, 1.12)
    return {"root": root, "K": 1.0}
