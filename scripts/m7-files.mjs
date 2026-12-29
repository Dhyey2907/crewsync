// Milestone 7 proof: two real CrewSync windows on screen 1, files shared without Git.
// Ana's folder holds normal files plus a .env, an ignored build folder, an ignored notes file and a file with a key.
// Checks what actually lands in Ben's folder. Run where Playwright is installed.
import {_electron as electron} from 'playwright';
import {existsSync, readFileSync, writeFileSync, appendFileSync, readdirSync} from 'node:fs';
import {priv} from './private.mjs';
const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
const EV = `${ROOT}/test-folders/evidence`;
const P = who => `${ROOT}/test-folders/${who}/project`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };
async function until(fn, ms = 30000) { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(500); } return false; }

async function open(who) {
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.'], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_PROJECT: P(who), CREWSYNC_HOME: `${ROOT}/test-folders/${who}/home`, CREWSYNC_AI_ARGS: '--permission-mode acceptEdits --model claude-opus-5-5'}});
  return {who, app, win: await app.firstWindow()};
}
const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
const read = (who, f) => (existsSync(`${P(who)}/${f}`) ? readFileSync(`${P(who)}/${f}`, 'utf8') : null);

// Room: Ana creates, Ben joins (as in milestone 6).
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
check('Ana and Ben are in one room', true, code);

// Both turn file sharing on (it starts off and asks first).
for (const w of [ana, ben]) {
  await btn(w, 'Files').click();
  await btn(w, 'Share files').click();
}
await ben.win.getByText('src/a.ts').first().waitFor({timeout: 20000});
await wait(800);
await ben.win.screenshot({path: `${EV}/m7-ben-incoming.png`});
const offered = await ben.win.getByRole('button', {name: 'Bring in', exact: true}).count();
check("Ben is offered Ana's files to bring in", offered >= 2, `${offered} files`);
await ben.win.getByRole('button', {name: /^Bring all \d+ in$/}).click();
const arrived = await until(() => read('ben', 'src/a.ts') === read('ana', 'src/a.ts'));
check("Ana's src/a.ts is now in Ben's folder, byte for byte", arrived);
const never = ['.env', 'dist/bundle.js', 'private-notes.txt', 'src/config.ts'].filter(f => existsSync(`${P('ben')}/${f}`));
check('.env, the ignored files and the file with a key never reached Ben', never.length === 0, never.join(', ') || 'none of them');
const blobs = existsSync(`${priv(P('ben'))}/incoming`) ? readdirSync(`${priv(P('ben'))}/incoming`).map(f => readFileSync(`${priv(P('ben'))}/incoming/${f}`, 'utf8')).join('') : '';
check("nothing secret sits in Ben's incoming folder either", !/hunter2|sk-ant-/.test(blobs));
await btn(ana, 'Files').click();
await ana.win.getByRole('button', {name: 'Show', exact: true}).click();
await wait(500);
await ana.win.screenshot({path: `${EV}/m7-ana-not-shared.png`});

// Ben switches automatic mode on; Ana's real Claude edits a file.
await ben.win.getByText('Bring in changes automatically').click();
await btn(ana, 'Start Claude Code').click();
const term = ana.win.locator('.xterm').last();
for (let i = 0; i < 60; i++) {
  const t = await ana.win.locator('.xterm-rows').last().innerText().catch(() => '');
  if (/Yes, I trust this folder/.test(t)) { await term.click(); await ana.win.keyboard.press('ArrowDown'); await ana.win.keyboard.press('Enter'); await wait(3000); continue; }
  if (/shift\+tab to cycle|for shortcuts/.test(t)) break;
  await wait(1000);
}
await term.click();
await ana.win.keyboard.type('Add an exported function double(n: number) to src/a.ts that returns n * 2. Only edit that file. Reply in one line.', {delay: 12});
await ana.win.keyboard.press('Enter');
const aiArrived = await until(() => (read('ben', 'src/a.ts') ?? '').includes('double'), 180000);
check("Ana's Claude edited src/a.ts and the change came into Ben's folder by itself", aiArrived);
await wait(1500);
await ben.win.getByRole('button', {name: /^Room$/}).click();
await wait(500);
await ben.win.screenshot({path: `${EV}/m7-ben-feed.png`});
await btn(ben, 'Files').click();

// Conflict: both change the same file on disk.
appendFileSync(`${P('ben')}/src/a.ts`, "// Ben's note\n");
await wait(2500);
appendFileSync(`${P('ana')}/src/a.ts`, "// Ana's change\n");
const conflict = await ben.win.getByRole('button', {name: 'Take theirs', exact: true}).waitFor({timeout: 20000}).then(() => true, () => false);
check('A file changed on both sides shows as a conflict for Ben', conflict);
check('Ben keeps his own version until he picks', (read('ben', 'src/a.ts') ?? '').includes("Ben's note") && !(read('ben', 'src/a.ts') ?? '').includes("Ana's change"));
await wait(500);
await ben.win.screenshot({path: `${EV}/m7-ben-conflict.png`});
await btn(ben, 'Take theirs').click();
const took = await until(() => (read('ben', 'src/a.ts') ?? '').includes("Ana's change"), 5000);
check("Take theirs puts Ana's version in Ben's folder", took);
await ben.win.getByRole('button', {name: 'Go back', exact: true}).first().click();
const back = await until(() => (read('ben', 'src/a.ts') ?? '').includes("Ben's note"), 5000);
check("Go back restores Ben's own version from the restore point", back);
await ben.win.screenshot({path: `${EV}/m7-ben-restore.png`});

await term.click();
await ana.win.keyboard.type('/exit');
await ana.win.keyboard.press('Enter');
await wait(2000);
await ana.app.close();
await ben.app.close();
console.log(results.every(Boolean) ? 'PASS' : 'FAIL');
