"""Contact sheet of the cloth simulation: raw/rider5/drape.png. Usage: python -I pipeline/rider_look.py [frame ...]"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, rider_prev as rp, people_mh as mh
from PIL import Image
W5 = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'raw', 'rider5'); D = np.load(W5 + '/in.npz'); fs = [int(a) for a in sys.argv[1:]] or [80, 130, 142, 154, 166]; tri = lambda q: np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
X = {}; [X.__setitem__(k, np.load(p)['X']) for k, p in (('tr', W5 + '/drape_trousers_all.npz'), ('jk', W5 + '/drape_jacket_all.npz')) if os.path.exists(p)]; ims = []
for f in fs:
    P, T, C, o = [D['body'][f]], [D['bodyT']], [np.tile([.8, .6, .5], (D['body'].shape[1], 1))], D['body'].shape[1]
    for k, c in (('tr', [.35, .4, .6]), ('jk', [.25, .5, .55])):
        if k in X: P.append(X[k][f]); T.append(tri(D[k + 'Q']) + o); C.append(np.tile(c, (len(X[k][f]), 1))); o += len(X[k][f])
    P, T, C = map(np.concatenate, (P, T, C)); T = np.concatenate([T, T[len(D['bodyT']):][:, [0, 2, 1]]]); N = mh.vertex_normals(P, T[:len(T)]); N = mh.vertex_normals(P, np.concatenate([D['bodyT'], T[len(D['bodyT']):len(D['bodyT']) + (len(T) - len(D['bodyT'])) // 2]]))
    ims.append(rp.render(P, N, T, C, [(0, 5), (90, 0), (-90, 0)], size=640, centre=[0, .85, .05], span=1.45))
o = Image.new('RGB', (ims[0].width, 640 * len(ims))); [o.paste(im, (0, 640 * i)) for i, im in enumerate(ims)]; o.save(W5 + '/drape.png')
