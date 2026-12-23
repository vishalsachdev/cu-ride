// node tools/cars_bake.mjs  (vite on PORT, default 5199) -> public/models/cars/bus.bin : the procedural bus baked to a binary
import { chromium } from 'playwright'; import { readdirSync, writeFileSync } from 'node:fs';
const R = process.env.HOME + '/Library/Caches/ms-playwright/', d = readdirSync(R).filter((x) => /^chromium-\d+$/.test(x)).sort((a, b) => +b.slice(9) - +a.slice(9))[0];
const b = await chromium.launch({ executablePath: `${R}${d}/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`, args: ['--headless=new', '--use-angle=metal'] }); const p = await b.newPage();
await p.goto(`http://127.0.0.1:${process.env.PORT ?? 5199}/tools/cars_bake.html`); await p.waitForFunction(() => window.DONE, null, { timeout: 60000 }); const s = await p.evaluate(() => window.BAKED);
writeFileSync('public/models/cars/bus.bin', Buffer.from(s, 'base64')); await b.close(); console.log('bus.bin', Buffer.from(s, 'base64').length);
