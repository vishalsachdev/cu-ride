"""Building heights where the 2019 lidar saw empty ground (the building was finished later) or a much lower roof.
Rule, in this order: mapped height (OSM height / Overture height), mapped levels (OSM building:levels / Overture num_floors) x 3.2 m + .6 m,
a public source for a large named building (NAMED below, cited), else the usual height for the class and footprint (DEFAULT).
Sheds, garages, carports, roofs, caravans and grandstands may stay low. Used by build_tiles.py and by fix_heights.py (patch of the finished tiles)."""
LOW_OK = {'shed','garage','garages','carport','roof','static_caravan','greenhouse','farm_auxiliary','kiosk','hut','shelter','stadium','grandstand','service','boathouse','toilets','bridge','digester','silo','storage_tank'}
MIN_TOP = 2.5   # a building whose measured top is below this is "missing" unless its class may stay low
# name or OSM id -> (height m, source). Large named buildings with a public height; fill in only with a citable source.
NAMED = {
    'w275389712@6': (53.0, 'The Dean, 17 floors, 53 m: skydb.net/building/832656053/the-dean-champaign (OSM says 16 levels)'),
    'w1264844582@6': (23.1, 'Steven S. Wymer Hall, 4 floors + mechanical penthouse, 75 ft 11 in: LMN Architects project listing, lmnarchitects.com'),
}
def default_height(c, area):
    big = area > 800
    if c in ('house','detached','semidetached_house','terrace','cabin','bungalow','duplex'): return 4.5
    if c in ('apartments','dormitory','residential'): return 10.2 if area > 300 else 4.5
    if c in ('hotel',): return 10.2
    if c in ('university','college','school','hospital','civic','public','library','government','museum'): return 9.8 if big else 6.5
    if c in ('church','chapel','cathedral','religious'): return 9.0
    if c in ('commercial','retail','supermarket'): return 6.5 if area > 1500 else 4.6
    if c in ('office',): return 7.5 if area > 1500 else 6.0
    if c in ('industrial','warehouse','manufacture','hangar'): return 7.0
    return 8.0 if area > 1500 else 6.5 if area > 600 else 4.5   # '' and 'yes'
def missing_height(c, area, f, h, name, osm, top):
    """New top height and its source ('height', 'levels', 'named', 'default'), or None when the measured top stands."""
    if c == 'apartments' and f and f >= 5 and top < .6 * f * 3.2 and not any(k in NAMED for k in (osm, name) if k):
        return float(f) * 3.2 + .6, 'levels'   # built or replaced after the scan: mapped levels win over a much lower lidar top
    if top >= MIN_TOP or c in LOW_OK or area < 25: return None
    for k in (osm, name):
        if k and k in NAMED: return float(NAMED[k][0]), 'named'
    if h and h >= MIN_TOP: return float(h), 'height'
    if f and f >= 1: return float(f) * 3.2 + .6, 'levels'
    if c in ('house','detached','semidetached_house') and area < 40: return None
    return default_height(c, area), 'default'
