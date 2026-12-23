import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {RoomState} from '@crewsync/shared';
import {HIT_LIMIT, searchRoom} from '../src/search';

const member = (id: string, name: string) => ({id, name, agent: 'claude-code' as const, task: null, files: [], online: true, lastSeen: 0});
const state: RoomState = {
  roomId: 'r',
  members: [member('a', 'Ana'), member('b', 'Ben'), member('c', 'Cat')],
  claims: [],
  chat: [
    {id: 'c1', by: 'a', text: 'The café map is slow', at: 1},
    {id: 'c2', by: 'a', text: 'map secret for Ben', at: 2, to: 'b'},
    {id: 'c3', by: 'b', text: 'map reply', at: 3, to: 'a', thread: 'c2'},
  ],
  polls: [{id: 'p1', by: 'c', question: 'Which one?', options: ['Leaflet map', 'Google'], votes: {}, at: 4}],
  notes: [{id: 'n1', kind: 'decision', text: 'Use one map', by: 'b', at: 5}],
  board: [{id: 't1', title: 'Fix zoom', detail: 'on the map page', kind: 'bug', status: 'todo', by: 'a', at: 6}],
  handoffs: [{id: 'h1', from: 'a', to: 'c', task: 'Trips', done: 'the map', next: 'the list', files: ['src/map.ts'], status: 'declined', at: 7}],
  log: [
    {id: 'l1', by: 'b', text: 'wrote a note: Use one map', at: 5},
    {id: 'l2', by: 'b', text: 'edited src/map.ts', at: 8},
  ],
};
const ids = (who: string | null, q: string) => searchRoom(state, who, q).map(h => h.id);

test('one search covers chat, votes, notes, the board, handoffs and what happened, newest first', () => {
  assert.deepEqual(ids('a', 'map'), ['l2', 'h1', 't1', 'n1', 'p1', 'c3', 'c2', 'c1']);
});

test('private messages turn up only for the two people', () => {
  assert.deepEqual(ids('b', 'secret'), ['c2']);
  assert.deepEqual(ids('c', 'secret'), []);
  assert.ok(!ids('c', 'map').some(i => i === 'c2' || i === 'c3'));
  assert.ok(!ids(null, 'map').some(i => i === 'c2' || i === 'c3'));
});

test('all words must be there, in any order; accents, case and names count', () => {
  assert.deepEqual(ids('c', 'SLOW cafe'), ['c1']);
  assert.deepEqual(ids('c', 'ana map slow'), ['c1']);
  assert.deepEqual(ids('c', 'slow nothing'), []);
  assert.deepEqual(ids('c', '   '), []);
  assert.deepEqual(ids('c', '.*'), []);
});

test('the list is capped', () => {
  const many = {...state, chat: Array.from({length: 200}, (_, i) => ({id: `m${i}`, by: 'a', text: 'hello', at: i}))};
  assert.equal(searchRoom(many, 'a', 'hello').length, HIT_LIMIT);
});
