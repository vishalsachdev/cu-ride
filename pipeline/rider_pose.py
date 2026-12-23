"""Bakes the rider's bind pose: torso leaning forward on the saddle, hands curled on the grips, feet on the pedals.
Returns bone world rotations and pivots (rest -> bind) so any rest-space mesh (skin, shells, shoes) can be skinned into the bind pose with rs.lbs.
The same constants go to the runtime (rider5.json) so the IK there starts from exactly this pose."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import rider_skel as rs, rider_hand as rh
import people_mh as mh

BIND = dict(
    hip=(0.0, 1.05, 0.32),           # hip joint midpoint, bike space
    pelvis=0.30, spine=0.62, chest=0.93, neck=0.55, head=0.16,   # forward pitch of each bone (rad), world
    crank=0.5,                        # crank angle at bind
    arm_stretch=1.13,                 # arm bones are this much longer than the body mesh's (fits the bike's reach and steering range)
    alpha0=0.93,                      # torso pitch the runtime formula calls "alpha" at bind (rider.ts uses the same number)
)
POLE_ARM = np.array([0.55, -0.7, 0.1]); POLE_LEG = np.array([0.28, 0.1, -1.0])


def bake(base, body, shoe_min_y, ball, verbose=True):
    """shoe_min_y: lowest point of the shoe proxy on the standing body (bike space y); ball: ball-of-foot point per side {+1: xyz, -1: xyz} on the standing body"""
    bike = rs.Bike(); W = rs.weights19(base, body); piv = rs.pivots19(base, body); nb = base.nbody
    P0 = rs.to_bike(body, body.v[:nb]); N0 = mh.vertex_normals(P0, base.tv)
    R = np.tile(np.eye(3), (rs.NB, 1, 1)); pos = piv.copy(); B = rs.BI; P = lambda n: piv[B[n]]
    # ---- torso chain
    hipT = np.array(BIND['hip']); hipMid = (P('thighR') + P('thighL')) / 2
    R[B['pelvis']] = rs.rx(-BIND['pelvis']); pos[B['pelvis']] = hipT - R[B['pelvis']] @ (hipMid - P('pelvis'))
    for child, par, ang in (('spine', 'pelvis', BIND['spine']), ('chest', 'spine', BIND['chest'])):
        R[B[child]] = rs.rx(-ang); pos[B[child]] = pos[B[par]] + R[B[par]] @ (P(child) - P(par))
    R[B['neck']] = rs.rx(-BIND['neck']); pos[B['neck']] = pos[B['chest']] + R[B['chest']] @ (P('neck') - P('chest'))
    R[B['head']] = rs.rx(-BIND['head']); pos[B['head']] = pos[B['neck']] + R[B['neck']] @ (P('head') - P('neck'))
    for s in 'RL':
        for n in ('clav', 'uarm'):
            pos[B[n + s]] = pos[B['chest']] + R[B['chest']] @ (P(n + s) - P('chest'))
        pos[B['thigh' + s]] = pos[B['pelvis']] + R[B['pelvis']] @ (P('thigh' + s) - P('pelvis'))
    # ---- arms: curl the fingers, fit the hands to the grips, then solve the elbows
    P0c = P0.copy(); st = BIND['arm_stretch']; hands = {}
    for side, s in ((1, 'R'), (-1, 'L')):
        h = rh.Hand(base, body, side); ga, ge = bike.grip(side); sh = pos[B['uarm' + s]]
        l1 = np.linalg.norm(P('farm' + s) - P('uarm' + s)) * st; l2 = np.linalg.norm(P('hand' + s) - P('farm' + s)) * st
        fit = h.fit(ga, ge, sh, l1 + l2, 0.246, verbose=verbose); hands[s] = (h, fit, l1, l2)
        P0c = h.curl_mesh(P0c, fit['th'], fit['ad'])
        wr = fit['wrist']; el = rs.two_bone(sh, wr, l1, l2, np.array([side * POLE_ARM[0], POLE_ARM[1], POLE_ARM[2]]))
        pos[B['farm' + s]] = el; pos[B['hand' + s]] = wr; R[B['hand' + s]] = fit['R']
        R[B['uarm' + s]] = rs.swing(P('farm' + s) - P('uarm' + s), el - sh); R[B['farm' + s]] = rs.swing(P('hand' + s) - P('farm' + s), wr - el)
        R[B['clav' + s]] = rs.slerp_R(R[B['uarm' + s]] @ R[B['chest']].T, 0.3) @ R[B['chest']]
    # ---- legs and feet
    foot = {}
    for side, s in ((1, 'R'), (-1, 'L')):
        ang = BIND['crank'] + (0 if side > 0 else np.pi); ped = bike.pedal(BIND['crank'], side)
        pitch0 = 0.14 * np.sin(ang - 0.4)
        # foot axis ankle -> ball, yawed so the foot points straight ahead, then pitched
        ank = P('foot' + s); bl = ball[side]; f0 = bl - ank; psi = np.arctan2(f0[0], -f0[2])
        Rf = rs.rx(pitch0) @ rs.ry(psi)
        sole = np.array([bl[0], shoe_min_y, bl[2]]); ankle_b = ped - Rf @ (sole - ank)   # sole point under the ball rests on the pedal
        hip = pos[B['thigh' + s]]; l1 = np.linalg.norm(P('shin' + s) - P('thigh' + s)); l2 = np.linalg.norm(P('foot' + s) - P('shin' + s))
        kn = rs.two_bone(hip, ankle_b, l1, l2, np.array([side * POLE_LEG[0], POLE_LEG[1], POLE_LEG[2]]))
        pos[B['shin' + s]] = kn; pos[B['foot' + s]] = ankle_b; R[B['foot' + s]] = Rf
        R[B['thigh' + s]] = rs.swing(P('shin' + s) - P('thigh' + s), kn - hip); R[B['shin' + s]] = rs.swing(P('foot' + s) - P('shin' + s), ankle_b - kn)
        foot[s] = dict(pitch0=float(pitch0), psi=float(psi), aL=(rs.rx(-pitch0) @ (ankle_b - ped)).tolist(), reach=float(np.linalg.norm(ankle_b - hip)), legLen=float(l1 + l2))
        if verbose: print(s, 'leg reach', round(foot[s]['reach'], 3), 'of', round(l1 + l2, 3), 'aL', np.round(foot[s]['aL'], 3))
    Pb, Nb = rs.lbs(P0c, N0, W[:nb], R, pos, piv)
    info = dict(pos=pos, R=R, piv=piv, W=W, foot=foot, hands={s: dict(wrist=hands[s][1]['wrist'].tolist(), l1=hands[s][2], l2=hands[s][3]) for s in hands}, hip=hipT)
    return Pb, Nb, P0c, info
