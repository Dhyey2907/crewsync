// The time machine: small snapshots of the project on this laptop, so the person can look at how it was at
// a moment in "What's happening" and come back.
//
// - Everything stays in .crewsync/time. .git is never touched, and ignored files, .env and key files, files
//   that look like they hold a key, and files over 2 MB are never in a snapshot (so going back leaves them
//   exactly as they are).
// - The present is saved before anything is written. A file whose present version isn't in that snapshot is
//   never overwritten or removed.
// - While looking back, file sharing is stopped (see syncFiles in main.ts), so nothing old goes to the crew.
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, watch, writeFileSync, type FSWatcher} from 'node:fs';
import {readdir, readFile, stat, writeFile} from 'node:fs/promises';
import {dirname, join, sep} from 'node:path';
import {gunzipSync, gzipSync} from 'node:zlib';
import ignore, {type Ignore} from 'ignore';
import {looksSecret, safeEntry} from '@crewsync/shared';
import {BRAIN_FILE} from './brain';
import {ALWAYS_SKIPPED_DIRS, SECRET_FILE, type FileSync} from './files';
import {privateDir} from '../../../packages/claude-plugin/hooks/private-dir.mjs';

const MAX_FILE = 2_000_000;

type Snapshot = {
  id: string;
  /** When the project last changed before this was taken. */
  changedAt: number;
  files: Record<string, string>;
  /** Files that were there but aren't kept (secret, too big), so nobody concludes they didn't exist. */
  skipped: string[];
};

type Away = {
  to: number;
  at: number;
  present: string;
  target: string;
  /** What looking back does to each file: from its present version to the old one (null: not there). */
  plan: Array<{path: string; now: string | null; then: string | null}>;
};

export type TimeView = {
  on: boolean;
  away: {to: number; at: number; changed: number} | null;
  oldest: number | null;
  snapshots: number;
  bytes: number;
  limit: number;
  problem: string | null;
};
export type TimeResult = {ok: boolean; error?: string; changed?: number; left?: string[]; saved?: number};

const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

export class TimeMachine {
  private watcher: FSWatcher | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastTaken = 0;
  private waitingSince = 0;
  private lastEvent = Date.now();
  private busy: Promise<unknown> = Promise.resolve();
  private known = new Map<string, {size: number; mtime: number; hash: string | null}>();
  private problem: string | null = null;

  constructor(
    private project: string,
    private files: () => FileSync,
    /** File sharing has to stop (away) or may go on (back). */
    private awayChanged: () => void,
    private changed: () => void,
    private o = {maxBytes: 200_000_000, maxFiles: 5000, settle: 1000, every: 3000},
  ) {}

  private dir(...p: string[]) {
    return join(privateDir(this.project), 'time', ...p);
  }
  private abs(path: string) {
    return join(this.project, ...path.split('/'));
  }

