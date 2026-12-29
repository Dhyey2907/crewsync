// Proof for: the Projects window and a folder per project, autosave, versions, copies, several terminals,
// "@Ben's AI", prompts to the clipboard, and app/room settings. Two real windows; a stand-in for Claude
// writes down what is typed into it. The AI tools are called on the real MCP server.
import {_electron as electron} from 'playwright';
import {spawn} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {delimiter} from 'node:path';
import {priv} from './private.mjs';
const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
const T = `${ROOT}/test-folders/eight`;
const EV = `${ROOT}/test-folders/evidence`;
const apps = [], results = [], others = [];
const wait = ms => new Promise(r => setTimeout(r, ms));
const check = (name, ok, extra = '') => { results.push(!!ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };
const until = async (f, ms = 9000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(150)) { const v = await Promise.resolve().then(f).catch(() => false); if (v) return v; } return false; };
const reg = who => { try { return readdirSync(`${T}/${who}/home/open-projects`).filter(f => f.endsWith('.json')).map(f => JSON.parse(readFileSync(`${T}/${who}/home/open-projects/${f}`, 'utf8'))); } catch { return []; } };
const stopOthers = () => { for (const pid of others.splice(0)) try { process.kill(pid); } catch {} };
let clip = null;
const end = async code => {
  if (clip !== null && apps[0]) await apps[0].evaluate(({clipboard}, t) => clipboard.writeText(t), clip).catch(() => {});
  stopOthers();
  for (const a of apps) await a.close().catch(() => {});
  process.exit(code);
};
process.on('uncaughtException', async e => { console.log(`FAIL STOPPED ${String(e?.stack ?? e).slice(0, 900)}`); await end(1); });
rmSync(T, {recursive: true, force: true});
mkdirSync(EV, {recursive: true});
mkdirSync(`${T}/bin`, {recursive: true});
// Stays open like an AI does; "ASK" makes it show a permission question until it gets Enter.
writeFileSync(`${T}/bin/fake.mjs`, `import {appendFileSync} from 'node:fs';
const log = t => appendFileSync(process.env.CREWSYNC_HOME + '/typed.txt', t + '\\n');
log('START ' + process.argv.slice(2, 3).join(' '));
let line = '', asking = false;
const got = t => { log((asking ? 'ANSWER ' : 'LINE ') + t); if (asking) { asking = false; console.log('thanks\\n'.repeat(60) + '-'.repeat(2100)); } else if (t.includes('ASK')) { asking = true; console.log('\\nDo you want to make this edit?\\n > 1. Yes\\n   2. No\\n\\nEsc to cancel'); } };
process.stdin.setRawMode?.(true);
process.stdin.on('data', d => { for (const c of d.toString()) if (c === '\\r' || c === '\\n') { got(line); line = ''; } else line += c; });
`);
writeFileSync(`${T}/bin/claude.cmd`, `@"${process.execPath}" "%~dp0fake.mjs" %*\r\n`);

async function open(who, project) {
  for (const d of [project, `${T}/${who}/home`, `${T}/${who}/data`]) mkdirSync(d, {recursive: true});
  const pathName = Object.keys(process.env).find(k => k.toLowerCase() === 'path');
  const PATH = `${T}/bin`.replace(/\//g, '\\') + delimiter + process.env[pathName];
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.', `--user-data-dir=${T}/${who}/data`], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
    env: {...process.env, [pathName]: PATH, CREWSYNC_PROJECT: project, CREWSYNC_HOME: `${T}/${who}/home`}});
  apps.push(app);
  const win = await app.firstWindow();
  win.setDefaultTimeout(12000);
  win.on('pageerror', e => check(`page error (${who}): ${e.message}`, false));
  return {app, win, who, project, home: `${T}/${who}/home`};
}
const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
const sees = (w, text, ms = 9000) => w.win.getByText(text).first().waitFor({timeout: ms}).then(() => true, () => false);
const shot = (w, name) => w.win.screenshot({path: `${EV}/eight-${name}.png`}).catch(e => console.log(`no picture ${name}: ${e.message.split('\n')[0]}`));
const typed = w => { try { return readFileSync(`${w.home}/typed.txt`, 'utf8'); } catch { return ''; } };
const chat = async (w, text) => { if (!(await w.win.getByRole('textbox', {name: 'Message the room'}).isVisible())) await btn(w, 'Chat').click(); await w.win.getByRole('textbox', {name: 'Message the room'}).fill(text); await btn(w, 'Send').click(); };

