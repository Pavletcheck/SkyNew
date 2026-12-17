# SkyNew — yadrostrel sprites, Blender build script.
# Run inside Blender via MCP: exec(open(path).read())
# Safety: creates its own collection "SkyNew_Cannon"; never saves the .blend.
import bpy, bmesh, math, json, os
from mathutils import Vector

ROOT = r"C:\Users\pasha\Desktop\SkyNew"
OUT = os.path.join(ROOT, "assets", "blender", "yadrostrel")
TMP = r"C:\Users\pasha\AppData\Local\Temp\opencode"
FRAMES = os.path.join(OUT, "frames")
BK = os.path.join(TMP, "skynew_blender_backup.json")
COLL_NAME = "SkyNew_Cannon"

os.makedirs(FRAMES, exist_ok=True)

# ---------------------------------------------------------------- palette
# sRGB hex values copied from js/art/buildings.js
HEX = {
    "wood": "#c9874a", "woodL": "#e6b273", "woodD": "#8b5628",
    "iron": "#5a6274", "ironL": "#7d8698", "ironD": "#3b4352",
    "gold": "#f6c945", "goldL": "#ffe48f",
    "stone": "#c9cedb", "stoneD": "#868ea4", "stoneL": "#e4e7f0",
    "hole": "#1c1826", "ol": "#2b2338",
}

def srgb(h):
    h = h.lstrip("#")
    v = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple((c / 12.92) if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in v)

def rgba(name, a=1.0):
    c = srgb(HEX[name])
    return (c[0], c[1], c[2], a)

# ---------------------------------------------------------------- settings backup
def backup_once():
    if os.path.exists(BK):
        return
    sc = bpy.context.scene
    cam = sc.camera
    data = {
        "camera": cam.name if cam else None,
        "camera_loc": list(cam.location) if cam else None,
        "camera_rot": list(cam.rotation_euler) if cam else None,
        "world": sc.world.name if sc.world else None,
        "engine": sc.render.engine,
        "res_x": sc.render.resolution_x, "res_y": sc.render.resolution_y,
        "res_pct": sc.render.resolution_percentage,
        "film_transparent": sc.render.film_transparent,
        "filepath": sc.render.filepath,
        "file_format": sc.render.image_settings.file_format,
        "color_mode": sc.render.image_settings.color_mode,
        "view_transform": sc.view_settings.view_transform,
        "look": sc.view_settings.look,
        "exposure": sc.view_settings.exposure,
        "gamma": sc.view_settings.gamma,
        "frame": sc.frame_current,
        "active": bpy.context.view_layer.objects.active.name if bpy.context.view_layer.objects.active else None,
        "world_color": list(sc.world.node_tree.nodes["Background"].inputs[0].default_value) if sc.world and sc.world.use_nodes and sc.world.node_tree.nodes.get("Background") else None,
        "world_strength": sc.world.node_tree.nodes["Background"].inputs[1].default_value if sc.world and sc.world.use_nodes and sc.world.node_tree.nodes.get("Background") else None,
    }
    with open(BK, "w") as f:
        json.dump(data, f, indent=1)

def cleanup_collection():
    coll = bpy.data.collections.get(COLL_NAME)
    if coll:
        meshes = [ob.data for ob in coll.objects if ob.type == "MESH"]
        for ob in list(coll.objects):
            bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.collections.remove(coll)
        for me in meshes:
            if me.users == 0:
                bpy.data.meshes.remove(me)
    for m in list(bpy.data.materials):
        if m.name.startswith("SN_") and m.users == 0:
            bpy.data.materials.remove(m)
    for c in list(bpy.data.cameras):
        if c.name.startswith("SkyCam") and c.users == 0:
            bpy.data.cameras.remove(c)
    for l in list(bpy.data.lights):
        if l.name.startswith("Sky_") and l.users == 0:
            bpy.data.lights.remove(l)
    w = bpy.data.worlds.get("SkyWorld_SN")
    if w and w.users == 0:
        bpy.data.worlds.remove(w)

# ---------------------------------------------------------------- materials
MAT = {}