  /** One thing at a time: a snapshot never runs while files are being put back. */
  private queue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.busy.then(work, work);
    this.busy = next.catch(() => {});
    return next;
  }

  // ---------- turning on and off ----------

  get on() {
    return !!this.watcher;
  }

  start() {
    if (this.watcher) return;
    this.watcher = watch(this.project, {recursive: true}, (_ev, name) => {
      if (!name) return;
      const top = name.toString().split(sep)[0];
      if (top === '.crewsync' || top === '.git' || top === 'node_modules') return;
      this.lastEvent = Date.now();
      this.soon();
    });
    this.watcher.on('error', () => this.stop());
    void this.snapshotNow().catch(() => {});
  }

  stop() {
    this.watcher?.close();
    this.watcher = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private soon() {
    if (this.timer) clearTimeout(this.timer);
    // Shortly after the last change, but with something changing all the time still every now and then.
    this.waitingSince ||= Date.now();
    const settle = Math.min(this.o.settle, Math.max(0, this.waitingSince + 5 * this.o.settle - Date.now()));
    const wait = Math.max(settle, this.lastTaken + this.o.every - Date.now());
    this.timer = setTimeout(() => {
      this.timer = null;
      this.waitingSince = 0;
      void this.snapshotNow().catch(() => {});
    }, wait);
  }

  /** Delete every snapshot (the person switched it off and wants the room back). */
  clear(): Promise<boolean> {
    return this.queue(async () => {
      if (this.away()) return false;
      rmSync(this.dir(), {recursive: true, force: true});
      this.known.clear();
      this.changed();
      return true;
    });
  }

  // ---------- snapshots ----------

  private prepare() {
    mkdirSync(this.dir('blobs'), {recursive: true});
    mkdirSync(this.dir('snaps'), {recursive: true});
    if (!existsSync(this.dir('.gitignore'))) writeFileSync(this.dir('.gitignore'), '*\n');
  }

  private ids(): string[] {
    try {
      return readdirSync(this.dir('snaps')).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort((a, b) => Number(a) - Number(b));
    } catch {
      return [];
    }
  }

  private load(id: string): Snapshot | null {
    try {
      return JSON.parse(readFileSync(this.dir('snaps', `${id}.json`), 'utf8')) as Snapshot;
    } catch {
      return null;
    }
  }

  private blob(hash: string): Buffer {
    const data = gunzipSync(readFileSync(this.dir('blobs', `${hash}.gz`)));
    if (sha256(data) !== hash) throw new Error('a saved copy is damaged');
    return data;
  }

  /** Every file that may be kept, plus the names of those that may not. */
  private async walk(): Promise<{paths: string[]; skipped: string[]}> {
    const paths: string[] = [];
    const skipped: string[] = [];
    const rules: Array<{at: string; ig: Ignore}> = [];
    const add = async (file: string, at: string) => {
      const text = await readFile(file, 'utf8').catch(() => null);
      if (text) rules.push({at, ig: ignore().add(text)});
    };
    await add(join(this.project, '.git', 'info', 'exclude'), '');
    const ignored = (rel: string) =>
      rules.some(r => {
        if (r.at && !rel.startsWith(r.at)) return false;
        try {
          return r.ig.ignores(rel.slice(r.at.length));
        } catch {
          return true; // can't judge it: leave it alone
        }
      });
    const go = async (rel: string): Promise<void> => {
      const ents = await readdir(join(this.project, rel), {withFileTypes: true}).catch(() => []);
      if (ents.some(e => e.name === '.gitignore')) await add(join(this.project, rel, '.gitignore'), rel);
      for (const e of ents) {
        const path = rel + e.name;
        if (e.isDirectory()) {
          // A folder with its own .git is another project (a submodule or a nested clone).
          if (ALWAYS_SKIPPED_DIRS.has(e.name) || ignored(`${path}/`) || existsSync(join(this.project, path, '.git'))) continue;
          await go(`${path}/`);
        } else if (e.isFile() && !ignored(path) && path !== BRAIN_FILE) {
          if (SECRET_FILE.test(path)) skipped.push(path);
          else paths.push(path);
          if (paths.length > this.o.maxFiles) throw new Error(`This project has more than ${this.o.maxFiles} files, too many for the time machine.`);
        }
      }
    };
    await go('');
    return {paths, skipped};
  }

  private async take(force = false): Promise<Snapshot | null> {
    if (!force && this.away()) return null;
    this.prepare();
    const started = Date.now();
    // Windows may report a change a little late. A difference nobody reported yet happened just now.
    const changedAt = this.lastEvent > this.lastTaken ? Math.min(this.lastEvent, started) : started;
    const {paths, skipped} = await this.walk();
    const files: Record<string, string> = {};
    for (const path of paths) {
      const st = await stat(this.abs(path)).catch(() => null);
      if (!st) continue;
      let k = this.known.get(path);
      if (!k || k.size !== st.size || k.mtime !== st.mtimeMs || (k.hash && !existsSync(this.dir('blobs', `${k.hash}.gz`)))) {
        let hash: string | null = null;
        if (st.size <= MAX_FILE) {
          const data = await readFile(this.abs(path)).catch(() => null);
          if (!data) {
            skipped.push(path); // locked by another program right now
            continue;
          }
          const isText = !data.subarray(0, 8000).includes(0);
          if (!isText || !looksSecret(data.toString('utf8'))) {
            hash = sha256(data);
            const blob = this.dir('blobs', `${hash}.gz`);
            if (!existsSync(blob)) await writeFile(blob, gzipSync(data));
          }
        }
        k = {size: st.size, mtime: st.mtimeMs, hash};
        this.known.set(path, k);
      }
      if (k.hash) files[path] = k.hash;
      else skipped.push(path);
    }
    this.lastTaken = started;
    this.problem = null;
    const ids = this.ids();
    const last = ids.length ? this.load(ids[ids.length - 1]) : null;
    if (last && JSON.stringify(Object.entries(last.files).sort()) === JSON.stringify(Object.entries(files).sort())) return last;
    const id = String(Math.max(Date.now(), Number(ids[ids.length - 1] ?? 0) + 1));
    const snap: Snapshot = {id, changedAt, files, skipped};
    writeFileSync(this.dir('snaps', `${id}.json`), JSON.stringify(snap));
    this.prune(id);
    this.changed();
    return snap;
  }

  snapshotNow(): Promise<Snapshot | null> {
    return this.queue(async () => {
      try {
        return await this.take();
      } catch (err) {
        this.problem = (err as Error).message;
        this.changed();
        return null;
      }
    });
  }

  private size(): number {
    const sum = (d: string) => {
      try {
        return readdirSync(this.dir(d)).reduce((n, f) => n + statSync(this.dir(d, f)).size, 0);
      } catch {
        return 0;
      }
    };
    return sum('blobs') + sum('snaps');
  }

  /** Over the limit: the oldest snapshots go, never the newest or the ones a rewind needs. */
  private prune(newest: string) {
    let bytes = this.size();
    if (bytes <= this.o.maxBytes) return;
    const away = this.away();
    const keep = new Set([newest, away?.present, away?.target]);
    const uses = new Map<string, number>();
    const all = this.ids().map(id => this.load(id)).filter((s): s is Snapshot => !!s);
    for (const s of all) for (const h of new Set(Object.values(s.files))) uses.set(h, (uses.get(h) ?? 0) + 1);
    const remove = (file: string) => {
      try {
        bytes -= statSync(file).size;
        rmSync(file, {force: true});
      } catch {
        // gone already
      }
    };
    for (const f of readdirSync(this.dir('blobs'))) if (!uses.has(f.slice(0, -3))) remove(this.dir('blobs', f));
    for (const s of all) {
      if (bytes <= this.o.maxBytes) break;
      if (keep.has(s.id)) continue;
      remove(this.dir('snaps', `${s.id}.json`));
      for (const h of new Set(Object.values(s.files))) {
        const n = uses.get(h)! - 1;
        uses.set(h, n);
        if (!n) remove(this.dir('blobs', `${h}.gz`));
      }
    }
    if (bytes > this.o.maxBytes) this.problem = 'This project is too big for the time machine: only the newest moment fits.';
  }

  // ---------- looking back ----------

  away(): Away | null {
    try {
      return JSON.parse(readFileSync(this.dir('away.json'), 'utf8')) as Away | null;
    } catch {
      return null;
    }
  }

  view(): TimeView {
    const ids = this.ids();
    const away = this.away();
    return {
      on: this.on,
      away: away && {to: away.to, at: away.at, changed: away.plan.length},
      oldest: ids.length ? (this.load(ids[0])?.changedAt ?? null) : null,
      snapshots: ids.length,
      bytes: this.size(),
      limit: this.o.maxBytes,
      problem: this.problem,
    };
  }

  /** The project as it was at a moment: the last snapshot of changes made up to then. */
  private at(moment: number): Snapshot | null {
    // A save reaches the room's log and this watcher at slightly different times, hence the second.
    for (const id of this.ids().reverse()) {
      const s = this.load(id);
      if (s && s.changedAt <= moment + 1000) return s;
    }
    return null;
  }

  private now(path: string): string | null | undefined {
    try {
      if (!statSync(this.abs(path)).isFile()) return undefined; // a folder is in the way
      return sha256(readFileSync(this.abs(path)));
    } catch (err) {
      return (err as NodeJS.ErrnoException).code === 'ENOENT' ? null : undefined;
    }
  }

  /** Removals first (a file may be in the way of a folder, or differ only in capitals), then writes. */
  private put(steps: Array<{path: string; to: string | null}>): string[] {
    const left: string[] = [];
    for (const s of [...steps.filter(x => x.to === null), ...steps.filter(x => x.to !== null)]) {
      try {
        if (s.to === null) rmSync(this.abs(s.path), {force: true});
        else {
          const data = this.blob(s.to);
          mkdirSync(dirname(this.abs(s.path)), {recursive: true});
          writeFileSync(this.abs(s.path), data);
        }
      } catch {
        left.push(s.path); // open in another program
      }
    }
    return left;
  }

  goTo(moment: number): Promise<TimeResult> {
    return this.queue(async () => {
      if (this.away()) return {ok: false, error: 'You are already looking back. Come back to now first.'};
      let present: Snapshot | null;
      try {
        present = await this.take(true); // the present is always saved first
      } catch (err) {
        return {ok: false, error: (err as Error).message};
      }
      const target = this.at(moment);
      if (!target || !present) return {ok: false, error: 'CrewSync has no copy of the project from that moment.'};
      const plan: Away['plan'] = [];
      const left: string[] = [];
      for (const path of new Set([...Object.keys(present.files), ...Object.keys(target.files)])) {
        const now = present.files[path] ?? null;
        const then = target.files[path] ?? null;
        if (now === then || !safeEntry(path)) continue;
        if (then === null && target.skipped.includes(path)) continue; // it was there, just not kept
        // What is on disk has to be exactly what was saved a moment ago (or nothing).
        if (this.now(path) !== now || (then && !existsSync(this.dir('blobs', `${then}.gz`)))) left.push(path);
        else plan.push({path, now, then});
      }
      if (!plan.length) return {ok: false, error: left.length ? `Could not go back: ${left.slice(0, 3).join(', ')} can't be saved first.` : 'Nothing has changed since that moment.'};
      const away: Away = {to: moment, at: Date.now(), present: present.id, target: target.id, plan};
      writeFileSync(this.dir('away.json'), JSON.stringify(away));
      this.awayChanged();
      left.push(...this.put(plan.map(p => ({path: p.path, to: p.then}))));
      this.changed();
      return {ok: true, changed: plan.length, left};
    });
  }

  /**
   * Back to now. Anything changed while looking back is kept in a restore point first. With `keep`, the old
   * version is then written again as a normal change of today, which the crew gets when sharing is on.
   */
  comeBack(keep = false): Promise<TimeResult> {
    return this.queue(async () => {
      const away = this.away();
      if (!away) return {ok: false, error: 'You are not looking back.'};
      const missing = away.plan.find(p => p.now && !existsSync(this.dir('blobs', `${p.now}.gz`)));
      if (missing) return {ok: false, error: `The saved copy of ${missing.path} is missing, so nothing was changed.`};
      // (A file that never got its old version, because it was open elsewhere, still has its present one.)
      const touched = away.plan.filter(p => {
        const h = this.now(p.path);
        return h && h !== p.then && h !== p.now;
      });
      if (touched.length) this.files().savePoint('What you changed while looking back', touched.map(p => p.path));
      const left = this.put(away.plan.filter(p => this.now(p.path) !== p.now).map(p => ({path: p.path, to: p.now})));
      if (left.length) return {ok: false, error: `Could not put back ${left.slice(0, 3).join(', ')}. Close it in other programs and try again.`, left};
      const old = keep ? away.plan.map(p => ({path: p.path, data: p.then ? this.blob(p.then) : null})) : [];
      rmSync(this.dir('away.json'), {force: true});
      this.known.clear();
      this.awayChanged();
      if (keep) this.files().replace(`Before keeping the version from ${new Date(away.to).toLocaleString()}`, old);
      this.lastEvent = Date.now();
      await this.take().catch(() => null);
      this.changed();
      return {ok: true, changed: away.plan.length, saved: touched.length};
    });
  }
}
