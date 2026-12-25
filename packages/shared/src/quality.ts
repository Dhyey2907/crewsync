// Group 4: project health, dependency guard and bug snapshots. All of it travels as `peer` messages:
// the relay passes them along and stores nothing. What arrives is untrusted, so parseQuality checks it.
import {isSafeSharedPath, looksSecret} from './protocol';

export type CheckName = 'build' | 'test';
export type CheckScript = {
  name: CheckName;
  state: 'waiting' | 'running' | 'passed' | 'failed' | 'stopped' | 'missing';
  ms?: number;
  /** The part of the output that says what went wrong, with secrets blanked out. */
  output?: string;
};
export type CheckRun = {id: string; by: string; at: number; done: boolean; scripts: CheckScript[]};

/** Whether this laptop runs checks: off (not allowed), changed (allowed, but the commands are different now), none (no scripts). */
export type CheckPermission = 'off' | 'ready' | 'changed' | 'none';

/** One package this laptop added, changed or removed since the version both sides had. null: not there. */
export type DepChange = {name: string; from: string | null; to: string | null};

export type QualityPayload =
  /** Sent on connecting: "tell me where you are". */
  | {kind: 'q_hello'}
  | {kind: 'q_status'; checks: CheckPermission; run: CheckRun | null; deps: DepChange[] | null}
  /** "Check everyone": carries no command. Each laptop decides for itself whether to run its own scripts. */
  | {kind: 'q_check'; id: string}
  /** One slice of a bug snapshot (base64 of its JSON). */
  | {kind: 'q_snapshot'; id: string; part: number; parts: number; data: string}
  | {kind: 'q_snapshot_answer'; id: string; ok: boolean; why?: string};

export const CHECK_OUTPUT_LIMIT = 6000;
export const SNAPSHOT_BYTES_LIMIT = 2_000_000; // all files together
export const SNAPSHOT_FILES_LIMIT = 20;
export const SNAPSHOT_PART_BYTES = 192_000;
const SNAPSHOT_PARTS_LIMIT = 24;

const PKG_NAME = /^(@[a-z0-9~-][a-z0-9._~-]*\/)?[a-zA-Z0-9~_-][a-zA-Z0-9._~-]*$/;
export const isPackageName = (n: unknown): n is string => typeof n === 'string' && n.length <= 214 && PKG_NAME.test(n);

