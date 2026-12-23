import type { Toolkit, Stop } from '../types';
import type { Landmark } from '../../ui/discover';
import { onWright, direction, path } from '../wright';

export const url=import.meta.url;
export default async function delivery(kit:Toolkit) {
  const places=await kit.data<Landmark[]>('discover.json');
  const [pickup,drop]=['Lincoln Hall','Alma Mater'].map(name=>({
    name, ...onWright(places.find(p=>p.name===name)!.z),
  }));
  const mint=0x8fe0ac, radius=6, limit=90;
  let carrying=false, penalty=0, deadline=0, nextHint=0, last=kit.ride;
  let remove:Stop=()=>{}, dismiss:Stop=()=>{};
  function target() {
    remove();
    const p=carrying ? drop : pickup;
    const pin=kit.marker(p,mint), ring=kit.ring(p,radius,mint);
    const line=carrying ? kit.route(path(pickup.z,drop.z),mint) : undefined;
    remove=()=>{ pin(); ring(); line?.(); };
    nextHint=0;
  }
  function finish(message:string) {
    carrying=false;
    target();
    dismiss=kit.card(message,'Return to Wright by '+pickup.name+' for another parcel.');
    kit.prompt(message,false);
    nextHint=kit.ride.time+5;
  }
  target();
  kit.frame(()=>{
    const p=kit.ride;
    const jumped=last.trips!==p.trips || Math.hypot(p.x-last.x,p.z-last.z)>5;
    last=p;
    if (carrying && jumped) return finish('Parcel returned after map travel');
    if (carrying && p.time>=deadline) return finish('Time ran out');
    if (p.time<nextHint) return;
    const hint=carrying
      ? 'Parcel · '+Math.ceil(deadline-p.time)+' s · '+(100-penalty)+' pts · '+drop.name
      : 'Pick up on Wright by '+pickup.name;
    kit.prompt(hint+' · '+direction(p,carrying ? drop : pickup),nextHint===0);
    nextHint=p.time+.4;
  });
  kit.near(pickup,radius,()=>{
    if (carrying) return;
    dismiss();
    carrying=true;
    penalty=0;
    deadline=kit.ride.time+limit;
    kit.sound();
    target();
  });
  kit.bump(()=>{
    if (carrying) {
      penalty=Math.min(100,penalty+10);
      nextHint=0;
    }
  });
  kit.near(drop,radius,()=>{
    if (!carrying) return;
    const points=100-penalty;
    const record=kit.best('parcel',points,points+' points');
    kit.sound();
    finish('Delivered · '+points+' points'+(record?' · Personal best':''));
  });
}
