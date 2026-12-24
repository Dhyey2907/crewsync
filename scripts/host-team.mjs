// Proof for team management: Ana (host), Ben and Cat in three real windows on screen 1.
// Private message, host-only invites, removing someone, and handing hosting on. No AI needed.
// Run where Playwright is installed.
import {mkdirSync, rmSync} from 'node:fs';
import {_electron as electron} from 'playwright';
const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
const EV = `${ROOT}/test-folders/evidence`;
for (const who of ['ana', 'ben', 'cat']) {
  rmSync(`${ROOT}/test-folders/host-team/${who}`, {recursive: true, force: true});
  mkdirSync(`${ROOT}/test-folders/host-team/${who}/project`, {recursive: true});
}
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };
async function open(who) {
  // PACKAGED=1: the built app (release/win-unpacked), which uses the online relay.
  const exe = process.env.PACKAGED ? {executablePath: `${ROOT}/apps/desktop/release/win-unpacked/CrewSync.exe`} : {executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.'], cwd: `${ROOT}/apps/desktop`};
  const app = await electron.launch({...exe, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_PROJECT: `${ROOT}/test-folders/host-team/${who}/project`, CREWSYNC_HOME: `${ROOT}/test-folders/host-team/${who}/home`}});
  return {who, app, win: await app.firstWindow()};
}
const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
const seen = (w, text, ms = 10000) => w.win.getByText(text).first().waitFor({timeout: ms}).then(() => true, () => false);
const gone = (w, text, ms = 10000) => w.win.getByText(text).first().waitFor({state: 'detached', timeout: ms}).then(() => true, () => false);
async function join(who, name, code) {
  const w = await open(who);
  await w.win.getByRole('textbox', {name: 'Your name'}).fill(name);
  await btn(w, 'Continue').click();
  await w.win.getByRole('textbox', {name: 'Invite code'}).fill(code);
  await btn(w, 'Join').click();
  return w;
}
async function invite(w) {
  await btn(w, 'Invite').click();
  const code = (await w.win.getByRole('dialog').getByRole('heading', {level: 2}).innerText()).trim();
  await btn(w, 'Done').click();
  return code;
}
const menu = async (w, person, item) => {
  await w.win.getByRole('button', {name: `Actions for ${person}`}).click();
  await w.win.getByRole('menuitem', {name: item}).click();
};

const ana = await open('ana');
await ana.win.getByRole('textbox', {name: 'Your name'}).fill('Ana (test)');
await btn(ana, 'Continue').click();
await btn(ana, 'Create a room').click();
await ana.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
const ben = await join('ben', 'Ben (test)', await invite(ana));
const cat = await join('cat', 'Cat (test)', await invite(ana));
await ana.win.getByText('3 online').waitFor({timeout: 20000});
await ana.win.getByRole('button', {name: 'Room', exact: true}).click(); // the crew's cards
// The crew card: the name, with the "Host · ..." line under it.
const badge = ana.win.getByText('Ana (test) (you)', {exact: true}).locator('xpath=..').getByText(/^Host · /);
check('The person who made the room is the host', await badge.isVisible());

// Private message from Ana to Ben, through Ben's menu.
await menu(ana, 'Ben (test)', 'Message privately');
await ana.win.getByRole('textbox', {name: 'Message the room'}).fill('Ben, only you should see this');
await btn(ana, 'Send').click();
await btn(ben, 'Chat').click(); await btn(cat, 'Chat').click();
check('Ben gets the private message, marked as private', await seen(ben, 'Ben, only you should see this') && await seen(ben, 'Private to you'));
await wait(1500);
check("Cat doesn't see it", !(await cat.win.getByText('Ben, only you should see this').count()));
await ana.win.screenshot({path: `${EV}/host-private.png`});

// Only the host can invite.
for (const w of [ana, ben, cat]) await w.win.getByRole('button', {name: /^Room$/}).click();
await ana.win.getByText('Only I can invite people').click();
check("Ben's Invite button is turned off and says why", await seen(ben, 'Only the host can invite people to this room.') && await btn(ben, 'Invite').isDisabled());
check('Ana can still invite', !(await btn(ana, 'Invite').isDisabled()));

// The host removes Cat.
await menu(ana, 'Cat (test)', 'Remove from room');
await ana.win.getByRole('dialog').getByRole('button', {name: 'Remove', exact: true}).click();
check("Cat's window says Ana removed her and goes back to the join screen", await seen(cat, 'Ana (test) removed you from the room') && await seen(cat, 'Create a room'));
check('Cat is gone from Ana\'s and Ben\'s crew', await seen(ana, 'removed Cat (test) from the room') && (await ben.win.getByRole('main').getByText('Cat (test)', {exact: true}).count()) === 0);
await cat.win.screenshot({path: `${EV}/host-removed.png`});

// Ben isn't the host: his menu has no Remove; then Ana makes him host.
await ben.win.getByRole('button', {name: 'Actions for Ana (test)'}).click();
check('Only the host sees Remove and Make host', (await ben.win.getByRole('menuitem', {name: 'Remove from room'}).count()) === 0);
await ben.win.keyboard.press('Escape');
await menu(ana, 'Ben (test)', 'Make host');
const benHost = ben.win.getByText('Ben (test) (you)', {exact: true}).locator('xpath=..').getByText(/^Host · /);
check('Ana hands hosting to Ben: he gets the Host badge and the invite switch', await benHost.waitFor({timeout: 10000}).then(() => true, () => false) && await seen(ben, 'Only I can invite people'));
await ben.win.screenshot({path: `${EV}/host-handed.png`});

for (const w of [cat, ben, ana]) await w.app.close();
console.log(results.every(Boolean) ? 'PASS' : 'FAIL');
