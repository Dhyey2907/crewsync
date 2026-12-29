// Shared by the group 2 window proofs. Run where Playwright is installed (see docs/parallel-work.md).
import {createRequire} from 'node:module';
import {delimiter} from 'node:path';
import {_electron as electron} from 'playwright';
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {priv} from './private.mjs';
export const ROOT = process.env.CREWSYNC_ROOT ?? 'C:/dev/crewsync';
export const EV = `${ROOT}/test-folders/evidence`;
export const P = who => `${ROOT}/test-folders/${who}/project`;
export const wait = ms => new Promise(r => setTimeout(r, ms));
export const results = [];
export const check = (name, ok, extra = '') => { results.push(!!ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); return !!ok; };
export const until = async (f, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(250)) { const v = await Promise.resolve().then(f).catch(() => null); if (v) return v; } return null; };
export const btn = (w, name) => w.win.getByRole('button', {name, exact: true});
export const id = who => JSON.parse(readFileSync(`${P(who)}/../home/identity.json`, 'utf8')).id;

/** A small app: a page server with a dev script, on `port`. */
export function makeApp(who, port) {
  rmSync(`${ROOT}/test-folders/${who}`, {recursive: true, force: true});
  mkdirSync(`${P(who)}/public`, {recursive: true});
  mkdirSync(EV, {recursive: true});
  writeFileSync(`${P(who)}/package.json`, JSON.stringify({name: 'trip-planner', private: true, type: 'module', scripts: {dev: 'node server.mjs'}}, null, 2));
  writeFileSync(`${P(who)}/.env`, 'TOKEN=not-for-anyone\n');
  writeFileSync(`${P(who)}/public/index.html`, `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Trip planner</title><link rel="stylesheet" href="/style.css"></head>
<body>
<main>
  <h1>Trip planer</h1>
  <p class="lead">Plan a trip with your friends.</p>
  <ul id="trips"><li>Goa, 3 days</li><li>Pune, 1 day</li></ul>
  <form method="post" action="/add"><label>New trip <input name="trip"></label> <button>Add trip</button></form>
  <p><a href="https://example.com/">Somewhere else</a> <a href="/about">About</a></p>
  <p id="js">no script yet</p>
</main>
<script src="/app.js"></script>
</body>
</html>
`);
  writeFileSync(`${P(who)}/public/style.css`, 'body{font:18px/1.5 system-ui;margin:0;background:#fdfaf5;color:#2b2622}main{max-width:640px;margin:40px auto;padding:0 24px}h1{color:#0b6b57}button{padding:6px 14px}\n');
  writeFileSync(`${P(who)}/public/app.js`, "document.getElementById('js').textContent = 'script ran, cookie ' + (document.cookie.includes('seen=1') ? 'kept' : 'missing');\n");
  writeFileSync(`${P(who)}/server.mjs`, `import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
const added = [];
const types = {html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript'};
createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (req.method === 'POST' && path === '/add') {
    let body = '';
    req.on('data', d => (body += d)).on('end', () => { added.push(new URLSearchParams(body).get('trip')); res.writeHead(303, {location: 'http://localhost:${port}/'}).end(); });
    return;
  }
  if (path === '/about') return res.writeHead(200, {'content-type': types.html}).end('<title>About</title><h1>About this app</h1>');
  try {
    const file = path === '/' ? 'public/index.html' : path === '/.env' ? '.env' : 'public' + path;
    let data = readFileSync(file, 'utf8');
    if (path === '/') data = data.replace('</ul>', added.map(t => '<li>' + String(t).replace(/</g, '&lt;') + '</li>').join('') + '</ul>');
    res.writeHead(200, {'content-type': types[file.split('.').pop()] ?? 'text/plain', 'set-cookie': 'seen=1; Path=/'}).end(data);
  } catch { res.writeHead(404).end('not here'); }
}).listen(${port}, '127.0.0.1', () => console.log('ready on http://localhost:${port}/'));
`);
}

// Each window has its own profile, so switches set here never reach the installed CrewSync's settings.
export async function open(who, env = {}, args = []) {
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: [`--user-data-dir=${ROOT}/test-folders/${who}/profile`, ...args, '.'], cwd: `${ROOT}/apps/desktop`, colorScheme: 'dark',
    env: {...process.env, CREWSYNC_PROJECT: P(who), CREWSYNC_HOME: `${ROOT}/test-folders/${who}/home`, CREWSYNC_NO_OPEN: '1', ...env}});
  const win = await app.firstWindow();
  win.on('pageerror', e => console.log(`[${who}] page error: ${e.message}`));
  return {who, app, win};
}
export async function createRoom(w, name) {
  await w.win.getByRole('textbox', {name: 'Your name'}).fill(name);
  await btn(w, 'Continue').click();
  await btn(w, 'Create a room').click();
  await w.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
}
export async function invite(w) {
  await btn(w, 'Invite').click();
  const code = (await w.win.getByRole('dialog').getByRole('heading', {level: 2}).innerText()).trim();
  await btn(w, 'Done').click();
  return code;
}
export async function join(w, name, code) {
  await w.win.getByRole('textbox', {name: 'Your name'}).fill(name);
  await btn(w, 'Continue').click();
  await w.win.getByRole('textbox', {name: 'Invite code'}).fill(code);
  await btn(w, 'Join').click();
  await w.win.getByText('Connected', {exact: true}).waitFor({timeout: 20000});
}
export function roomOf(who) {
  const room = JSON.parse(readFileSync(`${priv(P(who))}/room.json`, 'utf8'));
  return {
    state: () => fetch(`${room.relay}/rooms/${room.roomId}/state?member=${id(who)}`).then(r => r.json()),
    post: message => fetch(`${room.relay}/rooms/${room.roomId}/send`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({memberId: id(who), message})}),
  };
}

