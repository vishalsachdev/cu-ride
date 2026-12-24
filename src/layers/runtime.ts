import type { Ctx } from '../core/types';
import { graphics, project } from './graphics';
import { notes, type panel } from './panel';
import type { Action, Entry, Stop, Toolkit } from './types';

type Row = ReturnType<ReturnType<typeof panel>['row']>;
type Result = { value:number; display:string; fromDeparture?:true };
export function read(key:string): unknown {
  try { return JSON.parse(localStorage.getItem('cuRide.layers.'+key) ?? 'null'); }
  catch { return null; }
}
export function save(key:string, value:unknown) {
  try { localStorage.setItem('cuRide.layers.'+key,JSON.stringify(value)); } catch { /* private browsing */ }
}

export function scores(id:string, row:Row) {
  const key = id+'.best', stored=read(key);
  const results = new Map<string, Result>();
  // Zero is a valid parcel score, but never a time. Repair old race records on load.
  // Older Chimes times may omit the entire introduction. Other results use the same save.
  const chimes = (name:string) => id==='firstday' && name==='chimes';
  const timed = (name:string) => id==='checkpoint' || chimes(name);
  const result = (name:string,value:number,display:string):Result =>
    chimes(name) ? {value,display,fromDeparture:true} : {value,display};
  if (stored && typeof stored==='object' && !Array.isArray(stored)) {
    const entries=Object.entries(stored);
    for (const [name,r] of entries) {
      if (chimes(name) && r?.fromDeparture!==true) continue;
      if (Number.isFinite(r?.value) && (!timed(name) || r.value>0) && typeof r.display==='string')
        results.set(name,result(name,r.value,r.display));
    }
    if (results.size!==entries.length) save(key,Object.fromEntries(results));
  }
  function show() {
    row.best.textContent = results.size ? 'Best · '+Array.from(results.values(),r=>r.display).join(' · ') : 'No result yet';
  }
  show();
  const best:Toolkit['best'] = (name,value,display,by='max') => {
    const old=results.get(name);
    if (!Number.isFinite(value) || (timed(name) && value<=0) || (old && (by==='min' ? old.value<=value : old.value>=value))) return false;
    results.set(name,result(name,value,display));
    save(key,Object.fromEntries(results));
    show();
    return true;
  };
  return best;
}

export const limits = { ms:0.5, calls:30, bytes:2_000_000 };
export function session(ctx:Ctx, entry:Entry, row:Row, parent:HTMLElement, best:Toolkit['best'], fail:(e:unknown)=>void) {
  const stats={ms:0,calls:0,bytes:0}, warned=new Set<string>();
  function check(key:keyof typeof limits) {
    if (stats[key]>limits[key] && !warned.has(key)) {
      warned.add(key);
      console.warn('[layers] '+entry.id+' exceeded '+limits[key]+' '+key, stats[key]);
    }
  }
  const controller=new AbortController(), cleanups=new Set<Stop>();
  const frames=new Set<Parameters<Toolkit['frame']>[0]>();
  const bumps=new Set<Action>();
  let active=true, time=0, removeCard:Stop|undefined;
  let trips=0;
  let lent=false;
  function own(f:Stop) {
    const release=()=>{
      if (!cleanups.delete(release)) return;
      const failed=(e:unknown)=>console.warn('[layers] '+entry.id+' cleanup failed',e);
      try { Promise.resolve(f()).catch(failed); } catch(e) { failed(e); }
    };
    cleanups.add(release);
    if (!active) release();
    return release;
  }
  const ui=notes(parent);
  const gfx=graphics(ctx,own,()=>{ stats.calls++; check('calls'); });
  function error(e:unknown) { if (active) fail(e); }
  function invoke(f:Action) {
    if (!active) return;
    try { const result=f(); if (result) Promise.resolve(result).catch(error); }
    catch (e) { error(e); }
  }

  const kit:Toolkit={
    travel:ctx.travel ? async (at,name,heading,wanted=()=>true)=>{
      if (!active || ctx.awaitingStart) return false;
      try { return await ctx.travel!(at.x,at.z,name,heading,()=>active && wanted()); }
      catch (e) { error(e); return false; }
    } : undefined,
    get ride() {
      const {pos,speed,heading}=ctx.player;
      return Object.freeze({x:pos.x,z:pos.z,speed,heading,time,trips});
    },
    world:(lon,lat)=>project(ctx.index,lon,lat),
    sky(to) {
      if (!active) return;
      ctx.emit('sky',to);
      if (!lent) { lent=true; own(()=>ctx.emit('sky',null)); }
    },
    marker:gfx.marker, ring:gfx.ring, route:gfx.route,
    card(...args) { removeCard?.(); return removeCard=own(ui.card(...args)); },
    prompt:ui.prompt,
    sound(which='bell', tower='altgeld') { if (active) ctx.emit(which,which==='bell' ? {speed:Math.abs(ctx.player.speed)} : {which:tower}); },
    frame(fn) { frames.add(fn); return own(()=>frames.delete(fn)); },
    bump(fn) { bumps.add(fn); return own(()=>bumps.delete(fn)); },
    near(p,r,enter,leave) {
      let inside=false;
      return kit.frame(()=>{
        const {x,z}=ctx.player.pos, now=(x-p.x)**2+(z-p.z)**2<=r*r;
        if (now===inside) return;
        inside=now;
        return now ? enter() : leave?.();
      });
    },
    timer(seconds,fn) {
      const end=time+seconds;
      const stop=kit.frame(()=>{ if(time+1e-9>=end) { stop(); return fn(); } });
      return stop;
    },
    choice(label,items,select) { if (active) row.choice(label,items,i=>invoke(()=>select(i))); },
    best:(...args)=>active && !ctx.awaitingStart && best(...args),
    async data<T>(name:string):Promise<T> {
      if (!/^[\w-]+\.json$/.test(name)) throw Error('Expected a city JSON filename');
      const url=new URL('data/'+name,document.baseURI);
      const r=await fetch(url.href,{signal:controller.signal});
      if (!r.ok) throw Error(name+' unavailable');
      const buf=await r.arrayBuffer();
      controller.signal.throwIfAborted();
      stats.bytes+=buf.byteLength;
      check('bytes');
      return JSON.parse(new TextDecoder().decode(buf));
    },
  };
  return {
    stats,
    async start() {
      try {
        const mod=await entry.load();
        if (!active) return;
        if (mod.url) {
          const script=performance.getEntriesByName(mod.url).at(-1) as PerformanceResourceTiming|undefined;
          stats.bytes+=script?.decodedBodySize || script?.encodedBodySize || 0;
          check('bytes');
        }
        const stop=await mod.default(kit);
        if (stop) own(stop);
      } catch (e) { error(e); }
    },
    bump() { for (const fn of [...bumps]) if (bumps.has(fn)) invoke(fn); },
    traveled() { trips++; },
    terrainChanged:gfx.changed,
    tick(dt:number) {
      stats.calls=0;
      const start=performance.now();
      try {
        gfx.align();
        if (!ctx.paused) {
          time+=dt;
          // Newly registered callbacks begin next frame, even for a zero-second timer.
          for (const fn of [...frames]) if (frames.has(fn)) invoke(()=>fn(dt));
        }
      } catch (e) { error(e); }
      stats.ms=performance.now()-start;
      check('ms');
    },
    stop() {
      active=false;
      controller.abort();
      for (const f of [...cleanups].reverse()) f();
      row.choices.replaceChildren();
      ui.dispose();
    },
  };
}
