"""Shared constants and helpers for the Memorial Stadium scripts (memorial*.py). Stadium frame: a east, b south, y up (y 0 = field)."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

YAW = 1.0
OW = np.array([-644.5, 1172.0])                    # stadium frame origin, world x,z
SITE = Site('Memorial Stadium')
ANCHOR = np.array(SITE.anchor)
OFF = OW - ANCHOR                                  # frame origin relative to the model origin
FIELD_B = 6.5                                      # field centre (b): the open pit measured in lidar is b -67 .. 85

# ---- levels (y above the field, 223.12 m). lidar and the ground samples around the outside
G_EW, G_S, G_N = 5.3, 3.3, 0.4                     # ground at the outer walls (lidar ground returns)
AO_ = 97.5                                         # outer face of the colonnade block (east +, west -)
AT_ = 95.4                                         # outer face of the corner towers (2 m behind the colonnade block)
CB = 63.0                                          # colonnade runs b -63 .. 63
TB0, TB1 = 63.0, 85.0                              # towers b 63..85 (and mirrored), a 66..95.4
Y_STR = 18.1                                       # string course = gallery floor
Y_FLOOR = 19.5                                     # gallery floor top (photo scale 14 px/m, ground 5.3: floor 19.5; a brick band 18.1..19.1 sits between string course and floor slab)
Y_COL0, Y_COL1 = 19.5, 26.4                        # column base, capital top (photos: shaft+capital 6.9 m, not 7.8)
Y_ATTIC_W = 29.9                                   # west: brick above the cornice is 1.1 m (photo), glass suite block starts there (lidar 28.8..29.0 behind the cornice)
PAIR = 4.38                                        # centre to centre of the twin front columns (photo: 4.4 m)
NPAIR = 28
GATE_P = 14.9                                      # gate pitch (photo: 209 px at 14.0 px/m)
Y_ENT = 29.2                                       # entablature top = gallery roof (lidar 29..30)
Y_ATTIC = 34.7                                     # brick attic behind (lidar 34.6..35.0 on the east)
Y_TOWER = 28.2                                     # corner towers' roof (lidar 27..28)
NCOL = 100
rng = np.random.default_rng(7)


class Acc:
    """Flat quads collected per slot, emitted in one mesh. Each quad is wound toward `want`."""
    def __init__(s): s.V, s.F = [], []
    def quad(s, p0, p1, p2, p3, want):
        p0, p1, p2, p3 = (np.asarray(p, float) for p in (p0, p1, p2, p3)); n = np.cross(p1 - p0, p3 - p0) + np.cross(p2 - p1, p2 - p3) * 0
        if np.dot(n, want) < 0: p1, p3 = p3, p1
        k = len(s.V); s.V += [p0, p1, p2, p3]; s.F += [(k, k + 1, k + 2), (k, k + 2, k + 3)]
    def grid(s, P, want):
        """P (n, m, 3) grid -> quads wound toward want (a vector or a function(centre) -> vector)."""
        n, m = P.shape[:2]
        for i in range(n - 1):
            for j in range(m - 1):
                q = (P[i, j], P[i + 1, j], P[i + 1, j + 1], P[i, j + 1]); w = want(np.mean(q, 0)) if callable(want) else want; s.quad(*q, w)
    def emit(s, m, slot, crease=1.0):
        if s.F: m.mesh(slot, np.array(s.V), np.array(s.F), crease=crease, fix=False)


def ell(rx, rz, cb, th):
    return np.stack([rx * np.cos(th), cb + rz * np.sin(th)], -1)



# Limestone: the shared 'limestone' slot (tint 1.55/1.38/1.10) reads yellow next to the photographs, which show a pale warm grey-beige. The nearest
# neutral light slot is 'marble' (#e8e4dc). A dedicated slot would be better (see memorial.md, requests).
LIME = 'limestone_stadium'
# Brick: shared 'brick_red' slot. (Tried 'brick_maroon': right in sun, near black in the shade on the east side, so not used.)
BRICK = 'brick_stadium'   # round 5: brown-purple brick2 texture, colour read off three photographs
