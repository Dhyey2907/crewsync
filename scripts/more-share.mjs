// The project page, templates, and low power mode.
import {existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {btn, check, createRoom, EV, finish, inPage, makeApp, open, P, roomOf, ROOT, shoot, standIn, tool, until, wait} from './_g2-common.mjs';
import {priv} from './private.mjs';
const A = 'ana8';
makeApp(A, 5401);
const root = P(A);
writeFileSync(`${root}/.gitignore`, 'private.txt\n'); writeFileSync(`${root}/private.txt`, 'mine');
mkdirSync(`${root}/.claude`, {recursive: true}); writeFileSync(`${root}/.claude/settings.json`, '{"enabledPlugins":{"context-mode@context-mode":false}}');
const ana = await open(A, standIn());
ana.win.setDefaultTimeout(9000); ana.win.on('pageerror', e => check(`page error: ${e.message}`, false));
await ana.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840));
await createRoom(ana, 'Ana');
const r = roomOf(A);
const set = c => ana.win.evaluate(x => window.crewsync.laptop.set(x), c);
const sees = (t, ms = 9000) => ana.win.getByText(t).first().waitFor({timeout: ms}).then(() => true, () => false);
const shot = async name => { await wait(450); await ana.win.screenshot({path: `${EV}/more-${name}.png`}); };
const box = `${ROOT}/test-folders/${A}/home/out`; mkdirSync(box, {recursive: true});
await ana.app.evaluate(({dialog}, dir) => { dialog.showSaveDialog = async (...a) => ({canceled: false, filePath: `${dir}/${a.at(-1).defaultPath.split(/[\\/]/).pop()}`}); }, box);

