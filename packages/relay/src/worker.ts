// CrewSync relay: one Durable Object per room. It passes room messages
// between laptops and keeps only room state (members, claims, notes, log).
// It never receives project files in milestone 0-6.
// Invites live in their own small Durable Object, one per code.
import {MemberKeys} from './member-keys';
import {INVITE_HOURS, isValidInviteCode, isValidRoomId, normalizeInviteCode, parseClientMessage, stateFor, type RoomState, type ServerMessage} from '@crewsync/shared';
import {RoomCore, type Reply} from './room-core';
import {joinPage} from './join-page';
import {phoneCode, phoneRoute, Phones} from './phones';

export interface Env {
  ROOMS: DurableObjectNamespace;
  INVITES: DurableObjectNamespace;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function randomString(n: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return [...bytes].map(b => ALPHABET[b % ALPHABET.length]).join('');
}
const newRoomId = () => `room-${randomString(16).toLowerCase()}`;
const newInviteCode = () => {
  const r = randomString(10);
  return `${r.slice(0, 4)}-${r.slice(4, 7)}-${r.slice(7)}`;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}});

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/health') return json({ok: true, service: 'crewsync-relay'});

    const phone = await phoneRoute(req, url, env);
    if (phone) return phone;

    // POST /rooms: create a new invite-only room with a random id.
    if (url.pathname === '/rooms' && req.method === 'POST') {
      const roomId = newRoomId();
      const res = await env.ROOMS.get(env.ROOMS.idFromName(roomId)).fetch(`https://room/rooms/${roomId}/init`, {method: 'POST'});
      return res.ok ? json({roomId}) : res;
    }

    // GET /join/:code: the page an invite link opens. It never uses the code up, so link previews are harmless.
    const join = url.pathname.match(/^\/join\/([^/]+)$/);
    if (join && (req.method === 'GET' || req.method === 'HEAD')) {
      let code = '';
      try {
        code = normalizeInviteCode(decodeURIComponent(join[1]));
      } catch {
        // badly encoded: treated as not a code
      }
      return joinPage(url.origin, isValidInviteCode(code) ? code : null);
    }

    // POST /invites/:code/redeem {memberId}: use a code, get the room it opens.
    const inv = url.pathname.match(/^\/invites\/([^/]+)\/redeem$/);
    if (inv && req.method === 'POST') {
      const code = normalizeInviteCode(decodeURIComponent(inv[1]));
      if (!isValidInviteCode(code)) return json({error: 'That is not an invite code'}, 400);
      return env.INVITES.get(env.INVITES.idFromName(code)).fetch(`https://invite/redeem`, {method: 'POST', body: req.body, headers: req.headers});
    }

    // /rooms/:id/ws | state | send | invite | init | allow
    const m = url.pathname.match(/^\/rooms\/([^/]+)\/(ws|state|send|invite|init|allow)$/);
    if (!m || !isValidRoomId(m[1])) return json({error: 'not found'}, 404);
    // init and allow are only called by the relay itself, never from outside.
    if (m[2] === 'init' || m[2] === 'allow') return json({error: 'not found'}, 404);
    const stub = env.ROOMS.get(env.ROOMS.idFromName(m[1]));
    return stub.fetch(req);
  },
};

type Attachment = {memberId: string | null; roomId: string};

export class Room implements DurableObject {
  private core: RoomCore | null = null;
  private phones: Phones;

  constructor(
    private ctx: DurableObjectState,
    private env: Env,
  ) {
    this.keys = new MemberKeys(ctx.storage);
    this.phones = new Phones({
      ctx,
      env,
      core: () => this.core!,
      after: async h => {
        await this.save();
        this.deliver(h.replies, null);
      },
    });
  }

  /** Proof of who is speaking: see member-keys.ts. */
  private keys: MemberKeys;
  /** Hellos still being checked, so a message sent right after one waits for it. */
  private hellos = new WeakMap<WebSocket, Promise<unknown>>();

