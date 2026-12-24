import type { Ctx, System, TileData } from '../core/types';
import type { Entry, Manifest } from './types';
import { panel } from './panel';
import { read, save, scores, session } from './runtime';
export { activitiesPanel } from './panel';
export type { Layer, Toolkit, Point, Stop } from './types';

// Read manifests as text so a malformed community manifest can be skipped.
const manifests = import.meta.glob<string>('./*/layer.json', { eager:true, query:'?raw', import:'default' });
const modules = import.meta.glob<Awaited<ReturnType<Entry['load']>>>('./*/index.ts');
export function catalog(files=manifests, loaders=modules): Entry[] {
  const entries:Entry[]=[];
  for (const [path,raw] of Object.entries(files)) {
    try {
      const m:Manifest=JSON.parse(raw);
      const name=path.split('/')[1], load=loaders['./'+name+'/index.ts'];
      if (!load || !/^[a-z][a-z0-9_-]*$/.test(name) || m.id!==name ||
          ![m.title,m.description,m.author,m.licence].every(s=>typeof s==='string' && s.trim()) ||
          /[\n\r]/.test(m.description) || typeof m.default!=='boolean' ||
          !Array.isArray(m.sources) || !m.sources.every(s=>typeof s==='string')) continue;
      entries.push({...m,load});
    } catch { /* ignore a broken manifest */ }
  }
  return entries;
}

type Session=ReturnType<typeof session>;
// Ctx.on has no unsubscribe. One relay per ride, never one listener per toggle.
const relays=new WeakMap<Ctx,Set<Session>>();
function relay(ctx:Ctx) {
  const existing=relays.get(ctx);
  if (existing) return existing;
  const live=new Set<Session>();
  relays.set(ctx,live);
  ctx.on('bump',()=>{ if (!ctx.awaitingStart && !ctx.paused) for (const s of [...live]) if (live.has(s)) s.bump(); });
  ctx.on('traveled',()=>{ for (const s of live) s.traveled(); });
  return live;
}

export function createLayers(ctx:Ctx, entries=catalog()): System {
  const running=new Map<string,Session>();
  const listeners=relay(ctx);
  let ui:ReturnType<typeof panel>, notice=0;
  const changed=(tile:TileData)=>running.forEach(s=>s.terrainChanged(tile));
  return {
    name:'layers',
    init() {
      const host=document.querySelector<HTMLElement>('#ui .hud') ?? document.getElementById('ui')!;
      ui=panel(ctx,host);
      const query=new URLSearchParams(location.search).get('layers'), saved=read('enabled');
      // The installed activities can vary by build. An empty link explicitly
      // requests a free ride, but a list of entirely unknown names is ignored.
      const linked=query?.split(',').map(s=>s.trim()).filter(id=>entries.some(m=>m.id===id));
      const override=query==='' || !!linked?.length;
      const wanted=new Set(override ? linked :
        Array.isArray(saved) ? saved : entries.filter(m=>m.default).map(m=>m.id));
      // A valid link can initialise a first visit. Only the switches replace existing choices.
      let seed=override && !Array.isArray(saved);
      const remember=()=>save('enabled',[...running.keys()]);
      for (const m of entries) {
        const row=ui.row(m,on=>{ seed=false; switchTo(on); remember(); }), best=scores(m.id,row);
        function switchTo(on:boolean) {
          row.enabled(on);
          row.message.textContent='';
          const prev=running.get(m.id);
          if (prev) {
            running.delete(m.id);
            listeners.delete(prev);
            prev.stop();
          }
          if (on) {
            const s=session(ctx,m,row,ui.ride,best,e=>{
              if (running.get(m.id)!==s) return;
              switchTo(false);
              if (seed) remember();
              const message=m.title+' stopped. You can keep riding.';
              row.message.textContent=message;
              ui.error(message);
              notice=6;
              console.warn('[layers] '+m.id,e);
            });
            running.set(m.id,s);
            listeners.add(s);
            row.message.textContent='Starting…';
            void s.start().then(()=>{ if (running.get(m.id)===s) row.message.textContent=''; });
          }
        }
        if (wanted.has(m.id)) switchTo(true);
      }
      if (seed) remember();
    },
    onTile:changed, offTile:changed,
    update(dt) {
      ui.ride.hidden=!!ctx.awaitingStart || ctx.paused;
      if (ctx.awaitingStart) return;
      if (!ctx.paused && notice>0 && (notice-=dt)<=0) ui.clear();
      running.forEach(s=>s.tick(dt));
    },
    dispose() {
      running.forEach(s=>{ listeners.delete(s); s.stop(); });
      running.clear();
      ui.dispose();
    },
  };
}
