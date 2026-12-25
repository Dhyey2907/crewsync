import test from 'node:test';
import assert from 'node:assert/strict';
import {isValidInviteCode, mixedSystems, normalizeInviteCode, terminalEnd, typedInviteCode} from '@crewsync/shared';

const type = (keys: string) => [...keys].reduce((c, k) => typedInviteCode(c + k, c), '');

test('the dashes of an invite code come by themselves', () => {
  assert.equal(type('abcd'), 'ABCD-');
  assert.equal(type('abcdefghjk'), 'ABCD-EFG-HJK');
  assert.equal(type('abcd-efg-hjk'), 'ABCD-EFG-HJK'); // typed with dashes, as before
  assert.equal(type('abcdefghjkmnp'), 'ABCD-EFG-HJK');
  assert.ok(isValidInviteCode(normalizeInviteCode(type('abcdefghjk'))));
});

test('deleting goes past a dash', () => {
  assert.equal(typedInviteCode('ABCD', 'ABCD-'), 'ABCD');
  assert.equal(typedInviteCode('ABC', 'ABCD'), 'ABC');
  assert.equal(typedInviteCode('ABCD-EFG', 'ABCD-EFG-'), 'ABCD-EFG');
});

test('a pasted code or invite link works', () => {
  assert.equal(typedInviteCode(' abcd efg hjk ', ''), 'ABCD-EFG-HJK');
  assert.equal(typedInviteCode('https://relay.example/join/ABCD-EFG-HJK', ''), 'ABCD-EFG-HJK');
});

test('AIs hear about different computers only when they differ', () => {
  const m = (id: string, system?: 'mac' | 'windows', hasLeft = false) => ({id, name: id, system, hasLeft});
  assert.equal(mixedSystems([m('ana', 'mac'), m('ben', 'mac')], 'ana'), '');
  assert.equal(mixedSystems([m('ana', 'mac'), m('ben')], 'ana'), '');
  assert.equal(mixedSystems([m('ana', 'mac'), m('ben', 'windows', true)], 'ana'), '');
  assert.match(mixedSystems([m('ana', 'mac'), m('ben', 'windows')], 'ana'), /ana \(your person\): Mac, ben: Windows/);
});

test('a long terminal is cut at the start of a message', () => {
  const one = `\x1b[8;20;80t${'x'.repeat(90)}`;
  const end = terminalEnd(one.repeat(10), 350);
  assert.equal(end, one.repeat(3));
  assert.equal(terminalEnd('short', 350), 'short');
  assert.equal(terminalEnd('y'.repeat(400), 350).length, 350);
});
