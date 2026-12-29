// What the Explore page and "Why is this here?" show, read from the project on this laptop: which files use each
// other, which ones needed fixing often, how the project grew, and which request led to a line. Nothing is sent.
import {execFile} from 'node:child_process';
import {readFileSync, statSync} from 'node:fs';
import {join, posix} from 'node:path';
import {privateDir} from '../../../packages/claude-plugin/hooks/private-dir.mjs';

export type MapFile = {path: string; uses: string[]; fixes: number; changes: number; risk?: 'often' | 'sometimes'};
export type ProjectMap = {files: MapFile[]; left: number; hasGit: boolean};
export type Step = {at: number; by: string; text: string; add: string[]; gone: string[]; touched: string[]};
export type Why = {asked?: string; askedAt?: number; by?: string; at?: number; commit?: string; isSaved: boolean};

export const MAP_FILES = 400;
const READ_LIMIT = 400_000;
const DAY = 24 * 3600_000;
const FIX = /\b(fix(es|ed)?|bugs?|bugfix|broken?|breaks|revert(s|ed)?|hotfix|crash(es|ed)?|regression)\b/i;
const CODE = /\.(m?[jt]sx?|c[jt]s|vue|svelte|astro|css|scss|less|html?|py)$/i;

const git = (root: string, args: string[], max = 40_000_000) =>
  new Promise<string | null>(done => {
    execFile('git', ['-c', 'core.quotepath=off', ...args], {cwd: root, maxBuffer: max, windowsHide: true, timeout: 30_000}, (err, out) => done(err ? null : out));
  });

