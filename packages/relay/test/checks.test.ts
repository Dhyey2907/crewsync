import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseClientMessage, type ClientMessage} from '@crewsync/shared';
import {RoomCore} from '../src/room-core';

let clock = 1000;
function crew() {
  const room = new RoomCore('test-room');
  const hello = (id: string, name: string) => room.handle(null, {type: 'hello', version: 1, member: {id, name, agent: 'claude-code'}}, clock++).replies[0].msg;
  hello('a', 'Ana');
  hello('b', 'Ben');
  hello('c', 'Cleo');
  const say = (who: string, msg: ClientMessage) => {
    const r = room.handle(who, msg, clock++).replies[0].msg;
    return r.type === 'error' ? r.message : null;
  };
  return {room, say, hello, task: () => room.state.board![0]};
}
const parse = (m: unknown) => parseClientMessage(JSON.stringify(m));

test('a task has steps anyone can tick, and only some can remove', () => {
  const {say, task} = crew();
  assert.equal(say('b', {type: 'board_add', title: 'Login', kind: 'task', checks: ['Form', 'Tests']}), null);
  assert.deepEqual(task().checks!.map(c => [c.text, c.done]), [['Form', false], ['Tests', false]]);
  const item = task().checks![0].id;
  assert.notEqual(item, task().checks![1].id);
  assert.equal(say('c', {type: 'board_check', id: task().id, item, done: true}), null);
  assert.deepEqual([task().checks![0].done, task().checks![0].by], [true, 'c']);
  say('c', {type: 'board_check', id: task().id, item, done: false});
  assert.equal(task().checks![0].by, undefined);
  assert.match(say('c', {type: 'board_check_remove', id: task().id, item})!, /Only whoever/);
  assert.equal(say('b', {type: 'board_check_remove', id: task().id, item}), null);
  assert.equal(task().checks!.length, 1);
  assert.match(say('a', {type: 'board_check_add', id: task().id, texts: Array(20).fill('x')})!, /at most/);
  assert.match(say('a', {type: 'board_check_add', id: task().id, texts: ['password = "hunter2hunter2hunter2"']})!, /looks like/);
  assert.match(say('a', {type: 'board_check', id: task().id, item: 'nope', done: true})!, /gone/);
});

test('steps are checked before they reach the room', () => {
  assert.equal(parse({type: 'board_check_add', id: 't', texts: []}), null);
  assert.equal(parse({type: 'board_check_add', id: 't', texts: ['x'.repeat(201)]}), null);
  assert.equal(parse({type: 'board_add', title: 'T', kind: 'task', checks: [3]}), null);
  assert.equal(parse({type: 'board_check', id: 't', item: 'i'}), null);
  assert.deepEqual(parse({type: 'board_check_add', id: 't', texts: [' a ', ' ']}), {type: 'board_check_add', id: 't', texts: ['a']});
});

test('a finished task that goes back is a fresh one', () => {
  const {say, task} = crew();
  say('b', {type: 'board_add', title: 'Login', kind: 'task'});
  say('b', {type: 'board_take', id: task().id});
  say('b', {type: 'board_done', id: task().id, result: 'works', proof: {text: 'ran it'}});
  assert.equal(task().status, 'done');
  assert.match(say('c', {type: 'board_drop', id: task().id})!, /isn't your task/);
  assert.equal(say('b', {type: 'board_drop', id: task().id}), null);
  assert.deepEqual([task().status, task().owner, task().result, task().proof, task().doneAt], ['todo', undefined, undefined, undefined, undefined]);
});

test('only the host closes a room, and then nothing is left in it', () => {
  const {room, say, hello} = crew();
  say('a', {type: 'add_note', kind: 'decision', text: 'We use Postgres'});
  say('b', {type: 'board_add', title: 'Login', kind: 'task'});
  assert.match(say('b', {type: 'close_room'})!, /Only the host/);
  const done = room.handle('a', {type: 'close_room'}, clock++);
  assert.deepEqual(done.replies, [{to: 'all', msg: {type: 'removed', by: 'a', closed: true}}]);
  assert.deepEqual(done.closeAll, ['a', 'b', 'c']);
  assert.deepEqual([room.state.members, room.state.notes, room.state.board, room.state.chat, room.state.log], [[], [], [], [], []]);
  for (const [id, name] of [['a', 'Ana'], ['b', 'Ben'], ['z', 'Zed']]) {
    const m = hello(id, name);
    assert.match(m.type === 'error' ? m.message : '', /closed by its host/);
  }
  assert.equal(room.makeInviteOnly(), false, 'its name is not used again');
  assert.match(room.mayInvite('a')!, /closed/);
  assert.match((() => { const m = new RoomCore('test-room', JSON.parse(JSON.stringify(room.state))).handle(null, {type: 'hello', version: 1, member: {id: 'a', name: 'Ana', agent: 'claude-code'}}, clock++).replies[0].msg; return m.type === 'error' ? m.message : ''; })(), /closed/, 'also after the relay restarts');
});
