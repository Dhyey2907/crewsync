import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanMessage, messageInput, plainMessage} from '../electron/commit-message';

test('a plain message names what changed', () => {
  const f = (path: string, kind: 'new' | 'changed' | 'removed' = 'changed') => ({path, kind});
  assert.equal(plainMessage([f('src/App.tsx')]), 'Update App.tsx');
  assert.equal(plainMessage([f('a.ts', 'new'), f('b.ts', 'new')]), 'Add a.ts and b.ts');
  assert.equal(plainMessage([f('src/a.ts', 'new'), f('src/b.ts', 'new'), f('src/c.ts', 'new')]), 'Add 3 files in src');
  assert.equal(plainMessage([f('README.md'), f('src/b.ts', 'new'), f('c.ts', 'removed')]), 'Update README.md and 2 other files');
  assert.equal(plainMessage([f('old.ts', 'removed')]), 'Remove old.ts');
  assert.equal(plainMessage([]), '');
});

test("keys never reach the AI, and its answer is cleaned up", () => {
  const input = messageInput('+token = abcdefgh123\n+ok', ['Add trips']);
  assert.ok(!input.includes('abcdefgh123') && input.includes('+ok') && input.includes('- Add trips'));
  assert.equal(cleanMessage('```\nAdd filters\n\nSo trips can be found.\n```'), 'Add filters\n\nSo trips can be found.');
  assert.equal(cleanMessage('"Add filters"'), 'Add filters');
  assert.equal(cleanMessage('  '), null);
  assert.equal(cleanMessage(`Use sk-ant-${'a'.repeat(30)}`), null);
});
