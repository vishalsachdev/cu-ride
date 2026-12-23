"""Parts for the Foellinger Auditorium model: Ionic column, lyre acroterion, lamp standard, inlaid tile strip, door leaves, finial, small mesh helpers.
Everything is built in model space (metres, x east, y up, z SOUTH). Features here are taken from photographs listed in tools/hero/foellinger.md.
"""
import sys, math
sys.path.insert(0, 'tools/hero')
import numpy as np
from kit import *
import kit as K


# ------------------------------------------------------------------ mesh helpers (axes the kit does not do: z-axis cylinders and rings)
def cyl_z(m, slot, cx, cy, z0, z1, r, n=24, caps=True):
    """Closed cylinder with its axis along z, centred (cx, cy), from z0 to z1."""
    t = np.linspace(0, 2 * math.pi, n, endpoint=False)
    V = np.vstack([np.column_stack([cx + r * np.cos(t), cy + r * np.sin(t), np.full(n, z0)]), np.column_stack([cx + r * np.cos(t), cy + r * np.sin(t), np.full(n, z1)])])
    F = []
    for i in range(n):
        j = (i + 1) % n; F += [(i, j, n + j), (i, n + j, n + i)]
    m.mesh(slot, V, np.array(F), crease=50, fix=False)
    if caps:
        m.poly(slot, V[:n], normal=(0, 0, -1)); m.poly(slot, V[n:], normal=(0, 0, 1))


def torus_z(m, slot, cx, cy, z, R, r, nu=28, nv=8):
    """Torus ring in the x-y plane (axis along z) at depth z."""
    u = np.linspace(0, 2 * math.pi, nu, endpoint=False); v = np.linspace(0, 2 * math.pi, nv, endpoint=False)
    V = []
    for a in u:
        for b in v:
            rr = R + r * math.cos(b); V.append((cx + rr * math.cos(a), cy + rr * math.sin(a), z + r * math.sin(b)))
    F = []
    for i in range(nu):
        for j in range(nv):
            i2, j2 = (i + 1) % nu, (j + 1) % nv; a, b, c, d = i * nv + j, i2 * nv + j, i2 * nv + j2, i * nv + j2; F += [(a, b, c), (a, c, d)]
    m.mesh(slot, np.array(V), np.array(F), crease=60, fix=True)


def ring_poly(cx, cy, r, n=16, a0=0.0):
    t = a0 + np.linspace(0, 2 * math.pi, n, endpoint=False); return np.column_stack([cx + r * np.cos(t), cy + r * np.sin(t)])


