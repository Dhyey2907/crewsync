// Sends room events to the crew's Discord or Slack channel, from the host's laptop only. Sending only:
// nothing is ever read from the channel. The webhook address works like a password, so it is stored
// encrypted by the system (Windows ties it to this user), never goes to the window, the room, the
// project folder or an error message, and only goes to the service it belongs to.
import type {IpcMain, WebContents} from 'electron';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {batchLines, BRIDGE_EVENTS, hasOutsideSecret, webhookBody, webhookService, type BridgeEvent, type BridgeService} from '@crewsync/shared';

export type BridgeView = {
  ok: boolean;
  error?: string;
  on: boolean;
  service: BridgeService | null; // null: no address yet
  events: BridgeEvent[];
  kept: boolean; // false: this laptop can't encrypt it, so the address lasts until CrewSync closes
  problem?: string; // why sending stopped or something didn't arrive
};
export type BridgeAction = {do: 'get'} | {do: 'save'; address: string} | {do: 'set'; on?: boolean; events?: BridgeEvent[]} | {do: 'forget'} | {do: 'test'} | {do: 'send'; lines: string[]};

/** What the system offers to encrypt with; null when it has nothing safe. */
export type Vault = {seal: (s: string) => string; open: (s: string) => string} | null;
type Saved = {on: boolean; service: BridgeService; sealed?: string; events: BridgeEvent[]};

const START_WITH: BridgeEvent[] = ['people', 'tasks', 'handoffs', 'board']; // chat and notes only when chosen
const LIMIT = 100;
const label = (s: BridgeService) => (s === 'discord' ? 'Discord' : 'Slack');

export class Bridge {
  private queue: string[] = [];
  private dropped = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private busy = false;
  private problems = new Map<string, string>();
  private open = new Map<string, string>(); // addresses in use, by room
  private run = 0; // goes up when the queue must not be sent any more
  private queueRoom = '';

  constructor(
    private o: {home: string; vault: () => Vault; allowLocal: boolean; fetch?: typeof fetch; changed?: () => void; gather?: number; retry?: number[]},
  ) {}

  private file = () => join(this.o.home, 'bridge.json');
  private all(): Record<string, Saved> {
    try {
      return existsSync(this.file()) ? (JSON.parse(readFileSync(this.file(), 'utf8')) as Record<string, Saved>) : {};
    } catch {
      return {};
    }
  }
  private write(room: string, saved: Saved | null) {
    const all = this.all();
    if (saved) all[room] = saved;
    else delete all[room];
    mkdirSync(this.o.home, {recursive: true});
    writeFileSync(this.file(), JSON.stringify(all, null, 2), {mode: 0o600});
  }
  private saved(room: string): Saved | null {
    const all = this.all();
    return Object.hasOwn(all, room) ? all[room] : null;
  }
  private address(room: string): string | null {
    const inUse = this.open.get(room);
    if (inUse) return inUse;
    const sealed = this.saved(room)?.sealed;
    try {
      const address = sealed ? (this.o.vault()?.open(sealed) ?? null) : null;
      if (!address || !webhookService(address, this.o.allowLocal)) return null;
      this.open.set(room, address);
      return address;
    } catch {
      return null; // another Windows user or a moved folder: it can't be opened, so ask for it again
    }
  }
  private clear() {
    this.run++;
    this.queue = [];
    this.dropped = 0;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  view(room: string): BridgeView {
    const s = this.saved(room);
    const has = !!s && !!this.address(room);
    const problem = this.problems.get(room);
    return {ok: true, on: has && s.on, service: has ? s.service : null, events: s?.events ?? START_WITH, kept: s ? !!s.sealed : !!this.o.vault(), ...(problem ? {problem} : {})};
  }

  save(room: string, raw: string): BridgeView {
    const address = String(raw).trim();
    const service = webhookService(address, this.o.allowLocal);
    if (!service) return {...this.view(room), ok: false, error: "That isn't a Discord or Slack webhook address. It starts with https://discord.com/api/webhooks/ or https://hooks.slack.com/services/"};
    this.clear();
    const sealed = this.o.vault()?.seal(address);
    // A new address may be another channel, so sending is off until it is switched on again.
    this.write(room, {on: false, service, events: this.saved(room)?.events ?? START_WITH, ...(sealed ? {sealed} : {})});
    this.open.set(room, address);
    this.problems.delete(room);
    return this.view(room);
  }

  set(room: string, change: {on?: boolean; events?: BridgeEvent[]}): BridgeView {
    const s = this.saved(room);
    if (!s || !this.address(room)) return {...this.view(room), ok: false, error: 'Add the webhook address first'};
    if (typeof change.on === 'boolean') {
      s.on = change.on;
      this.problems.delete(room);
    }
    if (Array.isArray(change.events)) s.events = BRIDGE_EVENTS.filter(e => change.events!.includes(e));
    this.clear(); // what waited was chosen under the old settings
    this.write(room, s);
    return this.view(room);
  }

  forget(room: string): BridgeView {
    this.clear();
    this.open.delete(room);
    this.problems.delete(room);
    this.write(room, null);
    return this.view(room);
  }

  async test(room: string): Promise<BridgeView> {
    const address = this.address(room);
    const s = this.saved(room);
    if (!address || !s) return {...this.view(room), ok: false, error: 'Add the webhook address first'};
    const r = await this.post(address, s.service, ['CrewSync can send to this channel.']);
    return r.ok ? this.view(room) : {...this.view(room), ok: false, error: r.why};
  }

  /** Lines for the channel. They wait a moment so a burst becomes one message. */
  send(room: string, lines: unknown): void {
    if (!Array.isArray(lines) || !this.view(room).on) return;
    if (this.queueRoom !== room) this.clear();
    this.queueRoom = room;
    for (const l of lines) {
      if (typeof l !== 'string' || !l) continue;
      // Checked again here, last thing before it leaves the laptop.
      this.queue.push(hasOutsideSecret(l) ? '(something was not shown here: it may contain a secret)' : l.slice(0, 1500));
    }
    while (this.queue.length > LIMIT) {
      this.queue.shift();
      this.dropped++;
    }
    if (this.queue.length) this.later(this.o.gather ?? 2000);
  }

  private later(ms: number) {
    if (this.timer || this.busy) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, ms);
  }

