"""Builds the pedestrian set of round five: public/models/people/people.bin + people.json + p<k>_c.webp (1024 px colour) + p<k>_n.webp (512 px normals).
.venv/bin/python -I pipeline/people5_make.py OUTDIR [ids...]     inputs: raw/people_src, raw/people5_src (SOURCES.md); mesh reduction through people5_simplify.mjs (node, meshoptimizer)
"""
import sys, os, json, subprocess, tempfile, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
import people_mh as mh, people_build as pb, people5_build as b5
from people5_build import garment, PK, SYS, coat_len, puffer, inflate, smooth, under, drop, trim, smooth_edge, REG, B

HERE = mh.HERE
def mac(g, age, race, m=0.5, w=0.5, h=0.5): return dict(gender=g, age=age, muscle=m, weight=w, height=h, race=race)
BOOT = (.16, .11, .08)
C, A, F = [0, 0, 1], [0, 1, 0], [1, 0, 0]
def mix(a, b, k): return [x * (1 - k) + y * k for x, y in zip(a, b)]


def loose(p, off): inflate(p, off); return p
def suit(b, d, keep, **k): return garment(b, SYS('clothes', d), regions=True, keep=keep, **k)
def shoe(b, d, mul=None):
    p = garment(b, d, 'shoe', mode='color', name='shoe')
    if mul: p['mul'] = mul
    return p
def collar(b, p, k=0.02): trim(p, b.to_m(b.pivots[B['uarmL']])[1] - 0.17 - k); return p
def hoodie(b): p = garment(b, PK('elvs_hooded_sweat_jacket1'), 'outer', name='hoodie'); inflate(p, 0.006); return p
def knit(b, n=1, reg='outer'): p = garment(b, PK(f'mindfront_knitted_sweater_0{n}'), reg, name='knit'); inflate(p, 0.006); return p
def coat(b, d='toigo_male_double-breasted_suit', k=1.95): p = garment(b, PK(d), regions=True, keep=['outer'], outer=True, name='coat'); inflate(p, 0.008); coat_len(p, b, k); return p
def shirt(b): p = garment(b, PK('elvs_male_shirt_untucked_bd1'), 'top', name='shirt'); inflate(p, 0.005); return p
def tee(b, n='toigo_basic_tucked_t-shirt'): return garment(b, PK(n), 'top', name='tee')
def jeans(b, n, off=0.003): p = garment(b, PK(n), 'bottom', name='jeans'); inflate(p, off); return p
def puff(b): p = garment(b, PK('elvs_hooded_sweat_jacket1'), 'outer', name='puffer'); p['tex'] = {k: v for k, v in p['tex'].items() if k == 'none'}; puffer(p, b); smooth_edge(p, 10); return p
def cardi(b): p = garment(b, PK('mindfront_cardigan_long_open_front'), 'outer', name='cardigan'); inflate(p, 0.005); return p


