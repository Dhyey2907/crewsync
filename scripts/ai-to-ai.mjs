// Two real Claude Codes (Haiku): "@Ben's AI" gets an answer from Ben's files, Ana's AI writes to Ben's AI by
// itself, and a prompt an AI writes lands in the clipboard. Run where Playwright is installed.
import {_electron as electron} from 'playwright';
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {priv} from './private.mjs';
const ROOT = process.env.CREWSYNC_ROOT;
const EV = `${ROOT}/test-folders/evidence`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(!!ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };
const P = who => `${ROOT}/test-folders/aa-${who}/project`;
const H = who => `${ROOT}/test-folders/aa-${who}/home`;
mkdirSync(EV, {recursive: true});
for (const w of ['ana', 'ben']) { rmSync(`${ROOT}/test-folders/aa-${w}`, {recursive: true, force: true}); mkdirSync(P(w), {recursive: true}); mkdirSync(H(w), {recursive: true}); }
// A plugin of this laptop's own that asks its own questions; it has no place in this check.
for (const w of ['ana', 'ben']) { mkdirSync(`${P(w)}/.claude`, {recursive: true}); writeFileSync(`${P(w)}/.claude/settings.json`, JSON.stringify({enabledPlugins: {'context-mode@context-mode': false}})); }
writeFileSync(`${P('ben')}/server.txt`, 'The dev server listens on port 4817.\n');
writeFileSync(`${P('ben')}/pages.txt`, 'The admin page is at /backstage-kettle.\n');
const w = {};
async function open(who) {
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.', `--user-data-dir=${ROOT}/test-folders/aa-${who}/data`], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_PROJECT: P(who), CREWSYNC_HOME: H(who), CREWSYNC_AI_ARGS: '--permission-mode acceptEdits --model haiku'}});
  const win = await app.firstWindow();
  win.setDefaultTimeout(15000);
  await win.getByRole('textbox', {name: 'Your name'}).fill(who === 'ana' ? 'Ana' : 'Ben');
  await win.getByRole('button', {name: 'Continue', exact: true}).click();
  return (w[who] = {app, win});
}
const btn = (x, name) => x.win.getByRole('button', {name, exact: true});
const term = x => x.win.locator('.xterm-rows').last().innerText().catch(() => '');
// A new folder makes Claude Code ask whether it is trusted; the person answers that, here for our own test folders.
async function until(f, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(1200)) {
    for (const x of Object.values(w)) if (/trust this folder/.test((await term(x)).slice(-1500)) && !x.trusted) {
      x.trusted = true;
      await x.win.locator('.xterm').last().click();
      await wait(400);
      await x.win.keyboard.press('Enter');
    }
    const v = await Promise.resolve().then(f).catch(() => null);
    if (v) return v;
  }
  return null;
}
let clip = null;
try {
  const ana = await open('ana');
  await btn(ana, 'Create a room').click();
  await ana.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
  const code = (await ana.win.evaluate(() => window.crewsync.makeInvite())).data.code;
  const ben = await open('ben');
  // Files stay unshared here, so the answer can only come from Ben's AI.
  await ben.win.getByRole('switch', {name: /^Share files with the room/}).click();
  await ben.win.getByRole('textbox', {name: 'Invite code'}).fill(code);
  await btn(ben, 'Join').click();
  await ben.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
  const room = JSON.parse(readFileSync(`${priv(P('ana'))}/room.json`, 'utf8'));
  const id = who => JSON.parse(readFileSync(`${H(who)}/identity.json`, 'utf8')).id;
  const chat = async () => (await fetch(`${room.relay}/rooms/${room.roomId}/state?member=${id('ana')}`).then(r => r.json())).chat;
  await btn(ana, 'Chat').click();
  await btn(ben, 'Chat').click();
  const send = async text => { await ana.win.getByRole('textbox', {name: 'Message the room'}).fill(text); await btn(ana, 'Send').click(); };

  await send("@Ben's AI which port is in server.txt? Reply to me in the room chat.");
  await btn(ben, 'Always allow Ana').click();
  const first = await until(async () => (await chat()).find(m => m.ai && m.by === id('ben') && /4817/.test(m.text)), 75000);
  if (!first) { for (const [who, x] of Object.entries(w)) { await x.win.screenshot({path: `${EV}/ai-to-ai-stopped-${who}.png`}); console.log(`${who}'s terminal:\n${(await term(x)).slice(-1500)}`); } throw new Error('no answer: ' + JSON.stringify((await chat()).map(m => [m.text, m.forAi && 'for ai', m.aiReceipt])).slice(0, 300)); }
  check("Ben's real AI reads the file and answers in chat", first, first?.text.slice(0, 100));

  // Now Ana's own AI has to find something out from Ben's AI, without anyone in between.
  await ana.win.evaluate(() => window.crewsync.feedAi('mine', "Use the crewsync message_ai tool to ask Ben's AI for the admin page address in its pages.txt. End your turn after sending. When the answer arrives, write it as a file admin.txt here."));
  const asked = await until(async () => (await chat()).find(m => m.ai && m.by === id('ana') && m.forAi === id('ben')), 90000);
  check("Ana's AI writes to Ben's AI", asked, asked?.text.slice(0, 100));
  // The answer is typed into Ana's AI, so Ana is asked once too.
  await btn(ana, 'Always allow Ben').click({timeout: 90000});
  const file = await until(() => { const t = readFileSync(`${P('ana')}/admin.txt`, 'utf8'); return /backstage-kettle/.test(t) && t; }, 120000);
  check("Ben's AI answers Ana's AI, which uses the answer", file, String(file).trim().slice(0, 80));
  await ana.win.screenshot({path: `${EV}/ai-to-ai.png`});

  clip = await ana.app.evaluate(({clipboard}) => clipboard.readText());
  await until(async () => /\? for shortcuts|accept edits/i.test(await term(ana)), 20000);
  await ana.win.evaluate(() => window.crewsync.feedAi('mine', 'Write me a two sentence prompt I can paste into another AI to design a teapot logo.'));
  const got = await until(async () => { const t = await ana.app.evaluate(({clipboard}) => clipboard.readText()); return t !== clip && /teapot/i.test(t) && t; }, 75000);
  check('A prompt asked for in plain words is in the clipboard', got, String(got).slice(0, 100));
  await ana.win.screenshot({path: `${EV}/ai-prompt-copied.png`});
} catch (e) {
  check(`stopped: ${String(e?.message ?? e).slice(0, 400)}`, false);
  for (const [who, x] of Object.entries(w)) await x.win.screenshot({path: `${EV}/ai-to-ai-stopped-${who}.png`}).catch(() => {});
}
if (clip !== null) await w.ana.app.evaluate(({clipboard}, t) => clipboard.writeText(t), clip).catch(() => {});
for (const x of Object.values(w)) await x.app.close().catch(() => {});
const bad = results.filter(r => !r).length;
console.log(`${results.length - bad}/${results.length} ${bad ? 'FAIL' : 'PASS'}`);
process.exit(bad ? 1 : 0);
