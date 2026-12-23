// Bug snapshots: what a teammate needs to see your bug. The sender sees the exact contents first; the
// receiver's copy goes into its own folder in their CrewSync folder, never into their project.
import {randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, isAbsolute, join, relative} from 'node:path';
import {
  isSafeFileName,
  looksSecret,
  parseSnapshot,
  SNAPSHOT_BYTES_LIMIT,
  SNAPSHOT_FILES_LIMIT,
  SNAPSHOT_PART_BYTES,
  type BugSnapshot,
  type QualityPayload,
} from '@crewsync/shared';
import {plainText, safeText} from './safe-text';

export type SnapshotDraft = {id: string; snapshot: BugSnapshot; leftOut: Array<{path: string; why: string}>; bytes: number};
export type SavedSnapshot = {id: string; from: string; fromName: string; roomId: string; at: number; seen: boolean; error: string; files: string[]};
export type ReadFile = (path: string) => {data: Buffer} | {why: string} | null;

const KEEP = 30;

export function prepareSnapshot(project: string, input: {error: string; steps: string; terminal: string; files: string[]}, read: ReadFile, secrets: string[]): SnapshotDraft {
  const files: BugSnapshot['files'] = [];
  const leftOut: SnapshotDraft['leftOut'] = [];
  let bytes = 0;
  const root = realpathSync(project);
  for (const path of [...new Set(input.files)]) {
    const no = (why: string) => void leftOut.push({path, why});
    if (!isSafeFileName(path)) {
      no('its name can not be sent');
      continue;
    }
    try {
      // A link inside the project may point somewhere private.
      const rel = relative(root, realpathSync(join(project, ...path.split('/'))));
      if (rel.startsWith('..') || isAbsolute(rel)) {
        no('it lies outside the project');
        continue;
      }
    } catch {
      no('it is gone');
      continue;
    }
    const r = read(path);
    if (!r) no('it is gone');
    else if ('why' in r) no(r.why);
    else if (r.data.subarray(0, 8000).includes(0)) no('not a text file');
    else if (files.length >= SNAPSHOT_FILES_LIMIT) no(`only ${SNAPSHOT_FILES_LIMIT} files fit`);
    else if (bytes + r.data.length > SNAPSHOT_BYTES_LIMIT) no('it no longer fits (2 MB together)');
    else {
      const text = r.data.toString('utf8');
      if (secrets.some(s => text.includes(s))) {
        no('it contains a value from your .env file');
        continue;
      }
      bytes += r.data.length;
      files.push({path, text});
    }
  }
  const clean = (s: string, max: number) => safeText(plainText(s), secrets).trim().slice(-max);
  return {
    id: randomUUID(),
    snapshot: {error: clean(input.error, 8000), steps: clean(input.steps, 8000), terminal: clean(input.terminal, 20_000), files},
    leftOut,
    bytes,
  };
}

export function snapshotParts(id: string, s: BugSnapshot): QualityPayload[] {
  const data = Buffer.from(JSON.stringify(s), 'utf8');
  const parts = Math.max(1, Math.ceil(data.length / SNAPSHOT_PART_BYTES));
  return Array.from({length: parts}, (_, part) => ({
    kind: 'q_snapshot' as const,
    id,
    part,
    parts,
    data: data.subarray(part * SNAPSHOT_PART_BYTES, (part + 1) * SNAPSHOT_PART_BYTES).toString('base64'),
  }));
}

export class SnapshotBox {
  private partial = new Map<string, {parts: string[]; got: number; at: number}>();

  constructor(
    private folder: string,
    /** Why a file with this name is never taken in, or null. */
    private refuse: (path: string) => string | null,
  ) {}

  /** One more slice. Returns the finished snapshot's answer when it was the last one. */
  take(from: string, fromName: string, roomId: string, p: Extract<QualityPayload, {kind: 'q_snapshot'}>): {ok: boolean; why?: string} | null {
    for (const [k, v] of this.partial) if (Date.now() - v.at > 120_000) this.partial.delete(k);
    const key = `${from}:${p.id}`;
    let e = this.partial.get(key);
    if (!e) {
      if (this.partial.size >= 4) return {ok: false, why: 'too many snapshots at once'};
      e = {parts: new Array<string>(p.parts), got: 0, at: Date.now()};
      this.partial.set(key, e);
    }
    if (e.parts.length !== p.parts) return null;
    if (e.parts[p.part] === undefined) e.got++;
    e.parts[p.part] = p.data;
    if (e.got < p.parts) return null;
    this.partial.delete(key);
    const s = parseSnapshot(Buffer.concat(e.parts.map(x => Buffer.from(x, 'base64'))).toString('utf8'));
    if (!s) return {ok: false, why: 'it was damaged on the way'};
    if (s.files.some(f => this.refuse(f.path) || looksSecret(f.text))) return {ok: false, why: 'it holds a file that is never shared'};
    this.save(from, fromName, roomId, s);
    return {ok: true};
  }

  private save(from: string, fromName: string, roomId: string, s: BugSnapshot) {
    const id = randomUUID(); // ours, not the sender's: it becomes a folder name
    const dir = join(this.folder, id);
    for (const f of s.files) {
      const target = join(dir, 'files', ...f.path.split('/'));
      mkdirSync(dirname(target), {recursive: true});
      writeFileSync(target, f.text);
    }
    mkdirSync(dir, {recursive: true});
    writeFileSync(join(dir, 'bug.txt'), `From ${fromName}\n\nWhat goes wrong\n${s.error}\n\nSteps\n${s.steps}\n\nTerminal\n${s.terminal}\n`);
    const info: SavedSnapshot = {id, from, fromName, roomId, at: Date.now(), seen: false, error: s.error, files: s.files.map(f => f.path)};
    writeFileSync(join(dir, 'snapshot.json'), JSON.stringify({info, snapshot: s}));
    for (const old of this.list(roomId).slice(KEEP)) this.remove(old.id);
  }

  private load(id: string): {info: SavedSnapshot; snapshot: BugSnapshot} | null {
    if (!/^[0-9a-f-]{36}$/.test(id)) return null;
    try {
      return JSON.parse(readFileSync(join(this.folder, id, 'snapshot.json'), 'utf8')) as {info: SavedSnapshot; snapshot: BugSnapshot};
    } catch {
      return null;
    }
  }

  list(roomId: string | null): SavedSnapshot[] {
    if (!roomId || !existsSync(this.folder)) return [];
    return readdirSync(this.folder)
      .map(id => this.load(id)?.info)
      .filter((x): x is SavedSnapshot => !!x && x.roomId === roomId)
      .sort((a, b) => b.at - a.at);
  }

  open(id: string): {info: SavedSnapshot; snapshot: BugSnapshot; folder: string} | null {
    const s = this.load(id);
    if (!s) return null;
    if (!s.info.seen) {
      s.info.seen = true;
      writeFileSync(join(this.folder, id, 'snapshot.json'), JSON.stringify(s));
    }
    return {...s, folder: join(this.folder, id)};
  }

  remove(id: string) {
    if (this.load(id)) rmSync(join(this.folder, id), {recursive: true, force: true});
  }
}