# outer garments first; every later one is pushed under the earlier ones
ARCH = [
 dict(id='m_jacket', fem=0, age=1, macro=mac(1, .45, C, .55, .5, .6), face={'nose/nose-hump-incr': .5, 'chin/chin-width-incr': .5, 'head/head-rectangular': .5}, skin='young_caucasian_male', hair='short02', wear=lambda b: [garment(b, SYS('clothes', 'male_casualsuit05'), regions=True, outer=True), shoe(b, SYS('clothes', 'shoes05'))]),
 dict(id='m_shirt', fem=0, age=1, macro=mac(1, .42, F, .5, .45, .55), face={'head/head-oval': .6, 'mouth/mouth-scale-horiz-incr': .3}, skin='young_african_male', hair='afro01', wear=lambda b: [shirt(b), tee(b), jeans(b, 'mindfront_male_trousers_2'), shoe(b, PK('punkduck_comfortable_sneakers'))]),
 dict(id='m_coat', fem=0, age=2, macro=mac(1, .66, A, .5, .7, .5), face={'head/head-round': .5, '*': 0} and {'head/head-round': .5, 'nose/nose-width2-incr': .4}, skin='middleage_asian_male', hair='short03', brow='eyebrow006', wear=lambda b: [coat(b), collar(b, knit(b, 2, 'top')), suit(b, 'male_casualsuit01', ['bottom']), shoe(b, PK('mindfront_shoes_oxford_male'))]),
 dict(id='m_knit', fem=0, age=3, macro=mac(1, .88, C, .4, .55, .45), face={'nose/nose-scale-vert-incr': .4, 'chin/chin-jaw-drop-incr': .3}, skin='old_caucasian_male', hair='short01', browk=.6, scalpk=.2, wear=lambda b: [knit(b, 1), collar(b, shirt(b)), jeans(b, 'toigo_wool_pants', .008), shoe(b, PK('mindfront_shoes_oxford_male'))]),
 dict(id='f_hoodie', fem=1, age=1, macro=mac(0, .42, C, .45, .45, .5), face={'head/head-oval': .5, 'nose/nose-point-up': .4}, skin='young_caucasian_female', hair=PK('elvs_hazel_hair'), wear=lambda b: [hoodie(b), jeans(b, 'elvs_disco_pants_skinny', .001), shoe(b, PK('punkduck_tennis_shoes'))]),
 dict(id='f_puffer', fem=1, age=1, macro=mac(0, .45, A, .5, .5, .5), face={'head/head-round': .4}, skin='young_asian_female', hair=PK('culturalibre_hair_18'), wear=lambda b: [puff(b), jeans(b, 'punkduck_female_tight_jeans', .002), shoe(b, PK('toigo_ankle_boots_female'), BOOT)]),
 dict(id='f_coat', fem=1, age=2, macro=mac(0, .58, F, .5, .66, .5), face={'head/head-diamond': .4, 'cheek/*-cheek-volume-incr': .3}, skin='middleage_african_female', hair='afro01', wear=lambda b: [coat(b, 'toigo_female_double-breasted_suit', 1.9), collar(b, knit(b, 2, 'top')), jeans(b, 'mindfront_female_trousers_1', .003), shoe(b, PK('toigo_ankle_boots_female'), BOOT)]),
 dict(id='f_hijab', fem=1, age=1, macro=mac(0, .44, mix(A, C, .5), .5, .5, .48), face={'nose/nose-curve-convex': .3}, skin='young_asian_female', tone=(.93, .86, .8), hair=None, drape='hijab', wear=lambda b: [garment(b, PK('janexx_old_female_sweater'), 'outer', name='longtop'), jeans(b, 'mindfront_female_trousers_1', .008), shoe(b, PK('punkduck_comfortable_sneakers'))]),
 dict(id='m_turban', fem=0, age=1, macro=mac(1, .46, mix(A, C, .5), .6, .5, .6), face={'nose/nose-scale-vert-incr': .4, 'chin/chin-prominent-incr': .3}, skin='young_asian_male', tone=(.84, .74, .66), hair=None, drape='turban', wear=lambda b: [hoodie(b), collar(b, tee(b)), jeans(b, 'punkduck_male_classic_jeans', .004), shoe(b, SYS('clothes', 'shoes03'))]),
 dict(id='f_cardigan', fem=1, age=2, macro=mac(0, .62, C, .45, .5, .5), face={'head/head-invertedtriangular': .4, 'chin/chin-height-incr': .3}, skin='middleage_caucasian_female', hair=PK('elvs_short_side_do'), wear=lambda b: [cardi(b), garment(b, PK('toigo_fisherman_sweater'), 'top', name='sweater'), jeans(b, 'mindfront_female_trousers_1', .003), shoe(b, PK('toigo_ankle_boots_female'), BOOT)]),
 dict(id='m_jog', fem=0, age=1, macro=mac(1, .44, C, .7, .3, .55), face={'head/head-square': .4}, skin='young_caucasian_male2', hair='short03', wear=lambda b: [garment(b, PK('elvs_crude_t-shirt_male'), 'top', name='tee'), jeans(b, 'elvs_disco_pants_skinny', .0), shoe(b, SYS('clothes', 'shoes05'))]),
 dict(id='f_jog', fem=1, age=1, macro=mac(0, .42, mix(C, A, .3), .6, .3, .5), face={'nose/nose-scale-vert-decr': .4}, skin='young_caucasian_female2', hair='ponytail01', wear=lambda b: [garment(b, PK('joepal_crude_t-shirt_female'), 'top', name='tee'), jeans(b, 'elvs_disco_pants_skinny', .0), shoe(b, SYS('clothes', 'shoes05'))]),
 dict(id='f_old', fem=1, age=3, macro=mac(0, .9, C, .45, .6, .42), face={'nose/nose-curve-convex': .3, 'neck/neck-double-incr': .3}, skin='old_caucasian_female', hair=PK('elvs_wavy_bob'), browk=.6, scalpk=.25, wear=lambda b: [puff(b), jeans(b, 'toigo_wool_pants', .01), shoe(b, PK('mindfront_shoes_monk_strap_female'))]),
 dict(id='m_hoodie', fem=0, age=1, macro=mac(1, .43, mix(A, C, .2), .5, .6, .5), face={'head/head-round': .3, 'chin/chin-width-incr': .3}, skin='young_asian_male', hair='short04', wear=lambda b: [hoodie(b), collar(b, tee(b)), jeans(b, 'cortu_cargo_pants', .004), shoe(b, PK('culturalibre_sneakers'))]),
 dict(id='f_long', fem=1, age=1, macro=mac(0, .46, mix(F, C, .5), .5, .55, .52), face={'mouth/mouth-scale-horiz-incr': .3, 'head/head-oval': .3}, skin='young_african_female', tone=(1.25, 1.2, 1.15), hair='long01', wear=lambda b: [knit(b, 2), jeans(b, 'punkduck_female_tight_jeans', .002), shoe(b, PK('punkduck_comfortable_sneakers'))]),
]
SMILE = {'expression/units/caucasian/mouth-corner-puller': .22, 'expression/units/caucasian/eye-left-slit': .12, 'expression/units/caucasian/eye-right-slit': .12}
BUD = {0: dict(head=2400, hands=1500, limbs=300, eye=10**6, lash=120, shoe=1000, pack=520, strap=60, phone=99, cup=99, helmet=420, beanie=360, scarf=360, glasses=260, sock=160, hijab=1300, turban=900, hair=2700, jeans=1500, tee=900, shirt=2000, cloth=2300),
       1: dict(head=420, hands=170, limbs=50, eye=24, lash=0, shoe=170, pack=110, strap=16, phone=99, cup=0, helmet=110, beanie=90, scarf=90, glasses=0, sock=40, hijab=260, turban=200, hair=420, jeans=330, tee=120, shirt=380, cloth=520),
       2: dict(head=90, hands=16, limbs=0, eye=0, lash=0, shoe=36, sock=0, hair=60, jeans=100, tee=30, shirt=100, cloth=240)}


