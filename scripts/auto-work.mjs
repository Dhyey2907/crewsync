// Proof for "teammates' AIs give my AI work": Ana tells her Claude to hand a job to Ben's AI.
// Ben does nothing: his CrewSync takes the task over, starts his Claude with it, his Claude does the
// work and reports back, and Ana's Claude is told about the report. Two real windows, real Claude Code.
// Run where Playwright is installed.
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
    env: {...process.env, CREWSYNC_PROJECT: P(who), CREWSYNC_HOME: `${ROOT}/test-folders/${who}/home`, CREWSYNC_AI_ARGS: '--permission-mode acceptEdits --model claude-opus-5-5'}}); // test only
  return {who, app, win: await app.firstWindow()};
}
const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
const termText = w => w.win.locator('.xterm-rows').last().innerText().catch(() => '');
// Claude asks once whether to trust a new folder; a person would answer it. The test does.
async function trustIfAsked(w) {
  if (/Yes, I trust this folder/.test(await termText(w))) {
    await w.win.locator('.xterm').last().click();
    await w.win.keyboard.press('ArrowDown'); await w.win.keyboard.press('Enter');
    return true;
  }
  return false;
}
async function state(who) {
  const id = JSON.parse(readFileSync(`${ROOT}/test-folders/${who}/home/identity.json`, 'utf8')).id;
  const room = JSON.parse(readFileSync(`${priv(P(who))}/room.json`, 'utf8'));
  return fetch(`${room.relay}/rooms/${room.roomId}/state?member=${id}`).then(r => r.json());
}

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
await ana.win.getByText('2 online').waitFor({timeout: 20000});

// Both say teammates' AIs may give their AI work. Ben's Claude is NOT running.
for (const w of [ana, ben]) {
  await btn(w, 'Room settings').click();
  await w.win.getByText("Let teammates' AIs give my AI work").click();
  await wait(600);
  await w.win.getByRole('button', {name: /^Room$/}).click();
}
await ben.win.screenshot({path: `${EV}/auto-ben-before.png`});

// Ana asks her Claude to give Ben's AI a job.
await btn(ana, 'Start Claude Code').click();
for (let i = 0; i < 60; i++) {
  if (await trustIfAsked(ana)) { await wait(3000); continue; }
  if (/shift\+tab to cycle|for shortcuts/.test(await termText(ana))) break;
  await wait(1000);
}
await ana.win.locator('.xterm').last().click();
await ana.win.keyboard.type("Hand this to Ben (test)'s AI with crewsync hand_off: create packing.txt in the project with a 3-item packing list for a beach trip. Don't do it yourself.", {delay: 8});
await ana.win.keyboard.press('Enter');
const t0 = Date.now();

// Ben touches nothing except Claude's one-time folder trust question.
let handedAt = 0, benStartedAt = 0, fileAt = 0, reportAt = 0, reportAcceptedAt = 0;
for (let i = 0; i < 300 && !(fileAt && reportAcceptedAt); i++) {
  await trustIfAsked(ben);
  const st = await state('ana').catch(() => null);
  const hs = st?.handoffs ?? [];
  const toBen = hs.find(h => !/^report:/i.test(h.task));
  if (toBen && !handedAt) handedAt = Date.now();
  if (toBen?.status === 'accepted' && !benStartedAt) benStartedAt = Date.now();
  if (existsSync(`${P('ben')}/packing.txt`) && !fileAt) fileAt = Date.now();
  const rep = hs.find(h => /^report:/i.test(h.task));
  if (rep && !reportAt) reportAt = Date.now();
  if (rep?.status === 'accepted' && !reportAcceptedAt) reportAcceptedAt = Date.now();
  await wait(1500);
}
const s = x => (x ? `${Math.round((x - t0) / 1000)} s` : 'never');
check("Ana's Claude handed the job to Ben", !!handedAt, s(handedAt));
check("Ben's CrewSync took it over by itself", !!benStartedAt, s(benStartedAt));
check("Ben's Claude started and did the work (packing.txt exists in Ben's project)", !!fileAt, s(fileAt) + (fileAt ? ': ' + readFileSync(`${P('ben')}/packing.txt`, 'utf8').replace(/\s+/g, ' ').slice(0, 90) : ''));
check("Ben's Claude reported back to Ana", !!reportAt, s(reportAt));
check("Ana's CrewSync took the report over and gave it to her Claude", !!reportAcceptedAt, s(reportAcceptedAt));
await wait(25000);
// Ana's Claude transcript shows the report arriving as a message (the terminal only shows what fits on screen).
const anaDir = "C:/Users/Dhyey's Laptop/.claude/projects/C--dev-crewsync-test-folders-ana-project";
const {readdirSync} = await import('node:fs');
const anaLog = readdirSync(anaDir).filter(f => f.endsWith('.jsonl')).map(f => readFileSync(`${anaDir}/${f}`, 'utf8')).join('\n');
check("Ana's Claude got the report as a message and answered it", /finished work you handed out and reports back/.test(anaLog));
await ben.win.screenshot({path: `${EV}/auto-ben-after.png`}).catch(e => console.log('ben screenshot:', e.message.split('\n')[0]));
await ana.win.screenshot({path: `${EV}/auto-ana-after.png`});
const final = await state('ana');
const anaMember = final.members.find(m => m.name === 'Ana (test)');
check("Reading the report didn't change Ana's own task or claim Ben's files", !/^report:/i.test(anaMember?.task ?? '') && !final.claims.some(c => c.owner === anaMember?.id), `task: ${anaMember?.task ?? 'none'}`);
console.log('handoffs:', JSON.stringify(final.handoffs.map(h => ({task: h.task.slice(0, 70), status: h.status}))));
await ben.app.close(); await ana.app.close();
console.log(results.every(Boolean) ? 'PASS' : 'FAIL');
