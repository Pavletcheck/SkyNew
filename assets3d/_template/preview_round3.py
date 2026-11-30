"""Live check for gold mine + elixir collector."""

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
import mine_model as M
import collector_model as CL
import importlib
for m in (T, M, CL):
    importlib.reload(m)

t0 = time.time()
for lv in (1, 5, 10):
    for fill in (0.0, 1.0):
        coll = T.new_collection("SkyNew_Mine")
        M.build(lv, fill, coll)
        T.setup_rig(coll, ortho_scale=4.4, target=(0, 0, 0.62), resolution=512, samples=20)
        T.hide_all_except("SkyNew_Mine")
        T.render_still(os.path.join(TMP, "m3_L%02d_F%03d.png" % (lv, int(fill * 100))))
for lv in (1, 5, 10):
    for fill in (0.0, 0.5, 1.0):
        coll = T.new_collection("SkyNew_Collector")
        CL.build(lv, fill, coll)
        T.setup_rig(coll, ortho_scale=4.4, target=(0, 0, 0.62), resolution=512, samples=20)
        T.hide_all_except("SkyNew_Collector")
        T.render_still(os.path.join(TMP, "e3_L%02d_F%03d.png" % (lv, int(fill * 100))))
print("SECONDS", round(time.time() - t0, 1))
