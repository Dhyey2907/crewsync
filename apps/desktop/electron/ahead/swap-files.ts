// Two people swapped tasks: each one's unfinished files go to the other. A file is only written where the other person
// still has the version it was made from; anything else is put aside, so nobody's own work is overwritten.
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, realpathSync, writeFileSync} from 'node:fs';
import {dirname, join, relative, isAbsolute} from 'node:path';
import type {FileSync} from '../files';
import {privateFolder} from '../private-folder';
import type {BundleFile} from './bundle';
import {atStart, type Unfinished} from './unfinished';

export type SwapResult = {from: string; at: number; written: string[]; aside: string[]};

/** Windows and Git may end lines differently; that is no change. */
export const plainPrint = (b: Buffer) => createHash('sha256').update(b.subarray(0, 8000).includes(0) ? b : b.toString('latin1').replace(/\r\n/g, '\n')).digest('hex');

export async function packFiles(project: string, u: Unfinished, paths: string[], rules: FileSync): Promise<BundleFile[]> {
  const out: BundleFile[] = [];
  for (const f of u.files.filter(x => paths.includes(x.path))) {
    const now = rules.readShareable(f.path);
    if (now && !('data' in now)) continue; // never shared: secret, ignored or too big
    const before = f.base === 'new' ? null : await atStart(project, u.base, f.path);
    out.push({path: f.path, data: now?.data ?? null, was: before && plainPrint(before)});
  }
  return out;
}

/** False when a folder on the way is a link to somewhere outside the project. */
function staysInside(project: string, path: string): boolean {
  const root = realpathSync(project);
  for (let dir = join(project, path); dir.length >= project.length; dir = dirname(dir)) {
    try {
      const rel = relative(root, realpathSync(dir));
      return !rel.startsWith('..') && !isAbsolute(rel);
    } catch {
      // not there yet: look at its folder
    }
  }
  return false;
}

export function unpackFiles(project: string, from: string, files: BundleFile[], rules: FileSync, write: (files: Array<{path: string; data: Buffer | null}>) => void): SwapResult {
  const go: Array<{path: string; data: Buffer | null}> = [];
  const aside: string[] = [];
  for (const f of files) {
    if (rules.refuses(f.path) || !staysInside(project, f.path)) continue;
    let now: Buffer | null = null;
    try {
      now = readFileSync(join(project, f.path));
    } catch {
      // not here
    }
    if (f.data ? now && plainPrint(now) === plainPrint(f.data) : !now) continue; // the same already
    if ((now && plainPrint(now)) === f.was) go.push({path: f.path, data: f.data});
    else if (f.data) {
      const to = join(privateFolder(project, 'swapped'), f.path);
      mkdirSync(dirname(to), {recursive: true});
      writeFileSync(to, f.data);
      aside.push(f.path);
    }
  }
  if (go.length) write(go);
  return {from, at: Date.now(), written: go.map(f => f.path), aside};
}
