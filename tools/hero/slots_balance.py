"""Hero material slots: one colour per slot (`rgb`, sRGB, read from photographs) rules both levels.
The near level multiplies a texture by `tint`; this script sets tint = colour / mean texture colour (linear light), so near, middle and far agree.
Run after every change of an `rgb` or a texture:  .venv/bin/python tools/hero/slots_balance.py   (--check only compares and exits 1 on a difference)"""
import json,os,sys
import numpy as np
from PIL import Image
R=os.path.join(os.path.dirname(__file__),'../../public/'); P=R+'landmarks/hero/slots.json'
lin=lambda c: np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
d=json.load(open(P)); S=d['slots']; M={}; bad=0
for k,v in S.items():
    t=v['tex']
    if not t: continue
    if t not in M: M[t]=lin(np.asarray(Image.open(f'{R}tex/{t}_c.webp').convert('RGB'))/255.).reshape(-1,3).mean(0)
    want=lin(np.array([int(v['rgb'][i:i+2],16) for i in (1,3,5)])/255.)/M[t]
    if np.abs(want/np.array(v['tint'])-1).max()>.02: bad+=1; print('tint',k,v['tint'],'->',want.round(3).tolist())
    v['tint']=[round(float(x),3) for x in want]
if '--check' in sys.argv: sys.exit(1 if bad else 0)
with open(P+'.n','w') as f: f.write('{\n'+',\n'.join(f'  {json.dumps(k)}: '+(json.dumps(v) if k!='slots' else '{\n'+',\n'.join(f'    {json.dumps(a)}: {json.dumps(b)}' for a,b in v.items())+'\n  }') for k,v in d.items())+'\n}\n')
os.replace(P+'.n',P)
