// Undo what this person's AI did. The hooks (packages/claude-plugin/hooks/undo.mjs) keep each file's version
// from before a change; here those become turns with an Undo button. Undoing goes through a restore point
// first, and out to the crew like any saved change when file sharing is on.
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {safeEntry} from '@crewsync/shared';
import type {FileSync} from './files';
import {privateDir} from '../../../packages/claude-plugin/hooks/private-dir.mjs';

type Change = {
  id: string;
  at: number;
  turn: {id: string; at: number; text: string};
  files: Array<{path: string; before: string | null; after: string | null}>;
  undone?: Record<string, string>; // path -> restore point with the AI's version
};

export type UndoFile = {
  path: string;
  kind: 'changed' | 'made' | 'deleted';
  /** ready: still as the AI left it. since: changed after that. undone: already taken back. gone: the earlier copy was cleaned up. */
  state: 'ready' | 'since' | 'undone' | 'gone';
};
export type UndoTurn = {id: string; at: number; text: string; files: UndoFile[]; canPutBack: boolean};
export type UndoResult = {ok: boolean; done: number; since: string[]; error?: string};

/** A file a teammate's AI had made and they took back; this laptop still has the copy that was brought in. */
export type Leftover = {path: string; from: string; was: string};

const MAX_TURNS = 30;
/** More files than this deleted at once are asked about, never removed by themselves. */
const ASK_ABOVE = 20;
const MAX_CHANGES = 400;
const MAX_BYTES = 50_000_000;
const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

type Net = {path: string; before: string | null; after: string | null; changes: Change[]; broken: boolean};

export class Undo {
  constructor(
    private project: string,
    private files: () => FileSync,
    /** Tell the crew about files that are gone because their making was undone. */
    private withdraw: (files: Array<{path: string; was: string}>) => void,
  ) {}

  private dir(...p: string[]) {
    return join(privateDir(this.project), 'undo', ...p);
  }

  private changes(): Change[] {
    if (!existsSync(this.dir('changes'))) return [];
    return readdirSync(this.dir('changes'))
      .sort()
      .slice(-MAX_CHANGES)
      .map(f => {
        try {
          const c = JSON.parse(readFileSync(this.dir('changes', f), 'utf8')) as Change;
          c.files = c.files.filter(x => safeEntry(x.path));
          return c;
        } catch {
          return null;
        }
      })
      .filter((c): c is Change => !!c)
      .sort((a, b) => a.at - b.at);
  }

  private save(c: Change) {
    writeFileSync(this.dir('changes', `${c.id}.json`), JSON.stringify(c));
  }

  private now(path: string): string | null {
    try {
      return sha256(readFileSync(join(this.project, ...path.split('/'))));
    } catch {
      return null;
    }
  }

  private blob(hash: string): Buffer | null {
    try {
      return readFileSync(this.dir('blobs', hash));
    } catch {
      return null;
    }
  }

  /** What these changes did to each file, taken together. */
  private net(changes: Change[]): Net[] {
    const out = new Map<string, Net>();
    for (const c of changes) {
      for (const f of c.files) {
        const n = out.get(f.path);
        if (!n) out.set(f.path, {path: f.path, before: f.before, after: f.after, changes: [c], broken: false});
        else {
          // Someone changed it between two of the AI's edits: undoing would take that along.
          if (n.after !== f.before) n.broken = true;
          n.after = f.after;
          n.changes.push(c);
        }
      }
    }
    return [...out.values()];
  }

  private stateOf(n: Net): UndoFile['state'] {
    if (n.changes.every(c => c.undone?.[n.path])) return 'undone';
    if (n.before !== null && !existsSync(this.dir('blobs', n.before))) return 'gone';
    return !n.broken && this.now(n.path) === n.after ? 'ready' : 'since';
  }

