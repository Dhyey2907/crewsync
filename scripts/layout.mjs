// The new layout: sidebar, your AI in the middle with a message box, tools at the right, and the way back to the
// classic layout. A stand-in "claude" notes what gets typed into it, so no AI plan is used.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {delimiter} from 'node:path';
import {btn, check, createRoom, EV, finish, id, invite, join, makeApp, open, ROOT, roomOf, until, wait} from './_g2-common.mjs';
const BIN = `${ROOT}/test-folders/layout-bin`;
mkdirSync(BIN, {recursive: true});
writeFileSync(`${BIN}/fake.mjs`, `import {appendFileSync} from 'node:fs';
const log = t => appendFileSync(process.env.CREWSYNC_HOME + '/typed.txt', t + '\\n');
log('START ' + process.argv.slice(2).join(' '));
console.log('stand-in AI is ready');
let line = '';
process.stdin.setRawMode?.(true);
process.stdin.on('data', d => { for (const c of d.toString()) if (c === '\\r' || c === '\\n') { log('LINE ' + line); console.log('> ' + line); line = ''; } else if (c === '\\x1b') log('ESC'); else line += c; });
`);
writeFileSync(`${BIN}/claude.cmd`, `@"${process.execPath}" "%~dp0fake.mjs" %*\r\n`);
const pathName = Object.keys(process.env).find(k => k.toLowerCase() === 'path');
const env = {[pathName]: BIN.replace(/\//g, '\\') + delimiter + process.env[pathName], CREWSYNC_LAYOUT: 'new'};
const typed = who => { try { return readFileSync(`${ROOT}/test-folders/${who}/home/typed.txt`, 'utf8'); } catch { return ''; } };
const shot = async (w, name) => { await wait(450); await w.win.screenshot({path: `${EV}/layout-${name}.png`}); };
const size = (w, width, height) => w.app.evaluate(({BrowserWindow}, s) => BrowserWindow.getAllWindows()[0].setContentSize(...s), [width, height]);
const box = w => w.win.getByPlaceholder(/^Message /).or(w.win.getByRole('textbox', {name: /^Message|message/})).first();
const say = async (w, text) => { await box(w).click(); await w.win.keyboard.type(text); await w.win.keyboard.press('Enter'); };
const pick = async (w, name) => { await w.win.getByRole('combobox', {name: 'Send to'}).or(w.win.getByRole('button', {name: /^Send to/})).first().click(); await w.win.getByRole('option', {name}).first().click(); };
const fits = w => w.win.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && document.documentElement.scrollHeight <= innerHeight + 1);

makeApp('ana', 5391); makeApp('ben', 5392);
const ana = await open('ana', env), ben = await open('ben', env);
for (const w of [ana, ben]) { w.win.setDefaultTimeout(8000); w.win.on('pageerror', e => check(`page error: ${e.message}`, false)); await size(w, 1360, 840); }
await createRoom(ana, 'Ana');
const code = await invite(ana);
await join(ben, 'Ben', code);
check('The window opens on your AI', await ana.win.getByText('Your AI', {exact: true}).first().isVisible());
check('The sidebar shows both people', await until(async () => (await ana.win.getByRole('button', {name: /Ana \(you\).*online/}).count()) && (await ana.win.getByRole('button', {name: /Ben.*online/}).count())));
await shot(ana, 'ai');

await say(ana, 'make the header calmer');
check('The first message starts the AI with it', await until(() => /START[\s\S]*make the header calmer/.test(typed('ana')), 20000), typed('ana').slice(0, 80));
await wait(1500);
await say(ana, 'and keep the logo');
check('The next one is typed into it', await until(() => /LINE and keep the logo/.test(typed('ana'))));
await shot(ana, 'ai-running');
await pick(ana, /^Ben(?!'s)/);
await say(ana, 'only for you, Ben');
const r = roomOf('ana');
check('A message to Ben goes to Ben only', await until(async () => (await r.state()).chat?.some(c => c.text === 'only for you, Ben' && c.to === id('ben'))));
await pick(ana, /^Everyone/);
await say(ana, 'my key is ghp_0123456789abcdefghijklmnopqrstuvwxyz');
await wait(500);
check('A key is not sent to the room', !(await r.state()).chat?.some(c => /ghp_/.test(c.text)));
check('Nothing for others was typed into the AI', !/only for you|ghp_/.test(typed('ana')));

for (const [name, file] of [['Room', 'room'], ['Chat', 'chat'], ['Board', 'board'], ['Progress', 'progress'], ['Teamwork', 'teamwork'], ['Terminals', 'terminals'], ['Project health', 'health'], ['App settings', 'app-settings'], ['Room settings', 'room-settings']]) {
  await ana.win.getByRole('button', {name: new RegExp(`^${name}( \\d+)?$`)}).first().click();
  await shot(ana, file);
  check(`${name} opens and fits`, await fits(ana));
}
await btn(ana, 'Your AI').click();
for (const name of ['Notes', 'Project files', 'File sharing', 'Claims', 'Git', 'Rules', 'Undo and look back', 'Browser']) {
  await btn(ana, name).click();
  check(`${name} opens at the right, next to your AI`, (await ana.win.getByRole('button', {name: 'Close side panel'}).isVisible()) && (await box(ana).isVisible()) && (await fits(ana)));
  if (/Notes|Git|Browser/.test(name)) await shot(ana, `pane-${name.toLowerCase()}`);
}
await btn(ana, 'Close side panel').click();
check('The AI kept running through all of that', (typed('ana').match(/START/g) ?? []).length === 1);
await size(ana, 960, 620);
await shot(ana, 'small');
check('A small window still fits', await fits(ana));
await size(ana, 1360, 840);
await ana.win.evaluate(() => window.crewsync.laptop.set({mode: 'light'}));
await ana.win.emulateMedia({colorScheme: 'light'});
await shot(ana, 'light');
await btn(ana, 'Room').click();
await shot(ana, 'light-room');
await ana.win.emulateMedia({colorScheme: 'dark'});
await ana.win.evaluate(() => window.crewsync.laptop.set({mode: 'dark', messageBox: false}));
await btn(ana, 'Your AI').click();
check('The message box can be turned off', await until(async () => !(await ana.win.getByPlaceholder('Message your AI').count())));
await ana.win.evaluate(() => window.crewsync.laptop.set({messageBox: true, layout: 'classic'}));
await wait(500);
check('Picking the classic layout leaves the running AI alone', (typed('ana').match(/START/g) ?? []).length === 1 && (await btn(ana, 'Your AI').isVisible()));
await ana.app.close();
const again = await open('ana', env);
check('The classic layout is there after opening again', await again.win.getByRole('button', {name: 'Show terminal'}).waitFor({timeout: 15000}).then(() => true, () => false));
await shot(again, 'classic');
await finish(again, ben);
