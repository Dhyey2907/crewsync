// Deleting a shared file reaches the other laptop: a restore point first, never a copy that was changed there.
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {FileSync} from '../electron/files';
import {crewFolder} from '../electron/private-folder';
import {Undo} from '../electron/undo';
import type {PeerPayload} from '@crewsync/shared';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const until = async (f: () => boolean, ms = 8000) => {
  for (const end = Date.now() + ms; !f() && Date.now() < end; ) await wait(50);
  return f();
};
const base = mkdtempSync(join(tmpdir(), 'crewsync-deleted-'));
type Side = {dir: string; files: FileSync; undo: Undo; p: (f: string) => string; put: (f: string, t?: string) => void; has: (f: string) => boolean};
const sides: Record<string, Side> = {};
let online = true;
const said: string[] = [];
for (const [me, them] of [['ana', 'ben'], ['ben', 'ana']]) {
  const dir = join(base, me);
  mkdirSync(dir);
  crewFolder(dir);
  const files = new FileSync(dir, (payload: PeerPayload) => {
    if (!online) return;
    setImmediate(() => {
      const to = sides[them];
      if (payload.kind === 'withdrawn') to.undo.withdrawn(me, payload.files);
      else to.files.onPeer(me, payload);
    });
  }, () => {}, t => said.push(`${me} ${t}`));
  const undo = new Undo(dir, () => files, () => {});
  const p = (f: string) => join(dir, f);
  sides[me] = {dir, files, undo, p, put: (f, t = f) => (mkdirSync(join(p(f), '..'), {recursive: true}), writeFileSync(p(f), t)), has: f => existsSync(p(f))};
}
const {ana, ben} = sides;
after(() => (ana.files.stop(), ben.files.stop()));
const share = async (...names: string[]) => {
  names.forEach(n => ana.put(n));
  assert.ok(await until(() => names.every(n => ben.has(n))), 'shared first');
  await wait(900); // Ben's own watcher has seen them too
};

test('deleted files go away on the other laptop, and can come back', async () => {
  ana.files.start();
  ben.files.start();
  ana.files.setAuto(true);
  ben.files.setAuto(true);
  await share('a.js', 'keep.js', 'old/one.js', 'old/two.js');
  rmSync(ana.p('a.js'));
  rmSync(ana.p('old'), {recursive: true});
  assert.ok(await until(() => !ben.has('a.js') && !ben.has('old/one.js') && !ben.has('old/two.js')));
  assert.ok(ben.has('keep.js'));
  assert.ok(said.some(s => /^ana deleted 3 files/.test(s)), said.join('; '));
  await wait(2500);
  assert.ok(!said.some(s => /^ben deleted/.test(s)), 'Ben does not send it on as his own');
  const rp = ben.files.view().restorePoints.find(r => r.files.some(f => f.path === 'a.js') && /deleted/.test(r.label))!;
  ben.files.goBack(rp.id);
  assert.ok(ben.has('a.js') && ben.has('old/two.js'));
});

test('a copy that was changed there stays', async () => {
  await share('mine.js');
  online = false;
  ben.put('mine.js', 'changed by Ben');
  await wait(1200);
  online = true;
  rmSync(ana.p('mine.js'));
  await wait(3500);
  assert.ok(ben.has('mine.js'));
});

test('saving by swapping files is no deletion', async () => {
  await share('swap.js');
  const n = said.length;
  rmSync(ana.p('swap.js'));
  await wait(300);
  ana.put('swap.tmp', 'new text');
  renameSync(ana.p('swap.tmp'), ana.p('swap.js'));
  await wait(3500);
  assert.ok(ben.has('swap.js'));
  assert.ok(!said.slice(n).some(s => /deleted swap\.js/.test(s)), said.slice(n).join('; '));
});

test('many at once, or changes brought in by hand: asked first', async () => {
  const many = Array.from({length: 25}, (_, i) => `many/${i}.js`);
  await share(...many);
  rmSync(ana.p('many'), {recursive: true});
  assert.ok(await until(() => ben.undo.leftovers().length === 25));
  assert.ok(many.every(ben.has));
  ben.undo.answerLeftover('*', true);
  assert.ok(!many.some(ben.has));
  assert.equal(ben.undo.leftovers().length, 0);
});

test('someone who was away hears of it, and does not bring the file back', async () => {
  await share('away.js');
  online = false;
  rmSync(ana.p('away.js'));
  await until(() => said.some(s => s === 'ana deleted away.js'));
  assert.ok(ben.has('away.js'));
  online = true;
  ana.files.connected();
  assert.ok(await until(() => !ben.has('away.js')));
  await wait(1500);
  assert.ok(!ana.has('away.js'));
});
