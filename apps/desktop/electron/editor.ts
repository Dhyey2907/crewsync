// Opening and saving project files for the editor in the window.
//
// Three promises: it never touches anything outside the project folder, it never writes over a version it
// hasn't seen, and it never drops what someone typed. Saving is an ordinary save to disk, so file sharing
// passes it on by its own rules; there is no second way for files to leave the laptop.
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {basename, dirname, join, relative, resolve, sep} from 'node:path';
import {isSafeSharedPath, normalizePath} from '@crewsync/shared';

export const EDITOR_SIZE_LIMIT = 1_000_000;
const NEVER = new Set(['.git', '.crewsync', '.gemini', 'node_modules']);
const KEEP_COPIES = 50;

export type Draft = {text: string; baseHash: string; baseText: string};
export type Opened =
  | {ok: true; text: string; hash: string; draft: Draft | null; canShareCursor: boolean}
  | {ok: false; error: string};
export type Saved = {ok: true; hash: string; copy?: string} | {ok: false; error: string; changed?: {text: string; hash: string} | null};

const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

/** CodeMirror works with \n. A file that uses \r\n everywhere gets it back when saved. */
type Style = {crlf: boolean; bom: boolean};
function decode(data: Buffer): {text: string; style: Style} | null {
  if (data.includes(0)) return null;
  let raw: string;
  try {
    raw = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(data);
  } catch {
    return null;
  }
  const bom = raw.startsWith('\uFEFF');
  if (bom) raw = raw.slice(1);
  const breaks: string[] = raw.match(/\r\n|\r|\n/g) ?? [];
  const crlf = breaks.filter(b => b === '\r\n').length;
  // Mixed line endings can't be given back exactly, so such a file isn't opened for editing at all.
  if (breaks.includes('\r') || (crlf && crlf !== breaks.length)) return null;
  return {text: crlf ? raw.replace(/\r\n/g, '\n') : raw, style: {crlf: crlf > 0, bom}};
}

export class Editor {
  private styles = new Map<string, Style>();

  constructor(
    private project: () => string,
    private home: string,
    private shareable: (path: string) => boolean,
  ) {}

