// Checks the packaged app (release/win-unpacked/CrewSync.exe) the way friends would use it:
// two copies, the online relay by default, a real Claude Code using the bundled MCP server.
import {_electron as electron} from 'playwright';
const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
const EXE = `${ROOT}/apps/desktop/release/win-unpacked/CrewSync.exe`;
const EV = `${ROOT}/test-folders/evidence`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };
async function open(who) {
  const app = await electron.launch({executablePath: EXE, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_PROJECT: `${ROOT}/test-folders/pkg/${who}/project`, CREWSYNC_HOME: `${ROOT}/test-folders/pkg/${who}/home`, CREWSYNC_AI_ARGS: '--model haiku'}});
  return {app, win: await app.firstWindow()};
}
const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
let ana = await open('ana');
await ana.win.getByRole('textbox', {name: 'Your name'}).fill('Ana (test)');
await btn(ana, 'Continue').click();
const relay = await ana.win.getByRole('textbox', {name: 'Relay address'}).inputValue();
check('The installed app points at the online relay by default', relay === 'https://crewsync-relay.sattvic.workers.dev', relay);
await btn(ana, 'Create a room').click();
const conn = await ana.win.getByText('Connected', {exact: true}).waitFor({timeout: 30000}).then(() => true, () => false);
check('Ana creates a room on the online relay', conn);
await btn(ana, 'Invite').click();
const code = (await ana.win.getByRole('dialog').getByRole('heading', {level: 2}).innerText()).trim();
await btn(ana, 'Done').click();
let ben = await open('ben');
await ben.win.getByRole('textbox', {name: 'Your name'}).fill('Ben (test)');
await btn(ben, 'Continue').click();
await ben.win.getByRole('textbox', {name: 'Invite code'}).fill(code);
await btn(ben, 'Join').click();
check('Ben joins with the invite code', await ana.win.getByText('2 of 2 online').waitFor({timeout: 30000}).then(() => true, () => false), code);
await btn(ben, 'Chat').click();
await ben.win.getByRole('textbox', {name: 'Message the room'}).fill('hello from the installed app');
await btn(ben, 'Send').click();
await btn(ana, 'Chat').click();
check('Chat goes through the online relay', await ana.win.getByText('hello from the installed app').waitFor({timeout: 15000}).then(() => true, () => false));
// Real Claude Code in Ben's terminal, using the MCP server and plugin bundled in the installed app.
if (await btn(ben, 'Your AI').isVisible()) await btn(ben, 'Your AI').click();
await btn(ben, 'Start Claude Code').click();
const term = ben.win.locator('.xterm').last();
for (let i = 0; i < 60; i++) {
  const t = await ben.win.locator('.xterm-rows').last().innerText().catch(() => '');
  if (/Yes, I trust this folder/.test(t)) { await term.click(); await ben.win.keyboard.press('ArrowDown'); await ben.win.keyboard.press('Enter'); await wait(3000); continue; }
  if (/shift\+tab to cycle|for shortcuts/.test(t)) break;
  await wait(1000);
}
await term.click();
await ben.win.keyboard.type('Set your crewsync task to "Packing list screen" and reply in one line.', {delay: 12});
await ben.win.keyboard.press('Enter');
await ana.win.getByRole('button', {name: /^Room$/}).click();
const task = await ana.win.getByText('Packing list screen').first().waitFor({timeout: 150000}).then(() => true, () => false);
check("Ben's Claude used the installed app's room tools; Ana sees his task", task);
const usage = await ana.win.getByText(/tokens this session/).first().waitFor({timeout: 60000}).then(() => true, () => false);
check("The installed app's plugin hooks ran (Ben's usage reached Ana)", usage);
await ana.win.screenshot({path: `${EV}/packaged-online.png`});
await ben.app.close(); await ana.app.close();
console.log(results.every(Boolean) ? 'PASS' : 'FAIL');
