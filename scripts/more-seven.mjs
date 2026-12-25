// 0.7: pictures by dropping, codes with dashes, Mac and Windows, teammates' terminals, AI messages, the starter prompt,
// the dev server and the tour. A stand-in "claude" notes what gets typed, so no AI plan is used; the clipboard is a stand-in too.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {delimiter} from 'node:path';
import {btn, check, createRoom, EV, finish, invite, makeApp, open, ROOT, roomOf, until, wait} from './_g2-common.mjs';
const BIN = `${ROOT}/test-folders/seven-bin`;
mkdirSync(BIN, {recursive: true});
writeFileSync(`${BIN}/fake.mjs`, `import {appendFileSync} from 'node:fs';
const log = t => appendFileSync(process.env.CREWSYNC_HOME + '/typed.txt', t + '\\n');
log('START'); console.log('stand-in AI is ready');
let line = '';
process.stdin.setRawMode?.(true);
process.stdin.on('data', d => { for (const c of d.toString()) if (c === '\\r' || c === '\\n') { log('LINE ' + line); console.log('got: ' + line); line = ''; } else line += c; })
`);
writeFileSync(`${BIN}/claude.cmd`, `@"${process.execPath}" "%~dp0fake.mjs" %*\r\n`);
const pathName = Object.keys(process.env).find(k => k.toLowerCase() === 'path');
const env = {[pathName]: BIN.replace(/\//g, '\\') + delimiter + process.env[pathName], CREWSYNC_LAYOUT: 'new'};
const typed = who => { try { return readFileSync(`${ROOT}/test-folders/${who}/home/typed.txt`, 'utf8'); } catch { return ''; } };
makeApp('seven-a', 5481); makeApp('seven-b', 5481);

const a = await open('seven-a', {...env, CREWSYNC_PLATFORM: 'darwin', CREWSYNC_NO_TOUR: ''});
const b = await open('seven-b', env);
for (const w of [a, b]) {
  w.win.setDefaultTimeout(8000);
  w.win.on('pageerror', e => check(`page error: ${e.message}`, false));
  await w.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840));
  await w.win.evaluate(() => { navigator.clipboard.writeText = async t => void (window.copied = t); });
}
const shot = async (w, n) => { await wait(450); await w.win.screenshot({path: `${EV}/seven-${n}.png`}); };
const seen = (l, ms) => l.first().waitFor(ms ? {timeout: ms} : {}).then(() => true, () => false);
const step = async (name, f) => { try { await f(); } catch (e) { check(`${name}: ${e.message.split('\n')[0]}`, false); } };

// ---- the tour, for someone new
await step('tour', async () => {
  await a.win.getByRole('textbox', {name: 'Your name'}).fill('Ana');
  await btn(a, 'Continue').click();
  const tour = a.win.getByRole('dialog', {name: 'Tour'});
  check('Someone new gets the tour', await seen(tour));
  await shot(a, 'tour-1');
  const whole = async () => { const r = await tour.boundingBox(); const [w, h] = await a.win.evaluate(() => [innerWidth, innerHeight]); return r.x >= 0 && r.y >= 0 && r.x + r.width <= w && r.y + r.height <= h; };
  let fits = await whole();
  for (let i = 2; i <= 8; i++) { await btn(a, 'Next').click(); await wait(500); fits &&= await whole(); if (i === 4 || i === 6) await shot(a, `tour-${i}`); }
  check('Every step fits in the window', fits);
  await btn(a, 'Done').click();
  check('It is gone after the last step', await until(async () => !(await tour.count())));
  await btn(a, 'Room').first().click();
});

// ---- the code, typed without dashes
await btn(a, 'Create a room').click();
await a.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
const code = await invite(a);
await b.win.getByRole('textbox', {name: 'Your name'}).fill('Ben');
await btn(b, 'Continue').click();
const box = b.win.getByRole('textbox', {name: 'Invite code'});
await box.click(); await box.pressSequentially(code.replace(/-/g, '').toLowerCase());
check('Dashes come by themselves', (await box.inputValue()) === code, await box.inputValue());
await btn(b, 'Join').click();
await b.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
check('No tour when it is switched off', !(await b.win.getByRole('dialog', {name: 'Tour'}).count()));

