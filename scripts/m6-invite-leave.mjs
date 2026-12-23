// Milestone 6 proof, two real CrewSync windows on screen 1, both starting from nothing:
// Ana names herself, creates a room and makes an invite; Ben joins with the code; Ben's real
// Claude Code claims a file; Ben leaves while Claude is still running; we time how fast Ana's
// window shows it and check Ben's Claude has lost the room. Run where Playwright is installed.
import {_electron as electron} from 'playwright';
const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
const EV = `${ROOT}/test-folders/evidence`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };

async function open(who) {
  const base = `${ROOT}/test-folders/${who}`;
  const app = await electron.launch({
    executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.'], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_PROJECT: `${base}/project`, CREWSYNC_HOME: `${base}/home`,
      CREWSYNC_AI_ARGS: '--permission-mode acceptEdits --model claude-opus-5-5'}, // test only, as in milestone 4
  });
  return {who, app, win: await app.firstWindow()};
}
const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
const ownTerm = w => w.win.locator('.xterm-rows').last().innerText().catch(() => '');

async function startClaude(w) {
  await btn(w, 'Start Claude Code').click();
  const term = w.win.locator('.xterm').last();
  for (let i = 0; i < 60; i++) {
    const t = await ownTerm(w);
    if (/Yes, I trust this folder/.test(t)) { await term.click(); await w.win.keyboard.press('ArrowDown'); await w.win.keyboard.press('Enter'); await wait(3000); continue; }
    if (/shift\+tab to cycle|for shortcuts/.test(t)) return true;
    await wait(1000);
  }
  return false;
}
async function tell(w, text) {
  await w.win.locator('.xterm').last().click();
  await w.win.keyboard.type(text, {delay: 12});
  await wait(400);
  await w.win.keyboard.press('Enter');
}

// 1. Ana: name, create room, invite.
const ana = await open('ana');
await ana.win.getByRole('textbox', {name: 'Your name'}).fill('Ana (test)');
await btn(ana, 'Continue').click();
await btn(ana, 'Create a room').click();
await ana.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
check('Ana named herself and created a room', true);
await btn(ana, 'Invite').click();
const codeEl = ana.win.getByRole('dialog').getByRole('heading', {level: 2});
await codeEl.waitFor();
const code = (await codeEl.innerText()).trim();
check('Ana made an invite code', /^[A-Z2-9]{4}-[A-Z2-9]{3}-[A-Z2-9]{3}$/.test(code), code);
await ana.win.screenshot({path: `${EV}/m6-ana-invite.png`});
await btn(ana, 'Done').click();

// 2. Ben: name, join with the code.
const ben = await open('ben');
await ben.win.getByRole('textbox', {name: 'Your name'}).fill('Ben (test)');
await btn(ben, 'Continue').click();
await ben.win.getByRole('textbox', {name: 'Invite code'}).fill(code.toLowerCase());
await ben.win.screenshot({path: `${EV}/m6-ben-join.png`});
await btn(ben, 'Join').click();
await ben.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
await ana.win.getByText('2 online').waitFor({timeout: 10000});
check('Ben joined with the code and Ana sees 2 online', true);

// 3. Ben's real Claude claims a file.
check("Ben's Claude Code started", await startClaude(ben));
await tell(ben, 'Set your crewsync task to "Date helpers" and claim src/lib/dates.ts with crewsync claim_files. Do not edit anything. Reply in one line.');
await btn(ana, 'Claims').click();
await ana.win.getByText('src/lib/dates.ts').waitFor({timeout: 120000});
await wait(1500);
check("Ana sees Ben's claim made by his Claude", true);
await btn(ana, 'Terminals').click().catch(() => {});
await ana.win.getByRole('button', {name: /^Terminals/}).click();
await wait(1000);
await ana.win.screenshot({path: `${EV}/m6-ana-before-leave.png`});

// 4. Ben leaves while his Claude is still running.
await btn(ben, 'Room settings').click();
await ben.win.screenshot({path: `${EV}/m6-ben-sharing.png`});
await btn(ben, 'Leave room').click();
const t0 = Date.now();
await ben.win.getByRole('dialog').getByRole('button', {name: 'Leave', exact: true}).click();
await ana.win.getByText('1 online').waitFor({timeout: 10000});
const seenMs = Date.now() - t0;
await btn(ana, 'Claims').click();
await ana.win.getByText('src/lib/dates.ts').waitFor({state: 'detached', timeout: 5000});
check("Ana's window shows Ben gone and his claim released", true, `${seenMs} ms after Ben clicked Leave`);
await ana.win.getByRole('button', {name: /^Terminals/}).click();
const stopped = await ana.win.getByText('Nobody is sharing a terminal').first().waitFor({timeout: 5000}).then(() => true, () => false);
check("Ben's terminal disappeared from Ana's window", stopped);
await ben.win.getByText("This project isn't in a room yet").waitFor({timeout: 5000});
const stale = await ben.win.getByText('1 online').isVisible().catch(() => false);
check("Ben's window is back to 'not in a room', with nothing left from the old room", !stale);
await ana.win.screenshot({path: `${EV}/m6-ana-after-leave.png`});

// 5. Ben's still-running Claude has lost the room.
await tell(ben, 'Call the crewsync room_status tool and tell me exactly what it says, in one line.');
// Claude's answer scrolls by quickly, so read it from Claude's own saved conversation.
const {readdirSync, readFileSync, statSync} = await import('node:fs');
const tdir = `${process.env.USERPROFILE}/.claude/projects/C--dev-crewsync-test-folders-ben-project`;
let said = '';
for (let i = 0; i < 60 && !said; i++) {
  await wait(2000);
  const newest = readdirSync(tdir).filter(f => f.endsWith('.jsonl')).map(f => `${tdir}/${f}`).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  const results = readFileSync(newest, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
    .flatMap(e => (e.type === 'user' && Array.isArray(e.message?.content) ? e.message.content : []))
    .filter(c => c.type === 'tool_result')
    .map(c => (Array.isArray(c.content) ? c.content.map(x => x.text ?? '').join('') : String(c.content)));
  said = results.find(t => /not in a CrewSync room|left this room/i.test(t)) ?? '';
}
check("Ben's running Claude reports it is no longer in a room", !!said, said.slice(0, 90));
await ben.win.screenshot({path: `${EV}/m6-ben-after-leave.png`});

for (const w of [ana, ben]) { await w.win.locator('.xterm').last().click().catch(() => {}); await w.win.keyboard.type('/exit').catch(() => {}); await w.win.keyboard.press('Enter').catch(() => {}); }
await wait(2000);
await ana.app.close();
await ben.app.close();
console.log(results.every(Boolean) ? 'PASS' : 'FAIL');
