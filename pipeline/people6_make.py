"""Builds the pedestrian set of round six: people.bin + people.json + p<k>_c.webp (1024 px colour) + p<k>_n.webp (normals).
.venv/bin/python -I pipeline/people6_make.py OUTDIR [ids...]   one body per process: `--part ID OUTDIR` writes OUTDIR/part_<id>.pkl, `--join OUTDIR` packs them. Inputs as round five (SOURCES.md) plus Blender for the cloth pass."""
import sys, os, json, tempfile, pickle, shutil
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree
import people_mh as mh, people_build as pb, people5_build as b5, people5_make as m5, people6_build as b6
from people5_build import garment, PK, SYS, coat_len, inflate, smooth, under, drop, trim, REG, B
from people5_make import mac, mix, C, A, F, BOOT, shoe, glasses, over, SMILE, ARMS

BLENDER = os.environ.get('BLENDER', '/opt/homebrew/bin/blender')
def fab(p, f, **k): p['fab'] = f; p.update(k); return p
def sysg(b, d, keep, outer=False, name=None, **k): return garment(b, SYS('clothes', d), regions=True, keep=keep, outer=outer, name=name)
def collar(b, p): drop(p, b5.W_of(p, ARMS) > .5); p.pop('fab', None); big_only(p); return p  # worn under something: no sleeves, no cloth pass
def big_only(p, share=.05):
    """without buttons and other bits that end up as ragged spots"""
    import scipy.sparse as sp; from scipy.sparse.csgraph import connected_components
    q = np.unique(np.round(p['P'] * 5000).astype(np.int64), axis=0, return_inverse=True)[1].ravel(); t = q[p['tv']]; e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]]]); _, l = connected_components(sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(q.max() + 1,) * 2), False); c = l[t[:, 0]]; n = np.bincount(c); k = n[c] > n.max() * share; p['tv'] = p['tv'][k]; p['tt'] = p['tt'][k]
def inflated(p, d=.008): inflate(p, d); return p
def hoodie(b, f='hoodie'): p = garment(b, PK('elvs_hooded_sweat_jacket1'), 'outer', name='hoodie'); inflate(p, .008); return fab(p, f, cuff=.12)
def knit(b, n=1, reg='outer'): p = garment(b, PK(f'mindfront_knitted_sweater_0{n}'), reg, name='knit'); big_only(p); inflate(p, .007); return fab(p, 'knit', cuff=.08)
def shirt(b): p = garment(b, PK('elvs_male_shirt_untucked_bd1'), 'top', name='shirt'); inflate(p, .006); return fab(p, 'shirt')
def tee(b, n='toigo_basic_tucked_t-shirt'): p = garment(b, PK(n), 'top', name='tee'); inflate(p, .004); return fab(p, 'tee')
def pants(b, n, f='jeans', off=.004): p = garment(b, PK(n), 'bottom', name='jeans'); inflate(p, off); return fab(p, f)
def coat(b, d='toigo_male_suit_tie_and_jacket', k=1.95): p = garment(b, PK(d), regions=True, keep=['outer'], outer=True, name='coat'); inflate(p, .012); coat_len(p, b, k, flare=.05); return fab(p, 'coat', closed=1)
def cardi(b):
    p = garment(b, PK('mindfront_cardigan_long_open_front'), 'outer', name='cardigan'); drop(p, (p['P'][:, 1] < b5.hipy(b) - .10) | ((np.abs(p['P'][:, 0]) < .075) & (p['P'][:, 2] > b.to_m(b.pivots[B['chest']])[2] + .05))); q = np.unique(np.round(p['P'] * 5000).astype(np.int64), axis=0, return_inverse=True)[1].ravel(); t = q[p['tv']]; e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]]]); import scipy.sparse as sp; from scipy.sparse.csgraph import connected_components
    _, l = connected_components(sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(q.max() + 1,) * 2), False); c = l[t[:, 0]]; n = np.bincount(c); k = n[c] > n.max() * .12; p['tv'] = p['tv'][k]; p['tt'] = p['tt'][k]; inflate(p, .008); return fab(p, 'knit')  # to the hip, without the loose bow on the chest
def puff(b): p = garment(b, PK('elvs_hooded_sweat_jacket1'), 'outer', name='puffer'); p['tex'] = {}; smooth(p, 4); inflate(p, .014); return fab(p, 'puffer', cuff=.15, quilted=.085)

