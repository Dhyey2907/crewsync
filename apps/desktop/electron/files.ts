// File sharing between laptops, without Git.
//
// - Watches the project folder. When a shared file is saved, its new version is sent to the room
//   (through the relay, which only passes it on).
// - Never shares: .crewsync/, .git/, node_modules/, .env files, key files, anything in .gitignore,
//   files over 2 MB, and files whose text looks like it holds a key or password.
// - Incoming versions wait in an inbox until brought in (or come in by themselves when automatic
//   mode is on). A file changed on both sides since the last common version is a conflict: it never
//   comes in by itself, the person picks.
// - Before anything is overwritten, the current versions are copied to a restore point.
import {createHash, randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, watch, writeFileSync, type FSWatcher} from 'node:fs';
import {dirname, join, relative, sep} from 'node:path';
import {createTwoFilesPatch} from 'diff';
import ignore, {type Ignore} from 'ignore';
import {
  FILE_CHUNK_BYTES,
  FILE_SIZE_LIMIT,
  isSafeSharedPath,
  looksSecret,
  type FileEntry,
  type PeerPayload,
} from '@crewsync/shared';

export type InboxEntry = {
  id: string;
  path: string;
  from: string; // member id
  hash: string;
  prevHash: string | null;
  size: number;
  reason: 'changed' | 'catch-up';
  status: 'ready' | 'conflict';
  at: number;
};

export type RestorePoint = {id: string; at: number; label: string; files: Array<{path: string; existed: boolean}>};

export type FilesView = {
  enabled: boolean;
  auto: boolean;
  shared: number;
  inbox: InboxEntry[];
  heldBack: Array<{path: string; why: string}>;
  restorePoints: RestorePoint[];
};

// base: the last version this laptop had of each file (to spot real edits and not echo what came in).
// common: the last version both sides had (to tell a clean update from a conflict).
type SyncState = {base: Record<string, string>; common: Record<string, string>; auto: boolean; inbox: InboxEntry[]};

// .gemini holds CrewSync's Gemini settings, with paths that only make sense on this laptop.
export const ALWAYS_SKIPPED_DIRS = new Set(['.git', 'node_modules', '.crewsync', '.gemini']);
export const SECRET_FILE = /(^|\/)(\.env(\..*)?|id_rsa[^/]*|id_ed25519[^/]*|[^/]+\.(pem|key|p12|pfx|keystore|jks))$/i;

/** CrewSync's own copy of the project brain (electron/brain.ts); each laptop keeps its own. */
const BRAIN_FILE = '.claude/rules/crewsync-brain.md';

const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const isText = (b: Buffer) => !b.subarray(0, 8000).includes(0);

export class FileSync {
  private state: SyncState;
  private watcher: FSWatcher | null = null;
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private partial = new Map<string, {parts: string[]; got: number}>();
  private gitignore: Ignore = ignore();
  private held = new Map<string, string>();
  enabled = false;
  /** Keep a copy of the last version both sides had of each text file (the merge helper needs it). */
  static keepCommon = true;
  /** Told about every changed version that arrives, with the version before it (for AI reviews). */
  static onReceived: ((from: string, path: string, before: string | null, after: string) => void) | null = null;

  constructor(
    private project: string,
    /** Send a message to the room (to one person when `to` is set). */
    private send: (payload: PeerPayload, to?: string) => void,
    /** Something changed that the window should show. */
    private changed: () => void,
    /** One line for the room's live feed. */
    private activity: (text: string) => void,
  ) {
    this.state = this.loadState();
  }

  // ---------- files on disk ----------