  private async flush() {
    const room = this.queueRoom;
    const address = this.address(room);
    const s = this.saved(room);
    if (this.busy || !address || !s?.on) return;
    this.busy = true;
    const run = this.run;
    const lines = [...(this.dropped ? [`(${this.dropped} older events left out)`] : []), ...this.queue.splice(0)];
    this.dropped = 0;
    try {
      for (const batch of batchLines(s.service, lines)) {
        for (let attempt = 0; run === this.run; attempt++) {
          const r = await this.post(address, s.service, batch);
          if (run !== this.run) return;
          if (r.ok) {
            if (this.problems.delete(room)) this.o.changed?.();
            break;
          }
          const waits = this.o.retry ?? [5000, 30_000];
          this.problems.set(room, r.why);
          if (r.gone) {
            // Asking again and again at a dead address gets a sender blocked: stop and say so.
            this.clear();
            this.write(room, {...s, on: false});
          }
          this.o.changed?.();
          if (r.gone) return;
          if (r.refused || attempt >= waits.length) break; // this one is lost; the next may work
          await new Promise(done => setTimeout(done, r.wait ?? waits[attempt]));
        }
      }
    } finally {
      this.busy = false;
      if (this.queue.length) this.later(this.o.gather ?? 2000);
    }
  }

  private async post(address: string, service: BridgeService, lines: string[]): Promise<{ok: true} | {ok: false; why: string; gone?: boolean; refused?: boolean; wait?: number}> {
    const name = label(service);
    let res: Response;
    try {
      res = await (this.o.fetch ?? fetch)(address, {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify(webhookBody(service, lines)),
        redirect: 'error', // never follow the address somewhere else
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      return {ok: false, why: `Couldn't reach ${name}. Check the internet connection.`}; // the real error can contain the address
    }
    await res.body?.cancel().catch(() => {});
    if (res.ok) return {ok: true};
    if ([401, 403, 404, 410].includes(res.status)) return {ok: false, gone: true, why: `${name} no longer accepts this address, so sending is off. Make a new webhook and paste its address.`};
    if (res.status === 429) {
      const s = Number(res.headers.get('retry-after'));
      return {ok: false, why: `${name} asked CrewSync to slow down.`, wait: Math.min(Math.max(Number.isFinite(s) ? s * 1000 : 5000, 500), 120_000)};
    }
    return {ok: false, why: `${name} didn't take the last message (${res.status}).`, refused: res.status < 500};
  }
}

export function registerBridge(o: {ipc: IpcMain; home: string; room: () => {roomId: string} | null; vault: () => Vault; allowLocal: boolean}) {
  let window: WebContents | null = null;
  const bridge = new Bridge({...o, changed: () => window && !window.isDestroyed() && window.send('crewsync:bridge-changed')});
  o.ipc.handle('crewsync:bridge', async (e, a: BridgeAction): Promise<BridgeView> => {
    window = e.sender;
    const room = o.room()?.roomId;
    if (!room) return {ok: false, error: 'Not in a room', on: false, service: null, events: START_WITH, kept: true};
    if (a.do === 'save') return bridge.save(room, a.address);
    if (a.do === 'set') return bridge.set(room, a);
    if (a.do === 'forget') return bridge.forget(room);
    if (a.do === 'test') return bridge.test(room);
    if (a.do === 'send') bridge.send(room, a.lines);
    return bridge.view(room);
  });
}

/** The system's own encryption. On Linux without a keyring it would only scramble, so that doesn't count. */
export function systemVault(s: {isEncryptionAvailable(): boolean; getSelectedStorageBackend?: () => string; encryptString(v: string): Buffer; decryptString(b: Buffer): string}, platform = process.platform): Vault {
  if (!s.isEncryptionAvailable() || (platform === 'linux' && s.getSelectedStorageBackend?.() === 'basic_text')) return null;
  return {seal: v => s.encryptString(v).toString('base64'), open: v => s.decryptString(Buffer.from(v, 'base64'))};
}
