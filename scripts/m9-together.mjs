// Milestone 9 proof: chat with @ai, usage, AI chat backups, offline/online notices, messages for people
// who are away, splitting work, and one-click preview. Two real CrewSync windows on screen 1, real Claude Code.
// Run where Playwright is installed.
import {_electron as electron} from 'playwright';
const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
const EV = `${ROOT}/test-folders/evidence`;
const P = who => `${ROOT}/test-folders/${who}/project`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };

async function open(who) {
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.'], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_PROJECT: P(who), CREWSYNC_HOME: `${ROOT}/test-folders/${who}/home`, CREWSYNC_NO_OPEN: '1',
      CREWSYNC_AI_ARGS: '--permission-mode acceptEdits --model claude-opus-5-5'}}); // test only, as in milestone 4
  const win = await app.firstWindow();
  // Record desktop notices instead of showing them.
  await win.evaluate(() => {
    window.__notices = [];
    window.Notification = class { constructor(_t, o) { window.__notices.push(o?.body ?? ''); } };
  });
  return {who, app, win};
}
const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
const chatBox = w => w.win.getByRole('textbox', {name: 'Message the room'});
async function say(w, text) { await btn(w, 'Chat').click(); await chatBox(w).fill(text); await btn(w, 'Send').click(); }

// Room.
let ana = await open('ana');
await ana.win.getByRole('textbox', {name: 'Your name'}).fill('Ana (test)');
await btn(ana, 'Continue').click();
await btn(ana, 'Create a room').click();
await ana.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
await btn(ana, 'Invite').click();
const code = (await ana.win.getByRole('dialog').getByRole('heading', {level: 2}).innerText()).trim();
await btn(ana, 'Done').click();
let ben = await open('ben');
await ben.win.getByRole('textbox', {name: 'Your name'}).fill('Ben (test)');
await btn(ben, 'Continue').click();
await ben.win.getByRole('textbox', {name: 'Invite code'}).fill(code);
await btn(ben, 'Join').click();
await ana.win.getByText('2 online').waitFor({timeout: 20000});

// 1. Chat and @ai.
await say(ben, 'Should trips have a budget field?');
await btn(ana, 'Chat').click();
const benMsg = await ana.win.getByText('Should trips have a budget field?').waitFor({timeout: 10000}).then(() => true, () => false);
check("Ben's chat message reaches Ana", benMsg);
await say(ana, '@ai what did Ben just ask in the chat?');
const aiAnswer = await ana.win.getByText('Your AI', {exact: true}).first().waitFor({timeout: 180000}).then(() => true, () => false);
await wait(800);
const answerText = aiAnswer ? await ana.win.getByText('Your AI', {exact: true}).first().locator('xpath=ancestor::li[1]').innerText().catch(() => '') : '';
check("@ai: Ana's own Claude answered in the chat from what the room knows", aiAnswer && /budget/i.test(answerText), answerText.replace(/\s+/g, ' ').slice(0, 140));
await ana.win.screenshot({path: `${EV}/m9-chat.png`});

// 2. Ben switches AI chat backup on; his real Claude finishes a turn -> usage and backup.
await btn(ben, 'Room settings').click();
await ben.win.getByText('Back up my AI chat to the room').click();
await wait(800);
await btn(ben, 'Start Claude Code').click();
const term = ben.win.locator('.xterm').last();
for (let i = 0; i < 60; i++) {
  const t = await ben.win.locator('.xterm-rows').last().innerText().catch(() => '');
  if (/Yes, I trust this folder/.test(t)) { await term.click(); await ben.win.keyboard.press('ArrowDown'); await ben.win.keyboard.press('Enter'); await wait(3000); continue; }
  if (/shift\+tab to cycle|for shortcuts/.test(t)) break;
  await wait(1000);
}
await term.click();
await ben.win.keyboard.type('Set your crewsync task to "Budget column on trips" and reply in one line.', {delay: 12});
await ben.win.keyboard.press('Enter');
const usage = await ana.win.getByText(/tokens this session/).first().waitFor({timeout: 150000}).then(() => true, () => false);
check("Ana sees Ben's AI usage (cost and tokens this session)", usage, usage ? (await ana.win.getByText(/tokens this session/).first().innerText()) : '');

// 3. Ben's laptop "dies": the window goes away without leaving the room.
await ben.app.close();
const offlineBanner = await ana.win.getByText('Ben (test) is offline').waitFor({timeout: 20000}).then(() => true, () => false);
const notices1 = await ana.win.evaluate(() => window.__notices);
check('Ana got a desktop notice that Ben went offline', notices1.some(n => /Ben \(test\) went offline/.test(n)), notices1.join(' | '));
check("Ana's Room tab says Ben is offline and offers his last AI chat", offlineBanner);
await btn(ana, 'Read their last chat').click();
const backupHasPrompt = await ana.win.getByRole('dialog').getByText(/Budget column on trips/).first().waitFor({timeout: 5000}).then(() => true, () => false);
check("Ben's last AI chat backup is readable, with what he asked his AI", backupHasPrompt);
await ana.win.screenshot({path: `${EV}/m9-backup.png`});
await ana.win.keyboard.press('Escape');

// 4. Messages wait for people who are away; back-online notice.
await say(ana, 'Ben, take the budget column when you are back.');
ben = await open('ben');
await ana.win.getByText('2 online').waitFor({timeout: 20000});
await btn(ben, 'Chat').click();
const waited = await ben.win.getByText('Ben, take the budget column when you are back.').waitFor({timeout: 10000}).then(() => true, () => false);
check('A message written while Ben was away is waiting for him', waited);
await wait(1000);
const notices2 = await ana.win.evaluate(() => window.__notices);
check('Ana got a notice that Ben is back online', notices2.some(n => /Ben \(test\) is back online/.test(n)));

// 5. Split work.
await ana.win.getByRole('button', {name: /^Room$/}).click();
await btn(ana, 'Split work').click();
await ana.win.getByRole('textbox', {name: 'What to build'}).fill('Add a shared packing list to each trip');
await btn(ana, 'Split it').click();
const split = await btn(ana, 'Send to everyone').waitFor({timeout: 180000}).then(() => true, () => false);
await ana.win.screenshot({path: `${EV}/m9-split.png`});
if (split) await btn(ana, 'Send to everyone').click();
await ben.win.getByRole('button', {name: /^Room$/}).click();
const handed = await ben.win.getByText(/handed you/).first().waitFor({timeout: 15000}).then(() => true, () => false);
check("Split work: Ana's AI gave each person a task and Ben received his as a handoff", split && handed);

// 6. Preview.
await ana.win.getByRole('button', {name: 'More terminal actions'}).click();
await ana.win.getByRole('menuitem', {name: 'Preview the app'}).click();
const urlTab = ana.win.getByRole('tab', {name: /Preview · http/}).or(ana.win.getByText(/Preview · http/));
const gotUrl = await urlTab.first().waitFor({timeout: 30000}).then(() => true, () => false);
const label = gotUrl ? await urlTab.first().innerText() : '';
const url = label.match(/http\S+/)?.[0];
const status = url ? await fetch(url).then(r => r.status).catch(() => 0) : 0;
check('Preview: the dev script ran and the app answers at the address it printed', gotUrl && status === 200, `${url} -> ${status}`);
await ana.win.screenshot({path: `${EV}/m9-preview.png`});

await ben.app.close();
await ana.win.locator('.xterm').last().click().catch(() => {});
await ana.app.close();
console.log(results.every(Boolean) ? 'PASS' : 'FAIL');
