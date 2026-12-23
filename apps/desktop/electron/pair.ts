// Pair mode, both sides. Runs in the main process, next to the terminal it guards.
//
// The owner's side decides everything, whatever the relay or the guest's CrewSync says:
//  - off unless the person turned requests on, and asked every time;
//  - one named person at a time, checked by a number they read out, then by a signature on every message;
//  - over when the time is up, when either presses stop, when either loses the connection, when the terminal
//    closes, when the switch goes off, and when the laptop is locked or goes to sleep.
import {createHash, createPublicKey, generateKeyPairSync, randomBytes, sign, timingSafeEqual, verify, type KeyObject} from 'node:crypto';
import {PAIR_MINUTES, PAIR_TYPE_LIMIT, parsePairMessage, type PairEnd, type PairMessage} from '@crewsync/shared';
import type {RoomNow} from './replay-talk';

export type PairView = {
  /** Someone asks to type in my terminal, and I haven't answered. */
  request: {id: string; name: string; ready: boolean; triesLeft: number} | null;
  /** Someone can type in my terminal now. */
  guest: {id: string; name: string; endsAt: number} | null;
  /** My own request, or the terminal I can type in. */
  mine: {id: string; name: string; state: 'asking' | 'number' | 'on'; number?: string; endsAt?: number} | null;
  /** How the last one ended, in plain words. */
  last: string | null;
};

type Clock = {now: () => number};
type Request = {id: string; ask: string; key: KeyObject; rawKey: string; nonce: string; theirs: string | null; tries: number; at: number};
type Guest = {id: string; name: string; ask: string; key: KeyObject; seq: number; until: number; heard: number; terminal: unknown};
type Mine = {id: string; name: string; ask: string; priv: KeyObject; rawKey: string; nonce: string; commit: string | null; number: string | null; seq: number; until: number | null; at: number};

