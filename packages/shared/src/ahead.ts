// Early warnings and test runs between two laptops. All of it travels as `peer` messages: the relay passes them
// along and stores nothing. What arrives is untrusted, so parseAhead checks it and copies it field by field.
import {parseRun, isPackageName, isSafeFileName} from './quality';
import type {CheckRun} from './quality';
import {looksSecret} from './protocol';

/** Lines of the saved version that a change replaces, and a fingerprint of what came instead. Never the code itself. */
export type Edit = {from: number; count: number; print: string};
/** `base` is the saved version both would have to start from; line numbers only mean something against that. */
export type EditedFile = {path: string; base: string; edits: Edit[]};

/** Something other files can use, and how it changed: names only, never values. `after` null: it is gone. */
export type Shape = {path: string; name: string; before: string; after: string | null};

export type Installed = {dir: string; name: string; version: string};
/** The name of a setting in an environment file. Its value never leaves the laptop. */
export type SettingName = {name: string; file: string};

export type AheadStatus = {
  edits: EditedFile[] | null; // null: this person has it switched off
  shapes: Shape[] | null;
  installed: Installed[] | null;
  names: SettingName[] | null;
};

export type TryFile = {path: string; hash: string};
export type TryCommand = {name: string; run: string};
export type AheadPayload =
  | {kind: 'a_hello'}
  | ({kind: 'a_status'} & AheadStatus)
  /** "Run my version on your laptop?" with every command it would run. Nothing happens until the other person says yes. */
  | {kind: 't_ask'; id: string; commands: TryCommand[]; files: TryFile[]}
  | {kind: 't_need'; id: string; paths: string[]}
  | {kind: 't_state'; id: string; state: 'asked' | 'no' | 'running' | 'done' | 'failed'; why?: string; run?: CheckRun}
  | {kind: 't_stop'; id: string}
  /** One slice of a bundle of files: a version to test, or the unfinished work of a task that was swapped. */
  | {kind: 'b_part'; id: string; what: 'try' | 'swap'; part: number; parts: number; data: string};

export const BUNDLE_BYTES = 8_000_000;
export const BUNDLE_PART_BYTES = 192_000;
export const TRY_FILES = 3000;
export const EDIT_FILES = 200;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const int = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
const path = (v: unknown): v is string => typeof v === 'string' && isSafeFileName(v);
const hash = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{16,64}$/.test(v);
const id = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-zA-Z-]{8,64}$/.test(v);

export const isSettingName = (n: unknown): n is string => typeof n === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(n) && !looksSecret(n);
export const isExactVersion = (v: unknown): v is string => typeof v === 'string' && v.length <= 60 && /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.test(v);

/** A list where every entry has to be sound; null means "off", undefined "not sound". */
function list<T>(v: unknown, max: number, one: (x: Obj) => T | null): T[] | null | undefined {
  if (v === null) return null;
  if (!Array.isArray(v) || v.length > max) return undefined;
  const out: T[] = [];
  for (const x of v as unknown[]) {
    const t = isObj(x) ? one(x) : null;
    if (!t) return undefined;
    out.push(t);
  }
  return out;
}

export function parseAhead(p: unknown): AheadPayload | null {
  if (!isObj(p)) return null;
  switch (p.kind) {
    case 'a_hello':
      return {kind: 'a_hello'};
    case 'a_status': {
      const edits = list(p.edits, EDIT_FILES, f => {
        const e = path(f.path) && (f.base === 'new' || hash(f.base)) ? list(f.edits, 400, x => (int(x.from, 1e7) && int(x.count, 1e7) && hash(x.print) ? {from: x.from, count: x.count, print: x.print} : null)) : null;
        return e ? {path: f.path as string, base: f.base as string, edits: e} : null;
      });
      const shapes = list(p.shapes, 300, s => (path(s.path) && str(s.name, 100) && str(s.before, 600) && (s.after === null || str(s.after, 600)) ? {path: s.path, name: s.name, before: s.before, after: s.after as string | null} : null));
      const installed = list(p.installed, 600, s => ((s.dir === '' || path(s.dir)) && isPackageName(s.name) && isExactVersion(s.version) ? {dir: s.dir as string, name: s.name, version: s.version} : null));
      const names = list(p.names, 300, s => (isSettingName(s.name) && str(s.file, 200) && path(s.file) ? {name: s.name, file: s.file} : null));
      if (edits === undefined || shapes === undefined || installed === undefined || names === undefined) return null;
      return {kind: 'a_status', edits, shapes, installed, names};
    }
    case 't_ask': {
      const files = list(p.files, TRY_FILES, f => (path(f.path) && hash(f.hash) ? {path: f.path, hash: f.hash} : null));
      const commands = list(p.commands, 6, c => (str(c.name, 20) && /^[a-z]+$/.test(c.name) && str(c.run, 1000) ? {name: c.name, run: c.run} : null));
      if (!id(p.id) || !files?.length || !commands?.length) return null;
      return {kind: 't_ask', id: p.id, commands, files};
    }
    case 't_need':
      return id(p.id) && Array.isArray(p.paths) && p.paths.length <= TRY_FILES && p.paths.every(path) ? {kind: 't_need', id: p.id, paths: p.paths as string[]} : null;
    case 't_state': {
      if (!id(p.id) || !['asked', 'no', 'running', 'done', 'failed'].includes(p.state as string)) return null;
      const run = p.run === undefined ? undefined : parseRun(p.run);
      if (run === null) return null;
      return {kind: 't_state', id: p.id, state: p.state as 'asked', ...(str(p.why, 300) ? {why: p.why} : {}), ...(run ? {run} : {})};
    }
    case 't_stop':
      return id(p.id) ? {kind: 't_stop', id: p.id} : null;
    case 'b_part': {
      const parts = Math.ceil((BUNDLE_BYTES * 1.4 + 1_000_000) / BUNDLE_PART_BYTES);
      if (!id(p.id) || (p.what !== 'try' && p.what !== 'swap') || !int(p.parts, parts) || p.parts < 1 || !int(p.part, p.parts - 1)) return null;
      return typeof p.data === 'string' && p.data.length <= Math.ceil(BUNDLE_PART_BYTES / 3) * 4 + 4 ? {kind: 'b_part', id: p.id, what: p.what, part: p.part, parts: p.parts, data: p.data} : null;
    }
    default:
      return null;
  }
}

