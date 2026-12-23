// "Share your running app": teammates open and click through the app running on this laptop.
// Their page requests come through the room as peer messages and are sent to one address only: the app
// that was open when sharing was switched on. On the watching side a small server on 127.0.0.1, which
// answers nobody but CrewSync's own browser view, turns page loads into those messages and back.
import {randomBytes, timingSafeEqual} from 'node:crypto';
import {createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse} from 'node:http';
import {request as httpsRequest} from 'node:https';
import {gunzip, gzip} from 'node:zlib';
import {
  APP_CHUNK,
  APP_REQUEST_LIMIT,
  APP_RESPONSE_LIMIT,
  cleanLine,
  hideKeys,
  localAddress,
  parseAppPayload,
  refusedAppPath,
  requestHeaders,
  responseHeaders,
  type AppRequest,
  type AppResponse,
  type AppSharePayload,
} from '@crewsync/shared';
import type {SharedSource} from './browser';

export type AppShareView = {
  /** This laptop's app, while it is shared. */
  mine: {url: string; title: string} | null;
  /** Who looked at it in the last minute (member ids). */
  watching: string[];
  /** Teammates sharing theirs. */
  others: Array<{member: string; title: string}>;
};

const AT_ONCE = 12; // requests to the app at the same time, per teammate
const WAITING = 600;
const PER_MINUTE = 3000;
const TIMEOUT = 30_000;

type Pending = {member: string; res: ServerResponse; parts: string[]; got: number; timer: ReturnType<typeof setTimeout>};
type Watcher = {share: string; title: string; server: Server; source: SharedSource};
type Guest = {running: number; queue: AppRequest[]; times: number[]; last: number};

/** The part without Electron, so it can be tested with two of them side by side. */
export class AppShare {
  private mine: {share: string; url: URL; title: string} | null = null;
  private others = new Map<string, {share: string; title: string}>();
  private guests = new Map<string, Guest>();
  private watchers = new Map<string, Watcher>();
  private pending = new Map<string, Pending>();

  constructor(
    private projectDir: () => string,
    private send: (payload: AppSharePayload, to?: string) => void,
    private changed: () => void,
  ) {}

  view(): AppShareView {
    const recently = Date.now() - 60_000;
    return {
      mine: this.mine && {url: this.mine.url.href, title: this.mine.title},
      watching: this.mine ? [...this.guests].filter(([, g]) => g.last > recently).map(([id]) => id) : [],
      others: [...this.others].map(([member, o]) => ({member, title: o.title})),
    };
  }

  // ---- sharing ----

  start(address: string, title: string): {ok: boolean; error?: string} {
    const url = localAddress(address);
    if (!url) return {ok: false, error: 'Open your running app first'};
    this.mine = {share: randomBytes(12).toString('hex'), url: new URL(url), title: cleanLine(title, 80) || new URL(url).host};
    this.guests.clear();
    this.announce();
    this.changed();
    return {ok: true};
  }

  stop() {
    if (!this.mine) return;
    this.mine = null;
    this.guests.clear();
    this.announce();
    this.changed();
  }

  private announce(to?: string) {
    this.send({kind: 'app_share', share: this.mine?.share ?? null, title: this.mine?.title ?? ''}, to);
  }

  /** The room connection is up (again): say what we share, and ask the others. */
  connected() {
    this.others.clear();
    this.announce();
    this.send({kind: 'app_ask'});
    this.changed();
  }

  /** Out of the room: nothing is shared or watched any more. */
  leave() {
    this.stop();
    this.others.clear();
    for (const id of [...this.watchers.keys()]) this.unwatch(id);
    this.changed();
  }

  private take(from: string, req: AppRequest) {
    if (!this.mine || req.share !== this.mine.share) return this.answer(from, req, 410, 'This app is no longer shared.');
    let g = this.guests.get(from);
    if (!g) this.guests.set(from, (g = {running: 0, queue: [], times: [], last: 0}));
    const now = Date.now();
    const isNew = g.last < now - 60_000;
    g.last = now;
    if (isNew) this.changed();
    g.times = g.times.filter(t => t > now - 60_000);
    if (g.times.length >= PER_MINUTE || g.queue.length >= WAITING) return this.answer(from, req, 429, 'Too many requests at once.');
    g.times.push(now);
    g.queue.push(req);
    this.next(from, g);
  }

