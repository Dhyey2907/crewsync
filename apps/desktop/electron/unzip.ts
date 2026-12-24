// Reads a plain .zip that may come from anyone: nothing is written outside the new folder, nothing CrewSync or Git
// or an AI would run by itself is taken over, and a small file can't fill the disk.
import {mkdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {crc32, inflateRawSync} from 'node:zlib';
import {isSafeSharedPath} from '@crewsync/shared';

export type Entry = {path: string; data: () => Buffer};
const MOST_FILES = 20_000;
const MOST_BYTES = 500_000_000;
/** Settings that make a program run something when the folder is opened. */
const SELF_STARTING = /(^|\/)(\.git|\.crewsync|\.gemini|\.husky|node_modules)\/|(^|\/)\.claude\/(settings[^/]*\.json$|hooks\/)|(^|\/)(\.mcp\.json|\.envrc)$|(^|\/)\.vscode\/(tasks|settings|launch)\.json$/i;
/** Names Windows treats as something else than a file. */
const ODD = /[<>:"|?*\x00-\x1f]|[. ](\/|$)|(^|\/)(con|prn|aux|nul|com\d|lpt\d)(\.[^/]*)?(\/|$)/i;
export const isForTemplate = (path: string) => !SELF_STARTING.test(path);

export function readZip(file: string): Entry[] {
  if (statSync(file).size > MOST_BYTES) throw new Error('it is too big');
  const b = readFileSync(file);
  let end = b.length - 22;
  while (end >= 0 && end > b.length - 66_000 && b.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0 || b.readUInt32LE(end) !== 0x06054b50) throw new Error('it is not a zip');
  const count = b.readUInt16LE(end + 10);
  let at = b.readUInt32LE(end + 16);
  if (count > MOST_FILES || count === 0xffff || at === 0xffffffff) throw new Error('it has too many files');
  const out: Entry[] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > b.length || b.readUInt32LE(at) !== 0x02014b50) throw new Error('it is damaged');
    const flags = b.readUInt16LE(at + 8);
    const how = b.readUInt16LE(at + 10);
    const crc = b.readUInt32LE(at + 16);
    const packed = b.readUInt32LE(at + 20);
    const size = b.readUInt32LE(at + 24);
    const nameLength = b.readUInt16LE(at + 28);
    const mode = b.readUInt32LE(at + 38) >>> 16;
    const start = b.readUInt32LE(at + 42);
    const path = b.toString('utf8', at + 46, at + 46 + nameLength).replace(/\\/g, '/');
    at += 46 + nameLength + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
    if (path.endsWith('/')) continue;
    if ((mode & 0o170000) === 0o120000) continue; // a link could point anywhere
    if (flags & 1) throw new Error('it has a password');
    if (how !== 0 && how !== 8) throw new Error('it is packed in a way CrewSync does not know');
    if (!isSafeSharedPath(path) || ODD.test(path)) throw new Error(`it has a file with an unsafe name (${path.slice(0, 60)})`);
    if ((total += size) > MOST_BYTES) throw new Error('it is too big when unpacked');
    out.push({
      path,
      data: () => {
        if (start + 30 > b.length || b.readUInt32LE(start) !== 0x04034b50) throw new Error('it is damaged');
        const from = start + 30 + b.readUInt16LE(start + 26) + b.readUInt16LE(start + 28);
        const raw = b.subarray(from, from + packed);
        const data = how === 0 ? Buffer.from(raw) : size ? inflateRawSync(raw, {maxOutputLength: size}) : Buffer.alloc(0);
        if (data.length !== size || crc32(data) !== crc) throw new Error('it is damaged');
        return data;
      },
    });
  }
  // Most zips have everything in one folder: that folder is the project, not a folder in it.
  const first = out[0]?.path.split('/')[0];
  const isWrapped = out.length > 0 && out.every(e => e.path.startsWith(`${first}/`));
  return out.map(e => ({...e, path: isWrapped ? e.path.slice(first!.length + 1) : e.path})).filter(e => e.path && isForTemplate(e.path));
}

/** Into a new, empty folder. */
export function unpack(file: string, dir: string): number {
  const all = readZip(file);
  if (!all.length) throw new Error('there is nothing in it');
  for (const e of all) {
    const to = join(dir, e.path);
    mkdirSync(dirname(to), {recursive: true});
    writeFileSync(to, e.data(), {flag: 'wx'});
  }
  return all.length;
}
