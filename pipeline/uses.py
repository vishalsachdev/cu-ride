"""Side file public/data/uses.json: ground-floor uses that make a shopfront, [[name, class, x, z]] in world metres.
Class 1 retail, 2 food and drink, 3 bank, 4 bar or pub, 5 personal service (salon, laundry, studio). Sources: OSM shop/amenity tags and Overture places
(confidence > .6, operating_status open); OSM is ODbL 1.0, Overture places are CDLA Permissive 2.0 (parts Apache 2.0 and CC0). A business listed in both within 18 m under one class counts once (OSM wins). Nothing is invented: no source record, no entry.
The buildings system places a shopfront only on a building that holds one of these points, or that OSM tags retail or commercial itself."""
import json,sys,os,re,math,collections
sys.path.insert(0,os.path.dirname(__file__))
from common import *
import duckdb
from facts_rules import businesses, osm_cls
OV={'restaurant':2,'casual_eatery':2,'fast_food_restaurant':2,'cafe':2,'coffee_shop':2,'non_alcoholic_beverage_venue':2,'smoothie_juice_bar':2,'food_and_beverage_store':2,'bakery':2,
    'bar':4,'brewery':4,'pub':4,'nightclub':4,'financial_service':3,'bank_or_credit_union':3,'personal_or_beauty_service':5,'laundry_service':5,'department_store':1,'shopping':1,
    'pharmacy_and_drug_store':1,'convenience_store':1,'specialty_store':1}
def norm(n): return re.sub('[^a-z0-9]','',(n or '').lower())
out=[]; seen=collections.defaultdict(list); osm_all=[]
elements=json.load(open(f'{RAW}/osm.json'))['elements']
for e in elements:
    t=e.get('tags') or {}; c=osm_cls(t)
    if not c or any(k.startswith(('disused','abandoned','was:')) for k in t): continue
    if e['type']=='relation' and t.get('type')=='multipolygon': continue
    if e['type']=='node': lon,lat=e['lon'],e['lat']
    elif 'center' in e: lon,lat=e['center']['lon'],e['center']['lat']
    else:
        g=[q for q in e.get('geometry',[]) if q]
        if not g: continue
        lon=sum(q['lon'] for q in g)/len(g); lat=sum(q['lat'] for q in g)/len(g)
    x,z=ll2xz(lon,lat); out.append([t.get('name') or '',c,round(float(x),1),round(float(z),1)]); seen[c].append((x,z)); osm_all.append((x,z,norm(t.get('name'))))
for t,x,z in businesses(elements,ll2xz):
    c=osm_cls(t)
    if not c or not (-5376<=x<4096 and -3584<=z<4864): continue
    out.append([t['name'],c,x,z]); seen[c].append((x,z)); osm_all.append((x,z,norm(t['name'])))
n_osm=len(out)
db=duckdb.connect(); db.execute('load spatial')
for nm,cat,lon,lat in db.execute("select names.primary,basic_category,ST_X(geometry),ST_Y(geometry) from read_parquet('%s/ov_place.parquet') where confidence>.6 and coalesce(operating_status,'open')='open'"%RAW).fetchall():
    c=OV.get(cat) or (1 if cat and cat.endswith('_store') else 0)
    if not c: continue
    x,z=ll2xz(lon,lat)
    if any(math.hypot(x-a,z-b)<18 for a,b in seen[c]): continue
    nn=norm(nm)
    if nn and any(math.hypot(x-a,z-b)<40 and n2 and (nn in n2 or n2 in nn) for a,b,n2 in osm_all): continue   # the same business under another category: OSM wins
    out.append([nm or '',c,round(float(x),1),round(float(z),1)])
json.dump(out,open(f'{OUT}/uses.json','w'),separators=(',',':'),ensure_ascii=False); print('uses',len(out),'osm',n_osm,collections.Counter(o[1] for o in out))
