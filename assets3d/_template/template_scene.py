"""
SkyNew 3D sprite template — isometric cartoon look.

Reusable rig for game sprites:
  * ortho camera, TILE_W=64 / TILE_H=40 => elevation asin(40/64)=38.682 deg, azimuth 45 deg
    (the frame is mirrored horizontally on export so +X reads right-down and +Y left-down,
     exactly like Sky.Iso.project; lights are placed for the post-flip image)
  * flat toon materials (Diffuse -> ShaderToRGB -> constant ramp -> multiply base color -> emission)
  * dark inverted-hull outline (solidify + flipped normals + backface culling)
  * 3 light setup (key sun upper-left, cool area fill right, rim from behind)
  * transparent film, EEVEE, 512x512 (yadrostrel) / 256x256 (wall), constant px-per-tile

Safety: everything lives in one collection created here; nothing else in the scene is touched.
"""

import bpy
import math
import os
import json
from mathutils import Vector, Matrix

TILE_W = 64
TILE_H = 40
ELEV_DEG = math.degrees(math.asin(TILE_H / TILE_W))  # 38.682
AZIM_DEG = 45.0                       # camera at +X,+Y; frames are flipped horizontally on export

# ---------------------------------------------------------------- palette
# Mirrors js/art/buildings.js so 3D sprites sit next to the 2D art.
HEX = {
    "wood": "#c9874a", "woodL": "#e6b273", "woodD": "#8b5628", "woodDD": "#6d4220",
    "iron": "#5a6274", "ironL": "#7d8698", "ironD": "#3b4352",
    "steel": "#7d8899", "steelL": "#aeb8c8", "steelD": "#4b5466",
    "gun": "#565f72", "gunL": "#77839a", "gunD": "#333a4a",
    "gold": "#f6c945", "goldL": "#ffe48f", "goldD": "#c48f1c",
    "bronze": "#b07a3c", "bronzeD": "#7a4a22",
    "stone": "#c9cedb", "stoneL": "#e4e7f0", "stoneM": "#adb4c6", "stoneD": "#868ea4",
    "obsidian": "#4a3f63", "obsidianL": "#6c5c8c", "obsidianD": "#2e2740",
    "crystal": "#79e8ff", "crystalD": "#2aa8d8", "crystalL": "#dffbff",
    "elixir": "#3FB8FF", "elixirL": "#9FE6FF", "elixirD": "#2A8FE0",
    "glass": "#BFE9FF", "bubble": "#DFF7FF", "glow": "#6BD8FF",
    "dark_elixir": "#8c3fc0", "dark_elixirL": "#eab8ff", "dark_elixirD": "#3a2566",
    "blue": "#5b8fe8", "blueL": "#9dc0ff", "blueD": "#3a64b4",
    "red": "#e4674e", "redD": "#b54836",
    "hole": "#1c1826", "ol": "#2b2338",
    "smoke": "#cfd6e4", "smokeL": "#eef2f8", "smokeD": "#8b93a8",
    "fire": "#ff8a2b", "fireL": "#ffd25a", "fireW": "#fff6d8",
}


def srgb(h):
    h = h.lstrip("#")
    v = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple((c / 12.92) if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in v)


def rgba(key, a=1.0):
    c = srgb(HEX[key] if key in HEX else key)
    return (c[0], c[1], c[2], a)


# ---------------------------------------------------------------- scene bookkeeping
_STATE = {}


def backup_settings(store_key="skynew"):
    """Remember current render/scene settings so they can be restored."""
    if store_key in _STATE:
        return
    sc = bpy.context.scene
    cam = sc.camera
    world = sc.world
    bg = None
    if world and world.use_nodes:
        nodes = [n for n in world.node_tree.nodes if n.type == "BACKGROUND"]
        if nodes:
            bg = (list(nodes[0].inputs[0].default_value), nodes[0].inputs[1].default_value)
    _STATE[store_key] = {
        "camera": cam.name if cam else None,
        "world": world.name if world else None,
        "engine": sc.render.engine,
        "res": (sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage),
        "film_transparent": sc.render.film_transparent,
        "filepath": sc.render.filepath,
        "file_format": sc.render.image_settings.file_format,
        "color_mode": sc.render.image_settings.color_mode,
        "view_transform": sc.view_settings.view_transform,
        "look": sc.view_settings.look,
        "exposure": sc.view_settings.exposure,
        "gamma": sc.view_settings.gamma,
        "bg": bg,
        "frame": sc.frame_current,
        "shadow": (getattr(sc.eevee, "use_shadows", None),
                   getattr(sc.eevee, "taa_render_samples", None)),
    }