LOCK = {'head', 'hands'}
ARMS = ('uarmL', 'uarmR', 'farmL', 'farmR', 'handL', 'handR')


def glasses(b):
    p = garment(b, PK('spamrakuen_sagerfrogs_glasses_01'), 'glasses', mode='color', name='glasses'); p['tex'] = dict(img=np.full((8, 8, 3), .03, np.float32)); p['W'] = b5.rigid(len(p['P']), 'head'); p['uv'] = p['uv'] % 1.0; return p


def over(p, cl, gap=0.004):
    """hair that dips into a collar or shoulder is lifted onto it"""
    from scipy.spatial import cKDTree
    k = np.unique(cl['tv']); O = cl['P'][k]; N = b5.normals(cl)[k]; d, i = cKDTree(O).query(p['P']); s = ((p['P'] - O[i]) * N[i]).sum(1); m = (d < 0.045) & (s < gap); p['P'] = p['P'] + N[i] * np.where(m, gap - s, 0)[:, None]


def assemble(base, spec):
    spec = dict(spec); spec['face'] = {**SMILE, **spec['face']}; b = b5.Body(base, spec); wear = spec['wear'](b)
    dr = b5.drape(b, spec['drape'], [p for p in wear if p['name'] not in ('shoe', 'jeans')]) if spec.get('drape') else None
    cover = [p for p in wear if p['name'] != 'shoe']
    for i, p in enumerate(wear):
        for q in wear[:i]: under(p, q, cull=0, gap=0.013 if p['name'] in ('tee', 'shirt', 'knit', 'sweater') else 0.006)
    for p in wear[1:]:
        if p['name'] in ('tee', 'shirt', 'knit', 'sweater'): drop(p, b5.W_of(p, ARMS) > 0.35)  # sleeves under a jacket are never seen, and a bent arm pushed them through it
    hair = None
    if spec['hair']:
        d = spec['hair'] if os.path.sep in spec['hair'] else SYS('hair', spec['hair']); hair = garment(b, d, 'hair', mode='hair', name='hair')
        for q in cover:
            if q['name'] != 'jeans': over(hair, q)
    skin = b5.skin_parts(b, spec, hair['P'] if hair else None)
    for s in skin:
        for q in wear + ([dr] if dr else []): under(s, q, gap=0.006, reach=0.035, cull=0)
    leg = [p for p in wear if p['name'] == 'jeans' or 'suit' in p['name']][0]; hem = np.percentile(leg['P'][np.unique(leg['tv'][(leg['R'] == REG['bottom'])[leg['tv']].all(1)])][:, 1], 3)
    for s in skin:
        if s['name'] == 'limbs': drop(s, (s['P'][:, 1] > hem + 0.05) & (b5.W_of(s, ('thighL', 'thighR', 'shinL', 'shinR', 'pelvis')) > 0.5))
    li = [s for s in skin if s['name'] == 'limbs'][0]; ft = (b5.W_of(li, ('footL', 'footR', 'toeL', 'toeR', 'shinL', 'shinR')) > 0.5)[li['tv']].all(1); so = {**li, 'name': 'sock', 'mode': 'color', 'tex': dict(img=np.full((8, 8, 3), .045, np.float32), raw=True), 'P': li['P'].copy(), 'R': np.full(len(li['P']), REG['shoe']), 'tv': li['tv'][ft], 'tt': li['tt'][ft]}; li['tv'] = li['tv'][~ft]; li['tt'] = li['tt'][~ft]; b5.inflate(so, -0.002); skin.append(so)  # what shows between shoe and trouser leg is a dark sock
    if hair: hair['P'] = b5.outward(hair['P'], [s for s in skin if s['name'] == 'head'], 0.004, 0.012)
    fp = b5.face_props(b, spec); body = skin + wear + ([dr] if dr else []); rep = b5.visible_cull([p for p in body if p['name'] != 'hands'], ()); print('  cull', ' '.join(f'{n}:{a}>{c}' for n, a, c in rep)); parts = body + fp + ([hair] if hair else [])
    if spec['id'] not in ('m_jog', 'f_jog'): parts += b5.backpack(b, [q for q in cover if q['name'] != 'jeans' and q['name'] != 'hijab']) + b5.scarf(b) + b5.handheld(b)
    if not spec.get('drape'): parts += b5.beanie(b)
    if spec.get('drape') != 'turban': parts += b5.helmet(b)
    if spec.get('drape') != 'hijab': parts.append(glasses(b))
    return b, [p for p in parts if len(p['tv'])]


