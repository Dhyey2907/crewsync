// Screenshots of every screen, with a room that has some content in it, for design review.
// OUT=<folder name> (default before). Needs the local relay. Run where Playwright is installed.
import {_electron as electron} from 'playwright';
import {priv} from './private.mjs';
const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
const OUT = `${ROOT}/test-folders/ui/${process.env.OUT ?? 'before'}`;
const wait = ms => new Promise(r => setTimeout(r, ms));
async function open(who) {
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.'], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_PROJECT: `${ROOT}/test-folders/ui-${who}/project`, CREWSYNC_HOME: `${ROOT}/test-folders/ui-${who}/home`}});
  const win = await app.firstWindow();
  await win.setViewportSize({width: 1440, height: 900}).catch(() => {});
  return {app, win};
}
const shot = async (w, name) => { await wait(500); await w.win.screenshot({path: `${OUT}/${name}.png`}); };
const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
const nav = async (w, name) => { await btn(w, name).click(); await wait(300); };

const ana = await open('ana');
await shot(ana, '01-welcome');
await ana.win.getByRole('textbox', {name: 'Your name'}).fill('Ana');
await btn(ana, 'Continue').click();
await shot(ana, '02-join-or-create');
await btn(ana, 'Create a room').click();
await ana.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
await btn(ana, 'Invite').click(); await wait(400);
await shot(ana, '03-invite-dialog');
const code = (await ana.win.getByRole('dialog').getByRole('heading', {level: 2}).innerText()).trim();
await btn(ana, 'Done').click();
const ben = await open('ben');
await ben.win.getByRole('textbox', {name: 'Your name'}).fill('Ben');
await btn(ben, 'Continue').click();
await ben.win.getByRole('textbox', {name: 'Invite code'}).fill(code);
await btn(ben, 'Join').click();
await ana.win.getByText('2 online').waitFor({timeout: 20000});

// Some content: notes, a task and claim, chat, a handoff.
const id = who => JSON.parse(require_('fs').readFileSync(`${ROOT}/test-folders/ui-${who}/home/identity.json`, 'utf8')).id;
function require_(m) { return globalThis.__mods[m]; }
globalThis.__mods = {fs: await import('node:fs')};
const room = JSON.parse(globalThis.__mods.fs.readFileSync(`${priv(`${ROOT}/test-folders/ui-ana/project`)}/room.json`, 'utf8'));
const send = (who, message) => fetch(`${room.relay}/rooms/${room.roomId}/send`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({memberId: id(who), message})});
await send('ana', {type: 'set_task', task: 'Trip list page with filters', files: ['src/pages/Trips.tsx']});
await send('ana', {type: 'claim', paths: ['src/pages/Trips.tsx', 'src/api/trips.ts'], reason: 'Trip list page', minutes: 30});
await send('ben', {type: 'set_task', task: 'Magic-link sign in', files: ['server/auth.ts']});
await send('ben', {type: 'claim', paths: ['server/auth.ts'], reason: 'Sign in', minutes: 30});
await send('ana', {type: 'add_note', kind: 'decision', text: "Trip dates are stored as 'YYYY-MM-DD' text, never Date objects."});
await send('ben', {type: 'add_note', kind: 'dont-redo', text: 'Sign-in is done in server/auth.ts: use currentUser(req).'});
await send('ana', {type: 'add_note', kind: 'discovery', text: 'The map library needs an API key only in production.'});
await send('ben', {type: 'chat', text: 'Should trips have a budget field?'});
await send('ana', {type: 'chat', text: 'Yes, add it after sign-in lands.'});
await send('ana', {type: 'chat', text: 'Ben asked whether trips should have a budget field; Ana said yes, after sign-in.', ai: true});
await send('ana', {type: 'activity', text: 'edited src/pages/Trips.tsx'});
await send('ben', {type: 'handoff', to: id('ana'), task: 'Budget column on trips', done: 'Added the budget field to the trip type.', next: 'Show it in the trip list and the edit form.', files: ['src/types.ts']});
await wait(1500);

await shot(ana, '04-room');
await nav(ana, 'Chat'); await shot(ana, '05-chat');
await nav(ana, 'Notes'); await shot(ana, '06-notes');
await nav(ana, 'Claims').catch(() => {}); await shot(ana, '07-claims');
await nav(ana, 'Files'); await shot(ana, '08-files');
await nav(ana, 'Room settings'); await shot(ana, '09-sharing');
await ana.win.getByRole('tab', {name: /Terminals/}).click().catch(() => {}); await shot(ana, '10-terminals');
await shot(ben, '11-ben-room');
await ben.app.close(); await ana.app.close();
console.log('saved to', OUT);