def restore_settings(store_key="skynew"):
    st = _STATE.get(store_key)
    if not st:
        return
    sc = bpy.context.scene
    sc.render.engine = st["engine"]
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = st["res"]
    sc.render.film_transparent = st["film_transparent"]
    sc.render.filepath = st["filepath"]
    try:
        sc.render.image_settings.file_format = st["file_format"]
        sc.render.image_settings.color_mode = st["color_mode"]
    except Exception:
        pass
    sc.view_settings.view_transform = st["view_transform"]
    sc.view_settings.look = st["look"]
    sc.view_settings.exposure = st["exposure"]
    sc.view_settings.gamma = st["gamma"]
    sc.frame_set(st["frame"])
    if st["shadow"][1]:
        try:
            sc.eevee.taa_render_samples = st["shadow"][1]
        except Exception:
            pass
    cam = bpy.data.cameras.get(st["camera"]) if st["camera"] else None
    if cam:
        sc.camera = bpy.data.objects.get(st["camera"])
    w = bpy.data.worlds.get(st["world"]) if st["world"] else None
    if w:
        sc.world = w
        if st["bg"]:
            nodes = [n for n in w.node_tree.nodes if n.type == "BACKGROUND"]
            if nodes:
                nodes[0].inputs[0].default_value = st["bg"][0]
                nodes[0].inputs[1].default_value = st["bg"][1]
    del _STATE[store_key]


def new_collection(name):
    """Create (or empty) our own collection. Never touches other collections."""
    coll = bpy.data.collections.get(name)
    if coll:
        for ob in list(coll.objects):
            bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.collections.remove(coll)
    coll = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(coll)
    # make sure new primitives land in our collection, never in the user's
    lc = bpy.context.view_layer.layer_collection.children.get(name)
    if lc:
        bpy.context.view_layer.active_layer_collection = lc
    return coll


def purge_objects(coll):
    """Delete only objects that belong to `coll`."""
    meshes = [ob.data for ob in coll.objects if ob.type == "MESH"]
    for ob in list(coll.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for me in meshes:
        if me.users == 0:
            bpy.data.meshes.remove(me)


def purge_materials(prefix="SN3D_"):
    for m in list(bpy.data.materials):
        if m.name.startswith(prefix) and m.users == 0:
            bpy.data.materials.remove(m)


# ---------------------------------------------------------------- materials
MAT = {}
MAT_PREFIX = "SN3D_"


def _hex_of(key):
    return HEX.get(key, key)


def toon(key, bands=(0.44, 0.70, 1.0), stops=(0.30, 0.62), name=None):
    """Flat 3-band toon material. bands = brightness of shadow/mid/lit, stops = ramp breakpoints."""
    mname = MAT_PREFIX + (name or key)
    m = bpy.data.materials.get(mname)
    if m and m.use_nodes and any(n.type == "SHADERTORGB" for n in m.node_tree.nodes):
        return m
    m = bpy.data.materials.new(mname)
    m.use_nodes = True
    m.diffuse_color = rgba(key)
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); out.location = (620, 0)
    em = nt.nodes.new("ShaderNodeEmission"); em.location = (430, 0)
    mix = nt.nodes.new("ShaderNodeMixRGB"); mix.location = (240, 0)
    mix.blend_type = "MULTIPLY"
    mix.inputs[0].default_value = 1.0
    mix.inputs[1].default_value = rgba(key)
    ramp = nt.nodes.new("ShaderNodeValToRGB"); ramp.location = (20, -60)
    cr = ramp.color_ramp
    cr.interpolation = "CONSTANT"
    cr.elements[0].position = 0.0
    cr.elements[0].color = (bands[0], bands[0], bands[0], 1)
    cr.elements[1].position = stops[0]
    cr.elements[1].color = (bands[1], bands[1], bands[1], 1)
    e = cr.elements.new(stops[1])
    e.color = (bands[2], bands[2], bands[2], 1)
    diff = nt.nodes.new("ShaderNodeBsdfDiffuse"); diff.location = (-240, 0)
    diff.inputs["Color"].default_value = (1, 1, 1, 1)
    s2rgb = nt.nodes.new("ShaderNodeShaderToRGB"); s2rgb.location = (-70, 0)
    nt.links.new(diff.outputs[0], s2rgb.inputs[0])
    nt.links.new(s2rgb.outputs[0], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], em.inputs["Color"])
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    return m


