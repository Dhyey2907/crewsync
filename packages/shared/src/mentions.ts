// "@Ben" in chat and notes. Worked out on each laptop from what it can already see, so a private message
// that names someone else never reaches them.
import type {Member, RoomState} from './protocol';

export type Mention = {start: number; end: number; ids: string[]};

/** Where people are named with @: their full name or, if that isn't written, their first name. */
export function mentionsIn(text: string, members: Array<Pick<Member, 'id' | 'name' | 'hasLeft'>>): Mention[] {
  const byName = new Map<string, string[]>();
  const add = (name: string, id: string) => byName.set(name, [...(byName.get(name) ?? []), id]);
  const here = members.filter(m => !m.hasLeft && m.name.trim());
  for (const m of here) add(m.name.trim().toLowerCase(), m.id);
  const full = new Set(byName.keys());
  for (const m of here) {
    const first = m.name.trim().toLowerCase().split(/\s+/)[0];
    if (!full.has(first)) add(first, m.id);
  }
  const names = [...byName.keys()].sort((a, b) => b.length - a.length);
  const out: Mention[] = [];
  const at = /[@＠]/g;
  for (let hit = at.exec(text); hit; hit = at.exec(text)) {
    const start = hit.index;
    if (start > 0 && /[\p{L}\p{N}_.]/u.test(text[start - 1])) continue; // an email address, not a mention
    const rest = text.slice(start + 1).toLowerCase();
    const name = names.find(n => rest.startsWith(n) && !/^[\p{L}\p{N}_]/u.test(rest.slice(n.length)));
    if (!name) continue;
    const end = start + 1 + name.length;
    out.push({start, end, ids: byName.get(name)!});
    at.lastIndex = end;
  }
  return out;
}

export type MentionItem = {kind: 'chat' | 'note'; id: string; by: string; text: string; at: number; isPrivate: boolean; ai: boolean};
/** How far this laptop has read: the newest time it saw, and what it saw at exactly that time. */
export type MentionMark = {since: number; seen: string[]};

/** Chat messages and notes that name this person and are newer than the mark, plus the mark to keep next. */
export function newMentions(state: RoomState, myId: string, mark: MentionMark | null): {items: MentionItem[]; mark: MentionMark} {
  const all: MentionItem[] = [
    ...(state.chat ?? []).map(c => ({kind: 'chat' as const, id: c.id, by: c.by, text: c.text, at: c.at, isPrivate: !!c.to, ai: !!c.ai})),
    ...state.notes.map(n => ({kind: 'note' as const, id: n.id, by: n.by, text: n.text, at: n.at, isPrivate: false, ai: false})),
  ];
  const since = all.reduce((t, x) => Math.max(t, x.at), mark?.since ?? 0);
  const next = {since, seen: all.filter(x => x.at === since).map(x => x.id)};
  if (!mark) return {items: [], mark: next}; // first time in this room: nothing from before counts as new
  const fresh = all.filter(x => x.by !== myId && (x.at > mark.since || (x.at === mark.since && !mark.seen.includes(x.id))));
  return {items: fresh.filter(x => mentionsIn(x.text, state.members).some(m => m.ids.includes(myId))).sort((a, b) => a.at - b.at), mark: next};
}
