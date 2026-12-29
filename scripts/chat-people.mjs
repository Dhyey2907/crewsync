// Proof for reactions, threads, pins, votes, @mentions, photos, statuses and search: three real windows
// (Ana, Ben, Cat), no Claude. Run where Playwright is installed, with CREWSYNC_ROOT and CREWSYNC_RELAY set.
import {_electron as electron} from 'playwright';
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {priv} from './private.mjs';
const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
const T = `${ROOT}/test-folders/g5`;
const EV = `${ROOT}/test-folders/evidence`;
const apps = [];
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(!!ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };
const until = async (f, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(150)) if (await f().catch(() => false)) return true; return false; };
// If a step fails, say so and still close our own windows.
process.on('uncaughtException', async e => {
  console.log(`STOPPED ${String(e?.stack ?? e).slice(0, 700)}`);
  for (const a of apps) await a.close().catch(() => {});
  process.exit(1);
});
rmSync(T, {recursive: true, force: true});
mkdirSync(EV, {recursive: true});

async function open(who) {
  for (const d of ['project', 'home', 'data']) mkdirSync(`${T}/${who}/${d}`, {recursive: true});
  // Its own data folder, so each window has its own switches, as on three laptops.
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.', `--user-data-dir=${T}/${who}/data`], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_PROJECT: `${T}/${who}/project`, CREWSYNC_HOME: `${T}/${who}/home`}});
  apps.push(app);
  const win = await app.firstWindow();
  win.on('pageerror', e => { console.log(`page error (${who}): ${e.message}`); results.push(false); });
  // Real notices, written down as they are shown.
  await win.evaluate(() => {
    const Real = window.Notification;
    window.notices = [];
    window.Notification = class extends Real {
      constructor(title, o) { super(title, o); const n = {title, body: o?.body, shown: false, it: this}; window.notices.push(n); this.addEventListener('show', () => (n.shown = true)); }
    };
  });
  return {app, win, who};
}
const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
const sees = (w, text, ms = 8000) => w.win.getByText(text).first().waitFor({timeout: ms}).then(() => true, () => false);
const id = who => JSON.parse(readFileSync(`${T}/${who}/home/identity.json`, 'utf8')).id;
const notices = w => w.win.evaluate(() => window.notices.map(({title, body, shown}) => ({title, body, shown})));
const shot = (w, name) => w.win.screenshot({path: `${EV}/g5-${name}.png`});

const ana = await open('ana');
await ana.win.getByRole('textbox', {name: 'Your name'}).fill('Ana');
await btn(ana, 'Continue').click();
await btn(ana, 'Create a room').click();
await ana.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
async function join(who, name) {
  await btn(ana, 'Invite').click();
  const code = (await ana.win.getByRole('dialog').getByRole('heading', {level: 2}).innerText()).trim();
  await btn(ana, 'Done').click();
  const w = await open(who);
  await w.win.getByRole('textbox', {name: 'Your name'}).fill(name);
  await btn(w, 'Continue').click();
  await w.win.getByRole('textbox', {name: 'Invite code'}).fill(code);
  await btn(w, 'Join').click();
  await w.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
  return w;
}
const ben = await join('ben', 'Ben');
const cat = await join('cat', 'Cat');
await ana.win.getByText('3 of 3 online').waitFor({timeout: 20000});
const room = JSON.parse(readFileSync(`${priv(`${T}/ana/project`)}/room.json`, 'utf8'));
const post = (who, message) => fetch(`${room.relay}/rooms/${room.roomId}/send`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({memberId: id(who), message})}).then(r => r.json());
const state = who => fetch(`${room.relay}/rooms/${room.roomId}/state?member=${id(who)}`).then(r => r.json());
const composer = w => w.win.getByRole('textbox', {name: 'Message the room'});
const say = async (w, text, to) => {
  if (to !== undefined) { await w.win.getByRole('combobox', {name: 'To'}).click(); await w.win.getByRole('option', {name: to}).first().click(); }
  await composer(w).fill(text);
  await btn(w, 'Send').click();
};
const row = (w, text) => w.win.getByRole('listitem').filter({hasText: text}).first();
const act = async (w, text, item) => { await row(w, text).getByRole('button', {name: 'Message actions'}).click(); await w.win.getByRole('menuitem', {name: item, exact: true}).click(); };

// The new layout has chat on its own page.
for (const w of [ana, ben, cat]) if (!(await composer(w).isVisible())) await btn(w, 'Chat').click();

