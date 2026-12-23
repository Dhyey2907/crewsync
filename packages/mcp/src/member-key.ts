// The key that proves to the relay that messages come from this laptop (packages/relay/src/member-keys.ts).
// Made from a secret that never leaves the laptop, and different for each relay. The hooks have the same few
// lines in packages/claude-plugin/hooks/room.mjs, because they run without a build.
import {createHmac, randomBytes} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

export function memberKey(home: string, relay: string): string {
  const file = join(home, 'member-secret');
  const read = () => {
    try {
      return readFileSync(file, 'utf8').trim();
    } catch {
      return '';
    }
  };
  if (!/^[0-9a-f]{64}$/.test(read())) {
    mkdirSync(home, {recursive: true});
    try {
      // 'wx': when the app and the AI start at the same moment, the first one wins and both use its secret.
      writeFileSync(file, randomBytes(32).toString('hex'), {flag: 'wx', mode: 0o600});
    } catch {
      // someone else just made it
    }
  }
  return createHmac('sha256', read()).update(relay.replace(/\/+$/, '').toLowerCase()).digest('hex');
}
