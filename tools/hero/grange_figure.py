"""The running halfback on the base at Memorial Stadium (public issue #6): a figure of our own, sculpted in code as a distance field, then cut to a triangle budget.
Pose and clothing were read off two public photographs (Commons "Red Grange Statue.jpg" and "Red-grange-statue.jpg", looked at only, none stored): he faces west, away from the wall; the
ball lies in the crook of the right arm, the left arm is stretched out to the side, the left foot stands, the right knee is raised and its shin folded back. Clothing of the 1920s: leather
helmet with padded ribs, jersey with friction strips, quilted trousers with knee pads, laced fly and belt, ribbed socks, high laced shoes with cleats. No scan, mesh or picture is used, the
face is generic, there is no number and no mark.
Figure units: 1 = 2 m of bronze. x forward, y up, z to his right, y 0 = sole of the standing foot; 1.83 high, so the bronze is 3.66 m (12 ft).
    .venv/bin/python tools/hero/grange_figure.py     writes raw/grange_*.png (four views) to look at"""
import math, os, sys
import numpy as np
H = .0065; LO = np.array([-.42, -.04, -.98]); HI = np.array([.52, 1.88, .5]); HEIGHT = 1.83; NW = .4
V = lambda *a: np.array(a, float)
unit = lambda v: np.asarray(v, float) / np.linalg.norm(v)
def smin(a, b, k):
    if k <= 0: return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0) / k; return np.minimum(a, b) - h * h * k * .25
smax = lambda a, b, k: -smin(-a, -b, k)
step = lambda x, a, b: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))
bump = lambda x, c, w: np.exp(-((x - c) / w) ** 2)