// ---- reactions and threads ----
await say(ana, 'Shall we use the new map?');
await sees(ben, 'Shall we use the new map?');
await act(ben, 'Shall we use the new map?', 'Agree');
check("Ana sees Ben's reaction", await until(async () => (await row(ana, 'Shall we use the new map?').getByRole('button', {name: 'Agree: Ben'}).count()) === 1));
await act(ben, 'Shall we use the new map?', 'Reply in a thread');
await ben.win.getByRole('textbox', {name: 'Reply in this thread'}).fill('It is slow on my phone');
await btn(ben, 'Reply').click();
check('The reply stays out of the main chat, which shows "1 reply"', (await until(async () => (await ana.win.getByRole('button', {name: /^1 reply/}).count()) === 1)) && (await ana.win.getByText('It is slow on my phone').count()) === 0);
await ana.win.getByRole('button', {name: /^1 reply/}).click();
check('Opening the thread shows it', await sees(ana, 'It is slow on my phone'));
await shot(ana, 'thread');
await btn(ana, 'Back to the chat').click();
await btn(ben, 'Back to the chat').click();

// Private: Ana to Ben, with a reaction and a thread. Cat must see none of it.
await say(ana, 'psst, surprise party', 'Ben (private)');
await sees(ben, 'psst, surprise party');
await act(ben, 'psst, surprise party', 'Love it');
await act(ben, 'psst, surprise party', 'Reply in a thread');
check('The private thread says who sees it', await sees(ben, 'Only you and Ana see this thread.'));
await ben.win.getByRole('textbox', {name: 'Reply in this thread'}).fill('hush, cake at noon');
await btn(ben, 'Reply').click();
check('Ana gets the private reply', await until(async () => (await state('ana')).chat.some(c => c.text === 'hush, cake at noon' && c.to === id('ana'))));
check('Cat gets no trace of the private message, reaction or reply', !/surprise party|cake at noon|"love"/.test(JSON.stringify(await state('cat'))) && (await cat.win.getByText(/surprise party|cake at noon/).count()) === 0);
await btn(ben, 'Back to the chat').click();
await row(ana, 'psst, surprise party').getByRole('button', {name: 'Message actions'}).click();
check('A private message has no Pin', (await ana.win.getByRole('menuitem', {name: 'Pin for everyone'}).count()) === 0 && (await ana.win.getByRole('menuitem', {name: 'Agree', exact: true}).count()) === 1);
await ana.win.keyboard.press('Escape');

// ---- pins and votes ----
await act(ana, 'Shall we use the new map?', 'Pin for everyone');
check('Cat sees what Ana pinned', await until(async () => (await btn(cat, '1 pinned').count()) === 1));
await btn(ben, 'Start a vote').click();
const d = ben.win.getByRole('dialog');
await d.getByRole('textbox', {name: 'Question'}).fill('Which map?');
await d.getByRole('textbox', {name: 'Choice 1'}).fill('Leaflet');
await d.getByRole('textbox', {name: 'Choice 2'}).fill('Google');
await d.getByRole('button', {name: 'Start the vote', exact: true}).click();
for (const [w, o] of [[ana, 'Leaflet'], [ben, 'Leaflet'], [cat, 'Google']]) await btn(w, `Vote for ${o}`).click();
check('Everyone voted and Ana sees it live', await sees(ana, '2 votes'));
await shot(ana, 'vote');
check("Cat can't end Ben's vote", (await btn(cat, 'End the vote').count()) === 0);
await btn(ben, 'End the vote').click();
await btn(cat, 'Make it a decision').click();
check('One click made it a Decision note', await until(async () => (await state('ana')).notes.some(n => n.kind === 'decision' && n.text === 'Which map? Leaflet (voted, 2 of 3)')));

