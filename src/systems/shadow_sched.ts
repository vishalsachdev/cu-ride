import * as THREE from 'three';

/**
 * Cascade schedule for three's SunLight shadow. SunLightShadow draws both cascades into one atlas in one call (clear, near, far).
 * The far cascade (about 70 to 270 m) changes slowly on screen, so it is redrawn every `every`th shadow pass, or earlier when the rider
 * has turned or moved far enough that its frozen frame would no longer cover the view, or when the sun has moved. The near cascade is drawn every pass.
 * Between far redraws the far cascade keeps its OWN frozen matrix (lookups stay consistent with the stored depth: no swimming), the clear
 * is limited to the near half of the atlas, and the far casters are not drawn. Moving casters in the far band lag by at most `every - 1` frames.
 */
export interface CascadeSchedule { readonly far: boolean; enabled: boolean; every: number }
export function scheduleCascades(renderer: THREE.WebGLRenderer, sun: THREE.Light & { shadow: any }, every = 3, drift = 2.5): CascadeSchedule {
  const sh = sun.shadow as any, map = renderer.shadowMap as any;
  const m = new THREE.Matrix4(), f = new THREE.Frustum(), pos = new THREE.Vector3(), dir = new THREE.Vector3(), t = new THREE.Vector3(), q = new THREE.Quaternion();
  const st = { enabled: true, far: true, have: false, age: 0, pending: false, every };
  const update = sh.updateMatrices.bind(sh);
  sh.updateMatrices = (light: THREE.Light, cam: THREE.Camera) => {
    update(light, cam);
    const c = sh._cameras[1] as THREE.OrthographicCamera;
    if (!st.pending) {
      st.pending = true;
      let far = !st.enabled || !st.have || ++st.age >= st.every;
      if (!far) {
        t.copy(c.position).sub(pos).applyQuaternion(q.copy(c.quaternion).invert()); // shift of the far cascade centre across the light plane
        far = Math.hypot(t.x, t.y) > drift || t.setFromMatrixPosition(light.matrixWorld).normalize().dot(dir) < 0.999995; // 0.1 degree of sun movement
      }
      st.far = far;
      if (far) { st.age = 0; }
    }
    if (st.far) { m.copy(sh._matrices[1]); f.copy(sh._frustums[1]); pos.copy(c.position); dir.setFromMatrixPosition(light.matrixWorld).normalize(); st.have = true; }
    else { sh._matrices[1].copy(m); sh._frustums[1].copy(f); }
  };
  const count = sh.getViewportCount.bind(sh), render = map.render.bind(map);
  let inside = false; sh.getViewportCount = () => (inside && !st.far ? 1 : count());
  map.render = (...a: unknown[]) => {
    if (!(a[0] as unknown[]).includes(sun)) return render(...a); // the composer's full-screen passes also come through here, with no lights
    const tgt = sh.map as THREE.WebGLRenderTarget | null;
    if (map.enabled && (map.autoUpdate || map.needsUpdate) && (sh.autoUpdate || sh.needsUpdate) && !st.pending) sh.updateMatrices(sun, a[2]); // decide before the clear, if the scene hook did not
    const part = !st.far && tgt && st.pending;
    inside = true;
    if (part) { tgt.scissor.set(0, 0, tgt.width / 2, tgt.height); tgt.scissorTest = true; } // clear and draw the near half only
    try { render(...a); } finally { inside = false; st.pending = false; if (tgt) tgt.scissorTest = false; }
  };
  return st as CascadeSchedule;
}
