// Proof for live AI state, "AI needs you" alerts and the daily limit for auto-work. Two real windows,
// real Claude Code with normal permissions (so it has to ask before writing a file). Run where
// Playwright is installed.
import {_electron as electron} from 'playwright';
import {existsSync, readFileSync} from 'node:fs';
import {priv} from './private.mjs';
const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
const EV = `${ROOT}/test-folders/evidence`;
const P = who => `${ROOT}/test-folders/${who}/project`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };
async function open(who) {
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.'], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_PROJECT: P(who), CREWSYNC_HOME: `${ROOT}/test-folders/${who}/home`, CREWSYNC_AI_ARGS: '--model claude-opus-5-5 --permission-mode default --setting-sources project'}}); // test only: the model, and normal permissions (this laptop's own Claude settings would allow everything)
  const win = await app.firstWindow();
  await win.evaluate(() => { window.__notices = []; window.Notification = class { constructor(t, o) { window.__notices.push(`${t}: ${o?.body ?? ''}`); } }; });
  return {app, win};
}
const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
const termText = w => w.win.locator('.xterm-rows').last().innerText().catch(() => '');
const id = who => JSON.parse(readFileSync(`${ROOT}/test-folders/${who}/home/identity.json`, 'utf8')).id;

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

// Ben starts Claude with normal permissions and asks for a file.
await btn(ben, 'Start Claude Code').click();
for (let i = 0; i < 60; i++) {
  const t = await termText(ben);
  if (/Yes, I trust this folder/.test(t)) { await ben.win.locator('.xterm').last().click(); await ben.win.keyboard.press('ArrowDown'); await ben.win.keyboard.press('Enter'); await wait(3000); continue; }
  if (/for shortcuts|shift\+tab/.test(t)) break;
  await wait(1000);
}
await ben.win.locator('.xterm').last().click();
await ben.win.keyboard.type('Create notes.txt in the project containing the single line: hello crew. Do not call any crewsync tools.', {delay: 8});
await ben.win.keyboard.press('Enter');
const thinking = await ana.win.getByText(/AI is thinking|AI (edited|wrote)/).first().waitFor({timeout: 60000}).then(() => true, () => false);
check("Ana's card for Ben shows his AI at work", thinking);

// Claude has to ask before writing: Ben is alerted, Ana sees he is needed.
const benBanner = await ben.win.getByText('Your AI is waiting for your OK').waitFor({timeout: 120000}).then(() => true, () => false);
const notices = await ben.win.evaluate(() => window.__notices);
check('Ben gets a banner and a desktop notice when his AI asks for his OK', benBanner && notices.some(n => /Your AI needs you/.test(n)), notices.join(' | ').slice(0, 120));
const anaSees = await ana.win.getByText(/waiting for Ben \(test\)'s OK/).first().waitFor({timeout: 10000}).then(() => true, () => false);
check("Ana's card for Ben says his AI is waiting for him", anaSees);
await ana.win.screenshot({path: `${EV}/ai-waiting-ana.png`});
await ben.win.screenshot({path: `${EV}/ai-waiting-ben.png`});

// Ben allows it: his AI writes the file and finishes.
await ben.win.locator('.xterm').last().click();
await ben.win.keyboard.press('Enter');
for (let i = 0; i < 60 && !existsSync(`${P('ben')}/notes.txt`); i++) await wait(1000);
const finished = await ana.win.getByText(/AI finished/).first().waitFor({timeout: 60000}).then(() => true, () => false);
check('After Ben allows it, the file is written and Ana sees his AI finish', existsSync(`${P('ben')}/notes.txt`) && finished);
const gone = await ben.win.getByText('Your AI is waiting for your OK').waitFor({state: 'detached', timeout: 10000}).then(() => true, () => false);
check("Ben's banner goes away once he has answered", gone);

// Daily limit: Ben turns auto-work on with a $1 limit; his AI's reported use today is above it.
await btn(ben, 'Room settings').click();
await ben.win.getByText("Let teammates' AIs give my AI work").click();
await wait(800);
await ben.win.getByRole('combobox', {name: 'Daily limit for auto-work'}).click().catch(() => ben.win.getByText('No limit').click());
await ben.win.getByRole('option', {name: '$1 a day'}).click();
await wait(800);
const room = JSON.parse(readFileSync(`${priv(P('ben'))}/room.json`, 'utf8'));
const post = (who, message) => fetch(`${room.relay}/rooms/${room.roomId}/send`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({memberId: id(who), message})});
const before = (JSON.parse(await ben.win.evaluate(() => localStorage.getItem('crewsync.spend') ?? 'null')))?.total ?? 0;
await post('ben', {type: 'usage', tokens: 1000, costUSD: 1.5 + before}); // stands in for Claude's own report
await wait(1500);
await post('ana', {type: 'handoff', to: id('ben'), task: 'Write a changelog', done: 'Nothing yet', next: 'Write CHANGELOG.md', files: []});
const paused = await ben.win.getByText(/your daily limit for auto-work is \$1/).first().waitFor({timeout: 15000}).then(() => true, () => false);
const st = await fetch(`${room.relay}/rooms/${room.roomId}/state?member=${id('ben')}`).then(r => r.json());
const h = st.handoffs.find(x => x.task === 'Write a changelog');
check('Over the daily limit, a handed task is not taken over: it waits for Ben', paused && h?.status === 'open', `status ${h?.status}`);
await ben.win.screenshot({path: `${EV}/ai-limit-ben.png`});

await ben.app.close(); await ana.app.close();
console.log(results.every(Boolean) ? 'PASS' : 'FAIL');
