"""Live check for the wall/storage/tower rework and the new citadel."""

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
import storage_model as S
import arbalest_model as A
import citadel_model as CT
import importlib
for m in (T, W, S, A, CT):
    importlib.reload(m)

t0 = time.time()
for lv in (1, 3, 6, 10):
    for form in ("straight_x", "corner_pp", "cross"):
        coll = T.new_collection("SkyNew_Wall")
        W.build(lv, form, coll)
        T.setup_rig(coll, ortho_scale=2.2, target=(0, 0, 0.62), resolution=256, samples=20)
        T.hide_all_except("SkyNew_Wall")
        T.render_still(os.path.join(TMP, "w2_L%02d_%s.png" % (lv, form)))

for lv in (1, 5, 10):
    for fill in (0.0, 1.0):
        coll = T.new_collection("SkyNew_Storage")
        S.build(lv, fill, coll)
        T.setup_rig(coll, ortho_scale=4.4, target=(0, 0, 0.62), resolution=512, samples=20)
        T.hide_all_except("SkyNew_Storage")
        T.render_still(os.path.join(TMP, "s2_L%02d_F%03d.png" % (lv, int(fill * 100))))

for lv in (1, 10):
    coll = T.new_collection("SkyNew_Archer")
    info = A.build(lv, coll)
    T.setup_rig(coll, ortho_scale=4.4, target=(0, 0, 1.15), resolution=512, samples=20)
    T.hide_all_except("SkyNew_Archer")
    A.set_angle(info["rig"], 315)
    T.render_still(os.path.join(TMP, "a2_L%02d_315.png" % lv))

for lv in (1, 5, 10):
    coll = T.new_collection("SkyNew_Citadel")
    info = CT.build(lv, coll)
    cam = T.setup_rig(coll, ortho_scale=6.6, target=(0, 0, 1.15), resolution=768, samples=20)
    T.hide_all_except("SkyNew_Citadel")
    T.render_still(os.path.join(TMP, "c2_L%02d.png" % lv))
    print("CIT", lv, "anchor", T.anchor_px(cam, (0, 0, 0)),
          "flag", T.anchor_px(cam, info["root"].matrix_world @ info["flag_local"]))
print("SECONDS", round(time.time() - t0, 1))
