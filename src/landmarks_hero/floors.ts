/**
 * Floors of landmarks that stand above the terrain: plazas, terraces, stairs (public/landmarks/hero/floors.dat, made by tools/hero/floors.py).
 * landmarkFloor(x, z) = height of the floor there, or -Infinity where the terrain is the ground. Cost: one map lookup and, inside a landmark, one byte.
 * Use: Math.max(ctx.groundAt(x, z), landmarkFloor(x, z)). Before the file has arrived the answer is -Infinity.
 */
interface FloorMap { closed?: Uint8Array; segments?: number[]; slug: string; x: number; z: number; w: number; h: number; y0: number; at: number }
const maps = new Map<string, FloorMap>();
const T = 64, tiles = new Map<number, FloorMap[]>(); let body: Uint8Array | null = null, cell = .5, step = .04, on: (slug: string) => boolean = () => true;
const key = (a: number, b: number) => (a + 4096) * 8192 + b + 4096;
/** shown: false while the ordinary building still stands there */
export async function loadFloors(url: string, shown: (slug: string) => boolean) {
  on = shown; if (body) return;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(12000) }); if (!r.ok) return;
    const b = await new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), n = new DataView(b).getUint32(0, true), j = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n)));
    cell = j.cell; step = j.step; body = new Uint8Array(b, 4 + n);
    for (const m of j.maps as FloorMap[]) maps.set(m.slug,m);
    for (const m of j.maps as FloorMap[]) for (let a = Math.floor(m.x / T); a <= Math.floor((m.x + m.w * cell) / T); a++) for (let c = Math.floor(m.z / T); c <= Math.floor((m.z + m.h * cell) / T); c++) { const k = key(a, c); (tiles.get(k) ?? tiles.set(k, []).get(k)!).push(m); }
  } catch { /* people then stand on the terrain, as before */ }
}
export function landmarkFloor(x: number, z: number): number {
  const l = tiles.get(key(Math.floor(x / T), Math.floor(z / T))); if (!l || !body) return -Infinity; let y = -Infinity;
  for (const m of l) { const i = Math.floor((x - m.x) / cell), k = Math.floor((z - m.z) / cell); if (i < 0 || k < 0 || i >= m.w || k >= m.h) continue; const v = body[m.at + k * m.w + i]; if (v && on(m.slug)) y = Math.max(y, m.y0 + (v - 1) * step); }
  return y;
}


/** A riser is at least three height increments across a half-metre cell.
 * Close both sides of each riser, including the first tread. The graph
 * sometimes runs across the edge of a flight. Leave the full bicycle
 * clear on mapped ways (other than actual steps), riding the visible floor.
 * The walking map itself is never modified. */
export function stairSegments(slug: string, ways: {h:string; p:number[]}[]) {
  const m = maps.get(slug);
  if (!m || !body) return [];
  if (m.segments) return m.segments;
  const {x,z,w,h,at} = m, heights = body.subarray(at,at+w*h);
  const closed = new Uint8Array(w*h), segments:number[] = [];
  const rise = (a:number,b:number) => {
    if (heights[a] && heights[b] && Math.abs(heights[a]-heights[b])*step >= .12)
      closed[a] = closed[b] = 1;
  };
  for (let i=0;i<heights.length;i++) if (heights[i]) {
    if (i%w) rise(i,i-1);
    if (i>=w) rise(i,i-w);
  }
  // Rasterize only the narrow strip near each way, including the ends.
  for (const {p,h:kind} of ways) if (kind!=='steps') for (let k=2;k<p.length;k+=2) {
    const a=p[k-2], b=p[k-1], dx=p[k]-a, dz=p[k+1]-b;
    const n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/cell));
    for (let j=0;j<=n;j++) {
      const u=Math.floor((a+dx*j/n-x)/cell), v=Math.floor((b+dz*j/n-z)/cell);
      if (u < -2 || u >= w+2) continue;
      for (let r=Math.max(0,v-2);r<=Math.min(h-1,v+2);r++)
        closed.fill(0,r*w+Math.max(0,u-2),r*w+Math.min(w,u+3));
    }
  }
  for (let i=0;i<closed.length;i++) if (closed[i]) {
    const a=x+i%w*cell, b=z+Math.floor(i/w)*cell;
    if (!closed[i-w]) segments.push(a,b,a+cell,b);
    if (!closed[i+w]) segments.push(a,b+cell,a+cell,b+cell);
    if (! (i%w) || !closed[i-1]) segments.push(a,b,a,b+cell);
    if (i%w===w-1 || !closed[i+1]) segments.push(a+cell,b,a+cell,b+cell);
  }
  m.closed=closed;
  return m.segments=segments;
}

/** A closed flight has an interior too. Never reset inside its perimeter. */
export function onStairs(x:number,z:number,slug?:string) {
  const list=tiles.get(key(Math.floor(x/T),Math.floor(z/T)));
  if (list) for (const m of list) {
    if (!m.closed || (slug && slug!==m.slug)) continue;
    const i=Math.floor((x-m.x)/cell), j=Math.floor((z-m.z)/cell);
    if (i>=0 && i<m.w && j>=0 && j<m.h && m.closed[j*m.w+i]) return true;
  }
  return false;
}
