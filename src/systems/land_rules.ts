import { workSites } from './land_map';

// Use the original site envelopes, including gaps in the fences and surviving walks.
// A margin keeps the whole object off the site even if its centre is just outside.
const bounds = workSites.map(ring => {
  const x = ring.map(p=>p[0]), z = ring.map(p=>p[1]);
  return {ring, west:Math.min(...x), east:Math.max(...x), north:Math.min(...z), south:Math.max(...z)};
});
export function workAt(x:number, z:number, margin=0) {
  for (const b of bounds) {
    if (x<b.west-margin || x>b.east+margin || z<b.north-margin || z>b.south+margin) continue;
    let inside=false;
    for (let i=0,j=b.ring.length-1; i<b.ring.length; j=i++) {
      const [a,c]=b.ring[i], [u,v]=b.ring[j], dx=u-a, dz=v-c;
      if ((c>z)!==(v>z) && x<a+(z-c)*dx/dz) inside=!inside;
      const f=Math.min(1,Math.max(0,((x-a)*dx+(z-c)*dz)/(dx*dx+dz*dz)));
      if ((x-a-f*dx)**2+(z-c-f*dz)**2<=margin*margin) return true;
    }
    if (inside) return true;
  }
  return false;
}

// OSM 1479479402/3. The tile bake flattened concrete/metal railings to generic fence.
export function greenUnderpassRail(x:number,z:number) {
  return Math.hypot(x+1197.74,z+33.08)<.05 || Math.hypot(x+1198.26,z+43.47)<.05;
}

// The deck of cycleway 867820183 and its railings span the lower creek bed.
// Do not place ground-based street lights on a bridge.
export function lampBlocked(x:number,z:number) {
  return workAt(x,z,.45) || (x>=-803 && x<=-757.5 && Math.abs(z+496.7+(x+802.63)*.006)<2.55);
}
