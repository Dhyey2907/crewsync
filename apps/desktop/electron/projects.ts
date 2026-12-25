// Several projects at once.
//
// Each open project is its own CrewSync program with its own window, terminals, room connection and file
// sharing. That is the safest shape: nothing in one project can stop, slow down or mix up the terminals and
// AIs of another, and a crash takes one project down, not all. The programs find each other through small
// files in the person's CrewSync folder and talk over a local pipe (never the network), so the top bar can
// list the others with their unread counts and bring one to the front.
import {createHash, randomBytes} from 'node:crypto';
import {existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, watch, writeFileSync, type FSWatcher} from 'node:fs';
import {connect, createServer, type Server} from 'node:net';
import {tmpdir} from 'node:os';
import {basename, join, resolve} from 'node:path';
import {readCapture, type Capture} from './capture-note';
import {cleanSummary, emptySummary, type Summary} from './summary';

export type OpenProject = {key: string; dir: string; here: boolean; visible: boolean; startedAt: number; summary: Summary};
export type ProjectsView = {
  open: OpenProject[];
  recent: Array<{dir: string; name: string}>;
  /** Dollars this person's AIs used today in their other projects, so the daily limit counts all of them. */
  spentElsewhere: number;
};
export type Entry = {pid: number; dir: string; pipe: string; token: string; startedAt: number; visible: boolean; summary: Summary};
export type Command = {cmd: 'ping'} | {cmd: 'show'} | {cmd: 'quit'} | {cmd: 'link'; link: string} | {cmd: 'capture'; capture: Capture};

/** The same folder always gets the same key, however its path was typed. */
export const projectKey = (dir: string) => createHash('sha1').update(process.platform === 'win32' ? resolve(dir).toLowerCase() : resolve(dir)).digest('hex').slice(0, 12);

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};
const RECENT = 40;

/** Say something to another open CrewSync. False when nobody answers there. */
export function sendTo(e: Entry, command: Command): Promise<boolean> {
  return new Promise(done => {
    const socket = connect(e.pipe);
    let answer = '';
    socket.setTimeout(3000, () => socket.destroy());
    socket.on('connect', () => socket.write(JSON.stringify({token: e.token, ...command}) + '\n'));
    socket.on('data', d => (answer += d));
    socket.on('error', () => socket.destroy());
    socket.on('close', () => done(answer.startsWith('ok')));
  });
}

/** Every project whose program is still running. */
export function readOpen(home: string, before = new Map<string, Entry>()): Entry[] {
  const folder = join(home, 'open-projects');
  const out: Entry[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(folder);
  } catch {
    // nothing open
  }
  for (const n of names) {
    const key = n.match(/^([0-9a-f]{12})\.json$/)?.[1];
    if (!key) continue;
    try {
      const e = JSON.parse(readFileSync(join(folder, n), 'utf8')) as Entry;
      const summary = cleanSummary(e.summary);
      if (!summary || typeof e.dir !== 'string' || typeof e.pipe !== 'string' || projectKey(e.dir) !== key) continue;
      if (alive(e.pid)) out.push({...e, summary});
      else rmSync(join(folder, n), {force: true});
    } catch {
      // being written right now: keep what we knew
      const old = before.get(key);
      if (old) out.push(old);
    }
  }
  return out.sort((a, b) => a.startedAt - b.startedAt);
}

export class OpenProjects {
  readonly key: string;
  private folder: string;
  private me: Entry;
  private server: Server | null = null;
  private watcher: FSWatcher | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private check: ReturnType<typeof setInterval> | null = null;
  private others = new Map<string, Entry>();
  private silent = new Map<string, number>();
  private closed = false;

  constructor(
    private home: string,
    private dir: string,
    private onCommand: (c: Command) => void,
    private changed: () => void,
  ) {
    this.key = projectKey(dir);
    this.folder = join(home, 'open-projects');
    const id = `crewsync-${this.key}-${process.pid}-${randomBytes(4).toString('hex')}`;
    this.me = {
      pid: process.pid,
      dir: resolve(dir),
      pipe: process.platform === 'win32' ? `\\\\.\\pipe\\${id}` : join(tmpdir(), `${id}.sock`),
      token: randomBytes(24).toString('hex'),
      startedAt: Date.now(),
      visible: true,
      summary: emptySummary(basename(resolve(dir))),
    };
  }

  start() {
    mkdirSync(this.folder, {recursive: true});
    this.server = createServer(socket => {
      let text = '';
      socket.setEncoding('utf8');
      socket.setTimeout(3000, () => socket.destroy());
      socket.on('error', () => socket.destroy());
      socket.on('data', d => {
        text += d;
        if (text.length > 8000) return socket.destroy();
        if (!text.includes('\n')) return;
        const c = this.parse(text.slice(0, text.indexOf('\n')));
        socket.end(c ? 'ok\n' : 'no\n');
        if (c && c.cmd !== 'ping') this.onCommand(c);
      });
    });
    this.server.on('error', () => undefined);
    this.server.listen(this.me.pipe);
    this.write();
    this.remember();
    this.read();
    this.watcher = watch(this.folder, () => this.soon());
    this.watcher.on('error', () => this.watcher?.close());
    // A program that was stopped hard leaves its file behind; look now and then.
    void this.prune();
    this.check = setInterval(() => void this.prune(), 5000);
  }

