// The rules for reports, votes and pull requests. Pure functions first (tools/triage_check.mjs tests them), GitHub below.
// The text of a report is data: it is never run, never put into a shell and never sent anywhere else.
export const RULES = {
  corrections: ['place', 'shop'],      // small facts: rules can approve them
  map: { x: [-5376, 4096], z: [-3584, 4864] },
  near: 25,                            // metres: two open reports of one kind this close are the same report
  witnesses: 3,                        // people other than the reporter who confirm a fact that has no source
  accountDays: 30, openPerPerson: 3,
  ideaVotes: 10, ideaDays: 60,         // an idea with this many votes goes on the maintainer's list
};
export const LABELS = {
  'approved': ['00694b', 'Ready to build. Pull requests are welcome.'],
  'needs decision': ['f2b705', 'Waits for the maintainer.'],
  'needs detail': ['c5cdd3', 'The report misses something. See the comment.'],
  'needs mapping': ['7ebc6f', 'The map itself is wrong. Anybody can correct it on OpenStreetMap and post the link.'],
  'needs witness': ['8cc0de', 'No source. Three local people can confirm it with a thumbs-up.'],
  'place': ['ffffff', 'Something in the city is wrong or missing.'], 'shop': ['ffffff', 'A business name or front is wrong.'],
  'ride': ['ffffff', 'A problem with the app.'], 'access': ['ffffff', 'Somebody cannot use a part of the app.'], 'idea': ['ffffff', 'A new activity, building or feature.'],
};
const HOLD = /\b(alma mater|statue|sculpture|logo|trademark|mascot|chief|police|shooting|death|died)\b/i;
const PRIVATE = /[\w.+-]+@[\w-]+\.[a-z]{2,}|\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/i;
const BARRED = /google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps|street ?view|maps\.apple\.com|bing\.com\/maps|zillow|yelp\.com/i;
const SOURCE = /https:\/\/(?:www\.)?openstreetmap\.org\/(?:node|way|relation|note|changeset)\/\d+|https:\/\/[\w.-]+\.(?:gov|edu|us)(?:[/?#]|$)|https:\/\/commons\.wikimedia\.org\/wiki\/File:\S+/i;

/** Issue forms arrive as "### Question" blocks. */
export function fields(body = '') {
  const out = {};
  for (const part of ('\n' + body.replace(/\r/g, '')).split(/\n### /).slice(1)) {
    const i = part.indexOf('\n'), text = part.slice(i + 1).trim();
    out[part.slice(0, i < 0 ? undefined : i).trim().toLowerCase()] = i < 0 || text === '_No response_' ? '' : text;
  }
  return out;
}
const pick = (f, word) => Object.entries(f).find(([k]) => k.includes(word))?.[1] ?? '';
/** The place in a ride link, or null. */
export function place(text) {
  const q = /[?&]x=(-?\d+(?:\.\d+)?)&(?:amp;)?z=(-?\d+(?:\.\d+)?)/.exec(text);
  return q ? { x: +q[1], z: +q[2] } : null;
}
/** Longitude and latitude of a place in the ride: the inverse of project() in src/layers/graphics.ts. */
export function lonlat({ x, z }, lat0 = 40.10985, lon0 = -88.2284) {
  const rad = Math.PI / 180, e2 = 0.00669437999014, a = 6378137; let lat = lat0, n = a;
  for (let i = 0; i < 6; i++) { const phi = lat * rad, m = a * (1 - e2) / (1 - e2 * Math.sin((lat + lat0) * rad / 2) ** 2) ** 1.5; n = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2); lat = lat0 + (-z - x * x * Math.tan(phi) / (2 * n)) / (rad * m); }
  return { lat, lon: lon0 + x / (rad * n * Math.cos(lat * rad)) };
}
/** The map editor (or the plain map) at that spot. */
export const osmAt = (p, page = '') => { const { lat, lon } = lonlat(p); return `https://www.openstreetmap.org/${page}#map=19/${lat.toFixed(5)}/${lon.toFixed(5)}`; };
export const OSM = /https:\/\/(?:www\.)?openstreetmap\.org\/(?:node|way|relation|changeset)\/\d+/i;
const inside = (p) => p.x >= RULES.map.x[0] && p.x <= RULES.map.x[1] && p.z >= RULES.map.z[0] && p.z <= RULES.map.z[1];

/** issue {kind, title, body, author}; others = open reports [{number, kind, body, author}]; people = witnesses with an old enough account. */
export function judge(issue, others = [], people = 0) {
  const f = fields(issue.body), all = issue.title + '\n' + issue.body, at = place(pick(f, 'link'));
  const done = (label, ...why) => ({ label, why });
  if (PRIVATE.test(all)) return done('needs decision', 'It seems to hold an email address or a phone number. Please edit the report and take it out.');
  if (!RULES.corrections.includes(issue.kind)) return issue.kind === 'idea' ? done(null, `Ideas are ordered by votes. With ${RULES.ideaVotes} thumbs-up in ${RULES.ideaDays} days this goes on the maintainer's list.`) : done('needs decision', 'The maintainer looks at problems with the app.');
  if (!at) return done('needs detail', 'The ride link is missing. In the ride, stop at the place, open the menu and copy the link.');
  if (!inside(at)) return done('needs detail', 'The place is outside the map.');
  if (pick(f, 'should').length < 8) return done('needs detail', 'Please say what should be there.');
  const twin = others.find((o) => { const p = o.kind === issue.kind && place(pick(fields(o.body), 'link')); return p && Math.hypot(p.x - at.x, p.z - at.z) <= RULES.near; });
  if (twin) return done('needs decision', `It may be the same as #${twin.number}.`);
  if (HOLD.test(all)) return done('needs decision', 'The subject needs a person to decide.');
  const src = pick(f, 'know');
  if (/\b(i own|i run|we own|we run|my (own )?(shop|store|business|restaurant)|our (shop|store|business|restaurant))\b/i.test(src)) return done('needs decision', 'You write about your own business, so the maintainer looks at it first.');
  if (BARRED.test(all)) return done('needs decision', 'Commercial maps and street pictures cannot be a source here, because their terms do not allow it. OpenStreetMap, a public office or your own photo can.');
  if (others.filter((o) => o.author === issue.author).length >= RULES.openPerPerson) return done('needs decision', `You have ${RULES.openPerPerson} other open reports. A person looks at this one.`);
  if (issue.kind === 'place' && /^on the map/i.test(pick(f, 'kind')) && !OSM.test(src)) return done('needs mapping', `This is a fact for the map, so please correct it there first. Then every map gets it, and we may use it.\n\n1. Open [this spot in the map editor](${osmAt(at, 'edit')}). A free OpenStreetMap account is needed. Is the map right already? Then open [the map](${osmAt(at)}), click the object and copy its link.\n2. Draw only what you have seen yourself or what an open source shows. Never copy from another map.\n3. Post the link to your change or to the object here, in a comment.\n\nYou cannot do it? Leave the report open. Anybody who knows the place can do it for you.`);
  if (SOURCE.test(src)) return done('approved', 'The place is on the map, the report is complete and it names a source we may use.');
  if (/own photo|my photo|i took/i.test(src) && /https:\/\/github\.com\/(?:user-attachments|[\w-]+\/[\w-]+)\/assets\/|https:\/\/user-images\.githubusercontent\.com\//.test(all)) return done('approved', 'The place is on the map, the report is complete and it comes with your own photo.');
  if (people >= RULES.witnesses) return done('approved', `${people} other people confirmed it.`);
  return done('needs witness', `There is no source we can check. When ${RULES.witnesses} other people who know the place add a thumbs-up, it is approved.`);
}

/** Issues that a pull request says it fixes. */
export const linked = (body = '') => [...new Set([...body.replace(/<!--[\s\S]*?-->/g, '').matchAll(/\b(?:fix(?:es|ed)?|close[sd]?|resolve[sd]?)\s+#(\d+)/gi)].map((m) => +m[1]))];

// ---- GitHub ----
const repo = process.env.GITHUB_REPOSITORY, MARK = '<!-- cu-ride-triage -->', STATES = ['approved', 'needs decision', 'needs detail', 'needs mapping', 'needs witness'];
async function api(path, method = 'GET', data) {
  const r = await fetch('https://api.github.com' + path, { method, headers: { authorization: 'Bearer ' + process.env.GITHUB_TOKEN, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' }, body: data && JSON.stringify(data) });
  if (!r.ok && !(method === 'DELETE' && r.status === 404)) throw Error(`${method} ${path}: ${r.status}`);
  return r.status === 204 || r.status === 404 ? null : r.json();
}
async function pages(path) { const out = []; for (let p = 1; p < 20; p++) { const r = await api(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${p}`); out.push(...r); if (r.length < 100) break; } return out; }
const names = (i) => i.labels.map((l) => l.name), kindOf = (i) => ['place', 'shop', 'ride', 'access', 'idea'].find((k) => names(i).includes(k));
const old = new Map();
async function grown(id) { if (!old.has(id)) { const u = await api('/user/' + id); old.set(id, Date.now() - Date.parse(u.created_at) > RULES.accountDays * 864e5); } return old.get(id); }
async function thumbs(issue, stop = Infinity) {
  let n = 0; if (!issue.reactions?.['+1']) return 0;
  for (const r of await pages(`/repos/${repo}/issues/${issue.number}/reactions?content=%2B1`)) { if (r.user && r.user.type === 'User' && r.user.login !== issue.user.login && await grown(r.user.id)) n++; if (n >= stop) break; }
  return n;
}
async function say(issue, text) {
  const mine = (await pages(`/repos/${repo}/issues/${issue.number}/comments`)).find((c) => c.user.type === 'Bot' && c.body.startsWith(MARK)), body = MARK + '\n' + text;
  if (mine?.body === body) return; await (mine ? api(`/repos/${repo}/issues/comments/${mine.id}`, 'PATCH', { body }) : api(`/repos/${repo}/issues/${issue.number}/comments`, 'POST', { body }));
}
async function state(issue, label, text) {
  for (const s of STATES) if (s !== label && names(issue).includes(s)) await api(`/repos/${repo}/issues/${issue.number}/labels/${encodeURIComponent(s)}`, 'DELETE');
  if (label && !names(issue).includes(label)) await api(`/repos/${repo}/issues/${issue.number}/labels`, 'POST', { labels: [label] });
  await say(issue, text);
}
const decided = async (issue) => (await pages(`/repos/${repo}/issues/${issue.number}/events`)).some((e) => ['labeled', 'unlabeled'].includes(e.event) && STATES.includes(e.label?.name) && e.actor?.type === 'User');
async function one(issue, open) {
  if (issue.pull_request || issue.state !== 'open' || await decided(issue)) return;   // a decision of the maintainer stands
  const kind = kindOf(issue); if (!kind) return;
  const others = open.filter((o) => o.number !== issue.number && !o.pull_request).map((o) => ({ number: o.number, kind: kindOf(o), body: o.body ?? '', author: o.user.login }));
  let body = issue.body ?? '';   // a map link that a person posted in a comment counts as the source
  if (kind === 'place' && issue.comments) for (const c of await pages(`/repos/${repo}/issues/${issue.number}/comments`)) { const m = c.user?.type === 'User' && OSM.exec(c.body ?? ''); if (m && await grown(c.user.id)) { body = body.replace(/(### How do you know\?\s*)/i, `$1${m[0]}\n`); break; } }
  const v = judge({ kind, title: issue.title, body, author: issue.user.login }, others, RULES.corrections.includes(kind) ? await thumbs(issue, RULES.witnesses) : 0);
  if (kind === 'idea' && !names(issue).includes('needs decision')) {
    const votes = await thumbs(issue); if (votes >= RULES.ideaVotes && Date.now() - Date.parse(issue.created_at) < RULES.ideaDays * 864e5) return state(issue, 'needs decision', `${votes} people voted for this. It is on the maintainer's list now. Votes set the order. They do not decide.`);
  }
  if (kind === 'idea' && names(issue).includes('needs decision')) return;
  await state(issue, v.label, v.why.join(' ') + (v.label === 'approved' ? '\n\nAnybody can build it now. Say here that you are on it, then send a pull request with "Fixes #' + issue.number + '" in its text.' : ''));
}
async function main([job]) {
  const event = process.env.GITHUB_EVENT_PATH ? JSON.parse((await import('node:fs')).readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')) : {};
  if (job === 'labels') { for (const [name, [color, description]] of Object.entries(LABELS)) await api(`/repos/${repo}/labels`, 'POST', { name, color, description }).catch(() => api(`/repos/${repo}/labels/${encodeURIComponent(name)}`, 'PATCH', { color, description })); return; }
  if (job === 'pull') {
    const pr = event.pull_request; if (pr.user.login === repo.split('/')[0]) return console.log('The maintainer sent this.');
    const ids = linked(pr.body ?? ''); if (!ids.length) throw Error('Write "Fixes #123" in the text of the pull request, with the number of an approved report.');
    for (const id of ids) { const i = await api(`/repos/${repo}/issues/${id}`); if (i.pull_request || !names(i).includes('approved')) throw Error(`#${id} is not approved yet. Please wait for the label "approved".`); }
    return console.log('Approved:', ids.join(', '));
  }
  const open = await pages(`/repos/${repo}/issues?state=open`);
  if (job === 'issue') return one(await api(`/repos/${repo}/issues/${event.issue.number}`), open);
  if (job === 'votes') for (const i of open) await one(i, open).catch((e) => console.error(i.number, e.message));
}
if (process.argv[1]?.endsWith('triage.mjs')) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });
