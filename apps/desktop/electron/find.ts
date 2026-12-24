// Looking through the project's own files on this laptop: words for the search box, and files nothing seems to use.
// Callers pass only paths that may be read (no secrets, nothing from .gitignore).
import {readFile, stat} from 'node:fs/promises';
import {join, posix} from 'node:path';
import {mentions, resolveMention} from './explore';

export type FileHit = {path: string; line: number; text: string};
export type Unused = {path: string; size: number; at: number};

const READ_LIMIT = 400_000;
const TOTAL = 60_000_000;
const NOT_TEXT = /\.(png|jpe?g|gif|webp|avif|ico|icns|bmp|pdf|zip|gz|7z|rar|exe|dll|node|wasm|mp[34]|mov|webm|wav|ogg|m4a|woff2?|ttf|otf|eot|psd|sqlite|db|bin|jar|class|pyc|lockb)$/i;
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

async function* texts(root: string, files: string[]): AsyncGenerator<{path: string; text: string}> {
  let read = 0;
  for (const path of files) {
    if (NOT_TEXT.test(path) || read > TOTAL) continue;
    try {
      const file = join(root, path);
      if ((await stat(file)).size > READ_LIMIT) continue;
      const text = await readFile(file, 'utf8');
      read += text.length;
      if (!text.includes('\0')) yield {path, text};
    } catch {
      // gone since the list was made
    }
  }
}

/** Files whose name has all the words (line 0), then lines that have them all. */
export async function searchFiles(root: string, files: string[], query: string, isOld: () => boolean, most = 40): Promise<FileHit[]> {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (words.join('').length < 2) return [];
  const has = (s: string) => {
    const p = plain(s);
    return words.every(w => p.includes(w));
  };
  const hits: FileHit[] = files.filter(has).slice(0, 10).map(path => ({path, line: 0, text: ''}));
  for await (const {path, text} of texts(root, files.filter(f => !/(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(f)))) {
    if (isOld()) return [];
    if (!has(text)) continue;
    let here = 0;
    const lines = text.split('\n');
    for (let i = 0; i < lines.length && here < 3; i++) {
      if (!has(lines[i])) continue;
      here++;
      hits.push({path, line: i + 1, text: lines[i].trim().slice(0, 160)});
      if (hits.length >= most) return hits;
    }
  }
  return hits;
}

const PART = /\.(m?[jt]sx?|c[jt]s|vue|svelte|astro|css|scss|less|py|png|jpe?g|gif|webp|avif|svg|woff2?|ttf|otf|mp[34]|webm|wav|ogg|json)$/i;
// Started, found by name or read by a tool, without any file saying so.
const STARTS = /(^|\/)(index|main|app|server|start|setup|manage|wsgi|asgi|conftest|__init__|__main__|layout|page|route|loading|error|not-found|middleware|sw|service-worker|preload[^/]*|favicon[^/]*|icon[^/]*|apple-[^/]*|og[-_]?image[^/]*|opengraph-image|robots|sitemap|manifest|package(-lock)?|tsconfig[^/]*|jsconfig|composer|vercel|netlify|wrangler|turbo|nx|lerna|components|settings[^/]*)\.[^/]+$/i;
const BY_TOOLS = /(^|\/)(\.[^/]+|tests?|__tests__|__mocks__|spec|e2e|scripts|bin|migrations|pages|routes|api|app|locales?|i18n|fixtures|stories|docs?|examples?|\.github)\/|\.(test|spec|stories|config|d|setup)\.[^/]+$|(^|\/)\.[^/]+$/i;

/** Files whose name nothing in the project mentions. Careful: a name that turns up anywhere counts as used. */
export async function unusedFiles(root: string, files: string[]): Promise<Unused[]> {
  const all = new Set(files);
  const imported = new Set<string>();
  const seen = new Map<string, string>(); // word → the only file that has it, or '*'
  for await (const {path, text} of texts(root, files)) {
    for (const m of mentions(path, text)) {
      const to = resolveMention(path, m, all);
      if (to) imported.add(to);
    }
    for (const [w] of text.matchAll(/[\p{L}\p{N}_$@.-]+/gu)) {
      const word = w.replace(/^\.+|\.+$/g, '');
      const at = seen.get(word);
      if (at === undefined) seen.set(word, path);
      else if (at !== path) seen.set(word, '*');
    }
  }
  const isSaid = (word: string, self: string) => {
    const at = seen.get(word);
    return at !== undefined && at !== self;
  };
  const out: Unused[] = [];
  for (const path of files) {
    const name = posix.basename(path);
    const stem = name.replace(/\.[^.]+$/, '');
    if (!PART.test(path) || STARTS.test(path) || BY_TOOLS.test(path) || imported.has(path) || !/^[\p{L}\p{N}_$@.-]+$/u.test(name)) continue;
    if (isSaid(name, path) || isSaid(stem, path)) continue;
    try {
      const s = await stat(join(root, path));
      out.push({path, size: s.size, at: s.mtimeMs});
    } catch {
      // gone
    }
  }
  return out.sort((a, b) => b.size - a.size);
}
