import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Practice} from '../electron/practice';

function setup() {
  const base = mkdtempSync(join(tmpdir(), 'crewsync-practice-'));
  const root = join(base, 'real');
  mkdirSync(root);
  for (const [f, t] of [['a.txt', 'one\n'], ['b.txt', 'two\n'], ['c.txt', 'three\n'], ['.env', 'KEY=1']]) writeFileSync(join(root, f), t);
  const put: string[][] = [];
  const p = new Practice(root, join(base, 'copy'), dir => readdirSync(dir).filter(f => f !== '.env'), files => {
    put.push(files.map(f => f.path));
    for (const f of files) if (f.data) writeFileSync(join(root, f.path), f.data); else rmSync(join(root, f.path));
  });
  return {root, p, put, real: (f: string) => readFileSync(join(root, f), 'utf8')};
}

test('work on the copy changes nothing until it is accepted, file by file', () => {
  const {p, real, root, put} = setup();
  assert.deepEqual(p.view(), {on: false, changes: []});
  assert.equal(p.start().ok, true);
  assert.equal(existsSync(join(p.folder, '.env')), false, 'secrets stay out of the copy');
  writeFileSync(join(p.folder, 'a.txt'), 'one better\n');
  writeFileSync(join(p.folder, 'new.txt'), 'new\n');
  rmSync(join(p.folder, 'c.txt'));
  assert.deepEqual(p.view().changes.map(c => [c.path, c.kind]), [['a.txt', 'changed'], ['c.txt', 'gone'], ['new.txt', 'new']]);
  assert.equal(real('a.txt'), 'one\n');
  assert.match(p.patch('a.txt')!, /\+one better/);
  assert.equal(p.accept(['a.txt', 'b.txt', '../outside']), 1, 'only real changes of the copy count');
  assert.equal(real('a.txt'), 'one better\n');
  assert.deepEqual(put, [['a.txt']]);
  assert.deepEqual(p.view().changes.map(c => c.path), ['c.txt', 'new.txt']);
  p.accept(['c.txt', 'new.txt']);
  assert.equal(existsSync(join(root, 'c.txt')), false);
  assert.equal(p.view().changes.length, 0);
});

test('a file you changed yourself in the meantime is marked', async () => {
  const {p, root} = setup();
  p.start();
  writeFileSync(join(p.folder, 'b.txt'), 'theirs\n');
  assert.equal(p.view().changes[0].clash, false);
  writeFileSync(join(root, 'b.txt'), 'mine\n');
  assert.equal(p.view().changes[0].clash, true);
  await p.stop();
  assert.deepEqual(p.view(), {on: false, changes: []});
  assert.equal(readFileSync(join(root, 'b.txt'), 'utf8'), 'mine\n');
});