/** The names a file mentions as its imports, as written. */
export function mentions(path: string, text: string): string[] {
  const out: string[] = [];
  const all = (re: RegExp) => {
    for (const m of text.matchAll(re)) out.push((m[1] ?? m[2])!);
  };
  if (/\.py$/i.test(path)) {
    all(/^\s*from\s+([.\w]+)\s+import\b/gm);
    all(/^\s*import\s+([.\w]+)/gm);
  } else if (/\.html?$/i.test(path)) {
    all(/\b(?:src|href)\s*=\s*["']([^"'#?]+)/gi);
  } else if (/\.(css|scss|less)$/i.test(path)) {
    all(/@(?:import|use|forward)\s+(?:url\()?["']([^"']+)/g);
  } else {
    all(/\b(?:import|export)\b[^'"`;]*?\bfrom\s*["']([^"']+)["']/g);
    all(/\bimport\s*\(?\s*["']([^"']+)["']/g);
    all(/\brequire\(\s*["']([^"']+)["']/g);
  }
  return [...new Set(out)];
}

/** The project file a mention means, or null (a package, a web address, something missing). */
export function resolveMention(from: string, name: string, files: Set<string>): string | null {
  const dir = posix.dirname(from);
  const bases: string[] = [];
  if (/\.py$/i.test(from)) {
    const dots = name.match(/^\.*/)![0].length;
    const rest = name.slice(dots).replace(/\./g, '/');
    bases.push(dots ? posix.join(dir, '../'.repeat(dots - 1), rest) : rest, posix.join(dir, rest));
  } else if (/^[a-z]+:|^\/\//i.test(name)) return null;
  else if (name.startsWith('.')) bases.push(posix.join(dir, name));
  else if (name.startsWith('/')) bases.push(name.slice(1), `public${name}`);
  else if (/^[@~]\//.test(name)) bases.push(`src/${name.slice(2)}`, name.slice(2));
  else if (/\.(html?|css|scss|less)$/i.test(from)) bases.push(posix.join(dir, name));
  else return null;
  for (const raw of bases) {
    const b = posix.normalize(raw).replace(/^\.\//, '');
    // "./x.js" in TypeScript often means x.ts.
    const bare = b.replace(/\.(m|c)?jsx?$/, '');
    for (const c of [b, ...['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'vue', 'svelte', 'css', 'scss', 'py'].flatMap(e => [`${b}.${e}`, `${bare}.${e}`]), ...['ts', 'tsx', 'js', 'jsx'].map(e => `${b}/index.${e}`), `${b}/__init__.py`, `${b}/index.html`])
      if (c !== from && files.has(c)) return c;
  }
  return null;
}

/** Reads `git log --name-status` in the format asked for below. Oldest first. */
export function readLog(out: string, allows: (p: string) => boolean): Step[] {
  return out
    .split('\x01')
    .slice(1)
    .map(part => {
      const [head, ...lines] = part.split('\n');
      const [by, at, text] = head.split('\x1f');
      const s: Step = {by, at: Number(at) * 1000, text: text ?? '', add: [], gone: [], touched: []};
      for (const l of lines) {
        const [kind, a, b] = l.split('\t');
        if (!kind || !a) continue;
        const put = (list: string[], p: string) => allows(p) && list.push(p);
        if (kind[0] === 'A') put(s.add, a);
        else if (kind[0] === 'D') put(s.gone, a);
        else if (kind[0] === 'R' && b) (put(s.gone, a), put(s.add, b));
        else if (kind[0] === 'C' && b) put(s.add, b);
        else put(s.touched, a);
      }
      return s;
    });
}
const LOG = ['log', '--reverse', '--no-merges', '--name-status', '--format=%x01%an%x1f%at%x1f%s'];

export async function growth(root: string, allows: (p: string) => boolean): Promise<Step[] | null> {
  // The newest 3000 are enough for a film; --reverse is applied after the limit.
  const out = await git(root, [...LOG, '-n', '3000']);
  return out === null ? null : readLog(out, allows);
}

export function riskOf(fixes: number, changes: number): MapFile['risk'] {
  if (fixes >= 4 || (fixes >= 3 && fixes / changes >= 0.4)) return 'often';
  return fixes >= 2 ? 'sometimes' : undefined;
}

export async function projectMap(root: string, all: string[], allows: (p: string) => boolean, now = Date.now()): Promise<ProjectMap> {
  const log = await git(root, [...LOG, `--since=${new Date(now - 180 * DAY).toISOString()}`]);
  const seen = new Map<string, {fixes: number; changes: number}>();
  for (const s of log === null ? [] : readLog(log, allows)) {
    // One commit that touches half the project says nothing about a single file.
    const files = [...s.add, ...s.touched];
    if (files.length > 40) continue;
    for (const f of files) {
      const n = seen.get(f) ?? {fixes: 0, changes: 0};
      n.changes++;
      if (FIX.test(s.text)) n.fixes++;
      seen.set(f, n);
    }
  }
  const known = new Set(all);
  // Code first when there is too much to show, then what changes most.
  const picked = [...all].sort((a, b) => Number(CODE.test(b)) - Number(CODE.test(a)) || (seen.get(b)?.changes ?? 0) - (seen.get(a)?.changes ?? 0) || a.localeCompare(b)).slice(0, MAP_FILES);
  const shown = new Set(picked);
  const files = picked.sort().map(path => {
    const {fixes, changes} = seen.get(path) ?? {fixes: 0, changes: 0};
    let uses: string[] = [];
    if (CODE.test(path)) {
      try {
        const file = join(root, path);
        if (statSync(file).size < READ_LIMIT) {
          uses = mentions(path, readFileSync(file, 'utf8'))
            .map(m => resolveMention(path, m, known))
            .filter((p): p is string => !!p && shown.has(p));
        }
      } catch {
        // gone since the list was made
      }
    }
    const risk = riskOf(fixes, changes);
    return {path, uses: [...new Set(uses)], fixes, changes, ...(risk ? {risk} : {})};
  });
  return {files, left: all.length - picked.length, hasGit: log !== null};
}

/** Which request to this person's own AI led to a line, and who last committed it. */
export async function why(root: string, path: string, line: number, text: string): Promise<Why> {
  const found: Why = {isSaved: false};
  const wanted = text.trim().slice(0, 200);
  if (wanted.length > 2) {
    try {
      const rows = readFileSync(join(privateDir(root), 'why.jsonl'), 'utf8').trimEnd().split('\n');
      for (let i = rows.length - 1; i >= 0; i--) {
        if (!rows[i].includes(JSON.stringify(path))) continue;
        const r = JSON.parse(rows[i]) as {at: number; path: string; ask: string | null; lines: string[]};
        if (r.path !== path || !r.lines.includes(wanted)) continue;
        // The first time it was written is why it is there; later edits may only have moved it. Keep looking.
        found.askedAt = r.at;
        found.asked = r.ask ?? undefined;
      }
    } catch {
      // nothing remembered here
    }
  }
  const blame = await git(root, ['blame', '--porcelain', '-L', `${line},${line}`, '--', path], 2_000_000);
  if (blame && !/^0{40}/.test(blame)) {
    const get = (k: string) => blame.match(new RegExp(`^${k} (.*)$`, 'm'))?.[1];
    found.isSaved = true;
    found.by = get('author');
    found.at = Number(get('author-time')) * 1000;
    found.commit = get('summary');
  }
  return found;
}
