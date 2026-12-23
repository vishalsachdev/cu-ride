import { announce } from './dom';
import { trapTab } from './panels';
/** Drives the static #boot screen from index.html: true progress, then the start buttons. */
export function createBoot(canStartText = 'Start riding') {
  const el = document.getElementById('boot')!, fill = document.getElementById('boot-fill')!, bar = el.querySelector('[role=progressbar]')!, status = document.getElementById('boot-status')!, go = document.getElementById('boot-go') as HTMLButtonElement, resume = document.getElementById('boot-resume') as HTMLButtonElement;
  let lastPercent = -1;
  let active = true, onGo: (resume: boolean) => void = () => {};
  go.addEventListener('click', () => { if (active) { onGo(false); } }); resume.addEventListener('click', () => { if (active) onGo(true); });
  go.textContent = canStartText;
  el.addEventListener('keydown', e => trapTab(el, e));
  const api = {
    get active() { return active; },
    progress(f: number, text: string) {
      const pct = Math.round(Math.max(0, Math.min(1, f)) * 100);
      if (pct !== lastPercent) {
        fill.style.width = pct + '%';
        bar.setAttribute('aria-valuenow', String(pct));
        lastPercent = pct;
      }
      if (status.textContent !== text) status.textContent = text;
    },
    /** The nearest streets are in. The rest of the city keeps loading behind the title. */
    ready(canResume: boolean) {
      if (!active || !go.disabled) return;
      go.disabled = false;
      resume.hidden = !canResume;
      api.progress(1, 'Ready. The rest of the city keeps loading while you ride.');
      go.focus();
      announce('Ready. ' + canStartText + ' is available.');
    },
    start(cb: (resume: boolean) => void) { onGo = cb; },
    hide() { if (!active) return; active = false; el.inert = true; el.classList.add('hidden'); },
    skip() { active = false; el.classList.add('hidden'); },
    bytes: () => ((window as any).__boot?.bytes?.() ?? 0) as number,
    markRunning() { (window as any).__boot && ((window as any).__boot.running = true); },
  };
  return api;
}
