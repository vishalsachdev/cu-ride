"""Hands that hold the grips: curl the MakeHuman finger chains round the handlebar grip and find the rigid hand placement by least squares.
The curl is baked into the bind mesh (the hands never open while riding), so the runtime only moves the hand bone with the steering.
All coordinates are bike space metres (see rider_skel).  Inputs are MakeHuman CC0 data, parsed only."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy.optimize import least_squares
import rider_skel as rs

GRIP_R = 0.0165


class Hand:
    def __init__(self, base, body, side):
        self.base, self.body, self.side = base, body, side; s = 'R' if side > 0 else 'L'; self.s = s
        J = lambda n: rs.to_bike(body, body.v[base.joints[n]].mean(0))
        self.wrist = J(f'wrist.{s}____head')
        self.chain = {}
        for k in range(1, 6):
            hs = [J(f'finger{k}-{j}.{s}____head') for j in (1, 2, 3)]; self.chain[k] = np.array(hs + [J(f'finger{k}-3.{s}____tail')])
        d = self.chain[3][0] - self.wrist; self.d = d / np.linalg.norm(d)
        l = self.chain[2][0] - self.chain[5][0]; l = l - self.d * (l @ self.d); l /= np.linalg.norm(l)
        n = np.cross(self.d, l)
        if n[0] * -side < 0: n = -n; l = -l  # palm faces the body at rest
        self.n, self.l = n, l
        self.W = {}
        for k in range(1, 6):
            for j in (1, 2, 3):
                w = np.zeros(base.nbody)
                for vi, ww in base.weights.get(f'finger{k}-{j}.{s}', []):
                    if vi < base.nbody: w[vi] += ww
                self.W[(k, j)] = w

    def frames(self, k, th, ad=0.0):
        """per phalanx: (R, rest pivot, new pivot) for finger k with flexion angles th (3) and adduction ad"""
        ch = self.chain[k]; d = ch[3] - ch[0]; d /= np.linalg.norm(d)
        a = np.cross(d, self.n); a /= np.linalg.norm(a)
        R = rs.rodrigues(self.n * ad) if k > 1 else np.eye(3); fr = []; p = ch[0].copy()
        for j in range(3):
            if j > 0: p = fr[-1][2] + fr[-1][0] @ (ch[j] - ch[j - 1])
            R = R @ rs.rodrigues(a * th[j]); fr.append((R, ch[j], p))
        return fr

    def points(self, k, th, ad=0.0):
        fr = self.frames(k, th, ad); R, ph, pn = fr[2]
        return np.array([fr[0][2], fr[1][2], fr[2][2], pn + R @ (self.chain[k][3] - ph)])

    def curl_mesh(self, P, ths, ads):
        """P (n,3) bike-space rest vertices (first nbody used for weights) -> curled copy"""
        out = P.copy(); tot = np.zeros(len(P)); acc = np.zeros_like(P)
        for k in range(1, 6):
            fr = self.frames(k, ths[k], ads[k])
            for j in range(3):
                w = np.zeros(len(P)); w[:len(self.W[(k, j + 1)])] = self.W[(k, j + 1)]; sel = np.where(w > 1e-6)[0]
                if not len(sel): continue
                R, ph, pn = fr[j]; acc[sel] += w[sel, None] * ((P[sel] - ph) @ R.T + pn); tot[sel] += w[sel]
        tot = np.minimum(tot, 1.0); m = tot > 0
        out[m] = acc[m] + (1 - tot[m, None]) * P[m]
        return out

    def fit(self, grip_a, grip_e, shoulder, arm_len, x_mid, verbose=False):
        axis = (grip_e - grip_a) / np.linalg.norm(grip_e - grip_a); c0 = (grip_a + grip_e) / 2
        dt = np.array([0, -0.3, -1.0]); dt /= np.linalg.norm(dt); nt = np.array([0.0, -1.0, 0.0]); nt = nt - dt * (nt @ dt); nt /= np.linalg.norm(nt)
        lt = np.cross(nt, dt)  # n = d x l  ->  l = n x d
        R0 = np.stack([dt, lt, nt], 1) @ np.stack([self.d, self.l, self.n], 1).T
        rc = GRIP_R + 0.0105; palm0 = (self.wrist + self.chain[3][0]) / 2; sd = self.side

        def build(x):
            R = rs.rodrigues(x[:3]) @ R0; t = x[3:6]; thF = x[6:9]; thT = x[9:12]; adF, adT = x[12], x[13]
            ths = {k: thF for k in range(2, 6)}; ths[1] = thT; ads = {k: adF for k in range(2, 6)}; ads[1] = adT
            T = lambda q: (q - self.wrist) @ R.T + t
            return R, t, ths, ads, {k: T(self.points(k, ths[k], ads[k])) for k in range(1, 6)}, T(palm0)

        def dist(p):
            v = p - c0; v = v - np.outer(v @ axis, axis); return np.linalg.norm(v, axis=1)

        def res(x):
            R, t, ths, ads, P, palm = build(x); r = []
            for k in range(2, 6): r += list((dist(P[k]) - rc) * 8)
            r += list((dist(P[1][1:]) - rc) * 6)
            u = c0 - palm; u = u - axis * (u @ axis); du = np.linalg.norm(u)
            r.append((du - (GRIP_R + 0.016)) * 10); r.append((1 - (R @ self.n) @ (u / du)) * 0.4); r.append((palm[0] - x_mid * sd) * 6)
            dw = np.linalg.norm(t - shoulder); r.append(max(0, dw - 0.93 * arm_len) * 12); r.append(max(0, 0.72 * arm_len - dw) * 12)
            r.append(float(np.linalg.norm(x[:3])) * 0.02)
            r += list((x[6:9] - np.array([1.0, 1.1, 0.9])) * 0.01) + list((x[9:12] - np.array([0.3, 0.5, 0.3])) * 0.01)
            return np.array(r)

        x0 = np.concatenate([np.zeros(3), c0 + np.array([0, GRIP_R + 0.02, 0.05]), [1.0, 1.1, 0.9], [0.3, 0.5, 0.3], [0.0, 0.0]])
        lo = np.concatenate([[-1.2] * 3, [-2] * 3, [0.2, 0.3, 0.2], [-0.2, 0.0, 0.0], [-0.15, -0.3]])
        hi = np.concatenate([[1.2] * 3, [2] * 3, [1.5, 1.7, 1.4], [1.0, 1.2, 1.0], [0.15, 0.3]])
        sol = least_squares(res, x0, bounds=(lo, hi), x_scale=0.1)
        R, t, ths, ads, P, palm = build(sol.x)
        self.result = dict(R=R, wrist=t, th=ths, ad=ads, cost=sol.cost)
        if verbose:
            print(self.s, 'cost', round(sol.cost, 5), 'th', np.round(sol.x[6:12], 2), 'ad', np.round(sol.x[12:], 2), 'wrist', np.round(t, 3), 'reach', round(float(np.linalg.norm(t - shoulder)), 3), 'of', round(arm_len, 3))
            for k in range(1, 6): print('  finger', k, 'dist to axis', np.round(dist(P[k]), 4))
        return self.result
