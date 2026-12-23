"""Writes the run-time fields of public/landmarks/hero/altgeld.json (hide, skip, lod, collision, night light). altgeld.py runs it after the export."""
import json, os
P = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'landmarks', 'hero', 'altgeld.json')
def write(ring, steps, xc, zf):
    d = json.load(open(P)); d['lod'] = [90, 360, 3500]; d['skip'] = ['Altgeld Hall']; d['hide']['names'] = ['Altgeld Hall']; d['radius'] = 56; zl, n, rise, run = steps; z0 = zl - run - .1
    r2 = lambda a: [round(float(v), 2) for v in a]
    d['collide'] = [r2([v for p in ring for v in p]), r2([6.95, 29.95, 6.95, 33, 17.05, 33, 17.05, 29.95]), r2([xc - 3.1, z0, xc - 3.1, zf, xc + 3.1, zf, xc + 3.1, z0])]      # outline, tower base (lidar), flight of steps
    d['circles'] = [[-8.45, 72.7, 2.9]]                                                                                                     # stair tower in the west court
    d['flood'] = [
        {'pos': [12.8, 15.2, -14.6], 'aim': [12.8, 30, -14.6], 'power': 2.2, 'cone': 89},      # lamps in the bell chamber: the bays glow from inside, as on the night photograph
        {'pos': [2.35, 4.7, -20.4], 'aim': [2.35, 3.2, -18.2], 'power': .55, 'cone': 89},      # portal lantern
        {'pos': [18, 1, -46], 'aim': [12.8, 19, -18.3], 'power': .55, 'cone': 62},             # street light of Green Street on the tower
        {'pos': [-16, 1, -40], 'aim': [-4, 8, -18.2], 'power': .4, 'cone': 70}]
    json.dump(d, open(P, 'w'), indent=1)
