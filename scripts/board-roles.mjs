// Proof for the board, roles, bugs, the clash warning and "Keep my AI on board tasks". Two real windows,
// real Claude Code. Run where Playwright is installed.
import {_electron as electron} from 'playwright';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {priv} from './private.mjs';
const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
const EV = `${ROOT}/test-folders/evidence`;
const P = who => `${ROOT}/test-folders/${who}/project`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };
async function open(who) {
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.'], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_PROJECT: P(who), CREWSYNC_HOME: `${ROOT}/test-folders/${who}/home`, CREWSYNC_AI_ARGS: '--permission-mode acceptEdits --model claude-opus-5-5'}}); // test only
  return {app, win: await app.firstWindow()};
}
const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
const id = who => JSON.parse(readFileSync(`${ROOT}/test-folders/${who}/home/identity.json`, 'utf8')).id;
writeFileSync(`${P('ben')}/README.md`, '# Trp planner\n');

const ana = await open('ana');
await ana.win.getByRole('textbox', {name: 'Your name'}).fill('Ana (test)');
await btn(ana, 'Continue').click();
await btn(ana, 'Create a room').click();
await ana.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
await btn(ana, 'Invite').click();
const code = (await ana.win.getByRole('dialog').getByRole('heading', {level: 2}).innerText()).trim();
await btn(ana, 'Done').click();
const ben = await open('ben');
await ben.win.getByRole('textbox', {name: 'Your name'}).fill('Ben (test)');
await btn(ben, 'Continue').click();
await ben.win.getByRole('textbox', {name: 'Invite code'}).fill(code);
await btn(ben, 'Join').click();
await ana.win.getByText('2 of 2 online').waitFor({timeout: 20000});
const room = JSON.parse(readFileSync(`${priv(P('ana'))}/room.json`, 'utf8'));
const post = (who, message) => fetch(`${room.relay}/rooms/${room.roomId}/send`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({memberId: id(who), message})});
const state = () => fetch(`${room.relay}/rooms/${room.roomId}/state?member=${id('ana')}`).then(r => r.json());

// Clash: Ana and Ben in the same folder.
await post('ana', {type: 'set_task', task: 'Trip filters', files: ['src/trips/filters.ts']});
await post('ben', {type: 'set_task', task: 'Trip sorting', files: ['src/trips/sort.ts']});
check("Ana's card for Ben warns he's working near her", await ana.win.getByText('Working near you, in src/trips').waitFor({timeout: 10000}).then(() => true, () => false));
await post('ana', {type: 'set_task', task: null, files: []});
await post('ben', {type: 'set_task', task: null, files: []});

// Ben is Backend. Ana fills the board through the window.
await ben.win.getByRole('button', {name: 'Board', exact: true}).click();
await ben.win.getByRole('combobox', {name: 'My role'}).click().catch(() => {});
await ben.win.getByRole('option', {name: 'Backend'}).click();
await ana.win.getByRole('button', {name: 'Board', exact: true}).click();
const add = async (kind, title, role) => {
  await btn(ana, kind === 'bug' ? 'Report a bug' : 'Add a task').click();
  const d = ana.win.getByRole('dialog');
  await d.getByRole('textbox').first().fill(title);
  if (role) { await d.getByRole('combobox', {name: 'Who it suits'}).click(); await ana.win.getByRole('option', {name: role}).click(); }
  await d.getByRole('button', {name: kind === 'bug' ? 'Report it' : 'Add it'}).click();
  await wait(500);
};
await add('task', 'Create hello.txt in the project containing the word hi', 'Backend');
await add('task', 'Restyle the header', 'Frontend');
await add('bug', "README.md says 'Trp planner', it should say 'Trip planner'");
check('Three items on the board, the bug marked as a bug', (await state()).board.length === 3 && (await state()).board.some(t => t.kind === 'bug'));
await ana.win.screenshot({path: `${EV}/board-ana.png`});

// Ben switches on "Keep my AI on board tasks" and touches nothing else.
await ben.win.getByText('Keep my AI on board tasks').click();
for (let i = 0; i < 300; i++) {
  const t = await ben.win.locator('.xterm-rows').last().innerText().catch(() => '');
  if (/Yes, I trust this folder/.test(t)) { await ben.win.locator('.xterm').last().click(); await ben.win.keyboard.press('ArrowDown'); await ben.win.keyboard.press('Enter'); }
  const b = (await state()).board;
  if (b.filter(x => x.status === 'done').length >= 2) break;
  await wait(2000);
}
const b = (await state()).board;
const s = title => b.find(x => x.title.startsWith(title));
check("Ben's AI fixed the bug first and marked it done", s('README.md says')?.status === 'done' && readFileSync(`${P('ben')}/README.md`, 'utf8').includes('Trip planner'));
check("Then it took the Backend task by itself, did it and marked it done", s('Create hello.txt')?.status === 'done' && existsSync(`${P('ben')}/hello.txt`));
check("The Frontend task was left for someone else", s('Restyle the header')?.status === 'todo');
await ana.win.screenshot({path: `${EV}/board-ana-after.png`});
await ben.app.close(); await ana.app.close();
console.log(results.every(Boolean) ? 'PASS' : 'FAIL');