// ---- Mac and Windows
const room = roomOf('seven-b');
await step('systems', async () => {
  const members = (await room.state()).members ?? (await room.state()).state.members;
  check('The room knows who is on what', members.find(m => m.name === 'Ana').system === 'mac' && members.find(m => m.name === 'Ben').system === 'windows');
  check('Ben sees that Ana is on a Mac', await seen(b.win.getByText(/\bMac\b/)));
  check('Ana sees that Ben is on Windows', await seen(a.win.getByText(/\bWindows\b/)));
});

// ---- the starter prompt
await step('starter', async () => {
  await btn(b, 'Your AI').first().click();
  await b.win.getByRole('button', {name: /Start Claude Code/}).first().click();
  await until(() => /START/.test(typed('seven-b')));
  await b.win.getByRole('button', {name: 'Copy starter prompt'}).first().click();
  const p = await until(() => b.win.evaluate(() => window.copied));
  check('The starter prompt is copied, with the people and their computers', /Ben, Windows/.test(p) && /Ana, Mac/.test(p) && /room_status/.test(p));
  await shot(b, 'starter');
});

// ---- a teammate's terminal
await step('terminals', async () => {
  await a.win.getByRole('button', {name: /^Terminals/}).first().click();
  if (!(await seen(a.win.locator('.xterm-screen').filter({visible: true}), 3000))) {
    // sharing is Ben's choice
    const share = b.win.getByRole('switch', {name: /share/i}).or(b.win.getByRole('button', {name: /^Share/})).first();
    await share.click();
  }
  await b.win.getByRole('textbox', {name: /message/i}).first().click(); await b.win.keyboard.type('hello from ben'); await b.win.keyboard.press('Enter');
  const text = b2 => a.win.evaluate(s => [...document.querySelectorAll(s)].map(x => x.textContent).join('\n'), b2 ?? '.xterm-rows');
  await until(async () => /hello from ben/.test(await text()));
  const size = () => a.win.evaluate(() => { const r = [...document.querySelectorAll('.xterm-rows')].filter(x => x.offsetWidth).at(-1); return r ? parseFloat(getComputedStyle(r).fontSize) : 0; });
  check("Ana reads Ben's terminal in letters of a readable size", (await size()) >= 10, `${await size()} px`);
  await shot(a, 'watch');
  const before = await size();
  await btn(a, 'Larger text').first().click(); await btn(a, 'Larger text').first().click(); await wait(400);
  check('Larger text', (await size()) > before, `${before} to ${await size()} px`);
  await btn(a, "Make Ben's terminal bigger").click(); await wait(600);
  const r = await a.win.locator('dialog[open] .xterm').first().boundingBox();
  check('It can fill the window', r.width > 1000, `${Math.round(r.width)} x ${Math.round(r.height)}`);
  await shot(a, 'watch-big');
  await btn(a, 'Back to the page').click();
  await btn(a, 'Fit text').first().click();
  await a.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(900, 620)); await wait(700);
  check('Also in a small window', (await size()) >= 10, `${await size()} px`);
});

// ---- pictures, in that small window
const png = (w, h) => a.win.evaluate(([w, h]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#4a7'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.fillRect(w / 4, h / 4, w / 2, h / 8); return c.toDataURL(); }, [w, h]);
await step('pictures', async () => {
  await btn(a, 'Chat').first().click();
  const pics = [await png(1200, 2400), await png(1600, 500)];
  await a.win.evaluate(async list => {
    const d = new DataTransfer();
    for (const [i, u] of list.entries()) d.items.add(new File([Uint8Array.from(atob(u.split(',')[1]), c => c.charCodeAt(0))], `p${i}.png`, {type: 'image/png'}));
    const at = document.querySelector('main') ?? document.body;
    for (const t of ['dragover', 'drop']) at.dispatchEvent(new DragEvent(t, {dataTransfer: d, bubbles: true, cancelable: true}));
  }, pics);
  const send = btn(a, 'Send to the room');
  check('Dropping two pictures opens the first', (await seen(send)) && (await seen(a.win.getByText('1 more after this one'))));
  const r = await send.boundingBox();
  const h = await a.win.evaluate(() => innerHeight);
  check('Send is in view with a very tall picture, without scrolling', r && r.y > 0 && r.y + r.height <= h, `${Math.round(r.y + r.height)} of ${h}`);
  await shot(a, 'picture');
  await send.click();
  check('Then the next one comes', await until(async () => !(await a.win.getByText('1 more after this one').count()) && (await send.isVisible())));
  await send.click();
  check('Both are in the chat', await until(async () => (await a.win.locator('img').count()) >= 2));
  await until(async () => !(await a.win.locator('dialog[open]').count()));
  await a.win.evaluate(() => { const d = new DataTransfer(); d.items.add(new File(['x'], 'a.txt', {type: 'text/plain'})); document.body.dispatchEvent(new DragEvent('drop', {dataTransfer: d, bubbles: true, cancelable: true})); });
  check('A file that is not on this laptop says why', await seen(a.win.getByText('Save that file on your laptop first, then send it.')));
  await a.win.evaluate(() => window.crewsync.laptop.set({sendFiles: false}));
  await wait(400);
  await a.win.evaluate(() => { const d = new DataTransfer(); d.items.add(new File(['x'], 'a.txt', {type: 'text/plain'})); document.body.dispatchEvent(new DragEvent('drop', {dataTransfer: d, bubbles: true, cancelable: true})); });
  check('Without files in chat only pictures go', await seen(a.win.getByText(/Only PNG, JPG/)));
  await a.win.evaluate(() => window.crewsync.laptop.set({sendFiles: true}));
  await a.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840));
});

