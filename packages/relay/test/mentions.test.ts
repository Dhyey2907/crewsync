import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mentionsIn, newMentions, stateFor, type ClientMessage} from '@crewsync/shared';
import {RoomCore} from '../src/room-core';

const people = [
  {id: 'a', name: 'Ana'},
  {id: 'b', name: 'Ben (test)'},
  {id: 'c', name: 'Ben Carter'},
  {id: 'd', name: 'Zoë'},
  {id: 'x', name: 'Old Friend', hasLeft: true},
];
const ids = (t: string) => mentionsIn(t, people).map(m => m.ids);

test('names after @ are found: full, first name, either @ sign, any case', () => {
  assert.deepEqual(ids('hi @Ana, ok?'), [['a']]);
  assert.deepEqual(ids('＠ana'), [['a']]);
  assert.deepEqual(ids('@Ben Carter and @ben (test)!'), [['c'], ['b']]);
  assert.deepEqual(ids('@ben look'), [['b', 'c']], 'two Bens: both are told');
  assert.deepEqual(ids('@ZOË.'), [['d']]);
  assert.deepEqual(mentionsIn('see @Ana', people), [{start: 4, end: 8, ids: ['a']}]);
});

test('what is not a mention', () => {
  for (const t of ['Ana', 'me@ana.com', '@Anabel', '@ana_2', '@', '@ai what now', '@Old Friend']) assert.deepEqual(ids(t), [], t);
});

test('someone called exactly Ben wins over other Bens', () => {
  assert.deepEqual(mentionsIn('@Ben hi', [...people, {id: 'e', name: 'Ben'}]).map(m => m.ids), [['e']]);
});

test('new mentions only: not old ones, not your own, not private ones between others', () => {
  const room = new RoomCore('test-room');
  for (const [id, name] of [['a', 'Ana'], ['b', 'Ben'], ['c', 'Cat']]) room.handle(null, {type: 'hello', version: 1, member: {id, name, agent: 'claude-code'}}, 0);
  let now = 10;
  const say = (who: string, m: ClientMessage) => room.handle(who, m, now);
  say('a', {type: 'chat', text: '@Ben from before'});
  let r = newMentions(stateFor(room.state, 'b'), 'b', null);
  assert.equal(r.items.length, 0);
  // The same millisecond still counts, once.
  say('a', {type: 'chat', text: '@Ben same moment'});
  r = newMentions(stateFor(room.state, 'b'), 'b', r.mark);
  assert.deepEqual(r.items.map(i => i.text), ['@Ben same moment']);
  now = 20;
  say('a', {type: 'add_note', kind: 'decision', text: 'Ask @ben first'});
  say('b', {type: 'chat', text: 'I am @Ben'});
  say('a', {type: 'chat', text: 'do not tell @Ben', to: 'c'});
  say('c', {type: 'chat', text: 'hey @Ben', to: 'b'});
  r = newMentions(stateFor(room.state, 'b'), 'b', r.mark);
  assert.deepEqual(r.items.map(i => [i.kind, i.by, i.isPrivate]), [['chat', 'c', true], ['note', 'a', false]]);
  assert.equal(newMentions(stateFor(room.state, 'b'), 'b', r.mark).items.length, 0);
});
