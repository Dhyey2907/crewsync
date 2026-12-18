import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RoomCore} from '../src/room-core';

const hello = (id: string, name: string) =>
  ({type: 'hello', version: 1, member: {id, name, agent: 'claude-code'}}) as const;

test('members join and see each other', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 1000);
  const {replies} = room.handle(null, hello('b', 'Ben'), 2000);
  const state = replies[0].msg.type === 'state' ? replies[0].msg.state : null;
  assert.deepEqual(state?.members.map(m => m.name), ['Ana', 'Ben']);
});

test('a claim blocks the other person and names the owner', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  room.handle(null, hello('b', 'Ben'), 0);
  const first = room.handle('a', {type: 'claim', paths: ['src\\App.tsx'], reason: 'layout', minutes: 30}, 0);
  assert.deepEqual(first.replies[0].msg, {type: 'claim_result', granted: ['src/App.tsx'], conflicts: []});
  const second = room.handle('b', {type: 'claim', paths: ['./src/App.tsx'], reason: 'fix', minutes: 30}, 1000);
  const r = second.replies[0].msg;
  assert.equal(r.type, 'claim_result');
  if (r.type === 'claim_result') {
    assert.deepEqual(r.granted, []);
    assert.equal(r.conflicts[0].ownerName, 'Ana');
  }
});

test('claims expire and can be released', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  room.handle('a', {type: 'claim', paths: ['x.ts', 'y.ts'], reason: 'r', minutes: 1}, 0);
  room.handle('a', {type: 'release', paths: ['x.ts']}, 10);
  assert.deepEqual(room.state.claims.map(c => c.path), ['y.ts']);
  room.expire(61_000);
  assert.equal(room.state.claims.length, 0);
});

test('messages before hello are refused', () => {
  const room = new RoomCore('test-room');
  const {replies} = room.handle(null, {type: 'activity', text: 'hi'}, 0);
  assert.equal(replies[0].msg.type, 'error');
});

test('going offline only when the last connection closes', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  assert.deepEqual(room.disconnect('a', true, 5), []);
  room.disconnect('a', false, 5);
  assert.equal(room.state.members[0].online, false);
});

test('notes are shared with the author and logged', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  room.handle(null, hello('b', 'Ben'), 0);
  const {replies} = room.handle('a', {type: 'add_note', kind: 'decision', text: 'Dates are ISO text'}, 5);
  assert.equal(replies[0].to, 'all');
  assert.deepEqual(room.state.notes.map(n => [n.kind, n.text, n.by]), [['decision', 'Dates are ISO text', 'a']]);
  assert.match(room.state.log.at(-1)!.text, /wrote a note/);
});

test('notes that look like secrets are refused and not stored', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  for (const text of ['use key sk-ant-abc123def456ghi789jkl012', 'password: hunter2hunter2', 'AKIAABCDEFGHIJKLMNOP']) {
    const {replies} = room.handle('a', {type: 'add_note', kind: 'discovery', text}, 1);
    assert.equal(replies[0].msg.type, 'error', text);
  }
  assert.equal(room.state.notes.length, 0);
});

test('claiming again never shortens an existing claim', () => {
  const room = new RoomCore('test-room');
  room.handle(null, hello('a', 'Ana'), 0);
  room.handle('a', {type: 'claim', paths: ['src/Home.tsx'], reason: 'trip list', minutes: 60}, 0);
  room.handle('a', {type: 'claim', paths: ['src/Home.tsx'], reason: 'editing', minutes: 20}, 1000);
  assert.equal(room.state.claims[0].expiresAt, 60 * 60_000);
  room.handle('a', {type: 'claim', paths: ['src/Home.tsx'], reason: 'editing', minutes: 90}, 2000);
  assert.equal(room.state.claims[0].expiresAt, 2000 + 90 * 60_000);
});
