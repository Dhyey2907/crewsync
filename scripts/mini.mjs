// Proof for closing to the tray and the small crew window. No AI needed.
import {readFileSync, existsSync} from 'node:fs';
import {btn, check, EV, finish, fresh, home, host, idOf, join, post, until, wait} from './g9-lib.mjs';
fresh('ana', 'ben');
const ana = await host('ana', 'Ana (test)');
const ben = await join(ana, 'ben', 'Ben (test)');
const main = f => ana.app.evaluate(f);
// The project window is the one that is not the small one.
const vis = () => main(({BrowserWindow}) => { const o = {}; for (const w of BrowserWindow.getAllWindows()) { const mini = w.webContents.getURL().endsWith('#mini'); o[mini ? 'mini' : 'win'] = {shown: w.isVisible() && !w.isMinimized(), top: w.isAlwaysOnTop(), b: w.getBounds()}; } return o; });
const big = (what) => ana.app.evaluate(({BrowserWindow}, what) => { BrowserWindow.getAllWindows().find(w => !w.webContents.getURL().endsWith('#mini'))[what](); }, what);

check('No small window while CrewSync is open', !(await vis()).mini?.shown);
if (await btn(ana, 'Show terminal').isVisible()) await btn(ana, 'Show terminal').click();
await wait(2500);
await ana.win.locator('.xterm').first().click();
await ana.win.keyboard.type('1..60 | % { Add-Content ticks.txt $_; Start-Sleep -Milliseconds 500 }\r');

// The close button asks.
await big('close');
const dlg = ana.win.getByRole('dialog');
check('Closing asks first', await dlg.getByText('Keep CrewSync running?').waitFor().then(() => true, () => false));
await wait(400);
await ana.win.screenshot({path: `${EV}/mini-close-question.png`});
await dlg.getByRole('button', {name: 'Cancel'}).click();
check('Cancel keeps the window', (await vis()).win.shown);
await big('close');
await dlg.getByText('Always do this').click();
await dlg.getByRole('button', {name: 'Keep running in the tray'}).click();
check('The window goes to the tray and the small window comes up on top', await until(async () => { const v = await vis(); return !v.win?.shown && v.mini?.shown && v.mini.top; }), JSON.stringify(await vis()));
const mini = await until(() => ana.app.windows().find(w => w.url().endsWith('#mini')));
await post('ben', {type: 'set_task', task: 'Trip filters', files: ['src/Trips.tsx']});
await post('ben', {type: 'ai_state', state: 'working', detail: 'editing Trips.tsx'});
await post('ben', {type: 'chat', text: 'Are you there?'});
await post('ana', {type: 'ai_state', state: 'waiting', detail: 'wants to run npm test'});
const has = t => mini.getByText(t).first().waitFor({timeout: 8000}).then(() => true, () => false);
check("It shows what a teammate's AI does", await has('AI editing Trips.tsx'));
check('It says when my AI needs me', await has('Your AI is waiting for your OK: wants to run npm test'));
check('It counts new chat messages', await until(async () => /(^|\n)1(\n|$)/.test(await mini.locator('body').innerText())));
await wait(500);
await mini.screenshot({path: `${EV}/mini-window.png`});
const v = await vis();
const text = await mini.evaluate(() => ({need: document.querySelector('#root').scrollHeight, have: innerHeight}));
check('Everything fits in it', text.need <= text.have + 1, JSON.stringify({...text, b: v.mini.b}));
const ticks = () => existsSync(`${home('ana')}/../project/ticks.txt`) ? readFileSync(`${home('ana')}/../project/ticks.txt`, 'utf8').trim().split(/\s+/).length : 0;
const t1 = ticks(); await wait(2500);
check('The terminal keeps working in the tray', ticks() > t1, `${t1} then ${ticks()}`);
check('My crew still sees me online', await ben.win.getByText('2 of 2 online').isVisible());

await mini.getByRole('button', {name: 'Open project'}).click();
check('Open brings CrewSync back and the small one goes', await until(async () => { const v = await vis(); return v.win.shown && !v.mini?.shown; }));
await big('minimize');
check('Minimising shows it too', await until(async () => (await vis()).mini?.shown));
await mini.getByRole('button', {name: 'Put this away'}).click();
check('It can be put away', await until(async () => !(await vis()).mini?.shown));
await big('restore');
await btn(ana, 'App settings').click();
await ana.win.getByRole('switch', {name: 'Small crew window when minimised'}).click();
await big('minimize'); await wait(1200);
check('With the switch off it never shows', !(await vis()).mini?.shown);
await big('restore');

// Quit is a real quit, and the choice is remembered.
check('The choice is remembered', JSON.parse(readFileSync(`${home('ana')}/laptop-settings.json`, 'utf8')).onClose === 'tray');
const pid = ana.app.process().pid;
const gone = new Promise(r => ana.app.process().once('exit', () => r(true)));
await ana.win.getByRole('combobox', {name: 'When I close the window', exact: true}).click();
await ana.win.getByRole('option', {name: 'Quit', exact: true}).click();
await wait(400);
await big('close').catch(() => {});
check('Set to quit, closing really quits', await Promise.race([gone, wait(8000).then(() => false)]), `pid ${pid}`);
await finish(ben);