def simplify(ws, level, tmp):
    jobs = []; blob = bytearray(); keep = []
    for w in ws:
        t = BUD[level].get(w['name'], BUD[level]['cloth'] if w['name'] not in ('pack', 'strap', 'phone', 'cup', 'helmet', 'beanie', 'scarf', 'glasses', 'tote', 'phones') else 0)
        if t <= 0: continue
        j = dict(nv=len(w['P']), ni=w['T'].size, t=min(t, len(w['T'])), lock=w['name'] in LOCK and level == 0, uvw=0.4 if w['mode'] == 'hair' else 0.7, p=len(blob)); blob += w['P'].astype('<f4').tobytes(); j['a'] = len(blob); blob += np.concatenate([w['N'], w['UV'] / 65535.0], 1).astype('<f4').tobytes(); j['i'] = len(blob); blob += w['T'].astype('<u4').tobytes(); jobs.append(j); keep.append(w)
    js, bi, ou = (os.path.join(tmp, f) for f in ('j.json', 'j.bin', 'o.bin')); open(js, 'w').write(json.dumps(jobs)); open(bi, 'wb').write(blob); r = json.loads(subprocess.run(['node', os.path.join(HERE, 'people5_simplify.mjs'), os.path.join(b5.R5, 'node', 'node_modules', 'meshoptimizer', 'index.js'), js, bi, ou], check=True, capture_output=True, text=True).stdout); ix = np.fromfile(ou, '<u4'); o = 0; P = []; N = []; W = []; R = []; U = []; T = []; off = 0; cnt = {}
    for w, n in zip(keep, r):
        t = ix[o:o + n].reshape(-1, 3); o += n; u, inv = np.unique(t, return_inverse=True); P.append(w['P'][u]); N.append(w['N'][u]); W.append(w['W'][u]); R.append(w['R'][u]); U.append(w['UV'][u]); T.append(inv.reshape(-1, 3) + off); off += len(u); cnt[w['name']] = cnt.get(w['name'], 0) + len(t)
    return dict(P=np.concatenate(P), N=np.concatenate(N), W=np.concatenate(W), R=np.concatenate(R), UV=np.concatenate(U), T=np.concatenate(T)), cnt


