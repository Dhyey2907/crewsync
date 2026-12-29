// Early warnings between laptops, a test on a friend's laptop, and swapped tasks with their unfinished files.
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {btn, check, createRoom, EV, finish, invite, join, makeApp, open, P, roomOf, standIn, toAi, typed, until, wait} from './_g2-common.mjs';
import {priv} from './private.mjs';
const [A, B] = ['cl-a', 'cl-b'];
makeApp(A, 5551); makeApp(B, 5552);
const put = (who, files) => { for (const [p, t] of Object.entries(files)) { mkdirSync(`${P(who)}/${p}`.replace(/\/[^/]*$/, ''), {recursive: true}); writeFileSync(`${P(who)}/${p}`, t); } };
const read = (who, p) => readFileSync(`${P(who)}/${p}`, 'utf8');
const git = (who, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.t', '-c', 'core.autocrlf=false', ...a], {cwd: P(who), stdio: 'pipe'}).toString();
const lines = Array.from({length: 20}, (_, i) => `line ${i + 1}`).join('\n') + '\n';
const same = {
  'package.json': JSON.stringify({name: 'trip-planner', private: true, type: 'module', scripts: {dev: 'node server.mjs', build: 'node -e "console.log(1)"', test: 'node check.mjs'}, dependencies: {'@crewsync-test/none': '*'}}, null, 2),
  'check.mjs': "import {readFileSync} from 'node:fs';\nconst t = readFileSync('list.txt', 'utf8');\nif (t.includes('broken')) { console.error('list is broken on ' + process.cwd()); process.exit(1); }\nconsole.log('all good');\n",
  'list.txt': lines, 'other.txt': lines, 'mine.txt': 'start\n', 'both.txt': 'start\n',
  'src/api.js': 'export function load(id) {\n  return id;\n}\nexport const old = 1;\n',
  'src/app.js': "import {load} from './api.js';\n\nexport const first = () => load(1);\n",
  '.gitignore': 'node_modules\n.env*\n.crewsync\n',
};
for (const w of [A, B]) { put(w, same); put(w, {'node_modules/@crewsync-test/none/package.json': JSON.stringify({name: '@crewsync-test/none', version: w === A ? '2.0.0' : '1.0.0'})}); git(w, 'init', '-q'); git(w, 'add', '.'); git(w, 'commit', '-qm', 'start'); }
put(A, {'.env': 'TOKEN=not-for-anyone\nMAIL_KEY=value-nobody-sees\n'});
const env = {...standIn({name: 'cl-bin'}), CREWSYNC_LAYOUT: 'new', CREWSYNC_SCAN_MS: '1500', npm_config_offline: 'true'};
const [a, b] = await Promise.all([open(A, env), open(B, env)]);
for (const w of [a, b]) {
  w.win.setDefaultTimeout(9000);
  w.win.on('pageerror', e => check(`page error: ${e.message}`, false));
  await w.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840));
}
const shot = async (n, w = a) => { await wait(500); await w.win.screenshot({path: `${EV}/clash-${n}.png`}); };
const text = (w, t, ms = 12000) => w.win.getByText(t).filter({visible: true}).first().waitFor({timeout: ms}).then(() => true, () => false);
const step = async (name, f) => { try { await f(); } catch (e) { check(`${name}: ${e.message.split('\n').slice(0, 3).join(' ')}`, false); await shot(`failed-${name.replace(/ /g, '-')}-a`); await shot(`failed-${name.replace(/ /g, '-')}-b`, b); for (const w of [a, b]) await w.win.keyboard.press('Escape'); } };
const view = w => w.win.evaluate(() => window.crewsync.ahead.view());
const health = w => w.win.getByRole('button', {name: /^Project health/}).first().click();
await createRoom(a, 'Ana');
await join(b, 'Ben', await invite(a));
const r = roomOf(A), rb = roomOf(B);