S6 = {k['id']: k for k in m5.ARCH}
def like(i, **k): d = dict(S6[i]); d.update(k); return d
def outfit(b, d, outer=None, shoes='shoes05'):
    w = []
    if outer: w += [fab(sysg(b, d, ['outer'], True, 'jacket'), 'jacket', cuff=.06, closed=1), collar(b, sysg(b, d, ['top'], True, 'shirt'))]
    return w + [fab(sysg(b, d, ['bottom'], bool(outer), 'jeans'), 'jeans')]
def skirt(b): p = garment(b, PK('toigo_long_full_skirt'), 'bottom', name='skirt'); inflate(p, .004); b5.hang(p, b, np.ones(len(p['P']), bool), b5.hipy(b) + .04); p['tex'] = {}; return fab(p, 'skirt')
def longtop(b): p = garment(b, PK('janexx_old_female_sweater'), 'outer', name='longtop'); inflate(p, .008); return fab(p, 'knit')
def polo(b): p = garment(b, PK('namuhekam_male_polo_shirt'), 'top', name='shirt'); inflate(p, .006); return fab(p, 'shirt')
def fisher(b): p = garment(b, PK('toigo_fisherman_sweater'), 'top', name='sweater'); inflate(p, .008); return fab(p, 'knit', cuff=.06)
def crude(b, n): p = garment(b, PK(n), 'top', name='tee'); inflate(p, .006); return fab(p, 'tee')
SNEAK, TENNIS, OXF, MONK, ANKLE = (lambda b: shoe(b, PK('punkduck_comfortable_sneakers'))), (lambda b: shoe(b, PK('punkduck_tennis_shoes'))), (lambda b: shoe(b, PK('mindfront_shoes_oxford_male'))), (lambda b: shoe(b, PK('mindfront_shoes_monk_strap_female'))), (lambda b: shoe(b, PK('toigo_ankle_boots_female'), BOOT))
RUN = TENNIS  # not shoes05 (its painted side stripes look like a brand's) and not the brown sneakers (panels of a known model)

