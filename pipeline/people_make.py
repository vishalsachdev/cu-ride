"""Builds every pedestrian archetype and the generic far body from CC0 MakeHuman data and writes
public/models/people/people.bin + people.json + SOURCES.md-independent contact sheets (raw/people_src/sheets).
Usage: .venv/bin/python -I pipeline/people_make.py [ids...] [--sheet-only]
"""
import sys, os, json, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import people_mh as mh, people_build as pb, people_shell as sh, people_lod as pl, people_preview as pv

R = pb.REG
OUT = os.path.join(mh.HERE, '..', 'public', 'models', 'people')
SHEETS = os.path.join(mh.RAW, 'sheets'); os.makedirs(SHEETS, exist_ok=True)


def skin_png(folder):
    d = os.path.join(mh.A, 'skins', folder); f = sorted(glob.glob(d + '/*.png'))
    if f: return (folder, os.path.basename(f[0]))
    mat = open(glob.glob(d + '/*.mhmat')[0]).read().split('\n')
    name = [l.split()[1] for l in mat if l.startswith('diffuseTexture')][0]
    hit = glob.glob(os.path.join(mh.A, 'skins', '*', name))
    return (os.path.basename(os.path.dirname(hit[0])), name)


def mac(g, age, race, m=0.5, w=0.5, h=0.5):
    return dict(gender=g, age=age, muscle=m, weight=w, height=h, race=race)

C, A_, F = [0, 0, 1], [0, 1, 0], [1, 0, 0]
HIP = 0.76
def coat(M, b, name='coat'):
    sh.shell(M, b, sh.TORSO + sh.ARMS + sh.LEGS, name, R['outer'], placket=True, off=0.02, y_min=0.56, cuff=0.02, skirt=(0.78, 0.56, 0.055), fold=0.02, off_fn=lambda P, N, d: 0.014 * np.clip((0.95 - P[:, 1]) / 0.2, 0, 1))
def hoodie(M, b):
    sh.shell(M, b, sh.TORSO + sh.ARMS, 'hoodie', R['outer'], off=0.022, y_min=0.80, cuff=0.045, fold=0.03, off_fn=lambda P, N, d: 0.035 * np.exp(-((P[:, 1] - 1.40) / 0.05) ** 2) * (P[:, 2] < 0.0))
def cardigan(M, b):
    sh.shell(M, b, sh.TORSO + sh.ARMS, 'cardigan', R['outer'], placket=True, off=0.016, y_min=0.78, cuff=0.04, fold=0.02)
def denim(M, b):
    sh.shell(M, b, sh.TORSO + sh.ARMS, 'denim', R['outer'], placket=True, off=0.014, y_min=0.86, cuff=0.035, fold=0.03)
def sweater(M, b):
    sh.shell(M, b, sh.TORSO + sh.ARMS, 'sweater', R['top'], off=0.01, y_min=0.80, cuff=0.03, fold=0.02)
def vest(M, b):
    sh.shell(M, b, sh.TORSO, 'vest', R['outer'], off=0.028, y_min=0.84, y_max=1.40, ridge=0.007)
def longtop(M, b):
    sh.shell(M, b, sh.TORSO + sh.ARMS, 'longtop', R['top'], off=0.012, y_min=0.66, cuff=0.03, fold=0.02)
def pack(M, b): sh.backpack(M, b)
def phone(M, b): sh.phone(M, b)

