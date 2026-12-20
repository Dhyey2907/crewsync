// CrewSync relay: one Durable Object per room. It passes room messages
// between laptops and keeps only room state (members, claims, notes, log).
// It never receives project files in milestone 0-6.
import {isValidRoomId, parseClientMessage, type RoomState, type ServerMessage} from '@crewsync/shared';
import {RoomCore, type Reply} from './room-core';

export interface Env {
  ROOMS: DurableObjectNamespace;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}});

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/health') return json({ok: true, service: 'crewsync-relay'});

    // /rooms/:id/ws  |  /rooms/:id/state  |  /rooms/:id/send
    const m = url.pathname.match(/^\/rooms\/([^/]+)\/(ws|state|send)$/);
    if (!m || !isValidRoomId(m[1])) return json({error: 'not found'}, 404);
    const stub = env.ROOMS.get(env.ROOMS.idFromName(m[1]));
    return stub.fetch(req);
  },
};

type Attachment = {memberId: string | null; roomId: string};

export class Room implements DurableObject {
  private core: RoomCore | null = null;

  constructor(
    private ctx: DurableObjectState,
    private env: Env,
  ) {}

  private async load(roomId: string): Promise<RoomCore> {
    if (!this.core) {
      const saved = await this.ctx.storage.get<RoomState>('state');
      this.core = new RoomCore(roomId, saved);
    }
    return this.core;
  }

  private async save() {
    if (this.core) await this.ctx.storage.put('state', this.core.state);
  }

  private send(ws: WebSocket, msg: ServerMessage) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // closed socket; ignore
    }
  }

  private deliver(replies: Reply[], sender: WebSocket | null): ServerMessage[] {
    const toSender: ServerMessage[] = [];
    for (const r of replies) {
      if (r.to === 'sender') {
        if (sender) this.send(sender, r.msg);
        toSender.push(r.msg);
      } else {
        for (const ws of this.ctx.getWebSockets()) if (r.to === 'all' || ws !== sender) this.send(ws, r.msg);
        if (r.to === 'all') toSender.push(r.msg);
      }
    }
    return toSender;
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const [, , roomId, kind] = url.pathname.split('/');
    const core = await this.load(roomId);

    if (kind === 'ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return json({error: 'expected websocket'}, 426);
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      pair[1].serializeAttachment({memberId: null, roomId} satisfies Attachment);
      return new Response(null, {status: 101, webSocket: pair[0]});
    }

    if (kind === 'state') {
      if (core.expire(Date.now())) await this.save();
      return json(core.state);
    }

    // One-shot message over HTTP, for hooks that run and exit quickly.
    if (kind === 'send' && req.method === 'POST') {
      const body = (await req.json().catch(() => null)) as {memberId?: string; message?: unknown} | null;
      const msg = body?.message ? parseClientMessage(JSON.stringify(body.message)) : null;
      if (!msg || typeof body?.memberId !== 'string') return json({error: 'bad message'}, 400);
      const known = core.state.members.some(mm => mm.id === body.memberId);
      if (!known && msg.type !== 'hello') return json({error: 'unknown member: say hello first'}, 403);
      const {replies} = core.handle(body.memberId, msg, Date.now());
      await this.save();
      return json({replies: this.deliver(replies, null)});
    }

    return json({error: 'not found'}, 404);
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    const att = ws.deserializeAttachment() as Attachment;
    const core = await this.load(att.roomId);
    const msg = typeof data === 'string' ? parseClientMessage(data) : null;
    if (!msg) return this.send(ws, {type: 'error', message: 'bad message'});
    const {replies, memberId} = core.handle(att.memberId, msg, Date.now());
    if (memberId !== att.memberId) ws.serializeAttachment({memberId, roomId: att.roomId} satisfies Attachment);
    this.deliver(replies, ws);
    // Terminal output is passed along, not saved.
    if (msg.type !== 'ping' && msg.type !== 'term' && msg.type !== 'term_stop') await this.save();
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
