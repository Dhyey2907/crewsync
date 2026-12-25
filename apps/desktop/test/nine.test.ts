import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {freePort, isSameServer, portUser, saysTaken, withPort, type Server} from '../electron/dev-server';
import {look, reach} from '../electron/doctor';
import {ago, connectionVerdict} from '../src/connectionVerdict';
import {quoteText} from '../src/quote';
import {starterPrompt} from '../src/starterPrompt';

const server = (o: Partial<Server>): Server => ({id: 'x', name: 'site', project: 'p', isHere: false, command: 'python -m http.server 8765', port: 8765, isInstalled: true, isSurePort: true, cwd: 'C:\\dev\\site', env: {}, ...o});

test('a taken port is noticed, unless the tool moves on by itself', () => {
  assert.ok(saysTaken('Error: listen EADDRINUSE: address already in use :::5173'));
  assert.ok(saysTaken('OSError: [WinError 10048] Only one usage of each socket address (protocol/network address/port) is normally permitted'));
  assert.ok(!saysTaken('Port 5173 is in use, trying another one...'));
  assert.ok(!saysTaken('Port 3000 is in use by process 12, using available port 3001 instead.'));
  assert.ok(!saysTaken('ready on http://localhost:5173'));
});

test('a server moves to another port in its command, its script or its environment', () => {
  assert.equal(withPort(server({}), 8766).command, 'python -m http.server 8766');
  assert.equal(withPort(server({command: 'node s.mjs 18765 8765'}), 9000).command, 'node s.mjs 18765 9000');
  assert.equal(withPort(server({command: 'npm.cmd run dev', port: 5173, script: 'vite'}), 5174).command, 'npm.cmd run dev -- --port 5174');
  assert.equal(withPort(server({command: 'npx.cmd wrangler dev', port: 8787}), 8788).command, 'npx.cmd wrangler dev --port 8788');
  const own = withPort(server({command: 'npm.cmd run dev', port: 3000, script: 'node server.mjs'}), 3001);
  assert.deepEqual([own.command, own.env.PORT, own.port], ['npm.cmd run dev', '3001', 3001]);
});

test('the same server is told apart from another program', () => {
  assert.ok(isSameServer('"C:\\Python\\python.exe" -m http.server 8765', server({})));
  assert.ok(isSameServer('node C:\\dev\\site\\node_modules\\vite\\bin\\vite.js', server({command: 'npm.cmd run dev', script: 'vite'})));
  assert.ok(!isSameServer('node C:\\dev\\site-two\\server.js', server({command: 'npm.cmd run dev', script: 'vite'})));
  assert.ok(!isSameServer('', server({})));
});

test('who is on a port, and the next free one', async () => {
  const s = createServer((_q, r) => r.end('{"ok":true}')).listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r));
  const port = (s.address() as AddressInfo).port;
  try {
    assert.match((await portUser(port, process.platform))!.name, /node/i);
    const free = await freePort(port);
    assert.ok(free && free !== port);
    const r = await reach(`http://127.0.0.1:${port}`);
    assert.equal(r.relay, true);
  } finally {
    s.close();
  }
  assert.equal((await reach('http://127.0.0.1:1')).relay, false);
});

test('the setup check says what to do on Windows and on a Mac', async () => {
  const none = async () => ({isOk: false, out: ''});
  const id = (all: Awaited<ReturnType<typeof look>>, x: string) => all.find(f => f.id === x);
  const win = await look('win32', none, {hasPackages: false, hasScripts: true});
  assert.match(id(win, 'claude')!.command!, /install\.ps1/);
  assert.match(id(win, 'git')!.command!, /^winget/);
  const asked: string[] = [];
  const mac = await look('darwin', async c => (asked.push(c), none()), {hasPackages: false, hasScripts: false});
  assert.match(id(mac, 'claude')!.command!, /install\.sh/);
  assert.equal(id(mac, 'git')!.command, 'xcode-select --install');
  assert.ok(!asked.includes('git --version'), 'asking for git on a bare Mac opens a window');
  assert.ok(id(mac, 'node')!.isOptional && id(mac, 'node')!.url);
  const answers: Record<string, string> = {'claude --version': '2.1.358 (Claude Code)', 'claude auth status': '{"loggedIn": true, "email": "someone@example.com"}', 'git --version': 'git version 2.50.1', 'git config user.name': 'Ana', 'node --version': 'v18.2.0'};
  const some = await look('win32', async c => ({isOk: c in answers, out: answers[c] ?? ''}), {hasPackages: true, hasScripts: true});
  assert.equal(id(some, 'signed-in')!.state, 'ok');
  assert.ok(!JSON.stringify(some).includes('example.com'), 'who you are stays out of it');
  assert.match(id(some, 'node')!.text, /old/);
});

test('the connection check blames the right side', () => {
  const ok = {internet: true, relay: true, ms: 40};
  const ben = {name: 'Ben', online: false, lastSeen: 0};
  assert.match(connectionVerdict({internet: false, relay: false, ms: null}, false, [ben]).title, /your internet/);
  assert.match(connectionVerdict({internet: true, relay: false, ms: null}, false, [ben]).title, /the relay/);
  assert.match(connectionVerdict(ok, false, [ben]).title, /not connected yet/);
  assert.match(connectionVerdict(ok, true, [ben]).text, /^Ben isn't connected/);
  assert.equal(connectionVerdict(ok, true, [{...ben, online: true}]).tone, 'success');
  assert.deepEqual([ago(5000), ago(300_000), ago(3_600_000), ago(172_800_000)], ['just now', '5 min ago', '1 hour ago', '2 days ago']);
});

test('quoted terminal lines, and the prompt an AI gets by itself', () => {
  assert.equal(quoteText('Ben', '\n\n npm test   \r\n2 failed\n\n'), "From Ben's terminal:\n>  npm test\n> 2 failed\n");
  assert.match(quoteText('Ben', Array(25).fill('x').join('\n')), /and 5 more lines/);
  assert.equal(quoteText('Ben', ' \n '), '');
  const own = starterPrompt(null, undefined, 'p', {proofOfDone: true}, true);
  assert.match(own, /finish_task needs proof/);
  assert.doesNotMatch(own, /tell me in two or three/);
  assert.match(starterPrompt(null, undefined, 'p'), /tell me in two or three/);
});
