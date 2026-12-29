// Reads what others left for the window (the AI's hooks and tools, the running app). Nothing in it is trusted.
import {cleanLine} from '@crewsync/shared';

export type Limit = {used: number; resets: number | null};
export type Limits = {five: Limit | null; week: Limit | null; at: number};
export type Watch = {kind: 'task' | 'file' | 'person'; id: string; label: string; then: string; at: number; during?: string};

const limit = (v: unknown): Limit | null => {
  const l = v as Limit | null;
  return l && typeof l.used === 'number' && l.used >= 0 && l.used <= 100 ? {used: l.used, resets: typeof l.resets === 'number' ? l.resets : null} : null;
};
export function readLimits(raw: string): Limits | null {
  try {
    const j = JSON.parse(raw) as Limits;
    return typeof j.at === 'number' ? {five: limit(j.five), week: limit(j.week), at: j.at} : null;
  } catch {
    return null;
  }
}
/** One line per thing to wait for, as the AI's tool wrote it. */
export function readWatches(raw: string, since: number): Watch[] {
  return raw.split('\n').flatMap(l => {
    try {
      const w = JSON.parse(l) as Watch;
      const ok = ['task', 'file', 'person'].includes(w.kind) && [w.id, w.label, w.then].every(s => typeof s === 'string' && s.length > 0 && s.length <= 700) && typeof w.at === 'number' && w.at >= since;
      return ok ? [{kind: w.kind, id: w.id, label: w.label, then: w.then, at: w.at}] : [];
    } catch {
      return [];
    }
  });
}

export type AppError = {id: string; text: string; page: string; at: string; count: number; last: number};
const KEEP = 30;

/** Without the query: it can hold tokens. */
const place = (url: string) => (URL.canParse(url) ? new URL(url).pathname : '');

export function addError(list: AppError[], raw: {message: string; source: string; line: number; page: string}, now: number): AppError[] {
  const text = cleanLine(raw.message.replace(/^(Uncaught( \(in promise\))?\s*)+/, '').replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/g, '$1'), 300);
  if (!text) return list;
  const file = place(raw.source);
  const at = file && raw.line ? `${file}:${raw.line}` : file;
  const page = place(raw.page) || '/';
  const old = list.find(e => e.text === text && e.at === at);
  if (old) return list.map(e => (e === old ? {...e, count: e.count + 1, last: now, page} : e));
  return [...list, {id: `${now.toString(36)}-${list.length}`, text, page, at, count: 1, last: now}].slice(-KEEP);
}
