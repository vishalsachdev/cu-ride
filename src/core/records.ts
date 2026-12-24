import { slices } from './columns.ts';
/** The street graph and the far buildings are lists of small objects. As JSON text they are 9.4 and 2.5 MB to parse; tools/pack_bins.mjs writes them as whole numbers in columns
 *  (coordinates in centimetres or decimetres, each point as the step from the one before) and this file builds the same objects again, some milliseconds at a time.
 *  Layout: 'GRF1' or 'FAR1', u32 n, JSON header of n bytes (padded to 4), then i32 arrays with the lengths in header.n. */
const GRAPH = 0x31465247, FAR = 0x31524146;
export const isRecords = (buf: ArrayBuffer) => buf.byteLength > 8 && [GRAPH, FAR].includes(new Uint32Array(buf, 0, 1)[0]);
export async function readRecords(buf: ArrayBuffer): Promise<any> {
  const [magic, n] = new Uint32Array(buf, 0, 2), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))), columns: Record<string, Int32Array> = {}; let o = 8 + n;
  for (const [name, count] of head.n as [string, number][]) { columns[name] = new Int32Array(buf, o, count); o += count * 4; }
  return magic === GRAPH ? graph(head, columns) : far(head, columns);
}
async function graph(head: any, c: Record<string, Int32Array>) {
  const { x, z, kind, a, b, inner, dx, dz } = c, rest = slices(), nodes: number[][] = new Array(x.length), edges: any[] = new Array(kind.length);
  for (let i = 0; i < x.length; i++) { nodes[i] = [x[i] / 100, z[i] / 100]; if ((i & 4095) === 4095) await rest(); }
  const kinds = head.kinds as string[][], values = head.values as Record<string, any[]>, at: Record<string, number> = {}; for (const k in values) at[k] = 0;
  for (let i = 0, q = 0, next = 0; i < kind.length; i++) {
    const A = next - a[i]; if (A >= next) next = A + 1; const B = next - b[i]; if (B >= next) next = B + 1; // a new node has the next number
    const e: any = {}, m = inner[i];
    for (const k of kinds[kind[i]]) {
      if (k === 'a') e.a = A; else if (k === 'b') e.b = B;
      else if (k === 'p') {
        if (!m) e.p = [x[A] / 100, z[A] / 100, x[B] / 100, z[B] / 100];
        else { const p: number[] = new Array(m * 2 + 4); let X = x[A], Z = z[A], w = 2; p[0] = X / 100; p[1] = Z / 100; for (let j = 0; j < m; j++, q++) { p[w++] = (X += dx[q]) / 100; p[w++] = (Z += dz[q]) / 100; } p[w++] = x[B] / 100; p[w] = z[B] / 100; e.p = p; }
      } else e[k] = values[k][c['v_' + k][at[k]++]];
    }
    edges[i] = e; if ((i & 1023) === 1023) await rest();
  }
  const meta: any = {}; for (const k of head.keys) meta[k] = k === 'nodes' ? nodes : k === 'edges' ? edges : head.rest[k]; return meta;
}
async function far(head: any, c: Record<string, Int32Array>) {
  const { points, h, y, red, green, blue } = c, X = [c.x0, c.x1, c.x2, c.x3, c.x4], Z = [c.z0, c.z1, c.z2, c.z3, c.z4], at = [0, 0, 0, 0, 0], rest = slices(), meta: Record<string, number[][]> = {}; let i = 0, r = 0;
  for (const [key, rows] of head.blocks as [string, number][]) {
    const list: number[][] = new Array(rows);
    for (let k = 0; k < rows; k++, i++) {
      const n = points[i]; if (n < 0) { list[k] = []; continue; } // a building that is gone keeps its number
      const p: number[] = new Array(5 + 2 * n); p[0] = h[r] / 10; p[1] = y[r] / 10; p[2] = red[r]; p[3] = p[2] + green[r]; p[4] = p[3] + blue[r]; r++;
      for (let j = 0, w = 5; j < n; j++, w += 2) { // each corner is a step from the one before; the fourth corner of a box is known from the other three
        const s = j < 4 ? j : 4, q = at[s]++; p[w] = X[s][q] + (j === 3 ? p[w - 2] + p[w - 6] - p[w - 4] : j ? p[w - 2] : 0); p[w + 1] = Z[s][q] + (j === 3 ? p[w - 1] + p[w - 5] - p[w - 3] : j ? p[w - 1] : 0);
      }
      list[k] = p;
    }
    meta[key] = list; await rest();
  }
  return meta;
}
