// Pinned messages and quick votes.
import type {RoomState} from './protocol';

/** A pinned chat message. The message stays in the chat for as long as it is pinned. */
export type Pin = {id: string; by: string; at: number};

export type Poll = {
  id: string;
  by: string; // member id
  question: string;
  options: string[];
  votes: Record<string, number>; // member id -> index of the option
  at: number;
  closedAt?: number;
  noted?: boolean; // already turned into a Decision note
};

export const PIN_LIMIT = 10;
export const POLL_LIMIT = 20;
export const POLL_OPTIONS_MAX = 6;

export type PollMessage =
  | {type: 'pin'; id: string; on: boolean}
  | {type: 'poll_add'; question: string; options: string[]}
  | {type: 'poll_vote'; id: string; option: number | null} // null takes the vote back
  | {type: 'poll_close' | 'poll_remove' | 'poll_to_note'; id: string};

const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max && !!v.trim();

export function parsePollMessage(m: Record<string, unknown>): PollMessage | null {
  if (m.type === 'poll_add') {
    if (!text(m.question, 200) || !Array.isArray(m.options)) return null;
    if (m.options.length < 2 || m.options.length > POLL_OPTIONS_MAX || !m.options.every(o => text(o, 80))) return null;
    const options = (m.options as string[]).map(o => o.trim());
    if (new Set(options.map(o => o.toLowerCase())).size !== options.length) return null;
    return {type: 'poll_add', question: m.question.trim(), options};
  }
  if (!text(m.id, 64)) return null;
  switch (m.type) {
    case 'pin':
      return typeof m.on === 'boolean' ? {type: 'pin', id: m.id, on: m.on} : null;
    case 'poll_vote':
      if (m.option !== null && !(Number.isInteger(m.option) && (m.option as number) >= 0 && (m.option as number) < POLL_OPTIONS_MAX)) return null;
      return {type: 'poll_vote', id: m.id, option: m.option as number | null};
    case 'poll_close':
    case 'poll_remove':
    case 'poll_to_note':
      return {type: m.type, id: m.id};
    default:
      return null;
  }
}

/** Votes per option, and the option that won (null when nobody voted or it's a tie). */
export function pollResult(p: Poll): {counts: number[]; total: number; winner: number | null} {
  const counts = p.options.map((_, i) => Object.values(p.votes).filter(v => v === i).length);
  const top = Math.max(...counts);
  const total = counts.reduce((a, b) => a + b, 0);
  return {counts, total, winner: total && counts.filter(c => c === top).length === 1 ? counts.indexOf(top) : null};
}

/** What the Decision note says, or null when there is nothing decided. */
export function pollNote(p: Poll): string | null {
  const {counts, total, winner} = pollResult(p);
  return winner === null ? null : `${p.question} ${p.options[winner]} (voted, ${counts[winner]} of ${total})`;
}

export const mayEndPoll = (state: RoomState, p: Poll, memberId: string) => p.by === memberId || state.host === memberId;