// ---- asking a teammate's AI
await step('ai chat', async () => {
  const input = a.win.getByRole('textbox', {name: 'Message the room'});
  await input.click();
  await a.win.keyboard.type('first line'); await a.win.keyboard.press('Shift+Enter'); await a.win.keyboard.type('second line'); await a.win.keyboard.press('Enter');
  const all = async () => { const s = await room.state(); return (s.state ?? s).chat; };
  check('Enter sends, Shift and Enter makes a new line', await until(async () => (await all()).some(c => c.text === 'first line\nsecond line')));
  await input.click(); await a.win.keyboard.type("@Ben's AI which port do we use?"); await a.win.keyboard.press('Enter');
  await btn(b, 'Always allow Ana').click();
  const got = await until(() => typed('seven-b').match(/LINE (.*which port.*)/)?.[1]);
  check("Ben's AI gets it, and hears that Ana is on a Mac", !!got && /commands and paths for Mac/.test(got));
  const m = await until(async () => (await all()).find(c => /which port/.test(c.text)));
  await room.post({type: 'chat', text: 'We use port 3000.', ai: true, thread: m.id});
  check('The answer shows under the question', await seen(a.win.getByText('We use port 3000.')));
  check('And the line says it was answered', await seen(a.win.getByText(/answered/)));
  await shot(a, 'chat');
  await a.win.getByRole('button', {name: /repl/i}).last().click();
  const reply = a.win.getByRole('textbox', {name: /reply|thread/i}).first();
  await reply.click(); await a.win.keyboard.type('and the second one?'); await a.win.keyboard.press('Enter');
  const next = await until(() => typed('seven-b').match(/LINE (.*and the second one.*)/)?.[1]);
  check('A reply in the thread goes to that AI, with what was said before', !!next && /which port/.test(next) && /port 3000/.test(next));
  await shot(a, 'thread');
});

// ---- the dev server
await step('dev server', async () => {
  const up = port => fetch(`http://127.0.0.1:${port}/`).then(r => r.ok, () => false);
  check('Nothing starts by itself at first', !(await up(5481)));
  await btn(b, 'Room settings').first().click();
  await b.win.getByRole('button', {name: /Dev server/}).first().click();
  await b.win.getByRole('switch', {name: 'Start it when I open this project'}).click();
  await b.win.getByRole('switch', {name: 'Start it again if it stops by itself'}).click();
  await shot(b, 'dev-server');
  await b.win.reload();
  check('Switched on, it starts when the project opens', await until(() => up(5481), 25000));
  await b.win.evaluate(() => window.crewsync.previewState('preview')).then(p => check('It is seen as running', !p.isIdle));
  await wait(2500);
  await shot(b, 'dev-running');
  const {execSync} = await import('node:child_process');
  const pid = execSync('netstat -ano').toString().split('\n').find(l => l.includes('127.0.0.1:5481') && l.includes('LISTENING'))?.trim().split(/\s+/).at(-1);
  if (pid) execSync(`taskkill /PID ${pid} /F`);
  check('It is stopped from outside', !!pid);
  check('It starts again by itself', await until(() => up(5481), 25000));
});
await finish(a, b);