// ---- project page ----
await btn(ana, 'Browser').or(ana.win.getByRole('tab', {name: 'Browser'})).first().click();
await btn(ana, 'Start project').click();
check('The app runs', await until(() => inPage(ana, 'document.title'), 25000));
await tool(A, 'explain_change', {what: 'You can add a trip <b>and</b> see it at once.', files: ['public/index.html']});
await tool(A, 'explain_change', {what: 'Prices show in rupees.', files: ['public/app.js']});
await btn(ana, 'Explore').or(ana.win.getByRole('tab', {name: 'Explore'})).first().click();
await ana.win.getByRole('radio', {name: 'Project page'}).click();
await ana.win.getByRole('textbox', {name: 'Name', exact: true}).fill('Trip planner');
await ana.win.getByRole('textbox', {name: 'What it is'}).fill('Plan trips with friends.');
await ana.win.getByRole('textbox', {name: /Where to try it/}).fill('javascript:alert(1)');
check('A link that is not a web address is refused', await sees('This is not a web address, so it is left out'));
await ana.win.getByRole('textbox', {name: /Where to try it/}).fill('trips.example.com');
await ana.win.getByRole('checkbox', {name: 'Prices show in rupees.'}).click();
// The preview runs no scripts at all, so it is judged from the outside: its source, and a picture of it.
const frame = ana.win.locator('iframe[title="How the page looks"]');
await frame.scrollIntoViewIfNeeded(); await wait(600);
const src = await frame.getAttribute('srcdoc');
check('The page can be seen first', /<h1>Trip planner<\/h1>/.test(src) && src.includes('You can add a trip &lt;b&gt;and&lt;/b&gt; see it at once.') && !/scripts/.test(await frame.getAttribute('sandbox')));
check('with a picture of the running app', /<img src="data:image\/jpeg;base64,[A-Za-z0-9+\/=]{5000,}"/.test(src));
const {width, height} = await frame.boundingBox();
const dark = await ana.app.evaluate(async ({nativeImage}, png) => { const i = nativeImage.createFromBuffer(Buffer.from(png, 'base64')); const b = i.toBitmap(); const n = new Set(); for (let k = 0; k < b.length; k += 4) n.add(b[k] >> 4); return n.size; }, (await frame.screenshot()).toString('base64'));
check('and it is really drawn', width > 400 && height > 300 && dark > 6, `${dark} shades`);
await shot('page'); await shoot(ana, 'more-page-real');
await btn(ana, 'Save the page…').click();
check('It is saved as one file', await until(() => existsSync(`${box}/project.html`)));
const html = readFileSync(`${box}/project.html`, 'utf8');
check('with who made it, and without what I left out', /<h2>Who made it<\/h2>\s*<p>Ana<\/p>/.test(html) && !/rupees/.test(html) && /trips\.example\.com/.test(html));
check('and nothing in it that runs or loads', !/<script|https?:\/\/(?!trips\.example)|src="(?!data:)/.test(html));

// ---- templates ----
await ana.win.evaluate(d => window.crewsync.projects.setFolder(d), `${ROOT}/test-folders/${A}/home/projects`); await wait(500);
const projects = async () => { await ana.win.getByRole('button', {name: /^project$|^Projects/}).first().click(); await btn(ana, 'Templates').waitFor(); };
await projects();
await btn(ana, 'Templates').click();
await ana.win.getByRole('textbox', {name: 'Make one from the project that is open'}).fill('Small website');
await btn(ana, 'Make the template').click();
check('A template from this project', await sees('Your template is ready.') && await sees('Small website'));
await shot('templates');
await btn(ana, 'Save Small website to send it').click();
check('It can be saved to send', await until(() => existsSync(`${box}/Small website.zip`)));
// The names in the zip, read without CrewSync's own reader.
function readZip(file) {
  const b = readFileSync(file);
  const out = [];
  for (let at = b.indexOf('PK\x01\x02', 0, 'latin1'); at >= 0; at = b.indexOf('PK\x01\x02', at + 46, 'latin1')) out.push(b.toString('utf8', at + 46, at + 46 + b.readUInt16LE(at + 28)));
  return out;
}
const names = readZip(`${box}/Small website.zip`);
check('No secrets, ignored files or AI settings in it', names.includes('Small website/public/index.html') && !names.some(n => /\.env|private|\.claude|\.crewsync/.test(n)), names.join(' '));
await ana.app.evaluate(({dialog}, f) => { dialog.showOpenDialog = async () => ({canceled: false, filePaths: [f]}); }, `${box}/Small website.zip`);
await btn(ana, 'Add one from a file…').click();
check('The same name twice is refused', await sees('You already have a template called "Small website"'));
writeFileSync(`${box}/Broken.zip`, 'this is not a zip file at all, really not');
await ana.app.evaluate(({dialog}, f) => { dialog.showOpenDialog = async () => ({canceled: false, filePaths: [f]}); }, `${box}/Broken.zip`);
await btn(ana, 'Add one from a file…').click();
check('A broken file too', await sees("This file can't be used: it is not a zip"));

// ---- low power ----
const look = () => ana.win.evaluate(() => ({on: document.documentElement.hasAttribute('data-low-power'), t: getComputedStyle(document.querySelector('button')).transitionDuration}));
check('Low power is off at first', !(await look()).on);
await set({lowPower: 'battery'});
await ana.app.evaluate(({powerMonitor}) => powerMonitor.emit('on-ac')); await wait(200);
check('With "when on battery", nothing changes while plugged in', !(await look()).on);
await ana.app.evaluate(({powerMonitor}) => powerMonitor.emit('on-battery'));
check('Unplugged it switches on, without animations', await until(async () => { const l = await look(); return l.on && l.t.split(',').every(x => parseFloat(x) < 0.001); }), JSON.stringify(await look()));
await ana.app.evaluate(({powerMonitor}) => powerMonitor.emit('on-ac'));
check('Plugged in again it goes off', await until(async () => !(await look()).on));
await set({lowPower: 'on'});
check('Always on works too', await until(async () => (await look()).on));
await btn(ana, 'Start a project from Small website').click();
check('Dialogs still work without animations', await ana.win.getByRole('combobox', {name: 'Start from'}).innerText().then(t => /Small website/.test(t)));

// ---- a project from the template ----
await ana.win.getByRole('textbox', {name: 'Project name'}).fill('Second app');
await btn(ana, 'Make it').click();
const second = `${ROOT}/test-folders/${A}/home/projects/Second app`;
check('A new project starts with the files of the template', await until(() => existsSync(`${second}/public/index.html`) && existsSync(`${second}/server.mjs`), 15000), existsSync(second) ? readdirSync(second).join(' ') : 'no folder');
check('and has no room or secrets from the old one', !existsSync(`${second}/.env`) && !existsSync(`${second}/private.txt`) && !(existsSync(`${priv(second)}/room.json`)));
await set({templates: false, projectPage: false});
check('Switched off, the project page is gone', await until(async () => !(await ana.win.getByRole('radio', {name: 'Project page'}).count())));
// The new project runs in a process of its own, which ends with its window.
await Promise.race([ana.app.close().catch(() => {}), wait(5000)]);
spawnSync('powershell', ['-NoProfile', '-Command', `$all = Get-CimInstance Win32_Process -Filter "name='electron.exe'"; $mine = $all | Where-Object {$_.CommandLine -match 'test-folders.${A}.home'}; $all | Where-Object {$_.ProcessId -in $mine.ParentProcessId} | ForEach-Object {Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue}`]);
await finish();