  private next(from: string, g: Guest) {
    while (g.running < AT_ONCE && g.queue.length) {
      const req = g.queue.shift()!;
      g.running++;
      // Node refuses some odd headers by throwing; that is an answer too, never a crash.
      void this.ask(from, req).catch(() => this.answer(from, req, 502, 'The request could not be passed on.')).finally(() => {
        g.running--;
        this.next(from, g);
      });
    }
  }

  /** One request to the shared app. Host and port are ours; only the path comes from the teammate. */
  private ask(from: string, req: AppRequest): Promise<void> {
    const mine = this.mine;
    if (!mine || mine.share !== req.share) return Promise.resolve(this.answer(from, req, 410, 'This app is no longer shared.'));
    const refused = refusedAppPath(req.path, this.projectDir());
    if (refused) return Promise.resolve(this.answer(from, req, 403, `Not shared: ${refused}.`));
    return new Promise(resolve => {
      const body = req.body ? Buffer.from(req.body, 'base64') : null;
      const headers: Record<string, string> = {...requestHeaders(req.headers), host: mine.url.host};
      if (body) headers['content-length'] = String(body.length);
      // The app sees a visit to its own address, as it would on this laptop.
      if (req.method !== 'GET' && req.method !== 'HEAD') headers.origin = mine.url.origin;
      const isTls = mine.url.protocol === 'https:';
      const options = {
        host: mine.url.hostname.replace(/^\[|\]$/g, ''),
        port: mine.url.port || (isTls ? 443 : 80),
        method: req.method,
        path: req.path, // only plain characters: refusedAppPath checked
        headers,
      };
      let isOver = false;
      const finish = (status: number, text: string) => {
        if (isOver) return;
        isOver = true;
        clearTimeout(timer);
        this.answer(from, req, status, text);
        resolve();
      };
      const onAnswer = (res: IncomingMessage) => {
        const parts: Buffer[] = [];
        let size = 0;
        res.on('data', (d: Buffer) => {
          size += d.length;
          if (size > APP_RESPONSE_LIMIT) {
            out.destroy();
            return finish(413, 'This file is too big to share through the room.');
          }
          parts.push(d);
        });
        res.on('error', () => finish(502, "The app didn't answer."));
        res.on('end', () => {
          if (isOver) return;
          isOver = true;
          clearTimeout(timer);
          let data: Buffer = Buffer.concat(parts);
          const type = String(res.headers['content-type'] ?? '');
          if (/text|json|javascript|xml/.test(type)) {
            const text = data.toString('utf8');
            const safe = hideKeys(text);
            if (safe !== text) data = Buffer.from(safe);
          }
          this.reply(from, req, res.statusCode ?? 502, responseHeaders(res.headers, mine.url.origin), data);
          resolve();
        });
      };
      const out = isTls ? httpsRequest({...options, rejectUnauthorized: false}, onAnswer) : httpRequest(options, onAnswer);
      const timer = setTimeout(() => {
        finish(504, 'The app took too long to answer. Live streams are not shared.');
        out.destroy();
      }, TIMEOUT - 5000);
      out.on('error', () => finish(502, "The app isn't running right now."));
      out.end(body ?? undefined);
    });
  }

  private answer(to: string, req: AppRequest, status: number, text: string) {
    this.reply(to, req, status, [['content-type', 'text/plain; charset=utf-8']], Buffer.from(text));
  }

  private reply(to: string, req: AppRequest, status: number, headers: Array<[string, string]>, body: Buffer) {
    gzip(body, (err, packed) => {
      if (err) return;
      const chunks = Math.max(1, Math.ceil(packed.length / APP_CHUNK));
      for (let chunk = 0; chunk < chunks; chunk++) {
        const data = packed.subarray(chunk * APP_CHUNK, (chunk + 1) * APP_CHUNK).toString('base64');
        this.send({kind: 'app_res', share: req.share, id: req.id, status, headers: chunk ? [] : headers, chunk, chunks, data}, to);
      }
    });
  }

  // ---- watching ----

