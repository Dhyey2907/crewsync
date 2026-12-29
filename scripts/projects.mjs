// Proof for several projects at once: switching, unread counts, and that one project going down hard
// leaves the other's terminal alone. No AI needed.
import {existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {btn, check, EV, finish, fresh, home, host, idOf, join, open, project, ROOT, seen, until, wait} from './g9-lib.mjs';
import {priv} from './private.mjs';
fresh('ana', 'ben');
const TRIP = `${ROOT}/test-folders/g9-ana/trip-planner`, BAND = `${ROOT}/test-folders/g9-ana/band-site`, SHOP = `${ROOT}/test-folders/g9-ana/shop`;
for (const d of [TRIP, BAND, SHOP]) mkdirSync(d, {recursive: true});
const reg = () => existsSync(`${home('ana')}/open-projects`) ? readdirSync(`${home('ana')}/open-projects`).filter(f => f.endsWith('.json')).flatMap(f => { try { return [JSON.parse(readFileSync(`${home('ana')}/open-projects/${f}`, 'utf8'))]; } catch { return []; } }) : [];
const trip = await host('ana', 'Ana (test)', {CREWSYNC_PROJECT: TRIP});
if (await btn(trip, 'Show terminal').isVisible()) await btn(trip, 'Show terminal').click(); await wait(2500);
await trip.win.locator('.xterm').first().click();
await trip.win.keyboard.type('1..200 | % { Add-Content ticks.txt $_; Start-Sleep -Milliseconds 400 }\r');
const band = await open('ana', {CREWSYNC_PROJECT: BAND});
await btn(band, 'Create a room').click();
await band.win.getByText('Connected', {exact: true}).waitFor();
check('Two projects are open, each in its own room', reg().length === 2);
const ben = await join(band, 'ben', 'Ben (test)');
const room = JSON.parse(readFileSync(`${priv(BAND)}/room.json`, 'utf8'));
const say = message => fetch(`${room.relay}/rooms/${room.roomId}/send`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({memberId: idOf('ben'), message})});
// Windows doesn't let one app give another the focus, so put band-site out of sight to stop "looking" at it.
await band.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].minimize()); await wait(500);
await say({type: 'chat', text: 'New song is up'});
await say({type: 'chat', text: 'Have a listen'});
const menu = () => trip.win.getByRole('button', {name: 'trip-planner', exact: true});
check('The top bar counts what is new in the other project', await until(async () => /trip-planner\s*2/.test((await trip.win.locator('body').first().innerText()).replace(/\n/g, ' '))));
await menu().click();
const card = name => trip.win.getByRole('dialog').getByRole('button', {name: `Open ${name}`});
check('Projects shows the other project and its count', await until(async () => /band-site[\s\S]*2/.test(await trip.win.getByRole('dialog').innerText()) && (await card('band-site').count()) === 1));
await trip.win.screenshot({path: `${EV}/projects-menu.png`});
await band.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].minimize()); await wait(400);
await trip.win.getByRole('dialog').getByText('band-site', {exact: true}).click();
check('Choosing it brings its window to the front', await until(() => band.app.evaluate(({BrowserWindow}) => { const w = BrowserWindow.getAllWindows().find(w => !w.webContents.getURL().endsWith('#mini')); return w.isVisible() && !w.isMinimized() && w.isFocused(); })));
check('Looking at it clears the count', await until(() => reg().find(e => e.dir.endsWith('band-site')).summary.unread === 0));

const trays = () => Promise.all([trip, band].map(w => w.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows().length)));
for (const w of [trip, band]) await w.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].minimize());
const mini = await until(() => [...trip.app.windows(), ...band.app.windows()].find(w => w.url().endsWith('#mini')));
await wait(1200);
check('One small crew window shows both projects', !!mini && /trip-planner[\s\S]*band-site/.test(await mini.locator('body').innerText()) && (await trays()).join() === '2,1', (await trays()).join());
await mini?.screenshot({path: `${EV}/projects-mini.png`});
await trip.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].restore());

const ticks = () => readFileSync(`${TRIP}/ticks.txt`, 'utf8').trim().split(/\s+/).length;
const before = ticks();
process.kill(reg().find(e => e.dir.endsWith('band-site')).pid, 'SIGKILL'); // CrewSync itself, not the wrapper that started it
await wait(2500);
check('One project killed hard: the other terminal keeps working', ticks() > before + 2, `${before} then ${ticks()}`);
check('And it goes from the list', await until(() => trip.win.evaluate(() => window.crewsync.projects.view()).then(v => v.open.length === 1), 15000));

// Opening a folder from the app itself starts a new CrewSync there.
await trip.win.evaluate(() => localStorage.setItem('crewsync.test-choice', 'off'));
await trip.app.evaluate(({dialog}, dir) => { dialog.showOpenDialog = async () => ({canceled: false, filePaths: [dir]}); }, SHOP);
await menu().click();
await trip.win.getByRole('button', {name: 'Open a folder…', exact: true}).click();
const shop = await until(() => reg().find(e => e.dir.endsWith('shop')), 20000);
check('Opening another folder starts it next to this one', !!shop && shop.pid !== trip.app.process().pid, shop?.dir);
check('Its window came up', await until(() => reg().find(e => e.dir.endsWith('shop'))?.summary.project === 'shop' && existsSync(`${home('ana')}/profile`), 10000));
check('It took over the small choices', await until(() => !readdirSync(`${home('ana')}/first-choices`).length));
await trip.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].moveTop()); // a covered window isn't drawn
await menu().click(); await wait(500);
check('A project used before is offered again', await until(async () => (await card('band-site').count()) === 1));
await trip.win.screenshot({path: `${EV}/projects-recent.png`});
await trip.win.keyboard.press('Escape');

// Quit everything from the tray does both.
const gone = new Promise(r => trip.app.process().once('exit', () => r(true)));
await trip.app.evaluate(({Menu}) => { const orig = Menu.buildFromTemplate; Menu.buildFromTemplate = t => { globalThis.__menu = t; return orig(t); }; });
await say({type: 'ping'}); await trip.win.evaluate(() => window.crewsync.laptop.set({accent: 'blue'})); await wait(500);
const label = await trip.app.evaluate(() => { const i = globalThis.__menu?.find(x => /^Quit/.test(x.label ?? '')); setTimeout(() => i?.click(), 200); return i?.label; });
check('"Quit all" in the tray closes every project', label === 'Quit CrewSync (all projects)' && await Promise.race([gone, wait(15000)]) && await until(() => { try { process.kill(shop.pid, 0); return false; } catch { return true; } }), String(label));
if (shop) try { process.kill(shop.pid); } catch {}
await finish(ben);
