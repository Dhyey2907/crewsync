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
