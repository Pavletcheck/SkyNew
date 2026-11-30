"""Live wall style check: 6 forms at 256px plus a joined 5-tile run."""

import bpy
import sys
import os
import time

ROOT = r"C:\Users\pasha\Desktop\SkyNew"
OUT = os.path.join(ROOT, "assets3d")
TMP = os.environ.get("SN_TMP", r"C:\Users\pasha\AppData\Local\Temp\opencode") + "/sn_test"
sys.path.insert(0, os.path.join(OUT, "_template"))
sys.path.insert(0, OUT)

import template_scene as T
import wall_model as W
import importlib
importlib.reload(T)
importlib.reload(W)

LEVEL = int(os.environ.get("SN_WLEVEL", "1"))
FORMS = os.environ.get("SN_WFORMS", "single,end,straight,corner,tee,cross").split(",")
t0 = time.time()
T.backup_settings("wallpreview")

# --- individual forms
for form in FORMS:
    coll = T.new_collection("SkyNew_Wall")
    info = W.build(LEVEL, form, coll)
    T.setup_rig(coll, ortho_scale=2.2, target=(0, 0, 0.18), resolution=256, samples=24)
    T.hide_all_except("SkyNew_Wall")
    T.render_still(os.path.join(TMP, "wall_L%02d_%s.png" % (LEVEL, form)))
    print("FORM", form, "h", info["height_px"])

# --- joined run: end / straight / cross / straight / corner along +X
coll = T.new_collection("SkyNew_Wall")
layout = [(-2, 0, "end"), (-1, 0, "straight"), (0, 0, "cross"),
          (1, 0, "straight"), (2, 0, "corner")]
made = []
for tx, ty, form in layout:
    coll2 = T.new_collection("SkyNew_Wall_tmp")
    info = W.build(LEVEL, form, coll2)
    ob = info["obj"]
    bpy.data.collections["SkyNew_Wall"].objects.link(ob)
    coll2.objects.unlink(ob)
    ob.location = (tx, ty, 0)
    made.append(ob)
for c in list(bpy.data.collections):
    if c.name == "SkyNew_Wall_tmp" and not c.objects:
        bpy.data.collections.remove(c)
T.setup_rig(coll, ortho_scale=7.4, target=(0, 0.4, 0.35), resolution=512, samples=24)
T.hide_all_except("SkyNew_Wall")
T.render_still(os.path.join(TMP, "wall_join_L%02d.png" % LEVEL))
print("SECONDS", round(time.time() - t0, 1))
