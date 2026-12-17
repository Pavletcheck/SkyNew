"""Live-Blender style check for one yadrostrel level (renders a contact sheet of 4 angles)."""

import bpy
import sys
import os
import math
import json
import time

ROOT = r"C:\Users\pasha\Desktop\SkyNew"
OUT = os.path.join(ROOT, "assets3d")
sys.path.insert(0, os.path.join(OUT, "_template"))
sys.path.insert(0, OUT)

import template_scene as T
import yadrostrel_model as C
import importlib
importlib.reload(T)
importlib.reload(C)

LEVEL = int(os.environ.get("SN_LEVEL", "1"))
ANGLES = [int(a) for a in os.environ.get("SN_ANGLES", "0,45,90,315").split(",")]
OUTDIR = os.path.join(os.environ.get("SN_TMP", r"C:\Users\pasha\AppData\Local\Temp\opencode"), "sn_test")

t0 = time.time()
T.backup_settings("preview")
coll = T.new_collection("SkyNew_Cannon")
info = C.build(LEVEL, coll)
cam = T.setup_rig(coll, ortho_scale=4.4, target=(0, 0, 0.62), resolution=512, samples=24)
T.hide_all_except("SkyNew_Cannon")

for a in ANGLES:
    C.set_angle(info["rig"], a)
    p = os.path.join(OUTDIR, "yadrostrel_L%02d_%03d.png" % (LEVEL, a))
    T.render_still(p)
    print("SHOT", p)

mw = C.muzzle_world(info["rig"], info["muzzle_local"])
print("MUZZLE", list(mw), T.anchor_px(cam, mw))
print("ANCHOR", T.anchor_px(cam, (0, 0, 0)))
print("PX_TILE", round(T.px_per_tile(cam, 512), 2))
print("SECONDS", round(time.time() - t0, 1))
print("DONE")
