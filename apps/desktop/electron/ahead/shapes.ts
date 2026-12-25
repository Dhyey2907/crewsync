// The contract check: what a file offers to other files (functions, types), read from its text, and which changes to
// that break someone who uses it. It reads names, not meaning, so it stays quiet about anything it is unsure of.
import type {Shape} from '@crewsync/shared';
import {mentions, resolveMention} from '../explore';

export type Sig = {kind: 'function' | 'type' | 'class' | 'value'; parts: string[] | null}; // parts: "a", "b?", "...c", "{x, y?}"
/** `calls`: how many things each call hands over, where that can be counted. */
export type Use = {path: string; line: number; text: string; calls?: number[]};
const CODE = /\.(m?[jt]sx?|c[jt]s|py)$/i;
export const hasShapes = (p: string) => CODE.test(p) && !/\.d\.ts$|\.min\.js$/i.test(p);

/** Comments and what is inside quotes, blanked out, so brackets and names in them don't count. Same length. */
export function bare(text: string, isPython = false): string {
  const re = isPython ? /("""|\'\'\')[\s\S]*?\1|#[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g : /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g;
  return text.replace(re, m => (/^["'`]/.test(m) ? m[0] + ' '.repeat(Math.max(0, m.length - 2)) + (m.length > 1 ? m[m.length - 1] : '') : m.replace(/[^\n]/g, ' ')));
}

const OPEN: Record<string, string> = {'(': ')', '[': ']', '{': '}'};
/** The text between the bracket at `i` and the one that closes it. */
function inside(s: string, i: number): string | null {
  const stack = [OPEN[s[i]]];
  for (let k = i + 1; k < s.length; k++) {
    if (OPEN[s[k]]) stack.push(OPEN[s[k]]);
    else if (s[k] === stack[stack.length - 1]) {
      stack.pop();
      if (!stack.length) return s.slice(i + 1, k);
    } else if (/[)\]}]/.test(s[k])) return null;
  }
  return null;
}
/** Cuts at a character that is not inside brackets (or a type's < >). */
function cut(s: string, at: RegExp): string[] {
  const out = [''];
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (/[([{<]/.test(c)) depth++;
    else if (/[)\]}]/.test(c) || (c === '>' && s[i - 1] !== '=')) depth = Math.max(0, depth - 1);
    if (depth === 0 && at.test(c)) out.push('');
    else out[out.length - 1] += c;
  }
  return out;
}

function param(raw: string): string {
  let p = raw.replace(/@[\w.]+(\([^)]*\))?/g, '').replace(/\b(public|private|protected|readonly|override)\s+/g, '').trim();
  const rest = p.startsWith('...');
  if (rest) p = p.slice(3).trim();
  if (p.startsWith('{')) {
    const body = inside(p, 0) ?? '';
    const after = p.slice(body.length + 2);
    const names = cut(body, /,/).map(x => x.trim()).filter(Boolean).map(x => (x.startsWith('...') ? x : x.split(/[:=]/)[0].trim() + (x.includes('=') ? '?' : '')));
    return `{${names.join(', ')}}${/=(?!>)/.test(after.replace(/=>/g, '')) ? '?' : ''}`;
  }
  if (p.startsWith('[')) return '[]';
  const name = p.match(/^[\w$]+/)?.[0] ?? '_';
  const isFree = /^[\w$]+\s*\?/.test(p) || /=/.test(p.replace(/=>/g, ''));
  return rest ? `...${name}` : `${name}${isFree ? '?' : ''}`;
}
const params = (s: string) => cut(s, /,/).filter(x => x.trim()).map(param).filter(x => x !== 'this');
/** Names in a type's body: "id", "name?". */
const members = (body: string) =>
  cut(body, /[;,\n]/)
    .map(m => m.trim().match(/^(?:readonly\s+)?([\w$]+)\s*(\?)?\s*[:(]/))
    .flatMap(m => (m ? [`${m[1]}${m[2] ?? ''}`] : []));

function fromPython(text: string): Map<string, Sig> {
  const out = new Map<string, Sig>();
  const s = bare(text, true);
  for (const m of s.matchAll(/^(?:async\s+)?def\s+([A-Za-z]\w*)\s*\(/gm)) {
    const body = inside(s, m.index + m[0].length - 1);
    if (body === null) continue;
    let named = false;
    const ps = cut(body, /,/).map(x => x.trim()).filter(Boolean).flatMap(x => {
      if (x === '/' ) return [];
      if (x === '*') return (named = true), [];
      if (x.startsWith('**')) return [];
      if (x.startsWith('*')) return (named = true), [`...${x.slice(1).split(':')[0].trim()}`];
      return [`${x.match(/^\w+/)?.[0] ?? '_'}${x.includes('=') || named ? '?' : ''}`];
    });
    out.set(m[1], {kind: 'function', parts: ps});
  }
  for (const m of s.matchAll(/^class\s+([A-Za-z]\w*)/gm)) out.set(m[1], {kind: 'class', parts: null});
  return out;
}

/** What a file offers, by name ("default" for the default one). */
export function offers(path: string, text: string): Map<string, Sig> {
  if (/\.py$/i.test(path)) return fromPython(text);
  const out = new Map<string, Sig>();
  const s = bare(text);
  const local = new Map<string, Sig>();
  const read = (from: number): {name: string; sig: Sig} | null => {
    const t = s.slice(from, from + 40_000);
    let m = t.match(/^(?:declare\s+)?(?:async\s+)?function\s*\*?\s*([\w$]*)\s*(?=[(<])/);
    if (m) {
      const at = t.indexOf('(', t[m[0].length] === '<' ? m[0].length + skipAngles(t.slice(m[0].length)) : m[0].length);
      const body = at < 0 ? null : inside(t, at);
      return {name: m[1], sig: {kind: 'function', parts: body === null ? null : params(body)}};
    }
    m = t.match(/^(?:declare\s+)?(?:abstract\s+)?class\s*([\w$]*)[^{]*/);
    if (m) {
      const body = inside(t, m[0].length);
      const c = body?.match(/\bconstructor\s*(?=\()/);
      return {name: m[1], sig: {kind: 'class', parts: c ? params(inside(body!, c.index! + c[0].length) ?? '') : null}};
    }
    m = t.match(/^(?:declare\s+)?interface\s+([\w$]+)[^{]*/);
    if (m) return {name: m[1], sig: {kind: 'type', parts: members(inside(t, m[0].length) ?? '')}};
    m = t.match(/^(?:declare\s+)?type\s+([\w$]+)\s*(?:<[^=]*>)?\s*=\s*/);
    if (m) {
      const body = t[m[0].length] === '{' ? inside(t, m[0].length) : null;
      // "A & {…}" or a union says more than its first braces: only note that it is there.
      const isPlain = body !== null && !/^\s*[&|]/.test(t.slice(m[0].length + body.length + 2));
      return {name: m[1], sig: {kind: 'type', parts: isPlain ? members(body) : null}};
    }
    m = t.match(/^(?:declare\s+)?(?:const|let|var|enum|const\s+enum)\s+([\w$]+)/);
    if (m) {
      const eq = t.slice(m[0].length).match(/^\s*=\s*(?:async\s*)?(?:function\s*\*?\s*[\w$]*\s*)?(?=\()/);
      const at = m[0].length + (eq?.[0].length ?? 0);
      const body = eq ? inside(t, at) : null;
      const isFn = body !== null && (/function/.test(eq![0]) || /^\s*(:[^=;{]*)?=>/.test(t.slice(at + body.length + 2)));
      return {name: m[1], sig: isFn ? {kind: 'function', parts: params(body)} : {kind: 'value', parts: null}};
    }
    return null;
  };
  for (const m of s.matchAll(/^(export\s+)?(default\s+)?(?=(?:declare\s+|async\s+|abstract\s+)*(?:function|class|interface|type|const|let|var|enum)\b)/gm)) {
    const r = read(m.index + m[0].length);
    if (!r) continue;
    if (r.name) local.set(r.name, r.sig);
    if (m[2]) out.set('default', r.sig);
    else if (m[1] && r.name) out.set(r.name, r.sig);
  }
  const unsure: Sig = {kind: 'value', parts: null};
  for (const m of s.matchAll(/^export\s+(?:type\s+)?\{([^}]*)\}/gm))
    for (const x of m[1].split(',')) {
      const [a, b] = x.trim().replace(/^type\s+/, '').split(/\s+as\s+/);
      if (a) out.set(b ?? a, local.get(a) ?? unsure);
    }
  const d = s.match(/^export\s+default\s+([\w$]+)\s*;?\s*$/m);
  if (d) out.set('default', local.get(d[1]) ?? unsure);
  else if (/^export\s+default\b/m.test(s) && !out.has('default')) out.set('default', unsure);
  for (const m of s.matchAll(/^(?:module\.)?exports\.([\w$]+)\s*=/gm)) out.set(m[1], local.get(m[1]) ?? unsure);
  return out;
}
function skipAngles(t: string): number {
  let depth = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '<') depth++;
    else if (t[i] === '>' && t[i - 1] !== '=' && --depth === 0) return i + 1;
  }
  return 0;
}

const nameOf = (p: string) => p.replace(/\?$/, '');
const objectNames = (p: string) => (p.startsWith('{') ? p.replace(/^\{|\}\??$/g, '').split(', ').filter(Boolean) : null);
export const say = (name: string, s: Sig) => (s.kind === 'type' && s.parts ? `${name} {${s.parts.join(', ')}}` : s.parts ? `${name}(${s.parts.join(', ')})` : name).slice(0, 600);

/** Does this change break code that uses the old one? */
export function breaks(a: Sig, b: Sig, isPython = false): boolean {
  if (!a.parts || !b.parts || a.kind !== b.kind) return false; // can't tell, so say nothing
  if (a.kind === 'type') {
    const now = new Map(b.parts.map(p => [nameOf(p), p.endsWith('?')]));
    const was = new Set(a.parts.map(nameOf));
    return a.parts.some(p => !now.has(nameOf(p))) || b.parts.some(p => !p.endsWith('?') && !was.has(nameOf(p)));
  }
  const free = (p: string) => p.endsWith('?') || p.startsWith('...');
  if (b.parts.filter(p => !free(p)).length > a.parts.filter(p => !free(p)).length) return true;
  if (b.parts.length < a.parts.length && !b.parts.some(p => p.startsWith('...'))) return true;
  return a.parts.some((p, i) => {
    const q = b.parts![i];
    if (!q) return false;
    const [x, y] = [objectNames(p), objectNames(q)];
    if (x && y) return !y.some(n => n.startsWith('...')) && x.some(n => !n.startsWith('...') && !y.some(k => nameOf(k) === nameOf(n)));
    // Another name in the same place is fine, unless the old one moved (or Python calls it by name).
    return nameOf(p) !== nameOf(q) && (isPython || b.parts!.some((k, j) => j !== i && nameOf(k) === nameOf(p)));
  });
}

/** The changes to one file that can break others. `after` null: the file is gone. */
export function brokenShapes(path: string, before: string, after: string | null): Shape[] {
  const was = offers(path, before);
  const now = after === null ? new Map<string, Sig>() : offers(path, after);
  const all = after !== null && /^export\s+\*/m.test(after); // "export * from": a name may have moved there
  const out: Shape[] = [];
  for (const [name, a] of was) {
    const b = now.get(name);
    if (!b) {
      if (!all) out.push({path, name, before: say(name, a), after: null});
    } else if (breaks(a, b, /\.py$/i.test(path))) out.push({path, name, before: say(name, a), after: say(name, b)});
  }
  return out;
}

/** Where a file uses what another one offers under this name. */
export function usesOf(path: string, text: string, target: string, name: string, files: Set<string>): Use | null {
  const wanted = mentions(path, text).filter(m => resolveMention(path, m, files) === target);
  if (!wanted.length) return null;
  const isPython = /\.py$/i.test(path);
  let s = bare(text, isPython);
  const lines = text.split('\n');
  const raw = (m: string) => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const locals = new Set<string>();
  let isWhole = false;
  let first = 0;
  for (const m of wanted) {
    const re = isPython ? new RegExp(`^\\s*from\\s+${raw(m)}\\s+import\\s+(\\([^)]*\\)|[^\\n]*)`, 'gm') : new RegExp(`\\b(?:import|export)\\b([^'"\`;]*?)\\bfrom\\s*["']${raw(m)}["']|\\b(?:const|let|var)\\s+([^=]+?)=\\s*(?:await\\s+import|require)\\(\\s*["']${raw(m)}["']`, 'g');
    for (const x of text.matchAll(re)) {
      s = s.slice(0, x.index) + x[0].replace(/[^\n]/g, ' ') + s.slice(x.index + x[0].length); // bringing it in is not using it
      const what = (x[1] ?? x[2] ?? '').trim();
      const line = text.slice(0, x.index).split('\n').length + (x[0].match(/^\n*/)?.[0].length ?? 0);
      const listed = isPython ? what.replace(/[()]/g, '') : (what.match(/\{([^}]*)\}/)?.[1] ?? '');
      for (const n of listed.split(',')) {
        const [a, b] = n.trim().replace(/^type\s+/, '').split(/\s+as\s+|\s*:\s*/);
        if (a === name) (locals.add(b ?? a), (first ||= line));
      }
      const d = what.replace(/^type\s+/, '').match(/^([\w$]+)/)?.[1];
      if (!isPython && name === 'default' && d) (locals.add(d), (first ||= line));
      const ns = what.match(/\*\s*as\s+([\w$]+)/)?.[1] ?? (x[2] && /^[\w$]+$/.test(what) ? what : null);
      if (ns) (locals.add(`${ns}.${name}`), (isWhole = true), (first ||= line));
    }
  }
  if (!locals.size) return null;
  // The first place it is really used, else the line that brings it in.
  const use = new RegExp(`(?<![\\w$.])(?:${[...locals].map(raw).join('|')})(?![\\w$])`);
  const at = s.split('\n').findIndex(l => use.test(l));
  if (at < 0 && isWhole && locals.size === 1) return null; // the file is known, but not this name
  const line = at < 0 ? first : at + 1;
  const calls: number[] = [];
  for (const m of s.matchAll(new RegExp(`(?<![\\w$.])(?:${[...locals].map(raw).join('|')})\\s*(?=\\()`, 'g'))) {
    const given = inside(s, m.index + m[0].length);
    if (given !== null && !/\.\.\.|(^|,)\s*\*/.test(given)) calls.push(cut(given, /,/).filter(x => x.trim()).length);
  }
  return {path, line, text: (lines[line - 1] ?? '').trim().slice(0, 160), calls};
}

/** The change is in my copy already: does this use still not fit? `isTouched`: the file that uses it changed too. */
export function stillBroken(now: Sig | undefined, use: Use, isTouched: boolean): boolean {
  if (!now) return true;
  if (now.kind !== 'type' && now.parts && use.calls?.length) {
    const least = now.parts.filter(p => !p.endsWith('?') && !p.startsWith('...')).length;
    const most = now.parts.some(p => p.startsWith('...')) ? Infinity : now.parts.length;
    if (use.calls.some(n => n < least || n > most)) return true;
  }
  return !isTouched; // someone changed that file as well, so it was likely put right
}