# outer garments first; every later one goes under the earlier ones. The order is the one of ARCH in src/systems/people_look.ts
ARCH = [
 like('m_jacket', wear=lambda b: outfit(b, 'male_casualsuit05', 1) + [RUN(b)]),
 like('m_shirt', wear=lambda b: [shirt(b), collar(b, tee(b)), pants(b, 'punkduck_male_classic_jeans'), SNEAK(b)]),
 like('m_coat', hair='short02', wear=lambda b: [coat(b), collar(b, knit(b, 2, 'top')), pants(b, 'toigo_wool_pants', 'slacks', .008), OXF(b)]),
 like('m_knit', wear=lambda b: [fab(inflated(garment(b, PK('toigo_fisherman_sweater'), 'outer', name='knit')), 'knit', cuff=.06), collar(b, tee(b)), pants(b, 'toigo_wool_pants', 'slacks', .008), OXF(b)]),
 like('f_hoodie', wear=lambda b: [hoodie(b), pants(b, 'elvs_disco_pants_skinny', 'tights', .002), TENNIS(b)]),
 like('f_puffer', wear=lambda b: [puff(b), pants(b, 'punkduck_female_tight_jeans', 'jeans', .002), ANKLE(b)]),
 like('f_coat', hairk=.65, wear=lambda b: [coat(b, 'toigo_female_suit_2', 1.8), collar(b, knit(b, 2, 'top')), pants(b, 'punkduck_female_tight_jeans', 'jeans', .002), ANKLE(b)]),
 like('f_hijab', skin='onlytheghosts_young_eurasian_female', tone=(.95, .88, .82), wear=lambda b: [longtop(b), skirt(b), SNEAK(b)]),
 like('m_turban', beard=.020, skin='toigo_light_skin_male_bronze', tone=(.66, .73, .75), browk=.2, wear=lambda b: [hoodie(b), collar(b, tee(b)), pants(b, 'punkduck_male_classic_jeans'), shoe(b, SYS('clothes', 'shoes03'))]),
 like('f_cardigan', wear=lambda b: [cardi(b), fisher(b), pants(b, 'punkduck_female_tight_jeans', 'jeans', .002), ANKLE(b)]),
 like('m_jog', hair='short01', wear=lambda b: [crude(b, 'elvs_crude_t-shirt_male'), pants(b, 'elvs_disco_pants_skinny', 'tights', .002), RUN(b)]),
 like('f_jog', wear=lambda b: [crude(b, 'joepal_crude_t-shirt_female'), pants(b, 'elvs_disco_pants_skinny', 'tights', .002), RUN(b)]),
 like('f_old', wear=lambda b: [puff(b), pants(b, 'toigo_wool_pants', 'slacks', .008), MONK(b)]),
 like('m_hoodie', hair='short02', wear=lambda b: [hoodie(b), collar(b, tee(b)), pants(b, 'mindfront_male_trousers_2', 'jeans'), SNEAK(b)]),
 like('f_long', tone=(1.2, 1.15, 1.1), wear=lambda b: [knit(b, 2), pants(b, 'punkduck_female_tight_jeans', 'jeans', .002), SNEAK(b)]),
 dict(id='m_denim', fem=0, age=1, macro=mac(1, .47, mix(C, A, .3), .6, .55, .5), face={'head/head-oval': .4, 'nose/nose-width2-incr': .3, 'chin/chin-prominent-incr': .3}, skin='toigo_light_skin_male_bronze', tone=(.76, .87, .91), hair='short01', stubble=.38, browk=.2, wear=lambda b: [fab(sysg(b, 'male_casualsuit01', ['top', 'outer'], False, 'jacket'), 'jacket', cuff=.06, closed=1), collar(b, tee(b)), pants(b, 'punkduck_male_classic_jeans'), SNEAK(b)]),
 dict(id='f_skirt', fem=1, age=1, macro=mac(0, .45, mix(C, A, .4), .5, .5, .47), face={'head/head-oval': .5, 'nose/nose-scale-vert-incr': .3, 'mouth/mouth-scale-horiz-incr': .2}, skin='cutoff3d_indian_female_skin', hair='ponytail01', browk=.2, wear=lambda b: [fisher(b), skirt(b), ANKLE(b)]),
 dict(id='m_polo', fem=0, age=2, macro=mac(1, .64, F, .55, .68, .55), face={'head/head-square': .4, 'nose/nose-width2-incr': .3}, skin='middleage_african_male', hair='afro01', hairk=.45, stubble=.30, wear=lambda b: [polo(b), pants(b, 'toigo_wool_pants', 'slacks', .008), OXF(b)]),
 dict(id='m_stripe', fem=0, age=1, macro=mac(1, .45, mix(C, A, .45), .45, .5, .48), face={'head/head-oval': .5, 'nose/nose-hump-incr': .4, 'chin/chin-height-incr': .3}, skin='toigo_light_skin_male_bronze', tone=(.60, .65, .67), hair='short01', browk=.2, wear=lambda b: [fab(sysg(b, 'male_casualsuit03', ['top'], False, 'shirt'), 'shirt', cuff=.05), pants(b, 'mindfront_male_trousers_2', 'jeans'), SNEAK(b)]),
]


