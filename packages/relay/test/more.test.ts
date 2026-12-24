import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseClientMessage, PLAN_LIMIT, planOf, TOLD_LIMIT, type ClientMessage} from '@crewsync/shared';
import {RoomCore} from '../src/room-core';

let clock = 1000;
function crew() {
  const room = new RoomCore('test-room');
  for (const [id, name] of [['a', 'Ana'], ['b', 'Ben']]) room.handle(null, {type: 'hello', version: 1, member: {id, name, agent: 'claude-code'}}, clock++);
  const say = (who: string, msg: ClientMessage) => {
    const r = room.handle(who, msg, clock++).replies[0].msg;
    return r.type === 'error' ? r.message : null;
  };
  return {room, say, x: () => room.state.extras!};
}
const parse = (m: unknown) => parseClientMessage(JSON.stringify(m));

test('a plan waits for a teammate, and is answered once', () => {
  const {say, x} = crew();
  assert.equal(say('a', {type: 'plan_post', title: 'Login page', text: '1. Form\n2. Tests'}), null);
  const id = x().plans![0].id;
  assert.equal(planOf(x().plans, 'a')!.state, 'waiting');
  assert.match(say('a', {type: 'plan_answer', id, ok: false, note: 'no'})!, /your own/);
  assert.equal(say('b', {type: 'plan_answer', id, ok: false, note: 'Keep the old header'}), null);
  assert.deepEqual([x().plans![0].state, x().plans![0].note, x().plans![0].answerBy], ['change', 'Keep the old header', 'b']);
  assert.match(say('b', {type: 'plan_answer', id, ok: true})!, /already/);
  say('a', {type: 'plan_post', title: 'Login page 2', text: 'Better'});
  assert.equal(say('a', {type: 'plan_answer', id: planOf(x().plans, 'a')!.id, ok: true}), null, 'its own person may go ahead');
  assert.equal(planOf(x().plans, 'a')!.state, 'ok');
});

test('a newer plan replaces the waiting one, and the list stays short', () => {
  const {say, x} = crew();
  say('a', {type: 'plan_post', title: 'One', text: 'x'});
  say('a', {type: 'plan_post', title: 'Two', text: 'x'});
  assert.deepEqual(x().plans!.map(p => p.title), ['Two']);
  for (let i = 0; i < PLAN_LIMIT + 5; i++) {
    say('b', {type: 'plan_post', title: `P${i}`, text: 'x'});
    say('a', {type: 'plan_answer', id: planOf(x().plans, 'b')!.id, ok: true});
  }
  assert.equal(x().plans!.length, PLAN_LIMIT);
  assert.equal(planOf(x().plans, 'a')!.title, 'Two', 'the waiting one is kept');
  assert.match(say('b', {type: 'plan_remove', id: planOf(x().plans, 'a')!.id})!, /Only whoever/);
});

test('plans, answers and told changes never carry a key', () => {
  const {say, x} = crew();
  const key = 'token: ghp_0123456789abcdefghijklmnopqrstuvwxyz';
  assert.match(say('a', {type: 'plan_post', title: 'Deploy', text: key})!, /Not shared/);
  assert.match(say('a', {type: 'told_add', text: key, files: []})!, /Not shared/);
  say('a', {type: 'plan_post', title: 'Deploy', text: 'Run it'});
  assert.match(say('b', {type: 'plan_answer', id: x().plans![0].id, ok: true, note: key})!, /Not sent/);
});

test('told changes: newest kept, removed by their writer or the host', () => {
  const {say, x} = crew();
  for (let i = 0; i < TOLD_LIMIT + 3; i++) say('b', {type: 'told_add', text: `Change ${i}`, files: ['src\\a.ts', 'src/a.ts']});
  assert.equal(x().told!.length, TOLD_LIMIT);
  assert.deepEqual(x().told![0].files, ['src/a.ts']);
  say('a', {type: 'told_add', text: 'Mine', files: []});
  assert.match(say('b', {type: 'told_remove', id: x().told!.at(-1)!.id})!, /Only whoever/);
  assert.equal(say('b', {type: 'told_remove', id: x().told![0].id}), null);
});

test('bad shapes are refused, and a small fix keeps its mark', () => {
  assert.equal(parse({type: 'plan_post', title: '', text: 'x'}), null);
  assert.equal(parse({type: 'plan_post', title: 'x', text: 'y'.repeat(5000)}), null);
  assert.equal(parse({type: 'plan_answer', id: 'x', ok: 'yes'}), null);
  assert.equal(parse({type: 'told_add', text: 'x', files: 'a'}), null);
  const {say, room} = crew();
  assert.equal(say('a', parse({type: 'board_add', title: 'Typo in the header', kind: 'task', small: true})!), null);
  assert.equal(room.state.board![0].small, true);
});
