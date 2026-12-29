// Dependency guard: which packages this laptop added, changed or removed in package.json since the last
// version it had in common with the others. Only package names and versions are ever shared.
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {isPackageName, shareableVersion, type DepChange} from '@crewsync/shared';
import {privateDir} from '../../../../packages/claude-plugin/hooks/private-dir.mjs';

type Deps = Record<string, string>;
const SKIP = new Set(['node_modules', '.git', '.crewsync', 'dist', 'build', 'out']);

/** Names and versions from a package.json's text, or null if it can't be read (being written, say). */
export function readDeps(text: string): Deps | null {
  try {
    const p = JSON.parse(text) as Record<string, unknown>;
    const out: Deps = {};
    for (const key of ['peerDependencies', 'optionalDependencies', 'devDependencies', 'dependencies']) {
      const d = p[key];
      if (!d || typeof d !== 'object') continue;
      for (const [n, v] of Object.entries(d)) if (isPackageName(n) && typeof v === 'string') out[n] = v;
    }
    return out;
  } catch {
    return null;
  }
}

export function depChanges(base: Deps, now: Deps): DepChange[] {
  const out: DepChange[] = [];
  const has = (o: Deps, n: string) => Object.prototype.hasOwnProperty.call(o, n);
  for (const name of new Set([...Object.keys(base), ...Object.keys(now)])) {
    const from = has(base, name) ? base[name] : null;
    const to = has(now, name) ? now[name] : null;
    if (from !== to) out.push({name, from: from && shareableVersion(from), to: to && shareableVersion(to)});
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** The project's own package.json and those one or two folders down (workspaces). */
export function packageFiles(project: string): string[] {
  const out: string[] = [];
  const look = (dir: string, depth: number) => {
    if (existsSync(join(project, dir, 'package.json'))) out.push(dir ? `${dir}/package.json` : 'package.json');
    if (depth === 0) return;
    try {
      for (const e of readdirSync(join(project, dir), {withFileTypes: true})) {
        if (e.isDirectory() && !SKIP.has(e.name) && !e.name.startsWith('.')) look(dir ? `${dir}/${e.name}` : e.name, depth - 1);
      }
    } catch {
      // a folder that can't be read
    }
  };
  look('', 2);
  return out.slice(0, 40);
}

export class DepGuard {
  private base: Record<string, Deps>;
  private now: Record<string, Deps> = {};

  constructor(
    private project: string,
    /** The hash of the last version of a file both sides had (file sharing knows), or null. */
    private commonHash: (path: string) => string | null,
  ) {
    try {
      this.base = JSON.parse(readFileSync(this.file(), 'utf8')) as Record<string, Deps>;
    } catch {
      this.base = {};
    }
  }

  private file() {
    return join(privateDir(this.project), 'deps-base.json');
  }
  private save() {
    mkdirSync(privateDir(this.project), {recursive: true});
    writeFileSync(this.file(), JSON.stringify(this.base));
  }

  /** The project's own package.json and those one or two folders down (workspaces). */
  private packageFiles(): string[] {
    return packageFiles(this.project);
  }

  /** Look again. The first look at a file is its starting point; a version both sides have becomes the new one. */
  check(): DepChange[] {
    let saved = false;
    const files = this.packageFiles();
    for (const p of Object.keys(this.now)) if (!files.includes(p)) delete this.now[p];
    for (const p of files) {
      let text: string;
      try {
        text = readFileSync(join(this.project, p), 'utf8');
      } catch {
        continue;
      }
      const deps = readDeps(text);
      if (!deps) continue; // half written: keep what we knew
      this.now[p] = deps;
      const agreed = this.commonHash(p) === createHash('sha256').update(text).digest('hex');
      if (!this.base[p] || (agreed && JSON.stringify(this.base[p]) !== JSON.stringify(deps))) {
        this.base[p] = deps;
        saved = true;
      }
    }
    if (saved) this.save();
    return this.changes();
  }

  changes(): DepChange[] {
    const byName = new Map<string, DepChange>();
    for (const [p, now] of Object.entries(this.now)) {
      for (const d of depChanges(this.base[p] ?? now, now)) if (!byName.has(d.name)) byName.set(d.name, d);
    }
    return [...byName.values()].slice(0, 500);
  }

  /** The person says this package is sorted out: what they have now is the new starting point for it. */
  settle(name: string) {
    for (const [p, now] of Object.entries(this.now)) {
      if (!this.base[p]) continue;
      if (Object.prototype.hasOwnProperty.call(now, name)) this.base[p][name] = now[name];
      else delete this.base[p][name];
    }
    this.save();
  }

  /** A merge brought in this version of the file: only what differs from it is still this laptop's change. */
  rebase(path: string, text: string) {
    const deps = readDeps(text);
    if (!deps || !this.base[path]) return;
    this.base[path] = deps;
    this.save();
  }
}