  private dir(...p: string[]) {
    return join(this.project, '.crewsync', ...p);
  }
  private abs(path: string) {
    return join(this.project, ...path.split('/'));
  }
  private loadState(): SyncState {
    try {
      const s = JSON.parse(readFileSync(this.dir('sync.json'), 'utf8')) as Partial<SyncState>;
      return {base: s.base ?? {}, common: s.common ?? {}, auto: !!s.auto, inbox: s.inbox ?? []};
    } catch {
      return {base: {}, common: {}, auto: false, inbox: []};
    }
  }
  private saveState() {
    mkdirSync(this.dir(), {recursive: true});
    writeFileSync(this.dir('sync.json'), JSON.stringify(this.state, null, 2));
  }
  private loadGitignore() {
    this.gitignore = ignore();
    const f = join(this.project, '.gitignore');
    if (existsSync(f)) this.gitignore.add(readFileSync(f, 'utf8'));
  }

  /** Why this path is never shared, or null if it may be. Checks names only. */
  private skipReason(path: string): string | null {
    const parts = path.split('/');
    if (parts.some(p => ALWAYS_SKIPPED_DIRS.has(p))) return 'skipped folder';
    if (path === BRAIN_FILE) return 'kept by CrewSync';
    if (SECRET_FILE.test(path)) return 'secret file (.env or key)';
    try {
      if (this.gitignore.ignores(path)) return 'in .gitignore';
    } catch {
      // an odd path the matcher can't take: share nothing we can't judge
      return 'in .gitignore';
    }
    return null;
  }

  /** Reads a file and decides whether it can be shared. */
  private read(path: string): {data: Buffer; hash: string} | {why: string} | null {
    const reason = this.skipReason(path);
    if (reason) return {why: reason};
    const file = this.abs(path);
    let st;
    try {
      st = statSync(file);
    } catch {
      return null; // gone
    }
    if (!st.isFile()) return null;
    if (st.size > FILE_SIZE_LIMIT) return {why: 'over 2 MB'};
    const data = readFileSync(file);
    if (isText(data)) {
      const secret = looksSecret(data.toString('utf8'));
      if (secret) return {why: `looks like it contains ${secret}`};
    }
    return {data, hash: sha256(data)};
  }

  private walk(dir = this.project, out: string[] = []): string[] {
    for (const ent of readdirSync(dir, {withFileTypes: true})) {
      if (ent.isDirectory()) {
        if (ALWAYS_SKIPPED_DIRS.has(ent.name)) continue;
        const rel = relative(this.project, join(dir, ent.name)).split(sep).join('/');
        if (this.gitignore.ignores(rel + '/')) {
          this.held.set(rel + '/', 'in .gitignore');
          continue;
        }
        this.walk(join(dir, ent.name), out);
      } else if (ent.isFile()) {
        out.push(relative(this.project, join(dir, ent.name)).split(sep).join('/'));
      }
    }
    return out;
  }

  // ---------- turning on and off ----------

  start() {
    if (this.enabled) return;
    this.enabled = true;
    this.loadGitignore();
    this.held.clear();
    // Whatever is on disk now is the starting point: nothing is sent just for turning sharing on.
    for (const path of this.walk()) {
      const r = this.read(path);
      if (!r) continue;
      if ('why' in r) this.held.set(path, r.why);
      else {
        this.state.base[path] ??= r.hash;
        this.state.common[path] ??= r.hash;
        if (this.state.common[path] === r.hash) this.saveCommon(r.hash, r.data);
      }
    }
    this.cleanCommon();
    this.saveState();
    this.watcher = watch(this.project, {recursive: true}, (_ev, name) => {
      if (!name) return;
      const path = name.toString().split(sep).join('/');
      if (path === '.gitignore') this.loadGitignore();
      clearTimeout(this.timers.get(path));
      this.timers.set(path, setTimeout(() => this.onLocalChange(path), 700));
    });
    this.changed();
  }

  stop() {
    this.enabled = false;
    this.watcher?.close();
    this.watcher = null;
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    this.partial.clear();
    this.changed();
  }

  setAuto(on: boolean) {
    this.state.auto = on;
    this.saveState();
    if (on) this.bringIn(this.state.inbox.filter(e => e.status === 'ready').map(e => e.id));
    this.changed();
  }

  /** Ask everyone what they have (on connect, or when sharing is turned on). */
  connected() {
    if (this.enabled) this.send({kind: 'manifest_request'});
  }

  // ---------- your changes going out ----------

