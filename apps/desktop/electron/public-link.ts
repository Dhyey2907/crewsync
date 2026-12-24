// A public address for the app running on this laptop, for someone without CrewSync. Only after a click, for one
// app, until it is stopped, CrewSync closes or two hours pass. It goes through localhost.run, a free service that
// needs no account, over the SSH program that comes with Windows, macOS and Linux. A small server in between keeps
// environment files, hidden files and anything that looks like a key from going out, like when sharing with friends.
import {spawn, type ChildProcess} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse} from 'node:http';
import {request as httpsRequest} from 'node:https';
import type {AddressInfo} from 'node:net';
import {join} from 'node:path';
import {APP_REQUEST_LIMIT, APP_RESPONSE_LIMIT, hideKeys, localAddress, refusedAppPath, requestHeaders, responseHeaders} from '@crewsync/shared';

export type LinkView = {state: 'off' | 'starting' | 'on'; app?: string; url?: string; until?: number; visits: number; error?: string};
const HOURS = 2;

/** The address the service gives out. Its first lines also have links to its own site and docs. */
export const publicAddress = (text: string) => text.match(/https:\/\/(?:[a-z0-9-]+\.)+(?:lhr\.life|lhr\.rocks|lhrtunnel\.link)\b/gi)?.pop() ?? null;

/** Passes requests on to one app, and holds back what must stay here. */
export function guardedServer(app: string, projectDir: () => string, onVisit: () => void): Server {
  const to = new URL(app);
  const isTls = to.protocol === 'https:';
  const say = (res: ServerResponse, status: number, text: string) => {
    if (res.headersSent) return res.destroy();
    res.writeHead(status, {'content-type': 'text/plain; charset=utf-8'}).end(text);
  };
  return createServer((req, res) => {
    const path = req.url ?? '/';
    if (refusedAppPath(path, projectDir())) return say(res, 403, 'Not shared.');
    if (/text\/html/.test(req.headers.accept ?? '')) onVisit();
    const headers: Record<string, string> = {...requestHeaders(req.headers), host: to.host};
    if (req.headers['content-length']) headers['content-length'] = req.headers['content-length'];
    if (req.method !== 'GET' && req.method !== 'HEAD') headers.origin = to.origin;
    const options = {host: to.hostname.replace(/^\[|\]$/g, ''), port: to.port || (isTls ? 443 : 80), method: req.method, path, headers, timeout: 30_000};
    const onAnswer = (r: IncomingMessage) => {
      const parts: Buffer[] = [];
      let size = 0;
      r.on('data', (d: Buffer) => {
        if ((size += d.length) > APP_RESPONSE_LIMIT) return (out.destroy(), say(res, 413, 'This file is too big to share.'));
        parts.push(d);
      });
      r.on('error', () => say(res, 502, "The app didn't answer."));
      r.on('end', () => {
        if (res.headersSent) return;
        let data: Buffer = Buffer.concat(parts);
        if (/text|json|javascript|xml/.test(String(r.headers['content-type'] ?? ''))) {
          const text = data.toString('utf8');
          const safe = hideKeys(text);
          if (safe !== text) data = Buffer.from(safe);
        }
        for (const [k, v] of responseHeaders(r.headers, to.origin)) res.appendHeader(k, v);
        res.writeHead(r.statusCode ?? 502).end(req.method === 'HEAD' ? undefined : data);
      });
    };
    let out: ReturnType<typeof httpRequest>;
    try {
      out = isTls ? httpsRequest({...options, rejectUnauthorized: false}, onAnswer) : httpRequest(options, onAnswer);
    } catch {
      return say(res, 502, 'The request could not be passed on.');
    }
    out.on('timeout', () => (out.destroy(), say(res, 504, 'The app took too long to answer.')));
    out.on('error', () => say(res, 502, "The app isn't running right now."));
    let sent = 0;
    req.on('data', (d: Buffer) => {
      if ((sent += d.length) > APP_REQUEST_LIMIT) return (out.destroy(), say(res, 413, 'That is too big to send.'));
      out.write(d);
    });
    req.on('end', () => out.end());
    req.on('error', () => out.destroy());
  });
}

export class PublicLink {
  private view: LinkView = {state: 'off', visits: 0};
  private server: Server | null = null;
  private ssh: ChildProcess | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private run = 0;

  constructor(
    private projectDir: () => string,
    private homeDir: string,
    private changed: (v: LinkView) => void,
    /** For tests: another program that prints an address. */
    private program: (port: number) => [string, string[]] = port => ['ssh', this.args(port)],
  ) {}

  private args(port: number) {
    const hosts = join(this.homeDir, 'link-hosts');
    // -F none and no keys: nothing of this person's own SSH setup is used or sent.
    return ['-F', 'none', '-T', '-o', 'StrictHostKeyChecking=accept-new', '-o', `UserKnownHostsFile="${hosts.replace(/\\/g, '/')}"`, '-o', 'PubkeyAuthentication=no', '-o', 'PasswordAuthentication=no', '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=30', '-o', 'ExitOnForwardFailure=yes', '-R', `80:127.0.0.1:${port}`, 'nokey@localhost.run'];
  }

  get() {
    return this.view;
  }
  private set(v: LinkView) {
    this.view = v;
    this.changed(v);
  }

  async start(address: string): Promise<{ok: boolean; error?: string}> {
    const app = localAddress(address);
    if (!app) return {ok: false, error: 'Open your running app first'};
    this.stop();
    const run = ++this.run;
    this.set({state: 'starting', app, visits: 0});
    const server = guardedServer(app, this.projectDir, () => run === this.run && this.set({...this.view, visits: this.view.visits + 1}));
    this.server = server;
    await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
    if (run !== this.run) return (server.close(), {ok: false});
    mkdirSync(this.homeDir, {recursive: true});
    const [program, args] = this.program((server.address() as AddressInfo).port);
    return new Promise(done => {
      const ssh = spawn(program, args, {windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
      this.ssh = ssh;
      let text = '';
      const fail = (error: string) => {
        if (run === this.run) {
          this.stop();
          this.set({state: 'off', visits: 0, error});
        }
        done({ok: false, error});
      };
      const wait = setTimeout(() => fail('The link service did not answer. Try again in a moment.'), 40_000);
      const read = (d: Buffer) => {
        if (run !== this.run) return;
        text = (text + d.toString('utf8')).slice(-20_000);
        const url = publicAddress(text);
        if (!url || url === this.view.url) return;
        // The service changes the address now and then; the old one stops working.
        if (this.view.state === 'on') return this.set({...this.view, url});
        clearTimeout(wait);
        this.set({state: 'on', app, url, until: Date.now() + HOURS * 3600_000, visits: 0});
        this.timer = setTimeout(() => this.stop(), HOURS * 3600_000);
        done({ok: true});
      };
      ssh.stdout.on('data', read);
      ssh.stderr.on('data', read);
      ssh.on('error', () => (clearTimeout(wait), fail('This needs the SSH program, which was not found on this laptop.')));
      ssh.on('exit', () => {
        clearTimeout(wait);
        if (run === this.run) fail(this.view.state === 'on' ? 'The link ended: the connection was lost.' : 'The link service could not be reached.');
        else done({ok: false});
      });
    });
  }

  stop() {
    this.run++;
    clearTimeout(this.timer);
    this.ssh?.kill();
    this.server?.close();
    this.server?.closeAllConnections();
    this.ssh = this.server = null;
    if (this.view.state !== 'off' || this.view.error) this.set({state: 'off', visits: 0});
  }
}
