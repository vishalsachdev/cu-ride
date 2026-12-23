import { latest } from '../core/latest';
import { keyOwner } from '../core/input';
import * as THREE from 'three';
import type { Ctx } from '../core/types';
import { h, clamp, announce, fmtClock, rangeValue } from './dom';
import { settings, touch } from './store';
/** Photo mode: the world freezes, the camera flies free, and Save writes a JPEG with the map credit stamped in the corner. */
export function createPhoto(ctx: Ctx, canvas: HTMLCanvasElement, getBike: () => any, exit: () => void, apply: (k: any) => void) {
  const cam = ctx.camera, pos = new THREE.Vector3(), eul = new THREE.Euler(0, 0, 0, 'YXZ'), fwd = new THREE.Vector3(), rgt = new THREE.Vector3(), keys = new Set<string>();
  let active = false, fov = 60, baseFov = 60, hideBike = false, hold: string | null = null, shot = false, credit = true; const drag = new Map<number, [number, number]>();
  const status = h('span', { class: 'sub' });
  function result(text: string) { status.textContent = text; announce(text); }
  const fovIn = h('input', { type: 'range', id: 'ph-fov', min: 20, max: 100, step: 1, value: 60, oninput: () => { fov = +fovIn.value; rangeValue(fovIn, fovOut, fov + '°'); } }), fovOut = h('span', { class: 'val', text: '60\u00b0' });
  const hrIn = h('input', { type: 'range', id: 'ph-hr', min: 0, max: 24, step: 0.1, value: 16, oninput: () => { settings.hour = +hrIn.value % 24; rangeValue(hrIn, hrOut, fmtClock(settings.hour)); touch(); apply('hour'); } }), hrOut = h('span', { class: 'val', text: '' });
  const bikeBox = h('input', { type: 'checkbox', checked: true, onchange: () => { hideBike = !bikeBox.checked; getBike()?.rig && (getBike().rig.root.visible = !hideBike); } }) as HTMLInputElement;
  const credBox = h('input', { type: 'checkbox', checked: true, onchange: () => (credit = credBox.checked) }) as HTMLInputElement;
  const fly = (label: string, code: string) => h('button', { class: 'btn small', type: 'button', text: label, 'aria-label': 'Move ' + label.toLowerCase(),
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.code === 'Space') hold = code; },
    onkeyup: () => (hold = null), onblur: () => (hold = null), onpointerdown: () => (hold = code), onpointerup: () => (hold = null), onpointerleave: () => (hold = null), onpointercancel: () => (hold = null) });
  const saveBtn = h('button', { class: 'btn primary', type: 'button', onclick: save, text: 'Save image' });
  const closeBtn = h('button', { class: 'btn', type: 'button', onclick: exit, text: 'Close' });
  const toggle = h('button', { class: 'btn small', type: 'button', 'aria-controls': 'photo-options', onclick: () => collapse(!options.hidden) });
  const options = h('div', { id: 'photo-options' },
    h('div', { class: 'row' }, h('div', { class: 'field' }, h('label', { for: 'ph-fov', text: 'Lens' }), fovIn, fovOut), h('div', { class: 'field' }, h('label', { for: 'ph-hr', text: 'Time' }), hrIn, hrOut)),
    h('div', { class: 'row' }, h('label', { class: 'check' }, bikeBox, h('span', { text: 'Show bike' })), h('label', { class: 'check' }, credBox, h('span', { text: 'Stamp map credit on image' }))),
    h('div', { class: 'row' }, h('span', { class: 'sub', text: 'Move with W, A, S and D. Q lowers the camera. E raises it. Drag or use the arrow keys to look. Hold Shift to go faster.' }), h('span', { class: 'fly' }, fly('Forward', 'KeyW'), fly('Back', 'KeyS'), fly('Higher', 'KeyE'), fly('Lower', 'KeyQ'))));
  const bar = h('div', { class: 'photo chip', role: 'region', 'aria-label': 'Photo mode controls' },
    h('div', { class: 'row' }, saveBtn, closeBtn, toggle, status), options);
  function collapse(hidden: boolean) {
    options.hidden = saveBtn.hidden = closeBtn.hidden = status.hidden = hidden;
    toggle.textContent = hidden ? 'Show controls' : 'Hide controls';
    toggle.setAttribute('aria-expanded', String(!hidden));
    bar.scrollTop = 0;
    if (active) (hidden ? toggle : saveBtn).focus();
  }
  const root = h('div', { class: 'hud' }, bar);
  const shots=latest();
  const kd=(e:KeyboardEvent)=>{
    if (!active || keyOwner('photo',e)!=='photo') return;
    keys.add(e.code); if (e.code.startsWith('Arrow')) e.preventDefault();
  };
  const ku = (e: KeyboardEvent) => keys.delete(e.code); addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('blur', () => keys.clear());
  const look = (dx: number, dy: number) => { eul.y -= dx * 0.004; eul.x = clamp(eul.x - dy * 0.004, -1.5, 1.5); };
  canvas.addEventListener('pointerdown', (e) => { if (active) { drag.set(e.pointerId, [e.clientX, e.clientY]); canvas.setPointerCapture(e.pointerId); } });
  canvas.addEventListener('pointermove', (e) => { const d = drag.get(e.pointerId); if (!active || !d) return; look(e.clientX - d[0], e.clientY - d[1]); drag.set(e.pointerId, [e.clientX, e.clientY]); });
  const end = (e: PointerEvent) => drag.delete(e.pointerId); canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', (e) => { if (!active) return; fov = clamp(fov + Math.sign(e.deltaY) * 3, 20, 100); fovIn.value = String(fov); rangeValue(fovIn, fovOut, fov + '°'); }, { passive: true });

  function save() { shots.cancel(); shot = true; status.textContent = 'Saving\u2026'; }
  /** called right after the frame is drawn, while the canvas still holds it */
  function capture() {
    if (!shot) return; shot = false; const w = canvas.width, hh = canvas.height, c = document.createElement('canvas'); c.width = w; c.height = hh; const k = c.getContext('2d')!; k.drawImage(canvas, 0, 0);
    if (credit) { const fs = Math.max(11, Math.round(hh / 70)), txt = 'CU Ride \u00b7 Map data \u00a9 OpenStreetMap contributors \u00b7 unofficial'; k.font = `600 ${fs}px system-ui,sans-serif`; const tw = k.measureText(txt).width; k.fillStyle = 'rgba(12,16,21,.72)'; k.fillRect(0, hh - fs * 2, tw + fs * 1.6, fs * 2); k.fillStyle = '#f2efe8'; k.textBaseline = 'middle'; k.fillText(txt, fs * 0.8, hh - fs); }
    const current=shots.begin();
    c.toBlob((b) => { if (!current()) return; if (!b) { result('Could not save the image.'); return; } const d = new Date(), p = (n: number) => String(n).padStart(2, '0'), a = h('a', { href: URL.createObjectURL(b), download: `cu-ride-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.jpg` }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); result(`Saved ${(b.size / 1024).toFixed(0)} KB image to your downloads.`); }, 'image/jpeg', 0.93);
  }
  return {
    el: root, capture, get active() { return active; }, get wantsShot() { return shot; },
    enter() { active = true; pos.copy(cam.position); eul.setFromQuaternion(cam.quaternion, 'YXZ'); eul.z = 0; baseFov = cam.fov; fov = Math.round(baseFov); fovIn.value = String(fov); rangeValue(fovIn, fovOut, fov + '°'); hrIn.value = String(settings.hour); rangeValue(hrIn, hrOut, fmtClock(settings.hour)); status.textContent = ''; bikeBox.checked = true; hideBike = false; document.getElementById('ui')!.append(root); collapse(false); announce('Photo mode. Press Esc to close.'); },
    leave() { shots.cancel(); shot=false; active = false; keys.clear(); drag.clear(); hold = null; root.remove(); const b = getBike(); if (b?.rig) b.rig.root.visible = true; },
    /** runs after the bike system so our camera wins */
    update(dt: number) {
      if (!active) return; const fast = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 4 : 1, sp = 7 * fast * dt, k = (c: string) => keys.has(c) || hold === c;
      if (keys.has('ArrowLeft')) look(-420 * dt, 0); if (keys.has('ArrowRight')) look(420 * dt, 0); if (keys.has('ArrowUp')) look(0, -300 * dt); if (keys.has('ArrowDown')) look(0, 300 * dt);
      cam.quaternion.setFromEuler(eul); cam.getWorldDirection(fwd); rgt.crossVectors(fwd, cam.up).normalize();
      pos.addScaledVector(fwd, ((+k('KeyW')) - (+k('KeyS'))) * sp).addScaledVector(rgt, ((+k('KeyD')) - (+k('KeyA'))) * sp); pos.y += ((+k('KeyE')) - (+k('KeyQ'))) * sp;
      pos.y = Math.max(pos.y, ctx.groundAt(pos.x, pos.z) + 0.3); cam.position.copy(pos);
      if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    },
    restoreFov() { cam.updateProjectionMatrix();  },
  };
}
