"""Shared constants. World frame: metres, origin at Alma Mater, +x east, +z SOUTH, +y up (three.js)."""
import math, os
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW=os.path.join(ROOT,'raw'); OUT=os.environ.get('OUT',os.path.join(ROOT,'public','data'))
S,W,N,E=40.066,-88.292,40.144,-88.178     # both city cores, campus, parks
LAT0,LON0=40.10985,-88.22840              # Alma Mater (Green & Wright)
from pyproj import Transformer
_P=f'+proj=tmerc +lat_0={LAT0} +lon_0={LON0} +k=1 +x_0=0 +y_0=0 +ellps=WGS84 +units=m +no_defs'
_f=Transformer.from_crs('EPSG:4326',_P,always_xy=True); _b=Transformer.from_crs(_P,'EPSG:4326',always_xy=True)
def ll2xz(lon,lat):
    x,y=_f.transform(lon,lat); return x,-y
def xz2ll(x,z): return _b.transform(x,-z)
PROJ=_P