  /** Makes a teammate's shared app reachable on this laptop, for the browser view only. */
  async watch(member: string): Promise<SharedSource | null> {
    const offer = this.others.get(member);
    if (!offer) return null;
    const old = this.watchers.get(member);
    if (old?.share === offer.share) return old.source;
    if (old) this.unwatch(member);
    const token = randomBytes(24).toString('hex');
    const server = createServer((req, res) => this.serve(member, offer.share, token, req, res));
    // Live connections (hot reload) aren't passed on.
    server.on('upgrade', (_req, socket) => socket.destroy());
    await new Promise<void>((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
    const {port} = server.address() as {port: number};
    const source: SharedSource = {member, origin: `http://127.0.0.1:${port}`, token};
    this.watchers.set(member, {...offer, server, source});
    return source;
  }

  private unwatch(member: string) {
    const w = this.watchers.get(member);
    this.watchers.delete(member);
    w?.server.close();
    w?.server.closeAllConnections();
  }

  private serve(member: string, share: string, token: string, req: IncomingMessage, res: ServerResponse) {
    const given = Buffer.from(String(req.headers['x-crewsync-view'] ?? ''));
    const wanted = Buffer.from(token);
    if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return void res.writeHead(403).end();
    const parts: Buffer[] = [];
    let size = 0;
    req.on('data', (d: Buffer) => {
      size += d.length;
      if (size <= APP_REQUEST_LIMIT) parts.push(d);
    });
    req.on('end', () => {
      if (size > APP_REQUEST_LIMIT) return void res.writeHead(413, {'content-type': 'text/plain'}).end('That is too big to send through the room.');
      const id = randomBytes(9).toString('hex');
      const timer = setTimeout(() => {
        this.pending.delete(id);
        res.writeHead(504, {'content-type': 'text/plain'}).end('No answer from the laptop that shares this app.');
      }, TIMEOUT);
      this.pending.set(id, {member, res, parts: [], got: 0, timer});
      res.on('close', () => {
        clearTimeout(timer);
        this.pending.delete(id);
      });
      const body = parts.length ? Buffer.concat(parts).toString('base64') : undefined;
      this.send({kind: 'app_req', share, id, method: req.method ?? 'GET', path: req.url ?? '/', headers: requestHeaders(req.headers), ...(body ? {body} : {})}, member);
    });
  }

  private answered(from: string, m: AppResponse) {
    const p = this.pending.get(m.id);
    if (!p || p.member !== from || p.parts[m.chunk] !== undefined) return;
    if (m.chunk === 0) {
      p.res.statusCode = m.status;
      const cookies = m.headers.filter(([k]) => k === 'set-cookie').map(([, v]) => v);
      try {
        for (const [k, v] of m.headers) if (k !== 'set-cookie') p.res.setHeader(k, v);
        if (cookies.length) p.res.setHeader('set-cookie', cookies);
      } catch {
        // A header Node won't send: the page does without the rest of them.
      }
    }
    p.parts[m.chunk] = m.data;
    if (++p.got < m.chunks) return;
    this.pending.delete(m.id);
    clearTimeout(p.timer);
    gunzip(Buffer.concat(p.parts.map(x => Buffer.from(x, 'base64'))), {maxOutputLength: APP_RESPONSE_LIMIT + 1000}, (err, data) => {
      if (err) p.res.writeHead(502, {'content-type': 'text/plain'}).end('The answer could not be read.');
      else if (p.res.statusCode === 204 || p.res.statusCode === 304) p.res.end();
      else p.res.end(data);
    });
  }

  /** A message from the room. `from` is set by the relay, so it can't be made up. */
  onPeer(from: string, payload: unknown) {
    const m = parseAppPayload(payload);
    if (!m) return;
    switch (m.kind) {
      case 'app_ask':
        if (this.mine) this.announce(from);
        return;
      case 'app_share': {
        if (m.share) this.others.set(from, {share: m.share, title: cleanLine(m.title, 80)});
        else this.others.delete(from);
        if (this.watchers.get(from) && this.watchers.get(from)!.share !== m.share) this.unwatch(from);
        this.changed();
        return;
      }
      case 'app_req':
        return this.take(from, m);
      case 'app_res':
        return this.answered(from, m);
    }
  }
}