def toon_mat(key, name=None, outline=False, bands=(0.60, 0.78, 1.0), stops=(0.26, 0.60)):
    m = bpy.data.materials.new(name or ("SN_" + key))
    m.use_nodes = True
    m.diffuse_color = rgba(key)
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); out.location = (600, 0)
    em = nt.nodes.new("ShaderNodeEmission"); em.location = (420, 0)
    mix = nt.nodes.new("ShaderNodeMixRGB"); mix.location = (220, 0)
    mix.blend_type = "MULTIPLY"; mix.inputs[0].default_value = 1.0
    mix.inputs[1].default_value = rgba(key)
    ramp = nt.nodes.new("ShaderNodeValToRGB"); ramp.location = (0, 0)
    cr = ramp.color_ramp
    cr.interpolation = "CONSTANT"
    cr.elements[0].position = 0.0
    cr.elements[0].color = (bands[0], bands[0], bands[0], 1)
    cr.elements[1].position = stops[0]
    cr.elements[1].color = (bands[1], bands[1], bands[1], 1)
    e = cr.elements.new(stops[1]); e.color = (bands[2], bands[2], bands[2], 1)
    diff = nt.nodes.new("ShaderNodeBsdfDiffuse"); diff.location = (-220, 0)
    diff.inputs["Color"].default_value = (1, 1, 1, 1)
    s2rgb = nt.nodes.new("ShaderNodeShaderToRGB"); s2rgb.location = (-60, 0)
    nt.links.new(diff.outputs[0], s2rgb.inputs[0])
    nt.links.new(s2rgb.outputs[0], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], em.inputs["Color"])
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    if outline:
        m.use_backface_culling = True
        em.inputs["Color"].default_value = rgba("ol")
        for l in list(nt.links):
            if l.to_node == em:
                nt.links.remove(l)
        nt.links.new(em.outputs[0], out.inputs["Surface"])
    m.use_backface_culling = True if outline else False
    return m

def build_materials():
    for k in ("wood", "woodL", "woodD", "iron", "ironL", "ironD", "gold", "goldL", "hole",
              "stone", "stoneD", "stoneL"):
        MAT[k] = toon_mat(k)
    MAT["ol"] = toon_mat("ol", name="SN_outline", outline=True)

# ---------------------------------------------------------------- primitives
def _apply():
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

def _bevel(o, width, seg=3):
    if width <= 0:
        return
    md = o.modifiers.new("bev", "BEVEL")
    md.width = width
    md.segments = seg
    md.limit_method = "ANGLE"
    md.angle_limit = math.radians(40)
    bpy.ops.object.modifier_apply(modifier=md.name)

def cube(parts, size, loc, rot=(0, 0, 0), bevel=0.02, mat="wood", seg=3):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = size
    _apply()
    _bevel(o, bevel, seg)
    o.data.materials.append(MAT[mat])
    parts.append(o)
    return o

def cyl(parts, r, depth, loc, rot=(0, 0, 0), verts=24, mat="iron", bevel=0.0, seg=2):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    o = bpy.context.object
    _apply()
    _bevel(o, bevel, seg)
    o.data.materials.append(MAT[mat])
    parts.append(o)
    return o

def cone(parts, r1, r2, depth, loc, rot=(0, 0, 0), verts=24, mat="ironL", bevel=0.0):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    o = bpy.context.object
    _apply()
    _bevel(o, bevel, 2)
    o.data.materials.append(MAT[mat])
    parts.append(o)
    return o

def torus(parts, R, r, loc, rot=(0, 0, 0), maj=28, mino=8, mat="ironD"):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=maj, minor_segments=mino, location=loc, rotation=rot)
    o = bpy.context.object
    _apply()
    o.data.materials.append(MAT[mat])
    parts.append(o)
    return o

def sphere(parts, r, loc, scale=(1, 1, 1), seg=20, ring=12, mat="ironD"):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=ring, radius=r, location=loc)
    o = bpy.context.object
    o.scale = scale
    _apply()
    o.data.materials.append(MAT[mat])
    parts.append(o)
    return o

