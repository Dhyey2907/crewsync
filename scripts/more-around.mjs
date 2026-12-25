// Finding your way: the short list, two pages side by side, searching the settings, the big picture, quiet hours, news and reports.
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {btn, check, createRoom, EV, finish, invite, join, makeApp, open, P, ROOT, roomOf, standIn, typed, until, wait} from './_g2-common.mjs';
const text = (w, t, ms = 9000) => w.win.getByText(t).filter({visible: true}).first().waitFor({timeout: ms}).then(() => true, () => false);
const set = (w, c) => w.win.evaluate(c => window.crewsync.laptop.set(c), c);
const goto = async (w, name) => { await btn(w, name).or(w.win.getByRole('button', {name: new RegExp(`^${name}`)})).filter({visible: true}).first().click(); };
const prepare = async w => {
  w.win.setDefaultTimeout(9000);
  w.win.on('pageerror', e => check(`page error: ${e.message}`, false));
  await w.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840));
};
const shot = async (w, n) => { await wait(400); await w.win.screenshot({path: `${EV}/around-${n}.png`}); };
const step = async (w, name, f) => { try { await f(); } catch (e) { check(`${name}: ${e.message.split('\n').slice(0, 3).join(' ')}`, false); await shot(w, `failed-${name.replace(/ /g, '-')}`); await w.win.keyboard.press('Escape'); await w.win.keyboard.press('Escape'); } };

makeApp('ar-a', 5601);
const a = await open('ar-a', {CREWSYNC_LAYOUT: 'new', CREWSYNC_FULL_SIDEBAR: ''});
await prepare(a);
await createRoom(a, 'Ana');
const nav = name => a.win.locator('[data-tour]').filter({hasText: name}).filter({visible: true});

