import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseClientMessage, PIN_LIMIT, POLL_LIMIT, type ClientMessage} from '@crewsync/shared';
import {RoomCore} from '../src/room-core';

const hello = (id: string, name: string) => ({type: 'hello', version: 1, member: {id, name, agent: 'claude-code'}}) as const;
function room3() {
  const room = new RoomCore('test-room');
  for (const [id, n] of [['a', 'Ana'], ['b', 'Ben'], ['c', 'Cat']]) room.handle(null, hello(id, n), 0);
  const say = (who: string, m: ClientMessage) => room.handle(who, m, 10).replies;
  return {room, say};
}
const errorOf = (r: ReturnType<ReturnType<typeof room3>['say']>) => (r[0].msg.type === 'error' ? r[0].msg.message : null);

test('private messages cannot be pinned, and nobody learns they exist', () => {
  const {room, say} = room3();
  say('a', {type: 'chat', text: 'psst', to: 'b'});
  const id = room.state.chat![0].id;
  assert.match(errorOf(say('a', {type: 'pin', id, on: true}))!, /Private messages/);
  assert.match(errorOf(say('b', {type: 'pin', id, on: true}))!, /Private messages/);
  assert.deepEqual(say('c', {type: 'pin', id, on: true}), say('c', {type: 'pin', id: 'nope', on: true}));
  // Nor a reply in a private thread.
  say('b', {type: 'chat', text: 'yes', thread: id});
  assert.match(errorOf(say('b', {type: 'pin', id: room.state.chat![1].id, on: true}))!, /Private messages/);
  assert.equal(room.state.pins, undefined);
  assert.ok(!room.state.log.some(l => /psst|yes/.test(l.text)));
});

test('a pinned message outlives the chat limit, and goes once unpinned', () => {
  const {room, say} = room3();
  say('a', {type: 'chat', text: 'keep me'});
  const id = room.state.chat![0].id;
  say('b', {type: 'pin', id, on: true});
  say('b', {type: 'pin', id, on: true});
  assert.equal(room.state.pins!.length, 1);
  for (let i = 0; i < 320; i++) say('a', {type: 'chat', text: `m${i}`});
  assert.equal(room.state.chat![0].text, 'keep me');
  assert.ok(room.state.chat!.length <= 301);
  say('c', {type: 'pin', id, on: false});
  say('a', {type: 'chat', text: 'one more'});
  assert.ok(!room.state.chat!.some(c => c.id === id));
  assert.equal(room.state.chat!.length, 300);
});

test('pins are capped', () => {
  const {room, say} = room3();
  for (let i = 0; i <= PIN_LIMIT; i++) say('a', {type: 'chat', text: `m${i}`});
  const r = room.state.chat!.map(c => errorOf(say('a', {type: 'pin', id: c.id, on: true})));
  assert.equal(r.filter(Boolean).length, 1);
});

test('a vote: change it, take it back, end it, and make it a decision once', () => {
  const {room, say} = room3();
  say('a', {type: 'poll_add', question: 'Which map?', options: ['Leaflet', 'Google']});
  const p = () => room.state.polls![0];
  const id = p().id;
  say('a', {type: 'poll_vote', id, option: 1});
  say('a', {type: 'poll_vote', id, option: 0});
  say('b', {type: 'poll_vote', id, option: 0});
  say('c', {type: 'poll_vote', id, option: 1});
  assert.deepEqual(p().votes, {a: 0, b: 0, c: 1});
  assert.ok(errorOf(say('a', {type: 'poll_vote', id, option: 2})));
  assert.ok(errorOf(say('a', {type: 'poll_to_note', id})));
  assert.ok(errorOf(say('b', {type: 'poll_close', id})), 'Ben neither started it nor hosts');
  say('a', {type: 'poll_close', id});
  assert.ok(errorOf(say('c', {type: 'poll_vote', id, option: 0})));
  say('b', {type: 'poll_to_note', id});
  assert.deepEqual(room.state.notes.map(n => [n.kind, n.text, n.by]), [['decision', 'Which map? Leaflet (voted, 2 of 3)', 'b']]);
  assert.ok(errorOf(say('b', {type: 'poll_to_note', id})));
  assert.equal(room.state.notes.length, 1);
});

test('a tie or an empty vote decides nothing', () => {
  const {room, say} = room3();
  say('b', {type: 'poll_add', question: 'Tabs?', options: ['Yes', 'No']});
  const id = room.state.polls![0].id;
  say('a', {type: 'poll_vote', id, option: 0});
  say('b', {type: 'poll_vote', id, option: 1});
  say('a', {type: 'poll_close', id}); // the host may end anyone's vote
  assert.match(errorOf(say('a', {type: 'poll_to_note', id}))!, /tie/);
  assert.equal(room.state.notes.length, 0);
});

test('votes are capped: ended ones make room, open ones are kept', () => {
  const {room, say} = room3();
  const add = (q: string) => say('a', {type: 'poll_add', question: q, options: ['x', 'y']});
  for (let i = 0; i < POLL_LIMIT; i++) add(`q${i}`);
  assert.ok(errorOf(add('too many')));
  say('a', {type: 'poll_close', id: room.state.polls![3].id});
  assert.equal(errorOf(add('fits')), null);
  assert.equal(room.state.polls!.length, POLL_LIMIT);
  assert.ok(!room.state.polls!.some(p => p.question === 'q3'));
});

test('the relay checks votes it gets', () => {
  const p = (m: unknown) => parseClientMessage(JSON.stringify(m));
  assert.equal(p({type: 'poll_add', question: 'q', options: ['only one']}), null);
  assert.equal(p({type: 'poll_add', question: 'q', options: ['same', 'Same ']}), null);
  assert.equal(p({type: 'poll_add', question: 'q', options: ['a', 'b', 'c', 'd', 'e', 'f', 'g']}), null);
  assert.equal(p({type: 'poll_add', question: 'q', options: ['a', {}]}), null);
  assert.equal(p({type: 'poll_vote', id: 'x', option: 0.5}), null);
  assert.equal(p({type: 'poll_vote', id: 'x', option: -1}), null);
  assert.equal(p({type: 'pin', id: 'x'}), null);
  const {say} = room3();
  assert.match(errorOf(say('a', {type: 'poll_add', question: `Use sk-ant-${'a1'.repeat(15)}?`, options: ['a', 'b']}))!, /API key/);
});