  private onLocalChange(path: string) {
    this.timers.delete(path);
    if (!this.enabled || path.startsWith('.crewsync/') || path === '.crewsync') return;
    const r = this.read(path);
    if (!r) return; // deleted or a folder: deletions are not shared yet
    if ('why' in r) {
      if (!this.held.has(path)) {
        this.held.set(path, r.why);
        this.changed();
      }
      return;
    }
    this.held.delete(path);
    const prev = this.state.base[path] ?? null;
    if (prev === r.hash) return; // unchanged, or a version we just brought in
    this.state.base[path] = r.hash;
    this.saveState();
    this.sendFile(path, r.data, r.hash, prev, 'changed');
    this.activity(`shared a new version of ${path}`);
    this.changed();
  }

  private sendFile(path: string, data: Buffer, hash: string, prevHash: string | null, reason: 'changed' | 'catch-up', to?: string) {
    const chunks = Math.max(1, Math.ceil(data.length / FILE_CHUNK_BYTES));
    for (let i = 0; i < chunks; i++) {
      const slice = data.subarray(i * FILE_CHUNK_BYTES, (i + 1) * FILE_CHUNK_BYTES).toString('base64');
      this.send({kind: 'file', path, hash, prevHash, size: data.length, chunk: i, chunks, data: slice, reason}, to);
    }
  }

  manifest(): FileEntry[] {
    const out: FileEntry[] = [];
    for (const [path, hash] of Object.entries(this.state.base)) {
      if (this.skipReason(path) || !existsSync(this.abs(path))) continue;
      out.push({path, hash, size: statSync(this.abs(path)).size});
    }
    return out;
  }

  // ---------- messages from other people ----------

  onPeer(from: string, payload: PeerPayload) {
    if (!this.enabled) return;
    switch (payload.kind) {
      case 'manifest_request':
        this.send({kind: 'manifest', files: this.manifest()}, from);
        return;
      case 'manifest': {
        const want = payload.files
          .filter(f => isSafeSharedPath(f.path) && !this.skipReason(f.path))
          .filter(f => this.localHash(f.path) !== f.hash && !this.state.inbox.some(e => e.path === f.path && e.hash === f.hash))
          .map(f => f.path);
        if (want.length) this.send({kind: 'file_request', paths: want.slice(0, 500)}, from);
        return;
      }
      case 'file_request':
        for (const path of payload.paths) {
          if (!isSafeSharedPath(path)) continue;
          const r = this.read(path);
          if (r && !('why' in r)) this.sendFile(path, r.data, r.hash, this.state.base[path] ?? null, 'catch-up', from);
        }
        return;
      case 'file':
        this.onFileChunk(from, payload);
        return;
    }
  }

  private localHash(path: string): string | null {
    try {
      return sha256(readFileSync(this.abs(path)));
    } catch {
      return null;
    }
  }

  private onFileChunk(from: string, f: Extract<PeerPayload, {kind: 'file'}>) {
    if (!isSafeSharedPath(f.path) || this.skipReason(f.path)) return; // never take in what we would never send
    if (f.size > FILE_SIZE_LIMIT || f.chunks > Math.ceil(FILE_SIZE_LIMIT / FILE_CHUNK_BYTES) + 1) return;
    const key = `${from}:${f.path}:${f.hash}`;
    const p = this.partial.get(key) ?? {parts: new Array<string>(f.chunks), got: 0};
    if (p.parts[f.chunk] === undefined) p.got++;
    p.parts[f.chunk] = f.data;
    this.partial.set(key, p);
    if (p.got < f.chunks) return;
    this.partial.delete(key);
    const data = Buffer.concat(p.parts.map(x => Buffer.from(x, 'base64')));
    if (sha256(data) !== f.hash) return; // damaged on the way: drop it
    if (isText(data) && looksSecret(data.toString('utf8'))) return;
    this.receive(from, f.path, data, f.hash, f.prevHash, f.reason);
  }

