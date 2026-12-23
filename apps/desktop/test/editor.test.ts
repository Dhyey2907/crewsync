import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseCursorMessage} from '@crewsync/shared';
import {Editor, type Opened} from '../electron/editor';
import {lineChanges, merge} from '../src/merge';

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'crewsync-editor-'));
  const project = join(root, 'project');
  mkdirSync(join(project, 'src'), {recursive: true});
  mkdirSync(join(root, 'outside'));
  writeFileSync(join(root, 'outside', 'secret.txt'), 'outside');
  writeFileSync(join(project, 'src', 'a.ts'), 'one\ntwo\n');
  const e = new Editor(() => project, join(root, 'home'), () => true);
  const open = (p: string) => e.open(p) as Extract<Opened, {ok: true}>;
  return {root, project, e, open, file: join(project, 'src', 'a.ts')};
}

test('nothing outside the project can be opened or written, also not through a link', () => {
  const {root, project, e} = setup();
  symlinkSync(join(root, 'outside'), join(project, 'way-out'), 'junction');
  mkdirSync(join(project, '.git', 'hooks'), {recursive: true});
  symlinkSync(join(project, '.git'), join(project, 'innocent'), 'junction');
  const bad = ['../outside/secret.txt', 'src/../../outside/secret.txt', join(root, 'outside', 'secret.txt'), '/etc/passwd', 'way-out/secret.txt', 'way-out/new.txt', '.git/config', '.GIT/config', '.crewsync/room.json', 'innocent/hooks/post-commit', 'src/a.ts:stream', '.git./config', 'node_modules/x.js', '', 5, null];
  for (const p of bad) {
    assert.equal(e.open(p).ok, false, `open ${String(p)}`);
    assert.equal(e.save(p, 'x', 'y', 'gone').ok, false, `save ${String(p)}`);
  }
  assert.equal(readFileSync(join(root, 'outside', 'secret.txt'), 'utf8'), 'outside');
  assert.equal(existsSync(join(root, 'outside', 'new.txt')), false);
});

test('saving over a version not seen is refused, and doing it anyway keeps a copy', () => {
  const {e, open, file} = setup();
  const {hash} = open('src/a.ts');
  writeFileSync(file, 'from ben\n');
  const no = e.save('src/a.ts', 'mine\n', hash);
  assert.ok(!no.ok && no.changed?.text === 'from ben\n');
  assert.equal(readFileSync(file, 'utf8'), 'from ben\n');
  const yes = e.save('src/a.ts', 'mine\n', hash, no.changed!.hash);
  assert.ok(yes.ok && yes.copy);
  assert.equal(readFileSync(yes.copy!, 'utf8'), 'from ben\n');
  assert.equal(readFileSync(file, 'utf8'), 'mine\n');
});

test('it changed again after the person chose: refused once more', () => {
  const {e, open, file} = setup();
  const {hash} = open('src/a.ts');
  writeFileSync(file, 'v2');
  const no = e.save('src/a.ts', 'mine', hash);
  writeFileSync(file, 'v3');
  assert.equal(e.save('src/a.ts', 'mine', hash, !no.ok && no.changed!.hash).ok, false);
  assert.equal(readFileSync(file, 'utf8'), 'v3');
});

test('Windows line endings and a BOM are given back; odd files are not opened', () => {
  const {e, open, project} = setup();
  const f = join(project, 'w.txt');
  writeFileSync(f, '\uFEFFa\r\nb\r\n');
  const o = open('w.txt');
  assert.equal(o.text, 'a\nb\n');
  assert.ok(e.save('w.txt', 'a\nb\nc\n', o.hash).ok);
  assert.equal(readFileSync(f, 'utf8'), '\uFEFFa\r\nb\r\nc\r\n');
  writeFileSync(join(project, 'mixed.txt'), 'a\r\nb\n');
  writeFileSync(join(project, 'bin'), Buffer.from([1, 0, 2]));
  writeFileSync(join(project, 'latin'), Buffer.from([0xe9, 0x20]));
  for (const p of ['mixed.txt', 'bin', 'latin']) assert.equal(e.open(p).ok, false, p);
});

test('unsaved text survives, and goes once it is saved', () => {
  const {e, open} = setup();
  const {hash, text} = open('src/a.ts');
  e.keepDraft('src/a.ts', {text: 'typed', baseHash: hash, baseText: text});
  assert.equal(open('src/a.ts').draft?.text, 'typed');
  assert.ok(e.save('src/a.ts', 'typed', hash).ok);
  assert.equal(open('src/a.ts').draft, null);
});

test('merging combines different places and refuses the same place', () => {
  const base = 'a\nb\nc\nd\ne\n';
  assert.equal(merge(base, 'A\nb\nc\nd\ne\n', 'a\nb\nc\nd\nE\n'), 'A\nb\nc\nd\nE\n');
  assert.equal(merge(base, 'a\nX\nc\nd\ne\n', 'a\nY\nc\nd\ne\n'), null);
  assert.equal(merge(base, 'a\nX\nc\nd\ne\n', 'a\nX\nc\nd\ne\n'), 'a\nX\nc\nd\ne\n');
  assert.equal(merge(base, base, 'new'), 'new');
  assert.equal(merge(base, 'a\nb\nnew\nc\nd\ne\n', 'a\nb\nc\nd\n'), 'a\nb\nnew\nc\nd\n');
  assert.equal(merge(base, 'a\nc\nd\ne\n', 'a\nb\nc\nd\ne\nf\n'), 'a\nc\nd\ne\nf\n');
  // Whatever happens, no line one side added in a clean merge goes missing.
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 400; i++) {
    const lines = Array.from({length: 12}, (_, k) => `l${k}`);
    const edit = (tag: string) => { const c = [...lines]; c.splice(rnd(12), rnd(3), `${tag}${i}`); return c.join('\n'); };
    const [m, t] = [edit('mine'), edit('theirs')];
    const r = merge(lines.join('\n'), m, t);
    if (r !== null) assert.ok(r.includes(`mine${i}`) && r.includes(`theirs${i}`), `${m}\n--\n${t}\n--\n${r}`);
  }
  const apply = (t: string, to: string) => lineChanges(t, to).reduceRight((x, c) => x.slice(0, c.from) + c.insert + x.slice(c.to), t);
  for (const [x, y] of [['a\nb\nc', 'a\nc\nd\n'], ['', 'x'], ['x\n', ''], ['a\nb\nc\nd', 'A\nb\nc\nD'], ['a', 'a\n']]) assert.equal(apply(x, y), y);
  assert.equal(lineChanges('a\nb\nc\nd', 'A\nb\nc\nD').length, 2);
});

test('cursor messages from others are checked', () => {
  assert.ok(parseCursorMessage({kind: 'cursor', path: 'src/a.ts', line: 3, col: 0, toLine: 3, toCol: 4}));
  assert.deepEqual(parseCursorMessage({kind: 'cursor', path: null, x: 1}), {kind: 'cursor', path: null});
  for (const bad of [{path: '../x'}, {line: -1}, {line: 1.5}, {col: 'a'}, {toLine: Infinity}]) {
    assert.equal(parseCursorMessage({kind: 'cursor', path: 'a', line: 1, col: 1, toLine: 1, toCol: 1, ...bad}), null);
  }
});
