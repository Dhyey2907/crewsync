// The Explore page (map, files that break often, tour, timelapse video) and "Why is this here?" in the editor.
import {execFileSync, spawn} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {btn, check, createRoom, EV, finish, invite, join, makeApp, open, P, ROOT, roomOf, id, until, wait} from './_g2-common.mjs';
const shot = async (w, name) => { await wait(450); await w.win.screenshot({path: `${EV}/extras-${name}.png`}); };
const sees = (w, t, ms = 9000) => w.win.getByText(t).first().waitFor({timeout: ms}).then(() => true, () => false);
const hook = (name, who, input) => new Promise(done => {
  const c = spawn(process.execPath, [`${ROOT}/packages/claude-plugin/hooks/${name}.mjs`], {env: {...process.env, CREWSYNC_HOME: `${ROOT}/test-folders/${who}/home`, CREWSYNC_PROJECT: ''}});
  c.on('close', done);
  c.stdin.end(JSON.stringify({session_id: 's1', cwd: P(who).replace(/\//g, '\\'), ...input}));
});

makeApp('ana', 5391); makeApp('ben', 5392);
const root = P('ana');
const put = (f, t) => { mkdirSync(`${root}/${f}`.replace(/\/[^/]*$/, ''), {recursive: true}); writeFileSync(`${root}/${f}`, t); };
const git = (who, ...a) => execFileSync('git', a, {cwd: root, stdio: 'pipe', env: {...process.env, GIT_AUTHOR_NAME: who, GIT_AUTHOR_EMAIL: `${who}@x.test`, GIT_COMMITTER_NAME: who, GIT_COMMITTER_EMAIL: `${who}@x.test`}});
const commit = (who, m) => { git(who, 'add', '-A'); git(who, 'commit', '-q', '-m', m); };
if (existsSync(`${root}/.git`)) check('the test project starts without Git', false);
git('Ana', 'init', '-q');
writeFileSync(`${root}/.gitignore`, '.crewsync\nnode_modules\n');
put('src/main.js', "import {clock} from './clock.js';\nimport {page} from './ui/page.js';\npage(clock());\n");
put('src/clock.js', 'export const clock = () => Date.now();\n');
put('src/ui/page.js', "import './page.css';\nexport const page = t => t;\n");
put('src/ui/page.css', 'body { margin: 0 }\n');
commit('Ana', 'Start the trip planner');
for (let i = 1; i <= 4; i++) { put('src/clock.js', `export const clock = () => Date.now() + ${i};\n`); commit(i % 2 ? 'Ben' : 'Ana', `Fix the clock again, part ${i}`); }
for (let i = 1; i <= 12; i++) { put(`src/ui/part${i}.js`, `export const part${i} = ${i};\n`); commit(i % 3 ? 'Ana' : 'Ben', `Add part ${i}`); }

const ana = await open('ana'), ben = await open('ben');
for (const w of [ana, ben]) { w.win.setDefaultTimeout(9000); w.win.on('pageerror', e => check(`page error: ${e.message}`, false)); await w.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840)); }
await createRoom(ana, 'Ana');
await join(ben, 'Ben', await invite(ana));
const r = roomOf('ana');

// ---- map ----
await btn(ana, 'Explore').click();
const file = name => ana.win.locator(`button[data-file="${name}"]`);
await file('src/main.js').waitFor();
check('The clock is marked: it breaks often', /breaks often/.test(await file('src/clock.js').getAttribute('aria-label')));
await file('src/main.js').click();
check('Picking a file says what it uses', await sees(ana, 'Uses: clock.js, page.js'));
check('Lines are drawn to those files', (await ana.win.locator('svg path[stroke="var(--color-accent)"]').count()) === 2);
await roomOf('ben').post({type: 'claim', paths: ['src/clock.js'], reason: 'fixing it', minutes: 30});
check('Ben shows up on the file they are in', await until(async () => /Ben/.test(await file('src/clock.js').getAttribute('aria-label'))));
await shot(ana, 'map');

// ---- tour ----
await ana.win.getByRole('radio', {name: 'Tour'}).click();
check('Without a tour it offers to write one', await btn(ana, 'Write the tour with my AI').isVisible());
await roomOf('ana').post({type: 'tour_save', text: '## What it is\nA trip planner for friends.\nFile: src/main.js\n\n## The clock\nIt breaks **often**, so be careful.\nFile: src/clock.js'});
check('The tour shows its first stop', await sees(ana, 'Stop 1 of 2'));
await btn(ana, 'Next stop').click();
check('and the next', await ana.win.getByRole('heading', {name: 'The clock'}).waitFor({timeout: 5000}).then(() => true, () => false));
await shot(ana, 'tour');
await btn(ben, 'Explore').click();
await ben.win.getByRole('radio', {name: 'Tour'}).click();
check('Ben gets the same tour', await sees(ben, 'A trip planner for friends.'));

// ---- timelapse ----
await ana.win.getByRole('radio', {name: 'Timelapse'}).click();
await ana.win.locator('canvas').waitFor();
await btn(ana, 'Play').click();
await wait(2500);
await shot(ana, 'timelapse');
await btn(ana, 'Pause').click();
const target = `${ROOT}/test-folders/ana/film`;
await ana.app.evaluate(({dialog}, f) => { dialog.showSaveDialog = async o => ({canceled: false, filePath: `${f}.${o.filters[0].extensions[0]}`}); }, target);
await btn(ana, 'Save as video…').click();
const saved = () => ['mp4', 'webm'].map(e => `${target}.${e}`).find(existsSync);
check('The timelapse is saved as a video', await until(() => saved() && statSync(saved()).size > 20000, 40000), saved() && `${saved().split('.').pop()}, ${Math.round(statSync(saved()).size / 1024)} KB`);

// ---- why ----
await hook('why', 'ana', {hook_event_name: 'UserPromptSubmit', prompt: 'show the time in the header'});
put('src/ui/page.js', "import './page.css';\nexport const page = t => t;\nexport const header = () => new Date();\n");
await hook('why', 'ana', {hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: {file_path: `${root}/src/ui/page.js`.replace(/\//g, '\\'), new_string: 'export const header = () => new Date();'}});
await ana.win.getByRole('radio', {name: 'Map'}).click();
await file('src/ui/page.js').click();
await btn(ana, 'Open file').click();
const code = ana.win.getByRole('textbox', {name: 'Editing src/ui/page.js'});
await code.waitFor();
await code.getByText('header').first().click();
await btn(ana, 'Why is this here?').click();
check('Your own request is shown for the line', await sees(ana, 'show the time in the header'));
await shot(ana, 'why');
await ana.win.getByRole('dialog').getByRole('button', {name: 'Close', exact: true}).last().click();
await code.getByText('import').first().click();
await btn(ana, 'Why is this here?').click();
check('For an older line: who saved it in Git and why', await sees(ana, 'Saved in Git by Ana') && await sees(ana, 'Start the trip planner'));
await btn(ana, "Ask Ben's AI").click();
check("Ben's AI can be asked about it", await until(async () => (await r.state()).chat?.some(c => c.forAi === id('ben') && /line 1 in src\/ui\/page\.js/.test(c.text))));
check('Nothing about requests is in the room', !JSON.stringify(await r.state()).includes('show the time in the header'));
await finish(ana, ben);