// ---- mentions ----
await ben.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].minimize());
await composer(ana).fill('@Be');
await btn(ana, '@Ben').click();
check('Choosing a name finishes it', (await composer(ana).inputValue()) === '@Ben ');
await say(ana, '@Ben can you check the header?', 'Everyone in the room');
check('Ben gets a desktop notice while his window is minimized', await until(async () => (await notices(ben)).some(n => n.title === 'Ana mentioned you in chat' && n.shown)), JSON.stringify(await notices(ben)));
check('Cat gets no notice', !(await notices(cat)).some(n => /mentioned/.test(n.title)));
await ben.win.evaluate(() => window.notices.find(n => /mentioned/.test(n.title)).it.dispatchEvent(new Event('click')));
check('Clicking the notice brings his window back', await until(() => ben.app.evaluate(({BrowserWindow}) => !BrowserWindow.getAllWindows()[0].isMinimized())));
await btn(cat, 'Notes').click();
await cat.win.getByRole('textbox', {name: 'New note'}).fill('Ask @Ben before changing the header');
await btn(cat, 'Share note').click();
check('A note that names Ben tells him too', await until(async () => (await notices(ben)).some(n => n.title === 'Cat mentioned you in a note')));
await say(ana, 'do not tell @Ben', 'Cat (private)');
await wait(1500);
check("A private message to Cat that names Ben doesn't reach him", !JSON.stringify(await notices(ben)).includes('do not tell'));
await btn(ben, 'App settings').click();
await ben.win.getByRole('switch', {name: 'Tell me when someone mentions me'}).click();
const before = (await notices(ben)).length;
await say(ana, '@Ben one more thing', 'Everyone in the room');
await wait(2000);
check('With his switch off, no notice', (await notices(ben)).length === before);
await shot(ben, 'settings');
await btn(ben, 'Chat').click();

// ---- photo and status ----
const big = await ana.win.evaluate(async () => {
  const c = new OffscreenCanvas(1600, 1000), x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1600, 1000); g.addColorStop(0, 'teal'); g.addColorStop(1, 'orange'); x.fillStyle = g; x.fillRect(0, 0, 1600, 1000);
  x.fillStyle = 'white'; x.beginPath(); x.arc(800, 500, 260, 0, 7); x.fill();
  const b = new Uint8Array(await (await c.convertToBlob({type: 'image/jpeg', quality: 0.95})).arrayBuffer());
  return btoa(Array.from(b, v => String.fromCharCode(v)).join(''));
});
const plain = Buffer.from(big, 'base64');
const exif = Buffer.from('Exif\0\0MM\0*\0\0\0\x08\0\0 GPS 51.5007N HOME-ADDRESS', 'latin1');
const withPlace = Buffer.concat([plain.subarray(0, 2), Buffer.from([0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 255]), exif, plain.subarray(2)]);
writeFileSync(`${T}/holiday.jpg`, withPlace);
writeFileSync(`${T}/not-a-photo.png`, 'just some text');
const pages = await btn(ana, 'Your AI').isVisible(); // the new layout: chat and the crew's cards are two pages
if (pages) await btn(ana, 'Room').click();
await btn(ana, 'Photo and status').click();
const p = ana.win.getByRole('dialog');
await p.locator('input[type=file]').setInputFiles(`${T}/not-a-photo.png`);
check('A file that only calls itself a picture is refused', await sees(ana, "That file isn't a picture CrewSync can read."));
await p.locator('input[type=file]').setInputFiles(`${T}/holiday.jpg`);
await p.getByRole('textbox', {name: 'Status'}).fill('Back at 6');
await until(async () => (await p.locator('img').count()) > 0);
await shot(ana, 'profile');
await btn(ana, 'Save').click();
const anaPhoto = async w => w.win.locator('img[src^="data:image/jpeg"]').count();
check("Ben and Cat see Ana's photo", (await until(async () => (await anaPhoto(ben)) >= (pages ? 1 : 2))) && (await until(async () => (await anaPhoto(cat)) >= 1)));
const inChat = await until(async () => (await ben.win.getByText('Back at 6').count()) >= (pages ? 1 : 2));
if (pages) await btn(ben, 'Room').click();
check('Her status is on her card and in chat', inChat && await until(async () => (await ben.win.getByText('Back at 6').count()) >= 1));
if (pages) await btn(ben, 'Chat').click();
check('The newest message stays in view when a status appears under it', await until(() => row(ben, '@Ben one more thing').evaluate(e => { const r = e.getBoundingClientRect(); for (let b = e.parentElement; b; b = b.parentElement) if (getComputedStyle(b).overflowY === 'auto') return r.bottom <= b.getBoundingClientRect().bottom + 1; return false; })));
const got = (await post('ben', {type: 'get_photo', member: id('ana')})).replies[0];
const bytes = Buffer.from(got.data, 'base64');
check('What was shared is small and has no location', withPlace.includes('HOME-ADDRESS') && !bytes.includes('HOME-ADDRESS') && !bytes.includes('Exif') && bytes.length < 18_000, `${withPlace.length} bytes became ${bytes.length}`);
const st = JSON.stringify(await state('ben'));
check('The picture is not in the room state', !st.includes(got.data.slice(100, 200)), `state is ${st.length} characters`);
const evil = await post('cat', {type: 'set_photo', data: withPlace.toString('base64').slice(0, 20_000)});
check('The relay refuses a picture with hidden data', evil.replies?.[0]?.type === 'error', evil.replies?.[0]?.message);
await shot(ben, 'room');
await btn(cat, 'App settings').click();
await cat.win.getByRole('switch', {name: "Show my crew's photos and statuses"}).click();
check('With the switch off, Cat sees initials only', (await until(async () => (await anaPhoto(cat)) === 0)) && (await cat.win.getByText('Back at 6').count()) === 0);

