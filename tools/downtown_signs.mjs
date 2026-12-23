// node tools/downtown_signs.mjs [maxHeight]   does every sign of public/data/fronts.json fit on the shared sign sheet? Prints the sheet size and the signs left out; exit code 1 when one is missing or the app warns.
// Control: "node tools/downtown_signs.mjs 768" (a sheet that is too low, no smaller letters allowed) must fail.
import { open } from './lib.mjs';
const o = await open('x=-1260&z=-690&a=0&h=14&q=low&hud=0&raw=1', { timeout: 120000 }), cap = +(process.argv[2] ?? 0);
const r = await o.page.evaluate(async (cap) => {
  const j = await (await fetch('/data/fronts.json')).json();
  const m = await import('/src/systems/buildings_ground.ts'), t = m.frontTexts(j), s = cap ? m.frontSigns(t, cap, .5) : m.frontSigns(t); return { texts: t.length, size: s.size, missing: t.filter((q) => !s.rect[q]) };
}, cap);
const warn = o.errors.filter((e) => /atlas is full/.test(e)); console.log(JSON.stringify(r), 'warnings', warn.length); await o.browser.close(); process.exitCode = r.missing.length || warn.length ? 1 : 0;
