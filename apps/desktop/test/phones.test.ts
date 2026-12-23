import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {phoneKey} from '../electron/phones';

test('each room gets its own lasting key, and a damaged file is replaced', () => {
  const home = mkdtempSync(join(tmpdir(), 'crewsync-phones-'));
  const a = phoneKey(home, 'room-a');
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(phoneKey(home, 'room-a'), a);
  assert.notEqual(phoneKey(home, 'room-b'), a);
  assert.equal(phoneKey(home, 'room-a'), a);
  writeFileSync(join(home, 'phone-keys.json'), '{oops');
  assert.match(phoneKey(home, 'room-a'), /^[0-9a-f]{64}$/);
  assert.ok(!readFileSync(join(home, 'phone-keys.json'), 'utf8').includes('oops'));
});
