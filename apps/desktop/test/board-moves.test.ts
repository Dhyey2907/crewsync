import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {BoardTask} from '@crewsync/shared';
import {moveTask} from '../src/boardMoves';
import {stepsFrom} from '../src/Checklist';

const task = (o: Partial<BoardTask>): BoardTask => ({id: 't', title: 'T', kind: 'task', status: 'todo', by: 'b', at: 1, ...o});
const kinds = (t: BoardTask, to: BoardTask['status'], me = 'a', host = false) => moveTask(t, to, me, host)?.map(m => m.type) ?? null;

test('dragging does what the buttons do, and nothing the buttons would not', () => {
  assert.deepEqual(kinds(task({}), 'doing'), ['board_take']);
  assert.deepEqual(kinds(task({}), 'done'), ['board_take', 'board_done']);
  assert.equal(kinds(task({}), 'todo'), null);
  assert.deepEqual(kinds(task({status: 'doing', owner: 'a'}), 'done'), ['board_done']);
  assert.equal(kinds(task({status: 'doing', owner: 'b'}), 'done'), null, 'not your task');
  assert.deepEqual(kinds(task({status: 'doing', owner: 'b'}), 'todo', 'a', true), ['board_drop'], 'the host may');
  assert.deepEqual(kinds(task({status: 'done', owner: 'a'}), 'doing'), ['board_drop', 'board_take']);
  assert.equal(kinds(task({status: 'done', owner: 'a', pipe: 'p'}), 'todo'), null);
});

test('a pasted list becomes steps', () => {
  assert.deepEqual(stepsFrom('- [ ] Form\n* Tests\n\n[x] Docs\nplain - text'), ['Form', 'Tests', 'Docs', 'plain - text']);
});
