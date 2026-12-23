import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {memberKey as app} from '../../mcp/src/member-key.ts';
import {memberKey as hooks} from '../hooks/room.mjs';

test('the hooks and the app prove who you are with the same key, different for each relay', () => {
  const home = (process.env.CREWSYNC_HOME = mkdtempSync(join(tmpdir(), 'crewsync-key-')));
  const key = hooks('https://Relay.example/');
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(app(home, 'https://relay.example'), key);
  assert.notEqual(app(home, 'https://other.example'), key);
});