  stop() {
    if (this.closed) return;
    this.closed = true;
    if (this.check) clearInterval(this.check);
    if (this.timer) clearTimeout(this.timer);
    this.watcher?.close();
    this.server?.close();
    rmSync(join(this.folder, `${this.key}.json`), {force: true});
  }

  /** Only another CrewSync of this person can read the token, so only it can send commands. */
  private parse(line: string): Command | null {
    try {
      const m = JSON.parse(line) as {token?: string; cmd?: string; link?: string; capture?: unknown};
      if (m.token !== this.me.token) return null;
      if (m.cmd === 'ping' || m.cmd === 'show' || m.cmd === 'quit') return {cmd: m.cmd};
      if (m.cmd === 'link' && typeof m.link === 'string') return {cmd: 'link', link: m.link};
      const capture = m.cmd === 'capture' ? readCapture(m.capture) : null;
      if (capture) return {cmd: 'capture', capture};
    } catch {
      // not a command
    }
    return null;
  }

  send(key: string, command: Command): Promise<boolean> {
    if (key === this.key) {
      this.onCommand(command);
      return Promise.resolve(true);
    }
    this.read();
    const e = this.others.get(key);
    return e ? sendTo(e, command) : Promise.resolve(false);
  }

  /**
   * Drop projects that no longer answer. After a crash or a power cut their file is still there, and its
   * process number can belong to another program by now.
   */
  private async prune() {
    for (const [key, e] of [...this.others]) {
      if (await sendTo(e, {cmd: 'ping'})) this.silent.delete(key);
      else {
        const times = (this.silent.get(key) ?? 0) + 1;
        this.silent.set(key, times);
        // Once can be a busy moment, twice in a row is gone.
        if (times >= 2 && this.others.get(key)?.token === e.token) rmSync(join(this.folder, `${key}.json`), {force: true});
      }
    }
    this.soon();
  }

  update(change: {summary?: Summary; visible?: boolean}) {
    const before = JSON.stringify(this.me);
    Object.assign(this.me, change);
    if (JSON.stringify(this.me) !== before) this.write();
  }

  private write() {
    if (this.closed) return;
    const file = join(this.folder, `${this.key}.json`);
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify(this.me));
      renameSync(tmp, file);
    } catch {
      // Another window was reading it just then; the next change writes it again.
      rmSync(tmp, {force: true});
      setTimeout(() => this.write(), 300);
    }
  }

  private soon() {
    if (this.timer || this.closed) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const before = JSON.stringify([...this.others]);
      this.read();
      if (JSON.stringify([...this.others]) !== before) this.changed();
    }, 150);
  }

  private read() {
    this.others = new Map(readOpen(this.home, this.others).map(e => [projectKey(e.dir), e]));
    this.others.delete(this.key);
  }

  othersOpen() {
    this.read();
    return [...this.others.keys()];
  }

  view(): OpenProject[] {
    const one = (key: string, e: Entry): OpenProject => ({key, dir: e.dir, here: key === this.key, visible: e.visible, startedAt: e.startedAt, summary: e.summary});
    return [one(this.key, this.me), ...[...this.others].map(([k, e]) => one(k, e)).sort((a, b) => a.startedAt - b.startedAt)];
  }

  /** One window does the shared jobs (the tray icon, updates): the one that has been open longest. */
  isFirst(): boolean {
    return [...this.others].every(([k, e]) => e.startedAt > this.me.startedAt || (e.startedAt === this.me.startedAt && k > this.key));
  }

  isOpen(dir: string): string | null {
    this.read();
    const key = projectKey(dir);
    return key === this.key || this.others.has(key) ? key : null;
  }

  // ---- projects opened before ----

  private recentFile() {
    return join(this.home, 'recent-projects.json');
  }
  private allRecent(): string[] {
    try {
      const l = JSON.parse(readFileSync(this.recentFile(), 'utf8')) as unknown;
      return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  }
  private remember() {
    const list = [this.me.dir, ...this.allRecent().filter(d => projectKey(d) !== this.key)].slice(0, RECENT);
    writeFileSync(this.recentFile(), JSON.stringify(list, null, 2));
  }
  /** Opened before, still there, and not open now. */
  recent() {
    const open = new Set(this.view().map(p => p.key));
    return this.allRecent()
      .filter(d => !open.has(projectKey(d)) && existsSync(d))
      .map(dir => ({dir, name: basename(dir)}));
  }

  // ---- what the person's AIs spent today, over all projects ----

  private spendDir() {
    return join(this.home, 'spent-today');
  }
  saveSpent(total: number, day = new Date().toDateString()) {
    mkdirSync(this.spendDir(), {recursive: true});
    writeFileSync(join(this.spendDir(), `${this.key}.json`), JSON.stringify({day, total}));
  }
  spentElsewhere(day = new Date().toDateString()): number {
    let sum = 0;
    try {
      for (const f of readdirSync(this.spendDir())) {
        if (f === `${this.key}.json`) continue;
        const s = JSON.parse(readFileSync(join(this.spendDir(), f), 'utf8')) as {day: string; total: number};
        if (s.day === day && Number.isFinite(s.total) && s.total > 0) sum += s.total;
      }
    } catch {
      // nothing spent, or a file being written: the next look has it
    }
    return sum;
  }
}
