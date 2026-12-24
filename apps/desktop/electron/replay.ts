// Recordings of teammates' shared terminals, on this laptop only.
//
// What is written here is what the room already saw: the person shared it, and their CrewSync took keys and
// passwords out before sending. It is written only while that person's CrewSync says it may be; the yes is
// forgotten whenever the connection drops, so a "no" given while we were away always counts.
import {appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {isCovered} from '../src/sharedScreen';
import {isValidRoomId, redactSecrets, REPLAY_PART_LIMIT, REPLAY_TOTAL_LIMIT} from '@crewsync/shared';

export type Recording = {id: string; who: string; name: string; startedAt: number; endedAt: number; bytes: number; live: boolean};
export type Replay = {name: string; startedAt: number; steps: Array<{at: number; data: string}>};
type Head = {who: string; name: string; startedAt: number};
type Open = {id: string; file: string; bytes: number; startedAt: number};

const RECORDING_ID = /^\d{13}-[a-z0-9]{1,16}$/;

/** Just the start of the file: a recording can be megabytes. */
function firstLine(file: string) {
  const fd = openSync(file, 'r');
  try {
    const b = Buffer.alloc(1024);
    return b.toString('utf8', 0, readSync(fd, b, 0, b.length, 0)).split('\n', 1)[0];
  } finally {
    closeSync(fd);
  }
}

/** One line as SharedScreen draws it: after "clear this line" up to the next jump. */
const DRAWN = /(\x1b\[0m\x1b\[K)([^]*?)(?=\x1b\[\d+;\d+H|$)/g;
const plain = (s: string) => s.replace(/\x1b\[[\d;?]*[A-Za-z]/g, '').trim();
const BEFORE_LINES = 400;
const REPAINT_MS = 2000;

/**
 * What someone's screen showed before their yes. When their window changes size the whole screen is drawn again,
 * and old lines would slip into the recording that way. Kept in memory only.
 */
class Before {
  private lines: string[] = [];
  private size = '';
  private resizedAt = 0;

  private see(data: string, now: number) {
    const size = data.match(/^\x1b\[(8;\d+;\d+)t/)?.[1] ?? this.size;
    if (this.size && size !== this.size) this.resizedAt = now;
    this.size = size;
  }
  remember(data: string, now: number) {
    this.see(data, now);
    for (const m of data.matchAll(DRAWN)) {
      const text = plain(m[2]);
      if (text) this.lines.push(text);
    }
    if (this.lines.length > BEFORE_LINES) this.lines = this.lines.slice(-BEFORE_LINES);
  }
  without(data: string, now: number): string {
    this.see(data, now);
    if (now - this.resizedAt > REPAINT_MS || !this.lines.length) return data;
    // A narrower window breaks lines elsewhere, so a part of an old line counts too.
    return data.replace(DRAWN, (whole, clear: string, text: string) => (plain(text) && this.lines.some(l => l.includes(plain(text)) || (l.length > 11 && plain(text).includes(l))) ? clear : whole));
  }
}

export class Replays {
  private before = new Map<string, Before>();
  private open = new Map<string, Open>();
  private allowed = new Set<string>();
  private on = false;
  private lastId = 0;

  constructor(
    private home: string,
    private roomId: () => string | null,
    private changed: () => void,
    private limits = {part: REPLAY_PART_LIMIT, total: REPLAY_TOTAL_LIMIT},
  ) {}

  /** The folder for this room, or null when there is no room. */
  private dir() {
    const room = this.roomId();
    return room && isValidRoomId(room) ? join(this.home, 'replays', room) : null;
  }

  setOn(on: boolean) {
    if (this.on === on) return;
    this.on = on;
    if (!on) this.endAll();
  }

  /** The person's own answer. Only a yes from them starts a recording. */
  answer(who: string, allow: boolean) {
    if (allow) this.allowed.add(who);
    else {
      this.allowed.delete(who);
      this.end(who);
    }
  }

  isRecording(who: string) {
    return this.on && this.allowed.has(who);
  }

  push(who: string, name: string, data: string, now = Date.now()) {
    if (!data) return;
    let before = this.before.get(who);
    if (!before) this.before.set(who, (before = new Before()));
    if (!this.isRecording(who)) return before.remember(data, now);
    const dir = this.dir();
    if (!dir) return;
    data = before.without(data, now);
    let o = this.open.get(who);
    if (o && o.bytes >= this.limits.part) {
      this.end(who);
      o = undefined;
    }
    if (!o) {
      mkdirSync(dir, {recursive: true});
      this.lastId = Math.max(now, this.lastId + 1);
      const id = `${this.lastId}-${who.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16) || 'x'}`;
      const head: Head = {who, name: name.slice(0, 60), startedAt: now};
      o = {id, file: join(dir, `${id}.jsonl`), bytes: 0, startedAt: now};
      writeFileSync(o.file, JSON.stringify(head) + '\n');
      this.open.set(who, o);
      this.trim();
      this.changed();
    }
    const line = JSON.stringify([now - o.startedAt, isCovered(data) ? data : redactSecrets(data)]) + '\n';
    appendFileSync(o.file, line);
    o.bytes += Buffer.byteLength(line);
  }

  end(who: string) {
    if (this.open.delete(who)) this.changed();
  }

  /** Disconnected, left, or switched off: stop, and ask again before recording anyone. */
  endAll() {
    this.allowed.clear();
    const had = this.open.size;
    this.open.clear();
    if (had) this.changed();
  }

  list(): Recording[] {
    const dir = this.dir();
    if (!dir || !existsSync(dir)) return [];
    const live = new Set([...this.open.values()].map(o => o.id));
    const out: Recording[] = [];
    for (const f of readdirSync(dir)) {
      const id = f.replace(/\.jsonl$/, '');
      if (!RECORDING_ID.test(id) || f === id) continue;
      try {
        const file = join(dir, f);
        const st = statSync(file);
        const head = JSON.parse(firstLine(file)) as Head;
        out.push({id, who: String(head.who), name: String(head.name), startedAt: Number(head.startedAt), endedAt: st.mtimeMs, bytes: st.size, live: live.has(id)});
      } catch {
        // half-written or not ours
      }
    }
    return out.sort((a, b) => b.startedAt - a.startedAt);
  }

  read(id: string): Replay | null {
    const dir = this.dir();
    if (!dir || !RECORDING_ID.test(id)) return null;
    try {
      const [first, ...rest] = readFileSync(join(dir, `${id}.jsonl`), 'utf8').split('\n');
      const head = JSON.parse(first) as Head;
      const steps: Replay['steps'] = [];
      for (const l of rest) {
        if (!l) continue;
        try {
          const [at, data] = JSON.parse(l) as [number, string];
          if (typeof at === 'number' && typeof data === 'string') steps.push({at, data});
        } catch {
          // the last line of a recording that was cut off
        }
      }
      return {name: String(head.name), startedAt: Number(head.startedAt), steps};
    } catch {
      return null;
    }
  }

  remove(id: string) {
    const dir = this.dir();
    if (!dir || !RECORDING_ID.test(id)) return;
    for (const [who, o] of this.open) if (o.id === id) this.open.delete(who); // a new part starts with the next output
    rmSync(join(dir, `${id}.jsonl`), {force: true});
    this.changed();
  }

  /** Over the total size: the oldest recordings of any room go first. */
  private trim() {
    const root = join(this.home, 'replays');
    const all: Array<{file: string; size: number; id: string}> = [];
    for (const room of readdirSync(root)) {
      if (!isValidRoomId(room)) continue;
      for (const f of readdirSync(join(root, room))) {
        const id = f.replace(/\.jsonl$/, '');
        if (RECORDING_ID.test(id)) all.push({file: join(root, room, f), size: statSync(join(root, room, f)).size, id});
      }
    }
    const live = new Set([...this.open.values()].map(o => o.file));
    let total = all.reduce((n, x) => n + x.size, 0) + this.limits.part; // room for the part that just started
    for (const x of all.sort((a, b) => a.id.localeCompare(b.id))) {
      if (total <= this.limits.total) return;
      if (live.has(x.file)) continue;
      rmSync(x.file, {force: true});
      total -= x.size;
    }
  }
}
