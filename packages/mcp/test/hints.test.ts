import assert from 'node:assert/strict';
import {test} from 'node:test';
import {hints} from '../src/hints';

test('the AI is told about the clipboard and other AIs, unless the person switched them off', () => {
  assert.match(hints({}), /copy_prompt/);
  assert.match(hints({}), /message_ai/);
  assert.doesNotMatch(hints({copyPrompts: false}), /copy_prompt/);
  assert.doesNotMatch(hints({aiMessages: false}), /message_ai/);
});