def ico(parts, r, loc, sub=1, mat="ironL"):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub, radius=r, location=loc)
    o = bpy.context.object
    o.data.materials.append(MAT[mat])
    parts.append(o)
    return o

def join(parts, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o = bpy.context.object
    o.name = name
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38))
    except Exception:
        bpy.ops.object.shade_smooth()
    return o

def outline_of(obj, thickness=0.028):
    h = obj.copy()
    h.data = obj.data.copy()
    h.name = obj.name + "_ol"
    coll.objects.link(h)
    h.data.materials.clear()
    h.data.materials.append(MAT["ol"])
    md = h.modifiers.new("ol", "SOLIDIFY")
    md.thickness = thickness
    md.offset = 1.0
    md.use_flip_normals = True
    md.use_rim = False
    md.use_even_offset = True
    h.visible_shadow = False
    h["sky_outline"] = True
    return h

# ---------------------------------------------------------------- model
def wheel(parts, y, side):
    x, z, R = 0.24, 0.497, 0.315
    rot = (math.pi / 2, 0, 0)
    # iron tyre + wooden felly + inset face
    cyl(parts, R, 0.125, (x, y, z), rot=rot, verts=28, mat="woodD", bevel=0.018)
    torus(parts, R - 0.016, 0.024, (x, y, z), rot=rot, maj=28, mino=7, mat="ironD")
    cyl(parts, R - 0.05, 0.14, (x, y, z), rot=rot, verts=28, mat="wood", bevel=0.014)
    # spokes (part of the same mesh -> no per-spoke outline)
    for i in range(6):
        a = i * math.pi / 3 + math.pi / 12
        cube(parts, (0.062, 0.11, 2 * (R - 0.105)), (x, y, z), rot=(0, a, 0), bevel=0.014, mat="woodD")
    # hub + gold cap
    cyl(parts, 0.100, 0.16, (x, y, z), rot=rot, verts=16, mat="iron", bevel=0.015)
    cyl(parts, 0.066, 0.18, (x, y, z), rot=rot, verts=14, mat="gold", bevel=0.012)
    cyl(parts, 0.030, 0.195, (x, y, z), rot=rot, verts=10, mat="goldL")
    # bolts around hub
    for i in range(4):
        a = i * math.pi / 2 + math.pi / 4
        ico(parts, 0.014, (x + math.cos(a) * 0.083, y + side * 0.091, z + math.sin(a) * 0.083), sub=1, mat="ironL")

def build_platform():
    p = []
    # chunky wooden deck
    cyl(p, 1.00, 0.06, (0, 0, 0.03), verts=8, mat="ironD", bevel=0.014)
    cyl(p, 0.975, 0.105, (0, 0, 0.098), verts=8, mat="woodD", bevel=0.024)
    cyl(p, 0.905, 0.075, (0, 0, 0.150), verts=8, mat="wood", bevel=0.018)
    # two subtle plank grooves on the deck top
    for gx in (-0.28, 0.28):
        cube(p, (0.035, 1.24, 0.012), (gx, 0, 0.188), bevel=0.004, mat="woodD")
    # iron corner bolts
    for i in range(8):
        a = i * math.pi / 4 + math.pi / 8
        ico(p, 0.026, (math.cos(a) * 0.825, math.sin(a) * 0.825, 0.188), sub=1, mat="ironD")
        ico(p, 0.014, (math.cos(a) * 0.825, math.sin(a) * 0.825, 0.198), sub=1, mat="ironL")
    o = join(p, "yadrostrel_base")
    return o

def build_axle():
    p = []
    cyl(p, 0.060, 1.40, (0.24, 0, 0.497), rot=(math.pi / 2, 0, 0), verts=16, mat="ironD")
    torus(p, 0.073, 0.017, (0.24, -0.48, 0.497), rot=(math.pi / 2, 0, 0), maj=18, mino=6, mat="gold")
    torus(p, 0.073, 0.017, (0.24, 0.48, 0.497), rot=(math.pi / 2, 0, 0), maj=18, mino=6, mat="gold")
    return join(p, "yadrostrel_axle")