const SILENCE = 15_000; // the guest's CrewSync says "still here" every 4 seconds
const ANSWER_TIME = 5 * 60_000;
const COOL_DOWN = 30_000; // after a no, the same person can't ask again right away
const hash = (...parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest();

/** The number both people see: six digits from the key, both random parts, and who is who. */
export function pairNumber(key: string, ownerNonce: string, guestNonce: string, owner: string, guest: string): string {
  return String(hash('crewsync pair number', key, ownerNonce, guestNonce, owner, guest).readUInt32BE(0) % 1_000_000).padStart(6, '0');
}
const signed = (ask: string, seq: number, data: string) => Buffer.from(JSON.stringify(['crewsync pair type', ask, seq, data]));
const sameText = (a: string, b: string) => timingSafeEqual(hash(a), hash(b));

export class Pair {
  private room: RoomNow = {connected: false, me: null, online: []};
  private request: Request | null = null;
  private guest: Guest | null = null;
  private mine: Mine | null = null;
  private last: string | null = null;
  private cooling = new Map<string, number>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private o: {
      /** The switch "Teammates can ask to type in my terminal". */
      takesRequests: () => boolean;
      send: (m: PairMessage, to: string) => void;
      /** Types into this person's own terminal. False when there is no terminal. */
      type: (data: string) => boolean;
      /** The terminal that is running now. A yes is for that one: a new one in its place doesn't count. */
      terminal: () => unknown;
      changed: () => void;
      /** For the room's log: who let whom type, and when it ended. */
      tellRoom: (text: string) => void;
      clock?: Clock;
    },
  ) {}

  private now() {
    // Not the wall clock: setting the laptop's time back must not make it last longer.
    return this.o.clock ? this.o.clock.now() : performance.now();
  }
  private name(id: string) {
    return this.room.online.find(p => p.id === id)?.name ?? 'Someone';
  }

  setRoom(room: RoomNow) {
    const me = this.room.me;
    this.room = room;
    const here = (id: string) => room.connected && me === room.me && room.online.some(p => p.id === id);
    if (this.guest && !here(this.guest.id)) this.endGuest(room.connected ? 'gone' : 'left');
    if (this.request && !here(this.request.id)) this.request = null;
    if (this.mine && !here(this.mine.id)) this.endMine('gone', false);
    this.o.changed();
  }

  /** Once a second while something is going on. Public so the tests can call it. */
  tick() {
    const now = this.now();
    if (this.guest) {
      if (now >= this.guest.until) this.endGuest('time');
      else if (now - this.guest.heard > SILENCE) this.endGuest('gone');
      else if (this.o.terminal() !== this.guest.terminal) this.endGuest('terminal');
    }
    if (this.request && now - this.request.at > ANSWER_TIME) this.refuse('no');
    if (this.mine) {
      if (this.mine.until !== null && now >= this.mine.until) this.endMine('time', false);
      else if (this.mine.until === null && now - this.mine.at > ANSWER_TIME) this.endMine('no', true);
      else if (this.mine.until !== null && now - this.mine.at >= 4000) {
        this.mine.at = now;
        this.sendTyped('');
      }
    }
    if (!this.guest && !this.request && !this.mine && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
  private run() {
    this.timer ??= setInterval(() => this.tick(), 1000);
  }

  onPeer(from: string, raw: unknown) {
    const m = parsePairMessage(raw);
    if (!m || !this.room.connected || !this.room.me || !this.room.online.some(p => p.id === from)) return;
    switch (m.kind) {
      case 'pair_ask':
        return this.onAsk(from, m.ask, m.key);
      case 'pair_nonce': {
        const r = this.request;
        if (!r || r.id !== from || r.ask !== m.ask || r.theirs !== null) return; // their part counts once
        r.theirs = m.nonce;
        this.o.send({kind: 'pair_reveal', ask: r.ask, nonce: r.nonce}, from);
        return this.o.changed();
      }
      case 'pair_type':
        return this.onType(from, m);
      case 'pair_commit': {
        const g = this.mine;
        if (!g || g.id !== from || g.ask !== m.ask || g.commit !== null) return;
        g.commit = m.commit;
        return this.o.send({kind: 'pair_nonce', ask: g.ask, nonce: g.nonce}, from);
      }
      case 'pair_reveal': {
        const g = this.mine;
        if (!g || g.id !== from || g.ask !== m.ask || g.commit === null || g.number !== null) return;
        if (hash('commit', m.nonce).toString('base64') !== g.commit) return this.endMine('no', true); // someone changed their part afterwards
        g.number = pairNumber(g.rawKey, m.nonce, g.nonce, from, this.room.me);
        return this.o.changed();
      }
      case 'pair_yes': {
        const g = this.mine;
        if (!g || g.id !== from || g.ask !== m.ask || g.number === null || g.until !== null) return;
        g.until = this.now() + m.ms;
        g.at = this.now();
        return this.o.changed();
      }
      case 'pair_end':
        // Anyone may end it, even without a signature: ending is always the safe direction.
        if (this.guest?.id === from && this.guest.ask === m.ask) this.endGuest('left');
        else if (this.request?.id === from && this.request.ask === m.ask) this.request = null;
        else if (this.mine?.id === from && this.mine.ask === m.ask) this.endMine(m.why, false);
        return this.o.changed();
    }
  }

  // ---- my terminal: I decide ----

  private onAsk(from: string, ask: string, key: string) {
    const no = (why: PairEnd) => this.o.send({kind: 'pair_end', ask, why}, from);
    if (!this.o.takesRequests()) return no('off');
    if (this.guest || this.request || !this.o.terminal()) return no('busy');
    if ((this.cooling.get(from) ?? -Infinity) > this.now()) return no('no');
    let pub: KeyObject;
    try {
      pub = createPublicKey({key: Buffer.from(key, 'base64'), format: 'der', type: 'spki'});
      if (pub.asymmetricKeyType !== 'ed25519') return;
    } catch {
      return;
    }
    const nonce = randomBytes(24).toString('base64');
    this.request = {id: from, ask, key: pub, rawKey: key, nonce, theirs: null, tries: 3, at: this.now()};
    this.last = null;
    this.o.send({kind: 'pair_commit', ask, commit: hash('commit', nonce).toString('base64')}, from);
    this.run();
    this.o.changed();
  }

  /** I typed the number they read out to me and pressed allow. */
  allow(number: unknown, minutes: unknown): boolean {
    const r = this.request;
    if (!r || r.theirs === null || !this.room.me || !this.o.takesRequests() || !this.o.terminal()) return false;
    if (!(PAIR_MINUTES as readonly unknown[]).includes(minutes)) return false;
    if (typeof number !== 'string' || !sameText(number.replace(/\D/g, ''), pairNumber(r.rawKey, r.nonce, r.theirs, this.room.me, r.id))) {
      r.tries--;
      if (r.tries <= 0) this.refuse('no', 'The number was wrong three times, so the request was turned down.');
      this.o.changed();
      return false;
    }
    const ms = (minutes as number) * 60_000;
    const name = this.name(r.id);
    this.guest = {id: r.id, name, ask: r.ask, key: r.key, seq: 0, until: this.now() + ms, heard: this.now(), terminal: this.o.terminal()};
    this.request = null;
    this.o.send({kind: 'pair_yes', ask: r.ask, ms}, r.id);
    this.o.tellRoom(`let ${name} type in their terminal for ${minutes as number} min`);
    this.run();
    this.o.changed();
    return true;
  }

  refuse(why: PairEnd = 'no', words: string | null = null) {
    const r = this.request;
    if (!r) return;
    this.request = null;
    this.last = words;
    this.cooling.set(r.id, this.now() + COOL_DOWN);
    this.o.send({kind: 'pair_end', ask: r.ask, why}, r.id);
    this.o.changed();
  }

  private onType(from: string, m: Extract<PairMessage, {kind: 'pair_type'}>) {
    const g = this.guest;
    if (!g || g.id !== from || g.ask !== m.ask) return;
    // Checked on every message, not only when the timer happens to look.
    if (this.now() >= g.until) return this.endGuest('time');
    if (!this.o.takesRequests()) return this.endGuest('off');
    if (m.seq <= g.seq) return; // an old message sent again
    let good = false;
    try {
      good = verify(null, signed(m.ask, m.seq, m.data), g.key, Buffer.from(m.sig, 'base64'));
    } catch {
      // not a signature
    }
    if (!good) return; // not from the person I said yes to
    g.seq = m.seq;
    g.heard = this.now();
    if (this.o.terminal() !== g.terminal) return this.endGuest('terminal');
    if (m.data && !this.o.type(m.data)) this.endGuest('terminal');
  }

  private endGuest(why: PairEnd) {
    const g = this.guest;
    if (!g) return;
    this.guest = null; // first: nothing after this line can type
    const words: Partial<Record<PairEnd, string>> = {time: 'The time was up', left: `${g.name} stopped`, gone: `${g.name}'s connection dropped`, terminal: 'The terminal closed'};
    this.last = `${words[why] ?? 'You stopped it'}. ${g.name} can no longer type in your terminal.`;
    this.o.send({kind: 'pair_end', ask: g.ask, why}, g.id);
    this.o.tellRoom(`stopped sharing the keyboard with ${g.name}`);
    this.o.changed();
  }

  // ---- someone else's terminal: they decide ----

  ask(id: unknown): boolean {
    if (typeof id !== 'string' || this.mine || !this.room.connected || !this.room.online.some(p => p.id === id)) return false;
    const {publicKey, privateKey} = generateKeyPairSync('ed25519');
    const rawKey = publicKey.export({format: 'der', type: 'spki'}).toString('base64');
    const ask = randomBytes(16).toString('hex');
    this.mine = {id, name: this.name(id), ask, priv: privateKey, rawKey, nonce: randomBytes(24).toString('base64'), commit: null, number: null, seq: 0, until: null, at: this.now()};
    this.last = null;
    this.o.send({kind: 'pair_ask', ask, key: rawKey}, id);
    this.run();
    this.o.changed();
    return true;
  }

  typed(data: unknown) {
    if (typeof data !== 'string' || !data || !this.mine || this.mine.until === null || this.now() >= this.mine.until) return;
    for (let i = 0; i < data.length && i < 200_000; i += PAIR_TYPE_LIMIT) this.sendTyped(data.slice(i, i + PAIR_TYPE_LIMIT));
  }
  private sendTyped(data: string) {
    const g = this.mine!;
    g.seq++;
    this.o.send({kind: 'pair_type', ask: g.ask, seq: g.seq, data, sig: sign(null, signed(g.ask, g.seq, data), g.priv).toString('base64')}, g.id);
  }

  private endMine(why: PairEnd, tell: boolean) {
    const g = this.mine;
    if (!g) return;
    this.mine = null;
    if (tell) this.o.send({kind: 'pair_end', ask: g.ask, why: 'left'}, g.id);
    const words: Record<PairEnd, string> = {
      no: `${g.name} didn't say yes this time.`,
      off: `${g.name} doesn't take requests to type. They can turn that on in Sharing and settings.`,
      busy: `${g.name} can't answer right now.`,
      stopped: `${g.name} stopped it.`,
      left: 'You stopped it.',
      time: `The time was up. You can no longer type in ${g.name}'s terminal.`,
      gone: `The connection dropped. You can no longer type in ${g.name}'s terminal.`,
      terminal: `${g.name}'s terminal closed.`,
    };
    this.last = words[why];
  }

  /** Stop at once, whichever side I am on. */
  stop(why: PairEnd = 'stopped') {
    this.endGuest(why);
    this.refuse();
    this.endMine('left', true);
    this.o.changed();
  }
  /** The switch changed: off ends what is going on in my terminal. */
  settingsChanged() {
    if (this.o.takesRequests()) return;
    this.endGuest('stopped');
    this.refuse('off');
  }
  dismiss() {
    this.last = null;
    this.o.changed();
  }

  view(): PairView {
    const wall = (t: number) => Date.now() + (t - this.now());
    const [r, g, m] = [this.request, this.guest, this.mine];
    return {
      request: r && {id: r.id, name: this.name(r.id), ready: r.theirs !== null, triesLeft: r.tries},
      guest: g && {id: g.id, name: g.name, endsAt: wall(g.until)},
      mine: m && {id: m.id, name: m.name, state: m.until !== null ? 'on' : m.number ? 'number' : 'asking', ...(m.number ? {number: m.number} : {}), ...(m.until !== null ? {endsAt: wall(m.until)} : {})},
      last: this.last,
    };
  }
}