ARCH = [
    dict(id='m_jacket', fem=0, age=1, macro=mac(1, .45, C, .55, .5, .6), skin=skin_png('young_caucasian_male'), parts=[dict(kind='garment', folder='clothes', name='male_casualsuit05', diffuse=False, outer=True), dict(kind='shoes', name='shoes05'), dict(kind='hair', name='short02')], shells=[pack, phone], eye='brown'),
    dict(id='m_denim', fem=0, age=1, macro=mac(1, .42, F, .5, .45, .5), skin=skin_png('young_african_male'), parts=[dict(kind='garment', folder='clothes', name='male_casualsuit06', diffuse=False, only=['bottom']), dict(kind='shoes', name='shoes04'), dict(kind='hair', name='afro01')], shells=[denim, pack, phone], eye='brown'),
    dict(id='m_coat', fem=0, age=2, macro=mac(1, .66, A_, .5, .72, .5), skin=skin_png('middleage_asian_male'), parts=[dict(kind='garment', folder='clothes', name='male_casualsuit01', diffuse=False, only=['bottom']), dict(kind='shoes', name='shoes02'), dict(kind='hair', name='short04')], shells=[coat, phone], eye='brown'),
    dict(id='m_cardigan', fem=0, age=3, macro=mac(1, .9, C, .4, .4, .45), skin=skin_png('old_caucasian_male'), parts=[dict(kind='garment', folder='clothes', name='male_casualsuit03', diffuse=False, only=['bottom']), dict(kind='shoes', name='shoes02'), dict(kind='hair', name='short01')], shells=[cardigan], eye='bluegreen'),
    dict(id='f_hoodie', fem=1, age=1, macro=mac(0, .42, C, .45, .45, .45), skin=skin_png('young_caucasian_female'), parts=[dict(kind='garment', folder='clothes', name='female_sportsuit01', diffuse=False, only=['bottom']), dict(kind='shoes', name='shoes05'), dict(kind='hair', name='ponytail01')], shells=[hoodie, pack, phone], eye='brown'),
    dict(id='f_puffer', fem=1, age=1, macro=mac(0, .45, A_, .5, .5, .5), skin=skin_png('young_asian_female'), parts=[dict(kind='garment', folder='clothes', name='female_casualsuit01', diffuse=False, only=['bottom']), dict(kind='shoes', name='shoes06'), dict(kind='hair', name='bob02')], shells=[sweater, vest, pack, phone], eye='brown'),
    dict(id='f_coat', fem=1, age=2, macro=mac(0, .58, F, .5, .68, .5), skin=skin_png('middleage_african_female'), parts=[dict(kind='garment', folder='clothes', name='female_casualsuit01', diffuse=False, only=['bottom']), dict(kind='shoes', name='shoes01'), dict(kind='hair', name='afro01')], shells=[coat, phone], eye='brown'),
    dict(id='f_hijab', fem=1, age=1, macro=mac(0, .44, A_, .5, .5, .5), skin=skin_png('young_asian_female'), parts=[dict(kind='garment', folder='clothes', name='female_casualsuit01', diffuse=False, only=['bottom']), dict(kind='shoes', name='shoes05')], shells=[longtop, lambda M, b: sh.hijab(M, b), pack, phone], eye='brown'),
    dict(id='m_turban', fem=0, age=1, macro=mac(1, .46, A_, .6, .5, .55), skin=skin_png('young_asian_male'), parts=[dict(kind='garment', folder='clothes', name='male_casualsuit06', diffuse=False, only=['bottom']), dict(kind='shoes', name='shoes03')], shells=[denim, lambda M, b: sh.turban(M, b), pack, phone], eye='brown'),
    dict(id='f_blouse', fem=1, age=2, macro=mac(0, .62, C, .45, .5, .5), skin=skin_png('middleage_caucasian_female'), parts=[dict(kind='garment', folder='clothes', name='female_elegantsuit01', diffuse=False), dict(kind='shoes', name='shoes04'), dict(kind='hair', name='bob01')], shells=[phone], eye='bluegreen'),
    dict(id='m_jog', fem=0, age=1, macro=mac(1, .44, C, .75, .3, .55), skin=skin_png('young_caucasian_male'), parts=[dict(kind='garment', folder='clothes', name='male_casualsuit06', diffuse=False, shorts=0.18), dict(kind='shoes', name='shoes05'), dict(kind='hair', name='short03')], shells=[], eye='green'),
    dict(id='f_jog', fem=1, age=1, macro=mac(0, .42, C, .6, .3, .5), skin=skin_png('young_caucasian_female2'), parts=[dict(kind='garment', folder='clothes', name='female_sportsuit01', diffuse=False, only=['bottom']), dict(kind='shoes', name='shoes05'), dict(kind='hair', name='ponytail01')], shells=[lambda M, b: sh.shell(M, b, sh.TORSO + sh.ARMS, 'jogtop', R['top'], off=0.008, y_min=0.88, cuff=0.02)], eye='brown'),
    dict(id='f_old', fem=1, age=3, macro=mac(0, .92, C, .45, .55, .45), skin=skin_png('old_caucasian_female'), parts=[dict(kind='garment', folder='clothes', name='female_casualsuit01', diffuse=False, only=['bottom']), dict(kind='shoes', name='shoes04'), dict(kind='hair', name='bob02')], shells=[coat, phone], eye='bluegreen'),
]
FAR = dict(id='far', fem=0, age=1, macro=mac(.5, .5, C, .5, .5, .5), skin=skin_png('young_caucasian_male'), parts=[dict(kind='garment', folder='clothes', name='male_casualsuit05', diffuse=False, outer=True), dict(kind='shoes', name='shoes05'), dict(kind='hair', name='short02')], shells=[], eye='brown')

