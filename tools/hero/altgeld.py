"""Altgeld Hall (Nathan Ricker and James M. White, 1896-97; additions 1914, 1919, 1926, 1956). Hero model, second version.

Facts and their sources: tools/hero/altgeld.md. Footprint, anchor, ground and heights from Site('Altgeld Hall') (OSM outline, USGS lidar).
Built in WORLD x,z and shifted to the anchor; y = 0 is site.y. The rock-faced stones (altgeld_stone.py) go only into the near level.
Run on the M2, also after every change of the terrain:  .venv/bin/python tools/hero/altgeld.py && node tools/hero_pack.mjs
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from kit import HERE
import altgeld_parts as A
def build():
    site = Site('Altgeld Hall'); ring = ccw(site.ring); m = Model('altgeld', seed=7); st = A.Stones(5); ax, az = site.anchor
    from live_ground import ground
    A.Y0 = site.y; lo, hi = ground.under(offset_ring(ring, 2.0), site.y); A.GL = lo - .1; A.FT = lo - .5; print('live ground round the building', round(lo, 2), round(hi, 2))
    with m.at((-ax, 0, -az)):
        for tag, f in (('tower', lambda: A.tower(m, st)), ('front', lambda: A.front_gable(m, st)), ('turret', lambda: A.nw_turret(m, st)), ('wings', lambda: A.wings(m, st, ring)), ('roofs', lambda: A.roofs(m)), ('stair turret', lambda: A.stair_turret(m, st))):
            n = m.tris(), st.count() if st.by else 0
            with m.part(tag): f()
            print(f'{tag:14s} plain {m.tris() - n[0]:7d}  stones {st.count() - n[1]:7d}')
    return m, st, site
if __name__ == '__main__':
    m, st, site = build(); print('plain tris', m.tris(), 'slots', m.slots_used())
    check(m); bake_ao(m, max_edge=2.5 if '--fast' not in sys.argv else 6.0); mid = simplify(m, LIMITS[1] * .95, name='altgeld-mid'); far, sh = Model('altgeld-far', lod=1), Model('altgeld-shadow', lod=2)
    from altgeld_far import coarse
    with far.at((-site.anchor[0], 0, -site.anchor[1])): coarse(far, ccw(site.ring)); 
    with sh.at((-site.anchor[0], 0, -site.anchor[1])): coarse(sh, ccw(site.ring), detail=False)
    bake_ao(far, max_edge=9.0)
    near = Model('altgeld'); near.chunks = list(m.chunks)
    ax, az = site.anchor
    with near.at((-ax, 0, -az)): st.put(near, m)
    print('near tris', near.tris(), 'mid', mid.tris(), 'far', far.tris(), 'shadow', sh.tris())
    export('altgeld', dict(near=near, mid=mid, far=far, shadow=sh), info=site.info())
    import altgeld_json, subprocess; altgeld_json.write(ccw(site.ring), A.steps(), A.XC, A.ZF); subprocess.run([sys.executable, os.path.join(HERE, 'build_index.py')], check=True, capture_output=True)
