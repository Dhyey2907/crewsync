// Room-wide search. Works only on what this laptop already has, so nothing you search for is sent, and
// private messages between other people can't turn up (they never get here).
import {stateFor, type RoomState} from '@crewsync/shared';

export type HitKind = 'chat' | 'poll' | 'note' | 'task' | 'handoff' | 'log' | 'told' | 'plan' | 'skill' | 'todo';
export type Hit = {kind: HitKind; id: string; text: string; by: string; at: number; isPrivate?: boolean};

export const HIT_LIMIT = 50;

/** Lower case, without accents: "cafe" finds "Café". */
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Everything that has all the words, newest first. A person's name counts for what they wrote. */
export function searchRoom(full: RoomState, myId: string | null, query: string, mine: Array<{id: string; text: string; at: number}> = []): Hit[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const state = stateFor(full, myId);
  const name = (id: string | undefined) => state.members.find(m => m.id === id)?.name ?? '';
  const hits: Hit[] = [];
  const look = (hit: Hit, ...more: string[]) => {
    const all = plain([hit.text, name(hit.by), ...more].join('\n'));
    if (words.every(w => all.includes(w))) hits.push(hit);
  };
  for (const c of state.chat ?? []) look({kind: 'chat', id: c.id, text: c.text, by: c.by, at: c.at, ...(c.to ? {isPrivate: true} : {})}, name(c.to));
  for (const p of state.polls ?? []) look({kind: 'poll', id: p.id, text: p.question, by: p.by, at: p.at}, ...p.options);
  for (const n of state.notes) look({kind: 'note', id: n.id, text: n.text, by: n.by, at: n.at});
  for (const t of state.board ?? []) look({kind: 'task', id: t.id, text: t.title, by: t.by, at: t.at}, t.detail ?? '', t.role ?? '', name(t.owner));
  for (const h of state.handoffs ?? []) look({kind: 'handoff', id: h.id, text: h.task, by: h.from, at: h.at}, h.done, h.next, name(h.to), ...h.files);
  for (const t of state.extras?.told ?? []) look({kind: 'told', id: t.id, text: t.text, by: t.by, at: t.at}, ...t.files);
  for (const p of state.extras?.plans ?? []) look({kind: 'plan', id: p.id, text: p.title, by: p.by, at: p.at}, p.text, p.note ?? '');
  for (const s of state.extras?.skills ?? []) look({kind: 'skill', id: s.id, text: s.title, by: s.by, at: s.at}, s.text);
  for (const t of mine) look({kind: 'todo', id: t.id, text: t.text, by: myId ?? '', at: t.at});
  // "Ana wrote a note: X" adds nothing when the note X is in the list too.
  const found = hits.map(h => h.text);
  for (const l of state.log) if (!found.some(t => l.text.includes(t))) look({kind: 'log', id: l.id, text: l.text, by: l.by, at: l.at});
  return hits.sort((a, b) => b.at - a.at).slice(0, HIT_LIMIT);
}