NEAR = {'skin': 3600, 'default': 2400}
def budgets(level, M):
    out = {}
    for p in M['parts']:
        n = p['name']; cnt = len(p['T'])
        if n == 'skin': t = {0: 3600, 1: 800, 2: 150}[level]
        elif n in ('low-poly',): t = 0 if level else cnt
        elif n.startswith('eyebrow'): t = 0 if level else cnt
        elif n.startswith('shoes'): t = {0: 600, 1: 130, 2: 40}[level]
        elif n.startswith(('short', 'bob', 'long', 'afro', 'braid', 'pony')): t = {0: 900, 1: 240, 2: 60}[level]
        elif n.startswith('pack'): t = {0: 260, 1: 90, 2: 0}[level] if n == 'pack' else {0: 90, 1: 0, 2: 0}[level]
        elif n == 'phone': t = 0 if level else cnt
        elif n in ('hijab', 'turban', 'beanie'): t = {0: 700, 1: 200, 2: 60}[level]
        else: t = {0: 1900, 1: 600, 2: 200}[level]
        out[n] = t
    return out


def build(spec, levels=(0, 1)):
    M = pb.assemble(mh.Base() if not hasattr(build, 'b') else build.b, spec) if False else pb.assemble(BASE, spec)
    res = {}
    for lv in levels:
        parts = pl.lod_mesh(M['parts'], budgets(lv, M)); res[lv] = pb.merge(dict(parts=parts))
    return M, res


def pack_mesh(m, bones_ok=True):
    P = m['P']; n = len(P)
    assert np.abs(P).max() < 3.99
    vb = np.zeros(n, dtype=[('p', '<i2', 3), ('r', '<i2'), ('n', 'i1', 3), ('ao', 'u1'), ('c', 'u1', 3), ('x', 'u1'), ('b', 'u1', 4), ('w', 'u1', 4)])
    vb['p'] = np.round(P * 8192).astype(np.int16); vb['r'] = m['R'].astype(np.int16)
    N = m['N'] / np.maximum(np.linalg.norm(m['N'], axis=1, keepdims=True), 1e-9); vb['n'] = np.round(N * 127).astype(np.int8); vb['ao'] = np.round(np.clip(m['AO'], 0, 1) * 255)
    vb['c'] = np.round(np.clip(m['C'], 0, 1) * 255).astype(np.uint8)
    bi, bw = pb.__dict__['top4'](m['W']); vb['b'] = bi; wq = np.round(bw * 255).astype(np.int32)
    wq[:, 0] += 255 - wq.sum(1); vb['w'] = np.clip(wq, 0, 255).astype(np.uint8)
    return vb.tobytes(), m['T'].astype('<u2').tobytes()


if __name__ == '__main__':
    BASE = mh.Base()
    ids = [a for a in sys.argv[1:] if not a.startswith('--')]
    meshes = []; blob = bytearray(); index = []
    for spec in ARCH + [FAR]:
        if ids and spec['id'] not in ids and spec['id'] != 'far': continue
        far = spec['id'] == 'far'
        M, res = build(spec, levels=(2,) if far else (0, 1))
        body = M['body']; ent = dict(id=spec['id'], fem=spec['fem'], age=spec['age'], height=float(body.to_m(body.v[:BASE.nbody])[:, 1].max()), pivots=np.round(np.array([body.to_m(p) for p in body.pivots]), 4).tolist(),
                                     parts=sorted({p['name'] for p in M['parts']}), lods=[])
        for lv, m in sorted(res.items()):
            vb, ib = pack_mesh(m); ent['lods'].append(dict(level=lv, v=len(m['P']), t=len(m['T']), vo=len(blob), io=len(blob) + len(vb))); blob += vb; blob += ib
            while len(blob) % 4: blob += b'\0'
        print(spec['id'], [(l['level'], l['t']) for l in ent['lods']], 'h=%.2f' % ent['height'], flush=True)
        index.append(ent)
        sheet = pv.render(res[min(res)], views=((0, 'f'), (40, '3q'), (180, 'b')), H=700); sheet.save(os.path.join(SHEETS, spec['id'] + '.png'))
    os.makedirs(OUT, exist_ok=True)
    if not ids:
        open(os.path.join(OUT, 'people.bin'), 'wb').write(blob)
        json.dump(dict(bones=[dict(n=b[0], p=b[1]) for b in pb.BONES], regions=pb.REG, arch=index), open(os.path.join(OUT, 'people.json'), 'w'), separators=(',', ':'))
        print('bytes', len(blob))
