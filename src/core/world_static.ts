import type { BufferAttribute, BufferGeometry, DataArrayTexture, DataTexture } from 'three';
import { phone } from './device';

// Only for immutable geometry owned until disposal. Bounds and CPU collision
// data must already exist. Context loss reloads the city from source (main.ts).
function uploaded(this: BufferAttribute) {
  (this as { array: unknown }).array = null;
}
export function staticGeometry(g: BufferGeometry) {
  if (!phone) return;
  if (!g.boundingSphere) g.computeBoundingSphere();
  for (const a of Object.values(g.attributes)) {
    if ('isBufferAttribute' in a && !('isInstancedBufferAttribute' in a)) a.onUpload(uploaded);
  }
  g.index?.onUpload(uploaded);
}

// Never use on canvases, live signals, or textures that will be updated again.
export function staticTexture(t: DataArrayTexture | DataTexture) {
  if (phone) t.onUpdate = texture => { (texture.image as { data: unknown }).data = null; };
}
