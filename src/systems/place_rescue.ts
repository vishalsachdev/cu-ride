import type {Ctx} from '../core/types';
import type {SolidsEx} from '../core/solids';
import {bikeSpot,type Placed} from '../core/place';
import {getGraph,edgesNear,nearOnEdge} from '../ui/geo';

// Local placement may return dry ground or rotate a blocked street start.
// Recheck the tangent and both directions against the loaded scenery.
/** Eight metres of ground, or of a bridge deck, in this direction. */
function dryAhead(ctx:Ctx,x:number,z:number,heading:number,y?:number,way?:string) {
  for (let d=.5;d<=8;d+=.5) {
    const a=x+Math.sin(heading)*d, b=z-Math.cos(heading)*d;
    if (ctx.surfaceAt(a,b)===11 && !Number.isFinite(ctx.placementDeck?.(a,b,y,way))) return false;
  }
  return true;
}
export function rescueWay(ctx:Ctx,p:Placed) {
  const graph=getGraph();
  if (!graph) return p;
  const solids=ctx.solids as SolidsEx, T=ctx.index.tile;
  const options=edgesNear(p.x,p.z,p.kind ? 1 : 160).map(i=>{
    const e=graph.edges[i];
    return {e,...nearOnEdge(e,p.x,p.z)};
  }).filter(q=>q.d<=(p.kind ? .01 : 160) && q.e.bike!==0 &&
    !/^(steps|motorway|motorway_link|busway|construction|proposed|elevator|corridor)$/.test(q.e.h))
    .sort((a,b)=>a.d-b.d);
  for (const {e,seg,x,z} of options.slice(0,24)) {
    if (!ctx.tiles.get(Math.floor(x/T)+'_'+Math.floor(z/T))?.done) continue;
    const i=seg*2, h=Math.atan2(e.p[i+2]-e.p[i],e.p[i+1]-e.p[i+3]);
    const signs=Math.cos(h-p.heading)>=0 ? [1,-1] : [-1,1];
    for (const sign of signs) {
      if (e.bike!==undefined && !(e.bike & (sign===1?1:2))) continue;
      const heading=sign===1?h:h+Math.PI;
      const a=x+Math.sin(heading)*8,b=z-Math.cos(heading)*8;
      if (solids.sweep(x,z,a,b,.6)<1 || !dryAhead(ctx,x,z,heading,p.y,e.h)) continue;
      const spot=bikeSpot(x,z,p.y,e.h);
      if (spot) return {...p,...spot,heading};
    }
  }
  // No way to follow here, for example a footpath without bikes. Still do not
  // face the water: turn round first, then try the other directions.
  if (!dryAhead(ctx,p.x,p.z,p.heading,p.y)) for (const turn of [4,3,-3,2,-2,1,-1]) {
    const heading=p.heading+turn*Math.PI/4, a=p.x+Math.sin(heading)*8, b=p.z-Math.cos(heading)*8;
    if (dryAhead(ctx,p.x,p.z,heading,p.y) && solids.sweep(p.x,p.z,a,b,.6)>=1) return {...p,heading};
  }
  return p;
}
