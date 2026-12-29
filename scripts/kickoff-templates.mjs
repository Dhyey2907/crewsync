// Window proof for starting a room from a template (no AI) and the kick-off wizard (one small real Claude
// answer; NO_AI=1 skips it). Needs a real relay at CREWSYNC_RELAY. Run where Playwright is installed.
import {_electron as electron} from 'playwright';
import {mkdirSync, readFileSync, rmSync} from 'node:fs';
import {priv} from './private.mjs';
const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
const T = `${ROOT}/test-folders/kickoff`;
const EV = `${ROOT}/test-folders/evidence`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(!!ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };
rmSync(T, {recursive: true, force: true});
mkdirSync(`${T}/project`, {recursive: true});
mkdirSync(`${T}/home`, {recursive: true});
mkdirSync(EV, {recursive: true});

const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.'], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
  env: {...process.env, CREWSYNC_PROJECT: `${T}/project`, CREWSYNC_HOME: `${T}/home`, CREWSYNC_AI_ARGS: '--model claude-opus-5-5'}}); // test only
const win = await app.firstWindow();
win.on('pageerror', e => { results.push(false); console.log('FAIL page error', e.message); });
const btn = name => win.getByRole('button', {name, exact: true});
try {
  await win.evaluate(() => Object.keys(localStorage).filter(k => k !== 'crewsync.open-settings').forEach(k => localStorage.removeItem(k)));
  await win.getByRole('textbox', {name: 'Your name'}).fill('Ana (test)');
  await btn('Continue').click();

  // ---- a room from a template ----
  await win.getByRole('combobox', {name: 'Start with'}).click();
  await win.getByRole('option', {name: /Hackathon/}).click();
  await win.screenshot({path: `${EV}/g7-create-template.png`});
  await btn('Create a room').click();
  await win.getByText('Pick what goes to the room').waitFor({timeout: 20000});
  const room = JSON.parse(readFileSync(`${priv(`${T}/project`)}/room.json`, 'utf8'));
  const me = JSON.parse(readFileSync(`${T}/home/identity.json`, 'utf8')).id;
  const state = () => fetch(`${room.relay}/rooms/${room.roomId}/state?member=${me}`).then(r => r.json());
  let s = await state();
  check('The new room opens the template to check first; nothing is in the room yet', s.board.length === 0 && s.notes.length === 0);
  await wait(500);
  await win.screenshot({path: `${EV}/g7-template-review.png`});
  await win.getByRole('checkbox', {name: 'Add task 7'}).click();
  await win.getByRole('textbox', {name: 'Task 1', exact: true}).fill('Agree what the demo shows');
  await win.getByRole('combobox', {name: 'Role for Ana (test)'}).click();
  await win.getByRole('option', {name: 'Frontend'}).click();
  await btn('Add 6 tasks, 3 notes and 1 role').click();
  await wait(1500);
  s = await state();
  check('Only the ticked and edited parts went to the room', s.board.length === 6 && s.board[0].title === 'Agree what the demo shows' && !s.board.some(t => /pitch/.test(t.title)) && s.notes.length === 3 && s.members[0].role === 'Frontend');
  await win.reload();
  await win.getByText('Connected', {exact: true}).first().waitFor({timeout: 20000});
  await wait(1000);
  check('The template is offered once', !(await win.getByText('Pick what goes to the room').isVisible()));

  // ---- goal in a real room ----
  await btn('Progress').click();
  await btn('Set a goal').click();
  await win.getByRole('textbox', {name: 'What are we working towards?'}).fill('A demo people can try');
  await btn('Save goal').click();
  await wait(700);
  await btn('Keep daily totals').click();
  await win.getByRole('heading', {name: 'Over time'}).waitFor();
  await wait(500);
  s = await state();
  check('Goal and daily totals work on the real relay', s.goal?.text === 'A demo people can try' && s.track?.tz === Intl.DateTimeFormat().resolvedOptions().timeZone);
  await win.screenshot({path: `${EV}/g7-progress-empty.png`});

  // ---- kick-off with your AI ----
  await win.getByRole('button', {name: /^Board/}).first().click();
  await btn('Kick off a project').click();
  await wait(500);
  await win.screenshot({path: `${EV}/g7-kickoff.png`});
  if (!process.env.NO_AI) {
    await win.getByRole('textbox', {name: 'What are you building?'}).fill('A small web page where friends vote on where to eat tonight. Plain HTML and a tiny Node server.');
    const t0 = Date.now();
    await btn('Ask my AI for a plan').click();
    await win.getByText('Pick what goes to the room').waitFor({timeout: 200_000});
    await wait(400);
    await win.screenshot({path: `${EV}/g7-kickoff-plan.png`});
    const n = await win.getByRole('checkbox', {name: /^Add task/}).count();
    const before = (await state()).board.length;
    check('My AI proposed tasks, and none of them are in the room yet', n >= 3 && before === 6, `${n} tasks in ${Math.round((Date.now() - t0) / 1000)} s`);
    for (let i = 2; i <= n; i++) await win.getByRole('checkbox', {name: `Add task ${i}`, exact: true}).click();
    const first = await win.getByRole('textbox', {name: 'Task 1', exact: true}).inputValue();
    await win.getByRole('button', {name: /^Add 1 task/}).click();
    await wait(1500);
    s = await state();
    check('Only the ticked one was added', s.board.length === 7 && s.board.at(-1).title === first, first);
  } else await btn('Cancel').click();

  // ---- the switch ----
  await btn('Room settings').click();
  await win.getByRole('switch', {name: 'Kick-off and room templates'}).click();
  await wait(300);
  check('Switched off, the kick-off button is gone', !(await btn('Kick off a project').isVisible()));
} catch (e) {
  check(`Stopped: ${e.message.split('\n')[0]}`, false);
  await win.screenshot({path: `${EV}/g7-stopped.png`}).catch(() => {});
}
await app.close();
console.log(`${results.filter(Boolean).length}/${results.length} ${results.every(Boolean) ? 'PASS' : 'FAIL'}`);
process.exit(results.every(Boolean) ? 0 : 1);