  private receive(from: string, path: string, data: Buffer, hash: string, prevHash: string | null, reason: 'changed' | 'catch-up') {
    const local = this.localHash(path);
    if (local === hash) {
      // Already the same here: remember it as the common version.
      this.state.base[path] = hash;
      this.state.common[path] = hash;
      this.saveCommon(hash, data);
      this.state.inbox = this.state.inbox.filter(e => e.path !== path);
      this.saveState();
      this.changed();
      return;
    }
    mkdirSync(this.dir('incoming'), {recursive: true});
    writeFileSync(this.dir('incoming', hash), data);
    // Clean when this laptop's copy is missing, is the version they changed, or has not been edited
    // here since the last version both sides had. Anything else was changed on both sides: a conflict.
    const common = this.state.common[path] ?? null;
    if (reason === 'changed' && isText(data)) FileSync.onReceived?.(from, path, this.commonText(path) ?? this.localText(path), data.toString('utf8'));
    const clean = local === null || local === prevHash || local === common;
    const entry: InboxEntry = {id: randomUUID(), path, from, hash, prevHash, size: data.length, reason, status: clean ? 'ready' : 'conflict', at: Date.now()};
    this.state.inbox = [...this.state.inbox.filter(e => !(e.path === path && e.from === from)), entry];
    this.saveState();
    this.changed();
    if (clean && this.state.auto) this.bringIn([entry.id]);
  }

  // ---------- bringing changes in ----------

  /** Your copy next to theirs, for reviewing a change before bringing it in. */
  review(id: string): {path: string; from: string; patch: string; binary: boolean; isNew: boolean} | null {
    const e = this.state.inbox.find(x => x.id === id);
    if (!e) return null;
    let theirs: Buffer;
    try {
      theirs = readFileSync(this.dir('incoming', e.hash));
    } catch {
      return null;
    }
    const file = this.abs(e.path);
    const mine = existsSync(file) ? readFileSync(file) : null;
    if (!isText(theirs) || (mine && !isText(mine))) return {path: e.path, from: e.from, patch: '', binary: true, isNew: !mine};
    const full = createTwoFilesPatch(`yours/${e.path}`, `theirs/${e.path}`, mine?.toString('utf8') ?? '', theirs.toString('utf8'), '', '', {context: 3});
    const patch = full.split('\n').filter(l => !/^=+$/.test(l)).join('\n');
    return {path: e.path, from: e.from, patch, binary: false, isNew: !mine};
  }

  /** Bring in these inbox entries (a conflict only when picked on purpose). Saves a restore point first. */
  bringIn(ids: string[], label?: string): number {
    const entries = this.state.inbox.filter(e => ids.includes(e.id));
    if (!entries.length) return 0;
    const names = (who: string[]) => [...new Set(who)].join(', ');
    this.makeRestorePoint(label ?? `Before bringing in ${entries.length} file${entries.length > 1 ? 's' : ''}`, entries.map(e => e.path));
    for (const e of entries) {
      const blob = this.dir('incoming', e.hash);
      if (!existsSync(blob)) continue;
      const target = this.abs(e.path);
      mkdirSync(dirname(target), {recursive: true});
      this.state.base[e.path] = e.hash; // set first so the watcher does not send it straight back
      this.state.common[e.path] = e.hash;
      const data = readFileSync(blob);
      this.saveCommon(e.hash, data);
      writeFileSync(target, data);
    }
    this.state.inbox = this.state.inbox.filter(e => !ids.includes(e.id));
    this.saveState();
    this.cleanBlobs();
    this.activity(`brought in ${entries.length} file${entries.length > 1 ? 's' : ''} (${names(entries.map(e => e.path)).slice(0, 120)})`);
    this.changed();
    return entries.length;
  }

  /** Keep this laptop's version of a conflicting file; their version is dropped. */
  keepMine(id: string) {
    this.state.inbox = this.state.inbox.filter(e => e.id !== id);
    this.saveState();
    this.cleanBlobs();
    this.changed();
  }

