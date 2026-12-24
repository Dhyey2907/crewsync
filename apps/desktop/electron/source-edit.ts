// Finds words and colours of the running app in the project's source, and writes the new ones there. Careful on
// purpose: when it isn't plain which place is meant, it changes nothing and the person's AI gets the job.
export type Source = {path: string; text: string};
export type TextFound = {kind: 'one'; path: string; line: number} | {kind: 'many'; paths: string[]} | {kind: 'none'};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LETTER: Record<string, string> = {'&': '(?:&amp;|&)', '<': '(?:&lt;|<)', '>': '(?:&gt;|>)', "'": "(?:\\\\'|&#0?39;|&apos;|&rsquo;|')", '"': '(?:\\\\"|&quot;|&#34;|")'};
const MARKUP = /\.(html?|vue|svelte|astro|[jt]sx|php|mdx?|hbs|ejs|njk|liquid)$/i;
export const TEXT_SOURCE = /\.(html?|vue|svelte|astro|m?[jt]sx?|c[jt]s|php|mdx?|json|ya?ml|hbs|ejs|njk|liquid|py|rb|txt)$/i;
export const STYLE_SOURCE = /\.(css|scss|sass|less|pcss|html?|vue|svelte|astro)$/i;
const NOT_SOURCE = /(^|\/)(dist|build|out|coverage|tests?|__tests__|vendor)\/|\.(test|spec|min)\.|(^|\/)(package(-lock)?|tsconfig[^/]*|composer)\.json$|lock\.ya?ml$/i;
export const isSource = (p: string) => !NOT_SOURCE.test(p);

type Place = {path: string; at: number; end: number; how: 'markup' | 'string' | 'loose'; quote?: string};
function places(files: Source[], words: string): Place[] {
  const parts = words.trim().split(/\s+/).map(w => [...w].map(c => LETTER[c] ?? escapeRe(c)).join(''));
  if (!parts[0]) return [];
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${parts.join('(?:\\s|&nbsp;|\\u00a0)+')}(?![\\p{L}\\p{N}])`, 'gu');
  const out: Place[] = [];
  for (const f of files) {
    for (const m of f.text.matchAll(re)) {
      const at = m.index;
      const end = at + m[0].length;
      const before = f.text[at - 1] ?? '';
      const after = f.text[end] ?? '';
      const left = f.text.slice(0, at).trimEnd().at(-1) ?? '';
      const right = f.text.slice(end).trimStart()[0] ?? '';
      if (`'"\``.includes(before) && before && before === after) out.push({path: f.path, at, end, how: 'string', quote: before});
      else if (MARKUP.test(f.path) && '>}'.includes(left) && '<{'.includes(right) && left && right) out.push({path: f.path, at, end, how: 'markup'});
      else out.push({path: f.path, at, end, how: 'loose'});
    }
  }
  return out;
}

function pick(files: Source[], words: string): Place | Place[] {
  const all = places(files, words);
  const sure = all.filter(p => p.how !== 'loose');
  if (sure.length === 1) return sure[0];
  if (sure.length > 1) return sure;
  // A whole sentence that stands somewhere once is it, a single word could be anything.
  return all.length === 1 && words.trim().split(/\s+/).length >= 3 ? all[0] : all;
}

export function findText(files: Source[], words: string): TextFound {
  const p = pick(files, words);
  if (Array.isArray(p)) return p.length ? {kind: 'many', paths: [...new Set(p.map(x => x.path))]} : {kind: 'none'};
  return {kind: 'one', path: p.path, line: files.find(f => f.path === p.path)!.text.slice(0, p.at).split('\n').length};
}

/** The file with the new words in it, written so they can't turn into code. Null when that isn't certain. */
export function changeText(files: Source[], words: string, next: string): {path: string; text: string} | null {
  const p = pick(files, words);
  if (Array.isArray(p)) return null;
  const f = files.find(x => x.path === p.path)!;
  let put = next.replace(/\s+/g, ' ').trim();
  if (p.how === 'string') {
    const isAttribute = f.text[p.at - 2] === '=';
    if (isAttribute && /["'\\&<>`]/.test(put)) return null;
    if (!isAttribute) {
      put = put.replace(/\\/g, '\\\\').replaceAll(p.quote!, `\\${p.quote}`);
      if (p.quote === '`') put = put.replace(/\$\{/g, '\\${');
    }
  } else if (MARKUP.test(f.path)) {
    put = put.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    if (/\.([jt]sx|svelte|astro|mdx|vue)$/i.test(f.path)) put = put.replace(/\{/g, '&#123;').replace(/\}/g, '&#125;');
  } else if (/["'`\\<>{}]/.test(put)) return null;
  return {path: f.path, text: f.text.slice(0, p.at) + put + f.text.slice(p.end)};
}

// ---- colours ----

export const COLOUR = /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})(?![\w-])|\b(?:rgb|hsl)a?\([^()]*\)/gi;
/** "r,g,b,a" for a colour written in any of the usual ways, or null. */
export function canon(raw: string): string | null {
  const s = raw.trim().toLowerCase();
  if (s[0] === '#') {
    const h = s.slice(1);
    const full = h.length <= 4 ? [...h].map(c => c + c).join('') : h;
    if (!/^([\da-f]{6}|[\da-f]{8})$/.test(full)) return null;
    const n = (i: number) => parseInt(full.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), full.length === 8 ? Math.round((n(6) / 255) * 100) / 100 : 1].join();
  }
  const m = s.match(/^(rgb|hsl)a?\(([^()]*)\)$/);
  const v = m?.[2].split(/[\s,/]+/).filter(Boolean);
  if (!m || !v || v.length < 3 || v.length > 4 || v.some(x => !/^-?[\d.]+(%|deg)?$/.test(x))) return null;
  const a = v[3] === undefined ? 1 : Math.round((v[3].endsWith('%') ? parseFloat(v[3]) / 100 : parseFloat(v[3])) * 100) / 100;
  if (m[1] === 'rgb') return [...v.slice(0, 3).map(x => Math.round(x.endsWith('%') ? parseFloat(x) * 2.55 : parseFloat(x))), a].join();
  const [h, sat, l] = [((parseFloat(v[0]) % 360) + 360) % 360, parseFloat(v[1]) / 100, parseFloat(v[2]) / 100];
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round((l - sat * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255);
  };
  return [f(0), f(8), f(4), a].join();
}
export function toHex(c: string): string {
  const [r, g, b, a] = c.split(',').map(Number);
  return `#${[r, g, b, ...(a < 1 ? [Math.round(a * 255)] : [])].map(n => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0')).join('')}`;
}
/** Every file in which one of the colours stands, with the new ones in place, and the colours that are nowhere. */
export function changeColours(files: Source[], change: Record<string, string>): {files: Source[]; missing: string[]} {
  const found = new Set<string>();
  const out = files.flatMap(f => {
    const text = f.text.replace(COLOUR, raw => {
      const c = canon(raw);
      if (!c || !Object.hasOwn(change, c)) return raw;
      found.add(c);
      return toHex(change[c]);
    });
    return text === f.text ? [] : [{path: f.path, text}];
  });
  return {files: out, missing: Object.keys(change).filter(c => !found.has(c))};
}
