// Window proof for group 6 without using any AI: pipelines by hand, who the expert is, catch-up, unfinished
// work, model choice, cost guess, shared prompts, and the switches. Run where Playwright is installed.
import {_electron as electron} from 'playwright';
import {spawnSync} from 'node:child_process';
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {priv} from './private.mjs';
const ROOT = process.env.CREWSYNC_ROOT;
const EV = `${ROOT}/test-folders/evidence`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(!!ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };
const sees = (loc, ms = 10000) => loc.first().waitFor({timeout: ms}).then(() => true, () => false);
const P = who => `${ROOT}/test-folders/g6-${who}/project`;
const H = who => `${ROOT}/test-folders/g6-${who}/home`;
mkdirSync(EV, {recursive: true});
for (const w of ['ana', 'ben']) { rmSync(`${ROOT}/test-folders/g6-${w}`, {recursive: true, force: true}); mkdirSync(P(w), {recursive: true}); mkdirSync(H(w), {recursive: true}); }
async function open(who) {
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.'], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_PROJECT: P(who), CREWSYNC_HOME: H(who), CREWSYNC_AI_ARGS: '--permission-mode acceptEdits --model claude-opus-5-5'}});
  return {app, win: await app.firstWindow()};
}
const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
const page = (w, name) => w.win.getByRole('radio', {name, exact: true});
const shot = (w, n) => w.win.screenshot({path: `${EV}/g6-${n}.png`});
const pick = async (w, scope, label, option) => { await scope.getByRole('combobox', {name: label}).click(); await w.win.getByRole('option', {name: option}).first().click(); };
const id = who => JSON.parse(readFileSync(`${H(who)}/identity.json`, 'utf8')).id;
let ana, ben;
try {
  ana = await open('ana');
  await ana.win.getByRole('textbox', {name: 'Your name'}).fill('Ana (test)');
  await btn(ana, 'Continue').click();
  await btn(ana, 'Create a room').click();
  await ana.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
  await btn(ana, 'Invite').click();
  const code = (await ana.win.getByRole('dialog').getByRole('heading', {level: 2}).innerText()).trim();
  await btn(ana, 'Done').click();
  ben = await open('ben');
  await ben.win.getByRole('textbox', {name: 'Your name'}).fill('Ben (test)');
  await btn(ben, 'Continue').click();
  await ben.win.getByRole('textbox', {name: 'Invite code'}).fill(code);
  await btn(ben, 'Join').click();
  await ana.win.getByText('2 of 2 online').waitFor({timeout: 20000});
  const room = JSON.parse(readFileSync(`${priv(P('ana'))}/room.json`, 'utf8'));
  const post = (who, message) => fetch(`${room.relay}/rooms/${room.roomId}/send`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({memberId: id(who), message})});
  const state = () => fetch(`${room.relay}/rooms/${room.roomId}/state?member=${id('ana')}`).then(r => r.json());

  // ---- pipelines, by hand ----
  await btn(ana, 'Teamwork').click();
  await btn(ana, 'New pipeline').click();
  let d = ana.win.getByRole('dialog');
  await d.getByRole('textbox', {name: 'What it is for'}).fill('Packing list');
  await pick(ana, d, 'Step 1: who', /^Ben/);
  await d.getByRole('textbox', {name: 'Step 1: what their AI should do'}).fill('Plan the packing list in three lines');
  await pick(ana, d, 'Step 2: who', /^Ana/);
  await d.getByRole('textbox', {name: 'Step 2: what their AI should do'}).fill('Build it from the plan');
  await pick(ana, d.last(), 'Suggest a model', /^Haiku/).catch(async () => { await d.getByRole('combobox', {name: 'Suggest a model'}).last().click(); await ana.win.getByRole('option', {name: /^Haiku/}).click(); });
  await shot(ana, 'pipeline-new');
  await btn(ana, 'Start pipeline').click();
  check('Step 1 waits for Ben as a normal handoff (auto-work is off)', await sees(ben.win.getByText('Ana (test) handed you "Packing list, step 1 of 2"')));
  check('Nothing was started by itself', (await state()).teamwork.pipelines[0].steps[0].status === 'asked');
  await shot(ben, 'pipeline-handoff');
  await btn(ben, 'Take it over').click();
  await btn(ben, 'Teamwork').click();
  await btn(ben, 'Finish this step').click();
  await ben.win.getByRole('textbox', {name: 'What came out of it'}).fill('One checklist per trip, saved with the trip, sorted by bag.');
  await btn(ben, 'Finish').click();
  check("Ana's step starts next, with Ben's result", await sees(ana.win.getByText('Waiting for you to take it')) && (await state()).handoffs.some(h => h.done.includes('One checklist per trip')));
  await shot(ana, 'pipeline-running');
  await btn(ana, 'Stop pipeline').click();
  check('Stopping it closes the open step', await sees(ana.win.getByText(/^Stopped/)) && !(await state()).handoffs.some(h => h.pipe && h.status === 'open'));

  // ---- who the expert is ----
  for (let i = 0; i < 3; i++) await post('ben', {type: 'activity', text: 'edited src/trips/filters.ts'});
  await page(ana, 'Ask the expert').click();
  await ana.win.getByRole('textbox', {name: 'Your question'}).fill('Why does src/trips/filters.ts skip empty dates?');
  check('Ben is named with the reason, but cannot be asked while the switch is off',
    await sees(ana.win.getByText(/Knows this part: changed src\/trips\/filters.ts 3 times/)) && await btn(ana, 'Ask').isDisabled());
  await shot(ana, 'ask-off');
  await btn(ben, 'Room settings').click();
  await ben.win.getByRole('switch', {name: 'Let teammates ask my AI questions'}).click();
  check('Once Ben allows it, Ana can ask', await sees(btn(ana, "Ask Ben (test)'s AI")));
  await ben.win.getByText('Models teammates may suggest').scrollIntoViewIfNeeded();
  await shot(ben, 'settings');
  await ana.win.getByRole('textbox', {name: 'Your question'}).fill('');

  // ---- shared prompts ----
  await page(ana, 'Prompts').click();
  await btn(ana, 'Save a prompt').click();
  await ana.win.getByRole('textbox', {name: 'Name'}).fill('Careful review');
  await ana.win.getByRole('textbox', {name: 'Prompt'}).fill('Review the last change.\nList only real bugs, worst first.');
  await btn(ana, 'Save for the room').click();
  await btn(ben, 'Teamwork').click();
  await page(ben, 'Prompts').click();
  await btn(ben, 'Use').click();
  await btn(ben, "Put it in my AI's input box").click();
  check('Without a running AI it says so', await sees(ben.win.getByText(/Start your AI from CrewSync first/)));
  await shot(ben, 'prompt-use');
  await btn(ben, 'Cancel').click();
  await btn(ben, 'Start Claude Code').click();
  const term = () => ben.win.locator('.xterm-rows').last().innerText().catch(() => '');
  for (let i = 0; i < 40; i++) {
    const t = await term();
    if (/trust this folder/.test(t)) { await ben.win.locator('.xterm').last().click(); await ben.win.keyboard.press('ArrowDown'); await ben.win.keyboard.press('Enter'); await wait(4000); }
    if (/accept edits|\? for shortcuts/i.test(t)) break;
    await wait(1000);
  }
  await btn(ben, 'Use').click();
  await btn(ben, "Put it in my AI's input box").click();
  await wait(2500);
  const t = (await term()).replace(/\s+/g, ' ');
  const benAi = (await state()).members.find(m => m.id === id('ben')).ai;
  check("The prompt is in the AI's input box as one line and was not sent", t.includes('Review the last change. List only real bugs, worst first.') && !['thinking', 'working'].includes(benAi?.state), benAi?.state ?? 'no state');
  await shot(ben, 'prompt-inserted');

  // ---- catch-up, cost guess and model ----
  await ana.app.close();
  const HOUR = 3600_000;
  const cost = (title, tokens, costUSD) => ({titles: [title], tokens, costUSD, at: Date.now() - HOUR});
  writeFileSync(`${H('ana')}/teamwork.json`, JSON.stringify({seen: {[room.roomId]: Date.now() - 30_000 - 11 * 60_000}, costs: {pending: [], ready: true, tasks: [cost('Add a filter for trip dates', 120000, 0.4), cost('Add trip filters by country', 260000, 0.9), cost('Fix the login page', 40000, 0.1)]}}));
  await post('ben', {type: 'add_note', kind: 'decision', text: 'Trips are saved in SQLite'});
  await post('ben', {type: 'handoff', to: id('ana'), task: 'Add trip filters by price', done: 'The list is there', next: 'Add a price filter', files: [], model: 'haiku'});
  ana = await open('ana');
  check('Coming back shows what happened', await sees(ana.win.getByText('While you were away'), 20000) && await sees(ana.win.getByText(/Trips are saved in SQLite \(Ben/)));
  await wait(800);
  await shot(ana, 'catch-up');
  await btn(ana, 'Got it').click();
  await btn(ana, 'Take over and start my AI').click();
  d = ana.win.getByRole('dialog');
  check('Ben can only suggest a model; the usual one stays chosen', await sees(d.getByText(/Ben \(test\) suggests Haiku/)) && /My usual model/.test(await d.innerText()));
  check('The guess names what it rests on', await sees(d.getByText(/^Rough guess: .* from 2 similar tasks on this laptop/)), await d.getByText(/guess/i).first().innerText().catch(() => ''));
  await wait(400);
  await shot(ana, 'start-task');
  await btn(ana, 'Not now').click();

  // ---- someone's laptop dies in the middle of a task ----
  await post('ben', {type: 'handoff_answer', id: 'none', accept: true});
  await post('ben', {type: 'set_task', task: 'Trip export', files: ['src/export.ts']});
  await post('ben', {type: 'activity', text: 'edited src/export.ts'});
  // Playwright's process is only a launcher: end everything under it, like a laptop that dies.
  spawnSync('taskkill', ['/PID', String(ben.app.process().pid), '/T', '/F']);
  ben = null;
  const gone = ana.win.getByText('Ben (test) went offline in the middle of "Trip export"');
  await wait(20000);
  check('A short drop shows nothing yet', !(await gone.isVisible().catch(() => false)));
  check('After a minute Ana sees what was done and left', await sees(gone, 90000) && await sees(ana.win.getByText(/edited src\/export.ts/)));
  await shot(ana, 'leaving');
  await btn(ana, 'Take this over').click();
  check('Taking it over makes it her task and offers to start her AI', await sees(ana.win.getByRole('dialog').getByText('Left by Ben (test)')) && (await state()).members.find(m => m.id === id('ana')).task === 'Trip export');
  await btn(ana, 'Not now').click();

  // ---- everything can be turned off ----
  await btn(ana, 'Room settings').click();
  for (const s of ['Pipelines', 'Ask the expert', 'Shared prompts']) await ana.win.getByRole('switch', {name: s, exact: true}).click();
  await ana.win.evaluate(() => window.crewsync.laptop.set({skills: false, lending: false, shelf: false, watching: false, todo: false, planCheck: false}));
  await wait(1000);
  check('With all its pages off, the Teamwork tab is gone', (await btn(ana, 'Teamwork').count()) === 0);
  await shot(ana, 'switches-off');
} catch (e) {
  check('The script ran to the end', false, String(e).slice(0, 600));
  if (ana) await shot(ana, 'error-ana').catch(() => {});
  if (ben) await shot(ben, 'error-ben').catch(() => {});
} finally {
  await ben?.app.close().catch(() => {});
  await ana?.app.close().catch(() => {});
}
console.log(results.every(Boolean) ? 'PASS' : 'FAIL');
process.exit(results.every(Boolean) ? 0 : 1);