  list(): UndoTurn[] {
    const turns = new Map<string, Change[]>();
    for (const c of this.changes()) turns.set(c.turn.id, [...(turns.get(c.turn.id) ?? []), c]);
    return [...turns.values()]
      .map(cs => {
        const net = this.net(cs).filter(n => n.before !== n.after); // made and deleted again: nothing to undo
        const files = net.map(n => ({path: n.path, kind: n.before === null ? ('made' as const) : n.after === null ? ('deleted' as const) : ('changed' as const), state: this.stateOf(n)}));
        return {
          id: cs[0].turn.id,
          at: cs[cs.length - 1].at,
          text: cs[0].turn.text,
          files,
          canPutBack: net.some(n => n.changes.every(c => c.undone?.[n.path]) && this.now(n.path) === n.before),
        };
      })
      .filter(t => t.files.length)
      .sort((a, b) => b.at - a.at)
      .slice(0, MAX_TURNS);
  }

  /**
   * Take back a whole turn. With mode "ask" nothing happens when a file was changed since: the names come
   * back so the person can choose "rest" (leave those files) or "all" (those later changes go too; the
   * restore point has them).
   */
  undoTurn(id: string, mode: 'ask' | 'rest' | 'all'): UndoResult {
    return this.undo(this.changes().filter(c => c.turn.id === id), mode, 'Before undoing what your AI did');
  }