# ------------------------------------------------------------------ Ionic column (smooth shaft, entasis, attic base, scrolled capital)
def ionic_column(m, x, z, y0, y_top, r=0.70, face=-1):
    """Column centred (x, z); base from y0, capital ends at y_top. `face` = -1 when the volute faces look north (-z), +1 south.
    Reference: photographs show unfluted shafts, a stepped square plinth, a torus base, and scrolls on the front and back faces."""
    cap_h = 0.92; base_h = 0.58; ys0 = y0 + base_h; ys1 = y_top - cap_h; n = m.q(32)
    with m.part('column'):
        m.box('limestone', x - 0.98, y0, z - 0.98, x + 0.98, y0 + 0.2, z + 0.98, bevel=0.02)
        prof = [(0, y0 + 0.2), (r * 1.34, y0 + 0.2), (r * 1.34, y0 + 0.27), (r * 1.26, y0 + 0.30), (r * 1.33, y0 + 0.36), (r * 1.31, y0 + 0.42), (r * 1.13, y0 + 0.46), (r * 1.12, y0 + 0.50), (r * 1.18, y0 + 0.54), (r * 1.05, y0 + base_h)]
        prof += [(r * 1.0, ys0)]
        # shaft with entasis, 14 rings
        for k in range(1, 15):
            t = k / 14; prof.append((r * (1 - 0.15 * t) + 0.035 * math.sin(math.pi * t), ys0 + (ys1 - ys0) * t))
        rt = prof[-1][0]
        prof += [(rt * 1.06, ys1 + 0.03), (rt * 1.0, ys1 + 0.08)]               # astragal and neck
        # echinus (egg and dart ovolo) under the volute cushion
        prof += [(rt * 1.1, ys1 + 0.14), (rt * 1.32, ys1 + 0.25), (rt * 1.36, ys1 + 0.30), (rt * 1.30, ys1 + 0.32), (0, ys1 + 0.32)]
        m.lathe('limestone', prof, centre=(x, 0, z), segs=n, crease=40)
        yb = ys1 + 0.32; cx0 = x
        # cushion (balteus) and abacus
        m.box('limestone', x - rt * 1.55, yb, z - rt * 1.2, x + rt * 1.55, yb + 0.30, z + rt * 1.2, bevel=0.04)
        m.box('limestone', x - rt * 1.95, yb + 0.28, z - rt * 1.45, x + rt * 1.95, yb + 0.60, z + rt * 1.45, bevel=0.03)
        # volute discs at the two ends of the front and back faces, with a spiral groove raised as a thin ridge
        for sx in (-1, 1):
            vx = x + sx * rt * 1.56
            for fz in (-1, 1):
                zf = z + fz * rt * 1.2
                cyl_z(m, 'limestone', vx, yb + 0.16, min(zf, zf + fz * 0.0) - 0.0, zf + fz * 0.0 + (0.0 if fz > 0 else 0.0), 0.0, 3, caps=False) if False else None
                cyl_z(m, 'limestone', vx, yb + 0.16, z + fz * rt * 1.18 - (0.07 if fz > 0 else 0.0) - (0.0 if fz > 0 else 0.07) + (0.07 if fz < 0 else 0.0) * 0, z + fz * rt * 1.18 + fz * 0.07 + (0.0), 0.0, 3, caps=False) if False else None
                zc = z + fz * (rt * 1.18)
                cyl_z(m, 'limestone', vx, yb + 0.16, min(zc, zc + fz * 0.12), max(zc, zc + fz * 0.12), 0.31, n=18)
                # spiral eye
                ang = np.linspace(0, 2 * math.pi * 2.3, 16); rad = np.linspace(0.27, 0.05, 16)
                pts = [(vx + sx * 0 + rr_ * math.cos(a) * (-fz if True else 1), yb + 0.16 + rr_ * math.sin(a), zc + fz * 0.12) for a, rr_ in zip(ang, rad)]
                for p0, p1 in zip(pts[:-1], pts[1:]):
                    m.beam('limestone', p0, (p1[0], p1[1], p1[2]), 0.028, 0.045, up=(0, 0, 1), bevel=0.0) if False else None
                    if np.linalg.norm(np.array(p1) - np.array(p0)) > 1e-3:
                        m.beam('limestone', (p0[0], p0[1], p0[2]), (p1[0], p1[1], p1[2]), 0.035, 0.06, up=(0, 0, 1))
                m.box('limestone', vx - 0.05, yb + 0.11, zc + fz * 0.11 - (0.04 if fz < 0 else 0.0), vx + 0.05, yb + 0.21, zc + fz * 0.11 + (0.04 if fz > 0 else 0.0))


# ------------------------------------------------------------------ lyre acroterion (copper, on the cornice)
def acroterion(m, x, y, z, yaw=0.0, s=1.0):
    """A lyre or palmette: base scroll block, two curved arms, strings, central rod. About 0.9 m high at scale 1.
    Reference: the green copper cornice carries lyre-shaped ornaments at corners and mid-spans (photographs)."""
    with m.at((x, y, z), yaw, scale=s), m.part('acroterion'):
        m.box('verdigris_dark', -0.38, 0.0, -0.16, 0.38, 0.14, 0.16, bevel=0.02)
        m.box('verdigris_dark', -0.24, 0.14, -0.11, 0.24, 0.22, 0.11, bevel=0.015)
        for sx in (-1, 1):
            pts = [(sx * 0.12, 0.2), (sx * 0.30, 0.34), (sx * 0.36, 0.55), (sx * 0.30, 0.78), (sx * 0.20, 0.88), (sx * 0.12, 0.82)]
            for a, b in zip(pts[:-1], pts[1:]):
                m.beam('verdigris_dark', (a[0], a[1], 0), (b[0], b[1], 0), 0.055, 0.075, up=(0, 0, 1))
            # scroll at the foot
            for a, b in zip([(sx * 0.42, 0.14), (sx * 0.52, 0.22), (sx * 0.50, 0.32), (sx * 0.40, 0.33)], [(sx * 0.52, 0.22), (sx * 0.50, 0.32), (sx * 0.40, 0.33), (sx * 0.36, 0.26)]):
                m.beam('verdigris_dark', (a[0], a[1], 0), (b[0], b[1], 0), 0.05, 0.07, up=(0, 0, 1))
        for k in (-0.2, -0.07, 0.07, 0.2):
            m.beam('verdigris_dark', (k, 0.22, 0), (k, 0.84, 0), 0.016, 0.03, up=(0, 0, 1))
        m.box('verdigris_dark', -0.16, 0.82, -0.05, 0.16, 0.88, 0.05, bevel=0.01)
        m.box('verdigris_dark', -0.03, 0.88, -0.03, 0.03, 1.0, 0.03)