/** A version as it may be shared: ranges and tags only. Addresses and folders can hold tokens or private paths. */
export function shareableVersion(v: string): string {
  return v.length <= 60 && /^[\w.^~<>=|*+ -]+$/.test(v) && !looksSecret(v) ? v : 'a custom source';
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const version = (v: unknown): v is string | null => v === null || str(v, 60);

export function parseRun(v: unknown): CheckRun | null {
  if (!isObj(v) || !str(v.id, 64) || !str(v.by, 64) || !num(v.at) || !Array.isArray(v.scripts) || v.scripts.length > 2) return null;
  const scripts: CheckScript[] = [];
  for (const s of v.scripts as unknown[]) {
    if (!isObj(s) || !['build', 'test'].includes(s.name as string)) return null;
    if (!['waiting', 'running', 'passed', 'failed', 'stopped', 'missing'].includes(s.state as string)) return null;
    scripts.push({
      name: s.name as CheckName,
      state: s.state as CheckScript['state'],
      ...(num(s.ms) ? {ms: s.ms} : {}),
      ...(str(s.output, CHECK_OUTPUT_LIMIT + 200) ? {output: s.output} : {}),
    });
  }
  return {id: v.id, by: v.by, at: v.at, done: v.done === true, scripts};
}

/** A quality message from someone else, checked and copied field by field; null if it isn't a sound one. */
export function parseQuality(p: unknown): QualityPayload | null {
  if (!isObj(p)) return null;
  switch (p.kind) {
    case 'q_hello':
      return {kind: 'q_hello'};
    case 'q_check':
      return str(p.id, 64) ? {kind: 'q_check', id: p.id} : null;
    case 'q_status': {
      if (!['off', 'ready', 'changed', 'none'].includes(p.checks as string)) return null;
      const run = p.run === null ? null : parseRun(p.run);
      if (p.run !== null && !run) return null;
      let deps: DepChange[] | null = null;
      if (p.deps !== null) {
        if (!Array.isArray(p.deps) || p.deps.length > 500) return null;
        deps = [];
        for (const d of p.deps as unknown[]) {
          if (!isObj(d) || !isPackageName(d.name) || !version(d.from) || !version(d.to)) return null;
          deps.push({name: d.name, from: d.from, to: d.to});
        }
      }
      return {kind: 'q_status', checks: p.checks as CheckPermission, run, deps};
    }
    case 'q_snapshot':
      if (!str(p.id, 64) || !Number.isInteger(p.part) || !Number.isInteger(p.parts) || typeof p.data !== 'string') return null;
      if ((p.parts as number) < 1 || (p.parts as number) > SNAPSHOT_PARTS_LIMIT || (p.part as number) < 0 || (p.part as number) >= (p.parts as number)) return null;
      if (p.data.length > Math.ceil(SNAPSHOT_PART_BYTES / 3) * 4 + 4) return null;
      return {kind: 'q_snapshot', id: p.id, part: p.part as number, parts: p.parts as number, data: p.data};
    case 'q_snapshot_answer':
      return str(p.id, 64) && typeof p.ok === 'boolean' ? {kind: 'q_snapshot_answer', id: p.id, ok: p.ok, ...(str(p.why, 200) ? {why: p.why} : {})} : null;
    default:
      return null;
  }
}

// ---- dependency guard ----

export type PackageClash = {name: string; who: string; mine: string | null; theirs: string | null; same: boolean};

/** Packages both you and someone else changed. `same`: you both ended up on the same version. */
export function packageClashes(mine: DepChange[] | null, others: Array<{who: string; deps: DepChange[] | null}>): PackageClash[] {
  const my = new Map((mine ?? []).map(d => [d.name, d]));
  const out: PackageClash[] = [];
  for (const o of others) {
    for (const d of o.deps ?? []) {
      const m = my.get(d.name);
      if (m) out.push({name: d.name, who: o.who, mine: m.to, theirs: d.to, same: m.to === d.to});
    }
  }
  return out.sort((a, b) => Number(a.same) - Number(b.same) || a.name.localeCompare(b.name));
}

// ---- bug snapshots ----

export type BugSnapshot = {error: string; steps: string; terminal: string; files: Array<{path: string; text: string}>};

/** Names Windows treats specially (streams, devices, trailing dots) never become files here. */
export function isSafeFileName(path: string): boolean {
  if (!isSafeSharedPath(path) || /[<>:"|?*\\\x00-\x1f]/.test(path)) return false;
  return path.split('/').every(p => p !== '.' && !/[. ]$/.test(p) && !/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(p));
}

export function parseSnapshot(raw: string): BugSnapshot | null {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(v) || !str(v.error, 8000) || !str(v.steps, 8000) || !str(v.terminal, 40_000)) return null;
  if (!Array.isArray(v.files) || v.files.length > SNAPSHOT_FILES_LIMIT) return null;
  const files: BugSnapshot['files'] = [];
  const seen = new Set<string>();
  let size = 0;
  for (const f of v.files as unknown[]) {
    if (!isObj(f) || typeof f.path !== 'string' || typeof f.text !== 'string' || !isSafeFileName(f.path)) return null;
    const key = f.path.toLowerCase();
    size += f.text.length;
    if (seen.has(key) || size > SNAPSHOT_BYTES_LIMIT) return null;
    seen.add(key);
    files.push({path: f.path, text: f.text});
  }
  return {error: v.error, steps: v.steps, terminal: v.terminal, files};
}
