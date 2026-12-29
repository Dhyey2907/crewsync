// Shared by group 9's window proofs. Needs no copying: Playwright is loaded from where it is installed.
//   CREWSYNC_ROOT=<worktree> CREWSYNC_RELAY=http://127.0.0.1:8809 node scripts/look.mjs
// The test people live in <root>/test-folders/g9-<name>, each with their own Electron profile.
import {createRequire} from 'node:module';
import {mkdirSync, readFileSync, rmSync} from 'node:fs';
import {priv} from './private.mjs';
export const {_electron: electron} = createRequire('C:/dev/shared-room/video/x.js')('playwright');
export const ROOT = process.env.CREWSYNC_ROOT ?? process.cwd().replace(/\\/g, '/');
export const EV = `${ROOT}/test-folders/evidence`;
export const wait = ms => new Promise(r => setTimeout(r, ms));
export const project = who => `${ROOT}/test-folders/g9-${who}/project`;
export const home = who => `${ROOT}/test-folders/g9-${who}/home`;
const results = [];
// A step that fails ends the run with one readable line (Playwright closes the windows it opened).
process.on('uncaughtException', e => { console.log(`FAIL stopped: ${String(e.message).split('\n').slice(0, 4).join(' | ')} ${(e.stack ?? '').match(/scripts.[\w-]+\.mjs:\d+/g)?.at(-1) ?? ''}`); process.exit(1); });
export const check = (name, ok, extra = '') => { results.push(!!ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };
export const finish = async (...people) => {
  for (const w of people) await w.app.close().catch(() => {});
  console.log(results.length && results.every(Boolean) ? `PASS ${results.length}/${results.length}` : `FAIL ${results.filter(Boolean).length}/${results.length}`);
  process.exit(results.every(Boolean) ? 0 : 1);
};
export const fresh = (...who) => { for (const w of who) { rmSync(`${ROOT}/test-folders/g9-${w}`, {recursive: true, force: true}); mkdirSync(project(w), {recursive: true}); mkdirSync(home(w), {recursive: true}); } mkdirSync(EV, {recursive: true}); };
export async function open(who, env = {}) {
  // colorScheme null: the window follows the app's own look, not Playwright's.
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: ['.'], cwd: `${ROOT}/apps/desktop`, colorScheme: null,
    env: {...process.env, CREWSYNC_PROJECT: project(who), CREWSYNC_HOME: home(who), ...env}});
  const win = await app.firstWindow();
  win.on('pageerror', e => console.log(`[${who}] page error: ${e.message}`));
  win.setDefaultTimeout(15000);
  return {who, app, win};
}
export const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
export const seen = (w, text, ms = 10000) => w.win.getByText(text).first().waitFor({timeout: ms}).then(() => true, () => false);
export const until = async (f, ms = 10000) => { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) return v; await wait(150); } };
export const idOf = who => JSON.parse(readFileSync(`${home(who)}/identity.json`, 'utf8')).id;
export const roomOf = who => JSON.parse(readFileSync(`${priv(project(who))}/room.json`, 'utf8'));
/** Send a room message the way a person's hooks do. */
export const post = (who, message) => { const r = roomOf(who); return fetch(`${r.relay}/rooms/${r.roomId}/send`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({memberId: idOf(who), message})}).then(x => x.json()); };
export async function host(who, name, env) {
  const w = await open(who, env);
  await w.win.getByRole('textbox', {name: 'Your name'}).fill(name);
  await btn(w, 'Continue').click();
  await w.win.getByRole('switch', {name: /^Share files with the room/}).click(); // these checks turn sharing on themselves
  await btn(w, 'Create a room').click();
  await w.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
  return w;
}
export async function join(from, who, name) {
  await btn(from, 'Invite').click();
  const code = (await from.win.getByRole('dialog').getByRole('heading', {level: 2}).innerText()).trim();
  await btn(from, 'Done').click();
  const w = await open(who);
  await w.win.getByRole('textbox', {name: 'Your name'}).fill(name);
  await btn(w, 'Continue').click();
  await w.win.getByRole('textbox', {name: 'Invite code'}).fill(code);
  await w.win.getByRole('switch', {name: /^Share files with the room/}).click(); // these checks turn sharing on themselves
  await btn(w, 'Join').click();
  await w.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
  return w;
}