class Field:
    """a grid of signed distances; every operation touches only the box it needs"""
    def __init__(s, lo=LO, hi=HI, h=H, d=None):
        s.lo, s.h = np.asarray(lo, float), h; s.n = np.ceil((np.asarray(hi) - lo) / h).astype(int) + 1; s.D = np.full(s.n, .12, np.float32)
    def box(s, lo, hi):
        a = np.clip(np.floor((np.asarray(lo) - s.lo) / s.h).astype(int), 0, s.n - 1); b = np.clip(np.ceil((np.asarray(hi) - s.lo) / s.h).astype(int) + 1, a + 1, s.n)
        ax = [(s.lo[i] + np.arange(a[i], b[i]) * s.h).astype(np.float32) for i in range(3)]; return tuple(slice(a[i], b[i]) for i in range(3)), np.meshgrid(*ax, indexing='ij', sparse=True)
    def put(s, f, lo, hi, k=0.0, how='add'):
        m = k + .035; sl, X = s.box(np.asarray(lo) - m, np.asarray(hi) + m); d = np.broadcast_to(f(*X), s.D[sl].shape); s.D[sl] = np.clip(smin(s.D[sl], d, k) if how == 'add' else smax(s.D[sl], -d, k), -.12, .12)
    def bend(s, f, lo, hi):
        """f(x, y, z) metres are added outward"""
        sl, X = s.box(lo, hi); s.D[sl] -= f(*X).astype(np.float32)
    # ---- shapes
    def limb(s, P, R, k=0.02, squash=None, how='add', bulge=None):
        """tube through points P with radii R; squash = (axis, factor): thinner along that axis"""
        P = [np.asarray(p, float) for p in P]; r = max(R) + .02; lo, hi = np.min(P, 0) - r, np.max(P, 0) + r
        def f(x, y, z):
            out = None
            for i in range(len(P) - 1):
                a, d = P[i], P[i + 1] - P[i]; L2 = d @ d; q = [x - a[0], y - a[1], z - a[2]]; t = np.clip((q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / L2, 0, 1); q = [q[j] - t * d[j] for j in range(3)]
                n2 = q[0] ** 2 + q[1] ** 2 + q[2] ** 2
                if squash is not None: u, c = squash; pu = q[0] * u[0] + q[1] * u[1] + q[2] * u[2]; n2 = n2 + pu * pu * (1 / c ** 2 - 1)
                e = np.sqrt(n2) - (R[i] + (R[i + 1] - R[i]) * t); out = e if out is None else smin(out, e, .012)
            return out
        s.put(f, lo, hi, k, how); return s
    def ell(s, c, r, F=None, k=0.02, how='add'):
        """ellipsoid, radii along the frame F (rows)"""
        c, r = np.asarray(c, float), np.broadcast_to(np.asarray(r, float), 3); F = np.eye(3) if F is None else F; e = np.sqrt(((F * r[:, None]) ** 2).sum(0))
        def f(x, y, z):
            q = [x - c[0], y - c[1], z - c[2]]; l = [(q[0] * F[i][0] + q[1] * F[i][1] + q[2] * F[i][2]) for i in range(3)]
            a = np.sqrt(sum((l[i] / r[i]) ** 2 for i in range(3))); b = np.sqrt(sum((l[i] / r[i] ** 2) ** 2 for i in range(3))); return np.where(b > 1e-6, a * (a - 1) / np.maximum(b, 1e-6), -r.min())
        s.put(f, c - e, c + e, k, how); return s
    def loft(s, rows, k=0.02, lean=(0, 0), power=2.0):
        """upright body: rows of (y, centre x, centre z, half depth, half width), smooth between the rows"""
        from scipy.interpolate import PchipInterpolator as PI
        A = np.array(rows, float); A = A[np.argsort(A[:, 0])]; g = PI(A[:, 0], A[:, 1:]); y0, y1 = A[0, 0], A[-1, 0]; w = A[:, 3:].max() + .02
        def f(x, y, z):
            v = g(np.clip(y, y0, y1).ravel()).astype(np.float32); cx, cz, a, b = (v[:, i].reshape(y.shape) for i in range(4)); p = power
            e = ((np.abs((x - cx) / a) ** p + np.abs((z - cz) / b) ** p) ** (1 / p) - 1) * np.minimum(a, b); return smax(e, np.maximum(y0 - y, y - y1), .012)
        s.put(f, (A[:, 1].min() - w, y0, A[:, 2].min() - w), (A[:, 1].max() + w, y1, A[:, 2].max() + w), k); return s


def frame(f, u):
    """rows forward, up, side (to the right) from a forward and a rough up direction"""
    f = unit(f); u = unit(np.asarray(u, float) - f * np.dot(u, f)); return np.array([f, u, np.cross(f, u)])


def along(a, b):
    """(t, angle) round the line a-b for folds; angle 0 = forward or up"""
    a, b = np.asarray(a, float), np.asarray(b, float); d = b - a; L = np.linalg.norm(d); d = d / L; u = unit(np.cross(d, (0.2, .3, 1.0))); w = np.cross(d, u)
    def g(x, y, z):
        q = (x - a[0], y - a[1], z - a[2]); t = q[0] * d[0] + q[1] * d[1] + q[2] * d[2]; pu = q[0] * u[0] + q[1] * u[1] + q[2] * u[2]; pw = q[0] * w[0] + q[1] * w[1] + q[2] * w[2]; return t / L, np.arctan2(pw, pu), np.sqrt(pu * pu + pw * pw)
    return g


def sleeve_folds(F, a, b, rad, at, amp, n, twist):
    """cloth pushed together round a joint: oblique rings that fade out; `at` = (centre, width) along the bone"""
    g = along(a, b)
    def f(x, y, z):
        t, th, r = g(x, y, z); ph = 2 * np.pi * (t * n + twist * np.sin(th + .7) + .13 * np.sin(3 * th + 5 * t)); return amp * (np.maximum(np.sin(ph), -.35) + .25 * np.sin(2.3 * ph + 1)) * bump(t, at[0], at[1]) * step(r, rad * 1.9, rad * 1.3)
    lo, hi = np.minimum(a, b) - rad * 1.3, np.maximum(a, b) + rad * 1.3; F.bend(f, lo, hi)


def shoe(F, ankle, fwd, up, cleats):
    """high laced shoe; ankle = joint, sole 0.092 below it"""
    A = frame(fwd, up); P = lambda f, u, r=0.0: np.asarray(ankle) + A[0] * f + A[1] * (u - .092) + A[2] * r
    F.limb([P(-.012, .135), P(-.008, .085)], [.046, .043], k=.01)
    F.ell(P(-.03, .042), (.045, .046, .037), A, k=.02); F.limb([P(-.005, .075), P(.06, .055), P(.125, .036)], [.042, .038, .032], k=.02)
    F.ell(P(.135, .034), (.062, .032, .045), A, k=.025); F.limb([P(.0, .028), P(.13, .024)], [.036, .042], k=.02)
    def sole(x, y, z):
        q = (x - ankle[0], y - ankle[1], z - ankle[2]); f, u, r = ((q[0] * A[i][0] + q[1] * A[i][1] + q[2] * A[i][2]) for i in range(3)); u = u + .092
        w = .04 + .010 * step(f, .03, .12); t = np.clip(f, -.035, .155); return smax(np.sqrt((f - t) ** 2 + r ** 2) - w, np.abs(u - .006) - .008, .004)
    F.put(sole, np.min([P(-.09, 0, -.06), P(.21, 0, .06), P(-.09, 0, .06), P(.21, 0, -.06)], 0) - .02, np.max([P(-.09, 0, -.06), P(.21, 0, .06), P(-.09, 0, .06), P(.21, 0, -.06)], 0) + .02, 0)
    F.limb([P(.0, .115), P(.105, .069)], [.012, .012], k=.012)                                            # tongue and laces
    for i in range(6): t = i / 5; c = (.028 + .072 * t, .118 - .046 * t); F.limb([P(c[0], c[1] - .008, -.021), P(c[0] + .006, c[1] + .001, 0), P(c[0], c[1] - .008, .021)], [.0045] * 3, k=.003)
    F.limb([P(-.05, .137, 0), P(-.012, .14, .044), P(.034, .137, 0), P(-.012, .14, -.044), P(-.05, .137, 0)], [.007] * 5, k=.006)
    if cleats:
        for f, r in ((.15, .02), (.15, -.02), (.09, .028), (.09, -.028), (-.03, .018), (-.03, -.018)): F.limb([P(f, .002, r), P(f, -.016, r)], [.011, .008], k=.003)


def finger(F, pts, r, k=.004): F.limb(pts, [r, r * .97, r * .92, r * .8][:len(pts)], k=k)


def sculpt(h=H):
    F = Field(h=h)
    # joints
    hipL, kneeL, ankL = V(.0, .935, -.205), V(.165, .515, -.15), V(-.02, .092, -.02); hipR, kneeR, ankR = V(.02, .935, -.03), V(.355, .675, .125), V(-.075, .555, -.02)
    shR, elR, wrR = V(.055, 1.44, .215), V(-.155, 1.215, .325), V(.055, 1.105, .30); shL, elL, wrL = V(.085, 1.465, -.225), V(-.03, 1.335, -.475), V(.09, 1.165, -.655)
    # ---- socks and shoes
    for kn, an, bk in ((kneeL, ankL, V(-1, 0, 0)), (kneeR, ankR, V(0, -1, 0))):
        d = an - kn; F.limb([kn, kn + d * .3, kn + d * .6, an], [.058, .054, .043, .036], k=.0); F.limb([kn + d * .12 + bk * .015, kn + d * .32 + bk * .026, kn + d * .58 + bk * .010], [.036, .043, .028], k=.03)
        g = along(kn, an); F.bend(lambda x, y, z: .0028 * np.cos(16 * g(x, y, z)[1]) * step(g(x, y, z)[0], .1, .2) * step(g(x, y, z)[0], .98, .88) * step(g(x, y, z)[2], .11, .075), np.minimum(kn, an) - .07, np.maximum(kn, an) + .07)      # ribs
        sleeve_folds(F, kn, an, .05, (.80, .10), .004, 14, .12)
    shoe(F, ankL, V(1, 0, .06), V(0, 1, 0), False); shoe(F, ankR, V(-.42, -.9, -.12), V(.88, -.42, .05), True)
    # ---- trousers: seat, thighs, padded knees, quilted thigh guards
    T = Field(h=h)
    T.loft([(1.075, .018, -.112, .128, .168), (1.02, .012, -.116, .142, .180), (.95, .004, -.118, .152, .188), (.90, .0, -.118, .13, .172), (.86, .0, -.118, .09, .13)], k=0, power=2.15)
    T.ell((-.075, .945, -.195), (.09, .10, .088), k=.05); T.ell((-.07, .935, -.045), (.09, .10, .088), k=.05)
    for hp, kn, an in ((hipL, kneeL, ankL), (hipR, kneeR, ankR)):
        d = kn - hp; s = an - kn; o = unit(V(1, 0, 0) - unit(d) * unit(d)[0]) if hp is hipL else unit(V(0, 1, 0) - unit(d) * unit(d)[1])
        T.limb([hp, hp + d * .35 + o * .012, hp + d * .72 + o * .006, kn], [.108, .104, .084, .070], k=.045)
        T.limb([kn, kn + s * .20], [.070, .062], k=.02); T.limb([kn + s * .185, kn + s * .215], [.066, .066], k=.004)                                   # the band under the knee
        kf = unit(unit(d) - unit(s)); T.ell(kn + kf * .018, (.062, .066, .066), frame(kf, o), k=.012); T.ell(kn + kf * .040, (.040, .046, .046), frame(kf, o), k=.012)      # knee pad
        side = np.cross(unit(d), o)
        for j in (-1.5, -.5, .5, 1.5):                                                                                                               # thigh guard: four quilted ribs
            off = lambda t, r: hp + d * t + (o * math.cos(j * .36) + side * math.sin(j * .36)) * r
            T.limb([off(.34, .100), off(.52, .098), off(.74, .080)], [.014, .017, .013], k=.008)
        sleeve_folds(T, hp, kn, .10, (.10, .13), .008, 5, .30); sleeve_folds(T, hp, kn, .085, (.90, .08), .006, 9, .22)
    # crease of the raised thigh, seam of the seat, laced fly
    T.limb([V(.128, 1.00, .062), V(.160, .952, -.02), V(.140, .895, -.100)], [.009, .010, .008], k=.02, how='cut'); T.limb([V(-.155, 1.03, -.12), V(-.17, .94, -.12), V(-.11, .85, -.12)], [.007, .009, .010], k=.02, how='cut')
    T.limb([V(.148, 1.04, -.115), V(.158, .96, -.114)], [.013, .012], k=.008)
    for i in range(5): y = 1.028 - i * .017; T.limb([V(.158, y, -.131), V(.170, y - .006, -.115), V(.158, y, -.099)], [.0042] * 3, k=.002)
    # belt
    T.loft([(1.098, .022, -.108, .138, .178), (1.062, .017, -.112, .143, .183)], k=.003, power=2.15); T.limb([V(.160, 1.08, -.135), V(.164, 1.08, -.09)], [.019, .019], k=.003); T.limb([V(.166, 1.08, -.128), V(.171, 1.08, -.10)], [.010, .010], k=.002, how='cut')
    for z in (-.21, -.03): T.limb([V(.138, 1.105, z), V(.143, 1.055, z)], [.009, .009], k=.003)
    F.D = np.minimum(F.D, T.D); del T
    # ---- jersey
    J = Field(h=h)
    J.loft([(1.085, .020, -.108, .124, .162), (1.12, .024, -.102, .138, .178), (1.20, .034, -.084, .138, .184), (1.30, .054, -.058, .150, .202), (1.39, .072, -.034, .152, .208), (1.45, .084, -.016, .132, .188), (1.50, .096, -.004, .100, .135), (1.55, .112, .004, .066, .074)], k=0, power=2.25)
    for z, y in ((.075, 1.385), (-.135, 1.395)): J.ell((.142, y, z), (.062, .072, .098), k=.045)                                                     # chest
    for z in (.085, -.135): J.ell((-.045, 1.38, z), (.055, .10, .085), k=.05)                                                                        # shoulder blades
    for sh, el, wr in ((shR, elR, wrR), (shL, elL, wrL)):
        J.ell(sh + V(-.004, .002, .004 * np.sign(sh[2])), (.086, .080, .082), k=.05); d, e = el - sh, wr - el                                         # deltoid and the pad under the cloth
        J.limb([V(.100, 1.515, .045 * np.sign(sh[2])), sh + V(-.002, .040, -.045 * np.sign(sh[2])), sh + V(-.004, .022, .012 * np.sign(sh[2]))], [.052, .058, .060], k=.04)
        J.limb([sh, sh + d * .45, el], [.074, .066, .051], k=.04); J.limb([el, el + e * .3, el + e * .8, wr], [.051, .052, .038, .034], k=.02); J.limb([el - unit(e) * .004, el + unit(d) * .010], [.044, .040], k=.02)
        J.limb([wr - e * .13, wr], [.040, .038], k=.004)                                                                                             # knitted cuff
        sleeve_folds(J, sh, el, .066, (.80, .22), .0085, 5.5, .26); sleeve_folds(J, el, wr, .050, (.22, .24), .0075, 6, .24); sleeve_folds(J, sh, el, .078, (.12, .12), .005, 6, .3)
    def cloth(x, y, z):
        """long folds that run from the ball side of the waist up to the outstretched arm, and the cloth that bags over the belt"""
        u = (y - 1.1) * .62 - (z + .1) * .78; v = (y - 1.1) * .78 + (z + .1) * .62; w = u * 62 + 1.6 * np.sin(v * 9 + 2 * x) + .8 * np.sin(v * 21 + 1); a = .0062 * bump(y, 1.19, .10) + .0035 * bump(y, 1.36, .08) * step(x, .08, -.02)
        return a * (np.maximum(np.sin(w), -.3) + .3 * np.sin(1.9 * w + 1)) + .012 * bump(y, 1.125, .016) * (1 + .35 * np.sin(np.arctan2(x - .02, z + .1) * 11))
    J.bend(cloth, (-.2, 1.09, -.34), (.28, 1.48, .15))
    # friction strips on the front, the common way to help hold the ball
    def strips(x, y, z):
        c = -.115 + (y - 1.1) * .24; q = (z - c) / (.046 + .036 * (y - 1.1)); k = np.abs(q - np.round(q)); return .0055 * step(k, .36, .20) * step(np.abs(q), 2.45, 2.3) * step(y, 1.13, 1.15) * step(y, 1.43, 1.41) * step(x, .09, .12)
    J.bend(strips, (.08, 1.12, -.3), (.30, 1.44, .16))
    J.limb([V(.052, 1.545, .004), V(.115, 1.56, .075), V(.180, 1.528, .010), V(.122, 1.56, -.068), V(.052, 1.545, .004)], [.017] * 5, k=.012)                 # rolled knitted collar
    F.D = np.minimum(F.D, J.D); del J
    # ---- ball in the crook of the arm
    bc, bx = V(.075, 1.175, .205), unit(V(.90, -.16, -.22)); B = frame(bx, (0, 1, 0)); rb = V(.150, .090, .090)
    def pig(x, y, z):
        q = (x - bc[0], y - bc[1], z - bc[2]); l = q[0] * bx[0] + q[1] * bx[1] + q[2] * bx[2]; r = np.sqrt(np.maximum(q[0] ** 2 + q[1] ** 2 + q[2] ** 2 - l * l, 0)); th = np.arctan2(q[0] * B[2][0] + q[1] * B[2][1] + q[2] * B[2][2], q[0] * B[1][0] + q[1] * B[1][1] + q[2] * B[1][2])
        R = .092 * np.maximum(1 - np.abs(l / .152) ** 2.15, 0) ** .72; e = (r - R) * .86; e = np.where(np.abs(l) > .152, np.sqrt(r * r + (np.abs(l) - .152) ** 2), e); return e + .004 * np.exp(-(((np.mod(th + np.pi / 4, np.pi / 2) - np.pi / 4) * r) / .006) ** 2)
    F.put(pig, bc - .16, bc + .16, 0)
    on = lambda f, a, lift: bc + B[0] * f + (B[1] * math.cos(a) + B[2] * math.sin(a)) * (.092 * max(1 - abs(f / .152) ** 2.15, 0) ** .72 + lift)
    F.limb([on(-.045, .5, .002), on(0, .5, .003), on(.05, .5, .002)], [.004] * 3, k=.002)
    for i in range(6): f = -.042 + i * .0175; F.limb([on(f, .36, .001), on(f, .5, .005), on(f, .64, .001)], [.0042] * 3, k=.002)
    # right hand: the palm outside and under the nose of the ball, fingers closed over its front
    F.limb([wrR, on(.055, 1.95, .020)], [.031, .030], k=.02); F.limb([on(.055, 1.60, .014), on(.055, 2.45, .014)], [.022, .022], k=.02)
    for i, a in enumerate((1.45, 1.80, 2.15, 2.50)):
        l = (0, .004, .001, -.008)[i]; finger(F, [on(.072, a, .012), on(.108 + l, a - .02, .012), on(.136 + l, a - .05, .010), bc + B[0] * (.158 + l * .5) + (B[1] * math.cos(a) + B[2] * math.sin(a)) * .006], .0125)
    finger(F, [on(.035, 1.45, .013), on(.062, 1.02, .013), on(.088, .72, .011)], .0135)
    # left hand, open, palm to the ground
    hd = unit(V(.36, -.42, -.80)); A = frame(hd, (.35, .9, -.2)); p = lambda f, u, r: wrL + A[0] * f + A[1] * u + A[2] * r
    F.limb([wrL - A[0] * .02, p(.03, 0, 0)], [.029, .027], k=.012, squash=(A[1], .8)); F.limb([p(.035, .0, -.018), p(.085, .003, -.026)], [.021, .019], k=.02, squash=(A[1], .75)); F.limb([p(.035, .0, .018), p(.085, .003, .026)], [.021, .019], k=.02, squash=(A[1], .75))
    for i, (r, sp, l, b) in enumerate(((-.036, -.20, .078, .02), (-.013, -.06, .088, .012), (.012, .08, .082, .02), (.035, .24, .064, .03))):
        c, s_ = math.cos(sp), math.sin(sp); finger(F, [p(.088, .003, r), p(.088 + l * .45 * c, .004 - b * .2, r + l * .45 * s_), p(.088 + l * .78 * c, -.004 - b * .8, r + l * .78 * s_), p(.088 + l * c, -.014 - b * 1.4, r + l * s_)], .0118)
    finger(F, [p(.03, -.004, -.026), p(.058, -.012, -.056), p(.086, -.018, -.074)], .0135, k=.010)
    head(F)
    return F


def head(F):
    c = V(.172, 1.680, .016); A = frame((.985, -.06, .15), (.04, 1, .05)); P = lambda f, u, r=0.0: c + A[0] * f + A[1] * u + A[2] * r; E = lambda f, u, r, rad, **k: F.ell(P(f, u, r), rad, A, **k)
    F.limb([V(.108, 1.50, .002), P(-.012, -.075)], [.066, .056], k=.012); [F.limb([P(-.035, -.055, s * .052), V(.150, 1.535, s * .018)], [.014, .012], k=.02) for s in (-1, 1)]
    E(-.004, .012, 0, (.094, .110, .076), k=.02); E(.026, -.058, 0, (.064, .062, .056), k=.03); F.limb([P(.066, -.098, -.012), P(.066, -.098, .012)], [.021, .021], k=.02)      # skull, jaw, chin
    for s in (-1, 1):
        F.limb([P(-.03, -.052, s * .056), P(.045, -.092, s * .030)], [.018, .016], k=.025); E(.058, -.018, s * .038, (.028, .022, .022), k=.02)                                    # jaw line, cheek bone
    F.limb([P(.083, .038, -.034), P(.092, .034, 0), P(.083, .038, .034)], [.012, .013, .012], k=.014)                                                                           # brow
    for s in (-1, 1):
        E(.094, .012, s * .031, (.017, .0125, .019), k=.010, how='cut'); E(.0735, .011, s * .031, (.0145, .0135, .0155), k=.002); F.limb([P(.086, .021, s * .016), P(.0895, .023, s * .031), P(.080, .018, s * .046)], [.0045] * 3, k=.003); F.limb([P(.083, .000, s * .018), P(.0855, -.001, s * .032), P(.077, .002, s * .046)], [.004] * 3, k=.004)
    F.limb([P(.090, .026), P(.106, -.004), P(.116, -.024)], [.0085, .0100, .0125], k=.012); [E(.100, -.028, s * .0125, (.011, .008, .0085), k=.006) for s in (-1, 1)]             # nose
    F.limb([P(.081, -.057, -.027), P(.0925, -.052, 0), P(.081, -.057, .027)], [.0050, .0075, .0050], k=.008); F.limb([P(.080, -.066, -.024), P(.0895, -.070, 0), P(.080, -.066, .024)], [.0055, .0085, .0055], k=.008)
    F.limb([P(.086, -.062, -.031), P(.0985, -.0605, 0), P(.086, -.062, .031)], [.0036, .0036, .0036], k=.004, how='cut'); F.limb([P(.090, -.083, -.012), P(.092, -.083, .012)], [.005, .005], k=.010, how='cut')
    for s in (-1, 1): F.limb([P(.090, -.034, s * .022), P(.082, -.056, s * .034)], [.0035, .0035], k=.008, how='cut')
    # helmet: a leather shell with an opening for the face, ear flaps, ribs over the crown, a band and a strap under the chin
    K = Field(P(-.03, .02) - .2, P(-.03, .02) + .2, F.h); K.ell(P(-.006, .020), (.112, .128, .094), A, k=0); K.limb([P(-.006, -.02, -.030), P(-.006, -.02, .030)], [.066, .066], k=.03)
    for s in (-1, 1): K.ell(P(.002, -.030, s * .070), (.050, .062, .020), A, k=.02)
    K.ell(P(-.066, -.045), (.040, .052, .062), A, k=.03)
    sl, X = K.box(P(-.03, .02) - .2, P(-.03, .02) + .2); q = [X[i] - c[i] for i in range(3)]; f, u, r = ((q[0] * A[i][0] + q[1] * A[i][1] + q[2] * A[i][2]) for i in range(3)); D = K.D; ar = np.abs(r)
    rib = sum(step(np.abs(r - o * (1 - .5 * step(np.abs(f), .03, .13))), .0125, .006) for o in (-.054, -.018, .018, .054)) * step(u, .060, .072); D = D - .0050 * rib - .0060 * step(np.abs(u - .054 - .05 * step(f, 0, -.1) * 0), .013, .009) * step(u, -.2, -.1)
    D = D - .004 * step(np.abs(f + .040), .008, .004) * step(u, .040, .030) + .003 * bump(np.abs(f + .004), 0, .005) * step(u, .066, .074)
    face = smax(.036 + .010 * step(u, -.02, .04) - f - .10 * np.maximum(ar - .055, 0), u - .046, .012); low = np.maximum(-.092 - u - .35 * np.maximum(-f - .02, 0) * 0, -1)
    D = smax(smax(D, -face, .008), low, .010); D = np.clip(D, -.12, .12).astype(np.float32)
    # trilinear copy of the head grid into the figure
    from scipy.ndimage import map_coordinates
    lo, hi = P(-.03, .02) - .19, P(-.03, .02) + .19; s2, Y = F.box(lo, hi); G = np.broadcast_arrays(*Y); F.D[s2] = np.minimum(F.D[s2], map_coordinates(D, [(G[i] - K.lo[i]) / K.h for i in range(3)], order=1, mode='nearest'))
    F.limb([P(.012, -.080, -.074), P(.040, -.118, -.040), P(.052, -.130, 0), P(.040, -.118, .040), P(.012, -.080, .074)], [.0085] * 5, k=.004, squash=(A[0], .9))


def surface(F, tris, head=2.0):
    """vertices, normals (from the field, so small folds shade although the mesh is coarse), triangles, open sky 0..1 per vertex. `head`: how much finer the head and the hands are than the rest."""
    import meshoptimizer as mo, ctypes as C
    from meshoptimizer.simplifier import lib
    p, z, f = C.c_void_p, C.c_size_t, C.c_float; q = lib.meshopt_simplifyWithAttributes; q.restype = z; q.argtypes = [p, p, z, p, z, z, p, z, p, z, p, z, f, C.c_uint, p]      # the binding leaves them out
    from skimage.measure import marching_cubes
    from scipy.ndimage import map_coordinates, gaussian_filter, label
    D = gaussian_filter(F.D, .55); lab, n = label(D < 0); size = np.bincount(lab.ravel()); D[(lab > 0) & (lab != 1 + size[1:].argmax())] = .01      # one piece only
    P, T, _, _ = marching_cubes(D, 0.0, gradient_direction='ascent'); T = T.astype(np.uint32)
    W = P * F.h + F.lo; E = W.copy()                                                # a stretched copy steers the simplifier: fine parts count for more
    for c, r, s in ((V(.18, 1.68, .016), .17, head), (V(.20, 1.14, .24), .12, 1.5), (V(.15, 1.08, -.78), .15, 1.5)):
        q = W - c; l = np.linalg.norm(q, axis=1); g = np.where(l < r, l * s, r * s + (l - r)); E += q * (g / np.maximum(l, 1e-9) - 1)[:, None]
    at = lambda q: map_coordinates(D, q.T, order=1, mode='nearest')
    def normals(P): N = np.stack([at(P + e) - at(P - e) for e in np.eye(3) * 1.2], 1); return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    dest = np.zeros(T.size, np.uint32)                 # the normals count too: the shading of the folds survives
    k = mo.simplify_with_attributes(dest, T.ravel().copy(), np.ascontiguousarray(E.astype(np.float32)), np.ascontiguousarray(normals(P).astype(np.float32)), np.full(3, NW, np.float32), target_index_count=tris * 3, target_error=1.0)
    T = dest[:k].reshape(-1, 3).astype(np.int64); used, inv = np.unique(T, return_inverse=True); T = inv.reshape(-1, 3); P = P[used]; W = W[used]
    N = normals(P)
    sky = np.zeros(len(P)); dirs = [V(0, 0, 0)] + [unit(np.random.default_rng(i).normal(size=3)) * .75 for i in range(14)]
    for d in dirs:
        w = N + d; w /= np.linalg.norm(w, axis=1, keepdims=True); o = np.zeros(len(P))
        for t in (.02, .04, .07, .11): o = np.maximum(o, 1 - np.clip(at(P + (w * t + N * .006) / F.h) / (t * .8), 0, 1))
        sky += (1 - o) * np.clip(.62 + .5 * w[:, 1], .25, 1)
    sky = sky / len(dirs); sky = np.clip(sky / np.percentile(sky, 70), 0, 1); fn = np.cross(W[T[:, 1]] - W[T[:, 0]], W[T[:, 2]] - W[T[:, 0]])
    if (fn * N[T].mean(1)).sum() < 0: T = T[:, ::-1]
    return W, N, T, .34 + .66 * sky


_cache = {}
def figure(tris):
    if 'F' not in _cache: _cache['F'] = sculpt()
    if tris not in _cache:
        W, N, T, A = surface(_cache['F'], tris); W = W.copy(); W[:, 1] *= HEIGHT / W[:, 1].max(); _cache[tris] = (W, N, T, A)
    return _cache[tris]


def view(W, N, T, A, name, size=900):
    """flat pictures from four sides, only to look at the modelling"""
    from PIL import Image
    ims = []
    for yaw in (90, 40, 150, 270):
        a = math.radians(yaw); r = V(math.sin(a), 0, -math.cos(a)) * -1; f = V(math.cos(a), 0, math.sin(a)); f, r = V(math.cos(a - math.pi / 2), 0, math.sin(a - math.pi / 2)), None; r = np.cross(V(0, 1, 0), f); s = size / 2.0
        X = (W @ r) * s + size / 2 - (W.mean(0) @ r) * s; Y = size - 20 - W[:, 1] * s; Z = W @ f; im = np.full((size, size, 3), 200, np.uint8); zb = np.full((size, size), -9.0); sun = unit(f * .6 + r * .5 + V(0, .7, 0)); hv = unit(sun + f)
        c = A * (.25 + .15 * N[:, 1]) + .62 * np.clip(N @ sun, 0, 1); sp = .5 * np.clip(N @ hv, 0, 1) ** 24
        for t in T:
            x, y, z = X[t], Y[t], Z[t]; x0, x1, y0, y1 = int(max(x.min(), 0)), int(min(x.max() + 1, size - 1)), int(max(y.min(), 0)), int(min(y.max() + 1, size - 1)); den = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0])
            if den >= 0 or x1 < x0 or y1 < y0: continue
            gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); u = ((x[1] - gx) * (y[2] - gy) - (x[2] - gx) * (y[1] - gy)) / den; v = ((x[2] - gx) * (y[0] - gy) - (x[0] - gx) * (y[2] - gy)) / den; w = 1 - u - v; ok = (u >= -1e-6) & (v >= -1e-6) & (w >= -1e-6); d = u * z[0] + v * z[1] + w * z[2]; ok &= d > zb[gy, gx]
            if not ok.any(): continue
            sh = np.clip(u * c[t[0]] + v * c[t[1]] + w * c[t[2]], 0, 1.2); s_ = u * sp[t[0]] + v * sp[t[1]] + w * sp[t[2]]; col = sh[..., None] * np.array([190, 140, 95]) + s_[..., None] * 200; zb[gy[ok], gx[ok]] = d[ok]; im[gy[ok], gx[ok]] = np.clip(col[ok], 0, 255)
        ims.append(im)
    Image.fromarray(np.hstack(ims)).save(name)


if __name__ == '__main__':
    import time
    t0 = time.time()
    for n in [int(a) for a in sys.argv[1:]] or [9000, 400]: r = figure(n); print(n, len(r[2]), 'tris', len(r[0]), 'verts', round(time.time() - t0, 1), 's', r[0].min(0).round(2), r[0].max(0).round(2)); view(*r, f'raw/grange_{n}.png')
