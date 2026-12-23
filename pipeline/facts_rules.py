"""Corrections shared by the full builder and the finished-map patch. No file writes."""
import math
import numpy as np
import shapely as sh

# 2019 3DEP class 6 elevations, metres. Footprint median for each separate
# podium (the upper tail spills across the party wall). For five unsplit
# flat roofs use p95. Match location AND size AND parent, never row order.
# See tools/facts_review.py, tools/facts_years.py and internal/codex-facts-report.md.
ROOFS = {
    # original row: x, z, area, OSM parent, absolute top
    34401: (-509.6, -4.2, 396.7, 'w207763577@7', 242.85),
    34402: (-502.1, -27.9, 96.4, 'w207763577@7', 242.82),
    34443: (-576.0, -359.4, 650.2, 'w227769689@8', 236.96),
    21925: (-207.7, -21.1, 896.3, 'w618401365@6', 229.26),
    34411: (-100.2, -87.9, 636.0, 'w265508784@4', 227.55),
    34446: (-919.0, -143.5, 365.5, 'w234065268@5', 226.72),
    34387: (432.9, 18.3, 280.0, 'w138520012@11', 229.26),
    34348: (-838.5, 298.3, 239.8, 'w905834577@3', 226.80),
    34405: (-710.8, -74.8, 345.6, 'w229945853@5', 225.46),
    34397: (-660.0, 60.2, 549.1, 'w520407402@6', 227.65),
    34398: (-657.4, 32.5, 46.5, 'w520407402@6', 227.09),
    22627: (-1124.0, -748.1, 498.1, None, 233.44),
    24794: (1886.2, -620.3, 261.6, None, 219.19),
    22761: (-1690.1, -1009.2, 683, None, 245.49),
    22625: (-1109.3, -756.4, 98.1, None, 228.09),
    24778: (2150.2, -780.0, 36.7, None, 218.46),
}

# Original centre/area and the OSM polygon independently supported by
# lidar. Do not translate any neighbouring parcel or infer new vertices.
OUTLINES={
    20826: (-1346.22,1180.07,362.36,1092763245),
    23042: (-1459.62,-1296.26,825.3,245487808),
}

def outlines(ways):
    wanted={r[3] for r in OUTLINES.values()}
    return {wid:sh.geometry.polygon.orient(sh.Polygon(a.round(2))) for wid,t,a,_ in ways
            if wid in wanted and 'building' in t and np.array_equal(a[0],a[-1])}

def replacement(g,shapes):
    c=g.centroid
    for x,z,area,wid in OUTLINES.values():
        if wid in shapes and math.hypot(c.x-x,c.y-z)<.2 and abs(g.area-area)<2:
            return shapes[wid]
    return None

def measured(g, sid, base):
    c = g.centroid
    for i, (x,z,a,parent,top) in ROOFS.items():
        if sid == parent and math.hypot(c.x-x,c.y-z)<.35 and abs(g.area-a)<max(1,a*.01):
            h = round(top-base,2)
            if h <= 0:
                raise ValueError(f'Check base of {i}')
            return i, h
    return None

def floors(b):
    # Preserve the source tag, but don't draw the parent's floors in a
    # wing, or an attic as another full storey below the eave.
    if 'l' in b and (b['l']<=0 or b['l']*2>b['h']+.1 or (b.get('pt') and b.get('hs')=='lidar-section')):
        b['sourceLevels'] = b.pop('l')

def park_bridge(g,kind,height):
    # w1312530258 is an elevated corridor. Terrain's minimum-height clamp
    # can turn the former -0.35 m shell into a spurious 1.8 m road barrier.
    return kind=='bridge' and (height<=0 or (height<=1.8 and g.centroid.distance(sh.Point(82.41,-841.47))<.1))

def rebuild(buildings,shapes):
    result = []
    for b in buildings:
        if park_bridge(b['g'],b['c'],b['h_']):
            continue
        outline=replacement(b['g'],shapes)
        if outline is not None: b['g']=outline
        fix=measured(b['g'],b.get('osm') if b.get('parts') else None,b['y'])
        if fix:
            b['h_']=fix[1]
            b['hsrc']='lidar-section' if b.get('parts') else 'lidar-flat'
            b['r']=0
            for k in ('rh','ra','multi'):
                b.pop(k,None)
        result.append(b)
    return result

def trunk_conflict(x,z):
    # Surveyed n3624273722 lies 27 cm from the axis of w1457543029.
    # The restored bridge w1459106461 also triggers the builder rule
    # excluding inferred trunks within 50 cm of a footway corridor.
    return (np.hypot(x+3860.12,z+1071.14)<.03) | (np.hypot(x-3091.5,z+788.5)<.03)