// ---- first start, and a folder for each project ----
const ana = await open('ana', `${T}/ana/work/site`);
writeFileSync(`${ana.project}/notes.txt`, 'one\n');
writeFileSync(`${ana.project}/.env`, 'KEY=1\n');
check('The first page also asks where projects go', await sees(ana, 'Where your projects go'));
await ana.win.getByRole('textbox', {name: 'Your name'}).fill('Ana');
await shot(ana, '1-welcome');
await btn(ana, 'Continue').click();
const FOLDER = `${T}/ana/home/projects`;
check('That place is made and kept', await until(() => existsSync(FOLDER)));
await btn(ana, 'site').click();
check('The project name opens all projects', await sees(ana, 'New projects') || await sees(ana, 'New project'));
await btn(ana, 'New project').click();
await ana.win.getByRole('textbox', {name: 'Project name'}).fill('Trip planner');
await shot(ana, '2-new-project');
await btn(ana, 'Make it').click();
const trip = await until(() => reg('ana').find(e => e.dir.endsWith('Trip planner')), 25000);
if (trip) others.push(trip.pid);
check('A new project gets its own folder and opens', trip && existsSync(`${FOLDER}/Trip planner`), trip?.dir);
await wait(1500);
await ana.app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].moveTop());
await btn(ana, 'site').click();
await wait(700);
check('It is in the list, marked open', await sees(ana, /^Open, not in a room$/));
await shot(ana, '3-projects');
await btn(ana, 'New project').click();
await ana.win.getByRole('textbox', {name: 'Project name'}).fill('trip planner');
await btn(ana, 'Make it').click();
check('The same name twice is refused', await sees(ana, /already have a project called/));
await ana.win.keyboard.press('Escape');
stopOthers();

// ---- a room, and Ben joins into a folder of his own ----
await btn(ana, 'Create a room').click();
await ana.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
check('Files are shared from the start, as the switch said', JSON.parse(readFileSync(`${priv(ana.project)}/room.json`, 'utf8')).files === true);
const invite = async () => (await ana.win.evaluate(() => window.crewsync.makeInvite())).data.code;
const ben0 = await open('ben', `${T}/ben/first`);
await ben0.win.getByRole('textbox', {name: 'Your name'}).fill('Ben');
await btn(ben0, 'Continue').click();
await btn(ben0, 'first').click();
await btn(ben0, 'Join with a code').click();
await ben0.win.getByRole('dialog').getByRole('textbox', {name: 'Invite code'}).fill('ABCD-EFG-HJK');
await ben0.win.getByRole('textbox', {name: 'Name it on your laptop'}).fill('Site with Ana');
await btn(ben0, 'Join and open').click();
const BENS = `${T}/ben/home/projects/Site with Ana`;
check('A wrong code leaves no folder behind', (await until(() => btn(ben0, 'Join and open').isEnabled())) && !existsSync(BENS));
await ben0.win.getByRole('dialog').getByRole('textbox', {name: 'Invite code'}).fill(await invite());
await btn(ben0, 'Join and open').click();
const benOpen = await until(() => reg('ben').find(e => e.dir.endsWith('Site with Ana')), 25000);
if (benOpen) others.push(benOpen.pid);
check('Joining makes a folder that is in the room', benOpen && JSON.parse(readFileSync(`${priv(BENS)}/room.json`, 'utf8')).files === true);
await wait(1500);
stopOthers();
apps.splice(apps.indexOf(ben0.app), 1);
await ben0.app.close();
rmSync(`${T}/ben/home/open-projects`, {recursive: true, force: true});
const ben = await open('ben', BENS);
await ben.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});

