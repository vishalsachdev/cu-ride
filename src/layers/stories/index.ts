import type { Stop, Toolkit } from '../types';
import type { Landmark } from '../../ui/discover';

export const url=import.meta.url;
export default async function stories(kit:Toolkit) {
  const places=await kit.data<Landmark[]>('discover.json');
  const visited=new Set<string>();
  let cancel:Stop=()=>{};
  for (const place of places) {
    kit.near(place,place.r,()=>{
      visited.add(place.id);
      kit.best('places',visited.size,visited.size+' of '+places.length+' in one ride');
      cancel();
      const close=kit.card(place.name,place.fact,place.src);
      cancel=kit.timer(18,close);
    });
  }
}