def cresting(m, x, y, z, yaw=0.0):
    """Small scroll-and-shell piece between the lyres (about 0.3 m)."""
    with m.at((x, y, z), yaw), m.part('cresting'):
        m.box('verdigris_dark', -0.2, 0, -0.09, 0.2, 0.07, 0.09, bevel=0.01)
        for sx in (-1, 1):
            m.beam('verdigris_dark', (sx * 0.05, 0.06, 0), (sx * 0.16, 0.18, 0), 0.04, 0.06, up=(0, 0, 1))
            m.beam('verdigris_dark', (sx * 0.16, 0.18, 0), (sx * 0.12, 0.30, 0), 0.035, 0.06, up=(0, 0, 1))
        m.beam('verdigris_dark', (0, 0.06, 0), (0, 0.28, 0), 0.05, 0.06, up=(0, 0, 1))


# ------------------------------------------------------------------ lamp standard: green post, cluster of globes that glow at night
def lamp_standard(m, x, y, z):
    with m.at((x, y, z)), m.part('lamp'):
        post = [(0, 0), (0.22, 0), (0.22, 0.12), (0.17, 0.2), (0.17, 0.5), (0.11, 0.7), (0.095, 1.2), (0.09, 3.4), (0.13, 3.55), (0.17, 3.62), (0.1, 3.72), (0.0, 3.72)]
        m.lathe('paint_green', post, segs=m.q(14), crease=40)
        m.lathe('paint_green', [(0.0, 3.6), (0.30, 3.68), (0.30, 3.74), (0.0, 3.8)][:1] + [(0.28, 3.64), (0.28, 3.72), (0.0, 3.76)], segs=m.q(14))
        # four globes: a ring of three and one on top
        g = lambda cx, cy, cz, rr: m.lathe('lamp', [(0, cy - rr), (rr * 0.7, cy - rr * 0.7), (rr, cy), (rr * 0.7, cy + rr * 0.7), (0, cy + rr)], centre=(cx, 0, cz), segs=m.q(12), crease=70)
        for k in range(3):
            a = math.radians(k * 120 + 30); g(0.34 * math.cos(a), 4.0, 0.34 * math.sin(a), 0.24)
            m.beam('paint_green', (0, 3.7, 0), (0.34 * math.cos(a), 3.85, 0.34 * math.sin(a)), 0.05, 0.05)
        g(0, 4.38, 0, 0.26); m.beam('paint_green', (0, 3.72, 0), (0, 4.15, 0), 0.06, 0.06)


# ------------------------------------------------------------------ inlaid tile strips (attic and pier panels)
def inlay_strip(m, F, u, v, w, h, pattern='dr', frame_proud=0.05):
    """A stone-framed rectangular panel (u,v = centre on wall frame F, w x h) holding terracotta lozenges and stone roundels.
    pattern 'dr' = lozenge, roundel, lozenge; 'd' = one lozenge; 'r' = roundel; 'ddd' = three lozenges."""
    u0, u1, v0, v1 = u - w / 2, u + w / 2, v - h / 2, v + h / 2
    m.relief('limestone', F, np.array([(u0, v0), (u1, v0), (u1, v1), (u0, v1)]), frame_proud, d0=0.0)
    ins = 0.05; inner = [(u0 + ins, v0 + ins), (u1 - ins, v0 + ins), (u1 - ins, v1 - ins), (u0 + ins, v1 - ins)]
    m.relief('brick_red', F, np.array(inner), frame_proud + 0.02, d0=0.0)
    cells = {'dr': ['d', 'r', 'd'], 'd': ['d'], 'r': ['r'], 'ddd': ['d', 'd', 'd'], 'drd': ['d', 'r', 'd']}[pattern]
    k = len(cells); cw = (w - 2 * ins) / k; ch = h - 2 * ins
    for i, c in enumerate(cells):
        cu = u0 + ins + cw * (i + 0.5); rr = min(cw, ch) * 0.46
        if c == 'd':
            m.relief('terracotta', F, np.array([(cu - rr * 1.15, v), (cu, v - rr), (cu + rr * 1.15, v), (cu, v + rr)]), frame_proud + 0.04, d0=0.0)
            m.relief('limestone', F, np.array([(cu - rr * 0.5, v), (cu, v - rr * 0.42), (cu + rr * 0.5, v), (cu, v + rr * 0.42)]), frame_proud + 0.055, d0=0.0)
        else:
            t = np.linspace(0, 2 * math.pi, 14, endpoint=False)
            m.relief('limestone', F, np.column_stack([cu + rr * 0.85 * np.cos(t), v + rr * 0.85 * np.sin(t)]), frame_proud + 0.04, d0=0.0)
            m.relief('terracotta', F, np.column_stack([cu + rr * 0.35 * np.cos(t), v + rr * 0.35 * np.sin(t)]), frame_proud + 0.06, d0=0.0)


