"""Encode a list of units tier by tier, then delete their raw PNGs (frees disk).

    python assets3d/tools/encode_sweep.py knight,arbalest,skripun

Raw meta.json stays, so the manifest can always be rebuilt / re-rendered.
"""
import os
import sys
import glob

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import encode_units as E


def main():
    units = sys.argv[1].split(",")
    for u in units:
        for mp in sorted(glob.glob(os.path.join(E.RAW, "units", u, "t*", "meta.json"))):
            E.encode_tier(mp)
        n = 0
        for p in glob.glob(os.path.join(E.RAW, "units", u, "t*", "*.png")):
            os.remove(p)
            n += 1
        print("  freed %d raw png for %s" % (n, u))


if __name__ == "__main__":
    main()
