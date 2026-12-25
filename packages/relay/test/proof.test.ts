import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseClientMessage, type ClientMessage} from '@crewsync/shared';
import {RoomCore} from '../src/room-core';

test('proof of a finished task is kept on the board, without secrets or odd values', () => {
  const room = new RoomCore('r');
  room.handle(null, {type: 'hello', version: 1, member: {id: 'a', name: 'Ana', agent: 'claude-code'}}, 1);
  const done = (proof: unknown) => {
    room.handle('a', {type: 'board_add', title: 'Login', kind: 'task'}, 2);
    const t = room.state.board!.at(-1)!;
    room.handle('a', {type: 'board_take', id: t.id}, 3);
    room.handle('a', parseClientMessage(JSON.stringify({type: 'board_done', id: t.id, proof})) as ClientMessage, 4);
    assert.equal(t.status, 'done');
    return t.proof;
  };
  const picture = 'a'.repeat(32);
  assert.deepEqual(done({text: ' 14 passed ', picture, more: 1}), {text: '14 passed', picture});
  assert.equal(done({picture: '../../x'}), undefined);
  assert.equal(done('yes'), undefined);
  assert.equal(done(undefined), undefined);
  assert.equal(done({text: 'key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789'}), undefined);
});
