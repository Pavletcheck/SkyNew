"""
SkyNew muzzle flash — 3-frame overlay, rendered in the barrel's local frame.

The flash is built with the muzzle at the origin and +X along the barrel, then
parented to the barrel object, so it follows the 16 turret angles and the
8 degree barrel tilt. Rendered on a 192x192 canvas whose centre is the muzzle
(tiny ortho camera at 116.4 px/unit, same scale as the yadrostrel sprites), so the
game can blit it straight onto the muzzle point of any level.

Frames:
  0  spark burst
  1  full flash + smoke
  2  smoke and embers
"""

import bpy
import math
from mathutils import Vector, Matrix

import template_scene as T


def spike(parts, direction, length, radius, mat, start=0.0):
    d = Vector(direction).normalized()
    bpy.ops.mesh.primitive_cone_add(vertices=5, radius1=radius, radius2=0.0,
                                    depth=length, location=(0, 0, 0))
    o = bpy.context.object
    o.rotation_mode = "QUATERNION"
    o.rotation_quaternion = d.to_track_quat("Z", "Y")
    o.location = Vector((start, 0, 0)) + d * (length * 0.5)
    T._apply()
    o.data.materials.append(T.MAT[mat])
    parts.append(o)
    return o


def burst(parts, scale, rays, mats):
    """Radial cartoon flash around +X."""
    T.ico(parts, 0.105 * scale, (0.10 * scale, 0, 0), sub=2, mat=mats[0],
          scale=(1.7, 1, 1))
    T.ico(parts, 0.062 * scale, (0.16 * scale, 0, 0), sub=2, mat="fireW",
          scale=(1.5, 1, 1))
    T.torus(parts, 0.115 * scale, 0.028 * scale, (0.02 * scale, 0, 0),
            rot=(0, math.pi / 2, 0), maj=16, mino=5, mat=mats[1])
    for i in range(rays):
        a = i * math.tau / rays + 0.22
        long = 1.0 if i % 2 else 0.62
        d = Vector((0.25, math.cos(a), math.sin(a))).normalized()
        spike(parts, d, 0.30 * scale * long, 0.062 * scale, mats[1],
              start=0.05 * scale)
    for i in range(5):
        a = i * math.tau / 5 + 0.35
        d = Vector((1.0, math.cos(a) * 0.34, math.sin(a) * 0.34)).normalized()
        spike(parts, d, 0.40 * scale * (1.0 if i % 2 else 0.7), 0.050 * scale,
              mats[0], start=0.06 * scale)


def smoke(parts, spread, scale, mats):
    puffs = ((0.01, 0.05, 0.125), (-0.16, 0.10, 0.155), (-0.34, 0.17, 0.175),
             (-0.24, 0.18, 0.140), (-0.48, 0.23, 0.185))
    for i, (x, z, r) in enumerate(puffs[:spread]):
        T.ico(parts, r * scale, (x * scale, (i % 2 - 0.5) * 0.05 * scale, z * scale),
              sub=2, mat=mats[i % len(mats)], scale=(1.1, 1, 0.95))


def build(coll, barrel, muzzle, tilt_deg=-8.0):
    T.build_materials(["fire", "fireL", "fireW", "smoke", "smokeD", "smokeL"])
    T.MAT["fireW"] = T.flat("fireW")
    T.MAT["fireL"] = T.flat("fireL")
    T.MAT["fire"] = T.flat("fire")
    T.MAT["smoke"] = T.toon("smoke", bands=(0.80, 0.92, 1.0))
    T.MAT["smokeL"] = T.toon("smokeL", bands=(0.84, 0.94, 1.0))
    T.MAT["smokeD"] = T.toon("smokeD", bands=(0.78, 0.90, 1.0))

    place = Matrix.Translation(Vector(muzzle)) @ Matrix.Rotation(math.radians(tilt_deg), 4, "Y")
    frames = []
    specs = [
        ("flash0", lambda p: (burst(p, 1.00, 8, ["fire", "fireL"]),)),
        ("flash1", lambda p: (burst(p, 1.55, 12, ["fire", "fireL"]),
                              smoke(p, 4, 1.05, ["smoke", "smokeL", "smokeD"]))),
        ("flash2", lambda p: (smoke(p, 5, 1.30, ["smoke", "smokeD", "smokeL"]),
                              spike(p, (1.0, 0.1, 0.15), 0.12, 0.035, "fireL"),
                              T.ico(p, 0.028, (0.16, 0.10, 0.05), sub=1,
                                    mat="fireL"))),
    ]
    for name, fn in specs:
        parts = []
        fn(parts)
        ob = T.join(parts, "SNF_" + name, smooth=False)
        T.origin_to_world(ob)
        ob.data.transform(place)
        ob.parent = barrel
        frames.append(ob)
    return frames
