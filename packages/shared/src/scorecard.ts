// The AI scorecard: what each person's AI finished on the board, and how often it needed a fix later. Counted from
// the room's own board, so it says who did what here and nothing about how good an AI is in general.
import type {BoardTask, Member} from './protocol';

export type Score = {who: string; agent: string; kind: string; done: number; fixes: number};

const KINDS: Array<[string, RegExp]> = [
  ['Tests', /\b(tests?|testing|coverage|e2e)\b/i],
  ['Docs', /\b(docs?|readme|documentation|changelog|guide)\b/i],
  ['Backend', /\b(api|server|database|sql|endpoints?|backend|auth|queries|query|migrations?)\b/i],
  ['Design', /\b(design|colou?rs?|logo|icons?|fonts?|layout|spacing)\b/i],
  ['Frontend', /\b(page|button|form|menu|screen|frontend|ui|css|component|header|footer|navbar?)\b/i],
];
/** What sort of work a task was: its role on the board if it has one, else from its words. */
export function workKind(t: Pick<BoardTask, 'kind' | 'role' | 'title' | 'detail'>): string {
  if (t.kind === 'bug') return 'Bugs';
  if (t.role) return t.role;
  return KINDS.find(([, re]) => re.test(t.title))?.[0] ?? 'Other';
}

export function scorecard(board: BoardTask[], members: Member[]): Score[] {
  const out = new Map<string, Score>();
  const repaired = new Set(board.flatMap(t => (t.fixes ? [t.fixes] : [])));
  for (const t of board) {
    if (t.status !== 'done' || !t.owner) continue;
    const agent = t.agent ?? members.find(m => m.id === t.owner)?.agent ?? 'unknown';
    const kind = workKind(t);
    const key = `${t.owner} ${agent} ${kind}`;
    const s = out.get(key) ?? {who: t.owner, agent, kind, done: 0, fixes: 0};
    s.done++;
    if (repaired.has(t.id)) s.fixes++;
    out.set(key, s);
  }
  return [...out.values()].sort((a, b) => b.done - a.done || a.fixes - b.fixes || a.kind.localeCompare(b.kind));
}

/** For each kind of work, whose AI did best here: the smallest share that needed a fix, then the most done. Needs three tasks. */
export function bestAt(scores: Score[], atLeast = 3): Score[] {
  const best = new Map<string, Score>();
  for (const s of scores) {
    if (s.done < atLeast || s.kind === 'Other') continue;
    const b = best.get(s.kind);
    const share = s.fixes / s.done;
    if (!b || share < b.fixes / b.done || (share === b.fixes / b.done && s.done > b.done)) best.set(s.kind, s);
  }
  return [...best.values()];
}