def wreath(m, F, u, v, r=0.34):
    """A laurel roundel on a frieze: ring, inner disc, a few leaf blobs."""
    t = np.linspace(0, 2 * math.pi, 18, endpoint=False)
    outer = np.column_stack([u + r * np.cos(t), v + r * np.sin(t)]); inner = np.column_stack([u + r * 0.68 * np.cos(t), v + r * 0.68 * np.sin(t)])
    m.relief('limestone', F, outer, 0.07, holes=[inner[::-1]], d0=0.0)
    for k in range(10):
        a = k * 2 * math.pi / 10 + 0.3; cu, cv = u + r * 0.84 * math.cos(a), v + r * 0.84 * math.sin(a)
        m.relief('limestone', F, np.array([(cu - 0.04, cv - 0.07), (cu + 0.04, cv - 0.07), (cu + 0.05, cv + 0.07), (cu - 0.05, cv + 0.07)]), 0.1, d0=0.0)
    m.relief('limestone', F, np.array([(u - 0.09, v - 0.36), (u + 0.09, v - 0.36), (u + 0.12, v - 0.27), (u - 0.12, v - 0.27)]), 0.1, d0=0.0)


# ------------------------------------------------------------------ door and fanlight set into a deep round-headed opening
def door_set(m, F, u, w, rise, y_sill, y_spring, d, leaves=3):
    """Leaves, transom bar and fanlight with radial iron bars, set back to depth d in an opening of width w (round head, rise `rise`).
    The reference photographs show a three-leaf door of glazed leaves under a fanlight with scrolled iron grilles."""
    sd = K._slab
    sd(m, F, 'sandstone', u - w / 2 + 0.02, u + w / 2 - 0.02, y_sill, y_sill + 0.12, d - 0.1, 0.1)                     # threshold-high rail
    lw = (w - 0.12) / leaves; top = y_spring - 0.12
    for i in range(leaves):
        a = u - w / 2 + 0.06 + lw * i; b = a + lw
        sd(m, F, 'sandstone', a, a + 0.07, y_sill, top, d - 0.1, 0.1); sd(m, F, 'sandstone', b - 0.07, b, y_sill, top, d - 0.1, 0.1)
        sd(m, F, 'sandstone', a, b, y_sill + 0.1, y_sill + 0.7, d - 0.09, 0.07)                                      # kick panel
        sd(m, F, 'sandstone', a, b, top - 0.08, top, d - 0.1, 0.1)
        sd(m, F, 'sandstone', a, b, y_sill + 1.55, y_sill + 1.62, d - 0.1, 0.1)                                      # lock rail
        m.poly('glass', [F.P(a + 0.08, y_sill + 0.7, d - 0.04), F.P(b - 0.08, y_sill + 0.7, d - 0.04), F.P(b - 0.08, top - 0.08, d - 0.04), F.P(a + 0.08, top - 0.08, d - 0.04)], normal=F.n, lit=0.04 + 0.26 * float(m.rng.random()))
        # iron grille bars over the glass
        for k in (1, 2):
            uu = a + (b - a) * k / 3; sd(m, F, 'sandstone', uu - 0.01, uu + 0.01, y_sill + 0.72, top - 0.1, d - 0.05, 0.03)
    sd(m, F, 'sandstone', u - w / 2 + 0.02, u + w / 2 - 0.02, y_spring - 0.1, y_spring + 0.05, d - 0.1, 0.1)       # transom bar
    # fanlight glass: a half disc, then radial bars and two scroll rings
    n = 14; arcs = [(u + (w / 2 - 0.05) * math.cos(math.pi * i / n), y_spring + 0.05 + (w / 2 - 0.05) * math.sin(math.pi * i / n)) for i in range(n + 1)]
    m.poly('glass', [F.P(a, b, d - 0.04) for a, b in arcs], normal=F.n, lit=0.04 + 0.26 * float(m.rng.random()))
    cu, cv = u, y_spring + 0.05
    for k in range(1, 8):
        ang = math.pi * k / 8; p0 = F.P(cu + 0.12 * math.cos(ang), cv + 0.12 * math.sin(ang), d - 0.05); p1 = F.P(cu + (w / 2 - 0.05) * math.cos(ang), cv + (w / 2 - 0.05) * math.sin(ang), d - 0.05)
        m.beam('sandstone', p0, p1, 0.03, 0.04, up=tuple(F.n))
    for rr in (0.42, 0.85):
        pts = [F.P(cu + rr * math.cos(math.pi * i / 12), cv + rr * math.sin(math.pi * i / 12), d - 0.05) for i in range(13)]
        for p0, p1 in zip(pts[:-1], pts[1:]): m.beam('sandstone', p0, p1, 0.028, 0.04, up=tuple(F.n))


