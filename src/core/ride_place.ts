import type { DeckRide } from '../systems/structures_data';
import type { Ctx } from './types';
import { createSolids, type SolidsEx } from './solids';
import { bindPlace, bindSurface, bikeSpot, recover, recovering, cancelRecovery, touchesOutline } from './place';
import { placementTile } from './world';
import { getGraph, edgesNear } from '../ui/geo';
import { workSites, solarRuns } from '../systems/land_map';
import { onStairs } from '../landmarks_hero/floors';
import type { HeroDef } from '../systems/landmarks_hero';

export function ridePlacement(ctx: Ctx & {deckRide?:DeckRide}, reset: (x:number,z:number,a:number,street?:boolean,checked?:boolean)=>void,
  heroes: HeroDef[], core: Record<string,{ring:number[]}>, venues: Record<string,{ring:number[][]}>) {
  const I = ctx.index, T = I.tile, P = ctx.player;
  const inBounds = (i:number,j:number) => i>=I.x0 && i<I.x1 && j>=I.z0 && j<I.z1;
  // Placement can precede the tile that installs the visible line obstacles.
  const fixed = createSolids(), lines:number[]=[];
  for (const hero of heroes) for (const r of hero.collideLines ?? [])
    for (let i=2;i<r.length;i+=2) lines.push(r[i-2],r[i-1],r[i],r[i+1]);
  for (const [x,z,len] of solarRuns)
    if (len>0) lines.push(x,z+.025,x,z+len-.025);
    else lines.push(x+.025,z,x-len-.025,z);
  fixed.addSegments('placement','lines',lines);
  bindPlace({
    graph: getGraph, edgesNear, tile:T, inBounds,
    outlines: [...heroes.flatMap(h=>h.collide ?? []), ...Object.values(core).map(o=>o.ring),
      ...Object.values(venues).map(v=>v.ring.flat()), ...workSites.map(r=>r.flat())],
    circles: heroes.flatMap(h=>h.circles ?? []),
    deck: ctx.placementDeck,
    tileMeta: (i,j) => ctx.tiles.get(i+'_'+j)?.meta,
    surface(x,z) {
      const i=Math.floor(x/T), j=Math.floor(z/T);
      return ctx.tiles.get(i+'_'+j)?.sf[Math.floor(z-j*T)*T+Math.floor(x-i*T)];
    },
    free: (x,z,r,y) => (ctx.deckRide?.clear(x,z,.35,y??NaN) ?? true) && !onStairs(x,z) && fixed.free(x,z,r) && (ctx.solids as SolidsEx).free(x,z,r),
    loadTile: async (i,j) => (await placementTile(i,j)).meta,
  });
  bindSurface(async (i,j) => (await placementTile(i,j)).arrays.sf);
  ctx.placeBike = p => {
    if (!p.ok || !bikeSpot(p.x,p.z,p.y)) return false;
    cancelRecovery(ctx);
    // Both wheel queries in reset must see the destination and its chosen level.
    P.pos.set(p.x,p.y ?? ctx.heights.at(p.x,p.z),p.z);
    reset(p.x,p.z,p.heading,true,true);
    return true;
  };

  let notice:HTMLElement|undefined, hideAt=0;
  ctx.on('placementStatus',(message:string)=>{
    notice?.remove(); notice=undefined;
    if (!message) return;
    const parent=document.querySelector?.('.toasts');
    if (!parent) return;
    notice=document.createElement('div');
    notice.className='toast chip'; notice.setAttribute('role','status');
    notice.textContent=message; parent.append(notice);
    hideAt=ctx.time+3;
  });
  const inside = (d: HeroDef) => onStairs(P.pos.x,P.pos.z,d.slug) || d.collide?.some(r=>touchesOutline(r,P.pos.x,P.pos.z,.35)) ||
    d.circles?.some(([x,z,r])=>Math.hypot(x-P.pos.x,z-P.pos.z)<r+.35);
  ctx.on('landmarkShown',(d:HeroDef)=>{
    if (!recovering(ctx) && inside(d)) recover(ctx,P.pos.x,P.pos.z,P.heading,true,p=>ctx.placeBike!(p));
  });
  return () => { if (notice && ctx.time>=hideAt) { notice.remove(); notice=undefined; } };
}
