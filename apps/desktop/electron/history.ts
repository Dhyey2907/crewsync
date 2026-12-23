// Older versions of every project file, on this laptop only and outside the project, whoever changed it:
// the editor, an AI, a teammate or another program. Files CrewSync never shares (.env, keys, .gitignore)
// are not kept here either.
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, watch, writeFileSync, type FSWatcher} from 'node:fs';
import {join, sep} from 'node:path';
import {gunzipSync, gzipSync} from 'node:zlib';
import {isSafeSharedPath, looksSecret} from '@crewsync/shared';

export type Version = {at: number; since: number; hash: string; size: number};
export type HistoryFile = {path: string; versions: number; at: number; isGone: boolean};

export const KEEP_PER_FILE = 50;
const KEEP_DAYS = 60;
const MAX_FILE = 1_000_000;
const MAX_TOTAL = 200_000_000;
/** Saves close together count as one version, so typing with autosave doesn't fill the list. */
export const ONE_EDIT = 2 * 60_000;

export class FileHistory {
  private index: Record<string, Version[]> = {};
  private watcher: FSWatcher | null = null;
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private run = 0;

  constructor(
    private project: string,
    private store: string,
    private isKept: (path: string) => boolean,
    private changed: () => void = () => undefined,
    private now: () => number = Date.now,
  ) {
    try {
      this.index = JSON.parse(readFileSync(join(store, 'index.json'), 'utf8')) as Record<string, Version[]>;
    } catch {
      // nothing kept yet
    }
  }

  get isOn() {
    return !!this.watcher;
  }

  /** `files`: the project's files now. Their versions are the starting point, taken a few at a time. */
  start(files: string[]) {
    if (this.watcher) return;
    mkdirSync(join(this.store, 'versions'), {recursive: true});
    this.watcher = watch(this.project, {recursive: true}, (_e, name) => {
      if (!name) return;
      const path = name.toString().split(sep).join('/');
      if (/^(\.git|\.crewsync)\/|(^|\/)node_modules\//.test(path)) return;
      clearTimeout(this.timers.get(path));
      this.timers.set(
        path,
        setTimeout(() => {
          this.timers.delete(path);
          if (this.keep(path)) this.save();
        }, 600),
      );
    });
    this.watcher.on('error', () => this.stop());
    const run = ++this.run;
    const next = (i: number) => {
      if (run !== this.run) return;
      for (const path of files.slice(i, i + 25)) this.keep(path);
      if (i + 25 < files.length) setTimeout(() => next(i + 25), 30);
      else {
        this.tidy();
        this.save();
      }
    };
    next(0);
  }

  stop() {
    this.run++;
    this.watcher?.close();
    this.watcher = null;
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }

  /** Forget every version kept for this project. */
  clear() {
    this.index = {};
    rmSync(join(this.store, 'versions'), {recursive: true, force: true});
    mkdirSync(join(this.store, 'versions'), {recursive: true});
    this.save();
  }

  /** Keep the file as it is now, if that is news. */
  keep(path: string): boolean {
    if (!isSafeSharedPath(path) || !this.isKept(path)) return false;
    let data: Buffer;
    try {
      const st = statSync(join(this.project, path));
      if (!st.isFile() || st.size > MAX_FILE) return false;
      data = readFileSync(join(this.project, path));
    } catch {
      return false; // deleted: what was kept stays
    }
    if (!data.includes(0) && looksSecret(data.toString('utf8'))) return false;
    const hash = createHash('sha256').update(data).digest('hex');
    const list = (this.index[path] ??= []);
    const last = list.at(-1);
    if (last?.hash === hash) return false;
    const blob = this.blob(hash);
    if (!existsSync(blob)) writeFileSync(blob, gzipSync(data));
    const at = this.now();
    // The first version (how the file was before) is never swallowed by the next one.
    if (last && list.length > 1 && at - last.since < ONE_EDIT) list[list.length - 1] = {at, since: last.since, hash, size: data.length};
    else list.push({at, since: at, hash, size: data.length});
    if (list.length > KEEP_PER_FILE) list.splice(0, list.length - KEEP_PER_FILE);
    return true;
  }

  files(): HistoryFile[] {
    return Object.entries(this.index)
      .filter(([, v]) => v.length)
      .map(([path, v]) => ({path, versions: v.length, at: v.at(-1)!.at, isGone: !existsSync(join(this.project, path))}))
      .sort((a, b) => b.at - a.at);
  }

  /** Newest first. */
  versions(path: string): Version[] {
    return Object.hasOwn(this.index, path) ? [...this.index[path]].reverse() : [];
  }

  read(path: string, hash: string): Buffer | null {
    if (!this.versions(path).some(v => v.hash === hash)) return null;
    try {
      return gunzipSync(readFileSync(this.blob(hash)));
    } catch {
      return null;
    }
  }

  private blob(hash: string) {
    return join(this.store, 'versions', hash);
  }

  private save() {
    const tmp = join(this.store, 'index.json.tmp');
    try {
      writeFileSync(tmp, JSON.stringify(this.index));
      renameSync(tmp, join(this.store, 'index.json'));
    } catch {
      // the next change writes it again
    }
    this.changed();
  }

  /** Old versions go, but never the newest one of a file; then whatever nothing points to. */
  private tidy() {
    const old = this.now() - KEEP_DAYS * 86_400_000;
    for (const [path, list] of Object.entries(this.index)) this.index[path] = list.filter((v, i) => i === list.length - 1 || v.at > old);
    const all = Object.values(this.index).flatMap(l => l.slice(0, -1).map(v => ({l, v}))).sort((a, b) => a.v.at - b.v.at);
    let total = Object.values(this.index).flat().reduce((n, v) => n + v.size, 0);
    for (const {l, v} of all) {
      if (total <= MAX_TOTAL) break;
      l.splice(l.indexOf(v), 1);
      total -= v.size;
    }
    const used = new Set(Object.values(this.index).flat().map(v => v.hash));
    for (const f of readdirSync(join(this.store, 'versions'))) if (!used.has(f)) rmSync(join(this.store, 'versions', f), {force: true});
  }
}
