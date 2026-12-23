// Relay rules for reactions and threads. Someone who can't see a private message gets the same answer
// as for a message that doesn't exist, so asking reveals nothing.
import {findMessage, type ReactMessage, type RoomState} from '@crewsync/shared';

export const GONE = 'That message is gone';

/** Add or take back a reaction. Returns what went wrong, or null. */
export function react(state: RoomState, memberId: string, msg: ReactMessage): string | null {
  const c = findMessage(state, msg.id, memberId);
  if (!c) return GONE;
  const who = (c.reactions?.[msg.reaction] ?? []).filter(id => id !== memberId);
  if (msg.on) who.push(memberId);
  const next = {...c.reactions, [msg.reaction]: who};
  if (!who.length) delete next[msg.reaction];
  if (Object.keys(next).length) c.reactions = next;
  else delete c.reactions;
  return null;
}

/**
 * Where a reply goes. The first message of the thread decides who sees it, not the sender: replies to a
 * private message go to the other person only, and a reply marked private can't land in an open thread.
 */
export function threadFor(state: RoomState, memberId: string, msg: {thread?: string; to?: string}): {error: string} | {thread?: string; to?: string} {
  if (!msg.thread) return {to: msg.to};
  const c = findMessage(state, msg.thread, memberId);
  if (!c) return {error: GONE};
  const root = c.thread ? findMessage(state, c.thread, memberId) : c; // a reply to a reply joins the same thread
  if (!root) return {error: GONE};
  const to = root.to ? (root.by === memberId ? root.to : root.by) : undefined;
  if (msg.to && msg.to !== to) return {error: 'Everyone in this thread would see that. Send it as a private message instead.'};
  return {thread: root.id, to};
}
