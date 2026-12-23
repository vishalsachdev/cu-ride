import json,re
from common import *
els=json.load(open(f'{RAW}/osm.json'))['elements']; want=r'Alma Mater$|Foellinger Aud|^State Farm Center|Memorial Stadium|Krannert Center for|^Altgeld Hall$|^Illini Union$|McFarland|Beckman Institute|Grainger Engineering Lib|^Main Library|University Library|Lincoln Hall|Noyes|Henry Admin|Davenport Hall|English Building|Natural History Building|Harker Hall|Engineering Hall|Smith Memorial|Business Instructional|Wohlers|Siebel Center|Huff Hall|Armory|Virginia Theatre|Japan House|Morrow Plots|^Main Quad|South Quad|Bardeen|Round Barn|Dairy Barn|Champaign City|Champaign County Court|Urbana (Free|City)|Illinois Terminal|Lincoln Square|Kinkead|Krannert Art|Spurlock|Crystal Lake|Hessel|West Side Park|Meadowbrook|Arboretum|Observatory|Mumford|Assembly|Foreign Lang|Literatures|Library'
o=[];seen=set()
for e in els:
    t=e.get('tags',{}); n=t.get('name','')
    if not re.search(want,n) or t.get('highway') or (e['type'],e['id']) in seen: continue
    if e['type']!='node' and not (t.keys()&{'building','leisure','landuse','natural','historic','tourism','amenity','man_made'}): continue
    seen.add((e['type'],e['id'])); 
    if e['type']=='node': x,z=ll2xz(e['lon'],e['lat']); s=[0,0]
    else:
        b=e['bounds']; x0,z0=ll2xz(b['minlon'],b['maxlat']); x1,z1=ll2xz(b['maxlon'],b['minlat']); x,z=(x0+x1)/2,(z0+z1)/2; s=[round(x1-x0),round(z1-z0)]
    o.append(dict(id=f"{e['type'][0]}{e['id']}",n=n,x=round(x,1),z=round(z,1),size=s,tags={k:v for k,v in t.items() if re.match('building|height|roof|material|colour|start_date|architect|leisure|natural|historic|man_made',k)}))
json.dump(o,open(f'{ROOT}/docs/landmarks.json','w'),indent=0,ensure_ascii=False)
for r in sorted(o,key=lambda r:r['n']): print(r['id'],r['n'],r['x'],r['z'],r['size'],r['tags'].get('building',''),r['tags'].get('building:levels',''))
