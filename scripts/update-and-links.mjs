// Proof for auto-update and invite links on a really installed app ("CrewSync Update Test", its own id,
// in a scratch folder). First build 0.4.0 and 0.4.1 with scripts/update-test.config.cjs. Needs the local
// relay. Installs, updates, checks links, uninstalls. Run where Playwright is installed.
import {_electron as electron, chromium} from 'playwright';
import {createServer} from 'node:http';
import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {priv} from './private.mjs';
const T = 'C:/dev/crewsync/test-folders/upd';
const win32 = p => p.replace(/\//g, '\\');
const DIR = win32(`${T}/installed`);
const EXE = `${T}/installed/CrewSync Update Test.exe`;
const RELAY = 'http://127.0.0.1:8787';
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (n, ok, x = '') => { results.push(!!ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${n}${x ? ` (${x})` : ''}`); };
const env = {...process.env, CREWSYNC_HOME: `${T}/home`};
delete env.CREWSYNC_PROJECT;
const ps = c => spawnSync('powershell', ['-NoProfile', '-Command', c], {encoding: 'utf8'}).stdout.trim();
const running = () => ps(`(Get-Process 'CrewSync Update Test' -EA SilentlyContinue | Measure-Object).Count`);
const settings = o => writeFileSync(`${T}/home/app-settings.json`, JSON.stringify(o));
const shot = (w, n) => w.screenshot({path: `C:/dev/crewsync/test-folders/evidence/${n}.png`});

for (const d of ['home', 'project']) { rmSync(`${T}/${d}`, {recursive: true, force: true}); mkdirSync(`${T}/${d}`, {recursive: true}); }
writeFileSync(`${T}/home/last-project.json`, JSON.stringify({dir: win32(`${T}/project`)}));
writeFileSync(`${T}/home/identity.json`, JSON.stringify({id: 'ben-link-test', name: 'Ben (test)', agent: 'claude-code'}));

// The "GitHub" of this test: serves the 0.4.1 build and counts what is asked.
const asked = [];
const server = createServer((q, r) => {
  const f = `${T}/build-0.4.1/${decodeURIComponent(q.url.split('?')[0].slice(1))}`;
  asked.push(q.url);
  if (!existsSync(f) || !statSync(f).isFile()) return r.writeHead(404).end();
  r.end(readFileSync(f));
}).listen(5400, '127.0.0.1');

try {
  spawnSync(`${T}/build-0.4.0/CrewSync-Setup-0.4.0.exe`, ['/S', `/D=${DIR}`], {windowsVerbatimArguments: true});
  check('0.4.0 installs', existsSync(EXE));

  // ---- updates ----
  settings({updates: false});
  let app = await electron.launch({executablePath: EXE, env, colorScheme: 'dark'});
  let w = await app.firstWindow();
  await w.getByRole('button', {name: 'App settings', exact: true}).click();
  await w.getByText('Version 0.4.0.').waitFor({timeout: 15000});
  await wait(5000);
  check('With "Update automatically" off, nothing is asked for', !asked.some(u => /latest\.yml|\.exe/.test(u)));
  await w.getByText('Update automatically', {exact: true}).click();
  const button = w.getByRole('button', {name: 'Update to 0.4.1', exact: true});
  check('Switched on: the new version downloads and the top bar offers it', await button.waitFor({timeout: 90000}).then(() => true, () => false), asked.join(' ').slice(0, 90));
  await wait(2000);
  check('CrewSync did not restart by itself', (await w.evaluate(() => window.crewsync.appSettings())).version === '0.4.0');
  await button.click();
  await wait(700);
  await shot(w, 'update-ready');
  await w.getByRole('button', {name: 'Restart and update'}).click().catch(() => {});
  await app.waitForEvent('close', {timeout: 30000}).catch(() => {});
  let v = '';
  for (let i = 0; i < 90; i++) {
    v = ps(`(Get-Item '${EXE}' -EA SilentlyContinue).VersionInfo.ProductVersion`);
    if (v.startsWith('0.4.1') && Number(running()) > 0) break;
    await wait(1000);
  }
  check('It installs 0.4.1 and opens again by itself', v.startsWith('0.4.1') && Number(running()) > 0, v);
  await wait(3000);
  ps(`Stop-Process -Name 'CrewSync Update Test' -Force`);
  await wait(1500);

  // ---- invite links ----
  const post = (p, b) => fetch(RELAY + p, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(b)}).then(r => r.json());
  const {roomId} = await post('/rooms', {});
  await post(`/rooms/${roomId}/send`, {memberId: 'ana-link-test', message: {type: 'hello', version: 1, member: {id: 'ana-link-test', name: 'Ana (test)', agent: 'claude-code'}}});
  const invite = async () => (await post(`/rooms/${roomId}/invite`, {memberId: 'ana-link-test'})).code;
  const code = await invite();
  const browser = await chromium.launch({channel: 'chrome'}).catch(() => chromium.launch());
  const page = await browser.newPage({colorScheme: 'dark', viewport: {width: 900, height: 700}});
  await page.goto(`${RELAY}/join/${code}`);
  await page.reload(); // opening the page (or a chat app's preview of it) must not use the invite up
  const href = await page.getByRole('link', {name: 'Open CrewSync'}).getAttribute('href');
  await shot(page, 'join-page');
  await browser.close();
  check('The invite page opens CrewSync with the code', href?.startsWith(`crewsync://join?code=${code}&relay=`), href);

  settings({updates: false, links: true});
  app = await electron.launch({executablePath: EXE, env, colorScheme: 'dark'});
  w = await app.firstWindow();
  await w.getByText("This project isn't in a room yet").waitFor({timeout: 15000});
  const asks = w.getByText('Join this room?');
  spawn(EXE, [href], {env, detached: true, stdio: 'ignore'}).unref();
  check('Clicking a link while CrewSync is open asks in that window', await asks.waitFor({timeout: 15000}).then(() => true, () => false));
  await w.keyboard.press('Enter');
  await wait(400);
  check('Nothing is joined before you say yes, even if you were just pressing Enter', !existsSync(`${priv(`${T}/project`)}/room.json`));
  check('It warns that this relay is not the usual one', await w.getByText(/uses a different relay, http:\/\/127\.0\.0\.1:8787/).isVisible());
  await wait(500);
  await shot(w, 'join-link');
  await w.getByRole('button', {name: 'Join room'}).click();
  check('Yes joins the room', await w.getByText(/^Host · Claude Code/).waitFor({timeout: 15000}).then(() => true, () => false));

  // In a room: the next link doesn't replace it, and your own invites have a link.
  const next = `crewsync://join?code=${await invite()}&relay=${encodeURIComponent(RELAY)}`;
  spawn(EXE, [next], {env, detached: true, stdio: 'ignore'}).unref();
  const already = w.getByText('This project is already in a room');
  check('Already in a room: it says so and offers no Join', await already.waitFor({timeout: 15000}).then(() => true, () => false) && (await w.getByRole('button', {name: 'Join room'}).count()) === 0);
  await w.getByRole('button', {name: 'Not now'}).click();
  await w.getByRole('button', {name: 'Invite', exact: true}).click();
  const clip = await app.evaluate(({clipboard}) => clipboard.readText()); // put back below
  await w.getByRole('button', {name: 'Copy link'}).click();
  check('Invites come with a link to copy', /^http:\/\/127\.0\.0\.1:8787\/join\/[A-Z0-9-]{12}$/.test(await app.evaluate(({clipboard}) => clipboard.readText())));
  await app.evaluate(({clipboard}, t) => clipboard.writeText(t), clip);
  await w.getByRole('button', {name: 'Done'}).click();
  await app.close();

  // CrewSync closed: Windows itself starts it from the link.
  rmSync(`${priv(`${T}/project`)}`, {recursive: true, force: true});
  app = await electron.launch({executablePath: EXE, args: [next], env, colorScheme: 'dark'});
  w = await app.firstWindow();
  check('Started by a link: it asks as well', await w.getByText('Join this room?').waitFor({timeout: 15000}).then(() => true, () => false));
  const reg = ps(`(Get-ItemProperty 'HKCU:\\Software\\Classes\\crewsync\\shell\\open\\command' -EA SilentlyContinue).'(default)'`);
  check('Windows is told CrewSync opens these links', reg.includes('CrewSync Update Test.exe'), reg);
  await w.getByRole('button', {name: 'Not now'}).click();
  await w.getByRole('button', {name: 'App settings', exact: true}).click();
  await w.getByText('Invite links', {exact: true}).click();
  await wait(1000);
  check('Switched off: Windows no longer opens them with CrewSync', ps(`Test-Path 'HKCU:\\Software\\Classes\\crewsync\\shell\\open\\command'`) === 'False');
  spawn(EXE, [next], {env, detached: true, stdio: 'ignore'}).unref();
  await wait(4000);
  check('Switched off: a link does nothing', (await w.getByText('Join this room?').count()) === 0);
  await app.close();
} catch (e) {
  check('the test ran to the end', false, String(e).split('\n')[0]);
} finally {
  server.close();
  ps(`Stop-Process -Name 'CrewSync Update Test' -Force -EA SilentlyContinue`);
  await wait(1000);
  try { execFileSync(`${T}/installed/Uninstall CrewSync Update Test.exe`, ['/S']); } catch {}
  for (let i = 0; i < 30 && existsSync(EXE); i++) await wait(1000);
  check('The test app is uninstalled again', !existsSync(EXE));
}
console.log(results.every(Boolean) ? 'PASS' : 'FAIL');
process.exit(0);
