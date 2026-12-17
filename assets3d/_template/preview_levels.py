"""Live style check: levels 1 & 10 at a few angles, written to the temp folder."""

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
import yadrostrel_model as C
import importlib
importlib.reload(T)
importlib.reload(C)

LEVELS = [int(x) for x in os.environ.get("SN_LEVELS", "1,10").split(",")]
ANGLES = [int(x) for x in os.environ.get("SN_ANGLES", "0,315").split(",")]

t0 = time.time()
T.backup_settings("preview")
for lvl in LEVELS:
    coll = T.new_collection("SkyNew_Cannon")
    info = C.build(lvl, coll)
    cam = T.setup_rig(coll, ortho_scale=4.4, target=(0, 0, 0.62), resolution=512, samples=24)
    T.hide_all_except("SkyNew_Cannon")
    for a in ANGLES:
        C.set_angle(info["rig"], a)
        T.render_still(os.path.join(TMP, "yadrostrel_L%02d_%03d.png" % (lvl, a)))
    mw = C.muzzle_world(info["rig"], info["muzzle_local"])
    print("L%02d ANCHOR" % lvl, T.anchor_px(cam, (0, 0, 0)), "MUZZLE", T.anchor_px(cam, mw),
          "K", round(info["K"], 3))
print("SECONDS", round(time.time() - t0, 1))
