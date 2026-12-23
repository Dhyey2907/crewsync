// Merging two versions of a file: the line merge itself, and saving it between two FileSync engines.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {PeerPayload} from '@crewsync/shared';
import {FileSync} from '../electron/files';
import {isClash, mergePrompt, mergeText, parseMergeAnswer} from '../electron/quality/merge';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const until = async (what: string, ok: () => boolean) => {
  for (let i = 0; i < 80; i++) {
    if (ok()) return;
    await wait(100);
  }
  assert.fail(`never happened: ${what}`);
};
const L = (...l: string[]) => l.join('\n') + '\n';

test('changes in different places fit together without an AI', () => {
  const r = mergeText(L('a', 'b', 'c', 'd', 'e'), L('A', 'b', 'c', 'd', 'e'), L('a', 'b', 'c', 'd', 'E', 'f'));
  assert.equal(r.clashes, 0);
  assert.equal(r.join(), L('A', 'b', 'c', 'd', 'E', 'f'));
});

test('the same change on both sides is no clash; a line one side removed stays removed', () => {
  const r = mergeText(L('a', 'b', 'c', 'd'), L('X', 'b', 'c', 'd'), L('X', 'b', 'c'));
  assert.equal(r.clashes, 0);
  assert.equal(r.join(), L('X', 'b', 'c'));
});

test('the same lines changed differently is a clash, and only those lines are asked for', () => {
  const r = mergeText(L('a', 'b', 'c', 'd'), L('a', 'mine', 'c', 'd'), L('a', 'theirs', 'c', 'D'));
  assert.equal(r.clashes, 1);
  assert.deepEqual(r.parts.filter(isClash), [{base: ['b'], mine: ['mine'], theirs: ['theirs']}]);
  assert.equal(r.join([['both']]), L('a', 'both', 'c', 'D'));
  assert.match(mergePrompt('x.ts', r.parts, 'Ben'), /\[\[PLACE 1: MINE\]\]\nmine\n\[\[PLACE 1: THEIRS\]\]\ntheirs/);
});

test('without a version both had, nothing is dropped silently: every difference is a clash', () => {
  const r = mergeText(null, L('a', 'b', 'c'), L('a', 'c', 'd'));
  assert.equal(r.clashes, 2);
});

test('Windows line endings are kept, and do not make a clash by themselves', () => {
  const r = mergeText('a\nb\nc\n', 'A\r\nb\r\nc\r\n', 'a\nb\nC\n');
  assert.equal(r.clashes, 0);
  assert.equal(r.join(), 'A\r\nb\r\nC\r\n');
});

test('random merges: with only one side changed the result is that side', () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const edit = (l: string[]) => l.flatMap(x => (rnd(6) === 0 ? [] : rnd(6) === 0 ? [x, `new${rnd(99)}`] : [x]));
  for (let i = 0; i < 300; i++) {
    const base = Array.from({length: rnd(20)}, () => `l${rnd(8)}`);
    const other = edit(base);
    const [b, o] = [base.join('\n'), other.join('\n')];
    assert.equal(mergeText(b, o, b).join(), o);
    assert.equal(mergeText(b, b, o).join(), o);
    assert.equal(mergeText(b, o, o).join(), o);
  }
});

test("an answer that misses a place, or still has markers in it, isn't used", () => {
  assert.deepEqual(parseMergeAnswer('[[MERGED 1]]\nx\ny\n[[MERGED 1 END]]\n[[MERGED 2]]\n[[MERGED 2 END]]', 2), [['x', 'y'], []]);
  assert.equal(parseMergeAnswer('[[MERGED 1]]\nx\n[[MERGED 1 END]]', 2), null);
  assert.equal(parseMergeAnswer('[[MERGED 1]]\n[[PLACE 1: MINE]]\n[[MERGED 1 END]]', 1), null);
  assert.equal(parseMergeAnswer('Sure! Here it is.', 1), null);
});

test('a conflict between two laptops: merged, restorable, and clean for the other side', async () => {
  const root = mkdtempSync(join(tmpdir(), 'crewsync-merge-'));
  const [ana, ben] = [join(root, 'ana'), join(root, 'ben')];
  mkdirSync(ana);
  mkdirSync(ben);
  const file = (d: string) => join(d, 'a.ts');
  const read = (d: string) => readFileSync(file(d), 'utf8');
  writeFileSync(file(ana), L('one', 'two', 'three', 'four', 'five'));
  let A: FileSync, B: FileSync;
  let hold = false;
  const held: Array<() => void> = [];
  const deliver = (from: string, target: () => FileSync) => (p: PeerPayload) => {
    const go = () => setImmediate(() => target().onPeer(from, p));
    if (hold) held.push(go);
    else go();
  };
  A = new FileSync(ana, deliver('ana', () => B), () => {}, () => {});
  B = new FileSync(ben, deliver('ben', () => A), () => {}, () => {});
  A.start();
  B.start();
  B.connected();
  try {
    await until('Ben is offered the file', () => B.view().inbox.length === 1);
    B.bringIn(B.view().inbox.map(e => e.id));
    // Ben changes the end while Ana changes the start; both saves cross.
    hold = true;
    writeFileSync(file(ana), L('ONE', 'two', 'three', 'four', 'five'));
    writeFileSync(file(ben), L('one', 'two', 'three', 'four', 'FIVE'));
    await until('both saves are on their way', () => held.length >= 2);
    await wait(500);
    hold = false;
    held.splice(0).forEach(f => f());
    await until('Ben sees a conflict', () => B.view().inbox.some(e => e.status === 'conflict'));
    const id = B.view().inbox[0].id;
    const m = B.mergeInputs(id);
    assert.ok(!('error' in m));
    assert.equal(m.base, L('one', 'two', 'three', 'four', 'five'));
    const r = mergeText(m.base, m.mine, m.theirs);
    assert.equal(r.clashes, 0);
    assert.equal(B.saveMerge(id, r.join(), 'something else').ok, false, 'refused when his file changed meanwhile');
    assert.equal(read(ben), L('one', 'two', 'three', 'four', 'FIVE'));
    assert.equal(B.saveMerge(id, r.join(), m.mine).ok, true);
    const both = L('ONE', 'two', 'three', 'four', 'FIVE');
    assert.equal(read(ben), both);
    assert.equal(B.view().inbox.length, 0);
    // It reaches Ana as an ordinary update, not as another conflict.
    await until('Ana gets the merged file', () => A.view().inbox.some(e => e.status === 'ready' && e.path === 'a.ts'));
    A.bringIn(A.view().inbox.filter(e => e.status === 'ready').map(e => e.id));
    assert.equal(read(ana), both);
    const rp = B.view().restorePoints.find(p => p.label === 'Before merging a.ts');
    assert.ok(rp && B.goBack(rp.id));
    assert.equal(read(ben), L('one', 'two', 'three', 'four', 'FIVE'), 'going back gives his own version');
  } finally {
    A.stop();
    B.stop();
  }
});
