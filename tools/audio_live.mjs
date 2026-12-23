// node tools/audio_live.mjs : title screen, click start, ride 8 s; is the sound engine running, and are there errors?
import { chromium } from 'playwright'; import { EXE, BASE } from './lib.mjs';
const b = await chromium.launch({ executablePath: EXE, args: ['--headless=new', '--use-angle=metal', '--enable-gpu'] }), p = await b.newPage(); const err = [];
p.on('pageerror', (e) => err.push(String(e).slice(0, 200))); p.on('console', (m) => { if (m.type() === 'error') err.push(m.text().slice(0, 200)); });
await p.addInitScript(() => { const A = window.AudioContext; window.__ac = []; window.AudioContext = class extends A { constructor(...a) { super(...a); window.__ac.push(this); } }; const N = window.AudioWorkletNode; window.__wn = 0; window.AudioWorkletNode = class extends N { constructor(...a) { super(...a); window.__wn++; const an = a[0].createAnalyser(); an.fftSize = 32768; this.connect(an); window.__an = an; } }; });
const peak = () => p.evaluate(() => { if (!window.__an) return null; const d = new Float32Array(window.__an.fftSize); window.__an.getFloatTimeDomainData(d); return Math.max(...d.map(Math.abs)); });
await p.goto(BASE + '?title=1&x=-300&z=-44&a=270&h=15'); const s = p.getByRole('button', { name: /start|ride/i }).first(); await s.waitFor(); await p.waitForFunction(() => [...document.querySelectorAll('button')].some((x) => /start|ride/i.test(x.textContent) && !x.disabled), null, { timeout: 40000 });
console.log('before click', await p.evaluate(() => window.__ac.map((a) => a.state)), await peak()); await s.click(); await p.keyboard.down('w'); await p.waitForTimeout(8000);
console.log('riding', await p.evaluate(() => [window.__ac.map((a) => a.state), window.__wn]), 'peak', await peak(), 'errors', err); await b.close();