await step('change that arrived', async () => {
  const set = (w, contract) => w.win.evaluate(c => window.crewsync.ahead.set({contract: c}), contract);
  await set(a, true); await set(b, true);
  put(A, {'src/api.js': same['src/api.js'].replace('load(id)', 'load(id, options)')});
  await health(b);
  check('With file sharing the change arrives, and the old use of it is named', await text(b, /Ana changed load\(id\) to load\(id, options\)\. That is in your copy already, and it is still used the old way in src\/app\.js, line 3/, 20000));
  put(A, {'src/app.js': same['src/app.js'].replace('load(1)', 'load(1, {})')});
  check('Put right, the warning goes', await until(async () => (await view(b)).broken.length === 0 && read(B, 'src/app.js').includes('load(1, {})'), 20000));
  put(A, {'src/api.js': same['src/api.js'], 'src/app.js': same['src/app.js']});
  await until(() => read(B, 'src/api.js') === same['src/api.js'] && read(B, 'src/app.js') === same['src/app.js'], 20000);
  await set(a, false); await set(b, false);
  await a.win.evaluate(() => window.crewsync.files.enable(false)); await b.win.evaluate(() => window.crewsync.files.enable(false));
});

await step('warnings', async () => {
  put(A, {'list.txt': lines.replace('line 5\n', 'from ana\n'), 'other.txt': lines.replace('line 2\n', 'ana\n'), 'src/api.js': 'export function load(id, options) {\n  return id;\n}\n'});
  put(B, {'list.txt': lines.replace('line 5\n', 'from ben\n'), 'other.txt': lines.replace('line 15\n', 'ben\n')});
  await health(a); await health(b);
  const v = await view(a);
  check('All four are off at first, asking for a test is on', !v.settings.clash && !v.settings.contract && !v.settings.versions && !v.settings.secrets && v.settings.tryout);
  const names = ["Warn when unfinished changes won't fit together", 'Warn when a change breaks code that uses it', 'Compare installed package versions', "Tell me about settings I'm missing"];
  for (const n of names) await a.win.getByRole('switch', {name: n}).click();
  check('Alone it says nobody else has it on', await text(a, /Nobody else has this on yet/));
  await wait(2500);
  check('Someone with it off is sent nothing to look at', (await view(b)).clashes.length === 0 && !(await text(b, 'list.txt', 500)));
  for (const n of names) await b.win.getByRole('switch', {name: n}).click();
  check('Both hear about the clash, with the line', (await text(a, /You and Ben both changed line 5 in different ways/)) && (await text(b, /You and Ana both changed line 5 in different ways/)));
  check('The same file in other places is no clash', (await view(a)).clashes.map(c => c.path).join() === 'list.txt');
  check('Ben hears what breaks and where', await text(b, /Ana changed load\(id\) to load\(id, options\)\. You use it in src\/app\.js, line 3/));
  check('Something nobody uses is not reported', (await view(b)).broken.length === 1);
  check('Other versions of a package are found', await text(b, /You have 1\.0\.0, Ana has 2\.0\.0/));
  check('A missing setting is named', await text(b, /Ana has this in \.env and you don't/));
  check('But never its value', !/value-nobody-sees|not-for-anyone/.test(JSON.stringify(await view(b)) + JSON.stringify(await r.state())));
  await b.win.getByText('Unfinished changes', {exact: true}).scrollIntoViewIfNeeded();
  await shot('warnings', b);
  await b.win.getByText('MAIL_KEY', {exact: true}).scrollIntoViewIfNeeded();
  await shot('setup', b);
});

await step('fixes', async () => {
  await btn(b, 'Add an empty one').click();
  check('The empty line is there', await until(() => /^MAIL_KEY=$/m.test(read(B, '.env'))));
  check('It is off the list', await until(async () => (await view(b)).missing.length === 0));
  await btn(b, "Use Ana's version").click();
  check('The install runs where you see it', await until(async () => /npm(\.cmd)? install .?@crewsync-test\/none@2\.0\.0/.test(await b.win.locator('.xterm-rows').first().innerText())));
  await shot('install', b);
  put(A, {'list.txt': lines});
  check('A clash that is gone goes away', await until(async () => (await view(b)).clashes.length === 0, 15000));
});

await step('test on their laptop', async () => {
  put(A, {'list.txt': `${lines}broken\n`, 'extra/new.txt': 'only here'});
  await health(a);
  await btn(a, 'Ask a friend').click();
  check('You see what will run there', await text(a, /build: node -e/));
  await shot('ask', a);
  await btn(a, 'Ask').click();
  check('You wait for their yes', await text(a, /Waiting for Ben to say yes/));
  check('Ben is asked on any page', await text(b, /Ana asks to test their version on your laptop/));
  await btn(b, 'Look').click();
  check('Ben sees the commands and the warning', (await text(b, /test: node check\.mjs/)) && (await text(b, /This runs Ana's code on your laptop/)));
  await shot('look', b);
  check('Nothing has run yet', !existsSync(`${priv(P(B))}/try`) || readdirSync(`${priv(P(B))}/try`).filter(f => !f.startsWith('.')).length === 0);
  await btn(b, 'Yes, run it').click();
  check('The result comes back', await text(a, /On Ben's laptop: Build passed, Tests failed/, 60000));
  check('With what went wrong, from their folder', await text(a, /list is broken on .*cl-b/));
  await shot('result', a);
  check("Ben's own files stayed as they were", read(B, 'list.txt').includes('from ben') && !existsSync(`${P(B)}/extra`));
  check('The copy is gone', await until(() => readdirSync(`${priv(P(B))}/try`).filter(f => !f.startsWith('.')).length === 0, 15000));
  put(A, {'list.txt': lines});
  await btn(a, 'Ask a friend').click(); await btn(a, 'Ask').click();
  await btn(b, 'Look').click(); await btn(b, 'No').click();
  check('A no is a no', await text(a, /Ben said no/));
  await b.win.evaluate(() => window.crewsync.ahead.set({tryout: false}));
  await btn(a, 'Ask a friend').click(); await btn(a, 'Ask').click();
  check('Switched off, Ben is not asked', (await text(a, /switched this off/)) && !(await text(b, /asks to test/, 500)));
});

await step('swap', async () => {
  await r.post({type: 'set_task', task: 'Login page', files: []}); await rb.post({type: 'set_task', task: 'Price list', files: []});
  put(A, {'mine.txt': 'ana was here\n', 'both.txt': 'from ana\n'}); put(B, {'both.txt': 'from ben\n', 'bens.txt': 'half done\n'});
  await btn(a, 'Room').first().click();
  await btn(a, 'Actions for Ben').click();
  await a.win.getByRole('menuitem', {name: 'Swap tasks'}).click();
  check('You see what you give and get', (await text(a, 'You give: Login page')) && (await text(a, 'You get: Price list')));
  check('Your unfinished files are listed', await a.win.getByRole('checkbox', {name: 'mine.txt'}).isChecked());
  await a.win.getByRole('checkbox', {name: 'other.txt'}).click();
  await a.win.getByRole('textbox', {name: 'Where you are with it'}).fill('The form is done, the checks are left.');
  await shot('swap-ask', a);
  await btn(a, 'Ask to swap').click();
  check('Ben is asked, with the note', await text(b, /You would get "Login page" and give "Price list".*The form is done/));
  await btn(b, 'Look and swap').click();
  await b.win.getByRole('textbox', {name: 'Where you are with it'}).fill('Prices are typed in, not checked.');
  await btn(b, 'Yes, swap').click();
  check('Both tasks change hands', await until(async () => { const m = (await r.state()).members; return m.find(x => x.name === 'Ana').task === 'Price list' && m.find(x => x.name === 'Ben').task === 'Login page'; }));
  check('Unfinished files arrive', await until(() => read(B, 'mine.txt') === 'ana was here\n' && existsSync(`${P(A)}/bens.txt`), 15000));
  check('A file both changed is put aside', read(B, 'both.txt') === 'from ben\n' && readFileSync(`${priv(P(B))}/swapped/both.txt`, 'utf8') === 'from ana\n');
  check('A file left out stays home', !read(B, 'other.txt').includes('ana'));
  check('It says so', await text(b, /Your own version of .*both\.txt.* differs/));
  await shot('swap-done', b);
  await toAi(b); await btn(b, 'Start Claude Code').click();
  await until(() => /START/.test(typed(B))); await wait(1500);
  await btn(b, 'Tell my AI').click();
  check('Your AI gets the task, the note and the files', await until(() => /I now work on: "Login page"[\s\S]*The form is done[\s\S]*mine\.txt/.test(typed(B)), 15000));
  await a.win.evaluate(() => window.crewsync.laptop.set({swapSeats: false}));
  await btn(a, 'Room').first().click(); await btn(a, 'Actions for Ben').click();
  check('It can be off', (await a.win.getByRole('menuitem', {name: /Swap tasks/}).count()) === 0);
});
await finish(a, b);