// ---- two people's unfinished changes ----

export type EditClash = {path: string; who: string; mine: [number, number]; theirs: [number, number]};

/**
 * Places both changed, or changed right next to each other, in the same saved version of a file. Git could not
 * join those by itself. The very same change on both sides is fine.
 */
export function editClashes(mine: EditedFile[] | null, others: Array<{who: string; edits: EditedFile[] | null}>): EditClash[] {
  const my = new Map((mine ?? []).map(f => [f.path, f]));
  const out: EditClash[] = [];
  const span = (e: Edit): [number, number] => [e.from, e.from + Math.max(e.count, 1) - 1];
  for (const o of others) {
    for (const f of o.edits ?? []) {
      const m = my.get(f.path);
      if (!m || m.base !== f.base) continue;
      const hit = m.edits.flatMap(a => f.edits.map(b => [a, b] as const)).find(([a, b]) => {
        if (a.from === b.from && a.count === b.count && a.print === b.print) return false;
        // For added lines git gives the line before them, so they touch that line and the one after.
        const end = (e: Edit) => (e.count ? e.from + e.count : e.from + 1);
        const start = (e: Edit) => (e.count ? e.from : e.from + 1);
        return start(a) <= end(b) && start(b) <= end(a);
      });
      if (hit) out.push({path: f.path, who: o.who, mine: span(hit[0]), theirs: span(hit[1])});
    }
  }
  return out;
}

// ---- same packages ----

export type VersionGap = {dir: string; name: string; who: string; mine: string; theirs: string};

/** Packages both have installed in the same place, in different versions. */
export function versionGaps(mine: Installed[] | null, others: Array<{who: string; installed: Installed[] | null}>): VersionGap[] {
  const my = new Map((mine ?? []).map(p => [`${p.dir} ${p.name}`, p.version]));
  return others.flatMap(o =>
    (o.installed ?? []).flatMap(p => {
      const v = my.get(`${p.dir} ${p.name}`);
      return v && v !== p.version ? [{dir: p.dir, name: p.name, who: o.who, mine: v, theirs: p.version}] : [];
    }),
  );
}

// ---- missing settings ----

export type MissingSetting = {name: string; file: string; who: string[]};

/** Settings friends have a line for and this laptop has not. */
export function missingSettings(mine: SettingName[] | null, others: Array<{who: string; names: SettingName[] | null}>): MissingSetting[] {
  if (!mine) return [];
  const have = new Set(mine.map(n => n.name));
  const out = new Map<string, MissingSetting>();
  for (const o of others) {
    for (const n of o.names ?? []) {
      if (have.has(n.name)) continue;
      const m = out.get(n.name) ?? {name: n.name, file: n.file, who: []};
      if (!m.who.includes(o.who)) m.who.push(o.who);
      out.set(n.name, m);
    }
  }
  return [...out.values()];
}

// ---- dead ends ----

const DEAD = 'Dead end: ';
/** A dead end is a "don't redo" note with fixed words, so every version of CrewSync can show it. */
export const deadEndText = (tried: string, why: string, files: string[] = []) => `${DEAD}${tried.trim()} Why it failed: ${why.trim()}${files.length ? ` (${files.join(', ')})` : ''}`;
export const isDeadEnd = (n: {kind: string; text: string}) => n.kind === 'dont-redo' && n.text.startsWith(DEAD);
const COMMON = new Set('about after again also because before being from have into just make more need only other over same should some task than that their them then there these they this trying tried using very want were what when where which while will with work would your failed page file files code dead'.split(' '));
const words = (s: string) => new Set((s.toLowerCase().match(/[a-z0-9][a-z0-9_-]{3,}/g) ?? []).filter(w => !COMMON.has(w)));

/** Dead ends that seem to be about this work: two words in common, or one of the files. */
export function deadEndsFor<N extends {kind: string; text: string}>(notes: N[], about: string, files: string[] = []): N[] {
  const w = words(about);
  return notes.filter(n => isDeadEnd(n) && (files.some(f => n.text.includes(f)) || [...words(n.text)].filter(x => w.has(x)).length >= 2)).slice(-5);
}