// ---- search ----
await post('ana', {type: 'handoff', to: id('cat'), task: 'Finish the zebra page', done: 'the layout', next: 'the pictures', files: ['src/zebra.ts']});
const h = (await state('cat')).handoffs.at(-1);
await post('cat', {type: 'handoff_answer', id: h.id, accept: false});
await post('ana', {type: 'board_add', title: 'Paint the walrus', kind: 'task'});
await post('ana', {type: 'activity', text: 'edited src/old-giraffe.ts'});
for (let i = 0; i < 80; i++) await post('cat', {type: 'chat', text: `filler ${i}`});
for (let i = 0; i < 15; i++) await post('cat', {type: 'activity', text: `ran step ${i}`});
const search = async (w, q) => { await btn(w, 'Search the room').click(); await w.win.getByRole('dialog').getByRole('textbox', {name: 'Search'}).fill(q); await wait(300); };
const hits = w => w.win.getByRole('dialog').getByRole('listitem');
const pick = w => hits(w).first().getByRole('button').first().click();
const onScreen = (w, sel) => until(() => w.win.locator(sel).evaluate(e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.height > 0; }));
const chatId = t => state('ben').then(s => s.chat.find(c => c.text === t).id);

await search(cat, 'surprise');
check("Cat's search finds nothing private", await sees(cat, 'Nothing found.'));
await cat.win.keyboard.press('Escape');
await search(ben, 'surprise');
check("Ben's search finds his private message, marked private", (await hits(ben).count()) === 1 && /Chat, private/.test(await hits(ben).first().innerText()));
await shot(ben, 'search');
await pick(ben);
check('It takes him there, far back in the chat', await onScreen(ben, `[id="chat-${await chatId('psst, surprise party')}"]`));
await search(ben, 'cake noon');
await pick(ben);
check('A result inside a thread opens the thread', (await sees(ben, 'Only you and Ana see this thread.')) && (await onScreen(ben, `[id="chat-${await chatId('hush, cake at noon')}"]`)));
await search(ben, 'before changing');
await pick(ben);
check('A note opens Notes', await onScreen(ben, '[id^="note-"][aria-current="true"]'));
await search(ben, 'walrus');
await pick(ben);
check('A task opens the Board', await onScreen(ben, '[id^="task-"]'));
await search(ben, 'giraffe');
await pick(ben);
check("What happened opens the room and shows the older line", await onScreen(ben, '[id^="log-"][aria-current="true"]'));
await shot(ben, 'log');
await search(ben, 'zebra pictures');
await pick(ben);
check('An answered handoff opens in full', (await sees(ben, 'the pictures')) && (await sees(ben, 'Turned down or closed')));
await shot(ben, 'handoff');
await btn(ben, 'Close').first().click();

// ---- switches ----
await btn(ben, 'App settings').click();
for (const s of ['Reactions and threads', 'Pinned messages and votes', 'Search the room']) await ben.win.getByRole('switch', {name: s}).click();
await btn(ben, 'Chat').click();
check('With the switches off: no search, votes, pins or message menus', (await btn(ben, 'Search the room').count()) === 0 && (await btn(ben, 'Start a vote').count()) === 0 && (await btn(ben, '1 pinned').count()) === 0 && (await ben.win.getByRole('button', {name: 'Message actions'}).count()) === 0);
await shot(ben, 'switches-off');

for (const w of [cat, ben, ana]) await w.app.close();
console.log(`${results.filter(Boolean).length} of ${results.length}: ${results.every(Boolean) ? 'PASS' : 'FAIL'}`);
process.exit(results.every(Boolean) ? 0 : 1);