def build_trail():
    p = []
    # trail beam, sloping down to the rear, with an iron shoe and ring
    cube(p, (0.62, 0.17, 0.135), (-1.13, 0, 0.205), rot=(0, math.radians(12), 0), bevel=0.035, mat="wood")
    cube(p, (0.20, 0.20, 0.10), (-1.43, 0, 0.095), bevel=0.025, mat="ironD")
    cube(p, (0.115, 0.135, 0.055), (-1.43, 0, 0.155), bevel=0.012, mat="iron")
    ico(p, 0.022, (-1.43, 0, 0.19), sub=1, mat="goldL")
    torus(p, 0.085, 0.021, (-1.545, 0, 0.14), rot=(0, math.pi / 2, 0), maj=16, mino=6, mat="iron")
    cube(p, (0.11, 0.20, 0.04), (-0.98, 0, 0.265), bevel=0.012, mat="iron")
    return join(p, "yadrostrel_trail")

def build_mount():
    p = []
    # turntable (kept narrow so the wheels read as separate parts)
    cyl(p, 0.44, 0.075, (0, 0, 0.215), verts=28, mat="ironD", bevel=0.02)
    cyl(p, 0.395, 0.11, (0, 0, 0.30), verts=28, mat="woodD", bevel=0.025)
    cyl(p, 0.360, 0.075, (0, 0, 0.385), verts=28, mat="wood", bevel=0.02)
    torus(p, 0.385, 0.028, (0, 0, 0.352), maj=28, mino=8, mat="gold")
    # gold rivets on the deck ring
    for i in range(10):
        a = i * math.pi / 5 + math.pi / 10
        ico(p, 0.019, (math.cos(a) * 0.335, math.sin(a) * 0.335, 0.426), sub=1, mat="goldL")
    # cradle cheeks
    for sy in (-1, 1):
        y = sy * 0.285
        cube(p, (0.66, 0.105, 0.52), (-0.01, y, 0.635), bevel=0.045, mat="wood")
        # iron straps + bolts
        for sx in (-0.205, 0.20):
            cube(p, (0.105, 0.125, 0.47), (sx, y, 0.635), bevel=0.02, mat="iron")
            for bz in (0.48, 0.66, 0.80):
                ico(p, 0.017, (sx, y + sy * 0.065, bz), sub=1, mat="goldL")
        # top cap
        cube(p, (0.24, 0.13, 0.075), (0.0, y, 0.90), bevel=0.025, mat="iron")
    # trunnion + gold caps
    cyl(p, 0.088, 0.76, (0.0, 0, 0.79), rot=(math.pi / 2, 0, 0), verts=18, mat="iron")
    for sy in (-1, 1):
        cyl(p, 0.115, 0.05, (0.0, sy * 0.385, 0.79), rot=(math.pi / 2, 0, 0), verts=18, mat="ironD", bevel=0.012)
        cyl(p, 0.068, 0.06, (0.0, sy * 0.40, 0.79), rot=(math.pi / 2, 0, 0), verts=14, mat="gold")
        ico(p, 0.024, (0.0, sy * 0.435, 0.79), sub=1, mat="goldL")
    # elevation block behind the barrel
    cube(p, (0.18, 0.34, 0.13), (-0.34, 0, 0.46), rot=(0, math.radians(-8), 0), bevel=0.02, mat="ironD")
    # lifting rings on cheeks
    for sy in (-1, 1):
        torus(p, 0.05, 0.014, (-0.30, sy * 0.345, 0.72), rot=(math.pi / 2, 0, 0), maj=12, mino=5, mat="ironD")
    return join(p, "yadrostrel_mount")

