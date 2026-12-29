// The pretend project: a small trip planner whose files live in this page's memory. The browser tab in the
// preview really runs them, so a change made in the editor or by the demo AI can be seen.
import {createPatch} from 'diff';
import {signal} from './wire';

export const DIR = 'C:\\Users\\Ana\\CrewSync\\Trip planner';
export const PORT = 5611;
export const APP_URL = `http://localhost:${PORT}/`;

const START: Record<string, string> = {
  'README.md': `# Trip planner for friends

Plan a trip with your friends: places, days and who pays for what.
To open the app in a browser, run \`npm run dev\`, then go to ${APP_URL}
`,
  'package.json': `{
  "name": "trip-planner",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "node server.mjs",
    "test": "node --test",
    "build": "node build.mjs"
  }
}
`,
  'packing.md': `# Packing list

- Tickets
- Phone chargers and a power bank
- [ ] Rain jacket
`,
  'server.mjs': `import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {trips} from './src/trips.mjs';
import {total, perPerson} from './src/costs.mjs';

const types = {html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript'};
createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  if (path === '/api/trips') {
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify(trips.map(t => ({...t, total: total(t), perPerson: perPerson(t)}))));
  }
  const file = path === '/' ? 'index.html' : path.slice(1);
  try {
    const body = await readFile(new URL('./public/' + file, import.meta.url));
    res.setHeader('content-type', types[file.split('.').pop()] ?? 'text/plain');
    res.end(body);
  } catch { res.statusCode = 404; res.end('Not found'); }
}).listen(${PORT}, () => console.log('Trip planner: ${APP_URL}'));
`,
  'src/costs.mjs': `/** What a whole trip costs. */
export function total(trip) {
  return Object.values(trip.costs).reduce((sum, cost) => sum + cost, 0);
}

/** What each person pays. */
export function perPerson(trip) {
  return Math.round(total(trip) / trip.people);
}
`,
  'src/trips.mjs': `/** The trips everyone is planning. */
export const trips = [
  {name: 'Goa', days: 3, people: 4, costs: {stay: 6035, food: 3248, travel: 4799}},
  {name: 'Jaipur', days: 2, people: 3, costs: {stay: 3512, food: 1846, travel: 2105}},
  {name: 'Munnar', days: 4, people: 5, costs: {stay: 8216, food: 4127, travel: 7504}},
];
`,
  'public/index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Trip planner</title>
  <link rel="stylesheet" href="/style.css">
</head>
<body>
  <header><b>Trip planner</b></header>
  <main>
    <h1>Where to next?</h1>
    <p class="lead">Plan a trip with your friends, and split the cost.</p>
    <section id="trips"></section>
    <button id="add">Add a trip</button>
  </main>
  <script src="/app.js"></script>
</body>
</html>
`,
  'public/app.js': `(async () => {
  const list = document.getElementById('trips');
  const trips = await (await fetch('/api/trips')).json();
  list.innerHTML = trips.map(t => \`<article>
    <h2>\${t.name}</h2>
    <p>\${t.days} days, \${t.people} people</p>
    <strong>Rs \${t.total.toLocaleString()}</strong>
    <p>Rs \${t.perPerson.toLocaleString()} per person</p>
  </article>\`).join('');
})();
`,
  'public/style.css': `body { margin: 0; font: 17px/1.5 system-ui; background: #faf7f1; color: #2a2621; }
header { padding: 18px 40px; border-bottom: 1px solid #e6dfd2; }
main { max-width: 860px; margin: 40px auto; padding: 0 24px; }
h1 { font-size: 40px; margin: 0; letter-spacing: -0.02em; }
.lead { color: #6d655a; }
#trips { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 16px; margin: 28px 0; }
article { background: #fff; border: 1px solid #e6dfd2; border-radius: 12px; padding: 18px; }
article h2 { margin: 0; }
button { background: #0b6b57; color: #fff; border: 0; border-radius: 8px; padding: 11px 20px; font: inherit; }
`,
  'test/costs.test.mjs': `import test from 'node:test';
import assert from 'node:assert';
import {perPerson, total} from '../src/costs.mjs';

const trip = {people: 4, costs: {stay: 600, food: 200}};
test('adds up the whole trip', () => assert.equal(total(trip), 800));
test('splits it between everyone', () => assert.equal(perPerson(trip), 200));
`,
};

type Saved = {at: number; since: number; text: string};
export const files = new Map(Object.entries(START));
const old = new Map<string, Saved[]>();
export const changed = signal<[path: string, by: 'me' | 'ai' | 'ben']>();
export const committed = new Map(Object.entries(START));

/** A short fingerprint, enough to tell two versions apart in here. */
export function hash(text: string) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${h.toString(16)}-${text.length}`;
}

export function write(path: string, text: string, by: 'me' | 'ai' | 'ben') {
  const before = files.get(path);
  if (before === text) return;
  if (before !== undefined) old.set(path, [{at: Date.now(), since: Date.now() - 40 * 60_000, text: before}, ...(old.get(path) ?? [])]);
  files.set(path, text);
  changed.emit(path, by);
}

export const versions = (path: string) => old.get(path) ?? [];
export const allVersions = () => old;
export const patchOf = (path: string, before: string, after: string) => createPatch(path, before, after, '', '');
export const uncommitted = () => [...files].filter(([p, t]) => committed.get(p) !== t).map(([p]) => p);

/** The running app as one page, made from the files as they are now. */
export function runApp(): string {
  const module = (path: string) => (files.get(path) ?? '').replace(/^export (?=const|let|function)/gm, '');
  const safe = (text: string) => text.replace(/<\/script/gi, '<\\/script');
  const api = `${module('src/trips.mjs')}\n${module('src/costs.mjs')}
window.fetch = async () => ({json: async () => trips.map(t => ({...t, total: total(t), perPerson: perPerson(t)}))});`;
  return (files.get('public/index.html') ?? '')
    .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${files.get('public/style.css') ?? ''}</style>`)
    .replace(/<script src="\/app.js"><\/script>/, () => `<script>${safe(api)}</script><script>${safe(files.get('public/app.js') ?? '')}</script>`);
}