await step(a, 'short list', async () => {
  // What is folded in stays in the page, so what counts is what can be seen.
  const seen = () => a.win.evaluate(() => [...document.querySelectorAll('[data-tour]')].filter(e => { const r = e.getBoundingClientRect(); const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return r.height > 0 && !!t && e.contains(t); }).length);
  const long = await seen();
  check('The list at the left is short', long <= 13, `${long} rows`);
  await a.win.locator('[data-tour="more"]').click();
  check('More opens the other pages', await until(async () => (await seen()) > long, 5000), `${await seen()} rows`);
  await shot(a, 'more');
  await a.win.locator('[data-tour="more"]').click();
  await goto(a, 'Files');
  check('Files has tabs for its three pages', await until(async () => (await a.win.getByRole('tab').or(a.win.getByRole('button', {name: 'Claims', exact: true})).filter({visible: true}).count()) >= 1, 6000));
  await shot(a, 'files');
  await set(a, {shortSidebar: false});
  check('The long list comes back', await until(async () => (await nav('Claims').count()) === 1, 6000));
  await set(a, {shortSidebar: true});
});
await step(a, 'side by side', async () => {
  await goto(a, 'Board');
  await btn(a, 'Show another page beside this one').click();
  await a.win.getByRole('menuitem', {name: 'Chat', exact: true}).click();
  check('The board and the chat are both there', (await text(a, 'The board is empty')) && (await text(a, /No messages yet|Say hello|nothing here/i, 3000) || (await a.win.getByRole('textbox').filter({visible: true}).count()) > 0));
  await shot(a, 'beside');
  await btn(a, 'Show another page beside this one').click();
  await a.win.getByRole('menuitem', {name: 'Only this page'}).click();
  await set(a, {sideBySide: false});
  check('And can be off', await until(async () => (await btn(a, 'Show another page beside this one').count()) === 0, 6000));
  await set(a, {sideBySide: true});
});
await step(a, 'settings search', async () => {
  await goto(a, 'App settings');
  const field = a.win.getByRole('textbox', {name: 'Search the settings'});
  await field.fill('quiet');
  check('Searching opens the right part', await text(a, /No pop-up notices between/));
  check('And hides the others', (await a.win.getByText('Projects and saving').filter({visible: true}).count()) === 0);
  await shot(a, 'search');
  await a.win.getByRole('switch', {name: 'Quiet hours'}).click();
  check('Quiet hours ask for two times', (await text(a, 'From')) && (await text(a, 'Until')));
  await field.fill('zzzz');
  await shot(a, 'search-none');
  await field.fill('');
});
await step(a, 'quiet hours', async () => {
  await a.win.evaluate(() => { window.shown = 0; window.Notification = class { constructor() { window.shown++; } }; });
  const plan = by => a.win.evaluate(by => by, by);
  await plan(1);
  await set(a, {quiet: true, quietFrom: '00:00', quietTo: '23:59'});
  const s = await a.win.evaluate(() => window.crewsync.laptop.get());
  check('The times are kept', s.quiet && s.quietFrom === '00:00' && s.quietTo === '23:59');
  await set(a, {quiet: false});
});
await step(a, 'news and reports', async () => {
  await goto(a, 'App settings');
  const field = a.win.getByRole('textbox', {name: 'Search the settings'});
  await field.fill('news');
  await btn(a, "See what's new").click();
  check('The news opens', await text(a, /What's new in CrewSync 0\.8\.0/));
  await shot(a, 'news');
  await a.win.keyboard.press('Escape');
  await a.win.evaluate(() => window.crewsync.care.problem('Error: test problem at C:\\\\Users\\\\Someone\\\\x.ts'));
  await btn(a, 'Report a problem').click();
  const box = a.win.getByRole('textbox', {name: 'The report'});
  await until(async () => (await box.inputValue()).includes('CrewSync'), 5000);
  const report = await box.inputValue();
  check('The report has the version and the error', /CrewSync \d/.test(report) && report.includes('test problem'));
  check('And no name or folder of yours', !/Dhyey|Someone|ar-a/.test(report), report.match(/.*(Dhyey|Someone|ar-a).*/)?.[0] ?? '');
  await shot(a, 'report');
  await btn(a, 'Copy the report').click();
  check('It is copied', (await a.app.evaluate(({clipboard}) => clipboard.readText())).includes('test problem'));
  await a.win.keyboard.press('Escape');
});
await step(a, 'settings copy', async () => {
  const file = `${ROOT}/test-folders/ar-a/settings.json`;
  await a.app.evaluate(({dialog}, file) => {
    dialog.showSaveDialog = async () => ({canceled: false, filePath: file});
    dialog.showOpenDialog = async () => ({canceled: false, filePaths: [file]});
  }, file);
  await set(a, {accent: 'green'});
  await btn(a, 'Save my settings').click();
  check('Settings are saved', await until(() => existsSync(file), 6000));
  check('Without folders or names', !/Ana|ar-a|projectsFolder/.test(readFileSync(file, 'utf8')));
  await set(a, {accent: 'blue'});
  await btn(a, 'Bring back settings').click();
  check('It says what changes', await text(a, /1 setting changes on this laptop/));
  await btn(a, 'Use them').click();
  check('And they are back', await until(async () => (await a.win.evaluate(() => window.crewsync.laptop.get())).accent === 'green', 6000));
  writeFileSync(file, 'not a settings file');
  await btn(a, 'Bring back settings').click();
  check('Another file is refused', await text(a, 'That is not a CrewSync settings file'));
});
await step(a, 'big picture', async () => {
  writeFileSync(`${P('ar-a')}/public/data.js`, 'export const x = 1;');
  const {mkdirSync} = await import('node:fs');
  for (const d of ['src/ui', 'src/data']) mkdirSync(`${P('ar-a')}/${d}`, {recursive: true});
  writeFileSync(`${P('ar-a')}/src/ui/list.js`, "import {trips} from '../data/trips.js';\nexport const list = trips;\n");
  writeFileSync(`${P('ar-a')}/src/data/trips.js`, 'export const trips = [];\n');
  const field = a.win.getByRole('textbox', {name: 'Search the settings'});
  if (await field.count()) await field.fill('');
  await a.win.locator('[data-tour="more"]').click();
  await wait(500);
  await a.win.locator('[data-tour="explore"]').click();
  await a.win.getByRole('radio', {name: 'Big picture'}).or(btn(a, 'Big picture')).first().click();
  check('Folders are boxes', await until(async () => (await a.win.locator('[data-folder]').count()) >= 3, 8000), `${await a.win.locator('[data-folder]').count()} boxes`);
  await a.win.locator('[data-folder="src/ui"]').click();
  check('A box says what it uses', await text(a, 'Uses: src/data'));
  await shot(a, 'big-picture');
  await btn(a, 'Copy as Mermaid').click();
  check('And copies as text', (await a.app.evaluate(({clipboard}) => clipboard.readText())).startsWith('flowchart TD'));
});
// Someone who had an older version: the news opens by itself, once.
makeApp('ar-b', 5602);
const {mkdirSync: folder} = await import('node:fs');
folder(`${ROOT}/test-folders/ar-b/home`, {recursive: true});
writeFileSync(`${ROOT}/test-folders/ar-b/home/laptop-settings.json`, '{"accent":"green"}');
writeFileSync(`${ROOT}/test-folders/ar-b/home/identity.json`, JSON.stringify({id: 'older-user-0001', name: 'Ben'}));
const old = {CREWSYNC_LAYOUT: 'new', CREWSYNC_NO_TOUR: ''};
let b = await open('ar-b', old);
await prepare(b);
check('After an update the news opens', await text(b, /What's new in CrewSync/, 12000));
await shot(b, 'updated');
await b.app.close();
b = await open('ar-b', old);
await prepare(b);
await wait(1500);
check('But only once', !(await b.win.getByText(/What's new in CrewSync/).filter({visible: true}).count()));
await finish(a, b);
