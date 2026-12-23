// "@Ben's AI ...": who can write to whose AI, who can say what became of it, and when two AIs are stopped.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AI_TURNS, aiTurns, forTeammatesAi, parseClientMessage, stateFor, type ClientMessage, type Member} from '@crewsync/shared';
import {RoomCore} from '../src/room-core';

function room3() {
  const room = new RoomCore('test-room');
  for (const [id, name] of [['a', 'Ana'], ['b', 'Ben'], ['c', 'Cat']]) room.handle(null, {type: 'hello', version: 1, member: {id, name, agent: 'claude-code'}}, 0);
  let at = 10;
  const say = (who: string, m: ClientMessage) => {
    const r = room.handle(who, m, at++).replies[0].msg;
    return r.type === 'error' ? r.message : null;
  };
  return {room, say, last: () => room.state.chat!.at(-1)!};
}

test("reads @Ben's AI in the ways people write it, and nothing else", () => {
  const m = [{id: 'a', name: 'Ana'}, {id: 'b', name: 'Ben'}, {id: 'l', name: 'Ben Lee'}] as Member[];
  const f = (t: string) => forTeammatesAi(t, m, 'a');
  for (const t of ["@Ben's AI fix it", '@ben’s ai: fix it', '@ben ai fix it', '@bens AI, fix it', '@Ben-ai fix it']) assert.deepEqual(f(t), {id: 'b', name: 'Ben', text: 'fix it'}, t);
  assert.equal(f("@Ben Lee's AI hello\nthere")?.id, 'l');
  assert.equal(f("@Ben Lee's AI hello\nthere")?.text, 'hello\nthere');
  for (const t of ['@ai fix it', '@Ben fix it', "@Ana's AI fix it", '@Ben aims high', "hey @Ben's AI fix it", '@Zoe ai fix']) assert.equal(f(t), null, t);
});

test('a message for an AI carries whose it is, and only that person can say what became of it', () => {
  const {say, last} = room3();
  assert.equal(say('a', {type: 'chat', text: 'which port?', forAi: 'b'}), null);
  assert.equal(last().forAi, 'b');
  const id = last().id;
  assert.ok(say('a', {type: 'ai_receipt', id, receipt: 'started'}));
  assert.ok(say('c', {type: 'ai_receipt', id, receipt: 'started'}));
  assert.equal(last().aiReceipt, undefined);
  assert.equal(say('b', {type: 'ai_receipt', id, receipt: 'started'}), null);
  assert.equal(last().aiReceipt, 'started');
});

test('not to yourself, to nobody, to someone who left, or into a conversation they cannot read', () => {
  const {room, say} = room3();
  assert.ok(say('a', {type: 'chat', text: 'x', forAi: 'a'}));
  assert.ok(say('a', {type: 'chat', text: 'x', forAi: 'zz'}));
  assert.ok(say('a', {type: 'chat', text: 'x', to: 'c', forAi: 'b'}));
  say('a', {type: 'chat', text: 'only Cat', to: 'c'});
  const secret = room.state.chat!.at(-1)!.id;
  assert.ok(say('a', {type: 'chat', text: 'x', thread: secret, forAi: 'b'}));
  say('b', {type: 'leave'});
  assert.ok(say('a', {type: 'chat', text: 'x', forAi: 'b'}));
  assert.equal(room.state.chat!.length, 1);
});

test('a private one stays private, and secrets are refused', () => {
  const {room, say} = room3();
  assert.equal(say('a', {type: 'chat', text: 'quietly', to: 'b', forAi: 'b'}), null);
  assert.equal(stateFor(room.state, 'c').chat!.length, 0);
  assert.ok(say('a', {type: 'chat', text: 'use sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789', forAi: 'b'}));
});

test('two AIs are counted until a person writes', () => {
  const {room, say, last} = room3();
  say('a', {type: 'chat', text: 'start', forAi: 'b'});
  const thread = last().id;
  for (let i = 0; i < AI_TURNS + 1; i++) say(i % 2 ? 'a' : 'b', {type: 'chat', text: `n${i}`, ai: true, thread, forAi: i % 2 ? 'b' : 'a'});
  assert.equal(aiTurns(room.state, last()), AI_TURNS + 1);
  say('c', {type: 'chat', text: 'go on', thread});
  say('b', {type: 'chat', text: 'ok', ai: true, thread, forAi: 'a'});
  assert.equal(aiTurns(room.state, last()), 1);
});

test('nonsense from outside is dropped', () => {
  const p = (m: unknown) => parseClientMessage(JSON.stringify(m));
  assert.equal(p({type: 'chat', text: 'x', forAi: 5}), null);
  assert.equal(p({type: 'ai_receipt', id: 'x', receipt: 'hacked'}), null);
  assert.deepEqual(p({type: 'ai_receipt', id: 'x', receipt: 'off'}), {type: 'ai_receipt', id: 'x', receipt: 'off'});
});
