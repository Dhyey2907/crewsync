// The message box as a floating tray: out, dragged, used on another page and next to the browser, folded, put back,
// and still there after opening again. A stand-in "claude" notes what gets typed, so no AI plan is used.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {delimiter} from 'node:path';
import {btn, check, createRoom, EV, finish, invite, join, makeApp, open, ROOT, roomOf, until, wait} from './_g2-common.mjs';
const BIN = `${ROOT}/test-folders/tray-bin`;
mkdirSync(BIN, {recursive: true});
writeFileSync(`${BIN}/fake.mjs`, `import {appendFileSync} from 'node:fs';
const log = t => appendFileSync(process.env.CREWSYNC_HOME + '/typed.txt', t + '\\n');
log('START'); console.log('stand-in AI is ready');
let line = '';
process.stdin.setRawMode?.(true);
process.stdin.on('data', d => { for (const c of d.toString()) if (c === '\\r' || c === '\\n') { log('LINE ' + line); line = ''; } else line += c; })
`);
writeFileSync(`${BIN}/claude.cmd`, `@"${process.execPath}" "%~dp0fake.mjs" %*\r\n`);
const pathName = Object.keys(process.env).find(k => k.toLowerCase() === 'path');
const env = {[pathName]: BIN.replace(/\//g, '\\') + delimiter + process.env[pathName], CREWSYNC_LAYOUT: 'new'};
const typed = () => { try { return readFileSync(`${ROOT}/test-folders/tray-a/home/typed.txt`, 'utf8'); } catch { return ''; } };
makeApp('tray-a', 5471); makeApp('tray-b', 5472);
const site = createServer((_, r) => r.setHeader('content-type', 'text/html').end('<h1>A page</h1>')).listen(5473, '127.0.0.1');

let a = await open('tray-a', env);
const b = await open('tray-b', env);
const ready = async w => {
  w.win.setDefaultTimeout(8000);
  w.win.on('pageerror', e => check(`page error: ${e.message}`, false));
  await w.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840));
};
await ready(a); await ready(b);
await createRoom(a, 'Ana');
await join(b, 'Ben', await invite(a));

const tray = () => a.win.getByRole('region', {name: 'Message tray'});
const bar = () => a.win.getByRole('group', {name: /^Move the message tray/});
const input = () => a.win.getByPlaceholder(/^Message /).or(a.win.getByRole('textbox', {name: /message/i})).first();
const shot = async n => { await wait(450); await a.win.screenshot({path: `${EV}/tray-${n}.png`}); };
const drag = async (x, y) => {
  const r = await bar().boundingBox();
  const [sx, sy] = [r.x + 30, r.y + r.height / 2];
  await a.win.mouse.move(sx, sy); await a.win.mouse.down();
  await a.win.mouse.move(sx + 5, sy + 5); await a.win.mouse.move(x + 30, y, {steps: 6}); await a.win.mouse.up();
  await wait(200);
};
const whole = async () => { const r = await tray().boundingBox(); const [w, h] = await a.win.evaluate(() => [innerWidth, innerHeight]); return r.x >= 0 && r.y >= 0 && r.x + r.width <= w && r.y + r.height <= h; };
const say = async t => { await input().click(); await a.win.keyboard.type(t); await a.win.keyboard.press('Enter'); };

check('It starts in its place, not floating', (await input().isVisible()) && !(await tray().count()));
await input().click(); await a.win.keyboard.type('half a thought');
await btn(a, 'Float').click();
check('Float makes it a tray', await tray().waitFor().then(() => true, () => false));
check('What was half written is still there', await a.win.getByText('half a thought').isVisible());
await a.win.keyboard.press('Escape');
await input().click(); await a.win.keyboard.press('Control+A'); await a.win.keyboard.press('Delete');
await drag(500, 200);
const at = await tray().boundingBox();
check('It goes where it is dragged', Math.abs(at.x - 500) < 40 && Math.abs(at.y - 200) < 40);
await shot('ai');
await drag(3000, 3000);
check('Dragged out of the window it stays whole inside', await whole());
await drag(500, 300);
await bar().focus(); const before = await tray().boundingBox();
await a.win.keyboard.press('ArrowLeft'); await wait(200);
check('Arrow keys move it too', (await tray().boundingBox()).x < before.x - 10);

await a.win.getByRole('button', {name: /Start Claude Code/}).first().click();
check('The AI is running', await until(() => /START/.test(typed())));
await btn(a, 'Board').click();
check('It floats over other pages', await tray().isVisible());
await say('make the header calmer');
check('Written on the Board, typed into your AI', await until(() => /LINE make the header calmer/.test(typed())));
await shot('board');

await btn(a, 'Browser').click();
const address = a.win.getByRole('textbox', {name: /address/i}).or(a.win.getByPlaceholder(/address|localhost/i)).first();
await address.fill('http://127.0.0.1:5473/'); await address.press('Enter');
const page = () => a.win.evaluate(() => { const r = document.querySelector('[data-browser-page]').getBoundingClientRect(); return {left: r.left, right: r.right, width: r.width}; });
const viewShown = () => a.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].contentView.children.some(v => v.webContents?.getURL().includes('5473') && v.getVisible()));
check('The page shows', await until(viewShown));
await drag((await page()).left + 60, 400);
const r1 = await tray().boundingBox(), p1 = await page();
check('Dropped on the browser it moves off the page', r1.x + r1.width <= p1.left + 1 && (await whole()));
check('and the page can be used again', await until(viewShown));
await shot('browser');
await btn(a, 'Close side panel').click();

const tall = (await tray().boundingBox()).height;
await btn(a, 'Fold the tray').click(); await wait(200);
check('It folds to its bar', (await tray().boundingBox()).height < tall / 2);
await shot('folded');
await btn(a, 'Open the tray').click();
await a.win.getByRole('combobox', {name: 'Send to'}).or(a.win.getByRole('button', {name: /^Send to/})).first().click();
await a.win.getByRole('option', {name: /^Ben(?!'s)/}).first().click();
await say('only for you, Ben');
check('It writes to a teammate too', await until(async () => (await roomOf('tray-a').state()).chat?.some(c => c.text === 'only for you, Ben' && c.to)));
check('and says so in the tray', await tray().getByText(/Sent to Ben only/).isVisible());

await a.win.evaluate(() => window.crewsync.laptop.set({mode: 'light'})); await a.win.emulateMedia({colorScheme: 'light'});
await shot('light');
await a.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(960, 620)); await wait(400);
check('In a small window it is still whole', await whole());
await shot('small');
const last = await tray().boundingBox();
await a.app.close();
a = await open('tray-a', env); a.win.setDefaultTimeout(15000);
await a.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(960, 620));
await tray().waitFor(); await wait(700);
check('Opened again, it floats where it was', Math.abs((await tray().boundingBox()).x - last.x) < 3);
await btn(a, 'Board').click();
await btn(a, 'Put it back').click();
check('Put back, it leaves the other pages', await until(async () => !(await tray().count()) && !(await input().isVisible().catch(() => false))));
await btn(a, 'Your AI').click();
check('and is under your AI again', (await input().isVisible()) && !(await tray().count()));
await a.win.evaluate(() => window.crewsync.laptop.set({messageFloat: true, messageBox: false})); await wait(300);
check('With the message box off there is no tray', !(await tray().count()));
site.close();
await finish(a, b);