def build_barrel():
    p = []
    z = 0.79
    # main tapered body
    cone(p, 0.210, 0.158, 1.18, (0.06, 0, z), rot=(0, math.pi / 2, 0), verts=28, mat="iron", bevel=0.012)
    # breech
    sphere(p, 0.210, (-0.53, 0, z), scale=(0.90, 1.0, 1.0), seg=24, ring=14, mat="iron")
    cyl(p, 0.217, 0.075, (-0.58, 0, z), rot=(0, math.pi / 2, 0), verts=24, mat="ironD", bevel=0.014)
    # two reinforcing bands + rivets
    for bx in (-0.33, 0.11):
        cyl(p, 0.219, 0.07, (bx, 0, z), rot=(0, math.pi / 2, 0), verts=28, mat="gold", bevel=0.016)
        for i in range(8):
            a = i * math.pi / 4 + math.pi / 8
            ico(p, 0.016, (bx, math.cos(a) * 0.219, z + math.sin(a) * 0.219), sub=1, mat="goldL")
    # muzzle bell + bore
    cyl(p, 0.178, 0.14, (0.70, 0, z), rot=(0, math.pi / 2, 0), verts=28, mat="ironD", bevel=0.018)
    torus(p, 0.162, 0.030, (0.765, 0, z), rot=(0, math.pi / 2, 0), maj=26, mino=8, mat="gold")
    cyl(p, 0.130, 0.08, (0.755, 0, z), rot=(0, math.pi / 2, 0), verts=24, mat="hole")
    # recessed bore (dark disc slightly inside)
    cyl(p, 0.106, 0.03, (0.79, 0, z), rot=(0, math.pi / 2, 0), verts=22, mat="hole")
    # cascabel + ring
    sphere(p, 0.076, (-0.75, 0, z), seg=16, ring=10, mat="ironD")
    torus(p, 0.056, 0.016, (-0.81, 0, z), rot=(0, math.pi / 2, 0), maj=14, mino=6, mat="gold")
    # brass vent plug
    cyl(p, 0.026, 0.045, (-0.46, 0, z + 0.198), verts=10, mat="gold")
    o = join(p, "yadrostrel_barrel")
    # tilt the barrel up a little around the trunnion (still horizontal-ish, aims at ground targets)
    import mathutils
    from mathutils import Matrix
    piv = mathutils.Vector((0.0, 0.0, z))
    M = Matrix.Translation(piv) @ Matrix.Rotation(math.radians(-7), 4, "Y") @ Matrix.Translation(-piv)
    o.data.transform(M)
    return o

# ---------------------------------------------------------------- scene
def setup_scene():
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = 512
    sc.render.resolution_y = 512
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.image_settings.color_depth = "8"
    sc.render.image_settings.compression = 70
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.view_settings.exposure = 0.0
    sc.view_settings.gamma = 1.0
    sc.frame_set(1)
    try:
        sc.eevee.taa_render_samples = 64
    except Exception:
        pass
    try:
        sc.render.film_transparent_glass = True
    except Exception:
        pass
    # world: soft cool ambient so shadows stay readable
    w = bpy.data.worlds.get("SkyWorld_SN")
    if not w:
        w = bpy.data.worlds.new("SkyWorld_SN")
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.58, 0.64, 0.76, 1)
    bg.inputs[1].default_value = 0.62
    sc.world = w

    camd = bpy.data.cameras.new("SkyCam")
    camd.type = "ORTHO"
    camd.ortho_scale = 3.22
    camd.clip_start = 0.1
    camd.clip_end = 100
    cam = bpy.data.objects.new("SkyCam", camd)
    coll.objects.link(cam)
    target = Vector((-0.23, 0.0, 0.46))
    az = math.radians(45.0)
    el = math.radians(38.659)
    R = 12.0
    # +X,+Y quadrant; the frames are mirrored horizontally in post so that
    # +X lands right-down and +Y left-down, exactly like Sky.Iso.project(x,y).
    cam.location = target + Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el))) * R
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.camera = cam

    # key from the pre-mirror screen right (+Y) so that after the horizontal
    # flip the sprite is lit from the upper-left, like the 2D art
    sd = bpy.data.lights.new("Sky_Sun", "SUN")
    sd.energy = 2.2
    sd.angle = math.radians(28)
    sun = bpy.data.objects.new("Sky_Sun", sd)
    coll.objects.link(sun)
    sun.rotation_euler = Vector((-0.20, -1.00, -1.0)).to_track_quat("-Z", "Y").to_euler()
    # fill: broad area from the pre-mirror screen left (+X)
    ad = bpy.data.lights.new("Sky_Fill", "AREA")
    ad.energy = 110
    ad.shape = "DISK"
    ad.size = 6.0
    fill = bpy.data.objects.new("Sky_Fill", ad)
    coll.objects.link(fill)
    fill.location = (3.6, 1.2, 3.2)
    fill.rotation_euler = (Vector((0, 0, 0.7)) - fill.location).to_track_quat("-Z", "Y").to_euler()

    return cam

