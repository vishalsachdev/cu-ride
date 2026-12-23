"""Private workspace for the existing relative-path tools. No live writes."""
import shutil,os,csv,hashlib
from terrain_grid import ROOT,WORK,LIVE,DATA

REVIEW=DATA.parents[1]
def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def setup(refresh=True):
    assert WORK.resolve()==WORK and REVIEW.resolve()==REVIEW
    if refresh:
        if REVIEW.exists():shutil.rmtree(REVIEW)
        shutil.copytree(LIVE,DATA)
    shutil.copytree(ROOT/'src',REVIEW/'src',dirs_exist_ok=True)
    shutil.copyfile(ROOT/'tsconfig.json',REVIEW/'tsconfig.json')
    for d in ('raw/routes','tools','pipeline'):
        (REVIEW/d).mkdir(parents=True,exist_ok=True)
    for name in ('bridges_check.mjs','street_check.mjs','routes_check.mjs','routes_verify.py','terrain_doors.mjs','bld_faces.mjs'):
        shutil.copyfile(ROOT/'tools'/name,REVIEW/'tools'/name)
    for name in ('common.py','routes.py','street_green.json','green_street.json'):
        shutil.copyfile(ROOT/'pipeline'/name,REVIEW/'pipeline'/name)
    for dest,src in [('.venv',ROOT/'.venv'),('raw/osm.json',ROOT/'raw/osm.json'),('raw/routes/graph.cut',DATA/'graph.cut')]:
        if not (REVIEW/dest).exists():(REVIEW/dest).symlink_to(src)
    if refresh:
        with (WORK/'source.csv').open('w') as f:
            wr=csv.writer(f)
            for path in sorted(DATA.rglob('*')):
                if path.is_file():wr.writerow([str(path.relative_to(DATA)),sha(path)])
            for path in ('models/trees/trees.bin','models/trees/trees.bin.pk','../src/systems/structures_map.ts'):
                wr.writerow(['../'+path,sha(ROOT/'public'/path)])

def finish():
    original=dict(csv.reader((WORK/'source.csv').open()))
    assert set(k for k in original if k.startswith('t/'))=={str(p.relative_to(LIVE)) for p in (LIVE/'t').glob('*.cut')}
    for key,old in original.items():
        assert sha(LIVE/key)==old, f'Source changed during build: {key}'
    dest=WORK/'install'
    if dest.exists():shutil.rmtree(dest)
    with (WORK/'install.csv').open('w') as f:
        wr=csv.writer(f)
        wr.writerow(['path','source_sha256','install_sha256','bytes'])
        for key,old in original.items():
            path=(DATA/key).resolve()
            assert path.is_file(),path
            new=sha(path)
            if old==new: continue
            rel=path.relative_to(REVIEW)
            (dest/rel).parent.mkdir(exist_ok=True,parents=True)
            shutil.copyfile(path,dest/rel)
            wr.writerow([str(rel),old,new,path.stat().st_size])
    print('candidate files',sum(p.is_file() for p in dest.rglob('*')))

if __name__=='__main__':
    import sys
    if 'finish' in sys.argv:finish()
    else:setup('keep' not in sys.argv)
