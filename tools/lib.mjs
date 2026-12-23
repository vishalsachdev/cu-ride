import { chromium } from 'playwright'; import { readdirSync, existsSync } from 'node:fs';
const R = process.env.HOME + '/Library/Caches/ms-playwright/', exe = process.env.CU_CHROME ?? (existsSync(R) ? readdirSync(R).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => +b.slice(9) - +a.slice(9)).map((d) => `${R}${d}/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`).find(existsSync) : undefined);
export const EXE = exe;
export const BASE = process.env.CU_URL ?? 'http://127.0.0.1:5199/';
import { mkdirSync as mk, rmSync, writeFileSync as wf, readFileSync as rf } from 'node:fs'; import { tmpdir } from 'node:os';
/** At most CU_SLOTS (3) test browsers at once on this machine, across all agents: one GPU, and frame times must mean something. */
const N = +(process.env.CU_SLOTS ?? 3), dir = (i) => `${tmpdir()}/cu-ride-slot-${i}`, held = new Set(); process.on('exit', () => held.forEach((d) => rmSync(d, { recursive: true, force: true }))); for (const s of ['SIGINT', 'SIGTERM', 'SIGALRM']) process.on(s, () => process.exit(1));
async function slot() { for (;;) { for (let i = 0; i < N; i++) { const d = dir(i); try { mk(d); wf(d + '/pid', '' + process.pid); held.add(d); return () => { held.delete(d); rmSync(d, { recursive: true, force: true }); }; } catch { try { process.kill(+rf(d + '/pid', 'utf8'), 0); } catch (e) { if (e.code === 'ESRCH') rmSync(d, { recursive: true, force: true }); } } } await new Promise((r) => setTimeout(r, 400)); } }
/** Headless Chromium. Use software rendering on Linux CI. Returns {browser,page,errors}. */
export async function open(params = '', { w = 1600, h = 900, timeout = 60000, /** runs in the page before any of its code */ init = null, initArg = undefined, /** (page) => Promise before the first request, e.g. page.route to try a changed source file */ before = null } = {}) {
  const free = await slot(); const browser = await chromium.launch({ executablePath: exe, args: process.platform === 'linux' && process.env.CI ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', ...(process.env.CU_VSYNC ? [] /* CU_VSYNC=1: 60 pictures a second as in a visitor's browser; free running fills the GPU queue and shows waits nobody would see */ : ['--disable-frame-rate-limit', '--disable-gpu-vsync'])] });
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: +(process.env.CU_DSF ?? 1) }), errors = []; browser.on('disconnected', free);
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text().slice(0, 600)); }); page.on('pageerror', (e) => errors.push('PAGE ' + e.message + '\n' + (e.stack ?? '').slice(0, 500)));
  if (before) await before(page);
  if (init) await page.addInitScript(init, initArg);
  await page.goto(BASE + '?' + params); const t = Date.now(); await page.waitForFunction(() => window.CU?.ready, null, { timeout, polling: 200 }).catch(() => errors.push('NOT READY after ' + timeout)); return { browser, page, errors, loadMs: Date.now() - t };
}