def flat(key, name=None):
    """Unlit flat color (bore, decals, glow cores)."""
    mname = MAT_PREFIX + (name or ("flat_" + key))
    m = bpy.data.materials.get(mname)
    if m:
        return m
    m = bpy.data.materials.new(mname)
    m.use_nodes = True
    m.diffuse_color = rgba(key)
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); out.location = (300, 0)
    em = nt.nodes.new("ShaderNodeEmission"); em.location = (100, 0)
    em.inputs["Color"].default_value = rgba(key)
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    return m


def toon_glow(key, glow_key, amount=0.2, name=None):
    """Toon material plus a soft additive glow (emission share `amount`)."""
    mname = MAT_PREFIX + (name or ("glow_" + key))
    m = bpy.data.materials.get(mname)
    if m and m.use_nodes and any(n.type == "MIX_RGB" for n in m.node_tree.nodes):
        return m
    m = toon(key, name=name or ("glow_base_" + key))
    m = m.copy()
    m.name = mname
    m.diffuse_color = rgba(key)
    nt = m.node_tree
    em = next(n for n in nt.nodes if n.type == "EMISSION")
    mix = nt.nodes.new("ShaderNodeMixRGB")
    mix.blend_type = "ADD"
    mix.inputs[0].default_value = amount
    mix.inputs[2].default_value = rgba(glow_key)
    link = em.inputs["Color"].links[0]
    prev = link.from_socket
    nt.links.remove(link)
    nt.links.new(prev, mix.inputs[1])
    nt.links.new(mix.outputs[0], em.inputs["Color"])
    return m


def flat_alpha(key, alpha=0.7, name=None):
    """Unlit colour with alpha, for glass and bubbles (EEVEE dithered)."""
    mname = MAT_PREFIX + (name or ("alpha_" + key))
    m = bpy.data.materials.get(mname)
    if m:
        return m
    m = bpy.data.materials.new(mname)
    m.use_nodes = True
    m.diffuse_color = rgba(key, alpha)
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); out.location = (320, 0)
    em = nt.nodes.new("ShaderNodeEmission"); em.location = (120, 0)
    em.inputs["Color"].default_value = rgba(key)
    tr = nt.nodes.new("ShaderNodeBsdfTransparent"); tr.location = (-80, -100)
    mix = nt.nodes.new("ShaderNodeMixShader"); mix.location = (120, 60)
    mix.inputs[0].default_value = alpha
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    m.surface_render_method = "DITHERED"
    m.use_transparent_shadow = False
    return m


def outline_mat():
    key = MAT_PREFIX + "outline"
    m = bpy.data.materials.get(key)
    if m:
        return m
    m = bpy.data.materials.new(key)
    m.use_nodes = True
    m.diffuse_color = rgba("ol")
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); out.location = (420, 0)
    mix = nt.nodes.new("ShaderNodeMixShader"); mix.location = (220, 0)
    tr = nt.nodes.new("ShaderNodeBsdfTransparent"); tr.location = (-60, -120)
    em = nt.nodes.new("ShaderNodeEmission"); em.location = (-60, 60)
    em.inputs["Color"].default_value = rgba("ol")
    geo = nt.nodes.new("ShaderNodeNewGeometry"); geo.location = (-260, 120)
    # near-side hull faces are front-facing -> transparent; far-side faces paint the outline
    nt.links.new(geo.outputs["Backfacing"], mix.inputs[0])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    m.surface_render_method = "DITHERED"
    m.use_transparent_shadow = False
    m.use_backface_culling = False
    return m


def build_materials(keys):
    # drop stale references (materials may have been purged between builds)
    for k in list(MAT.keys()):
        m = MAT[k]
        try:
            if m.name not in bpy.data.materials:
                del MAT[k]
        except ReferenceError:
            del MAT[k]
    for k in keys:
        if k in MAT:
            continue
        MAT[k] = toon(k)
    MAT["ol"] = outline_mat()


