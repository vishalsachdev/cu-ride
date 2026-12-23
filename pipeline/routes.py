"""Add routing permissions and bike parking to a COPY of graph.cut.
Run .venv/bin/python pipeline/routes.py from the repository root.
Source: OpenStreetMap contributors (ODbL), same extract as build_tiles.
"""
import collections
import gzip
import json
from pathlib import Path
import struct

import numpy as np
import shapely as sh
from common import ll2xz

DATA = Path('public/data')
OUT = Path('raw/routes')
YES = {'yes', 'designated', 'permissive', 'official'}
ROADS = {'primary', 'secondary', 'tertiary', 'unclassified', 'living_street',
         'residential', 'primary_link', 'secondary_link', 'tertiary_link', 'service'}


def read(path):
    b = gzip.open(path).read()
    return json.loads(b[4:4+struct.unpack_from('<I', b)[0]])['m']


def buildings(directory=DATA):
    rings = []
    for path in sorted((directory/'t').glob('*.cut')):
        origin = np.array(list(map(int, path.stem.split('_')))) * 256
        for b in read(path)['b']:
            rings.append(sh.Polygon(np.array(b['p']).reshape(-1, 2) / 100 + origin))
    return sh.STRtree(rings)


def sources():
    # Keep only parking pins on this map. A relation is one site, even
    # when its physical racks are on several disconnected strips.
    bounds=sh.box(-5376,-3584,4096,4864)
    def pin(c):
        if -5376<=c.x<4096 and -3584<=c.y<4864:
            racks.add((round(c.x,1),round(c.y,1)))
    segments, racks = {}, set()
    for obj in json.loads(Path('raw/osm.json').read_bytes())['elements']:
        t = obj.get('tags', {})
        if not (t.get('amenity') == 'bicycle_parking' or 'highway' in t):
            continue
        if obj['type']=='relation' and t.get('amenity')=='bicycle_parking':
            rings=[[ll2xz(p['lon'],p['lat']) for p in m['geometry']] for m in obj['members']
                   if m.get('geometry') and m.get('role','') in ('','outer','inner')]
            if rings:
                g=sh.build_area(sh.node(sh.MultiLineString(rings)))
                if not g.is_empty: pin(g.centroid if g.contains(g.centroid) else g.representative_point())
            continue
        geom = [obj] if obj['type'] == 'node' else obj.get('geometry', [])
        pts = [(round(x, 2), round(z, 2)) for x, z in
               (ll2xz(p['lon'], p['lat']) for p in geom)]
        if not pts:
            continue
        if t.get('amenity') == 'bicycle_parking':
            c = sh.Polygon(pts).centroid if len(pts) >= 3 else sh.MultiPoint(pts).centroid
            pin(c)
        if 'highway' in t and t.get('area') != 'yes':
            for a, b in zip(pts, pts[1:]):
                segments.setdefault((*a, *b, t['highway']), []).append(t)
                # clip_graph intersects rounded segments with the map box.
                # Index this exact directed fragment too, never a nearest road.
                if t['highway']=='cycleway' or any(t.get(k) in ('lane','track','shoulder') for k in ('cycleway','cycleway:both','cycleway:left','cycleway:right')):
                    if not all(-5376<=x<=4096 and -3584<=z<=4864 for x,z in (a,b)):
                        part=sh.LineString([a,b]).intersection(bounds)
                        if part.geom_type=='LineString' and not part.is_empty:
                            u,v=np.asarray(part.coords).round(2)
                            if (v-u)@(np.subtract(b,a))<0: u,v=v,u
                            segments.setdefault((*u,*v,t['highway']),[]).append(t)
    return segments, sorted(racks)


def permission(t):
    """Bits 1/2 for forward/backward. No assumed permission on pedestrian ways."""
    h = t['highway']
    if h not in ROADS | {'cycleway', 'path', 'footway', 'pedestrian', 'track'}:
        return 0, ''
    explicit = t.get('bicycle') in YES
    if not explicit and (h not in ROADS | {'cycleway'} or 'bicycle' in t or
                         t.get('vehicle', t.get('access', 'yes')) not in YES):
        return 0, ''
    lanes = {t.get(k) for k in ('cycleway', 'cycleway:both', 'cycleway:left', 'cycleway:right')}
    kind = ('path' if h not in ROADS else 'lane' if lanes & {'lane', 'track', 'opposite_lane', 'opposite_track'}
            else 'shared' if 'shared_lane' in lanes or h == 'living_street' else '')
    one = t.get('oneway', 'yes' if t.get('junction') == 'roundabout' else 'no')
    if t.get('oneway:bicycle') == 'yes':
        one = 'yes'
    # Require a mapped contraflow facility even where the bike exception alone is legal.
    if t.get('oneway:bicycle') == 'no' and kind == 'lane' and (
            t.get('cycleway:left:oneway') in ('-1', 'no') or lanes & {'opposite_lane', 'opposite_track'}):
        one = 'no'
    mask = {'yes': 1, '1': 1, 'true': 1, '-1': 2, 'no': 3}.get(one, 0)
    for direction, bit in [('forward', 1), ('backward', 2)]:
        if t.get('bicycle:' + direction, 'yes') not in YES:
            mask &= ~bit
    return mask, kind


def enrich(graph, directory):
    """Apply the same source permissions to a staged or newly built graph."""
    segments, racks = sources()
    graph['parking'] = racks
    edges = graph['edges']
    lines = [sh.LineString(np.array(e['p']).reshape(-1, 2)) for e in edges]
    blocked = set(buildings(directory).query(lines, predicate='dwithin', distance=.8)[0])
    counts = collections.Counter()
    for i, e in enumerate(edges):
        p = e['p']
        matches = segments.get((*p[:4], e['h']), [])
        # Ambiguous or clipped source segments fail closed.
        rules = {permission(t) for t in matches}
        mask, kind = rules.pop() if len(rules) == 1 else (0, '')
        if i in blocked or lines[i].length < .01:
            mask = 0
        e['bike'] = mask
        e.pop('facility', None)
        if mask and kind:
            e['facility'] = kind
        counts[kind or 'street' if mask else 'excluded'] += 1
        if not matches:
            counts['unmatched'] += 1
    assert counts['unmatched'] < .02 * len(edges)
    print(len(edges), 'edges,', len(blocked), 'within 80 cm of outlines,', len(racks), 'parking locations', counts)
    return graph


def build():
    graph = enrich(read(DATA/'graph.cut'), DATA)
    OUT.mkdir(parents=True, exist_ok=True)
    body = json.dumps({'m': graph, 'a': {}}, separators=(',', ':')).encode()
    (OUT/'graph.cut').write_bytes(gzip.compress(struct.pack('<I', len(body)) + body, mtime=0))


if __name__ == '__main__':
    build()
