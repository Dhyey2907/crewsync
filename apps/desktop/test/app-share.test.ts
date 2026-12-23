// Sharing a running app: two AppShares wired together as the room would, and a real little server.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer, request} from 'node:http';
import {hideKeys, parseAppPayload, refusedAppPath, responseHeaders} from '@crewsync/shared';
import {AppShare} from '../electron/app-share';

test('only the app itself can be asked for', () => {
  const dir = 'C:\\work\\trip';
  for (const ok of ['/', '/trips?sort=date', '/src/App.tsx?t=123', '/@vite/client', '/@fs/C:/work/trip/src/a.ts', '/a%20b.png', '/environment', '/api?q=a..b']) assert.equal(refusedAppPath(ok, dir), null, ok);
  for (const bad of ['/.env', '/.env.local', '/%2eenv', '/%252eenv', '/.git/config', '/../secret', '/%2e%2e/secret', '/%252e%252e/x', '/a\\..\\b', '/@fs/C:/Users/me/.ssh/id_rsa', '/@fs/C:/work/other/a.ts', '/@fs/C:/work/trip-2/a.ts', '/__open-in-editor?file=x', '/key.pem', '/x?file=.env', '/x?raw&url=/.env', '//evil.example/', 'http://evil.example/', '/a b', '/%']) {
    assert.ok(refusedAppPath(bad, dir), bad);
  }
});

test('odd messages are dropped', () => {
  const req = {kind: 'app_req', share: 'abcdef', id: 'r123', method: 'GET', path: '/', headers: {}};
  assert.ok(parseAppPayload(req));
  assert.equal(parseAppPayload({...req, method: 'CONNECT'}), null);
  assert.equal(parseAppPayload({...req, headers: {a: 'x\r\ny: z'}}), null);
  assert.equal(parseAppPayload({kind: 'app_res', share: 'abcdef', id: 'r123', status: 200, headers: [], chunk: 0, chunks: 9999, data: ''}), null);
  assert.equal(parseAppPayload({kind: 'manifest', files: []}), null);
});

test('answers lose addresses and keys that belong to the laptop', () => {
  const h = responseHeaders({location: 'http://localhost:5173/next?a=1', 'set-cookie': ['a=1; Domain=localhost; Secure; Path=/'], server: 'x'}, 'http://localhost:5173');
  assert.deepEqual(h, [['location', '/next?a=1'], ['set-cookie', 'a=1; Path=/']]);
  assert.match(hideKeys('const k = "sk-ant-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"'), /key hidden/);
});

test('a teammate opens the app, only while it is shared and only through CrewSync', async () => {
  const seen: string[] = [];
  const app = createServer((q, s) => {
    seen.push(`${q.method} ${q.url} ${q.headers.host}`);
    if (q.url === '/big') return s.end(Buffer.alloc(9_000_000));
    if (q.url === '/photo') return s.writeHead(200, {'content-type': 'image/png'}).end(Buffer.from(Array.from({length: 700_000}, (_, i) => (i * 7919) % 251)));
    let body = '';
    q.on('data', d => (body += d)).on('end', () => s.writeHead(200, {'content-type': 'text/plain'}).end(`${q.method} ${q.url} ${body}`));
  });
  await new Promise<void>(r => app.listen(0, '127.0.0.1', r));
  const port = (app.address() as {port: number}).port;

  const people: Record<string, AppShare> = {};
  const join = (id: string) =>
    (people[id] = new AppShare(() => 'C:/work/trip', (p, to) => {
      const copy = JSON.parse(JSON.stringify(p));
      setImmediate(() => { for (const [other, s] of Object.entries(people)) if (other !== id && (!to || to === other)) s.onPeer(id, copy); });
    }, () => {}));
  const ana = join('ana');
  const ben = join('ben');
  const settle = () => new Promise(r => setTimeout(r, 30));

  assert.equal(await ben.watch('ana'), null);
  assert.equal(ana.start('https://example.com', 'x').ok, false);
  assert.ok(ana.start(`http://127.0.0.1:${port}/`, 'Trips').ok);
  await settle();
  assert.deepEqual(ben.view().others, [{member: 'ana', title: 'Trips'}]);

  const source = (await ben.watch('ana'))!;
  const get = (path: string, opt: {method?: string; body?: string; token?: string} = {}) =>
    new Promise<{status: number; body: Buffer}>((ok, no) => {
      const q = request(source.origin + path, {method: opt.method ?? 'GET', headers: {'x-crewsync-view': opt.token ?? source.token}}, r => {
        const d: Buffer[] = [];
        r.on('data', x => d.push(x)).on('end', () => ok({status: r.statusCode!, body: Buffer.concat(d)}));
      });
      q.on('error', no);
      q.end(opt.body);
    });
  assert.equal((await get('/hi%20there?x=%2F1')).body.toString(), 'GET /hi%20there?x=%2F1 ');
  assert.equal((await get('/add', {method: 'POST', body: 'trip=Goa'})).body.toString(), 'POST /add trip=Goa');
  assert.equal((await get('/photo')).body.length, 700_000);
  assert.equal((await get('/big')).status, 413);
  assert.equal((await get('/', {token: 'guess'})).status, 403);
  const before = seen.length;
  assert.equal((await get('/.env')).status, 403);
  assert.equal(seen.length, before, 'the app was never asked for .env');
  assert.ok(seen.every(s => s.endsWith(`127.0.0.1:${port}`)));
  assert.deepEqual(ana.view().watching, ['ben']);
  // Whatever a teammate sends, nothing throws and nothing else is asked for.
  const calls = seen.length;
  ana.onPeer('ben', {kind: 'app_req', share: 'someone-elses-share', id: 'r9', method: 'GET', path: '/', headers: {}});
  ana.onPeer('ben', {kind: 'app_req', share: 'x', id: {}, method: 'GET', path: 7});
  ben.onPeer('eve', {kind: 'app_res', share: 'abcdef', id: 'r123', status: 200, headers: [['bad name', 'x\u0001']], chunk: 0, chunks: 1, data: 'AAAA'});
  await settle();
  assert.equal(seen.length, calls);

  ana.stop();
  await settle();
  assert.deepEqual(ben.view().others, []);
  await assert.rejects(get('/'));
  ben.leave();
  app.close();
  app.closeAllConnections();
});