  /** The real place of a project file, or why it can't be opened. Links that lead out of the project don't count as inside. */
  private place(raw: unknown): {path: string; file: string} | {error: string} {
    if (typeof raw !== 'string' || !isSafeSharedPath(raw)) return {error: "That file isn't in this project."};
    const path = normalizePath(raw);
    if (path.split('/').some(p => NEVER.has(p.toLowerCase()) || /[:*?"<>|]|[. ]$/.test(p))) return {error: "CrewSync doesn't open files in that folder."};
    try {
      const root = realpathSync.native(this.project());
      const file = resolve(root, path);
      // The nearest folder that exists decides where the file really is.
      let there = file;
      while (!existsSync(there)) {
        if (dirname(there) === there) return {error: "That file isn't in this project."};
        there = dirname(there);
      }
      const real = relative(root, realpathSync.native(there));
      if (real.startsWith('..') || resolve(root, real) !== join(root, real) || /^[A-Za-z]:/.test(real)) return {error: "That file isn't in this project."};
      if (real.split(sep).some(p => NEVER.has(p.toLowerCase()))) return {error: "CrewSync doesn't open files in that folder."};
      return {path, file};
    } catch {
      return {error: "That file isn't in this project."};
    }
  }

  private look(file: string): {data: Buffer; hash: string} | null {
    try {
      const data = readFileSync(file);
      return {data, hash: sha(data)};
    } catch {
      return null;
    }
  }

  open(raw: unknown): Opened {
    const p = this.place(raw);
    if ('error' in p) return {ok: false, error: p.error};
    try {
      const st = statSync(p.file);
      if (!st.isFile()) return {ok: false, error: 'That is a folder.'};
      if (st.size > EDITOR_SIZE_LIMIT) return {ok: false, error: 'This file is bigger than 1 MB. Open it in another editor.'};
    } catch {
      return {ok: false, error: "This file isn't on your laptop yet."};
    }
    const now = this.look(p.file);
    const d = now && decode(now.data);
    if (!now || !d) return {ok: false, error: "This isn't a plain text file CrewSync can edit safely."};
    this.styles.set(p.path, d.style);
    const draft = this.readDraft(p.path);
    return {ok: true, text: d.text, hash: now.hash, draft: draft && draft.text !== d.text ? draft : null, canShareCursor: this.shareable(p.path)};
  }

  /** What is on disk now, if it isn't the version the window knows. */
  changedSince(raw: unknown, hash: unknown): {text: string; hash: string} | 'gone' | 'other' | null {
    const p = this.place(raw);
    if ('error' in p) return null;
    const now = this.look(p.file);
    if (!now) return 'gone';
    if (now.hash === hash) return null;
    const d = now.data.length <= EDITOR_SIZE_LIMIT ? decode(now.data) : null;
    if (!d) return 'other';
    this.styles.set(p.path, d.style);
    return {text: d.text, hash: now.hash};
  }

  /** `over`: the hash of the version the person chose to write over, after seeing that it changed. */
  save(raw: unknown, text: unknown, baseHash: unknown, over?: unknown): Saved {
    const p = this.place(raw);
    if ('error' in p) return {ok: false, error: p.error};
    if (typeof text !== 'string' || Buffer.byteLength(text) > EDITOR_SIZE_LIMIT) return {ok: false, error: 'This is more than 1 MB, too big to save here.'};
    const now = this.look(p.file);
    let copy: string | undefined;
    if (now && now.hash !== baseHash) {
      if (over !== now.hash) {
        const d = decode(now.data);
        return {ok: false, error: 'This file changed on disk.', changed: d ? {text: d.text, hash: now.hash} : null};
      }
      copy = this.keepCopy(p.path, now.data);
    } else if (!now && over !== 'gone') {
      return {ok: false, error: 'This file was deleted or moved.', changed: null};
    }
    const style = this.styles.get(p.path) ?? {crlf: false, bom: false};
    const data = Buffer.from((style.bom ? '\uFEFF' : '') + (style.crlf ? text.replace(/\n/g, '\r\n') : text), 'utf8');
    try {
      if (!now) mkdirSync(dirname(p.file), {recursive: true});
      writeFileSync(p.file, data);
    } catch (e) {
      return {ok: false, error: `Could not save: ${(e as Error).message}`};
    }
    this.dropDraft(p.path);
    return {ok: true, hash: sha(data), ...(copy ? {copy} : {})};
  }

  // ---- typed but not saved: kept outside the project, so a crash or a quit doesn't lose it ----

  private area(kind: 'drafts' | 'replaced') {
    return join(this.home, 'editor', sha(resolve(this.project()).toLowerCase()).slice(0, 12), kind);
  }
  private draftFile(path: string) {
    return join(this.area('drafts'), `${sha(path.toLowerCase()).slice(0, 24)}.json`);
  }
  private readDraft(path: string): Draft | null {
    try {
      const d = JSON.parse(readFileSync(this.draftFile(path), 'utf8')) as Draft & {path: string};
      return d.path === path && typeof d.text === 'string' && typeof d.baseText === 'string' ? {text: d.text, baseHash: String(d.baseHash), baseText: d.baseText} : null;
    } catch {
      return null;
    }
  }
  keepDraft(raw: unknown, draft: Draft | null) {
    const p = this.place(raw);
    if ('error' in p) return;
    if (!draft) return this.dropDraft(p.path);
    if (typeof draft.text !== 'string' || typeof draft.baseText !== 'string' || draft.text.length > EDITOR_SIZE_LIMIT) return;
    mkdirSync(this.area('drafts'), {recursive: true});
    const file = this.draftFile(p.path);
    writeFileSync(`${file}.tmp`, JSON.stringify({path: p.path, text: draft.text, baseHash: String(draft.baseHash), baseText: draft.baseText}));
    renameSync(`${file}.tmp`, file);
  }
  private dropDraft(path: string) {
    rmSync(this.draftFile(path), {force: true});
  }

  /** The version someone chose to write over stays findable. Returns where. */
  private keepCopy(path: string, data: Buffer): string {
    const dir = this.area('replaced');
    mkdirSync(dir, {recursive: true});
    const file = join(dir, `${Date.now()}-${basename(path)}`);
    writeFileSync(file, data);
    for (const old of readdirSync(dir).sort().slice(0, -KEEP_COPIES)) rmSync(join(dir, old), {force: true});
    return file;
  }
}
