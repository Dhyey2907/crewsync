// For window proofs only: `node --import <this file> proof.mjs`. A proof often does over HTTP what a test person
// would do in their window. The relay wants that person's key for it, so this finds the test home with that
// identity under test-folders/ and adds its key, the way the real hooks do. Unknown ids go out as they are.
import {createHmac} from 'node:crypto';
import {globSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
const folders = join(dirname(fileURLToPath(import.meta.url)), '..', 'test-folders');
function keyFor(id, relay) {
  for (const f of globSync('{*,*/*,*/*/*}/identity.json', {cwd: folders})) {
    try {
      if (JSON.parse(readFileSync(join(folders, f), 'utf8')).id !== id) continue;
      return createHmac('sha256', readFileSync(join(folders, dirname(f), 'member-secret'), 'utf8').trim()).update(relay).digest('hex');
    } catch {
      // half-written or no secret yet
    }
  }
  return null;
}
const plain = globalThis.fetch;
globalThis.fetch = (url, init = {}) => {
  const m = typeof url === 'string' && url.match(/^(https?:\/\/[^/]+)\/(?:rooms|invites)\//);
  if (!m) return plain(url, init);
  let id = new URL(url).searchParams.get('member');
  try {
    id ??= JSON.parse(init.body).memberId;
  } catch {
    // no body that names someone
  }
  const key = id && keyFor(id, m[1].toLowerCase());
  return plain(url, key ? {...init, headers: {...init.headers, 'x-crewsync-key': key}} : init);
};

// The settings pages fold its sections; proofs find every switch without unfolding them first.
const {_electron} = createRequire('C:/dev/shared-room/video/x.js')('playwright');
const launch = _electron.launch.bind(_electron);
_electron.launch = async o => {
  const app = await launch(o);
  const unfold = async w => {
    await w.waitForURL(u => u.protocol !== 'about:').catch(() => {});
    await w.waitForLoadState().catch(() => {});
    await w.evaluate(() => localStorage.getItem('crewsync.open-settings') ?? localStorage.setItem('crewsync.open-settings', '["outside","chat","work","tools","laptop","about","saving","updates","ais"]')).catch(e => console.log(`could not unfold the settings: ${e.message.split('\n')[0]}`));
  };
  if (process.env.KEEP_FOLDED) return app;
  app.on('window', unfold);
  await unfold(await app.firstWindow());
  return app;
};
