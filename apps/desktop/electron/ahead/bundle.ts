// Files from one laptop to another in slices: a version to test, or the unfinished work of a swapped task.
import {BUNDLE_BYTES, BUNDLE_PART_BYTES, isSafeFileName, type AheadPayload} from '@crewsync/shared';

/** `data` null: the file was removed. `was`: print of the version it was made from, null for a new file. */
export type BundleFile = {path: string; data: Buffer | null; was: string | null};
type Part = Extract<AheadPayload, {kind: 'b_part'}>;

export const sizeOf = (files: BundleFile[]) => files.reduce((n, f) => n + (f.data?.length ?? 0), 0);

export function bundleParts(id: string, what: Part['what'], files: BundleFile[]): Part[] {
  const all = Buffer.from(JSON.stringify(files.map(f => ({path: f.path, was: f.was, data: f.data?.toString('base64') ?? null}))), 'utf8');
  const parts = Math.max(1, Math.ceil(all.length / BUNDLE_PART_BYTES));
  return Array.from({length: parts}, (_, part) => ({kind: 'b_part' as const, id, what, part, parts, data: all.subarray(part * BUNDLE_PART_BYTES, (part + 1) * BUNDLE_PART_BYTES).toString('base64')}));
}

export function readBundle(raw: string): BundleFile[] | null {
  try {
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list) || list.length > 3000) return null;
    const seen = new Set<string>();
    let size = 0;
    const out: BundleFile[] = [];
    for (const f of list as Array<Record<string, unknown> | null>) {
      if (!f || typeof f.path !== 'string' || !isSafeFileName(f.path) || seen.has(f.path.toLowerCase())) return null;
      if (!(f.data === null || typeof f.data === 'string') || !(f.was === null || (typeof f.was === 'string' && /^[0-9a-f]{64}$/.test(f.was)))) return null;
      seen.add(f.path.toLowerCase());
      const data = f.data === null ? null : Buffer.from(f.data as string, 'base64');
      size += data?.length ?? 0;
      if (size > BUNDLE_BYTES) return null;
      out.push({path: f.path, data, was: f.was as string | null});
    }
    return out;
  } catch {
    return null;
  }
}

export class Slices {
  private partial = new Map<string, {parts: string[]; got: number; at: number}>();
  /** One more slice. The files once it was the last one, 'damaged' if they make no sense, null while more must come. */
  take(from: string, p: Part): BundleFile[] | 'damaged' | null {
    for (const [k, v] of this.partial) if (Date.now() - v.at > 120_000) this.partial.delete(k);
    const key = `${from}:${p.id}`;
    let e = this.partial.get(key);
    if (!e) {
      if (this.partial.size >= 3) return 'damaged';
      e = {parts: new Array<string>(p.parts), got: 0, at: 0};
      this.partial.set(key, e);
    }
    e.at = Date.now();
    if (e.parts.length !== p.parts) return null;
    if (e.parts[p.part] === undefined) e.got++;
    e.parts[p.part] = p.data;
    if (e.got < p.parts) return null;
    this.partial.delete(key);
    return readBundle(Buffer.concat(e.parts.map(x => Buffer.from(x, 'base64'))).toString('utf8')) ?? 'damaged';
  }
}