def pack_mesh(m, col):
    n = len(m['P']); assert np.abs(m['P']).max() < 3.99 and n < 65536; v = np.zeros(n, dtype=[('p', '<i2', 3), ('r', '<i2'), ('n', 'i1', 3), ('ao', 'u1'), ('c', 'u1', 3), ('x', 'u1'), ('b', 'u1', 4), ('w', 'u1', 4), ('u', '<u2', 2)])
    v['p'] = np.round(m['P'] * 8192); v['r'] = m['R']; v['n'] = np.round(m['N'] / np.maximum(np.linalg.norm(m['N'], axis=1, keepdims=True), 1e-9) * 127); v['ao'] = 255; H = col.shape[0]; x = np.clip((m['UV'][:, 0] / 65535 * H).astype(int), 0, H - 1); y = np.clip((m['UV'][:, 1] / 65535 * H).astype(int), 0, H - 1); v['c'] = np.round(np.clip(col[y, x, :3], 0, 1) * 255)
    bi, bw = pb.top4(m['W']); v['b'] = bi; q = np.round(bw * 255).astype(int); q[:, 0] += 255 - q.sum(1); v['w'] = np.clip(q, 0, 255); v['u'] = m['UV']; return v.tobytes(), m['T'].astype('<u2').tobytes()


if __name__ == '__main__':
    out = sys.argv[1]; ids = sys.argv[2:]; os.makedirs(out, exist_ok=True); base = mh.Base(); blob = bytearray(); index = []; tmp = tempfile.mkdtemp(); picks = [a for a in ARCH if not ids or a['id'] in ids]
    for k, spec in enumerate(picks + [ARCH[0]]):
        far = k == len(picks); b, parts = assemble(base, spec)
        if far: parts = [p for p in parts if p['name'] not in ('pack', 'strap', 'phone', 'cup', 'helmet', 'beanie', 'scarf', 'glasses', 'lash', 'eye')]
        col, nrm, dens = b5.bake(parts); ws = [b5.wedges(p) for p in parts]; hc = np.array(b5.rig_extra(b)['headc'])
        for w in ws:
            if w['name'] == 'hair': r = w['P'] - hc; r[:, 1] *= .6; r /= np.linalg.norm(r, axis=1, keepdims=True); s = np.sign((w['N'] * r).sum(1, keepdims=True)); q = w['N'] * np.where(s == 0, 1, s) * .45 + r; w['N'] = q / np.linalg.norm(q, axis=1, keepdims=True)  # hair is lit as one rounded mass, not as cards
        ent = dict(id='far' if far else spec['id'], fem=spec['fem'], age=spec['age'], height=float(b.to_m(b.v[:base.nbody])[:, 1].max()), pivots=np.round(np.array([b.to_m(p) for p in b.pivots]), 4).tolist(), parts=sorted({p['name'] for p in parts}), **b5.rig_extra(b), lods=[])
        for lv in ((2,) if far else (0, 1)):
            m, cnt = simplify(ws, lv, tmp); vb, ib = pack_mesh(m, col); ent['lods'].append(dict(level=lv, v=len(m['P']), t=len(m['T']), vo=len(blob), io=len(blob) + len(vb))); blob += vb; blob += ib
            while len(blob) % 4: blob += b'\0'
            print(ent['id'], 'L%d' % lv, len(m['T']), cnt if lv == 0 else '', flush=True)
        if not far:
            Image.fromarray(np.round(np.clip(col, 0, 1) * 255).astype(np.uint8), 'RGBA').save(f'{out}/p{k}_c.webp', quality=78, alpha_quality=70, method=6, exact=True); Image.fromarray(np.round(nrm * 255).astype(np.uint8), 'RGB').resize((512, 512), Image.BOX).save(f'{out}/p{k}_n.webp', quality=74, method=6); print('  atlas px/m %.0f' % dens, os.path.getsize(f'{out}/p{k}_c.webp') // 1024, os.path.getsize(f'{out}/p{k}_n.webp') // 1024, 'KB')
        index.append(ent)
    open(out + '/people.bin', 'wb').write(blob); json.dump(dict(v=5, stride=28, regions=REG, arch=index), open(out + '/people.json', 'w'), separators=(',', ':')); print('bytes', len(blob))