  private cleanBlobs() {
    const keep = new Set(this.state.inbox.map(e => e.hash));
    const dir = this.dir('incoming');
    if (!existsSync(dir)) return;
    for (const f of readdirSync(dir)) if (!keep.has(f)) rmSync(join(dir, f), {force: true});
  }

  // ---------- merging (the merge helper, electron/quality/merge.ts) ----------

  private saveCommon(hash: string, data: Buffer) {
    if (!FileSync.keepCommon || data.length > 500_000 || !isText(data) || existsSync(this.dir('common', hash))) return;
    mkdirSync(this.dir('common'), {recursive: true});
    writeFileSync(this.dir('common', hash), data);
  }
  private cleanCommon() {
    if (!existsSync(this.dir('common'))) return;
    const keep = new Set(FileSync.keepCommon ? Object.values(this.state.common) : []);
    for (const f of readdirSync(this.dir('common'))) if (!keep.has(f)) rmSync(this.dir('common', f), {force: true});
  }
  private commonText(path: string): string | null {
    try {
      return readFileSync(this.dir('common', this.state.common[path] ?? '-'), 'utf8');
    } catch {
      return null;
    }
  }
  private localText(path: string): string | null {
    try {
      const data = readFileSync(this.abs(path));
      return isText(data) ? data.toString('utf8') : null;
    } catch {
      return null;
    }
  }
  /** The last version of this file both sides had. */
  commonHash(path: string): string | null {
    return this.state.common[path] ?? null;
  }
  /** Read one file by the same rules as sharing it: refused if it is ignored, secret or too big. */
  readShareable(path: string) {
    this.loadGitignore();
    return this.read(path);
  }
  /** Whether a name is one that is never shared or taken in. */
  refuses(path: string): string | null {
    this.loadGitignore();
    return this.skipReason(path);
  }

  /** Both versions of a conflicting file, and the one they started from if it is still here. */
  mergeInputs(id: string): {path: string; from: string; base: string | null; mine: string; theirs: string} | {error: string} {
    const e = this.state.inbox.find(x => x.id === id);
    if (!e) return {error: 'That change is gone'};
    const mine = this.localText(e.path);
    let theirs: Buffer;
    try {
      theirs = readFileSync(this.dir('incoming', e.hash));
    } catch {
      return {error: 'Their version is gone'};
    }
    if (mine === null || !isText(theirs)) return {error: "This isn't a text file, so it can't be merged"};
    return {path: e.path, from: e.from, base: this.commonText(e.path), mine, theirs: theirs.toString('utf8')};
  }

  /** Save a merged file the person agreed to. Refused if their copy changed since the merge was made. */
  saveMerge(id: string, merged: string, mineWas: string): {ok: boolean; error?: string} {
    const e = this.state.inbox.find(x => x.id === id);
    if (!e) return {ok: false, error: 'That change is gone, or a newer one arrived. Merge again.'};
    if (this.localText(e.path) !== mineWas) return {ok: false, error: 'Your file changed in the meantime. Merge again.'};
    this.makeRestorePoint(`Before merging ${e.path}`, [e.path]);
    // The merge continues from their version, so it reaches them (and everyone) as a clean update.
    this.state.base[e.path] = e.hash;
    this.state.common[e.path] = e.hash;
    this.saveCommon(e.hash, readFileSync(this.dir('incoming', e.hash)));
    writeFileSync(this.abs(e.path), merged);
    this.state.inbox = this.state.inbox.filter(x => x.id !== id);
    this.saveState();
    this.cleanBlobs();
    this.activity(`merged ${e.path}`);
    this.changed();
    return {ok: true};
  }

  // ---------- restore points ----------

  private makeRestorePoint(label: string, paths: string[]): RestorePoint {
    const rp: RestorePoint = {id: `${Date.now()}`, at: Date.now(), label, files: []};
    const root = this.dir('restore', rp.id);
    mkdirSync(join(root, 'files'), {recursive: true});
    for (const path of [...new Set(paths)]) {
      const src = this.abs(path);
      const existed = existsSync(src);
      if (existed) {
        const dst = join(root, 'files', ...path.split('/'));
        mkdirSync(dirname(dst), {recursive: true});
        writeFileSync(dst, readFileSync(src));
      }
      rp.files.push({path, existed});
    }
    writeFileSync(join(root, 'restore.json'), JSON.stringify(rp, null, 2));
    return rp;
  }