  private async load(roomId: string): Promise<RoomCore> {
    if (!this.core) {
      const saved = await this.ctx.storage.get<RoomState>('state');
      const photos = await this.ctx.storage.list<string>({prefix: 'photo:'});
      this.core = new RoomCore(roomId, saved);
      this.core.photos.load([...photos].map(([k, v]) => [k.slice('photo:'.length), v]));
    }
    return this.core;
  }

  private async save() {
    if (!this.core) return;
    // Photos are saved one by one, only when they change: they are not part of the room state.
    for (const [id, data] of this.core.photos.takeChanges()) {
      if (data === null) await this.ctx.storage.delete(`photo:${id}`);
      else await this.ctx.storage.put(`photo:${id}`, data);
    }
    await this.ctx.storage.put('state', this.core.state);
    await this.phones.sweep();
  }

  private send(ws: WebSocket, msg: ServerMessage) {
    if (Phones.isPhone(ws)) return this.phones.show(ws, msg);
    try {
      // Each person gets the room without other people's private messages.
      if (msg.type === 'state') msg = {type: 'state', state: stateFor(msg.state, (ws.deserializeAttachment() as Attachment).memberId)};
      ws.send(JSON.stringify(msg));
    } catch {
      // closed socket; ignore
    }
  }

  /** Close every connection a member has (they left, or the host removed them). */
  private closeMember(memberId: string, code: number, reason: string, also?: WebSocket) {
    for (const other of this.ctx.getWebSockets()) {
      if (other === also || (other.deserializeAttachment() as Attachment).memberId === memberId) {
        other.serializeAttachment({memberId: null, roomId: (other.deserializeAttachment() as Attachment).roomId} satisfies Attachment);
        try {
          other.close(code, reason);
        } catch {
          // already closed
        }
      }
    }
  }

  /** The host closed the room: everyone's connections end and their keys go. */
  private async closeRoom(memberIds: string[], also?: WebSocket) {
    for (const id of memberIds) {
      await this.keys.forget(id);
      this.closeMember(id, 4003, 'the room was closed', also);
    }
  }

