// Reads shots/robot.json after a robot ride and fails when the page broke, the robot hardly moved or it found a serious fault.
import { readFileSync } from 'node:fs';
const r = JSON.parse(readFileSync('shots/robot.json', 'utf8')).riders[0], bad = [];
if (r.status !== 'done') bad.push(`the ride ended as "${r.status}"`);
if (!(r.km > 0.2)) bad.push(`the robot rode only ${Math.round((r.km ?? 0) * 1000)} m`);
for (const e of r.errors) if (/^(PAGE|NOT READY|ROBOT|FATAL)|poll timeout|Shader Error/.test(e)) bad.push(e.split('\n')[0]);
for (const f of r.findings ?? []) if (f.sev >= 3) bad.push(`${f.type} at ?x=${f.x}&z=${f.z}: ${f.detail}`);
if (bad.length) { console.error('The ride failed:\n- ' + bad.join('\n- ')); process.exit(1); }
console.log(`The robot rode ${Math.round(r.km * 1000)} m without a serious fault.`);
