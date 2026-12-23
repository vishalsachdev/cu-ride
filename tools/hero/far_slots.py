"""Check, and with --fix repair, the slot number that each far-level vertex carries (public/landmarks/hero/*.bin): it must equal the slot of its triangle group."""
import glob,json,os,struct,sys
import numpy as np
bad=0
for f in sorted(glob.glob(os.path.join(os.path.dirname(__file__),'../../public/landmarks/hero/*.bin'))):
    b=bytearray(open(f,'rb').read()); n=struct.unpack('<I',b[8:12])[0]; h=json.loads(b[12:12+n]); r=next(l for l in h['levels'] if l['kind']=='far')
    o,c=r['sh']; sh=np.frombuffer(b,np.uint8,r['verts']*2,o).reshape(-1,2).copy(); io,ic=r['idx']; ix=np.frombuffer(b,np.uint32 if r['idx32'] else np.uint16,r['tris']*3,io)
    want=sh[:,1].copy()
    for s,a,k in r['groups']: want[ix[a:a+k]]=s
    d=int((want!=sh[:,1]).sum()); print(f"{os.path.basename(f):16s} far verts {r['verts']:6d} wrong slot {d}"); bad+=d>0
    if d and '--fix' in sys.argv: sh[:,1]=want; b[o:o+r['verts']*2]=sh.tobytes(); open(f+'.n','wb').write(b); os.replace(f+'.n',f)
sys.exit(1 if bad and '--fix' not in sys.argv else 0)