// The page shown in the Browser tab is its own web contents inside the window.
/** Run a script in the shown page (as the page would). */
export const inPage = (w, code) => w.app.evaluate(({webContents}, code) => {
  const wc = webContents.getAllWebContents().find(c => /^https?:/.test(c.getURL()));
  return wc ? wc.executeJavaScript(code) : null;
}, code);
export const pageUrl = w => w.app.evaluate(({webContents}) => webContents.getAllWebContents().find(c => /^https?:/.test(c.getURL()))?.getURL() ?? null);
/** A real mouse click on an element of the shown page. */
export async function clickInPage(w, selector) {
  const r = await inPage(w, `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return {x: Math.round(r.x + Math.min(r.width / 2, 60)), y: Math.round(r.y + r.height / 2)}; })()`);
  await w.app.evaluate(async ({webContents}, {x, y}) => {
    const wc = webContents.getAllWebContents().find(c => /^https?:/.test(c.getURL()));
    wc.sendInputEvent({type: 'mouseMove', x, y});
    await new Promise(r => setTimeout(r, 120));
    wc.sendInputEvent({type: 'mouseDown', x, y, button: 'left', clickCount: 1});
    wc.sendInputEvent({type: 'mouseUp', x, y, button: 'left', clickCount: 1});
  }, r);
}
/** The window as it looks on screen, with the page in it (a normal page screenshot leaves it out). */
export async function shoot(w, name) {
  const b64 = await w.app.evaluate(async ({BrowserWindow, desktopCapturer}) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.moveTop();
    await new Promise(r => setTimeout(r, 400));
    const [width, height] = win.getSize();
    const all = await desktopCapturer.getSources({types: ['window'], thumbnailSize: {width: width * 1.25 | 0, height: height * 1.25 | 0}});
    return all.find(s => s.id === win.getMediaSourceId())?.thumbnail.toPNG().toString('base64') ?? '';
  });
  if (b64) writeFileSync(`${EV}/${name}.png`, Buffer.from(b64, 'base64'));
  else console.log(`no picture for ${name}`);
}
export async function finish(...wins) {
  for (const w of wins) await w.app.close().catch(() => {});
  console.log(`${results.filter(Boolean).length}/${results.length}`);
  process.exit(results.every(Boolean) ? 0 : 1);
}

/** What an AI gets from one of CrewSync's tools. */
export async function tool(who, name, args = {}) {
  const req = createRequire(`${ROOT}/packages/mcp/package.json`);
  const {Client} = await import(`file:///${req.resolve('@modelcontextprotocol/sdk/client/index.js').replace(/\\/g, '/')}`);
  const {StdioClientTransport} = await import(`file:///${req.resolve('@modelcontextprotocol/sdk/client/stdio.js').replace(/\\/g, '/')}`);
  const client = new Client({name: 'check', version: '1'});
  await client.connect(new StdioClientTransport({command: 'node', args: [`${ROOT}/node_modules/tsx/dist/cli.mjs`, `${ROOT}/packages/mcp/src/cli.ts`], env: {...process.env, CREWSYNC_HOME: `${ROOT}/test-folders/${who}/home`, CREWSYNC_PROJECT: P(who)}}));
  await wait(1500);
  const r = await client.callTool({name, arguments: args});
  await client.close();
  return r.content.map(c => c.text ?? `[${c.type}]`).join('\n');
}

// A stand-in for Claude Code: writes down what is typed into it.
/** The environment that finds the stand-in first. */
export function standIn({name = 'layout-bin', ask = '', onLine = ''} = {}) {
  // `ask` is code that answers a "claude -p" question (in q); `onLine` runs for each line typed (in line).
  const BIN = `${ROOT}/test-folders/${name}`;
  mkdirSync(BIN, {recursive: true});
writeFileSync(`${BIN}/fake.mjs`, `import {appendFileSync} from 'node:fs';
const log = t => appendFileSync(process.env.CREWSYNC_HOME + '/typed.txt', t + '\\n');
if (process.argv[2] === '--version') { console.log('2.1.358 (Claude Code)'); process.exit(); }
if (process.argv[2] === 'auth') { console.log('{"loggedIn": true}'); process.exit(); }
const fs = await import('node:fs');
if (process.argv[2] === '-p') { let long = ''; for await (const d of process.stdin) long += d; const q = process.argv[3].startsWith('--') ? long : process.argv[3]; log('ASK ' + q.replace(/\\n/g, ' ')); const say = t => { console.log(JSON.stringify({result: t})); process.exit(); }; ${ask}; say('no answer'); }
log('START ' + process.cwd() + ' ' + process.argv.slice(2).join(' '));
console.log('stand-in AI is ready');
let line = '';
process.stdin.setRawMode?.(true);
process.stdin.on('data', d => { for (const c of d.toString()) if (c === '\\r' || c === '\\n') { log('LINE ' + line); console.log('> ' + line); { ${onLine} } line = ''; } else line += c; });
`);
writeFileSync(`${BIN}/claude.cmd`, `@"${process.execPath}" "%~dp0fake.mjs" %*\r\n`);
const pathName = Object.keys(process.env).find(k => k.toLowerCase() === 'path');
return {CREWSYNC_CLAUDE: `${BIN}/fake.mjs`, [pathName]: BIN.replace(/\//g, '\\') + delimiter + process.env[pathName]};
}
export const typed = who => { try { return readFileSync(`${ROOT}/test-folders/${who}/home/typed.txt`, 'utf8'); } catch { return ''; } };
/** To one's own AI. The classic layout has its terminal in sight already. */
export const toAi = async w => { if (await btn(w, 'Your AI').isVisible()) await btn(w, 'Your AI').click(); };
