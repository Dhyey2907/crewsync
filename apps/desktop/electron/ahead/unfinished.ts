// What this laptop changed and has not sent to Git yet, from Git itself. Used for the early clash warning, the
// contract check and for handing over unfinished files when two people swap tasks.
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {EDIT_FILES, isSafeFileName, type Edit, type EditedFile} from '@crewsync/shared';

export type Unfinished = {base: string; files: EditedFile[]};
const EDITS_IN_ALL = 2000;

export const git = (root: string, args: string[], max = 40_000_000) =>
  new Promise<string | null>(done => {
    execFile('git', ['-c', 'core.quotepath=off', ...args], {cwd: root, maxBuffer: max, windowsHide: true, timeout: 20_000}, (err, out) => done(err ? null : out));
  });

/** Short, and mixed with the room, so the same line gives another print elsewhere. */
export const printOf = (room: string, path: string, text: string) => createHash('sha256').update(`${room}\0${path}\0${text.replace(/\r/g, '')}`).digest('hex').slice(0, 24);

/** The hunks of `git diff -U0`: which old lines are replaced, and a print of what came instead. */
export function readDiff(diff: string, room: string): Map<string, Edit[]> {
  const out = new Map<string, Edit[]>();
  let path = '';
  let at: {from: number; count: number; text: string[]} | null = null;
  let left = 0; // lines of this hunk still to come: a changed line can itself look like a header
  const close = () => {
    if (at && path) out.set(path, [...(out.get(path) ?? []), {from: at.from, count: at.count, print: printOf(room, path, at.text.join('\n'))}]);
    at = null;
  };
  for (const l of diff.split('\n')) {
    if (at && left > 0) {
      if (l[0] === '+') at.text.push(l.slice(1));
      if (l[0] === '+' || l[0] === '-') left--;
      continue;
    }
    const h = l.match(/^@@ -(\d+)(?:,(\d+))? \+\d+(?:,(\d+))? @@/);
    if (h) {
      close();
      const count = h[2] === undefined ? 1 : Number(h[2]);
      at = {from: Number(h[1]), count, text: []};
      left = count + (h[3] === undefined ? 1 : Number(h[3]));
    } else if (l.startsWith('diff --git ')) {
      close();
      path = '';
    } else if (/^--- a\//.test(l)) path = l.slice(6).replace(/\t$/, '');
  }
  close();
  return out;
}

/** Where this work started: the last version the others can have too, else the last one saved here. */
async function startOf(root: string): Promise<string | null> {
  for (const other of ['@{upstream}', 'origin/HEAD']) {
    const at = (await git(root, ['merge-base', 'HEAD', other]))?.trim();
    if (at) return at;
  }
  return (await git(root, ['rev-parse', 'HEAD']))?.trim() || null;
}

/** Null without Git, or before the first commit. */
export async function unfinished(root: string, room: string, allows: (p: string) => boolean): Promise<Unfinished | null> {
  const base = await startOf(root);
  if (!base) return null;
  const how = ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--relative'];
  const [raw, diff, fresh] = await Promise.all([git(root, [...how, '--raw', '-z', '--abbrev=40', base]), git(root, [...how, '-U0', '--src-prefix=a/', '--dst-prefix=b/', base]), git(root, ['ls-files', '--others', '--exclude-standard', '-z'])]);
  if (raw === null || diff === null) return null;
  const edits = readDiff(diff, room);
  const files: EditedFile[] = [];
  const ok = (p: string) => isSafeFileName(p) && allows(p);
  const whole = (path: string): Edit[] => {
    try {
      const file = join(root, path);
      const data = statSync(file).size < 2_000_000 ? readFileSync(file).toString('latin1') : String(statSync(file).size);
      return [{from: 0, count: 0, print: printOf(room, path, data)}];
    } catch {
      return [];
    }
  };
  const parts = raw.split('\0');
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const m = parts[i].match(/^:\d+ \d+ ([0-9a-f]+) [0-9a-f]+ ([A-Z])/);
    const path = parts[i + 1];
    if (!m || !ok(path)) continue;
    if (m[2] === 'A') files.push({path, base: 'new', edits: whole(path)});
    // A picture has no lines: any two changes to it collide.
    else files.push({path, base: m[1], edits: edits.get(path) ?? whole(path).map(e => ({...e, from: 1, count: 1_000_000}))});
  }
  for (const path of (fresh ?? '').split('\0')) if (path && ok(path)) files.push({path, base: 'new', edits: whole(path)});
  let room4 = EDITS_IN_ALL;
  return {
    base,
    files: files.slice(0, EDIT_FILES).map(f => {
      // Changed all over: one stretch from the first to the last place.
      const span = f.edits.length > 100 || f.edits.length > room4;
      room4 -= span ? 1 : f.edits.length;
      if (!span) return f;
      const last = f.edits[f.edits.length - 1];
      return {...f, edits: [{from: f.edits[0].from, count: last.from + last.count - f.edits[0].from + 1, print: printOf(room, f.path, f.edits.map(e => e.print).join())}]};
    }),
  };
}

/** A file as it was where this work started, or null if it was not there. */
export const atStart = (root: string, base: string, path: string) =>
  new Promise<Buffer | null>(done => {
    execFile('git', ['show', `${base}:./${path}`], {cwd: root, maxBuffer: 4_000_000, windowsHide: true, timeout: 20_000, encoding: 'buffer'}, (err, out) => done(err ? null : out));
  });
