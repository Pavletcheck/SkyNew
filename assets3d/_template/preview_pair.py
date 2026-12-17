"""Live style check for the arbalest tower and gold storage."""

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
import arbalest_model as A
import storage_model as S
import importlib
importlib.reload(T)
importlib.reload(A)
importlib.reload(S)

t0 = time.time()
T.backup_settings("pair")

for lvl in [int(x) for x in os.environ.get("SN_ALV", "1,5,10").split(",")]:
    coll = T.new_collection("SkyNew_Archer")
    info = A.build(lvl, coll)
    cam = T.setup_rig(coll, ortho_scale=4.4, target=(0, 0, 0.62), resolution=512, samples=24)
    T.hide_all_except("SkyNew_Archer")
    for a in [int(x) for x in os.environ.get("SN_ANG", "0,315").split(",")]:
        A.set_angle(info["rig"], a)
        T.render_still(os.path.join(TMP, "arbalest_L%02d_%03d.png" % (lvl, a)))
    print("ARCHER", lvl, "K", round(info["K"], 3), "muzzle", T.anchor_px(cam, A.muzzle_world(info["rig"], info["muzzle_local"])))

for lvl in [int(x) for x in os.environ.get("SN_SLV", "1,5,10").split(",")]:
    for fill in [float(x) for x in os.environ.get("SN_FILL", "0,0.5,1").split(",")]:
        coll = T.new_collection("SkyNew_Storage")
        info = S.build(lvl, fill, coll)
        cam = T.setup_rig(coll, ortho_scale=4.4, target=(0, 0, 0.62), resolution=512, samples=24)
        T.hide_all_except("SkyNew_Storage")
        T.render_still(os.path.join(TMP, "storage_L%02d_F%03d.png" % (lvl, int(fill * 100))))
print("SECONDS", round(time.time() - t0, 1))
