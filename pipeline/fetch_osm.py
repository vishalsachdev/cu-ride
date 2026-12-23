import requests,sys,json,os
from common import *
q=f'''[out:json][timeout:180][bbox:{S},{W},{N},{E}];
(way[highway];way[building];relation[building];way["building:part"];relation["building:part"];way[landuse];relation[landuse];way[leisure];relation[leisure];way[natural];relation[natural];way[waterway];way[railway];way[amenity];relation[amenity];way[barrier];way[man_made];way["area:highway"];way[power=line];
node[natural=tree];node[highway];node[amenity];node[barrier];node[tourism];node[historic];node[man_made];node[emergency];node[leisure];node[shop];node[power];way[tourism];way[historic];node[railway];node[place];relation[type=route][route~"bicycle|bus"];);
out body geom qt;'''
for h in ['https://overpass.kumi.systems','https://overpass.private.coffee','https://overpass-api.de']:
    try:
        r=requests.post(h+'/api/interpreter',data={'data':q},headers={'User-Agent':'open-map-build/1.0'},timeout=240)
        print(h,r.status_code,r.text[:80] if r.status_code!=200 else '')
        import re
        if r.status_code!=200: print(re.sub('<[^>]+>','',r.text)[-500:])
        d=r.json(); assert len(d['elements'])>10000 and 'remark' not in d,d.get('remark')
        json.dump(d,open(f'{RAW}/osm.json','w')); print(h,len(d['elements'])); break
    except Exception as e: print(h,'failed',str(e)[:200])
else: sys.exit(1)
