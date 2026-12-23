import type { Toolkit, Point, Stop } from '../types';
import type { Landmark } from '../../ui/discover';
import { direction, onWright, path, starts } from '../wright';

export const url=import.meta.url;
// Standing starts, normal pedalling at 100%, 60%, 32%. Re-run tools/layers_check.mjs
// after changes to the bike, the course or the road surface. One frame = 1/60 s.
export const medalFrames=[[793,913,1096],[1701,1938,2331],[2642,2978,3594]];
const names=['John','Daniel','Chalmers'], medals=['Gold','Silver','Bronze'];
const radius=5;
const distance=(p:Point,q:Point)=>Math.hypot(p.x-q.x,p.z-q.z);

export default async function checkpoint(kit:Toolkit) {
  const places=await kit.data<Landmark[]>('discover.json');
  const stops=['Altgeld Hall','Alma Mater'].map(name=>({
    name, ...onWright(places.find(p=>p.name===name)!.z),
  }));
  let course=0, stage=-1, began=0, last=kit.ride, nextHint=0;
  let clearGate:Stop=()=>{}, clearRoute:Stop=()=>{}, clearCard:Stop=()=>{};
  function show(p:Point) {
    clearGate();
    const ring=kit.ring(p,radius), marker=kit.marker(p);
    clearGate=()=>{ ring(); marker(); };
  }
  function reset(i:number) {
    clearRoute();
    clearCard();
    course=i;
    stage=-1;
    nextHint=0;
    show(starts[i]);
    clearRoute=kit.route(path(starts[i].z,stops[1].z));
  }
  kit.choice('Start at Wright and…',names.map((s,i)=>s+' · '+Math.round((starts[i].z-stops[1].z)*3.28084/10)*10+' ft'),reset);
  reset(0);

  kit.frame(()=>{
    const rider=kit.ride, start=starts[course];
    const jumped=last.trips!==rider.trips || distance(last,rider)>5;
    last=rider;
    if (stage>=0 && jumped) {
      reset(course);
      clearCard=kit.card('Clock reset','Ride through the gates without jumping across town.');
    }
    if (stage<0) {
      const here=distance(start,rider)<=radius;
      if (!here || Math.cos(rider.heading)<.5) {
        if (rider.time>=nextHint) {
          kit.prompt(here ? 'Turn north to start the dash' : 'Dash · Wright & '+names[course]+' · '+direction(rider,start),nextHint===0 || here);
          nextHint=rider.time+.4;
        }
        return;
      }
      clearCard();
      began=rider.time;
      stage=0;
      kit.sound();
      show(stops[0]);
      nextHint=0;
    }

    const elapsed=rider.time-began;
    if (distance(stops[stage],rider)<=radius) {
      kit.sound();
      stage++;
      if (stage===stops.length) {
        const medal=medalFrames[course].findIndex(n=>elapsed<=n/60+1e-8);
        const text=(medals[medal] ?? 'Finished')+' · '+elapsed.toFixed(2)+' s';
        const record=kit.best(names[course],elapsed,names[course]+' '+text,'min');
        reset(course);
        clearCard=kit.card(text,(record?'Personal best. ':'')+'Return to '+names[course]+' and face north to try again.');
        kit.prompt('Dash complete · '+text,false);
        nextHint=rider.time+5;
        return;
      }
      show(stops[stage]);
      nextHint=0;
    }
    if (rider.time>=nextHint) {
      kit.prompt('Dash · '+elapsed.toFixed(1)+' s · '+stops[stage].name+' · '+direction(rider,stops[stage]),nextHint===0);
      nextHint=rider.time+.2;
    }
  });
}