def frontage(q, b):
    # Keep the cited materials. A podium stops before the tower's upper
    # storeys. Never compress twenty-one rows into the remainder.
    if b.get('hs')!='lidar-section': return
    start=q['gf']
    bands=[]
    for band in q['up']:
        top=min(b['h'],band.get('to',b['h']))
        n=min(band['rows'],int((top-start-.5)/2.6))
        if n<1: break
        bands.append(dict(band,rows=n))
        start=top
    q['up']=bands
    if not bands: q['gf']=b['h']

def relation_area(obj,project):
    rings=[]
    for m in obj.get('members',[]):
        if m.get('role','') not in ('','outer','inner'): continue
        points=[project(p['lon'],p['lat']) for p in m.get('geometry',[]) if p]
        if len(points)>1: rings.append(points)
    if rings: return sh.build_area(sh.node(sh.MultiLineString(rings)))
    return sh.Polygon()

AM={'restaurant':2,'fast_food':2,'cafe':2,'ice_cream':2,'food_court':2,'bar':4,'pub':4,'biergarten':4,'nightclub':4,'bank':3}
SHOPSKIP={'vacant','yes','no'}
SERV={'hairdresser','beauty','laundry','massage','tattoo','tailor','dry_cleaning','nails','barber'}
def osm_cls(t):
    a=t.get('amenity')
    if a in AM: return AM[a]
    s=(t.get('shop') or '').split(';')[0]
    if s and s not in SHOPSKIP: return 5 if s in SERV else 1
    return 0

def businesses(elements, project):
    for obj in elements:
        if obj['type']!='relation': continue
        t=obj.get('tags',{})
        if not (t.get('type')=='multipolygon' and t.get('name') and (t.get('shop') or t.get('amenity'))): continue
        if any(k.startswith(('abandoned','disused','was:')) for k in t):continue
        g=relation_area(obj,project)
        if g.is_empty: continue
        p=max(sh.get_parts(g),key=lambda a:a.area).representative_point()
        yield t, round(p.x,1),round(p.y,1)

def racks(ways, relations):
    # Existing point and regular polygon rows stay with paint.build.
    def row(g,t,site=None):
        if g.geom_type=='LineString':
            c=g.interpolate(.5,normalized=True)
            dx,dz=np.subtract(g.coords[-1],g.coords[0])
            length,width=g.length,0
        else:
            c=g.centroid if g.contains(g.centroid) else g.representative_point()
            v=np.diff(np.array(g.minimum_rotated_rectangle.exterior.coords),axis=0)
            d=np.linalg.norm(v,axis=1)
            dx,dz=v[d.argmax()]
            length,width=(d.max(),d.min()) if g.area>=1 else (0,0)
            if site is not None and g.contains(site):
                # Use the site's map pin in its containing strip. Cap the
                # symmetric row at the closer end so no hoop spans a gap.
                c=site
                unit=np.array([dx,dz])/length
                along=(np.array(g.exterior.coords)-[c.x,c.y])@unit
                length=2*min(-along.min(),along.max())
        cap=int(t['capacity']) if t.get('capacity','').isdigit() else max(2,int(length*max(1,width)/1.2))
        return (c.x,c.y,math.atan2(dz,dx),cap,t.get('bicycle_parking','stands'),
                float(length),float(width),t.get('covered')=='yes',t.get('access',''))
    for _,t,a,_ in ways:
        if t.get('amenity')!='bicycle_parking': continue
        if len(a)==2: yield row(sh.LineString(a),t)
        elif t.get('capacity') and len(a)>=4 and np.array_equal(a[0],a[-1]):
            g=sh.Polygon(a)
            if g.is_valid and 0<g.area<1: yield row(g,t)
    for _,t,g in relations:
        if t.get('amenity')=='bicycle_parking':
            for part in sh.get_parts(g):
                if part.area: yield row(part,t,g.centroid)

def add_places(directory,elements,project):
    sites=[]
    for t,x,z in businesses(elements,project):
        if not (-5376<=x<4096 and -3584<=z<4864):continue
        cat=t.get('shop') or t.get('amenity')
        cls=osm_cls(t)
        if not cls: continue
        row=[t['name'],cat,x,z]
        sites.append([t['name'],cls,x,z])
        if not any(u[0]==row[0] and math.hypot(u[2]-x,u[3]-z)<15 for u in directory):
            directory.append(row)
    return sites


def no_such(i):
    """21893: a 5 x 5 m box beside the portico of Davenport Hall. No roof in the 2019 lidar, none in the 2025 photo."""
    return i == 21893
