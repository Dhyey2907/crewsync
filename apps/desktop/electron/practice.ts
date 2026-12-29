// Practice mode: the AI works on a copy of the project. Nothing in the real project changes until the person
// accepts a file. The copy has no room, so nothing it does is shared, and no secrets, so it can't leak any.
import {createHash} from 'node:crypto';
import {copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {createTwoFilesPatch} from 'diff';

export type PracticeChange = {path: string; kind: 'new' | 'changed' | 'gone'; clash: boolean}; // clash: the real file changed meanwhile
export type PracticeView = {on: boolean; since?: number; folder?: string; changes: PracticeChange[]};
type Base = {since: number; files: Record<string, string>};

const MOST_FILES = 5000;
const MOST_BYTES = 300_000_000;
const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const read = (f: string) => {
  try {
    return readFileSync(f);
  } catch {
    return null;
  }
};

export class Practice {
  constructor(
    private root: string,
    /** Its own folder, holding the copy in `project` and what it started from in `base.json`. */
    private dir: string,
    /** The files of a folder that may be copied: no secrets, nothing from .gitignore. */
    private list: (root: string, most: number) => string[],
    /** Puts files into the real project (null: remove), after keeping what was there. */
    private put: (files: Array<{path: string; data: Buffer | null}>) => void,
  ) {}

  get folder() {
    return join(this.dir, 'project');
  }
  private base(): Base | null {
    try {
      return JSON.parse(readFileSync(join(this.dir, 'base.json'), 'utf8')) as Base;
    } catch {
      return null;
    }
  }
  private saveBase(b: Base) {
    writeFileSync(join(this.dir, 'base.json'), JSON.stringify(b));
  }

  start(): {ok: true} | {ok: false; error: string} {
    if (this.base()) return {ok: true};
    const files = this.list(this.root, MOST_FILES + 1);
    if (files.length > MOST_FILES) return {ok: false, error: `This project has more than ${MOST_FILES} files, too many to copy`};
    let bytes = 0;
    for (const f of files) bytes += statSync(join(this.root, f), {throwIfNoEntry: false})?.size ?? 0;
    if (bytes > MOST_BYTES) return {ok: false, error: 'This project is over 300 MB, too big to copy'};
    try {
      rmSync(this.dir, {recursive: true, force: true});
      mkdirSync(this.folder, {recursive: true});
      const base: Base = {since: Date.now(), files: {}};
      for (const f of files) {
        const to = join(this.folder, f);
        mkdirSync(dirname(to), {recursive: true});
        try {
          copyFileSync(join(this.root, f), to);
        } catch {
          continue; // gone since the list was made
        }
        base.files[f] = hash(readFileSync(to));
      }
      this.saveBase(base);
      return {ok: true};
    } catch (e) {
      const inUse = /^(EPERM|EBUSY|ENOTEMPTY)$/.test((e as NodeJS.ErrnoException).code ?? '');
      return {ok: false, error: inUse ? 'The last copy is still open in a terminal or program. Close it, then try again.' : `The copy could not be made: ${(e as Error).message}`};
    }
  }

  view(): PracticeView {
    const base = this.base();
    if (!base) return {on: false, changes: []};
    const changes: PracticeChange[] = [];
    const now = new Set(this.list(this.folder, MOST_FILES * 2));
    const clash = (path: string) => {
      const real = read(join(this.root, path));
      return (real ? hash(real) : undefined) !== base.files[path];
    };
    for (const path of now) {
      const mine = read(join(this.folder, path));
      if (!mine || hash(mine) === base.files[path]) continue;
      changes.push({path, kind: base.files[path] ? 'changed' : 'new', clash: clash(path)});
    }
    for (const path of Object.keys(base.files)) if (!now.has(path) && !existsSync(join(this.folder, path))) changes.push({path, kind: 'gone', clash: clash(path)});
    return {on: true, since: base.since, folder: this.folder, changes: changes.sort((a, b) => a.path.localeCompare(b.path))};
  }

  /** What accepting this file would change in the real project. Null: not text. */
  patch(path: string): string | null {
    if (!this.view().changes.some(c => c.path === path)) return null;
    const [a, b] = [read(join(this.root, path)), read(join(this.folder, path))];
    if (a?.includes(0) || b?.includes(0)) return null;
    return createTwoFilesPatch('your project', 'practice', a?.toString('utf8') ?? '', b?.toString('utf8') ?? '', '', '', {context: 3});
  }

  /** Takes these files over. What the project had is kept first, so it can be undone. */
  accept(paths: string[]): number {
    const base = this.base();
    const files = this.view().changes.filter(c => paths.includes(c.path)).map(c => ({path: c.path, data: c.kind === 'gone' ? null : read(join(this.folder, c.path))}));
    if (!base || !files.length) return 0;
    this.put(files);
    for (const f of files) {
      if (f.data) base.files[f.path] = hash(f.data);
      else delete base.files[f.path];
    }
    this.saveBase(base);
    return files.length;
  }

  /** Throws the copy away. A program that was just closed in it can hold the folder for a moment, so it tries for a while. */
  async stop(patience = 6000) {
    for (const end = Date.now() + patience; ; await new Promise(r => setTimeout(r, 200))) {
      try {
        return rmSync(this.dir, {recursive: true, force: true});
      } catch (e) {
        if (Date.now() > end) throw e;
      }
    }
  }
}
