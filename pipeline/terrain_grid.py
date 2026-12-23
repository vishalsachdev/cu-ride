"""Fit one continuous lattice, retaining measured crossfall. No tile generation."""
from pathlib import Path
import json, warnings
import numpy as np
from scipy import sparse
import build_tiles as bt
from paint_flat import read, write
from road_flat import lattice

ROOT=Path(__file__).resolve().parents[1]
WORK=ROOT/'raw/terrain'
LIVE=ROOT/'public/data'
DATA=WORK/'review/public/data'


def grid(folder):
    j,a=read(folder/'heights.cut')
    m=j['m']
    return a['h'].reshape(m['h'],m['w'])/100+m['base'],m['x0'],m['z0'],m['step']


def sample(ground,x0,z0,p):
    # At least five independent occupied square metres on each side.
    out=[]
    offsets=np.arange(-1,2)
    for start in range(0,len(p),50000):
        x,z=np.floor(p[start:start+50000]-[x0,z0]).astype(int).T
        yy,xx=z[:,None,None]+offsets[:,None],x[:,None,None]+offsets
        a=ground[yy,xx].reshape(len(x),9)
        with warnings.catch_warnings():
            warnings.simplefilter('ignore', RuntimeWarning)
            out.append(np.where(np.isfinite(a).sum(1)>=5,np.nanmedian(a,1),np.nan))
    return np.concatenate(out)


def segments(edges, spacing):
    parts=[np.array(e['p']).reshape(-1,2) for e in edges]
    edge=np.repeat(np.arange(len(edges)),[len(q)-1 for q in parts])
    a=np.vstack([q[:-1] for q in parts])
    d=np.vstack([q[1:] for q in parts])-a
    length=np.linalg.norm(d,axis=1)
    count=np.maximum(1,np.ceil(length/spacing).astype(int))
    idx=np.repeat(np.arange(len(a)),count)
    t=(np.arange(len(idx))-np.repeat(count.cumsum()-count,count)+.5)/count[idx]
    return a[idx]+t[:,None]*d[idx], (d/np.maximum(length,.001)[:,None])[idx],edge[idx]


def interpolation(G,p):
    h,x,z,s=G
    u,v=((p-[x,z])/s).T
    i,j=u.astype(int),v.astype(int)
    a,b=u-i,v-j
    w=np.stack([(1-a)*(1-b),a*(1-b),(1-a)*b,a*b],1)
    nodes=(j*h.shape[1]+i)[:,None]+[0,1,h.shape[1],h.shape[1]+1]
    return sparse.csr_matrix((w.ravel(),nodes.ravel(),np.arange(len(p)+1)*4),shape=(len(p),h.size))


