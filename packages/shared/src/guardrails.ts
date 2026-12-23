// What the host decides for every AI in the room (rules, protected folders) and asking someone to undo
// what their AI did. Types, message checks and the small path helpers both sides use.
import {normalizePath} from './protocol';

export const RULES_LIMIT = 2000;
export const PROTECTED_LIMIT = 100;

/** Rules every AI in the room is told to follow. Written by the host, readable by everyone. */
export type RoomRules = {text: string; by: string; at: number};

/** A file or folder AIs may change only after the host says OK. */
export type ProtectedPath = {path: string; by: string; at: number};

/** Someone's AI wants to change something protected. */
export type AccessRequest = {
  id: string;
  by: string; // whose AI
  paths: string[]; // what it wants to change
  folders: string[]; // the protected entries that covers
  what: string; // short: "edit" or the first line of a command
  at: number;
  /** used: an "Allow once" that has been spent. */
  status: 'open' | 'once' | 'hour' | 'no' | 'used';
  answeredAt?: number;
  until?: number; // an answer runs out
};

/** "Please undo what your AI did to this file": answered by the person whose AI it was. */
export type UndoRequest = {
  id: string;
  from: string;
  to: string;
  path: string;
  changedAt: number; // when the change showed up in the room
  at: number;
  status: 'open' | 'done' | 'no';
};

export type GuardrailMessage =
  | {type: 'set_rules'; text: string} // host only; empty text takes the rules away
  | {type: 'remove_note'; id: string} // whoever wrote it, or the host
  | {type: 'protect'; path: string; on: boolean} // host only
  | {type: 'access_ask'; paths: string[]; what: string} // sent by the guard hook before a protected change
  | {type: 'access_answer'; id: string; answer: 'once' | 'hour' | 'no'} // host only
  | {type: 'undo_ask'; to: string; path: string; changedAt: number}
  | {type: 'undo_answer'; id: string; done: boolean};

/** The relay's answer to access_ask. */
export type AccessResult = {type: 'access_result'; allowed: boolean; why?: 'asked' | 'no'; folders: string[]; host?: string};

/** Is `path` this protected entry, or inside it? Windows and macOS ignore upper and lower case, so this does too. */
export function covers(entry: string, path: string): boolean {
  const e = normalizePath(entry).toLowerCase();
  const p = normalizePath(path).toLowerCase();
  return p === e || p.startsWith(`${e}/`);
}

/** A project-relative path that stays in the project; not the whole project. */
export function safeEntry(raw: string): string | null {
  const p = normalizePath(raw);
  if (!p || p === '.' || p.length > 300 || /[\0\r\n*?"<>|]/.test(p) || p.startsWith('/') || /^[A-Za-z]:/.test(p)) return null;
  return p.split('/').some(x => x === '' || x === '.' || x === '..') ? null : p;
}

export function parseGuardrailMessage(m: Record<string, unknown>): GuardrailMessage | null {
  const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
  switch (m.type) {
    case 'set_rules':
      return str(m.text, RULES_LIMIT) ? {type: 'set_rules', text: m.text.trim()} : null;
    case 'remove_note':
      return str(m.id, 64) ? {type: 'remove_note', id: m.id} : null;
    case 'protect': {
      const path = str(m.path, 300) ? safeEntry(m.path) : null;
      return path && typeof m.on === 'boolean' ? {type: 'protect', path, on: m.on} : null;
    }
    case 'access_ask': {
      if (!Array.isArray(m.paths) || !m.paths.length || m.paths.length > 50 || !str(m.what, 200)) return null;
      const paths = m.paths.map(p => (str(p, 400) ? safeEntry(p) : null));
      return paths.every((p): p is string => !!p) ? {type: 'access_ask', paths, what: m.what} : null;
    }
    case 'access_answer':
      if (!str(m.id, 64) || !['once', 'hour', 'no'].includes(m.answer as string)) return null;
      return {type: 'access_answer', id: m.id, answer: m.answer as 'once' | 'hour' | 'no'};
    case 'undo_ask': {
      const path = str(m.path, 400) ? safeEntry(m.path) : null;
      if (!path || !str(m.to, 64) || typeof m.changedAt !== 'number' || !Number.isFinite(m.changedAt)) return null;
      return {type: 'undo_ask', to: m.to, path, changedAt: m.changedAt};
    }
    case 'undo_answer':
      return str(m.id, 64) && typeof m.done === 'boolean' ? {type: 'undo_answer', id: m.id, done: m.done} : null;
    default:
      return null;
  }
}
