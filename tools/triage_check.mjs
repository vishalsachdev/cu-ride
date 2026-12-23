// node tools/triage_check.mjs   Tests the rules for reports. Offline.
import assert from 'node:assert/strict';
import { judge, fields, linked, place, lonlat, osmAt, RULES } from './triage.mjs';
const link = (x, z) => `https://cu-ride.illinihunt.org/?x=${x}&z=${z}&a=180&h=13`, osm = 'https://www.openstreetmap.org/way/900185291';
const body = ({ at = link(-347, 790), should = 'A bakery named Example stands here', know = osm, more = '' } = {}) => `### Ride link\r\n\r\n${at}\r\n\r\n### What is wrong?\n\nThe name is old\n\n### What should be there?\n\n${should}\n\n### How do you know?\n\n${know}\n\n${more}`;
const issue = (o = {}) => ({ kind: 'shop', title: 'Wrong name', author: 'ann', body: body(o), ...o.i }), label = (o, others, people) => judge(issue(o), others, people).label;
const other = (o = {}) => ({ number: 7, kind: 'shop', author: 'bob', body: body(o), ...o.i });
const map = (know, people = 0, kind = 'On the map: missing') => judge({ kind: 'place', title: 'Bench', author: 'ann', body: '### What kind of mistake is it?\n\n' + kind + '\n\n' + body({ know }) }, [], people).label;
const cases = {
  'complete with a map source': [label(), 'approved'],
  'public office as source': [label({ know: 'https://champaignil.gov/projects' }), 'approved'],
  'own photo uploaded': [label({ know: 'I took this photo https://github.com/user-attachments/assets/ab12' }), 'approved'],
  'says photo, has none': [label({ know: 'my photo' }), 'needs witness'],
  'no source': [label({ know: 'I live here' }), 'needs witness'],
  'no source, two witnesses': [label({ know: 'I live here' }, [], 2), 'needs witness'],
  'no source, three witnesses': [label({ know: 'I live here' }, [], 3), 'approved'],
  'no link': [label({ at: 'near the Union' }), 'needs detail'],
  'outside the map': [label({ at: link(9000, 0) }), 'needs detail'],
  'nothing said': [label({ should: '_No response_' }), 'needs detail'],
  'commercial street pictures': [label({ know: osm + ' and Google Street View' }), 'needs decision'],
  'commercial map link': [label({ know: 'https://www.google.com/maps/@40.1,-88.2' }), 'needs decision'],
  'look-alike address': [label({ know: 'https://openstreetmap.org.evil.example/way/12' }), 'needs witness'],
  'look-alike office': [label({ know: 'https://champaignil.gov.evil.example/x' }), 'needs witness'],
  'email address': [label({ more: 'write to ' + ['a.person', 'example.org'].join('@') /* the export check allows no address, not even an invented one */ }), 'needs decision'],
  'phone number': [label({ more: 'call 217-555-0100' }), 'needs decision'],
  'sculpture': [label({ should: 'The statue looks to the south' }), 'needs decision'],
  'same place already open': [label({}, [other({ at: link(-350, 800) })]), 'needs decision'],
  'same kind, other street': [label({}, [other({ at: link(-350, 900) })]), 'approved'],
  'other kind, same place': [label({}, [other({ i: { kind: 'place' } })]), 'approved'],
  'three open reports already': [label({}, [1, 2, 3].map((k) => other({ at: link(k * 300, 0), i: { author: 'ann' } }))), 'needs decision'],
  'the owner of the shop': [label({ know: 'I own this shop' }), 'needs decision'],
  'map fact with a map link': [map(osm), 'approved'],
  'map fact with a photo only': [map('my own photo https://github.com/user-attachments/assets/ab12'), 'needs mapping'],
  'map fact, three witnesses, no map link': [map('I live here', 3), 'needs mapping'],
  'map note is not yet a change': [map('https://www.openstreetmap.org/note/12'), 'needs mapping'],
  'looks wrong, own photo': [map('my own photo https://github.com/user-attachments/assets/ab12', 0, 'How it looks: color'), 'approved'],
  'an idea with votes': [label({ i: { kind: 'idea' } }, [], 99), null],
  'an app problem': [label({ i: { kind: 'ride' } }, [], 99), 'needs decision'],
  'a heading inside an answer cannot replace a field': [fields('### How do you know?\n\nI live here\n\n#### How do you know?\n\nx')['how do you know?'].startsWith('I live here'), true],
};
let bad = 0; for (const [name, [got, want]] of Object.entries(cases)) if (got !== want) { bad++; console.error('FAIL', name, '->', got, 'expected', want); }
assert.deepEqual(linked('Fixes #12, closes #12\n<!-- fixes #99 -->\nresolves #3'), [12, 3]); assert.deepEqual(linked('see #4'), []);
assert.deepEqual(place('https://x/?a=1&x=-12.5&z=30'), { x: -12.5, z: 30 }); assert.equal(RULES.witnesses, 3);
const alma = lonlat({ x: 0, z: 0 }), far = lonlat({ x: 3000, z: 4000 }); assert(Math.abs(alma.lat - 40.10985) < 1e-9 && Math.abs(alma.lon + 88.2284) < 1e-9);
{ const rad = Math.PI / 180, e2 = 0.00669437999014, a = 6378137, phi = far.lat * rad, m = a * (1 - e2) / (1 - e2 * Math.sin((far.lat + 40.10985) * rad / 2) ** 2) ** 1.5, n = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2), x = (far.lon + 88.2284) * rad * n * Math.cos(phi), z = -((far.lat - 40.10985) * rad * m + x * x * Math.tan(phi) / (2 * n)); assert(Math.hypot(x - 3000, z - 4000) < .01, 'map position'); }
assert.equal(osmAt({ x: 0, z: 0 }, 'edit'), 'https://www.openstreetmap.org/edit#map=19/40.10985/-88.22840');
console.log(Object.keys(cases).length - bad, 'of', Object.keys(cases).length, 'cases right'); process.exit(bad ? 1 : 0);
