// The big picture of a project: its folders as boxes, and arrows for which folder uses which. Made from the same
// reading of the files as the map, so it is right for the files as they are now.
import type {MapFile} from '../electron/explore';

export type Box = {id: string; files: number; row: number; col: number};
export type Arrow = {from: string; to: string; count: number};
export type Picture = {boxes: Box[]; arrows: Arrow[]; rows: number; cols: number};

const MOST = 14;
const TOP = 'Top folder';
const folder = (path: string, depth: number) => path.split('/').slice(0, -1).slice(0, depth).join('/') || TOP;

export function bigPicture(files: MapFile[], most = MOST): Picture {
  // As deep as fits: the deepest level at which there are not too many boxes to read.
  const deepest = Math.max(1, ...files.map(f => f.path.split('/').length - 1));
  let depth = 1;
  for (let d = 2; d <= deepest && new Set(files.map(f => folder(f.path, d))).size <= most; d++) depth = d;
  const count = new Map<string, number>();
  for (const f of files) count.set(folder(f.path, depth), (count.get(folder(f.path, depth)) ?? 0) + 1);
  const kept = new Set([...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, most).map(([id]) => id));
  const links = new Map<string, Arrow>();
  for (const f of files)
    for (const u of f.uses) {
      const from = folder(f.path, depth);
      const to = folder(u, depth);
      if (from === to || !kept.has(from) || !kept.has(to)) continue;
      const key = `${from}\n${to}`;
      const l = links.get(key) ?? {from, to, count: 0};
      l.count++;
      links.set(key, l);
    }
  const arrows = [...links.values()].sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  // What uses others stands above what it uses. In a circle the arrow met last is left out of the counting.
  const row = new Map<string, number>();
  const busy = new Set<string>();
  const height = (id: string): number => {
    const known = row.get(id);
    if (known !== undefined) return known;
    busy.add(id);
    const h = Math.max(0, ...arrows.filter(a => a.to === id && !busy.has(a.from)).map(a => height(a.from) + 1));
    busy.delete(id);
    row.set(id, h);
    return h;
  };
  const ids = [...kept].sort((a, b) => a.localeCompare(b));
  ids.forEach(height);
  const linked = new Set(arrows.flatMap(a => [a.from, a.to]));
  // Boxes nothing is connected to go together at the bottom, a few to a row; so does a row that is too wide.
  const COLS = 5;
  const rows: string[][] = [];
  for (const id of ids.filter(i => linked.has(i))) (rows[row.get(id)!] ??= []).push(id);
  const all = [...rows.filter(Boolean), ids.filter(i => !linked.has(i))].flatMap(r => Array.from({length: Math.ceil(r.length / COLS)}, (_, i) => r.slice(i * COLS, (i + 1) * COLS)));
  return {boxes: all.flatMap((r, y) => r.map((id, x) => ({id, files: count.get(id)!, row: y, col: x + (Math.max(...all.map(q => q.length)) - r.length) / 2}))), arrows, rows: all.length, cols: Math.max(0, ...all.map(r => r.length))};
}

/** The same picture as text that GitHub and many other tools draw. */
export function asMermaid(p: Picture): string {
  const id = new Map(p.boxes.map((b, i) => [b.id, `f${i}`]));
  return ['flowchart TD', ...p.boxes.map(b => `  ${id.get(b.id)}["${b.id.replace(/["\n]/g, '')}"]`), ...p.arrows.map(a => `  ${id.get(a.from)} --> ${id.get(a.to)}`)].join('\n');
}
