// Two FileSync engines in two temp folders, wired straight to each other (no relay, no windows).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {FileSync} from '../electron/files';
import type {PeerPayload} from '@crewsync/shared';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const base = mkdtempSync(join(tmpdir(), 'crewsync-files-'));
const ana = join(base, 'ana');
const ben = join(base, 'ben');
mkdirSync(join(ana, 'src'), {recursive: true});
mkdirSync(join(ana, 'dist'), {recursive: true});
mkdirSync(ben, {recursive: true});
writeFileSync(join(ana, 'src', 'a.ts'), 'export const a = 1;\n');
writeFileSync(join(ana, '.gitignore'), 'dist/\nprivate-notes.txt\n');
writeFileSync(join(ana, 'dist', 'bundle.js'), 'built();\n');
writeFileSync(join(ana, 'private-notes.txt'), 'my notes\n');
writeFileSync(join(ana, '.env'), 'DB_PASSWORD=hunter2hunter2\n');
writeFileSync(join(ana, 'src', 'config.ts'), 'export const apiKey = "sk-ant-abcdefghijklmnopqrstuvwxyz123";\n');

const sent: Array<{from: string; payload: PeerPayload}> = [];
let A: FileSync, B: FileSync;
const deliver = (from: 'ana' | 'ben') => (payload: PeerPayload, to?: string) => {
  sent.push({from, payload});
  const target = from === 'ana' ? B : A;
  if (!to || to === (from === 'ana' ? 'ben' : 'ana')) setImmediate(() => target.onPeer(from, payload));
};
A = new FileSync(ana, deliver('ana'), () => {}, () => {});
B = new FileSync(ben, deliver('ben'), () => {}, () => {});

test('a newcomer gets the shared files and nothing secret or ignored', async () => {
  A.start();
  B.start();
  B.connected();
  await wait(500);
  const paths = B.view().inbox.map(e => e.path).sort();
  assert.deepEqual(paths, ['.gitignore', 'src/a.ts']);
  assert.equal(B.bringIn(B.view().inbox.map(e => e.id)), 2);
  assert.equal(readFileSync(join(ben, 'src', 'a.ts'), 'utf8'), 'export const a = 1;\n');
  for (const p of ['.env', 'dist/bundle.js', 'private-notes.txt', 'src/config.ts']) assert.equal(existsSync(join(ben, p)), false, p);
  const everything = JSON.stringify(sent);
  assert.equal(everything.includes(Buffer.from('hunter2').toString('base64').slice(0, 8)), false);
  assert.equal(everything.includes('.env'), false, 'the .env file is never even named');
  const held = A.view().heldBack.map(h => h.path);
  assert.ok(held.includes('.env') && held.includes('src/config.ts') && held.includes('dist/'), held.join(','));
});

test('a saved change reaches the other laptop; automatic mode brings it in', async () => {
  B.setAuto(true);
  writeFileSync(join(ana, 'src', 'a.ts'), 'export const a = 2;\n');
  await wait(2000);
  assert.equal(readFileSync(join(ben, 'src', 'a.ts'), 'utf8'), 'export const a = 2;\n');
  assert.ok(B.view().restorePoints.length >= 2, 'a restore point is saved before each bring-in');
});

test('a file changed on both sides is a conflict, never brought in by itself', async () => {
  writeFileSync(join(ben, 'src', 'a.ts'), 'export const a = "ben";\n');
  await wait(1500); // Ben's save goes out too; Ana gets it as ready (she has not changed it since)
  writeFileSync(join(ana, 'src', 'a.ts'), 'export const a = "ana";\n');
  await wait(2000);
  const c = B.view().inbox.find(e => e.path === 'src/a.ts');
  assert.equal(c?.status, 'conflict');
  assert.equal(readFileSync(join(ben, 'src', 'a.ts'), 'utf8'), 'export const a = "ben";\n', 'Ben keeps his until he picks');
  B.bringIn([c!.id]); // take theirs
  assert.equal(readFileSync(join(ben, 'src', 'a.ts'), 'utf8'), 'export const a = "ana";\n');
  const rp = B.view().restorePoints[0];
  assert.ok(B.goBack(rp.id));
  assert.equal(readFileSync(join(ben, 'src', 'a.ts'), 'utf8'), 'export const a = "ben";\n', 'going back restores his version');
});

test('paths that try to leave the project are ignored', async () => {
  B.onPeer('ana', {kind: 'file', path: '../outside.txt', hash: 'x', prevHash: null, size: 1, chunk: 0, chunks: 1, data: 'eA==', reason: 'changed'});
  B.onPeer('ana', {kind: 'file', path: '.env', hash: 'x', prevHash: null, size: 1, chunk: 0, chunks: 1, data: 'eA==', reason: 'changed'});
  await wait(100);
  assert.equal(existsSync(join(base, 'outside.txt')), false);
  assert.equal(B.view().inbox.some(e => e.path === '.env' || e.path.includes('..')), false);
  A.stop();
  B.stop();
});

test('.gemini (CrewSync settings with this laptop\'s paths) is never shared', async () => {
  const {FileSync: FS} = await import('../electron/files');
  const dir = mkdtempSync(join(tmpdir(), 'crewsync-gem-'));
  mkdirSync(join(dir, '.gemini'), {recursive: true});
  writeFileSync(join(dir, '.gemini', 'settings.json'), '{"mcpServers":{}}');
  writeFileSync(join(dir, 'index.ts'), 'x');
  const fs2 = new FS(dir, () => {}, () => {}, () => {});
  fs2.start();
  assert.deepEqual(fs2.manifest().map(f => f.path), ['index.ts']);
  fs2.stop();
});