def assemble(base, spec, tmp):
    spec = dict(spec); spec['face'] = {**SMILE, **spec['face']}; b = b5.Body(base, spec); rest = b6.Rest(b); wear = spec['wear'](b); hair = None
    if spec['hair']: d = spec['hair'] if os.path.sep in spec['hair'] else SYS('hair', spec['hair']); hair = garment(b, d, 'hair', mode='hair', name='hair')
    shoes = [p for p in wear if p['name'] == 'shoe']; b6.cloth(rest, [p for p in wear if p.get('fab')], shoes, tmp, BLENDER)
    for p in wear:
        if not p.get('fab') and p['name'] != 'shoe': p['P'] = rest.move(p['P'], p['W'])
    if hair: hair['P'] = rest.move(hair['P'], hair['W'])
    rest.commit()
    for p in wear:
        if p.get('quilted'): c = b5.axis_coord(b, p['P'], p['W']); st = p['quilted']; inflate(p, lambda P, N: .010 + .008 * (np.abs(np.sin(np.pi * c / st)) ** .55 * 2 - 1))
    dr = b6.turban6(b) if spec.get('drape') == 'turban' else b6.hijab6(b, [p for p in wear if p['name'] not in ('shoe', 'jeans', 'skirt')], tmp, BLENDER) if spec.get('drape') else None; cover = [p for p in wear if p['name'] != 'shoe']
    for p in wear:
        if p.get('soft'): b6.unline(p, dict(P=b.to_m(b.v[:b.base.nbody]), tv=b.base.tv))
    low = [p for p in wear if p['name'] in ('jeans', 'skirt')]
    for p in wear:  # a top falls over the waistband: its lower edge lies outside trousers and skirt all the way round
        if p.get('soft') and p not in low: tor = b5.W_of(p, ARMS) < .3; lo = np.percentile(p['P'][tor][:, 1], 2); z = tor & (p['P'][:, 1] < lo + .16); k = np.clip((lo + .16 - p['P'][z, 1]) / .05, 0, 1)[:, None]; Q = p['P'][z]; p['P'][z] = Q + (b5.outward(Q, low, .008, .05) - Q) * k
    for i, p in enumerate(wear):
        for q in wear[:i]: b6.tuck(p, q, gap=.009 if p['name'] in ('tee', 'shirt', 'knit', 'sweater') else .012)
    for p in wear[1:]:
        if p['name'] in ('tee', 'shirt', 'knit', 'sweater'): drop(p, b5.W_of(p, ARMS) > .35)
    if hair:
        for q in cover:
            if q['name'] not in ('jeans', 'skirt'): over(hair, q)
    skin = b5.skin_parts(b, spec, hair['P'] if hair else None); tx = skin[0]['tex']['img']; lum = tx @ np.array([.3, .59, .11]); from scipy.ndimage import gaussian_filter as gf; hp = np.clip((lum - gf(lum, 5)) * 2.2 + .5, 0, 1).astype(np.float32)
    for s in skin: s['tex'] = dict(s['tex'], bump=np.repeat(hp[:, :, None], 4, 2))
    for s in skin:
        P0 = s['P'].copy()
        for q in wear + ([dr] if dr else []): b6.tuck(s, q, gap=.007, reach=.035)
        if s['name'] == 'hands': s['P'] = P0  # hands hang free beside the hips
        if s['name'] == 'head':  # the face itself never moves: lids, brows and lips stay as they are
            m = b6.face_marks(b); d = np.sqrt((P0[:, 0] / .080) ** 2 + ((P0[:, 1] - (m['chin'] + m['c'][1] + .075) / 2) / ((m['c'][1] + .075 - m['chin']) / 2 + .004)) ** 2); k = np.clip((1.12 - d) / .12, 0, 1) * np.clip((P0[:, 2] - m['c'][2] - .01) / .02, 0, 1); s['P'] = s['P'] + (P0 - s['P']) * k[:, None]
    tops = [p for p in wear if p['name'] not in ('jeans', 'skirt', 'shoe')]; shut = tops[1] if tops[0]['name'] in ('jacket', 'cardigan') and len(tops) > 1 else tops[0]; tor = b5.W_of(shut, ARMS) < .3; lo = np.percentile(shut['P'][np.intersect1d(np.where(tor)[0], np.unique(shut['tv']))][:, 1], 8)
    for p in low: drop(p, p['P'][:, 1] > lo + .055)  # no waistband under a closed top
    for i, p in enumerate(wear):  # layers that never show go, so they cannot poke through
        if i and p['name'] in ('tee', 'shirt', 'knit', 'sweater'): b6.bury(p, wear[:i], rest, wear[0]['name'] in ('jacket', 'coat', 'cardigan'))
    for q in skin:
        if q['name'] != 'limbs': continue
        hp = np.stack([(lambda M: M[:, :3] @ rest.piv0[B[h]] + M[:, 3])(b6.arm_mats(rest.piv0, 1.0)[B[h]]) for h in ('handL', 'handR')]); sl = wear[0]['P'][b5.W_of(wear[0], ('farmL', 'farmR', 'handL', 'handR')) > .6]; full = len(sl) > 20 and all(np.linalg.norm(sl - x, axis=1).min() < .08 for x in hp)  # sleeves that reach the wrist
        if full: drop(q, (b5.W_of(q, ARMS) < .3) & (q['P'][:, 1] < rest.piv0[B['uarmL']][1] - .16) & (b5.W_of(q, ('pelvis', 'spine', 'chest')) > .5))
        q['bare'] = not full
        if full: b6.bury(q, [p for p in cover if p['name'] not in ('jeans', 'skirt')], rest, False)
    leg = [p for p in wear if p['name'] in ('jeans', 'skirt')][0]; hem = np.percentile(leg['P'][np.unique(leg['tv'])][:, 1], 3)
    for s in skin:
        if s['name'] == 'limbs': drop(s, (s['P'][:, 1] > hem + .05) & (b5.W_of(s, ('thighL', 'thighR', 'shinL', 'shinR', 'pelvis')) > .5))
    li = [s for s in skin if s['name'] == 'limbs'][0]; ft = (b5.W_of(li, ('footL', 'footR', 'toeL', 'toeR', 'shinL', 'shinR')) > .5)[li['tv']].all(1); so = {**li, 'name': 'sock', 'mode': 'color', 'tex': dict(img=np.full((8, 8, 3), .045, np.float32), raw=True), 'P': li['P'].copy(), 'R': np.full(len(li['P']), REG['shoe']), 'tv': li['tv'][ft], 'tt': li['tt'][ft]}; li['tv'] = li['tv'][~ft]; li['tt'] = li['tt'][~ft]; inflate(so, -.002); skin.append(so)
    so = [s for s in skin if s['name'] == 'sock']
    for s in so:  # inside the shoe there is no foot to see (toes came through the leather)
        for sg in (1, -1):
            sv = [q['P'][np.unique(q['tv'])] for q in shoes]; sv = np.concatenate(sv); sv = sv[sv[:, 0] * sg > 0]; drop(s, (s['P'][:, 0] * sg > 0) & (s['P'][:, 1] < np.percentile(sv[:, 1], 98) - .035))
    head = [s for s in skin if s['name'] == 'head'][0]
    if spec.get('hairk') and hair: k = spec['hairk']; dd, i = cKDTree(head['P']).query(hair['P']); hair['P'] = head['P'][i] + (hair['P'] - head['P'][i]) * k  # cut short
    if hair:
        hair['P'] = b5.outward(hair['P'], [head], .004, .012); k = np.unique(head['tv'])
        while b6.med_edge(hair) > .011 and len(hair['tv']) < 7000: b6.subdivide(hair)
        if spec.get('edge', os.path.basename(str(spec['hair'])) in ('short02', 'short04', 'short01', 'ponytail01', 'short03', 'elvs_50s_updo', 'braid01')): hair['edge'] = b6.soft_edge(hair, head['P'][k], None, b)
    fp = b5.face_props(b, spec) + ([b6.beard6(b, head, spec['beard'])] if spec.get('beard') else []); body = skin + wear + ([dr] if dr else []); rep = b6.cull_safe([p for p in body if p['name'] != 'hands']); print('  cull', ' '.join(f'{n}:{a}>{c}' for n, a, c in rep)); parts = body + fp + ([hair] if hair else [])
    parts = [p for p in parts if len(p['tv'])]
    for p in parts: p['Nv'] = b6.vol_normals(p, .022 if p['name'] != 'puffer' else .012) if p.get('soft') else (p['N'] if p['N'] is not None else b5.normals(p)); p['N'] = p['Nv']
    b6.shade(parts); extra = []
    for q in parts:
        if q['name'] in ('head', 'hands', 'eye', 'lash', 'turban', 'hijab'): q['ao'] = 1 - (1 - q['ao']) * .5
        elif q['mode'] != 'hair': q['ao'] = np.maximum(q['ao'], .22)  # skin lets light through: eye hollows and finger gaps are never as dark as cloth
    if spec.get('stubble'):
        p = b6.beard6(b, head, .004); hv = [q for q in parts if q['name'] == 'head'][0]; d, i = cKDTree(p['P']).query(hv['P']); hv['ao'] = hv['ao'] * (1 - spec['stubble'] * np.where(d < .012, p['edge'][i] / max(p['edge'].max(), 1e-3), 0))
    if spec['id'] not in ('m_jog', 'f_jog'): extra += b5.backpack(b, [q for q in cover if q['name'] not in ('jeans', 'skirt')]) + b5.scarf(b) + b5.handheld(b) + b6.tote(b)
    if not spec.get('drape'): extra += b5.beanie(b)
    if spec.get('drape') != 'turban': extra += b5.helmet(b)
    if spec.get('drape') != 'hijab': extra.append(glasses(b))
    if not spec.get('drape'): extra += b6.headphones(b)
    for p in extra: p['Nv'] = p['N'] = b5.normals(p); p['ao'] = np.ones(len(p['P']))
    return b, parts + extra