def roads(G,g,x,z):
    edges=read(DATA/'graph.cut')[0]['m']['edges']
    drive=[e for e in edges if e['h'] not in bt.PATH_KINDS and not e.get('grade')]
    p,t,idx=segments(drive,2.)
    width=np.maximum(1.,np.array([e['w'] for e in drive])[idx]-.8)
    v=t[:,::-1]*[-.5,.5]*width[:,None]
    left,right=p-v,p+v
    diff=sample(g,x,z,right)-sample(g,x,z,left)
    # A slope above four percent needs evidence in the same direction.
    cross=interpolation(G,right)-interpolation(G,left)
    limit=width*.04
    lo=np.fmin(-limit,diff)
    hi=np.fmax(limit,diff)
    def count(h):
        y=cross@h.ravel()
        return int(((y < -limit)&~(diff < -limit) | (y > limit)&~(diff > limit)).sum())
    base=grid(LIVE)[0]
    print('road sections, old and initial unsupported crossfalls',len(p),count(base),count(G[0]))
    # Fit returns to grade on the whole network, including short joins missed
    # by a 30 m outlier scan. Use only supported terrain near the current level.
    ref=sample(g,x,z,p)
    referr=ref-lattice(*G,*p.T)
    ok=np.isfinite(ref)&(abs(referr)<.8)
    A=interpolation(G,p[ok])
    h=G[0].astype(float).ravel()
    support=np.maximum(1,np.asarray(A.sum(axis=0)).ravel())
    for _ in range(7):
        e=ref[ok]-A@h
        h+=A.T@(e-np.clip(e,-.065,.065))/support
    # The earlier 1,190 approved profile records store the original lidar
    # medians. Keep each within the previous 15 cm envelope, including
    # sparse road ends, even if the cross-slope fit moves the same nodes.
    profiles=json.loads((ROOT/'raw/landdata/all_profiles.json').read_text())
    # The two Logan rail cuts are duplicate surveys of one bed. Keep
    # the lattice on that measured line through the transition, where
    # the raised rail embankment used to pull the rider off the bed.
    cuts=json.loads((DATA/'structures_ride.json').read_text())['cuts']
    logan=next(c for c in cuts if c['id']==1286382835)
    bed=np.asarray(logan['p']).reshape(-1,3)
    profiles.append(dict(p=bed[:,:2],prof=bed[:,2]))
    P=interpolation(G,np.vstack([a['p'] for a in profiles]))
    target=np.concatenate([a['prof'] for a in profiles])
    use=np.zeros(len(target),bool)
    # Project violating rows simultaneously. Recheck after smoothing spikes
    # and limiting adjacent steps. Reserve a centimetre for final rounding.
    bad=np.zeros(len(p),bool)
    for it in range(60):
        d=cross@h
        bad|=(d<lo+.012)|(d>hi-.012)
        use|=abs(P@h-target)>.13
        if not (bad.any() or use.any()): break
        # The active set only grows. Include the neighbouring grade
        # limits in the same solve so neither projection undoes the other.
        w=G[0].shape[1]
        pairs=[]
        for axis,step in enumerate((w,1)):
            i,j=np.where(abs(np.diff(h.reshape(G[0].shape),axis=axis))>2.38)
            pair=i*w+j
            pairs.extend(zip(pair,pair+step))
        k=len(pairs)
        S=sparse.csr_matrix((np.tile([1.,-1.],k),np.array(pairs,dtype=int).ravel(),np.arange(k+1)*2),shape=(k,h.size))
        C=sparse.vstack((cross[bad],P[use],S),format='csr')
        lower=np.r_[lo[bad]+.017,target[use]-.115,np.full(k,-2.39)]
        upper=np.r_[hi[bad]-.017,target[use]+.115,np.full(k,2.39)]
        C.eliminate_zeros()
        nodes,C.indices=np.unique(C.indices,return_inverse=True)
        C=sparse.csr_matrix((C.data,C.indices,C.indptr),shape=(C.shape[0],len(nodes)))
        denom=np.asarray(abs(C).sum(0)).ravel()
        scale=np.asarray(abs(C).sum(1)).ravel()
        val=h[nodes]
        for k in range(120):
            e=C@val
            r=e-np.clip(e,lower,upper)
            if abs(r).max()<.002:break
            val-=C.T@(r/np.maximum(scale,.001))/denom
        h[nodes]=val
        if not count(h.round(2)) and abs(P@h-target).max()<.14:
            h=bt.terrain_steps(h.reshape(G[0].shape)).astype(float).ravel()
        if not count(h.round(2)) and abs(P@h-target).max()<.14:break
    new=h.reshape(G[0].shape).round(2)
    print('fit',it,'remaining',count(new),'old/new p95 road error',
          [np.nanpercentile(abs(lattice(b,*G[1:],*p.T)-ref),95) for b in (base,new)])
    peak=abs(P@new.ravel()-target).max()
    print('profile error',peak)
    assert count(new)==0 and peak<=.15
    np.savez(WORK/'sections.npz',p=p,v=v,diff=diff,ref=ref)
    return new


def run():
    src=np.load(ROOT/'raw/lidar.npz')
    g,x,z=src['grnd'],int(src['X0']),int(src['Z0'])
    bt.RAW=str(WORK)
    h,hx,hz=bt.load_height(g,src['bld'],x,z)
    G=(h,hx,hz,bt.HG)
    assert grid(DATA)[1:]==G[1:]
    new=roads(G,g,x,z)
    j,a=read(DATA/'heights.cut')
    a['h']=np.rint((new-j['m']['base'])*100).astype('u2').ravel()
    write(str(DATA/'heights.cut'),j,a)


if __name__=='__main__':
    run()
