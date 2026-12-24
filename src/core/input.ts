export interface Controls { stopOnly?: boolean; throttle: number; brake: number; steer: number; sprint: boolean; lookX: number; lookY: number; zoom: number }

/** Feel constants for the input layer. */
export const INPUT = {
  steerRise: 3.6, // keyboard steer ramps up at this rate per second, so a tap is a small correction and a hold is a full turn
  steerFall: 8, // and returns to centre this fast
  stickCurve: 1.5, // gamepad stick response exponent (above 1 = finer control near the centre)
  deadzone: 0.12,
  touchSteerPx: 80, // finger drag that gives full steering lock
};

/**
 * Keyboard, mouse-drag look, gamepad and touch merged to one state.
 * Keys: W/Up pedal, S/Down/Space brake, A/D/Left/Right steer, Shift sprint. Other keys go out through `press` (B bell, R reset, Q/E shift, X hop, C view).
 * Gamepad: left stick steer, RT pedal, LT brake, A sprint, X bell, Y view, B hop, bumpers shift, Start pause, right stick look.
 * Touch: drag on the left half steers, hold on the right half pedals, buttons for brake, bell and view.
 */
type Screen = 'ride' | 'title' | 'panel' | 'photo' | 'travel' | 'map' | 'search';
export function keyOwner(screen: Screen, e: KeyboardEvent) {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || screen === 'title') return 'native';
  if (screen === 'search') return /^(ArrowUp|ArrowDown|Enter|Escape)$/.test(e.key) ? 'search' : 'native';
  if (e.code === 'Escape') return 'global';
  const target = e.target as HTMLElement;
  if (target?.matches?.('input,select,textarea,[contenteditable]') ||
      (e.code === 'Space' && target?.matches?.('button,a[href]'))) return 'native';
  if (screen === 'map' && /^(Arrow(Left|Right|Up|Down)|[+=-])$/.test(e.key)) return 'map';
  if (screen === 'photo' && /^(Key[WASDQE]|Arrow|Shift)/.test(e.code)) return 'photo';
  if (screen === 'panel' || screen === 'map') return /^Key[FLNOH]$/.test(e.code) ? 'global' : 'native';
  return screen === 'ride' && /^(Key[WASDQEBXRGCMTFLNOHP]|Arrow(Up|Down|Right|Left)|Shift(Left|Right)|Space|Minus|Equal|Numpad(Add|Subtract))$/.test(e.code) ? 'global' : 'native';
}
export function createInput(el: HTMLElement, press: (code: string) => void, screen: () => Screen = () => 'ride') {
  const k = new Set<string>(), c: Controls = { throttle: 0, brake: 0, steer: 0, sprint: false, lookX: 0, lookY: 0, zoom: 0 };
  let auto: Partial<Controls> | null = null, was: boolean[] = [], steerKb = 0, last = performance.now(), thr = 0;
  let stopOnly=false, followUp=false, pointerUpAt=-Infinity;
  const brakes=new Set<number|string>();
  const touch = { steer: 0, throttle: 0, brake: 0, ids: new Map<number, { kind: 'steer' | 'go'; x0: number }>() };

  window.addEventListener('keydown', (e) => {
    if (keyOwner(screen(),e)!=='global') return;
    if (!e.repeat) press(e.code);
    k.add(e.code);
    if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => k.delete(e.code));
  const release = () => { c.lookX=c.lookY=c.zoom=0; stopOnly=followUp=false; pointerUpAt=-Infinity; k.clear(); brakes.clear(); touch.ids.clear(); touch.steer = touch.throttle = touch.brake = 0; steerKb = thr = 0; }; // a key released while the window had no focus would otherwise stay down for ever
  window.addEventListener('blur', release); document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });

  // mouse drag looks around; touch pointers are handled separately below
  el.addEventListener('pointermove', (e) => { if (screen()==='ride' && e.pointerType !== 'touch' && e.buttons) { c.lookX += e.movementX * 0.005; c.lookY += e.movementY * 0.004; } });
  el.addEventListener('wheel', (e) => { if(screen()==='ride') c.zoom += Math.sign(e.deltaY); }, { passive: true });

  // touch: only builds its overlay on coarse-pointer devices
  const coarse = matchMedia?.('(pointer: coarse)').matches;
  let bar: HTMLDivElement | undefined;
  if (coarse) {
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'touch') return; touch.ids.set(e.pointerId, { kind: e.clientX < innerWidth * 0.45 ? 'steer' : 'go', x0: e.clientX }); el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', (e) => { const t = touch.ids.get(e.pointerId); if (t?.kind === 'steer') touch.steer = Math.max(-1, Math.min(1, (e.clientX - t.x0) / INPUT.touchSteerPx)); });
    const up = (e: PointerEvent) => { const t = touch.ids.get(e.pointerId); if (t?.kind === 'steer') touch.steer = 0; touch.ids.delete(e.pointerId); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    bar = document.createElement('div');
    bar.className = 'touch-controls';
    bar.hidden = bar.inert = true; // Input is built before the title and HUD have initialized.
    for (const [label, code] of [['Brake', 'Space'], ['Bell', 'KeyB'], ['Camera', 'KeyC']]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      if (code === 'Space') {
        // A normal activation sends a click as well as down/up. Consume
        // only that press's click, never the next independent activation.
        const down = (id:number|string) => {
          if (screen() !== 'ride') return;
          brakes.add(id);stopOnly=false; touch.brake=1; followUp=true;
        };
        const up = (id:number|string) => {
          if (!brakes.delete(id) || brakes.size) return;
          touch.brake=0;
          setTimeout(()=>{if (!brakes.size) followUp=false;},0);
        };
        b.addEventListener('pointerdown', e=>down(e.pointerId));
        b.addEventListener('pointerup', e=>{pointerUpAt=performance.now();up(e.pointerId)});
        b.addEventListener('pointerleave', e=>up(e.pointerId));
        b.addEventListener('pointercancel', e=>{up(e.pointerId);if(!brakes.size)followUp=false});
        // Moving keyboard focus must not release a finger still on the brake.
        b.addEventListener('blur',()=>{up('Enter');up('Space');if(!brakes.size)followUp=false});
        const activation=(e:KeyboardEvent)=>e.key==='Enter'?'Enter':e.code==='Space'||e.key===' '?'Space':null;
        b.addEventListener('keydown', e=>{const id=activation(e);if(id){e.preventDefault();down(id)}});
        b.addEventListener('keyup', e=>{const id=activation(e);if(id)up(id)});
        b.addEventListener('click', e => {
          // Touch browsers can delay the compatibility click past pointerleave.
          if (touch.brake) return;
          if (followUp || (e.detail>0 && performance.now()-pointerUpAt<500)) {
            followUp=false; pointerUpAt=-Infinity; return;
          }
          if (screen()==='ride') stopOnly=true;
        });
      } else b.addEventListener('click', () => { if (screen() === 'ride') press(code); });
      bar.append(b);
    }
    document.body.append(bar);
  }

  const h = (...a: string[]) => +a.some((x) => k.has(x));
  const stick = (v: number) => { const a = Math.abs(v); if (a < INPUT.deadzone) return 0; return Math.sign(v) * Math.pow((a - INPUT.deadzone) / (1 - INPUT.deadzone), INPUT.stickCurve); };
  return {
    state: c,
    /** robot cyclist and demos drive through this */ drive(a: Partial<Controls> | null) { auto = a; },
    poll(speed?:number) {
      const riding = screen() === 'ride';
      if (bar && bar.hidden === riding) bar.hidden = bar.inert = !riding;
      if (!riding) release();
      const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
      // keyboard steer is analog: ramp toward the key, faster back to centre
      const want = h('KeyD', 'ArrowRight') - h('KeyA', 'ArrowLeft');
      const rate = want === 0 || Math.sign(want) !== Math.sign(steerKb) ? INPUT.steerFall : INPUT.steerRise;
      steerKb += Math.max(-rate * dt, Math.min(rate * dt, want - steerKb));
      let go = 0; for (const t of touch.ids.values()) if (t.kind === 'go') go = 1;
      thr += Math.max(-8 * dt, Math.min(6 * dt, Math.max(h('KeyW', 'ArrowUp'), go) - thr)); // soft pedal start
      c.throttle = thr; c.brake = Math.max(h('KeyS', 'ArrowDown', 'Space'), touch.brake); c.steer = steerKb || touch.steer; c.sprint = !!h('ShiftLeft', 'ShiftRight');
      const g = navigator.getGamepads?.()[0];
      if (g) {
        const s = stick(g.axes[0]); if (s) c.steer = s;
        c.throttle = Math.max(c.throttle, g.buttons[7]?.value ?? 0); c.brake = Math.max(c.brake, g.buttons[6]?.value ?? 0); c.sprint ||= !!g.buttons[0]?.pressed;
        if (riding) { c.lookX += stick(g.axes[2] ?? 0) * 0.04; c.lookY += stick(g.axes[3] ?? 0) * 0.03; }
        const nw = g.buttons.map((b) => b.pressed), edge = (i: number, code: string) => { if (nw[i] && !was[i]) press(code); };
        edge(3, 'KeyC'); edge(9, 'Escape'); edge(2, 'KeyB'); edge(1, 'KeyX'); edge(4, 'KeyQ'); edge(5, 'KeyE'); was = nw;
      }
      if (speed===0) stopOnly=false;
      c.stopOnly=stopOnly;
      if (stopOnly) { c.brake=1; c.throttle=0; }
      if (auto) Object.assign(c, auto);
      return c;
    },
  };
}