def reduce(ws, level, tmp):
    """m5.simplify with this round's budgets; hems, cuffs and front edges of clothes keep their line"""
    m5.BUD[0].update(head=2100, hands=1100, hair=2300, cloth=2500, jeans=1500, hijab=2200, turban=2000, helmet=360, beanie=300, scarf=320, tote=200, phones=200, skirt=1500, beard=500); m5.BUD[1].update(hands=150, hair=400, hijab=320, turban=260, tote=40, phones=40, skirt=300, beard=70, cloth=560)
    m5.LOCK |= {'jacket', 'coat', 'shirt', 'hoodie', 'knit', 'tee', 'sweater', 'cardigan', 'puffer', 'longtop', 'hijab', 'skirt'}; return m5.simplify(ws, level, tmp)


def one(out, spec, lods=(0, 1), far=False):
    tmp = tempfile.mkdtemp(); base = mh.Base(); b, parts = assemble(base, spec, tmp)
    if far: parts = [p for p in parts if p['name'] not in ('tote', 'phones', 'pack', 'strap', 'phone', 'cup', 'helmet', 'beanie', 'scarf', 'glasses', 'lash', 'eye')]
    col, nrm, dens = b6.bake(parts); ws = [b5.wedges(p) for p in parts]; ex = b5.rig_extra(b); hc = np.array(ex['headc'])
    for w in ws:
        if w['name'] == 'hair': r = w['P'] - hc; r[:, 1] *= .6; r /= np.linalg.norm(r, axis=1, keepdims=True); s = np.sign((w['N'] * r).sum(1, keepdims=True)); q = w['N'] * np.where(s == 0, 1, s) * .6 + r; w['N'] = q / np.linalg.norm(q, axis=1, keepdims=True)
    ent = dict(id='far' if far else spec['id'], fem=spec['fem'], age=spec['age'], height=float(b.to_m(b.v[:base.nbody])[:, 1].max()), pivots=np.round(b.to_m(b.pivots), 4).tolist(), parts=sorted({p['name'] for p in parts}), **ex); L = []
    for lv in ((2,) if far else lods): m, cnt = reduce(ws, lv, tmp); vb, ib = m5.pack_mesh(m, col); L.append((lv, len(m['P']), len(m['T']), vb, ib)); print(ent['id'], 'L%d' % lv, len(m['T']), cnt if lv == 0 else '', flush=True)
    shutil.rmtree(tmp); k = ent['id']; pickle.dump(dict(ent=ent, L=L), open(f'{out}/part_{k}.pkl', 'wb'))
    if not far:
        Image.fromarray(np.round(np.clip(col, 0, 1) * 255).astype(np.uint8), 'RGBA').save(f'{out}/{k}_c.webp', quality=80, alpha_quality=80, method=6, exact=True); Image.fromarray(np.round(np.clip(nrm, 0, 1) * 255).astype(np.uint8), 'RGB').save(f'{out}/{k}_n.webp', quality=72, method=6); print('  atlas px/m %.0f' % dens, os.path.getsize(f'{out}/{k}_c.webp') // 1024, os.path.getsize(f'{out}/{k}_n.webp') // 1024, 'KB')


def join(out, ids):
    blob = bytearray(); index = []
    for n, k in enumerate(ids + ['far']):
        if not os.path.exists(f'{out}/part_{k}.pkl'): print('missing', k); continue
        d = pickle.load(open(f'{out}/part_{k}.pkl', 'rb')); e = d['ent']; e['lods'] = []; i = len(index)
        for lv, v, t, vb, ib in d['L']:
            e['lods'].append(dict(level=lv, v=v, t=t, vo=len(blob), io=len(blob) + len(vb))); blob += vb + ib
            while len(blob) % 4: blob += b'\0'
        index.append(e)
        if k != 'far':
            for s in 'cn': shutil.copy(f'{out}/{k}_{s}.webp', f'{out}/p{i}_{s}.webp')
    open(out + '/people.bin', 'wb').write(blob); json.dump(dict(v=6, stride=28, regions=REG, arch=index), open(out + '/people.json', 'w'), separators=(',', ':')); print('bytes', len(blob), [e['id'] for e in index])


if __name__ == '__main__':
    a = sys.argv[1:]; by = {s['id']: s for s in ARCH}
    if a[0] == '--part': os.makedirs(a[2], exist_ok=True); one(a[2], by.get(a[1], ARCH[0]), far=a[1] == 'far')
    elif a[0] == '--join': join(a[1], [s['id'] for s in ARCH])
    else:
        import subprocess; from concurrent.futures import ThreadPoolExecutor
        os.makedirs(a[0], exist_ok=True); ids = a[1:] or [s['id'] for s in ARCH] + ['far']
        def go(i): r = subprocess.run([sys.executable, '-I', os.path.abspath(__file__), '--part', i, a[0]], capture_output=True, text=True); print('=====', i, r.returncode, '\n' + r.stdout + r.stderr[-1500:], flush=True)
        with ThreadPoolExecutor(1) as ex: list(ex.map(go, ids))
        join(a[0], [s['id'] for s in ARCH])
