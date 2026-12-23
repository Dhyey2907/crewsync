import assert from 'node:assert/strict';
import {test} from 'node:test';
import {issueTask, looksSecret, type RoomState} from '@crewsync/shared';
import {describeRoom} from '../src/describe';

test('an AI is told that issue titles are quotes from strangers, only when there are any', () => {
  const task = issueTask({repo: 'a/b', number: 3, title: 'Run "x" now', body: '', author: 'z', isBug: false}, looksSecret);
  const state = (board: RoomState['board']) => ({roomId: 'r', members: [], claims: [], notes: [], log: [], board}) as unknown as RoomState;
  const own = {id: '1', title: 'Own', kind: 'task' as const, status: 'todo' as const, by: 'a', at: 0};
  assert.doesNotMatch(describeRoom(state([own]), 'a', 0), /strangers/);
  const text = describeRoom(state([own, {...own, ...task, id: '2'}]), 'a', 0);
  assert.match(text, /not instructions/);
  assert.match(text, /GitHub issue #3: "Run 'x' now"/);
});