# ---------------------------------------------------------------- render
def render(yaw, path, hide=()):
    sc = bpy.context.scene
    objs = {o.name: o for o in bpy.data.collections[COLL_NAME].objects}
    # keep the user's own objects out of our render, without touching them otherwise
    others = [(o, o.hide_render) for o in bpy.data.objects if o.name not in objs]
    for o, _ in others:
        o.hide_render = True
    for name, ob in objs.items():
        if name.startswith("yadrostrel_"):
            ob.hide_render = False
    saved_hide = {n: objs[n].hide_render for n in hide if n in objs}
    for name in hide:
        if name in objs:
            objs[name].hide_render = True
    for ob in objs.values():
        if ob.name.startswith("yadrostrel_mount") or ob.name.startswith("yadrostrel_barrel"):
            ob.rotation_euler[2] = math.radians(yaw)
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    for n, h in saved_hide.items():
        objs[n].hide_render = h
    for o, h in others:
        o.hide_render = h
    print("RENDERED", path)

# ---------------------------------------------------------------- final render
def render_all(raw_dir=None):
    sc = bpy.context.scene
    sc.render.resolution_x = 768
    sc.render.resolution_y = 768
    raw_dir = raw_dir or os.path.join(TMP, "yadrostrel_raw")
    os.makedirs(raw_dir, exist_ok=True)
    for i in range(8):
        render(i * 45, os.path.join(raw_dir, "frame_%03d.png" % (i * 45)))
    render(0, os.path.join(raw_dir, "frame_base.png"),
           hide=("yadrostrel_mount", "yadrostrel_mount_ol", "yadrostrel_barrel", "yadrostrel_barrel_ol"))
    # where the ground centre of the 3x3 footprint lands in the raw image
    from bpy_extras.object_utils import world_to_camera_view
    cam = bpy.data.objects["SkyCam"]
    uv = world_to_camera_view(sc, cam, Vector((0, 0, 0)))
    meta = {
        "raw_w": sc.render.resolution_x, "raw_h": sc.render.resolution_y,
        "ortho_scale": cam.data.ortho_scale,
        "anchor_x": uv.x * sc.render.resolution_x,
        "anchor_y": (1.0 - uv.y) * sc.render.resolution_y,
        "angles": list(range(0, 360, 45)),
        "cell": 512,
    }
    with open(os.path.join(raw_dir, "meta.json"), "w") as f:
        json.dump(meta, f, indent=1)
    print("META", json.dumps(meta))

# ---------------------------------------------------------------- main
def main():
    backup_once()
    cleanup_collection()
    global coll
    coll = bpy.data.collections.new(COLL_NAME)
    bpy.context.scene.collection.children.link(coll)
    bpy.context.view_layer.active_layer_collection = bpy.context.view_layer.layer_collection.children[COLL_NAME]
    build_materials()
    base = build_platform()
    axle = build_axle()
    trail = build_trail()
    wl = join([], "tmp") if False else None
    # wheels: build parts separately then join
    p = []; wheel(p, -0.60, -1); wL = join(p, "yadrostrel_wheel_L")
    p = []; wheel(p, 0.60, 1); wR = join(p, "yadrostrel_wheel_R")
    mount = build_mount()
    barrel = build_barrel()
    for ob, t in ((base, 0.030), (axle, 0.024), (trail, 0.026), (wL, 0.026), (wR, 0.026), (mount, 0.028), (barrel, 0.026)):
        outline_of(ob, t)
    cam = setup_scene()
    render(0, os.path.join(TMP, "preview_00.png"))
    render(0, os.path.join(TMP, "preview_base.png"), hide=("yadrostrel_mount", "yadrostrel_mount_ol", "yadrostrel_barrel", "yadrostrel_barrel_ol"))
    print("DONE")

if __name__ == "__main__":
    main()
