// Putting a new version from disk together with what someone is typing, line by line, the way git does:
// changes in different places are combined, changes to the same lines are left for the person to decide.
import {diffArrays} from 'diff';

type Hunk = {from: number; to: number; lines: string[]};
/** What changed from `base`, as "replace base lines from..to with these". */
function hunks(base: string[], next: string[]): Hunk[] {
  const out: Hunk[] = [];
  let at = 0;
  let open: Hunk | null = null;
  for (const p of diffArrays(base, next)) {
    if (!p.added && !p.removed) {
      at += p.value.length;
      open = null;
      continue;
    }
    if (!open) out.push((open = {from: at, to: at, lines: []}));
    if (p.removed) {
      at += p.value.length;
      open.to = at;
    } else open.lines.push(...p.value);
  }
  return out;
}

/** The combined text, or null when both changed the same or neighbouring lines. */
export function merge(base: string, mine: string, theirs: string): string | null {
  if (mine === base || mine === theirs) return theirs;
  if (theirs === base) return mine;
  const b = base.split('\n');
  const all = [...hunks(b, mine.split('\n')).map(h => ({...h, by: 0})), ...hunks(b, theirs.split('\n')).map(h => ({...h, by: 1}))].sort((x, y) => x.from - y.from || x.to - y.to);
  const out: string[] = [];
  let at = 0;
  let last: (typeof all)[number] | null = null;
  for (const h of all) {
    if (last && last.by !== h.by && h.from <= last.to) {
      if (h.from === last.from && h.to === last.to && h.lines.join('\n') === last.lines.join('\n')) continue; // the same change twice
      return null;
    }
    out.push(...b.slice(at, h.from), ...h.lines);
    at = h.to;
    last = h;
  }
  return [...out, ...b.slice(at)].join('\n');
}

/** The differences line by line, as places in `from`, so a cursor between two of them stays where it is. */
export function lineChanges(from: string, to: string): Array<{from: number; to: number; insert: string}> {
  const lines = (t: string) => t.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const out: Array<{from: number; to: number; insert: string}> = [];
  let at = 0;
  let open: (typeof out)[number] | null = null;
  for (const p of diffArrays(lines(from), lines(to))) {
    const text = p.value.join('');
    if (!p.added && !p.removed) {
      at += text.length;
      open = null;
      continue;
    }
    if (!open) out.push((open = {from: at, to: at, insert: ''}));
    if (p.removed) {
      at += text.length;
      open.to = at;
    } else open.insert += text;
  }
  return out;
}