// ---- saving ----
await btn(ana, 'Project files').click();
await ana.win.getByText('notes.txt', {exact: true}).first().click();
const code = ana.win.getByRole('textbox', {name: 'Editing notes.txt'});
await code.click();
await ana.win.keyboard.press('Control+End');
await ana.win.keyboard.type('two');
check('Typing saves by itself', await until(() => readFileSync(`${ana.project}/notes.txt`, 'utf8') === 'one\ntwo'));
check('And says so', await sees(ana, /^Saved/));
check("It lands in Ben's folder by itself", await until(() => readFileSync(`${BENS}/notes.txt`, 'utf8') === 'one\ntwo', 15000));
await btn(ana, 'History').click();
check('Both versions are listed', await until(async () => (await ana.win.getByRole('dialog').getByText(/Today, /).count()) === 2));
await ana.win.getByRole('dialog').getByText(/Today, /).last().click();
check('It shows what is different', await sees(ana, 'What changes if you go back'));
await shot(ana, '4-history');
await btn(ana, 'Go back to this version').click();
check('Going back works', await until(() => readFileSync(`${ana.project}/notes.txt`, 'utf8') === 'one\n'));
check('The replaced version is kept', await until(async () => (await ana.win.evaluate(() => window.crewsync.saved.versions('notes.txt'))).length >= 2));
await ana.win.getByRole('dialog').getByRole('button', {name: 'Close', exact: true}).click();
check('Ben gets that too', await until(() => readFileSync(`${BENS}/notes.txt`, 'utf8') === 'one\n', 15000));
const saveTo = f => ana.app.evaluate(({dialog}, file) => { dialog.showSaveDialog = async () => ({canceled: false, filePath: file}); }, f);
await saveTo(`${T}/copy.txt`);
await btn(ana, 'Save a copy…').click();
check('A copy can go anywhere', await until(() => readFileSync(`${T}/copy.txt`, 'utf8') === 'one\n'));
await saveTo(`${T}/site.zip`);
// In the new layout the open file took the place of the project files.
if (!(await btn(ana, 'Save as zip…').isVisible())) await btn(ana, 'Project files').click();
await btn(ana, 'Save as zip…').click();
await until(() => existsSync(`${T}/site.zip`));
await wait(500);
const zip = existsSync(`${T}/site.zip`) ? readFileSync(`${T}/site.zip`, 'latin1') : '';
check('The zip has the project without its secrets', zip.includes('site/notes.txt') && !zip.includes('.env') && !zip.includes('.crewsync'));
check('No secret in the versions kept', !(await ana.win.evaluate(() => window.crewsync.saved.history())).files.some(f => f.path === '.env'));

// ---- several terminals ----
if (await btn(ana, 'Show terminal').isVisible()) await btn(ana, 'Show terminal').click();
await btn(ana, 'New terminal').click();
check('A second terminal opens, only for me', (await sees(ana, 'Terminal 2')) && (await sees(ana, /^(Only you can see this|Private)$/)));
await btn(ana, 'New terminal').click();
await wait(2500);
await ana.win.evaluate(f => { window.crewsync.pty.write('extra-2', `echo second > "${f}/t2.txt"\r`); window.crewsync.pty.write('extra-3', 'ping -n 60 127.0.0.1\r'); }, T);
check('Each runs its own command', await until(() => existsSync(`${T}/t2.txt`), 15000));
const more = async item => { await btn(ana, 'More terminal actions').or(ana.win.getByRole('button', {name: /terminal actions/i})).first().click(); await ana.win.getByRole('menuitem', {name: item}).click(); };
await more('Show side by side');
await wait(600);
check('Two are visible side by side', (await ana.win.locator('.xterm:visible').count()) === 2, String(await ana.win.locator('.xterm:visible').count()));
const widths = await ana.win.locator('.xterm:visible').evaluateAll(l => l.map(e => Math.round(e.getBoundingClientRect().width)));
check('Both get the same room', Math.abs(widths[0] - widths[1]) < 30, widths.join(' and '));
await shot(ana, '5-terminals');
await more('Rename this terminal');
await ana.win.getByRole('textbox', {name: 'Terminal name'}).fill('Server');
await btn(ana, 'Rename').click();
check('It can be renamed', await sees(ana, 'Server'));
await more('Close this terminal');
check('Closing asks when something runs', await sees(ana, 'Close Server?'));
await btn(ana, 'Stop and close').click();
check('Then it is gone', await until(async () => !(await ana.win.getByText('Server', {exact: true}).isVisible())));

