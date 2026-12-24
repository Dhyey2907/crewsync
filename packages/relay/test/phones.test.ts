import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Script} from 'node:vm';
import {parsePhoneMessage, phoneLink, phoneName, phoneView, type RoomState} from '@crewsync/shared';
import {RoomCore} from '../src/room-core';
import {phoneRoute, Phones, phoneCode, readCookie, sha256} from '../src/phones';
import {phoneAsset} from '../src/phone-page';

const hello = (id: string, name: string) => ({type: 'hello', version: 1, member: {id, name, agent: 'claude-code'}}) as const;
const KEY = 'a'.repeat(64);

class FakeStorage {
  data = new Map<string, unknown>();
  async get(k: string) {
    return structuredClone(this.data.get(k));
  }
  async put(k: string, v: unknown) {
    this.data.set(k, structuredClone(v));
  }
  async delete(k: string) {
    return this.data.delete(k);
  }
}
class FakeSocket {
  sent: Array<{type: string; view?: ReturnType<typeof phoneView>; message?: string}> = [];
  closed: number | null = null;
  constructor(private att: unknown) {}
  deserializeAttachment() {
    return this.att;
  }
  send(s: string) {
    this.sent.push(JSON.parse(s));
  }
  close(code: number) {
    this.closed = code;
  }
}

/** A room with Ana, Ben and Cat, whose phone handling talks to fake storage and sockets. */
function setup() {
  const core = new RoomCore('room-1');
  for (const [id, name] of [['a', 'Ana'], ['b', 'Ben'], ['c', 'Cat']]) core.handle(null, hello(id, name), 1);
  const storage = new FakeStorage();
  const sockets: FakeSocket[] = [];
  const codes = new Map<string, FakeStorage>();
  const env = {
    INVITES: {
      idFromName: (n: string) => n,
      get: (n: string) => ({
        fetch: async (url: string, init: RequestInit) => {
          if (!codes.has(n)) codes.set(n, new FakeStorage());
          return phoneCode(new Request(url, init), codes.get(n) as never, env as never);
        },
      }),
    },
    ROOMS: {idFromName: (n: string) => n, get: () => ({fetch: async (r: Request | string, init?: RequestInit) => {
      const req = typeof r === 'string' ? new Request(r, init) : r;
      return phones.fetch(new URL(req.url).pathname.split('/')[3], req);
    }})},
  };
  const phones: Phones = new Phones({
    ctx: {storage, getWebSockets: () => sockets} as never,
    env: env as never,
    core: () => core,
    after: async h => {
      await phones.sweep();
      for (const r of h.replies) if (r.to === 'all') for (const s of sockets) phones.show(s as never, r.msg);
    },
  });
  const app = async (body: object) => {
    const res = await phoneRoute(new Request('https://relay.test/rooms/room-1/phones', {method: 'POST', body: JSON.stringify({memberId: 'a', key: KEY, ...body})}), new URL('https://relay.test/rooms/room-1/phones'), env as never);
    return {status: res!.status, ...((await res!.json()) as {on?: boolean; code?: string; error?: string; phones?: Array<{id: string; name: string}>})};
  };
  const pair = (code: string, headers: Record<string, string> = {origin: 'https://relay.test'}) =>
    phoneRoute(new Request('https://relay.test/phone/pair', {method: 'POST', headers, body: JSON.stringify({code, name: 'iPhone'})}), new URL('https://relay.test/phone/pair'), env as never) as Promise<Response>;
  const connect = (id: string) => {
    const s = new FakeSocket({memberId: null, roomId: 'room-1', phone: id});
    sockets.push(s);
    return s;
  };
  return {core, storage, phones, app, pair, connect};
}

test('a phone sees the room without others\' private messages, file names, terminals or backups', () => {
  const {core} = setup();
  core.handle('a', {type: 'set_task', task: 'Trips', files: ['src/Trips.tsx']}, 2);
  core.handle('b', {type: 'chat', text: 'secret plan', to: 'c'}, 3);
  core.handle('b', {type: 'chat', text: 'for Ana', to: 'a'}, 4);
  core.handle('b', {type: 'ai_backup', lines: [{role: 'ai', text: 'backup text'}]}, 5);
  core.handle('b', {type: 'handoff', to: 'c', task: 'not yours', done: '', next: '', files: []}, 6);
  const text = JSON.stringify(phoneView({...core.state, somethingNew: 'private'} as RoomState, 'a'));
  assert.ok(text.includes('for Ana') && text.includes('Trips'));
  for (const no of ['secret plan', 'src/Trips.tsx', 'backup text', 'not yours', 'room-1', 'somethingNew']) assert.ok(!text.includes(no), no);
});

