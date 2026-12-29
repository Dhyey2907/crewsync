// Window proof for goal, nudge, time zones, charts, weekly usage report and milestones, with seeded data
// and no AI. Starts scripts/seeded-relay.ts itself. Run where Playwright is installed.
import {_electron as electron} from 'playwright';
import {spawn} from 'node:child_process';
import {mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {priv} from './private.mjs';
const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
const PORT = 8897;
const RELAY = `http://127.0.0.1:${PORT}`;
const T = `${ROOT}/test-folders/tracking`;
const EV = `${ROOT}/test-folders/evidence`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(!!ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };
const seenIn = (loc, ms = 8000) => loc.first().waitFor({timeout: ms}).then(() => true, () => false);

// ---- seed: seven weeks of days, a gap three days ago, a goal that slips and ends in Los Angeles ----
const DAY = 86_400_000;
const now = Date.now();
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const day = (t, zone = tz) => new Intl.DateTimeFormat('en-CA', {timeZone: zone}).format(t);
const files = ['src/trips/filters.ts', 'src/App.tsx', 'src/components/TripCard.tsx', 'server/routes/trips.ts', 'README.md', 'src/styles/theme.css'];
const days = {};
let expect = {tasks: 0, bugs: 0, handoffs: 0};
for (let ago = 48; ago >= 1; ago--) {
  if (ago === 3 || ago % 7 === 5) continue;
  const n = (ago * 7) % 5;
  const d = {tasks: n, bugs: ago % 3, handoffs: ago % 4, files: Object.fromEntries(files.slice(0, 5).map((f, i) => [f, ((ago + i) % 4) + 6 - i])),
    usage: {ana: {tokens: 400_000 + 90_000 * n, costUSD: 0.8 + n * 0.3, ...(ago < 14 ? {on: {'Trip filters': 300_000 + 90_000 * n, 'Fix the date bug': 100_000}} : {})}, ben: {tokens: 250_000, costUSD: 0.55, ...(ago < 14 ? {on: {'Server routes': 250_000}} : {})}}};
  days[day(now - ago * DAY)] = d;
  if (ago < 14) for (const k of Object.keys(expect)) expect[k] += d[k];
}
const member = (id, name, role) => ({id, name, agent: 'claude-code', task: null, files: [], online: false, lastSeen: now, role});
const state = {
  roomId: 'room-tracking-seeded', members: [member('ana', 'Ana (test)', 'Frontend'), member('ben', 'Ben (test)', 'Backend'), member('cat', 'Cat (test)')], host: 'ana',
  claims: [], notes: [], handoffs: [], log: [],
  goal: {text: 'Trip planner ready to show', date: day(now + 4 * DAY, 'America/Los_Angeles'), tz: 'America/Los_Angeles', by: 'ana', at: now - 12 * DAY},
  board: [
    ...['Set up the project', 'Trip list'].map((title, i) => ({id: `d${i}`, title, kind: 'task', status: 'done', owner: 'ana', by: 'ana', at: now - 11 * DAY, doneAt: now - 5 * DAY})),
    ...['Trip filters', 'Share a trip', 'Trip photos', 'Sign-in page'].map((title, i) => ({id: `t${i}`, title, kind: 'task', status: 'todo', by: 'ana', at: now - 11 * DAY})),
    ...[0, 1].map(i => ({id: `x${i}`, title: `Old bug ${i}`, kind: 'bug', status: 'done', owner: 'ben', by: 'ana', at: now - 9 * DAY, doneAt: now - 4 * DAY})),
    {id: 'b', title: 'Dates are a day off', kind: 'bug', status: 'todo', by: 'ana', at: now - 2 * DAY},
  ],
  track: {tz, since: now - 49 * DAY, days, sharing: {ana: now - 49 * DAY, ben: now - 49 * DAY}, meters: {ben: {sessions: {'sess-ben-1': {tokens: 1000, costUSD: 0.1, at: now - DAY}}}}},
};
rmSync(T, {recursive: true, force: true});
mkdirSync(EV, {recursive: true});
for (const who of ['ana', 'cat']) {
  for (const d of ['home', 'project']) mkdirSync(`${T}/${who}/${d}`, {recursive: true});
  mkdirSync(`${priv(`${T}/${who}/project`)}`, {recursive: true});
  writeFileSync(`${priv(`${T}/${who}/project`)}/room.json`, JSON.stringify({relay: RELAY, roomId: state.roomId, sharing: true}));
  writeFileSync(`${T}/${who}/home/identity.json`, JSON.stringify({id: who, name: state.members.find(m => m.id === who).name, agent: 'claude-code'}));
}
writeFileSync(`${T}/seed.json`, JSON.stringify(state));
const relay = spawn(process.execPath, ['--import', pathToFileURL(`${ROOT}/node_modules/tsx/dist/loader.mjs`).href, `${ROOT}/scripts/seeded-relay.ts`, `${T}/seed.json`, String(PORT)], {cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit']});
await new Promise(r => relay.stdout.once('data', r));

const post = (who, message) => fetch(`${RELAY}/rooms/x/send`, {method: 'POST', body: JSON.stringify({memberId: who, message})}).then(r => r.json());
const room = () => fetch(`${RELAY}/state`).then(r => r.json());
async function open(who) {
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.'], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_PROJECT: `${T}/${who}/project`, CREWSYNC_HOME: `${T}/${who}/home`, CREWSYNC_RELAY: RELAY}});
  const win = await app.firstWindow();
  win.on('pageerror', e => { results.push(false); console.log('FAIL page error', e.message); });
  await win.evaluate(() => Object.keys(localStorage).filter(k => k !== 'crewsync.open-settings').forEach(k => localStorage.removeItem(k)));
  await win.reload();
  await win.getByText('Connected', {exact: true}).first().waitFor({timeout: 20000});
  return {app, win};
}
const btn = (w, name) => w.win.getByRole('button', {name, exact: true});

let ana, cat;
try {
  ana = await open('ana');
  cat = await open('cat');

  // ---- goal ----
  for (const w of [ana, cat]) if (await btn(w, 'Room').isVisible()) await btn(w, 'Room').click(); // its own page in the new layout
  check('The Room tab shows the goal with 4 of 9 done', (await seenIn(ana.win.getByText('Trip planner ready to show'))) && (await seenIn(ana.win.getByText('4 of 9'))));
  const zoneDiffers = day(now) && tz !== 'America/Los_Angeles';
  check("The goal ends in Los Angeles; this laptop's own time for it is shown", !zoneDiffers || (await seenIn(ana.win.getByText(/4 days left · ends .* your time/))), await ana.win.getByText(/days left/).first().innerText().catch(() => ''));
  check('A gentle nudge says it slips', await seenIn(ana.win.getByText(/of the time has gone and 44% of the tasks are done/)));
  await ana.win.screenshot({path: `${EV}/g7-room-goal.png`});

  // ---- milestones ----
  await post('ben', {type: 'activity', text: 'edited src/App.tsx'});
  check('Work today makes three days in a row: a quiet line in both windows', (await seenIn(ana.win.getByText('3 days in a row with work on this project'))) && (await seenIn(cat.win.getByText('3 days in a row with work on this project'))));
  await post('ben', {type: 'board_take', id: 'b'});
  await post('ben', {type: 'board_done', id: 'b'});
  check('Fixing the last bug: the bug list is clear', await seenIn(cat.win.getByText('The bug list is clear: 3 fixed, none open')));
  await cat.win.screenshot({path: `${EV}/g7-milestone.png`});
  await cat.win.getByRole('button', {name: /dismiss|close/i}).first().click();
  await wait(500);
  check('Closing it keeps it closed, for that person only', !(await cat.win.getByText('The bug list is clear').isVisible()) && (await ana.win.getByText('The bug list is clear').isVisible()));

  check('The room log credits nobody for a crew milestone', !/in a row|last open bug/.test(JSON.stringify((await room()).log)));

  // ---- usage ----
  const today = day(Date.now());
  await post('ben', {type: 'set_task', task: 'Dates', files: []});
  await post('ben', {type: 'usage', tokens: 501_000, costUSD: 1.1, session: 'sess-ben-1', since: now - 2 * DAY});
  await post('cat', {type: 'usage', tokens: 9_000_000, costUSD: 50, session: 'sess-cat-1', since: now});
  let s = await room();
  check("Only what is new in Ben's session was added, and nothing of Cat, who hasn't joined the report", s.track.days[today].usage.ben.tokens === 500_000 && Math.abs(s.track.days[today].usage.ben.costUSD - 1) < 1e-9 && !JSON.stringify(s.track.days).includes('cat'));

  await btn(ana, 'Progress').click();
  await ana.win.getByRole('heading', {name: 'Over time'}).waitFor();
  const done = expect.tasks + expect.bugs + 1;
  check('The finished total matches the seeded two weeks', await seenIn(ana.win.getByRole('heading', {name: String(done), exact: true})), `${expect.tasks} tasks, ${expect.bugs + 1} bugs`);
  await ana.win.screenshot({path: `${EV}/g7-progress-top.png`});
  const chart = ana.win.getByRole('img', {name: /^Finished, by day/});
  await chart.scrollIntoViewIfNeeded();
  await chart.hover({position: {x: 300, y: 80}});
  check('Hovering a day reads out its numbers', await seenIn(ana.win.getByText(/: Tasks \d+, Bugs \d+/)));
  await chart.focus();
  await ana.win.mouse.move(5, 5);
  await ana.win.keyboard.press('ArrowLeft');
  check('Arrow keys read out a day too', await seenIn(ana.win.getByText(/: Tasks 0, Bugs 1/)));
  await ana.win.getByRole('img', {name: /^AI usage/}).scrollIntoViewIfNeeded();
  await wait(300);
  await ana.win.screenshot({path: `${EV}/g7-charts-2w.png`});
  await ana.win.getByRole('radio', {name: '8 weeks'}).click();
  await wait(400);
  await ana.win.screenshot({path: `${EV}/g7-charts-8w.png`});
  await ana.win.getByRole('radio', {name: 'Table'}).click();
  check('The same numbers as a table', await seenIn(ana.win.getByRole('columnheader', {name: 'Busiest file'})));
  await ana.win.screenshot({path: `${EV}/g7-table.png`});
  await ana.win.getByRole('radio', {name: '2 weeks'}).click();
  await ana.win.getByRole('radio', {name: 'Charts'}).click();

  const report = ana.win.getByRole('heading', {name: 'Weekly AI usage'});
  await report.scrollIntoViewIfNeeded();
  check('The weekly report: together, evenly shared, and who is missing', (await seenIn(ana.win.getByText(/Shared evenly between 2 people/))) && (await seenIn(ana.win.getByText(/1 person is not in this report/))));
  await ana.win.getByText(/Not counted: the cost of the last answer/).scrollIntoViewIfNeeded();
  await wait(300);
  await ana.win.screenshot({path: `${EV}/g7-weekly.png`});

  // Cat joins the report from now on, then changes her mind.
  await btn(cat, 'Progress').click();
  await cat.win.getByRole('switch', {name: 'Include my AI usage'}).click();
  await wait(500);
  await post('cat', {type: 'usage', tokens: 9_100_000, costUSD: 51, session: 'sess-cat-1', since: now});
  await post('cat', {type: 'usage', tokens: 9_300_000, costUSD: 52, session: 'sess-cat-1', since: now});
  s = await room();
  check('Cat turns her switch on: only what she uses from then on counts', s.track.days[today].usage.cat?.tokens === 200_000 && s.track.days[today].usage.cat?.costUSD === 1);
  await cat.win.getByRole('switch', {name: 'Include my AI usage'}).click();
  await wait(500);
  check('She turns it off: her figures are gone from the room', !JSON.stringify((await room()).track).includes('"cat"'));

  // ---- switches ----
  check('Only the host can change the goal or the totals', !(await btn(cat, 'We reached it').isVisible()));
  await btn(ana, 'Room settings').click();
  await ana.win.getByRole('switch', {name: 'Goal nudges'}).click();
  await btn(ana, 'Room').click();
  await wait(400);
  check('Goal nudges off: the line is gone, the goal stays', !(await ana.win.getByText(/of the time has gone/).isVisible()) && (await ana.win.getByText('Trip planner ready to show').first().isVisible()));
  await btn(ana, 'Room settings').click();
  await ana.win.getByRole('switch', {name: 'Milestones'}).click();
  await wait(300);
  await btn(ana, 'Room').click();
  await wait(300);
  check('Milestones off: the line is gone', !(await ana.win.getByText('The bug list is clear').isVisible()));
  await btn(ana, 'Room settings').click();
  await ana.win.getByRole('switch', {name: 'Milestones'}).click();
  await ana.win.getByRole('switch', {name: 'Milestones'}).scrollIntoViewIfNeeded();
  await ana.win.screenshot({path: `${EV}/g7-switches.png`});

  // ---- reaching the goal, a new date ----
  await btn(ana, 'Progress').click();
  await btn(ana, 'Change').click();
  await ana.win.getByRole('dialog').getByText(/Until midnight at the end of that day/).waitFor();
  check('The goal dialog names the zone the date was set in', !zoneDiffers || (await ana.win.getByText(/where the goal was set \(America\/Los Angeles\)/).isVisible()));
  await wait(300);
  await ana.win.screenshot({path: `${EV}/g7-goal-dialog.png`});
  await ana.win.getByRole('textbox', {name: 'What are we working towards?'}).fill('Trip planner ready to show the class');
  await btn(ana, 'Save goal').click();
  await wait(500);
  s = await room();
  check('Changing the words keeps the date, its time zone and the progress', s.goal.text.endsWith('the class') && s.goal.tz === 'America/Los_Angeles' && s.goal.at === state.goal.at);
  await btn(ana, 'We reached it').click();
  await btn(cat, 'Room').click();
  check('Reaching the goal shows in the other window', await seenIn(cat.win.getByText('Goal reached: Trip planner ready to show the class')));
  await cat.win.screenshot({path: `${EV}/g7-goal-reached.png`});

  // ---- totals off erases them ----
  await btn(ana, 'Room settings').click();
  await ana.win.getByRole('switch', {name: 'Keep daily totals for this room'}).click();
  await btn(ana, 'Turn off and erase').click();
  await wait(500);
  check('The host turns totals off: they are erased', (await room()).track === undefined);
  await btn(ana, 'Progress').click();
  check('Everyone sees how to get them back', await seenIn(ana.win.getByRole('button', {name: 'Keep daily totals', exact: true})));
} catch (e) {
  check(`Stopped: ${e.message.split('\n')[0]}`, false);
  await ana?.win.screenshot({path: `${EV}/g7-stopped-ana.png`}).catch(() => {});
  await cat?.win.screenshot({path: `${EV}/g7-stopped-cat.png`}).catch(() => {});
} finally {
  await ana?.app.close();
  await cat?.app.close();
  relay.kill();
}
console.log(`${results.filter(Boolean).length}/${results.length} ${results.every(Boolean) ? 'PASS' : 'FAIL'}`);
process.exit(results.every(Boolean) ? 0 : 1);