  /** The AI change to this file nearest to a moment in the room, for a teammate's request. */
  find(path: string, at: number): string | null {
    const near = this.changes()
      .filter(c => c.files.some(f => f.path === path && !c.undone?.[path]) && Math.abs(c.at - at) < 60_000)
      .sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at));
    return near[0]?.id ?? null;
  }

  undoOne(id: string, path: string, mode: 'ask' | 'all'): UndoResult {
    const c = this.changes().find(x => x.id === id);
    if (!c) return {ok: false, done: 0, since: [], error: 'CrewSync has no earlier copy of that file.'};
    return this.undo([c], mode, `Before undoing your AI's change to ${path}`, path);
  }

  private undo(changes: Change[], mode: 'ask' | 'rest' | 'all', label: string, only?: string): UndoResult {
    const net = this.net(changes).filter(n => n.before !== n.after && (!only || n.path === only));
    const open = net.map(n => ({n, state: this.stateOf(n)})).filter(x => x.state === 'ready' || x.state === 'since');
    const since = open.filter(x => x.state === 'since').map(x => x.n.path);
    if (!open.length) return {ok: false, done: 0, since: [], error: 'There is nothing left to undo here.'};
    if (since.length && mode === 'ask') return {ok: false, done: 0, since};
    const go = open.filter(x => mode === 'all' || x.state === 'ready').map(x => x.n);
    if (!go.length) return {ok: false, done: 0, since, error: 'Every file was changed since.'};
    // Everything has to be at hand before anything is written.
    const files = go.map(n => ({path: n.path, data: n.before === null ? null : this.blob(n.before)}));
    const gone = files.find((f, i) => !f.data && go[i].before !== null);
    if (gone) return {ok: false, done: 0, since, error: `The earlier copy of ${gone.path} is gone.`};
    const was = go.filter(n => n.before === null).map(n => ({path: n.path, was: this.now(n.path)}));
    let restore: string;
    try {
      restore = this.files().replace(label, files);
    } catch (err) {
      return {ok: false, done: 0, since, error: `Could not write the files: ${(err as Error).message}`};
    }
    for (const n of go) {
      for (const c of n.changes) {
        c.undone = {...c.undone, [n.path]: restore};
        this.save(c);
      }
    }
    const withdrawn = was.filter((w): w is {path: string; was: string} => !!w.was);
    if (withdrawn.length) this.withdraw(withdrawn);
    return {ok: true, done: go.length, since: mode === 'rest' ? since : []};
  }

  /** Changed your mind: put the AI's version back, for the files that are still as the undo left them. */
  putBack(id: string): UndoResult {
    const net = this.net(this.changes().filter(c => c.turn.id === id)).filter(n => n.before !== n.after && n.changes.every(c => c.undone?.[n.path]));
    const go = net.filter(n => this.now(n.path) === n.before);
    const since = net.filter(n => !go.includes(n)).map(n => n.path);
    const files = go.flatMap(n => {
      const saved = this.files().savedIn(n.changes[0].undone![n.path], n.path);
      return saved === undefined ? [] : [{path: n.path, data: saved}];
    });
    if (!files.length) return {ok: false, done: 0, since, error: 'There is nothing to put back.'};
    this.files().replace("Before putting your AI's change back", files);
    for (const n of go.filter(g => files.some(f => f.path === g.path))) {
      for (const c of n.changes) {
        delete c.undone![n.path];
        this.save(c);
      }
    }
    return {ok: true, done: files.length, since};
  }

  // ---------- files a teammate took back ----------

  leftovers(): Leftover[] {
    try {
      const all = JSON.parse(readFileSync(this.dir('leftovers.json'), 'utf8')) as Leftover[];
      return all.filter(l => this.now(l.path) === l.was); // changed here since, or gone already: nothing to ask
    } catch {
      return [];
    }
  }

  /** A teammate deleted these files, or undid their making. Only an untouched copy of exactly that version counts. */
  withdrawn(from: string, files: unknown) {
    if (!Array.isArray(files) || !existsSync(privateDir(this.project))) return;
    const ok = files.slice(0, 200).filter((f): f is {path: string; was: string} => {
      const x = f as {path?: unknown; was?: unknown} | null;
      return typeof x?.path === 'string' && safeEntry(x.path) === x.path && typeof x.was === 'string' && /^[0-9a-f]{64}$/.test(x.was);
    });
    for (const f of ok) this.files().forget(from, f.path, f.was);
    const mine = ok.filter(f => !this.files().neverShared(f.path) && this.now(f.path) === f.was && !this.files().isKept(f.path, f.was)).map(f => ({path: f.path, was: f.was, from}));
    if (!mine.length) return;
    // Many at once may be a slip or another branch: then it is asked, also when changes come in by themselves.
    if (this.files().view().auto && mine.length <= ASK_ABOVE) this.files().removeTheirs(`Before removing ${mine.length === 1 ? mine[0].path : `${mine.length} files`} a teammate deleted`, mine);
    else this.saveLeftovers([...this.leftovers().filter(l => !mine.some(m => m.path === l.path)), ...mine]);
  }

  answerLeftover(path: string, remove: boolean) {
    const all = this.leftovers();
    const go = path === '*' ? all : all.filter(l => l.path === path);
    if (remove && go.length) this.files().removeTheirs(`Before removing ${go.length === 1 ? go[0].path : `${go.length} files`} a teammate deleted`, go);
    else for (const l of go) this.files().keep(l.path, l.was);
    this.saveLeftovers(all.filter(l => !go.includes(l)));
  }

  private saveLeftovers(all: Leftover[]) {
    this.tidyDir();
    writeFileSync(this.dir('leftovers.json'), JSON.stringify(all));
  }

  // ---------- keeping it small ----------

  private tidyDir() {
    mkdirSync(this.dir(), {recursive: true});
    writeFileSync(this.dir('.gitignore'), '*\n');
  }

  /** Oldest changes go first once there are too many or they take too much room; copies nobody needs go too. */
  prune() {
    if (!existsSync(this.dir('blobs'))) return;
    const size = new Map(readdirSync(this.dir('blobs')).map(h => [h, statSync(this.dir('blobs', h)).size]));
    const all = readdirSync(this.dir('changes')).sort();
    const drop = all.slice(0, Math.max(0, all.length - MAX_CHANGES));
    const changes = this.changes();
    const needed = () => new Set(changes.flatMap(c => c.files.map(f => f.before)).filter((h): h is string => !!h));
    const bytes = () => [...needed()].reduce((n, h) => n + (size.get(h) ?? 0), 0);
    while (changes.length > 1 && bytes() > MAX_BYTES) drop.push(`${changes.shift()!.id}.json`);
    for (const f of drop) rmSync(this.dir('changes', f), {force: true});
    const keep = needed();
    const old = Date.now() - 3_600_000; // a change being made right now has a copy but no record yet
    for (const h of size.keys()) if (!keep.has(h) && statSync(this.dir('blobs', h)).mtimeMs < old) rmSync(this.dir('blobs', h), {force: true});
    for (const d of ['pending', 'turns']) for (const f of readdirSync(this.dir(d))) if (statSync(this.dir(d, f)).mtimeMs < Date.now() - 7 * 86_400_000) rmSync(this.dir(d, f), {force: true});
  }
}
