// Where someone's cursor is in a project file, shown to teammates who have the same file open.
// Only the place, never any text. Passed along by the relay like other messages between laptops, never kept.
import {isSafeSharedPath, normalizePath} from './protocol';

/** Lines and columns count from 1 and 0. `path` null: not in a file any more. */
export type CursorMessage =
  | {kind: 'cursor'; path: string; line: number; col: number; toLine: number; toCol: number}
  | {kind: 'cursor'; path: null};

export function parseCursorMessage(raw: unknown): CursorMessage | null {
  const m = raw as Record<string, unknown> | null;
  if (!m || typeof m !== 'object' || m.kind !== 'cursor') return null;
  if (m.path === null) return {kind: 'cursor', path: null};
  const n = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 10_000_000;
  if (typeof m.path !== 'string' || !isSafeSharedPath(m.path)) return null;
  if (!n(m.line) || !n(m.col) || !n(m.toLine) || !n(m.toCol)) return null;
  return {kind: 'cursor', path: normalizePath(m.path), line: m.line as number, col: m.col as number, toLine: m.toLine as number, toCol: m.toCol as number};
}
