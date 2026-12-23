// Git status on a person's card: only a branch name and counts, only their own, gone when switched off.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gitLine, parseClientMessage} from '@crewsync/shared';
import {RoomCore} from '../src/room-core';

const room = () => {
  const r = new RoomCore('test-room');
  r.handle(null, {type: 'hello', version: 1, member: {id: 'a', name: 'Ana', agent: 'claude-code'}}, 0);
  r.handle(null, {type: 'hello', version: 1, member: {id: 'b', name: 'Ben', agent: 'claude-code'}}, 0);
  return r;
};

test('the relay keeps only the branch and the counts', () => {
  const msg = parseClientMessage(JSON.stringify({type: 'git_status', branch: 'main', changed: 2, unpushed: 1, files: ['secret.txt'], member: 'b'}));
  assert.deepEqual(msg, {type: 'git_status', branch: 'main', changed: 2, unpushed: 1});
  const r = room();
  r.handle('a', msg!, 5);
  assert.deepEqual(r.state.members[0].git, {branch: 'main', changed: 2, unpushed: 1, at: 5});
  assert.equal(r.state.members[1].git, undefined);
  r.handle('a', {type: 'git_status_off'}, 6);
  assert.equal(r.state.members[0].git, undefined);
});

test('bad Git status messages are refused, and leaving clears it', () => {
  for (const bad of [{branch: 5, changed: 0, unpushed: 0}, {branch: 'x'.repeat(201), changed: 0, unpushed: 0}, {branch: 'a\u001b[2J', changed: 0, unpushed: 0}, {branch: 'main', changed: -1, unpushed: 0}, {branch: 'main', changed: 1.5, unpushed: 0}, {branch: 'main', changed: 0}]) {
    assert.equal(parseClientMessage(JSON.stringify({type: 'git_status', ...bad})), null, JSON.stringify(bad));
  }
  const r = room();
  r.handle('a', {type: 'git_status', branch: `sk-ant-${'x'.repeat(24)}`, changed: 0, unpushed: null}, 5);
  assert.equal(r.state.members[0].git!.branch, 'hidden');
  r.handle('a', {type: 'leave'}, 6);
  assert.equal(r.state.members[0].git, undefined);
});

test('the line on a card says what is left', () => {
  assert.equal(gitLine({branch: 'main', changed: 0, unpushed: 0}), 'main · all committed and pushed');
  assert.equal(gitLine({branch: 'main', changed: 1, unpushed: 2}), 'main · 1 file to commit · 2 commits to push');
  assert.equal(gitLine({branch: '', changed: 0, unpushed: null}), 'not on a branch · all committed');
});
