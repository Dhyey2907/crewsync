// A reminder is dropped once the work it was for is over.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {RoomState} from '@crewsync/shared';
import {isOver} from '../src/waits';

const room = (board: object[], claims: object[] = []) => ({board, claims}) as unknown as RoomState;
const w = {kind: 'file' as const, id: 'js/chrome.js', at: 1, during: 't1'};

test('over when the task is finished, gone or passed on, or the file came after all', () => {
  assert.equal(isOver(w, room([{id: 't1', status: 'doing', owner: 'me'}]), 'me'), false);
  assert.equal(isOver(w, room([{id: 't1', status: 'done', owner: 'me'}]), 'me'), true);
  assert.equal(isOver(w, room([]), 'me'), true);
  assert.equal(isOver(w, room([{id: 't1', status: 'doing', owner: 'ben'}]), 'me'), true);
  assert.equal(isOver({...w, during: undefined}, room([]), 'me'), false);
  assert.equal(isOver({...w, during: undefined}, room([], [{path: 'js/chrome.js', owner: 'me'}]), 'me'), true);
  assert.equal(isOver({...w, during: undefined}, room([], [{path: 'js/chrome.js', owner: 'ben'}]), 'me'), false);
});
