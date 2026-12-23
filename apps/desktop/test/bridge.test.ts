import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {AddressInfo} from 'node:net';
import {Bridge, systemVault, type Vault} from '../electron/bridge';

const TOKEN = 'abcDEF123'.repeat(7);
const vault: Vault = {seal: s => Buffer.from(s).reverse().toString('hex'), open: s => Buffer.from(s, 'hex').reverse().toString()};
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise(r => setTimeout(r, 10));
  assert.ok(ok(), 'waited too long');
};

/** A pretend Discord. `answers` are the status codes to give, in order; then 204. */
async function setup(answers: Array<[number, Record<string, string>?]> = [], v: Vault = vault) {
  const got: Array<{at: number; body: {content: string; allowed_mentions: unknown}}> = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', d => (raw += d));
    req.on('end', () => {
      got.push({at: Date.now(), body: JSON.parse(raw)});
      const [status, headers] = answers.shift() ?? [204];
      res.writeHead(status, headers).end();
    });
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const home = mkdtempSync(join(tmpdir(), 'crewsync-bridge-'));
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/webhooks/123456789012/${TOKEN}`;
  const make = () => new Bridge({home, vault: () => v, allowLocal: true, gather: 20, retry: [20, 20]});
  return {got, home, address, make, bridge: make(), done: () => (server.closeAllConnections(), server.close(), rmSync(home, {recursive: true, force: true}))};
}

test('off until switched on; a burst becomes one message; off again stops at once', async () => {
  const s = await setup();
  assert.equal(s.bridge.set('r', {on: true}).ok, false, 'no address yet');
  assert.deepEqual([s.bridge.save('r', s.address).on, s.bridge.view('r').service], [false, 'discord']);
  assert.ok(!s.bridge.view('r').events.includes('chat'), 'chat is not chosen by itself');
  s.bridge.send('r', ['too early']);
  s.bridge.set('r', {on: true});
  s.bridge.send('r', ['one']);
  s.bridge.send('r', ['two', 'my password: hunter2hunter2']);
  await until(() => s.got.length === 1);
  assert.match(s.got[0].body.content, /^one\ntwo\n\(something was not shown/);
  assert.deepEqual(s.got[0].body.allowed_mentions, {parse: []});
  s.bridge.send('r', ['never sent']);
  s.bridge.set('r', {on: false});
  s.bridge.send('other room', ['nor this']);
  await new Promise(r => setTimeout(r, 80));
  assert.equal(s.got.length, 1);
  s.done();
});

test('the address is stored sealed, never shown, survives a restart, and can be forgotten', async () => {
  const s = await setup();
  s.bridge.save('r', s.address);
  s.bridge.set('r', {on: true});
  const file = () => readFileSync(join(s.home, 'bridge.json'), 'utf8');
  assert.ok(!file().includes(TOKEN));
  assert.ok(!JSON.stringify(s.bridge.view('r')).includes(TOKEN));
  assert.equal(s.make().view('r').on, true);
  s.bridge.forget('r');
  assert.equal(file(), '{}');
  assert.equal(s.make().view('r').service, null);
  s.done();
});

test('without safe storage the address is not written down', async () => {
  const s = await setup([], null);
  assert.equal(s.bridge.save('r', s.address).kept, false);
  assert.ok(!readFileSync(join(s.home, 'bridge.json'), 'utf8').includes(TOKEN));
  assert.equal(s.bridge.set('r', {on: true}).on, true);
  assert.equal(s.make().view('r').service, null);
  const box = {isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'basic_text', encryptString: (v: string) => Buffer.from(v), decryptString: String};
  assert.equal(systemVault(box, 'linux'), null);
  assert.ok(systemVault(box, 'win32'));
  s.done();
});

test('slowing down is honoured, a hiccup is tried again, and a dead address switches sending off', async () => {
  const s = await setup([[429, {'retry-after': '0.6'}], [204], [500], [204], [404]]);
  s.bridge.save('r', s.address);
  s.bridge.set('r', {on: true});
  s.bridge.send('r', ['one']);
  await until(() => s.got.length === 2);
  assert.ok(s.got[1].at - s.got[0].at >= 550);
  await until(() => !s.bridge.view('r').problem);
  s.bridge.send('r', ['two']);
  await until(() => s.got.length === 4 && !s.bridge.view('r').problem);
  s.bridge.send('r', ['three']);
  await until(() => !s.bridge.view('r').on);
  const v = s.bridge.view('r');
  assert.match(v.problem ?? '', /sending is off/);
  assert.ok(!v.problem!.includes(TOKEN));
  s.bridge.send('r', ['four']);
  await new Promise(r => setTimeout(r, 80));
  assert.equal(s.got.length, 5);
  s.done();
});

test('it does not follow redirects, and errors never contain the address', async () => {
  const s = await setup([[307, {location: 'http://127.0.0.1:1/elsewhere'}]]);
  s.bridge.save('r', s.address);
  const r = await s.bridge.test('r');
  assert.equal(r.ok, false);
  assert.ok(!JSON.stringify(r).includes(TOKEN));
  assert.equal(s.bridge.save('r', 'https://evil.test/api/webhooks/1/x').ok, false);
  assert.equal(new Bridge({home: s.home, vault: () => vault, allowLocal: false}).save('r', s.address).ok, false, 'the installed app takes no local address');
  s.done();
});
