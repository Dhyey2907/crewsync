// Reactions and threads in the room chat.
import type {ChatMessage, RoomState} from './protocol';

/** The fixed set of reactions. Shown as small icons with these words, never as free text. */
export const REACTIONS = ['agree', 'love', 'laugh', 'looking', 'done', 'question'] as const;
export type Reaction = (typeof REACTIONS)[number];
/** Who reacted, by reaction. Kept on the message itself, so whoever can't see the message can't see these. */
export type Reactions = Partial<Record<Reaction, string[]>>;

export type ReactMessage = {type: 'react'; id: string; reaction: Reaction; on: boolean};

const shortId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 64;

export function parseReact(m: Record<string, unknown>): ReactMessage | null {
  if (!shortId(m.id) || !REACTIONS.includes(m.reaction as Reaction) || typeof m.on !== 'boolean') return null;
  return {type: 'react', id: m.id, reaction: m.reaction as Reaction, on: m.on};
}

/** May this member see this message? The same rule stateFor uses. */
export const canSee = (c: ChatMessage, memberId: string | null) => !c.to || (memberId !== null && (c.to === memberId || c.by === memberId));

/** The messages of the main chat, and the replies under each. A reply whose first message is gone stands on its own. */
export function threadsOf(chat: ChatMessage[]): {main: ChatMessage[]; replies: Map<string, ChatMessage[]>} {
  const roots = new Set(chat.filter(c => !c.thread).map(c => c.id));
  const main: ChatMessage[] = [];
  const replies = new Map<string, ChatMessage[]>();
  for (const c of chat) {
    if (c.thread && roots.has(c.thread)) replies.set(c.thread, [...(replies.get(c.thread) ?? []), c]);
    else main.push(c);
  }
  return {main, replies};
}

/** For the window: the message with this id, if this person can see it. */
export const findMessage = (state: RoomState, id: string, memberId: string | null) => state.chat?.find(c => c.id === id && canSee(c, memberId));
