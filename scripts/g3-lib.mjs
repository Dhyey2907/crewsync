// Two CrewSync windows in one room, for the group 3 proofs. Needs Playwright next to it, CREWSYNC_ROOT and
// a relay in CREWSYNC_RELAY. Each window has its own browser profile, so no real settings are touched.
import {_electron as electron} from 'playwright';
import {existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {dirname} from 'node:path';
import {priv} from './private.mjs';

export const ROOT = process.env.CREWSYNC_ROOT;
if (!ROOT || !process.env.CREWSYNC_RELAY) throw new Error('Set CREWSYNC_ROOT and CREWSYNC_RELAY');
export const EV = `${ROOT}/test-folders/evidence`;
const BASE = `${ROOT}/test-folders/g3`;
export const P = who => `${BASE}/${who}/project`;
export const wait = ms => new Promise(r => setTimeout(r, ms));
export const results = [];
export const check = (name, ok, extra = '') => {
  results.push(!!ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`);
};
export const until = async (f, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(250)) {
    const v = await Promise.resolve().then(f).catch(() => null);
    if (v) return v;
  }
  return null;
};
export const put = (who, path, text) => {
  mkdirSync(dirname(`${P(who)}/${path}`), {recursive: true});
  writeFileSync(`${P(who)}/${path}`, text);
};
/** One of CrewSync's own files for this person's project. */
export const getOwn = (who, path) => (existsSync(`${priv(P(who))}/${path}`) ? readFileSync(`${priv(P(who))}/${path}`, 'utf8') : null);
export const get = (who, path) => {
  try {
    return readFileSync(`${P(who)}/${path}`, 'utf8');
  } catch {
    return null;
  }
};

export async function twoWindows(files, env = {}) {
  rmSync(BASE, {recursive: true, force: true});
  mkdirSync(EV, {recursive: true});
  for (const who of ['ana', 'ben']) for (const [p, t] of Object.entries(files)) put(who, p, t);
  const open = async who => {
    const app = await electron.launch({
      executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`,
      args: [`--user-data-dir=${BASE}/${who}/profile`, '.'],
      cwd: `${ROOT}/apps/desktop`,
      colorScheme: 'dark',
      env: {...process.env, ...env, CREWSYNC_PROJECT: P(who), CREWSYNC_HOME: `${BASE}/${who}/home`},
    });
    const win = await app.firstWindow();
    const w = {app, win, btn: (name, o = {}) => win.getByRole('button', {name, exact: true, ...o}), sees: (text, ms = 15000) => win.getByText(text).first().waitFor({timeout: ms}).then(() => true, () => false)};
    return w;
  };
  const ana = await open('ana');
  await ana.win.getByRole('textbox', {name: 'Your name'}).fill('Ana (test)');
  await ana.btn('Continue').click();
  await ana.win.getByRole('switch', {name: /^Share files with the room/}).click(); // these checks turn sharing on themselves
  await ana.btn('Create a room').click();
  await ana.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
  await ana.btn('Invite').click();
  const code = (await ana.win.getByRole('dialog').getByRole('heading', {level: 2}).innerText()).trim();
  await ana.btn('Done').click();
  const ben = await open('ben');
  await ben.win.getByRole('textbox', {name: 'Your name'}).fill('Ben (test)');
  await ben.btn('Continue').click();
  await ben.win.getByRole('textbox', {name: 'Invite code'}).fill(code);
  await ben.win.getByRole('switch', {name: /^Share files with the room/}).click(); // these checks turn sharing on themselves
  await ben.btn('Join').click();
  await ana.win.getByText('2 of 2 online').waitFor({timeout: 20000});
  const room = JSON.parse(readFileSync(`${priv(P('ana'))}/room.json`, 'utf8'));
  const id = who => JSON.parse(readFileSync(`${BASE}/${who}/home/identity.json`, 'utf8')).id;
  const state = () => fetch(`${room.relay}/rooms/${room.roomId}/state?member=${id('ana')}`).then(r => r.json());
  const home = who => `${BASE}/${who}/home`;
  const finish = async () => {
    await ben.app.close().catch(() => {});
    await ana.app.close().catch(() => {});
    console.log(results.length && results.every(Boolean) ? 'PASS' : 'FAIL');
    process.exit(results.every(Boolean) ? 0 : 1);
  };
  return {ana, ben, state, id, home, finish};
}