  private deliver(replies: Reply[], sender: WebSocket | null, senderMember: string | null = null): ServerMessage[] {
    const toSender: ServerMessage[] = [];
    const forSender = (m: ServerMessage): ServerMessage => (m.type === 'state' ? {type: 'state', state: stateFor(m.state, senderMember)} : m);
    for (const r of replies) {
      if (r.to === 'sender') {
        if (sender) this.send(sender, r.msg);
        toSender.push(forSender(r.msg));
      } else if (typeof r.to === 'object') {
        const target = r.to.member;
        for (const ws of this.ctx.getWebSockets()) {
          if ((ws.deserializeAttachment() as Attachment).memberId === target) this.send(ws, r.msg);
        }
      } else {
        for (const ws of this.ctx.getWebSockets()) if (r.to === 'all' || ws !== sender) this.send(ws, r.msg);
        if (r.to === 'all') toSender.push(forSender(r.msg));
      }
    }
    return toSender;
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const [, , roomId, kind] = url.pathname.split('/');
    const core = await this.load(roomId);
    const key = req.headers.get('x-crewsync-key');
    if ((kind === 'phones' || kind === 'phone-ask') && req.method === 'POST') {
      const {memberId} = (await req.clone().json().catch(() => ({}))) as {memberId?: unknown};
      const refused = typeof memberId === 'string' ? await this.keys.refuse(memberId, key) : null;
      if (refused) return json({error: refused}, 403);
    }
    const phone = await this.phones.fetch(kind, req);
    if (phone) return phone;

    if (kind === 'ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return json({error: 'expected websocket'}, 426);
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      pair[1].serializeAttachment({memberId: null, roomId} satisfies Attachment);
      return new Response(null, {status: 101, webSocket: pair[0]});
    }

    if (kind === 'init') {
      if (!core.makeInviteOnly()) return json({error: 'room already exists'}, 409);
      await this.save();
      return json({ok: true});
    }

    if (kind === 'allow') {
      const {memberId} = (await req.json().catch(() => ({}))) as {memberId?: string};
      if (typeof memberId !== 'string' || memberId.length > 64) return json({error: 'bad member'}, 400);
      const refused = await this.keys.refuse(memberId, key, true);
      if (refused) return json({error: refused}, 403);
      core.allow(memberId);
      await this.save();
      return json({ok: true});
    }

    // POST /rooms/:id/invite {memberId}: a member makes a one-time code that works for a day.
    if (kind === 'invite' && req.method === 'POST') {
      const {memberId} = (await req.json().catch(() => ({}))) as {memberId?: string};
      if (typeof memberId !== 'string') return json({error: 'Only people in the room can invite others'}, 403);
      const refused = (await this.keys.refuse(memberId, key)) ?? core.mayInvite(memberId);
      if (refused) return json({error: refused}, 403);
      const expiresAt = Date.now() + INVITE_HOURS * 3_600_000;
      for (let i = 0; i < 5; i++) {
        const code = newInviteCode();
        const res = await this.env.INVITES.get(this.env.INVITES.idFromName(code)).fetch('https://invite/create', {
          method: 'POST',
          body: JSON.stringify({roomId, createdBy: memberId, expiresAt}),
        });
        if (res.ok) {
          core.state.log.push({id: `inv-${Date.now()}`, by: memberId, text: 'made an invite code', at: Date.now()});
          await this.save();
          this.deliver([{to: 'all', msg: {type: 'state', state: core.state}}], null);
          return json({code, expiresAt});
        }
      }
      return json({error: 'Could not make a code, try again'}, 500);
    }

    if (kind === 'state') {
      // In an invite-only room only members may read it (they pass their member id).
      const asked = url.searchParams.get('member') ?? '';
      const refused = asked ? await this.keys.refuse(asked, key) : null;
      if (refused && core.state.inviteOnly) return json({error: refused}, 403);
      const reader = refused ? '' : asked;
      if (core.state.inviteOnly && !core.isMember(reader)) return json({error: 'not a member'}, 403);
      if (core.expire(Date.now())) await this.save();
      return json(stateFor(core.state, core.isMember(reader) ? reader : null));
    }

    // One-shot message over HTTP, for hooks that run and exit quickly.
    if (kind === 'send' && req.method === 'POST') {
      const body = (await req.json().catch(() => null)) as {memberId?: string; message?: unknown} | null;
      const msg = body?.message ? parseClientMessage(JSON.stringify(body.message)) : null;
      if (!msg || typeof body?.memberId !== 'string') return json({error: 'bad message'}, 400);
      const refused = (await this.keys.refuse(body.memberId, key)) ?? (msg.type === 'hello' ? await this.keys.refuse(msg.member.id, key) : null);
      if (refused) return json({error: refused}, 403);
      const known = core.state.members.some(mm => mm.id === body.memberId);
      if (!known && msg.type !== 'hello') return json({error: 'unknown member: say hello first'}, 403);
      const {replies, close, closeAll} = core.handle(body.memberId, msg, Date.now());
      if (msg.type === 'hello' && core.isMember(msg.member.id)) await this.keys.refuse(msg.member.id, key, true);
      await this.save();
      const out = this.deliver(replies, null, body.memberId);
      if (closeAll) await this.closeRoom(closeAll);
      if (close) {
      await this.keys.forget(close);
      this.closeMember(close, 4002, 'removed from the room');
    }
      return json({replies: out});
    }

    return json({error: 'not found'}, 404);
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    await this.hellos.get(ws);
    const core = await this.load((ws.deserializeAttachment() as Attachment).roomId);
    if (Phones.isPhone(ws)) return this.phones.message(ws, data);
    const msg = typeof data === 'string' ? parseClientMessage(data) : null;
    if (!msg) return this.send(ws, {type: 'error', message: 'bad message'});
    if (msg.type === 'hello') {
      const check = this.keys.refuse(msg.member.id, msg.key);
      this.hellos.set(ws, check.catch(() => null));
      const refused = await check;
      if (refused) return this.send(ws, {type: 'error', message: refused});
    }
    const att = ws.deserializeAttachment() as Attachment;
    const {replies, memberId, close, closeAll} = core.handle(att.memberId, msg, Date.now());
    if (memberId !== att.memberId) ws.serializeAttachment({memberId, roomId: att.roomId} satisfies Attachment);
    if (msg.type === 'hello' && memberId === msg.member.id && core.isMember(memberId)) await this.keys.refuse(memberId, msg.key, true);
    this.deliver(replies, ws);
    if (closeAll) await this.closeRoom(closeAll, ws);
    if (close) {
      await this.keys.forget(close);
      this.closeMember(close, 4002, 'removed from the room');
    }
    if (msg.type === 'leave' && att.memberId) {
      // Leaving stops everything at once: close every connection this person has (app, MCP server).
      for (const other of this.ctx.getWebSockets()) {
        // The sender's own socket was already detached from the member above, so match it directly.
        if (other === ws || (other.deserializeAttachment() as Attachment).memberId === att.memberId) {
          other.serializeAttachment({memberId: null, roomId: att.roomId} satisfies Attachment);
          try {
            other.close(4001, 'left the room');
          } catch {
            // already closed
          }
        }
      }
    }
    // Terminal output is passed along, not saved.
    if (msg.type !== 'ping' && msg.type !== 'term' && msg.type !== 'term_stop' && msg.type !== 'peer' && msg.type !== 'get_photo') await this.save();
  }

