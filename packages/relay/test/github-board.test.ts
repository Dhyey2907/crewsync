import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseClientMessage, type RoomState} from '@crewsync/shared';
import {RoomCore} from '../src/room-core';

test('issue tasks: once on the board, never handed out as "the next one", taken when picked', () => {
  const room = new RoomCore('demo-room');
  let now = 1000;
  const send = (id: string | null, m: object) => room.handle(id, parseClientMessage(JSON.stringify(m))!, (now += 1000));
  send(null, {type: 'hello', version: 1, member: {id: 'ana', name: 'Ana', agent: 'claude-code'}});
  const issue = {repo: 'a/b', number: 12};
  const add = {type: 'board_add', title: 'GitHub issue #12: "x"', detail: 'Quoted', kind: 'bug', issue};
  send('ana', add);
  const board = () => (room.state as RoomState).board!;
  assert.deepEqual(board()[0].issue, issue);
  const again = send('ana', {...add, issue: {repo: 'A/B', number: 12}});
  assert.match(JSON.stringify(again.replies), /already on the board/);
  assert.match(JSON.stringify(send('ana', {type: 'board_take'}).replies), /Nothing free/);
  send('ana', {type: 'board_add', title: 'Own task', kind: 'task'});
  send('ana', {type: 'board_take'});
  assert.equal(board().find(t => t.status === 'doing')?.title, 'Own task');
  send('ana', {type: 'board_take', id: board()[0].id});
  assert.equal(board()[0].status, 'doing');
  send('ana', {type: 'board_done', id: board()[0].id});
  send('ana', add);
  assert.equal(board().filter(t => t.issue).length, 2, 'a reopened issue can come back');
});
