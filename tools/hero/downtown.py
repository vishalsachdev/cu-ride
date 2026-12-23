"""Downtown hero landmarks: python tools/hero/downtown.py citybldg|virginia|courthouse|all [--noexport]
Each landmark lives in downtown_<name>.py with a build() that returns (Model, Site). Facts and sources: tools/hero/downtown.md"""
import sys, os, json, importlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from downtown_lib import *

NAMES = {'citybldg': 'downtown_city', 'virginia': 'downtown_virginia', 'courthouse': 'downtown_courthouse'}

def run(slug, export_it=True):
    mod = importlib.import_module(NAMES[slug]); m, site = mod.build()
    rep = check(m, verbose=True)
    preview(m, slug)
    if export_it:
        lv = ({k: m for k in ('near', 'mid', 'far', 'shadow')} if os.environ.get('DT_FAST') == '1' else levels(m)); export(slug, lv, info=site.info())
        jp = os.path.join(OUTDIR, slug + '.json')
        if hasattr(mod, 'patch_json'):
            d = json.load(open(jp)); mod.patch_json(d, site); json.dump(d, open(jp, 'w'), indent=1)
            subprocess = __import__('subprocess'); subprocess.run([sys.executable, os.path.join(HERE, 'build_index.py')], check=True, capture_output=True)
    return m

if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]; ex = '--noexport' not in sys.argv
    for s in (list(NAMES) if (not args or args == ['all']) else args): run(s, ex)