  restorePoints(): RestorePoint[] {
    const dir = this.dir('restore');
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .map(id => {
        try {
          return JSON.parse(readFileSync(join(dir, id, 'restore.json'), 'utf8')) as RestorePoint;
        } catch {
          return null;
        }
      })
      .filter((x): x is RestorePoint => !!x)
      .sort((a, b) => b.at - a.at)
      .slice(0, 30);
  }

  /** Put files back as they were at a restore point (saving the current versions first). Not sent to the room. */
  goBack(id: string): boolean {
    const rp = this.restorePoints().find(r => r.id === id);
    if (!rp) return false;
    this.makeRestorePoint(`Before going back to "${rp.label}"`, rp.files.map(f => f.path));
    const root = this.dir('restore', rp.id, 'files');
    for (const f of rp.files) {
      const target = this.abs(f.path);
      if (f.existed) {
        const data = readFileSync(join(root, ...f.path.split('/')));
        this.state.base[f.path] = sha256(data);
        mkdirSync(dirname(target), {recursive: true});
        writeFileSync(target, data);
      } else {
        rmSync(target, {force: true});
        delete this.state.base[f.path];
      }
    }
    this.saveState();
    this.activity(`went back to a restore point (${rp.files.length} file${rp.files.length > 1 ? 's' : ''})`);
    this.changed();
    return true;
  }

  // ---------- for undo and the time machine ----------

  /** Save these files as they are now, to go back to. */
  savePoint(label: string, paths: string[]): string {
    const rp = this.makeRestorePoint(label, paths);
    this.changed();
    return rp.id;
  }

  /**
   * Write these versions (null: remove the file), after a restore point. Unlike goBack, the watcher sees
   * them as edits made here, so with file sharing on they go out to the crew.
   */
  replace(label: string, files: Array<{path: string; data: Buffer | null}>): string {
    const id = this.savePoint(label, files.map(f => f.path));
    for (const f of files) {
      if (f.data) {
        mkdirSync(dirname(this.abs(f.path)), {recursive: true});
        writeFileSync(this.abs(f.path), f.data);
      } else rmSync(this.abs(f.path), {force: true});
    }
    return id;
  }

  /** A file as a restore point has it: null if it wasn't there then, undefined if there is no such copy. */
  savedIn(id: string, path: string): Buffer | null | undefined {
    const f = this.restorePoints().find(r => r.id === id)?.files.find(x => x.path === path);
    if (!f) return undefined;
    if (!f.existed) return null;
    try {
      return readFileSync(join(this.dir('restore', id, 'files'), ...path.split('/')));
    } catch {
      return undefined;
    }
  }

  /** Tell the crew that files made here are gone again, because their making was undone. */
  withdraw(files: Array<{path: string; was: string}>) {
    const ok = files.filter(f => !this.neverShared(f.path));
    if (this.enabled && ok.length) this.send({kind: 'withdrawn', files: ok});
  }

  /** Someone took this version back: it no longer has to be brought in. */
  forget(from: string, path: string, hash: string) {
    const left = this.state.inbox.filter(e => !(e.from === from && e.path === path && e.hash === hash));
    if (left.length === this.state.inbox.length) return;
    this.state.inbox = left;
    this.saveState();
    this.cleanBlobs();
    this.changed();
  }

  neverShared(path: string): boolean {
    return !isSafeSharedPath(path) || !!this.skipReason(path);
  }

  view(): FilesView {
    return {
      enabled: this.enabled,
      auto: this.state.auto,
      shared: this.enabled ? Object.keys(this.state.base).length : 0,
      inbox: this.state.inbox,
      heldBack: [...this.held].map(([path, why]) => ({path, why})).sort((a, b) => a.path.localeCompare(b.path)),
      restorePoints: this.restorePoints(),
    };
  }
}