# ---------------------------------------------------------------- primitives
def _apply():
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def _bevel(o, width, seg=2):
    if width and width > 0:
        md = o.modifiers.new("bev", "BEVEL")
        md.width = width
        md.segments = seg
        md.limit_method = "ANGLE"
        md.angle_limit = math.radians(40)
        bpy.ops.object.modifier_apply(modifier=md.name)


def _finish(o, parts, mat, bevel, seg):
    _apply()
    _bevel(o, bevel, seg)
    o.data.materials.append(MAT.get(mat) if isinstance(mat, str) else mat)
    if parts is not None:
        parts.append(o)
    return o


def cube(parts, size, loc, rot=(0, 0, 0), bevel=0.02, mat="wood", seg=2):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = size
    return _finish(o, parts, mat, bevel, seg)


def cyl(parts, r, depth, loc, rot=(0, 0, 0), verts=24, mat="iron", bevel=0.0, seg=2):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth,
                                        location=loc, rotation=rot)
    return _finish(bpy.context.object, parts, mat, bevel, seg)


def cone(parts, r1, r2, depth, loc, rot=(0, 0, 0), verts=24, mat="iron", bevel=0.0):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth,
                                    location=loc, rotation=rot)
    return _finish(bpy.context.object, parts, mat, bevel, 2)


def torus(parts, R, r, loc, rot=(0, 0, 0), maj=28, mino=8, mat="ironD"):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=maj,
                                     minor_segments=mino, location=loc, rotation=rot)
    return _finish(bpy.context.object, parts, mat, 0, 2)


def sphere(parts, r, loc, scale=(1, 1, 1), seg=20, ring=12, mat="ironD"):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=ring, radius=r, location=loc)
    o = bpy.context.object
    o.scale = scale
    return _finish(o, parts, mat, 0, 2)


def ico(parts, r, loc, sub=1, mat="ironL", scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub, radius=r, location=loc)
    o = bpy.context.object
    o.scale = scale
    return _finish(o, parts, mat, 0, 2)


def join(parts, name, smooth=True):
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o = bpy.context.object
    o.name = name
    if smooth:
        try:
            bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38))
        except Exception:
            try:
                bpy.ops.object.shade_smooth()
            except Exception:
                pass
    return o


def outline_of(coll, obj, thickness=0.02, mat=None):
    """Inverted hull outline: mesh inflated along vertex normals with faces reversed,
    rendered with backface culling so only the shell behind the silhouette shows."""
    import bmesh
    me = obj.data.copy()
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * thickness
    bm.to_mesh(me)
    bm.free()
    me.materials.clear()
    me.materials.append(mat or outline_mat())
    h = bpy.data.objects.new(obj.name + "_ol", me)
    coll.objects.link(h)
    h.name = obj.name + "_ol"
    h.parent = obj.parent if obj.parent else None
    h.matrix_world = obj.matrix_world.copy()
    h.visible_shadow = False
    h["sky_outline"] = True
    return h


# ---------------------------------------------------------------- rig
def setup_render(resolution=512, samples=24):
    sc = bpy.context.scene
    try:
        sc.render.engine = "BLENDER_EEVEE"
    except TypeError:
        sc.render.engine = "BLENDER_EEVEE_NEXT"
    sc.render.resolution_x = resolution
    sc.render.resolution_y = resolution
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.image_settings.color_depth = "8"
    sc.render.image_settings.compression = 30
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.view_settings.exposure = 0.0
    sc.view_settings.gamma = 1.0
    try:
        sc.eevee.taa_render_samples = samples
    except Exception:
        pass
    for attr, val in (("use_shadows", True), ("use_raytracing", False),
                      ("use_gtao", False), ("shadow_ray_count", 2),
                      ("shadow_step_count", 6)):
        try:
            setattr(sc.eevee, attr, val)
        except Exception:
            pass
    sc.frame_set(1)

    # cool daylight ambient, kept low so the toon bands stay distinct
    w = bpy.data.worlds.new("SN3D_World")
    w.use_nodes = True
    nt = w.node_tree
    bgn = [n for n in nt.nodes if n.type == "BACKGROUND"][0]
    bgn.inputs[0].default_value = (0.55, 0.62, 0.78, 1)
    bgn.inputs[1].default_value = 0.45
    sc.world = w


