"""Generic procedural wheels for the car importer. Unit wheel: tyre radius 1, axle along x, symmetric about x = 0 (the same mesh serves both sides of a car).
Slots by id: 11 tread, 2 sidewall (plastic), 12 alloy/steel, 4 chrome (lug nuts), 13 brake disc, 14 caliper.
Styles: A five wide spokes, B ten thin spokes, C six turbine spokes, S steel wheel with a full cover. No marks of any maker."""
import numpy as np
TREAD, SIDE, ALLOY, NUT, DISC, CAL = 11, 2, 12, 4, 13, 14

class WB:
    def __init__(s): s.V = []; s.F = []; s.S = []; s.W = []
    def v(s, p): s.V.append(p); return len(s.V) - 1
    def tri(s, a, b, c, slot, want): s.F.append((a, b, c)); s.S.append(slot); s.W.append(want)
    def quad(s, a, b, c, d, slot, want): s.tri(a, b, c, slot, want); s.tri(a, c, d, slot, want)
    def out(s):
        V = np.array(s.V, float); F = np.array(s.F, np.int64); W = np.array(s.W, float)
        n = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); flip = np.einsum('ij,ij->i', n, W) < 0
        F[flip] = F[flip][:, [0, 2, 1]]; return V, F, np.array(s.S)

def P(x, r, th): return (x, r * np.cos(th), r * np.sin(th))

def tyre(b, hw, rr, seg):
    mid = (1 + rr) / 2; h = 0.5 * (1 - rr)
    prof = [(-0.74 * hw, rr), (-hw, mid), (-0.82 * hw, 0.97), (-0.3 * hw, 1.0), (0.3 * hw, 1.0), (0.82 * hw, 0.97), (hw, mid), (0.74 * hw, rr)]
    for k in range(seg):
        t0, t1 = 2 * np.pi * k / seg, 2 * np.pi * (k + 1) / seg
        for i in range(len(prof) - 1):
            (x0, r0), (x1, r1) = prof[i], prof[i + 1]
            a, bb, c, d = b.v(P(x0, r0, t0)), b.v(P(x1, r1, t0)), b.v(P(x1, r1, t1)), b.v(P(x0, r0, t1))
            xm, rm = (x0 + x1) / 2, (r0 + r1) / 2; tm = (t0 + t1) / 2
            ox, orr = xm, rm - mid  # outward from the tube centre in the (x, r) plane; the bead edges face the rim
            if i in (0, len(prof) - 2): orr = -0.2 if True else 0
            want = (ox * 0.8, orr * np.cos(tm), orr * np.sin(tm))
            slot = TREAD if abs(xm) < 0.8 * hw else SIDE
            b.quad(a, bb, c, d, slot, want)

def ring(b, x, r0, r1, seg, s, slot, th0=0.0):
    for k in range(seg):
        t0, t1 = th0 + 2 * np.pi * k / seg, th0 + 2 * np.pi * (k + 1) / seg
        b.quad(b.v(P(x, r0, t0)), b.v(P(x, r1, t0)), b.v(P(x, r1, t1)), b.v(P(x, r0, t1)), slot, (s, 0, 0))

def fan(b, x, r, seg, s, slot):
    c = b.v((x, 0, 0))
    for k in range(seg):
        t0, t1 = 2 * np.pi * k / seg, 2 * np.pi * (k + 1) / seg; b.tri(c, b.v(P(x, r, t0)), b.v(P(x, r, t1)), slot, (s, 0, 0))

def cone(b, x0, r0, x1, r1, seg, slot, sgn):
    """surface of revolution between two circles; sgn = +1 faces away from the axle"""
    for k in range(seg):
        t0, t1 = 2 * np.pi * k / seg, 2 * np.pi * (k + 1) / seg; tm = (t0 + t1) / 2
        b.quad(b.v(P(x0, r0, t0)), b.v(P(x1, r1, t0)), b.v(P(x1, r1, t1)), b.v(P(x0, r0, t1)), slot, (0.3 * (x1 - x0) * -sgn + 0, sgn * np.cos(tm), sgn * np.sin(tm)))

def nut(b, x, r, th, rad, hgt, s):
    cy, cz = r * np.cos(th), r * np.sin(th); n = 4; top = []; bot = []
    for k in range(n):
        a = 2 * np.pi * k / n; top.append(b.v((x + s * hgt, cy + rad * np.cos(a), cz + rad * np.sin(a)))); bot.append(b.v((x, cy + rad * np.cos(a), cz + rad * np.sin(a))))
    c = b.v((x + s * hgt, cy, cz))
    for k in range(n):
        k2 = (k + 1) % n; a = 2 * np.pi * (k + .5) / n
        b.tri(c, top[k], top[k2], NUT, (s, 0, 0)); b.quad(bot[k], bot[k2], top[k2], top[k], NUT, (0, np.cos(a), np.sin(a)))

