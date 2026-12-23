// node tools/triage_github_check.mjs   Runs the three jobs of triage.mjs against a pretend GitHub. Offline.
import { spawnSync } from 'node:child_process'; import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import assert from 'node:assert/strict'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { LABELS } from './triage.mjs';
const dir = mkdtempSync(join(tmpdir(), 'triage-')), tool = fileURLToPath(new URL('triage.mjs', import.meta.url));
writeFileSync(join(dir, 'fake.mjs'), `
import { readFileSync, writeFileSync } from 'node:fs';
const W = JSON.parse(readFileSync(process.env.WORLD)), sent = [];
globalThis.fetch = async (url, { method, body }) => {
  const u = new URL(url), p = u.pathname.replace('/repos/o/r', ''), data = body && JSON.parse(body), ok = (v) => ({ ok: true, status: 200, json: async () => v });
  if (method !== 'GET') { sent.push([method, decodeURIComponent(p), data]); writeFileSync(process.env.SENT, JSON.stringify(sent)); return ok({}); }
  let m;
  if (m = p.match(/^\\/user\\/(\\d+)$/)) return ok({ created_at: +m[1] >= 900 ? new Date().toISOString() : '2015-01-01T00:00:00Z' });
  if (p === '/issues') return ok(W.issues);
  if (m = p.match(/^\\/issues\\/(\\d+)(?:\\/(\\w+))?$/)) { const i = W.issues.find((x) => x.number === +m[1]); return ok(m[2] ? i['_' + m[2]] ?? [] : i); }
  return { ok: false, status: 404 };
};`);
const user = (id, type = 'User') => ({ id, login: 'u' + id, type }), OSM = 'https://www.openstreetmap.org/way/12';
const issue = (number, kind, { know = 'I live here', what = 'How it looks: color', x = number * 100, labels = [], ...more } = {}) => ({ number, state: 'open', title: 'A report', user: user(number), created_at: new Date().toISOString(), comments: more._comments?.length ?? 0, labels: [kind, ...labels].map((name) => ({ name })), reactions: { '+1': more._reactions?.length ?? 0 },
  body: `### Ride link\n\nhttps://cu-ride.illinihunt.org/?x=${x}&z=0&a=0\n\n### What kind of mistake is it?\n\n${what}\n\n### What should be there?\n\nA green bench with a back\n\n### How do you know?\n\n${know}`, ...more });
function run(job, issues, event = {}) {
  const sent = join(dir, 'sent.json'); writeFileSync(sent, '[]'); writeFileSync(join(dir, 'world.json'), JSON.stringify({ issues })); writeFileSync(join(dir, 'event.json'), JSON.stringify(event));
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(join(dir, 'fake.mjs')).href, tool, job], { encoding: 'utf8', timeout: 20000, env: { PATH: process.env.PATH, WORLD: join(dir, 'world.json'), SENT: sent, GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 'none', GITHUB_EVENT_PATH: join(dir, 'event.json') } });
  const all = JSON.parse(readFileSync(sent)); return { code: r.status, err: r.stderr, all, labels: all.filter((a) => a[1].endsWith('/labels') && a[0] === 'POST').flatMap((a) => a[2].labels), says: all.filter((a) => a[1].includes('comments')).map((a) => a[2].body) };
}
const one = (i, others = []) => run('issue', [i, ...others], { issue: { number: i.number } }), thumbs = (...ids) => ids.map((id) => ({ user: user(id) })), onMap = 'On the map: missing';
try {
  let r = one(issue(1, 'place', { know: OSM })); assert.deepEqual(r.labels, ['approved'], r.err); assert.match(r.says[0], /Fixes #1"/);
  r = one(issue(2, 'place', { what: onMap })); assert.deepEqual(r.labels, ['needs mapping'], r.err); assert.match(r.says[0], /openstreetmap\.org\/edit#map=19\/40\.1/);
  const link = { id: 5, user: user(7), body: 'Done: ' + OSM };
  r = one(issue(3, 'place', { what: onMap, labels: ['needs mapping'], _comments: [link] })); assert.deepEqual(r.labels, ['approved'], r.err); assert(r.all.some((a) => a[0] === 'DELETE' && a[1].endsWith('/needs mapping')));
  r = one(issue(4, 'place', { what: onMap, _comments: [{ ...link, user: user(901) }] })); assert.deepEqual(r.labels, ['needs mapping'], 'a new account cannot approve');
  r = one(issue(5, 'shop', { _reactions: thumbs(5, 11, 12) })); assert.deepEqual(r.labels, ['needs witness'], 'the own thumb does not count');
  r = one(issue(6, 'shop', { _reactions: thumbs(11, 12, 902) })); assert.deepEqual(r.labels, ['needs witness'], 'new accounts do not count');
  r = one(issue(7, 'shop', { _reactions: thumbs(11, 12, 13) })); assert.deepEqual(r.labels, ['approved'], r.err);
  r = one(issue(8, 'place', { know: OSM, _events: [{ event: 'unlabeled', label: { name: 'approved' }, actor: user(1) }] })); assert.equal(r.all.length, 0, 'the maintainer has decided');
  r = one(issue(9, 'shop', { know: OSM }), [issue(10, 'shop', { x: 905 })]); assert.deepEqual(r.labels, ['needs decision'], 'same place twice');
  const ten = thumbs(...Array.from({ length: 10 }, (_, k) => 20 + k));
  r = run('votes', [issue(11, 'idea', { _reactions: ten }), issue(12, 'idea', { _reactions: ten.slice(1) })]); assert.deepEqual(r.labels, ['needs decision'], r.err); assert(r.all.find((a) => a[1] === '/issues/11/labels'));
  const pull = (body, login = 'x') => run('pull', [issue(1, 'place', { labels: ['approved'] }), issue(2, 'place')], { pull_request: { body, user: { login } } }).code;
  assert.deepEqual([pull('Fixes #1'), pull('Fixes #2'), pull('Fixes #1, fixes #2'), pull('hello'), pull('hello', 'o')], [0, 1, 1, 1, 0]);
  r = run('labels', []); assert.equal(r.all.length, Object.keys(LABELS).length); console.log('All GitHub steps right');
} finally { rmSync(dir, { recursive: true }); }