test('phones may only chat, answer handoffs and ping', () => {
  assert.deepEqual(parsePhoneMessage('{"type":"chat","text":"hi","ai":true,"extra":1}'), {type: 'chat', text: 'hi'});
  assert.deepEqual(parsePhoneMessage('{"type":"handoff_answer","id":"x","accept":true}'), {type: 'handoff_answer', id: 'x', accept: true});
  for (const type of ['hello', 'leave', 'remove_member', 'make_host', 'host_only_invites', 'term', 'peer', 'ai_backup', 'handoff', 'claim', 'set_task', 'activity', 'ai_state', 'board_add', 'usage'])
    assert.equal(parsePhoneMessage(JSON.stringify({type, member: 'b', text: 'x', on: true, data: 'x', payload: {kind: 'manifest'}, id: 'x'})), null, type);
  for (const bad of ['', 'null', '[]', '{"type":"chat","text":" "}', JSON.stringify({type: 'chat', text: 'x'.repeat(2001)}), '{"type":"handoff_answer","id":"x","accept":"yes"}']) assert.equal(parsePhoneMessage(bad), null);
});

test('the code works once, the token is only kept hashed, and the cookie is closed to scripts', async () => {
  const {app, pair, storage, core} = setup();
  assert.equal((await app({do: 'code'})).status, 403, 'off until switched on');
  assert.deepEqual((await app({do: 'on'})).phones, []);
  const {code} = await app({do: 'code'});
  const res = await pair(code!);
  assert.equal(res.status, 200);
  const cookie = res.headers.get('set-cookie')!;
  for (const part of ['HttpOnly', 'SameSite=Strict', 'Secure', 'Path=/phone']) assert.ok(cookie.includes(part), part);
  assert.ok(!(await res.text()).includes(readCookie(cookie)!.token), 'the page never sees the token');
  const {token} = readCookie(cookie)!;
  const kept = JSON.stringify([...storage.data]);
  assert.ok(!kept.includes(token) && !kept.includes(KEY));
  assert.ok(kept.includes(await sha256(token)));
  assert.ok(!JSON.stringify(core.state).includes(await sha256(token)), 'not in the room state either');
  assert.equal((await pair(code!)).status, 404, 'a second use is refused');
});

test('other people in the room cannot manage, read or connect phones as someone else', async () => {
  const {app, pair} = setup();
  await app({do: 'on'});
  const {code} = await app({do: 'code'});
  for (const what of ['on', 'off', 'list', 'code', 'disconnect']) assert.equal((await app({do: what, key: 'b'.repeat(64)})).status, 403, what);
  assert.equal((await app({do: 'on', memberId: 'stranger'})).status, 403);
  assert.equal((await pair(code!, {origin: 'https://evil.test'})).status, 404, 'only from the relay\'s own page');
  assert.equal((await pair(code!, {})).status, 404);
  assert.equal((await pair(code!)).status, 200);
});

test("an AI's question reaches only its own person's phone, and only that phone can answer it", async () => {
  const {app, pair, connect, phones} = setup();
  const ask = async (body: object) => (await phones.fetch('phone-ask', new Request('https://relay.test/rooms/room-1/phone-ask', {method: 'POST', body: JSON.stringify(body)})))!.json();
  const q = {memberId: 'a', id: 'q1', title: 'run a command', detail: 'npm install left-pad'};
  assert.deepEqual(await ask(q), {none: true}, 'no phone, no waiting');
  await app({do: 'on'});
  await pair((await app({do: 'code'})).code!);
  await app({do: 'on', memberId: 'b', key: 'c'.repeat(64)});
  await pair((await app({do: 'code', memberId: 'b', key: 'c'.repeat(64)})).code!);
  const mine = connect((await app({do: 'list'})).phones![0].id);
  const bens = connect((await app({do: 'list', memberId: 'b', key: 'c'.repeat(64)})).phones![0].id);
  const waiting = ask(q);
  await new Promise(r => setTimeout(r, 10));
  assert.equal(mine.sent.at(-1)!.view!.asks![0].detail, 'npm install left-pad');
  assert.equal(bens.sent.filter(m => m.view?.asks?.length).length, 0);
  await phones.message(bens as never, '{"type":"ask_answer","id":"q1","allow":true}');
  assert.match(bens.sent.at(-1)!.message!, /answered already/);
  await phones.message(mine as never, '{"type":"ask_answer","id":"q1","allow":false}');
  assert.deepEqual(await waiting, {allow: false});
  assert.equal(mine.sent.at(-1)!.view!.asks!.length, 0);
  assert.equal((await ask({...q, id: 'q2', detail: 'x'.repeat(1001)})).error, 'bad request');
});

