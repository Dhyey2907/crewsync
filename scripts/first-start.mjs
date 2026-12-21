// The installed app opens with no questions: a CrewSync folder in the home folder at first, then the last
// project opened. Also switches project from the top bar. Needs release/win-unpacked (npx electron-builder --win --dir).
import {_electron as electron} from 'playwright';
const ROOT = 'C:/dev/crewsync/test-folders/np';
const env = {...process.env, CREWSYNC_HOME: `${ROOT}/home`};
delete env.CREWSYNC_PROJECT;
const launch = () => electron.launch({executablePath: 'C:/dev/crewsync/apps/desktop/release/win-unpacked/CrewSync.exe', colorScheme: 'dark', env});
const results = [];
const check = (n, ok, x = '') => { results.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${n}${x ? ` (${x})` : ''}`); };
let app = await launch();
let win = await app.firstWindow();
const welcome = await win.getByText('Welcome to CrewSync').waitFor({timeout: 15000}).then(() => true, () => false);
check('First start goes straight to the app, no folder question', welcome);
await win.getByRole('textbox', {name: 'Your name'}).fill('Pat');
await win.getByRole('button', {name: 'Continue', exact: true}).click();
const footer = await win.getByText(/CrewSync$/).last().innerText().catch(() => '');
check('It opens a CrewSync folder in the home folder', /Laptop\\CrewSync$/.test(footer), footer);
await win.screenshot({path: 'C:/dev/crewsync/test-folders/ui/after/13-first-start.png'});
// Switch project: the folder dialog is answered by the test.
await app.evaluate(({dialog}, p) => { dialog.showOpenDialog = async () => ({canceled: false, filePaths: [p]}); }, `${ROOT}/other`.replace(/\//g, '\\'));
await win.getByRole('button', {name: 'CrewSync', exact: true}).click();
await win.getByRole('menuitem', {name: 'Open another project folder…'}).click();
await app.waitForEvent('close', {timeout: 15000}).catch(() => {});
await new Promise(r => setTimeout(r, 3000));
// Start it again by hand: it should open the folder picked last time, still without asking.
const {execSync} = await import('node:child_process');
try { execSync('taskkill /IM CrewSync.exe /F', {stdio: 'ignore'}); } catch {}
app = await launch();
win = await app.firstWindow();
await win.getByText(/other$/).last().waitFor({timeout: 15000}).catch(() => {});
const f2 = await win.getByText(/other$/).last().innerText().catch(() => '');
check('After switching, the next start opens the new folder without asking', /np\\other$/.test(f2), f2);
await win.screenshot({path: 'C:/dev/crewsync/test-folders/ui/after/14-switched.png'});
await app.close();
console.log(results.every(Boolean) ? 'PASS' : 'FAIL');