def setup_camera(coll, ortho_scale=4.4, target=(0, 0, 0.62), name="SN3D_Cam"):
    sc = bpy.context.scene
    camd = bpy.data.cameras.new(name)
    camd.type = "ORTHO"
    camd.ortho_scale = ortho_scale
    camd.clip_start = 0.1
    camd.clip_end = 100
    cam = bpy.data.objects.new(name, camd)
    coll.objects.link(cam)
    aim_camera(cam, target)
    sc.camera = cam
    return cam


def aim_camera(cam, target):
    tgt = Vector(target)
    az = math.radians(AZIM_DEG)
    el = math.radians(ELEV_DEG)
    cam.location = tgt + Vector((math.cos(az) * math.cos(el),
                                 math.sin(az) * math.cos(el),
                                 math.sin(el))) * 14.0
    cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()


def setup_lights(coll):
    # key: soft sun from screen upper-left
    sd = bpy.data.lights.new("SN3D_Key", "SUN")
    sd.energy = 2.5
    sd.angle = math.radians(22)
    sd.color = (1.0, 0.97, 0.90)
    sun = bpy.data.objects.new("SN3D_Key", sd)
    coll.objects.link(sun)
    travel = Vector((0.62, -0.20, -1.0))
    sun.rotation_euler = travel.to_track_quat("-Z", "Y").to_euler()

    # fill: broad cool area from screen right
    ad = bpy.data.lights.new("SN3D_Fill", "AREA")
    ad.energy = 90
    ad.shape = "DISK"
    ad.size = 7.0
    ad.color = (0.72, 0.80, 1.0)
    fill = bpy.data.objects.new("SN3D_Fill", ad)
    coll.objects.link(fill)
    fill.location = (5.5, 1.0, 3.0)
    fill.rotation_euler = (Vector((0, 0, 0.6)) - fill.location).to_track_quat("-Z", "Y").to_euler()

    # rim: from behind (screen up), separates silhouette from background
    rd = bpy.data.lights.new("SN3D_Rim", "AREA")
    rd.energy = 120
    rd.shape = "DISK"
    rd.size = 5.0
    rd.color = (1.0, 0.94, 0.86)
    rim = bpy.data.objects.new("SN3D_Rim", rd)
    coll.objects.link(rim)
    rim.location = (2.0, 4.6, 4.0)
    rim.rotation_euler = (Vector((0, 0, 0.8)) - rim.location).to_track_quat("-Z", "Y").to_euler()

    return sun, fill, rim


def setup_rig(coll, ortho_scale, target, resolution=512, samples=24):
    setup_render(resolution, samples)
    cam = setup_camera(coll, ortho_scale, target)
    setup_lights(coll)
    return cam


# ---------------------------------------------------------------- geometry helpers
def rotate_z(obj, deg):
    obj.rotation_mode = "XYZ"
    obj.rotation_euler[2] = math.radians(deg)


def origin_to_world(obj):
    """Bake the object transform into its mesh so the object sits at the world origin."""
    obj.data.transform(obj.matrix_world)
    obj.matrix_world = Matrix.Identity(4)


def anchor_px(cam, world=(0, 0, 0)):
    """Pixel position of a world point in the current camera (top-left origin)."""
    from bpy_extras.object_utils import world_to_camera_view
    sc = bpy.context.scene
    bpy.context.view_layer.update()
    uv = world_to_camera_view(sc, cam, Vector(world))
    w = sc.render.resolution_x
    h = sc.render.resolution_y
    return round(uv.x * w, 2), round((1.0 - uv.y) * h, 2)


def px_per_tile(cam, res):
    return res / cam.data.ortho_scale * math.sqrt(2.0)


def muzzle_world(barrel_obj, local_point=(0, 0, 0)):
    """World position of a point given in the barrel's local space."""
    return barrel_obj.matrix_world @ Vector(local_point)


def render_still(path):
    sc = bpy.context.scene
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path


def hide_all_except(coll_name, exceptions=()):
    """Hide every object not in our collection from render (non-destructive)."""
    ours = set(o.name for o in bpy.data.collections[coll_name].objects)
    for o in bpy.data.objects:
        if o.name not in ours:
            o.hide_render = True
