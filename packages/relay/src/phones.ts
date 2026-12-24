// Phones connected to a room. A phone gets its own random token in a cookie that page scripts can't read;
// the room keeps only the token's hash, apart from the room state, so it is never sent to anyone.
// Turning phones on, making codes and disconnecting need a key that the person's own app made up
// (hash kept here too): room members can see each other's member ids, so an id alone proves nothing.
import {isValidInviteCode, isValidRoomId, normalizeInviteCode, parsePhoneMessage, PHONE_CODE_MINUTES, PHONE_IDLE_DAYS, PHONE_LIMIT, phoneName, type PhoneAsk, phoneView, type PhoneInfo, type RoomState, type ServerMessage} from '@crewsync/shared';
import type {Handled, RoomCore} from './room-core';
import {phoneAsset} from './phone-page';

type PhoneRecord = {id: string; member: string; name: string; hash: string; connectedAt: number; lastSeen: number};
type PhoneBook = {owners: Record<string, string>; phones: PhoneRecord[]};
type PhoneAttachment = {memberId: null; roomId: string; phone: string};

const ASK_WAIT = 20_000; // one request waits this long, then the laptop asks again
const ASK_QUIET = 40_000; // the laptop stopped asking: answered there, or closed
const COOKIE = 'crewsync_phone';
const DAY = 24 * 3600_000;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers}});

