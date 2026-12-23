"""Side-by-side NAIP crop and tile paint (from public/data/t/*.cut) at named intersections: `python pipeline/check_intersections.py out_dir [name ...]`."""
import sys, json, gzip, math, os, numpy as np
from PIL import Image, ImageDraw
from common import *
Image.MAX_IMAGE_PIXELS=None
T=256
def cut(path):
    b=gzip.decompress(open(path,'rb').read()); n=int(np.frombuffer(b[:4],'<u4')[0]); j=json.loads(b[4:4+n]); o=4+n; a={}
    for k,(dt,off,c) in j['a'].items(): a[k]=np.frombuffer(b,dtype='<'+dt,count=c,offset=o+off)
    return j['m'],a
def graph():
    return cut(f'{OUT}/graph.cut')[0]
def find(g,s1,s2):
    A=[e for e in g['edges'] if s1 in (e.get('n') or '')]; B=[e for e in g['edges'] if s2 in (e.get('n') or '')]
    na={n for e in A for n in(e['a'],e['b'])}; nb={n for e in B for n in(e['a'],e['b'])}
    c=na&nb
    return [g['nodes'][i] for i in sorted(c)]
PLACES={'green_wright':(' Green Street',' Wright Street'),'green_lincoln':(' Green Street',' Lincoln Avenue'),'armory_fourth':('Armory Avenue',' Fourth Street'),'university_neil':(' University Avenue',' Neil Street'),'springfield_mathews':('Springfield Avenue','Mathews Avenue')}
COL={0:(255,255,255),1:(255,200,0),2:(240,240,255),3:(30,160,70),4:(40,90,255),5:(220,220,220)}
def main():
    out=sys.argv[1]; os.makedirs(out,exist_ok=True); names=sys.argv[2:] or list(PLACES); g=graph(); img=Image.open(f'{RAW}/naip.jpg'); iw,ih=img.size
    for nm in names:
        pts=find(g,*PLACES[nm]) if nm in PLACES else []
        if not pts: print('no node for',nm); continue
        cx,cz=pts[0]; R=45; SC=900/(2*R)
        lon,lat=xz2ll(np.array([cx-R,cx+R]),np.array([cz-R,cz+R])); u0=(lon[0]-W)/(E-W)*iw; u1=(lon[1]-W)/(E-W)*iw; v0=(N-lat[0])/(N-S)*ih; v1=(N-lat[1])/(N-S)*ih
        # lat decreases with z; v for z+R is larger
        aer=img.crop((int(min(u0,u1)),int(min(v0,v1)),int(max(u0,u1)),int(max(v0,v1)))).resize((900,900))
        pa=Image.new('RGB',(900,900),(70,70,70)); d=ImageDraw.Draw(pa,'RGBA')
        for tx in range(math.floor((cx-R)/T),math.floor((cx+R)/T)+1):
            for tz in range(math.floor((cz-R)/T),math.floor((cz+R)/T)+1):
                f=f'{OUT}/t/{tx}_{tz}.cut'
                if not os.path.exists(f): continue
                m,a=cut(f); gp=a['gp'].reshape(-1,3)/100.; gl=a['gl']; gi=a['gi'].reshape(-1,3)
                cols={0:(78,78,82),1:(92,92,96),2:(100,100,104),3:(90,90,94),4:(110,110,114),5:(150,150,146),6:(120,100,90),7:(70,100,60),8:(70,100,60)}
                P=lambda x,z:((x+tx*T-(cx-R))*SC,(z+tz*T-(cz-R))*SC)
                for tri in gi:
                    l=int(gl[tri[0]]); d.polygon([P(gp[i][0],gp[i][2]) for i in tri],fill=cols.get(l,(60,90,60)))
                if 'bp' in a:
                    bp=a['bp'].reshape(-1,3)/100.; bi=a['bi'].reshape(-1,3); bc=a['bc']
                    for tri in bi: d.polygon([P(bp[i][0],bp[i][2]) for i in tri],fill=COL.get(int(bc[tri[0]]),(255,255,255)))
                for s in m.get('sy',[]):
                    x,z,an,ty=s; X,Z=P(x,z); d.ellipse([X-5,Z-5,X+5,Z+5],outline=(255,0,255)); d.line([X,Z,X+math.cos(an)*14,Z+math.sin(an)*14],fill=(255,0,255),width=2)
        im=Image.new('RGB',(1800,900)); im.paste(aer,(0,0)); im.paste(pa,(900,0)); im.save(f'{out}/{nm}.jpg',quality=88); print(nm,cx,cz)
main()