  async webSocketClose(ws: WebSocket) {
    const att = ws.deserializeAttachment() as Attachment;
    const core = await this.load(att.roomId);
    if (!att.memberId) return;
    const still = this.ctx
      .getWebSockets()
      .some(o => o !== ws && (o.deserializeAttachment() as Attachment).memberId === att.memberId);
    const replies = core.disconnect(att.memberId, still, Date.now());
    this.deliver(replies, null);
    await this.save();
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws);
  }
}

type InviteRecord = {roomId: string; createdBy: string; expiresAt: number; used: boolean};

/** One invite code: works once, for a day. */
export class Invite implements DurableObject {
  constructor(
    private ctx: DurableObjectState,
    private env: Env,
  ) {}

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const phone = await phoneCode(req, this.ctx.storage, this.env);
    if (phone) return phone;
    if (url.pathname === '/create') {
      if (await this.ctx.storage.get('invite')) return json({error: 'code taken'}, 409);
      const body = (await req.json()) as Omit<InviteRecord, 'used'>;
      await this.ctx.storage.put('invite', {...body, used: false} satisfies InviteRecord);
      return json({ok: true});
    }
    if (url.pathname === '/redeem') {
      const {memberId} = (await req.json().catch(() => ({}))) as {memberId?: string};
      if (typeof memberId !== 'string' || !/^[A-Za-z0-9-]{3,64}$/.test(memberId)) return json({error: 'bad member'}, 400);
      const inv = await this.ctx.storage.get<InviteRecord>('invite');
      if (!inv) return json({error: 'No invite with that code'}, 404);
      if (inv.used) return json({error: 'That invite has already been used. Ask for a new one.'}, 410);
      if (inv.expiresAt < Date.now()) return json({error: 'That invite has expired. Ask for a new one.'}, 410);
      await this.ctx.storage.put('invite', {...inv, used: true});
      const res = await this.env.ROOMS.get(this.env.ROOMS.idFromName(inv.roomId)).fetch(`https://room/rooms/${inv.roomId}/allow`, {
        method: 'POST',
        headers: {'x-crewsync-key': req.headers.get('x-crewsync-key') ?? ''},
        body: JSON.stringify({memberId}),
      });
      if (!res.ok) await this.ctx.storage.put('invite', inv); // not used after all
      if (res.status === 403) return json({error: ((await res.json()) as {error: string}).error}, 403);
      if (!res.ok) return json({error: 'The room could not be reached'}, 502);
      return json({roomId: inv.roomId});
    }
    return json({error: 'not found'}, 404);
  }
}
