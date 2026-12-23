import type { TileData } from './types';
import { edgesNear, getGraph } from '../ui/geo';
import { buildNet, hash, WAYW } from '../systems/props_net';
import { greenUnderpassRail } from '../systems/land_rules';

// Mirror the rendered fence bays in props.ts. The rendered line alone
// omits low fences, and has zero thickness at the ends of a path opening.
export function fencePosts(t: TileData) {
  const posts:number[] = [], graph=getGraph();
  const q=new URLSearchParams(location.search);
  if (q.get('off')?.split(',').includes('props') || (q.has('only') && !q.get('only')!.split(',').includes('props'))) return posts;
  const fences=t.meta.f?.filter(f=>f[0]==='fence'||f[0]==='fence_iron');
  if (!graph || !fences?.length) return posts;
  // Share the actual cut algorithm, including nearly parallel paths.
  // Only index local path segments, never rebuild the city street index.
  const edges=edgesNear(t.ox+128,t.oz+128,148).map(i=>graph.edges[i]).filter(e=>e.h in WAYW).map(e=>({...e}));
  const net=buildNet({meta:{edges,nodes:graph.nodes}},[]);
  const statues=t.meta.p.filter(p=>p[0]==='art' && /^(Alma Mater|Red Grange)$/i.test(p[3]?.name??''));
  for (const f of fences) {
    if (statues.some(p=>{
      for (let i=2;i<f.length;i+=2) if (Math.hypot(+f[i]-p[1],+f[i+1]-p[2])>=7) return false;
      return true;
    })) continue;
    const rail=f[0]==='fence' && greenUnderpassRail(t.ox + +f[2],t.oz + +f[3]);
    const height=+f[1]||1.4;
    const r=rail ? .033 : f[0]==='fence_iron'||height<1.05 ? .035 : height>=1.55&&hash(+f[2],+f[3])<.6 ? .055 : .03;
    for (let i=4;i<f.length;i+=2) {
      const x=t.ox + +f[i-2], z=t.oz + +f[i-1], dx=+f[i]- +f[i-2], dz=+f[i+1]- +f[i-1];
      const length=Math.hypot(dx,dz);
      let from=0;
      function run(to:number,cut:boolean) {
        const l=(to-from)*length;
        if (l<.15) return;
        const n=Math.ceil(l/(rail?2.25:4));
        for (let j=0;j<n+Number(rail||cut);j++) {
          const u=from+(to-from)*j/n;
          posts.push(x+dx*u,z+dz*u,r);
        }
      }
      for (const [a,b] of net.gaps(x,z,x+dx,z+dz)) {
        run(Math.min(1,a),true);
        from=Math.max(from,b);
      }
      if (from<1) run(1,false);
    }
  }
  return posts;
}
