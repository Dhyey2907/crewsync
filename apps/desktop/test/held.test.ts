import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {PeerPayload} from '@crewsync/shared';
import {FileSync} from '../electron/files';
import {Git} from '../electron/git';
import {coverProjectSecrets, holdsProjectSecret} from '../../../packages/mcp/src/env-file';
import {heldForAi, heldForCrew, heldSince} from '../../../packages/mcp/src/held';

const KEY = '0f3b9c1d2e4a5f60718293a4b5c6d7e8';
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 60 && !ok(); i++) await wait(100);
};
const dir = mkdtempSync(join(tmpdir(), 'crewsync-held-'));
const p = (...x: string[]) => join(dir, ...x);
mkdirSync(p('.crewsync'));
writeFileSync(p('.crewsync', 'room.json'), JSON.stringify({files: true}));
writeFileSync(p('.env'), `WEATHER_API_KEY=${KEY}\nPORT=4870\n`);
const sent: PeerPayload[] = [];
const A = new FileSync(dir, m => sent.push(m), () => {}, () => {});
A.start();
const paths = () => sent.flatMap(m => (m.kind === 'file' ? [m.path] : []));
after(() => {
  A.stop();
  rmSync(dir, {recursive: true, force: true});
});

test('code that only loads a key is shared, and so is .env.example', async () => {
  writeFileSync(p('server.mjs'), 'const apiKey = loadApiKey();\n');
  writeFileSync(p('.env.example'), 'WEATHER_API_KEY=\nPORT=4870\n');
  await until(() => paths().length >= 2);
  assert.deepEqual(paths().sort(), ['.env.example', 'server.mjs']);
});

test('a file with the real key is kept back, listed as a surprise, and the AI hears of it', async () => {
  const before = Date.now() - 1;
  writeFileSync(p('notes.md'), `the key is ${KEY}\n`);
  writeFileSync(p('.env.sample'), `WEATHER_API_KEY=${KEY}\n`);
  await until(() => heldSince(dir, before).length >= 2);
  const held = Object.fromEntries(A.view().heldBack.map(h => [h.path, h]));
  assert.equal(held['notes.md'].why, 'contains a value from your .env file');
  assert.ok(held['notes.md'].isSurprise && held['.env.sample'].isSurprise);
  assert.equal(held['.env'].isSurprise, false);
  assert.match(heldForAi(heldSince(dir, before)), /notes\.md/);
  assert.ok(!heldForCrew(heldSince(dir, before)).includes('notes.md'), 'the crew is told how many, not which');
  assert.ok(!paths().includes('notes.md') && !JSON.stringify(sent).includes(Buffer.from(KEY).toString('base64').slice(0, 20)));
  assert.ok(!readFileSync(p('.crewsync', 'held.json'), 'utf8').includes(KEY));
});

test('it goes out once the key is gone, and a deleted file leaves the list', async () => {
  writeFileSync(p('notes.md'), 'the key is in .env\n');
  rmSync(p('.env.sample'));
  await until(() => paths().includes('notes.md') && !A.view().heldBack.some(h => h.path === '.env.sample'));
  assert.ok(paths().includes('notes.md'));
  assert.deepEqual(heldSince(dir, 0), []);
});

test('messages and terminals: the value itself is recognised and starred out', () => {
  assert.ok(holdsProjectSecret(`try ${KEY}`, dir));
  assert.ok(!holdsProjectSecret('port 4870', dir));
  assert.equal(coverProjectSecrets(`$ echo\n${KEY}\n4870`, dir), `$ echo\n${'*'.repeat(32)}\n4870`);
});

test('one button makes a repository that leaves the .env file out', async () => {
  const git = new Git(dir);
  assert.equal((await git.view()).state, 'no-repo');
  assert.deepEqual(await git.init(), {ok: true});
  const v = await git.view();
  assert.equal(v.state, 'ok');
  assert.equal(v.branch, 'main');
  assert.ok(existsSync(p('.gitignore')));
  const seen = execFileSync('git', ['status', '--porcelain', '-uall'], {cwd: dir, encoding: 'utf8'});
  assert.ok(seen.includes('.env.example') && !/\.env$/m.test(seen) && !seen.includes('.crewsync'), seen);
  assert.equal((await git.init()).ok, false, 'never twice');
});

test('a .gitignore that is there already stays as it is', async () => {
  const other = mkdtempSync(join(tmpdir(), 'crewsync-git-'));
  writeFileSync(join(other, '.gitignore'), 'mine\n');
  assert.deepEqual(await new Git(other).init(), {ok: true});
  assert.equal(readFileSync(join(other, '.gitignore'), 'utf8'), 'mine\n');
  rmSync(other, {recursive: true, force: true});
});