export const sha256 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
export const newToken = () => [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('');
const newCode = () => {
  const r = [...crypto.getRandomValues(new Uint8Array(10))].map(b => ALPHABET[b % 32]).join('');
  return `${r.slice(0, 4)}-${r.slice(4, 7)}-${r.slice(7)}`;
};

/** The room and token in a phone's cookie, or null. */
export function readCookie(header: string | null): {roomId: string; token: string} | null {
  const m = (header ?? '').match(/(?:^|;\s*)crewsync_phone=([A-Za-z0-9-]{3,64})\.([0-9a-f]{64})(?:;|$)/);
  return m && isValidRoomId(m[1]) ? {roomId: m[1], token: m[2]} : null;
}

const cookie = (url: URL, value: string, maxAge: number) =>
  `${COOKIE}=${value}; Path=/phone; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${url.protocol === 'https:' ? '; Secure' : ''}`;

type Env = {ROOMS: DurableObjectNamespace; INVITES: DurableObjectNamespace};
const roomStub = (env: Env, roomId: string) => env.ROOMS.get(env.ROOMS.idFromName(roomId));

/** Everything under /phone, and the app's /rooms/:id/phones. Null: not about phones. */
export async function phoneRoute(req: Request, url: URL, env: Env): Promise<Response | null> {
  const manage = url.pathname.match(/^\/rooms\/([^/]+)\/phone(?:s|-ask)$/);
  if (manage) {
    if (req.method !== 'POST' || !isValidRoomId(manage[1])) return json({error: 'not found'}, 404);
    return roomStub(env, manage[1]).fetch(req);
  }
  if (url.pathname !== '/phone' && !url.pathname.startsWith('/phone/')) return null;
  if (req.method === 'GET' || req.method === 'HEAD') {
    const asset = phoneAsset(url);
    if (asset) return asset;
  }
  // Below here things change or show the room: only the relay's own page may ask.
  if (req.headers.get('origin') !== url.origin) return json({error: 'not found'}, 404);

  if (url.pathname === '/phone/pair' && req.method === 'POST') {
    const body = (await req.json().catch(() => null)) as {code?: unknown; name?: unknown} | null;
    const code = normalizeInviteCode(typeof body?.code === 'string' ? body.code.slice(0, 40) : '');
    if (!isValidInviteCode(code)) return json({error: 'That is not a phone code'}, 400);
    const res = await env.INVITES.get(env.INVITES.idFromName(`phone:${code}`)).fetch('https://invite/phone-redeem', {method: 'POST', body: JSON.stringify({name: phoneName(body?.name)})});
    const data = (await res.json()) as {roomId?: string; token?: string; error?: string};
    if (!res.ok || !data.token) return json({error: data.error ?? 'Could not connect'}, res.status);
    return json({ok: true}, 200, {'set-cookie': cookie(url, `${data.roomId}.${data.token}`, 365 * 24 * 3600)});
  }
  const me = readCookie(req.headers.get('cookie'));
  if (url.pathname === '/phone/forget' && req.method === 'POST') {
    if (me) await roomStub(env, me.roomId).fetch(new Request(`https://room/rooms/${me.roomId}/phone-forget`, {method: 'POST', body: JSON.stringify({token: me.token})}));
    return json({ok: true}, 200, {'set-cookie': cookie(url, '', 0)});
  }
  if (url.pathname === '/phone/ws') {
    if (!me) return json({error: 'not connected'}, 401);
    return roomStub(env, me.roomId).fetch(new Request(`https://room/rooms/${me.roomId}/phone-ws`, req));
  }
  return json({error: 'not found'}, 404);
}

type CodeRecord = {roomId: string; member: string; expiresAt: number};

/** The one-time phone codes, in the same small object as invites but under their own name. Null: not ours. */
export async function phoneCode(req: Request, storage: DurableObjectStorage, env: Env): Promise<Response | null> {
  const path = new URL(req.url).pathname;
  if (path === '/phone-create') {
    if (await storage.get('phone')) return json({error: 'code taken'}, 409);
    await storage.put('phone', (await req.json()) as CodeRecord);
    return json({ok: true});
  }
  if (path === '/phone-redeem') {
    const rec = await storage.get<CodeRecord>('phone');
    if (!rec) return json({error: 'That code is wrong or was already used. Make a new one in CrewSync.'}, 404);
    await storage.delete('phone'); // used up, whatever happens next
    if (rec.expiresAt < Date.now()) return json({error: 'That code has run out. Make a new one in CrewSync.'}, 410);
    const {name} = (await req.json()) as {name: string};
    return roomStub(env, rec.roomId).fetch(`https://room/rooms/${rec.roomId}/phone-add`, {method: 'POST', body: JSON.stringify({member: rec.member, name})});
  }
  return null;
}

type Host = {ctx: DurableObjectState; env: Env; core: () => RoomCore; after: (h: Handled) => Promise<void>};

/** One room's phones. Lives in the room's Durable Object. */
export class Phones {
  private book: PhoneBook | null = null;
  private recent = new Map<string, number[]>();
  /** Questions waiting for an answer from their person's phone. In memory only: gone when the AI stops asking. */
  private asks = new Map<string, PhoneAsk & {member: string; seen: number; allow?: boolean; wake?: () => void}>();

  constructor(private host: Host) {}

  private async load(): Promise<PhoneBook> {
    this.book ??= (await this.host.ctx.storage.get<PhoneBook>('phones')) ?? {owners: {}, phones: []};
    return this.book;
  }
  private save() {
    return this.host.ctx.storage.put('phones', this.book!);
  }

  static isPhone(ws: WebSocket): boolean {
    return typeof (ws.deserializeAttachment() as Partial<PhoneAttachment> | null)?.phone === 'string';
  }
  private sockets(id: string) {
    return this.host.ctx.getWebSockets().filter(ws => (ws.deserializeAttachment() as Partial<PhoneAttachment> | null)?.phone === id);
  }

  private async remove(drop: (p: PhoneRecord) => boolean) {
    const book = await this.load();
    const gone = book.phones.filter(drop);
    if (!gone.length) return;
    book.phones = book.phones.filter(p => !gone.includes(p));
    await this.save();
    for (const p of gone) {
      for (const ws of this.sockets(p.id)) {
        try {
          ws.close(4003, 'phone disconnected');
        } catch {
          // already closed
        }
      }
    }
  }

  private asksOf(member: string): PhoneAsk[] {
    for (const [id, a] of this.asks) if (a.seen < Date.now() - ASK_QUIET) this.asks.delete(id);
    return [...this.asks.values()].filter(a => a.member === member && a.allow === undefined).map(({id, title, detail, at}) => ({id, title, detail, at}));
  }
  private refresh(member: string) {
    for (const p of this.book?.phones ?? []) if (p.member === member) for (const ws of this.sockets(p.id)) this.show(ws, {type: 'state', state: this.host.core().state});
  }

  /** The person's own laptop asks (their member key was checked), and waits here a while for the phone. */
  private async ask(req: Request, book: PhoneBook): Promise<Response> {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const ok = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
    if (!ok(b.memberId, 64) || !ok(b.id, 64) || !b.id) return json({error: 'bad request'}, 400);
    const me = b.memberId;
    if (!book.phones.some(p => p.member === me)) return json({none: true});
    let a = this.asks.get(b.id);
    if (a && a.member !== me) return json({error: 'bad request'}, 400);
    if (b.done) {
      this.asks.delete(b.id);
      this.refresh(me);
      return json({ok: true});
    }
    if (!a) {
      if (!ok(b.title, 120) || !ok(b.detail, 1000) || this.asksOf(me).length >= 5) return json({error: 'bad request'}, 400);
      a = {id: b.id, title: b.title, detail: b.detail, at: Date.now(), member: me, seen: Date.now()};
      this.asks.set(a.id, a);
      this.refresh(me);
    }
    a.seen = Date.now();
    if (a.allow === undefined) {
      await new Promise<void>(resolve => {
        const t = setTimeout(resolve, ASK_WAIT);
        a!.wake = () => (clearTimeout(t), resolve());
      });
      a.seen = Date.now();
    }
    if (a.allow === undefined) return json({});
    this.asks.delete(a.id);
    return json({allow: a.allow});
  }

  /** Runs whenever the room is saved: people who left or were removed lose their phones, for good. */
  async sweep() {
    const book = await this.load();
    const core = this.host.core();
    const out = Object.keys(book.owners).filter(id => !core.isMember(id));
    for (const id of out) delete book.owners[id];
    if (out.length) await this.save();
    await this.remove(p => !core.isMember(p.member) || p.lastSeen < Date.now() - PHONE_IDLE_DAYS * DAY);
  }

  /** Requests about phones that reached the room. Null: not about phones. */
  async fetch(kind: string, req: Request): Promise<Response | null> {
    if (!['phones', 'phone-ask', 'phone-add', 'phone-ws', 'phone-forget'].includes(kind)) return null;
    await this.sweep();
    const book = await this.load();
    if (kind === 'phones') return this.manage(req, book);
    if (kind === 'phone-ask') return this.ask(req, book);
    if (kind === 'phone-add') {
      const {member, name} = (await req.json()) as {member: string; name: string};
      if (!book.owners[member]) return json({error: 'Phones were switched off. Switch them on in CrewSync.'}, 403);
      if (book.phones.filter(p => p.member === member).length >= PHONE_LIMIT) return json({error: `You already have ${PHONE_LIMIT} phones connected. Disconnect one in CrewSync first.`}, 409);
      const token = newToken();
      const now = Date.now();
      book.phones.push({id: newToken().slice(0, 12), member, name, hash: await sha256(token), connectedAt: now, lastSeen: now});
      await this.save();
      return json({roomId: this.host.core().state.roomId, token});
    }
    if (kind === 'phone-forget') {
      const hash = await sha256(((await req.json()) as {token: string}).token);
      await this.remove(p => p.hash === hash);
      return json({ok: true});
    }
    if (req.headers.get('Upgrade') !== 'websocket') return json({error: 'expected websocket'}, 426);
    const token = readCookie(req.headers.get('cookie'))?.token;
    const hash = token ? await sha256(token) : '';
    const phone = book.phones.find(p => p.hash === hash);
    const pair = new WebSocketPair();
    if (!phone) {
      // Say so over the socket: a browser can't see why an upgrade was refused.
      pair[1].accept();
      pair[1].close(4003, 'phone disconnected');
      return new Response(null, {status: 101, webSocket: pair[0]});
    }
    phone.lastSeen = Date.now();
    await this.save();
    this.host.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({memberId: null, roomId: this.host.core().state.roomId, phone: phone.id} satisfies PhoneAttachment);
    this.show(pair[1], {type: 'state', state: this.host.core().state});
    return new Response(null, {status: 101, webSocket: pair[0]});
  }

  /** The person's own app: {memberId, key, do: on | off | list | code | disconnect, id?}. */
  private async manage(req: Request, book: PhoneBook): Promise<Response> {
    const b = (await req.json().catch(() => null)) as {memberId?: unknown; key?: unknown; do?: unknown; id?: unknown} | null;
    if (typeof b?.memberId !== 'string' || typeof b.key !== 'string' || !/^[0-9a-f]{64}$/.test(b.key)) return json({error: 'bad request'}, 400);
    const me = b.memberId;
    if (!this.host.core().isMember(me)) return json({error: 'Only people in the room can connect a phone'}, 403);
    const hash = await sha256(b.key);
    const owner = Object.hasOwn(book.owners, me) ? book.owners[me] : null;
    if (owner && owner !== hash) return json({error: 'Phones for you were switched on from another copy of CrewSync. Leave the room and join again to reset them.'}, 403);
    if (b.do === 'on') {
      book.owners[me] = hash;
      await this.save();
    } else if (!owner) {
      return b.do === 'off' || b.do === 'list' ? json({on: false, phones: []}) : json({error: 'Switch phones on first'}, 403);
    } else if (b.do === 'off') {
      delete book.owners[me];
      await this.save();
      await this.remove(p => p.member === me);
      return json({on: false, phones: []});
    } else if (b.do === 'disconnect') {
      await this.remove(p => p.member === me && p.id === b.id);
    } else if (b.do === 'code') {
      const expiresAt = Date.now() + PHONE_CODE_MINUTES * 60_000;
      for (let i = 0; i < 5; i++) {
        const code = newCode();
        const res = await this.host.env.INVITES.get(this.host.env.INVITES.idFromName(`phone:${code}`)).fetch('https://invite/phone-create', {method: 'POST', body: JSON.stringify({roomId: this.host.core().state.roomId, member: me, expiresAt} satisfies CodeRecord)});
        if (res.ok) return json({code, expiresAt});
      }
      return json({error: 'Could not make a code, try again'}, 500);
    } else if (b.do !== 'list') {
      return json({error: 'bad request'}, 400);
    }
    const phones: PhoneInfo[] = this.book!.phones.filter(p => p.member === me).map(p => ({id: p.id, name: p.name, connectedAt: p.connectedAt, lastSeen: p.lastSeen, online: this.sockets(p.id).length > 0}));
    return json({on: true, phones});
  }

  /** Everything the room sends out passes here for phones: they get their trimmed view, or an error, and nothing else. */
  show(ws: WebSocket, msg: ServerMessage) {
    const id = (ws.deserializeAttachment() as PhoneAttachment).phone;
    const phone = this.book?.phones.find(p => p.id === id);
    try {
      if (msg.type === 'state') {
        // After the relay slept, the book may not be loaded yet: load it, then send.
        if (!this.book) return void this.load().then(() => this.show(ws, msg));
        if (!phone || !this.host.core().isMember(phone.member)) return ws.close(4003, 'phone disconnected');
        ws.send(JSON.stringify({type: 'view', view: {...phoneView(msg.state as RoomState, phone.member), asks: this.asksOf(phone.member)}}));
      } else if (msg.type === 'error' || msg.type === 'pong') {
        ws.send(JSON.stringify(msg));
      }
    } catch {
      // closed socket; ignore
    }
  }

  async message(ws: WebSocket, data: string | ArrayBuffer) {
    await this.sweep();
    const book = await this.load();
    const phone = book.phones.find(p => p.id === (ws.deserializeAttachment() as PhoneAttachment).phone);
    if (!phone) return ws.close(4003, 'phone disconnected');
    const msg = parsePhoneMessage(data);
    if (!msg) return this.show(ws, {type: 'error', message: "Phones can't do that"});
    if (msg.type === 'ping') return this.show(ws, {type: 'pong'});
    const now = Date.now();
    const recent = (this.recent.get(phone.id) ?? []).filter(t => t > now - 60_000);
    if (recent.length >= 30) return this.show(ws, {type: 'error', message: 'That was a lot at once. Wait a minute.'});
    this.recent.set(phone.id, [...recent, now]);
    if (now - phone.lastSeen > 60_000) {
      phone.lastSeen = now;
      await this.save();
    }
    if (msg.type === 'ask_answer') {
      const a = this.asks.get(msg.id);
      if (!a || a.member !== phone.member || a.allow !== undefined) return this.show(ws, {type: 'error', message: 'That was answered already'});
      a.allow = msg.allow;
      a.wake?.();
      return this.refresh(phone.member);
    }
    const done = this.host.core().handle(phone.member, msg, now);
    const refused = done.replies.find(r => r.to === 'sender' && r.msg.type === 'error');
    if (refused) this.show(ws, refused.msg);
    await this.host.after(done);
  }
}
