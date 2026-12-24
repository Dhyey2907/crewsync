import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {guardedServer, PublicLink, publicAddress} from '../electron/public-link';

const listen = (s: ReturnType<typeof createServer>) => new Promise<number>(ok => s.listen(0, '127.0.0.1', () => ok((s.address() as AddressInfo).port)));

test('only the service\'s own kind of address counts', () => {
  assert.equal(publicAddress('Welcome, see https://localhost.run/docs/ and https://admin.localhost.run'), null);
  assert.equal(publicAddress('b35.app.lhr.life tunneled with tls termination, https://b35b6a.app.lhr.life\n'), 'https://b35b6a.app.lhr.life');
  assert.equal(publicAddress('abc123.lhr.life tunneled with tls termination, https://abc123.lhr.life\n'), 'https://abc123.lhr.life');
});

test('pages pass, secrets do not, and stopping closes it', async () => {
  const root = mkdtempSync(join(tmpdir(), 'crewsync-link-'));
  const seen: string[] = [];
  const key = `sk-ant-api03-${'a1B2'.repeat(12)}`;
  const app = createServer((q, r) => {
    seen.push(`${q.method} ${q.url} ${q.headers.host}`);
    r.setHeader('content-type', 'text/html');
    if (q.method === 'POST') return void q.on('data', d => r.write(d)).on('end', () => r.end());
    r.end(q.url === '/config.js' ? `const key = "${key}"` : '<h1>Trip</h1>');
  });
  const port = await listen(app);
  let visits = 0;
  const guard = guardedServer(`http://localhost:${port}/`, () => root, () => visits++);
  const at = `http://127.0.0.1:${await listen(guard)}`;
  const page = await fetch(at, {headers: {accept: 'text/html'}});
  assert.equal(await page.text(), '<h1>Trip</h1>');
  assert.equal(seen[0], `GET / localhost:${port}`);
  assert.equal((await fetch(`${at}/.env`)).status, 403);
  assert.equal((await fetch(`${at}/%2eenv`)).status, 403);
  assert.equal(seen.length, 1);
  assert.ok(!(await (await fetch(`${at}/config.js`)).text()).includes(key));
  assert.equal(await (await fetch(at, {method: 'POST', body: 'hello'})).text(), 'hello');
  assert.equal(visits, 1);
  guard.close();

  const fake = "console.log('see https://localhost.run/docs'); console.log('https://ab12.lhr.life'); setInterval(() => {}, 1000)";
  const link = new PublicLink(() => root, root, () => {}, () => [process.execPath, ['-e', fake]]);
  assert.equal((await link.start('https://example.com')).ok, false);
  assert.equal((await link.start(`localhost:${port}`)).ok, true);
  assert.equal(link.get().url, 'https://ab12.lhr.life');
  link.stop();
  assert.equal(link.get().state, 'off');
  const broken = new PublicLink(() => root, root, () => {}, () => [process.execPath, ['-e', 'process.exit(1)']]);
  assert.equal((await broken.start(`localhost:${port}`)).error, 'The link service could not be reached.');
  app.close();
  app.closeAllConnections();
});