# ------------------------------------------------------------------ finial: pineapple on a stem (about 4.5 ft above the lantern cap, from the university's own history page)
def pineapple(m, x, y, z):
    with m.part('finial'):
        prof = [(0, y), (0.34, y), (0.34, y + 0.06), (0.22, y + 0.12), (0.12, y + 0.2), (0.1, y + 0.3)]
        # body: ovoid with raised bands (diamond-scale look from alternating radii)
        body = []; h0 = y + 0.3; H = 0.78
        for k in range(0, 15):
            t = k / 14; r_ = 0.30 * math.sin(math.pi * (0.1 + 0.8 * t)) ** 0.8 * (1.0 + 0.07 * (1 if k % 2 else -1)); body.append((max(r_, 0.02), h0 + H * t))
        crown = [(0.0, h0 + H + 0.02)]
        leaves = [(0.14, h0 + H), (0.2, h0 + H + 0.14), (0.1, h0 + H + 0.3), (0.0, h0 + H + 0.36)]
        m.lathe('verdigris_dark', prof + body + [(0.12, h0 + H), (0.2, h0 + H + 0.12), (0.1, h0 + H + 0.28), (0.0, h0 + H + 0.34)], centre=(x, 0, z), segs=m.q(16), crease=40)


# ------------------------------------------------------------------ zoomed offline preview (flat colours): the kit preview frames the whole model; this one frames a point
def preview_zoom(m, name, views, size=900, outdir=None):
    """views = [(bearing, elevation, (cx, cy, cz), radius)], one picture each, side by side in one sheet. Same painter's algorithm as kit.preview."""
    from PIL import Image, ImageDraw
    P, N, UV, AO, L, T, SI, names = m.arrays(); outdir = outdir or os.path.join(K.ROOT, 'shots', 'hero'); os.makedirs(outdir, exist_ok=True)
    col = np.array([K.slot_rgb(n) for n in names]); sun = unit(V3(0.45, 0.8, 0.35)); tiles = []
    fn, _ = face_normals(P, T)
    for az, el, ctr, rad in views:
        a = math.radians(az); e = math.radians(el); ctr = np.asarray(ctr, float)
        cam = np.array([math.sin(a) * math.cos(e), math.sin(e), -math.cos(a) * math.cos(e)]); fwd = -cam; right = unit(np.cross(fwd, [0, 1, 0])); upv = np.cross(right, fwd)
        Q = P - ctr; x = Q @ right; y = Q @ upv; z = Q @ cam; S = size * 2
        px = S / 2 + x / rad * S * 0.46; py = S / 2 - y / rad * S * 0.46
        A, B, C = T[:, 0], T[:, 1], T[:, 2]
        keep = (fn @ cam > 0) & (np.minimum(np.minimum(px[A], px[B]), px[C]) < S) & (np.maximum(np.maximum(px[A], px[B]), px[C]) > 0) & (np.minimum(np.minimum(py[A], py[B]), py[C]) < S) & (np.maximum(np.maximum(py[A], py[B]), py[C]) > 0)
        idx = np.flatnonzero(keep); idx = idx[np.argsort((z[A] + z[B] + z[C])[idx])]
        img = Image.new('RGB', (S, S), (168, 190, 214)); dr = ImageDraw.Draw(img)
        lam = np.clip(fn @ sun, 0, 1); sky = 0.5 + 0.5 * fn[:, 1]; aoF = (AO[A] + AO[B] + AO[C]) / 3
        shade = (0.32 * sky + 0.78 * lam) * (0.45 + 0.55 * aoF); rgb = np.clip(col[SI] * shade[:, None] * 1.25, 0, 1) * 255
        for i in idx: dr.polygon([(px[A[i]], py[A[i]]), (px[B[i]], py[B[i]]), (px[C[i]], py[C[i]])], fill=tuple(int(c) for c in rgb[i]))
        tiles.append(img.resize((size, size), Image.LANCZOS))
    sheet = Image.new('RGB', (size * len(tiles), size))
    for i, t in enumerate(tiles): sheet.paste(t, (i * size, 0))
    path = os.path.join(outdir, f'{name}.png'); sheet.save(path); return path