// ---- @Ben's AI ----
await btn(ana, 'Chat').click();
await btn(ben, 'Chat').click();
await wait(2500); // Ben's shell
await chat(ana, "@Ben's AI which port does the server use?");
check('Ben is asked first', await sees(ben, 'Ana wants to write to your AI'));
check('Ana sees it waits for Ben', await sees(ana, /waiting for Ben's OK/));
check('Nothing was typed yet', typed(ben) === '');
await shot(ben, '6-ask');
await btn(ben, 'Only this time').click();
check("Then it starts Ben's AI with the message", await until(() => /START .*which port/.test(typed(ben)), 15000), typed(ben).slice(0, 90));
check('Ana sees it was given', await sees(ana, /given to it/));
await wait(1500);
await chat(ana, "@ben ai ASK about colours");
check('Only this time means asking again', await sees(ben, 'Ana wants to write to your AI'));
await btn(ben, 'Always allow Ana').click();
check('The next one is typed into the running AI', await until(() => /LINE .*ASK about colours/.test(typed(ben)), 15000));
await wait(1200);
await chat(ana, "@Ben's AI number three");
await wait(4000);
check('While the AI asks Ben for his OK, nothing answers for him', !typed(ben).includes('ANSWER') && !typed(ben).includes('number three'));
await ben.win.evaluate(() => window.crewsync.pty.write('mine', '\r'));
check('After Ben answers, the message goes in', await until(() => /ANSWER \nLINE .*number three/.test(typed(ben)), 15000));
await shot(ana, '7-chat');

// ---- picking an AI under "To" ----
const pick = async name => { await ana.win.getByRole('combobox', {name: 'To'}).click(); await wait(300); if (name === "Ben's AI") await shot(ana, '10-to-ai'); await ana.win.getByRole('option', {name}).click(); };
await pick("Ben's AI");
await chat(ana, 'picked from the list');
check("Picking Ben's AI under To sends it there, without typing @", await until(() => /LINE .*picked from the list/.test(typed(ben)), 15000));
await pick('Your AI');
check('Your own AI is in the list too', await ana.win.getByPlaceholder('Ask your AI').isVisible());
await pick('Everyone in the room');
await chat(ana, 'just for people');
await wait(1500);
check('Back to everyone, no AI gets it', (await sees(ben, 'just for people')) && !typed(ben).includes('just for people'));

// ---- the AI's own tools ----
async function tool(w, name, args) {
  const p = spawn(process.execPath, [`${ROOT}/apps/desktop/dist-electron/mcp.mjs`], {env: {...process.env, CREWSYNC_HOME: w.home, CREWSYNC_PROJECT: w.project}, cwd: w.project});
  let out = '';
  p.stdout.on('data', d => (out += d));
  const say = m => p.stdin.write(JSON.stringify({jsonrpc: '2.0', ...m}) + '\n');
  const reply = n => until(() => out.split('\n').filter(Boolean).map(l => JSON.parse(l)).find(m => m.id === n), 12000);
  say({id: 1, method: 'initialize', params: {protocolVersion: '2025-03-26', capabilities: {}, clientInfo: {name: 'proof', version: '1'}}});
  await reply(1);
  say({method: 'notifications/initialized'});
  await wait(1500);
  say({id: 2, method: 'tools/call', params: {name, arguments: args}});
  const r = await reply(2);
  p.kill();
  return r?.result?.content?.[0]?.text ?? JSON.stringify(r);
}
clip = await ana.app.evaluate(({clipboard}) => clipboard.readText());
const read = () => ana.app.evaluate(({clipboard}) => clipboard.readText());
await tool(ana, 'copy_prompt', {title: 'Header redesign', prompt: 'Make the header calmer.\nKeep the logo.'});
check("A prompt the AI writes is in Ana's clipboard", await until(async () => (await read()).replace(/\r/g, '') === 'Make the header calmer.\nKeep the logo.'));
check('A small notice says so', await sees(ana, 'Copied to your clipboard: Header redesign'));
await ana.win.evaluate(() => window.crewsync.laptop.set({copyPrompts: false}));
await tool(ana, 'copy_prompt', {title: 'x', prompt: 'must not be copied'});
await wait(1500);
check('Switched off, the clipboard is left alone', !(await read()).includes('must not'));
const said = await tool(ana, 'message_ai', {person: 'Ben', message: 'Is the header file free?'});
check("Ana's AI writes to Ben's AI", /Sent to Ben's AI/.test(said) && (await until(() => /from Ana's AI.*Is the header file free/.test(typed(ben)), 15000)), said.slice(0, 90));
await ben.win.evaluate(() => window.crewsync.laptop.set({aiMessages: false}));
await wait(600);
await chat(ana, "@Ben's AI one more");
check('Switched off, Ana is told and nothing is typed', (await sees(ana, /doesn't let others write to their AI/)) && !typed(ben).includes('one more'));

// ---- two settings pages ----
await ben.win.evaluate(() => window.crewsync.laptop.set({aiMessages: true}));
await btn(ben, 'App settings').click();
check('App settings: only this laptop', (await sees(ben, 'For CrewSync on this laptop, in every project.')) && !(await ben.win.getByText('Leave room').first().isVisible()));
await shot(ben, '8-app-settings');
await btn(ben, 'Room settings').click();
check('Room settings: this room', (await sees(ben, 'For Site with Ana and the room it is in.')) && (await sees(ben, 'Ana may always write to your AI')));
await shot(ben, '9-room-settings');
const bad = results.filter(r => !r).length;
console.log(`${results.length - bad}/${results.length} ${bad ? 'FAIL' : 'PASS'}`);
await end(bad ? 1 : 0);