test('disconnecting, switching off, and leaving the room each cut a phone off at once', async () => {
  const {app, pair, connect, phones, core} = setup();
  const add = async () => {
    await app({do: 'on'});
    await pair((await app({do: 'code'})).code!);
    const list = (await app({do: 'list'})).phones!;
    return connect(list[list.length - 1].id);
  };
  const first = await add();
  const id = (await app({do: 'list'})).phones![0].id;
  await app({do: 'disconnect', id});
  assert.equal(first.closed, 4003);
  first.closed = null;
  await phones.message(first as never, '{"type":"chat","text":"still here?"}');
  assert.equal(first.closed, 4003);
  assert.equal(core.state.chat!.length, 0);

  const second = await add();
  await app({do: 'off'});
  assert.equal(second.closed, 4003);

  const third = await add();
  const unused = (await app({do: 'code'})).code!;
  core.handle('a', {type: 'leave'}, 9);
  await phones.sweep();
  assert.equal(third.closed, 4003);
  core.allow('a');
  core.handle(null, hello('a', 'Ana'), 10);
  assert.equal((await pair(unused)).status, 403, 'a code from before leaving is dead');
  assert.deepEqual((await app({do: 'list'})).phones, []);
});

test('a phone chats and answers handoffs as its person, and gets nothing but its own view', async () => {
  const {app, pair, connect, phones, core} = setup();
  await app({do: 'on'});
  await pair((await app({do: 'code'})).code!);
  const s = connect((await app({do: 'list'})).phones![0].id);
  await phones.message(s as never, '{"type":"chat","text":"on my way"}');
  assert.equal(core.state.chat![0].by, 'a');
  assert.deepEqual(Object.keys(s.sent.at(-1)!), ['type', 'view']);
  phones.show(s as never, {type: 'term', from: 'b', data: 'terminal text'});
  phones.show(s as never, {type: 'peer', from: 'b', payload: {kind: 'manifest', files: []}});
  assert.equal(s.sent.length, 1);
  core.handle('b', {type: 'handoff', to: 'a', task: 'Finish it', done: '', next: '', files: []}, 5);
  await phones.message(s as never, JSON.stringify({type: 'handoff_answer', id: core.state.handoffs[0].id, accept: true}));
  assert.equal(core.state.handoffs[0].status, 'accepted');
  await phones.message(s as never, '{"type":"chat","text":"password: hunter22222"}');
  assert.match(s.sent.at(-1)!.message!, /looks like it contains/);
  await phones.message(s as never, '{"type":"remove_member","member":"b"}');
  assert.match(s.sent.at(-1)!.message!, /can't do that/);
  for (let i = 0; i < 40; i++) await phones.message(s as never, '{"type":"chat","text":"spam"}');
  assert.ok(core.state.chat!.length <= 30);
});

test('the page: strict headers, no outside scripts, script that parses and never builds HTML', async () => {
  const get = (p: string) => phoneAsset(new URL(`https://relay.test${p}`))!;
  const csp = get('/phone').headers.get('content-security-policy')!;
  assert.ok(csp.startsWith("default-src 'none'; script-src 'self'"));
  assert.ok(!csp.includes('unsafe'));
  const html = await get('/phone').text();
  assert.ok(!/https?:\/\//.test(html) && !/\son\w+=/.test(html) && !/<style|style=/.test(html));
  const js = await get('/phone/app.js').text();
  new Script(js);
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/.test(js));
  assert.equal(phoneAsset(new URL('https://relay.test/phone/constructor')), null);
});

test('names and links', () => {
  assert.equal(phoneName('  my\u202e phone\n'), 'my phone');
  assert.equal(phoneName(5), 'Phone');
  assert.equal(phoneLink('https://r.test/', 'ABCD-EFG-HJK'), 'https://r.test/phone#ABCD-EFG-HJK');
  assert.equal(readCookie('x=1; crewsync_phone=room-1.zz'), null);
});