def spoke(b, x, s, rh, rr, th, a0, a1, twist, slot, thick):
    """one spoke as a raised bar from the hub to the rim; angular half width a0 at the hub, a1 at the rim; twist bends it"""
    rs = [rh, rr]; ws = [a0, a1]; ts = [0, twist]; xs = [x + s * thick, x + s * thick * 0.6]
    top = []; base = []
    for r, w, t, xx in zip(rs, ws, ts, xs):
        top.append((b.v(P(xx, r, th + t - w)), b.v(P(xx, r, th + t + w)))); base.append((b.v(P(x - s * 0.02, r, th + t - w)), b.v(P(x - s * 0.02, r, th + t + w))))
    for i in range(1):
        b.quad(top[i][0], top[i][1], top[i + 1][1], top[i + 1][0], slot, (s, 0, 0))
        b.quad(base[i][0], top[i][0], top[i + 1][0], base[i + 1][0], slot, (0, -np.sin(th + ts[i]), np.cos(th + ts[i])) if True else None)
        b.quad(base[i][1], base[i + 1][1], top[i + 1][1], top[i][1], slot, (0, np.sin(th + ts[i]), -np.cos(th + ts[i])))

def build(style, rr, hw=0.32, seg=32):
    b = WB(); tyre(b, hw, rr, seg)
    lip = 0.72 * hw
    for s in (1, -1):
        x = s * lip
        ring(b, x, rr * 0.985, rr * 0.91, seg, s, ALLOY)          # rim lip
        # brake disc behind the spokes, and a caliper
        ring(b, s * 0.26 * hw, rr * 0.30, rr * 0.80, 16, s, DISC)
        if style == 'S':
            # steel wheel with a full cover: shallow dome, raised centre cap, bumps over the nuts
            cone(b, x, rr * 0.91, s * 0.62 * hw, rr * 0.60, seg, ALLOY, 1)
            ring(b, s * 0.62 * hw, rr * 0.60, rr * 0.30, 24, s, ALLOY)
            cone(b, s * 0.62 * hw, rr * 0.30, s * 0.72 * hw, rr * 0.22, 24, ALLOY, 1); fan(b, s * 0.72 * hw, rr * 0.22, 24, s, SIDE)
            for k in range(5): nut(b, s * 0.62 * hw, rr * 0.42, 2 * np.pi * k / 5, rr * 0.035, 0.03 * hw, s)
            pass
        else:
            nsp, a0, a1, tw = {'A': (5, 0.16, 0.28, 0.0), 'B': (10, 0.05, 0.075, 0.0), 'C': (6, 0.10, 0.19, 0.55)}[style]
            rh = rr * 0.24; xb = s * 0.56 * hw
            fan(b, s * 0.62 * hw, rh, 12, s, ALLOY)
            for k in range(nsp): spoke(b, xb, s, rh * 0.9, rr * 0.93, 2 * np.pi * k / nsp, a0, a1, tw, ALLOY, 0.06 * hw)
            for k in range(5): nut(b, s * 0.62 * hw, rh * 0.6, 2 * np.pi * k / 5 + 0.3, rr * 0.028, 0.035 * hw, s)
    # caliper (straddles the disc)
    th = 0.5; cx, cy = rr * 0.70 * np.cos(th), rr * 0.70 * np.sin(th); hx, hy, hz = 0.34 * hw, 0.10, 0.07
    pts = [(sx * hx, cy + dy * hy, cx + dz * hz) for sx in (-1, 1) for dy in (-1, 1) for dz in (-1, 1)]
    ids = [b.v(p) for p in pts]; faces = [(0, 1, 3, 2, (-1, 0, 0)), (4, 6, 7, 5, (1, 0, 0)), (0, 4, 5, 1, (0, 0, -1)), (2, 3, 7, 6, (0, 0, 1)), (0, 2, 6, 4, (0, -1, 0)), (1, 5, 7, 3, (0, 1, 0))]
    for a, c, d, e, w in faces: b.quad(ids[a], ids[c], ids[d], ids[e], CAL, w)
    return b.out()

def ao(V, N, hw=0.32):
    return np.clip(0.42 + 0.7 * np.abs(V[:, 0]) / (0.75 * hw), 0.42, 1.0)
